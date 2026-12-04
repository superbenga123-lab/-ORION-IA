'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  CloudProviderService,
  detectProvider,
  maskApiKey,
  normalizeBaseUrl
} = require('../../../05-APLICACAO/services/cloud-provider-service.cjs');
const { JsonStore } = require('../../../05-APLICACAO/services/json-store.cjs');

const TEST_TMP = path.join(os.tmpdir(), 'orion-ia-tests');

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

function fixture(t, options = {}) {
  fs.mkdirSync(TEST_TMP, { recursive: true });
  const root = fs.mkdtempSync(path.join(TEST_TMP, 'cloud-provider-'));
  const file = path.join(root, '07-CONFIGURACOES', 'provedores-nuvem.json');
  const store = new JsonStore({ root });
  const calls = [];
  const fetchImpl = options.fetchImpl || (async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith('/models')) {
      return jsonResponse({ data: [{ id: 'meta/llama-3.1-70b-instruct' }, { id: 'nvidia/nemotron' }] });
    }
    if (String(url).endsWith('/chat/completions')) {
      return jsonResponse({ choices: [{ message: { content: 'resposta na nuvem' } }], usage: { total_tokens: 4 } });
    }
    return jsonResponse({ message: 'nao encontrado' }, 404);
  });
  const create = (safeStorage = fakeSafeStorage()) => new CloudProviderService({
    file,
    loadJson: (target, fallback) => store.read(target, fallback),
    saveJson: (target, value) => store.write(target, value),
    safeStorage,
    fetchImpl,
    logger: () => {},
    now: () => Date.parse('2026-11-26T12:00:00Z')
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, file, store, calls, service: create(), create, fetchImpl };
}

test('detectProvider prioriza NVIDIA e mapeia os prefixos suportados', () => {
  assert.deepEqual(
    { id: detectProvider('nvapi-abc123')?.providerId, prefix: detectProvider('nvapi-abc123')?.prefix },
    { id: 'nvidia', prefix: 'nvapi-' }
  );
  assert.equal(detectProvider('gsk_abc123')?.providerId, 'groq');
  assert.equal(detectProvider('AIzaabc123')?.providerId, 'gemini');
  assert.equal(detectProvider('sk-or-v1-abc123')?.providerId, 'openrouter');
  assert.equal(detectProvider('chave-sem-prefixo'), null);
  assert.equal(maskApiKey('nvapi-abcdef1234'), 'nvapi-••••1234');
  assert.equal(maskApiKey('gsk_abcdef1234'), 'gsk_••••1234');
  assert.equal(maskApiKey('custom-key-9876'), '••••9876');
});

test('safeStorage grava cifra, nunca devolve a chave e roteia o modelo ativo', async (t) => {
  const { file, service, calls } = fixture(t);
  const apiKey = 'nvapi-exemplo-1234';
  const state = await service.saveProvider({ providerId: 'nvidia', apiKey });
  const nvidia = state.providers.find((item) => item.id === 'nvidia');
  assert.equal(nvidia.hasKey, true);
  assert.equal(nvidia.persisted, true);
  assert.equal(nvidia.maskedKey, 'nvapi-••••1234');
  assert.deepEqual(nvidia.models, ['meta/llama-3.1-70b-instruct', 'nvidia/nemotron']);
  assert.equal(nvidia.credential, undefined);
  assert.equal(JSON.stringify(state).includes(apiKey), false);
  assert.equal(fs.readFileSync(file, 'utf8').includes(apiKey), false);
  assert.match(fs.readFileSync(file, 'utf8'), /safeStorage/);
  assert.equal(calls[0].url, 'https://integrate.api.nvidia.com/v1/models');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer ' + apiKey);

  const selected = service.selectProviderModel('nvidia', 'meta/llama-3.1-70b-instruct');
  assert.deepEqual(selected.active, {
    providerId: 'nvidia',
    providerName: 'NVIDIA NIM',
    modelId: 'meta/llama-3.1-70b-instruct',
    ready: true,
    updatedAt: '2026-11-26T12:00:00.000Z'
  });
  assert.equal(service.getActiveRuntime().apiKey, apiKey);

  const response = await service.chat({
    messages: [{ role: 'user', content: 'oi' }],
    temperature: 0.2,
    max_tokens: 64
  });
  assert.equal(response.choices[0].message.content, 'resposta na nuvem');
  const posted = calls.find((call) => call.url.endsWith('/chat/completions'));
  assert.equal(posted.url, 'https://integrate.api.nvidia.com/v1/chat/completions');
  assert.equal(posted.init.headers.Authorization, 'Bearer ' + apiKey);
  assert.deepEqual(JSON.parse(posted.init.body), {
    model: 'meta/llama-3.1-70b-instruct',
    messages: [{ role: 'user', content: 'oi' }],
    temperature: 0.2,
    max_tokens: 64,
    stream: false
  });

  service.useLocalModel();
  assert.equal(service.getPublicState().active, null);
});

