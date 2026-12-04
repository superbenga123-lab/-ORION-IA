'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { constants: fsConstants } = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { AccessPolicy } = require('../../../05-APLICACAO/services/access-policy.cjs');
const { ScopeStore } = require('../../../05-APLICACAO/services/scope-store.cjs');
const { WriteService, sha256 } = require('../../../05-APLICACAO/services/write-service.cjs');
const { ToolBroker } = require('../../../05-APLICACAO/services/tool-broker.cjs');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const MCP_ENTRY = path.join(ROOT, '03-MOTOR-IA', 'mcp-filesystem', 'node_modules',
  '@modelcontextprotocol', 'server-filesystem', 'dist', 'index.js');
const MCP_CWD = path.dirname(path.dirname(MCP_ENTRY));

test('ToolBroker lê fixtures reais em C, D e E sem servidor de inferência', { skip: process.platform !== 'win32' }, async t => {
  const token = `${process.pid}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  const drives = ['C:\\', 'D:\\', 'E:\\'];
  const fixtures = [];
  let broker = null;
  let policy = null;

  t.after(async () => {
    if (broker) await broker.stop();
    if (policy) await policy.close();
    for (const directory of fixtures) {
      await fs.rm(directory, { recursive: true, force: true });
    }
  });

  try {
    for (const drive of drives) {
      const directory = await fs.mkdtemp(path.join(drive, 'orion-e1-fixtures-'));
      fixtures.push(directory);
      await fs.writeFile(path.join(directory, 'amostra.txt'), 'fixture-' + drive[0], 'utf8');
      await fs.writeFile(path.join(directory, '.env'), 'NAO_DEVE_SER_LIDO=1', 'utf8');
    }

    policy = new AccessPolicy({
      root: fixtures[1],
      workspacesFile: path.join(fixtures[1], 'workspaces.json')
    });
    broker = new ToolBroker({
      accessPolicy: policy,
      mcpEntry: MCP_ENTRY,
      mcpCwd: MCP_CWD,
      discoverVolumes: async () => drives,
      refreshIntervalMs: 60000
    });

    const status = await broker.start();
    assert.equal(status.count, 10);
    assert.deepEqual(status.scopes.map(scope => scope.label),
      ['Unidade C:', 'Unidade D:', 'Unidade E:']);

    for (let index = 0; index < drives.length; index += 1) {
      const content = await broker.execute('filesystem_read_text_file', {
        path: path.join(fixtures[index], 'amostra.txt')
      });
      assert.equal(content, 'fixture-' + drives[index][0]);
    }

    const listing = await broker.execute('filesystem_list_directory', { path: fixtures[2] });
    assert.match(listing, /amostra\.txt/);
    const info = await broker.execute('filesystem_get_file_info', {
      path: path.join(fixtures[0], 'amostra.txt')
    });
    assert.match(info, /isFile: true/);

    await assert.rejects(broker.execute('filesystem_read_text_file', {
      path: '\\\\localhost\\C$\\Windows\\win.ini'
    }), /Caminho inválido|Acesso bloqueado/);

    await assert.rejects(broker.execute('filesystem_read_text_file', {
      path: path.join(fixtures[0], '.env')
    }), /Acesso bloqueado|política de segurança/);
  } finally {
    if (broker) await broker.stop();
    if (policy) await policy.close();
    for (const directory of fixtures) {
      await fs.rm(directory, { recursive: true, force: true });
    }
    fixtures.length = 0;
  }
});

test('ToolBroker executa escrita real e auditada em C, D, E e F quando disponíveis', { skip: process.platform !== 'win32' }, async t => {
  const mandatoryDrives = ['C:\\', 'D:\\', 'E:\\'];
  const candidateDrives = [...mandatoryDrives, 'F:\\'];
  const drives = [];
  const fixtures = [];
  const internal = await fs.mkdtemp(path.join(os.tmpdir(), 'orion-e2-broker-internal-'));
  let broker = null;
  let policy = null;
  let store = null;
  let writeService = null;

  t.after(async () => {
    if (broker) await broker.stop();
    if (writeService) await writeService.close();
    if (store) await store.close();
    if (policy) await policy.close();
    for (const directory of fixtures) {
      await fs.rm(directory, { recursive: true, force: true });
    }
    await fs.rm(internal, { recursive: true, force: true });
  });

  try {
    for (const drive of mandatoryDrives) {
      await fs.access(drive, fsConstants.F_OK);
      drives.push(drive);
    }
    try {
      await fs.access('F:\\', fsConstants.F_OK);
      drives.push('F:\\');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }

    const auditDirectory = path.join(internal, 'audit');
    const recoveryDirectory = path.join(internal, 'recovery');
    const scopesFile = path.join(internal, 'scopes.json');
    store = new ScopeStore({
      file: scopesFile,
      protectedPaths: [internal],
      pathValidator: async candidate => fs.realpath(candidate)
    });
    await store.load();
    policy = new AccessPolicy({
      root: internal,
      workspacesFile: path.join(internal, 'workspaces.json')
    });
    writeService = new WriteService({
      scopeStore: store,
      accessPolicy: policy,
      auditDirectory,
      recoveryDirectory
    });
    await writeService.initialize();

    for (const drive of drives) {
      const directory = await fs.mkdtemp(path.join(drive, 'orion-e2-broker-fixtures-'));
      fixtures.push(directory);
      await store.authorize({
        path: directory,
        accessMode: 'write',
        agentId: 'dev',
        authorizationOrigin: 'user-interface',
        actor: 'teste-integracao',
        reason: 'Fixture temporária de escrita controlada'
      });
    }

    broker = new ToolBroker({
      accessPolicy: policy,
      scopeStore: store,
      writeService,
      mcpEntry: MCP_ENTRY,
      mcpCwd: MCP_CWD,
      discoverVolumes: async () => [],
      refreshIntervalMs: 60000
    });
    const status = await broker.start();
    assert.equal(status.count, 14);
    assert.equal(status.readOnly, false);
    assert.equal(status.writeService.ready, true);
    assert.deepEqual(status.scopes.map(scope => path.parse(scope.path).root).sort(), drives.slice().sort());

    const context = { agentId: 'dev', conversationId: 'chat-broker-e2' };
    const resultIds = [];
    for (let index = 0; index < fixtures.length; index += 1) {
      const directory = fixtures[index];
      const nested = path.join(directory, 'projeto', 'src');
      const target = path.join(nested, 'indice.txt');
      const original = Buffer.concat([
        Buffer.from([0xef, 0xbb, 0xbf]),
        Buffer.from(`unidade=${drives[index][0]}\r\nestado=inicial\r\n`)
      ]);

      const createdDirectory = JSON.parse(await broker.execute('filesystem_create_directory', { path: nested }, context));
      assert.equal(createdDirectory.ok, true);
      assert.equal(createdDirectory.createdDirectories, 2);
      const idempotent = JSON.parse(await broker.execute('filesystem_create_directory', { path: nested }, context));
      assert.equal(idempotent.unchanged, true);

      const created = JSON.parse(await broker.execute('filesystem_create_file', {
        path: target,
        content: original.toString('utf8')
      }, context));
      assert.equal(created.ok, true);
      assert.equal(created.resultHash, sha256(original));
      assert.deepEqual(await fs.readFile(target), original);

      const edited = JSON.parse(await broker.execute('filesystem_edit_file', {
        path: target,
        content: `unidade=${drives[index][0]}\nestado=editado\n`,
        expectedHash: sha256(original)
      }, context));
      assert.equal(edited.ok, true);
      assert.equal(edited.encoding, 'utf8');
      assert.equal(edited.backup.includes(internal), false);
      const editedBytes = await fs.readFile(target);
      assert.deepEqual(editedBytes, Buffer.concat([
        Buffer.from([0xef, 0xbb, 0xbf]),
        Buffer.from(`unidade=${drives[index][0]}\r\nestado=editado\r\n`)
      ]));
      assert.deepEqual(await fs.readFile(path.join(recoveryDirectory, edited.backup)), original);

      const patched = JSON.parse(await broker.execute('filesystem_patch_file', {
        path: target,
        expectedContext: 'estado=editado',
        replacement: 'estado=validado',
        expectedHash: sha256(editedBytes)
      }, context));
      assert.equal(patched.ok, true);
      const finalBytes = Buffer.concat([
        Buffer.from([0xef, 0xbb, 0xbf]),
        Buffer.from(`unidade=${drives[index][0]}\r\nestado=validado\r\n`)
      ]);
      assert.deepEqual(await fs.readFile(target), finalBytes);
      assert.deepEqual(await fs.readFile(path.join(recoveryDirectory, patched.backup)), editedBytes);
      resultIds.push(created.auditId, edited.auditId, patched.auditId);

      const stale = await assert.rejects(broker.execute('filesystem_edit_file', {
        path: target,
        content: 'não deve substituir',
        expectedHash: sha256(original)
      }, context), error => error.code === 'CONCURRENT_CHANGE');
      assert.equal(stale, undefined);
      assert.deepEqual(await fs.readFile(target), finalBytes);
    }

    const deniedAgent = await assert.rejects(broker.execute('filesystem_create_file', {
      path: path.join(fixtures[0], 'agente-nao-autorizado.txt'), content: 'x'
    }, { agentId: 'geral', conversationId: 'chat-broker-e2' }), error => error.code === 'SCOPE_REQUIRED');
    assert.equal(deniedAgent, undefined);
    const outside = await assert.rejects(broker.execute('filesystem_create_file', {
      path: path.join(path.dirname(fixtures[0]), 'fora-do-escopo.txt'), content: 'x'
    }, context), error => error.code === 'SCOPE_REQUIRED');
    assert.equal(outside, undefined);

    const auditNames = (await fs.readdir(auditDirectory)).filter(name => name.endsWith('.jsonl'));
    const records = [];
    for (const name of auditNames) {
      const text = await fs.readFile(path.join(auditDirectory, name), 'utf8');
      for (const line of text.trim().split('\n').filter(Boolean)) records.push(JSON.parse(line));
    }
    for (const id of resultIds) {
      const record = records.find(item => item.id === id);
      assert.ok(record, `Registro de auditoria ausente: ${id}`);
      assert.equal(record.agentId, 'dev');
      assert.equal(record.conversationId, 'chat-broker-e2');
      assert.equal(record.outcome, 'success');
      assert.match(record.resultHash, /^[0-9a-f]{64}$/);
      assert.equal(Object.hasOwn(record, 'content'), false);
      assert.equal(Object.hasOwn(record, 'expectedContext'), false);
      assert.equal(Object.hasOwn(record, 'replacement'), false);
    }
    assert.ok(records.some(record => record.errorCode === 'CONCURRENT_CHANGE'));
    assert.ok(records.filter(record => record.errorCode === 'SCOPE_REQUIRED').length >= 2);

    const persisted = JSON.parse(await fs.readFile(scopesFile, 'utf8'));
    assert.equal(persisted.schemaVersion, 1);
    assert.equal(persisted.scopes.filter(scope => scope.accessMode === 'write' && scope.state === 'active').length, drives.length);
    assert.equal((await fs.readdir(path.dirname(scopesFile))).some(name => name.endsWith('.tmp')), false);
  } finally {
    if (broker) await broker.stop();
    if (writeService) await writeService.close();
    if (store) await store.close();
    if (policy) await policy.close();
    for (const directory of fixtures) {
      await fs.rm(directory, { recursive: true, force: true });
    }
    await fs.rm(internal, { recursive: true, force: true });
  }
});
