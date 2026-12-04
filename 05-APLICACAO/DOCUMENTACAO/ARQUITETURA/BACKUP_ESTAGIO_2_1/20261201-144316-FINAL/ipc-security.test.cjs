'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { ChatService } = require('../../../05-APLICACAO/services/chat-service.cjs');
const { AccessPolicy } = require('../../../05-APLICACAO/services/access-policy.cjs');
const { validateModelsDirectory, publicDirectoryView } = require('../../src/main/services/model-directory.cjs');

const appDir = path.resolve(__dirname, '..', '..');
const indexUrl = pathToFileURL(path.join(appDir, 'index.html')).href;

function handlers(options = {}) {
  const source = fs.readFileSync(path.join(appDir, 'main.js'), 'utf8');
  const start = source.indexOf('function assertTrustedToolManagerIpc(event) {');
  const end = source.indexOf('const gotLock = app.requestSingleInstanceLock();', start);
  assert.ok(start >= 0 && end > start);
  const registered = new Map();
  const calls = [];
  const testModelCalls = [];
  const lifecycle = [];
  const pendingApprovals = new Map();
  const workspaceCalls = [];
  const folderCalls = [];
  const projectFolderCalls = [];
  const dialogCalls = [];
  const attachmentCalls = [];
  const dialogImpl = options.dialog || { showOpenDialog: async () => options.cancelDialog ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: ['D:\\Projetos'] } };
  const dialog = Object.assign({}, dialogImpl, {
    showOpenDialog: async (...args) => { dialogCalls.push(args); return dialogImpl.showOpenDialog(...args); }
  });
  const workspaceSession = options.workspaceSession || {
    get: conversationId => {
      workspaceCalls.push(['get', conversationId]);
      return conversationId ? { path: 'D:\\Projetos', conversationId } : null;
    },
    list: () => [{ path: 'D:\\Projetos', conversationId: 'chat-1' }]
  };
  const frame = { url: indexUrl };
  const sender = { id: 7, mainFrame: frame };
  const window = { webContents: sender, isDestroyed: () => false };
  let activeCloud = options.activeCloud ? { providerId: 'nvidia', providerName: 'NVIDIA NIM', modelId: 'meta/llama' } : null;
  let remoteConsent = false;
  const publicCloudState = () => ({
    active: activeCloud,
    providers: [],
    provider: { modelCards: options.nvidiaCatalog || [], models: (options.nvidiaCatalog || []).map((card) => card.id) },
    selectedProvider: activeCloud ? 'nvidia' : 'local',
    connection: { status: activeCloud ? 'connected' : 'configured', hasKey: true, persisted: true },
    remoteConsent
  });
  const cloudProviderService = {
    getPublicState: publicCloudState,
    getPanelState: publicCloudState,
    hasRemoteConsent: () => remoteConsent,
    grantRemoteConsent: () => { remoteConsent = true; return true; },
    testConnection: async () => ({ status: 'catalog_updated', catalog: { count: 1 } }),
    testModel: async (modelId) => {
      testModelCalls.push(modelId);
      if (String(modelId).includes('\n')) throw new Error('Identificador de modelo invalido.');
      return { status: 'model_tested', providerId: 'nvidia', modelId: String(modelId) };
    },
    saveProvider: async () => ({ active: activeCloud, providers: [] }),
    refreshProviderModels: async () => ({ active: activeCloud, providers: [] }),
    selectProviderModel: () => {
      activeCloud = { providerId: 'nvidia', providerName: 'NVIDIA NIM', modelId: 'meta/llama' };
      return { active: activeCloud, providers: [] };
    },
    useLocalModel: () => {
      activeCloud = null;
      return { active: null, providers: [] };
    },
    removeProvider: () => ({ active: null, providers: [] }),
    getActiveSummary: () => activeCloud,
    restoreActiveModel: (snapshot) => {
      activeCloud = { providerId: snapshot.providerId, providerName: 'NVIDIA NIM', modelId: snapshot.modelId };
      lifecycle.push('restore-cloud');
      return { active: activeCloud, providers: [] };
    }
  };
  const localRuntimeController = {
    runExclusive: operation => operation(),
    enterCloudMode: async () => { lifecycle.push('enter-cloud'); },
    enterLocalMode: async (input) => {
      lifecycle.push(input?.start === false ? 'enter-local-no-start' : 'enter-local');
      return null;
    },
    syncWithCloudState: async () => { lifecycle.push('sync'); return null; },
    isStoppedForCloud: () => Boolean(activeCloud)
  };
  const enterLocalModeTransactional = async () => {
    const snapshot = activeCloud ? { providerId: activeCloud.providerId, modelId: activeCloud.modelId } : null;
    if (snapshot) {
      activeCloud = null;
      lifecycle.push('use-local');
    }
    try {
      lifecycle.push('enter-local');
      if (options.localFailure && snapshot) throw new Error('falha local simulada');
      return { snapshot };
    } catch (error) {
      if (snapshot) {
        cloudProviderService.restoreActiveModel(snapshot);
        await localRuntimeController.enterCloudMode();
      }
      throw error;
    }
  };
  const chatService = new ChatService({
    root: path.resolve(appDir, '..'),
    supervisor: {
      listModels: async () => ({ data: [] }),
      chat: async () => ({ choices: [{ message: { content: 'ok' } }] })
    },
    mcpGateway: { listTools: async () => [], execute: async () => '' },
    agentRegistry: { get: () => ({ name: 'Geral', description: '', instructions: '' }) },
    ensureServer: async () => ({}),
    emitActivity: () => {}
  });
  const context = vm.createContext({
    APP_DIR: appDir,
    path,
    fs,
    crypto,
    pathToFileURL,
    mainWindow: window,
    ipcMain: { handle: (name, callback) => registered.set(name, callback) },
    filesystemTree: { getRoot: () => ({ ok: true }), listDirectory: () => ({ ok: true }) },
    toolManager: { listTools: () => [], listWorkspaces: () => [], healthCheck: async () => [] },
    toolHealthPromise: null,
    selectChatAttachments: async () => { attachmentCalls.push('select'); return []; },
    readDroppedChatAttachments: async () => [],
    getModelCatalog: () => ({ models: [] }),
    selectModelById: async () => ({}),
    cloudProviderService,
    localRuntimeController,
    enterLocalModeTransactional,
    isCloudModeActive: () => Boolean(activeCloud),
    assertNoActiveChat: () => {},
    startLocalInBackground: () => lifecycle.push('start-background'),
    startLocalServer: async () => { lifecycle.push('start-local'); return {}; },
    sendStatus: () => {},
    appendLog: () => {},
    readAgentRegistry: () => [],
    saveAgentDefinition: async () => ({}),
    deleteAgentDefinition: async () => [],
    getServerStatus: async () => ({ connected: true }),
    ensureServer: async () => ({ connected: true }),
    chatService: {
      run: async (...args) => {
        calls.push(args);
        return chatService.run(...args);
      }
    },
    preferencesService: options.preferencesService || { get: () => ({}) },
    loadJson: options.loadJson || (() => []),
    saveJsonAtomic: options.saveJsonAtomic || ((...args) => calls.push(args)),
    accessPolicy: options.accessPolicy || {
      validateScopePath: async (candidate) => path.resolve(candidate)
    },
    HISTORY_FILE: path.join(appDir, 'history.json'),
    SETTINGS_FILE: path.join(appDir, 'settings.json'),
    ATTACHMENT_ARCHIVE_DIR: path.join(appDir, 'attachment-archives'),
    getSelectedModelInfo: () => ({ id: 'model', name: 'Model' }),
    updatePreferences: options.updatePreferences || (() => ({})),
    MODELS_DIRECTORY_VIEW: { relative: '02-MODELOS', configured: false, warning: '' },
    runtimeContext: { dataRoot: options.modelsRoot || path.resolve(appDir, '..') },
    resolveModelsDirectoryInput: (candidate) => {
      const root = options.modelsRoot || path.resolve(appDir, '..');
      if (typeof candidate !== 'string' || !candidate.trim() || candidate.trim().length > 1000) {
        throw new Error('Caminho da pasta de modelos invalido.');
      }
      const value = candidate.trim();
      const absolute = path.isAbsolute(value) ? path.resolve(value) : path.resolve(root, value);
      const validated = validateModelsDirectory(absolute, { root });
      if (!validated.valid) throw new Error(validated.reason);
      return validated;
    },
    publicModelsDirectory: (validated) => publicDirectoryView(validated, options.modelsRoot || path.resolve(appDir, '..')),
    relativeToRuntimeRoot: (target) => {
      const root = options.modelsRoot || path.resolve(appDir, '..');
      const relative = path.relative(root, path.resolve(target));
      return relative.startsWith('..') ? '' : relative.split(path.sep).join('/');
    },
    serverSupervisor: options.serverSupervisor || {
      status: async () => ({
        connected: true,
        serverOwnedByApp: true,
        loadedModelPath: path.join(path.resolve(appDir, '..'), '02-MODELOS', 'modelo.gguf')
      }),
      stopOwned: async () => true
    },
    SERVER_LOG: path.join(appDir, 'server.log'),
    shell: options.shell || { openPath: async () => '', showItemInFolder: () => {} },
    dialog,
    scopeStore: undefined,
    workspaceSession,
    projectTrashService: options.projectTrashService || {
      stats: async () => ({ total: 0, bytes: 0, lastCleanup: null, categories: [] }),
      analyze: async () => ({ candidates: [], ignored: 0, truncated: false }),
      listTrash: async () => ({ entries: [], total: 0, stats: { total: 0, bytes: 0, categories: [] } }),
      moveToTrash: async () => ({ moved: [], ignored: [], protected: [], failed: [], bytes: 0 }),
      restore: async () => ({ restored: [], conflicts: [], failed: [] }),
      deleteEntries: async () => ({ deleted: [], failed: [] }),
      empty: async () => ({ deleted: [], failed: [], bytes: 0 })
    },
    codeIntelligence: options.codeIntelligence || null,
    folderAccessManager: options.folderAccessManager || {
      load: async () => ({}),
      refresh: async () => [],
      list: async () => options.existingFolders || [],
      setPersistence: async () => ({}),
      authorize: async (paths, opts) => {
        folderCalls.push(['authorize', paths, opts]);
        if (opts && opts.origin === 'user-picker' && opts.permissions && opts.permissions.write === false) {
          projectFolderCalls.push(paths.slice());
        }
        return [{ id: 'folder-new', path: paths[0] }];
      },
      setPermissions: async () => ({}),
      activate: async () => [],
      revoke: async (id) => { folderCalls.push(['revoke', id]); return {}; },
      check: async () => ({}),
      planDestructive: async (plan) => ({ id: 'plan', plan }),
      confirmDestructive: async () => ({ token: 'token' }),
      executeDestructive: async () => []
    },
    projectExecutionManager: options.projectExecutionManager || {
      createProject: (input) => ({ projectId: 'project-1', ...input }),
      listProjects: () => []
    },
    uiProjectStore: options.uiProjectStore || {
      list: async () => [],
      get: async () => ({ activeProjectId: null, projects: [] }),
      create: async (input) => ({ id: 'proj-test', ...input }),
      select: (projectId) => ({ activeProjectId: projectId, projects: [] })
    },
    folderAttachmentService: options.folderAttachmentService || {
      inspect: async (root) => ({
        root, realRoot: root, name: path.basename(root), fileCount: 1, folderCount: 0,
        totalBytes: 10, flagged: {}, samples: {}, requiresConfirmation: false,
        truncated: false, entries: []
      }),
      publicSummary: (inspection) => ({ ...inspection, entries: undefined }),
      archive: async (_inspection, _options) => ({ path: 'D:\\tmp\\pasta.zip', fileName: 'pasta.zip', bytes: 10, sha256: '0'.repeat(64) })
    },
    toolBroker: options.toolBroker || {
      refreshScopes: async () => { workspaceCalls.push(['refresh']); return true; },
      getExecutions: () => [],
      execute: async () => ''
    },
    qualityIntelligence: options.qualityIntelligence || {
      reviewCode: async (p, o) => ({ p, o }),
      runTests: async (p, o) => ({ p, o }),
      validateBuild: async (p, o) => ({ p, o }),
      evaluateQualityGate: async (g, c) => ({ g, c }),
      defineQualityGate: () => {},
      fullQualityCheck: async (p, o) => ({ p, o })
    },
    reasoningOrchestrator: {
      taskUnderstanding: { analyze: () => ({}) },
      contextAnalyzer: { analyzeProject: async p => ({ p }) },
      planningEngine: { createPlan: () => ({ steps: [] }) }
    },
    adaptivePlanningIntegration: { integrate: plan => plan },
    PROJECT_ROOT: path.resolve(appDir, '..'),
    pendingApprovals,
    modelSwitchPromise: null,
    activeChatRequests: 0,
    Buffer
  });
  vm.runInContext(source.slice(start, end), context);
  return {
    registered,
    calls,
    testModelCalls,
    lifecycle,
    pendingApprovals,
    scopeCalls: workspaceCalls,
    workspaceCalls,
    folderCalls,
    projectFolderCalls,
    dialogCalls,
    attachmentCalls,
    window,
    event: { sender, senderFrame: frame },
    activeCloud: () => activeCloud
  };
}

