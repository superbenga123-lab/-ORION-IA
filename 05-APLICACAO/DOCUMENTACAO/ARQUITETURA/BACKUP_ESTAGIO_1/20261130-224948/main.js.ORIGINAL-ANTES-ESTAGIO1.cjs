'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { app, BrowserWindow, ipcMain, shell, dialog, safeStorage, clipboard } = require('electron');

// Wrapper resiliente para console - previne crash por EPIPE (broken pipe)
// quando processo é lançado sem terminal anexado (via atalho)
const _originalConsoleWarn = console.warn;
const _originalConsoleError = console.error;

console.warn = function(...args) {
  try {
    _originalConsoleWarn.apply(console, args);
  } catch (err) {
    if (err.code !== 'EPIPE' && err.errno !== -32) throw err;
  }
};

console.error = function(...args) {
  try {
    _originalConsoleError.apply(console, args);
  } catch (err) {
    if (err.code !== 'EPIPE' && err.errno !== -32) throw err;
  }
};
const { ToolManager } = require('./src/main/services/tool-manager/index.cjs');
const { FilesystemTree } = require('./src/main/services/filesystem-tree.cjs');
const { WorkspaceSession } = require('../05-APLICACAO/services/workspace-session.cjs');
const { pathToFileURL } = require('node:url');
const { createRuntimeContext } = require('./src/main/services/runtime-context.cjs');
const {
  validateModelsDirectory,
  resolveConfiguredModelsDirectory,
  publicDirectoryView
} = require('./src/main/services/model-directory.cjs');
const APP_DIR = __dirname;
const runtimeContext = createRuntimeContext({
  isPackaged: app.isPackaged,
  appPath: app.getAppPath(),
  execPath: process.execPath,
  resourcesPath: process.resourcesPath,
  runtimeVersion: app.getVersion(),
  env: process.env
});
fs.mkdirSync(runtimeContext.dataRoot, { recursive: true });
app.setPath('userData', path.join(runtimeContext.dataRoot,
  runtimeContext.runtimeMode === 'DEVELOPMENT' ? '09-HISTORICO' : 'history', 'electron-user-data'));

const PROJECT_ROOT = runtimeContext.appRoot;
const PORT = 8081;
const SERVER_EXE = runtimeContext.runtimeMode === 'DEVELOPMENT'
  ? path.join(runtimeContext.resourcesRoot, 'llama.cpp', 'llama-b12681-bin-win-cpu-x64', 'llama-server.exe')
  : path.join(runtimeContext.resourcesRoot, 'llama.cpp', 'llama-server.exe');
const DEFAULT_MODELS_DIR = runtimeContext.runtimeMode === 'DEVELOPMENT'
  ? path.join(PROJECT_ROOT, '02-MODELOS')
  : path.join(runtimeContext.dataRoot, 'models');
// A preferencia de pasta e aplicada na inicializacao; trocas em tempo de execucao
// exigiriam reiniciar o servidor local e validar o modelo novamente.
let MODELS_DIR = DEFAULT_MODELS_DIR;
const DEFAULT_MODEL_ID = 'QWEN3-4B/Qwen3-4B-Q4_K_M.gguf';
const MCP_ENTRY = path.join(
  runtimeContext.resourcesRoot,
  runtimeContext.runtimeMode === 'DEVELOPMENT' ? 'mcp-filesystem' : path.join('03-MOTOR-IA', 'mcp-filesystem'), 'node_modules', '@modelcontextprotocol',
  'server-filesystem', 'dist', 'index.js'
);
const HISTORY_DIR = runtimeContext.runtimeMode === 'DEVELOPMENT' ? path.join(PROJECT_ROOT, '09-HISTORICO') : path.join(runtimeContext.dataRoot, 'history');
const CONFIG_DIR = runtimeContext.runtimeMode === 'DEVELOPMENT' ? path.join(PROJECT_ROOT, '07-CONFIGURACOES') : path.join(runtimeContext.dataRoot, 'config');
const LOG_DIR = runtimeContext.runtimeMode === 'DEVELOPMENT' ? path.join(PROJECT_ROOT, '13-LOGS') : path.join(runtimeContext.dataRoot, 'logs');
const TRASH_ROOT = path.join(runtimeContext.runtimeMode === 'DEVELOPMENT' ? PROJECT_ROOT : runtimeContext.dataRoot, '.orion', 'trash');
const HISTORY_FILE = path.join(HISTORY_DIR, 'conversas.json');
const SETTINGS_FILE = path.join(CONFIG_DIR, 'preferencias.json');
const UI_PROJECTS_FILE = path.join(CONFIG_DIR, 'projetos-interface.json');
const ATTACHMENT_ARCHIVE_DIR = path.join(runtimeContext.dataRoot, 'attachment-archives');
const AGENTS_FILE = path.join(CONFIG_DIR, 'agentes.json');
const CLOUD_PROVIDERS_FILE = path.join(CONFIG_DIR, 'provedores-nuvem.json');
const SERVER_LOG = path.join(LOG_DIR, 'orion-server.log');
const TOOL_REGISTRY_FILE = path.join(APP_DIR, 'config', 'tools', runtimeContext.runtimeMode === 'DEVELOPMENT'
  ? 'registry.json' : 'registry-installed.json');

// Preferencias exclusivas da shell PRO. PreferencesService persiste apenas as
// chaves que conhece; estas sao validadas e mescladas aqui, como surfaceTone.
const UI_SETTING_KEYS = Object.freeze([
  'theme', 'density', 'showTimes', 'showRoles', 'showToolActivity',
  'reducedMotion', 'confirmDestructive', 'autoFocusInput', 'showSuggestions'
]);
const activeChatControllers = new Map();

let mainWindow = null;
let activeModelPath = null;
let modelSwitchPromise = null;
let activeChatRequests = 0;
let modelWatcher = null;
let modelWatchTimer = null;
let serverStartState = 'idle';
let serverStartError = null;
let serverStartPromise = null;
const pendingApprovals = new Map();

const { LocalServerSupervisor } = require(app.isPackaged
  ? path.join(process.resourcesPath, '06-SERVIDOR-LOCAL', 'process-supervisor.cjs')
  : path.join(PROJECT_ROOT, '06-SERVIDOR-LOCAL', 'process-supervisor.cjs'));
const { AccessPolicy } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'access-policy.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'access-policy.cjs'));
const { AttachmentService } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'attachment-service.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'attachment-service.cjs'));
const { JsonStore } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'json-store.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'json-store.cjs'));
const { ModelCatalog } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'model-catalog.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'model-catalog.cjs'));
const { AgentRegistry } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'agent-registry.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'agent-registry.cjs'));
const { AgentDiscovery } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'agent-discovery.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'agent-discovery.cjs'));
const { PreferencesService } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'preferences-service.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'preferences-service.cjs'));
const { HistoryStore } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'history-store.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'history-store.cjs'));
const { McpGateway } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'mcp-gateway.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'mcp-gateway.cjs'));
const { ToolBroker } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'tool-broker.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'tool-broker.cjs'));
const { ChatService } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'chat-service.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'chat-service.cjs'));
const { CloudProviderService } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'cloud-provider-service.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'cloud-provider-service.cjs'));
const { LocalRuntimeController } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'local-runtime-controller.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'local-runtime-controller.cjs'));
const { ReasoningOrchestrator } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'reasoning-engine.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'reasoning-engine.cjs'));
const { DecisionEngine } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'decision-engine.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'decision-engine.cjs'));
const { MultiAgentCoordinator } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'multiagent-coordinator.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'multiagent-coordinator.cjs'));
const { ContextEvaluator } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'context-evaluator.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'context-evaluator.cjs'));
const { AdaptivePlanningEngine } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'adaptive-planning-engine.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'adaptive-planning-engine.cjs'));
const { AdaptivePlanningIntegration } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'adaptive-planning-integration.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'adaptive-planning-integration.cjs'));
const { ToolIntelligence } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'tool-intelligence.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'tool-intelligence.cjs'));
const { QualityIntelligence } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'quality-intelligence.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'quality-intelligence.cjs'));
const { WriteService } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'write-service.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'write-service.cjs'));
const { CodeIntelligence } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'code-intelligence.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'code-intelligence.cjs'));
const { ProjectMemory } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'project-memory.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'project-memory.cjs'));
const { ProjectExecutionManager } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'project-execution-manager.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'project-execution-manager.cjs'));
const { DynamicTaskPlanner } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'dynamic-task-planner.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'dynamic-task-planner.cjs'));
const { ExecutionSupervisor } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'execution-supervisor.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'execution-supervisor.cjs'));
const { FolderAccessManager } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'folder-access-manager.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'folder-access-manager.cjs'));
const { UiProjectStore } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'ui-project-store.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'ui-project-store.cjs'));
const { FolderAttachmentService } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'folder-attachment-service.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'folder-attachment-service.cjs'));
const { ProjectTrashService } = require(app.isPackaged
  ? path.join(process.resourcesPath, '05-APLICACAO', 'services', 'project-trash-service.cjs')
  : path.join(PROJECT_ROOT, '05-APLICACAO', 'services', 'project-trash-service.cjs'));
// Etapa 4 — modulos aditivos da interface; nenhum servico compartilhado e alterado.
const sessionManager = require('./src/main/services/session-manager.cjs');
const { readAgentPolicy } = require('./src/main/services/agent-policy.cjs');
const { createMcpConsole } = require('./src/main/services/mcp-console.cjs');

const accessPolicy = new AccessPolicy({ root: PROJECT_ROOT });
const workspaceSession = new WorkspaceSession({
  accessPolicy,
  protectedPaths: [
    CONFIG_DIR,
    HISTORY_DIR,
    LOG_DIR,
    path.join(PROJECT_ROOT, '01-INTERFACE', 'config', 'security')
  ]
});
const folderAccessManager = new FolderAccessManager({
  file: path.join(CONFIG_DIR, 'folder-access.json'),
  accessPolicy,
  workspaceSession,
  protectedPaths: [CONFIG_DIR, HISTORY_DIR, LOG_DIR, path.join(PROJECT_ROOT, '01-INTERFACE', 'config', 'security')],
  recoveryDirectory: path.join(runtimeContext.dataRoot, 'write-recovery', 'folder-access'),
  auditFile: path.join(LOG_DIR, 'folder-access-audit.log'),
  logger: appendLog
});
const uiProjectStore = new UiProjectStore({
  file: UI_PROJECTS_FILE,
  logger: appendLog
});
const folderAttachmentService = new FolderAttachmentService({
  validateRoot: (candidate) => accessPolicy.validateScopePath(candidate),
  outputDirectory: ATTACHMENT_ARCHIVE_DIR,
  logger: appendLog
});
const projectTrashService = new ProjectTrashService({
  root: PROJECT_ROOT,
  trashRoot: TRASH_ROOT,
  accessPolicy,
  logger: appendLog
});
const writeService = new WriteService({
  workspaceSession,
  folderAccessManager,
  accessPolicy,
  protectedPaths: [CONFIG_DIR, HISTORY_DIR, LOG_DIR, path.join(PROJECT_ROOT, '01-INTERFACE', 'config', 'security')],
  auditDirectory: path.join(runtimeContext.dataRoot, 'write-audit'),
  recoveryDirectory: path.join(runtimeContext.dataRoot, 'write-recovery'),
  // Restabelece a aprovacao real: o modal da shell PRO responde pelo canal
  // orion:tool-decision. Sem isto, escritas sensiveis falhavam com
  // SENSITIVE_APPROVAL_REQUIRED e o botao "Autorizar" nunca era exibido.
  approveSensitiveFile: (input) => requestToolApproval('filesystem_' + input.operation, {
    path: input.path,
    operation: input.operation,
    agentId: input.agentId,
    expectedHash: input.expectedHash
  })
});
const toolBroker = new ToolBroker({
  accessPolicy,
  workspaceSession,
  folderAccessManager,
  writeService,
  mcpEntry: MCP_ENTRY,
  mcpCwd: path.dirname(path.dirname(MCP_ENTRY)),
  command: process.execPath,
  nodeEnv: { ELECTRON_RUN_AS_NODE: '1' },
  // Sem workspace ativo, a raiz do ORION permanece como escopo inicial de leitura.
  // Deixar vazio aqui faz o ToolBroker falhar em toda inicializacao.
  fallbackRoots: [PROJECT_ROOT],
  logger: appendLog,
  onActivity: emitToolActivity,
  refreshIntervalMs: 15000
});
const mcpConsole = createMcpConsole({
  validateConfiguration: (config, options) => accessPolicy.validateMcpConfiguration(config, options),
  nodeExecutable: process.execPath,
  mcpEntry: MCP_ENTRY,
  root: PROJECT_ROOT,
  roots: [PROJECT_ROOT]
});
const jsonStore = new JsonStore({ root: runtimeContext.dataRoot, logger: appendLog });
// Etapa 5 — a pasta configurada e validada antes de criar o catalogo. Um valor
// invalido nunca substitui o diretorio padrao do perfil.
const startupSettingsRaw = loadJson(SETTINGS_FILE, {});
const startupSettings = startupSettingsRaw && typeof startupSettingsRaw === 'object' && !Array.isArray(startupSettingsRaw)
  ? startupSettingsRaw : {};
