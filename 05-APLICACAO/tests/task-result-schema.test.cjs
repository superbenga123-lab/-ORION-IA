'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createTaskResult, updateTaskResult, TaskResultValidationError } = require('../../03-MOTOR-IA/freebeat-workflows/contracts/task-result-schema.cjs');

const NOW = '2026-12-07T12:00:00.000Z';
const OUTPUT = { id: 'asset-audio-0001', assetId: 'asset-audio-0001', kind: 'audio', name: 'music.mp3', mimeType: 'audio/mpeg', storageKey: 'owner/asset/content.mp3', sizeBytes: 1234, sha256: 'a'.repeat(64) };

test('cria job versionado em queued com timestamps', () => {
  const job = createTaskResult({ ownerId: 'local-user', now: NOW, request: { music: { mode: 'prompt' } } });
  assert.equal(job.schemaVersion, 1);
  assert.equal(job.status, 'queued');
  assert.equal(job.progress, 0);
  assert.equal(job.timestamps.createdAt, NOW);
  assert.deepEqual(job.outputs, []);
});

test('transições válidas mantêm progresso monotônico', () => {
  const queued = createTaskResult({ ownerId: 'local-user', now: NOW });
  const processing = updateTaskResult(queued, { status: 'processing', progress: 10 }, '2026-12-07T12:01:00.000Z');
  const partial = updateTaskResult(processing, { progress: 70, outputs: [OUTPUT] }, '2026-12-07T12:02:00.000Z');
  const complete = updateTaskResult(partial, { status: 'completed', progress: 100 }, '2026-12-07T12:03:00.000Z');
  assert.equal(complete.status, 'completed');
  assert.equal(complete.outputs[0].sha256, 'a'.repeat(64));
  assert.equal(complete.timestamps.startedAt, '2026-12-07T12:01:00.000Z');
  assert.equal(complete.timestamps.finishedAt, '2026-12-07T12:03:00.000Z');
});

test('rejeita regressão, transição terminal e caminhos inseguros', () => {
  const processing = updateTaskResult(createTaskResult({ ownerId: 'user-1' }), { status: 'processing', progress: 20 });
  assert.throws(() => updateTaskResult(processing, { progress: 19 }), TaskResultValidationError);
  const complete = updateTaskResult(processing, { status: 'completed', progress: 100 });
  assert.throws(() => updateTaskResult(complete, { status: 'processing' }), /Transição/);
  assert.throws(() => createTaskResult({ ownerId: 'user-1', outputs: [{ ...OUTPUT, storageKey: 'C:\\private\\file.mp3' }] }), /Chave de armazenamento/);
});

test('rejeita credenciais em payload do job', () => {
  assert.throws(() => createTaskResult({ ownerId: 'user-1', request: { provider: { apiKey: 'secret' } } }), error => error.code === 'CREDENTIAL_IN_PAYLOAD');
});