test('restoreActiveModel restaura somente metadados da nuvem sem expor a chave', async (t) => {
  const { file, service } = fixture(t);
  const apiKey = 'nvapi-exemplo-1234';
  await service.saveProvider({ providerId: 'nvidia', apiKey });
  service.selectProviderModel('nvidia', 'meta/llama-3.1-70b-instruct');
  service.useLocalModel();
  assert.equal(service.getPublicState().active, null);

  const restored = service.restoreActiveModel({ providerId: 'nvidia', modelId: 'nvidia/nemotron' });
  assert.equal(restored.active.providerId, 'nvidia');
  assert.equal(restored.active.modelId, 'nvidia/nemotron');
  assert.equal(restored.active.ready, true);
  assert.equal(JSON.stringify(restored).includes(apiKey), false);
  assert.equal(fs.readFileSync(file, 'utf8').includes(apiKey), false);
  assert.equal(service.getActiveRuntime().apiKey, apiKey);

  assert.throws(() => service.restoreActiveModel({ providerId: 'nvidia' }), /Snapshot de nuvem invalido/);
  assert.throws(() => service.restoreActiveModel({ providerId: 'desconhecido', modelId: 'x' }), /Provedor de nuvem desconhecido/);
  assert.throws(() => service.restoreActiveModel({ providerId: 'groq', modelId: 'x' }), /nao esta mais configurado/);
});

test('sem safeStorage a chave fica somente em memoria e nao vai para o disco', async (t) => {
  const { file, create, calls } = fixture(t);
  const service = create(fakeSafeStorage(false));
  const apiKey = 'gsk_exemplo-1234';
  const state = await service.saveProvider({ providerId: 'groq', apiKey });
  const groq = state.providers.find((item) => item.id === 'groq');
  assert.equal(groq.hasKey, true);
  assert.equal(groq.persisted, false);
  assert.equal(groq.sessionOnly, true);
  assert.equal(state.storage, 'session-only');
  assert.equal(calls[0].url, 'https://api.groq.com/openai/v1/models');
  assert.equal(fs.readFileSync(file, 'utf8').includes(apiKey), false);
  assert.match(fs.readFileSync(file, 'utf8'), /"credential": null/);

  service.selectProviderModel('groq', 'meta/llama-3.1-70b-instruct');
  const restarted = create(fakeSafeStorage(false));
  const restartedState = restarted.getPublicState();
  assert.equal(restartedState.providers.find((item) => item.id === 'groq').hasKey, false);
  assert.equal(restartedState.active.ready, false);
  assert.throws(() => restarted.getActiveRuntime(), /nao esta disponivel/);
});

test('rejeita chave de outro provedor e URL base insegura antes de chamar a rede', async (t) => {
  const { service, calls } = fixture(t);
  await assert.rejects(
    service.saveProvider({ providerId: 'nvidia', apiKey: 'gsk_exemplo-1234' }),
    /pertence ao provedor Groq/
  );
  await assert.rejects(
    service.saveProvider({
      providerId: 'openai-compatible',
      apiKey: 'custom-key-1234',
      baseUrl: 'http://api.exemplo.com/v1'
    }),
    /HTTPS/
  );
  await assert.rejects(
    service.saveProvider({
      providerId: 'openai-compatible',
      apiKey: 'custom-key-1234',
      baseUrl: 'https://localhost:8443/v1'
    }),
    /computador local/
  );
  assert.equal(calls.length, 0);
  assert.throws(
    () => normalizeBaseUrl('https://user:senha@api.exemplo.com/v1', {
      id: 'openai-compatible', baseUrl: '', requiresBaseUrl: true, requiresAccountId: false
    }, ''),
    /usuario ou senha/
  );
});

