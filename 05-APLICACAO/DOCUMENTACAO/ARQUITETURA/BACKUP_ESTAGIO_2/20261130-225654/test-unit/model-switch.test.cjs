'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appDir = path.resolve(__dirname, '..', '..');
const source = fs.readFileSync(path.join(appDir, 'main.js'), 'utf8');

const MODELS = {
  a: { id: 'a', fullPath: 'D:\\ORION IA\\02-MODELOS\\A\\a.gguf', fileName: 'a.gguf' },
  b: { id: 'b', fullPath: 'D:\\ORION IA\\02-MODELOS\\B\\b.gguf', fileName: 'b.gguf' },
  c: { id: 'c', fullPath: 'D:\\ORION IA\\02-MODELOS\\C\\c.gguf', fileName: 'c.gguf' }
};

const tick = () => new Promise(resolve => setImmediate(resolve));

async function waitFor(check, timeoutMs = 2000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('condicao nao atingida');
}

function loadHarness(options = {}) {
  const start = source.indexOf('async function stopOwnedServerForSwitch() {');
  const end = source.indexOf('function createWindow() {', start);
  assert.ok(start >= 0 && end > start, 'trecho de troca de modelo nao encontrado');

  const calls = [];
  let selectedId = options.selectedId || 'a';
  let activeCloud = options.activeCloud
    ? { providerId: options.activeCloud.providerId, providerName: 'NVIDIA NIM', modelId: options.activeCloud.modelId }
    : null;
  let serverState = {
    connected: Boolean(options.connected),
    serverOwnedByApp: Boolean(options.connected && options.owned !== false),
    loadedModelPath: options.loadedModelId ? MODELS[options.loadedModelId].fullPath : null,
    startingModelPath: null
  };
  let ensureActive = 0;
  let maxEnsureConcurrent = 0;
  let releaseEnsure = null;
  let ensureGate = options.blockEnsure ? new Promise(resolve => { releaseEnsure = resolve; }) : null;

  const cloudProviderService = {
    getActiveSummary: () => activeCloud,
    useLocalModel: () => {
      calls.push('use-local');
      activeCloud = null;
      return { active: null, providers: [] };
    },
    restoreActiveModel: (snapshot) => {
      calls.push('restore-cloud:' + snapshot.providerId + '/' + snapshot.modelId);
      activeCloud = { providerId: snapshot.providerId, providerName: 'NVIDIA NIM', modelId: snapshot.modelId };
      return { active: activeCloud, providers: [] };
    }
  };

  const localRuntimeController = {
    runExclusive: operation => operation(),
    enterLocalMode: async (input) => {
      calls.push(input?.start === false ? 'enter-local-no-start' : 'enter-local');
      return null;
    },
    enterCloudMode: async () => {
      calls.push('enter-cloud');
      return null;
    }
  };

  const context = vm.createContext({
    path,
    fs,
    Promise,
    console,
    activeChatRequests: 0,
    orionShutdownStarted: Boolean(options.shutdown),
    activeModelPath: options.activeModelPath !== false ? MODELS[options.activeModelPath || selectedId].fullPath : null,
    modelSwitchPromise: null,
    serverStartPromise: options.serverStartPromise || null,
    isCloudModeActive: () => Boolean(activeCloud),
    captureCloudSnapshot: () => activeCloud
      ? { providerId: activeCloud.providerId, modelId: activeCloud.modelId }
      : null,
    restoreCloudSnapshot: async (snapshot) => {
      cloudProviderService.restoreActiveModel(snapshot);
      await localRuntimeController.enterCloudMode();
      return true;
    },
    resolveModelById: (modelId) => {
      const model = MODELS[modelId];
      if (!model) throw new Error('Modelo inexistente.');
      return model;
    },
    getSelectedModelInfo: () => MODELS[selectedId],
    getModelCatalog: () => ({
      models: Object.values(MODELS).map(({ id, fileName }) => ({ id, fileName })),
      activeModelId: context.activeModelPath
        ? (Object.values(MODELS).find(model => model.fullPath === context.activeModelPath) || {}).id || null
        : selectedId
    }),
    updatePreferences: (patch) => {
      calls.push('prefs:' + patch.selectedModelId);
      selectedId = patch.selectedModelId;
      return {};
    },
    appendLog: (line) => calls.push('log:' + line),
    sendStatus: () => calls.push('send-status'),
    healthCheck: async () => serverState.connected,
    serverSupervisor: {
      status: async () => ({ ...serverState }),
      stopOwned: async () => {
        calls.push('stop-owned');
        serverState = { connected: false, serverOwnedByApp: false, loadedModelPath: null, startingModelPath: null };
        return true;
      }
    },
    ensureServer: async () => {
      ensureActive += 1;
      maxEnsureConcurrent = Math.max(maxEnsureConcurrent, ensureActive);
      calls.push('ensure-server');
      try {
        if (ensureGate) await ensureGate;
        if (options.ensureServerError) throw new Error(options.ensureServerError);
        const model = Object.values(MODELS).find(item => item.fullPath === context.activeModelPath);
        serverState = {
          connected: true,
          serverOwnedByApp: true,
          loadedModelPath: model.fullPath,
          startingModelPath: null
        };
        return { connected: true };
      } finally {
        ensureActive -= 1;
      }
    },
    getServerStatus: async () => {
      calls.push('get-status');
      const model = serverState.loadedModelPath
        ? Object.values(MODELS).find(item => item.fullPath === serverState.loadedModelPath)
        : null;
      return {
        connected: serverState.connected,
        loadedModelId: model ? model.id : null,
        loadedModelPath: serverState.loadedModelPath
      };
    },
    cloudProviderService,
    localRuntimeController
  });

  vm.runInContext(source.slice(start, end), context);

  return {
    calls,
    invoke: modelId => vm.runInContext('selectModelById(' + JSON.stringify(modelId) + ')', context),
    selectedId: () => selectedId,
    activeModelPath: () => context.activeModelPath,
    activeCloud: () => activeCloud,
    serverState: () => ({ ...serverState }),
    maxEnsureConcurrent: () => maxEnsureConcurrent,
    releaseEnsure: () => { if (releaseEnsure) releaseEnsure(); }
  };
}

