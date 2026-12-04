'use strict';

// Gates FS-01 a FS-20 executados com diretórios temporários próprios.
// Nenhum dado, configuração, histórico, modelo ou workspace do usuário é modificado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');
const { AccessPolicy } = require('../../../05-APLICACAO/services/access-policy.cjs');
const { WorkspaceSession } = require('../../../05-APLICACAO/services/workspace-session.cjs');
const { FolderAccessManager } = require('../../../05-APLICACAO/services/folder-access-manager.cjs');
const { ToolBroker } = require('../../../05-APLICACAO/services/tool-broker.cjs');
const { WriteService } = require('../../../05-APLICACAO/services/write-service.cjs');

const VOLUMES = [
  ['C', os.tmpdir()],
  ['D', 'D:\\'],
  ['E', 'E:\\'],
  ['F', 'F:\\']
];

async function volumeFixtures(t) {
  const stamp = Date.now().toString(36) + '-' + Math.random().toString(16).slice(2, 7);
  const created = [];
  for (const [label, root] of VOLUMES) {
    try {
      await fs.access(root);
      const dir = path.join(root, 'ORION-FS-GATES-' + stamp + '-' + label);
      await fs.mkdir(dir, { recursive: true });
      created.push({ label, dir });
    } catch {
      // Unidade indisponível não invalida a suíte; é registrada como não testada.
    }
  }
  t.after(async () => {
    for (const { dir } of created) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  });
  assert.ok(created.length >= 2, 'é necessário ter ao menos duas unidades locais disponíveis');
  return created;
}

async function managerFixture(t, volumeList) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'orion-fm-'));
  const configDir = path.join(base, 'config');
  await fs.mkdir(configDir, { recursive: true });
  const auditDirectory = path.join(base, 'audit');
  const recoveryDirectory = path.join(base, 'recovery');
  const accessPolicy = new AccessPolicy({ root: PROJECT_ROOT, roots: volumeList.map(item => item.dir) });
  const workspaceSession = new WorkspaceSession({ accessPolicy, protectedPaths: [configDir] });
  const manager = new FolderAccessManager({
    file: path.join(configDir, 'folder-access.json'),
    accessPolicy,
    workspaceSession,
    protectedPaths: [configDir],
    recoveryDirectory: path.join(recoveryDirectory, 'folder-access'),
    auditFile: path.join(base, 'folder-access-audit.log')
  });
  t.after(async () => {
    await manager.close().catch(() => {});
    await accessPolicy.close().catch(() => {});
    await fs.rm(base, { recursive: true, force: true }).catch(() => {});
  });
  await manager.load();
  return { base, configDir, auditDirectory, recoveryDirectory, accessPolicy, workspaceSession, manager };
}

async function makeFiles(fixtures, name = 'arquivo.txt') {
  const files = [];
  for (const fixture of fixtures) {
    const file = path.join(fixture.dir, name);
    await fs.writeFile(file, 'conteudo ' + fixture.label, 'utf8');
    files.push({ fixture, file });
  }
  return files;
}

test('FS-01 seletor nativo existe no principal, mas a PRO não expõe pasta destrutiva', async () => {
  const appDir = path.resolve(__dirname, '..', '..');
  const source = await fs.readFile(path.join(appDir, 'main.js'), 'utf8');
  assert.match(source, /properties: \['openDirectory', 'multiSelections'\]/);
  const bridge = await fs.readFile(path.join(appDir, 'preload.js'), 'utf8');
  assert.equal(bridge.includes('orion:folders:choose'), false);
  assert.equal(bridge.includes('orion:folders:destructive:execute'), false);
  assert.equal(bridge.includes('folders:'), false);
  assert.match(bridge, /selectAttachments:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('orion:attachments:select'\)/);
});

test('FS-02 autoriza múltiplos diretórios reais em unidades locais disponíveis', async t => {
  const volumes = await volumeFixtures(t);
  const { manager } = await managerFixture(t, volumes);
  const results = await manager.authorize(volumes.map(item => item.dir), { conversationId: 'chat-fs' });
  assert.equal(results.length, volumes.length);
  assert.deepEqual(results.map(item => item.availability), volumes.map(() => 'available'));
});

test('FS-03 leitura é o único modo ativado por padrão', async t => {
  const volumes = await volumeFixtures(t);
  const { manager } = await managerFixture(t, volumes);
  const [entry] = await manager.authorize([volumes[0].dir], { conversationId: 'chat-fs' });
  assert.deepEqual(entry.permissions, { read: true, write: false, destructive: false });
  await manager.assertAllowed('chat-fs', path.join(entry.path, 'arquivo.txt'), 'read', { allowMissing: true });
  await assert.rejects(manager.assertAllowed('chat-fs', path.join(entry.path, 'arquivo.txt'), 'write', { allowMissing: true }), /bloqueado/i);
});