test('Cohere usa fallback nativo quando a compatibilidade nao expõe /models', async (t) => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url) === 'https://api.cohere.ai/compatibility/v1/models') {
      return jsonResponse({ message: 'not found' }, 404);
    }
    if (String(url) === 'https://api.cohere.ai/v1/models?page_size=1000') {
      return jsonResponse({ models: [{ name: 'command-a' }, { name: 'command-r' }] });
    }
    return jsonResponse({ message: 'inesperado' }, 500);
  };
  const { service } = fixture(t);
  const cohereService = new CloudProviderService({
    file: path.join(path.dirname(service.file), '..', 'provedores-cohere.json'),
    loadJson: (file, fallback) => service.loadJson(file, fallback),
    saveJson: (file, value) => service.saveJson(file, value),
    safeStorage: fakeSafeStorage(),
    fetchImpl
  });
  const state = await cohereService.saveProvider({ providerId: 'cohere', apiKey: 'cohere-key-1234' });
  assert.deepEqual(state.providers.find((item) => item.id === 'cohere').models, ['command-a', 'command-r']);
  assert.equal(calls[1].url, 'https://api.cohere.ai/v1/models?page_size=1000');
  assert.equal(calls[1].init.headers.Authorization, 'Bearer cohere-key-1234');
});

test('Cloudflare exige Account ID e usa a busca nativa de modelos', async (t) => {
  const calls = [];
  const accountId = '0123456789abcdef0123456789abcdef';
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url) === 'https://api.cloudflare.com/client/v4/accounts/' + accountId + '/ai/v1/models') {
      return jsonResponse({ message: 'not found' }, 404);
    }
    if (String(url).includes('/ai/models/search?')) {
      return jsonResponse({ result: [{ name: '@cf/meta/llama-3.1-8b-instruct' }] });
    }
    return jsonResponse({ message: 'inesperado' }, 500);
  };
  const { service, file, store } = fixture(t);
  const cloudflare = new CloudProviderService({
    file,
    loadJson: (target, fallback) => store.read(target, fallback),
    saveJson: (target, value) => store.write(target, value),
    safeStorage: fakeSafeStorage(),
    fetchImpl
  });
  await assert.rejects(
    cloudflare.saveProvider({ providerId: 'cloudflare', apiKey: 'cloudflare-token-1234' }),
    /Account ID/
  );
  const state = await cloudflare.saveProvider({
    providerId: 'cloudflare',
    apiKey: 'cloudflare-token-1234',
    accountId
  });
  assert.deepEqual(state.providers.find((item) => item.id === 'cloudflare').models, ['@cf/meta/llama-3.1-8b-instruct']);
  assert.equal(
    calls[1].url,
    'https://api.cloudflare.com/client/v4/accounts/' + accountId + '/ai/models/search?per_page=100&page=1&task=Text%20Generation'
  );
  const publicCloudflare = cloudflare.getPublicState().providers.find((item) => item.id === 'cloudflare');
  assert.equal(publicCloudflare.hasKey, true);
  assert.equal(publicCloudflare.maskedKey, '••••1234');
  assert.equal(JSON.stringify(publicCloudflare).includes('cloudflare-token-1234'), false);
});

function dnsFixture(t, dnsLookup, secureRequestImpl) {
  fs.mkdirSync(TEST_TMP, { recursive: true });
  const root = fs.mkdtempSync(path.join(TEST_TMP, 'cloud-dns-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, '07-CONFIGURACOES', 'provedores-nuvem.json');
  const store = new JsonStore({ root });
  const service = new CloudProviderService({
    file,
    loadJson: (target, fallback) => store.read(target, fallback),
    saveJson: (target, value) => store.write(target, value),
    safeStorage: fakeSafeStorage(),
    fetchImpl: globalThis.fetch,
    dnsLookup,
    secureRequestImpl,
    logger: () => {}
  });
  return service;
}

test('DNS rebinding para endereço interno é bloqueado antes da conexão TLS', async (t) => {
  const resolved = [];
  let requested = false;
  const service = dnsFixture(t, async (hostname, options) => {
    resolved.push({ hostname, options });
    return [{ address: '169.254.169.254', family: 4 }];
  }, async () => {
    requested = true;
    return jsonResponse({ data: [] });
  });

  await assert.rejects(
    service.saveProvider({ providerId: 'nvidia', apiKey: 'nvapi-exemplo-1234' }),
    /endereco interno|DNS rebinding/i
  );
  assert.equal(requested, false, 'a conexao nao pode ser aberta apos resolucao interna');
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].hostname, 'integrate.api.nvidia.com');
  assert.equal(resolved[0].options.all, true);
});

