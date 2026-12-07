'use strict';

// FASE 0 do Media Core: contratos, projeto, fila persistente e fachada IPC.
// Nenhum teste gasta credito, instala algo ou chama rede. O store JSON real e
// usado em diretorio temporario para provar atomicidade e reabertura.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { JsonStore } = require('../services/json-store.cjs');
const { createMediaCore } = require('../services/media/media-core.cjs');
const { createIpcRegistrar, ALLOWED_CHANNELS } = require('../../01-INTERFACE/src/main/services/media-ipc.cjs');

function workspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-media-'));
  const store = new JsonStore({ root });
  return { root, store };
}

function coreFor(ctx, options = {}) {
  return createMediaCore({ store: ctx.store, dataRoot: ctx.root, ...options });
}

test('projeto de midia e criado, persistido e reaberto com o mesmo estado', () => {
  const ctx = workspace();
  const core = coreFor(ctx);
  const created = core.dispatch('project.create', { name: 'Clipe — Noite de Verão' });
  assert.equal(created.ok, true);
  assert.match(created.data.id, /^prj_/);
  assert.equal(created.data.state, 'draft');
  assert.equal(created.data.budget.limitUsd, 25);
  assert.ok(fs.existsSync(path.join(ctx.root, 'media', 'projects', created.data.id, 'project.json')));

  const reopened = coreFor(ctx);
  const loaded = reopened.dispatch('project.get', { projectId: created.data.id });
  assert.equal(loaded.ok, true);
  assert.equal(loaded.data.name, 'Clipe — Noite de Verão');
  const list = reopened.dispatch('project.list', {});
  assert.equal(list.data.length, 1);
});

test('entrada invalida de projeto e recusada sem gravar nada', () => {
  const ctx = workspace();
  const core = coreFor(ctx);
  assert.equal(core.dispatch('project.create', { name: '   ' }).error.code, 'INVALID_FIELD');
  assert.equal(core.dispatch('project.create', { name: 'x'.repeat(200) }).error.code, 'INVALID_FIELD');
  assert.equal(core.dispatch('project.create', { name: 'ok', budget: { limitUsd: -5 } }).error.code, 'INVALID_FIELD');
  assert.equal(core.dispatch('project.create', 'texto').error.code, 'INVALID_PAYLOAD');
  assert.equal(core.dispatch('project.get', { projectId: '../../etc/passwd' }).error.code, 'INVALID_PROJECT_ID');
  assert.equal(core.dispatch('project.list', {}).data.length, 0);
});

test('job pago e bloqueado antes de qualquer chamada externa', () => {
  const ctx = workspace();
  const core = coreFor(ctx);
  const project = core.dispatch('project.create', { name: 'Clipe' }).data;
  const result = core.dispatch('job.create', {
    projectId: project.id,
    kind: 'video.scene.generate',
    request: { prompt: 'cena', durationSec: 10 }
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'MEDIA_APPROVAL_REQUIRED');
  assert.deepEqual(core.dispatch('job.list', { projectId: project.id }).data, []);
});

test('job local executa com handler registrado e publica eventos na ordem do disco', async () => {
  const ctx = workspace();
  const core = coreFor(ctx);
  const project = core.dispatch('project.create', { name: 'Analise' }).data;
  const seen = [];
  core.subscribe((event) => seen.push(event.type + ':' + event.sequence));
  core.jobs.registerHandler('audio.analyze', async ({ reportProgress }) => {
    reportProgress(0.5);
    return { artifacts: [{ kind: 'report', name: 'analysis.json' }] };
  });
  const job = core.dispatch('job.create', { projectId: project.id, kind: 'audio.analyze', request: {} }).data;
  core.jobs.start(project.id, job.id);
  await new Promise((resolve) => setTimeout(resolve, 60));
  const finished = core.dispatch('job.get', { projectId: project.id, jobId: job.id }).data;
  assert.equal(finished.state, 'succeeded');
  assert.equal(finished.progress, 1);
  assert.equal(finished.artifacts.length, 1);
  assert.deepEqual(seen.slice(0, 3).map((item) => item.split(':')[0]), ['job.created', 'job.started', 'job.progress']);
  assert.ok(seen.some((entry) => entry.startsWith('job.succeeded')));
  assert.equal(core.dispatch('job.stats', { projectId: project.id }).data.byState.succeeded, 1);
});

test('job sem executor falha de forma auditavel em vez de ficar preso', async () => {
  const ctx = workspace();
  const core = coreFor(ctx);
  const project = core.dispatch('project.create', { name: 'Sem handler' }).data;
  const job = core.dispatch('job.create', { projectId: project.id, kind: 'media.probe', request: {} }).data;
  core.jobs.start(project.id, job.id);
  await new Promise((resolve) => setTimeout(resolve, 40));
  const finished = core.dispatch('job.get', { projectId: project.id, jobId: job.id }).data;
  assert.equal(finished.state, 'failed');
  assert.equal(finished.error.code, 'NO_HANDLER');
});

test('job interrompido volta para a fila no reinicio', async () => {
  const ctx = workspace();
  const core = coreFor(ctx);
  const project = core.dispatch('project.create', { name: 'Retomada' }).data;
  const job = core.dispatch('job.create', { projectId: project.id, kind: 'audio.analyze', request: {} }).data;
  const file = path.join(ctx.root, 'media', 'projects', project.id, 'jobs', job.id + '.json');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...raw, state: 'running', attempts: 1, startedAt: new Date().toISOString() }));

  const reopened = coreFor(ctx);
  reopened.jobs.registerHandler('audio.analyze', async () => ({ artifacts: [] }));
  const resumed = reopened.jobs.resumePending();
  assert.ok(resumed >= 1);
  await new Promise((resolve) => setTimeout(resolve, 80));
  const after = reopened.dispatch('job.get', { projectId: project.id, jobId: job.id }).data;
  assert.equal(after.state, 'succeeded');
  assert.equal(after.attempts, 2);
});

