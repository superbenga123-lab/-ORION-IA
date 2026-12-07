'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { MediaPipelineOrchestrator, normalizeRequest } = require('../services/media-pipeline-orchestrator.cjs');
const { createTaskResult, updateTaskResult } = require('../../03-MOTOR-IA/freebeat-workflows/contracts/task-result-schema.cjs');

function fixture(providers) {
  const jobs = new Map();
  const jobStore = {
    create(job) { jobs.set(job.jobId, job); return job; },
    get(id, owner) { const job = jobs.get(id); return job && job.ownerId === owner ? job : null; },
    update(id, owner, patch) { const job = this.get(id, owner); if (!job) return null; const next = updateTaskResult(job, patch); jobs.set(id, next); return next; },
    list(owner) { return [...jobs.values()].filter(job => job.ownerId === owner); },
    findByIdempotencyKey(owner, key) { return [...jobs.values()].find(job => job.ownerId === owner && job.idempotencyKey === key) || null; },
    listRecoverable() { return [...jobs.values()].filter(job => ['queued','processing'].includes(job.status)); }
  };
  const assets = new Map();
  const assetStore = {
    async get(id, owner) { const item = assets.get(id); return item && item.ownerId === owner ? item : null; },
    async readBuffer(id, owner) { return { asset: await this.get(id, owner), buffer: Buffer.from('validated') }; },
    add(kind) {
      const item = { assetId: `asset-${kind}-000001`, ownerId: 'user-a', kind, name: `${kind}.bin`, mimeType: kind === 'audio' ? 'audio/mpeg' : kind === 'image' ? 'image/png' : 'video/mp4', storageKey: `owner/${kind}/content.bin`, sizeBytes: 12, sha256: 'a'.repeat(64) };
      assets.set(item.assetId, item);
      return item;
    }
  };
  return { jobs, jobStore, assetStore, orchestrator: new MediaPipelineOrchestrator({ jobStore, assetStore, providers }) };
}

test('executa pipeline, valida asset ingerido e finaliza job', async () => {
  let context;
  const f = fixture({
    async generateMusic(_payload, ctx) { context = ctx; return [f.assetStore.add('audio')]; },
    async generateImage() { return [f.assetStore.add('image')]; },
    async generateVideo() { return [f.assetStore.add('video')]; }
  });
  const job = await f.orchestrator.submit({
    ownerId: 'user-a',
    idempotencyKey: 'music-video-0001',
    request: { music: { mode: 'prompt', prompt: 'Gospel enérgico' }, character: { mode: 'generate', prompt: 'personagem com roupa azul' }, video: { mode: 'performance' } }
  });
  await f.orchestrator.waitForIdle();
  const result = await f.orchestrator.getJob(job.jobId, 'user-a');
  assert.equal(result.status, 'completed');
  assert.equal(result.progress, 100);
  assert.deepEqual(result.outputs.map(item => item.kind), ['audio', 'image', 'video']);
  assert.equal(context.ownerId, 'user-a');
});

test('bloqueia tags estruturadas românticas/melancólicas e isola jobs', async () => {
  const f = fixture({
    async generateMusic() { throw new Error('não deve executar'); },
    async generateImage() { throw new Error('não deve executar'); },
    async generateVideo() { throw new Error('não deve executar'); }
  });
  await assert.rejects(f.orchestrator.submit({ ownerId: 'user-a', request: { music: { mode: 'instrumental', options: { mood: 'romântico' } } } }), /não aceita tags/);
  const job = await f.orchestrator.submit({ ownerId: 'user-a', request: { music: { mode: 'instrumental' } } });
  assert.equal(await f.orchestrator.getJob(job.jobId, 'user-b'), null);
  await f.orchestrator.waitForIdle();
  assert.equal((await f.orchestrator.getJob(job.jobId, 'user-a')).status, 'failed');
});

test('aceita letra multilinha sem aceitar controles invisíveis perigosos', () => {
  const request = normalizeRequest({
    music: { mode: 'lyrics', lyrics: 'Primeira linha\\nSegunda linha\\nRefrão' }
  });
  assert.equal(request.music.lyrics, 'Primeira linha\\nSegunda linha\\nRefrão');
  assert.throws(() => normalizeRequest({
    music: { mode: 'lyrics', lyrics: 'Letra\\u0000inválida' }
  }), /Letra inválido/);
});
