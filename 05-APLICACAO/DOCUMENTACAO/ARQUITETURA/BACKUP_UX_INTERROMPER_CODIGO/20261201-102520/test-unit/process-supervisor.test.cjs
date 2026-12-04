'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { LocalServerSupervisor } = require(path.resolve(__dirname, '..', '..', '..', '06-SERVIDOR-LOCAL', 'process-supervisor.cjs'));

const ROOT = 'D:\\ORION IA';
const SERVER = path.join(ROOT, '03-MOTOR-IA', 'llama.cpp', 'llama-b12681-bin-win-cpu-x64', 'llama-server.exe');
const MODEL = path.join(ROOT, '02-MODELOS', 'QWEN3-4B', 'gemma-3-1b-it-Q4_K_M.gguf');
const SECOND_MODEL = path.join(ROOT, '02-MODELOS', 'QWEN3-4B', 'Qwen3-4B-Q4_K_M.gguf');

function fakeChild() {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.exitCode = null;
  child.pid = 4242;
  child.killed = false;
  child.kill = () => {
    child.killed = true;
    process.nextTick(() => {
      child.exitCode = 0;
      child.emit('exit', 0, null);
    });
    return true;
  };
  return child;
}

function healthyFetch() {
  return async () => new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
}

test('supervisor injeta token somente no ambiente e nao nos argumentos ou logs', async () => {
  const child = fakeChild();
  const logs = [];
  let captured;
  const supervisor = new LocalServerSupervisor({
    root: ROOT, platform: 'linux',
    serverExe: SERVER,
    spawnProcess: (executable, args, options) => {
      captured = { executable, args, options };
      return child;
    },
    fetchImpl: async (url, options) => {
      if (!options.headers?.Authorization) throw new TypeError('connection refused');
      return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
    },
    logger: line => logs.push(line)
  });
  const result = await supervisor.connect(MODEL);
  assert.equal(result.connected, true);
  assert.equal(captured.executable, SERVER);
  assert.equal(captured.args.includes('--api-key'), false);
  assert.equal(captured.args.some(item => String(item).length === 64), false);
  assert.match(captured.options.env.LLAMA_API_KEY, /^[0-9a-f]{64}$/);
  assert.equal(logs.join('\n').includes(captured.options.env.LLAMA_API_KEY), false);
  assert.equal((await supervisor.status()).serverOwnedByApp, true);
  await supervisor.shutdown();
});

test('supervisor rejeita servidor preexistente sem autenticacao conhecida', async () => {
  let spawns = 0;
  const supervisor = new LocalServerSupervisor({
    root: ROOT, platform: 'linux',
    serverExe: SERVER,
    spawnProcess: () => { spawns += 1; return fakeChild(); },
    fetchImpl: async () => new Response('{}', { status: 401 })
  });
  await assert.rejects(supervisor.connect(MODEL), /nao sera utilizado nem encerrado/i);
  assert.equal(spawns, 0);
});

test('reconexao nao perde propriedade do processo proprio', async () => {
  const child = fakeChild();
  let probes = 0;
  const supervisor = new LocalServerSupervisor({
    root: ROOT, platform: 'linux',
    serverExe: SERVER,
    spawnProcess: () => child,
    fetchImpl: async (_url, options) => {
      if (!options.headers?.Authorization) {
        probes += 1;
        throw new TypeError('connection refused');
      }
      return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
    }
  });
  await supervisor.connect(MODEL);
  const second = await supervisor.connect(MODEL);
  assert.equal(second.attached, true);
  assert.equal(probes, 1);
  assert.equal((await supervisor.status()).serverOwnedByApp, true);
  await supervisor.shutdown();
});

test('shutdown sem processo proprio nao tenta encerrar servidor externo', async () => {
  const supervisor = new LocalServerSupervisor({
    root: ROOT, platform: 'linux',
    serverExe: SERVER,
    spawnProcess: () => { throw new Error('nao deveria iniciar'); },
    fetchImpl: async () => new Response('{}', { status: 401 })
  });
  assert.equal(await supervisor.shutdown(), false);
});

test('shutdown no Windows encerra a arvore e reconhece saida por sinal', async () => {
  const child = fakeChild();
  const calls = [];
  let killed = false;
  child.kill = () => { killed = true; return true; };
  const supervisor = new LocalServerSupervisor({
    root: ROOT,
    platform: 'win32',
    taskkillPath: process.execPath,
    serverExe: SERVER,
    spawnProcess: () => child,
    spawnSystem: (command, args, options) => {
      calls.push({ command, args, options });
      const killer = new EventEmitter();
      process.nextTick(() => {
        child.signalCode = 'SIGTERM';
        child.emit('exit', null, 'SIGTERM');
        killer.emit('close', 0);
      });
      return killer;
    },
    fetchImpl: async (_url, options) => {
      if (!options.headers?.Authorization) throw new TypeError('connection refused');
      return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
    }
  });
  await supervisor.connect(MODEL);
  assert.equal(await supervisor.shutdown(), true);
  assert.equal(killed, false);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, ['/PID', '4242', '/T', '/F']);
});

test('shutdown antes do inicio impede novo processo e rejeita connect', async () => {
  let spawns = 0;
  const supervisor = new LocalServerSupervisor({
    root: ROOT, platform: 'linux',
    serverExe: SERVER,
    spawnProcess: () => { spawns += 1; return fakeChild(); },
    fetchImpl: healthyFetch()
  });
  assert.equal(await supervisor.shutdown(), false);
  await assert.rejects(supervisor.connect(MODEL), /encerramento/);
  assert.equal(spawns, 0);
});