test('cancelar job na fila encerra sem executar e retry reenfileira', async () => {
  const ctx = workspace();
  const core = coreFor(ctx);
  const project = core.dispatch('project.create', { name: 'Cancelamento' }).data;
  let ran = 0;
  core.jobs.registerHandler('audio.analyze', async () => { ran += 1; return { artifacts: [] }; });
  const job = core.dispatch('job.create', { projectId: project.id, kind: 'audio.analyze', request: {} }).data;
  const cancelled = core.dispatch('job.cancel', { projectId: project.id, jobId: job.id }).data;
  assert.equal(cancelled.state, 'cancelled');
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(ran, 0);
  const retried = core.dispatch('job.retry', { projectId: project.id, jobId: job.id }).data;
  assert.equal(retried.state, 'queued');
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(core.dispatch('job.get', { projectId: project.id, jobId: job.id }).data.state, 'succeeded');
  assert.equal(ran, 1);
});

test('chave de idempotencia nao cria job duplicado', () => {
  const ctx = workspace();
  const core = coreFor(ctx);
  const project = core.dispatch('project.create', { name: 'Idempotencia' }).data;
  const first = core.dispatch('job.create', { projectId: project.id, kind: 'media.probe', request: { a: 1 }, idempotencyKey: 'k1' }).data;
  const second = core.dispatch('job.create', { projectId: project.id, kind: 'media.probe', request: { a: 1 }, idempotencyKey: 'k1' }).data;
  assert.equal(first.id, second.id);
  assert.equal(core.dispatch('job.list', { projectId: project.id }).data.length, 1);
});

test('projeto arquivado recusa novos jobs', () => {
  const ctx = workspace();
  const core = coreFor(ctx);
  const project = core.dispatch('project.create', { name: 'Arquivado' }).data;
  core.dispatch('project.archive', { projectId: project.id });
  const result = core.dispatch('job.create', { projectId: project.id, kind: 'media.probe', request: {} });
  assert.equal(result.error.code, 'PROJECT_ARCHIVED');
});

test('mensagem de erro nao vaza caminho, URL nem chave', () => {
  const ctx = workspace();
  const core = coreFor(ctx);
  core.jobs.registerHandler('audio.analyze', async () => {
    throw new Error('falhou em C:\\Users\\ana\\segredo.mp3 e https://api.exemplo.com/v1?key=sk-abcdef123456');
  });
  const project = core.dispatch('project.create', { name: 'Erro' }).data;
  const job = core.dispatch('job.create', { projectId: project.id, kind: 'audio.analyze', request: {} }).data;
  core.jobs.start(project.id, job.id);
  return new Promise((resolve) => setTimeout(resolve, 60)).then(() => {
    const finished = core.dispatch('job.get', { projectId: project.id, jobId: job.id }).data;
    assert.equal(finished.state, 'failed');
    assert.doesNotMatch(finished.error.message, /C:\\Users/);
    assert.doesNotMatch(finished.error.message, /api\.exemplo/);
    assert.doesNotMatch(finished.error.message, /sk-abcdef/);
  });
});

test('registro IPC expoe apenas canais permitidos e devolve envelope', async () => {
  const ctx = workspace();
  const core = coreFor(ctx);
  const handlers = new Map();
  const ipcMain = { handle: (channel, fn) => handlers.set(channel, fn) };
  const registrar = createIpcRegistrar({ ipcMain, mediaCore: core, assertTrusted: () => true });
  assert.equal(handlerCount(handlers), ALLOWED_CHANNELS.length);
  assert.ok(registrar.channels.every((channel) => channel.startsWith('orion:media:')));
  const created = await handlers.get('orion:media:project:create')({}, { name: 'IPC' });
  assert.equal(created.ok, true);
  const listed = await handlers.get('orion:media:project:list')({}, {});
  assert.equal(listed.data.length, 1);
  const blocked = await handlers.get('orion:media:job:create')({}, {
    projectId: created.data.id, kind: 'music.generate', request: {}
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, 'MEDIA_APPROVAL_REQUIRED');
});

test('registro IPC recusa remetente nao confiavel', async () => {
  const ctx = workspace();
  const core = coreFor(ctx);
  const handlers = new Map();
  createIpcRegistrar({
    ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
    mediaCore: core,
    assertTrusted: () => { throw new Error('janela nao autorizada'); }
  });
  const handler = handlers.get('orion:media:project:list');
  await assert.rejects(() => handler({}, {}), /janela nao autorizada/);
});

test('canal desconhecido nao registra e fachada recusa canal arbitrario', () => {
  const ctx = workspace();
  const core = coreFor(ctx);
  const handlers = new Map();
  createIpcRegistrar({ ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) }, mediaCore: core });
  assert.equal(handlers.has('orion:media:shell'), false);
  assert.equal(core.dispatch('job.execute-anything', {}).error.code, 'UNKNOWN_CHANNEL');
});

function handlerCount(map) {
  let count = 0;
  for (const key of map.keys()) if (key.startsWith('orion:media:')) count += 1;
  return count;
}