const channels = [
  'orion:attachments:select', 'orion:attachments:drop',
  'orion:models:list', 'orion:models:select',
  'orion:models:directory:choose', 'orion:models:directory:validate',
  'orion:models:directory:set', 'orion:models:unload', 'orion:models:open-log',
  'orion:cloud:list', 'orion:cloud:save-key',
  'orion:cloud:refresh', 'orion:cloud:select', 'orion:cloud:use-local', 'orion:cloud:remove',
  'orion:agents:list', 'orion:agents:catalog', 'orion:agents:save',
  'orion:agents:delete', 'orion:get-status', 'orion:connect', 'orion:send-message',
  'orion:chat-stream',
  'orion:load-history', 'orion:save-history', 'orion:get-settings', 'orion:save-settings',
  'orion:open-project-folder', 'orion:copy-text', 'orion:export-transcript', 'orion:tool-decision',
  'orion:folders:choose', 'orion:folders:list', 'orion:folders:set-persist',
  'orion:folders:authorize', 'orion:folders:set-permissions', 'orion:folders:activate',
  'orion:folders:revoke', 'orion:folders:check', 'orion:folders:destructive:plan',
  'orion:folders:destructive:confirm', 'orion:folders:destructive:execute',
  'orion:reasoning:analyze', 'orion:reasoning:plan', 'orion:reasoning:execute',
  'orion:multiagent:stats', 'orion:multiagent:execute', 'orion:multiagent:cancel',
  'orion:tool-intelligence:select', 'orion:tool-intelligence:execute-chain',
  'orion:tool-intelligence:execute-goal', 'orion:tool-intelligence:stats',
  'orion:quality:review', 'orion:quality:test', 'orion:quality:build',
  'orion:quality:gate', 'orion:quality:gate:define', 'orion:quality:baseline',
  'orion:quality:full-check',
  'orion:project:create', 'orion:project:list', 'orion:project:choose-folder',
  'orion:ui-project:choose-workspace', 'orion:ui-project:list',
  'orion:ui-project:create', 'orion:ui-project:select',
  'orion:folder-attachment:choose', 'orion:folder-attachment:archive',
  'orion:session:list', 'orion:session:rename', 'orion:session:branch',
  'orion:session:archive', 'orion:session:restore',
  'orion:agent:policy', 'orion:mcp:template', 'orion:mcp:validate-config',
  'orion:trash:stats', 'orion:trash:analyze', 'orion:trash:list',
  'orion:trash:move', 'orion:trash:restore', 'orion:trash:delete', 'orion:trash:empty'
];

