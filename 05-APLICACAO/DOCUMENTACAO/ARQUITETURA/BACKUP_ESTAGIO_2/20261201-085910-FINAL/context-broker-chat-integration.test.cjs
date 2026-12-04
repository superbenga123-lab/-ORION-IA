'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ChatService } = require('../../../05-APLICACAO/services/chat-service.cjs');
const { ContextBroker } = require('../../../05-APLICACAO/services/context-broker.cjs');

const ROOT_A = 'D:\\Projetos\\Alpha';
const ROOT_B = 'D:\\Projetos\\Beta';
const REQUEST = 'Analise a arquitetura do código da função Foo';

function makeBroker(overrides = {}) {
  const history = overrides.history || [
    { id: 'chat-a', projectId: 'proj-alpha', messages: [{ role: 'user', content: REQUEST }] },
    { id: 'chat-b', projectId: 'proj-beta', messages: [{ role: 'user', content: REQUEST }] }
  ];
  const workspaces = overrides.workspaces || {
    'chat-a': { conversationId: 'chat-a', path: ROOT_A, realPath: ROOT_A, accessMode: 'read' },
    'chat-b': { conversationId: 'chat-b', path: ROOT_B, realPath: ROOT_B, accessMode: 'read' }
  };
  return new ContextBroker({
    historyStore: { load: () => structuredClone(history) },
    workspaceSession: { get: id => workspaces[id] || null },
    accessPolicy: { validateScopePath: async root => root },
    projectStore: {
      get: async () => ({
        projects: [
          { id: 'proj-alpha', workspacePath: ROOT_A, workspaceRealPath: ROOT_A, workspaceStatus: 'available' },
          { id: 'proj-beta', workspacePath: ROOT_B, workspaceRealPath: ROOT_B, workspaceStatus: 'available' }
        ]
      })
    },
    projectMemory: {
      search: root => [{
        section: 'decisions',
        item: { decision: root === ROOT_A ? 'MEMORIA_ALPHA' : 'MEMORIA_BETA' },
        searchMode: 'lexical'
      }]
    },
    codeIntelligence: {
      getIndex: root => ({
        files: [{}], languages: ['JavaScript'], frameworks: ['Electron'], entryPoints: ['main.js'],
        symbols: [{ name: 'Foo', kind: 'function', file: root === ROOT_A ? 'src/alpha.js' : 'src/beta.js', line: 8 }]
      }),
      searchSymbols: (root, term) => term === 'foo'
        ? [{ name: 'Foo', kind: 'function', file: root === ROOT_A ? 'src/alpha.js' : 'src/beta.js', line: 8 }]
        : []
    },
    logger: () => {}
  });
}

function makeChatService(captured, contextBroker = null, options = {}) {
  const workspaceSession = options.workspaceSession || {
    activateFromText: async () => ({ status: 'unchanged' }),
    get: conversationId => {
      if (conversationId === 'chat-a') return { conversationId, path: ROOT_A, realPath: ROOT_A, accessMode: 'read' };
      if (conversationId === 'chat-b') return { conversationId, path: ROOT_B, realPath: ROOT_B, accessMode: 'read' };
      return null;
    }
  };
  const codeIntelligence = options.codeIntelligence || {
    getIndex: root => ({
      files: [{}], languages: ['JavaScript'], frameworks: ['Electron'], entryPoints: ['main.js'],
      symbols: [{ name: 'Foo', kind: 'function', file: root === ROOT_A ? 'src/alpha.js' : 'src/beta.js', line: 8 }]
    }),
    searchSymbols: (root, term) => term === 'foo'
      ? [{ name: 'Foo', kind: 'function', file: root === ROOT_A ? 'src/alpha.js' : 'src/beta.js', line: 8 }]
      : []
  };
  const projectMemory = options.projectMemory || {
    search: root => [{
      section: 'decisions', item: { decision: root === ROOT_A ? 'MEMORIA_ALPHA' : 'MEMORIA_BETA' }, searchMode: 'lexical'
    }]
  };
  return new ChatService({
    root: 'D:\\ORION IA',
    supervisor: {
      listModels: async () => ({ data: [{ id: 'local-model' }] }),
      chat: async payload => {
        captured.payloads.push(structuredClone(payload));
        return { choices: [{ message: { content: 'resposta' } }] };
      },
      chatStream: async (payload, streamOptions) => {
        captured.payloads.push(structuredClone(payload));
        captured.streamSignal = streamOptions.signal;
        streamOptions.onEvent({ type: 'delta', content: 'resposta ' });
        streamOptions.onEvent({ type: 'delta', content: 'streaming' });
        return { content: 'resposta streaming', finishReason: 'stop', usage: { total_tokens: 7 } };
      }
    },
    mcpGateway: { listTools: async () => [], execute: async () => '' },
    agentRegistry: { get: () => ({ name: 'Geral', description: '', instructions: '' }) },
    ensureServer: async () => {},
    emitActivity: () => {},
    workspaceSession,
    codeIntelligence,
    projectMemory,
    ...(contextBroker ? { contextBroker } : {})
  });
}

