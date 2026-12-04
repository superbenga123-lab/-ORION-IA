'use strict';

// Gerenciador de diretórios autorizados pelo usuário.
// Toda validação de caminho é feita no processo principal; o renderer apenas
// apresenta o estado e solicita operações explícitas.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const SCHEMA_VERSION = 1;
const MAX_ENTRIES = 256;
const MAX_PATH_LENGTH = 4096;
const CONVERSATION_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/i;
const DRIVE_PATH = /^[a-zA-Z]:[\\/]/;
const UNC_PATH = /^[\\/]{2}/;
const DEVICE_PATH = /^[\\/]{2}[.?][\\/]/;
const DESTRUCTIVE_OPERATIONS = new Set(['delete', 'move']);
const TOKEN_TTL_MS = 120000;

class FolderAccessError extends Error {
  constructor(message, code = 'FOLDER_ACCESS_ERROR') {
    super(message);
    this.name = 'FolderAccessError';
    this.code = code;
  }
}

function fail(message, code) {
  throw new FolderAccessError(message, code);
}

function pathKey(value) {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' ||
    (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
}

function normaliseConversation(value) {
  if (value === undefined || value === null || value === '') return 'default';
  if (typeof value !== 'string' || !CONVERSATION_PATTERN.test(value)) {
    fail('Identificador de conversa inválido.', 'INVALID_CONVERSATION');
  }
  return value;
}

function assertLocalAbsolute(candidate) {
  if (typeof candidate !== 'string') fail('Informe um caminho absoluto local.', 'INVALID_PATH');
  const value = candidate.trim();
  if (!value || value.length > MAX_PATH_LENGTH || value.includes('\0')) {
    fail('Caminho absoluto inválido.', 'INVALID_PATH');
  }
  if (UNC_PATH.test(value) || DEVICE_PATH.test(value)) {
    fail('Caminhos de rede UNC e dispositivos especiais não são suportados.', 'INVALID_PATH');
  }
  if (!DRIVE_PATH.test(value)) {
    fail('Informe um caminho absoluto local, por exemplo D:\\Projetos.', 'INVALID_PATH');
  }
  const resolved = path.resolve(value);
  if (value.slice(2).includes(':')) fail('Caminho absoluto inválido.', 'INVALID_PATH');
  return resolved;
}

function isDriveRoot(candidate) {
  const resolved = path.resolve(candidate);
  return pathKey(resolved) === pathKey(path.parse(resolved).root);
}

function normalisePermissions(input, { allowDestructive = false } = {}) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  for (const key of Object.keys(source)) {
    if (!['read', 'write', 'destructive'].includes(key)) {
      fail('Permissão desconhecida: ' + key + '.', 'INVALID_PERMISSION');
    }
  }
  const permissions = {
    read: source.read === undefined ? true : Boolean(source.read),
    write: source.write === undefined ? false : Boolean(source.write),
    destructive: source.destructive === undefined ? false : Boolean(source.destructive)
  };
  if (permissions.destructive && !allowDestructive) {
    fail('Operações destrutivas exigem confirmação explícita.', 'CONFIRMATION_REQUIRED');
  }
  if (permissions.destructive && !permissions.write) {
    fail('Operações destrutivas exigem modo de escrita ativo.', 'INVALID_PERMISSION');
  }
  return permissions;
}

function copyEntry(entry) {
  if (!entry) return null;
  return {
    id: entry.id,
    path: entry.path,
    realPath: entry.realPath,
    name: entry.name,
    permissions: { ...entry.permissions },
    origin: entry.origin,
    authorizedAt: entry.authorizedAt,
    sessionId: entry.sessionId,
    conversationIds: [...entry.conversationIds],
    state: entry.state,
    availability: entry.availability,
    lastCheckedAt: entry.lastCheckedAt,
    revokedAt: entry.revokedAt
  };
}

function planKey(plan) {
  return crypto.createHash('sha256').update(JSON.stringify({
    operation: plan.operation,
    sources: plan.sources,
    destination: plan.destination || null,
    conversationId: plan.conversationId || null,
    reason: plan.reason || null
  })).digest('hex');
}

