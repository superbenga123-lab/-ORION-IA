'use strict';

// Cenarios simulados do NVIDIA NIM. Nenhuma credencial real e nenhuma
// requisicao externa: o transporte e sempre um stub local.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const APP_DIR = path.resolve(__dirname, '..', '..');
const {
  CloudProviderService,
  CloudProviderError
} = require('../../../05-APLICACAO/services/cloud-provider-service.cjs');
const { JsonStore } = require('../../../05-APLICACAO/services/json-store.cjs');

const shellSource = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'pro-shell.js'), 'utf8');
const mainSource = fs.readFileSync(path.join(APP_DIR, 'main.js'), 'utf8');
const cssSource = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'pro.css'), 'utf8');
const TEST_TMP = path.join(os.tmpdir(), 'orion-ia-tests');

const MODEL_ID = 'meta/llama-3.1-70b-instruct';
const CATALOG = { data: [{ id: MODEL_ID, object: 'model', created: 1, owned_by: 'meta' }] };

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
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

function sseChunk(content) {
  return 'data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] }) + '\n\n';
}

function fakeSafeStorage(options = {}) {
  return {
    isEncryptionAvailable: () => options.available !== false,
    encryptString: (value) => Buffer.from('vault:' + value, 'utf8'),
    decryptString: (buffer) => {
      const text = Buffer.from(buffer).toString('utf8');
      if (!text.startsWith('vault:')) throw new Error('credencial corrompida');
      return text.slice(6);
    }
  };
}

