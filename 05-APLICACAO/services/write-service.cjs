'use strict';

const fs = require('node:fs/promises');
const { constants: fsConstants } = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_PATH_LENGTH = 4096;
const HASH_PATTERN = /^[0-9a-f]{64}$/i;
const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|clock\$|com[1-9]|lpt[1-9]|conin\$|conout\$)(?:\.|$)/i;
const INTERNAL_NAMES = new Set(['.git', '.qoder', 'electron-user-data']);
const READ_FLAGS = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0) | (fsConstants.O_CLOEXEC || 0);
const WRITE_FLAGS = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL |
  (fsConstants.O_NOFOLLOW || 0) | (fsConstants.O_CLOEXEC || 0);
const MESSAGES = Object.freeze({
  INVALID_REQUEST: 'Solicitação de escrita inválida.',
  INVALID_PATH: 'Caminho absoluto inválido.',
  ACCESS_BLOCKED: 'Acesso bloqueado pela política local.',
  NOT_FOUND: 'Arquivo ou diretório indisponível.',
  CONFLICT: 'O arquivo já existe ou o contexto esperado não é único.',
  CONCURRENT_CHANGE: 'O arquivo mudou desde a leitura; atualize o hash e tente novamente.',
  SCOPE_REQUIRED: 'Esta operação exige um escopo ativo de leitura e escrita.',
  PROTECTED_PATH: 'O armazenamento interno do ORION não pode ser alterado pelo agente.',
  SENSITIVE_APPROVAL_REQUIRED: 'Este arquivo sensível exige autorização específica do usuário.',
  SENSITIVE_APPROVAL_DENIED: 'A autorização específica para o arquivo sensível foi negada.',
  WRITE_STORAGE_UNSAFE: 'A auditoria e os backups precisam ficar fora dos escopos de escrita.',
  LIMIT_EXCEEDED: 'O conteúdo excede o limite de escrita permitido.',
  INVALID_ENCODING: 'O arquivo não é um texto válido na codificação suportada.',
  VERIFY_FAILED: 'A gravação não pôde ser verificada; o backup foi preservado.',
  AUDIT_FAILED: 'A operação não foi auditada e não pode ser confirmada como sucesso.',
  FS_ERROR: 'Falha ao acessar o sistema de arquivos.',
  CLOSED: 'Serviço de escrita encerrado.'
});

class WriteError extends Error {
  constructor(code, details = {}) {
    super(MESSAGES[code]);
    this.name = 'WriteError';
    this.code = code;
    this.details = details;
  }
}

function fail(code, details) {
  throw new WriteError(code, details);
}

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertKeys(value, allowed, required = []) {
  if (!isPlainObject(value)) fail('INVALID_REQUEST');
  const allowedSet = new Set(allowed);
  const requiredSet = new Set(required);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !allowedSet.has(key) || !descriptor ||
        !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable) {
      fail('INVALID_REQUEST');
    }
  }
  for (const key of requiredSet) {
    if (!Object.hasOwn(value, key)) fail('INVALID_REQUEST');
  }
}

function cleanString(value, maximum, { minimum = 0, code = 'INVALID_REQUEST' } = {}) {
  if (typeof value !== 'string' || value.length < minimum || value.length > maximum ||
      /[\u0000-\u001f\u007f]/.test(value)) {
    fail(code);
  }
  return value;
}

function validComponent(name) {
  if (typeof name !== 'string' || !name || name.length > 255) return false;
  const normalized = name.normalize('NFKC');
  return normalized !== '.' && normalized !== '..' &&
    !/[\\/:\u0000-\u001f\u007f<>"|?*]/.test(normalized) &&
    !/[ .]$/.test(normalized) && !WINDOWS_DEVICE.test(normalized);
}

function sensitiveName(name) {
  const value = name.normalize('NFKC').toLowerCase().replace(/[ .]+$/g, '');
  return value === '.env' || value.startsWith('.env.') ||
    /^id_(?:rsa|ed25519|ecdsa|dsa)(?:[._-].*)?$/.test(value) ||
    /^\.?(?:credentials?|secrets?)(?:[._-].*)?$/.test(value) ||
    /\.(?:pem|key|pfx|p12)$/.test(value);
}

function parseAbsolutePath(value) {
  if (typeof value !== 'string' || !value || value.length > MAX_PATH_LENGTH ||
      /[\u0000-\u001f\u007f]/.test(value) || /^[\\/]{2}/.test(value)) {
    fail('INVALID_PATH');
  }
  if (process.platform === 'win32') {
    if (!/^[a-z]:[\\/]/i.test(value) || value.slice(2).includes(':')) fail('INVALID_PATH');
  } else if (!value.startsWith('/') || value.includes('\\') || value.includes(':')) {
    fail('INVALID_PATH');
  }
  const resolved = path.resolve(value);
  const root = path.parse(resolved).root;
  const components = resolved.slice(root.length).split(/[\\/]/).filter(Boolean);
  if (components.some(component => !validComponent(component))) fail('INVALID_PATH');
  return resolved;
}

function pathKey(value) {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function samePath(left, right) {
  return pathKey(left) === pathKey(right);
}

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative));
}

