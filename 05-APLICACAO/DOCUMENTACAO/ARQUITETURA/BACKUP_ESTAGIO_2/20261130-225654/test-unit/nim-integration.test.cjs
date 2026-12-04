'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const { CloudProviderService, modelCardsFromPayload } = require('../../../05-APLICACAO/services/cloud-provider-service.cjs');
const { ChatService } = require('../../../05-APLICACAO/services/chat-service.cjs');
const { JsonStore } = require('../../../05-APLICACAO/services/json-store.cjs');

const APP_DIR = path.resolve(__dirname, '..', '..');
const TEST_TMP = path.join(os.tmpdir(), 'orion-ia-tests');

const NIM_MODELS = {
  data: [
    { id: 'meta/llama-3.1-70b-instruct', object: 'model', created: 1730000000, owned_by: 'meta' },
    {
      id: 'moonshotai/kimi-k2-instruct', object: 'model', created: 1730000001,
      owned_by: 'moonshotai', context_window: 262144, model_type: 'vlm',
      supports_structured_output: true, supports_thinking: true, supports_tools: true,
      input_modalities: ['text', 'image'], api_format: 'openai'
    },
    { id: 'nvidia/embed-qa-4', object: 'model', created: 1730000002, owned_by: 'nvidia' }
  ]
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

function sseResponse(chunks) {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    }
  }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

function sseFromChunks(chunks) {
  return sseResponse(chunks.map((chunk) => 'data: ' + JSON.stringify(chunk) + '\n\n').concat('data: [DONE]\n\n'));
}

function fakeSafeStorage() {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from('vault:' + value, 'utf8'),
    decryptString: (buffer) => {
      const text = Buffer.from(buffer).toString('utf8');
      if (!text.startsWith('vault:')) throw new Error('credencial invalida');
      return text.slice(6);
    }
  };
}