function count(calls, name) {
  return calls.filter(item => item === name).length;
}

test('troca bem-sucedida confirma o modelo carregado antes de atualizar preferencias', async () => {
  const harness = loadHarness({ connected: true, owned: true, loadedModelId: 'a' });
  const result = await harness.invoke('b');
  assert.equal(result.connected, true);

  const calls = harness.calls;
  assert.ok(calls.indexOf('stop-owned') < calls.indexOf('ensure-server'));
  assert.ok(calls.indexOf('get-status') < calls.indexOf('prefs:b'));
  assert.equal(count(calls, 'prefs:b'), 1);
  assert.equal(harness.selectedId(), 'b');
  assert.equal(harness.activeModelPath(), MODELS.b.fullPath);
  assert.equal(harness.serverState().loadedModelPath, MODELS.b.fullPath);
});

test('servidor externo detectado preserva a nuvem e nao inicia modelo local', async () => {
  const harness = loadHarness({
    activeCloud: { providerId: 'nvidia', modelId: 'meta/llama' },
    connected: true,
    owned: false
  });

  await assert.rejects(harness.invoke('b'), /servidor externo/i);
  assert.equal(harness.activeCloud().providerId, 'nvidia');
  assert.equal(count(harness.calls, 'use-local'), 0);
  assert.equal(count(harness.calls, 'ensure-server'), 0);
  assert.equal(count(harness.calls, 'prefs:b'), 0);
  assert.equal(harness.selectedId(), 'a');
});

test('falha ao iniciar o modelo local restaura o provedor de nuvem anterior', async () => {
  const harness = loadHarness({
    activeCloud: { providerId: 'nvidia', modelId: 'meta/llama' },
    ensureServerError: 'falha simulada de inicializacao'
  });

  await assert.rejects(harness.invoke('b'), /falha simulada.*provedor de nuvem anterior foi restaurado/i);
  assert.equal(harness.activeCloud().providerId, 'nvidia');
  assert.equal(harness.activeCloud().modelId, 'meta/llama');
  assert.equal(harness.selectedId(), 'a');
  assert.equal(harness.activeModelPath(), MODELS.a.fullPath);

  const calls = harness.calls;
  assert.ok(calls.indexOf('use-local') < calls.indexOf('enter-local-no-start'));
  assert.ok(calls.indexOf('enter-local-no-start') < calls.indexOf('restore-cloud:nvidia/meta/llama'));
  assert.ok(calls.indexOf('restore-cloud:nvidia/meta/llama') < calls.indexOf('enter-cloud'));
  assert.equal(count(calls, 'prefs:b'), 0);
});

test('troca aguarda a inicializacao em andamento antes de consultar o supervisor', async () => {
  let releaseStartup;
  const startup = new Promise(resolve => { releaseStartup = resolve; });
  const harness = loadHarness({ serverStartPromise: startup });

  const switching = harness.invoke('b');
  await tick();
  await tick();
  assert.equal(count(harness.calls, 'ensure-server'), 0);
  assert.equal(harness.selectedId(), 'a');

  releaseStartup();
  const result = await switching;
  assert.equal(result.connected, true);
  assert.equal(harness.selectedId(), 'b');
  assert.equal(harness.serverState().loadedModelPath, MODELS.b.fullPath);
});