test('todos os canais IPC rejeitam janela, frame ou documento nao autorizado', async () => {
  const instance = handlers();
  const expected = instance.event;
  const variants = [
    { sender: {}, senderFrame: expected.senderFrame },
    { sender: expected.sender, senderFrame: { url: indexUrl } },
    { sender: expected.sender, senderFrame: null },
    { sender: expected.sender, senderFrame: { url: 'file:///D:/outro.html' } },
    { sender: expected.sender, senderFrame: { url: indexUrl + '#outro' } }
  ];
  for (const channel of channels) {
    const callback = instance.registered.get(channel);
    assert.equal(typeof callback, 'function', channel);
    for (const event of variants) {
      await assert.rejects(callback(event, {}, [], 'geral', 'leve'), /origem.*autorizada/i, channel);
    }
  }
});

test('todo canal invoke exposto no preload possui handler ativo e protegido', () => {
  const preloadSource = fs.readFileSync(path.join(appDir, 'preload.js'), 'utf8');
  const mainSource = fs.readFileSync(path.join(appDir, 'main.js'), 'utf8');
  const invoked = [...preloadSource.matchAll(/ipcRenderer\.invoke\('([^']+)'/g)].map(match => match[1]);
  const handled = new Set([...mainSource.matchAll(/ipcMain\.handle\('([^']+)'/g)].map(match => match[1]));
  const missing = [...new Set(invoked)].filter(channel => !handled.has(channel));
  assert.deepEqual(missing, []);
  for (const channel of [
    'orion:project:plan', 'orion:project:inspect',
    'orion:project:checkpoint', 'orion:project:get'
  ]) {
    assert.equal(handled.has(channel), false, channel);
  }
});

test('modelos: diretório aceita somente pasta real confinada e persiste caminho relativo', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-etapa5-ipc-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const modelsDir = path.join(root, '02-MODELOS');
  fs.mkdirSync(modelsDir);
  fs.writeFileSync(path.join(root, 'arquivo.txt'), 'nao e diretorio');
  const writes = [];
  const instance = handlers({
    modelsRoot: root,
    loadJson: () => ({ effort: 'forte' }),
    saveJsonAtomic: (file, data) => writes.push([file, data]),
    dialog: {
      showOpenDialog: async (_window, options) => {
        assert.deepEqual([...options.properties], ['openDirectory']);
        return { canceled: false, filePaths: [modelsDir] };
      }
    }
  });

  const chosen = await instance.registered.get('orion:models:directory:choose')(instance.event);
  // O resultado e criado dentro do contexto VM, portanto nao compartilha o
  // prototype de Object do teste. Comparamos os campos publicos explicitamente.
  assert.equal(chosen.canceled, false);
  assert.equal(chosen.valid, true);
  assert.equal(chosen.relative, '02-MODELOS');
  assert.equal(chosen.reason, '');
  assert.equal(JSON.stringify(chosen).includes(root), false);
  await assert.rejects(
    instance.registered.get('orion:models:directory:validate')(instance.event, path.join(root, '..', 'fora')),
    /raiz autorizada/i
  );
  await assert.rejects(
    instance.registered.get('orion:models:directory:validate')(instance.event, path.join(root, 'arquivo.txt')),
    /diretorio real/i
  );
  const saved = await instance.registered.get('orion:models:directory:set')(instance.event, '02-MODELOS');
  assert.equal(saved.relative, '02-MODELOS');
  assert.equal(writes.length, 1);
  assert.equal(writes[0][1].modelsDirectory, '02-MODELOS');
  assert.equal(writes[0][1].effort, 'forte');
});

test('modelos: descarregamento exige servidor próprio e confirma encerramento', async () => {
  let statusCalls = 0;
  let stopCalls = 0;
  const instance = handlers({
    serverSupervisor: {
      status: async () => {
        statusCalls += 1;
        return statusCalls === 1
          ? { connected: true, serverOwnedByApp: true, loadedModelPath: path.join('D:', 'modelos', 'modelo.gguf') }
          : { connected: false, serverOwnedByApp: false };
      },
      stopOwned: async () => { stopCalls += 1; return true; }
    }
  });
  const result = await instance.registered.get('orion:models:unload')(instance.event);
  assert.equal(result.unloaded, true);
  assert.equal(result.modelId, '');
  assert.equal(stopCalls, 1);
  assert.equal(statusCalls, 2);

  const external = handlers({
    serverSupervisor: {
      status: async () => ({ connected: true, serverOwnedByApp: false }),
      stopOwned: async () => { throw new Error('stopOwned nao deveria ser chamado'); }
    }
  });
  await assert.rejects(external.registered.get('orion:models:unload')(external.event), /somente o servidor iniciado/i);
});

test('modelos: abrir log usa o arquivo real do servidor', async () => {
  const opened = [];
  const instance = handlers({ shell: { showItemInFolder: (file) => opened.push(file) } });
  const result = await instance.registered.get('orion:models:open-log')(instance.event);
  assert.equal(result.opened, true);
  assert.deepEqual(opened, [path.join(appDir, 'server.log')]);
});

test('seletor nativo usa openDirectory com seleção múltipla no processo principal', async () => {
  let dialogOptions = null;
  const instance = handlers({
    dialog: {
      showOpenDialog: async (_window, options) => {
        dialogOptions = options;
        return { canceled: false, filePaths: ['D:\\Projetos', 'E:\\Repositorio'] };
      }
    }
  });
  const paths = await instance.registered.get('orion:folders:choose')(instance.event);
  assert.deepEqual(paths, ['D:\\Projetos', 'E:\\Repositorio']);
  assert.deepEqual([...dialogOptions.properties], ['openDirectory', 'multiSelections']);
});

test('Adicionar projeto usa dialogo de pasta nativo, somente raiz e nao usa anexos', async () => {
  const instance = handlers({
    codeIntelligence: {
      getStructure: (root) => ({
        projectPath: root,
        fileCount: 137,
        symbolCount: 42,
        languages: ['js', 'ts', 'json'],
        frameworks: ['node'],
        entryPoints: ['src/index.js'],
        buildSystems: ['npm'],
        testSystems: ['node:test'],
        configFiles: ['package.json'],
        circularDependencies: [],
        duplicates: []
      })
    },
    dialog: {
      showOpenDialog: async () => ({ canceled: false, filePaths: ['D:\\Projetos\\Projeto A'] })
    }
  });
  const callback = instance.registered.get('orion:project:choose-folder');
  const result = await callback(instance.event, 'chat-1');

  assert.equal(instance.dialogCalls.length, 1);
  const [windowArg, options] = instance.dialogCalls[0];
  assert.equal(windowArg, instance.window);
  assert.equal(options.title, 'Selecionar pasta do projeto');
  assert.equal(options.buttonLabel, 'Selecionar pasta');
  assert.deepEqual([...options.properties], ['openDirectory']);
  assert.equal(options.properties.includes('openFile'), false);
  assert.equal(options.properties.includes('multiSelections'), false);
  assert.equal(instance.projectFolderCalls.length, 1);
  assert.deepEqual([...instance.projectFolderCalls[0]], ['D:\\Projetos\\Projeto A']);
  assert.equal(result.canceled, false);
  assert.equal(result.project.name, 'Projeto A');
  assert.equal(result.project.path, 'D:\\Projetos\\Projeto A');
  assert.equal(result.project.accessMode, 'read');
  assert.equal(result.project.context.status, 'ready');
  assert.equal(result.project.context.fileCount, 137);
  assert.deepEqual([...result.project.context.languages], ['js', 'ts', 'json']);
  assert.equal(result.project.context.configFileCount, 1);
  assert.equal(JSON.stringify(result).includes('src/index.js'), true);
  assert.equal(JSON.stringify(result).includes('files'), false);
  assert.deepEqual(instance.attachmentCalls, []);
});

test('Adicionar projeto cancelado nao autoriza nada e pode ser repetido', async () => {
  const roots = ['D:\\Projetos\\Um', 'D:\\Projetos\\Dois'];
  let index = 0;
  const instance = handlers({
    dialog: {
      showOpenDialog: async () => {
        const root = roots[index++];
        return root ? { canceled: false, filePaths: [root] } : { canceled: true, filePaths: [] };
      }
    }
  });
  const callback = instance.registered.get('orion:project:choose-folder');

  const first = await callback(instance.event, 'chat-1');
  const second = await callback(instance.event, 'chat-1');
  const canceled = await callback(instance.event, 'chat-1');

  assert.equal(first.project.path, roots[0]);
  assert.equal(second.project.path, roots[1]);
  assert.equal(canceled.canceled, true);
  assert.equal(canceled.project, null);
  assert.equal(instance.projectFolderCalls.length, 2);
  assert.deepEqual([...instance.projectFolderCalls[0]], roots.slice(0, 1));
  assert.deepEqual([...instance.projectFolderCalls[1]], roots.slice(1, 2));
  assert.equal(instance.dialogCalls.length, 3);
});

test('seletor de anexos permanece em canal separado do projeto', async () => {
  const preload = fs.readFileSync(path.join(appDir, 'preload.js'), 'utf8');
  assert.match(preload, /selectAttachments:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('orion:attachments:select'\)/);
  assert.match(preload, /uiProjectsAddFromFolder:\s*\(conversationId\)\s*=>\s*ipcRenderer\.invoke\('orion:ui-project:add-from-folder',\s*conversationId\)/);
  const source = fs.readFileSync(path.join(appDir, 'src', 'renderer', 'pro-shell.js'), 'utf8');
  assert.match(source, /function attachFiles\(\)[\s\S]*?bridge\.selectAttachments\(\)/);
  assert.match(source, /async function addProject\(\)[\s\S]*?bridge\.uiProjectsAddFromFolder\(/);
  const attachBlock = source.slice(source.indexOf('function attachFiles()'), source.indexOf('function syncProjectChip()'));
  assert.equal(attachBlock.includes('selectProjectFolder'), false);
  const projectBlock = source.slice(source.indexOf('async function addProject()'), source.indexOf('function messageContentWithAttachments'));
  assert.equal(projectBlock.includes('selectAttachments'), false);
  assert.equal(projectBlock.includes('attachFiles'), false);
});

test('send-message valida payload e encaminha agente, esforco e conversa', async () => {
  const instance = handlers();
  const callback = instance.registered.get('orion:send-message');
  const messages = [{ role: 'user', content: 'oi' }];
  assert.deepEqual(await callback(instance.event, messages, 'geral', 'forte', 'chat-1'), { reply: 'ok', toolActions: [], usage: null, workspace: null });
  assert.deepEqual(instance.calls[0], [messages, 'geral', 'forte', 'chat-1']);
  await assert.rejects(callback(instance.event, [], 'geral', 'leve'), /vazia/);
  await assert.rejects(callback(instance.event, [{ role: 'system', content: 'x' }], 'geral', 'leve'), /mensagem invalid/);
  await assert.rejects(callback(instance.event, messages, '../agente', 'leve'), /agente invalido/);
  await assert.rejects(callback(instance.event, messages, 'geral', 'invalido'), /esforco invalido/);
  await assert.rejects(callback(instance.event, messages, 'geral', 'leve', '../chat'), /conversa invalido/);
});

test('tool-decision somente resolve aprovacao da mesma janela', async () => {
  const instance = handlers();
  const callback = instance.registered.get('orion:tool-decision');
  const id = '123e4567-e89b-42d3-a456-426614174000';
  let decision = null;
  instance.pendingApprovals.set(id, { ownerId: 7, resolve: value => { decision = value; } });
  assert.equal(await callback(instance.event, { id, approved: true }), true);
  assert.equal(decision, true);
  instance.pendingApprovals.set(id, { ownerId: 8, resolve: () => {} });
  await assert.rejects(callback(instance.event, { id, approved: true }), /nao encontrada para esta janela/);
});

test('IPC nao expoe consulta separada de workspace nem escopos legados', async () => {
  const instance = handlers();
  assert.equal(instance.registered.has('orion:workspace:get'), false);
  assert.equal(instance.registered.has('orion:scopes:list'), false);
});

test('canais legados de escopo permanecem ausentes e o gerenciador de pastas é explicitamente exposto', () => {
  const instance = handlers();
  for (const channel of ['orion:scopes:list', 'orion:scopes:choose', 'orion:scopes:authorize', 'orion:scopes:revoke']) {
    assert.equal(instance.registered.has(channel), false, channel);
  }
  for (const channel of [
    'orion:folders:choose', 'orion:folders:list', 'orion:folders:set-persist',
    'orion:folders:authorize', 'orion:folders:set-permissions', 'orion:folders:activate',
    'orion:folders:revoke', 'orion:folders:check', 'orion:folders:destructive:plan',
    'orion:folders:destructive:confirm', 'orion:folders:destructive:execute'
  ]) {
    assert.equal(instance.registered.has(channel), true, channel);
  }
});

test('ativacao de nuvem pela IPC exige aviso e retorna estado sem segredo', async () => {
  const instance = handlers();
  const select = instance.registered.get('orion:provider:select');
  await assert.rejects(
    select(instance.event, { providerId: 'nvidia', modelId: 'meta/llama', consent: false }),
    /aviso de privacidade|REMOTE_CONSENT_REQUIRED/i
  );
  assert.equal(instance.lifecycle.includes('enter-cloud'), false);
  const state = await select(instance.event, { providerId: 'nvidia', modelId: 'meta/llama', consent: true });
  assert.equal(state.active.providerId, 'nvidia');
  assert.equal(instance.lifecycle.includes('enter-cloud'), true);
  assert.equal(JSON.stringify(state).includes('apiKey'), false);
});

test('teste individual de modelo usa o canal existente e nunca recebe credencial', async () => {
  const instance = handlers();
  const callback = instance.registered.get('orion:provider:test');
  const result = await callback(instance.event, {
    providerId: 'nvidia',
    modelId: 'meta/llama',
    apiKey: 'nvapi-nao-deve-ser-usada'
  });
  assert.deepEqual(instance.testModelCalls, ['meta/llama']);
  assert.equal(result.status, 'model_tested');
  assert.equal(result.modelId, 'meta/llama');
  assert.equal(JSON.stringify(instance.calls).includes('nvapi-nao-deve-ser-usada'), false);
  assert.equal(JSON.stringify(result).includes('nvapi-nao-deve-ser-usada'), false);
  assert.equal(instance.lifecycle.includes('enter-cloud'), false);
});

test('teste individual rejeita provedor desconhecido e modelo inválido sem tocar no runtime', async () => {
  const instance = handlers();
  const callback = instance.registered.get('orion:provider:test');
  await assert.rejects(callback(instance.event, { providerId: 'desconhecido', modelId: 'meta/llama' }), /provedor|provider/i);
  await assert.rejects(callback(instance.event, { providerId: 'nvidia', modelId: 'meta\nllama' }), /Identificador de modelo invalido/i);
  assert.equal(instance.activeCloud(), null);
  assert.equal(instance.lifecycle.includes('enter-cloud'), false);
});

test('salvar preferências apenas registra intenção e não ativa o runtime de nuvem', async () => {
  const instance = handlers();
  const callback = instance.registered.get('orion:save-settings');
  await callback(instance.event, {
    activeProviderId: 'nvidia',
    nvidiaModelId: 'meta/llama',
    selectedAgentId: 'geral',
    effort: 'forte'
  });
  assert.equal(instance.lifecycle.includes('enter-cloud'), false);
  assert.equal(instance.activeCloud(), null);
});

test('retorno manual ao modo local pela IPC executa a transacao e inicia o servidor', async () => {
  const instance = handlers({ activeCloud: true });
  const callback = instance.registered.get('orion:cloud:use-local');
  const state = await callback(instance.event);
  assert.equal(state.active, null);
  assert.equal(instance.activeCloud(), null);
  assert.equal(instance.lifecycle.includes('use-local'), true);
  assert.equal(instance.lifecycle.includes('enter-local'), true);
});

test('conectar com nuvem ativa desativa a nuvem e entra no modo local', async () => {
  const instance = handlers({ activeCloud: true });
  const callback = instance.registered.get('orion:connect');
  const status = await callback(instance.event);
  assert.equal(status.connected, true);
  assert.equal(instance.activeCloud(), null);
  assert.equal(instance.lifecycle.includes('enter-local'), true);
});

test('falha no retorno local restaura o provedor de nuvem anterior', async () => {
  const instance = handlers({ activeCloud: true, localFailure: true });
  const callback = instance.registered.get('orion:connect');
  await assert.rejects(callback(instance.event), /falha local simulada/);
  assert.equal(instance.activeCloud().providerId, 'nvidia');
  assert.ok(instance.lifecycle.includes('restore-cloud'));
  assert.ok(instance.lifecycle.includes('enter-cloud'));
});

test('preload encaminha esforco e identificador da conversa', async () => {
  let api;
  const calls = [];
  const context = vm.createContext({ require: name => {
    assert.equal(name, 'electron');
    return {
      contextBridge: { exposeInMainWorld: (_name, value) => { api = value; } },
      ipcRenderer: { invoke: (...args) => { calls.push(args); return Promise.resolve(); }, on() {} },
      webUtils: {}
    };
  } });
  const preloadSource = fs.readFileSync(path.join(appDir, 'preload.js'), 'utf8');
  vm.runInContext(preloadSource, context);
  await api.sendMessage([{ role: 'user', content: 'oi' }], 'geral', 'maximo', 'chat-1');
  assert.deepEqual(calls[0], ['orion:send-message', [{ role: 'user', content: 'oi' }], 'geral', 'maximo', 'chat-1']);
  assert.equal(api.getWorkspace, undefined);
  assert.equal(calls.length, 1);
  for (const removed of ['listScopes', 'chooseScopeDirectory', 'authorizeScope', 'revokeScope']) {
    assert.equal(api[removed], undefined, removed);
  }

  assert.equal(api.folders, undefined);
  assert.equal(api.cloud, undefined);
  assert.equal(api.agents, undefined);
  assert.equal(api.quality, undefined);
  assert.equal(api.multiagent, undefined);
  assert.equal(api.projects, undefined);
  assert.equal(preloadSource.includes('orion:folders:destructive:execute'), false);
  assert.equal(preloadSource.includes('orion:cloud:'), false);

  await api.streamMessage([{ role: 'user', content: 'oi' }], 'geral', 'maximo', 'chat-1', '11111111-1111-4111-8111-111111111111');
  assert.deepEqual(calls[1], [
    'orion:chat-stream', [{ role: 'user', content: 'oi' }], 'geral', 'maximo', 'chat-1',
    '11111111-1111-4111-8111-111111111111'
  ]);
  await api.cancelChat('11111111-1111-4111-8111-111111111111');
  assert.deepEqual(calls[2], ['orion:chat-cancel', '11111111-1111-4111-8111-111111111111']);
});

test('canais de qualidade confinam projectPath e rejeitam comandos e env do renderer', async () => {
  const seen = [];
  const instance = handlers({
    qualityIntelligence: {
      reviewCode: async (p, o) => { seen.push(['review', p, o]); return {}; },
      runTests: async (p, o) => { seen.push(['test', p, o]); return {}; },
      validateBuild: async (p, o) => { seen.push(['build', p, o]); return {}; },
      evaluateQualityGate: async (g, c) => { seen.push(['gate', g, c]); return {}; },
      defineQualityGate: (g, c) => seen.push(['define', g, c]),
      fullQualityCheck: async (p, o) => { seen.push(['full', p, o]); return {}; }
    }
  });
  await assert.rejects(instance.registered.get('orion:quality:test')(instance.event, 'D:\\Fora\\Projeto'),
    /workspace autorizado/i);
  await assert.rejects(instance.registered.get('orion:quality:gate:define')(instance.event, 'gate', [
    { name: 'cobertura', command: 'calc.exe' }
  ]), /Comandos arbitrarios/i);
  await instance.registered.get('orion:quality:test')(instance.event, 'D:\\Projetos', {
    env: { PATH: 'D:\\malicioso' }, timeoutMs: 1000
  });
  assert.equal(JSON.stringify(seen), JSON.stringify([['test', 'D:\\Projetos', { timeoutMs: 1000 }]]));
});

test('reasoning:plan usa somente workspace autorizado', async () => {
  const instance = handlers();
  await assert.rejects(instance.registered.get('orion:reasoning:plan')(instance.event, 'tarefa', {
    workspacePath: 'D:\\Fora\\Projeto'
  }), /workspace autorizado/i);
});

test('main bloqueia navegacao de subframes e mantem abertura de janela negada', () => {
  const source = fs.readFileSync(path.join(appDir, 'main.js'), 'utf8');
  assert.match(source, /will-frame-navigate/);
  assert.match(source, /event\.frame\s*&&\s*event\.frame\.parent/);
  assert.match(source, /setWindowOpenHandler\(\(\)\s*=>\s*\(\{\s*action:\s*'deny'\s*\}\)/);
});

test('set-permissions ignora confirmed do renderer e exige confirmacao nativa', async () => {
  const seen = [];
  const instance = handlers({
    dialog: {
      showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
      showMessageBox: async () => { seen.push('nativo'); return { response: 1 }; }
    },
    folderAccessManager: {
      setPermissions: async (id, permissions, options) => { seen.push([id, permissions, options]); return permissions; }
    }
  });
  const result = await instance.registered.get('orion:folders:set-permissions')(instance.event, 'pasta-1', {
    read: true, write: true, destructive: true, confirmed: true
  });
  assert.deepEqual(seen[0], 'nativo');
  assert.equal(result.destructive, true);
  assert.equal(JSON.stringify(seen[1]), JSON.stringify(['pasta-1', { read: true, write: true, destructive: true }, { confirmed: true }]));

  const cancelled = handlers({
    dialog: {
      showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
      showMessageBox: async () => ({ response: 0 })
    },
    folderAccessManager: {
      setPermissions: async () => { throw new Error('setPermissions nao deveria ser chamado'); }
    }
  });
  const cancelledResult = await cancelled.registered.get('orion:folders:set-permissions')(cancelled.event, 'pasta-2', {
    read: true, write: true, destructive: true, confirmed: true
  });
  assert.equal(JSON.stringify(cancelledResult), JSON.stringify({ canceled: true }));
});

test('project:create valida payload estrito e autoriza escopo somente no submit', async () => {
  const created = [];
  const instance = handlers({
    projectExecutionManager: {
      createProject: (input) => { created.push(input); return { projectId: 'project-ok', ...input }; },
      listProjects: () => []
    }
  });

  await assert.rejects(instance.registered.get('orion:project:create')(instance.event, {
    name: 'Projeto', objective: 'Objetivo', workspacePath: 'D:\\Projetos', command: 'calc.exe'
  }), /Campo de projeto nao permitido/);
  assert.equal(instance.folderCalls.length, 0);

  const project = await instance.registered.get('orion:project:create')(instance.event, {
    name: '  Projeto A  ',
    objective: '  Entregar a shell  ',
    description: 'escopo limitado',
    workspacePath: 'D:\\Projetos',
    conversationId: 'chat-1'
  });
  assert.equal(project.projectId, 'project-ok');
  assert.equal(created[0].name, 'Projeto A');
  assert.equal(created[0].scope.destructive, false);
  assert.equal(created[0].scope.persistence, 'session-only');
  assert.equal(JSON.stringify(instance.folderCalls), JSON.stringify([
    ['authorize', ['D:\\Projetos'], {
      conversationId: 'chat-1', persist: false, origin: 'user-picker',
      permissions: { read: true, write: true, destructive: false }
    }]
  ]));
});

test('project:create desfaz autorizacao nova se a criacao falhar', async () => {
  const instance = handlers({
    projectExecutionManager: {
      createProject: () => { throw new Error('FALHA_CRISAO_PROJETO'); },
      listProjects: () => []
    }
  });
  await assert.rejects(instance.registered.get('orion:project:create')(instance.event, {
    name: 'Projeto B', objective: 'Objetivo', workspacePath: 'D:\\Projetos', conversationId: 'chat-1'
  }), /FALHA_CRISAO_PROJETO/);
  assert.deepEqual(instance.folderCalls.map((entry) => entry[0]), ['authorize', 'revoke']);
  assert.equal(instance.folderCalls[1][1], 'folder-new');
});

test('save-settings persiste superficie e preferencias independentes por provedor', async () => {
  const settingsFile = path.join(appDir, 'settings.json');
  let receivedPatch = null;
  const instance = handlers({
    nvidiaCatalog: [
      { id: 'nvidia/nemotron-3-ultra-550b-a55b', status: 'available' },
      { id: 'nvidia/legacy-model', status: 'incompatible' }
    ],
    loadJson: () => ({ fontScale: 1, surfaceTone: 'deep', sidebarMode: 'expanded' }),
    updatePreferences: (patch) => {
      receivedPatch = patch;
      return { fontScale: 1, surfaceTone: 'deep', sidebarMode: 'expanded', ...patch };
    }
  });
  const savedSettings = await instance.registered.get('orion:save-settings')(instance.event, {
    fontScale: 1.25,
    highContrast: false,
    surfaceTone: 'graphite',
    sidebarMode: 'compact',
    activeProviderId: 'nvidia',
    selectedModelId: 'local-a',
    localModelId: 'local-a',
    nvidiaModelId: 'nvidia/nemotron-3-ultra-550b-a55b',
    selectedAgentId: 'geral',
    effort: 'forte'
  });

  assert.equal(savedSettings.surfaceTone, 'graphite');
  assert.equal(savedSettings.sidebarMode, 'compact');
  assert.equal(savedSettings.effort, 'forte');
  assert.equal(savedSettings.activeProviderId, 'nvidia');
  assert.equal(receivedPatch.localModelId, 'local-a');
  assert.equal(receivedPatch.nvidiaModelId, 'nvidia/nemotron-3-ultra-550b-a55b');
  const write = instance.calls.filter((entry) => Array.isArray(entry) && entry[0] === settingsFile).pop();
  assert.ok(write, 'nenhuma gravacao de preferencias foi registrada');
  assert.equal(write[1].surfaceTone, 'graphite');
  assert.equal(write[1].sidebarMode, 'compact');
  assert.equal(write[1].activeProviderId, 'nvidia');
  assert.equal(write[1].localModelId, 'local-a');
  assert.equal(write[1].nvidiaModelId, 'nvidia/nemotron-3-ultra-550b-a55b');
});

test('save-settings rejeita ID NIM fora do catalogo oficial disponivel', async () => {
  const instance = handlers({
    nvidiaCatalog: [{ id: 'nvidia/nemotron-3-ultra-550b-a55b', status: 'available' }],
    loadJson: () => ({}),
    updatePreferences: () => ({})
  });
  await assert.rejects(
    instance.registered.get('orion:save-settings')(instance.event, {
      activeProviderId: 'nvidia', nvidiaModelId: 'modelo-ficticio'
    }),
    /catálogo oficial/
  );
  await assert.rejects(
    instance.registered.get('orion:save-settings')(instance.event, {
      activeProviderId: 'nvidia', nvidiaModelId: 'nvidia/legacy-model'
    }),
    /catálogo oficial/
  );
  assert.deepEqual(instance.calls.filter((entry) => Array.isArray(entry) && entry[0] === path.join(appDir, 'settings.json')), []);
});

test('get-settings devolve preferencias da shell com provedor ativo real e fallback seguro', async () => {
  const instance = handlers({
    activeCloud: true,
    preferencesService: {
      get: () => ({ surfaceTone: 'graphite', sidebarMode: 'compact', effort: 'forte', activeProviderId: 'local' })
    }
  });
  const settings = await instance.registered.get('orion:get-settings')(instance.event);
  assert.equal(settings.surfaceTone, 'graphite');
  assert.equal(settings.sidebarMode, 'compact');
  assert.equal(settings.effort, 'forte');
  assert.equal(settings.activeProviderId, 'nvidia', 'o runtime remoto prevalece sobre preferencia defasada');
  assert.equal(settings.nvidiaModelId, 'meta/llama');
  assert.equal(settings.localModelId, 'model');

  const fallback = handlers({ preferencesService: { get: () => ({}) } });
  const defaults = await fallback.registered.get('orion:get-settings')(fallback.event);
  assert.equal(defaults.surfaceTone, 'deep');
  assert.equal(defaults.sidebarMode, 'expanded');
  assert.equal(defaults.activeProviderId, 'local');
  assert.equal(defaults.nvidiaModelId, '');
});

test('ui-project usa openDirectory e registra workspace somente leitura', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-ui-ipc-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const created = [];
  const instance = handlers({
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [dir] }) },
    uiProjectStore: {
      list: async () => [],
      get: async () => ({ activeProjectId: null, projects: [] }),
      create: async (input) => { created.push(input); return { id: 'proj-novo', ...input }; },
      select: (projectId) => ({ activeProjectId: projectId, projects: [] })
    }
  });

  const listed = await instance.registered.get('orion:ui-project:list')(instance.event);
  assert.equal(listed.activeProjectId, null);

  const chosen = await instance.registered.get('orion:ui-project:choose-workspace')(instance.event);
  assert.equal(chosen.canceled, false);
  assert.equal(chosen.workspacePath, dir);
  const options = instance.dialogCalls[0][1];
  assert.equal(options.title, 'Escolher pasta de trabalho');
  assert.deepEqual([...options.properties], ['openDirectory']);
  assert.equal(options.properties.includes('openFile'), false);

  const result = await instance.registered.get('orion:ui-project:create')(instance.event, {
    name: 'Projeto interface', workspacePath: dir, conversationId: 'chat-1'
  });
  assert.equal(result.project.id, 'proj-novo');
  assert.equal(created[0].name, 'Projeto interface');
  assert.equal(JSON.stringify(instance.folderCalls[0]), JSON.stringify(['authorize', [dir], {
    conversationId: 'chat-1', persist: false, origin: 'user-picker',
    permissions: { read: true, write: false, destructive: false }
  }]));

  await assert.rejects(instance.registered.get('orion:ui-project:create')(instance.event, {
    name: 'Projeto', workspacePath: dir, conversationId: 'chat-1', destructive: true
  }), /Campo de projeto nao permitido/);
});