const modelsDirectoryResolution = resolveConfiguredModelsDirectory({
  root: runtimeContext.dataRoot,
  defaultDir: DEFAULT_MODELS_DIR,
  configured: startupSettings.modelsDirectory,
  logger: appendLog
});
MODELS_DIR = modelsDirectoryResolution.path;
const MODELS_DIRECTORY_VIEW = Object.freeze({
  ...publicDirectoryView({ valid: true, path: MODELS_DIR }, runtimeContext.dataRoot),
  configured: modelsDirectoryResolution.configured,
  warning: modelsDirectoryResolution.warning
});
const codeIntelligence = new CodeIntelligence({ storeRoot: runtimeContext.dataRoot, logger: appendLog });
const projectMemory = new ProjectMemory({ storeRoot: runtimeContext.dataRoot, logger: appendLog });
// Fase 03: coordenacao aditiva e opt-in. A conversa padrao permanece inalterada.
const MULTIAGENT_ENABLED = process.env.ORION_MULTIAGENT_ENABLED === '1';
const decisionEngine = new DecisionEngine({ root: PROJECT_ROOT, projectMemory, logger: appendLog });
// E6: contexto e avaliado apenas no coordenador opt-in; a conversa padrao nao e alterada.
const contextEvaluator = new ContextEvaluator({ root: PROJECT_ROOT, logger: appendLog });
const multiagentContextDataProvider = (stepData, description, plan, execution) => {
  const projectPath = (stepData && stepData.projectPath) || PROJECT_ROOT;
  let references = [];
  let projectHistory = [];
  try {
    references = projectMemory.search(projectPath, description, 8)
      .map(entry => entry && entry.item ? String(entry.item).slice(0, 500) : '')
      .filter(Boolean);
    const memory = projectMemory.getProject(projectPath);
    projectHistory = Array.isArray(memory.history) ? memory.history.slice(-8) : [];
  } catch (error) {
    appendLog(`Contexto multiagente indisponivel: ${error.message}`);
  }
  return {
    projectId: (plan && plan.id) || execution.taskId,
    taskDescription: String(description).slice(0, 12000),
    timestamp: execution.createdAt,
    projectHistory,
    knownPatterns: plan && Array.isArray(plan.alternatives)
      ? plan.alternatives.map(String).slice(0, 8)
      : [],
    references,
    codeStructure: Boolean(plan && Array.isArray(plan.steps))
  };
};
// E7: comparacao de estrategias apenas no canal orion:reasoning:plan.
const adaptivePlanningEngine = new AdaptivePlanningEngine({
  root: PROJECT_ROOT,
  projectMemory,
  codeIntelligence,
  logger: appendLog
});
const adaptivePlanningIntegration = new AdaptivePlanningIntegration({
  enabled: MULTIAGENT_ENABLED,
  adaptivePlanningEngine,
  logger: appendLog
});
// Fase 04: camada de projetos aditiva. Nenhum fluxo de conversa a invoca sem
// uma chamada explicita do canal de projetos; o runtime de Fase 03 permanece dono da conversa.
const projectExecutionManager = new ProjectExecutionManager({
  projectMemory,
  storeRoot: runtimeContext.dataRoot,
  logger: appendLog
});
const dynamicTaskPlanner = new DynamicTaskPlanner({ contextEvaluator, adaptivePlanningEngine });
const executionSupervisor = new ExecutionSupervisor({ logger: appendLog });
const modelCatalog = new ModelCatalog({
  root: runtimeContext.dataRoot,
  modelsDir: MODELS_DIR,
  defaultModelId: DEFAULT_MODEL_ID,
  readPreferences: () => loadJson(SETTINGS_FILE, {}),
  logger: appendLog
});
const agentRegistry = new AgentRegistry({
  file: AGENTS_FILE,
  loadJson,
  saveJson: saveJsonAtomic,
  logger: appendLog
});
// Descoberta somente leitura: metadados reais em 08-AGENTES cruzados com o
// AgentRegistry. Nenhum agente é criado e nada é gravado nesse diretório.
const agentDiscovery = new AgentDiscovery({
  agentsDir: path.join(PROJECT_ROOT, '08-AGENTES'),
  registry: agentRegistry,
  logger: appendLog
});
const preferencesService = new PreferencesService({
  file: SETTINGS_FILE,
  loadJson,
  saveJson: saveJsonAtomic,
  modelCatalog,
  agentRegistry
});
const historyStore = new HistoryStore({
  file: HISTORY_FILE,
  loadJson,
  saveJson: saveJsonAtomic
});
function sessionNow() { return new Date().toISOString(); }
const cloudProviderService = new CloudProviderService({
  file: CLOUD_PROVIDERS_FILE,
  loadJson,
  saveJson: saveJsonAtomic,
  safeStorage,
  logger: appendLog,
  userAgent: 'ORION-IA/' + app.getVersion()
});
const toolManager = new ToolManager({
  root: PROJECT_ROOT,
  dataRoot: runtimeContext.dataRoot,
  executionRoot: PROJECT_ROOT,
  configRoot: runtimeContext.runtimeMode === 'DEVELOPMENT'
    ? path.join(PROJECT_ROOT, '01-INTERFACE')
    : app.getAppPath(),
  registryPath: runtimeContext.runtimeMode === 'DEVELOPMENT'
    ? undefined : path.join(app.getAppPath(), 'config', 'tools', 'registry-installed.json'),
  workspacesPath: runtimeContext.runtimeMode === 'DEVELOPMENT'
    ? undefined : path.join(app.getAppPath(), 'config', 'security', 'workspaces-installed.json'),
  toolsRoots: runtimeContext.runtimeMode === 'DEVELOPMENT'
    ? [runtimeContext.toolsRoot, path.join(PROJECT_ROOT, '03-MOTOR-IA'), path.join(PROJECT_ROOT, '12-FERRAMENTAS')]
    : [runtimeContext.toolsRoot],
  runtimeMode: runtimeContext.runtimeMode,
  logDir: path.join(LOG_DIR, 'TOOL-MANAGER'),
  accessPolicy
});
const attachmentService = new AttachmentService({ accessPolicy, toolManager });
const filesystemTree = new FilesystemTree({ root: PROJECT_ROOT });

const reasoningOrchestrator = new ReasoningOrchestrator({
  root: PROJECT_ROOT,
  modelCatalog,
  toolManager,
  workspaceSession,
  accessPolicy,
  logger: appendLog
});

const toolIntelligence = new ToolIntelligence({
  toolManager,
  workspaceSession,
  accessPolicy,
  logger: appendLog
});

const qualityIntelligence = new QualityIntelligence({
  workspaceRoot: PROJECT_ROOT,
  toolManager,
  accessPolicy,
  logger: appendLog
});
const serverSupervisor = new LocalServerSupervisor({
  root: PROJECT_ROOT,
  serverExe: SERVER_EXE,
  port: PORT,
  logger: appendLog,
  onStateChange: () => {
    if (serverStartState === 'connected' && !orionShutdownStarted) {
      if (isCloudModeActive()) {
        serverStartState = 'cloud-stopped';
        serverStartError = null;
      } else {
        serverStartState = 'error';
        serverStartError = 'O servidor local encerrou inesperadamente.';
      }
    }
    sendStatus();
  }
});
const localRuntimeController = new LocalRuntimeController({
  supervisor: serverSupervisor,
  isCloudActive: isCloudModeActive,
  startLocalServer,
  logger: appendLog,
  onChange: () => sendStatus()
});

// Fase 03 — primeiro executor real. Nenhum acesso a arquivo/ferramenta e feito
// aqui: a inferencia usa exclusivamente os provedores ja autorizados. Qualquer
// acao de ferramenta continua exclusivamente em ToolBroker/AccessPolicy.
function multiagentInfer(payload) {
  const request = {
    messages: payload.messages,
    temperature: 0.2,
    max_tokens: 768,
    stream: false
  };
  return isCloudModeActive()
    ? cloudProviderService.chat(request)
    : serverSupervisor.chat(request);
}

const multiagentCoordinator = MULTIAGENT_ENABLED
  ? new MultiAgentCoordinator({
      infer: multiagentInfer,
      decisionEngine,
      projectMemory,
      contextEvaluator,
      contextDataProvider: multiagentContextDataProvider,
      logger: appendLog,
      maxConcurrency: 2,
      stepTimeoutMs: 120000
    })
  : null;

if (multiagentCoordinator) {
  // Unica costura autorizada pelo ADR: injecao opcional no ExecutionController.
  reasoningOrchestrator.executionController.toolExecutor = multiagentCoordinator.createExecutor();
}
const mcpGateway = new McpGateway({
  broker: toolBroker,
  accessPolicy,
  emitActivity: emitToolActivity
});
const chatService = new ChatService({
  root: PROJECT_ROOT,
  supervisor: serverSupervisor,
  mcpGateway,
  agentRegistry,
  ensureServer,
  cloudProvider: cloudProviderService,
  emitActivity: emitToolActivity,
  workspaceSession,
  codeIntelligence,
  projectMemory,
  onWorkspaceChange: async (event) => {
    if (event.status === 'activated' || event.status === 'switched') {
      await toolBroker.refreshScopes();
      sendStatus();
    }
  }
});
folderAccessManager.onChange(() => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('orion:folders:changed', folderAccessManager.getStatus());
  }
  toolBroker.refreshScopes().catch(() => {}).finally(() => sendStatus());
});
app.on('will-quit', () => {
  if (multiagentCoordinator) multiagentCoordinator.dispose();
  filesystemTree.close();
  folderAccessManager.close().catch(() => {});
  workspaceSession.clearAll();
  accessPolicy.close();
});
let toolHealthPromise = null;

app.setAppUserModelId('local.orion.ia');

