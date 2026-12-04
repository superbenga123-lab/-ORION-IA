'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const APP_DIR = path.resolve(__dirname, '..', '..');
const shell = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'pro-shell.js'), 'utf8');
const css = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'pro.css'), 'utf8');
const main = fs.readFileSync(path.join(APP_DIR, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');

function loadApi() {
  const context = vm.createContext({
    window: { orion: {} },
    document: { getElementById: () => null, readyState: 'complete' },
    setTimeout,
    clearTimeout,
    console
  });
  context.__ORION_PRO_NO_BOOT__ = true;
  vm.runInContext(shell, context);
  return context.__ORION_PRO_TEST__;
}

test('sidebar expõe PROJETOS, CHATS e modal Criar novo projeto', () => {
  assert.match(shell, /id="proProjectsLabel"[^>]*>PROJETOS</);
  assert.match(shell, /id="proNewProject"[^>]*>[\s\S]{0,240}?<span>Novo projeto<\/span>/);
  assert.match(shell, /id="proProjectList"/);
  assert.match(shell, /id="proChatsLabel"[^>]*>CHATS</);
  assert.match(shell, /id="proNewChatSection"[^>]*>[\s\S]{0,240}?<span>Novo chat<\/span>/);
  assert.match(shell, /projectModal\.id = 'proProjectModalBackdrop'/);
  assert.match(shell, /id="proProjectModalTitle">Criar novo projeto</);
  assert.match(shell, /id="proProjectName"[^>]*aria-label="Nome do projeto"/);
  assert.match(shell, /id="proProjectChooseFolder"[^>]*>Escolher uma pasta</);
  assert.match(shell, /id="proProjectClearFolder"/);
  assert.match(shell, /id="proProjectCancel"[^>]*>Cancelar</);
  assert.match(shell, /id="proProjectCreate"[^>]*>Criar</);

  const refsBlock = shell.slice(shell.indexOf('function cacheRefs()'), shell.indexOf('].forEach', shell.indexOf('function cacheRefs()')));
  for (const id of [
    'proNewProject', 'proProjectList', 'proNewChatSection', 'proProjectModalBackdrop',
    'proProjectName', 'proProjectChooseFolder', 'proProjectFolderName',
    'proProjectClearFolder', 'proProjectModalError', 'proProjectCreate'
  ]) {
    assert.ok(refsBlock.includes("'" + id + "'"), 'ref ausente: ' + id);
  }

  assert.match(css, /\.pro-side-section\s*\{/);
  assert.match(css, /\.pro-project-select\s*\{/);
  assert.match(css, /\.pro-folder-picker\s*\{/);
  assert.match(css, /\.pro-attachment-folder\s*\{/);
  assert.match(preload, /uiProjectsList:.*orion:ui-project:list/);
  assert.match(preload, /uiProjectsCreate:.*orion:ui-project:create/);
  assert.match(preload, /chooseWorkspaceFolder:.*orion:ui-project:choose-workspace/);
  assert.match(main, /title:\s*'Escolher pasta de trabalho'/);
  assert.match(main, /buttonLabel:\s*'Selecionar pasta'/);
});

test('Anexar pasta preserva o serviço e o canal sem botão no compositor', () => {
  const row = shell.match(/<div class="pro-composer-row">[\s\S]*?<\/div>\s*<div class="pro-hint">/)[0];
  assert.equal(row.includes('id="proAttachFolder"'), false);
  assert.equal(row.includes('id="proClear"'), false);
  assert.match(row, /id="proAttach"[^>]*aria-label="Anexar arquivos"/);
  assert.match(row, /pro-composer-spacer[\s\S]*id="proAgentButton"[\s\S]*id="proSend"/);
  assert.match(shell, /refs\.proAttach\.addEventListener\('click', attachFiles\)/);
  assert.doesNotMatch(shell, /refs\.proAttachFolder\.addEventListener/);
  assert.doesNotMatch(shell, /refs\.proClear\.addEventListener/);
  assert.match(shell, /function attachFiles\(\)[\s\S]*?bridge\.selectAttachments\(\)/);
  assert.match(shell, /async function attachFolder\(\)[\s\S]*?bridge\.chooseFolderAttachment\(/);
  assert.match(shell, /async function prepareFolderAttachment\(attachment\)[\s\S]*?bridge\.archiveFolderAttachment\(/);
  assert.match(preload, /chooseFolderAttachment:.*orion:folder-attachment:choose/);
  assert.match(preload, /archiveFolderAttachment:.*orion:folder-attachment:archive/);
  assert.match(main, /title:\s*'Anexar pasta'/);
  assert.match(shell, /id="proAddProject"[^>]*title="Selecionar pasta inteira do projeto"/);
});

test('normalizeHistory preserva projectId e separa chats por projeto', () => {
  const api = loadApi();
  const history = api.normalizeHistory([
    { id: 'chat-a', messages: [], projectId: 'proj-aaaa' },
    { id: 'chat-b', messages: [], projectId: 'proj-bbbb' },
    { id: 'chat-c', messages: [] }
  ]);
  assert.deepEqual(history.map((chat) => chat.projectId), ['proj-aaaa', 'proj-bbbb', null]);
  api.setProjects([
    { id: 'proj-aaaa', name: 'A' },
    { id: 'proj-bbbb', name: 'B' }
  ], 'proj-aaaa');
  api.setChats(history);
  assert.deepEqual(api.projectChats('proj-aaaa'), ['chat-a']);
  assert.deepEqual(api.projectChats('proj-bbbb'), ['chat-b']);
  assert.deepEqual(api.projectChats(null), ['chat-c']);
});

test('anexo de pasta gera uma linha compacta, sem árvore de arquivos', () => {
  const api = loadApi();
  const text = api.messageContentWithAttachments('Analise o conteúdo.', [{
    kind: 'folder',
    name: 'meu-projeto',
    fileCount: 12,
    folderCount: 3,
    totalBytes: 2048,
    archive: {
      fileName: 'meu-projeto.zip',
      includedFiles: 12,
      excludedFiles: 0,
      sha256: 'abcdef1234567890',
      path: 'D:\\temp\\orion\\meu-projeto.zip'
    }
  }]);
  assert.match(text, /^Analise o conteúdo\./);
  assert.match(text, /\[Pasta: meu-projeto\]/);
  assert.match(text, /12 arquivo\(s\), 3 subpasta\(s\)/);
  assert.match(text, /meu-projeto\.zip/);
  assert.match(text, /abcdef123456/);
  assert.equal(text.includes('src/app.js'), false);
  assert.equal(text.split('\n').length, 3);

  const summary = api.flaggedSummary({
    flagged: { sensitive: 2, dependencies: 1, temporary: 3, models: 0, largeFiles: 1, links: 1, outsideLinks: 1 },
    samples: { sensitive: ['.env', 'id_rsa'], dependencies: ['node_modules'] }
  });
  assert.match(summary, /2 credenciais\/chaves/);
  assert.match(summary, /1 link\(s\) fora da raiz/);
});