test('16. Prompt produzido pelo ChatService é equivalente antes e depois do ContextBroker', async () => {
  const before = { payloads: [] };
  const after = { payloads: [] };
  const legacy = makeChatService(before);
  const brokered = makeChatService(after, makeBroker());
  await legacy.run([{ role: 'user', content: REQUEST }], 'geral', 'leve', 'chat-a');
  await brokered.run([{ role: 'user', content: REQUEST }], 'geral', 'leve', 'chat-a');
  assert.equal(after.payloads.length, 1);
  assert.deepEqual(after.payloads[0], before.payloads[0]);
  const legacyProject = after.payloads[0].messages[0].content.match(/Contexto auxiliar do projeto[^\n]+/);
  assert.ok(legacyProject, 'o contexto lexical deve continuar no prompt');
  assert.match(after.payloads[0].messages[0].content, /MEMORIA_ALPHA/);
  assert.match(after.payloads[0].messages[0].content, /src\/alpha\.js/);
});

test('17. ChatService recebe contexto estruturado e preserva streaming e sinal de cancelamento', async () => {
  const captured = { payloads: [], streamSignal: null };
  const broker = makeBroker();
  const service = makeChatService(captured, broker);
  const controller = new AbortController();
  const deltas = [];
  let receivedContext = null;
  const result = await service.run(
    [{ role: 'user', content: REQUEST }],
    'geral',
    'leve',
    'chat-a',
    {
      onDelta: content => deltas.push(content),
      signal: controller.signal,
      onContext: context => { receivedContext = context; }
    }
  );
  assert.equal(result.reply, 'resposta streaming');
  assert.deepEqual(deltas, ['resposta ', 'streaming']);
  assert.equal(captured.streamSignal, controller.signal);
  assert.equal(captured.payloads[0].stream, true);
  assert.ok(receivedContext);
  assert.equal(receivedContext.conversation.id, 'chat-a');
  assert.equal(receivedContext.project.id, 'proj-alpha');
  assert.equal(receivedContext.sources.history.status, 'available');
  assert.equal(receivedContext.sources.memory.status, 'available');
  assert.equal(receivedContext.sources.code.status, 'available');
  assert.equal(receivedContext.memory.items[0].trust, 'untrusted-data');
  assert.equal(receivedContext.validity.cache, 'disabled');
  assert.equal(receivedContext.history.inferenceMessages[0].content, REQUEST);
});

test('18. Projeto sem workspace ativo não introduz contexto nem erro novo no prompt', async () => {
  const history = [{ id: 'chat-sem-workspace', projectId: 'proj-alpha', messages: [{ role: 'user', content: REQUEST }] }];
  const broker = makeBroker({ history, workspaces: {} });
  const workspaceSession = {
    activateFromText: async () => ({ status: 'none' }),
    get: () => null
  };
  const before = { payloads: [] };
  const after = { payloads: [] };
  const legacy = makeChatService(before, null, { workspaceSession });
  const brokered = makeChatService(after, broker, { workspaceSession });
  await legacy.run([{ role: 'user', content: REQUEST }], 'geral', 'leve', 'chat-sem-workspace');
  await brokered.run([{ role: 'user', content: REQUEST }], 'geral', 'leve', 'chat-sem-workspace');
  assert.deepEqual(after.payloads[0], before.payloads[0]);
  assert.doesNotMatch(after.payloads[0].messages[0].content, /Contexto auxiliar do projeto/);
  assert.doesNotMatch(after.payloads[0].messages[0].content, /indexacao local nao ficou disponivel/);
});

test('19. Prompts de duas conversas não compartilham memória ou referências entre projetos', async () => {
  const captured = { payloads: [] };
  const service = makeChatService(captured, makeBroker());
  await service.run([{ role: 'user', content: REQUEST }], 'geral', 'leve', 'chat-a');
  await service.run([{ role: 'user', content: REQUEST }], 'geral', 'leve', 'chat-b');
  const promptA = captured.payloads[0].messages[0].content;
  const promptB = captured.payloads[1].messages[0].content;
  assert.match(promptA, /MEMORIA_ALPHA/);
  assert.match(promptA, /src\/alpha\.js/);
  assert.doesNotMatch(promptA, /MEMORIA_BETA|src\/beta\.js/);
  assert.match(promptB, /MEMORIA_BETA/);
  assert.match(promptB, /src\/beta\.js/);
  assert.doesNotMatch(promptB, /MEMORIA_ALPHA|src\/alpha\.js/);
});