test('anexar pasta usa openDirectory, resumo público e confirmação para ZIP', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-folder-ipc-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let summaryOptions = null;
  let archiveOptions = null;
  const instance = handlers({
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [dir] }) },
    folderAttachmentService: {
      inspect: async (root) => ({
        root, realRoot: root, name: path.basename(root), fileCount: 2, folderCount: 1,
        totalBytes: 20, flagged: { sensitive: 1 }, samples: { sensitive: ['.env'] },
        requiresConfirmation: true, truncated: false, entries: []
      }),
      publicSummary: (inspection) => ({ kind: 'folder', ...inspection, entries: undefined }),
      archive: async (_inspection, options) => { archiveOptions = options; return { fileName: 'pasta.zip' }; }
    }
  });

  const chosen = await instance.registered.get('orion:folder-attachment:choose')(instance.event, { conversationId: 'chat-1' });
  assert.equal(chosen.canceled, false);
  assert.equal(chosen.attachment.kind, 'folder');
  assert.equal(chosen.attachment.fileCount, 2);
  assert.equal(chosen.attachment.entries, undefined);
  summaryOptions = instance.dialogCalls[0][1];
  assert.equal(summaryOptions.title, 'Anexar pasta');
  assert.deepEqual([...summaryOptions.properties], ['openDirectory']);

  const archived = await instance.registered.get('orion:folder-attachment:archive')(instance.event, {
    root: dir, acknowledged: true, conversationId: 'chat-1'
  });
  assert.equal(archived.archive.fileName, 'pasta.zip');
  assert.equal(archiveOptions.acknowledged, true);
  assert.ok(path.isAbsolute(archiveOptions.outputDirectory));
});

