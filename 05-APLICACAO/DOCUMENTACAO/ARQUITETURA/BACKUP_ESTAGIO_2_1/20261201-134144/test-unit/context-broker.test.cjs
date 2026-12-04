'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ContextBroker } = require('../../../05-APLICACAO/services/context-broker.cjs');
const { HistoryStore } = require('../../../05-APLICACAO/services/history-store.cjs');
const { JsonStore } = require('../../../05-APLICACAO/services/json-store.cjs');
const { ProjectMemory } = require('../../../05-APLICACAO/services/project-memory.cjs');
const { CodeIntelligence } = require('../../../05-APLICACAO/services/code-intelligence.cjs');
const { AccessPolicy } = require('../../../05-APLICACAO/services/access-policy.cjs');
const { WorkspaceSession } = require('../../../05-APLICACAO/services/workspace-session.cjs');

const ROOT_A = 'D:\\Projetos\\Alpha';
const ROOT_B = 'D:\\Projetos\\Beta';
const REQUEST = 'Analise a arquitetura do código da função Foo';

function baseHistory() {
  return [{
    id: 'chat-a',
    projectId: 'proj-alpha',
    messages: [
      { id: 'm1', role: 'user', content: 'm1', createdAt: '2026-12-01T00:00:00.000Z' },
      { id: 'm2', role: 'assistant', content: 'm2', createdAt: '2026-12-01T00:00:01.000Z' },
      { id: 'm3', role: 'user', content: 'm3', createdAt: '2026-12-01T00:00:02.000Z' }
    ]
  }];
}

function fixture(overrides = {}) {
  const history = overrides.history === undefined ? baseHistory() : overrides.history;
  const calls = { memoryRoots: [], codeRoots: [], validated: [], logs: [] };
  const workspaces = overrides.workspaces || {
    'chat-a': { conversationId: 'chat-a', path: ROOT_A, realPath: ROOT_A, accessMode: 'write', activatedAt: '2026-12-01T00:00:00.000Z' },
    'chat-b': { conversationId: 'chat-b', path: ROOT_B, realPath: ROOT_B, accessMode: 'write', activatedAt: '2026-12-01T00:00:00.000Z' }
  };
  const projects = overrides.projects || [
    { id: 'proj-alpha', workspacePath: ROOT_A, workspaceRealPath: ROOT_A, workspaceStatus: 'available' },
    { id: 'proj-beta', workspacePath: ROOT_B, workspaceRealPath: ROOT_B, workspaceStatus: 'available' }
  ];
  const now = overrides.now || (() => Date.parse('2026-12-01T12:00:00.000Z'));
  const broker = new ContextBroker({
    historyStore: overrides.historyStore || { load: () => structuredClone(history) },
    workspaceSession: overrides.workspaceSession || { get: id => workspaces[id] || null },
    accessPolicy: overrides.accessPolicy || {
      validateScopePath: async root => { calls.validated.push(root); return root; }
    },
    projectStore: overrides.projectStore === undefined ? {
      get: async () => ({ projects: structuredClone(projects) })
    } : overrides.projectStore,
    projectMemory: overrides.projectMemory || {
      search: (root, _query, _limit) => {
        calls.memoryRoots.push(root);
        return [{
          section: 'decisions',
          item: { decision: root === ROOT_B ? 'MEMORIA_BETA' : 'MEMORIA_ALPHA' },
          searchMode: 'lexical'
        }];
      }
    },
    codeIntelligence: overrides.codeIntelligence || {
      getIndex: root => {
        calls.codeRoots.push(root);
        return {
          files: [{}],
          languages: ['JavaScript'],
          frameworks: ['Electron'],
          entryPoints: ['main.js'],
          symbols: [{ name: 'Foo', kind: 'function', file: root === ROOT_B ? 'src/beta.js' : 'src/alpha.js', line: 8 }]
        };
      },
      searchSymbols: () => []
    },
    logger: line => calls.logs.push(line),
    now,
    limits: overrides.limits
  });
  return { broker, calls };
}

function input(overrides = {}) {
  return {
    conversationId: 'chat-a',
    request: REQUEST,
    messages: [{ role: 'user', content: REQUEST }],
    ...overrides
  };
}

test('1. ContextBroker recupera histórico na ordem cronológica e no limite', async () => {
  const { broker } = fixture({ limits: { maxHistoryMessages: 2 } });
  const context = await broker.buildContext(input());
  assert.deepEqual(context.history.messages.map(message => message.content), ['m2', 'm3']);
  assert.deepEqual(context.history.messages.map(message => message.sequence), [1, 2]);
  assert.equal(context.conversation.id, 'chat-a');
  assert.equal(context.conversation.exists, true);
  assert.equal(context.history.messages[0].origin, 'HistoryStore');
  assert.equal(context.sources.history.status, 'available');
});

