'use strict';

// P8: leitura/escrita real em pasta temporaria autorizada, pelo fluxo normal
// do ToolBroker (MCP real + WriteService real), com hashes e registro de execucao.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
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

function hashFile(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

test('P8 le e escreve de verdade em pasta temporaria autorizada e registra execucao', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'orion-p8-real-io-'));
  const internal = path.join(base, 'interno');
  const data = path.join(base, 'dados');
  const auditDirectory = path.join(internal, 'audit');
  const recoveryDirectory = path.join(internal, 'recovery');
  const scopesFile = path.join(internal, 'scopes.json');
  const context = { agentId: 'dev', conversationId: 'chat-p8-real-io' };

  let broker = null;
  let policy = null;
  let store = null;
  let writeService = null;

  t.after(async () => {
    if (broker) await broker.stop();
    if (writeService) await writeService.close();
    if (store) await store.close();
    if (policy) await policy.close();
    await fs.rm(base, { recursive: true, force: true });
  });

  await fs.mkdir(data, { recursive: true });
  await fs.mkdir(internal, { recursive: true });
  const original = Buffer.from('estado=inicial\r\nlinha=um\r\n', 'utf8');
  await fs.writeFile(path.join(data, 'amostra.txt'), original);
  await fs.writeFile(path.join(data, '.env'), 'SEGREDO_NAO_LIDO=1');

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
  await store.authorize({
    path: data,
    accessMode: 'write',
    agentId: 'dev',
    authorizationOrigin: 'user-interface',
    actor: 'teste-confiabilidade-p8',
    reason: 'Fixture temporaria isolada de leitura/escrita real'
  });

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
  assert.equal(status.state, 'connected');
  assert.equal(status.readOnly, false);
  assert.equal(status.writeService.ready, true);
  assert.deepEqual(status.scopes.map(scope => path.resolve(scope.path)), [path.resolve(data)]);

  // Leitura real via MCP: o conteudo retornado deve casar com o hash do arquivo em disco.
  const readText = await broker.execute('filesystem_read_text_file', {
    path: path.join(data, 'amostra.txt')
  }, context);
  assert.match(readText, /estado=inicial/);
  assert.equal(readText.includes('SEGREDO_NAO_LIDO'), false);
  const readRecord = broker.getExecution(broker.getStatus().lastExecution.id);
  assert.equal(readRecord.tool, 'filesystem_read_text_file');
  assert.equal(readRecord.state, 'done');
  assert.equal(readRecord.ok, true);
  assert.equal(readRecord.resultHash, hashFile(Buffer.from(readText, 'utf8')));
  assert.equal(readRecord.path, path.join(data, 'amostra.txt'));
  assert.equal(readRecord.agentId, 'dev');
  assert.equal(readRecord.conversationId, 'chat-p8-real-io');

  // Escrita real via WriteService: hash declarado deve casar com os bytes no disco.
  const directory = JSON.parse(await broker.execute('filesystem_create_directory', {
    path: path.join(data, 'saida')
  }, context));
  assert.equal(directory.ok, true);

  const created = JSON.parse(await broker.execute('filesystem_create_file', {
    path: path.join(data, 'saida', 'resultado.txt'),
    content: 'linha=final\r\n'
  }, context));
  assert.equal(created.ok, true);
  const finalBytes = await fs.readFile(path.join(data, 'saida', 'resultado.txt'));
  assert.equal(sha256(finalBytes), created.resultHash);
  assert.equal(hashFile(finalBytes), created.resultHash);

  const edit = JSON.parse(await broker.execute('filesystem_edit_file', {
    path: path.join(data, 'saida', 'resultado.txt'),
    content: 'linha=validada\r\n',
    expectedHash: created.resultHash
  }, context));
  assert.equal(edit.ok, true);
  const editedBytes = await fs.readFile(path.join(data, 'saida', 'resultado.txt'));
  assert.equal(sha256(editedBytes), edit.resultHash);
  assert.match(editedBytes.toString('utf8'), /linha=validada/);

  // Negacao real tambem precisa constar no registro como erro.
  await assert.rejects(broker.execute('filesystem_read_text_file', {
    path: path.join(data, '.env')
  }, context), /Acesso bloqueado|política de segurança/);
  const last = broker.getStatus().lastExecution;
  assert.equal(last.tool, 'filesystem_read_text_file');
  assert.equal(last.state, 'error');
  assert.equal(last.ok, false);
  assert.match(last.error, /Acesso bloqueado|politica|política/i);

  const records = broker.getExecutions(10);
  assert.ok(records.length >= 5);
  assert.deepEqual(records.map(item => item.state), ['done', 'done', 'done', 'done', 'error']);
  assert.ok(records.every(item => typeof item.id === 'string' && typeof item.startedAt === 'string' &&
    typeof item.completedAt === 'string'));

  // Nenhum artefato de escrita fora da pasta temporaria autorizada.
  assert.equal((await fs.readdir(path.dirname(data))).includes('resultado.txt'), false);
  const auditFiles = (await fs.readdir(auditDirectory)).filter(name => name.endsWith('.jsonl'));
  assert.ok(auditFiles.length >= 1);
});