test('resolução pública é fixada no socket e preserva hostname/SNI original', async (t) => {
  const pinned = [];
  const service = dnsFixture(t, async () => [
    { address: '1.1.1.1', family: 4 },
    { address: '2606:4700:4700::1111', family: 6 }
  ], async (url, init, addresses) => {
    pinned.push({ url, init, addresses });
    return jsonResponse({ data: [{ id: 'meta/llama-3.1-70b-instruct' }] });
  });

  const state = await service.saveProvider({ providerId: 'nvidia', apiKey: 'nvapi-exemplo-1234' });
  assert.deepEqual(state.providers.find((item) => item.id === 'nvidia').models, ['meta/llama-3.1-70b-instruct']);
  assert.equal(pinned.length, 1);
  assert.equal(pinned[0].url, 'https://integrate.api.nvidia.com/v1/models');
  assert.deepEqual(pinned[0].addresses, [
    { address: '1.1.1.1', family: 4 },
    { address: '2606:4700:4700::1111', family: 6 }
  ]);
  assert.equal(pinned[0].init.headers.Authorization, 'Bearer nvapi-exemplo-1234');
});

test('qualquer registro DNS privado rejeita o conjunto inteiro', async (t) => {
  let requested = false;
  const service = dnsFixture(t, async () => [
    { address: '1.1.1.1', family: 4 },
    { address: '10.0.0.5', family: 4 }
  ], async () => {
    requested = true;
    return jsonResponse({ data: [] });
  });

  await assert.rejects(
    service.saveProvider({ providerId: 'nvidia', apiKey: 'nvapi-exemplo-1234' }),
    /endereco interno|DNS rebinding/i
  );
  assert.equal(requested, false);
});

test('testModel usa o ID exato, uma requisição mínima e não persiste homologação', async (t) => {
  const { file, service, calls } = fixture(t);
  const apiKey = 'nvapi-exemplo-1234';
  await service.saveProvider({ providerId: 'nvidia', apiKey });
  const before = fs.readFileSync(file, 'utf8');

  const result = await service.testModel('nvidia/nemotron');
  assert.equal(result.status, 'model_tested');
  assert.equal(result.providerId, 'nvidia');
  assert.equal(result.modelId, 'nvidia/nemotron');
  assert.equal(result.declaredCapabilities, 'undeclared');
  assert.equal(JSON.stringify(result).includes(apiKey), false);

  const posted = calls.filter((call) => call.url.endsWith('/chat/completions'));
  assert.equal(posted.length, 1, 'teste deve fazer uma única chamada');
  assert.equal(posted[0].init.headers.Authorization, 'Bearer ' + apiKey);
  assert.deepEqual(JSON.parse(posted[0].init.body), {
    model: 'nvidia/nemotron',
    messages: [{ role: 'user', content: 'Responda apenas OK.' }],
    temperature: 0,
    max_tokens: 16,
    stream: false
  });
  assert.equal(service.getPanelState().active, null, 'teste não pode ativar o modelo');
  assert.equal(fs.readFileSync(file, 'utf8'), before, 'teste não pode marcar homologação no disco');
});

test('testModel recusa catálogo incompatível, desconhecido, inválido e sem credencial', async (t) => {
  const empty = fixture(t).service;
  await assert.rejects(empty.testModel('nvidia/nemotron'), /credencial NVIDIA NIM/);

  const { service, calls } = fixture(t, {
    fetchImpl: async (url) => {
      if (String(url).endsWith('/models')) {
        return jsonResponse({
          data: [
            { id: 'nvidia/video-detector', model_type: 'video' },
            { id: 'meta/llama-3.1-70b-instruct' }
          ]
        });
      }
      return jsonResponse({ choices: [{ message: { content: 'OK' } }] });
    }
  });
  await service.saveProvider({ providerId: 'nvidia', apiKey: 'nvapi-exemplo-1234' });
  const before = calls.length;

  await assert.rejects(service.testModel('nvidia/video-detector'), /incompativel/i);
  await assert.rejects(service.testModel('modelo-fora-do-catalogo'), /nao encontrado no catalogo/i);
  await assert.rejects(service.testModel('id\ncom-quebra'), /Identificador de modelo invalido/i);
  assert.equal(calls.length, before, 'nenhuma recusa pode gerar chamada externa');
});
