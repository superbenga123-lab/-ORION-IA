'use strict';

// Composition Root do Estagio 1 (ADR-006).
// Centraliza a criacao e o compartilhamento das instancias de servico que antes
// estavam em 01-INTERFACE/main.js. Nao altera contratos, nao cria servicos novos
// e nao contem codigo especifico do Electron: dependencias da interface sao
// injetadas pelo proprio main.js para preservar os caminhos empacotados.

const path = require('node:path');

const { AccessPolicy } = require('../access-policy.cjs');
const { AttachmentService } = require('../attachment-service.cjs');
const { JsonStore } = require('../json-store.cjs');
const { ModelCatalog } = require('../model-catalog.cjs');
const { AgentRegistry } = require('../agent-registry.cjs');
const { AgentDiscovery } = require('../agent-discovery.cjs');
const { PreferencesService } = require('../preferences-service.cjs');
const { HistoryStore } = require('../history-store.cjs');
const { McpGateway } = require('../mcp-gateway.cjs');
const { ToolBroker } = require('../tool-broker.cjs');
const { ChatService } = require('../chat-service.cjs');
const { ContextBroker } = require('../context-broker.cjs');
const { CloudProviderService } = require('../cloud-provider-service.cjs');
const { LocalRuntimeController } = require('../local-runtime-controller.cjs');
const { ReasoningOrchestrator } = require('../reasoning-engine.cjs');
const { DecisionEngine } = require('../decision-engine.cjs');
const { MultiAgentCoordinator } = require('../multiagent-coordinator.cjs');
const { ContextEvaluator } = require('../context-evaluator.cjs');
const { AdaptivePlanningEngine } = require('../adaptive-planning-engine.cjs');
const { AdaptivePlanningIntegration } = require('../adaptive-planning-integration.cjs');
const { ToolIntelligence } = require('../tool-intelligence.cjs');
const { QualityIntelligence } = require('../quality-intelligence.cjs');
const { WriteService } = require('../write-service.cjs');
const { CodeIntelligence } = require('../code-intelligence.cjs');
const { ProjectMemory } = require('../project-memory.cjs');
const { ProjectExecutionManager } = require('../project-execution-manager.cjs');
const { DynamicTaskPlanner } = require('../dynamic-task-planner.cjs');
const { ExecutionSupervisor } = require('../execution-supervisor.cjs');
const { FolderAccessManager } = require('../folder-access-manager.cjs');
const { UiProjectStore } = require('../ui-project-store.cjs');
const { FolderAttachmentService } = require('../folder-attachment-service.cjs');
const { ProjectTrashService } = require('../project-trash-service.cjs');
const { createMediaCore } = require('../media/media-core.cjs');
const { MediaAssetStore } = require('../media/media-asset-store.cjs');
const { RenderService } = require('../media/render-service.cjs');
const { createEngineRegistry } = require('../media/engine-registry.cjs');
const { createMediaProductionService } = require('../media/production-service.cjs');
const { createSceneMediaService } = require('../media/scene-media-service.cjs');

const REQUIRED_PATHS = [
  'PROJECT_ROOT',
  'PORT',
  'SERVER_EXE',
  'DEFAULT_MODELS_DIR',
  'DEFAULT_MODEL_ID',
  'MCP_ENTRY',
  'HISTORY_DIR',
  'CONFIG_DIR',
  'LOG_DIR',
  'TRASH_ROOT',
  'HISTORY_FILE',
  'SETTINGS_FILE',
  'UI_PROJECTS_FILE',
  'ATTACHMENT_ARCHIVE_DIR',
  'AGENTS_FILE',
  'CLOUD_PROVIDERS_FILE'
];

const REQUIRED_ADAPTERS = [
  'WorkspaceSession',
  'ToolManager',
  'FilesystemTree',
  'LocalServerSupervisor',
  'createMcpConsole',
  'resolveConfiguredModelsDirectory',
  'publicDirectoryView',
  'safeStorage',
  'appVersion',
  'appPath',
  'processExecPath'
];

function noop() {}
function noopAsync() { return Promise.resolve(null); }