function ensureFolders() {
  for (const dir of [HISTORY_DIR, CONFIG_DIR, LOG_DIR, MODELS_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function appendLog(line) {
  ensureFolders();
  const stamp = new Date().toISOString();
  fs.appendFile(SERVER_LOG, `[${stamp}] ${String(line).replace(/\r?\n/g, '\n')}`, (err) => {
    if (err) console.error('Falha ao gravar log do ORION:', err.message);
  });
}

function sendStatus(extra = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  getServerStatus().then((status) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('orion:status', { ...status, ...extra });
    }
  }).catch(() => {});
}

function isCloudModeActive() {
  try {
    return Boolean(cloudProviderService.getActiveSummary());
  } catch {
    return false;
  }
}

function assertNoActiveChat() {
  if (activeChatRequests > 0) {
    throw new Error('Aguarde a resposta atual terminar antes de alternar entre o modelo local e a nuvem.');
  }
}

function captureCloudSnapshot() {
  if (!isCloudModeActive()) return null;
  const summary = cloudProviderService.getActiveSummary();
  if (!summary || typeof summary.providerId !== 'string' || typeof summary.modelId !== 'string') return null;
  return { providerId: summary.providerId, modelId: summary.modelId };
}

async function restoreCloudSnapshot(snapshot) {
  if (!snapshot) return false;
  cloudProviderService.restoreActiveModel(snapshot);
  await localRuntimeController.enterCloudMode();
  return true;
}

async function enterLocalModeTransactional() {
  const snapshot = captureCloudSnapshot();
  if (snapshot) cloudProviderService.useLocalModel();
  try {
    const result = await localRuntimeController.enterLocalMode();
    return { result, snapshot, cloudDeactivated: Boolean(snapshot) };
  } catch (error) {
    let suffix = '';
    if (snapshot && isCloudModeActive()) {
      suffix = ' O provedor de nuvem ativado por uma solicitacao mais recente foi preservado.';
    } else if (snapshot) {
      try {
        await restoreCloudSnapshot(snapshot);
        suffix = ' O provedor de nuvem anterior foi restaurado.';
      } catch (restoreError) {
        suffix = ' Nao foi possivel restaurar o provedor de nuvem anterior: ' + restoreError.message;
      }
    }
    const wrapped = new Error(error.message + suffix);
    if (error.code) wrapped.code = error.code;
    throw wrapped;
  }
}

async function healthCheck() {
  return serverSupervisor.healthCheck();
}

async function validateLocalInstallation() {
  const required = [SERVER_EXE, MODELS_DIR];
  if (runtimeContext.runtimeMode === 'DEVELOPMENT') {
    required.push(await toolManager.verifyRegisteredExecutable('node'));
  }
  const missing = required.filter((item) => !fs.existsSync(item));
  if (missing.length) {
    throw new Error(
      'Faltam recursos necessarios para iniciar o runtime local:\n' + missing.join('\n')
    );
  }

  if (!fs.statSync(MODELS_DIR).isDirectory()) {
    throw new Error('A pasta 02-MODELOS nao e um diretorio valido.');
  }

  const availableModels = scanModelFiles();
  if (!availableModels.length) {
    throw new Error('Nenhum arquivo .gguf foi encontrado no diretorio de modelos deste perfil: ' + MODELS_DIR);
  }

  if (!activeModelPath || !fs.existsSync(activeModelPath)) {
    activeModelPath = getSelectedModelInfo().fullPath;
  }

  if (!activeModelPath || !fs.existsSync(activeModelPath)) {
    throw new Error('O modelo selecionado nao foi encontrado. Abra Modelos e atualize o catalogo.');
  }
}

async function ensureServer() {
  if (orionShutdownStarted) {
    throw new Error('A aplicacao esta em encerramento; o servidor local nao sera iniciado.');
  }
  if (isCloudModeActive()) {
    throw new Error('O servidor local esta suspenso porque um modelo na nuvem esta ativo.');
  }
  serverStartState = 'starting';
  serverStartError = null;
  try {
    if (!activeModelPath) activeModelPath = getSelectedModelInfo().fullPath;
    await validateLocalInstallation();
    const result = await serverSupervisor.connect(activeModelPath);
    if (isCloudModeActive()) {
      await serverSupervisor.suspendForCloud();
      throw new Error('O servidor local foi encerrado porque um modelo na nuvem foi ativado durante a inicializacao.');
    }
    serverStartState = 'connected';
    serverStartError = null;
    appendLog('Servidor local autenticado. As ferramentas MCP sao gerenciadas pelo ToolBroker.');
    return result;
  } catch (error) {
    if (isCloudModeActive()) {
      serverStartState = 'cloud-stopped';
      serverStartError = null;
    } else {
      serverStartState = 'error';
      serverStartError = error.message;
    }
    throw error;
  }
}

function startLocalServer() {
  if (serverStartPromise) return serverStartPromise;
  if (orionShutdownStarted) {
    serverStartState = 'error';
    serverStartError = 'A aplicacao esta em encerramento.';
    return Promise.resolve(null);
  }
  if (isCloudModeActive()) {
    serverStartState = 'cloud-stopped';
    serverStartError = null;
    sendStatus();
    return Promise.resolve(null);
  }
  serverStartState = 'starting';
  serverStartError = null;
  sendStatus();
  serverStartPromise = (async () => {
    if (isCloudModeActive()) return null;
    return ensureServer();
  })()
    .then((result) => {
      if (isCloudModeActive()) {
        serverStartState = 'cloud-stopped';
        serverStartError = null;
        sendStatus();
        return null;
      }
      sendStatus();
      return result;
    })
    .catch((error) => {
      if (orionShutdownStarted) return null;
      if (isCloudModeActive()) {
        appendLog('Inicialização local interrompida pelo modo nuvem: ' + error.message);
        serverStartState = 'cloud-stopped';
        serverStartError = null;
        sendStatus();
        return null;
      }
      appendLog('Inicialização: ' + error.message);
      sendStatus({ connected: false, starting: false, error: error.message, mcpCount: 0 });
      return null;
    })
    .finally(() => {
      serverStartPromise = null;
    });
  return serverStartPromise;
}

function startRuntimeAtLaunch() {
  projectTrashService.initialize()
    .catch((error) => appendLog('Falha ao preparar a lixeira do projeto: ' + error.message));
  folderAccessManager.load()
    .then(() => writeService.initialize())
    .then(() => toolBroker.start())
    .then(() => sendStatus())
    .catch((error) => {
      appendLog('Falha ao iniciar o ToolBroker na inicializacao: ' + error.message);
      sendStatus();
    });
  localRuntimeController.startAtLaunch().catch((error) => {
    appendLog('Falha ao preparar o servidor local na inicializacao: ' + error.message);
    sendStatus();
  });

  toolIntelligence.initialize({ forceSync: false })
    .then(stats => appendLog('Tool Intelligence inicializado: ' + stats.total + ' ferramentas'))
    .catch(error => appendLog('Falha ao inicializar Tool Intelligence: ' + error.message));

  qualityIntelligence.buildValidator.detectBuildSystem(PROJECT_ROOT)
    .then(systems => appendLog('Quality Intelligence: ' + systems.length + ' sistemas de build detectados'))
    .catch(error => appendLog('Falha ao detectar build systems: ' + error.message));
}

async function getServerStatus() {
  const state = await serverSupervisor.status();
  const connected = state.connected;
  const broker = toolBroker.getStatus();
  const tools = broker.tools;
  let cloud = null;
  try { cloud = cloudProviderService.getActiveSummary(); } catch { cloud = null; }
  let providerPanel = null;
  try { providerPanel = cloudProviderService.getPanelState(); } catch { providerPanel = null; }
  const cloudActive = Boolean(cloud);
  const cloudStopping = Boolean(cloudActive && localRuntimeController.isCloudStopping());
  const localStoppedForCloud = Boolean(cloudActive && !connected && localRuntimeController.isStoppedForCloud());
  const selected = getSelectedModelInfo();
  const models = scanModelFiles();
  const selectedModelPath = activeModelPath || selected.fullPath;
  const selectedModelId = selectedModelPath
    ? (models.find((item) => item.fullPath.toLowerCase() === selectedModelPath.toLowerCase()) || {}).id || selected.id
    : selected.id;
  const loadedModelPath = state.loadedModelPath || null;
  const loadedModelId = loadedModelPath
    ? (models.find((item) => item.fullPath.toLowerCase() === loadedModelPath.toLowerCase()) || {}).id || null
    : null;
  const startingModelId = state.startingModelPath
    ? (models.find((item) => item.fullPath.toLowerCase() === state.startingModelPath.toLowerCase()) || {}).id || null
    : null;
  const displayPath = connected && loadedModelPath ? loadedModelPath : selectedModelPath;
  const displayModelId = connected && loadedModelId ? loadedModelId : selectedModelId;
  // Etapa 3 — a interface so habilita recursos com backend real neste runtime.
  // Faturamento, voz, rede de dispositivos e cancelamento de inferencia nao
  // possuem implementacao confirmada e permanecem desligados aqui.
  const uiFeatures = Object.freeze({
    projects: true,
    sessions: true,
    sessionBranching: true,
    sessionArchiving: true,
    interfacePreferences: true,
    parallelExploration: true,
    diffLayout: true,
    agentPolicy: true,
    mcpManualValidation: true,
    visionSubagent: false,
    webSearch: false,
    browserData: false,
    allowedSites: false,
    crossSessionMemory: false,
    shellProfiles: false,
    multiServerMcp: false,
    // Contrato v3: cancelamento real por requestId + AbortController.
    chatCancel: true,
    // Contrato v2: deltas reais do servidor local, sem simulacao no renderer.
    chatStream: true,
    voice: false,
    billing: false,
    remoteDevices: false,
    // Etapa 5 — somente os controles abaixo tem backend real neste runtime.
    localModelLibrary: true,
    localModelDirectory: true,
    localModelUnload: true,
    localApiInspection: true,
    localEngineInspection: true,
    // NVIDIA NIM e o unico provedor remoto exposto, com catalogo dinamico e
    // streaming real implementados no processo principal.
    providerNim: true,
    nimCatalog: true,
    nimStreaming: true,
    // Demais recursos de catalogo remoto/download nao existem neste runtime.
    remoteModelCatalog: false,
    remoteModelSearch: false,
    modelDownload: false,
    multipleLocalInstances: false,
    hotSwap: false,
    autoFitContext: false,
    memoryProfiles: false,
    gpuOffload: false,
    runtimeMetrics: false,
    extendedV1Api: false,
    engineLogLevel: false
  });
  return {
    connected,
    mode: cloudActive ? 'cloud' : 'local',
    activeProvider: cloud ? {
      id: cloud.providerId,
      name: cloud.providerName,
      modelId: cloud.modelId,
      ready: cloud.ready,
      configured: cloud.configured,
      authenticated: cloud.authenticated,
      authStatus: cloud.authStatus,
      authHttpStatus: cloud.authHttpStatus,
      authMessage: cloud.authMessage
    } : null,
    provider: providerPanel,
    localConnected: connected,
    localStoppedForCloud,
    cloudStopping,
    ramReleased: localStoppedForCloud,
    localState: connected
      ? (state.serverOwnedByApp ? 'connected-local' : 'connected-external')
      : localStoppedForCloud
        ? 'cloud-stopped'
        : cloudStopping
          ? 'cloud-stopping'
          : serverStartState,
    startState: connected ? 'connected' : localStoppedForCloud ? 'cloud-stopped' : serverStartState,
    starting: !connected && !localStoppedForCloud && !cloudStopping && serverStartState === 'starting',
    error: localStoppedForCloud ? null : serverStartError,
    version: app.getVersion(),
    model: displayPath ? path.basename(displayPath, path.extname(displayPath)) : selected.name,
    modelId: displayModelId,
    selectedModelId,
    loadedModelId,
    loadedModelPath,
    startingModelId,
    context: 8192,
    port: PORT,
    mcpCount: tools.length,
    tools,
    mcpConnected: broker.connected,
    brokerState: broker.state,
    brokerError: broker.error,
    scopes: broker.scopes,
    lastFileExecution: broker.lastExecution || null,
    folderAccess: folderAccessManager.getStatus(),
    directory: PROJECT_ROOT,
    features: uiFeatures,
    access: 'Pastas autorizadas pelo usuário; leitura, trabalho e operações destrutivas são independentes',
    serverOwnedByApp: state.serverOwnedByApp,
    serverLog: SERVER_LOG,
    modelsDirectory: MODELS_DIRECTORY_VIEW,
    localApi: localApiStatusView(state, cloudActive),
    engine: engineStatusView()
  };
}

function loadJson(file, fallback) {
  return jsonStore.read(file, fallback);
}

function saveJsonAtomic(file, data) {
  jsonStore.write(file, data);
}


function scanModelFiles() {
  return modelCatalog.scan();
}

function resolveModelById(modelId) {
  return modelCatalog.resolve(modelId);
}

function getSelectedModelInfo() {
  return modelCatalog.selected();
}

function getModelCatalog() {
  return modelCatalog.catalog(activeModelPath);
}

function readAgentRegistry() {
  return agentRegistry.list();
}

function readAgentCatalog() {
  return agentDiscovery.discover();
}

function getAgentById(agentId) {
  return agentRegistry.get(agentId);
}

function saveAgentDefinition(input) {
  return agentRegistry.save(input);
}

function updatePreferences(patch = {}) {
  return preferencesService.update(patch);
}

function deleteAgentDefinition(agentId) {
  const next = agentRegistry.delete(agentId);
  const preferences = loadJson(SETTINGS_FILE, {});
  if (preferences.selectedAgentId === agentId) updatePreferences({ selectedAgentId: 'geral' });
  return next;
}

function startModelWatcher() {
  try {
    fs.mkdirSync(MODELS_DIR, { recursive: true });
    if (modelWatcher) modelWatcher.close();
    modelWatcher = fs.watch(MODELS_DIR, { recursive: true }, (_eventType, fileName) => {
      const changed = fileName ? String(fileName).toLowerCase() : '';
      clearTimeout(modelWatchTimer);
      modelWatchTimer = setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('orion:models-changed', getModelCatalog());
        }
      }, 800);
    });
    modelWatcher.on('error', (error) => appendLog('Monitor de modelos: ' + error.message));
  } catch (error) {
    appendLog('Nao foi possivel iniciar monitor automatico de modelos: ' + error.message);
  }
}

async function stopOwnedServerForSwitch() {
  const state = await serverSupervisor.status();
  if (!state.serverOwnedByApp) {
    throw new Error('O servidor na porta 8081 nao foi iniciado por esta instancia do ORION. Para sua seguranca, nao vou encerrar um servidor externo.');
  }
  const stopped = await serverSupervisor.stopOwned();
  if (!stopped) throw new Error('Nao foi possivel confirmar o encerramento do servidor local antes da troca de modelo.');
}

function selectModelById(modelId) {
  const previousSwitch = modelSwitchPromise ? modelSwitchPromise.catch(() => {}) : Promise.resolve();
  const operation = previousSwitch.then(() => runModelSwitch(modelId));
  modelSwitchPromise = operation;
  const clear = () => {
    if (modelSwitchPromise === operation) modelSwitchPromise = null;
  };
  operation.then(clear, clear);
  return operation;
}

