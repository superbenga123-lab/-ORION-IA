'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const {
  createMediaJob, transitionMediaJob, validateCreateMediaJobRequest, digestMediaRequest, digestMediaApproval
} = require('../services/media/media-contracts.cjs');
const { createMediaJobStore } = require('../services/media/media-job-store.cjs');
const { createMediaProviderRegistry } = require('../services/media/media-provider-registry.cjs');
const { createMediaPipelineOrchestrator } = require('../services/media/media-pipeline-orchestrator.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-media-foundation-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const jsonStore = {
    read(file, fallback) {
      try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
      catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
    },
    write(file, value) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(value), { mode: 0o600 });
    }
  };
  return { root, jobStore: createMediaJobStore({ jsonStore, root }) };
}

function validatedOutput() {
  return {
    assetId: crypto.randomUUID(),
    kind: 'audio',
    mimeType: 'audio/mpeg',
    sizeBytes: 2048,
    sha256: 'a'.repeat(64),
    validated: true,
    fileName: 'result.mp3'
  };
}

test('contrato aceita solicitação tipada e rejeita campo desconhecido', () => {
  const request = validateCreateMediaJobRequest({ type: 'music.create', prompt: 'Instrumental' });
  assert.equal(request.type, 'music.create');
  assert.equal(request.numberOfOutputs, 1);
  assert.throws(() => validateCreateMediaJobRequest({ type: 'music.create', shell: 'rm -rf' }), /Campo não permitido/);
});

test('contrato impede credenciais em metadados de mídia', () => {
  assert.throws(() => validateCreateMediaJobRequest({
    type: 'music.create',
    parameters: { headers: { Authorization: 'Bearer secret' } }
  }), error => error.code === 'SECRET_IN_REQUEST');
});

test('digest de aprovação vincula pedido, provedor, modelo e custo', () => {
  const request = { type: 'music.create', prompt: 'teste' };
  const a = { request, providerId: 'fixture', modelId: 'model-a', costEstimate: { amount: 0.1, currency: 'USD' } };
  const b = { ...a, costEstimate: { currency: 'USD', amount: 0.1 } };
  assert.equal(digestMediaRequest(request), digestMediaRequest({ ...request, prompt: ' teste ' }));
  assert.equal(digestMediaApproval(a), digestMediaApproval(b));
  assert.notEqual(digestMediaApproval(a), digestMediaApproval({ ...a, providerId: 'other' }));
  assert.notEqual(digestMediaApproval(a), digestMediaApproval({ ...a, modelId: 'model-b' }));
  assert.notEqual(digestMediaApproval(a), digestMediaApproval({ ...a, costEstimate: { amount: 0.2, currency: 'USD' } }));
});

test('job exige output com hash e validação antes de concluir', () => {
  const queued = createMediaJob({ type: 'music.create', prompt: 'teste' });
  const processing = transitionMediaJob(queued, 'processing', { provider: { id: 'fixture' } });
  assert.throws(() => transitionMediaJob(processing, 'completed', {
    outputs: [{ ...validatedOutput(), validated: false }]
  }), /validação técnica/);
  const completed = transitionMediaJob(processing, 'completed', { outputs: [validatedOutput()] });
  assert.equal(completed.status, 'completed');
  assert.equal(completed.progress, 100);
  assert.throws(() => transitionMediaJob(completed, 'failed', {
    error: { code: 'X', message: 'x' }
  }), /Transição inválida/);
});

test('job store persiste registro e bloqueia identificador fora do formato', t => {
  const { jobStore } = fixture(t);
  const job = createMediaJob({ type: 'video.performance', prompt: 'personagem' });
  jobStore.create(job);
  assert.equal(jobStore.get(job.jobId).jobId, job.jobId);
  assert.equal(jobStore.list().length, 1);
  assert.throws(() => jobStore.get('../../secrets'), /Identificador de job inválido/);
});

test('registry não anuncia adaptadores ausentes e resolve por capacidade', () => {
  const registry = createMediaProviderRegistry();
  assert.deepEqual(registry.list(), []);
  registry.register({
    id: 'fixture',
    name: 'Fixture',
    jobTypes: ['music.create'],
    execute: async () => ({ outputs: [validatedOutput()] })
  });
  assert.equal(registry.resolve('music.create').id, 'fixture');
  assert.throws(() => registry.resolve('video.music'), error => error.code === 'PROVIDER_NOT_CONFIGURED');
});

test('orquestrador rejeita booleano sem grant one-shot antes de enfileirar', async t => {
  const { jobStore } = fixture(t);
  const registry = createMediaProviderRegistry([{
    id: 'fixture',
    jobTypes: ['music.create'],
    execute: async () => ({ outputs: [validatedOutput()] })
  }]);
  const orchestrator = createMediaPipelineOrchestrator({
    jobStore,
    providerRegistry: registry,
    approvalGate: async () => ({ approved: true })
  });
  await assert.rejects(
    orchestrator.submit({ type: 'music.create', prompt: 'teste' }),
    error => error.code === 'APPROVAL_REQUIRED'
  );
  assert.equal(orchestrator.list().length, 0);
  orchestrator.close();
});

test('orquestrador processa fixture aprovada e persiste output validado', async t => {
  const { jobStore } = fixture(t);
  const request = { type: 'music.create', prompt: 'teste' };
  const registry = createMediaProviderRegistry([{
    id: 'fixture',
    jobTypes: ['music.create'],
    execute: async (_job, context) => {
      await context.reportProgress(45);
      return { outputs: [validatedOutput()], taskId: 'fixture-task' };
    }
  }]);
  const approvalId = require('node:crypto').randomUUID();
  const orchestrator = createMediaPipelineOrchestrator({
    jobStore,
    providerRegistry: registry,
    approvalGate: async input => ({
      approved: true,
      consumed: true,
      approvalId,
      approvalDigest: digestMediaApproval({
        request,
        providerId: 'fixture',
        modelId: request.modelId || null,
        costEstimate: null
      }),
      providerId: input.providerId,
      modelId: input.modelId || null
    })
  });
  const submitted = await orchestrator.submit(request);
  assert.equal(submitted.status, 'queued');
  let final = submitted;
  for (let attempt = 0; attempt < 100 && final.status !== 'completed' && final.status !== 'failed'; attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 5));
    final = orchestrator.get(submitted.jobId);
  }
  assert.equal(final.status, 'completed');
  assert.equal(final.outputs.length, 1);
  assert.equal(final.provider.taskId, 'fixture-task');
  assert.equal(final.approval.approvalId, approvalId);
  await assert.rejects(orchestrator.submit(request), error => error.code === 'APPROVAL_REPLAY');
  orchestrator.close();
});
