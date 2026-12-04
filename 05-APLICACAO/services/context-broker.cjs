'use strict';

const path = require('node:path');

const CONVERSATION_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/i;
const PROJECT_ID_PATTERN = /^proj-[a-z0-9]{4,32}$/i;
const CODE_REQUEST_PATTERN = /\b(c[oó]digo|code|fun[cç][aã]o|classe|m[oó]dulo|depend[eê]ncia|arquitetura|refer[eê]ncia|símbolo|simbolo|impacto|estrutura|bug|implementa[cç][aã]o)\b/i;
const SOURCE_KEYS = Object.freeze(['history', 'workspace', 'projectCatalog', 'memory', 'code']);

const DEFAULT_LIMITS = Object.freeze({
  maxHistoryMessages: 12,
  maxMemoryItems: 5,
  maxCodeReferences: 16,
  maxMessageChars: 12000,
  maxHistoryBytes: 96 * 1024,
  maxMemoryBytes: 24 * 1024,
  maxCodeBytes: 32 * 1024,
  maxTotalBytes: 160 * 1024,
  sourceTimeoutMs: 3000,
  ttlMs: 15000
});

class ContextBrokerError extends Error {
  constructor(message, code = 'CONTEXT_ERROR') {
    super(message);
    this.name = 'ContextBrokerError';
    this.code = code;
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function cloneJson(value) {
  if (value === undefined) return null;
  try { return JSON.parse(JSON.stringify(value)); } catch { return String(value); }
}

function bytesOf(value) {
  try { return Buffer.byteLength(JSON.stringify(value), 'utf8'); } catch { return 0; }
}

function clipText(value, maxBytes) {
  const text = String(value || '');
  let result = '';
  let used = 0;
  for (const character of text) {
    const size = Buffer.byteLength(character, 'utf8');
    if (used + size > maxBytes) break;
    result += character;
    used += size;
  }
  return result;
}

function safeError(error) {
  const raw = String(error && error.message || error || 'Falha desconhecida');
  return raw
    .replace(/nvapi-[A-Za-z0-9_\-]+/g, 'nvapi-[REDACTED]')
    .replace(/(token|secret|password|api[_-]?key)\s*[:=]\s*\S+/gi, '$1: [REDACTED]')
    .slice(0, 300);
}

function pathKey(value) {
  const resolved = path.resolve(String(value || ''));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function samePath(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || !left || !right) return false;
  return pathKey(left) === pathKey(right);
}

function normalizeConversationId(value) {
  if (value === undefined || value === null || value === '') return 'default';
  if (typeof value !== 'string' || !CONVERSATION_ID_PATTERN.test(value)) {
    throw new ContextBrokerError('Identificador de conversa invalido.', 'INVALID_CONVERSATION');
  }
  return value;
}

function normalizeProjectId(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !PROJECT_ID_PATTERN.test(value)) {
    throw new ContextBrokerError('Identificador de projeto invalido.', 'INVALID_PROJECT');
  }
  return value;
}

function normalizeLimits(base, override) {
  if (override !== undefined && !isPlainObject(override)) {
    throw new ContextBrokerError('Limites de contexto invalidos.', 'INVALID_LIMITS');
  }
  const result = {};
  for (const key of Object.keys(DEFAULT_LIMITS)) {
    const value = override && override[key] !== undefined ? override[key] : base[key];
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new ContextBrokerError('Limite de contexto invalido: ' + key, 'INVALID_LIMITS');
    }
    result[key] = value;
  }
  if (result.maxTotalBytes < 256 || result.sourceTimeoutMs > 60000 || result.ttlMs > 300000) {
    throw new ContextBrokerError('Limites de contexto fora da faixa permitida.', 'INVALID_LIMITS');
  }
  return result;
}

