'use strict';

// Diretórios de trabalho por conversa, mantidos apenas em memória.
// Cada conversa pode ter múltiplos diretórios ativos; get() preserva a
// compatibilidade devolvendo o diretório primário.
const path = require('node:path');
const fsSync = require('node:fs');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');

const MAX_PATH_LENGTH = 4096;
const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/i;
const DRIVE_PATH = /^[a-zA-Z]:[\\/]/;
const UNC_PATH = /^[\\/]{2}/;
const DEVICE_PATH = /^[\\/]{2}[.?][\\/]/;
const TRAILING_PUNCTUATION = /[\s.,;:!?)\]}'"`]+$/;

class WorkspaceSessionError extends Error {
  constructor(message, code = 'WORKSPACE_ERROR') {
    super(message);
    this.name = 'WorkspaceSessionError';
    this.code = code;
  }
}

function pathKey(value) {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function samePath(left, right) {
  return pathKey(left) === pathKey(right);
}

function inside(root, candidate) {
  const base = pathKey(root);
  const target = pathKey(candidate);
  if (target === base) return true;
  return target.startsWith(base.endsWith(path.sep) ? base : base + path.sep);
}

function normaliseConversation(conversationId) {
  if (conversationId === undefined || conversationId === null || conversationId === '') {
    return 'default';
  }
  if (typeof conversationId !== 'string' || !ID_PATTERN.test(conversationId)) {
    throw new WorkspaceSessionError('Identificador de conversa invalido.', 'INVALID_CONVERSATION');
  }
  return conversationId;
}

function assertLocalAbsolute(candidate) {
  if (typeof candidate !== 'string') {
    throw new WorkspaceSessionError('Envie um caminho absoluto local.', 'INVALID_PATH');
  }
  const value = candidate.trim();
  if (!value || value.length > MAX_PATH_LENGTH || value.includes('\0')) {
    throw new WorkspaceSessionError('Caminho absoluto invalido.', 'INVALID_PATH');
  }
  if (UNC_PATH.test(value) || DEVICE_PATH.test(value)) {
    throw new WorkspaceSessionError('Caminhos de rede e dispositivos especiais nao sao suportados.', 'INVALID_PATH');
  }
  if (!DRIVE_PATH.test(value)) {
    throw new WorkspaceSessionError(
      'Envie um caminho absoluto local, por exemplo D:\\Projetos ou C:\\Users\\nome\\projeto.',
      'INVALID_PATH'
    );
  }
  const resolved = path.resolve(value);
  const root = path.parse(resolved).root;
  if (samePath(root, resolved)) {
    throw new WorkspaceSessionError('A raiz do disco nao pode ser usada como diretorio de trabalho.', 'INVALID_PATH');
  }
  return resolved;
}

function copyWorkspace(workspace) {
  if (!workspace) return null;
  return {
    id: workspace.id,
    conversationId: workspace.conversationId,
    path: workspace.path,
    realPath: workspace.realPath,
    accessMode: workspace.accessMode === 'read' ? 'read' : 'write',
    state: 'active',
    activatedAt: workspace.activatedAt,
    previousPath: workspace.previousPath || null
  };
}

function isExistingDirectory(candidate) {
  try {
    return fsSync.statSync(candidate).isDirectory();
  } catch {
    return false;
  }
}

function trimDetectedPath(value) {
  let result = String(value || '').trim();
  // Preserve a trailing separator only when it is the path itself (C:\pasta\).
  result = result.replace(TRAILING_PUNCTUATION, (match) => match.includes(path.sep) ? match : '');
  return result.trim();
}

class WorkspaceSession {
  constructor(options = {}) {
    if (!options.accessPolicy || typeof options.accessPolicy.validateScopePath !== 'function') {
      throw new TypeError('AccessPolicy incompativel com o diretorio de trabalho.');
    }
    this.accessPolicy = options.accessPolicy;
    this.fs = options.fs || fs;
    this.now = typeof options.now === 'function' ? options.now : () => new Date().toISOString();
    this.protectedPaths = Array.isArray(options.protectedPaths)
      ? options.protectedPaths.filter(item => typeof item === 'string' && path.isAbsolute(item))
      : [];
    // Cada valor é { primary, workspaces: Map<pathKey, workspace> }.
    this.entries = new Map();
  }

  _bucket(conversationId) {
    let bucket = this.entries.get(conversationId);
    if (!bucket) {
      bucket = { primary: null, workspaces: new Map() };
      this.entries.set(conversationId, bucket);
    }
    return bucket;
  }

  _assertNotProtected(realPath) {
    if (this.protectedPaths.some(protectedPath => inside(protectedPath, realPath))) {
      throw new WorkspaceSessionError(
        'O armazenamento interno do ORION nao pode ser usado como diretorio de trabalho.',
        'PROTECTED_PATH'
      );
    }
  }

  async activate(conversationId, candidate, options = {}) {
    const key = normaliseConversation(conversationId);
    const accessMode = options.accessMode === 'read' ? 'read' : 'write';
    const lexical = assertLocalAbsolute(candidate);
    let realPath;
    try {
      realPath = await this.accessPolicy.validateScopePath(lexical);
    } catch (error) {
      throw new WorkspaceSessionError(
        'Nao foi possivel acessar esta pasta: ' + (error.message || 'caminho invalido ou inacessivel.'),
        error.code || 'INVALID_PATH'
      );
    }
    const resolvedReal = path.resolve(realPath);
    this._assertNotProtected(resolvedReal);
    let stat;
    try {
      stat = await this.fs.stat(resolvedReal);
    } catch {
      throw new WorkspaceSessionError('A pasta informada nao existe ou nao esta acessivel.', 'NOT_FOUND');
    }
    if (!stat.isDirectory()) {
      throw new WorkspaceSessionError('O caminho informado nao e uma pasta.', 'NOT_DIRECTORY');
    }
    const bucket = this._bucket(key);
    const workspaceKey = pathKey(resolvedReal);
    const previous = bucket.workspaces.get(workspaceKey) || null;
    const previousPrimary = bucket.primary;
    const workspace = {
      id: 'ws-' + crypto.createHash('sha256').update(key + '|' + workspaceKey).digest('hex').slice(0, 16),
      conversationId: key,
      path: resolvedReal,
      realPath: resolvedReal,
      accessMode,
      state: 'active',
      activatedAt: this.now(),
      previousPath: previous ? previous.path : (previousPrimary ? previousPrimary.path : null)
    };
    bucket.workspaces.set(workspaceKey, workspace);
    if (!bucket.primary || options.primary !== false) bucket.primary = workspace;
    const status = !previous ? 'activated' : samePath(previous.path, resolvedReal) ? 'unchanged' : 'switched';
    return { status, workspace: copyWorkspace(workspace), previous: copyWorkspace(previous) };
  }

  get(conversationId) {
    let key;
    try { key = normaliseConversation(conversationId); } catch { return null; }
    const bucket = this.entries.get(key);
    return bucket ? copyWorkspace(bucket.primary) : null;
  }

  list() {
    const seen = new Set();
    const result = [];
    for (const bucket of this.entries.values()) {
      for (const workspace of bucket.workspaces.values()) {
        const key = pathKey(workspace.path);
        if (seen.has(key)) continue;
        seen.add(key);
        result.push(copyWorkspace(workspace));
      }
    }
    return result;
  }

  listForConversation(conversationId) {
    let key;
    try { key = normaliseConversation(conversationId); } catch { return []; }
    const bucket = this.entries.get(key);
    return bucket ? [...bucket.workspaces.values()].map(copyWorkspace) : [];
  }

  isInside(workspace, candidate) {
    if (!workspace || typeof candidate !== 'string') return false;
    const lexical = path.resolve(candidate);
    return inside(workspace.path, lexical) || inside(workspace.realPath, lexical);
  }

  resolve(conversationId, candidate, accessMode = 'read') {
    if (accessMode !== 'read' && accessMode !== 'write') return null;
    let key;
    try { key = normaliseConversation(conversationId); } catch { return null; }
    const bucket = this.entries.get(key);
    if (!bucket || typeof candidate !== 'string' || !path.isAbsolute(candidate)) return null;
    for (const workspace of bucket.workspaces.values()) {
      if (accessMode === 'write' && workspace.accessMode !== 'write') continue;
      if (this.isInside(workspace, candidate)) return copyWorkspace(workspace);
    }
    return null;
  }

  clear(conversationId) {
    let key;
    try { key = normaliseConversation(conversationId); } catch { return false; }
    return this.entries.delete(key);
  }

  clearPath(conversationId, candidate) {
    let key;
    try { key = normaliseConversation(conversationId); } catch { return false; }
    const bucket = this.entries.get(key);
    if (!bucket || typeof candidate !== 'string') return false;
    const workspaceKey = pathKey(path.resolve(candidate));
    const removed = bucket.workspaces.get(workspaceKey);
    if (!removed) return false;
    bucket.workspaces.delete(workspaceKey);
    if (bucket.primary && pathKey(bucket.primary.path) === workspaceKey) {
      bucket.primary = [...bucket.workspaces.values()][0] || null;
    }
    return true;
  }

  clearAll() {
    this.entries.clear();
  }

  // Extrai um caminho absoluto local de uma mensagem de chat.
  // Aceita caminhos entre aspas (com espaços) e caminhos sem aspas,
  // escolhendo o maior prefixo existente para nao engolir a tarefa.
  detect(text) {
    if (typeof text !== 'string' || !text.trim()) return null;
    const quoted = /["'`]([A-Za-z]:[\\/][^"'`\r\n]+)["'`]/g;
    let match;
    while ((match = quoted.exec(text)) !== null) {
      const detected = trimDetectedPath(match[1]);
      if (!detected) continue;
      const rest = text.slice(match.index + match[0].length).trim();
      return {
        path: detected,
        rest,
        bare: rest.length === 0,
        quoted: true,
        index: match.index
      };
    }
    const loose = /(?:^|[\s("'])([A-Za-z]:[\\/][^\r\n"'`<>|?*]*)/g;
    while ((match = loose.exec(text)) !== null) {
      const start = match.index + match[0].indexOf(match[1]);
      const raw = trimDetectedPath(match[1]);
      if (!raw) continue;
      const tokens = raw.split(/\s+/).filter(Boolean);
      for (let count = tokens.length; count >= 1; count -= 1) {
        const probe = tokens.slice(0, count).join(' ');
        if (!isExistingDirectory(probe)) continue;
        const rest = text.slice(start + probe.length).trim();
        return { path: probe, rest, bare: rest.length === 0, quoted: false, index: start };
      }
      // Caminho inexistente: entrega o candidato para produzir um erro claro.
      const rest = text.slice(start + raw.length).trim();
      return { path: raw, rest, bare: rest.length === 0, quoted: false, index: start };
    }
    return null;
  }

  async activateFromText(conversationId, text) {
    const detected = this.detect(text);
    if (!detected) return { status: 'none', workspace: this.get(conversationId) };
    try {
      const result = await this.activate(conversationId, detected.path);
      return {
        ...result,
        bare: detected.bare,
        requestedPath: detected.path,
        taskText: detected.rest
      };
    } catch (error) {
      return {
        status: 'error',
        code: error.code || 'WORKSPACE_ERROR',
        error: error.message,
        requestedPath: detected.path,
        bare: detected.bare,
        workspace: this.get(conversationId)
      };
    }
  }
}

module.exports = {
  WorkspaceSession,
  WorkspaceSessionError,
  assertLocalAbsolute,
  normaliseConversation,
  pathKey,
  samePath,
  inside
};