test('FS-04 modo trabalho é independente de leitura e destrutivo', async t => {
  const volumes = await volumeFixtures(t);
  const { manager } = await managerFixture(t, volumes);
  const [entry] = await manager.authorize([volumes[0].dir], { conversationId: 'chat-fs' });
  const updated = await manager.setPermissions(entry.id, { read: true, write: true, destructive: false });
  assert.deepEqual(updated.permissions, { read: true, write: true, destructive: false });
  await manager.assertAllowed('chat-fs', path.join(entry.path, 'novo.txt'), 'write', { allowMissing: true });
  await assert.rejects(manager.assertAllowed('chat-fs', path.join(entry.path, 'novo.txt'), 'destructive', { allowMissing: true }), /bloqueado/i);
});

test('FS-05 modo destrutivo exige confirmação explícita e escrita ativa', async t => {
  const volumes = await volumeFixtures(t);
  const { manager } = await managerFixture(t, volumes);
  const [entry] = await manager.authorize([volumes[0].dir], { conversationId: 'chat-fs' });
  await assert.rejects(manager.setPermissions(entry.id, { read: true, write: true, destructive: true }), /confirmação/i);
  await assert.rejects(manager.setPermissions(entry.id, { read: true, write: false, destructive: true }, { confirmed: true }), /escrita ativo/i);
  const updated = await manager.setPermissions(entry.id, { read: true, write: true, destructive: true }, { confirmed: true });
  assert.equal(updated.permissions.destructive, true);
});

test('FS-06 revogação bloqueia novas operações imediatamente', async t => {
  const volumes = await volumeFixtures(t);
  const { manager, workspaceSession } = await managerFixture(t, volumes);
  const files = await makeFiles([volumes[0]]);
  const [entry] = await manager.authorize([volumes[0].dir], { conversationId: 'chat-fs' });
  await manager.assertAllowed('chat-fs', files[0].file, 'read');
  await manager.revoke(entry.id);
  await assert.rejects(manager.assertAllowed('chat-fs', files[0].file, 'read'), /bloqueado/i);
  assert.equal(workspaceSession.resolve('chat-fs', files[0].file, 'read'), null);
});

test('FS-07 persistência é opt-in e grava arquivo somente após autorização', async t => {
  const volumes = await volumeFixtures(t);
  const { manager, configDir } = await managerFixture(t, volumes);
  const file = path.join(configDir, 'folder-access.json');
  await manager.authorize([volumes[0].dir], { conversationId: 'chat-fs' });
  await assert.rejects(fs.stat(file), /ENOENT/);
  const status = await manager.setPersistence(true);
  assert.equal(status.persistEnabled, true);
  assert.match(await fs.readFile(file, 'utf8'), /schemaVersion/);
  await manager.setPersistence(false);
});

test('FS-08 caminhos UNC, relativos, dispositivo e raiz de unidade são recusados no principal', async t => {
  const volumes = await volumeFixtures(t);
  const { manager } = await managerFixture(t, volumes);
  await assert.rejects(manager.authorize(['\\\\servidor\\pasta']), /UNC|absoluto/i);
  await assert.rejects(manager.authorize(['pasta\\relativa']), /absoluto/i);
  await assert.rejects(manager.authorize(['\\\\.\\PhysicalDrive0']), /dispositivo|absoluto/i);
  await assert.rejects(manager.authorize([path.parse(volumes[0].dir).root], { permissions: { read: true, write: true } }), /raiz da unidade/i);
});

test('FS-09 travessia com .. fora do escopo é bloqueada', async t => {
  const volumes = await volumeFixtures(t);
  const { manager } = await managerFixture(t, volumes);
  const files = await makeFiles([volumes[0]], 'fora-do-escopo.txt');
  await manager.authorize([path.join(volumes[0].dir, 'subpasta')].length ? [volumes[0].dir] : [], { conversationId: 'chat-fs' });
  const outside = path.join(volumes[0].dir, '..', 'arquivo-fora-' + Date.now() + '.txt');
  await assert.rejects(manager.assertAllowed('chat-fs', outside, 'read'), /bloqueado/i);
  assert.equal(files.length, 1);
});

