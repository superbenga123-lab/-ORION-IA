'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const {
  normalizeProjectDraft,
  createProjectModalController
} = require('../../../01-INTERFACE/src/renderer/project-modal.js');

const appDir = path.resolve(__dirname, '..', '..');
const html = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(appDir, 'styles.css'), 'utf8');
const renderer = fs.readFileSync(path.join(appDir, 'renderer.js'), 'utf8');
const main = fs.readFileSync(path.join(appDir, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(appDir, 'preload.js'), 'utf8');
const moduleSource = fs.readFileSync(path.join(appDir, 'src', 'renderer', 'project-modal.js'), 'utf8');

function element(initial = {}) {
  return {
    value: initial.value === undefined ? '' : initial.value,
    textContent: initial.textContent === undefined ? '' : initial.textContent,
    hidden: initial.hidden === true,
    disabled: initial.disabled === true,
    title: initial.title || '',
    attrs: {},
    focusCalls: 0,
    focus() { this.focusCalls += 1; },
    setAttribute(name, value) { this.attrs[name] = String(value); }
  };
}

function controllerFixture(options = {}) {
  const calls = [];
  const elements = {
    backdrop: element({ hidden: true }),
    name: element(),
    objective: element(),
    workspacePath: element(),
    error: element(),
    submit: element(),
    cancel: element(),
    chooseFolder: element()
  };
  let chooseResult = options.chooseResult === undefined ? null : options.chooseResult;
  const bridge = {
    folders: {
      choose: async () => { calls.push(['choose']); return chooseResult; }
    },
    projects: {
      create: async (input) => {
        calls.push(['create', input]);
        if (options.failCreate) throw new Error('FALHA_AO_CRIR');
        return { projectId: 'project-1', ...input };
      }
    }
  };
  const controller = createProjectModalController({
    bridge,
    elements,
    conversationId: () => 'chat-1',
    notify: (message) => calls.push(['notify', message]),
    onCreated: (project) => calls.push(['created', project.projectId])
  });
  return { calls, elements, bridge, controller, setChooseResult: value => { chooseResult = value; } };
}

test('shell declara grupos Projetos/Chats, configuracoes no rodape e alvo de execucao', () => {
  for (const needle of [
    'data-nav-group="projects"', 'data-nav-group="chats"',
    'id="newProjectBtn"', 'id="projectList"',
    'class="sidebar-footer-nav"', 'data-view="settings"',
    'id="sidebarToggleBtn"', 'id="executionTargetBtn"',
    'id="executionTargetMenu"', 'id="useLocalTargetBtn"',
    'id="reasoningBlock"', 'id="toolBlock"',
    'id="voiceActionBtn"', 'id="cancelBtn"',
    'id="projectModal"', 'id="projectForm"',
    'id="projectName"', 'id="projectObjective"',
    'id="projectWorkspacePath"', 'id="chooseProjectFolderBtn"',
    'id="projectScopeNotice"',
    'src="src/renderer/project-modal.js"'
  ]) {
    assert.equal(html.includes(needle), true, needle);
  }
  const footerStart = html.indexOf('class="sidebar-footer-nav"');
  const settingsInFooter = html.indexOf('data-view="settings"', footerStart);
  assert.ok(footerStart >= 0 && settingsInFooter > footerStart);
});

test('tokens Deep Dark, superficies configuraveis e contraste alto permanecem declarados', () => {
  for (const needle of [
    '--deep-bg', '--deep-surface', '--deep-line-strong',
    '.app-shell[data-surface="graphite"]',
    '.app-shell[data-sidebar-mode="compact"]',
    '.app-shell.high-contrast',
    '.execution-target-menu', '.activity-panel', '.project-modal',
    '.project-permission-notice', '.project-error'
  ]) {
    assert.equal(css.includes(needle), true, needle);
  }
});

test('feature flags desligam recursos sem backend real e nao criam canais falsos', () => {
  for (const needle of [
    'projects: true', 'chatCancel: true', 'voice: false',
    'billing: false', 'remoteDevices: false', 'features: uiFeatures'
  ]) {
    assert.equal(main.includes(needle), true, needle);
  }
  for (const fakeChannel of ['orion:billing', 'orion:devices', 'orion:voice']) {
    assert.equal(main.includes(fakeChannel), false, fakeChannel);
    assert.equal(preload.includes(fakeChannel), false, fakeChannel);
  }
  assert.equal(renderer.includes('applyFeatureFlags(state.status.features || {})'), true);
  assert.equal(renderer.includes("cancelBtn.disabled = state.features.chatCancel !== true"), true);
  assert.equal(renderer.includes("voiceBtn.disabled = state.features.voice !== true"), true);
});

test('preload da PRO não expõe namespaces de projetos nem canais obsoletos', async () => {
  let api;
  const calls = [];
  const context = vm.createContext({
    require: () => ({
      contextBridge: { exposeInMainWorld: (_name, value) => { api = value; } },
      ipcRenderer: {
        invoke: (...args) => { calls.push(args); return Promise.resolve({ ok: true }); },
        on() {}
      },
      webUtils: {}
    })
  });
  vm.runInContext(preload, context);

  for (const removed of ['billing', 'remoteDevices', 'voice', 'getWorkspace', 'listScopes', 'projects']) {
    assert.equal(api[removed], undefined, removed);
  }
  assert.equal(preload.includes('orion:project:create'), false);
  assert.equal(preload.includes('orion:project:list'), false);

  await api.getStatus();
  await api.loadHistory();
  assert.deepEqual(calls, [['orion:get-status'], ['orion:load-history']]);
});

test('o renderer usa o controlador do modal e nao autoriza escopo no fechamento', () => {
  assert.equal(renderer.includes('ORION_PROJECT_MODAL.createProjectModalController'), true);
  assert.equal(renderer.includes("projectForm').addEventListener('submit'"), true);
  assert.equal(renderer.includes("closeInternalWindow('project')"), true);
  assert.equal(moduleSource.includes('bridge.folders.choose'), true);
  assert.equal(moduleSource.includes('bridge.projects.create'), true);
  assert.equal(moduleSource.includes('folders.authorize'), false);
  assert.equal(moduleSource.includes("invoke('orion:"), false);
});

test('normalizacao do rascunho ignora campos nao permitidos', () => {
  const draft = normalizeProjectDraft({
    name: '  Projeto C  ',
    objective: '  Objetivo C  ',
    workspacePath: ' D:\\Projetos ',
    command: 'calc.exe'
  }, 'chat-1');
  assert.equal(draft.name, 'Projeto C');
  assert.equal(draft.objective, 'Objetivo C');
  assert.equal(draft.workspacePath, 'D:\\Projetos');
  assert.equal(draft.conversationId, 'chat-1');
  assert.equal(Object.hasOwn(draft, 'command'), false);
  assert.throws(() => normalizeProjectDraft({ name: '', objective: 'x' }, 'chat-1'), /nome de projeto/i);
  assert.throws(() => normalizeProjectDraft({ name: 'ok', objective: '' }, 'chat-1'), /objetivo/i);
  assert.throws(() => normalizeProjectDraft({ name: 'ok', objective: 'x' }, '../fora'), /conversa/i);
});

test('abrir e cancelar o modal nao escolhe pasta, cria projeto ou autoriza escopo', () => {
  const f = controllerFixture();
  f.elements.name.value = 'rascunho';
  f.elements.objective.value = 'rascunho';
  f.controller.open();
  assert.equal(f.elements.backdrop.hidden, false);
  assert.equal(f.elements.name.value, '');
  assert.equal(f.elements.objective.value, '');
  assert.equal(f.elements.name.focusCalls, 1);

  f.controller.close();
  assert.equal(f.elements.backdrop.hidden, true);
  assert.equal(f.elements.name.value, '');
  assert.equal(f.elements.objective.value, '');
  assert.equal(f.elements.workspacePath.value, '');
  assert.deepEqual(f.calls, []);
});

test('cancelar o seletor nativo mantem o campo de pasta vazio', async () => {
  const f = controllerFixture({ chooseResult: { canceled: true } });
  const picked = await f.controller.chooseFolder();
  assert.equal(picked, null);
  assert.equal(f.controller.workspacePath, null);
  assert.equal(f.elements.workspacePath.value, '');
  assert.deepEqual(f.calls, [['choose']]);
});

test('submit envia o caminho escolhido e fecha o modal sem deixar estado parcial', async () => {
  const f = controllerFixture({ chooseResult: ['D:\\Projetos\\Novo'] });
  f.controller.open();
  const picked = await f.controller.chooseFolder();
  assert.equal(picked, 'D:\\Projetos\\Novo');
  f.elements.name.value = 'Projeto D';
  f.elements.objective.value = 'Entregar shell';
  const project = await f.controller.submit();

  assert.equal(project.projectId, 'project-1');
  assert.equal(f.calls.some((entry) => entry[0] === 'created'), true);
  assert.equal(f.controller.isOpen(), false);
  assert.equal(f.controller.workspacePath, null);
  assert.equal(f.elements.name.value, '');
  assert.equal(f.elements.objective.value, '');
  assert.equal(f.elements.workspacePath.value, '');
  const create = f.calls.find((entry) => entry[0] === 'create');
  assert.equal(JSON.stringify(create[1]), JSON.stringify({
    name: 'Projeto D',
    objective: 'Entregar shell',
    workspacePath: 'D:\\Projetos\\Novo',
    conversationId: 'chat-1'
  }));
  assert.equal(f.calls.some((entry) => entry[0] === 'notify'), true);
});

test('falha na criacao mantem o modal aberto, mostra erro e nao dispara fechamento', async () => {
  const f = controllerFixture({ chooseResult: ['D:\\Projetos\\Novo'], failCreate: true });
  f.controller.open();
  await f.controller.chooseFolder();
  f.elements.name.value = 'Projeto E';
  f.elements.objective.value = 'Objetivo E';
  const project = await f.controller.submit();

  assert.equal(project, null);
  assert.equal(f.controller.isOpen(), true);
  assert.equal(f.elements.error.textContent, 'FALHA_AO_CRIR');
  assert.equal(f.controller.workspacePath, 'D:\\Projetos\\Novo');
  assert.equal(f.calls.some((entry) => entry[0] === 'created'), false);
  assert.equal(f.calls.some((entry) => entry[0] === 'notify'), false);
  f.controller.close();
  assert.equal(f.controller.workspacePath, null);
  assert.equal(f.elements.error.textContent, '');
});