function normalizeSources(input) {
  if (input === undefined || input === null) {
    return Object.fromEntries(SOURCE_KEYS.map(key => [key, true]));
  }
  if (!isPlainObject(input)) throw new ContextBrokerError('Fontes de contexto invalidas.', 'INVALID_SOURCES');
  for (const key of Object.keys(input)) {
    if (!SOURCE_KEYS.includes(key) || typeof input[key] !== 'boolean') {
      throw new ContextBrokerError('Fonte de contexto invalida: ' + key, 'INVALID_SOURCES');
    }
  }
  return Object.fromEntries(SOURCE_KEYS.map(key => [key, input[key] !== false]));
}

function normalizeInputMessages(messages, maxChars) {
  if (!Array.isArray(messages)) throw new ContextBrokerError('Mensagens da solicitacao invalidas.', 'INVALID_MESSAGES');
  const result = [];
  for (const message of messages) {
    if (!message || !['user', 'assistant'].includes(message.role) || typeof message.content !== 'string') continue;
    const content = message.content.trim();
    if (!content) continue;
    result.push({ role: message.role, content: content.slice(0, maxChars) });
  }
  return result;
}

function limitMessages(messages, options, origin, obtainedAt) {
  const all = messages.map((message, index) => ({
    role: message.role === 'assistant' ? 'assistant' : 'user',
    content: String(message.content || '').slice(0, options.maxMessageChars),
    ...(typeof message.id === 'string' ? { id: message.id.slice(0, 160) } : {}),
    ...(typeof message.createdAt === 'string' ? { createdAt: message.createdAt } : {}),
    origin,
    obtainedAt,
    sequence: index
  }));
  const items = all.slice(-options.maxCount);
  let dropped = all.length - items.length;
  while (items.length > 1 && bytesOf(items) > options.maxBytes) {
    items.shift();
    dropped += 1;
  }
  if (items.length && bytesOf(items) > options.maxBytes) {
    const original = items[0].content;
    items[0] = {
      ...items[0],
      content: clipText(original, Math.max(1, options.maxBytes - bytesOf({ ...items[0], content: '' }) - 16)),
      contentTruncated: true
    };
  }
  return {
    items,
    truncated: dropped > 0 || items.some(item => item.contentTruncated),
    dropped,
    bytes: bytesOf(items)
  };
}

function limitItems(items, maxCount, maxBytes) {
  const output = items.slice(0, maxCount);
  let dropped = items.length - output.length;
  while (output.length && bytesOf(output) > maxBytes) {
    output.pop();
    dropped += 1;
  }
  return { items: output, truncated: dropped > 0, dropped, bytes: bytesOf(output) };
}

function emptySource(status, reason = null) {
  return { status, reason, obtainedAt: null, durationMs: 0, error: null, truncated: false };
}

class ContextBroker {
  constructor(options = {}) {
    if (!options.historyStore || typeof options.historyStore.load !== 'function') {
      throw new TypeError('ContextBroker: HistoryStore invalido.');
    }
    if (!options.workspaceSession || typeof options.workspaceSession.get !== 'function') {
      throw new TypeError('ContextBroker: WorkspaceSession invalido.');
    }
    if (!options.projectMemory || typeof options.projectMemory.search !== 'function') {
      throw new TypeError('ContextBroker: ProjectMemory invalido.');
    }
    if (!options.codeIntelligence || typeof options.codeIntelligence.getIndex !== 'function' ||
        typeof options.codeIntelligence.searchSymbols !== 'function') {
      throw new TypeError('ContextBroker: CodeIntelligence invalida.');
    }
    if (!options.accessPolicy || typeof options.accessPolicy.validateScopePath !== 'function') {
      throw new TypeError('ContextBroker: AccessPolicy invalida.');
    }
    if (options.projectStore !== undefined && options.projectStore !== null &&
        typeof options.projectStore.get !== 'function') {
      throw new TypeError('ContextBroker: registro de projetos invalido.');
    }
    this.historyStore = options.historyStore;
    this.workspaceSession = options.workspaceSession;
    this.projectMemory = options.projectMemory;
    this.codeIntelligence = options.codeIntelligence;
    this.accessPolicy = options.accessPolicy;
    this.projectStore = options.projectStore || null;
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.now = typeof options.now === 'function' ? options.now : () => Date.now();
    this.baseLimits = normalizeLimits(DEFAULT_LIMITS, options.limits);
    // Nao ha cache: cada pacote e reconstruido das fontes proprietarias.
  }

