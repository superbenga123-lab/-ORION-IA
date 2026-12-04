'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { AccessPolicy } = require('../../../05-APLICACAO/services/access-policy.cjs');
const { WorkspaceSession } = require('../../../05-APLICACAO/services/workspace-session.cjs');
const { WriteService, sha256 } = require('../../../05-APLICACAO/services/write-service.cjs');

async function fixture(t, folderName = 'Projeto ORION com Espaços') {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'orion-workspace-'));
  const workspace = path.join(base, folderName);
  const second = path.join(base, 'Outro Projeto');
  const appData = path.join(base, 'appdata-interno');
  await fs.mkdir(workspace, { recursive: true });
  await fs.mkdir(second, { recursive: true });
  await fs.mkdir(appData, { recursive: true });
  const accessPolicy = new AccessPolicy({ root: base });
  const session = new WorkspaceSession({
    accessPolicy,
    protectedPaths: [appData]
  });
  const writeService = new WriteService({
    workspaceSession: session,
    protectedPaths: [appData],
    accessPolicy,
    auditDirectory: path.join(base, 'auditoria'),
    recoveryDirectory: path.join(base, 'recuperacao'),
    approveSensitiveFile: async () => true
  });
  await writeService.initialize();
  t.after(async () => {
    await writeService.close();
    session.clearAll();
    accessPolicy.close();
    await fs.rm(base, { recursive: true, force: true });
  });
  return { base, workspace, second, appData, accessPolicy, session, writeService };
}

test('detecta caminho Windows com espacos, caminho sozinho e caminho com tarefa', async t => {
  const { workspace, session } = await fixture(t);
  const alone = session.detect(workspace);
  assert.equal(alone.path, workspace);
  assert.equal(alone.bare, true);

  const withTask = session.detect(`Analise ${workspace} e resuma a estrutura`);
  assert.equal(withTask.path, workspace);
  assert.equal(withTask.bare, false);
  assert.equal(withTask.rest, 'e resuma a estrutura');

  const quoted = session.detect(`Use "${workspace}" para criar testes`);
  assert.equal(quoted.path, workspace);
  assert.equal(quoted.bare, false);

  const activated = await session.activateFromText('chat-a', workspace);
  assert.equal(activated.status, 'activated');
  assert.equal(activated.bare, true);
  assert.equal(activated.workspace.path, await fs.realpath(workspace));
});

test('ativa múltiplos diretorios absolutos por conversa e mantem estado somente em memoria', async t => {
  const { workspace, second, appData, session } = await fixture(t);
  const first = await session.activate('chat-a', workspace);
  assert.equal(first.status, 'activated');
  assert.equal(session.get('chat-a').path, await fs.realpath(workspace));
  assert.deepEqual(await fs.readdir(appData), [], 'nenhum registro persistente deve ser criado');

  const again = await session.activate('chat-a', workspace);
  assert.equal(again.status, 'unchanged');

  const added = await session.activate('chat-a', second);
  assert.equal(added.status, 'activated');
  assert.equal(added.workspace.path, await fs.realpath(second));
  assert.equal(session.get('chat-a').path, await fs.realpath(second));
  assert.equal(session.listForConversation('chat-a').length, 2);
  assert.ok(session.resolve('chat-a', path.join(await fs.realpath(workspace), 'arquivo.txt'), 'write'));
  assert.ok(session.resolve('chat-a', path.join(await fs.realpath(second), 'arquivo.txt'), 'write'));

  // Outra conversa tem seu proprio diretorio, sem herdar o anterior.
  assert.equal(session.get('chat-b'), null);
  await session.activate('chat-b', workspace);
  assert.equal(session.get('chat-a').path, await fs.realpath(second));
  assert.equal(session.get('chat-b').path, await fs.realpath(workspace));
});

test('rejeita caminho inexistente, arquivo, relativo, UNC, raiz de disco e armazenamento interno', async t => {
  const { base, workspace, appData, session } = await fixture(t);
  const missing = await session.activateFromText('chat-a', path.join(workspace, 'nao-existe'));
  assert.equal(missing.status, 'error');
  assert.match(missing.error, /nao foi possivel acessar|nao existe/i);

  const file = path.join(workspace, 'arquivo.txt');
  await fs.writeFile(file, 'conteudo');
  await assert.rejects(session.activate('chat-a', file), /nao e uma pasta|indispon/i);

  await assert.rejects(session.activate('chat-a', 'pasta\\relativa'), /caminho absoluto/i);
  await assert.rejects(session.activate('chat-a', '\\\\servidor\\pasta'), /rede|absoluto/i);
  await assert.rejects(session.activate('chat-a', path.parse(base).root), /raiz do disco/i);
  await assert.rejects(session.activate('chat-a', appData), /armazenamento interno/i);

  const unc = session.detect('\\\\servidor\\pasta');
  assert.equal(unc, null);
});

