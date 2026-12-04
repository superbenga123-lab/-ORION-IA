'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { LocalServerClient, LocalServerError } = require(path.resolve(__dirname, '..', '..', '..', '06-SERVIDOR-LOCAL', 'http-client.cjs'));

const TOKEN = 'b'.repeat(64);

function client(fetchImpl) {
  return new LocalServerClient({
    baseUrl: 'http://127.0.0.1:8081',
    getToken: () => TOKEN,
    fetchImpl
  });
}

function sseResponse(blocks, { signal = null, close = true } = {}) {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      if (signal) {
        signal.addEventListener('abort', () => {
          try { controller.error(new DOMException('Abortada', 'AbortError')); } catch {}
        }, { once: true });
      }
      for (const block of blocks) controller.enqueue(encoder.encode(block));
      if (close) controller.close();
    }
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

const CHUNKS = [
  'data: {"model":"local","choices":[{"index":0,"delta":{"content":"Ol"}}]}\n\n',
  'data: {"choices":[{"index":0,"delta":{"content":"á "}}]}\n\n',
  'data: {"choices":[{"index":0,"delta":{"content":"mundo"}}]}\n\n',
  'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"total_tokens":5}}\n\n',
  'data: [DONE]\n\n'
];

test('streaming SSE entrega fragmentos progressivos em ordem e conclui uma vez', async () => {
  let captured;
  const events = [];
  const http = client(async (url, options) => {
    captured = { url, options };
    return sseResponse(CHUNKS);
  });
  const result = await http.chatStream(
    { messages: [{ role: 'user', content: 'Explique em uma frase.' }], temperature: 0 },
    { onEvent: event => events.push(event.type) }
  );

  assert.equal(captured.url, 'http://127.0.0.1:8081/v1/chat/completions');
  assert.equal(captured.options.headers.Authorization, 'Bearer ' + TOKEN);
  assert.equal(captured.options.headers.Accept, 'text/event-stream');
  assert.equal(captured.options.redirect, 'error');
  assert.equal(JSON.parse(captured.options.body).stream, true);
  assert.deepEqual(events, ['start', 'delta', 'delta', 'delta', 'finish', 'done']);
  assert.equal(result.content, 'Olá mundo');
  assert.equal(result.deltaCount, 3);
  assert.equal(result.finishReason, 'stop');
  assert.equal(result.usage.total_tokens, 5);
  assert.equal(result.completed, true);
});

test('streaming markers [DONE] ausente e marcado como incompleto', async () => {
  const http = client(async () => sseResponse(CHUNKS.slice(0, 3)));
  await assert.rejects(
    http.chatStream({ messages: [] }),
    error => error instanceof LocalServerError && error.code === 'STREAM_INCOMPLETE'
  );
});

test('streaming rejeita evento SSE malformado sem concluir', async () => {
  const http = client(async () => sseResponse(['data: {"choices":\n\n', 'data: [DONE]\n\n']));
  await assert.rejects(
    http.chatStream({ messages: [] }),
    error => error instanceof LocalServerError && error.code === 'PROTOCOL_ERROR'
  );
});

test('streaming cancelamento intermedirio gera CANCELLED e evento de erro', async () => {
  const controller = new AbortController();
  const errors = [];
  const http = client(async (_url, options) => sseResponse([CHUNKS[0]], { signal: options.signal, close: false }));
  await assert.rejects(
    http.chatStream(
      { messages: [] },
      {
        signal: controller.signal,
        onEvent: event => {
          if (event.type === 'delta') controller.abort();
          if (event.type === 'error') errors.push(event.code);
        }
      }
    ),
    error => error instanceof LocalServerError && error.code === 'CANCELLED'
  );
  assert.deepEqual(errors, ['CANCELLED']);
});

test('streaming timeout gera TIMEOUT sem evento de conclusao', async () => {
  const events = [];
  const http = client(async (_url, options) => sseResponse([], { signal: options.signal, close: false }));
  await assert.rejects(
    http.chatStream({ messages: [] }, { timeoutMs: 10, onEvent: event => events.push(event.type) }),
    error => error instanceof LocalServerError && error.code === 'TIMEOUT'
  );
  assert.equal(events.includes('done'), false);
  assert.ok(events.includes('error'));
});

test('streaming sanitiza token refletido em erro HTTP', async () => {
  const http = client(async () => new Response(
    JSON.stringify({ error: { message: 'chave invalida ' + TOKEN } }),
    { status: 401 }
  ));
  await assert.rejects(http.chatStream({ messages: [] }), error => {
    assert.equal(error.code, 'HTTP_ERROR');
    assert.equal(error.status, 401);
    assert.equal(error.message.includes(TOKEN), false);
    assert.equal(error.message.includes('[REDACTED]'), true);
    return true;
  });
});

test('streaming mantem allowlist e limites do cliente', async () => {
  const http = client(async () => { throw new Error('nao deveria ser chamado'); });
  await assert.rejects(http.request('/v1/chat/completions/stream', { method: 'POST', body: {} }),
    error => error.code === 'OPERATION_NOT_ALLOWED');

  const small = new LocalServerClient({
    baseUrl: 'http://127.0.0.1:8081',
    getToken: () => TOKEN,
    fetchImpl: async () => { throw new Error('nao deveria ser chamado'); },
    maxRequestBytes: 16
  });
  await assert.rejects(small.chatStream({ messages: [{ content: 'x'.repeat(100) }] }),
    error => error.code === 'REQUEST_TOO_LARGE');
});