function sameIdentity(left, right) {
  return left.dev === right.dev && left.ino === right.ino;
}

function sameSnapshot(left, right) {
  return sameIdentity(left, right) && left.size === right.size && left.mtimeMs === right.mtimeMs;
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function assertHash(value) {
  if (typeof value !== 'string' || !HASH_PATTERN.test(value)) fail('INVALID_REQUEST');
  return value.toLowerCase();
}

function assertText(value) {
  if (typeof value !== 'string' || value.length > MAX_FILE_BYTES * 2 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    fail('INVALID_REQUEST');
  }
  if (typeof value.isWellFormed === 'function' && !value.isWellFormed()) fail('INVALID_ENCODING');
  return value;
}

function detectEncoding(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return { encoding: 'utf8', bom: Buffer.from([0xef, 0xbb, 0xbf]), offset: 3 };
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { encoding: 'utf16le', bom: Buffer.from([0xff, 0xfe]), offset: 2 };
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return { encoding: 'utf16be', bom: Buffer.from([0xfe, 0xff]), offset: 2 };
  }
  return { encoding: 'utf8', bom: Buffer.alloc(0), offset: 0 };
}

function decodeText(buffer) {
  const detected = detectEncoding(buffer);
  let content = buffer.subarray(detected.offset);
  if (detected.encoding === 'utf16be') {
    content = Buffer.from(content);
    if (content.length % 2 !== 0) fail('INVALID_ENCODING');
    content.swap16();
  }
  try {
    const decoder = new TextDecoder(detected.encoding === 'utf16le' ? 'utf-16le' : 'utf-8', {
      fatal: true,
      ignoreBOM: true
    });
    const text = decoder.decode(content);
    return { ...detected, text };
  } catch {
    fail('INVALID_ENCODING');
  }
}

function encodeText(text, encoding, bom) {
  if (encoding === 'utf16be') fail('INVALID_ENCODING');
  const content = Buffer.from(text, encoding === 'utf16le' ? 'utf16le' : 'utf8');
  return Buffer.concat([bom, content]);
}

function dominantNewline(text) {
  const counts = new Map([['\r\n', 0], ['\n', 0], ['\r', 0]]);
  for (const match of text.matchAll(/\r\n|\r|\n/g)) counts.set(match[0], counts.get(match[0]) + 1);
  let selected = null;
  let maximum = 0;
  for (const [newline, count] of counts) {
    if (count > maximum) {
      selected = newline;
      maximum = count;
    }
  }
  return selected;
}

function adaptNewlines(value, newline) {
  return newline ? value.replace(/\r\n|\r|\n/g, newline) : value;
}

function uniquePatch(text, context, replacement, newline) {
  const expected = adaptNewlines(context, newline);
  let offset = text.indexOf(expected);
  if (offset < 0) fail('CONFLICT');
  if (text.indexOf(expected, offset + 1) >= 0) fail('CONFLICT');
  return text.slice(0, offset) + adaptNewlines(replacement, newline) + text.slice(offset + expected.length);
}

function mapError(error) {
  if (error instanceof WriteError) return error;
  const code = error && error.code;
  if (code === 'ACCESS_BLOCKED' || code === 'EACCES' || code === 'EPERM' || code === 'ELOOP') {
    return new WriteError('ACCESS_BLOCKED');
  }
  if (code === 'NOT_FOUND' || code === 'ENOENT' || code === 'ENOTDIR' || code === 'ESTALE') {
    return new WriteError('NOT_FOUND');
  }
  if (code === 'LIMIT_EXCEEDED') return new WriteError('LIMIT_EXCEEDED');
  if (code === 'EEXIST') return new WriteError('CONFLICT');
  return new WriteError('FS_ERROR');
}

function failure(error) {
  const mapped = mapError(error);
  return {
    ok: false,
    error: { code: mapped.code, message: mapped.message },
    ...(mapped.details || {}),
    ...(mapped.committed === undefined ? {} : { committed: mapped.committed }),
    ...(mapped.partial === undefined ? {} : { partial: mapped.partial }),
    ...(mapped.recovered === undefined ? {} : { recovered: mapped.recovered })
  };
}