test('FS-10 junction para fora do escopo é bloqueada', async t => {
  const volumes = await volumeFixtures(t);
  const { manager, base } = await managerFixture(t, volumes);
  const outside = path.join(base, 'fora-do-escopo');
  await fs.mkdir(outside, { recursive: true });
  await fs.writeFile(path.join(outside, 'segredo.txt'), 'nao ler', 'utf8');
  const link = path.join(volumes[0].dir, 'link-externo');
  try {
    await fs.symlink(outside, link, 'junction');
  } catch (error) {
    if (error.code === 'EPERM') {
      t.skip('criação de junction não disponível neste token do Windows');
      return;
    }
    throw error;
  }
  await manager.authorize([volumes[0].dir], { conversationId: 'chat-fs' });
  await assert.rejects(manager.assertAllowed('chat-fs', path.join(link, 'segredo.txt'), 'read'), /bloqueado/i);
});

test('FS-11 diretório removível ausente é marcado indisponível e bloqueado', async t => {
  const volumes = await volumeFixtures(t);
  const { manager } = await managerFixture(t, volumes);
  const files = await makeFiles([volumes[0]]);
  const [entry] = await manager.authorize([volumes[0].dir], { conversationId: 'chat-fs' });
  await fs.rm(volumes[0].dir, { recursive: true, force: true });
  const checked = await manager.check(entry.id);
  assert.equal(checked.availability, 'unavailable');
  await assert.rejects(manager.assertAllowed('chat-fs', files[0].file, 'read'), /bloqueado/i);
});

test('FS-12 ToolBroker respeita a autorização do gerenciador para leitura MCP', async t => {
  const volumes = await volumeFixtures(t);
  const { manager, accessPolicy, workspaceSession, base } = await managerFixture(t, volumes);
  const files = await makeFiles([volumes[0]]);
  await manager.authorize([volumes[0].dir], { conversationId: 'chat-fs' });
  const shortNames = [
    'list_allowed_directories', 'list_directory', 'read_text_file', 'read_file',
    'read_multiple_files', 'list_directory_with_sizes', 'directory_tree',
    'search_files', 'get_file_info', 'read_media_file'
  ];
  const calls = [];
  const host = {
    start: async () => {},
    listTools: async () => shortNames.map(name => ({ name, description: name, inputSchema: { type: 'object' } })),
    callTool: async (name, args) => { calls.push([name, args]); return 'conteudo lido'; },
    close: async () => {}
  };
  const broker = new ToolBroker({
    accessPolicy,
    workspaceSession,
    folderAccessManager: manager,
    mcpEntry: path.join(base, 'mcp', 'index.js'),
    mcpCwd: path.join(base, 'mcp'),
    hostFactory: () => host,
    discoverVolumes: async () => [],
    logger: () => {},
    refreshIntervalMs: 60000
  });
  t.after(async () => { await broker.stop().catch(() => {}); });
  await broker.start();
  const result = await broker.execute('filesystem_read_text_file', { path: files[0].file },
    { agentId: 'geral', conversationId: 'chat-fs' });
  assert.equal(result, 'conteudo lido');
  assert.equal(calls.length, 1);
  const entry = manager.list()[0];
  await manager.revoke(entry.id);
  await assert.rejects(broker.execute('filesystem_read_text_file', { path: files[0].file },
    { agentId: 'geral', conversationId: 'chat-fs' }), /fora do escopo|não autorizada|bloquead|nenhum diretorio/i);
});

test('FS-13 WriteService exige modo trabalho ativo no gerenciador', async t => {
  const volumes = await volumeFixtures(t);
  const { manager, accessPolicy, configDir, auditDirectory, recoveryDirectory } = await managerFixture(t, volumes);
  const service = new WriteService({
    workspaceSession: manager.workspaceSession,
    folderAccessManager: manager,
    accessPolicy,
    protectedPaths: [configDir],
    auditDirectory,
    recoveryDirectory
  });
  t.after(async () => { await service.close().catch(() => {}); });
  await service.initialize();
  const [entry] = await manager.authorize([volumes[0].dir], { conversationId: 'chat-fs' });
  const target = path.join(volumes[0].dir, 'escrita-gate.txt');
  const context = { agentId: 'geral', conversationId: 'chat-fs' };
  const blocked = await service.createFile({ path: target, content: 'x' }, context);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, 'SCOPE_REQUIRED');
  await manager.setPermissions(entry.id, { read: true, write: true, destructive: false });
  const written = await service.createFile({ path: target, content: 'x' }, context);
  assert.equal(written.ok, true, JSON.stringify(written));
  assert.equal(await fs.readFile(target, 'utf8'), 'x');
});

