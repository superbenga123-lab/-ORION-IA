'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { McpHost } = require('./mcp-host.cjs');
const { discoverLocalVolumes } = require('./local-volumes.cjs');

function redactText(value) {
  let text = String(value === undefined || value === null ? '' : value);
  text = text.replace(/(Bearer\s+)[^\s"']+/gi, '$1[REDACTED]');
  text = text.replace(/\b(nvapi-[A-Za-z0-9._-]+|gsk_[A-Za-z0-9]+|AIza[A-Za-z0-9_-]+)\b/g, '[REDACTED]');
  text = text.replace(/\b(api[_-]?key|token|secret|password|authorization)\s*[:=]\s*([^\s"',;]+)/gi, '$1=[REDACTED]');
  return text.slice(0, 1500);
}

const READ_ONLY_TOOLS = Object.freeze([
  'filesystem_list_allowed_directories',
  'filesystem_list_directory',
  'filesystem_read_text_file',
  'filesystem_read_file',
  'filesystem_read_multiple_files',
  'filesystem_list_directory_with_sizes',
  'filesystem_directory_tree',
  'filesystem_search_files',
  'filesystem_get_file_info',
  'filesystem_read_media_file'
]);
const READ_ONLY_SET = new Set(READ_ONLY_TOOLS);
const BROKER_WRITE_TOOLS = Object.freeze([
  'filesystem_create_directory',
  'filesystem_create_file',
  'filesystem_edit_file',
  'filesystem_patch_file'
]);
const BROKER_NATIVE_TOOLS = Object.freeze([...BROKER_WRITE_TOOLS]);
const BROKER_NATIVE_SET = new Set(BROKER_NATIVE_TOOLS);
const MAX_EXECUTION_RECORDS = 200;

function executionResultHash(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

function executionPath(args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return null;
  if (typeof args.path === 'string') return args.path;
  if (Array.isArray(args.paths) && typeof args.paths[0] === 'string') return args.paths[0];
  return null;
}

function nativeTools() {
  const pathSchema = { type: 'string', minLength: 1, maxLength: 4096, description: 'Caminho absoluto local exato.' };
  const hashSchema = { type: 'string', pattern: '^[0-9a-fA-F]{64}$', description: 'SHA-256 esperado da versão lida.' };
  const textSchema = { type: 'string', maxLength: 8 * 1024 * 1024 };
  const object = (properties, required) => ({
    type: 'object', additionalProperties: false, properties, required
  });
  return [
    {
      tool: 'filesystem_create_directory', type: 'broker',
      permissions: { read: true, write: true, execute: false }, display_name: 'Criar diretório',
      definition: { type: 'function', function: {
        name: 'filesystem_create_directory',
        description: 'Cria diretórios aninhados dentro de um escopo de escrita, sem substituir conteúdos.',
        parameters: object({ path: pathSchema }, ['path'])
      } }
    },
    {
      tool: 'filesystem_create_file', type: 'broker',
      permissions: { read: true, write: true, execute: false }, display_name: 'Criar arquivo texto',
      definition: { type: 'function', function: {
        name: 'filesystem_create_file',
        description: 'Cria um arquivo texto sem sobrescrever. Se já existir, retorna conflito.',
        parameters: object({
          path: pathSchema, content: textSchema,
          encoding: { type: 'string', enum: ['utf8', 'utf16le'] }
        }, ['path', 'content'])
      } }
    },
    {
      tool: 'filesystem_edit_file', type: 'broker',
      permissions: { read: true, write: true, execute: false }, display_name: 'Editar arquivo texto',
      definition: { type: 'function', function: {
        name: 'filesystem_edit_file',
        description: 'Substitui um arquivo texto após validar o hash esperado; preserva BOM e quebras de linha.',
        parameters: object({ path: pathSchema, content: textSchema, expectedHash: hashSchema },
          ['path', 'content', 'expectedHash'])
      } }
    },
    {
      tool: 'filesystem_patch_file', type: 'broker',
      permissions: { read: true, write: true, execute: false }, display_name: 'Aplicar patch em arquivo texto',
      definition: { type: 'function', function: {
        name: 'filesystem_patch_file',
        description: 'Substitui um contexto textual único após validar o hash esperado, preservando BOM e quebras de linha.',
        parameters: object({
          path: pathSchema, expectedContext: textSchema, replacement: textSchema, expectedHash: hashSchema
        }, ['path', 'expectedContext', 'replacement', 'expectedHash'])
      } }
    },
  ];
}

class ToolBrokerError extends Error {
  constructor(message, code = 'BROKER_UNAVAILABLE') {
    super(message);
    this.name = 'ToolBrokerError';
    this.code = code;
  }
}

function scopeLabel(root) {
  const drive = /^([a-z]):\\$/i.exec(root);
  if (drive) return 'Unidade ' + drive[1].toUpperCase() + ':';
  return 'Repositorio ORION';
}

function normaliseRoots(roots, fallbackRoots) {
  const candidates = [...roots, ...fallbackRoots];
  const unique = [];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || !path.isAbsolute(candidate) || /^[\\/]{2}/.test(candidate)) continue;
    const resolved = path.resolve(candidate);
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (!unique.some(item => item.key === key)) unique.push({ key, path: resolved });
  }
  const filtered = unique.filter(item => !unique.some(other =>
    other.key !== item.key && item.key.startsWith(other.key.endsWith(path.sep) ? other.key : other.key + path.sep)
  ));
  return filtered.map(item => item.path);
}

function mapTool(tool) {
  if (!tool || typeof tool.name !== 'string' || !tool.name) return null;
  const name = 'filesystem_' + tool.name.replace(/^filesystem_/, '');
  if (!READ_ONLY_SET.has(name)) return null;
  return {
    tool: name,
    type: 'mcp',
    permissions: { read: true, write: false, execute: false },
    display_name: typeof tool.title === 'string' && tool.title.trim() ? tool.title.trim() : tool.name,
    definition: {
      type: 'function',
      function: {
        name,
        description: typeof tool.description === 'string' ? tool.description : '',
        parameters: tool.inputSchema && typeof tool.inputSchema === 'object'
          ? tool.inputSchema
          : { type: 'object', properties: {} }
      }
    }
  };
}

class ToolBroker {
  constructor(options = {}) {
    const {
      accessPolicy,
      scopeStore = null,
      workspaceSession = null,
      folderAccessManager = null,
      writeService = null,
      mcpEntry,
      mcpCwd,
      command = process.execPath,
      nodeEnv = {},
      discoverVolumes = discoverLocalVolumes,
      hostFactory,
      fallbackRoots = [],
      onActivity = null,
      logger = () => {},
      refreshIntervalMs = 15000,
      requestTimeoutMs = 30000,
      callTimeoutMs = 120000
    } = options;

    if (!accessPolicy || typeof accessPolicy.validateMcpToolCall !== 'function' ||
        typeof accessPolicy.setRoots !== 'function') {
      throw new TypeError('Politica de acesso incompativel com o ToolBroker.');
    }
    if (scopeStore && (typeof scopeStore.load !== 'function' || typeof scopeStore.syncVolumes !== 'function' ||
        typeof scopeStore.list !== 'function' || typeof scopeStore.findAuthorized !== 'function')) {
      throw new TypeError('Armazenamento de escopos incompativel com o ToolBroker.');
    }
    if (workspaceSession && (typeof workspaceSession.list !== 'function' ||
        typeof workspaceSession.get !== 'function' || typeof workspaceSession.isInside !== 'function')) {
      throw new TypeError('Diretorio de trabalho incompativel com o ToolBroker.');
    }
    if (scopeStore && workspaceSession) {
      throw new TypeError('Use o diretorio de trabalho em memoria ou o armazenamento legado, nao ambos.');
    }
    if (folderAccessManager && typeof folderAccessManager.assertAllowed !== 'function') {
      throw new TypeError('Gerenciador de pastas incompativel com o ToolBroker.');
    }
    if (writeService && ['createDirectory', 'createFile', 'editFile', 'patchFile']
      .some(method => typeof writeService[method] !== 'function')) {
      throw new TypeError('Servico de escrita incompativel com o ToolBroker.');
    }
    if (typeof mcpEntry !== 'string' || !path.isAbsolute(mcpEntry)) {
      throw new TypeError('Entrada MCP do ToolBroker invalida.');
    }
    if (typeof mcpCwd !== 'string' || !path.isAbsolute(mcpCwd)) {
      throw new TypeError('Diretorio MCP do ToolBroker invalido.');
    }
    if (!Number.isInteger(refreshIntervalMs) || refreshIntervalMs < 1000) {
      throw new TypeError('Intervalo de atualizacao do ToolBroker invalido.');
    }

    this.accessPolicy = accessPolicy;
    this.scopeStore = scopeStore;
    this.workspaceSession = workspaceSession;
    this.folderAccessManager = folderAccessManager;
    this.writeService = writeService;
    this.scopeVersion = -1;
    this.volumes = [];
    this.unsubscribeScopes = null;
    this.mcpEntry = mcpEntry;
    this.mcpCwd = mcpCwd;
    this.command = command;
    this.nodeEnv = nodeEnv;
    this.discoverVolumes = discoverVolumes;
    this.hostFactory = hostFactory || (hostOptions => new McpHost(hostOptions));
    this.fallbackRoots = fallbackRoots.filter(root => typeof root === 'string' && path.isAbsolute(root));
    this.onActivity = typeof onActivity === 'function' ? onActivity : null;
    this.logger = logger;
    this.refreshIntervalMs = refreshIntervalMs;
    this.requestTimeoutMs = requestTimeoutMs;
    this.callTimeoutMs = callTimeoutMs;
    this.host = null;
    this.roots = [];
    this.tools = [];
    this.state = 'idle';
    this.error = null;
    this.startPromise = null;
    this.refreshPromise = null;
    this.timer = null;
    this.stopped = false;
    this.noActiveScopes = false;
    this.executions = new Map();
    this.lastExecution = null;
  }

  _log(message) {
    try { this.logger(redactText(message)); } catch {}
  }

  _setState(state, error = null) {
    this.state = state;
    this.error = error ? redactText(error.message || error) : null;
  }

  _makeHost(roots) {
    return this.hostFactory({
      entry: this.mcpEntry,
      cwd: this.mcpCwd,
      roots,
      command: this.command,
      env: this.nodeEnv,
      logger: this.logger,
      requestTimeoutMs: this.requestTimeoutMs,
      callTimeoutMs: this.callTimeoutMs,
      onToolsChanged: () => { this.refreshTools().catch(() => {}); }
    });
  }

  _writesEnabled() {
    if (!this.writeService) return false;
    return typeof this.writeService.getStatus !== 'function' || this.writeService.getStatus().ready !== false;
  }

  _composeTools(mapped) {
    if (!this.writeService) return mapped;
    return [...mapped, ...nativeTools().filter(() => this._writesEnabled())];
  }

  _mapTools(rawTools) {
    const mapped = rawTools.map(mapTool).filter(Boolean);
    const names = new Set(mapped.map(tool => tool.tool));
    const missing = READ_ONLY_TOOLS.filter(name => !names.has(name));
    if (missing.length) {
      throw new ToolBrokerError(
        'Catalogo MCP incompleto. Ferramentas ausentes: ' + missing.join(', ') + '.',
        'BROKER_UNAVAILABLE'
      );
    }
    return mapped;
  }

  async _discoverRoots() {
    if (this.workspaceSession) {
      this.volumes = [];
      const active = this.workspaceSession.list()
        .map(workspace => workspace.path)
        .filter(candidate => fs.existsSync(candidate));
      // Sem diretorio ativo, o repositorio do ORION permanece apenas como
      // raiz inicial de leitura; ao ativar um caminho, ele vira a unica raiz.
      return normaliseRoots(active, active.length ? [] : this.fallbackRoots);
    }
    let discovered = [];
    try {
      discovered = await this.discoverVolumes({ logger: this.logger });
    } catch (error) {
      this._log('Falha ao descobrir unidades: ' + error.message);
    }
    if (!Array.isArray(discovered)) discovered = [];
    this.volumes = normaliseRoots(discovered, this.fallbackRoots);
    if (!this.scopeStore) return this.volumes;
    if (!this.scopeStore.loaded) await this.scopeStore.load();
    await this.scopeStore.syncVolumes(this.volumes);
    const active = this.scopeStore.list()
      .filter(scope => scope.state === 'active' && ['read', 'write'].includes(scope.accessMode))
      .map(scope => scope.path)
      .filter(candidate => fs.existsSync(candidate));
    return normaliseRoots(active, []);
  }

  async _startHost(roots) {
    this._setState('starting');
    const host = this._makeHost(roots);
    this.host = host;
    try {
      await host.start();
      const mapped = this._mapTools(await host.listTools());
      this.roots = roots;
      this.tools = this._composeTools(mapped);
      this.noActiveScopes = false;
      await this.accessPolicy.setRoots(roots);
      if (this.scopeStore) this.scopeVersion = this.scopeStore.version;
      this._setState('connected');
      this._log('ToolBroker conectado com ' + this.tools.length + ' ferramentas e ' + roots.length + ' escopos.');
      return mapped;
    } catch (error) {
      this.tools = [];
      this.roots = roots;
      try { await host.close(); } catch {}
      if (this.host === host) this.host = null;
      this._setState('error', error.message || 'Falha ao iniciar o servidor MCP.');
      throw new ToolBrokerError('Ferramentas indisponiveis: ' + (error.message || 'falha desconhecida'), 'BROKER_UNAVAILABLE');
    }
  }

  async _ensureHost() {
    if (this.stopped) throw new ToolBrokerError('Ferramentas encerradas com a aplicacao.', 'BROKER_UNAVAILABLE');
    if (this.refreshPromise) {
      try { await this.refreshPromise; } catch {}
    }
    if (this.state === 'connected' && this.host && this.scopeStore &&
        this.scopeStore.version !== this.scopeVersion) {
      await this.refreshScopes();
    }
    if (this.state === 'connected' && this.host) return;
    if (this.state === 'error') {
      throw new ToolBrokerError('Ferramentas indisponiveis: ' + this.error, 'BROKER_UNAVAILABLE');
    }
    if (this.startPromise) return this.startPromise;
    this.startPromise = (async () => {
      const roots = await this._discoverRoots();
      if (!roots.length) {
        this.noActiveScopes = true;
        this.tools = [];
        this._setState('error', 'Nenhum diretorio de trabalho ativo.');
        throw new ToolBrokerError('Ferramentas indisponiveis: nenhum diretorio de trabalho ativo.', 'BROKER_UNAVAILABLE');
      }
      await this.accessPolicy.setRoots(roots);
      await this._startHost(roots);
      this._startRefreshTimer();
    })();
    try {
      await this.startPromise;
    } finally {
      this.startPromise = null;
    }
  }

  async start() {
    await this._ensureHost();
    return this.getStatus();
  }

  _startRefreshTimer() {
    if (this.timer || this.refreshIntervalMs <= 0) return;
    this.timer = setInterval(() => {
      this.refreshScopes().catch(error => this._log('Atualizacao de escopos falhou: ' + error.message));
    }, this.refreshIntervalMs);
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  _sameRoots(left, right) {
    if (left.length !== right.length) return false;
    const key = value => process.platform === 'win32' ? value.toLowerCase() : value;
    const leftKeys = left.map(key).sort();
    const rightKeys = right.map(key).sort();
    return leftKeys.every((value, index) => value === rightKeys[index]);
  }

  async refreshScopes() {
    if (this.stopped || !['connected', 'error'].includes(this.state)) return false;
    if (this.refreshPromise) return this.refreshPromise;
    this.refreshPromise = (async () => {
      const roots = await this._discoverRoots();
      if (!roots.length) {
        const previous = this.host;
        this.host = null;
        this.tools = [];
        this.roots = [];
        this.noActiveScopes = true;
        if (this.scopeStore) this.scopeVersion = this.scopeStore.version;
        this._setState('error', 'Nenhum diretorio de trabalho ativo.');
        if (previous) { try { await previous.close(); } catch {} }
        return false;
      }
      if (this._sameRoots(roots, this.roots)) {
        if (this.scopeStore) this.scopeVersion = this.scopeStore.version;
        return false;
      }
      this._log('Escopos locais alterados. Reiniciando o host MCP.');
      const previous = this.host;
      this.host = null;
      this.tools = [];
      this._setState('starting');
      try { if (previous) await previous.close(); } catch {}
      try {
        await this.accessPolicy.setRoots(roots);
        await this._startHost(roots);
        this._startRefreshTimer();
        return true;
      } catch (error) {
        this._setState('error', error.message);
        throw error;
      }
    })();
    try {
      return await this.refreshPromise;
    } finally {
      this.refreshPromise = null;
    }
  }

  async refreshTools() {
    if (this.stopped || !this.host || !this.host.connected) return;
    try {
      this.tools = this._composeTools(this._mapTools(await this.host.listTools()));
    } catch (error) {
      this._log('Falha ao atualizar catalogo MCP: ' + error.message);
    }
  }

  async listTools() {
    try {
      await this._ensureHost();
    } catch (error) {
      if (!this.writeService || !this.noActiveScopes || this.stopped) throw error;
    }
    return this.tools.map(tool => ({ ...tool, permissions: { ...tool.permissions } }));
  }

  _scopeMessage(candidate) {
    const suffix = typeof candidate === 'string' && candidate.trim()
      ? ' Caminho solicitado: ' + candidate.trim().slice(0, 512) + '.'
      : '';
    return 'Acesso bloqueado pela politica de seguranca.' + suffix +
      ' Diretorio de trabalho ativo: ' + (this.roots.join(', ') || 'indisponivel') + '.';
  }

  _executionContext(context) {
    if (!context || typeof context !== 'object' || Array.isArray(context)) {
      throw new ToolBrokerError('Contexto de execucao invalido.', 'INVALID_REQUEST');
    }
    const agentId = context.agentId === undefined ? null : context.agentId;
    const conversationId = context.conversationId === undefined ? null : context.conversationId;
    if (agentId !== null && (typeof agentId !== 'string' ||
        !/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(agentId))) {
      throw new ToolBrokerError('Agente de execucao invalido.', 'INVALID_REQUEST');
    }
    if (conversationId !== null && (typeof conversationId !== 'string' ||
        !/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(conversationId))) {
      throw new ToolBrokerError('Conversa de execucao invalida.', 'INVALID_REQUEST');
    }
    return { agentId, conversationId };
  }

  async _executeNative(toolName, args, context) {
    if (!this.writeService || !BROKER_NATIVE_SET.has(toolName) || !this._writesEnabled()) {
      throw new ToolBrokerError('Ferramenta de escrita nao habilitada.', 'ACCESS_BLOCKED');
    }
    try { this._emit({ tool: toolName, state: 'running', agentId: context.agentId }); } catch {}
    try {
      const methods = {
        filesystem_create_directory: 'createDirectory',
        filesystem_create_file: 'createFile',
        filesystem_edit_file: 'editFile',
        filesystem_patch_file: 'patchFile'
      };
      const result = await this.writeService[methods[toolName]](args, context);
      if (!result.ok) {
        throw new ToolBrokerError(result.error.message, result.error.code);
      }
      try { this._emit({ tool: toolName, state: 'done', agentId: context.agentId }); } catch {}
      return JSON.stringify(result);
    } catch (error) {
      try { this._emit({ tool: toolName, state: 'error', error: redactText(error.message), agentId: context.agentId }); } catch {}
      if (error instanceof ToolBrokerError) throw error;
      throw new ToolBrokerError(error.message || 'Falha na operacao local.', 'WRITE_FAILED');
    }
  }

  _putExecution(record) {
    this.executions.set(record.id, record);
    this.lastExecution = { ...record };
    while (this.executions.size > MAX_EXECUTION_RECORDS) {
      const oldest = this.executions.keys().next().value;
      this.executions.delete(oldest);
    }
  }

  getExecution(id) {
    const record = this.executions.get(String(id || ''));
    return record ? { ...record } : null;
  }

  getExecutions(limit = 20) {
    const size = Number.isInteger(limit) && limit > 0 ? Math.min(limit, MAX_EXECUTION_RECORDS) : 20;
    return [...this.executions.values()].slice(-size).map(record => ({ ...record }));
  }

  async execute(toolName, args, context = {}) {
    const operationId = typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
    const record = {
      id: operationId,
      tool: String(toolName || 'desconhecida'),
      path: executionPath(args),
      state: 'running',
      ok: null,
      error: null,
      resultHash: null,
      startedAt: new Date().toISOString(),
      completedAt: null,
      agentId: context?.agentId ?? null,
      conversationId: context?.conversationId ?? null
    };
    this._putExecution(record);
    try {
      const result = await this._executeValidated(toolName, args, context);
      this._putExecution({
        ...record,
        state: 'done',
        ok: true,
        resultHash: executionResultHash(result),
        completedAt: new Date().toISOString()
      });
      return result;
    } catch (error) {
      this._putExecution({
        ...record,
        state: 'error',
        ok: false,
        error: redactText(error?.message || 'falha desconhecida'),
        completedAt: new Date().toISOString()
      });
      throw error;
    }
  }

  async _executeValidated(toolName, args, context = {}) {
    if (this.stopped) throw new ToolBrokerError('Ferramentas encerradas com a aplicacao.', 'BROKER_UNAVAILABLE');
    const executionContext = this._executionContext(context);
    if (BROKER_NATIVE_SET.has(toolName)) {
      return this._executeNative(toolName, args, executionContext);
    }
    await this._ensureHost();
    if (!READ_ONLY_SET.has(toolName)) {
      throw new ToolBrokerError('Ferramenta nao autorizada para leitura: ' + String(toolName), 'ACCESS_BLOCKED');
    }
    const shortName = toolName.slice('filesystem_'.length);
    const input = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
    let validated;
    try {
      validated = await this.accessPolicy.validateMcpToolCall(shortName, input);
    } catch (error) {
      if (error && error.code === 'ACCESS_BLOCKED') {
        const candidate = input.path || (Array.isArray(input.paths) ? input.paths[0] : null);
        throw new ToolBrokerError(this._scopeMessage(candidate), 'ACCESS_BLOCKED');
      }
      throw error;
    }
    if (this.workspaceSession) {
      const workspace = this.workspaceSession.get(executionContext.conversationId);
      if (!workspace) {
        throw new ToolBrokerError(
          'Nenhum diretorio de trabalho ativo nesta conversa. Envie um caminho absoluto no chat.',
          'SCOPE_REQUIRED'
        );
      }
      const candidates = Array.isArray(validated.paths)
        ? validated.paths
        : validated.path ? [validated.path] : [];
      for (const candidate of candidates) {
        if (!this.workspaceSession.isInside(workspace, candidate)) {
          throw new ToolBrokerError(this._scopeMessage(candidate), 'SCOPE_REQUIRED');
        }
      }
    }
    if (this.folderAccessManager) {
      const candidates = Array.isArray(validated.paths) ? validated.paths : validated.path ? [validated.path] : [];
      for (const candidate of candidates) {
        try {
          await this.folderAccessManager.assertAllowed(executionContext.conversationId, candidate, 'read', {
            ignoreConversation: executionContext.conversationId === null
          });
        } catch (error) {
          throw new ToolBrokerError(this._scopeMessage(candidate), 'SCOPE_REQUIRED');
        }
      }
    }
    if (this.scopeStore) {
      const candidates = Array.isArray(validated.paths) ? validated.paths : validated.path ? [validated.path] : [];
      for (const candidate of candidates) {
        if (!this.scopeStore.findAuthorized(candidate, 'read', executionContext.agentId)) {
          throw new ToolBrokerError(this._scopeMessage(candidate), 'SCOPE_REQUIRED');
        }
      }
    }

    try { this._emit({ tool: toolName, state: 'running' }); } catch {}
    try {
      const content = await this.host.callTool(shortName, validated);
      try { this._emit({ tool: toolName, state: 'done' }); } catch {}
      return content.length > 24000
        ? `${content.slice(0, 24000)}\n[Resultado truncado pelo ORION para preservar o contexto.]`
        : content;
    } catch (error) {
      const safeMessage = redactText(error.message || 'falha desconhecida');
      try { this._emit({ tool: toolName, state: 'error', error: safeMessage }); } catch {}
      if (error && error.code === 'TOOL_ERROR') {
        throw new ToolBrokerError('A ferramenta MCP recusou a consulta: ' + safeMessage, 'TOOL_ERROR');
      }
      throw new ToolBrokerError('Ferramentas indisponiveis: ' + safeMessage, 'BROKER_UNAVAILABLE');
    }
  }

  _emit(activity) {
    if (typeof this.onActivity === 'function') this.onActivity(activity);
  }

  getStatus() {
    const persisted = this.scopeStore ? this.scopeStore.list()
      .filter(scope => scope.state === 'active')
      .map(scope => ({
        id: scope.id,
        path: scope.path,
        label: scopeLabel(scope.path),
        accessMode: scope.accessMode,
        state: scope.state,
        agentId: scope.agentId,
        authorizationOrigin: scope.authorizationOrigin,
        createdAt: scope.createdAt
      })) : [];
    return {
      connected: this.state === 'connected' && Boolean(this.host),
      state: this.state,
      error: this.error,
      scopes: persisted.length ? persisted : this.roots.map(root => ({ path: root, label: scopeLabel(root) })),
      availableVolumes: this.volumes.map(root => ({ path: root, label: scopeLabel(root) })),
      scopeStore: this.scopeStore ? this.scopeStore.getStatus() : null,
      tools: this.tools.map(tool => ({
        tool: tool.tool,
        display_name: tool.display_name,
        permissions: { ...tool.permissions }
      })),
      count: this.tools.length,
      readOnly: !this._writesEnabled(),
      writeService: this.writeService ? this.writeService.getStatus() : null,
      executionCount: this.executions.size,
      lastExecution: this.lastExecution ? { ...this.lastExecution } : null
    };
  }

  async stop() {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.refreshPromise) {
      try { await this.refreshPromise; } catch {}
    }
    if (this.startPromise) {
      try { await this.startPromise; } catch {}
    }
    const host = this.host;
    this.host = null;
    this.tools = [];
    this.state = 'stopped';
    if (host) {
      try { await host.close(); } catch {}
    }
  }
}

module.exports = {
  ToolBroker, ToolBrokerError, READ_ONLY_TOOLS, BROKER_WRITE_TOOLS, BROKER_NATIVE_TOOLS,
  mapTool, normaliseRoots, scopeLabel
};
