'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { CloudProviderService, CloudProviderError } = require('../services/cloud-provider-service.cjs');
const { JsonStore } = require('../services/json-store.cjs');
const { createCloudProviderTransition } = require('../services/cloud-provider-transition.cjs');

const OLD_KEY = 'nvapi-test-old-secret-12345678';
const NEW_KEY = 'nvapi-test-new-secret-87654321';
const REMOTE_MODEL = 'nvidia/nemotron-test-chat';

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

function fakeSafeStorage({ available = true, encryptError = null, decryptError = null } = {}) {
  return {
    isEncryptionAvailable: () => available,
    encryptString(value) {
      if (encryptError) throw typeof encryptError === 'function' ? encryptError(value) : encryptError;
      return Buffer.from('test-cipher:' + value, 'utf8');
    },
    decryptString(buffer) {
      if (decryptError) throw typeof decryptError === 'function' ? decryptError(buffer) : decryptError;
      const value = Buffer.from(buffer).toString('utf8');
      if (!value.startsWith('test-cipher:')) throw new Error('invalid test ciphertext');
      return value.slice('test-cipher:'.length);
    }
  };
}

function fixture(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-cloud-security-'));
  const file = path.join(root, 'config', 'provedores-nuvem.json');
  const store = new JsonStore({ root });
  const logs = [];
  let rejectNextWrite = false;
  let responder = async () => jsonResponse({ data: [{ id: REMOTE_MODEL }] });

  const safeStorage = options.safeStorage || fakeSafeStorage();
  const service = new CloudProviderService({
    file,
    loadJson: (target, fallback) => store.read(target, fallback),
    saveJson: (target, value) => {
      if (rejectNextWrite) {
        rejectNextWrite = false;
        throw new Error('simulated JSON persistence failure');
      }
      store.write(target, value);
    },
    safeStorage,
    fetchImpl: (...args) => responder(...args),
    logger: (line) => logs.push(String(line)),
    now: () => Date.parse('2026-12-04T12:00:00.000Z')
  });

  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  return {
    root,
    file,
    store,
    service,
    safeStorage,
    logs,
    setResponder(fn) { responder = fn; },
    failNextWrite() { rejectNextWrite = true; }
  };
}

async function saveKey(service, apiKey) {
  return service.saveProvider({ providerId: 'nvidia', apiKey });
}

function grantRemote(service) {
  service.selectProviderModel('nvidia', REMOTE_MODEL, { consent: true });
  return service.getActiveRuntime();
}

test('saveProvider criptografa, persiste e permite descriptografia em nova instancia', async (t) => {
  const cloud = fixture(t);
  await saveKey(cloud.service, OLD_KEY);

  const raw = fs.readFileSync(cloud.file, 'utf8');
  assert.equal(raw.includes(OLD_KEY), false);
  const persisted = cloud.store.read(cloud.file, null);
  assert.equal(persisted.providers.nvidia.credential.scheme, 'safeStorage');
  assert.equal(persisted.providers.nvidia.keyStorage, 'safeStorage');
  assert.ok(persisted.providers.nvidia.credential.data);

  const restarted = new CloudProviderService({
    file: cloud.file,
    loadJson: (target, fallback) => cloud.store.read(target, fallback),
    saveJson: (target, value) => cloud.store.write(target, value),
    safeStorage: cloud.safeStorage,
    fetchImpl: async () => jsonResponse({ data: [{ id: REMOTE_MODEL }] }),
    logger: () => {}
  });
  assert.equal(restarted._getStoredKey('nvidia'), OLD_KEY);
  restarted.dispose();
});