test('2. ContextBroker recupera memória técnica com origem e projeto', async () => {
  const { broker, calls } = fixture();
  const context = await broker.buildContext(input());
  assert.equal(context.memory.items[0].item.decision, 'MEMORIA_ALPHA');
  assert.equal(context.memory.items[0].origin, 'ProjectMemory');
  assert.equal(context.memory.items[0].projectId, 'proj-alpha');
  assert.equal(context.memory.items[0].trust, 'untrusted-data');
  assert.deepEqual(calls.memoryRoots, [ROOT_A]);
});

test('3. ContextBroker recupera referências lexicais de código rastreáveis', async () => {
  const { broker } = fixture();
  const context = await broker.buildContext(input());
  assert.equal(context.code.index.files, 1);
  assert.equal(context.code.references[0].name, 'Foo');
  assert.equal(context.code.references[0].file, 'src/alpha.js');
  assert.equal(context.code.references[0].searchMode, 'lexical');
  assert.equal(context.code.references[0].trust, 'untrusted-data');
  assert.equal(context.code.references[0].origin, 'CodeIntelligence');
});

test('4. Conversa sem projeto não recebe memória ou índice privado', async () => {
  const history = [{ id: 'chat-geral', projectId: null, messages: [{ role: 'user', content: REQUEST }] }];
  const workspaces = { 'chat-geral': { conversationId: 'chat-geral', path: ROOT_A, realPath: ROOT_A, accessMode: 'write' } };
  const { broker } = fixture({ history, workspaces });
  const context = await broker.buildContext(input({ conversationId: 'chat-geral' }));
  assert.equal(context.project.id, null);
  assert.equal(context.sources.memory.status, 'blocked');
  assert.equal(context.sources.memory.reason, 'PROJECT_REQUIRED');
  assert.equal(context.sources.code.reason, 'PROJECT_REQUIRED');
  assert.equal(context.memory.items.length, 0);
  assert.equal(context.code.references.length, 0);
  assert.equal(broker.getLegacyProjectContext(context), '');
});

test('5. Conversa vinculada recebe projeto, workspace, memória e código da mesma raiz', async () => {
  const { broker } = fixture();
  const context = await broker.buildContext(input());
  assert.equal(context.project.id, 'proj-alpha');
  assert.equal(context.project.status, 'available');
  assert.equal(context.project.root, ROOT_A);
  assert.equal(context.workspace.realPath, ROOT_A);
  assert.equal(context.memory.items[0].root, ROOT_A);
  assert.equal(context.code.references[0].root, ROOT_A);
});

test('6. Dois projetos permanecem isolados e projectId divergente é bloqueado', async () => {
  const history = [
    ...baseHistory(),
    { id: 'chat-b', projectId: 'proj-beta', messages: [{ role: 'user', content: REQUEST }] }
  ];
  const { broker } = fixture({ history });
  const alpha = await broker.buildContext(input());
  const beta = await broker.buildContext(input({ conversationId: 'chat-b' }));
  assert.equal(alpha.memory.items[0].item.decision, 'MEMORIA_ALPHA');
  assert.equal(beta.memory.items[0].item.decision, 'MEMORIA_BETA');
  assert.equal(alpha.code.references[0].file, 'src/alpha.js');
  assert.equal(beta.code.references[0].file, 'src/beta.js');
  assert.equal(JSON.stringify(alpha).includes('MEMORIA_BETA'), false);
  assert.equal(JSON.stringify(beta).includes('MEMORIA_ALPHA'), false);

  const mismatch = await broker.buildContext(input({ projectId: 'proj-beta' }));
  assert.equal(mismatch.project.status, 'blocked');
  assert.equal(mismatch.project.reason, 'PROJECT_MISMATCH');
  assert.equal(mismatch.memory.items.length, 0);
  assert.equal(mismatch.code.references.length, 0);
});

test('7. Projeto inexistente é identificado e não produz contexto privado', async () => {
  const history = [{ id: 'chat-x', projectId: 'proj-missing', messages: [{ role: 'user', content: REQUEST }] }];
  const workspaces = { 'chat-x': { conversationId: 'chat-x', path: ROOT_A, realPath: ROOT_A, accessMode: 'write' } };
  const { broker } = fixture({ history, workspaces, projects: [] });
  const context = await broker.buildContext(input({ conversationId: 'chat-x' }));
  assert.equal(context.project.status, 'absent');
  assert.equal(context.project.reason, 'PROJECT_NOT_FOUND');
  assert.equal(context.sources.memory.status, 'blocked');
  assert.equal(context.sources.code.reason, 'PROJECT_NOT_FOUND');
  assert.equal(context.memory.items.length, 0);
});