function fixture(t, fetchImpl) {
  fs.mkdirSync(TEST_TMP, { recursive: true });
  const root = fs.mkdtempSync(path.join(TEST_TMP, 'nim-integration-'));
  const file = path.join(root, '07-CONFIGURACOES', 'provedores-nuvem.json');
  const store = new JsonStore({ root });
  const calls = [];
  const transport = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return fetchImpl(String(url), init, calls);
  };
  const service = new CloudProviderService({
    file,
    loadJson: (target, fallback) => store.read(target, fallback),
    saveJson: (target, value) => store.write(target, value),
    safeStorage: fakeSafeStorage(),
    fetchImpl: transport,
    logger: () => {},
    now: () => Date.parse('2026-11-26T12:00:00Z')
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { service, file, store, calls };
}

function defaultTransport(url) {
  if (url.endsWith('/models')) return jsonResponse(NIM_MODELS);
  return jsonResponse({ message: 'inesperado' }, 500);
}

function chatFixture(options = {}) {
  const calls = { local: 0, stream: 0, cloud: 0, cloudStream: 0, payload: null };
  const service = new ChatService({
    root: 'D:\\ORION IA',
    supervisor: {
      listModels: async () => ({ data: [{ id: 'local-model' }] }),
      chat: async (payload) => { calls.local += 1; calls.payload = payload; return { choices: [{ message: { content: 'resposta local' } }] }; },
      chatStream: async (_payload, opts) => {
        calls.stream += 1;
        opts.onEvent({ type: 'delta', content: 'resposta local' });
        return { content: 'resposta local', finishReason: 'stop', message: { role: 'assistant', content: 'resposta local' } };
      }
    },
    mcpGateway: { listTools: async () => [], execute: async () => '' },
    agentRegistry: { get: () => ({ name: 'Geral', description: '', instructions: '' }) },
    ensureServer: async () => { calls.local += 1; },
    emitActivity: () => {},
    cloudProvider: {
      getActiveRuntime: () => options.cloudActive ? {
        providerId: 'nvidia', providerName: 'NVIDIA NIM',
        modelId: 'meta/llama-3.1-70b-instruct', baseUrl: 'https://integrate.api.nvidia.com/v1', apiKey: 'nvapi-teste-1234'
      } : null,
      chat: async () => { calls.cloud += 1; return { choices: [{ message: { content: 'nuvem' } }] }; },
      chatStream: async (_payload, opts) => {
        calls.cloudStream += 1;
        opts.onEvent({ type: 'delta', content: 'resposta ' });
        opts.onEvent({ type: 'delta', content: 'da nuvem' });
        return { content: 'resposta da nuvem', finishReason: 'stop', usage: { total_tokens: 7 } };
      }
    }
  });
  return { service, calls };
}

test('catálogo NIM conserva todos os modelos e só exibe capacidades declaradas', () => {
  const cards = modelCardsFromPayload(NIM_MODELS);
  assert.equal(cards.length, 3);
  assert.equal(cards[0].id, 'meta/llama-3.1-70b-instruct');
  assert.equal(cards[0].contextWindow, null);
  assert.equal(cards[0].supportsTools, null);
  assert.equal(cards[0].status, 'undeclared');
  const kimi = cards.find((card) => card.id === 'moonshotai/kimi-k2-instruct');
  assert.equal(kimi.contextWindow, 262144);
  assert.equal(kimi.supportsTools, true);
  assert.equal(kimi.supportsThinking, true);
  assert.deepEqual(kimi.inputModalities, ['text', 'image']);
  assert.equal(kimi.status, 'available');
  assert.deepEqual(kimi.attributes, [{ key: 'api_format', value: 'openai' }]);
  assert.equal(cards.find((card) => card.id === 'nvidia/embed-qa-4').status, 'incompatible');
  const large = modelCardsFromPayload({
    data: Array.from({ length: 1200 }, (_, index) => ({ id: 'modelo/' + String(index).padStart(4, '0') }))
  });
  assert.equal(large.length, 1200, 'nao pode existir limite artificial de modelos');
});

test('painel do provedor informa estado e credencial sem devolver segredo', async (t) => {
  const { service, file } = fixture(t, defaultTransport);
  const apiKey = 'nvapi-exemplo-1234';
  await service.saveProvider({ providerId: 'nvidia', apiKey });
  service.selectProviderModel('nvidia', 'meta/llama-3.1-70b-instruct');
  const panel = service.getPanelState();
  assert.equal(panel.storage, 'safeStorage');
  assert.equal(panel.selectedProvider, 'nvidia');
  assert.equal(panel.connection.status, 'connected');
  assert.equal(panel.connection.hasKey, true);
  assert.equal(panel.provider.maskedKey, 'nvapi-••••1234');
  assert.equal(panel.provider.modelCards.length, 3);
  assert.equal(panel.provider.unavailableModels.length, 0);
  assert.equal(JSON.stringify(panel).includes(apiKey), false);
  assert.equal(fs.readFileSync(file, 'utf8').includes(apiKey), false);
});

test('modelo salvo fora do catálogo atual é sinalizado como indisponível', async (t) => {
  const { service, store, file } = fixture(t, defaultTransport);
  await service.saveProvider({ providerId: 'nvidia', apiKey: 'nvapi-exemplo-1234' });
  const raw = store.read(file, {});
  raw.providers.nvidia.models.push('nvidia/modelo-descontinuado');
  store.write(file, raw);
  const panel = service.getPanelState();
  assert.equal(panel.provider.unavailableModels.length, 1);
  assert.equal(panel.provider.unavailableModels[0].id, 'nvidia/modelo-descontinuado');
  assert.equal(panel.provider.unavailableModels[0].status, 'unavailable');
});

test('testConnection classifica ausência, recusa, indisponibilidade e falha de comunicação', async (t) => {
  const notConfigured = fixture(t, defaultTransport).service;
  assert.deepEqual((await notConfigured.testConnection({ providerId: 'nvidia' })).status, 'not_configured');

  const invalid = fixture(t, async () => jsonResponse({ error: { message: 'chave inválida nvapi-segredo-9999' } }, 401)).service;
  const invalidResult = await invalid.testConnection({ providerId: 'nvidia', apiKey: 'nvapi-teste-1234' });
  assert.equal(invalidResult.status, 'invalid_credential');
  assert.equal(JSON.stringify(invalidResult).includes('nvapi-segredo-9999'), false);

  const unavailable = fixture(t, async () => jsonResponse({ error: { message: 'temporariamente indisponível' } }, 503)).service;
  assert.equal((await unavailable.testConnection({ providerId: 'nvidia', apiKey: 'nvapi-teste-1234' })).status, 'service_unavailable');

  const broken = fixture(t, async () => { throw new Error('rede fora'); }).service;
  const brokenResult = await broken.testConnection({ providerId: 'nvidia', apiKey: 'nvapi-teste-1234' });
  assert.equal(brokenResult.status, 'communication_error');
  assert.equal(brokenResult.catalog.count, 0);
});

test('testConnection consulta o catálogo real sem persistir a chave informada', async (t) => {
  const { service, file, calls } = fixture(t, defaultTransport);
  const result = await service.testConnection({ providerId: 'nvidia', apiKey: 'nvapi-exemplo-1234' });
  assert.equal(result.status, 'catalog_updated');
  assert.equal(result.catalog.count, 3);
  assert.ok(result.catalog.updatedAt);
  assert.equal(calls[0].url, 'https://integrate.api.nvidia.com/v1/models');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer nvapi-exemplo-1234');
  assert.equal(fs.existsSync(file), false, 'testConnection não pode criar/persistir credencial');
  assert.equal(service.getPanelState().connection.hasKey, false);
});

test('testConnection com credencial salva atualiza catálogo e preserva a cifra', async (t) => {
  const { service, file } = fixture(t, defaultTransport);
  const apiKey = 'nvapi-exemplo-1234';
  await service.saveProvider({ providerId: 'nvidia', apiKey });
  const before = JSON.parse(fs.readFileSync(file, 'utf8'));
  const result = await service.testConnection({ providerId: 'nvidia' });
  assert.equal(result.status, 'catalog_updated');
  const after = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(after.providers.nvidia.credential.data, before.providers.nvidia.credential.data);
  assert.equal(after.providers.nvidia.credential.updatedAt, before.providers.nvidia.credential.updatedAt);
  assert.equal(after.providers.nvidia.modelCards.length, 3);
});

test('chatStream consome SSE real, acumula ferramentas e nunca devolve a chave', async (t) => {
  const apiKey = 'nvapi-exemplo-1234';
  const stream = sseFromChunks([
    { choices: [{ delta: { role: 'assistant', content: 'Primeira ' }, finish_reason: null }] },
    { choices: [{ delta: { content: 'parte.' }, finish_reason: null }], usage: { total_tokens: 9 } },
    { choices: [{ delta: { tool_calls: [{
      index: 0, id: 'call_1', type: 'function',
      function: { name: 'filesystem_read_text_file', arguments: '{"path":' }
    }] }, finish_reason: null }] },
    { choices: [{ delta: { tool_calls: [{
      index: 0, function: { arguments: '"/tmp/a"}' }
    }] }, finish_reason: 'tool_calls' }] }
  ]);
  const { service, calls } = fixture(t, async (url) =>
    url.endsWith('/chat/completions') ? stream : jsonResponse(NIM_MODELS));
  await service.saveProvider({ providerId: 'nvidia', apiKey });
  service.selectProviderModel('nvidia', 'meta/llama-3.1-70b-instruct');
  const deltas = [];
  const result = await service.chatStream(
    { messages: [{ role: 'user', content: 'oi' }], temperature: 0.3, max_tokens: 64 },
    { onEvent: (event) => { if (event.type === 'delta') deltas.push(event.content); } }
  );
  assert.deepEqual(deltas, ['Primeira ', 'parte.']);
  assert.equal(result.content, 'Primeira parte.');
  assert.equal(result.finishReason, 'tool_calls');
  assert.equal(result.usage.total_tokens, 9);
  assert.equal(result.toolCalls.length, 1);
  assert.equal(result.toolCalls[0].id, 'call_1');
  assert.equal(result.toolCalls[0].function.name, 'filesystem_read_text_file');
  assert.equal(result.toolCalls[0].function.arguments, '{"path":"/tmp/a"}');
  const post = calls.find((call) => call.url.endsWith('/chat/completions'));
  const postedBody = JSON.parse(post.init.body);
  assert.equal(post.init.headers.Authorization, 'Bearer ' + apiKey);
  assert.equal(postedBody.stream, true);
  assert.equal(postedBody.model, 'meta/llama-3.1-70b-instruct', 'o ID NIM ativo deve chegar ao corpo da requisição');
  assert.equal(JSON.stringify(result).includes(apiKey), false);
});

test('chatStream interrompe antes de ler quando o cancelamento é solicitado', async (t) => {
  const transport = async (url) => url.endsWith('/chat/completions')
    ? sseFromChunks([{ choices: [{ delta: { content: 'nao deve chegar' } }] }])
    : jsonResponse(NIM_MODELS);
  const { service } = fixture(t, transport);
  await service.saveProvider({ providerId: 'nvidia', apiKey: 'nvapi-exemplo-1234' });
  service.selectProviderModel('nvidia', 'meta/llama-3.1-70b-instruct');
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    service.chatStream({ messages: [{ role: 'user', content: 'oi' }] }, { signal: controller.signal }),
    /interrompida/i
  );
});

