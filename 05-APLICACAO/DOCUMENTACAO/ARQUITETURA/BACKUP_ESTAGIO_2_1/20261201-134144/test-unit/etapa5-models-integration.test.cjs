'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const APP_DIR = path.resolve(__dirname, '..', '..');
const html = fs.readFileSync(path.join(APP_DIR, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(APP_DIR, 'styles.css'), 'utf8');
const main = fs.readFileSync(path.join(APP_DIR, 'main.js'), 'utf8');
const composition = fs.readFileSync(
  path.join(APP_DIR, '..', '05-APLICACAO', 'services', 'nucleo', 'composition.cjs'), 'utf8'
);
const preload = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
const renderer = fs.readFileSync(path.join(APP_DIR, 'renderer.js'), 'utf8');
const panel = require('../../src/renderer/models-panel.js');

const NEW_CHANNELS = [
  'orion:models:directory:choose',
  'orion:models:directory:validate',
  'orion:models:directory:set',
  'orion:models:unload',
  'orion:models:open-log'
];

const NEW_IDS = [
  'library', 'libraryStatus', 'libraryFilter', 'remoteSearchInput', 'remoteSearchBtn',
  'modelDownloadBtn', 'instances', 'instanceState', 'instanceCountInput', 'hotSwapToggle',
  'unloadBtn', 'apiState', 'apiBaseUrl', 'apiPort', 'apiLogPath', 'apiRedaction',
  'apiOperations', 'openLogBtn', 'engineLogLevelSelect', 'extendedApiToggle',
  'runtimeMetricsToggle', 'engineState', 'engineBinary', 'engineContext', 'engineGpuLayers',
  'engineMode', 'engineLocalBtn', 'autoFitToggle', 'memoryProfileSelect', 'gpuLayersInput',
  'modelDirectory', 'modelDirectoryStatus', 'chooseDirectoryBtn', 'validateDirectoryBtn',
  'setDirectoryBtn'
];

function handlerBlock(channel) {
  const needle = `ipcMain.handle('${channel}'`;
  const start = main.indexOf(needle);
  assert.ok(start >= 0, channel);
  const next = main.indexOf('ipcMain.handle(', start + needle.length);
  return next < 0 ? main.slice(start) : main.slice(start, next);
}

test('Etapa 5 declara o painel, os controles e os estilos aditivos', () => {
  for (const id of NEW_IDS) assert.equal(html.includes(`id="${id}"`), true, id);
  assert.equal(html.includes('src="src/renderer/models-panel.js"'), true);
  for (const needle of [
    '.models-section-card', '.models-control-grid', '.model-entry-list',
    '.model-entry-main', '.model-kv', '.model-operation-list'
  ]) {
    assert.equal(css.includes(needle), true, needle);
  }
  assert.equal(html.indexOf('src="src/renderer/models-panel.js"') < html.indexOf('src="renderer.js"'), true);
});

test('feature flags separam controles reais de recursos sem backend', () => {
  for (const needle of [
    'localModelLibrary: true', 'localModelDirectory: true', 'localModelUnload: true',
    'localApiInspection: true', 'localEngineInspection: true',
    'remoteModelCatalog: false', 'remoteModelSearch: false', 'modelDownload: false',
    'multipleLocalInstances: false', 'hotSwap: false', 'autoFitContext: false',
    'memoryProfiles: false', 'gpuOffload: false', 'runtimeMetrics: false',
    'extendedV1Api: false', 'engineLogLevel: false'
  ]) {
    assert.equal(main.includes(needle), true, needle);
  }
  for (const fakeChannel of [
    'orion:remote-model-search', 'orion:model-download', 'orion:auto-fit',
    'orion:gpu-profile', 'orion:extended-v1', 'orion:multiple-instances', 'orion:hot-swap'
  ]) {
    assert.equal(main.includes(fakeChannel), false, fakeChannel);
    assert.equal(preload.includes(fakeChannel), false, fakeChannel);
  }
});

test('status publica somente estado real do diretório, da API e do motor', () => {
  for (const needle of [
    'modelsDirectory: MODELS_DIRECTORY_VIEW', 'localApi: localApiStatusView(state, cloudActive)',
    'engine: engineStatusView()',
    "'GET /health', 'GET /tools', 'POST /tools', 'GET /v1/models', 'POST /v1/chat/completions'"
  ]) {
    assert.equal(main.includes(needle), true, needle);
  }
  assert.match(composition, /resolveConfiguredModelsDirectory\(\{/);
  assert.match(main, /validateModelsDirectory\(absolute, \{ root: runtimeContext\.dataRoot \}\)/);
  assert.match(main, /available: fs\.existsSync\(SERVER_EXE\)/);
});

test('novos handlers IPC validam origem antes de qualquer operação', () => {
  for (const channel of NEW_CHANNELS) {
    assert.match(handlerBlock(channel), /assertTrustedToolManagerIpc\(event\)/, channel);
  }
  assert.match(handlerBlock('orion:models:directory:choose'), /properties: \['openDirectory'\]/);
  assert.match(handlerBlock('orion:models:directory:set'), /modelsDirectory: relativeToRuntimeRoot\(validated\.path\)/);
  assert.match(handlerBlock('orion:models:unload'), /before\.serverOwnedByApp/);
  assert.match(handlerBlock('orion:models:unload'), /serverSupervisor\.stopOwned\(\)/);
});

test('preload da PRO expõe seleção de modelo sem administrar diretórios', async () => {
  let api;
  const calls = [];
  const context = vm.createContext({
    require: () => ({
      contextBridge: { exposeInMainWorld: (_name, value) => { api = value; } },
      ipcRenderer: {
        invoke: (...args) => { calls.push(args); return Promise.resolve({ ok: true }); },
        on() {}
      },
      webUtils: {}
    })
  });
  vm.runInContext(preload, context);

  assert.equal(api.models, undefined);
  assert.equal(api.invoke, undefined);
  assert.equal(api.ipcRenderer, undefined);
  for (const channel of NEW_CHANNELS) {
    assert.equal(preload.includes(channel), false, channel);
  }

  await api.getModels();
  await api.selectModel('gemma-3-1b-it-Q4_K_M.gguf');
  assert.deepEqual(calls, [
    ['orion:models:list'],
    ['orion:models:select', 'gemma-3-1b-it-Q4_K_M.gguf']
  ]);
});

test('renderer usa o módulo aditivo e preserva os controles anteriores', () => {
  for (const needle of [
    'ORION_MODELS_PANEL.createModelsPanelController',
    'renderModelsRuntime(state.status)',
    "state.modelsPanel.renderLibrary(state.models, state.selectedModelId, state.modelsPanel.query())",
    "if ($('libraryFilter'))", "if ($('unloadBtn'))", "if ($('engineLocalBtn'))",
    'view === \'models\''
  ]) {
    assert.equal(renderer.includes(needle), true, needle);
  }
});

test('biblioteca filtra GGUF e deduz formato e quantização do nome', () => {
  const models = [
    { id: 'A/Qwen3-4B-Q4_K_M.gguf', name: 'Qwen3-4B-Q4_K_M.gguf', fileName: 'Qwen3-4B-Q4_K_M.gguf', sizeBytes: 10 },
    { id: 'B/gemma-3-1b-it-Q4_K_M.gguf', name: 'gemma-3-1b-it-Q4_K_M.gguf', fileName: 'gemma-3-1b-it-Q4_K_M.gguf', sizeBytes: 20 },
    { id: 'C/modelo.txt', name: 'modelo.txt', fileName: 'modelo.txt', sizeBytes: 3 }
  ];
  assert.deepEqual(panel.filterModels(models, 'qwen'), [models[0]]);
  assert.deepEqual(panel.filterModels(models, 'Q4_K_M').map((item) => item.id), [models[0].id, models[1].id]);
  assert.deepEqual(panel.parseModelLabel(models[0].name), { format: 'GGUF', quantization: 'Q4_K_M', family: 'Qwen3' });
  assert.equal(panel.filterModels(models, 'inexistente').length, 0);
});

test('instâncias, API e motor refletem o status sem inventar capacidades', () => {
  const status = {
    connected: true,
    mode: 'local',
    localState: 'connected-local',
    serverOwnedByApp: true,
    loadedModelId: 'A/modelo.gguf',
    port: 8081,
    context: 8192,
    serverLog: 'D:/logs/orion-server.log',
    localApi: {
      state: 'RUNNING',
      baseUrl: 'http://127.0.0.1:8081',
      redaction: true,
      operations: ['GET /v1/models']
    },
    engine: { available: true, binary: 'D:/llama-server.exe', context: 8192, gpuLayers: 0 },
    features: { localModelUnload: true, localApiInspection: true, localEngineInspection: true }
  };
  assert.deepEqual(panel.instancesToView(status), [{
    id: 'A/modelo.gguf', state: 'connected-local', owned: true
  }]);
  assert.deepEqual(panel.instancesToView({ connected: false }), []);
  const api = panel.apiToView(status);
  assert.equal(api.active, true);
  assert.equal(api.redaction, true);
  assert.deepEqual(api.operations, ['GET /v1/models']);
  const engine = panel.engineToView(status);
  assert.equal(engine.available, true);
  assert.equal(engine.gpuLayers, 0);
  assert.equal(engine.metricsAvailable, false);
  const flags = panel.featureStates(status.features);
  assert.equal(flags.localModelUnload, true);
  assert.equal(flags.remoteModelSearch, false);
  assert.equal(flags.gpuOffload, false);
});

test('controlador desabilita recursos sem backend com motivo explícito', () => {
  const elements = {};
  for (const id of NEW_IDS) {
    elements[id] = {
      textContent: '', value: '', disabled: false, title: '', className: '',
      setAttribute(name, value) { this[name] = value; },
      replaceChildren() {}, append() {}, appendChild() {}, addEventListener() {}
    };
  }
  const dom = {
    activeElement: null,
    createElement(tag) {
      return {
        tagName: tag, className: '', textContent: '', type: '', children: [],
        append(...children) { this.children.push(...children); },
        appendChild(child) { this.children.push(child); return child; },
        setAttribute() {}, addEventListener() {}
      };
    }
  };
  const controller = panel.createModelsPanelController({
    bridge: { selectModel: async () => true, models: {}, useLocalCloudModel: async () => ({}) },
    elements,
    dom,
    getStatus: () => ({ connected: true, mode: 'local', loadedModelId: '', port: 8081 }),
    getFeatures: () => ({
      localModelLibrary: true, localModelDirectory: true, localModelUnload: true,
      localApiInspection: true, localEngineInspection: true
    })
  });

  controller.applyFlags();
  assert.equal(elements.remoteSearchBtn.disabled, true);
  assert.match(elements.remoteSearchBtn.title, /Catalogo remoto|download/i);
  assert.equal(elements.modelDownloadBtn.disabled, true);
  assert.equal(elements.libraryFilter.disabled, false);
  assert.equal(elements.unloadBtn.disabled, false);
  controller.renderInstances({ connected: true, mode: 'cloud', loadedModelId: 'A/modelo.gguf', serverOwnedByApp: true });
  assert.equal(elements.unloadBtn.disabled, true);
  assert.match(elements.unloadBtn.title, /nuvem/i);
  assert.match(elements.instanceState.textContent, /^1 instancia ativa · /);
  controller.renderApi({
    connected: true,
    mode: 'local',
    localApi: { state: 'RUNNING', baseUrl: 'http://127.0.0.1:8081', port: 8081, redaction: true, operations: ['GET /v1/models'] }
  });
  assert.match(elements.apiState.textContent, /API \/v1 ativa/);
  assert.equal(elements.engineLogLevelSelect.value, 'padrao');
  controller.renderEngine({ mode: 'local', engine: { available: true, binary: 'llama-server.exe', context: 8192, gpuLayers: 0 } });
  assert.match(elements.engineState.textContent, /llama.cpp/);
  assert.equal(elements.engineLocalBtn.disabled, true);
  controller.renderDirectory({ modelsDirectory: { relative: '02-MODELOS', configured: false } });
  assert.equal(elements.modelDirectory.value, '02-MODELOS');
});