function codePreviewIpcOptions(overrides = {}) {
  const projectRoot = overrides.projectRoot || 'D:\\Projetos';
  const files = overrides.files || [
    { path: 'src/modificado.js', language: 'javascript', size: 120 },
    { path: 'src/lido.js', language: 'javascript', size: 80 },
    { path: 'src/real.js', language: 'javascript', size: 40 },
    { path: '.env', language: 'unknown', size: 20 },
    { path: 'notes.txt', language: 'unknown', size: 20 }
  ];
  const executions = overrides.executions || [
    { tool: 'filesystem_edit_file', path: 'D:\\Projetos\\src\\modificado.js', conversationId: 'chat-1', state: 'done', ok: true },
    { tool: 'filesystem_read_text_file', path: 'D:\\Projetos\\src\\lido.js', conversationId: 'chat-1', state: 'done', ok: true }
  ];
  return {
    uiProjectStore: {
      get: async () => ({
        activeProjectId: 'proj-alpha',
        projects: [{
          id: 'proj-alpha', name: 'Alpha',
          workspacePath: projectRoot,
          workspaceRealPath: projectRoot,
          workspaceStatus: 'available'
        }]
      })
    },
    workspaceSession: overrides.workspaceSession,
    accessPolicy: overrides.accessPolicy ? {
      validateScopePath: candidate => overrides.accessPolicy.validateScopePath(candidate),
      inspectWriteTarget: (candidate, options) => overrides.accessPolicy.inspectWriteTarget(
        candidate, JSON.parse(JSON.stringify(options))
      )
    } : undefined,
    codeIntelligence: {
      getIndex: root => {
        assert.equal(root, projectRoot);
        return { files };
      }
    },
    toolBroker: {
      refreshScopes: async () => true,
      getExecutions: () => executions,
      execute: overrides.execute || (async () => 'const valor = 42;')
    }
  };
}