function fixture(t, options = {}) {
  fs.mkdirSync(TEST_TMP, { recursive: true });
  const root = fs.mkdtempSync(path.join(TEST_TMP, 'nim-auth-'));
  const file = path.join(root, '07-CONFIGURACOES', 'provedores-nuvem.json');
  const store = new JsonStore({ root });
  const calls = [];
  const state = { mode: 'ok' };
  const logs = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (state.mode === '401') return jsonResponse({ error: { message: 'Invalid API key' } }, 401);
    if (state.mode === '403') return jsonResponse({ error: { message: 'Authorization failed' } }, 403);
    if (state.mode === '429') return jsonResponse({ error: { message: 'Rate limit exceeded' } }, 429);
    if (state.mode === '500') return jsonResponse({ error: { message: 'Internal server error' } }, 500);
    if (state.mode === 'timeout') {
      const error = new Error('abortada');
      error.name = 'AbortError';
      throw error;
    }
    if (state.mode === 'stream-fail') {
      let first = true;
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(sseChunk('parcial')));
        },
        pull(controller) {
          if (first) {
            first = false;
            controller.error(new Error('conexao perdida durante o stream'));
          } else {
            controller.close();
          }
        }
      }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    if (String(url).endsWith('/models')) return jsonResponse(CATALOG);
    if (String(url).endsWith('/chat/completions')) {
      const init = calls[calls.length - 1].init || {};
      const body = init.body ? JSON.parse(String(init.body)) : {};
      if (body.stream === true) {
        return sseResponse([sseChunk('resposta sintetica'), 'data: [DONE]\n\n']);
      }
      return jsonResponse({ choices: [{ message: { content: 'resposta sintetica' } }], usage: { total_tokens: 4 } });
    }
    return jsonResponse({ message: 'inesperado' }, 404);
  };
  const service = new CloudProviderService({
    file,
    loadJson: (target, fallback) => store.read(target, fallback),
    saveJson: (target, value) => store.write(target, value),
    safeStorage: options.safeStorage || fakeSafeStorage(),
    fetchImpl,
    logger: (message) => logs.push(String(message)),
    now: () => Date.parse('2026-11-30T12:00:00Z')
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return {
    service, calls, state, logs, file, store,
    async configure() {
      await service.saveProvider({ providerId: 'nvidia', apiKey: 'nvapi-sintetica-1234' });
      service.selectProviderModel('nvidia', MODEL_ID);
    }
  };
}

const CHAT = { messages: [{ role: 'user', content: 'ola' }], temperature: 0.2, max_tokens: 16 };

test('credencial ausente ou vazia nao e confundida com autenticacao validada', async (t) => {
  const { service } = fixture(t);
  const panel = service.getPanelState();
  assert.equal(panel.connection.status, 'not_configured');
  assert.equal(panel.connection.hasKey, false);
  assert.equal(panel.auth.status, 'unknown');
  assert.equal(panel.auth.authenticated, false);
  assert.equal(panel.active, null);
  assert.equal(service.getActiveSummary(), null);
  await assert.rejects(service.chat(CHAT), /nao esta disponivel|Nenhum modelo/);
  const result = await service.testConnection({ providerId: 'nvidia' });
  assert.equal(result.status, 'not_configured');

  await assert.rejects(
    service.saveProvider({ providerId: 'nvidia', apiKey: '   ' }),
    /chave de API valida/
  );
});

test('falha de descriptografia nao marca chave configurada nem autenticacao', async (t) => {
  const { service, store, file, logs } = fixture(t);
  store.write(file, {
    schemaVersion: 1,
    active: { providerId: 'nvidia', modelId: MODEL_ID, updatedAt: null },
    providers: {
      nvidia: {
        baseUrl: '',
        credential: { scheme: 'safeStorage', data: Buffer.from('cifra-invalida').toString('base64'), maskedKey: 'nvapi-••••1234' },
        models: [MODEL_ID],
        modelCards: [{ id: MODEL_ID }]
      }
    },
    remoteConsent: {}
  });
  const panel = service.getPanelState();
  assert.equal(panel.connection.hasKey, false);
  assert.equal(panel.auth.status, 'unknown');
  assert.equal(panel.provider.maskedKey, '');
  assert.ok(logs.some((line) => /Nao foi possivel abrir a credencial/.test(line)));
  assert.equal(JSON.stringify(panel).includes('nvapi-sintetica'), false);
});

test('prefixo Bearer colado na credencial nunca duplica o cabecalho', async (t) => {
  const { service, calls, file } = fixture(t);
  const state = await service.saveProvider({ providerId: 'nvidia', apiKey: 'Bearer nvapi-colar-1234' });
  service.selectProviderModel('nvidia', MODEL_ID);
  const modelCall = calls.find((call) => call.url.endsWith('/models'));
  assert.equal(modelCall.init.headers.Authorization, 'Bearer nvapi-colar-1234');
  assert.equal((modelCall.init.headers.Authorization.match(/Bearer/g) || []).length, 1);
  assert.equal(state.providers.find((item) => item.id === 'nvidia').maskedKey, 'nvapi-••••1234');
  assert.equal(service.getActiveRuntime().apiKey, 'nvapi-colar-1234');
  assert.equal(fs.readFileSync(file, 'utf8').includes('Bearer nvapi-colar-1234'), false);
});

test('401 no chat registra recusa, preserva selecao e permite nova tentativa', async (t) => {
  const ctx = fixture(t);
  const { service } = ctx;
  await ctx.configure();
  ctx.state.mode = '401';
  await assert.rejects(service.chat(CHAT), (error) => {
    assert.ok(error instanceof CloudProviderError);
    assert.equal(error.status, 401);
    assert.match(error.message, /recusou a solicitacao \(401\)/);
    return true;
  });
  let summary = service.getActiveSummary();
  assert.ok(summary, 'a selecao nao pode cair para local automaticamente');
  assert.equal(summary.modelId, MODEL_ID);
  assert.equal(summary.ready, false);
  assert.equal(summary.authenticated, false);
  assert.equal(summary.authStatus, 'auth_failed');
  assert.equal(summary.authHttpStatus, 401);
  assert.equal(summary.configured, true);
  assert.equal(service.getPanelState().connection.status, 'authentication_failed');
  assert.equal(JSON.stringify(summary).includes('nvapi-sintetica'), false);

  ctx.state.mode = 'ok';
  const response = await service.chat(CHAT);
  assert.equal(response.choices[0].message.content, 'resposta sintetica');
  summary = service.getActiveSummary();
  assert.equal(summary.ready, true);
  assert.equal(summary.authenticated, true);
  assert.equal(summary.authStatus, 'authenticated');
  assert.equal(service.getPanelState().connection.status, 'connected');
});

test('403 no streaming registra recusa sem devolver resposta ficticia', async (t) => {
  const ctx = fixture(t);
  const { service } = ctx;
  await ctx.configure();
  ctx.state.mode = '403';
  await assert.rejects(service.chatStream(CHAT), (error) => {
    assert.equal(error.status, 403);
    assert.match(error.message, /Authorization failed/);
    return true;
  });
  const panel = service.getPanelState();
  assert.equal(panel.auth.status, 'auth_failed');
  assert.equal(panel.auth.httpStatus, 403);
  assert.equal(panel.auth.authenticated, false);
  assert.equal(panel.auth.message, 'A credencial foi recusada pelo provedor (HTTP 403).');
  assert.equal(panel.connection.status, 'authentication_failed');
  assert.equal(panel.connection.hasKey, true);
  assert.equal(panel.active.ready, false);
  assert.equal(panel.active.modelId, MODEL_ID);
  const streamCall = ctx.calls.find((call) => call.url.endsWith('/chat/completions'));
  assert.equal(streamCall.init.headers.Authorization, 'Bearer nvapi-sintetica-1234');
  assert.equal(JSON.stringify(panel).includes('nvapi-sintetica'), false);
});

test('403 no chat nao streaming tambem sincroniza o estado', async (t) => {
  const ctx = fixture(t);
  const { service } = ctx;
  await ctx.configure();
  ctx.state.mode = '403';
  await assert.rejects(service.chat(CHAT), /403/);
  const summary = service.getActiveSummary();
  assert.equal(summary.authStatus, 'auth_failed');
  assert.equal(summary.ready, false);
  assert.equal(summary.configured, true);
});

test('429, 500 e timeout nao sao classificados como falha de autenticacao', async (t) => {
  const ctx = fixture(t);
  const { service } = ctx;
  await ctx.configure();
  for (const mode of ['429', '500', 'timeout']) {
    ctx.state.mode = mode;
    await assert.rejects(service.chat(CHAT));
    const auth = service.getPanelState().auth;
    assert.equal(auth.status, 'authenticated', 'estado indevido apos ' + mode);
    assert.equal(auth.httpStatus, null);
  }
  ctx.state.mode = 'timeout';
  const result = await service.testConnection({ providerId: 'nvidia' });
  assert.equal(result.status, 'service_unavailable');
  assert.equal(service.getPanelState().auth.status, 'authenticated');
});

test('falha durante o streaming propaga erro e nao fabrica conteudo', async (t) => {
  const ctx = fixture(t);
  const { service } = ctx;
  await ctx.configure();
  ctx.state.mode = 'stream-fail';
  const events = [];
  await assert.rejects(service.chatStream(CHAT, { onEvent: (event) => events.push(event) }), /conexao perdida durante o stream/);
  assert.equal(events.some((event) => event.type === 'done'), false);
  assert.equal(events.some((event) => event.type === 'delta'), true);
  assert.equal(service.getPanelState().auth.status, 'authenticated');
});

test('resposta valida valida autenticacao em chat e streaming', async (t) => {
  const ctx = fixture(t);
  const { service } = ctx;
  await ctx.configure();
  service._clearAuthStatus('nvidia');
  assert.equal(service.getPanelState().auth.status, 'unknown');
  const chat = await service.chat(CHAT);
  assert.equal(chat.choices[0].message.content, 'resposta sintetica');
  assert.equal(service.getPanelState().auth.status, 'authenticated');
  service._clearAuthStatus('nvidia');
  const stream = await service.chatStream(CHAT);
  assert.equal(stream.content, 'resposta sintetica');
  assert.equal(service.getActiveSummary().authStatus, 'authenticated');
});

test('remover a credencial limpa o estado de recusa', async (t) => {
  const ctx = fixture(t);
  const { service } = ctx;
  await ctx.configure();
  ctx.state.mode = '403';
  await assert.rejects(service.chat(CHAT), /403/);
  assert.equal(service.getPanelState().auth.status, 'auth_failed');
  const state = service.removeProvider('nvidia');
  assert.equal(state.auth.status, 'unknown');
  assert.equal(state.connection.status, 'not_configured');
  assert.equal(state.active, null);
});

test('testConnection com chave informada nao altera a autenticacao da credencial salva', async (t) => {
  const ctx = fixture(t);
  const { service } = ctx;
  await ctx.configure();
  ctx.state.mode = '403';
  const result = await service.testConnection({ providerId: 'nvidia', apiKey: 'nvapi-outra-1234' });
  assert.equal(result.status, 'invalid_credential');
  assert.equal(service.getPanelState().auth.status, 'authenticated');
});

test('main propaga authStatus e renderer separa recusa de credencial configurada', () => {
  for (const field of ['configured: cloud.configured', 'authenticated: cloud.authenticated',
    'authStatus: cloud.authStatus', 'authHttpStatus: cloud.authHttpStatus', 'authMessage: cloud.authMessage']) {
    assert.ok(mainSource.includes(field), 'main nao propaga ' + field);
  }
  assert.match(shellSource, /authentication_failed: 'Autenticação recusada'/);
  assert.match(shellSource, /n\.mode === 'cloud' && \(n\.authStatus === 'auth_failed'/);
  assert.match(shellSource, /autenticação recusada/);
  assert.match(cssSource, /\.pro-error-details/);
  assert.match(cssSource, /\.pro-dot\[data-auth="failed"\]/);
});

test('renderer mostra uma unica mensagem e mantem detalhe tecnico separado', () => {
  const context = vm.createContext({
    window: { orion: {} },
    document: { getElementById: () => null, readyState: 'complete' },
    setTimeout,
    clearTimeout,
    console
  });
  context.__ORION_PRO_NO_BOOT__ = true;
  vm.runInContext(shellSource, context);
  const api = context.__ORION_PRO_TEST__;
  assert.equal(typeof api.updateStatus, 'function');
  assert.equal(typeof api.describeChatFailure, 'function');

  const auth = api.normalizeStatus({
    mode: 'cloud',
    connected: true,
    activeProvider: {
      name: 'NVIDIA NIM', modelId: MODEL_ID, ready: false, configured: true,
      authStatus: 'auth_failed', authHttpStatus: 403, authenticated: false,
      authMessage: 'A credencial foi recusada pelo provedor (HTTP 403).'
    },
    features: { chatStream: true }
  });
  assert.equal(auth.authStatus, 'auth_failed');
  assert.equal(auth.authenticated, false);
  assert.equal(auth.configured, true);
  assert.equal(auth.connected, false);

  const failure = api.describeChatFailure(
    new Error("Error invoking remote method 'orion:chat-stream': Error: O provedor recusou a solicitacao (403): Authorization failed"),
    true
  );
  assert.match(failure.friendly, /Não foi possível autenticar na NVIDIA NIM/);
  assert.match(failure.friendly, /Configurações → Modelos/);
  assert.doesNotMatch(failure.friendly, /Error invoking remote method/);
  assert.match(failure.detail, /Authorization failed/);
  assert.notEqual(failure.friendly, failure.detail);

  const failureIndex = shellSource.indexOf('const failure = describeChatFailure');
  const catchStart = shellSource.lastIndexOf('} catch (error) {', failureIndex);
  const catchBlock = shellSource.slice(catchStart, shellSource.indexOf('    } finally {', catchStart));
  assert.match(catchBlock, /assistant\.content = failure\.friendly/);
  assert.match(catchBlock, /assistant\.errorDetail = failure\.detail/);
  assert.doesNotMatch(catchBlock, /showToast/);
  assert.doesNotMatch(catchBlock, /assistant\.notice = detail/);
  assert.match(shellSource, /if \(message\.errorDetail\)/);
  assert.match(shellSource, /details\.className = 'pro-error-details'/);
});
