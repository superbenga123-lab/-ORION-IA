'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const SCHEMA_VERSION = 1;
const MAX_SCOPES = 256;
const MAX_FILE_BYTES = 512 * 1024;
const ACCESS_MODES = new Set(['read', 'write', 'execute']);
const STATES = new Set(['active', 'revoked']);
const ORIGINS = new Set(['user-interface', 'agent-request', 'automatic-volume', 'migration']);
const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

class ScopeStoreError extends Error {
  constructor(message, code = 'SCOPE_STORE_ERROR') {
    super(message);
    this.name = 'ScopeStoreError';
    this.code = code;
  }
}

function fail(message, code) {
  throw new ScopeStoreError(message, code);
}

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function pathKey(value) {
  return process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
}

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
}

function lexicalPath(value) {
  if (typeof value !== 'string' || !value || value.length > 4096 || /[\u0000-\u001f\u007f]/.test(value) ||
      /^[\\/]{2}/.test(value) || !path.isAbsolute(value)) {
    fail('Caminho de escopo invalido.', 'INVALID_SCOPE');
  }
  if (process.platform === 'win32' && (!/^[a-z]:[\\/]/i.test(value) || value.slice(2).includes(':'))) {
    fail('Caminho de escopo invalido.', 'INVALID_SCOPE');
  }
  const resolved = path.resolve(value);
  const root = path.parse(resolved).root;
  const components = resolved.slice(root.length).split(/[\\/]/).filter(Boolean);
  if (components.some(component => component === '.' || component === '..' || /[<>"|?*]/.test(component))) {
    fail('Caminho de escopo invalido.', 'INVALID_SCOPE');
  }
  return resolved;
}

function cleanString(value, maximum, { minimum = 0 } = {}) {
  if (typeof value !== 'string' || value.length < minimum || value.length > maximum || /[\u0000-\u001f\u007f]/.test(value)) {
    fail('Conteudo de escopo invalido.', 'INVALID_SCOPE');
  }
  return value;
}

function copyScope(scope) {
  return { ...scope, audit: { ...scope.audit } };
}

class ScopeStore {
  constructor(options = {}) {
    if (!isPlainObject(options) || typeof options.file !== 'string' || !path.isAbsolute(options.file) ||
        /^[\\/]{2}/.test(options.file)) {
      fail('Arquivo de escopos invalido.', 'INVALID_SCOPE');
    }
    if (options.backupFile !== undefined && (typeof options.backupFile !== 'string' || !path.isAbsolute(options.backupFile))) {
      fail('Backup de escopos invalido.', 'INVALID_SCOPE');
    }
    if (options.pathValidator !== undefined && typeof options.pathValidator !== 'function') {
      fail('Validador de caminho invalido.', 'INVALID_SCOPE');
    }
    if (options.protectedPaths !== undefined && (!Array.isArray(options.protectedPaths) ||
        options.protectedPaths.length > 32)) {
      fail('Caminhos protegidos invalidos.', 'INVALID_SCOPE');
    }
    this.file = path.resolve(options.file);
    this.backupFile = path.resolve(options.backupFile || this.file + '.previous');
    this.protectedPaths = (options.protectedPaths || []).map(candidate => lexicalPath(candidate));
    this.pathValidator = options.pathValidator || (async candidate => lexicalPath(candidate));
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.now = typeof options.now === 'function' ? options.now : () => new Date().toISOString();
    this.scopes = [];
    this.version = 0;
    this.loaded = false;
    this.healthy = false;
    this.recovered = false;
    this.error = null;
    this.durabilityError = null;
    this.listeners = new Set();
    this.queue = Promise.resolve();
  }

  _log(message) {
    try { this.logger(String(message)); } catch {}
  }

  _enqueue(operation) {
    const result = this.queue.then(operation, operation);
    this.queue = result.catch(() => {});
    return result;
  }

  _notify() {
    for (const listener of this.listeners) {
      try { listener(this.version); } catch {}
    }
  }

  onChange(listener) {
    if (typeof listener !== 'function') fail('Ouvinte de escopos invalido.', 'INVALID_SCOPE');
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  _normaliseScope(input, { migrating = false } = {}) {
    if (!isPlainObject(input)) fail('Registro de escopo invalido.', 'INVALID_SCOPE');
    const allowed = ['id', 'path', 'accessMode', 'mode', 'createdAt', 'authorizationOrigin', 'origin', 'state',
      'agentId', 'audit', 'reason', 'active'];
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== 'string' || !allowed.includes(key)) fail('Campo de escopo invalido.', 'INVALID_SCOPE');
    }
    const id = cleanString(input.id, 64, { minimum: 1 });
    if (!ID_PATTERN.test(id)) fail('Identificador de escopo invalido.', 'INVALID_SCOPE');
    const accessMode = input.accessMode || input.mode;
    if (!ACCESS_MODES.has(accessMode)) fail('Modo de escopo invalido.', 'INVALID_SCOPE');
    const state = input.state || (input.active === false ? 'revoked' : 'active');
    if (!STATES.has(state)) fail('Estado de escopo invalido.', 'INVALID_SCOPE');
    const authorizationOrigin = input.authorizationOrigin || input.origin || 'migration';
    if (!ORIGINS.has(authorizationOrigin)) fail('Origem de escopo invalida.', 'INVALID_SCOPE');
    const createdAt = cleanString(input.createdAt, 64, { minimum: 1 });
    if (!Number.isFinite(Date.parse(createdAt))) fail('Data de escopo invalida.', 'INVALID_SCOPE');
    if (input.agentId !== null && input.agentId !== undefined &&
        (typeof input.agentId !== 'string' || !ID_PATTERN.test(input.agentId))) {
      fail('Agente de escopo invalido.', 'INVALID_SCOPE');
    }
    const auditInput = input.audit === undefined ? {} : input.audit;
    if (!isPlainObject(auditInput)) fail('Auditoria de escopo invalida.', 'INVALID_SCOPE');
    const audit = {};
    for (const key of ['createdAt', 'createdBy', 'reason', 'updatedAt', 'updatedBy', 'revokedAt', 'revokedBy']) {
      if (Object.hasOwn(auditInput, key)) {
        audit[key] = cleanString(auditInput[key], key === 'reason' ? 500 : 256);
      }
    }
    for (const key of Reflect.ownKeys(auditInput)) {
      if (!['createdAt', 'createdBy', 'reason', 'updatedAt', 'updatedBy', 'revokedAt', 'revokedBy'].includes(key)) {
        fail('Auditoria de escopo invalida.', 'INVALID_SCOPE');
      }
    }
    if (migrating && input.reason !== undefined) audit.reason = cleanString(input.reason, 500);
    return {
      id,
      path: lexicalPath(input.path),
      accessMode,
      createdAt,
      authorizationOrigin,
      state,
      agentId: input.agentId || null,
      audit
    };
  }

  _normaliseDocument(input) {
    if (!isPlainObject(input) || !Array.isArray(input.scopes) || input.scopes.length > MAX_SCOPES) {
      fail('Documento de escopos invalido.', 'INVALID_SCOPE');
    }
    const migrating = input.schemaVersion === 0 || (input.schemaVersion === undefined && input.version === 1);
    if (input.schemaVersion !== SCHEMA_VERSION && !migrating) {
      fail('Versao do documento de escopos incompativel.', 'INVALID_SCOPE');
    }
    const ids = new Set();
    const scopes = input.scopes.map(item => {
      const scope = this._normaliseScope(item, { migrating });
      const idKey = scope.id.toLowerCase();
      if (ids.has(idKey)) fail('Identificador de escopo duplicado.', 'INVALID_SCOPE');
      ids.add(idKey);
      return scope;
    });
    return { schemaVersion: SCHEMA_VERSION, scopes };
  }

  async _assertSafeDirectory(directory) {
    const absolute = lexicalPath(directory);
    const root = path.parse(absolute).root;
    let current = root;
    const rootStat = await fs.lstat(root);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) fail('Diretorio de escopos inseguro.', 'SCOPE_STORE_ERROR');
    const components = absolute.slice(root.length).split(/[\\/]/).filter(Boolean);
    for (const component of components) {
      current = path.join(current, component);
      let stat;
      try {
        stat = await fs.lstat(current);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        await fs.mkdir(current);
        stat = await fs.lstat(current);
      }
      if (!stat.isDirectory() || stat.isSymbolicLink()) fail('Diretorio de escopos inseguro.', 'SCOPE_STORE_ERROR');
      const real = await fs.realpath(current);
      if (pathKey(real) !== pathKey(current)) fail('Diretorio de escopos contem link.', 'SCOPE_STORE_ERROR');
    }
  }

  async _read(file) {
    const absolute = lexicalPath(file);
    await this._assertSafeDirectory(path.dirname(absolute));
    let stat;
    try {
      stat = await fs.lstat(absolute);
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_FILE_BYTES) {
      fail('Arquivo de escopos invalido.', 'INVALID_SCOPE');
    }
    const real = await fs.realpath(absolute);
    if (pathKey(real) !== pathKey(absolute)) fail('Arquivo de escopos contem link.', 'SCOPE_STORE_ERROR');
    const handle = await fs.open(absolute, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      const before = await handle.stat();
      if (!before.isFile() || before.size !== stat.size || before.mtimeMs !== stat.mtimeMs) {
        fail('Arquivo de escopos mudou durante a leitura.', 'SCOPE_STORE_ERROR');
      }
      const buffer = Buffer.alloc(stat.size + 1);
      let total = 0;
      while (total < buffer.length) {
        const result = await handle.read(buffer, total, buffer.length - total, total);
        if (!result.bytesRead) break;
        total += result.bytesRead;
      }
      const after = await handle.stat();
      if (total !== stat.size || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs) {
        fail('Arquivo de escopos mudou durante a leitura.', 'SCOPE_STORE_ERROR');
      }
      return buffer.subarray(0, total);
    } finally {
      await handle.close();
    }
  }

  async _atomicWrite(file, content) {
    const absolute = lexicalPath(file);
    const directory = path.dirname(absolute);
    await this._assertSafeDirectory(directory);
    const temporary = path.join(directory, '.' + path.basename(absolute) + '.' + crypto.randomUUID() + '.tmp');
    let handle;
    try {
      handle = await fs.open(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT |
        fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW || 0), 0o600);
      await handle.writeFile(content);
      await handle.sync();
      await handle.close();
      handle = null;
      await fs.rename(temporary, absolute);
      const written = await this._read(absolute);
      if (!written || !written.equals(Buffer.from(content))) fail('Falha ao verificar escopos gravados.', 'SCOPE_STORE_ERROR');
    } finally {
      if (handle) await handle.close().catch(() => {});
      await fs.unlink(temporary).catch(() => {});
    }
  }

  async _persist() {
    if (!this.loaded || !this.healthy) fail('Armazenamento de escopos indisponivel.', 'SCOPE_STORE_ERROR');
    const content = Buffer.from(JSON.stringify({ schemaVersion: SCHEMA_VERSION, scopes: this.scopes }, null, 2) + '\n', 'utf8');
    if (content.length > MAX_FILE_BYTES) fail('Limite de escopos excedido.', 'LIMIT_EXCEEDED');
    let previous = null;
    try { previous = await this._read(this.file); } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (previous) await this._atomicWrite(this.backupFile, previous);
    await this._atomicWrite(this.file, content);
    this.durabilityError = null;
  }

  async load() {
    return this._enqueue(async () => {
      this.loaded = false;
      this.healthy = false;
      this.recovered = false;
      this.error = null;
      let raw = null;
      let primaryError = null;
      try { raw = await this._read(this.file); } catch (error) { primaryError = error; }
      if (raw) {
        try {
          const document = this._normaliseDocument(JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, '')));
          this.scopes = document.scopes;
          this.loaded = true;
          this.healthy = true;
          this.version += 1;
          this._notify();
          return this.getStatus();
        } catch (error) {
          primaryError = error;
        }
      }

      let backupRaw = null;
      try { backupRaw = await this._read(this.backupFile); } catch {}
      if (backupRaw) {
        try {
          const document = this._normaliseDocument(JSON.parse(backupRaw.toString('utf8').replace(/^\uFEFF/, '')));
          if (raw) {
            const corrupt = this.file + '.corrupt-' + Date.now() + '-' + crypto.randomBytes(4).toString('hex');
            await this._atomicWrite(corrupt, raw);
          }
          await this._atomicWrite(this.file, backupRaw);
          this.scopes = document.scopes;
          this.loaded = true;
          this.healthy = true;
          this.recovered = true;
          this.error = primaryError ? primaryError.message : null;
          this.version += 1;
          this._notify();
          this._log('Escopos recuperados a partir do backup da configuracao anterior.');
          return this.getStatus();
        } catch (error) {
          primaryError = error;
        }
      }

      this.scopes = [];
      this.loaded = true;
      this.healthy = raw === null && backupRaw === null && primaryError === null;
      this.error = primaryError ? primaryError.message : null;
      this.version += 1;
      this._notify();
      if (!this.healthy) this._log('Armazenamento de escopos corrompido; nenhuma permissao foi liberada.');
      return this.getStatus();
    });
  }

  _assertUsable() {
    if (!this.loaded) return this.load();
    if (!this.healthy || this.durabilityError) {
      fail('Armazenamento de escopos indisponivel; novas permissoes estao bloqueadas.', 'SCOPE_STORE_ERROR');
    }
    return null;
  }

  getStatus() {
    return {
      healthy: this.healthy,
      recovered: this.recovered,
      error: this.error || this.durabilityError,
      file: this.file,
      backupFile: this.backupFile,
      schemaVersion: SCHEMA_VERSION,
      count: this.scopes.length,
      activeCount: this.scopes.filter(scope => scope.state === 'active').length
    };
  }

  list() {
    return this.scopes.map(copyScope);
  }

  get(id) {
    const scope = this.scopes.find(item => item.id === id);
    return scope ? copyScope(scope) : null;
  }

  findAuthorized(candidate, accessMode = 'read', agentId = null) {
    if (!ACCESS_MODES.has(accessMode)) fail('Modo de acesso invalido.', 'INVALID_SCOPE');
    const absolute = lexicalPath(candidate);
    const key = pathKey(absolute);
    const matches = this.scopes.filter(scope => {
      if (scope.state !== 'active') return false;
      if (accessMode === 'write' && scope.accessMode !== 'write') return false;
      if (accessMode === 'read' && !['read', 'write'].includes(scope.accessMode)) return false;
      if (accessMode === 'execute') return false;
      if (scope.agentId && scope.agentId !== agentId) return false;
      const root = pathKey(scope.path);
      return key === root || key.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
    });
    matches.sort((left, right) => right.path.length - left.path.length || left.id.localeCompare(right.id));
    return matches.length ? copyScope(matches[0]) : null;
  }

  async authorize(input) {
    const pendingLoad = this._assertUsable();
    if (pendingLoad) await pendingLoad;
    if (!isPlainObject(input) || typeof input.path !== 'string' || !['read', 'write'].includes(input.accessMode) ||
        !ORIGINS.has(input.authorizationOrigin) || input.authorizationOrigin === 'migration') {
      fail('Autorizacao de escopo invalida.', 'INVALID_SCOPE');
    }
    const agentId = input.agentId || null;
    if (agentId !== null && (typeof agentId !== 'string' || !ID_PATTERN.test(agentId))) {
      fail('Agente de escopo invalido.', 'INVALID_SCOPE');
    }
    const canonical = await this.pathValidator(input.path);
    if (input.accessMode === 'write' && this.protectedPaths.some(protectedPath =>
      inside(protectedPath, canonical) || inside(canonical, protectedPath))) {
      fail('Escopo de escrita protege o armazenamento interno do ORION.', 'PROTECTED_SCOPE');
    }
    const existing = this.scopes.find(scope => pathKey(scope.path) === pathKey(canonical) &&
      scope.agentId === agentId && scope.authorizationOrigin === input.authorizationOrigin &&
      scope.accessMode === input.accessMode);
    if (existing && existing.state === 'active') return copyScope(existing);
    const timestamp = this.now();
    const actor = cleanString(input.actor || 'usuario', 256, { minimum: 1 });
    const reason = input.reason === undefined ? null : cleanString(input.reason, 500);
    const snapshot = this.scopes.map(copyScope);
    const previousVersion = this.version;
    let scope;
    if (existing) {
      existing.state = 'active';
      existing.audit = { ...existing.audit, updatedAt: timestamp, updatedBy: actor };
      if (reason) existing.audit.reason = reason;
      scope = existing;
    } else {
      if (this.scopes.length >= MAX_SCOPES) fail('Limite de escopos excedido.', 'LIMIT_EXCEEDED');
      scope = {
        id: crypto.randomUUID(),
        path: lexicalPath(canonical),
        accessMode: input.accessMode,
        createdAt: timestamp,
        authorizationOrigin: input.authorizationOrigin,
        state: 'active',
        agentId,
        audit: { createdAt: timestamp, createdBy: actor, ...(reason ? { reason } : {}) }
      };
      this.scopes.push(scope);
    }
    this.version += 1;
    this._notify();
    try {
      await this._enqueue(() => this._persist());
    } catch (error) {
      this.scopes = snapshot;
      this.version = previousVersion;
      this.durabilityError = error.message;
      this._notify();
      throw error;
    }
    return copyScope(scope);
  }

  async revoke(id, actor = 'usuario') {
    const pendingLoad = this._assertUsable();
    if (pendingLoad) await pendingLoad;
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) fail('Identificador de escopo invalido.', 'INVALID_SCOPE');
    const scope = this.scopes.find(item => item.id === id);
    if (!scope) fail('Escopo nao encontrado.', 'SCOPE_NOT_FOUND');
    if (scope.state === 'revoked') return copyScope(scope);
    const snapshot = this.scopes.map(copyScope);
    const previousVersion = this.version;
    const timestamp = this.now();
    scope.state = 'revoked';
    scope.audit = { ...scope.audit, updatedAt: timestamp, updatedBy: actor, revokedAt: timestamp, revokedBy: actor };
    this.version += 1;
    this._notify();
    try {
      await this._enqueue(() => this._persist());
    } catch (error) {
      this.scopes = snapshot;
      this.version = previousVersion;
      this.durabilityError = error.message;
      this._notify();
      throw error;
    }
    return copyScope(scope);
  }

  async syncVolumes(volumes) {
    const pendingLoad = this._assertUsable();
    if (pendingLoad) await pendingLoad;
    if (!Array.isArray(volumes) || volumes.length > MAX_SCOPES) fail('Lista de volumes invalida.', 'INVALID_SCOPE');
    let changed = false;
    const snapshot = this.scopes.map(copyScope);
    const previousVersion = this.version;
    const timestamp = this.now();
    for (const volume of volumes) {
      let canonical;
      try {
        canonical = await this.pathValidator(volume);
      } catch {
        continue;
      }
      if (typeof canonical !== 'string' || !path.isAbsolute(canonical) ||
          pathKey(canonical) === pathKey(path.parse(canonical).root)) continue;
      if (this.protectedPaths.some(protectedPath =>
        inside(protectedPath, canonical) || inside(canonical, protectedPath))) continue;
      const exists = this.scopes.some(scope => pathKey(scope.path) === pathKey(canonical) &&
        scope.authorizationOrigin === 'automatic-volume' && scope.agentId === null);
      if (exists) continue;
      if (this.scopes.length >= MAX_SCOPES) fail('Limite de escopos excedido.', 'LIMIT_EXCEEDED');
      this.scopes.push({
        id: crypto.randomUUID(),
        path: canonical,
        accessMode: 'read',
        createdAt: timestamp,
        authorizationOrigin: 'automatic-volume',
        state: 'active',
        agentId: null,
        audit: { createdAt: timestamp, createdBy: 'sistema', reason: 'Volume local descoberto pelo E1/E2' }
      });
      changed = true;
    }
    if (!changed) return false;
    this.version += 1;
    this._notify();
    try {
      await this._enqueue(() => this._persist());
    } catch (error) {
      this.scopes = snapshot;
      this.version = previousVersion;
      this.durabilityError = error.message;
      this._notify();
      throw error;
    }
    return true;
  }

  async close() {
    this.listeners.clear();
    await this.queue;
  }
}

module.exports = {
  ScopeStore,
  ScopeStoreError,
  SCHEMA_VERSION,
  MAX_SCOPES,
  ACCESS_MODES,
  lexicalPath,
  pathKey,
  inside
};