test('preview de código lista somente fontes reais e marca modificados/consultados por execução', async () => {
  const instance = handlers(codePreviewIpcOptions());
  const result = await instance.registered.get('orion:project-source')(instance.event, {
    projectId: 'proj-alpha', conversationId: 'chat-1'
  });
  assert.equal(result.ok, true);
  assert.equal(result.project.id, 'proj-alpha');
  assert.equal(result.files.some(file => file.path === '.env' || file.path === 'notes.txt'), false);
  assert.equal(result.files[0].path, 'src/modificado.js');
  assert.equal(result.files[0].status, 'modified');
  assert.equal(result.files[0].modified, true);
  const consulted = result.files.find(file => file.path === 'src/lido.js');
  assert.equal(consulted.status, 'consulted');
  assert.equal(consulted.consulted, true);
});

test('preview de código lê arquivo real pela AccessPolicy e rejeita caminho fora da lista/workspace', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-preview-real-'));
  const accessPolicy = new AccessPolicy({ root });
  t.after(() => {
    accessPolicy.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'real.js'), 'const valor = 42;\n');
  const instance = handlers(codePreviewIpcOptions({
    projectRoot: root,
    accessPolicy,
    workspaceSession: { get: () => ({ path: root, realPath: root, conversationId: 'chat-1' }) }
  }));
  const handler = instance.registered.get('orion:project-source');
  const result = await handler(instance.event, {
    projectId: 'proj-alpha', conversationId: 'chat-1', fileName: 'src/real.js'
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.content, 'const valor = 42;\n');
  assert.equal(result.file.path, 'src/real.js');
  assert.equal(result.file.language, 'javascript');
  assert.equal(result.file.consulted, true);

  const refreshed = await handler(instance.event, { projectId: 'proj-alpha', conversationId: 'chat-1' });
  assert.equal(refreshed.files.find(file => file.path === 'src/real.js').status, 'consulted');
  for (const fileName of ['../fora.js', 'D:\\fora.js', '.env']) {
    const denied = await handler(instance.event, {
      projectId: 'proj-alpha', conversationId: 'chat-1', fileName
    });
    assert.equal(denied.ok, false);
    assert.equal(denied.error.code, 'FILE_NOT_ALLOWED');
  }
});