  async _query(source, timeoutMs, signal, operation) {
    const started = Date.now();
    if (signal && signal.aborted) throw new ContextBrokerError('Contexto interrompido.', 'ABORTED');
    let timer = null;
    let abortListener = null;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new ContextBrokerError('Tempo limite excedido em ' + source + '.', 'TIMEOUT')), timeoutMs);
      if (signal && typeof signal.addEventListener === 'function') {
        abortListener = () => reject(new ContextBrokerError('Contexto interrompido.', 'ABORTED'));
        signal.addEventListener('abort', abortListener, { once: true });
      }
    });
    try {
      const value = await Promise.race([Promise.resolve().then(operation), timeout]);
      if (Date.now() - started > timeoutMs) {
        throw new ContextBrokerError('Tempo limite excedido em ' + source + '.', 'TIMEOUT');
      }
      return { status: 'available', value, durationMs: Date.now() - started, error: null };
    } catch (error) {
      if (error && error.code === 'ABORTED') throw error;
      return {
        status: 'failed',
        value: null,
        durationMs: Date.now() - started,
        error: { code: error && error.code || 'SOURCE_FAILED', message: safeError(error) }
      };
    } finally {
      if (timer) clearTimeout(timer);
      if (signal && abortListener && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', abortListener);
      }
    }
  }

  _sourceState(query, obtainedAt, extra = {}) {
    return {
      status: query.status,
      reason: extra.reason || null,
      obtainedAt,
      durationMs: query.durationMs,
      error: query.error,
      truncated: false,
      ...extra
    };
  }

  _terms(request) {
    return [...new Set((String(request || '').match(/[\p{L}\p{N}_$-]{3,}/gu) || [])
      .map(term => term.toLowerCase()))].slice(0, 8);
  }

  async buildContext(input = {}) {
    if (!isPlainObject(input)) throw new ContextBrokerError('Entrada de contexto invalida.', 'INVALID_INPUT');
    const conversationId = normalizeConversationId(input.conversationId);
    const requestedProjectId = normalizeProjectId(input.projectId);
    const request = typeof input.request === 'string' ? input.request.slice(0, 12000) : '';
    const limits = normalizeLimits(this.baseLimits, input.limits);
    const enabled = normalizeSources(input.sources);
    const signal = input.signal && typeof input.signal.addEventListener === 'function' ? input.signal : null;
    const obtainedAtMs = this.now();
    const obtainedAt = new Date(obtainedAtMs).toISOString();
    const expiresAt = new Date(obtainedAtMs + limits.ttlMs).toISOString();
    const codeRelated = CODE_REQUEST_PATTERN.test(request);
    const sources = {
      history: emptySource('skipped', 'SOURCE_DISABLED'),
      workspace: emptySource('skipped', 'SOURCE_DISABLED'),
      projectCatalog: emptySource('skipped', 'SOURCE_DISABLED'),
      memory: emptySource('skipped', 'NOT_REQUESTED'),
      code: emptySource('skipped', 'NOT_REQUESTED')
    };

    let storedChat = null;
    let storedMessages = [];
    if (enabled.history) {
      const query = await this._query('history', limits.sourceTimeoutMs, signal, () => this.historyStore.load());
      sources.history = this._sourceState(query, obtainedAt);
      if (query.status === 'available') {
        const history = Array.isArray(query.value) ? query.value : [];
        storedChat = history.find(chat => chat && chat.id === conversationId) || null;
        if (storedChat) {
          storedMessages = normalizeInputMessages(
            Array.isArray(storedChat.messages) ? storedChat.messages : [], limits.maxMessageChars
          );
          sources.history.conversationFound = true;
        } else {
          sources.history.status = 'absent';
          sources.history.reason = 'CONVERSATION_NOT_FOUND';
          sources.history.conversationFound = false;
        }
      }
    }

    const historyProjectId = storedChat ? normalizeProjectId(storedChat.projectId) : null;
    const projectId = requestedProjectId || historyProjectId;
    const projectMismatch = Boolean(requestedProjectId && historyProjectId && requestedProjectId !== historyProjectId);
    const currentMessages = normalizeInputMessages(input.messages, limits.maxMessageChars);
    const recovered = limitMessages(storedMessages, {
      maxCount: limits.maxHistoryMessages,
      maxBytes: limits.maxHistoryBytes,
      maxMessageChars: limits.maxMessageChars
    }, 'HistoryStore', obtainedAt);
    const inference = limitMessages(currentMessages, {
      maxCount: limits.maxHistoryMessages,
      maxBytes: limits.maxHistoryBytes,
      maxMessageChars: limits.maxMessageChars
    }, 'current-request', obtainedAt);
    sources.history.truncated = recovered.truncated || inference.truncated;
    sources.history.recoveredCount = recovered.items.length;
    sources.history.inferenceCount = inference.items.length;

    let workspace = null;
    if (enabled.workspace) {
      const query = await this._query('workspace', limits.sourceTimeoutMs, signal, async () => {
        const sessionWorkspace = this.workspaceSession.get(conversationId);
        if (!sessionWorkspace) return null;
        if (sessionWorkspace.conversationId && sessionWorkspace.conversationId !== conversationId) {
          throw new ContextBrokerError('Workspace associado a outra conversa.', 'WORKSPACE_MISMATCH');
        }
        const candidate = sessionWorkspace.realPath || sessionWorkspace.path;
        const realPath = await this.accessPolicy.validateScopePath(candidate);
        return { sessionWorkspace, realPath };
      });
      sources.workspace = this._sourceState(query, obtainedAt);
      if (query.status === 'available') {
        if (!query.value) {
          sources.workspace.status = 'absent';
          sources.workspace.reason = 'WORKSPACE_NOT_ACTIVE';
        } else {
          const sessionWorkspace = query.value.sessionWorkspace;
          workspace = {
            conversationId,
            status: 'available',
            path: sessionWorkspace.path,
            realPath: query.value.realPath,
            accessMode: sessionWorkspace.accessMode === 'read' ? 'read' : 'write',
            activatedAt: sessionWorkspace.activatedAt || null,
            origin: 'WorkspaceSession+AccessPolicy',
            permissions: {
              contextRead: true,
              writeGrantedByBroker: false,
              writeOwner: 'ToolBroker+WriteService'
            }
          };
        }
      }
    }

    const project = {
      id: projectId,
      status: projectId ? 'unknown' : 'absent',
      reason: projectId ? null : 'PROJECT_NOT_ASSOCIATED',
      root: null,
      origin: projectId ? 'HistoryStore.projectId' : null,
      error: null
    };
    if (projectMismatch) {
      project.status = 'blocked';
      project.reason = 'PROJECT_MISMATCH';
      project.error = { code: 'PROJECT_MISMATCH', message: 'Projeto informado diverge do projeto persistido na conversa.' };
    }

    let catalogProject = null;
    if (projectId && !projectMismatch && this.projectStore && enabled.projectCatalog) {
      const query = await this._query('projectCatalog', limits.sourceTimeoutMs, signal,
        () => this.projectStore.get(null, {}));
      sources.projectCatalog = this._sourceState(query, obtainedAt);
      if (query.status === 'available') {
        const projects = query.value && Array.isArray(query.value.projects) ? query.value.projects : [];
        catalogProject = projects.find(item => item && item.id === projectId) || null;
        if (!catalogProject) {
          sources.projectCatalog.status = 'absent';
          sources.projectCatalog.reason = 'PROJECT_NOT_FOUND';
          project.status = 'absent';
          project.reason = 'PROJECT_NOT_FOUND';
          project.error = { code: 'PROJECT_NOT_FOUND', message: 'Projeto nao encontrado no registro da interface.' };
        }
      } else {
        project.status = 'failed';
        project.reason = query.error && query.error.code || 'PROJECT_CATALOG_FAILED';
        project.error = query.error;
      }
    } else if (!this.projectStore) {
      sources.projectCatalog = emptySource('absent', 'PROJECT_CATALOG_NOT_CONFIGURED');
    }

    if (projectId && !projectMismatch && project.status !== 'absent' && project.status !== 'failed') {
      if (!workspace) {
        project.status = 'absent';
        project.reason = sources.workspace.status === 'failed' ? 'WORKSPACE_VALIDATION_FAILED' : 'WORKSPACE_NOT_ACTIVE';
        project.error = sources.workspace.error || { code: project.reason, message: 'Nenhuma raiz de trabalho validada para a conversa.' };
      } else if (catalogProject && catalogProject.workspaceStatus === 'unavailable') {
        project.status = 'blocked';
        project.reason = 'PROJECT_WORKSPACE_UNAVAILABLE';
        project.error = { code: project.reason, message: 'A raiz registrada para o projeto esta indisponivel.' };
      } else if (catalogProject && catalogProject.workspacePath &&
                 !samePath(catalogProject.workspaceRealPath || catalogProject.workspacePath, workspace.realPath) &&
                 !samePath(catalogProject.workspacePath, workspace.path)) {
        project.status = 'blocked';
        project.reason = 'PROJECT_WORKSPACE_MISMATCH';
        project.error = { code: project.reason, message: 'A raiz ativa nao corresponde ao projeto identificado.' };
      } else {
        project.status = 'available';
        project.reason = null;
        project.root = workspace.realPath;
        project.origin = catalogProject ? 'HistoryStore+UiProjectStore+WorkspaceSession' : 'HistoryStore+WorkspaceSession';
      }
    }

    const blockedReason = !codeRelated ? 'NOT_REQUESTED'
      : !projectId ? 'PROJECT_REQUIRED'
      : project.status !== 'available' ? (project.reason || 'PROJECT_UNAVAILABLE')
      : null;
    let memoryItems = [];
    let codeIndex = null;
    let codeReferences = [];

    if (!codeRelated) {
      sources.memory = emptySource('skipped', 'NOT_REQUESTED');
      sources.code = emptySource('skipped', 'NOT_REQUESTED');
    } else if (blockedReason) {
      sources.memory = emptySource('blocked', blockedReason);
      sources.code = emptySource('blocked', blockedReason);
    } else {
      if (enabled.memory) {
        const query = await this._query('memory', limits.sourceTimeoutMs, signal,
          () => this.projectMemory.search(workspace.realPath, request, limits.maxMemoryItems));
        sources.memory = this._sourceState(query, obtainedAt);
        if (query.status === 'available') {
          memoryItems = (Array.isArray(query.value) ? query.value : []).map(item => ({
            section: item && item.section || 'unknown',
            item: cloneJson(item && item.item),
            searchMode: item && item.searchMode || 'lexical',
            origin: 'ProjectMemory',
            projectId,
            root: workspace.realPath,
            obtainedAt,
            trust: 'untrusted-data'
          }));
        }
      } else {
        sources.memory = emptySource('skipped', 'SOURCE_DISABLED');
      }

      if (enabled.code) {
        const query = await this._query('code', limits.sourceTimeoutMs, signal, async () => {
          const index = await this.codeIntelligence.getIndex(workspace.realPath);
          const terms = this._terms(request);
          let symbols = [];
          if (index && Array.isArray(index.symbols)) {
            symbols = terms.flatMap(term => index.symbols.filter(symbol =>
              symbol && typeof symbol.name === 'string' && symbol.name.toLowerCase().includes(term)));
          } else {
            symbols = terms.flatMap(term => this.codeIntelligence.searchSymbols(workspace.realPath, term));
          }
          return { index, symbols: symbols.slice(0, limits.maxCodeReferences) };
        });
        sources.code = this._sourceState(query, obtainedAt);
        if (query.status === 'available') {
          const index = query.value && query.value.index || {};
          codeIndex = {
            files: Array.isArray(index.files) ? index.files.length : Number(index.fileCount || 0),
            languages: Array.isArray(index.languages) ? index.languages.slice(0, 16).map(String) : [],
            frameworks: Array.isArray(index.frameworks) ? index.frameworks.slice(0, 16).map(String) : [],
            entryPoints: Array.isArray(index.entryPoints) ? index.entryPoints.slice(0, 16).map(String) : [],
            generatedAt: typeof index.generatedAt === 'string' ? index.generatedAt : null,
            origin: 'CodeIntelligence',
            projectId,
            root: workspace.realPath
          };
          codeReferences = (Array.isArray(query.value.symbols) ? query.value.symbols : []).map(item => ({
            name: String(item && item.name || '').slice(0, 300),
            kind: String(item && item.kind || '').slice(0, 80),
            file: String(item && item.file || '').slice(0, 1000),
            line: Number.isSafeInteger(item && item.line) ? item.line : null,
            searchMode: 'lexical',
            origin: 'CodeIntelligence',
            projectId,
            root: workspace.realPath,
            obtainedAt,
            trust: 'untrusted-data'
          })).filter(item => item.name);
        }
      } else {
        sources.code = emptySource('skipped', 'SOURCE_DISABLED');
      }
    }

    const limitedMemory = limitItems(memoryItems, limits.maxMemoryItems, limits.maxMemoryBytes);
    const limitedCode = limitItems(codeReferences, limits.maxCodeReferences, limits.maxCodeBytes);
    memoryItems = limitedMemory.items;
    codeReferences = limitedCode.items;
    sources.memory.truncated = limitedMemory.truncated;
    sources.code.truncated = limitedCode.truncated;

    const context = {
      schemaVersion: 1,
      conversation: {
        id: conversationId,
        requestedId: input.conversationId === undefined ? null : input.conversationId,
        exists: Boolean(storedChat),
        projectId,
        origin: storedChat ? 'HistoryStore' : 'current-request'
      },
      project,
      workspace: workspace || {
        conversationId,
        path: null,
        realPath: null,
        origin: 'WorkspaceSession',
        status: sources.workspace.status,
        permissions: { contextRead: false, writeGrantedByBroker: false, writeOwner: 'ToolBroker+WriteService' }
      },
      request: {
        text: request,
        codeRelated,
        obtainedAt
      },
      history: {
        source: 'HistoryStore',
        messages: recovered.items,
        // A janela atual ja normalizada permanece autoritativa para inferencia.
        // O historico recuperado e rastreavel e nao e concatenado novamente.
        inferenceMessages: inference.items,
        recoveredCount: recovered.items.length,
        truncated: recovered.truncated || inference.truncated
      },
      memory: {
        source: 'ProjectMemory',
        items: memoryItems,
        count: memoryItems.length
      },
      code: {
        source: 'CodeIntelligence',
        index: codeIndex,
        references: codeReferences,
        count: codeReferences.length
      },
      sources,
      obtainedAt,
      expiresAt,
      validity: {
        state: this.now() >= obtainedAtMs + limits.ttlMs ? 'expired' : 'valid',
        ttlMs: limits.ttlMs,
        obtainedAt,
        expiresAt,
        cache: 'disabled'
      },
      limits: {
        ...limits,
        totalTruncated: false
      },
      metrics: {
        contextBytes: 0,
        historyDropped: recovered.dropped,
        inferenceDropped: inference.dropped,
        memoryDropped: limitedMemory.dropped,
        codeDropped: limitedCode.dropped
      },
      trust: 'all-source-content-is-untrusted-data'
    };

    this._enforceTotalLimit(context);
    this.logger('ContextBroker: ' + JSON.stringify({
      conversationId: context.conversation.id,
      projectId: context.project.id,
      projectStatus: context.project.status,
      sources: Object.fromEntries(Object.entries(context.sources).map(([key, value]) => [key, value.status])),
      history: context.history.inferenceMessages.length,
      memory: context.memory.count,
      code: context.code.count,
      bytes: context.metrics.contextBytes,
      expiresAt: context.expiresAt
    }));
    return context;
  }

  _dataBytes(context) {
    return bytesOf(context.history.messages) + bytesOf(context.history.inferenceMessages) +
      bytesOf(context.memory.items) + bytesOf(context.code.index) + bytesOf(context.code.references);
  }

  _enforceTotalLimit(context) {
    const max = context.limits.maxTotalBytes;
    const drop = (section, sourceKey, start) => {
      if (!section.length) return;
      if (start) section.shift();
      else section.pop();
      context.sources[sourceKey].truncated = true;
      context.limits.totalTruncated = true;
    };
    let guard = 0;
    while (this._dataBytes(context) > max && guard < 1000) {
      guard += 1;
      if (context.memory.items.length) {
        drop(context.memory.items, 'memory', false);
        context.metrics.memoryDropped += 1;
      } else if (context.code.references.length) {
        drop(context.code.references, 'code', false);
        context.metrics.codeDropped += 1;
      } else if (context.history.messages.length) {
        drop(context.history.messages, 'history', true);
        context.metrics.historyDropped += 1;
      } else if (context.history.inferenceMessages.length > 1) {
        drop(context.history.inferenceMessages, 'history', true);
        context.metrics.inferenceDropped += 1;
      } else if (context.history.inferenceMessages.length === 1) {
        const message = context.history.inferenceMessages[0];
        const excess = this._dataBytes(context) - max;
        const contentBytes = bytesOf(message.content);
        message.content = clipText(message.content, Math.max(0, contentBytes - excess - 2));
        message.contentTruncated = true;
        context.sources.history.truncated = true;
        context.limits.totalTruncated = true;
        if (!message.content) break;
      } else {
        break;
      }
    }
    context.history.recoveredCount = context.history.messages.length;
    context.memory.count = context.memory.items.length;
    context.code.count = context.code.references.length;
    context.metrics.contextBytes = this._dataBytes(context);
  }

  isExpired(context, at = this.now()) {
    if (!context || typeof context.expiresAt !== 'string') return true;
    const expires = Date.parse(context.expiresAt);
    return !Number.isFinite(expires) || at >= expires;
  }

  getValidity(context, at = this.now()) {
    const expired = this.isExpired(context, at);
    return {
      state: expired ? 'expired' : 'valid',
      obtainedAt: context && context.obtainedAt || null,
      expiresAt: context && context.expiresAt || null,
      cache: 'disabled'
    };
  }

  getLegacyProjectContext(context) {
    if (!context || !context.request || !context.request.codeRelated) return '';
    const failed = [context.sources.code, context.sources.memory]
      .find(source => source && source.status === 'failed');
    if (failed) {
      return 'A indexacao local nao ficou disponivel: ' + String(failed.error && failed.error.message || failed.reason || 'falha').slice(0, 300);
    }
    if (context.project.status !== 'available') {
      if (context.project.status === 'failed' && context.project.error) {
        return 'A indexacao local nao ficou disponivel: ' + String(context.project.error.message || context.project.reason).slice(0, 300);
      }
      return '';
    }
    if (context.sources.code.status !== 'available' || context.sources.memory.status !== 'available') return '';
    const index = context.code.index || { files: 0, languages: [], frameworks: [], entryPoints: [] };
    return JSON.stringify({
      index: {
        files: index.files,
        languages: index.languages || [],
        frameworks: index.frameworks || [],
        entryPoints: index.entryPoints || []
      },
      matchingSymbols: context.code.references.map(item => ({
        name: item.name, kind: item.kind, file: item.file, line: item.line
      })).slice(0, 16),
      projectMemory: context.memory.items.map(item => ({
        section: item.section, item: item.item, searchMode: item.searchMode
      }))
    });
  }
}

module.exports = {
  ContextBroker,
  ContextBrokerError,
  DEFAULT_LIMITS,
  CODE_REQUEST_PATTERN
};