class FolderAccessManager {
  constructor(options = {}) {
    if (!options.file || typeof options.file !== 'string' || !path.isAbsolute(options.file)) {
      fail('Arquivo de diretórios autorizados inválido.', 'INVALID_CONFIG');
    }
    if (!options.accessPolicy || typeof options.accessPolicy.validateScopePath !== 'function' ||
        typeof options.accessPolicy.inspectWriteTarget !== 'function') {
      fail('AccessPolicy incompatível.', 'INVALID_CONFIG');
    }
    if (!options.workspaceSession || typeof options.workspaceSession.activate !== 'function' ||
        typeof options.workspaceSession.clearPath !== 'function') {
      fail('WorkspaceSession incompatível.', 'INVALID_CONFIG');
    }
    this.file = path.resolve(options.file);
    this.backupFile = this.file + '.previous';
    this.recoveryDirectory = typeof options.recoveryDirectory === 'string' && path.isAbsolute(options.recoveryDirectory)
      ? path.resolve(options.recoveryDirectory)
      : path.join(path.dirname(this.file), 'folder-access-recovery');
    this.accessPolicy = options.accessPolicy;
    this.workspaceSession = options.workspaceSession;
    this.protectedPaths = (Array.isArray(options.protectedPaths) ? options.protectedPaths : [])
      .filter(item => typeof item === 'string' && path.isAbsolute(item))
      .map(item => path.resolve(item));
    this.auditFile = typeof options.auditFile === 'string' && path.isAbsolute(options.auditFile)
      ? options.auditFile : null;
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.now = typeof options.now === 'function' ? options.now : () => new Date().toISOString();
    this.sessionId = typeof options.sessionId === 'string' && options.sessionId
      ? options.sessionId : crypto.randomUUID();
    this.entries = new Map();
    this.pending = new Map();
    this.tokens = new Map();
    this.listeners = new Set();
    this.persistEnabled = false;
    this.loaded = false;
  }

  _log(message) {
    try { this.logger(String(message)); } catch {}
  }

  _notify() {
    for (const listener of this.listeners) {
      try { listener(this.version()); } catch {}
    }
  }

  onChange(listener) {
    if (typeof listener !== 'function') fail('Ouvinte inválido.', 'INVALID_LISTENER');
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  version() {
    return [...this.entries.values()].reduce((sum, entry) => sum + 1, this.persistEnabled ? 1 : 0);
  }

  _assertNotProtected(realPath) {
    if (this.protectedPaths.some(protectedPath =>
      inside(protectedPath, realPath) || inside(realPath, protectedPath))) {
      fail('O armazenamento interno do ORION não pode ser autorizado como pasta de trabalho.', 'PROTECTED_PATH');
    }
  }

  async _validateDirectory(candidate) {
    const lexical = assertLocalAbsolute(candidate);
    const realPath = await this.accessPolicy.validateScopePath(lexical);
    this._assertNotProtected(realPath);
    let stat;
    try { stat = await fs.stat(realPath); } catch { fail('A pasta não existe ou não está acessível.', 'NOT_FOUND'); }
    if (!stat.isDirectory()) fail('O caminho informado não é uma pasta.', 'NOT_DIRECTORY');
    return { path: lexical, realPath };
  }

  async load() {
    if (this.loaded) return this.getStatus();
    this.loaded = true;
    let document = null;
    try {
      const text = await fs.readFile(this.file, 'utf8');
      document = JSON.parse(text);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        this._log('Falha ao ler diretórios autorizados: ' + error.message);
      }
    }
    if (document && document.schemaVersion === SCHEMA_VERSION && Array.isArray(document.entries)) {
      this.persistEnabled = Boolean(document.persistEnabled);
      for (const raw of document.entries) {
        if (!raw || typeof raw.id !== 'string' || typeof raw.path !== 'string') continue;
        const permissions = normalisePermissions(raw.permissions, { allowDestructive: true });
        const entry = {
          id: raw.id,
          path: path.resolve(raw.path),
          realPath: typeof raw.realPath === 'string' ? path.resolve(raw.realPath) : path.resolve(raw.path),
          name: typeof raw.name === 'string' && raw.name ? raw.name : path.basename(path.resolve(raw.path)),
          permissions,
          origin: typeof raw.origin === 'string' ? raw.origin : 'migration',
          authorizedAt: typeof raw.authorizedAt === 'string' ? raw.authorizedAt : this.now(),
          sessionId: typeof raw.sessionId === 'string' ? raw.sessionId : this.sessionId,
          conversationIds: Array.isArray(raw.conversationIds) ? raw.conversationIds.filter(item => typeof item === 'string') : [],
          state: raw.state === 'revoked' ? 'revoked' : 'active',
          availability: raw.availability === 'unavailable' ? 'unavailable' : 'available',
          lastCheckedAt: typeof raw.lastCheckedAt === 'string' ? raw.lastCheckedAt : null,
          revokedAt: typeof raw.revokedAt === 'string' ? raw.revokedAt : null
        };
        if (entry.state === 'active') this.entries.set(entry.id, entry);
      }
    }
    this._notify();
    return this.getStatus();
  }