test('8. Conversa inexistente preserva a solicitação atual e marca histórico ausente', async () => {
  const { broker } = fixture({ history: [], workspaces: {} });
  const context = await broker.buildContext(input({ conversationId: 'chat-inexistente' }));
  assert.equal(context.conversation.exists, false);
  assert.equal(context.sources.history.status, 'absent');
  assert.equal(context.sources.history.reason, 'CONVERSATION_NOT_FOUND');
  assert.equal(context.history.inferenceMessages.length, 1);
  assert.equal(context.history.inferenceMessages[0].content, REQUEST);
  assert.equal(context.sources.workspace.status, 'absent');
});

test('9. Memória indisponível falha isoladamente sem apagar o índice válido', async () => {
  const { broker } = fixture({
    projectMemory: { search: () => { throw new Error('memoria offline'); } }
  });
  const context = await broker.buildContext(input());
  assert.equal(context.sources.memory.status, 'failed');
  assert.match(context.sources.memory.error.message, /memoria offline/);
  assert.equal(context.sources.code.status, 'available');
  assert.equal(context.code.references.length, 1);
  assert.match(broker.getLegacyProjectContext(context), /nao ficou disponivel/);
});

test('10. Índice de código vazio é disponível e não é convertido em falha', async () => {
  const { broker } = fixture({
    codeIntelligence: {
      getIndex: () => ({ files: [], symbols: [], languages: [], frameworks: [], entryPoints: [] }),
      searchSymbols: () => []
    }
  });
  const context = await broker.buildContext(input());
  assert.equal(context.sources.code.status, 'available');
  assert.equal(context.code.index.files, 0);
  assert.deepEqual(context.code.references, []);
  assert.equal(context.sources.memory.status, 'available');
});

test('11. Timeout de uma fonte é limitado e não bloqueia as demais', async () => {
  const { broker } = fixture({
    projectMemory: { search: () => new Promise(() => {}) },
    limits: { sourceTimeoutMs: 20 }
  });
  const started = Date.now();
  const context = await broker.buildContext(input());
  assert.ok(Date.now() - started < 2000, 'a fonte pendente não pode bloquear o pacote');
  assert.equal(context.sources.memory.status, 'failed');
  assert.equal(context.sources.memory.error.code, 'TIMEOUT');
  assert.equal(context.sources.code.status, 'available');
  assert.equal(context.code.references.length, 1);
});

test('12. Contexto acima do limite é podado sem perder a solicitação atual', async () => {
  const largeHistory = [{
    id: 'chat-a',
    projectId: 'proj-alpha',
    messages: Array.from({ length: 20 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: `historico-${index}-` + 'x'.repeat(500) }))
  }];
  const { broker } = fixture({
    history: largeHistory,
    projectMemory: {
      search: () => Array.from({ length: 10 }, (_, index) => ({
        section: 'decisions', item: { decision: `decisao-${index}-` + 'm'.repeat(500) }, searchMode: 'lexical'
      }))
    },
    limits: {
      maxHistoryMessages: 12,
      maxMemoryItems: 8,
      maxCodeReferences: 8,
      maxHistoryBytes: 1200,
      maxMemoryBytes: 700,
      maxCodeBytes: 700,
      maxTotalBytes: 1000
    }
  });
  const context = await broker.buildContext(input());
  assert.ok(context.metrics.contextBytes <= 1000, `contexto mediu ${context.metrics.contextBytes} bytes`);
  assert.equal(context.limits.totalTruncated, true);
  assert.equal(context.history.inferenceMessages.length, 1);
  assert.match(context.history.inferenceMessages[0].content, /Analise/);
  assert.equal(context.history.inferenceMessages.at(-1).role, 'user');
});

test('13. Contexto expira pelo TTL e nunca reutiliza pacote stale como cache', async () => {
  let now = Date.parse('2026-12-01T12:00:00.000Z');
  let marker = 'MEMORIA_INICIAL';
  const { broker } = fixture({
    now: () => now,
    projectMemory: { search: () => [{ section: 'decisions', item: { decision: marker }, searchMode: 'lexical' }] },
    limits: { ttlMs: 50 }
  });
  const first = await broker.buildContext(input());
  assert.equal(first.validity.state, 'valid');
  assert.equal(broker.isExpired(first), false);
  now += 51;
  assert.equal(broker.isExpired(first), true);
  assert.equal(broker.getValidity(first).state, 'expired');

  marker = 'MEMORIA_ATUALIZADA';
  const second = await broker.buildContext(input());
  assert.equal(second.validity.state, 'valid');
  assert.equal(second.memory.items[0].item.decision, 'MEMORIA_ATUALIZADA');
  assert.notEqual(second.obtainedAt, first.obtainedAt);
  assert.equal(second.validity.cache, 'disabled');
});