async function runModelSwitch(modelId) {
  return localRuntimeController.runExclusive(async () => {
      if (activeChatRequests > 0) {
        throw new Error('Aguarde a resposta atual terminar antes de trocar o modelo.');
      }
      if (orionShutdownStarted) {
        throw new Error('A aplicacao esta em encerramento; a troca de modelo foi cancelada.');
      }
      const target = resolveModelById(modelId);
      const previous = getSelectedModelInfo();
      const previousPath = activeModelPath && fs.existsSync(activeModelPath) ? activeModelPath : previous.fullPath;
      const wasCloudActive = isCloudModeActive();
      const cloudSnapshot = wasCloudActive ? captureCloudSnapshot() : null;
      if (wasCloudActive && !cloudSnapshot) {
        throw new Error('Nao foi possivel preservar o estado atual da nuvem. A troca de modelo foi cancelada.');
      }

      if (serverStartPromise) {
        try { await serverStartPromise; } catch {}
      }
      if (typeof serverSupervisor.waitForStartup === 'function') {
        await serverSupervisor.waitForStartup();
      }
      if (orionShutdownStarted) {
        throw new Error('A aplicacao esta em encerramento; a troca de modelo foi cancelada.');
      }
      if (isCloudModeActive() !== wasCloudActive) {
        throw new Error('O modo de execucao mudou durante a troca de modelo. Tente novamente.');
      }

      if (!wasCloudActive && target.id === previous.id) {
        return { ...getModelCatalog(), connected: await healthCheck(), unchanged: true };
      }

      let serverState = await serverSupervisor.status();
      if (serverState.connected && !serverState.serverOwnedByApp) {
        throw new Error('Ha um servidor externo ativo na porta 8081. O ORION nao vai encerra-lo. Encerre esse servidor e reinicie o ORION para trocar o modelo com seguranca.');
      }

      let cloudDeactivated = false;
      if (wasCloudActive) {
        cloudProviderService.useLocalModel();
        await localRuntimeController.enterLocalMode({ start: false });
        cloudDeactivated = true;
        sendStatus();
      }

      try {
        serverState = await serverSupervisor.status();
        if (orionShutdownStarted) {
          throw new Error('A aplicacao esta em encerramento; a troca de modelo foi cancelada.');
        }
        if (serverState.connected && !serverState.serverOwnedByApp) {
          throw new Error('Ha um servidor externo ativo na porta 8081. O ORION nao vai encerra-lo.');
        }
        if (serverState.connected || serverState.serverOwnedByApp) {
          await stopOwnedServerForSwitch();
        }

        activeModelPath = target.fullPath;
        appendLog('Solicitada troca de modelo para ' + target.id);
        serverStartState = 'starting';
        serverStartError = null;
        sendStatus();
        await ensureServer();
        const status = await getServerStatus();
        if (!status.connected) {
          throw new Error('O servidor nao confirmou conexao apos carregar o novo modelo.');
        }
        if (!status.loadedModelId || status.loadedModelId.toLowerCase() !== target.id.toLowerCase()) {
          throw new Error('O servidor local nao confirmou o carregamento do modelo ' + target.id + '.');
        }
        updatePreferences({ selectedModelId: target.id });
        appendLog('Modelo carregado com sucesso: ' + target.id);
        return { ...getModelCatalog(), connected: true, status };
      } catch (error) {
        appendLog('Falha ao carregar modelo ' + target.id + ': ' + error.message);
        activeModelPath = previousPath;
        try { updatePreferences({ selectedModelId: previous.id }); } catch {}
        try {
          const stateAfter = await serverSupervisor.status();
          if (stateAfter.serverOwnedByApp) await serverSupervisor.stopOwned();
        } catch {}
        let rollbackMessage = 'As preferencias anteriores foram preservadas.';
        if (cloudDeactivated && cloudSnapshot) {
          if (isCloudModeActive()) {
            rollbackMessage = 'O provedor de nuvem ativado por uma solicitacao mais recente foi preservado.';
          } else {
            try {
              await restoreCloudSnapshot(cloudSnapshot);
              rollbackMessage = 'O provedor de nuvem anterior foi restaurado.';
            } catch (restoreError) {
              rollbackMessage = 'Nao foi possivel restaurar o provedor de nuvem anterior: ' + restoreError.message;
            }
          }
        } else if (!cloudDeactivated) {
          try {
            await ensureServer();
            rollbackMessage = 'O modelo anterior foi carregado novamente.';
          } catch (rollbackError) {
            rollbackMessage = 'Nao foi possivel reiniciar automaticamente o modelo anterior: ' + rollbackError.message;
          }
        }
        throw new Error('Falha ao carregar ' + target.fileName + ': ' + error.message + ' ' + rollbackMessage);
      }
  });
}

function createWindow() {
  const iconPath = path.join(APP_DIR, 'assets', 'orion.ico');
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: 1120,
    minHeight: 760,
    show: false,
    backgroundColor: '#141414',
    autoHideMenuBar: true,
    icon: iconPath,
    title: 'ORION IA — Assistente de Inteligência Local',
    webPreferences: {
      preload: path.join(APP_DIR, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  mainWindow.loadFile(path.join(APP_DIR, 'index.html'));
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    sendStatus();
  });

  const allowedUrl = pathToFileURL(path.join(APP_DIR, 'index.html')).href;
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (targetUrl !== allowedUrl) event.preventDefault();
  });
  mainWindow.webContents.on('will-frame-navigate', (event, targetUrl) => {
    if ((event.frame && event.frame.parent) || targetUrl !== allowedUrl) event.preventDefault();
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

function requestToolApproval(toolName, args) {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    const ownerId = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.id : null;
    const timer = setTimeout(() => {
      pendingApprovals.delete(id);
      resolve(false);
    }, 90000);
    pendingApprovals.set(id, {
      ownerId,
      resolve: (approved) => {
        clearTimeout(timer);
        pendingApprovals.delete(id);
        resolve(Boolean(approved));
      }
    });
    if (ownerId !== null) {
      mainWindow.webContents.send('orion:tool-approval', { id, tool: toolName, args });
    } else {
      clearTimeout(timer);
      pendingApprovals.delete(id);
      resolve(false);
    }
  });
}

function emitToolActivity(data) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('orion:tool-activity', data);
}

function currentAttachmentAgentId() {
  const selected = loadJson(SETTINGS_FILE, {}).selectedAgentId;
  return typeof selected === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(selected) ? selected : 'geral';
}

function readAttachmentPaths(filePaths, source) {
  return attachmentService.read(filePaths, {
    source,
    agentId: currentAttachmentAgentId()
  });
}

async function selectChatAttachments(event) {
  assertTrustedToolManagerIpc(event);
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Adicionar fotos e arquivos ao ORION',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Documentos e imagens suportados', extensions: ['txt', 'md', 'csv', 'json', 'log', 'xml', 'yaml', 'yml', 'pdf', 'docx', 'xlsx', 'png', 'jpg', 'jpeg', 'webp'] },
      { name: 'Todos os arquivos', extensions: ['*'] }
    ]
  });
  if (result.canceled) return [];
  return readAttachmentPaths(result.filePaths, 'select');
}

async function readDroppedChatAttachments(event, filePaths) {
  assertTrustedToolManagerIpc(event);
  return readAttachmentPaths(filePaths, 'drop');
}

// Etapa 5 — somente operacoes realmente implementadas por local-server-client.cjs.
const LOCAL_SERVER_OPERATIONS = Object.freeze([
  'GET /health', 'GET /tools', 'POST /tools', 'GET /v1/models', 'POST /v1/chat/completions'
]);

function relativeToRuntimeRoot(absolutePath) {
  const relative = path.relative(runtimeContext.dataRoot, path.resolve(absolutePath));
  if (!relative || relative === '.') return '';
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return '';
  return relative.split(path.sep).join('/');
}

function resolveModelsDirectoryInput(candidate) {
  if (typeof candidate !== 'string' || !candidate.trim() || candidate.trim().length > 1000) {
    throw new Error('Caminho da pasta de modelos invalido.');
  }
  const value = candidate.trim();
  if (value.includes('\0')) throw new Error('Caminho da pasta de modelos invalido.');
  const absolute = path.isAbsolute(value) ? path.resolve(value) : path.resolve(runtimeContext.dataRoot, value);
  const validated = validateModelsDirectory(absolute, { root: runtimeContext.dataRoot });
  if (!validated.valid) throw new Error(validated.reason);
  return validated;
}

function publicModelsDirectory(validated) {
  return publicDirectoryView(validated, runtimeContext.dataRoot);
}

function localApiStatusView(state, cloudActive) {
  const health = state.health && typeof state.health === 'object' ? state.health : {};
  return {
    active: Boolean(state.connected && !cloudActive),
    state: String(state.state || health.state || 'indefinido').slice(0, 40),
    baseUrl: `http://127.0.0.1:${PORT}`,
    port: PORT,
    logPath: SERVER_LOG,
    redaction: true,
    logLevel: 'padrao do motor (sem -lv)',
    operations: LOCAL_SERVER_OPERATIONS
  };
}

function engineStatusView() {
  return {
    name: 'llama.cpp',
    binary: SERVER_EXE,
    available: fs.existsSync(SERVER_EXE),
    format: 'gguf',
    context: 8192,
    gpuLayers: 0,
    metricsAvailable: false
  };
}

function assertTrustedToolManagerIpc(event) {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents ||
      !event.senderFrame || event.senderFrame !== event.sender.mainFrame ||
      event.senderFrame.url !== pathToFileURL(path.join(APP_DIR, 'index.html')).href) {
    throw new Error('Solicitacao rejeitada: origem da interface nao autorizada.');
  }
}

// Projetos da interface e anexo de pasta — canais próprios, somente leitura.
// Nenhum destes fluxos compartilha o seletor de anexos de arquivos individuais.
async function validateUiWorkspacePath(candidate) {
  if (typeof candidate !== 'string' || !candidate.trim() || candidate.trim().length > 1000 || !path.isAbsolute(candidate.trim())) {
    throw new Error('Caminho de trabalho invalido.');
  }
  const realPath = await accessPolicy.validateScopePath(candidate.trim());
  const stat = await fs.promises.stat(realPath);
  if (!stat.isDirectory()) throw new Error('A pasta de trabalho selecionada nao e um diretorio.');
  return realPath;
}

function uiConversationId(conversationId) {
  const value = conversationId === undefined || conversationId === null ? 'default' : conversationId;
  if (typeof value !== 'string' || !PROJECT_CONVERSATION_PATTERN.test(value)) {
    throw new Error('Identificador de conversa invalido.');
  }
  return value;
}

function cleanUiProjectInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Dados do projeto invalidos.');
  for (const key of Object.keys(input)) {
    if (!['name', 'workspacePath', 'conversationId'].includes(key)) throw new Error('Campo de projeto nao permitido: ' + key);
  }
  return {
    name: typeof input.name === 'string' ? input.name.trim() : '',
    workspacePath: input.workspacePath === undefined || input.workspacePath === null || input.workspacePath === ''
      ? null : input.workspacePath,
    conversationId: uiConversationId(input.conversationId)
  };
}

async function authorizeUiWorkspace(workspacePath, conversationId) {
  if (!workspacePath) return null;
  const results = await folderAccessManager.authorize([workspacePath], {
    conversationId,
    persist: false,
    origin: 'user-picker',
    permissions: { read: true, write: false, destructive: false }
  });
  return results && results[0] ? results[0].id : null;
}

async function chooseUiWorkspaceFolder(event) {
  assertTrustedToolManagerIpc(event);
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Escolher pasta de trabalho',
    buttonLabel: 'Selecionar pasta',
    properties: ['openDirectory']
  });
  if (result.canceled || !Array.isArray(result.filePaths) || !result.filePaths.length) {
    return { canceled: true, workspacePath: null };
  }
  const candidate = path.resolve(result.filePaths[0]);
  await validateUiWorkspacePath(candidate);
  return { canceled: false, workspacePath: candidate };
}

async function listUiProjects(event) {
  assertTrustedToolManagerIpc(event);
  return uiProjectStore.get(null, { validateWorkspace: validateUiWorkspacePath });
}

async function createUiProject(event, input) {
  assertTrustedToolManagerIpc(event);
  const payload = cleanUiProjectInput(input);
  const workspacePath = payload.workspacePath
    ? await validateUiWorkspacePath(payload.workspacePath) : null;
  let authorizedId = null;
  try {
    authorizedId = await authorizeUiWorkspace(workspacePath, payload.conversationId);
    const project = await uiProjectStore.create({
      name: payload.name,
      workspacePath
    }, { validateWorkspace: validateUiWorkspacePath });
    return { project };
  } catch (error) {
    if (authorizedId && typeof folderAccessManager.revoke === 'function') {
      try { await folderAccessManager.revoke(authorizedId); } catch {}
    }
    throw error;
  }
}

async function selectUiProject(event, input) {
  assertTrustedToolManagerIpc(event);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Selecao de projeto invalida.');
  const state = uiProjectStore.select(input.projectId);
  const project = state.projects.find((item) => item.id === state.activeProjectId);
  if (project && project.workspacePath && project.workspaceStatus === 'available') {
    await authorizeUiWorkspace(project.workspacePath, uiConversationId(input.conversationId));
  }
  return state;
}

async function addUiProjectFromFolder(event, conversationId) {
  assertTrustedToolManagerIpc(event);
  if (typeof conversationId !== 'string' || !PROJECT_CONVERSATION_PATTERN.test(conversationId)) {
    throw new Error('Identificador de conversa invalido.');
  }
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Selecionar pasta do projeto',
    buttonLabel: 'Selecionar pasta',
    properties: ['openDirectory']
  });
  if (result.canceled || !Array.isArray(result.filePaths) || !result.filePaths.length) {
    return { canceled: true, project: null };
  }
  const root = path.resolve(result.filePaths[0]);
  const name = path.basename(root);
  const workspacePath = await validateUiWorkspacePath(root);
  const authorizedId = await authorizeUiWorkspace(workspacePath, conversationId);
  const project = await uiProjectStore.create({
    name,
    workspacePath
  }, { validateWorkspace: validateUiWorkspacePath });
  return { canceled: false, project };
}

async function chooseFolderAttachment(event, input) {
  assertTrustedToolManagerIpc(event);
  const conversationId = uiConversationId(input && input.conversationId);
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Anexar pasta',
    buttonLabel: 'Anexar pasta',
    properties: ['openDirectory']
  });
  if (result.canceled || !Array.isArray(result.filePaths) || !result.filePaths.length) {
    return { canceled: true, attachment: null };
  }
  const candidate = path.resolve(result.filePaths[0]);
  const inspection = await folderAttachmentService.inspect(candidate);
  const authorizedId = await authorizeUiWorkspace(inspection.realRoot, conversationId);
  return {
    canceled: false,
    attachment: {
      id: crypto.randomUUID(),
      kind: 'folder',
      conversationId,
      authorizedId,
      ...folderAttachmentService.publicSummary(inspection)
    }
  };
}

async function archiveFolderAttachment(event, input) {
  assertTrustedToolManagerIpc(event);
  if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.root !== 'string') {
    throw new Error('Dados do anexo de pasta invalidos.');
  }
  const conversationId = uiConversationId(input.conversationId);
  const workspacePath = await validateUiWorkspacePath(input.root);
  await authorizeUiWorkspace(workspacePath, conversationId);
  const inspection = await folderAttachmentService.inspect(workspacePath);
  const archive = await folderAttachmentService.archive(inspection, {
    acknowledged: input.acknowledged === true,
    outputDirectory: ATTACHMENT_ARCHIVE_DIR
  });
  return { canceled: false, archive };
}

