'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ChatService } = require('../../../05-APLICACAO/services/chat-service.cjs');

const APP_DIR = path.resolve(__dirname, '..', '..');

function makeService({ supervisor = {}, cloudProvider = null, tools = [] } = {}) {
  const calls = { chat: 0, stream: 0, cloud: 0, payload: null };
  const baseSupervisor = {
    listModels: async () => ({ data: [{ id: 'local-model' }] }),
    chat: async () => {
      calls.chat += 1;
      return { choices: [{ message: { role: 'assistant', content: 'resposta integral' } }], usage: { total_tokens: 5 } };
    },
    chatStream: async (payload, options) => {
      calls.stream += 1;
      calls.payload = payload;
      options.onEvent({ type: 'start', model: 'local-model' });
      options.onEvent({ type: 'delta', content: 'resposta ' });
      options.onEvent({ type: 'delta', content: 'em streaming' });
      return { content: 'resposta em streaming', finishReason: 'stop', usage: { total_tokens: 7 } };
    }
  };
  const service = new ChatService({
    root: path.resolve(APP_DIR, '..'),
    supervisor: { ...baseSupervisor, ...supervisor },
    mcpGateway: { listTools: async () => tools, execute: async () => '' },
    agentRegistry: { get: () => ({ name: 'Geral', description: '', instructions: '' }) },
    ensureServer: async () => ({}),
    emitActivity: () => {},
    ...(cloudProvider ? { cloudProvider } : {})
  });
  return { service, calls };
}

test('v2 emite deltas reais do servidor local e preserva a resposta integral', async () => {
  const deltas = [];
  const { service, calls } = makeService();
  const result = await service.run(
    [{ role: 'user', content: 'olá' }], 'geral', 'leve', 'chat-1',
    { onDelta: (content) => deltas.push(content) }
  );
  assert.deepEqual(deltas, ['resposta ', 'em streaming']);
  assert.equal(result.reply, 'resposta em streaming');
  assert.deepEqual(result.usage, { total_tokens: 7 });
  assert.equal(calls.stream, 1);
  assert.equal(calls.chat, 0);
  assert.equal(calls.payload.stream, true);
  assert.equal(calls.payload.model, 'local-model');
});

test('sem opcao v2 o comportamento continua identico ao IPC v1', async () => {
  const { service, calls } = makeService();
  const result = await service.run([{ role: 'user', content: 'olá' }], 'geral', 'leve', 'chat-1');
  assert.equal(result.reply, 'resposta integral');
  assert.equal(calls.stream, 0);
  assert.equal(calls.chat, 1);
});

test('nuvem nunca usa streaming local mesmo com onDelta', async () => {
  let cloudCalls = 0;
  const cloudProvider = {
    getActiveRuntime: () => ({ providerId: 'nvidia' }),
    chat: async () => { cloudCalls += 1; return { choices: [{ message: { role: 'assistant', content: 'nuvem' } }] }; }
  };
  const deltas = [];
  const { service, calls } = makeService({ cloudProvider });
  const result = await service.run(
    [{ role: 'user', content: 'olá' }], 'geral', 'leve', 'chat-1',
    { onDelta: (content) => deltas.push(content) }
  );
  assert.equal(result.reply, 'nuvem');
  assert.equal(cloudCalls, 1);
  assert.equal(calls.stream, 0);
  assert.deepEqual(deltas, []);
});

test('rodada com ferramentas também usa streaming local quando disponível', async () => {
  const tools = [{ tool: 'filesystem_list_directory', definition: { type: 'function', function: { name: 'filesystem_list_directory', parameters: {} } } }];
  const deltas = [];
  const { service, calls } = makeService({ tools });
  const result = await service.run(
    [{ role: 'user', content: 'olá' }], 'geral', 'leve', 'chat-1',
    { onDelta: (content) => deltas.push(content) }
  );
  assert.equal(calls.stream, 1);
  assert.equal(calls.chat, 0);
  assert.equal(result.reply, 'resposta em streaming');
  assert.deepEqual(deltas, ['resposta ', 'em streaming']);
});

test('sinal de cancelamento é encaminhado ao streaming local', async () => {
  const controller = new AbortController();
  let receivedSignal = null;
  const { service } = makeService({
    supervisor: {
      chatStream: async (payload, options) => {
        receivedSignal = options.signal;
        return { content: 'resposta', finishReason: 'stop' };
      }
    }
  });
  await service.run(
    [{ role: 'user', content: 'olá' }], 'geral', 'leve', 'chat-1',
    { onDelta: () => {}, signal: controller.signal }
  );
  assert.equal(receivedSignal, controller.signal);
  assert.equal(receivedSignal.aborted, false);
  controller.abort();
  assert.equal(receivedSignal.aborted, true);
});

test('_callback de delta com falha nao interrompe a resposta', async () => {
  const { service } = makeService();
  const result = await service.run(
    [{ role: 'user', content: 'olá' }], 'geral', 'leve', 'chat-1',
    { onDelta: () => { throw new Error('renderizador indisponível'); } }
  );
  assert.equal(result.reply, 'resposta em streaming');
});

test('falha do streaming e propagada, sem resposta simulada', async () => {
  const { service } = makeService({
    supervisor: {
      chatStream: async () => { throw new Error('servidor local indisponível'); }
    }
  });
  await assert.rejects(
    service.run([{ role: 'user', content: 'olá' }], 'geral', 'leve', 'chat-1', { onDelta: () => {} }),
    /servidor local indisponível/
  );
});

test('contrato v3 do preload e do processo principal permanece protegido', () => {
  const preload = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
  const main = fs.readFileSync(path.join(APP_DIR, 'main.js'), 'utf8');
  assert.equal(preload.includes("streamMessage: (messages, agent, effort, conversationId, requestId) =>"), true);
  assert.equal(preload.includes("ipcRenderer.invoke('orion:chat-stream', messages, agent, effort, conversationId, requestId)"), true);
  assert.equal(preload.includes("cancelChat: (requestId) => ipcRenderer.invoke('orion:chat-cancel', requestId)"), true);
  assert.equal(preload.includes("onChatDelta: (callback) => ipcRenderer.on('orion:chat-delta'"), true);
  const handler = main.match(/ipcMain\.handle\('orion:chat-stream',[\s\S]*?\n\}\);/);
  assert.ok(handler, 'handler orion:chat-stream ausente');
  assert.equal(handler[0].includes('assertTrustedToolManagerIpc(event)'), true);
  assert.equal(handler[0].includes("sender.send('orion:chat-delta'"), true);
  assert.equal(handler[0].includes('signal: controller.signal'), true);
  assert.equal(handler[0].includes('activeChatControllers.set(requestId, controller)'), true);
  assert.equal(handler[0].includes('activeChatRequests += 1'), true);
  assert.equal(handler[0].includes('activeChatRequests -= 1'), true);
  assert.equal(main.includes("ipcMain.handle('orion:chat-cancel'"), true);
  assert.equal(preload.includes('ipcRenderer.invoke'), true);
});