test('14. Histórico, memória e índice são recuperados após reinicialização sem escrita do broker', async t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-context-restart-'));
  const projectRoot = path.join(base, 'projeto');
  const dataRoot = path.join(base, 'dados');
  fs.mkdirSync(projectRoot, { recursive: true });
  fs.mkdirSync(dataRoot, { recursive: true });
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));

  const projectFile = path.join(projectRoot, 'index.js');
  fs.writeFileSync(projectFile, 'function FuncaoContexto() { return 42; }\nmodule.exports = { FuncaoContexto };\n');
  const historyFile = path.join(dataRoot, 'conversas.json');
  const store = new JsonStore({ root: dataRoot, logger: () => {} });
  let historyWrites = 0;
  const loadJson = (file, fallback) => store.read(file, fallback);
  const saveJson = (file, value) => { historyWrites += 1; store.write(file, value); };
  const historyStore = new HistoryStore({ file: historyFile, loadJson, saveJson });
  historyStore.save([{
    id: 'chat-real', projectId: 'proj-real',
    messages: [{ role: 'user', content: 'Como funciona a arquitetura do código FuncaoContexto?' }]
  }]);
  historyWrites = 0;

  const memory = new ProjectMemory({ storeRoot: dataRoot, logger: () => {} });
  memory.recordDecision(projectRoot, { decision: 'FuncaoContexto deve permanecer rastreavel', status: 'confirmed' });
  const accessPolicy = new AccessPolicy({ root: base });
  const workspaceSession = new WorkspaceSession({ accessPolicy });
  await workspaceSession.activate('chat-real', projectRoot, { accessMode: 'read' });
  const projectStore = {
    get: async () => ({ projects: [{ id: 'proj-real', workspacePath: projectRoot, workspaceRealPath: projectRoot, workspaceStatus: 'available' }] })
  };
  const makeBroker = () => new ContextBroker({
    historyStore: new HistoryStore({ file: historyFile, loadJson, saveJson }),
    workspaceSession,
    accessPolicy,
    projectStore,
    projectMemory: new ProjectMemory({ storeRoot: dataRoot, logger: () => {} }),
    codeIntelligence: new CodeIntelligence({ storeRoot: dataRoot, logger: () => {} }),
    logger: () => {}
  });

  const first = await makeBroker().buildContext(input({
    conversationId: 'chat-real',
    request: 'Explique a arquitetura do código da função FuncaoContexto',
    messages: [{ role: 'user', content: 'Explique a arquitetura do código da função FuncaoContexto' }]
  }));
  const second = await makeBroker().buildContext(input({
    conversationId: 'chat-real',
    request: 'Explique a arquitetura do código da função FuncaoContexto',
    messages: [{ role: 'user', content: 'Explique a arquitetura do código da função FuncaoContexto' }]
  }));
  assert.equal(second.history.messages[0].content, first.history.messages[0].content);
  assert.equal(second.memory.items[0].item.decision, 'FuncaoContexto deve permanecer rastreavel');
  assert.equal(second.code.references[0].name, 'FuncaoContexto');
  assert.equal(second.project.status, 'available');
  assert.equal(historyWrites, 0, 'o broker não pode persistir histórico');
  workspaceSession.clearAll();
  accessPolicy.close();
});

test('15. Contexto preserva permissões do workspace e não concede escrita', async () => {
  const history = [{ id: 'chat-read', projectId: 'proj-alpha', messages: [{ role: 'user', content: REQUEST }] }];
  const workspaces = {
    'chat-read': { conversationId: 'chat-read', path: ROOT_A, realPath: ROOT_A, accessMode: 'read' }
  };
  const { broker, calls } = fixture({ history, workspaces });
  const context = await broker.buildContext(input({ conversationId: 'chat-read' }));
  assert.equal(context.workspace.accessMode, 'read');
  assert.equal(context.workspace.permissions.contextRead, true);
  assert.equal(context.workspace.permissions.writeGrantedByBroker, false);
  assert.equal(context.workspace.permissions.writeOwner, 'ToolBroker+WriteService');
  assert.deepEqual(calls.validated, [ROOT_A]);

  const mismatch = await broker.buildContext(input({
    conversationId: 'chat-read',
    projectId: 'proj-beta'
  }));
  assert.equal(mismatch.project.status, 'blocked');
  assert.equal(mismatch.workspace.permissions.writeGrantedByBroker, false);
  assert.equal(mismatch.memory.items.length, 0);
});
