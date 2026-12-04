'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const APP_DIR = path.resolve(__dirname, '..', '..');
const html = fs.readFileSync(path.join(APP_DIR, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(APP_DIR, 'styles.css'), 'utf8');
const main = fs.readFileSync(path.join(APP_DIR, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
const renderer = fs.readFileSync(path.join(APP_DIR, 'renderer.js'), 'utf8');

function handlerBlock(channel) {
  const needle = `ipcMain.handle('${channel}'`;
  const start = main.indexOf(needle);
  assert.ok(start >= 0, channel);
  const next = main.indexOf('ipcMain.handle(', start + needle.length);
  return next < 0 ? main.slice(start) : main.slice(start, next);
}

test('Etapa 4 declara as quatro views, scripts e estilos aditivos', () => {
  for (const needle of [
    'data-view="agent"', 'data-view="sessions"', 'data-view="developer"', 'data-view="mcp"',
    'id="agentView"', 'id="sessionsView"', 'id="developerView"', 'id="mcpView"',
    'src="src/renderer/session-panel.js"', 'src="src/renderer/agent-panel.js"',
    'src="src/renderer/diff-view.js"', 'src="src/renderer/mcp-panel.js"'
  ]) {
    assert.equal(html.includes(needle), true, needle);
  }
  for (const needle of ['.session-list', '.control-grid', '.diff-preview', '.active-hunk', '.mcp-tool-list']) {
    assert.equal(css.includes(needle), true, needle);
  }
});

test('feature flags separam recursos reais de recursos sem backend', () => {
  for (const needle of [
    'sessionBranching: true', 'sessionArchiving: true', 'parallelExploration: true',
    'diffLayout: true', 'agentPolicy: true', 'mcpManualValidation: true',
    'visionSubagent: false', 'webSearch: false', 'browserData: false',
    'allowedSites: false', 'crossSessionMemory: false', 'shellProfiles: false',
    'multiServerMcp: false'
  ]) {
    assert.equal(main.includes(needle), true, needle);
  }
  for (const fakeChannel of ['orion:shell:execute', 'orion:web-search', 'orion:browser-data', 'orion:mcp:add-server']) {
    assert.equal(main.includes(fakeChannel), false, fakeChannel);
    assert.equal(preload.includes(fakeChannel), false, fakeChannel);
  }
});

test('novos handlers IPC validam origem antes de qualquer operação', () => {
  for (const channel of [
    'orion:session:list', 'orion:session:archive', 'orion:session:restore',
    'orion:session:rename', 'orion:session:branch', 'orion:agent:policy',
    'orion:mcp:template', 'orion:mcp:validate-config'
  ]) {
    assert.match(handlerBlock(channel), /assertTrustedToolManagerIpc\(event\)/, channel);
  }
  assert.match(handlerBlock('orion:mcp:validate-config'), /mcpConsole\.validate\(config\)/);
  assert.match(handlerBlock('orion:agent:policy'), /readAgentPolicy\(TOOL_REGISTRY_FILE/);
  assert.match(handlerBlock('orion:session:branch'), /crypto\.randomUUID\(\)/);
  assert.match(main, /result\.history\.length > 100 \? result\.history\.slice\(0, 100\)/);
});

test('preload expõe apenas a allowlist da shell PRO sem canal genérico', async () => {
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

  assert.deepEqual(Object.keys(api).sort(), [
    'archiveFolderAttachment', 'cancelChat', 'chooseFolderAttachment', 'chooseWorkspaceFolder',
    'copyText', 'decideTool', 'exportHistory', 'exportTranscript',
    'getAgentCatalog', 'getAgents', 'getModels', 'getSettings', 'getStatus', 'importHistory',
    'loadHistory', 'onChatDelta', 'onModelsChanged', 'onStatus', 'onToolActivity',
    'onToolApproval', 'projectSource', 'providerRefresh', 'providerRemove', 'providerSaveKey',
    'providerSelect', 'providerState', 'providerTest', 'providerUseLocal',
    'saveHistory', 'saveSettings', 'selectAttachments', 'selectModel',
    'sendMessage', 'sessionArchive', 'sessionDelete', 'sessionRename', 'sessionRestore',
    'streamMessage', 'trashAnalyze', 'trashDelete', 'trashEmpty', 'trashList',
    'trashMove', 'trashRestore', 'trashStats', 'uiProjectsAddFromFolder',
    'uiProjectsArchive', 'uiProjectsCreate', 'uiProjectsList', 'uiProjectsListArchived',
    'uiProjectsRemove', 'uiProjectsRestore', 'uiProjectsSelect'
  ]);
  assert.equal(api.invoke, undefined);
  assert.equal(api.ipcRenderer, undefined);
  for (const forbidden of ['cloud', 'folders', 'agents', 'quality', 'multiagent', 'reasoning', 'projects']) {
    assert.equal(api[forbidden], undefined, forbidden);
  }
  assert.equal(preload.includes('orion:cloud:'), false);
  assert.equal(preload.includes('orion:folders:destructive:execute'), false);

  await api.getStatus();
  await api.saveSettings({ theme: 'dark' });
  await api.sessionRename('chat-1', 'Novo título');
  await api.sessionDelete('chat-1');
  await api.exportHistory();
  await api.importHistory();
  assert.deepEqual(calls.slice(-6), [
    ['orion:get-status'],
    ['orion:save-settings', { theme: 'dark' }],
    ['orion:session:rename', 'chat-1', 'Novo título'],
    ['orion:session:delete', 'chat-1'],
    ['orion:history:export'],
    ['orion:history:import']
  ]);
  await api.uiProjectsAddFromFolder('chat-1');
  assert.deepEqual(calls.at(-1), ['orion:ui-project:add-from-folder', 'chat-1']);
});

test('renderer usa módulos da Etapa 4 e preserva sessões arquivadas', () => {
  for (const needle of [
    'ORION_SESSION_PANEL.createSessionPanelController',
    'ORION_AGENT_PANEL.createAgentPanelController',
    'ORION_DIFF_VIEW.createDiffController',
    'ORION_MCP_PANEL.createMcpPanelController',
    'chat.archived !== true',
    'chat.archived === true && !visibleIds.has(chat.id)',
    "view === 'sessions'", "view === 'developer'", "view === 'mcp'",
    "'agentView', 'sessionsView', 'developerView', 'mcpView'"
  ]) {
    assert.equal(renderer.includes(needle), true, needle);
  }
  assert.match(renderer, /\['shellRunBtn', 'shellProfiles'/);
  assert.match(html, /id="shellRunBtn"[^>]*disabled/);
});

test('preferências da Etapa 4 passam pelo allowlist do processo principal', () => {
  assert.match(main, /autoRenameOnBranch: current\.autoRenameOnBranch === true/);
  assert.match(main, /allowParallel: current\.allowParallel === true/);
  assert.match(main, /diffLayout: \['unified', 'side-by-side'\]/);
  assert.match(main, /autoRenameOnBranch, allowParallel, diffLayout/);
  assert.equal(renderer.includes("autoRenameOnBranch: $('autoRenameBranchToggle')?.checked === true"), true);
  assert.equal(renderer.includes("allowParallel: $('parallelToggle')?.checked === true"), true);
});
