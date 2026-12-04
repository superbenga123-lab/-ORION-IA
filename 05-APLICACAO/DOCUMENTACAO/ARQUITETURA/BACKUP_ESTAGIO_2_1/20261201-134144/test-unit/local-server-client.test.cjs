'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { LocalServerClient, LocalServerError } = require(path.resolve(__dirname, '..', '..', '..', '06-SERVIDOR-LOCAL', 'http-client.cjs'));

const TOKEN = 'a'.repeat(64);

function client(fetchImpl, overrides = {}) {
  return new LocalServerClient({
    baseUrl: 'http://127.0.0.1:8081',
    getToken: () => TOKEN,
    fetchImpl,
    ...overrides
  });
}

test('cliente autentica chamadas conhecidas e nao segue redirecionamentos', async () => {
  let captured;
  const http = client(async (url, options) => {
    captured = { url, options };
    return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
  });
  assert.deepEqual(await http.health(), { status: 'ok' });
  assert.equal(captured.url, 'http://127.0.0.1:8081/health');
  assert.equal(captured.options.headers.Authorization, 'Bearer ' + TOKEN);
  assert.equal(captured.options.redirect, 'error');
});

test('cliente rejeita endpoint ou metodo fora da allowlist', async () => {
  const http = client(async () => { throw new Error('nao deveria ser chamado'); });
  await assert.rejects(http.request('/admin'), error => error.code === 'OPERATION_NOT_ALLOWED');
  await assert.rejects(http.request('/health', { method: 'POST', body: {} }), error => error.code === 'OPERATION_NOT_ALLOWED');
});

test('cliente falha fechado sem token', async () => {
  const http = new LocalServerClient({
    baseUrl: 'http://127.0.0.1:8081',
    getToken: () => null,
    fetchImpl: async () => { throw new Error('nao deveria ser chamado'); }
  });
  await assert.rejects(http.health(), error => error.code === 'TOKEN_UNAVAILABLE');
});

test('cliente limita payload de requisicao', async () => {
  const http = client(async () => new Response('{}'), { maxRequestBytes: 16 });
  await assert.rejects(http.chat({ messages: [{ content: 'x'.repeat(100) }] }), error => error.code === 'REQUEST_TOO_LARGE');
});

test('cliente limita resposta por content-length e streaming', async () => {
  const byHeader = client(async () => new Response('{}', { headers: { 'content-length': '999' } }), { maxResponseBytes: 10 });
  await assert.rejects(byHeader.health(), error => error.code === 'RESPONSE_TOO_LARGE');

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('12345678901'));
      controller.close();
    }
  });
  const byStream = client(async () => new Response(stream), { maxResponseBytes: 10 });
  await assert.rejects(byStream.health(), error => error.code === 'RESPONSE_TOO_LARGE');
});

test('cliente sanitiza token refletido em erro do servidor', async () => {
  const http = client(async () => new Response(JSON.stringify({ error: { message: 'invalid ' + TOKEN } }), { status: 401 }));
  await assert.rejects(http.health(), error => {
    assert.ok(error instanceof LocalServerError);
    assert.equal(error.status, 401);
    assert.equal(error.message.includes(TOKEN), false);
    assert.equal(error.message.includes('[REDACTED]'), true);
    return true;
  });
});

test('cliente valida corpo JSON simples', async () => {
  const http = client(async () => new Response('{}'));
  await assert.rejects(http.request('/tools', { method: 'POST', body: [] }), error => error.code === 'INVALID_PAYLOAD');
});