test('safeStorage indisponivel mantem a chave somente na sessao e nao em disco', async (t) => {
  const cloud = fixture(t, { safeStorage: fakeSafeStorage({ available: false }) });
  await saveKey(cloud.service, OLD_KEY);

  const persisted = cloud.store.read(cloud.file, null);
  assert.equal(persisted.providers.nvidia.credential, null);
  assert.equal(persisted.providers.nvidia.keyStorage, 'session');
  assert.equal(cloud.service._getStoredKey('nvidia'), OLD_KEY);

  const restarted = new CloudProviderService({
    file: cloud.file,
    loadJson: (target, fallback) => cloud.store.read(target, fallback),
    saveJson: (target, value) => cloud.store.write(target, value),
    safeStorage: fakeSafeStorage({ available: false }),
    fetchImpl: async () => jsonResponse({ data: [{ id: REMOTE_MODEL }] }),
    logger: () => {}
  });
  assert.equal(restarted._getStoredKey('nvidia'), null);
  restarted.dispose();
});

test('falha de encryptString usa session-only e nao registra a chave', async (t) => {
  const cloud = fixture(t, {
    safeStorage: fakeSafeStorage({
      encryptError: (key) => new Error('crypto adapter failed for ' + key)
    })
  });
  await saveKey(cloud.service, OLD_KEY);

  const persisted = cloud.store.read(cloud.file, null);
  assert.equal(persisted.providers.nvidia.credential, null);
  assert.equal(persisted.providers.nvidia.keyStorage, 'session');
  assert.equal(cloud.service._getStoredKey('nvidia'), OLD_KEY);
  assert.equal(cloud.logs.some(line => line.includes(OLD_KEY)), false);
});

test('rejeicao 401 ao rodar chave preserva credencial, autenticacao e autorizacao anteriores', async (t) => {
  const cloud = fixture(t);
  await saveKey(cloud.service, OLD_KEY);
  const runtime = grantRemote(cloud.service);
  assert.equal(runtime.apiKey, OLD_KEY);

  cloud.setResponder(async () => jsonResponse({
    error: { message: 'provider rejected supplied token ' + NEW_KEY }
  }, 401));

  await assert.rejects(
    () => saveKey(cloud.service, NEW_KEY),
    (error) => error instanceof CloudProviderError &&
      error.status === 401 &&
      !error.message.includes(NEW_KEY)
  );

  assert.equal(cloud.service._getStoredKey('nvidia'), OLD_KEY);
  assert.equal(cloud.service.getActiveRuntime().apiKey, OLD_KEY);
  assert.equal(cloud.service._authSnapshot('nvidia').status, 'authenticated');
  assert.equal(cloud.service.hasRemoteConsent('nvidia', REMOTE_MODEL), true);
});


test('rejeicao 403 ao rodar chave preserva estado autenticado e credencial anterior', async (t) => {
  const cloud = fixture(t);
  await saveKey(cloud.service, OLD_KEY);
  grantRemote(cloud.service);

  cloud.setResponder(async () => jsonResponse({
    error: { message: 'access denied for candidate ' + NEW_KEY }
  }, 403));

  await assert.rejects(
    () => saveKey(cloud.service, NEW_KEY),
    (error) => error instanceof CloudProviderError &&
      error.status === 403 &&
      !error.message.includes(NEW_KEY)
  );

  assert.equal(cloud.service._getStoredKey('nvidia'), OLD_KEY);
  assert.equal(cloud.service.getActiveRuntime().apiKey, OLD_KEY);
  assert.equal(cloud.service._authSnapshot('nvidia').status, 'authenticated');
  assert.equal(cloud.service.hasRemoteConsent('nvidia', REMOTE_MODEL), true);
});

test('falha de persistencia JSON durante rotacao nao altera chave nem estados em memoria', async (t) => {
  const cloud = fixture(t);
  await saveKey(cloud.service, OLD_KEY);
  grantRemote(cloud.service);
  const before = cloud.store.read(cloud.file, null);

  cloud.failNextWrite();
  await assert.rejects(() => saveKey(cloud.service, NEW_KEY), /simulated JSON persistence failure/);

  const after = cloud.store.read(cloud.file, null);
  assert.deepEqual(after, before);
  assert.equal(cloud.service._getStoredKey('nvidia'), OLD_KEY);
  assert.equal(cloud.service.getActiveRuntime().apiKey, OLD_KEY);
  assert.equal(cloud.service._authSnapshot('nvidia').status, 'authenticated');
  assert.equal(cloud.service.hasRemoteConsent('nvidia', REMOTE_MODEL), true);
});

