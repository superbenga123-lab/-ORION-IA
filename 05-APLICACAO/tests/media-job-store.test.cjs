'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { MediaJobStore } = require('../services/media-job-store.cjs');
const { createTaskResult } = require('../../03-MOTOR-IA/freebeat-workflows/contracts/task-result-schema.cjs');

test('persiste jobs, aplica idempotência e isola consulta por proprietário', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'orion-jobs-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = new MediaJobStore({ file: path.join(root, 'jobs.json') });
  const job = createTaskResult({ ownerId: 'user-a', idempotencyKey: 'media-task-0001', request: { music: { mode: 'prompt', prompt: 'upbeat' } } });
  const saved = store.create(job);
  assert.equal(saved.jobId, job.jobId);
  const retry = createTaskResult({
    ownerId: 'user-a',
    idempotencyKey: 'media-task-0001',
    request: { music: { mode: 'prompt', prompt: 'upbeat' } }
  });
  assert.notEqual(retry.jobId, job.jobId);
  assert.equal(store.create(retry).jobId, job.jobId);
  assert.equal(store.get(job.jobId, 'user-b'), null);
  assert.equal(store.findByIdempotencyKey('user-a', 'media-task-0001').jobId, job.jobId);
  assert.equal(store.list('user-a').length, 1);
  assert.equal(store.list('user-b').length, 0);
});
