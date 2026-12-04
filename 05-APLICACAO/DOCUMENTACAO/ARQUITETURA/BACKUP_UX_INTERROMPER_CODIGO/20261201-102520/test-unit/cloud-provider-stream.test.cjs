'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');

const { CloudProviderService } = require('../../../05-APLICACAO/services/cloud-provider-service.cjs');
const { JsonStore } = require('../../../05-APLICACAO/services/json-store.cjs');

const SERVICE_FILE = path.join(__dirname, '..', '..', '..', '05-APLICACAO', 'services', 'cloud-provider-service.cjs');
const TARGET = 'https://integrate.api.nvidia.com/v1/chat/completions';
const ADDRESSES = [{ address: '93.184.216.34', family: 4 }];

function withTimeout(promise, label, timeoutMs = 4000) {
  let timer = null;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label + ' excedeu ' + timeoutMs + ' ms')), timeoutMs);
    })
  ]).finally(() => clearTimeout(timer));
}

class FakeResponse extends EventEmitter {
  constructor(status, plan) {
    super();
    this.statusCode = status;
    this.plan = plan;
  }

  schedule() {
    setImmediate(() => {
      if (this.plan.responseError) {
        this.emit('error', this.plan.responseError);
        return;
      }
      for (const chunk of this.plan.chunks || []) this.emit('data', Buffer.from(chunk));
      if (this.plan.streamError) this.emit('error', this.plan.streamError);
      else if (!this.plan.holdOpen) this.emit('end');
    });
  }
}

class FakeRequest extends EventEmitter {
  constructor(target, options, callback, plan) {
    super();
    this.target = target;
    this.options = options;
    this.callback = callback;
    this.plan = plan;
    this.destroyed = false;
    this.destroyCalls = 0;
    this.written = false;
  }

  write() {
    this.written = true;
    return true;
  }

  end() {
    setImmediate(() => {
      if (this.plan.connectionError) {
        this.emit('error', this.plan.connectionError);
        return;
      }
      const response = new FakeResponse(this.plan.status || 200, this.plan);
      this.callback(response);
      response.schedule();
    });
  }

  destroy(error) {
    this.destroyCalls += 1;
    this.destroyed = true;
    if (error) setImmediate(() => this.emit('error', error));
  }
}

function mockHttps(t, planFactory) {
  const original = https.request;
  const calls = [];
  https.request = (target, options, callback) => {
    const plan = planFactory(calls.length, target, options) || {};
    const request = new FakeRequest(target, options, callback, plan);
    calls.push({ target, options, request, plan });
    return request;
  };
  t.after(() => { https.request = original; });
  return calls;
}

function serviceFixture(t) {
  fs.mkdirSync(os.tmpdir(), { recursive: true });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-stream-'));
  const file = path.join(root, '07-CONFIGURACOES', 'provedores-nuvem.json');
  const store = new JsonStore({ root });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return new CloudProviderService({
    file,
    loadJson: (target, fallback) => store.read(target, fallback),
    saveJson: (target, value) => store.write(target, value),
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (value) => Buffer.from('vault:' + value, 'utf8'),
      decryptString: (buffer) => Buffer.from(buffer).toString('utf8').slice(6)
    },
    fetchImpl: async () => { throw new Error('fetch nao deve ser usado neste teste'); },
    logger: () => {},
    timeoutMs: 500
  });
}

function streamInit(overrides = {}) {
  return {
    method: 'POST',
    headers: {
      Accept: 'text/event-stream',
      Authorization: 'Bearer nvapi-teste-1234',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ model: 'modelo-teste', messages: [], stream: true }),
    ...overrides
  };
}