function assertProviderId(providerId) {
  if (providerId !== 'nvidia') throw new Error('Provedor de IA nao suportado nesta interface.');
  return providerId;
}

function validateProviderKeyInput(input, allowMissing = false) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Dados do provedor de IA invalidos.');
  }
  assertProviderId(input.providerId === undefined ? 'nvidia' : input.providerId);
  if (input.apiKey === undefined || input.apiKey === null || input.apiKey === '') {
    if (allowMissing) return { providerId: 'nvidia' };
    throw new Error('Informe a credencial do provedor de IA.');
  }
  if (typeof input.apiKey !== 'string' || input.apiKey.length < 8 || input.apiKey.length > 4096) {
    throw new Error('Credencial do provedor de IA invalida.');
  }
  const result = { providerId: 'nvidia', apiKey: input.apiKey };
  if (input.baseUrl !== undefined) {
    if (typeof input.baseUrl !== 'string' || input.baseUrl.length > 500) {
      throw new Error('URL base do provedor invalida.');
    }
    result.baseUrl = input.baseUrl;
  }
  return result;
}

function validateProviderModelInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Dados de selecao do provedor invalidos.');
  }
  if (input.providerId === 'local') {
    if (typeof input.consent !== 'undefined' && typeof input.consent !== 'boolean') {
      throw new Error('Confirmacao de envio remoto invalida.');
    }
    return { providerId: 'local', modelId: null, consent: input.consent === true };
  }
  assertProviderId(input.providerId);
  if (typeof input.modelId !== 'string' || !input.modelId ||
      input.modelId.length > 200 || !/^[\x21-\x7E]+$/.test(input.modelId)) {
    throw new Error('Modelo do provedor de IA invalido.');
  }
  if (typeof input.consent !== 'boolean') {
    throw new Error('Confirmacao de envio remoto e obrigatoria.');
  }
  return { providerId: 'nvidia', modelId: input.modelId, consent: input.consent };
}

function safeProviderError(error) {
  const raw = String(error && error.message || error || 'Falha de comunicacao');
  return raw.replace(/(Bearer\s+)[^\s,;]+/gi, '$1[REDACTED]').slice(0, 300);
}

async function selectProviderModelTransactional(selection) {
  const { modelId, consent } = selection;
  if (consent) cloudProviderService.grantRemoteConsent('nvidia', '1');
  else if (!cloudProviderService.hasRemoteConsent('nvidia')) {
    const error = new Error('É necessário confirmar o aviso de privacidade antes da primeira ativação do NVIDIA NIM.');
    error.code = 'REMOTE_CONSENT_REQUIRED';
    throw error;
  }
  cloudProviderService.selectProviderModel('nvidia', modelId);
  try {
    await localRuntimeController.enterCloudMode();
  } catch (error) {
    cloudProviderService.useLocalModel();
    try {
      await enterLocalModeTransactional();
    } catch (rollbackError) {
      appendLog('Falha ao restaurar o modo local apos erro na nuvem: ' + safeProviderError(rollbackError));
    }
    sendStatus();
    throw error;
  }
  sendStatus();
  return cloudProviderService.getPanelState();
}

function assertAuthorizedProjectPath(projectPath) {
  if (typeof projectPath !== 'string' || !path.isAbsolute(projectPath) || projectPath.length > 1000) {
    throw new Error('Caminho de projeto invalido.');
  }
  const resolved = path.resolve(projectPath).toLowerCase();
  const allowed = [PROJECT_ROOT, ...workspaceSession.list().map(item => item.path)]
    .filter(item => typeof item === 'string' && path.isAbsolute(item))
    .map(item => path.resolve(item).toLowerCase());
  if (!allowed.includes(resolved)) throw new Error('Projeto fora do workspace autorizado.');
  return path.resolve(projectPath);
}

function sanitizeQualityOptions(options) {
  if (options === undefined || options === null) return {};
  if (typeof options !== 'object' || Array.isArray(options)) throw new Error('Opcoes de qualidade invalidas.');
  const result = {};
  for (const key of ['timeoutMs', 'verbose', 'maxFiles', 'category']) {
    if (Object.hasOwn(options, key)) result[key] = options[key];
  }
  return result;
}

function sanitizeQualityCriteria(criteria) {
  if (!Array.isArray(criteria) || criteria.length > 32) throw new Error('Criterios de qualidade invalidos.');
  return criteria.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Criterio de qualidade invalido.');
    for (const key of Object.keys(item)) {
      if (['command', 'script', 'cmd', 'args', 'cwd', 'env', 'shell'].includes(key.toLowerCase())) {
        throw new Error('Comandos arbitrarios nao sao aceitos em criterios de qualidade.');
      }
    }
    return { ...item };
  });
}

function sanitizeReasoningContext(context) {
  if (context === undefined || context === null) return {};
  if (typeof context !== 'object' || Array.isArray(context)) throw new Error('Contexto de raciocínio inválido.');
  const clean = {};
  if (typeof context.workspacePath === 'string') clean.workspacePath = context.workspacePath;
  for (const key of ['allowParallel', 'fastOnly', 'preventRisky']) {
    if (typeof context[key] === 'boolean') clean[key] = context[key];
  }
  for (const key of ['maxDuration', 'maxResources']) {
    if (Number.isSafeInteger(context[key]) && context[key] >= 0 && context[key] <= 60000) {
      clean[key] = context[key];
    }
  }
  if (Array.isArray(context.requiredSpecialists) && context.requiredSpecialists.length <= 32) {
    clean.requiredSpecialists = context.requiredSpecialists
      .filter((item) => typeof item === 'string' && item.length <= 64)
      .slice(0, 32);
  }
  return clean;
}

const PROJECT_INPUT_KEYS = Object.freeze(['name', 'objective', 'description', 'workspacePath', 'conversationId']);
const PROJECT_CONVERSATION_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/i;

function sanitizeProjectInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Dados do projeto invalidos.');
  }
  for (const key of Object.keys(input)) {
    if (!PROJECT_INPUT_KEYS.includes(key)) throw new Error('Campo de projeto nao permitido: ' + key);
  }
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const objective = typeof input.objective === 'string' ? input.objective.trim() : '';
  const description = typeof input.description === 'string' ? input.description.trim() : '';
  const workspacePath = input.workspacePath === undefined || input.workspacePath === null
    ? null : (typeof input.workspacePath === 'string' ? input.workspacePath.trim() : null);
  const conversationId = input.conversationId === undefined || input.conversationId === null
    ? 'default' : input.conversationId;

  if (!name || name.length > 80) throw new Error('Informe um nome de projeto de ate 80 caracteres.');
  if (!objective || objective.length > 2000) throw new Error('Informe o objetivo do projeto em ate 2000 caracteres.');
  if (description.length > 500) throw new Error('A descricao do projeto e muito longa.');
  if (workspacePath !== null && (!workspacePath || workspacePath.length > 1000)) {
    throw new Error('Caminho de trabalho invalido.');
  }
  if (typeof conversationId !== 'string' || !PROJECT_CONVERSATION_PATTERN.test(conversationId)) {
    throw new Error('Identificador de conversa invalido.');
  }

  return {
    name,
    objective,
    description,
    workspacePath,
    conversationId,
    scope: Object.freeze({
      origin: 'project-modal',
      read: true,
      write: true,
      destructive: false,
      persistence: 'session-only'
    }),
    constraints: Object.freeze({
      sessionOnly: true,
      destructiveAllowed: false,
      executionTarget: 'local-first'
    })
  };
}

async function createProjectFromRenderer(input) {
  const payload = sanitizeProjectInput(input);
  let authorizedEntryId = null;

  if (payload.workspacePath && path.resolve(payload.workspacePath) !== path.resolve(PROJECT_ROOT)) {
    const existing = typeof folderAccessManager.list === 'function'
      ? await folderAccessManager.list() : [];
    const wanted = path.resolve(payload.workspacePath).toLowerCase();
    const alreadyAuthorized = existing.some((entry) => (
      entry && entry.state === 'active' &&
      [entry.path, entry.realPath].some((candidate) => (
        typeof candidate === 'string' && path.resolve(candidate).toLowerCase() === wanted
      ))
    ));

    try {
      const results = await folderAccessManager.authorize([payload.workspacePath], {
        conversationId: payload.conversationId,
        persist: false,
        origin: 'user-picker',
        permissions: { read: true, write: true, destructive: false }
      });
      if (!alreadyAuthorized && Array.isArray(results) && results[0]) {
        authorizedEntryId = results[0].id || null;
      }
    } catch (error) {
      throw error;
    }
  }

  try {
    const checkedPath = payload.workspacePath
      ? assertAuthorizedProjectPath(payload.workspacePath) : null;
    return projectExecutionManager.createProject({
      name: payload.name,
      objective: payload.objective,
      description: payload.description,
      workspacePath: checkedPath,
      conversationId: payload.conversationId,
      scope: payload.scope,
      constraints: payload.constraints
    });
  } catch (error) {
    // Nenhuma autorizacao parcial pode sobrar se a criacao falhar.
    if (authorizedEntryId && typeof folderAccessManager.revoke === 'function') {
      try { await folderAccessManager.revoke(authorizedEntryId); } catch {}
    }
    throw error;
  }
}

function folderAccessOptions(input) {
  return input && typeof input === 'object' && !Array.isArray(input) ? input : {};
}

async function chooseFolderPaths(event) {
  assertTrustedToolManagerIpc(event);
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Adicionar pastas ao ORION IA',
    buttonLabel: 'Selecionar pastas',
    properties: ['openDirectory', 'multiSelections']
  });
  if (result.canceled) return [];
  return (result.filePaths || []).filter(item => typeof item === 'string' && item);
}

// Resumo curto da raiz autorizada. Nunca devolve a arvore de arquivos ao
// renderer: a leitura de arquivos internos continua sob demanda pelas ferramentas.
function compactProjectContext(root) {
  const empty = { status: 'unavailable', fileCount: 0, symbolCount: 0 };
  if (!codeIntelligence || typeof codeIntelligence.getStructure !== 'function') return empty;
  try {
    const structure = codeIntelligence.getStructure(root);
    const limited = (value, max = 8) => Array.isArray(value) ? value.slice(0, max) : [];
    return {
      status: 'ready',
      fileCount: Number(structure && structure.fileCount) || 0,
      symbolCount: Number(structure && structure.symbolCount) || 0,
      languages: limited(structure && structure.languages),
      frameworks: limited(structure && structure.frameworks),
      entryPoints: limited(structure && structure.entryPoints),
      buildSystems: limited(structure && structure.buildSystems),
      testSystems: limited(structure && structure.testSystems),
      configFileCount: Array.isArray(structure && structure.configFiles) ? structure.configFiles.length : 0,
      circularDependencies: Number(structure && structure.circularDependencies) || 0,
      duplicates: Number(structure && structure.duplicates) || 0
    };
  } catch (error) {
    appendLog('Falha ao reconhecer estrutura do projeto: ' + safeProviderError(error));
    return empty;
  }
}

// Fluxo independente de "Adicionar projeto": somente um diretorio nativo,
// nunca o seletor de anexos. A raiz escolhida e registrada como workspace de
// leitura da conversa; a estrutura interna fica sob demanda nas ferramentas.
async function chooseProjectFolder(event, conversationId) {
  assertTrustedToolManagerIpc(event);
  if (typeof conversationId !== 'string' || !PROJECT_CONVERSATION_PATTERN.test(conversationId)) {
    throw new Error('Identificador de conversa invalido.');
  }
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Selecionar pasta do projeto',
    buttonLabel: 'Selecionar pasta',
    properties: ['openDirectory']
  });
  if (result.canceled || !Array.isArray(result.filePaths) || !result.filePaths.length) {
    return { canceled: true, project: null };
  }
  const root = path.resolve(result.filePaths[0]);
  const authorized = await folderAccessManager.authorize([root], {
    conversationId,
    persist: false,
    origin: 'user-picker',
    permissions: { read: true, write: false, destructive: false }
  });
  const workspace = workspaceSession.get(conversationId);
  return {
    canceled: false,
    project: {
      name: path.basename(root),
      path: root,
      workspacePath: workspace && workspace.path ? workspace.path : root,
      authorizedId: authorized && authorized[0] ? authorized[0].id : null,
      accessMode: 'read',
      context: compactProjectContext(root)
    }
  };
}

async function listFolderAccess(event) {
  assertTrustedToolManagerIpc(event);
  await folderAccessManager.load();
  await folderAccessManager.refresh();
  return folderAccessManager.list();
}

