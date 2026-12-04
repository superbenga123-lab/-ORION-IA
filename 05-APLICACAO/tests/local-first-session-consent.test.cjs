'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { CloudProviderService, CloudProviderError } = require(path.resolve(__dirname, '..', 'services', 'cloud-provider-service.cjs'));
const { LocalRuntimeController } = require(path.resolve(__dirname, '..', 'services', 'local-runtime-controller.cjs'));
const { ChatService } = require(path.resolve(__dirname, '..', 'services', 'chat-service.cjs'));
const { JsonStore } = require(path.resolve(__dirname, '..', 'services', 'json-store.cjs'));
const fsNode = require('node:fs');

const TEST_TMP = path.join(os.tmpdir(), 'orion-ia-f1-tests');
const REMOTE_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

function fakeSafeStorage(available = true) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (value) => Buffer.from('vault:' + value, 'utf8'),
    decryptString: (buffer) => {
      const text = Buffer.from(buffer).toString('utf8');
      if (!text.startsWith('vault:')) throw new Error('credencial invalida');
      return text.slice(6);
    }
  };
}

function cloudFixture(t) {
  fsNode.mkdirSync(TEST_TMP, { recursive: true });
  const root = fsNode.mkdtempSync(path.join(TEST_TMP, 'local-first-f1-'));
  const file = path.join(root, '07-CONFIGURACOES', 'provedores-nuvem.json');
  const store = new JsonStore({ root });
  const persistedState = {
    schemaVersion: 1,
    active: { providerId: 'nvidia', modelId: REMOTE_MODEL, updatedAt: '2026-12-03T23:24:45.797Z' },
    providers: {
      nvidia: {
        baseUrl: 'https://integrate.api.nvidia.com/v1',
        accountId: '',
        credential: {
          scheme: 'safeStorage',
          data: Buffer.from('vault:nvapi-falso-para-testes', 'utf8').toString('base64'),
          maskedKey: 'nvapi-••••a55b',
          updatedAt: '2026-11-29T18:29:35.353Z'
        },
        models: [REMOTE_MODEL, 'nvidia/nemotron-3-super-120b-a12b'],
        modelCards: [],
        lastValidatedAt: '2026-11-29T18:29:35.353Z',
        keyStorage: 'safeStorage'
      }
    },
    remoteConsent: { nvidia: { grantedAt: '2026-11-29T18:29:35.353Z', noticeVersion: '1' } }
  };
  store.write(file, persistedState);
  const fetchCalls = [];
  const fetchImpl = async (url) => {
    fetchCalls.push(String(url));
    return jsonResponse({ data: [{ id: REMOTE_MODEL }, { id: 'nvidia/nemotron-3-super-120b-a12b' }] });
  };
  const service = new CloudProviderService({
    file,
    loadJson: (target, fallback) => store.read(target, fallback),
    saveJson: (target, value) => store.write(target, value),
    safeStorage: fakeSafeStorage(),
    fetchImpl,
    logger: () => {},
    now: () => Date.parse('2026-12-04T10:00:00Z')
  });
  t.after(() => fsNode.rmSync(root, { recursive: true, force: true }));
  return { root, file, store, service, fetchCalls };
}

function localControllerFixture(service) {
  const calls = { suspend: 0, resume: 0, start: 0, changes: 0 };
  const supervisor = {
    suspendForCloud: async () => { calls.suspend += 1; return true; },
    resumeLocal: () => { calls.resume += 1; return true; },
    status: async () => ({ connected: false, serverOwnedByApp: false })
  };
  const controller = new LocalRuntimeController({
    supervisor,
    isCloudActive: () => service.getActiveSummary() !== null,
    startLocalServer: async () => { calls.start += 1; return { connected: true }; },
    logger: () => {},
    onChange: () => { calls.changes += 1; }
  });
  return { controller, calls };
}

test('nova instancia com estado remoto historico inicia exclusivamente no servidor local', async (t) => {
  const cloud = cloudFixture(t);
  const { controller, calls } = localControllerFixture(cloud.service);
  await controller.startAtLaunch();
  assert.equal(controller.isCloudMode(), false);
  assert.equal(controller.isStoppedForCloud(), false);
  assert.equal(controller.getMode(), 'local');
  assert.equal(calls.start, 1);
  assert.equal(calls.suspend, 0);
  assert.equal(calls.resume, 1);
  assert.equal(cloud.service.getActiveSummary(), null);
  assert.equal(cloud.service.getActiveRuntime(), null);
  const panel = cloud.service.getPanelState();
  assert.equal(panel.active, null);
  assert.equal(panel.remoteConsent, false);
  assert.equal(panel.savedSelection.providerId, 'nvidia');
  assert.equal(panel.savedSelection.modelId, REMOTE_MODEL);
  assert.deepEqual(cloud.fetchCalls, []);
});