test('preview de código bloqueia possível segredo e divergência entre projeto e workspace', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-preview-secret-'));
  const accessPolicy = new AccessPolicy({ root });
  t.after(() => {
    accessPolicy.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'real.js'), 'const apiKey = "abcdefghijklmnop";\n');
  const sensitive = handlers(codePreviewIpcOptions({
    projectRoot: root,
    accessPolicy,
    workspaceSession: { get: () => ({ path: root, realPath: root, conversationId: 'chat-1' }) }
  }));
  const handler = sensitive.registered.get('orion:project-source');
  const denied = await handler(sensitive.event, {
    projectId: 'proj-alpha', conversationId: 'chat-1', fileName: 'src/real.js'
  });
  assert.equal(denied.ok, false, JSON.stringify(denied));
  assert.equal(denied.error.code, 'SENSITIVE_CONTENT', JSON.stringify(denied));
  assert.equal(JSON.stringify(denied).includes('abcdefghijklmnop'), false);

  const mismatch = handlers(codePreviewIpcOptions({ projectRoot: 'D:\\OutroProjeto' }));
  const wrong = await mismatch.registered.get('orion:project-source')(mismatch.event, {
    projectId: 'proj-alpha', conversationId: 'chat-1'
  });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.error.code, 'PROJECT_WORKSPACE_MISMATCH');
});