ipcMain.handle('orion:folders:choose', async (event) => chooseFolderPaths(event));
ipcMain.handle('orion:folders:list', async (event) => listFolderAccess(event));
ipcMain.handle('orion:folders:set-persist', async (event, enabled) => {
  assertTrustedToolManagerIpc(event);
  return folderAccessManager.setPersistence(enabled === true);
});
ipcMain.handle('orion:folders:authorize', async (event, paths, input) => {
  assertTrustedToolManagerIpc(event);
  const options = folderAccessOptions(input);
  return folderAccessManager.authorize(paths, {
    conversationId: options.conversationId,
    persist: options.persist === true,
    origin: options.origin,
    permissions: {
      read: options.read !== false,
      write: options.write === true,
      destructive: options.destructive === true
    }
  });
});
ipcMain.handle('orion:folders:set-permissions', async (event, id, input) => {
  assertTrustedToolManagerIpc(event);
  const options = folderAccessOptions(input);
  const permissions = {
    read: options.read !== false,
    write: options.write === true,
    destructive: options.destructive === true
  };
  // A confirmacao de modo destrutivo nao pode ser um booleano enviado pelo renderer.
  if (permissions.destructive) {
    const decision = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      buttons: ['Cancelar', 'Confirmar'],
      defaultId: 0,
      cancelId: 0,
      message: 'Ativar modo destrutivo para esta pasta?',
      detail: 'Operacoes irreversiveis exigem confirmacao nativa adicional antes da execucao.'
    });
    if (decision.response !== 1) return { canceled: true };
  }
  return folderAccessManager.setPermissions(id, permissions, { confirmed: permissions.destructive });
});
ipcMain.handle('orion:folders:activate', async (event, input) => {
  assertTrustedToolManagerIpc(event);
  const options = folderAccessOptions(input);
  const activated = await folderAccessManager.activate(options.conversationId, options.ids || []);
  await toolBroker.refreshScopes().catch(() => {});
  sendStatus();
  return activated;
});
ipcMain.handle('orion:folders:revoke', async (event, id) => {
  assertTrustedToolManagerIpc(event);
  const result = await folderAccessManager.revoke(id);
  await toolBroker.refreshScopes().catch(() => {});
  sendStatus();
  return result;
});
ipcMain.handle('orion:folders:check', async (event, id) => {
  assertTrustedToolManagerIpc(event);
  return folderAccessManager.check(id);
});
ipcMain.handle('orion:folders:destructive:plan', async (event, plan) => {
  assertTrustedToolManagerIpc(event);
  return folderAccessManager.planDestructive(plan);
});
ipcMain.handle('orion:folders:destructive:confirm', async (event, id, approved) => {
  assertTrustedToolManagerIpc(event);
  return folderAccessManager.confirmDestructive(id, approved === true);
});
ipcMain.handle('orion:folders:destructive:execute', async (event, token) => {
  assertTrustedToolManagerIpc(event);
  return folderAccessManager.executeDestructive(token);
});

ipcMain.handle('orion:attachments:select', async (event) => {
  assertTrustedToolManagerIpc(event);
  return selectChatAttachments(event);
});
ipcMain.handle('orion:attachments:drop', async (event, filePaths) => {
  assertTrustedToolManagerIpc(event);
  return readDroppedChatAttachments(event, filePaths);
});

ipcMain.handle('orion:models:list', async (event) => {
  assertTrustedToolManagerIpc(event);
  return getModelCatalog();
});

ipcMain.handle('orion:models:select', async (event, modelId) => {
  assertTrustedToolManagerIpc(event);
  return selectModelById(modelId);
});

ipcMain.handle('orion:models:directory:choose', async (event) => {
  assertTrustedToolManagerIpc(event);
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Selecionar pasta de modelos locais',
    buttonLabel: 'Selecionar pasta',
    properties: ['openDirectory']
  });
  if (result.canceled || !Array.isArray(result.filePaths) || !result.filePaths.length) {
    return { canceled: true };
  }
  return { canceled: false, ...publicModelsDirectory(resolveModelsDirectoryInput(result.filePaths[0])) };
});

ipcMain.handle('orion:models:directory:validate', async (event, candidate) => {
  assertTrustedToolManagerIpc(event);
  return publicModelsDirectory(resolveModelsDirectoryInput(candidate));
});

ipcMain.handle('orion:models:directory:set', async (event, candidate) => {
  assertTrustedToolManagerIpc(event);
  const validated = resolveModelsDirectoryInput(candidate);
  const current = loadJson(SETTINGS_FILE, {});
  const persisted = {
    ...(current && typeof current === 'object' && !Array.isArray(current) ? current : {}),
    modelsDirectory: relativeToRuntimeRoot(validated.path)
  };
  saveJsonAtomic(SETTINGS_FILE, persisted);
  sendStatus();
  return publicModelsDirectory(validated);
});

ipcMain.handle('orion:models:unload', async (event) => {
  assertTrustedToolManagerIpc(event);
  return localRuntimeController.runExclusive(async () => {
    assertNoActiveChat();
    if (isCloudModeActive()) {
      throw new Error('O modo nuvem esta ativo; o servidor local ja foi suspenso.');
    }
    const before = await serverSupervisor.status();
    if (!before.serverOwnedByApp) {
      throw new Error('Somente o servidor iniciado por esta instancia pode ser descarregado.');
    }
    const stopped = await serverSupervisor.stopOwned();
    if (!stopped) throw new Error('Nao foi possivel confirmar o encerramento do servidor local.');
    const after = await serverSupervisor.status();
    if (after.serverOwnedByApp || after.connected) {
      throw new Error('O encerramento do servidor local nao foi confirmado.');
    }
    sendStatus();
    return {
      unloaded: true,
      modelId: before.loadedModelPath ? relativeToRuntimeRoot(before.loadedModelPath) : ''
    };
  });
});

ipcMain.handle('orion:models:open-log', async (event) => {
  assertTrustedToolManagerIpc(event);
  await shell.showItemInFolder(SERVER_LOG);
  return { opened: true };
});

// Superficie PRO do provedor de IA: apenas os canais abaixo sao expostos ao
// renderizador. Nenhum segredo atravessa esta fronteira; o renderer recebe só
// estado publico (status, mascara e metadados do catalogo).
ipcMain.handle('orion:provider:state', async (event) => {
  assertTrustedToolManagerIpc(event);
  return cloudProviderService.getPanelState();
});

ipcMain.handle('orion:provider:save-key', async (event, input) => {
  assertTrustedToolManagerIpc(event);
  const clean = validateProviderKeyInput(input);
  if (activeChatRequests > 0) throw new Error('Aguarde a resposta atual terminar antes de alterar a credencial.');
  const state = await cloudProviderService.saveProvider(clean);
  const sync = localRuntimeController.syncWithCloudState();
  sync.catch((error) => appendLog('Falha ao sincronizar o servidor local apos salvar a credencial: ' + safeProviderError(error)));
  sendStatus();
  return state;
});

ipcMain.handle('orion:provider:test', async (event, input) => {
  assertTrustedToolManagerIpc(event);
  const raw = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  assertProviderId(raw.providerId || 'nvidia');
  // Teste individual de modelo: nunca recebe chave do renderer e nunca usa
  // histórico, contexto ou anexos da conversa.
  if (raw.modelId !== undefined) {
    if (activeChatRequests > 0) throw new Error('Aguarde a resposta atual terminar antes de testar um modelo.');
    return cloudProviderService.testModel(String(raw.modelId));
  }
  const clean = validateProviderKeyInput({ ...raw, providerId: raw.providerId || 'nvidia' }, true);
  return cloudProviderService.testConnection(clean);
});

ipcMain.handle('orion:provider:refresh', async (event, providerId) => {
  assertTrustedToolManagerIpc(event);
  const state = await cloudProviderService.refreshProviderModels(assertProviderId(providerId));
  const sync = localRuntimeController.syncWithCloudState();
  sync.catch((error) => appendLog('Falha ao sincronizar o servidor local apos atualizar o catalogo: ' + safeProviderError(error)));
  sendStatus();
  return state;
});

ipcMain.handle('orion:provider:select', async (event, input) => {
  assertTrustedToolManagerIpc(event);
  const selection = validateProviderModelInput(input);
  return localRuntimeController.runExclusive(async () => {
    assertNoActiveChat();
    if (selection.providerId === 'local') {
      await enterLocalModeTransactional();
      sendStatus();
      return cloudProviderService.getPanelState();
    }
    return selectProviderModelTransactional(selection);
  });
});

ipcMain.handle('orion:provider:use-local', async (event) => {
  assertTrustedToolManagerIpc(event);
  return localRuntimeController.runExclusive(async () => {
    assertNoActiveChat();
    await enterLocalModeTransactional();
    sendStatus();
    return cloudProviderService.getPanelState();
  });
});

ipcMain.handle('orion:provider:remove', async (event, providerId) => {
  assertTrustedToolManagerIpc(event);
  if (activeChatRequests > 0) throw new Error('Aguarde a resposta atual terminar antes de remover a credencial.');
  const state = cloudProviderService.removeProvider(assertProviderId(providerId));
  const sync = localRuntimeController.syncWithCloudState();
  sync.catch((error) => appendLog('Falha ao sincronizar o servidor local apos remover a credencial: ' + safeProviderError(error)));
  sendStatus();
  return state;
});

// Superficie de leitura de fontes do projeto para o preview de interface.
// Somente arquivos estaticos do diretorio 01-INTERFACE, lista branca fixa.
// Nunca expoe segredos, credenciais ou arquivos fora da raiz da interface.
const PROJECT_SOURCE_ALLOWLIST = Object.freeze([
  'index.html', 'styles.css', 'p0.css', 'renderer.js', 'main.js', 'preload.js',
  'src/renderer/pro-shell.js', 'src/renderer/pro.css',
  'src/main/services/mcp-console.cjs', 'src/main/services/model-directory.cjs',
  'src/main/services/runtime-context.cjs', 'src/main/services/session-manager.cjs',
  'src/main/services/agent-policy.cjs',
  'src/renderer/agent-panel.js', 'src/renderer/diff-view.js',
  'src/renderer/filesystem-tree.js', 'src/renderer/mcp-panel.js',
  'src/renderer/models-panel.js', 'src/renderer/p0-core.js', 'src/renderer/p0-shell.js',
  'src/renderer/project-modal.js', 'src/renderer/session-panel.js'
]);

ipcMain.handle('orion:project-source', async (event, fileName) => {
  assertTrustedToolManagerIpc(event);
  if (typeof fileName !== 'string' || !fileName || !PROJECT_SOURCE_ALLOWLIST.includes(fileName)) {
    throw new Error('Arquivo nao permitido para preview de codigo.');
  }
  const filePath = path.join(PROJECT_ROOT, '01-INTERFACE', fileName);
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    return { ok: true, fileName, content };
  } catch (error) {
    appendLog('Falha ao ler arquivo de origem para preview: ' + fileName + ' - ' + error.message);
    return { ok: false, fileName, error: error.message };
  }
});

// Handlers legados mantidos apenas para compatibilidade estrutural do backend;
// a shell PRO nao os expoe. Passam pelas mesmas validacoes dos canais novos.
ipcMain.handle('orion:cloud:list', async (event) => {
  assertTrustedToolManagerIpc(event);
  return cloudProviderService.getPanelState();
});

ipcMain.handle('orion:cloud:save-key', async (event, input) => {
  assertTrustedToolManagerIpc(event);
  return cloudProviderService.saveProvider(validateProviderKeyInput(input));
});

ipcMain.handle('orion:cloud:refresh', async (event, providerId) => {
  assertTrustedToolManagerIpc(event);
  return cloudProviderService.refreshProviderModels(assertProviderId(providerId));
});

ipcMain.handle('orion:cloud:select', async (event, providerId, modelId) => {
  assertTrustedToolManagerIpc(event);
  return localRuntimeController.runExclusive(async () => {
    assertNoActiveChat();
    return selectProviderModelTransactional(validateProviderModelInput({
      providerId, modelId, consent: cloudProviderService.hasRemoteConsent('nvidia')
    }));
  });
});

ipcMain.handle('orion:cloud:use-local', async (event) => {
  assertTrustedToolManagerIpc(event);
  return localRuntimeController.runExclusive(async () => {
    assertNoActiveChat();
    await enterLocalModeTransactional();
    return cloudProviderService.getPanelState();
  });
});

ipcMain.handle('orion:cloud:remove', async (event, providerId) => {
  assertTrustedToolManagerIpc(event);
  return cloudProviderService.removeProvider(assertProviderId(providerId));
});

ipcMain.handle('orion:agents:list', async (event) => {
  assertTrustedToolManagerIpc(event);
  return readAgentRegistry();
});

// Catálogo completo para a chavinha: agentes executáveis aceitos pelo backend,
// indisponíveis e metadados da descoberta em 08-AGENTES. Somente leitura.
ipcMain.handle('orion:agents:catalog', async (event) => {
  assertTrustedToolManagerIpc(event);
  return readAgentCatalog();
});

ipcMain.handle('orion:agents:save', async (event, input) => {
  assertTrustedToolManagerIpc(event);
  return saveAgentDefinition(input);
});

ipcMain.handle('orion:agents:delete', async (event, agentId) => {
  assertTrustedToolManagerIpc(event);
  return deleteAgentDefinition(agentId);
});

