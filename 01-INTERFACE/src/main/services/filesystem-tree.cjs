'use strict';

const nodeFs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9]|conin\$|conout\$)(?:\.|$)/i;
const MESSAGES = Object.freeze({
  INVALID_REQUEST: 'Solicitação inválida.',
  INVALID_PATH: 'Caminho relativo inválido.',
  ACCESS_BLOCKED: 'Acesso bloqueado.',
  EACCES: 'Acesso negado.',
  ENOENT: 'Indisponível.',
  ENOTDIR: 'O caminho não é um diretório.',
  CURSOR_INVALID: 'Cursor inválido. Atualize a listagem.',
  CURSOR_EXPIRED: 'Cursor expirado ou consumido. Atualize a listagem.',
  CURSOR_MISMATCH: 'O cursor não pertence a este diretório. Atualize a listagem.',
  CURSOR_IN_USE: 'Cursor em uso. Aguarde a página atual.',
  TOO_MANY_READERS: 'Limite de diretórios abertos. Conclua uma listagem ou aguarde a expiração.',
  CLOSED: 'Serviço de arquivos encerrado.',
  FS_ERROR: 'Não foi possível acessar o sistema de arquivos.'
});

class TreeError extends Error {
  constructor(code) {
    super(MESSAGES[code]);
    this.code = code;
  }
}

function failure(error) {
  if (!(error instanceof TreeError)) throw error;
  return { ok: false, error: { code: error.code, message: error.message } };
}

async function filesystemBoundary(operation) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError ||
        error instanceof ReferenceError || error instanceof SyntaxError) throw error;
    const code = error && error.code;
    if (code === 'EACCES' || code === 'EPERM') throw new TreeError('EACCES');
    if (code === 'ENOENT' || code === 'ESTALE') throw new TreeError('ENOENT');
    if (code === 'ENOTDIR') throw new TreeError('ENOTDIR');
    if (code === 'ELOOP') throw new TreeError('ACCESS_BLOCKED');
    if (typeof code === 'string' && /^E[A-Z0-9_]+$/.test(code) && !code.startsWith('ERR_')) {
      throw new TreeError('FS_ERROR');
    }
    throw error;
  }
}

function sensitiveName(name) {
  const value = name.normalize('NFKC').toLowerCase().replace(/[ .]+$/g, '');
  return value === '.env' || value.startsWith('.env.') ||
    /^id_(?:rsa|ed25519|ecdsa|dsa)(?:[._-].*)?$/.test(value) ||
    /^\.?(?:credentials?|secrets?)(?:[._-].*)?$/.test(value) ||
    /\.(?:pem|key|pfx|p12)$/.test(value) ||
    value === '.git' || value === '.qoder' || value === 'electron-user-data' || value === '.json-store';
}

function validComponent(name) {
  return name.length > 0 && name !== '.' && name !== '..' &&
    !/[\\/:\u0000-\u001f<>"|?*]/.test(name) && !/[ .]$/.test(name) &&
    !WINDOWS_DEVICE.test(name);
}

function samePath(left, right) {
  const normalize = value => process.platform === 'win32' ? value.toLowerCase() : value;
  return normalize(path.resolve(left)) === normalize(path.resolve(right));
}

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative));
}

function checkSensitivePath(absolutePath) {
  const anchor = path.parse(absolutePath).root;
  if (absolutePath.slice(anchor.length).split(/[\\/]/).some(sensitiveName)) {
    throw new TreeError('ACCESS_BLOCKED');
  }
}

function identity(stat, canonicalPath) {
  return { dev: stat.dev, ino: stat.ino, canonicalPath };
}

function sameIdentity(left, right) {
  return left.dev === right.dev && left.ino === right.ino &&
    samePath(left.canonicalPath, right.canonicalPath);
}