test('duas solicitacoes do mesmo modelo produzem uma unica inicializacao', async () => {
  const harness = loadHarness({ blockEnsure: true });
  const first = harness.invoke('b');
  await tick();
  const second = harness.invoke('b');
  await tick();
  assert.equal(harness.selectedId(), 'a');
  await waitFor(() => count(harness.calls, 'ensure-server') === 1);

  harness.releaseEnsure();
  const [firstResult, secondResult] = await Promise.all([first, second]);
  assert.equal(firstResult.connected, true);
  assert.equal(secondResult.unchanged, true);
  assert.equal(count(harness.calls, 'ensure-server'), 1);
  assert.equal(harness.maxEnsureConcurrent(), 1);
  assert.equal(harness.selectedId(), 'b');
});

test('troca para outro modelo durante a troca anterior e serializada e vence a ultima', async () => {
  const harness = loadHarness({ connected: true, owned: true, loadedModelId: 'a', blockEnsure: true });
  const first = harness.invoke('b');
  await tick();
  const second = harness.invoke('c');
  await tick();
  await waitFor(() => count(harness.calls, 'ensure-server') === 1);

  harness.releaseEnsure();
  await Promise.all([first, second]);
  assert.equal(harness.maxEnsureConcurrent(), 1);
  assert.equal(harness.selectedId(), 'c');
  assert.equal(harness.activeModelPath(), MODELS.c.fullPath);
  assert.equal(harness.serverState().loadedModelPath, MODELS.c.fullPath);
  assert.equal(count(harness.calls, 'prefs:c'), 1);
});

test('troca de modelo nao inicia apos o encerramento', async () => {
  const harness = loadHarness({ shutdown: true, connected: true, owned: true, loadedModelId: 'a' });
  await assert.rejects(harness.invoke('b'), /encerramento/i);
  assert.equal(count(harness.calls, 'ensure-server'), 0);
  assert.equal(count(harness.calls, 'stop-owned'), 0);
  assert.equal(harness.selectedId(), 'a');
});

function loadTransactionHarness(options = {}) {
  const start = source.indexOf('function captureCloudSnapshot() {');
  const end = source.indexOf('async function healthCheck() {', start);
  assert.ok(start >= 0 && end > start, 'trecho transacional nao encontrado');

  const calls = [];
  let activeCloud = options.activeCloud
    ? { providerId: options.activeCloud.providerId, providerName: 'NVIDIA NIM', modelId: options.activeCloud.modelId }
    : null;
  const cloudProviderService = {
    getActiveSummary: () => activeCloud,
    useLocalModel: () => {
      calls.push('use-local');
      activeCloud = null;
      return { active: null };
    },
    restoreActiveModel: (snapshot) => {
      calls.push('restore-cloud');
      activeCloud = { providerId: snapshot.providerId, providerName: 'NVIDIA NIM', modelId: snapshot.modelId };
      return { active: activeCloud };
    }
  };
  const localRuntimeController = {
    enterLocalMode: async () => {
      calls.push('enter-local');
      if (options.enterLocalError) {
        if (options.newCloudDuringFailure) {
          activeCloud = {
            providerId: options.newCloudDuringFailure.providerId,
            providerName: 'NVIDIA NIM',
            modelId: options.newCloudDuringFailure.modelId
          };
        }
        const error = new Error(options.enterLocalError);
        error.code = options.enterLocalCode;
        throw error;
      }
      return null;
    },
    enterCloudMode: async () => {
      calls.push('enter-cloud');
      return null;
    }
  };

  const context = vm.createContext({
    Promise,
    isCloudModeActive: () => Boolean(activeCloud),
    cloudProviderService,
    localRuntimeController
  });
  vm.runInContext(source.slice(start, end), context);
  return {
    calls,
    activeCloud: () => activeCloud,
    run: () => vm.runInContext('enterLocalModeTransactional()', context)
  };
}

test('transacao restaura a nuvem anterior quando a inicializacao local falha', async () => {
  const harness = loadTransactionHarness({
    activeCloud: { providerId: 'nvidia', modelId: 'meta/llama' },
    enterLocalError: 'falha local'
  });
  await assert.rejects(harness.run(), /falha local.*provedor de nuvem anterior foi restaurado/i);
  assert.equal(harness.activeCloud().providerId, 'nvidia');
  assert.deepEqual(harness.calls, ['use-local', 'enter-local', 'restore-cloud', 'enter-cloud']);
});

test('transacao nao sobrescreve uma nuvem reativada por solicitacao mais recente', async () => {
  const harness = loadTransactionHarness({
    activeCloud: { providerId: 'nvidia', modelId: 'meta/llama' },
    enterLocalError: 'A nuvem foi reativada durante o retorno ao modo local.',
    enterLocalCode: 'CLOUD_REACTIVATED',
    newCloudDuringFailure: { providerId: 'groq', modelId: 'llama-3.3-70b' }
  });
  await assert.rejects(harness.run(), /solicitacao mais recente foi preservado/i);
  assert.equal(harness.activeCloud().providerId, 'groq');
  assert.deepEqual(harness.calls, ['use-local', 'enter-local']);
});