test('supervisor valida o modelo e inicia sem configuracao MCP embutida', async () => {
  let captured;
  const supervisor = new LocalServerSupervisor({
    root: ROOT,
    serverExe: SERVER,
    spawnProcess: (executable, args, options) => {
      captured = { executable, args, options };
      return fakeChild();
    },
    fetchImpl: authenticatedFetch()
  });
  await assert.rejects(supervisor.connect(path.join(ROOT, 'inexistente.gguf')), /Modelo/);
  await supervisor.connect(MODEL);
  assert.equal(captured.args.includes('--mcp-servers-config'), false);
  assert.equal(captured.args.some(item => String(item).includes('mcp-filesystem')), false);
  assert.equal(fs.existsSync(SERVER), true);
  await supervisor.shutdown();
});

function authenticatedFetch() {
  return async (_url, options) => {
    if (!options.headers?.Authorization) throw new TypeError('connection refused');
    return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
  };
}

async function waitFor(check, timeoutMs = 2000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('condicao nao atingida');
}

test('suspender para a nuvem encerra o processo e bloqueia start tardio ate retomar', async () => {
  const children = [];
  const supervisor = new LocalServerSupervisor({
    root: ROOT,
    platform: 'linux',
    serverExe: SERVER,
    spawnProcess: () => {
      const child = fakeChild();
      children.push(child);
      return child;
    },
    fetchImpl: authenticatedFetch()
  });
  await supervisor.connect(MODEL);
  assert.equal(children.length, 1);

  assert.equal(await supervisor.suspendForCloud(), true);
  assert.equal(children[0].killed, true);
  assert.equal((await supervisor.status()).serverOwnedByApp, false);
  await assert.rejects(supervisor.connect(MODEL), /suspenso/);
  assert.equal(children.length, 1);

  assert.equal(supervisor.resumeLocal(), true);
  await supervisor.connect(MODEL);
  assert.equal(children.length, 2);
  await supervisor.shutdown();
});

test('suspensao durante a inicializacao impede processo conectado tardio', async () => {
  let resolveHealth;
  const health = new Promise(resolve => { resolveHealth = resolve; });
  let spawns = 0;
  const child = fakeChild();
  const supervisor = new LocalServerSupervisor({
    root: ROOT,
    platform: 'linux',
    serverExe: SERVER,
    spawnProcess: () => { spawns += 1; return child; },
    fetchImpl: async (_url, options) => {
      if (!options.headers?.Authorization) throw new TypeError('connection refused');
      return health;
    }
  });

  const connecting = supervisor.connect(MODEL);
  await waitFor(() => spawns === 1);
  const suspending = supervisor.suspendForCloud();
  resolveHealth(new Response(JSON.stringify({ status: 'ok' }), { status: 200 }));

  await assert.rejects(connecting, /suspenso|encerrou/);
  await suspending;
  assert.equal(child.killed, true);
  assert.equal((await supervisor.status()).serverOwnedByApp, false);
});

test('duas solicitacoes do mesmo modelo compartilham uma unica inicializacao', async () => {
  let resolveHealth;
  const health = new Promise(resolve => { resolveHealth = resolve; });
  let spawns = 0;
  const supervisor = new LocalServerSupervisor({
    root: ROOT,
    platform: 'linux',
    serverExe: SERVER,
    spawnProcess: () => { spawns += 1; return fakeChild(); },
    fetchImpl: async (_url, options) => {
      if (!options.headers?.Authorization) throw new TypeError('connection refused');
      return health;
    }
  });

  const first = supervisor.connect(MODEL);
  await waitFor(() => spawns === 1);
  const second = supervisor.connect(MODEL);
  await waitFor(() => spawns === 1);
  resolveHealth(new Response(JSON.stringify({ status: 'ok' }), { status: 200 }));
  const [a, b] = await Promise.all([first, second]);
  assert.equal(spawns, 1);
  assert.equal(a.connected, true);
  assert.equal(b.connected, true);
  assert.equal((await supervisor.status()).loadedModelPath, MODEL);
  await supervisor.shutdown();
});

test('solicitacao de outro modelo durante startup e rejeitada explicitamente', async () => {
  let resolveHealth;
  const health = new Promise(resolve => { resolveHealth = resolve; });
  let spawns = 0;
  const supervisor = new LocalServerSupervisor({
    root: ROOT,
    platform: 'linux',
    serverExe: SERVER,
    spawnProcess: () => { spawns += 1; return fakeChild(); },
    fetchImpl: async (_url, options) => {
      if (!options.headers?.Authorization) throw new TypeError('connection refused');
      return health;
    }
  });

  const first = supervisor.connect(MODEL);
  await waitFor(() => spawns === 1);
  await assert.rejects(
    supervisor.connect(SECOND_MODEL),
    /outro modelo em andamento/
  );
  resolveHealth(new Response(JSON.stringify({ status: 'ok' }), { status: 200 }));
  await first;
  assert.equal(spawns, 1);
  assert.equal((await supervisor.status()).loadedModelPath, MODEL);
  await supervisor.shutdown();
});

test('status expõe o modelo efetivamente carregado apos a troca', async () => {
  const supervisor = new LocalServerSupervisor({
    root: ROOT,
    platform: 'linux',
    serverExe: SERVER,
    spawnProcess: () => fakeChild(),
    fetchImpl: authenticatedFetch()
  });

  await supervisor.connect(MODEL);
  assert.equal((await supervisor.status()).loadedModelPath, MODEL);
  assert.equal((await supervisor.status()).startingModelPath, null);

  await supervisor.stopOwned();
  await supervisor.connect(SECOND_MODEL);
  const status = await supervisor.status();
  assert.equal(status.loadedModelPath, SECOND_MODEL);
  assert.equal(status.modelPath, SECOND_MODEL);
  await supervisor.shutdown();
});