  async _save() {
    if (!this.persistEnabled) return false;
    const document = {
      schemaVersion: SCHEMA_VERSION,
      persistEnabled: true,
      entries: [...this.entries.values()].map(copyEntry),
      updatedAt: this.now()
    };
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    try { await fs.copyFile(this.file, this.backupFile); } catch {}
    const temporary = this.file + '.tmp-' + process.pid;
    await fs.writeFile(temporary, JSON.stringify(document, null, 2) + '\n', 'utf8');
    await fs.rename(temporary, this.file);
    return true;
  }

  async _audit(event) {
    if (!this.auditFile) return;
    const line = JSON.stringify({ at: this.now(), event }) + '\n';
    try {
      await fs.mkdir(path.dirname(this.auditFile), { recursive: true });
      await fs.appendFile(this.auditFile, line, 'utf8');
    } catch (error) {
      this._log('Falha ao auditar operação de pasta: ' + error.message);
    }
  }

  async setPersistence(enabled) {
    await this.load();
    this.persistEnabled = enabled === true;
    await this._save();
    this._notify();
    return this.getStatus();
  }

  async refresh() {
    const results = [];
    for (const entry of this.entries.values()) {
      const previous = entry.availability;
      try {
        const validated = await this._validateDirectory(entry.path);
        entry.path = validated.path;
        entry.realPath = validated.realPath;
        entry.availability = 'available';
        entry.lastCheckedAt = this.now();
      } catch (error) {
        entry.availability = 'unavailable';
        entry.lastCheckedAt = this.now();
      }
      if (previous !== entry.availability) {
        this._notify();
        await this._audit({ type: 'availability', id: entry.id, availability: entry.availability });
      }
      results.push(copyEntry(entry));
    }
    return results;
  }

  list() {
    return [...this.entries.values()].map(copyEntry);
  }

  listActive() {
    return [...this.entries.values()]
      .filter(entry => entry.state === 'active' && entry.availability === 'available')
      .map(copyEntry);
  }

  get(id) {
    const entry = this.entries.get(id);
    return copyEntry(entry);
  }

  getStatus() {
    const entries = [...this.entries.values()];
    return {
      file: this.file,
      persistEnabled: this.persistEnabled,
      sessionId: this.sessionId,
      count: entries.length,
      activeCount: entries.filter(entry => entry.state === 'active').length,
      availableCount: entries.filter(entry => entry.availability === 'available' && entry.state === 'active').length
    };
  }