ipcMain.handle('orion:get-status', async (event) => {
  assertTrustedToolManagerIpc(event);
  return getServerStatus();
});
ipcMain.handle('orion:connect', async (event) => {
  assertTrustedToolManagerIpc(event);
  return localRuntimeController.runExclusive(async () => {
    assertNoActiveChat();
    await enterLocalModeTransactional();
    return getServerStatus();
  });
});
ipcMain.handle('orion:send-message', async (event, messages, agentId, effortId, conversationId) => {
  assertTrustedToolManagerIpc(event);
  if (modelSwitchPromise) throw new Error('Aguarde a troca de modelo terminar.');
  activeChatRequests += 1;
  try { return await chatService.run(messages, agentId, effortId, conversationId); }
  finally { activeChatRequests -= 1; }
});
// v2/v3 — streaming real: o delta vem do servidor local ou do NVIDIA NIM via
// ChatService e é enviado somente ao webContents que originou a solicitação.
ipcMain.handle('orion:chat-stream', async (event, messages, agentId, effortId, conversationId, requestId) => {
  assertTrustedToolManagerIpc(event);
  if (modelSwitchPromise) throw new Error('Aguarde a troca de modelo terminar.');
  if (typeof requestId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    throw new Error('Identificador de solicitação inválido.');
  }
  if (activeChatControllers.has(requestId)) throw new Error('Solicitação já está em andamento.');
  const sender = event.sender;
  const controller = new AbortController();
  activeChatControllers.set(requestId, controller);
  const onDelta = (content) => {
    try {
      if (sender && !sender.isDestroyed() && !controller.signal.aborted) {
        sender.send('orion:chat-delta', {
          conversationId: conversationId || null,
          requestId,
          content: String(content)
        });
      }
    } catch {}
  };
  activeChatRequests += 1;
  try {
    if (controller.signal.aborted) throw new Error('Geração interrompida.');
    return await chatService.run(messages, agentId, effortId, conversationId, {
      onDelta,
      signal: controller.signal
    });
  } finally {
    activeChatControllers.delete(requestId);
    activeChatRequests -= 1;
  }
});
ipcMain.handle('orion:chat-cancel', async (event, requestId) => {
  assertTrustedToolManagerIpc(event);
  if (typeof requestId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    throw new Error('Identificador de solicitação inválido.');
  }
  const controller = activeChatControllers.get(requestId);
  if (!controller) return false;
  controller.abort();
  return true;
});
ipcMain.handle('orion:load-history', async (event) => {
  assertTrustedToolManagerIpc(event);
  return historyStore.load();
});
ipcMain.handle('orion:save-history', async (event, history) => {
  assertTrustedToolManagerIpc(event);
  return historyStore.save(history);
});

function commitSessionChange(operation) {
  const result = operation(historyStore.load());
  // O renderer guarda os mais novos no início; limitamos aqui para não
  // descartar a sessão alterada antes de persistir.
  const bounded = result.history.length > 100 ? result.history.slice(0, 100) : result.history;
  historyStore.save(bounded);
  return result.session;
}

ipcMain.handle('orion:session:list', async (event) => {
  assertTrustedToolManagerIpc(event);
  return sessionManager.list(historyStore.load());
});
ipcMain.handle('orion:session:archive', async (event, sessionId) => {
  assertTrustedToolManagerIpc(event);
  return commitSessionChange((history) => sessionManager.archive(history, sessionId, sessionNow()));
});
ipcMain.handle('orion:session:restore', async (event, sessionId) => {
  assertTrustedToolManagerIpc(event);
  return commitSessionChange((history) => sessionManager.restore(history, sessionId, sessionNow()));
});
ipcMain.handle('orion:session:rename', async (event, sessionId, title) => {
  assertTrustedToolManagerIpc(event);
  return commitSessionChange((history) => sessionManager.rename(history, sessionId, title, sessionNow()));
});
ipcMain.handle('orion:session:branch', async (event, sessionId, input) => {
  assertTrustedToolManagerIpc(event);
  const options = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const autoRename = loadJson(SETTINGS_FILE, {}).autoRenameOnBranch === true;
  return commitSessionChange((history) => sessionManager.branch(history, sessionId, {
    newId: `chat-${crypto.randomUUID()}`,
    autoRename,
    messageLimit: options.messageLimit
  }, sessionNow()));
});

ipcMain.handle('orion:session:delete', async (event, sessionId) => {
  assertTrustedToolManagerIpc(event);
  const session = commitSessionChange((history) => sessionManager.delete(history, sessionId, sessionNow()));
  return session;
});

function validateHistoryFile(history) {
  if (!Array.isArray(history) || history.length > 100) {
    throw new Error('Arquivo de histórico inválido.');
  }
  const serialized = JSON.stringify(history);
  if (Buffer.byteLength(serialized, 'utf8') > 2 * 1024 * 1024) {
    throw new Error('O arquivo de histórico excede o limite permitido.');
  }
  return history;
}

ipcMain.handle('orion:history:export', async (event) => {
  assertTrustedToolManagerIpc(event);
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Exportar histórico do ORION IA',
    defaultPath: 'historico-orion-ia.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (result.canceled || !result.filePath) return { canceled: true, filePath: null };
  const serialized = JSON.stringify(validateHistoryFile(historyStore.load()), null, 2);
  if (Buffer.byteLength(serialized, 'utf8') > 2 * 1024 * 1024) {
    throw new Error('O histórico formatado excede o limite permitido.');
  }
  fs.writeFileSync(result.filePath, serialized, 'utf8');
  return { canceled: false, filePath: result.filePath };
});

ipcMain.handle('orion:history:import', async (event) => {
  assertTrustedToolManagerIpc(event);
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Importar histórico do ORION IA',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (result.canceled || !result.filePaths || !result.filePaths.length) return { canceled: true, history: null };
  const raw = fs.readFileSync(result.filePaths[0], 'utf8');
  const parsed = JSON.parse(raw);
  const history = validateHistoryFile(parsed);
  historyStore.save(history);
  return { canceled: false, history: historyStore.load(), filePath: result.filePaths[0] };
});

function sanitizeTrashInput(input, allowed) {
  const raw = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  for (const key of Object.keys(raw)) {
    if (!allowed.includes(key)) throw new Error('Campo de lixeira não permitido: ' + key);
  }
  const result = {};
  for (const key of allowed) {
    if (raw[key] !== undefined) result[key] = raw[key];
  }
  if (result.minAgeMs !== undefined &&
      (!Number.isFinite(result.minAgeMs) || result.minAgeMs < 0 || result.minAgeMs > 30 * 24 * 60 * 60 * 1000)) {
    throw new Error('Intervalo de análise inválido.');
  }
  for (const key of ['query', 'extension', 'category', 'sortBy', 'order', 'conflict', 'reason']) {
    if (result[key] !== undefined && typeof result[key] !== 'string') throw new Error('Parâmetro de lixeira inválido.');
  }
  for (const key of ['confirmed']) {
    if (result[key] !== undefined && typeof result[key] !== 'boolean') throw new Error('Confirmação inválida.');
  }
  for (const key of ['expectedCount']) {
    if (result[key] !== undefined && !Number.isSafeInteger(result[key])) throw new Error('Contagem inválida.');
  }
  for (const key of ['ids']) {
    if (result[key] !== undefined &&
        (!Array.isArray(result[key]) || result[key].length > 1000 ||
         result[key].some((id) => typeof id !== 'string' || !id || id.length > 64))) {
      throw new Error('Seleção de arquivos inválida.');
    }
  }
  return result;
}

ipcMain.handle('orion:trash:stats', async (event) => {
  assertTrustedToolManagerIpc(event);
  return projectTrashService.stats();
});

ipcMain.handle('orion:trash:analyze', async (event, input = {}) => {
  assertTrustedToolManagerIpc(event);
  return projectTrashService.analyze(sanitizeTrashInput(input, ['minAgeMs']));
});

ipcMain.handle('orion:trash:list', async (event, input = {}) => {
  assertTrustedToolManagerIpc(event);
  return projectTrashService.listTrash(sanitizeTrashInput(input, ['query', 'extension', 'category', 'sortBy', 'order']));
});

ipcMain.handle('orion:trash:move', async (event, input = {}) => {
  assertTrustedToolManagerIpc(event);
  return projectTrashService.moveToTrash(sanitizeTrashInput(input, ['ids', 'reason']));
});

ipcMain.handle('orion:trash:restore', async (event, input = {}) => {
  assertTrustedToolManagerIpc(event);
  return projectTrashService.restore(sanitizeTrashInput(input, ['ids', 'confirmed', 'conflict']));
});

ipcMain.handle('orion:trash:delete', async (event, input = {}) => {
  assertTrustedToolManagerIpc(event);
  return projectTrashService.deleteEntries(sanitizeTrashInput(input, ['ids', 'confirmed']));
});

ipcMain.handle('orion:trash:empty', async (event, input = {}) => {
  assertTrustedToolManagerIpc(event);
  return projectTrashService.empty(sanitizeTrashInput(input, ['confirmed', 'expectedCount']));
});

ipcMain.handle('orion:agent:policy', async (event) => {
  assertTrustedToolManagerIpc(event);
  // A confirmacao de leitura e obrigatoria na arquitetura atual; nao depende
  // de um campo opcional gravado em preferencias legadas.
  return readAgentPolicy(TOOL_REGISTRY_FILE, { confirmReadTools: true });
});

ipcMain.handle('orion:mcp:template', async (event) => {
  assertTrustedToolManagerIpc(event);
  return { config: mcpConsole.template() };
});

ipcMain.handle('orion:mcp:validate-config', async (event, config) => {
  assertTrustedToolManagerIpc(event);
  return mcpConsole.validate(config);
});

function sanitizeUiSettings(input) {
  const raw = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const ratio = Number(raw.chatPreviewRatio);
  return {
    chatPreviewRatio: raw.chatPreviewRatio === undefined || !Number.isFinite(ratio)
      ? 0.55 : Math.min(0.8, Math.max(0.2, ratio)),
    theme: ['light', 'dark', 'system'].includes(raw.theme) ? raw.theme : 'dark',
    density: ['comfortable', 'compact'].includes(raw.density) ? raw.density : 'comfortable',
    showTimes: raw.showTimes !== false,
    showRoles: raw.showRoles !== false,
    showToolActivity: raw.showToolActivity !== false,
    reducedMotion: raw.reducedMotion === true,
    confirmDestructive: raw.confirmDestructive !== false,
    autoFocusInput: raw.autoFocusInput !== false,
    showSuggestions: raw.showSuggestions !== false
  };
}

ipcMain.handle('orion:get-settings', async (event) => {
  assertTrustedToolManagerIpc(event);
  const current = preferencesService.get();
  const selected = getSelectedModelInfo();
  const enabled = readAgentRegistry().filter((item) => item.enabled);
  const selectedAgent = enabled.find((item) => item.id === current.selectedAgentId) || enabled.find((item) => item.id === 'geral');
  let activeCloud = null;
  try { activeCloud = cloudProviderService.getActiveSummary(); } catch { activeCloud = null; }
  const runtimeCloud = typeof isCloudModeActive === 'function' ? isCloudModeActive() : Boolean(activeCloud);
  const activeProviderId = runtimeCloud || activeCloud ? 'nvidia'
    : (['local', 'nvidia'].includes(current.activeProviderId) ? current.activeProviderId : 'local');
  const nvidiaModelId = typeof current.nvidiaModelId === 'string' && current.nvidiaModelId
    ? current.nvidiaModelId
    : (activeCloud && typeof activeCloud.modelId === 'string' ? activeCloud.modelId : '');
  return {
    fontScale: [1, 1.125, 1.25, 1.375].includes(Number(current.fontScale)) ? Number(current.fontScale) : 1,
    highContrast: Boolean(current.highContrast),
    surfaceTone: ['deep', 'graphite'].includes(current.surfaceTone) ? current.surfaceTone : 'deep',
    sidebarMode: ['expanded', 'compact'].includes(current.sidebarMode) ? current.sidebarMode : 'expanded',
    autoRenameOnBranch: current.autoRenameOnBranch === true,
    allowParallel: current.allowParallel === true,
    diffLayout: ['unified', 'side-by-side'].includes(current.diffLayout) ? current.diffLayout : 'unified',
    confirmReadTools: true,
    modelsDirectory: MODELS_DIRECTORY_VIEW.relative,
    activeProviderId,
    selectedModelId: selected.id,
    localModelId: selected.id,
    nvidiaModelId,
    selectedAgentId: selectedAgent ? selectedAgent.id : 'geral',
    effort: ['leve', 'equilibrado', 'forte', 'maximo'].includes(current.effort) ? current.effort : 'equilibrado',
    ...sanitizeUiSettings(current)
  };
});

// O catálogo NIM é dinâmico e vem de GET /v1/models. Quando há catálogo
// disponível, somente modelos aptos para chat podem ser gravados. O modelo já
// ativo continua aceito para não invalidar uma preferência herdada.
function nvidiaCatalogAllowlist() {
  try {
    const panel = cloudProviderService.getPanelState();
    const provider = panel && panel.provider ? panel.provider : {};
    const allowed = new Map();
    for (const card of Array.isArray(provider.modelCards) ? provider.modelCards : []) {
      if (card && typeof card.id === 'string' && card.id &&
          ['available', 'undeclared'].includes(card.status)) {
        allowed.set(card.id, card.status);
      }
    }
    const activeId = panel && panel.active && typeof panel.active.modelId === 'string'
      ? panel.active.modelId : '';
    if (activeId) allowed.set(activeId, 'active');
    return allowed.size ? allowed : null;
  } catch {
    return null;
  }
}

