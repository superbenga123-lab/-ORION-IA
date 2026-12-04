'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createDom } = require('./helpers/p0-dom.cjs');

const APP_DIR = path.resolve(__dirname, '..', '..');
const coreSource = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'p0-core.js'), 'utf8');
const shellSource = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'p0-shell.js'), 'utf8');

const clone = (value) => JSON.parse(JSON.stringify(value));

async function flush(rounds = 12) {
  for (let index = 0; index < rounds; index += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function boot(overrides = {}) {
  const dom = createDom();
  const calls = [];
  const listeners = {};
  const status = {
    connected: true,
    mode: 'local',
    modelId: 'm1',
    context: 8192,
    mcpCount: 2,
    mcpConnected: true,
    version: '0.2.7',
    features: { chatStream: true, chatCancel: false }
  };
  const orion = {
    getStatus: async () => ({ ...status }),
    loadHistory: async () => [],
    saveHistory: async (history) => { calls.push(['saveHistory', clone(history)]); },
    getModels: async () => ({ models: [{ id: 'm1', name: 'Modelo 1' }] }),
    getAgents: async () => [{ id: 'geral', name: 'Geral' }],
    getSettings: async () => ({ effort: 'equilibrado', selectedAgentId: 'geral' }),
    saveSettings: async (settings) => { calls.push(['saveSettings', clone(settings)]); },
    onStatus: (callback) => { listeners.status = callback; },
    onModelsChanged: (callback) => { listeners.models = callback; },
    onChatDelta: (callback) => { listeners.delta = callback; },
    onToolActivity: (callback) => { listeners.activity = callback; },
    onToolApproval: (callback) => { listeners.approval = callback; },
    sendMessage: async (...args) => {
      calls.push(['sendMessage', ...args]);
      return { reply: 'resposta integral', toolActions: [] };
    },
    streamMessage: async (...args) => {
      calls.push(['streamMessage', ...args]);
      listeners.delta({ content: 'parcial ' });
      calls.push(['domAtDelta', dom.el('p0Messages').textContent]);
      return { reply: 'resposta final', toolActions: [{ ok: true, name: 'ferramenta' }] };
    },
    selectModel: async (id) => { calls.push(['selectModel', id]); return {}; },
    decideTool: async (...args) => { calls.push(['decideTool', ...args]); }
  };
  Object.assign(orion, overrides.orion || {});
  const context = vm.createContext({
    window: { orion },
    document: dom.document,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (callback) => callback()
  });
  vm.runInContext(coreSource, context);
  vm.runInContext(shellSource, context);
  return { dom, calls, listeners, orion, status };
}

test('inicializacao carrega historico, catalogo, status e prepara a conversa', async () => {
  const app = boot();
  await flush();
  assert.equal(app.dom.body.classList.contains('p0-active'), true);
  assert.equal(app.dom.el('p0StatusText').textContent, 'Servidor local conectado');
  assert.equal(app.dom.el('p0TargetLabel').textContent, 'Este dispositivo');
  assert.equal(app.dom.el('p0ModelChip').textContent, 'm1');
  assert.equal(app.dom.el('p0ContextChip').textContent, '8.192 tokens');
  assert.equal(app.dom.el('p0ToolsChip').textContent, '2 ferramentas');
  assert.equal(app.dom.el('p0Version').textContent, 'ORION IA · 0.2.7');
  assert.equal(app.dom.el('p0ModelSelect').value, 'm1');
  assert.equal(app.dom.el('p0AgentSelect').value, 'geral');
  assert.equal(app.dom.el('p0EffortSelect').value, 'equilibrado');
  assert.equal(app.dom.el('p0Welcome').hidden, false);
  assert.equal(app.dom.el('p0History').children.length, 1);
  assert.equal(app.dom.el('p0Cancel').disabled, true);
  assert.equal(app.dom.el('p0ActivityText').textContent.includes('Pronto'), true);
});

test('envio usa streaming real quando disponivel e persiste com releitura', async () => {
  const app = boot();
  await flush();
  app.dom.el('p0Input').value = 'Explique o estado do servidor';
  app.dom.el('p0Send').emit('click');
  await flush(20);

  const streamCalls = app.calls.filter((call) => call[0] === 'streamMessage');
  assert.equal(streamCalls.length, 1);
  assert.equal(app.calls.some((call) => call[0] === 'sendMessage'), false);
  assert.equal(streamCalls[0][2], 'geral');
  assert.equal(streamCalls[0][3], 'equilibrado');
  assert.equal(typeof streamCalls[0][4], 'string');
  assert.equal(streamCalls[0][1].at(-1).role, 'user');
  assert.equal(streamCalls[0][1].at(-1).content, 'Explique o estado do servidor');

  const streamed = app.calls.find((call) => call[0] === 'domAtDelta');
  assert.ok(streamed && streamed[1].includes('parcial'));
  assert.equal(app.dom.el('p0Messages').textContent.includes('resposta final'), true);
  assert.equal(app.dom.el('p0Welcome').hidden, true);

  const saves = app.calls.filter((call) => call[0] === 'saveHistory');
  assert.equal(saves.length, 2);
  assert.equal(saves[0][1][0].messages[0].content, 'Explique o estado do servidor');
  assert.equal(saves[1][1][0].messages[1].content, 'resposta final');
  assert.equal(saves[1][1][0].messages[1].toolActions.length, 1);
  assert.equal(app.dom.el('p0ActivityText').textContent.includes('streaming real'), true);
});

test('sem streaming a mensagem e enviada pelo contrato v1 e informada ao usuario', async () => {
  const app = boot({ orion: { getStatus: async () => ({ connected: true, mode: 'cloud', activeProvider: { name: 'NVIDIA', modelId: 'meta/x', ready: true }, features: { chatStream: true } }) } });
  await flush();
  app.dom.el('p0Input').value = 'ola nuvem';
  app.dom.el('p0Send').emit('click');
  await flush(20);
  assert.equal(app.calls.some((call) => call[0] === 'sendMessage'), true);
  assert.equal(app.calls.some((call) => call[0] === 'streamMessage'), false);
  assert.equal(app.dom.el('p0Messages').textContent.includes('resposta integral'), true);
  assert.equal(app.dom.el('p0ActivityText').textContent.includes('integralmente'), true);
});

test('falha no envio aparece na conversa e em aviso, sem resposta simulada', async () => {
  const app = boot({ orion: { streamMessage: async () => { throw new Error('servidor local caiu'); } } });
  await flush();
  app.dom.el('p0Input').value = 'teste de erro';
  app.dom.el('p0Send').emit('click');
  await flush(20);
  const text = app.dom.el('p0Messages').textContent;
  assert.equal(text.includes('Não foi possível concluir a solicitação.'), true);
  assert.equal(text.includes('servidor local caiu'), true);
  assert.equal(app.dom.el('p0Toast').textContent.includes('Falha ao enviar mensagem'), true);
  assert.equal(app.dom.el('p0ActivityText').textContent, 'Falha na solicitação.');
  assert.equal(app.dom.el('p0Send').disabled, false);
});

test('selecao de modelo usa o servico real e persiste a preferencia', async () => {
  const app = boot();
  await flush();
  app.dom.el('p0ModelSelect').value = 'm2';
  app.dom.el('p0ModelSelect').emit('change');
  await flush();
  assert.equal(app.calls.some((call) => call[0] === 'selectModel' && call[1] === 'm2'), true);
  const saved = app.calls.find((call) => call[0] === 'saveSettings' && call[1].selectedModelId === 'm2');
  assert.ok(saved);
  assert.equal(saved[1].effort, 'equilibrado');
});

test('atividade de ferramentas, aprovacao e estado de conexao sao refletidos', async () => {
  const app = boot();
  await flush();
  app.listeners.activity({ tool: 'filesystem_list_directory', state: 'running' });
  assert.equal(app.dom.el('p0ToolList').textContent.includes('filesystem_list_directory'), true);
  assert.equal(app.dom.el('p0ActivityText').textContent.includes('Consultando ferramenta'), true);

  app.listeners.approval({ id: 'uuid-1', tool: 'filesystem_read_file', args: { path: 'D:\\Projetos\\a.txt' } });
  assert.equal(app.dom.el('p0ApprovalModal').hidden, false);
  assert.equal(app.dom.el('p0ApprovalTool').textContent, 'filesystem_read_file');
  app.dom.el('p0ApprovalAllow').emit('click');
  await flush();
  assert.equal(app.calls.some((call) => call[0] === 'decideTool' && call[1] === 'uuid-1' && call[2] === true), true);
  assert.equal(app.dom.el('p0ApprovalModal').hidden, true);

  app.listeners.status({ connected: false, error: 'servidor parado' });
  assert.equal(app.dom.el('p0StatusText').textContent, 'Servidor indisponível');
  assert.equal(app.dom.el('p0StatusDot').classList.contains('offline'), true);
  assert.equal(app.dom.el('p0Toast').textContent.includes('servidor parado'), true);
});

test('sugestoes da tela vazia apenas preenchem o campo', async () => {
  const app = boot();
  await flush();
  const suggestion = { dataset: { p0Prompt: 'Quais ferramentas estao disponiveis?' }, parentNode: null, closest(selector) { return selector === '[data-p0-prompt]' ? this : null; } };
  app.dom.el('p0Welcome').emit('click', { target: suggestion });
  assert.equal(app.dom.el('p0Input').value, 'Quais ferramentas estao disponiveis?');
  assert.equal(app.calls.some((call) => call[0] === 'streamMessage'), false);
});