function createCompositionRoot(options = {}) {
  const runtimeContext = options.runtimeContext;
  const paths = options.paths || {};
  const adapters = options.adapters || {};
  const hooks = options.hooks || {};
  const environment = options.environment || process.env;

  if (!runtimeContext || typeof runtimeContext !== 'object') {
    throw new TypeError('createCompositionRoot: runtimeContext e obrigatorio');
  }
  for (const key of REQUIRED_PATHS) {
    if (!Object.prototype.hasOwnProperty.call(paths, key)) {
      throw new TypeError(`createCompositionRoot: paths.${key} e obrigatorio`);
    }
  }
  for (const key of REQUIRED_ADAPTERS) {
    if (adapters[key] === undefined || adapters[key] === null) {
      throw new TypeError(`createCompositionRoot: adapters.${key} e obrigatorio`);
    }
  }

  const {
    WorkspaceSession,
    ToolManager,
    FilesystemTree,
    LocalServerSupervisor,
    createMcpConsole
  } = adapters;
  const resolveConfiguredModelsDirectory = adapters.resolveConfiguredModelsDirectory;
  const publicDirectoryView = adapters.publicDirectoryView;

  const logger = typeof hooks.logger === 'function' ? hooks.logger : noop;
  const emitActivity = typeof hooks.emitToolActivity === 'function' ? hooks.emitToolActivity : noop;
  const requestToolApproval = typeof hooks.requestToolApproval === 'function'
    ? hooks.requestToolApproval
    : async () => ({ approved: false });
  const isCloudModeActive = typeof hooks.isCloudModeActive === 'function'
    ? hooks.isCloudModeActive
    : () => false;
  const startLocalServer = typeof hooks.startLocalServer === 'function' ? hooks.startLocalServer : noopAsync;
  const ensureServer = typeof hooks.ensureServer === 'function' ? hooks.ensureServer : noopAsync;
  const sendStatus = typeof hooks.sendStatus === 'function' ? hooks.sendStatus : noop;
  const onServerStateChange = typeof hooks.onServerStateChange === 'function'
    ? hooks.onServerStateChange
    : noop;
  const onModelsDirectoryResolved = typeof hooks.onModelsDirectoryResolved === 'function'
    ? hooks.onModelsDirectoryResolved
    : noop;
  const onFoldersChanged = typeof hooks.onFoldersChanged === 'function'
    ? hooks.onFoldersChanged
    : noop;

  const ROOT = paths.PROJECT_ROOT;
  const PROTECTED_PATHS = [
    paths.CONFIG_DIR,
    paths.HISTORY_DIR,
    paths.LOG_DIR,
    path.join(ROOT, '01-INTERFACE', 'config', 'security')
  ];

  // Ordem de inicialização preservada em relação ao bloco original do main.js.

  const accessPolicy = new AccessPolicy({ root: ROOT });
  const workspaceSession = new WorkspaceSession({
    accessPolicy,
    protectedPaths: [
      paths.CONFIG_DIR,
      paths.HISTORY_DIR,
      paths.LOG_DIR,
      path.join(ROOT, '01-INTERFACE', 'config', 'security')
    ]
  });
  const folderAccessManager = new FolderAccessManager({
    file: path.join(paths.CONFIG_DIR, 'folder-access.json'),
    accessPolicy,
    workspaceSession,
    protectedPaths: PROTECTED_PATHS,
    recoveryDirectory: path.join(runtimeContext.dataRoot, 'write-recovery', 'folder-access'),
    auditFile: path.join(paths.LOG_DIR, 'folder-access-audit.log'),
    logger
  });
  const uiProjectStore = new UiProjectStore({
    file: paths.UI_PROJECTS_FILE,
    logger
  });
  const folderAttachmentService = new FolderAttachmentService({
    validateRoot: (candidate) => accessPolicy.validateScopePath(candidate),
    outputDirectory: paths.ATTACHMENT_ARCHIVE_DIR,
    logger
  });
  const projectTrashService = new ProjectTrashService({
    root: runtimeContext.dataRoot,
    trashRoot: paths.TRASH_ROOT,
    accessPolicy,
    logger
  });
  const writeService = new WriteService({
    workspaceSession,
    folderAccessManager,
    accessPolicy,
    protectedPaths: PROTECTED_PATHS,
    auditDirectory: path.join(runtimeContext.dataRoot, 'write-audit'),
    recoveryDirectory: path.join(runtimeContext.dataRoot, 'write-recovery'),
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
    mcpEntry: paths.MCP_ENTRY,
    mcpCwd: path.dirname(path.dirname(paths.MCP_ENTRY)),
    command: adapters.processExecPath,
    nodeEnv: { ELECTRON_RUN_AS_NODE: '1' },
    fallbackRoots: [ROOT],
    logger,
    onActivity: emitActivity,
    refreshIntervalMs: 15000
  });
  const mcpConsole = createMcpConsole({
    validateConfiguration: (config, options) => accessPolicy.validateMcpConfiguration(config, options),
    nodeExecutable: adapters.processExecPath,
    mcpEntry: paths.MCP_ENTRY,
    root: ROOT,
    roots: [ROOT]
  });

  const jsonStore = new JsonStore({ root: runtimeContext.dataRoot, logger });
  function loadJson(file, fallback) {
    return jsonStore.read(file, fallback);
  }
  function saveJson(file, data) {
    jsonStore.write(file, data);
  }

  const startupSettingsRaw = loadJson(paths.SETTINGS_FILE, {});
  const startupSettings = startupSettingsRaw && typeof startupSettingsRaw === 'object' && !Array.isArray(startupSettingsRaw)
    ? startupSettingsRaw : {};
  let modelsDirectoryResolution = resolveConfiguredModelsDirectory({
    root: runtimeContext.dataRoot,
    defaultDir: paths.DEFAULT_MODELS_DIR,
    configured: startupSettings.modelsDirectory,
    allowedRoots: [paths.DEFAULT_MODELS_DIR],
    logger
  });
  let modelsDir = modelsDirectoryResolution.path;

  const codeIntelligence = new CodeIntelligence({ storeRoot: runtimeContext.dataRoot, logger });
  const projectMemory = new ProjectMemory({ storeRoot: runtimeContext.dataRoot, logger });
  const mediaCore = createMediaCore({ store: jsonStore, dataRoot: runtimeContext.dataRoot, logger });
  // Pipeline audiovisual local: biblioteca de assets, analise, storyboard,
  // timeline, lip-sync, render FFmpeg e registro honesto de motores. A
  // deteccao de FFmpeg e preguicosa: nao custa boot e nao instala nada.
  const mediaAssets = new MediaAssetStore({
    store: jsonStore,
    root: mediaCore.root,
    projects: mediaCore.projects,
    logger
  });
  const mediaRenders = new RenderService({ store: jsonStore, root: mediaCore.root, logger });
  const mediaEngines = createEngineRegistry({ logger });
  const mediaPipeline = createMediaProductionService({
    store: jsonStore,
    root: mediaCore.root,
    projects: mediaCore.projects,
    assets: mediaAssets,
    jobs: mediaCore.jobs,
    events: mediaCore.events,
    renderService: mediaRenders,
    engines: mediaEngines,
    logger
  });
  // Dependencia circular resolvida por injecao tardia: o servico de cenas le
  // o storyboard do pipeline, que por sua vez usa o servico no render.
  mediaPipeline.sceneMedia = createSceneMediaService({
    store: jsonStore,
    root: mediaCore.root,
    projects: mediaCore.projects,
    assets: mediaAssets,
    getStoryboard: (projectId) => mediaPipeline.getStoryboard(projectId),
    logger
  });
  mediaCore.attachPipeline(mediaPipeline);

  const multiagentEnabled = environment.ORION_MULTIAGENT_ENABLED === '1';
  const decisionEngine = new DecisionEngine({ root: ROOT, projectMemory, logger });
  const contextEvaluator = new ContextEvaluator({ root: ROOT, logger });

  const multiagentContextDataProvider = (stepData, description, plan, execution) => {
    const projectPath = (stepData && stepData.projectPath) || ROOT;
    let references = [];
    let projectHistory = [];
    try {
      references = projectMemory.search(projectPath, description, 8)
        .map(entry => entry && entry.item ? String(entry.item).slice(0, 500) : '')
        .filter(Boolean);
      const memory = projectMemory.getProject(projectPath);
      projectHistory = Array.isArray(memory.history) ? memory.history.slice(-8) : [];
    } catch (error) {
      logger(`Contexto multiagente indisponivel: ${error.message}`);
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

  const adaptivePlanningEngine = new AdaptivePlanningEngine({
    root: ROOT,
    projectMemory,
    codeIntelligence,
    logger
  });
  const adaptivePlanningIntegration = new AdaptivePlanningIntegration({
    enabled: multiagentEnabled,
    adaptivePlanningEngine,
    logger
  });
  const projectExecutionManager = new ProjectExecutionManager({
    projectMemory,
    storeRoot: runtimeContext.dataRoot,
    logger
  });
  const dynamicTaskPlanner = new DynamicTaskPlanner({ contextEvaluator, adaptivePlanningEngine });
  const executionSupervisor = new ExecutionSupervisor({ logger });

  const createModelCatalog = (directory) => new ModelCatalog({
    root: runtimeContext.dataRoot,
    allowedRoots: [runtimeContext.resourcesRoot],
    modelsDir: directory,
    defaultModelId: paths.DEFAULT_MODEL_ID,
    readPreferences: () => loadJson(paths.SETTINGS_FILE, {}),
    logger
  });
  let modelCatalog = createModelCatalog(modelsDir);
  if (runtimeContext.runtimeMode === 'INSTALLED' &&
      path.resolve(modelsDir).toLowerCase() !== path.resolve(paths.DEFAULT_MODELS_DIR).toLowerCase() &&
      modelCatalog.scan().length === 0) {
    const bundledCatalog = createModelCatalog(paths.DEFAULT_MODELS_DIR);
    if (bundledCatalog.scan().length > 0) {
      modelsDir = path.resolve(paths.DEFAULT_MODELS_DIR);
      modelCatalog = bundledCatalog;
      modelsDirectoryResolution = Object.freeze({
        path: modelsDir,
        configured: false,
        warning: 'A pasta configurada nao contem modelos GGUF; usando o modelo incluido no aplicativo. A preferencia anterior foi preservada.'
      });
    }
  }
  const modelsDirectoryViewBase = publicDirectoryView({ valid: true, path: modelsDir }, runtimeContext.dataRoot);
  const relativeToProfile = path.relative(runtimeContext.dataRoot, path.resolve(modelsDir));
  const modelDirectoryIsInProfile = relativeToProfile === '' ||
    (relativeToProfile !== '..' && !relativeToProfile.startsWith('..' + path.sep) &&
      !path.isAbsolute(relativeToProfile));
  const modelsDirectoryView = Object.freeze({
    ...modelsDirectoryViewBase,
    relative: modelDirectoryIsInProfile ? modelsDirectoryViewBase.relative : path.resolve(modelsDir),
    configured: modelsDirectoryResolution.configured,
    warning: modelsDirectoryResolution.warning
  });
  onModelsDirectoryResolved(modelsDir);
  const agentRegistry = new AgentRegistry({
    file: paths.AGENTS_FILE,
    loadJson,
    saveJson,
    logger
  });
  const agentDiscovery = new AgentDiscovery({
    agentsDir: path.join(ROOT, '08-AGENTES'),
    registry: agentRegistry,
    logger
  });
  const preferencesService = new PreferencesService({
    file: paths.SETTINGS_FILE,
    loadJson,
    saveJson,
    modelCatalog,
    agentRegistry
  });
  const historyStore = new HistoryStore({
    file: paths.HISTORY_FILE,
    loadJson,
    saveJson
  });
  // Estagio 2 — agregador somente leitura. As fontes continuam proprietarias
  // de seus dados; o broker nao persiste nem mantem cache de contexto.
  const contextBroker = new ContextBroker({
    historyStore,
    workspaceSession,
    projectMemory,
    codeIntelligence,
    accessPolicy,
    projectStore: uiProjectStore,
    logger
  });
  const cloudProviderService = new CloudProviderService({
    file: paths.CLOUD_PROVIDERS_FILE,
    loadJson,
    saveJson,
    safeStorage: adapters.safeStorage,
    logger,
    userAgent: 'ORION-IA/' + adapters.appVersion
  });

  const toolManager = new ToolManager({
    root: ROOT,
    dataRoot: runtimeContext.dataRoot,
    executionRoot: ROOT,
    configRoot: runtimeContext.runtimeMode === 'DEVELOPMENT'
      ? path.join(ROOT, '01-INTERFACE')
      : adapters.appPath,
    registryPath: runtimeContext.runtimeMode === 'DEVELOPMENT'
      ? undefined : path.join(adapters.appPath, 'config', 'tools', 'registry-installed.json'),
    workspacesPath: runtimeContext.runtimeMode === 'DEVELOPMENT'
      ? undefined : path.join(adapters.appPath, 'config', 'security', 'workspaces-installed.json'),
    toolsRoots: runtimeContext.runtimeMode === 'DEVELOPMENT'
      ? [runtimeContext.toolsRoot, path.join(ROOT, '03-MOTOR-IA'), path.join(ROOT, '12-FERRAMENTAS')]
      : [runtimeContext.toolsRoot],
    runtimeMode: runtimeContext.runtimeMode,
    logDir: path.join(paths.LOG_DIR, 'TOOL-MANAGER'),
    accessPolicy
  });
  const attachmentService = new AttachmentService({ accessPolicy, toolManager });
  const filesystemTree = new FilesystemTree({ root: ROOT });

  const reasoningOrchestrator = new ReasoningOrchestrator({
    root: ROOT,
    modelCatalog,
    toolManager,
    workspaceSession,
    accessPolicy,
    logger
  });
  const toolIntelligence = new ToolIntelligence({
    toolManager,
    workspaceSession,
    accessPolicy,
    logger
  });
  const qualityIntelligence = new QualityIntelligence({
    workspaceRoot: ROOT,
    toolManager,
    accessPolicy,
    logger
  });
  const serverSupervisor = new LocalServerSupervisor({
    root: ROOT,
    serverExe: paths.SERVER_EXE,
    port: paths.PORT,
    logger,
    onStateChange: onServerStateChange
  });
  const localRuntimeController = new LocalRuntimeController({
    supervisor: serverSupervisor,
    isCloudActive: isCloudModeActive,
    startLocalServer,
    logger,
    onChange: () => sendStatus()
  });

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

  const multiagentCoordinator = multiagentEnabled
    ? new MultiAgentCoordinator({
        infer: multiagentInfer,
        decisionEngine,
        projectMemory,
        contextEvaluator,
        contextDataProvider: multiagentContextDataProvider,
        logger,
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
    emitActivity
  });
  const chatService = new ChatService({
    root: ROOT,
    supervisor: serverSupervisor,
    mcpGateway,
    agentRegistry,
    ensureServer,
    cloudProvider: cloudProviderService,
    emitActivity,
    workspaceSession,
    codeIntelligence,
    projectMemory,
    contextBroker,
    onWorkspaceChange: async (event) => {
      if (event.status === 'activated' || event.status === 'switched') {
        await toolBroker.refreshScopes();
        sendStatus();
      }
    }
  });

  folderAccessManager.onChange(() => {
    onFoldersChanged(folderAccessManager.getStatus());
    toolBroker.refreshScopes().catch(() => {}).finally(() => sendStatus());
  });

  return {
    accessPolicy,
    workspaceSession,
    folderAccessManager,
    uiProjectStore,
    folderAttachmentService,
    projectTrashService,
    writeService,
    toolBroker,
    mcpConsole,
    jsonStore,
    codeIntelligence,
    projectMemory,
    decisionEngine,
    contextEvaluator,
    adaptivePlanningEngine,
    adaptivePlanningIntegration,
    projectExecutionManager,
    dynamicTaskPlanner,
    executionSupervisor,
    modelCatalog,
    agentRegistry,
    agentDiscovery,
    preferencesService,
    historyStore,
    contextBroker,
    cloudProviderService,
    toolManager,
    attachmentService,
    filesystemTree,
    reasoningOrchestrator,
    toolIntelligence,
    qualityIntelligence,
    serverSupervisor,
    localRuntimeController,
    multiagentCoordinator,
    mcpGateway,
    chatService,
    mediaCore,
    mediaPipeline,
    modelsDir,
    modelsDirectoryView,
    multiagentEnabled,
    dispose() {
      mediaCore.dispose();
      if (multiagentCoordinator) multiagentCoordinator.dispose();
      cloudProviderService.dispose();
      filesystemTree.close();
      folderAccessManager.close().catch(() => {});
      workspaceSession.clearAll();
      accessPolicy.close();
    }
  };
}

module.exports = { createCompositionRoot };