test('rotacao efetivada troca credencial e remove autorizacoes antigas do provedor', async (t) => {
  const cloud = fixture(t);
  await saveKey(cloud.service, OLD_KEY);
  grantRemote(cloud.service);
  assert.equal(cloud.service.remoteAuthorizations.size, 1);

  await saveKey(cloud.service, NEW_KEY);

  assert.equal(cloud.service._getStoredKey('nvidia'), NEW_KEY);
  assert.equal(cloud.service.remoteAuthorizations.size, 0);
  assert.equal(cloud.service.hasRemoteConsent('nvidia', REMOTE_MODEL), false);
  assert.equal(cloud.service.getActiveRuntime(), null);
  assert.equal(cloud.service._authSnapshot('nvidia').status, 'authenticated');
});

test('sanitizador remove chave em texto puro e erro de descriptografia nunca registra mensagem bruta', async (t) => {
  const cloud = fixture(t);
  await saveKey(cloud.service, OLD_KEY);
  assert.equal(cloud.service.sanitizeError('upstream leaked ' + OLD_KEY).includes(OLD_KEY), false);

  const rawState = cloud.store.read(cloud.file, null);
  rawState.providers.nvidia.credential.data = Buffer.from('test-cipher:' + OLD_KEY).toString('base64');
  cloud.store.write(cloud.file, rawState);

  const failingDecrypt = new CloudProviderService({
    file: cloud.file,
    loadJson: (target, fallback) => cloud.store.read(target, fallback),
    saveJson: (target, value) => cloud.store.write(target, value),
    safeStorage: fakeSafeStorage({
      decryptError: () => new Error('decrypt backend echoed ' + OLD_KEY)
    }),
    fetchImpl: async () => jsonResponse({ data: [{ id: REMOTE_MODEL }] }),
    logger: (line) => cloud.logs.push(String(line))
  });
  assert.equal(failingDecrypt._getStoredKey('nvidia'), null);
  assert.equal(cloud.logs.some(line => line.includes(OLD_KEY)), false);
  failingDecrypt.dispose();
});

test('removeProvider limpa chave, autenticacao, autorizacao e consentimento historico', async (t) => {
  const cloud = fixture(t);
  await saveKey(cloud.service, OLD_KEY);
  grantRemote(cloud.service);

  const persisted = cloud.store.read(cloud.file, null);
  persisted.remoteConsent = {
    nvidia: { grantedAt: '2026-12-04T10:00:00.000Z', noticeVersion: '1' }
  };
  cloud.store.write(cloud.file, persisted);

  cloud.service.removeProvider('nvidia');

  const after = cloud.store.read(cloud.file, null);
  assert.equal(after.providers.nvidia, undefined);
  assert.equal(after.remoteConsent.nvidia, undefined);
  assert.equal(cloud.service._getStoredKey('nvidia'), null);
  assert.equal(cloud.service._authSnapshot('nvidia').status, 'unknown');
  assert.equal(cloud.service.remoteAuthorizations.size, 0);
});

test('retorno local bem-sucedido revoga consentimento apenas depois do commit local', async (t) => {
  const cloud = fixture(t);
  await saveKey(cloud.service, OLD_KEY);
  grantRemote(cloud.service);

  let localStarted = false;
  const transition = createCloudProviderTransition({
    cloudProviderService: cloud.service,
    localRuntimeController: {
      enterLocalMode: async () => {
        localStarted = true;
        return { connected: true };
      },
      enterCloudMode: async () => ({ connected: false })
    },
    isCloudModeActive: () => cloud.service.getActiveSummary() !== null,
    sanitizeError: (error) => cloud.service.sanitizeError(error)
  });

  const result = await transition.enterLocalModeTransactional();
  assert.equal(localStarted, true);
  assert.equal(result.cloudDeactivated, true);
  assert.equal(cloud.service.getActiveRuntime(), null);
  assert.equal(cloud.service.hasRemoteConsent('nvidia', REMOTE_MODEL), false);
  assert.equal(cloud.service.remoteAuthorizations.size, 0);
});

