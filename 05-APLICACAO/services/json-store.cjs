'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const ABSOLUTE_MAX_BYTES = 16 * 1024 * 1024;
const INTERNAL_DIRECTORY = '.json-store';
const DEFAULT_BACKUPS = 5;

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function samePath(left, right) {
  return process.platform === 'win32'
    ? left.toLowerCase() === right.toLowerCase()
    : left === right;
}

function assertPhysicalPath(candidate) {
  const canonical = fs.realpathSync.native(candidate);
  if (!samePath(path.resolve(canonical), path.resolve(candidate))) {
    throw new Error('Caminho JSON contem symlink ou junction.');
  }
}

function hashBytes(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function safeName(value) {
  const cleaned = String(value).replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 60);
  return cleaned || 'json';
}

class JsonStore {
  constructor(options = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options) ||
        typeof options.root !== 'string' || !path.isAbsolute(options.root)) {
      throw new Error('Repositorio do armazenamento JSON invalido.');
    }
    this.root = path.resolve(options.root);
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.maxBackups = Number.isSafeInteger(options.maxBackups) && options.maxBackups > 0 && options.maxBackups <= 50
      ? options.maxBackups : DEFAULT_BACKUPS;
  }

  _file(filePath) {
    if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) {
      throw new Error('Caminho do arquivo JSON invalido.');
    }
    const resolved = path.resolve(filePath);
    if (!inside(this.root, resolved)) throw new Error('Arquivo JSON fora do repositorio autorizado.');

    let existing = resolved;
    while (true) {
      try {
        const stat = fs.lstatSync(existing);
        if (stat.isSymbolicLink()) throw new Error('Caminho JSON contem symlink ou junction.');
        assertPhysicalPath(existing);
        break;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        const parent = path.dirname(existing);
        if (parent === existing) throw error;
        existing = parent;
      }
    }
    return resolved;
  }

  _ensureDirectory(directory) {
    fs.mkdirSync(directory, { recursive: true });
    assertPhysicalPath(directory);
  }

  _fsyncDirectory(directory) {
    let handle;
    try {
      handle = fs.openSync(directory, 'r');
      fs.fsyncSync(handle);
    } catch {
      // Windows pode recusar abrir diretorios; o fsync do arquivo continua sendo obrigatorio.
    } finally {
      if (handle !== undefined) {
        try { fs.closeSync(handle); } catch {}
      }
    }
  }

  _writeDurable(destination, bytes) {
    const directory = path.dirname(destination);
    this._ensureDirectory(directory);
    const temporary = path.join(directory, '.' + path.basename(destination) + '.' + crypto.randomUUID() + '.tmp');
    let handle;
    try {
      handle = fs.openSync(temporary, 'wx', 0o600);
      fs.writeFileSync(handle, bytes);
      fs.fsyncSync(handle);
      fs.closeSync(handle);
      handle = undefined;
      fs.renameSync(temporary, destination);
      this._fsyncDirectory(directory);
    } finally {
      if (handle !== undefined) {
        try { fs.closeSync(handle); } catch {}
      }
      try { fs.unlinkSync(temporary); } catch {}
    }
  }

  _internalDirectory(kind, file) {
    const key = hashBytes(Buffer.from(path.relative(this.root, file), 'utf8')).slice(0, 24);
    return path.join(this.root, INTERNAL_DIRECTORY, kind, key);
  }

  _inspectExisting(file, maxBytes) {
    let stat;
    try {
      stat = fs.lstatSync(file);
    } catch (error) {
      if (error.code === 'ENOENT') return { state: 'missing' };
      return { state: 'invalid', reason: error.message };
    }
    try {
      if (!stat.isFile() || stat.isSymbolicLink()) {
        return { state: 'invalid', reason: 'nao e um arquivo regular' };
      }
      if (stat.size > maxBytes) {
        return { state: 'invalid', reason: 'arquivo existente excede o limite' };
      }
      const bytes = fs.readFileSync(file);
      if (bytes.length > maxBytes) {
        return { state: 'invalid', reason: 'arquivo existente excede o limite' };
      }
      JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
      return { state: 'valid', bytes };
    } catch (error) {
      return { state: 'invalid', reason: error.message };
    }
  }

  _quarantine(file, reason) {
    let stat;
    try {
      stat = fs.lstatSync(file);
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > ABSOLUTE_MAX_BYTES) return null;
    const bytes = fs.readFileSync(file);
    if (bytes.length > ABSOLUTE_MAX_BYTES) return null;
    const digest = hashBytes(bytes);
    const directory = this._internalDirectory('quarantine', file);
    this._ensureDirectory(directory);
    const destination = path.join(directory, digest.slice(0, 32) + '-' + safeName(path.basename(file)));
    try {
      const existing = fs.lstatSync(destination);
      if (existing.isFile() && !existing.isSymbolicLink()) return destination;
      throw new Error('Destino de quarentena invalido.');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    this._writeDurable(destination, bytes);
    this.logger('JSON invalido preservado em quarentena: ' + destination + ' (' + reason + ')');
    return destination;
  }

  _backup(file, bytes) {
    const directory = this._internalDirectory('backups', file);
    this._ensureDirectory(directory);
    const destination = path.join(
      directory,
      Date.now() + '-' + crypto.randomUUID().slice(0, 8) + '-' + safeName(path.basename(file))
    );
    this._writeDurable(destination, bytes);
    this._pruneBackups(directory);
    return destination;
  }

  _pruneBackups(directory) {
    let entries;
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true })
        .filter(entry => entry.isFile() && !entry.isSymbolicLink())
        .map(entry => entry.name)
        .sort();
    } catch (error) {
      this.logger('Falha ao listar backups JSON em ' + directory + ': ' + error.message);
      return;
    }
    while (entries.length > this.maxBackups) {
      const oldest = entries.shift();
      try {
        fs.unlinkSync(path.join(directory, oldest));
      } catch (error) {
        this.logger('Falha ao remover backup JSON ' + oldest + ': ' + error.message);
      }
    }
  }

  read(filePath, fallback, options = {}) {
    const maxBytes = options.maxBytes === undefined ? DEFAULT_MAX_BYTES : options.maxBytes;
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > ABSOLUTE_MAX_BYTES) {
      throw new Error('Limite de leitura JSON invalido.');
    }
    const file = this._file(filePath);
    try {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > maxBytes) throw new Error('Arquivo JSON indisponivel.');
      const content = fs.readFileSync(file, 'utf8');
      if (Buffer.byteLength(content, 'utf8') > maxBytes) throw new Error('Arquivo JSON excede o limite.');
      return JSON.parse(content.replace(/^\uFEFF/, ''));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        this.logger('Falha ao ler ' + file + ': ' + error.message);
        try {
          this._quarantine(file, error.message);
        } catch (quarantineError) {
          this.logger('Falha ao preservar JSON invalido ' + file + ': ' + quarantineError.message);
        }
      }
      return fallback;
    }
  }

  write(filePath, data, options = {}) {
    const maxBytes = options.maxBytes === undefined ? DEFAULT_MAX_BYTES : options.maxBytes;
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > ABSOLUTE_MAX_BYTES) {
      throw new Error('Limite de escrita JSON invalido.');
    }
    const file = this._file(filePath);
    const content = JSON.stringify(data, null, 2);
    if (Buffer.byteLength(content, 'utf8') > maxBytes) throw new Error('Conteudo JSON excede o limite.');
    const bytes = Buffer.from(content, 'utf8');
    const existing = this._inspectExisting(file, maxBytes);
    if (existing.state === 'valid' && existing.bytes.equals(bytes)) return;
    if (existing.state === 'valid') {
      this._backup(file, existing.bytes);
    } else if (existing.state === 'invalid') {
      const quarantined = this._quarantine(file, existing.reason);
      if (!quarantined) {
        throw new Error('Arquivo JSON existente invalido e nao pode ser preservado antes da escrita.');
      }
    }
    this._writeDurable(file, bytes);
  }
}

module.exports = { JsonStore };
