'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const shell = fs.readFileSync(path.resolve(__dirname, '..', '..', 'src', 'renderer', 'pro-shell.js'), 'utf8');

function extractFunction(name) {
  const asyncStart = shell.indexOf('async function ' + name + '(');
  const start = asyncStart >= 0 ? asyncStart : shell.indexOf('function ' + name + '(');
  assert.ok(start >= 0, 'função não encontrada: ' + name);
  let depth = 0;
  let opened = false;
  for (let index = start; index < shell.length; index += 1) {
    if (shell[index] === '{') { depth += 1; opened = true; }
    else if (shell[index] === '}') {
      depth -= 1;
      if (opened && depth === 0) return shell.slice(start, index + 1);
    }
  }
  throw new Error('função não fechada: ' + name);
}

function ready(projectId, accessMode = 'read') {
  return { ok: true, workspace: { status: 'ready', accessMode, path: 'D:\\Projetos\\' + projectId, projectId } };
}

function stateFixture(projectId = 'proj-alpha') {
  return {
    projects: [
      { id: 'proj-alpha', name: 'VALENTE', workspacePath: 'D:\\Projetos\\Alpha' },
      { id: 'proj-beta', name: 'origem', workspacePath: 'D:\\Projetos\\Beta' }
    ],
    activeProjectId: projectId,
    activeChatId: 'chat-alpha',
    chats: [
      { id: 'chat-alpha', projectId: 'proj-alpha', messages: [] },
      { id: 'chat-beta', projectId: 'proj-beta', messages: [] },
      { id: 'chat-geral', projectId: null, messages: [] }
    ],
    workspaceStatus: { status: 'idle', detail: '' },
    settings: { autoFocusInput: false }
  };
}

test('2.1R — preparação chama IPC com projectId/conversationId e confirma leitura', async () => {
  const state = stateFixture();
  const calls = [];
  const bridge = { uiProjectsSelect: async input => { calls.push(input); return ready(input.projectId); } };
  const prepare = new Function('state', 'bridge', 'setWorkspaceStatus', 'workspaceStatusError',
    'return ' + extractFunction('prepareWorkspaceForProject'))(
    state, bridge, (status, detail) => { state.workspaceStatus = { status, detail }; }, () => 'erro'
  );
  const result = await prepare('proj-alpha', 'chat-alpha');
  assert.equal(result.ok, true);
  assert.deepEqual(calls, [{ projectId: 'proj-alpha', conversationId: 'chat-alpha' }]);
  assert.equal(state.workspaceStatus.status, 'ready-read');
});

test('2.1R — permissão necessária não produz workspace pronto', async () => {
  const state = stateFixture();
  const bridge = { uiProjectsSelect: async () => ({ ok: false, workspace: { status: 'permission-required', message: 'Permissão necessária' } }) };
  const prepare = new Function('state', 'bridge', 'setWorkspaceStatus', 'workspaceStatusError',
    'return ' + extractFunction('prepareWorkspaceForProject'))(
    state, bridge, (status, detail) => { state.workspaceStatus = { status, detail }; }, () => 'A leitura desta pasta precisa ser autorizada.'
  );
  const result = await prepare('proj-alpha', 'chat-alpha');
  assert.equal(result.ok, false);
  assert.equal(result.status, 'permission-required');
  assert.equal(state.workspaceStatus.status, 'permission-required');
});

test('2.1R — nova conversa dentro do projeto usa ID exclusivo e prepara workspace antes de persistir', async () => {
  const state = stateFixture();
  const calls = [];
  let persisted = 0;
  const newChat = new Function('state', 'createConversation', 'prepareWorkspaceForProject', 'setWorkspaceStatus',
    'syncProjectChip', 'clearComposer', 'resetPreviewForChatChange', 'renderHistory', 'renderMessages', 'persistHistory', 'refs', 'showToast',
    'return ' + extractFunction('newChat'))(
    state,
    () => ({ id: 'chat-novo', projectId: state.activeProjectId, title: 'Nova conversa', messages: [] }),
    async (projectId, conversationId) => { calls.push({ projectId, conversationId }); return ready(projectId); },
    (status, detail) => { state.workspaceStatus = { status, detail }; },
    () => {}, () => {}, () => {}, () => {}, () => {}, async () => { persisted += 1; }, { proInput: null }, () => {}
  );
  await newChat();
  assert.deepEqual(calls, [{ projectId: 'proj-alpha', conversationId: 'chat-novo' }]);
  assert.equal(state.chats[0].id, 'chat-novo');
  assert.equal(state.chats[0].projectId, 'proj-alpha');
  assert.equal(state.activeChatId, 'chat-novo');
  assert.equal(persisted, 1);
});