test('chatStream rejeita HTTP 401 sem repetir a credencial na mensagem', async (t) => {
  const transport = async (url, init) => url.endsWith('/chat/completions')
    ? jsonResponse({ error: { message: 'Bearer nvapi-vazamento-9999 recusado ' + init.headers.Authorization } }, 401)
    : jsonResponse(NIM_MODELS);
  const { service } = fixture(t, transport);
  await service.saveProvider({ providerId: 'nvidia', apiKey: 'nvapi-exemplo-1234' });
  service.selectProviderModel('nvidia', 'meta/llama-3.1-70b-instruct');
  await assert.rejects(
    service.chatStream({ messages: [{ role: 'user', content: 'oi' }] }),
    (error) => {
      assert.equal(error.status, 401);
      assert.equal(error.message.includes('nvapi-vazamento-9999'), false);
      assert.match(error.message, /\[REDACTED\]/);
      return true;
    }
  );
});

test('ChatService usa streaming remoto real quando o NIM está ativo', async () => {
  const { service, calls } = chatFixture({ cloudActive: true });
  const deltas = [];
  const result = await service.run(
    [{ role: 'user', content: 'olá' }], 'geral', 'equilibrado', 'chat-1',
    { onDelta: (content) => deltas.push(content) }
  );
  assert.equal(result.reply, 'resposta da nuvem');
  assert.deepEqual(deltas, ['resposta ', 'da nuvem']);
  assert.equal(calls.cloudStream, 1);
  assert.equal(calls.cloud, 0);
  assert.equal(calls.local, 0);
  assert.equal(calls.stream, 0);
});

