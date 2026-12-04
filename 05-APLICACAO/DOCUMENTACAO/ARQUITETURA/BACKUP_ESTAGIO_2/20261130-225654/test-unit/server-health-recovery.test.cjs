'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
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

function authenticatedFetch(state = { fail: false }) {
  return async (_url, options) => {
    if (!options.headers?.Authorization || state.fail) throw new TypeError('connection refused');
    return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
  };
}

function waitFor(check, timeoutMs = 2000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (check()) return resolve();
      if (Date.now() - started > timeoutMs) return reject(new Error('condicao nao atingida'));
      setTimeout(tick, 10);
    };
    tick();
  });
}

test('estados STARTING, RUNNING, STOPPING e STOPPED correspondem ao ciclo real', async () => {
  const states = [];
  const supervisor = new LocalServerSupervisor({
    root: ROOT, platform: 'linux', serverExe: SERVER,
    spawnProcess: () => fakeChild(),
    fetchImpl: authenticatedFetch(),
    onStateChange: event => states.push(event.state)
  });
  assert.equal(supervisor.state, 'STOPPED');
  await supervisor.connect(MODEL);
  assert.equal(supervisor.state, 'RUNNING');
  await supervisor.shutdown();
  assert.equal(supervisor.state, 'STOPPED');
  assert.deepEqual(states.slice(0, 4), ['STARTING', 'RUNNING', 'STOPPING', 'STOPPED']);
});

test('saida inesperada marca FAILED, nao RUNNING', async () => {
  const child = fakeChild();
  const supervisor = new LocalServerSupervisor({
    root: ROOT, platform: 'linux', serverExe: SERVER,
    spawnProcess: () => child,
    fetchImpl: authenticatedFetch()
  });
  await supervisor.connect(MODEL);
  child.exitCode = 1;
  child.emit('exit', 1, null);
  const health = await supervisor.healthInfo();
  assert.equal(health.state, 'FAILED');
  assert.equal(health.processActive, false);
  assert.equal(health.httpAvailable, false);
  assert.match(health.lastError, /inesperadamente/i);
});

test('health distingue processo ativo, HTTP disponivel, modelo carregado e inferencia pronta', async () => {
  const fetchState = { fail: false };
  const metrics = { memoryMb: 512, cpuPercent: 4, gpu: null };
  const supervisor = new LocalServerSupervisor({
    root: ROOT, platform: 'linux', serverExe: SERVER,
    spawnProcess: () => fakeChild(),
    fetchImpl: authenticatedFetch(fetchState),
    metricsProvider: () => metrics
  });
  await supervisor.connect(MODEL);
  const ready = await supervisor.healthInfo();
  assert.equal(ready.processActive, true);
  assert.equal(ready.httpAvailable, true);
  assert.equal(ready.modelLoaded, true);
  assert.equal(ready.inferenceReady, true);
  assert.equal(ready.bindAddress, '127.0.0.1');
  assert.equal(ready.port, 8081);
  assert.ok(ready.uptimeMs >= 0);
  assert.deepEqual(ready.metrics, metrics);

  fetchState.fail = true;
  const degraded = await supervisor.healthInfo();
  assert.equal(degraded.processActive, true);
  assert.equal(degraded.httpAvailable, false);
  assert.equal(degraded.modelLoaded, false);
  assert.equal(degraded.inferenceReady, false);
  assert.ok(degraded.lastHealthError);
  await supervisor.shutdown();
});

test('recuperacao controlada tenta novamente e exige resposta do catalogo e validacao de inferencia', async () => {
  let spawns = 0;
  let inferences = 0;
  const supervisor = new LocalServerSupervisor({
    root: ROOT, platform: 'linux', serverExe: SERVER,
    spawnProcess: () => {
      spawns += 1;
      if (spawns === 1) throw new Error('falha controlada na primeira tentativa');
      return fakeChild();
    },
    fetchImpl: authenticatedFetch(),
    maxRecoveryAttempts: 2,
    recoveryDelayMs: 1
  });
  const result = await supervisor.recover(MODEL, {
    validateInference: async sup => {
      inferences += 1;
      const status = await sup.status();
      return status.connected;
    }
  });
  assert.equal(result.recovered, true);
  assert.equal(result.attempts, 2);
  assert.equal(result.catalogResponded, true);
  assert.equal(result.inferenceValidated, true);
  assert.equal(inferences, 1);
  assert.equal(spawns, 2);
  assert.equal(supervisor.state, 'RUNNING');
  assert.equal(supervisor.recovery.attempts, 2);
  await supervisor.shutdown();
});

test('recuperacao para apos limite de tentativas e permanece FAILED', async () => {
  let spawns = 0;
  const supervisor = new LocalServerSupervisor({
    root: ROOT, platform: 'linux', serverExe: SERVER,
    spawnProcess: () => { spawns += 1; throw new Error('falha persistente controlada'); },
    fetchImpl: authenticatedFetch(),
    maxRecoveryAttempts: 2,
    recoveryDelayMs: 1
  });
  await assert.rejects(supervisor.recover(MODEL), /Falha na recuperacao apos 2 tentativas/);
  assert.equal(spawns, 2);
  assert.equal(supervisor.state, 'FAILED');
});

test('supervisor bloqueia nova inicializacao enquanto estado e STARTING sem startupPromise', async () => {
  const supervisor = new LocalServerSupervisor({
    root: ROOT, platform: 'linux', serverExe: SERVER,
    spawnProcess: () => fakeChild(),
    fetchImpl: authenticatedFetch()
  });
  await supervisor.connect(MODEL);
  supervisor.state = 'STARTING';
  await assert.rejects(supervisor.connect(MODEL), /inicializacao ou recuperacao em andamento/);
  supervisor.state = 'RUNNING';
  await supervisor.shutdown();
});

test('status expoe health sem esconder estado de transicao', async () => {
  const supervisor = new LocalServerSupervisor({
    root: ROOT, platform: 'linux', serverExe: SERVER,
    spawnProcess: () => fakeChild(),
    fetchImpl: authenticatedFetch()
  });
  const starting = supervisor.connect(MODEL);
  await waitFor(() => supervisor.startupPromise !== null);
  const status = await supervisor.status();
  assert.equal(status.state, 'STARTING');
  assert.equal(typeof status.health.lastCheckAt, 'number');
  await starting;
  await supervisor.shutdown();
});