class FilesystemTree {
  constructor({ root, pageSize = 200, maxReaders = 8, readerTimeoutMs = 120000,
    fs = nodeFs.promises } = {}) {
    if (typeof root !== 'string' || root.length === 0 || root.length > 4096 ||
        root.includes('\0') || !path.isAbsolute(root) ||
        (process.platform === 'win32' && (!/^[a-z]:[\\/]/i.test(root) || root.slice(2).includes(':')))) {
      throw new TypeError('Uma raiz absoluta local deve ser fornecida pelo processo principal.');
    }
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 200) {
      throw new RangeError('pageSize deve estar entre 1 e 200.');
    }
    if (!Number.isInteger(maxReaders) || maxReaders < 1 || maxReaders > 8) {
      throw new RangeError('maxReaders deve estar entre 1 e 8.');
    }
    if (!Number.isInteger(readerTimeoutMs) || readerTimeoutMs < 1 || readerTimeoutMs > 120000) {
      throw new RangeError('readerTimeoutMs deve estar entre 1 e 120000.');
    }
    if (!fs || ['lstat', 'realpath', 'opendir'].some(method => typeof fs[method] !== 'function')) {
      throw new TypeError('Adaptador de sistema de arquivos inválido.');
    }
    this._root = path.resolve(root);
    this._pageSize = pageSize;
    this._maxReaders = maxReaders;
    this._timeout = readerTimeoutMs;
    this._fs = fs;
    this._collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
    this._rootIdentity = null;
    this._readers = new Set();
    this._byPath = new Map();
    this._cursors = new Map();
    this._admission = Promise.resolve();
    this._closed = false;
    this._cleanupError = null;
  }

  _assertOpen() {
    if (this._cleanupError) throw this._cleanupError;
    if (this._closed) throw new TreeError('CLOSED');
  }

  _request(options) {
    if (!options || typeof options !== 'object' || Array.isArray(options) ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(options))) {
      throw new TreeError('INVALID_REQUEST');
    }
    for (const key of Reflect.ownKeys(options)) {
      if ((key !== 'relativePath' && key !== 'cursor') ||
          !Object.hasOwn(Object.getOwnPropertyDescriptor(options, key), 'value')) {
        throw new TreeError('INVALID_REQUEST');
      }
    }
    const relativePath = Object.hasOwn(options, 'relativePath') ? options.relativePath : '';
    const cursor = Object.hasOwn(options, 'cursor') ? options.cursor : null;
    if (typeof relativePath !== 'string' || relativePath.length > 4096 ||
        /[:\u0000]/.test(relativePath) || path.isAbsolute(relativePath) ||
        path.win32.isAbsolute(relativePath) || /^[\\/]/.test(relativePath)) {
      throw new TreeError('INVALID_PATH');
    }
    const components = relativePath.replace(/\\/g, '/').split('/').filter(Boolean);
    if (components.some(component => !validComponent(component))) throw new TreeError('INVALID_PATH');
    if (components.some(sensitiveName)) throw new TreeError('ACCESS_BLOCKED');
    const normalized = components.join('/');
    if (!inside(this._root, path.resolve(this._root, ...components))) throw new TreeError('ACCESS_BLOCKED');
    if (cursor !== null && (typeof cursor !== 'string' || !UUID.test(cursor))) {
      throw new TreeError('CURSOR_INVALID');
    }
    return { relativePath: normalized, cursor };
  }

  async _lstatDirectory(absolutePath) {
    const stat = await filesystemBoundary(() => this._fs.lstat(absolutePath));
    if (stat.isSymbolicLink()) throw new TreeError('ACCESS_BLOCKED');
    if (!stat.isDirectory()) throw new TreeError('ENOTDIR');
    return stat;
  }

  async _validateRoot() {
    this._assertOpen();
    checkSensitivePath(this._root);
    const anchor = path.parse(this._root).root;
    let current = anchor;
    let stat = await this._lstatDirectory(anchor);
    for (const component of this._root.slice(anchor.length).split(path.sep).filter(Boolean)) {
      current = path.join(current, component);
      stat = await this._lstatDirectory(current);
    }
    const canonical = await filesystemBoundary(() => this._fs.realpath(this._root));
    checkSensitivePath(canonical);
    if (!samePath(canonical, this._root)) throw new TreeError('ACCESS_BLOCKED');
    const currentIdentity = identity(stat, canonical);
    if (this._rootIdentity && !sameIdentity(this._rootIdentity, currentIdentity)) {
      throw new TreeError('ACCESS_BLOCKED');
    }
    this._rootIdentity = currentIdentity;
    this._assertOpen();
    return currentIdentity;
  }

  async _validateDirectory(relativePath) {
    let currentIdentity = await this._validateRoot();
    let current = this._root;
    for (const component of relativePath.split('/').filter(Boolean)) {
      current = path.join(current, component);
      const stat = await this._lstatDirectory(current);
      const canonical = await filesystemBoundary(() => this._fs.realpath(current));
      checkSensitivePath(canonical);
      if (!inside(this._rootIdentity.canonicalPath, canonical) || !samePath(current, canonical)) {
        throw new TreeError('ACCESS_BLOCKED');
      }
      currentIdentity = identity(stat, canonical);
    }
    return currentIdentity;
  }

  _readerKey(relativePath) {
    return process.platform === 'win32' ? relativePath.toLowerCase() : relativePath;
  }

  _directory(relativePath) {
    const absolutePath = path.resolve(this._root, ...relativePath.split('/').filter(Boolean));
    return { name: path.basename(absolutePath) || absolutePath, relativePath, path: absolutePath };
  }

  async getRoot() {
    try {
      await this._validateRoot();
      return { ok: true, root: { ...this._directory(''), kind: 'directory' } };
    } catch (error) {
      return failure(error);
    }
  }

  _begin(reader) {
    reader.busy = true;
    reader.idle = new Promise(resolve => { reader.resolveIdle = resolve; });
    this._arm(reader);
  }

  _finish(reader) {
    reader.busy = false;
    reader.resolveIdle();
  }

  _arm(reader) {
    clearTimeout(reader.timer);
    reader.expiresAt = Date.now() + this._timeout;
    reader.timer = setTimeout(() => {
      void this._retire(reader).catch(error => { this._cleanupError ||= error; });
    }, this._timeout);
    reader.timer.unref();
  }

  _assertReader(reader) {
    this._assertOpen();
    if (reader.retired || Date.now() >= reader.expiresAt) throw new TreeError('CURSOR_EXPIRED');
  }

  _retire(reader) {
    if (reader.closing) return reader.closing;
    reader.retired = true;
    clearTimeout(reader.timer);
    if (reader.token) this._cursors.delete(reader.token);
    const key = this._readerKey(reader.relativePath);
    if (this._byPath.get(key) === reader) this._byPath.delete(key);
    reader.closing = (async () => {
      if (reader.busy) await reader.idle;
      if (reader.dir) {
        try {
          await filesystemBoundary(() => reader.dir.close());
        } catch (error) {
          if (!error || error.code !== 'ERR_DIR_CLOSED') throw error;
        }
      }
      this._readers.delete(reader);
    })();
    const closing = reader.closing;
    void closing.catch(() => {
      if (reader.closing === closing) reader.closing = null;
    });
    return closing;
  }

  _admit(relativePath) {
    const admission = this._admission.then(async () => {
      this._assertOpen();
      const previous = this._byPath.get(this._readerKey(relativePath));
      if (previous) await this._retire(previous);
      this._assertOpen();
      if (this._readers.size >= this._maxReaders) throw new TreeError('TOO_MANY_READERS');
      const reader = { relativePath, dir: null, token: null, timer: null, retired: false,
        closing: null, busy: false, directoryIdentity: null };
      this._readers.add(reader);
      this._byPath.set(this._readerKey(relativePath), reader);
      this._begin(reader);
      return reader;
    });
    this._admission = admission.then(() => undefined, () => undefined);
    return admission;
  }

  async _page(reader) {
    const directoryIdentity = await this._validateDirectory(reader.relativePath);
    this._assertReader(reader);
    if (reader.directoryIdentity && !sameIdentity(reader.directoryIdentity, directoryIdentity)) {
      throw new TreeError('ACCESS_BLOCKED');
    }
    reader.directoryIdentity = directoryIdentity;
    const directory = this._directory(reader.relativePath);
    if (!reader.dir) {
      reader.dir = await filesystemBoundary(() => this._fs.opendir(directory.path,
        { bufferSize: Math.min(this._pageSize, 32) }));
      this._assertReader(reader);
      const afterOpen = await this._validateDirectory(reader.relativePath);
      if (!sameIdentity(directoryIdentity, afterOpen)) throw new TreeError('ACCESS_BLOCKED');
    }
    const entries = [];
    let hiddenCount = 0;
    let done = false;
    for (let examined = 0; examined < this._pageSize; examined += 1) {
      this._assertReader(reader);
      const entry = await filesystemBoundary(() => reader.dir.read());
      this._assertReader(reader);
      if (entry === null) {
        done = true;
        break;
      }
      if (typeof entry.name !== 'string') throw new TypeError('Dirent inválido.');
      const relativePath = reader.relativePath ? `${reader.relativePath}/${entry.name}` : entry.name;
      if (!validComponent(entry.name) || relativePath.length > 4096 || sensitiveName(entry.name)) {
        hiddenCount += 1;
        continue;
      }
      const kind = entry.isSymbolicLink() ? 'link' : entry.isDirectory() ? 'directory' :
        entry.isFile() ? 'file' : 'other';
      entries.push({ name: entry.name, relativePath,
        path: path.join(directory.path, entry.name), kind, blocked: kind === 'link' || kind === 'other' });
    }
    const afterRead = await this._validateDirectory(reader.relativePath);
    this._assertReader(reader);
    if (!sameIdentity(directoryIdentity, afterRead)) throw new TreeError('ACCESS_BLOCKED');
    entries.sort((left, right) => Number(right.kind === 'directory') - Number(left.kind === 'directory') ||
      this._collator.compare(left.name, right.name) || left.name.localeCompare(right.name, 'pt-BR'));
    if (reader.token) this._cursors.delete(reader.token);
    reader.token = done ? null : randomUUID();
    if (reader.token) this._cursors.set(reader.token, reader);
    this._arm(reader);
    return { ok: true, directory, entries, cursor: reader.token, hiddenCount, done };
  }

  async listDirectory(options = {}) {
    let reader = null;
    try {
      this._assertOpen();
      const request = this._request(options);
      if (request.cursor === null) {
        reader = await this._admit(request.relativePath);
      } else {
        const candidate = this._cursors.get(request.cursor);
        if (!candidate || candidate.retired) throw new TreeError('CURSOR_EXPIRED');
        if (Date.now() >= candidate.expiresAt) {
          await this._retire(candidate);
          throw new TreeError('CURSOR_EXPIRED');
        }
        if (this._readerKey(candidate.relativePath) !== this._readerKey(request.relativePath)) {
          throw new TreeError('CURSOR_MISMATCH');
        }
        if (candidate.busy) throw new TreeError('CURSOR_IN_USE');
        reader = candidate;
        this._begin(reader);
      }
      const result = await this._page(reader);
      this._assertReader(reader);
      this._finish(reader);
      if (result.done) await this._retire(reader);
      return result;
    } catch (error) {
      if (reader) {
        if (reader.busy) this._finish(reader);
        try {
          await this._retire(reader);
        } catch (cleanupError) {
          if (!(cleanupError instanceof TreeError)) throw cleanupError;
        }
      }
      return failure(error);
    }
  }

  async close() {
    this._closed = true;
    await this._admission;
    const results = await Promise.allSettled([...this._readers].map(reader => this._retire(reader)));
    const rejected = results.find(result => result.status === 'rejected');
    if (rejected) throw rejected.reason;
    if (this._cleanupError) throw this._cleanupError;
  }
}

module.exports = { FilesystemTree };