ipcMain.handle('orion:save-settings', async (event, settings) => {
  assertTrustedToolManagerIpc(event);
  const surfaceTone = ['deep', 'graphite'].includes(settings?.surfaceTone) ? settings.surfaceTone : 'deep';
  const sidebarMode = ['expanded', 'compact'].includes(settings?.sidebarMode) ? settings.sidebarMode : 'expanded';
  const autoRenameOnBranch = settings?.autoRenameOnBranch === true;
  const allowParallel = settings?.allowParallel === true;
  const diffLayout = ['unified', 'side-by-side'].includes(settings?.diffLayout) ? settings.diffLayout : 'unified';
  const currentRaw = loadJson(SETTINGS_FILE, {});
  const currentDirectory = currentRaw && !Array.isArray(currentRaw) && typeof currentRaw.modelsDirectory === 'string'
    ? currentRaw.modelsDirectory : null;
  const nvidiaModelId = typeof settings?.nvidiaModelId === 'string' ? settings.nvidiaModelId.trim() : '';
  const allowedNvidia = nvidiaModelId ? nvidiaCatalogAllowlist() : null;
  if (allowedNvidia && !allowedNvidia.has(nvidiaModelId)) {
    throw new Error('Modelo NIM informado não está no catálogo oficial.');
  }
  const activeProviderId = ['local', 'nvidia'].includes(settings?.activeProviderId)
    ? settings.activeProviderId
    : (typeof isCloudModeActive === 'function' && isCloudModeActive() ? 'nvidia' : 'local');
  const localModelId = typeof settings?.localModelId === 'string' ? settings.localModelId : settings?.selectedModelId;
  const updated = updatePreferences({
    fontScale: settings?.fontScale,
    highContrast: settings?.highContrast,
    selectedAgentId: settings?.selectedAgentId,
    effort: settings?.effort,
    activeProviderId,
    localModelId,
    nvidiaModelId
  });
  // PreferencesService so persiste as chaves que conhece. As duas preferencias
  // exclusivas da shell sao gravadas aqui, sem alterar o servico compartilhado.
  const ui = sanitizeUiSettings(settings);
  const persisted = {
    ...updated, surfaceTone, sidebarMode, autoRenameOnBranch, allowParallel, diffLayout,
    ...ui
  };
  // A pasta de modelos e exclusiva da shell: PreferencesService a descarta.
  if (currentDirectory !== null) persisted.modelsDirectory = currentDirectory;
  saveJsonAtomic(SETTINGS_FILE, persisted);
  return persisted;
});

ipcMain.handle('orion:open-project-folder', async (event) => {
  assertTrustedToolManagerIpc(event);
  return shell.openPath(PROJECT_ROOT);
});
ipcMain.handle('orion:copy-text', async (event, text) => {
  assertTrustedToolManagerIpc(event);
  if (typeof text !== 'string' || !text.length || text.length > 512 * 1024) {
    throw new Error('Texto para copiar inválido.');
  }
  clipboard.writeText(text);
  return true;
});
ipcMain.handle('orion:export-transcript', async (event, payload) => {
  assertTrustedToolManagerIpc(event);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      typeof payload.markdown !== 'string' || payload.markdown.length > 8 * 1024 * 1024) {
    throw new Error('Transcrição de exportação inválida.');
  }
  const baseName = String(payload.fileName || 'conversa-orion')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 80) || 'conversa-orion';
  const suggested = baseName.toLowerCase().endsWith('.md') ? baseName : baseName + '.md';
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Exportar conversa',
    defaultPath: path.join(app.getPath('documents'), suggested),
    buttonLabel: 'Exportar',
    filters: [
      { name: 'Markdown', extensions: ['md'] },
      { name: 'Texto', extensions: ['txt'] }
    ]
  });
  if (result.canceled || !result.filePath) return { canceled: true };
  await fs.promises.writeFile(result.filePath, payload.markdown, 'utf8');
  if (payload.open === true) await shell.openPath(result.filePath);
  return { canceled: false, filePath: result.filePath };
});
ipcMain.handle('orion:tool-decision', async (event, payload) => {
  assertTrustedToolManagerIpc(event);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      typeof payload.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.id) ||
      typeof payload.approved !== 'boolean') {
    throw new Error('Decisao de ferramenta invalida.');
  }
  const pending = pendingApprovals.get(payload.id);
  if (!pending || pending.ownerId !== event.sender.id) throw new Error('Aprovacao de ferramenta nao encontrada para esta janela.');
  pending.resolve(payload.approved);
  return true;
});

ipcMain.handle('orion:reasoning:analyze', async (event, request, context = {}) => {
  assertTrustedToolManagerIpc(event);
  return reasoningOrchestrator.taskUnderstanding.analyze(request, context);
});

ipcMain.handle('orion:reasoning:plan', async (event, request, context = {}) => {
  assertTrustedToolManagerIpc(event);
  const cleanContext = sanitizeReasoningContext(context);
  const workspacePath = cleanContext.workspacePath ? assertAuthorizedProjectPath(cleanContext.workspacePath) : PROJECT_ROOT;
  const understanding = reasoningOrchestrator.taskUnderstanding.analyze(request, { ...cleanContext, workspacePath });
  const projectContext = await reasoningOrchestrator.contextAnalyzer.analyzeProject(workspacePath);
  const plan = reasoningOrchestrator.planningEngine.createPlan(understanding, { ...cleanContext, workspacePath, projectContext });
  const taskDescription = typeof request === 'string'
    ? request
    : (request && (request.description || request.task || request.text)) || '';
  const integrated = adaptivePlanningIntegration.integrate(plan, taskDescription, cleanContext);
  return integrated.plan;
});

ipcMain.handle('orion:reasoning:execute', async (event, plan) => {
  assertTrustedToolManagerIpc(event);
  return reasoningOrchestrator.executionController.executePlan(plan);
});

// Fase 04.1 — canais explícitos e isolados do ciclo de projetos. Não são
// chamados pelo chat e exigem a mesma origem confiável dos demais controles.
ipcMain.handle('orion:project:create', async (event, input) => {
  assertTrustedToolManagerIpc(event);
  return createProjectFromRenderer(input);
});
ipcMain.handle('orion:project:list', async (event) => {
  assertTrustedToolManagerIpc(event);
  return projectExecutionManager.listProjects();
});
ipcMain.handle('orion:project:choose-folder', async (event, conversationId) =>
  chooseProjectFolder(event, conversationId));

// Projetos da shell PRO: registro persistente, seletor de workspace e análise
// de pasta anexa. Canais separados de orion:attachments:select.
ipcMain.handle('orion:ui-project:choose-workspace', async (event) => chooseUiWorkspaceFolder(event));
ipcMain.handle('orion:ui-project:list', async (event) => listUiProjects(event));
ipcMain.handle('orion:ui-project:create', async (event, input) => createUiProject(event, input));
ipcMain.handle('orion:ui-project:select', async (event, input) => selectUiProject(event, input));
ipcMain.handle('orion:ui-project:add-from-folder', async (event, conversationId) => addUiProjectFromFolder(event, conversationId));
ipcMain.handle('orion:ui-project:archive', async (event, projectId) => {
  assertTrustedToolManagerIpc(event);
  if (typeof projectId !== 'string') throw new Error('Identificador de projeto inválido.');
  return uiProjectStore.archive(projectId);
});
ipcMain.handle('orion:ui-project:restore', async (event, projectId) => {
  assertTrustedToolManagerIpc(event);
  if (typeof projectId !== 'string') throw new Error('Identificador de projeto inválido.');
  return uiProjectStore.restore(projectId);
});
ipcMain.handle('orion:ui-project:remove', async (event, projectId) => {
  assertTrustedToolManagerIpc(event);
  if (typeof projectId !== 'string') throw new Error('Identificador de projeto inválido.');
  return uiProjectStore.remove(projectId);
});
ipcMain.handle('orion:ui-project:list-archived', async (event) => {
  assertTrustedToolManagerIpc(event);
  return { projects: uiProjectStore.listArchived() };
});
ipcMain.handle('orion:folder-attachment:choose', async (event, input) => chooseFolderAttachment(event, input));
ipcMain.handle('orion:folder-attachment:archive', async (event, input) => archiveFolderAttachment(event, input));
// Etapa 6 — os canais project:plan/inspect/checkpoint/get nao eram expostos
// pelo preload, nao eram chamados pela interface e permaneciam registrados no
// processo principal. Foram removidos para reduzir superficie latente; apenas
// project:create e project:list continuam disponiveis e protegidos.

// Fase 03 — canal separado. Nao altera orion:send-message nem o fluxo de conversa.
ipcMain.handle('orion:multiagent:stats', async (event) => {
  assertTrustedToolManagerIpc(event);
  return multiagentCoordinator ? multiagentCoordinator.getStats() : { enabled: false };
});

ipcMain.handle('orion:multiagent:execute', async (event, stepData, plan) => {
  assertTrustedToolManagerIpc(event);
  if (!multiagentCoordinator) return { status: 'disabled', error: 'MULTIAGENT_DISABLED' };
  if (typeof stepData !== 'string' || stepData.trim().length === 0) {
    throw new Error('Etapa invalida para execucao multiagente.');
  }
  if (!isCloudModeActive()) await ensureServer();
  return multiagentCoordinator.execute(stepData.slice(0, 12000), plan);
});

ipcMain.handle('orion:multiagent:cancel', async (event, executionId) => {
  assertTrustedToolManagerIpc(event);
  if (!multiagentCoordinator) return { success: false, error: 'MULTIAGENT_DISABLED' };
  return multiagentCoordinator.cancel(String(executionId || ''));
});

ipcMain.handle('orion:tool-intelligence:select', async (event, goal, context = {}) => {
  assertTrustedToolManagerIpc(event);
  return toolIntelligence.selectForGoal(goal, context);
});

ipcMain.handle('orion:tool-intelligence:execute-chain', async (event, chain, input, context = {}) => {
  assertTrustedToolManagerIpc(event);
  return toolIntelligence.executeChain(chain, input, context);
});

ipcMain.handle('orion:tool-intelligence:execute-goal', async (event, goal, input, context = {}) => {
  assertTrustedToolManagerIpc(event);
  return toolIntelligence.executeGoal(goal, input, context);
});

ipcMain.handle('orion:tool-intelligence:stats', async (event) => {
  assertTrustedToolManagerIpc(event);
  return toolIntelligence.getStats();
});

ipcMain.handle('orion:quality:review', async (event, projectPath, options = {}) => {
  assertTrustedToolManagerIpc(event);
  return qualityIntelligence.reviewCode(assertAuthorizedProjectPath(projectPath), sanitizeQualityOptions(options));
});

ipcMain.handle('orion:quality:test', async (event, projectPath, options = {}) => {
  assertTrustedToolManagerIpc(event);
  return qualityIntelligence.runTests(assertAuthorizedProjectPath(projectPath), sanitizeQualityOptions(options));
});

ipcMain.handle('orion:quality:build', async (event, projectPath, options = {}) => {
  assertTrustedToolManagerIpc(event);
  return qualityIntelligence.validateBuild(assertAuthorizedProjectPath(projectPath), sanitizeQualityOptions(options));
});

ipcMain.handle('orion:quality:gate', async (event, gateName, context = {}) => {
  assertTrustedToolManagerIpc(event);
  const safeContext = { ...context };
  if (safeContext.projectPath) safeContext.projectPath = assertAuthorizedProjectPath(safeContext.projectPath);
  delete safeContext.env;
  return qualityIntelligence.evaluateQualityGate(gateName, safeContext);
});

ipcMain.handle('orion:quality:gate:define', async (event, name, criteria) => {
  assertTrustedToolManagerIpc(event);
  qualityIntelligence.defineQualityGate(name, sanitizeQualityCriteria(criteria));
  return { ok: true };
});

ipcMain.handle('orion:quality:baseline', async (event, key, metrics, thresholds) => {
  assertTrustedToolManagerIpc(event);
  if (metrics) {
    await qualityIntelligence.setBaseline(key, metrics);
    return { baselineSet: true, key };
  }
  return qualityIntelligence.compareWithBaseline(key, metrics, thresholds);
});

ipcMain.handle('orion:quality:full-check', async (event, projectPath, options = {}) => {
  assertTrustedToolManagerIpc(event);
  return qualityIntelligence.fullQualityCheck(assertAuthorizedProjectPath(projectPath), sanitizeQualityOptions(options));
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    startModelWatcher();
    createWindow();
    startRuntimeAtLaunch();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
        startRuntimeAtLaunch();
      }
    });
  });
}

ensureFolders();

let orionShutdownStarted = false;
let orionShutdownComplete = false;

async function shutdownOrionServices() {
  if (modelWatcher) {
    try { modelWatcher.close(); } catch (error) { appendLog('Falha ao fechar monitor de modelos: ' + error.message); }
    modelWatcher = null;
  }
  if (modelWatchTimer) {
    clearTimeout(modelWatchTimer);
    modelWatchTimer = null;
  }
  for (const pending of pendingApprovals.values()) pending.resolve(false);
  pendingApprovals.clear();
  localRuntimeController.requestShutdown();
  await toolBroker.stop();
  await writeService.close();
  const stopped = await serverSupervisor.shutdown();
  appendLog(stopped ? 'Servidor local pertencente a esta instancia encerrado.' : 'Nenhum servidor local pertencente a esta instancia estava ativo.');
}

app.on('before-quit', (event) => {
  if (orionShutdownComplete) return;
  event.preventDefault();
  if (orionShutdownStarted) return;
  orionShutdownStarted = true;
  appendLog('Fechamento solicitado pelo usuario. Iniciando encerramento completo do ORION.');

  const watchdog = setTimeout(() => {
    appendLog('Watchdog: fechamento excedeu 15 segundos; encerrando processo Electron.');
    orionShutdownComplete = true;
    app.exit(1);
  }, 15000);

  shutdownOrionServices()
    .catch((error) => appendLog('Erro no encerramento do ORION: ' + error.message))
    .finally(() => {
      clearTimeout(watchdog);
      orionShutdownComplete = true;
      app.quit();
    });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