test('com o provedor local selecionado nenhuma chamada remota acontece', async () => {
  const { service, calls } = chatFixture({ cloudActive: false });
  const deltas = [];
  const result = await service.run(
    [{ role: 'user', content: 'olá' }], 'geral', 'leve', 'chat-2',
    { onDelta: (content) => deltas.push(content) }
  );
  assert.equal(result.reply, 'resposta local');
  assert.deepEqual(deltas, ['resposta local']);
  assert.equal(calls.cloud, 0);
  assert.equal(calls.cloudStream, 0);
  assert.equal(calls.local, 1);
  assert.equal(calls.stream, 1);
});

test('preload expõe somente os sete canais específicos do provedor', () => {
  const preload = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  let api;
  vm.runInNewContext(preload, {
    require: () => ({
      contextBridge: { exposeInMainWorld: (_name, value) => { api = value; } },
      ipcRenderer: { invoke: () => Promise.resolve({}), on: () => {} }
    })
  });
  const expected = {
    providerState: 'orion:provider:state',
    providerSaveKey: 'orion:provider:save-key',
    providerTest: 'orion:provider:test',
    providerRefresh: 'orion:provider:refresh',
    providerSelect: 'orion:provider:select',
    providerUseLocal: 'orion:provider:use-local',
    providerRemove: 'orion:provider:remove',
    projectSource: 'orion:project-source'
  };
  const recorded = [];
  const context = {
    require: () => ({
      contextBridge: { exposeInMainWorld: (_name, value) => { api = value; } },
      ipcRenderer: {
        invoke: (channel, ...args) => { recorded.push([channel, args]); return Promise.resolve({}); },
        on: () => {}
      }
    })
  };
  vm.runInNewContext(preload, context);
  for (const [method, channel] of Object.entries(expected)) {
    assert.equal(typeof api[method], 'function', method);
    api[method]({ providerId: 'nvidia' });
    assert.equal(recorded[recorded.length - 1][0], channel);
  }
  assert.equal(Object.keys(expected).length, 8);
  assert.equal(preload.includes('orion:cloud:'), false);
  assert.equal(preload.includes('orion:provider:invoke'), false);
  assert.equal(api.cloud, undefined);
  assert.equal(api.invoke, undefined);
});