test('le, cria, edita e aplica patch em arquivo dentro do diretorio de trabalho', async t => {
  const { workspace, session, writeService } = await fixture(t);
  await session.activate('chat-write', workspace);
  const target = path.join(workspace, 'src', 'lista.txt');
  await fs.mkdir(path.dirname(target), { recursive: true });
  const ctx = { agentId: 'geral', conversationId: 'chat-write' };

  const created = await writeService.createFile({
    path: target,
    content: 'primeira linha\nsegunda linha\n'
  }, ctx);
  assert.equal(created.ok, true);
  assert.equal(created.committed, true);
  assert.equal(await fs.readFile(target, 'utf8'), 'primeira linha\nsegunda linha\n');

  const initial = await fs.readFile(target);
  const edited = await writeService.editFile({
    path: target,
    content: 'primeira linha\nlinha editada\n',
    expectedHash: sha256(initial)
  }, ctx);
  assert.equal(edited.ok, true);
  assert.equal(edited.committed, true);
  assert.equal(await fs.readFile(target, 'utf8'), 'primeira linha\nlinha editada\n');

  const current = await fs.readFile(target);
  const patched = await writeService.patchFile({
    path: target,
    expectedContext: 'linha editada',
    replacement: 'linha com patch',
    expectedHash: sha256(current)
  }, ctx);
  assert.equal(patched.ok, true);
  assert.equal(patched.committed, true);
  assert.equal(await fs.readFile(target, 'utf8'), 'primeira linha\nlinha com patch\n');

  const nested = await writeService.createDirectory({ path: path.join(workspace, 'nova', 'subpasta') }, ctx);
  assert.equal(nested.ok, true);
  assert.equal((await fs.stat(path.join(workspace, 'nova', 'subpasta'))).isDirectory(), true);
});

test('bloqueia fuga da raiz do diretorio de trabalho, traversal e escrita em outra conversa', async t => {
  const { base, workspace, appData, session, writeService } = await fixture(t);
  await session.activate('chat-1', workspace);
  const outside = path.join(base, 'fora-do-workspace.txt');

  const escape = await writeService.createFile({ path: outside, content: 'x' },
    { agentId: 'geral', conversationId: 'chat-1' });
  assert.equal(escape.ok, false);
  assert.equal(escape.error.code, 'SCOPE_REQUIRED');

  const traversal = await writeService.createFile({
    path: path.join(workspace, '..', '..', 'fora.txt'),
    content: 'x'
  }, { agentId: 'geral', conversationId: 'chat-1' });
  assert.equal(traversal.ok, false);

  const otherConversation = await writeService.createFile({
    path: path.join(workspace, 'nao-da-outra-conversa.txt'),
    content: 'x'
  }, { agentId: 'geral', conversationId: 'chat-2' });
  assert.equal(otherConversation.ok, false);
  assert.equal(otherConversation.error.code, 'SCOPE_REQUIRED');
  await assert.rejects(fs.stat(outside), /ENOENT/);

  // Uma pasta pai pode ser o diretorio de trabalho, mas o armazenamento
  // interno continuar protegido contra escrita.
  await session.activate('chat-3', base);
  const protectedWrite = await writeService.createFile({
    path: path.join(appData, 'proibido.txt'),
    content: 'x'
  }, { agentId: 'geral', conversationId: 'chat-3' });
  assert.equal(protectedWrite.ok, false);
  assert.equal(protectedWrite.error.code, 'PROTECTED_PATH');
});

test('a interface e o processo principal nao dependem de scopes.json nem exibem paineis antigos', async () => {
  const appDir = path.resolve(__dirname, '..', '..');
  const main = await fs.readFile(path.join(appDir, 'main.js'), 'utf8');
  const composition = await fs.readFile(
    path.join(appDir, '..', '05-APLICACAO', 'services', 'nucleo', 'composition.cjs'), 'utf8'
  );
  const preload = await fs.readFile(path.join(appDir, 'preload.js'), 'utf8');
  const html = await fs.readFile(path.join(appDir, 'index.html'), 'utf8');
  const renderer = await fs.readFile(path.join(appDir, 'renderer.js'), 'utf8');

  assert.doesNotMatch(main, /ScopeStore|SCOPES_FILE|orion:scopes:/);
  assert.doesNotMatch(main, /filesystem_request_scope|requestScopeAuthorization/);
  assert.doesNotMatch(preload, /listScopes|chooseScopeDirectory|authorizeScope|revokeScope/);
  assert.match(composition, /WorkspaceSession/);

  for (const legacy of [
    'Escopos e permissões', 'Pasta absoluta', 'Escolher...', 'Adicionar escopo',
    'Solicitar autorização de pasta', 'scopeList', 'scopeForm', 'scopePath', 'chooseScopeBtn',
    'authorizeScopeBtn', 'scopeMode', 'scopeAgent', 'scopeFeedback'
  ]) {
    assert.equal(html.includes(legacy), false, legacy);
    assert.equal(renderer.includes(legacy), false, legacy);
  }
  assert.equal(html.includes('Pastas de projetos autorizadas'), false);
  assert.equal(renderer.includes('filesystem_request_scope'), false);
  assert.match(html, /Pastas autorizadas/);
  assert.match(html, /data-view="folders"/);
  assert.match(renderer, /orion\.folders\.choose/);
  assert.match(renderer, /orion\.folders\.revoke/);
});