class WriteService {
  constructor(options = {}) {
    assertKeys(options, ['scopeStore', 'workspaceSession', 'folderAccessManager', 'protectedPaths', 'accessPolicy',
      'auditDirectory', 'recoveryDirectory', 'approveSensitiveFile', 'fs', 'maxFileBytes', 'now']);
    const hasWorkspace = options.workspaceSession !== undefined && options.workspaceSession !== null;
    if (hasWorkspace) {
      if (typeof options.workspaceSession.resolve !== 'function' ||
          typeof options.workspaceSession.list !== 'function' ||
          typeof options.workspaceSession.isInside !== 'function') {
        throw new TypeError('Diretório de trabalho inválido para o serviço de escrita.');
      }
    } else if (!options.scopeStore || typeof options.scopeStore.findAuthorized !== 'function' ||
        typeof options.scopeStore.list !== 'function') {
      throw new TypeError('ScopeStore inválido para o serviço de escrita.');
    }
    if (hasWorkspace && options.scopeStore) {
      throw new TypeError('Use o diretório de trabalho em memória ou o armazenamento legado, não ambos.');
    }
    if (options.folderAccessManager && typeof options.folderAccessManager.assertAllowed !== 'function') {
      throw new TypeError('Gerenciador de pastas inválido para o serviço de escrita.');
    }
    if (options.protectedPaths !== undefined && (!Array.isArray(options.protectedPaths) ||
        options.protectedPaths.some(item => typeof item !== 'string' || !path.isAbsolute(item)))) {
      throw new TypeError('Caminhos internos protegidos inválidos.');
    }
    if (!options.accessPolicy || typeof options.accessPolicy.inspectWriteTarget !== 'function') {
      throw new TypeError('AccessPolicy inválido para o serviço de escrita.');
    }
    if (typeof options.auditDirectory !== 'string' || typeof options.recoveryDirectory !== 'string') {
      throw new TypeError('Diretórios internos de auditoria e recuperação são obrigatórios.');
    }
    this.auditDirectory = parseAbsolutePath(options.auditDirectory);
    this.recoveryDirectory = parseAbsolutePath(options.recoveryDirectory);
    if (inside(this.auditDirectory, this.recoveryDirectory) ||
        inside(this.recoveryDirectory, this.auditDirectory)) {
      throw new TypeError('Auditoria e recuperação devem usar diretórios separados.');
    }
    if (options.approveSensitiveFile !== undefined && typeof options.approveSensitiveFile !== 'function') {
      throw new TypeError('Aprovador de arquivo sensível inválido.');
    }
    this.scopeStore = options.scopeStore || null;
    this.workspaceSession = options.workspaceSession || null;
    this.folderAccessManager = options.folderAccessManager || null;
    this.protectedPaths = options.protectedPaths || [];
    this.accessPolicy = options.accessPolicy;
    this.approveSensitiveFile = options.approveSensitiveFile || null;
    this.fs = options.fs || fs;
    this.maxFileBytes = options.maxFileBytes === undefined ? MAX_FILE_BYTES : options.maxFileBytes;
    if (!Number.isSafeInteger(this.maxFileBytes) || this.maxFileBytes < 1 || this.maxFileBytes > MAX_FILE_BYTES) {
      throw new RangeError('Limite de arquivo inválido.');
    }
    this.now = typeof options.now === 'function' ? options.now : () => new Date().toISOString();
    this.ready = false;
    this.closed = false;
    this.queues = new Map();
  }

  _assertOpen() {
    if (this.closed) fail('CLOSED');
  }

  getStatus() {
    return {
      ready: this.ready,
      closed: this.closed,
      auditDirectory: this.auditDirectory,
      recoveryDirectory: this.recoveryDirectory,
      maxFileBytes: this.maxFileBytes,
      pendingOperations: this.queues.size
    };
  }

  _context(input) {
    assertKeys(input, ['agentId', 'conversationId']);
    const agentId = input.agentId === undefined ? null : input.agentId;
    if (agentId !== null && (typeof agentId !== 'string' || !ID_PATTERN.test(agentId))) {
      fail('INVALID_REQUEST');
    }
    const conversationId = input.conversationId === undefined ? null : input.conversationId;
    if (conversationId !== null) cleanString(conversationId, 128, { minimum: 1 });
    return { agentId, conversationId };
  }