async function readAll(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

test('ReadableStream resolve nos cabeçalhos sem referência temporal a body', async (t) => {
  const source = fs.readFileSync(SERVICE_FILE, 'utf8');
  assert.match(source, /queueMicrotask\(\(\) => \{[\s\S]*?resolve\(new Response\(body, \{ status \}\)\)/);
  assert.ok(
    source.indexOf('const body = new ReadableStream') < source.lastIndexOf('resolve(new Response(body'),
    'body precisa existir antes da resolução diferida'
  );

  const calls = mockHttps(t, () => ({ status: 200, chunks: [] }));
  const service = serviceFixture(t);
  const response = await withTimeout(service._nativeHttpsRequest(TARGET, streamInit(), ADDRESSES), 'inicialização');
  assert.equal(response.status, 200);
  assert.equal(response.ok, true);
  assert.ok(response.body instanceof ReadableStream);
  assert.equal(calls[0].options.headers['Content-Length'] > 0, true);
  assert.equal(calls[0].request.written, true);
});

test('stream HTTP bem-sucedido entrega vários chunks na ordem correta', async (t) => {
  mockHttps(t, () => ({ status: 200, chunks: ['a', 'b', 'c'] }));
  const service = serviceFixture(t);
  const response = await withTimeout(service._nativeHttpsRequest(TARGET, streamInit(), ADDRESSES), 'vários chunks');
  assert.equal(await readAll(response), 'abc');
});

test('stream HTTP bem-sucedido com resposta vazia termina sem erro', async (t) => {
  mockHttps(t, () => ({ status: 200, chunks: [] }));
  const service = serviceFixture(t);
  const response = await withTimeout(service._nativeHttpsRequest(TARGET, streamInit(), ADDRESSES), 'resposta vazia');
  assert.equal(await readAll(response), '');
});

test('erro HTTP resolve Response com status e corpo, sem exceção no transporte', async (t) => {
  mockHttps(t, () => ({ status: 401, chunks: ['{"error":{"message":"recusado"}}'] }));
  const service = serviceFixture(t);
  const response = await withTimeout(service._nativeHttpsRequest(TARGET, streamInit(), ADDRESSES), 'erro HTTP');
  assert.equal(response.status, 401);
  assert.equal(response.ok, false);
  assert.match(await readAll(response), /recusado/);
});

test('falha de conexão rejeita a solicitação sem deixar stream aberto', async (t) => {
  mockHttps(t, () => ({ connectionError: new Error('rede indisponível') }));
  const service = serviceFixture(t);
  await assert.rejects(
    withTimeout(service._nativeHttpsRequest(TARGET, streamInit(), ADDRESSES), 'falha de conexão'),
    /rede indisponível/
  );
});

test('encerramento normal libera o sinal e não destrói a solicitação', async (t) => {
  const calls = mockHttps(t, () => ({ status: 200, chunks: ['ok'] }));
  const service = serviceFixture(t);
  const controller = new AbortController();
  const response = await withTimeout(
    service._nativeHttpsRequest(TARGET, streamInit({ signal: controller.signal }), ADDRESSES),
    'encerramento'
  );
  assert.equal(await readAll(response), 'ok');
  controller.abort();
  await new Promise(setImmediate);
  assert.equal(calls[0].request.destroyCalls, 0);
});

test('cancelamento do leitor destrói a solicitação uma única vez', async (t) => {
  const calls = mockHttps(t, () => ({ status: 200, chunks: ['partial'], holdOpen: true }));
  const service = serviceFixture(t);
  const response = await withTimeout(service._nativeHttpsRequest(TARGET, streamInit(), ADDRESSES), 'cancelamento');
  const reader = response.body.getReader();
  await reader.read();
  await reader.cancel();
  await new Promise(setImmediate);
  assert.equal(calls[0].request.destroyCalls, 1);
  assert.equal(calls[0].request.destroyed, true);
});

test('erro durante streaming propaga ao leitor sem duplicidade', async (t) => {
  mockHttps(t, () => ({ status: 200, chunks: ['parcial'], streamError: new Error('stream interrompido') }));
  const service = serviceFixture(t);
  const response = await withTimeout(service._nativeHttpsRequest(TARGET, streamInit(), ADDRESSES), 'erro no stream');
  const reader = response.body.getReader();
  assert.equal(Buffer.from((await reader.read()).value).toString('utf8'), 'parcial');
  await assert.rejects(reader.read(), /stream interrompido/);
});

test('solicitações concorrentes mantêm streams independentes', async (t) => {
  const calls = mockHttps(t, (index) => ({ status: 200, chunks: ['A' + index, 'B' + index] }));
  const service = serviceFixture(t);
  const [first, second] = await withTimeout(Promise.all([
    service._nativeHttpsRequest(TARGET, streamInit(), ADDRESSES),
    service._nativeHttpsRequest(TARGET, streamInit(), ADDRESSES)
  ]), 'concorrência');
  assert.equal(calls.length, 2);
  assert.notEqual(first.body, second.body);
  assert.equal(await readAll(first), 'A0B0');
  assert.equal(await readAll(second), 'A1B1');
});