test('falha ao iniciar modo local restaura nuvem usando autorizacao ainda valida da mesma sessao', async (t) => {
  const cloud = fixture(t);
  await saveKey(cloud.service, OLD_KEY);
  grantRemote(cloud.service);

  let cloudRestored = false;
  const transition = createCloudProviderTransition({
    cloudProviderService: cloud.service,
    localRuntimeController: {
      enterLocalMode: async () => { throw new Error('local start failed'); },
      enterCloudMode: async () => { cloudRestored = true; return true; }
    },
    isCloudModeActive: () => cloud.service.getActiveSummary() !== null,
    sanitizeError: (error) => cloud.service.sanitizeError(error)
  });

  await assert.rejects(
    () => transition.enterLocalModeTransactional(),
    /local start failed.*provedor de nuvem anterior foi restaurado/
  );
  assert.equal(cloudRestored, true);
  assert.equal(cloud.service.getActiveRuntime().apiKey, OLD_KEY);
  assert.equal(cloud.service.hasRemoteConsent('nvidia', REMOTE_MODEL), true);
});

test('rollback nao restaura nuvem se a autorizacao tiver sido revogada; falha fechada no local', async (t) => {
  const cloud = fixture(t);
  await saveKey(cloud.service, OLD_KEY);
  grantRemote(cloud.service);

  let cloudRestoreCalls = 0;
  const transition = createCloudProviderTransition({
    cloudProviderService: cloud.service,
    localRuntimeController: {
      enterLocalMode: async () => {
        cloud.service.revokeRemoteAuthorization('nvidia', REMOTE_MODEL);
        throw new Error('local start failed');
      },
      enterCloudMode: async () => { cloudRestoreCalls += 1; return true; }
    },
    isCloudModeActive: () => cloud.service.getActiveSummary() !== null,
    sanitizeError: (error) => cloud.service.sanitizeError(error)
  });

  await assert.rejects(
    () => transition.enterLocalModeTransactional(),
    /REMOTE_CONSENT_REQUIRED|privacidade|autorizar/
  );
  assert.equal(cloudRestoreCalls, 0);
  assert.equal(cloud.service.getActiveRuntime(), null);
  assert.equal(cloud.service.hasRemoteConsent('nvidia', REMOTE_MODEL), false);
  assert.equal(cloud.service.remoteAuthorizations.size, 0);
});


test('falha ao persistir a remocao preserva credencial e autorizacao em memoria', async (t) => {
  const cloud = fixture(t);
  await saveKey(cloud.service, OLD_KEY);
  grantRemote(cloud.service);
  const before = cloud.store.read(cloud.file, null);

  cloud.failNextWrite();
  assert.throws(() => cloud.service.removeProvider('nvidia'), /simulated JSON persistence failure/);

  assert.deepEqual(cloud.store.read(cloud.file, null), before);
  assert.equal(cloud.service._getStoredKey('nvidia'), OLD_KEY);
  assert.equal(cloud.service.getActiveRuntime().apiKey, OLD_KEY);
  assert.equal(cloud.service.hasRemoteConsent('nvidia', REMOTE_MODEL), true);
});

test('dispose remove todas as autorizacoes, chaves e estados de autenticacao em memoria', async (t) => {
  const cloud = fixture(t);
  await saveKey(cloud.service, OLD_KEY);
  grantRemote(cloud.service);
  assert.equal(cloud.service.remoteAuthorizations.size, 1);
  assert.equal(cloud.service.sessionKeys.size, 1);

  cloud.service.dispose();

  assert.equal(cloud.service.remoteAuthorizations.size, 0);
  assert.equal(cloud.service.sessionKeys.size, 0);
  assert.equal(cloud.service.authState.size, 0);
  assert.equal(cloud.service.getSessionAuthorization('nvidia', REMOTE_MODEL), null);
});