  _validate(operation, input) {
    if (operation === 'create_directory') {
      assertKeys(input, ['path'], ['path']);
      return { target: parseAbsolutePath(input.path) };
    }
    if (operation === 'create_file') {
      assertKeys(input, ['path', 'content', 'encoding'], ['path', 'content']);
      const encoding = input.encoding === undefined ? 'utf8' : input.encoding;
      if (encoding !== 'utf8' && encoding !== 'utf16le') fail('INVALID_REQUEST');
      const content = assertText(input.content);
      const bom = encoding === 'utf16le' ? Buffer.from([0xff, 0xfe]) : Buffer.alloc(0);
      const bytes = encodeText(content, encoding, bom);
      if (bytes.length > this.maxFileBytes) fail('LIMIT_EXCEEDED');
      return { target: parseAbsolutePath(input.path), content, encoding, bytes };
    }
    if (operation === 'edit_file') {
      assertKeys(input, ['path', 'content', 'expectedHash'], ['path', 'content', 'expectedHash']);
      return {
        target: parseAbsolutePath(input.path),
        content: assertText(input.content),
        expectedHash: assertHash(input.expectedHash)
      };
    }
    if (operation === 'patch_file') {
      assertKeys(input, ['path', 'expectedContext', 'replacement', 'expectedHash'],
        ['path', 'expectedContext', 'replacement', 'expectedHash']);
      return {
        target: parseAbsolutePath(input.path),
        expectedContext: assertText(input.expectedContext),
        replacement: assertText(input.replacement),
        expectedHash: assertHash(input.expectedHash)
      };
    }
    fail('INVALID_REQUEST');
  }