test('2.1R — falha ao preparar nova conversa não grava histórico nem assume outra raiz', async () => {
  const state = stateFixture();
  let persisted = 0;
  const newChat = new Function('state', 'createConversation', 'prepareWorkspaceForProject', 'setWorkspaceStatus',
    'syncProjectChip', 'clearComposer', 'resetPreviewForChatChange', 'renderHistory', 'renderMessages', 'persistHistory', 'refs', 'showToast',
    'return ' + extractFunction('newChat'))(
    state,
    () => ({ id: 'chat-novo', projectId: state.activeProjectId, title: 'Nova conversa', messages: [] }),
    async () => {
      state.workspaceStatus = { status: 'permission-required', detail: 'Permissão necessária' };
      return { ok: false, status: 'permission-required', error: 'Permissão necessária' };
    },
    (status, detail) => { state.workspaceStatus = { status, detail }; },
    () => {}, () => {}, () => {}, () => {}, () => {}, async () => { persisted += 1; }, { proInput: null }, () => {}
  );
  await newChat();
  assert.equal(state.chats.some(chat => chat.id === 'chat-novo'), false);
  assert.equal(persisted, 0);
  assert.equal(state.workspaceStatus.status, 'permission-required');
});

test('2.1R — abrir conversa anterior recupera o workspace pelo projectId persistido', async () => {
  const state = stateFixture('proj-beta');
  const calls = [];
  const selectChat = new Function('state', 'prepareWorkspaceForProject', 'setWorkspaceStatus', 'syncProjectChip',
    'clearComposer', 'closeMenus', 'resetPreviewForChatChange', 'renderHistory', 'renderMessages', 'showToast',
    'return ' + extractFunction('selectChat'))(
    state,
    async (projectId, conversationId) => {
      calls.push({ projectId, conversationId });
      state.workspaceStatus = { status: 'ready-read', detail: '' };
      return ready(projectId);
    },
    (status, detail) => { state.workspaceStatus = { status, detail }; },
    () => {}, () => {}, () => {}, () => {}, () => {}, () => {}
  );
  await selectChat('chat-beta');
  assert.deepEqual(calls, [{ projectId: 'proj-beta', conversationId: 'chat-beta' }]);
  assert.equal(state.activeChatId, 'chat-beta');
  assert.equal(state.workspaceStatus.status, 'ready-read');
});

test('2.1R — alternância VALENTE/origem/VALENTE preserva IDs e raízes corretas', async () => {
  const state = stateFixture();
  const calls = [];
  const selectProject = new Function('state', 'preferredConversationForProject', 'prepareWorkspaceForProject',
    'syncProjectChip', 'ensureActiveChatForProject', 'clearComposer', 'closeMenus', 'renderProjects', 'renderHistory', 'renderMessages', 'activeProject', 'showToast',
    'return ' + extractFunction('selectProject'))(
    state,
    projectId => projectId === 'proj-alpha' ? 'chat-alpha' : 'chat-beta',
    async (projectId, conversationId) => { calls.push({ projectId, conversationId }); return ready(projectId); },
    () => {}, () => { state.activeChatId = state.activeProjectId === 'proj-alpha' ? 'chat-alpha' : 'chat-beta'; }, () => {}, () => {}, () => {}, () => {}, () => {},
    () => state.projects.find(project => project.id === state.activeProjectId), () => {}
  );
  await selectProject('proj-beta');
  assert.equal(state.activeProjectId, 'proj-beta');
  await selectProject('proj-alpha');
  assert.equal(state.activeProjectId, 'proj-alpha');
  assert.deepEqual(calls, [
    { projectId: 'proj-beta', conversationId: 'chat-beta' },
    { projectId: 'proj-alpha', conversationId: 'chat-alpha' }
  ]);
});

test('2.1R — conversa geral não herda projeto anterior nem chama autorização', async () => {
  const state = stateFixture(null);
  let calls = 0;
  const selectChat = new Function('state', 'prepareWorkspaceForProject', 'setWorkspaceStatus', 'syncProjectChip',
    'clearComposer', 'closeMenus', 'resetPreviewForChatChange', 'renderHistory', 'renderMessages', 'showToast',
    'return ' + extractFunction('selectChat'))(
    state,
    async () => { calls += 1; return ready('proj-alpha'); },
    (status, detail) => { state.workspaceStatus = { status, detail }; },
    () => {}, () => {}, () => {}, () => {}, () => {}, () => {}
  );
  await selectChat('chat-geral');
  assert.equal(calls, 0);
  assert.equal(state.activeChatId, 'chat-geral');
  assert.equal(state.workspaceStatus.status, 'general');
});

test('2.1R — chip mostra estado real e caminho completo sem indicar pronto antes da confirmação', () => {
  const refs = { proProjectChip: { hidden: true, innerHTML: '', title: '', textContent: '', removeAttribute() {} } };
  const state = stateFixture();
  state.project = state.projects[0];
  state.workspaceStatus = { status: 'ready-read', detail: '' };
  const sync = new Function('refs', 'state', 'icon', 'esc', 'workspaceStatusLabel',
    'return ' + extractFunction('syncProjectChip'))(
    refs, state, () => '', value => value,
    status => ({ 'ready-read': 'leitura', 'ready-write': 'escrita autorizada', preparing: 'preparando…' }[status] || '')
  );
  sync();
  assert.equal(refs.proProjectChip.hidden, false);
  assert.match(refs.proProjectChip.innerHTML, /VALENTE · leitura/);
  assert.match(refs.proProjectChip.title, /D:\\Projetos\\Alpha · leitura/);
  state.workspaceStatus = { status: 'preparing', detail: '' };
  sync();
  assert.match(refs.proProjectChip.innerHTML, /preparando/);
  assert.doesNotMatch(refs.proProjectChip.innerHTML, /escrita autorizada/);
});