test('autorizacao antiga persistida nao autoriza a sessao atual e concessao requer confirmacao', async (t) => {
  const cloud = cloudFixture(t);
  assert.equal(cloud.service.getPanelState().remoteConsent, false);
  await assert.rejects(
    async () => cloud.service.selectProviderModel('nvidia', REMOTE_MODEL, { consent: false }),
    (error) => error instanceof CloudProviderError && error.code === 'REMOTE_CONSENT_REQUIRED'
  );
  assert.equal(cloud.service.getPanelState().active, null);
  assert.deepEqual(cloud.fetchCalls, []);

  const granted = cloud.service.selectProviderModel('nvidia', REMOTE_MODEL, { consent: true });
  assert.equal(granted.active.providerId, 'nvidia');
  assert.equal(granted.active.modelId, REMOTE_MODEL);
  assert.equal(granted.remoteConsent, true);
  assert.equal(granted.sessionAuthorization.valid, true);
  assert.equal(String(granted.sessionAuthorization.sessionId), String(cloud.service.sessionId));
  assert.deepEqual(cloud.fetchCalls, []);
});

test('concessao autorizada persiste apenas a selecao e nao uma autorizacao permanente', async (t) => {
  const cloud = cloudFixture(t);
  cloud.service.selectProviderModel('nvidia', REMOTE_MODEL, { consent: true });
  const persisted = cloud.store.read(cloud.file, null);
  assert.equal(persisted.active.providerId, 'nvidia');
  assert.equal(persisted.active.modelId, REMOTE_MODEL);
  assert.equal(persisted.remoteConsent.nvidia.grantedAt, '2026-11-29T18:29:35.353Z');
  assert.equal(persisted.remoteConsent.nvidia.noticeVersion, '1');
});

test('retorno ao local revoga a autorizacao da sessao e exige nova concessao para o mesmo modelo', async (t) => {
  const cloud = cloudFixture(t);
  cloud.service.selectProviderModel('nvidia', REMOTE_MODEL, { consent: true });
  assert.equal(cloud.service.getActiveRuntime().modelId, REMOTE_MODEL);
  cloud.service.useLocalModel();
  assert.equal(cloud.service.getActiveRuntime(), null);
  assert.equal(cloud.service.hasRemoteConsent('nvidia', REMOTE_MODEL), false);
  assert.equal(cloud.service.getPanelState().active, null);

  await assert.rejects(
    async () => cloud.service.selectProviderModel('nvidia', REMOTE_MODEL, { consent: false }),
    (error) => error instanceof CloudProviderError && error.code === 'REMOTE_CONSENT_REQUIRED'
  );
  const renewed = cloud.service.selectProviderModel('nvidia', REMOTE_MODEL, { consent: true });
  assert.equal(renewed.active.modelId, REMOTE_MODEL);
});

test('falha do runtime local nao gera requisicao remota nem fallback para nuvem', async () => {
  const localCalls = [];
  const cloudCalls = { chat: 0, chatStream: 0 };
  const service = new ChatService({
    root: 'D:\\ORION IA',
    supervisor: {
      listModels: async () => ({ data: [{ id: REMOTE_MODEL }] }),
      chat: async (payload) => { localCalls.push(payload); throw new Error('falha de inferencia local'); },
      chatStream: async () => { throw new Error('nao deveria usar streaming neste teste'); }
    },
    mcpGateway: { listTools: async () => [], execute: async () => '' },
    agentRegistry: { get: () => ({ name: 'Geral', description: '', instructions: '' }) },
    ensureServer: async () => {},
    emitActivity: () => {},
    cloudProvider: {
      getActiveRuntime: () => null,
      chat: async () => { cloudCalls.chat += 1; return { choices: [] }; },
      chatStream: async () => { cloudCalls.chatStream += 1; throw new Error('nao deveria usar nuvem'); }
    }
  });
  await assert.rejects(
    () => service.run([{ role: 'user', content: 'leia o arquivo' }]),
    /falha de inferencia local/
  );
  assert.equal(localCalls.length, 1);
  assert.equal(cloudCalls.chat, 0);
  assert.equal(cloudCalls.chatStream, 0);
});

test('falha ao iniciar servidor local no boot mantem modo local sem nuvem', async () => {
  const calls = { suspend: 0, resume: 0, start: 0 };
  const supervisor = {
    suspendForCloud: async () => { calls.suspend += 1; return true; },
    resumeLocal: () => { calls.resume += 1; return true; },
    status: async () => ({ connected: false, serverOwnedByApp: false })
  };
  const controller = new LocalRuntimeController({
    supervisor,
    isCloudActive: () => false,
    startLocalServer: async () => { calls.start += 1; throw new Error('servidor local nao iniciou'); },
    logger: () => {},
    onChange: () => {}
  });
  await assert.rejects(
    () => controller.startAtLaunch(),
    /servidor local nao iniciou/
  );
  // Mesmo com falha do servidor local, o boot permanece em modo local e nunca
  // suspende para nuvem nem ativa qualquer provedor remoto.
  assert.equal(controller.getMode(), 'local');
  assert.equal(controller.isCloudMode(), false);
  assert.equal(controller.isStoppedForCloud(), false);
  assert.equal(calls.start, 1);
  assert.equal(calls.suspend, 0);
  assert.equal(calls.resume, 1);
});

