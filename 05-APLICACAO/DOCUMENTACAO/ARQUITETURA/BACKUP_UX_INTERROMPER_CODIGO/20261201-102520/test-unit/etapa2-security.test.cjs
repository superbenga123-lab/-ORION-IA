'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { LocalServerSupervisor } = require('../../../06-SERVIDOR-LOCAL/process-supervisor.cjs');
const { LocalServerClient } = require('../../../06-SERVIDOR-LOCAL/http-client.cjs');
const { ScopeStore } = require('../../../05-APLICACAO/services/scope-store.cjs');
const { AccessPolicy } = require('../../../05-APLICACAO/services/access-policy.cjs');
const { McpHost } = require('../../../05-APLICACAO/services/mcp-host.cjs');
const { ToolBroker } = require('../../../05-APLICACAO/services/tool-broker.cjs');
const { normalizeBaseUrl, PROVIDERS } = require('../../../05-APLICACAO/services/cloud-provider-service.cjs');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const SERVER_EXE = path.join(ROOT, '03-MOTOR-IA', 'llama.cpp', 'llama-server.exe');

async function modelFixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'orion-e2-supervisor-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const model = path.join(directory, 'model.gguf');
  await fs.writeFile(model, 'fixture');
  return model;
}

function fakeChild({ autoExit = false } = {}) {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.exitCode = null;
  child.pid = 4242;
  child.killed = false;
  child.kill = () => {
    child.killed = true;
    if (autoExit) process.nextTick(() => finishChild(child));
    return true;
  };
  return child;
}

function finishChild(child, code = 0) {
  child.exitCode = code;
  child.emit('exit', code, null);
}

const healthyFetch = async (_url, options) => {
  if (!options.headers || !options.headers.Authorization) throw new TypeError('connection refused');
  return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
};

test('supervisor redaciona token refletido em stdout e stderr', async t => {
  const model = await modelFixture(t);
  const child = fakeChild({ autoExit: true });
  const logs = [];
  const supervisor = new LocalServerSupervisor({
    root: ROOT, platform: 'linux', serverExe: SERVER_EXE,
    spawnProcess: () => child, fetchImpl: healthyFetch,
    logger: message => logs.push(String(message))
  });
  await supervisor.connect(model);
  const token = supervisor.token;
  assert.ok(token && token.length >= 32);
  child.stdout.write('banner token=' + token + '\n');
  child.stderr.write('erro Bearer ' + token + '\n');
  await new Promise(resolve => setImmediate(resolve));
  const joined = logs.join('\n');
  assert.equal(joined.includes(token), false);
  assert.ok(joined.includes('[REDACTED]'));
  assert.equal(await supervisor.shutdown(), true);
});

test('connect durante stopOwned nao anuncia sucesso sobre processo em encerramento', async t => {
  const model = await modelFixture(t);
  const child = fakeChild();
  const supervisor = new LocalServerSupervisor({
    root: ROOT, platform: 'linux', serverExe: SERVER_EXE,
    spawnProcess: () => child, fetchImpl: healthyFetch
  });
  await supervisor.connect(model);
  const stopping = supervisor.stopOwned();
  await assert.rejects(supervisor.connect(model), /encerramento/);
  finishChild(child);
  assert.equal(await stopping, true);
  assert.equal((await supervisor.status()).serverOwnedByApp, false);
});

test('taskkill com codigo diferente de zero nao confirma encerramento da arvore', async () => {
  const supervisor = new LocalServerSupervisor({
    root: ROOT, platform: 'win32', serverExe: SERVER_EXE,
    taskkillPath: process.execPath,
    spawnSystem: () => {
      const killer = new EventEmitter();
      process.nextTick(() => killer.emit('close', 1));
      return killer;
    }
  });
  assert.equal(await supervisor._killProcessTree({ pid: 4242 }), false);
});

test('cancelamento no primeiro delta nao emite deltas posteriores do mesmo chunk', async () => {
  const frame = content => `data: ${JSON.stringify({ model: 'm', choices: [{ delta: { content } }] })}\n\n`;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(frame('A') + frame('B') + 'data: [DONE]\n\n'));
      controller.close();
    }
  });
  const client = new LocalServerClient({
    baseUrl: 'http://127.0.0.1:8081',
    getToken: () => 't'.repeat(64),
    fetchImpl: async () => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
  });
  const controller = new AbortController();
  const events = [];
  await assert.rejects(client.chatStream({}, {
    signal: controller.signal,
    onEvent: event => {
      events.push(event.type);
      if (event.type === 'delta') controller.abort();
    }
  }), error => error && error.code === 'CANCELLED');
  assert.deepEqual(events, ['start', 'delta', 'error']);
});