  async authorize(paths, options = {}) {
    await this.load();
    if (!Array.isArray(paths) || paths.length === 0 || paths.length > 32) {
      fail('Selecione entre 1 e 32 pastas.', 'INVALID_REQUEST');
    }
    if (options.persist === true) this.persistEnabled = true;
    const conversationId = options.conversationId === undefined
      ? null : normaliseConversation(options.conversationId);
    const origin = typeof options.origin === 'string' && options.origin
      ? options.origin : 'user-picker';
    if (!['user-picker', 'typed-path', 'migration'].includes(origin)) {
      fail('Origem de autorização inválida.', 'INVALID_REQUEST');
    }
    const requestedPermissions = normalisePermissions(options.permissions, { allowDestructive: false });
    const results = [];
    for (const candidate of paths) {
      if (requestedPermissions.write && isDriveRoot(candidate)) {
        fail('A raiz da unidade não pode receber permissão de escrita.', 'PROTECTED_PATH');
      }
      const validated = await this._validateDirectory(candidate);
      const key = pathKey(validated.realPath);
      const existing = [...this.entries.values()].find(entry => pathKey(entry.realPath) === key);
      let entry = existing;
      if (!entry) {
        if (this.entries.size >= MAX_ENTRIES) fail('Limite de diretórios autorizados excedido.', 'LIMIT_EXCEEDED');
        if (requestedPermissions.write && isDriveRoot(validated.path)) {
          fail('A raiz da unidade não pode receber permissão de escrita.', 'PROTECTED_PATH');
        }
        entry = {
          id: crypto.randomUUID(),
          path: validated.path,
          realPath: validated.realPath,
          name: path.basename(validated.realPath) || validated.realPath,
          permissions: { ...requestedPermissions },
          origin,
          authorizedAt: this.now(),
          sessionId: this.sessionId,
          conversationIds: [],
          state: 'active',
          availability: 'available',
          lastCheckedAt: this.now(),
          revokedAt: null
        };
        this.entries.set(entry.id, entry);
      } else {
        if (entry.state !== 'active') {
          entry.state = 'active';
          entry.revokedAt = null;
        }
        entry.permissions = { ...entry.permissions, ...requestedPermissions };
        entry.availability = 'available';
        entry.lastCheckedAt = this.now();
      }
      if (conversationId && !entry.conversationIds.includes(conversationId)) {
        entry.conversationIds.push(conversationId);
      }
      if (conversationId) {
        await this.workspaceSession.activate(conversationId, entry.path, {
          accessMode: entry.permissions.write ? 'write' : 'read'
        });
      }
      await this._audit({ type: 'authorize', id: entry.id, path: entry.path, origin });
      results.push(copyEntry(entry));
    }
    await this._save();
    this._notify();
    return results;
  }