test('dispose revoga autorizacao, invalida runtime e nao reaproveita concessao anterior', async (t) => {
  const cloud = cloudFixture(t);
  cloud.service.selectProviderModel('nvidia', REMOTE_MODEL, { consent: true });
  assert.equal(cloud.service.getActiveRuntime().modelId, REMOTE_MODEL);
  assert.equal(cloud.service.hasRemoteConsent('nvidia', REMOTE_MODEL), true);

  // Credenciais e selecionado persistido permanecem intactos antes do dispose.
  const persistedBefore = cloud.store.read(cloud.file, null);
  assert.equal(persistedBefore.providers.nvidia.credential.maskedKey, 'nvapi-••••a55b');
  assert.equal(persistedBefore.active.providerId, 'nvidia');
  assert.equal(persistedBefore.active.modelId, REMOTE_MODEL);

  cloud.service.dispose();
  assert.equal(cloud.service.disposed, true);
  assert.equal(cloud.service.getActiveRuntime(), null);
  assert.equal(cloud.service.hasRemoteConsent('nvidia', REMOTE_MODEL), false);
  assert.equal(cloud.service.getPanelState().active, null);

  // Uma nova selecao remota nao pode aproveitar a autorização anterior (sessao encerrada).
  await assert.rejects(
    async () => cloud.service.selectProviderModel('nvidia', REMOTE_MODEL, { consent: true }),
    (error) => error instanceof CloudProviderError && error.message.includes('sessao do ORION foi encerrada')
  );

  // Credenciais e dados persistidos permanecem intactos apos o dispose.
  const persistedAfter = cloud.store.read(cloud.file, null);
  assert.equal(persistedAfter.providers.nvidia.credential.maskedKey, 'nvapi-••••a55b');
  assert.equal(persistedAfter.providers.nvidia.credential.data, persistedBefore.providers.nvidia.credential.data);
  assert.equal(persistedAfter.active.providerId, 'nvidia');
  assert.equal(persistedAfter.active.modelId, REMOTE_MODEL);
  assert.equal(persistedAfter.remoteConsent.nvidia.grantedAt, '2026-11-29T18:29:35.353Z');
});

test('boot nao contem ramo automatico de nuvem e fonte de preferencias ignora estado persistido', () => {
  const controllerSource = fs.readFileSync(path.resolve(__dirname, '..', 'services', 'local-runtime-controller.cjs'), 'utf8');
  const launchBlock = controllerSource.slice(
    controllerSource.indexOf('async startAtLaunch()'),
    controllerSource.indexOf('async enterCloudMode()', controllerSource.indexOf('async startAtLaunch()'))
  );
  assert.match(launchBlock, /fromLaunch: true/);
  assert.doesNotMatch(launchBlock, /enterCloudMode/);

  const mainSource = fs.readFileSync(path.resolve(__dirname, '..', '..', '01-INTERFACE', 'main.js'), 'utf8');
  const getStatusBlock = mainSource.slice(
    mainSource.indexOf("const activeProviderId = runtimeCloud"),
    mainSource.indexOf('const nvidiaModelId', mainSource.indexOf("const activeProviderId = runtimeCloud"))
  );
  // A preferencia historica nao pode ter autoridade operacional neste calculo.
  assert.doesNotMatch(getStatusBlock, /current\.activeProviderId/);
  // Somente o estado operacional da sessao atual determina o provedor reportado.
  assert.match(getStatusBlock, /const activeProviderId = runtimeCloud \? 'nvidia' : 'local'/);

  // Regra pura: preferencia persistida 'nvidia' com runtime local deve reportar 'local';
  // somente runtime remoto autorizado na sessao atual reporta 'nvidia'.
  function activeProviderFromRuntime(runtimeCloud) {
    return runtimeCloud ? 'nvidia' : 'local';
  }
  assert.equal(activeProviderFromRuntime(false, 'nvidia'), 'local');
  assert.equal(activeProviderFromRuntime(false, 'local'), 'local');
  assert.equal(activeProviderFromRuntime(true, 'local'), 'nvidia');
  assert.equal(activeProviderFromRuntime(true, 'nvidia'), 'nvidia');

  const shellSource = fs.readFileSync(path.resolve(__dirname, '..', '..', '01-INTERFACE', 'src', 'renderer', 'pro-shell.js'), 'utf8');
  assert.match(shellSource, /activeProviderId:\s*'local'/);
  assert.match(shellSource, /function currentProviderId\(\) \{[\s\S]{0,180}state\.settings\.activeProviderId === 'nvidia'/);
  assert.match(shellSource, /function runtimeProviderId\(\) \{[\s\S]{0,360}normalizeStatus\(state\.status\)/);
});