test('FS-14 uma conversa pode manter múltiplos diretórios ativos', async t => {
  const volumes = await volumeFixtures(t);
  const { manager, workspaceSession } = await managerFixture(t, volumes);
  const entries = await manager.authorize(volumes.slice(0, 2).map(item => item.dir), { conversationId: 'chat-fs' });
  await manager.activate('chat-fs', entries.map(item => item.id));
  assert.equal(workspaceSession.listForConversation('chat-fs').length, 2);
  assert.equal(workspaceSession.list().length, 2);
  assert.equal(workspaceSession.get('chat-fs').path, entries[0].realPath);
});

test('FS-15 autorização é isolada por conversa', async t => {
  const volumes = await volumeFixtures(t);
  const { manager } = await managerFixture(t, volumes);
  const files = await makeFiles([volumes[0]]);
  await manager.authorize([volumes[0].dir], { conversationId: 'chat-a' });
  await manager.assertAllowed('chat-a', files[0].file, 'read');
  await assert.rejects(manager.assertAllowed('chat-b', files[0].file, 'read'), /bloqueado/i);
  await manager.assertAllowed('chat-b', files[0].file, 'read', { ignoreConversation: true });
});

test('FS-16 revogação persistida sobrevive ao recarregamento', async t => {
  const volumes = await volumeFixtures(t);
  const first = await managerFixture(t, volumes);
  await first.manager.setPersistence(true);
  const [entry] = await first.manager.authorize([volumes[0].dir], { conversationId: 'chat-fs' });
  await first.manager.revoke(entry.id);
  const accessPolicy = new AccessPolicy({ root: PROJECT_ROOT, roots: volumes.map(item => item.dir) });
  t.after(async () => { await accessPolicy.close().catch(() => {}); });
  const second = new FolderAccessManager({
    file: first.manager.file,
    accessPolicy,
    workspaceSession: new WorkspaceSession({ accessPolicy }),
    protectedPaths: [first.configDir]
  });
  await second.load();
  assert.equal(second.list().some(item => item.id === entry.id), false);
  await assert.rejects(second.assertAllowed('chat-fs', path.join(volumes[0].dir, 'x.txt'), 'read'), /bloqueado/i);
});

test('FS-17 plano destrutivo é recusado sem modo destrutivo', async t => {
  const volumes = await volumeFixtures(t);
  const { manager } = await managerFixture(t, volumes);
  const files = await makeFiles([volumes[0]]);
  await manager.authorize([volumes[0].dir], { conversationId: 'chat-fs' });
  await assert.rejects(manager.planDestructive({
    operation: 'delete', sources: [files[0].file], conversationId: 'chat-fs'
  }), /bloqueado|destrutiv/i);
});

test('FS-18 confirmação gera token de uso único com cópia de recuperação', async t => {
  const volumes = await volumeFixtures(t);
  const { manager } = await managerFixture(t, volumes);
  const files = await makeFiles([volumes[0]]);
  const [entry] = await manager.authorize([volumes[0].dir], { conversationId: 'chat-fs' });
  await manager.setPermissions(entry.id, { read: true, write: true, destructive: true }, { confirmed: true });
  const plan = await manager.planDestructive({
    operation: 'delete', sources: [files[0].file], conversationId: 'chat-fs', reason: 'gate FS-18'
  });
  assert.equal(plan.requiresConfirmation, true);
  const confirmation = await manager.confirmDestructive(plan.id, true);
  const results = await manager.executeDestructive(confirmation.token);
  assert.equal(results.length, 1);
  await assert.rejects(fs.stat(files[0].file), /ENOENT/);
  assert.match(await fs.readFile(results[0].backup, 'utf8'), /conteudo/);
  await assert.rejects(manager.executeDestructive(confirmation.token), /token/i);
});

test('FS-19 destino fora do escopo destrutivo é bloqueado no planejamento', async t => {
  const volumes = await volumeFixtures(t);
  const { manager, base } = await managerFixture(t, volumes);
  const files = await makeFiles([volumes[0]]);
  const [entry] = await manager.authorize([volumes[0].dir], { conversationId: 'chat-fs' });
  await manager.setPermissions(entry.id, { read: true, write: true, destructive: true }, { confirmed: true });
  const outside = path.join(base, 'destino-fora.txt');
  await assert.rejects(manager.planDestructive({
    operation: 'move', sources: [files[0].file], destination: outside, conversationId: 'chat-fs'
  }), /bloqueado/i);
});

test('FS-20 armazenamento interno protegido não pode ser autorizado como pasta de trabalho', async t => {
  const volumes = await volumeFixtures(t);
  const { manager, configDir } = await managerFixture(t, volumes);
  await assert.rejects(manager.authorize([configDir], { conversationId: 'chat-fs' }), /protegido|interno/i);
});