test('handlers IPC do provedor validam origem e rejeitam payload inválido', () => {
  const main = fs.readFileSync(path.join(APP_DIR, 'main.js'), 'utf8');
  for (const channel of [
    'orion:provider:state', 'orion:provider:save-key', 'orion:provider:test',
    'orion:provider:refresh', 'orion:provider:select', 'orion:provider:use-local',
    'orion:provider:remove'
  ]) {
    const start = main.indexOf("ipcMain.handle('" + channel + "'");
    assert.ok(start >= 0, channel);
    const block = main.slice(start, start + 900);
    assert.match(block, /assertTrustedToolManagerIpc\(event\)/, channel);
  }
  assert.match(main, /function validateProviderKeyInput/);
  assert.match(main, /function validateProviderModelInput/);
  assert.match(main, /function safeProviderError/);
  assert.match(main, /grantRemoteConsent\('nvidia', '1'\)/);
  assert.match(main, /providerNim: true/);
  assert.match(main, /nimStreaming: true/);
});

test('renderer expõe painel completo, aviso de privacidade e catálogo dinâmico', () => {
  const shell = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'pro-shell.js'), 'utf8');
  const css = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'pro.css'), 'utf8');
  for (const required of [
    'PROVEDOR DE IA', 'Servidor local ORION IA', 'NVIDIA NIM',
    'data-provider-key', 'data-provider-action="toggle-key"',
    'data-provider-action="save-key"', 'data-provider-action="test"',
    'data-provider-action="remove"', 'data-provider-action="refresh"',
    'data-provider-action="activate"', 'data-provider-action="use-local"',
    'providerStatusLabel', 'Aviso de privacidade', 'modelCards',
    'unavailableModels', 'renderProviderCatalog', 'providerSaveKey',
    'providerTest', 'providerSelect', 'providerUseLocal', 'providerRemove'
  ]) {
    assert.ok(shell.includes(required), required);
  }
  assert.match(css, /\.pro-provider-badge/);
  assert.match(css, /\.pro-warning/);
  assert.equal(shell.includes('apiKey:'), false, 'o renderer nao pode guardar credencial em estado');
  assert.equal(shell.includes('localStorage.setItem(\'orion.pro.v2.provider'), false);
});

test('documentação oficial e endpoint NIM permanecem declarados sem lista fictícia', () => {
  const report = fs.readFileSync(path.join(path.dirname(APP_DIR), '90-ARQUIVO-TECNICO', 'ENGENHARIA-REVERSA-INTERFACE-ORION.md'), 'utf8');
  assert.match(report, /integrate\.api\.nvidia\.com\/v1/);
  assert.match(report, /GET \/v1\/models/);
  assert.match(report, /POST \/v1\/chat\/completions/);
});