function stage21WorkspaceOptions(overrides = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-stage21-workspace-'));
  const alphaPath = path.join(base, 'Alpha');
  const betaPath = path.join(base, 'Beta');
  fs.mkdirSync(alphaPath);
  fs.mkdirSync(betaPath);
  const mapPath = value => value === 'D:\\Projetos\\Alpha' ? alphaPath
    : value === 'D:\\Projetos\\Beta' ? betaPath : value;
  const project = {
    id: 'proj-alpha', name: 'Alpha',
    workspacePath: alphaPath, workspaceRealPath: alphaPath, workspaceStatus: 'available'
  };
  const beta = {
    id: 'proj-beta', name: 'Beta',
    workspacePath: betaPath, workspaceRealPath: betaPath, workspaceStatus: 'available'
  };
  const activations = [];
  const selectCalls = [];
  const authorizationCalls = [];
  const state = { activeProjectId: 'proj-old', projects: overrides.projects || [project, beta] };
  const entries = (overrides.entries || []).map(entry => ({
    ...entry,
    path: mapPath(entry.path),
    realPath: mapPath(entry.realPath)
  }));
  return {
    activations,
    selectCalls,
    authorizationCalls,
    alphaPath,
    betaPath,
    cleanup: () => fs.rmSync(base, { recursive: true, force: true }),
    uiProjectStore: {
      get: async () => structuredClone(state),
      select: projectId => { selectCalls.push(projectId); return { ...structuredClone(state), activeProjectId: projectId }; }
    },
    workspaceSession: {
      get: conversationId => ({ path: alphaPath, realPath: alphaPath, conversationId, accessMode: overrides.accessMode || 'read' })
    },
    accessPolicy: overrides.accessPolicy || { validateScopePath: async candidate => candidate },
    folderAccessManager: {
      list: async () => entries,
      activate: async (conversationId, ids) => { activations.push({ conversationId, ids }); return []; },
      authorize: async (paths, options) => {
        authorizationCalls.push(['authorize', paths, options]);
        return [{ id: 'new-read-grant', path: paths[0] }];
      },
      refreshScopes: async () => true
    },
    dialog: {
      showMessageBox: async () => ({ response: overrides.promptResponse === undefined ? 0 : overrides.promptResponse })
    }
  };
}

test('2.1 — seleção ativa workspace usando apenas uma permissão de leitura existente', async (t) => {
  const options = stage21WorkspaceOptions({
    entries: [{
      id: 'grant-alpha', path: 'D:\\Projetos\\Alpha', realPath: 'D:\\Projetos\\Alpha',
      state: 'active', availability: 'available', permissions: { read: true, write: false, destructive: false }
    }]
  });
  t.after(options.cleanup);
  const instance = handlers(options);
  const result = await instance.registered.get('orion:ui-project:select')(instance.event, {
    projectId: 'proj-alpha', conversationId: 'chat-alpha'
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.activeProjectId, 'proj-alpha');
  assert.equal(result.workspace.status, 'ready');
  assert.equal(result.workspace.accessMode, 'read');
  assert.equal(result.workspace.authorization, 'existing-permission');
  assert.equal(JSON.stringify(options.activations), JSON.stringify([{ conversationId: 'chat-alpha', ids: ['grant-alpha'] }]));
  assert.equal(instance.folderCalls.length, 0, 'não deve criar nova permissão quando já existe');
});

test('2.1 — sem concessão, leitura só é preparada após confirmação explícita do usuário', async (t) => {
  const options = stage21WorkspaceOptions({ promptResponse: 0 });
  t.after(options.cleanup);
  const instance = handlers(options);
  const result = await instance.registered.get('orion:ui-project:select')(instance.event, {
    projectId: 'proj-alpha', conversationId: 'chat-alpha'
  });
  assert.equal(result.ok, true);
  assert.equal(result.workspace.status, 'ready');
  assert.equal(result.workspace.accessMode, 'read');
  assert.equal(result.workspace.authorization, 'user-confirmed-read');
  assert.equal(options.authorizationCalls.length, 1);
  assert.equal(options.authorizationCalls[0][1][0], options.alphaPath);
  assert.equal(JSON.stringify(options.authorizationCalls[0][2].permissions), JSON.stringify({ read: true, write: false, destructive: false }));
  assert.equal(options.authorizationCalls[0][2].persist, false);
});

test('2.1 — cancelar a autorização não seleciona projeto nem cria permissão', async (t) => {
  const options = stage21WorkspaceOptions({ promptResponse: 1 });
  t.after(options.cleanup);
  const instance = handlers(options);
  const result = await instance.registered.get('orion:ui-project:select')(instance.event, {
    projectId: 'proj-alpha', conversationId: 'chat-alpha'
  });
  assert.equal(result.ok, false);
  assert.equal(result.workspace.status, 'permission-required');
  assert.equal(result.activeProjectId, 'proj-old');
  assert.equal(instance.folderCalls.length, 0);
  assert.equal(options.selectCalls.length, 0);
});

test('2.1 — projeto removido e pasta inexistente não ativam outra raiz', async (t) => {
  const missingProject = stage21WorkspaceOptions({ projects: [] });
  t.after(missingProject.cleanup);
  const first = handlers(missingProject);
  const notFound = await first.registered.get('orion:ui-project:select')(first.event, {
    projectId: 'proj-alpha', conversationId: 'chat-alpha'
  });
  assert.equal(notFound.ok, false);
  assert.equal(notFound.workspace.status, 'project-not-found');
  assert.equal(missingProject.selectCalls.length, 0);

  const missingFolder = stage21WorkspaceOptions({
    accessPolicy: { validateScopePath: async () => { const error = new Error('not found'); error.code = 'NOT_FOUND'; throw error; } }
  });
  t.after(missingFolder.cleanup);
  const second = handlers(missingFolder);
  const unavailable = await second.registered.get('orion:ui-project:select')(second.event, {
    projectId: 'proj-alpha', conversationId: 'chat-alpha'
  });
  assert.equal(unavailable.ok, false);
  assert.equal(unavailable.workspace.status, 'workspace-unavailable');
  assert.equal(missingFolder.selectCalls.length, 0);
});

test('2.1 — permissão write existente é preservada sem conceder destructive', async (t) => {
  const options = stage21WorkspaceOptions({
    entries: [{
      id: 'grant-write', path: 'D:\\Projetos\\Alpha', realPath: 'D:\\Projetos\\Alpha',
      state: 'active', availability: 'available', permissions: { read: true, write: true, destructive: false }
    }],
    accessMode: 'write'
  });
  t.after(options.cleanup);
  const instance = handlers(options);
  const result = await instance.registered.get('orion:ui-project:select')(instance.event, {
    projectId: 'proj-alpha', conversationId: 'chat-alpha'
  });
  assert.equal(result.ok, true);
  assert.equal(result.workspace.accessMode, 'write');
  assert.equal(result.workspace.authorization, 'existing-permission');
  assert.equal(JSON.stringify(options.activations), JSON.stringify([{ conversationId: 'chat-alpha', ids: ['grant-write'] }]));
  assert.equal(instance.folderCalls.length, 0, 'nenhuma nova permissão ou destructive foi criada');
});

test('2.1 — alternância mantém raízes isoladas por projeto e conversa', async (t) => {
  const options = stage21WorkspaceOptions({
    entries: [
      {
        id: 'grant-alpha', path: 'D:\\Projetos\\Alpha', realPath: 'D:\\Projetos\\Alpha',
        state: 'active', availability: 'available', permissions: { read: true, write: false, destructive: false }
      },
      {
        id: 'grant-beta', path: 'D:\\Projetos\\Beta', realPath: 'D:\\Projetos\\Beta',
        state: 'active', availability: 'available', permissions: { read: true, write: false, destructive: false }
      }
    ]
  });
  t.after(options.cleanup);
  const instance = handlers(options);
  const handler = instance.registered.get('orion:ui-project:select');
  const alpha = await handler(instance.event, { projectId: 'proj-alpha', conversationId: 'chat-alpha' });
  const beta = await handler(instance.event, { projectId: 'proj-beta', conversationId: 'chat-beta' });
  assert.equal(alpha.workspace.path, options.alphaPath);
  assert.equal(beta.workspace.path, options.betaPath);
  assert.notEqual(alpha.workspace.path, beta.workspace.path);
  assert.equal(JSON.stringify(options.activations), JSON.stringify([
    { conversationId: 'chat-alpha', ids: ['grant-alpha'] },
    { conversationId: 'chat-beta', ids: ['grant-beta'] }
  ]));
});