  async _ensureInternalDirectory(directory) {
    const absolute = parseAbsolutePath(directory);
    const root = path.parse(absolute).root;
    let current = root;
    const rootStat = await this.fs.lstat(root);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) fail('WRITE_STORAGE_UNSAFE');
    const components = absolute.slice(root.length).split(/[\\/]/).filter(Boolean);
    for (const component of components) {
      current = path.join(current, component);
      let stat;
      try {
        stat = await this.fs.lstat(current);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        try {
          await this.fs.mkdir(current);
        } catch (mkdirError) {
          if (mkdirError.code !== 'EEXIST') throw mkdirError;
        }
        stat = await this.fs.lstat(current);
      }
      if (!stat.isDirectory() || stat.isSymbolicLink()) fail('WRITE_STORAGE_UNSAFE');
      const real = await this.fs.realpath(current);
      if (!samePath(real, current)) fail('WRITE_STORAGE_UNSAFE');
    }
  }

  _activeWriteScopes() {
    if (this.workspaceSession) return this.workspaceSession.list();
    if (!this.scopeStore) return [];
    return this.scopeStore.list();
  }

  _allProtectedPaths() {
    return [
      ...(this.scopeStore && this.scopeStore.protectedPaths || []),
      ...this.protectedPaths,
      this.auditDirectory,
      this.recoveryDirectory
    ];
  }

  _assertStorageSafe() {
    const protectedPaths = this._allProtectedPaths();
    for (const scope of this._activeWriteScopes()) {
      if (scope.state !== 'active' || scope.accessMode !== 'write') continue;
      if (protectedPaths.some(internal => inside(internal, scope.path))) {
        fail('WRITE_STORAGE_UNSAFE');
      }
    }
  }

  async initialize() {
    this._assertOpen();
    if (this.ready) return this.getStatus();
    await this._ensureInternalDirectory(this.auditDirectory);
    await this._ensureInternalDirectory(this.recoveryDirectory);
    this._assertStorageSafe();
    this.ready = true;
    return this.getStatus();
  }

  async _scope(target, context = {}) {
    const ctx = typeof context === 'string' ? { agentId: context } : (context || {});
    if (this.folderAccessManager) {
      try {
        await this.folderAccessManager.assertAllowed(ctx.conversationId, target, 'write', {
          ignoreConversation: ctx.conversationId === undefined || ctx.conversationId === null,
          kind: 'any',
          allowMissing: true
        });
      } catch {
        fail('SCOPE_REQUIRED', {
          scopeRequest: { path: target, accessMode: 'write', agentId: ctx.agentId || null }
        });
      }
    }
    if (this.workspaceSession) {
      const workspace = this.workspaceSession.resolve(ctx.conversationId, target, 'write');
      if (!workspace) {
        fail('SCOPE_REQUIRED', {
          scopeRequest: { path: target, accessMode: 'write', agentId: ctx.agentId || null }
        });
      }
      return {
        id: workspace.id,
        path: workspace.path,
        accessMode: 'write',
        conversationId: workspace.conversationId
      };
    }
    let scope;
    try {
      scope = this.scopeStore.findAuthorized(target, 'write', ctx.agentId);
    } catch {
      fail('SCOPE_REQUIRED');
    }
    if (!scope) {
      fail('SCOPE_REQUIRED', {
        scopeRequest: { path: target, accessMode: 'write', agentId: ctx.agentId }
      });
    }
    return scope;
  }

  async _inspectFor(target, context, kind, allowMissing) {
    this._assertStorageSafe();
    const scope = await this._scope(target, context);
    const info = await this.accessPolicy.inspectWriteTarget(target, {
      scopePath: scope.path,
      kind,
      allowMissing
    });
    await this._scope(target, context);
    this._assertTargetProtected(target);
    return { scope, info };
  }

  _assertTargetProtected(target) {
    const root = path.parse(target).root;
    const components = target.slice(root.length).split(/[\\/]/).filter(Boolean);
    if (components.some(component => INTERNAL_NAMES.has(component.normalize('NFKC').toLowerCase()))) {
      fail('PROTECTED_PATH');
    }
    const protectedPaths = this._allProtectedPaths();
    if (protectedPaths.some(internal => inside(internal, target) || inside(target, internal))) {
      fail('PROTECTED_PATH');
    }
  }

  async _readFile(candidate, expectedStat = null) {
    const handle = await this.fs.open(candidate, READ_FLAGS);
    try {
      const before = await handle.stat();
      if (!before.isFile() || before.nlink > 1) fail('ACCESS_BLOCKED');
      if (before.size > this.maxFileBytes) fail('LIMIT_EXCEEDED');
      if (expectedStat && !sameIdentity(before, expectedStat)) fail('ACCESS_BLOCKED');
      if (expectedStat && (before.size !== expectedStat.size || before.mtimeMs !== expectedStat.mtimeMs)) {
        fail('CONCURRENT_CHANGE');
      }
      const buffer = Buffer.alloc(before.size + 1);
      let total = 0;
      while (total < buffer.length) {
        const read = await handle.read(buffer, total, buffer.length - total, total);
        if (!Number.isSafeInteger(read.bytesRead) || read.bytesRead < 0) fail('FS_ERROR');
        if (read.bytesRead === 0) break;
        total += read.bytesRead;
      }
      const after = await handle.stat();
      if (!sameIdentity(after, before)) fail('ACCESS_BLOCKED');
      if (total > this.maxFileBytes) fail('LIMIT_EXCEEDED');
      if (after.size !== before.size || after.mtimeMs !== before.mtimeMs || total !== after.size) {
        fail('CONCURRENT_CHANGE');
      }
      return { bytes: Buffer.from(buffer.subarray(0, total)), stat: after, hash: sha256(buffer.subarray(0, total)) };
    } finally {
      await handle.close();
    }
  }

  async _writeTemp(target, bytes, mode = 0o600) {
    const temporary = path.join(path.dirname(target), `.orion-${crypto.randomUUID()}.tmp`);
    let handle;
    try {
      handle = await this.fs.open(temporary, WRITE_FLAGS, mode);
      await handle.writeFile(bytes);
      if (mode !== undefined) await handle.chmod(mode);
      await handle.sync();
      await handle.close();
      handle = null;
      return temporary;
    } catch (error) {
      if (handle) await handle.close().catch(() => {});
      await this.fs.unlink(temporary).catch(() => {});
      throw error;
    }
  }

  async _writeBackup(operationId, target, bytes, hash) {
    await this._ensureInternalDirectory(this.recoveryDirectory);
    const backup = path.join(this.recoveryDirectory, `.orion-${operationId}.bak`);
    let handle;
    try {
      handle = await this.fs.open(backup, WRITE_FLAGS, 0o600);
      await handle.writeFile(bytes);
      await handle.sync();
      await handle.close();
      handle = null;
      const verified = await this._readFile(backup);
      if (!verified.bytes.equals(bytes) || verified.hash !== hash) fail('VERIFY_FAILED');
      return { path: backup, hash, sizeBytes: bytes.length };
    } catch (error) {
      if (handle) await handle.close().catch(() => {});
      await this.fs.unlink(backup).catch(() => {});
      throw error;
    }
  }

  async _audit(record) {
    if (!this.ready) fail('AUDIT_FAILED');
    await this._ensureInternalDirectory(this.auditDirectory);
    const timestamp = this.now();
    const safeRecord = {
      ...record,
      timestamp,
      auditDirectory: undefined,
      recoveryDirectory: undefined,
      content: undefined,
      expectedContext: undefined,
      replacement: undefined
    };
    for (const key of Object.keys(safeRecord)) {
      if (safeRecord[key] === undefined) delete safeRecord[key];
    }
    const line = Buffer.from(JSON.stringify(safeRecord) + '\n', 'utf8');
    if (line.length > 64 * 1024) fail('AUDIT_FAILED');
    const date = /^\d{4}-\d{2}-\d{2}/.test(timestamp) ? timestamp.slice(0, 10) : 'unknown';
    const file = path.join(this.auditDirectory, `writes-${date}.jsonl`);
    let existing = null;
    try {
      existing = await this.fs.lstat(file);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (existing && (!existing.isFile() || existing.isSymbolicLink())) fail('AUDIT_FAILED');
    if (existing && !samePath(await this.fs.realpath(file), file)) fail('AUDIT_FAILED');
    const handle = await this.fs.open(file, fsConstants.O_WRONLY | fsConstants.O_CREAT |
      fsConstants.O_APPEND | (fsConstants.O_NOFOLLOW || 0), 0o600);
    try {
      const before = await handle.stat();
      if (!before.isFile() || (existing && !sameIdentity(before, existing))) fail('AUDIT_FAILED');
      await handle.writeFile(line);
      await handle.sync();
      const after = await handle.stat();
      if (after.size < before.size + line.length) fail('AUDIT_FAILED');
    } finally {
      await handle.close();
    }
  }

  async _approveSensitive(target, operation, context, expectedHash) {
    if (!this.approveSensitiveFile) fail('SENSITIVE_APPROVAL_REQUIRED');
    let approved = false;
    try {
      approved = await this.approveSensitiveFile({
        path: target,
        operation,
        agentId: context.agentId,
        expectedHash: expectedHash || null
      });
    } catch {
      approved = false;
    }
    if (typeof approved !== 'boolean') approved = false;
    await this._audit({
      id: crypto.randomUUID(),
      operation: 'sensitive_authorization',
      path: target,
      agentId: context.agentId,
      conversationId: context.conversationId,
      outcome: approved ? 'approved' : 'denied',
      errorCode: approved ? null : 'SENSITIVE_APPROVAL_DENIED',
      committed: false
    });
    if (!approved) fail('SENSITIVE_APPROVAL_DENIED');
  }

  _withLock(target, operation) {
    const key = pathKey(target);
    const previous = this.queues.get(key) || Promise.resolve();
    const result = previous.then(operation, operation);
    const settled = result.then(() => undefined, () => undefined);
    this.queues.set(key, settled);
    void settled.then(() => {
      if (this.queues.get(key) === settled) this.queues.delete(key);
    });
    return result;
  }

  async _execute(operation, input, contextInput, work) {
    this._assertOpen();
    let context;
    let validated;
    try {
      context = this._context(contextInput);
      validated = this._validate(operation, input);
    } catch (error) {
      return failure(error);
    }
    await this.initialize();
    const operationId = crypto.randomUUID();
    return this._withLock(validated.target, async () => {
      let metadata = { committed: false };
      try {
        this._assertStorageSafe();
        metadata = await work(validated, context, operationId);
        await this._audit({
          id: operationId,
          operation,
          path: validated.target,
          scopeId: metadata.scopeId || null,
          agentId: context.agentId,
          conversationId: context.conversationId,
          outcome: metadata.unchanged ? 'unchanged' : 'success',
          committed: metadata.committed === true,
          created: metadata.created === true,
          unchanged: metadata.unchanged === true,
          previousHash: metadata.previousHash || null,
          resultHash: metadata.resultHash || null,
          sizeBytes: metadata.sizeBytes,
          backup: metadata.backup ? path.basename(metadata.backup) : null,
          encoding: metadata.encoding || null,
          sensitiveApproval: metadata.sensitiveApproval || null,
          createdDirectories: metadata.createdDirectories || null,
          recovered: metadata.recovered === true
        });
        const { backup, ...publicMetadata } = metadata;
        return {
          ok: true,
          ...publicMetadata,
          backup: backup ? path.basename(backup) : null,
          auditId: operationId
        };
      } catch (error) {
        const mapped = mapError(error);
        if (mapped.code === 'AUDIT_FAILED') {
          return failure(new WriteError('AUDIT_FAILED', { committed: metadata.committed === true }));
        }
        try {
          await this._audit({
            id: operationId,
            operation,
            path: validated.target,
            scopeId: metadata.scopeId || null,
            agentId: context.agentId,
            conversationId: context.conversationId,
            outcome: mapped.recovered ? 'recovered' : mapped.code === 'CONCURRENT_CHANGE' ? 'conflict' : 'failed',
            errorCode: mapped.code,
            committed: mapped.committed === true,
            partial: mapped.partial === true,
            recovered: mapped.recovered === true,
            previousHash: metadata.previousHash || null,
            resultHash: metadata.resultHash || null,
            backup: metadata.backup ? path.basename(metadata.backup) : null,
            sensitiveApproval: metadata.sensitiveApproval || null
          });
        } catch {
          return failure(new WriteError('AUDIT_FAILED', { committed: metadata.committed === true }));
        }
        return failure(mapped);
      }
    });
  }

  async createDirectory(input, context = {}) {
    return this._execute('create_directory', input, context, async (validated, context, operationId) => {
      const { target } = validated;
      let currentScope = await this._scope(target, context);
      let current = await this.accessPolicy.inspectWriteTarget(target, {
        scopePath: currentScope.path, kind: 'directory', allowMissing: true
      });
      await this._scope(target, context);
      this._assertTargetProtected(target);
      if (current.exists) return { scopeId: currentScope.id, unchanged: true, committed: false };
      if (current.sensitive) await this._approveSensitive(target, 'create_directory', context, null);
      const relative = path.relative(current.scopePath, target);
      const components = relative.split(/[\\/]/).filter(Boolean);
      let created = 0;
      let parent = current.scopePath;
      try {
        for (const component of components) {
          parent = path.join(parent, component);
          currentScope = await this._scope(parent, context);
          const info = await this.accessPolicy.inspectWriteTarget(parent, {
            scopePath: currentScope.path, kind: 'directory', allowMissing: true
          });
          await this._scope(parent, context);
          if (info.exists) continue;
          try {
            await this.fs.mkdir(parent);
          } catch (error) {
            if (error.code !== 'EEXIST') throw error;
          }
          const after = await this.accessPolicy.inspectWriteTarget(parent, {
            scopePath: currentScope.path, kind: 'directory', allowMissing: false
          });
          await this._scope(parent, context);
          if (!after.exists) fail('VERIFY_FAILED');
          created += 1;
        }
      } catch (error) {
        const mapped = mapError(error);
        mapped.partial = created > 0;
        throw mapped;
      }
      const final = await this.accessPolicy.inspectWriteTarget(target, {
        scopePath: currentScope.path, kind: 'directory', allowMissing: false
      });
      await this._scope(target, context);
      return {
        scopeId: currentScope.id,
        committed: created > 0,
        created: created > 0,
        createdDirectories: created,
        sensitiveApproval: current.sensitive ? 'approved' : null
      };
    });
  }

  async createFile(input, context = {}) {
    return this._execute('create_file', input, context, async (validated, context, operationId) => {
      const { target, bytes, encoding } = validated;
      const { scope, info } = await this._inspectFor(target, context, 'any', true);
      if (info.exists) fail('CONFLICT');
      if (info.sensitive) await this._approveSensitive(target, 'create_file', context, null);
      let temporary = null;
      let published = false;
      let publishedStat = null;
      try {
        temporary = await this._writeTemp(target, bytes);
        const before = await this._inspectFor(target, context, 'any', true);
        if (before.info.exists) fail('CONFLICT');
        try {
          await this.fs.link(temporary, target);
          published = true;
        } catch (error) {
          if (error.code === 'EEXIST') fail('CONFLICT');
          throw error;
        }
        publishedStat = await this.fs.lstat(target);
        await this.fs.unlink(temporary);
        temporary = null;
        const after = await this._inspectFor(target, context, 'file', false);
        const verified = await this._readFile(after.info.realPath, after.info.stat);
        if (verified.hash !== sha256(bytes) || !verified.bytes.equals(bytes)) fail('VERIFY_FAILED');
        return {
          scopeId: scope.id,
          committed: true,
          created: true,
          resultHash: verified.hash,
          sizeBytes: verified.bytes.length,
          encoding,
          sensitiveApproval: info.sensitive ? 'approved' : null
        };
      } catch (error) {
        const mapped = mapError(error);
        if (published && publishedStat) {
          try {
            const targetStat = await this.fs.lstat(target);
            if (sameIdentity(publishedStat, targetStat)) {
              await this.fs.unlink(target);
              mapped.committed = false;
              mapped.recovered = true;
            }
          } catch {
            mapped.committed = true;
          }
        }
        throw mapped;
      } finally {
        if (temporary) await this.fs.unlink(temporary).catch(() => {});
      }
    });
  }

  async _restoreBackup(target, backup, expectedWrittenHash, expectedOriginalHash, context) {
    const current = await this._inspectFor(target, context, 'file', false);
    void current;
    const latest = await this._readFile(target);
    if (latest.hash !== expectedWrittenHash) fail('VERIFY_FAILED');
    const original = await this._readFile(backup.path);
    if (original.hash !== expectedOriginalHash || original.hash !== backup.hash) fail('VERIFY_FAILED');
    const temporary = await this._writeTemp(target, original.bytes, latest.stat.mode & 0o777);
    try {
      const before = await this._inspectFor(target, context, 'file', false);
      void before;
      const recheck = await this._readFile(target);
      if (recheck.hash !== expectedWrittenHash) fail('CONCURRENT_CHANGE');
      await this.fs.rename(temporary, target);
      const restored = await this._readFile(target);
      if (restored.hash !== expectedOriginalHash) fail('VERIFY_FAILED');
    } finally {
      await this.fs.unlink(temporary).catch(() => {});
    }
  }

  async _replaceFile(validated, context, operationId, operation) {
    const { target, expectedHash } = validated;
    let current = await this._inspectFor(target, context, 'file', false);
    if (!current.info.exists) fail('NOT_FOUND');
    const original = await this._readFile(current.info.realPath, current.info.stat);
    if (original.hash !== expectedHash) fail('CONCURRENT_CHANGE');
    const decoded = decodeText(original.bytes);
    const newline = dominantNewline(decoded.text);
    const nextText = operation === 'edit_file'
      ? adaptNewlines(validated.content, newline)
      : uniquePatch(decoded.text, validated.expectedContext, validated.replacement, newline);
    const prepared = encodeText(nextText, decoded.encoding, decoded.bom);
    if (prepared.length > this.maxFileBytes) fail('LIMIT_EXCEEDED');
    const resultHash = sha256(prepared);
    const metadata = {
      scopeId: current.scope.id,
      previousHash: original.hash,
      resultHash,
      sizeBytes: prepared.length,
      encoding: decoded.encoding,
      committed: false
    };
    if (prepared.equals(original.bytes)) return { ...metadata, unchanged: true };
    if (current.info.sensitive) {
      await this._approveSensitive(target, operation, context, expectedHash);
      metadata.sensitiveApproval = 'approved';
    }
    current = await this._inspectFor(target, context, 'file', false);
    const recheck = await this._readFile(current.info.realPath, current.info.stat);
    if (recheck.hash !== original.hash) fail('CONCURRENT_CHANGE');
    const backup = await this._writeBackup(operationId, target, original.bytes, original.hash);
    metadata.backup = backup.path;
    let temporary = null;
    try {
      temporary = await this._writeTemp(target, prepared, original.stat.mode & 0o777);
      current = await this._inspectFor(target, context, 'file', false);
      const beforeReplace = await this._readFile(current.info.realPath, current.info.stat);
      if (beforeReplace.hash !== original.hash) fail('CONCURRENT_CHANGE');
      await this.fs.rename(temporary, target);
      temporary = null;
      metadata.committed = true;
      current = await this._inspectFor(target, context, 'file', false);
      const verified = await this._readFile(current.info.realPath, current.info.stat);
      if (verified.hash !== resultHash || !verified.bytes.equals(prepared)) fail('VERIFY_FAILED');
      return metadata;
    } catch (error) {
      const mapped = mapError(error);
      if (metadata.committed && (mapped.code === 'VERIFY_FAILED' || mapped.code === 'CONCURRENT_CHANGE')) {
        try {
          await this._restoreBackup(target, backup, resultHash, original.hash, context);
          mapped.committed = false;
          mapped.recovered = true;
        } catch (restoreError) {
          mapped.committed = true;
          mapped.recovered = false;
          mapped.details = { recoveryError: mapError(restoreError).code };
        }
      }
      throw mapped;
    } finally {
      if (temporary) await this.fs.unlink(temporary).catch(() => {});
    }
  }

  async editFile(input, context = {}) {
    return this._execute('edit_file', input, context, (validated, context, operationId) =>
      this._replaceFile(validated, context, operationId, 'edit_file'));
  }

  async patchFile(input, context = {}) {
    return this._execute('patch_file', input, context, (validated, context, operationId) =>
      this._replaceFile(validated, context, operationId, 'patch_file'));
  }

  requestScope(input, context = {}) {
    this._assertOpen();
    assertKeys(input, ['path', 'accessMode', 'reason'], ['path', 'accessMode']);
    if (input.accessMode !== 'read' && input.accessMode !== 'write') fail('INVALID_REQUEST');
    const request = {
      path: parseAbsolutePath(input.path),
      accessMode: input.accessMode,
      agentId: this._context(context).agentId,
      reason: input.reason === undefined ? null : cleanString(input.reason, 500)
    };
    return { ok: true, authorized: false, request };
  }

  async close() {
    this.closed = true;
    await Promise.allSettled([...this.queues.values()]);
    this.queues.clear();
  }
}

module.exports = {
  WriteService,
  WriteError,
  MAX_FILE_BYTES,
  sha256,
  detectEncoding,
  decodeText,
  encodeText,
  dominantNewline,
  uniquePatch
};