  async activate(conversationId, ids, options = {}) {
    await this.load();
    const key = normaliseConversation(conversationId);
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 32) {
      fail('Informe ao menos um diretório autorizado.', 'INVALID_REQUEST');
    }
    const activated = [];
    for (const id of ids) {
      const entry = this.entries.get(id);
      if (!entry || entry.state !== 'active') fail('Diretório autorizado não encontrado.', 'NOT_FOUND');
      if (entry.availability !== 'available') {
        fail('A pasta ' + entry.path + ' não está disponível.', 'UNAVAILABLE');
      }
      if (!entry.conversationIds.includes(key)) entry.conversationIds.push(key);
      await this.workspaceSession.activate(key, entry.path, {
        accessMode: entry.permissions.write ? 'write' : 'read',
        primary: activated.length === 0 && options.primary !== false
      });
      activated.push(copyEntry(entry));
    }
    await this._save();
    await this._audit({ type: 'activate', conversationId: key, ids });
    this._notify();
    return activated;
  }

  async setPermissions(id, permissions, options = {}) {
    await this.load();
    const entry = this.entries.get(id);
    if (!entry || entry.state !== 'active') fail('Diretório autorizado não encontrado.', 'NOT_FOUND');
    const next = normalisePermissions(permissions, { allowDestructive: options.confirmed === true });
    if ((next.write || next.destructive) && isDriveRoot(entry.path)) {
      fail('A raiz da unidade não pode receber permissão de escrita.', 'PROTECTED_PATH');
    }
    this._assertNotProtected(entry.realPath);
    entry.permissions = next;
    for (const conversationId of entry.conversationIds) {
      await this.workspaceSession.activate(conversationId, entry.path, {
        accessMode: next.write ? 'write' : 'read',
        primary: false
      });
    }
    await this._save();
    await this._audit({ type: 'permissions', id, permissions: next });
    this._notify();
    return copyEntry(entry);
  }

  async revoke(id) {
    await this.load();
    const entry = this.entries.get(id);
    if (!entry) fail('Diretório autorizado não encontrado.', 'NOT_FOUND');
    if (entry.state === 'revoked') return copyEntry(entry);
    for (const conversationId of entry.conversationIds) {
      await this.workspaceSession.clearPath(conversationId, entry.path);
    }
    entry.state = 'revoked';
    entry.revokedAt = this.now();
    entry.permissions = { read: false, write: false, destructive: false };
    entry.conversationIds = [];
    await this._save();
    await this._audit({ type: 'revoke', id, path: entry.path });
    this._notify();
    return copyEntry(entry);
  }

  async check(id) {
    await this.load();
    const entry = this.entries.get(id);
    if (!entry) fail('Diretório autorizado não encontrado.', 'NOT_FOUND');
    try {
      const validated = await this._validateDirectory(entry.path);
      entry.path = validated.path;
      entry.realPath = validated.realPath;
      entry.availability = 'available';
    } catch (error) {
      entry.availability = 'unavailable';
    }
    entry.lastCheckedAt = this.now();
    await this._save();
    this._notify();
    return copyEntry(entry);
  }

  async assertAllowed(conversationId, candidate, operation, options = {}) {
    await this.load();
    if (!['read', 'write', 'destructive'].includes(operation)) {
      fail('Operação desconhecida.', 'INVALID_REQUEST');
    }
    const key = normaliseConversation(conversationId);
    const lexical = assertLocalAbsolute(candidate);
    const matches = [...this.entries.values()]
      .filter(entry => entry.state === 'active' && entry.availability === 'available')
      .filter(entry => entry.permissions[operation] === true)
      .filter(entry => entry.conversationIds.includes(key) || options.ignoreConversation === true)
      .filter(entry => inside(entry.path, lexical) || inside(entry.realPath, lexical))
      .sort((left, right) => right.path.length - left.path.length);
    if (!matches.length) {
      fail('Acesso bloqueado: o caminho não está autorizado para esta operação.', 'ACCESS_BLOCKED');
    }
    const entry = matches[0];
    let info;
    try {
      info = await this.accessPolicy.inspectWriteTarget(lexical, {
        scopePath: entry.realPath,
        kind: options.kind || 'any',
        allowMissing: options.allowMissing === true
      });
    } catch (error) {
      fail('Acesso bloqueado: ' + (error.message || 'caminho inseguro') + '.', 'ACCESS_BLOCKED');
    }
    if (!inside(entry.realPath, info.realPath)) {
      fail('Acesso bloqueado: o caminho real sai do escopo autorizado.', 'ACCESS_BLOCKED');
    }
    return { entry, info };
  }

  async planDestructive(plan) {
    await this.load();
    if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
      fail('Plano de operação inválido.', 'INVALID_REQUEST');
    }
    const operation = plan.operation;
    if (!DESTRUCTIVE_OPERATIONS.has(operation)) {
      fail('Operação destrutiva não suportada nesta versão.', 'UNSUPPORTED_OPERATION');
    }
    if (!Array.isArray(plan.sources) || plan.sources.length === 0 || plan.sources.length > 32) {
      fail('Informe de 1 a 32 arquivos de origem.', 'INVALID_REQUEST');
    }
    if (operation === 'move' && typeof plan.destination !== 'string') {
      fail('Informe o destino da movimentação.', 'INVALID_REQUEST');
    }
    for (const source of plan.sources) {
      await this.assertAllowed(plan.conversationId, source, 'destructive', { kind: 'file' });
    }
    if (operation === 'move') {
      await this.assertAllowed(plan.conversationId, plan.destination, 'destructive', {
        kind: 'file', allowMissing: true
      });
    }
    const id = crypto.randomUUID();
    const key = planKey(plan);
    const pending = {
      id,
      key,
      plan: {
        operation,
        sources: [...plan.sources],
        destination: typeof plan.destination === 'string' ? plan.destination : null,
        conversationId: normaliseConversation(plan.conversationId),
        reason: typeof plan.reason === 'string' ? plan.reason.slice(0, 500) : null
      },
      createdAt: this.now(),
      expiresAt: Date.now() + TOKEN_TTL_MS,
      confirmed: false
    };
    this.pending.set(id, pending);
    await this._audit({ type: 'destructive-plan', id, operation, sources: pending.plan.sources.length });
    return {
      id,
      operation,
      sources: pending.plan.sources,
      destination: pending.plan.destination,
      conversationId: pending.plan.conversationId,
      reason: pending.plan.reason,
      risk: 'alto',
      requiresConfirmation: true,
      expiresAt: pending.expiresAt
    };
  }

  confirmDestructive(id, approved) {
    const pending = this.pending.get(id);
    if (!pending) fail('Plano de operação não encontrado.', 'NOT_FOUND');
    if (Date.now() > pending.expiresAt) {
      this.pending.delete(id);
      fail('Plano de operação expirado.', 'EXPIRED');
    }
    if (approved !== true) {
      this.pending.delete(id);
      fail('Operação destrutiva cancelada pelo usuário.', 'CANCELLED');
    }
    pending.confirmed = true;
    const token = crypto.randomUUID();
    this.tokens.set(token, { pendingId: id, used: false, expiresAt: Date.now() + TOKEN_TTL_MS });
    return { token, expiresAt: Date.now() + TOKEN_TTL_MS };
  }

  async executeDestructive(token) {
    await this.load();
    const record = this.tokens.get(token);
    if (!record || record.used) fail('Token de confirmação inválido ou já utilizado.', 'INVALID_TOKEN');
    if (Date.now() > record.expiresAt) {
      this.tokens.delete(token);
      fail('Token de confirmação expirado.', 'EXPIRED');
    }
    const pending = this.pending.get(record.pendingId);
    if (!pending || !pending.confirmed) fail('Operação não foi confirmada.', 'CONFIRMATION_REQUIRED');
    for (const source of pending.plan.sources) {
      await this.assertAllowed(pending.plan.conversationId, source, 'destructive', { kind: 'file' });
    }
    if (pending.plan.operation === 'move') {
      await this.assertAllowed(pending.plan.conversationId, pending.plan.destination, 'destructive', {
        kind: 'file', allowMissing: true
      });
    }
    const results = [];
    for (const source of pending.plan.sources) {
      const backup = path.join(
        this.recoveryDirectory,
        crypto.createHash('sha256').update(source + this.now()).digest('hex').slice(0, 16) + '-' + path.basename(source)
      );
      await fs.mkdir(path.dirname(backup), { recursive: true });
      await fs.copyFile(source, backup);
      if (pending.plan.operation === 'delete') {
        await fs.rm(source, { force: true });
      } else {
        await fs.mkdir(path.dirname(pending.plan.destination), { recursive: true });
        await fs.copyFile(source, pending.plan.destination);
        await fs.rm(source, { force: true });
      }
      results.push({ source, backup, operation: pending.plan.operation });
      await this._audit({ type: 'destructive-execute', source, backup, operation: pending.plan.operation });
    }
    record.used = true;
    this.tokens.delete(token);
    this.pending.delete(pending.id);
    this._notify();
    return results;
  }

  async close() {
    await this._save();
    this.listeners.clear();
    this.pending.clear();
    this.tokens.clear();
  }
}

module.exports = {
  FolderAccessManager,
  FolderAccessError,
  SCHEMA_VERSION,
  DESTRUCTIVE_OPERATIONS,
  pathKey,
  inside
};