test('reparsePointCheck parcial falha fechado em vez de liberar o caminho', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'orion-e2-reparse-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const workspace = path.join(root, 'workspace');
  await fs.mkdir(workspace);
  await fs.writeFile(path.join(workspace, 'hello.txt'), 'x');
  const workspacesFile = path.join(root, 'workspaces.json');
  await fs.writeFile(workspacesFile, JSON.stringify({
    schemaVersion: 1,
    workspaces: [{
      id: 'w', label: 'W', path: workspace, enabled: true,
      permissions: { read: true, write: false, execute: false }
    }]
  }));
  const policy = new AccessPolicy({ root, workspacesFile, reparsePointCheck: () => [] });
  await assert.rejects(policy.authorizeMcpPath('workspace/hello.txt', 'read_text_file'),
    error => error && error.code === 'FS_ERROR');
});

test('ScopeStore desfaz autorizacao e revogacao nao duraveis apos falha de persistencia', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'orion-e2-durability-'));
  t.after(async () => {
    await store.close();
    await fs.rm(directory, { recursive: true, force: true });
  });
  const workspace = path.join(directory, 'workspace');
  await fs.mkdir(workspace);
  const store = new ScopeStore({
    file: path.join(directory, 'scopes.json'),
    pathValidator: async candidate => fs.realpath(candidate)
  });
  await store.load();
  const persist = store._persist.bind(store);

  store._persist = async () => { throw new Error('falha de disco simulada'); };
  await assert.rejects(store.authorize({
    path: workspace, accessMode: 'read', authorizationOrigin: 'user-interface'
  }), /falha de disco simulada/);
  assert.equal(store.findAuthorized(workspace), null);
  assert.equal(store.getStatus().count, 0);
  assert.match(store.getStatus().error, /falha de disco simulada/);

  store.durabilityError = null;
  store._persist = persist;
  const scope = await store.authorize({
    path: workspace, accessMode: 'read', authorizationOrigin: 'user-interface'
  });
  store._persist = async () => { throw new Error('falha na revogacao'); };
  await assert.rejects(store.revoke(scope.id), /falha na revogacao/);
  assert.equal(store.get(scope.id).state, 'active');
});

test('normalizeBaseUrl rejeita alvos internos, loopback mascarado e metadata', () => {
  const provider = PROVIDERS.find(item => item.id === 'nvidia');
  for (const value of [
    'https://localhost./v1',
    'https://[::ffff:7f00:1]/v1',
    'https://10.0.0.5/v1',
    'https://192.168.1.10/v1',
    'https://169.254.169.254/v1'
  ]) {
    assert.throws(() => normalizeBaseUrl(value, provider, ''), /provedor remoto/, value);
  }
  assert.ok(normalizeBaseUrl('https://integrate.api.nvidia.com/v1', provider, ''));
});

test('McpHost redaciona stderr, logs e mensagens de erro do servidor', () => {
  const logs = [];
  const secret = 'Bearer nvapi-super-secreto-123 api_key=outro-segredo';
  const host = new McpHost({
    entry: process.execPath,
    cwd: ROOT,
    roots: [ROOT],
    logger: message => logs.push(String(message)),
    spawnProcess: () => { throw new Error('spawn nao utilizado neste teste'); }
  });
  host._log(secret);
  assert.equal(logs.join('\n').includes('nvapi-super-secreto-123'), false);
  assert.equal(logs.join('\n').includes('outro-segredo'), false);
  assert.match(logs.join('\n'), /\[REDACTED\]/);

  let rejected;
  const waiter = { timer: setTimeout(() => {}, 60000), reject: error => { rejected = error; } };
  host.pending.set(7, waiter);
  host._handleLine(JSON.stringify({ id: 7, error: { message: secret } }));
  assert.ok(rejected instanceof Error);
  assert.equal(rejected.message.includes('nvapi-super-secreto-123'), false);
  assert.equal(rejected.message.includes('outro-segredo'), false);
});

test('ToolBroker redaciona estado, logs e erros de atividade', () => {
  const logs = [];
  const secret = 'Bearer gsk_segredo_do_servidor token=abc123';
  const broker = new ToolBroker({
    accessPolicy: { validateMcpToolCall: () => {}, setRoots: () => {} },
    mcpEntry: process.execPath,
    mcpCwd: ROOT,
    hostFactory: () => ({}),
    logger: message => logs.push(String(message))
  });
  broker._log(secret);
  broker._setState('error', new Error(secret));
  assert.equal(logs.join('\n').includes('gsk_segredo_do_servidor'), false);
  assert.equal(logs.join('\n').includes('abc123'), false);
  assert.equal(broker.error.includes('gsk_segredo_do_servidor'), false);
  assert.match(broker.error, /\[REDACTED\]/);
});
