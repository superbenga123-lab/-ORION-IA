'use strict';

const { EventEmitter } = require('node:events');
const {
  createMediaJob,
  validateCreateMediaJobRequest,
  digestMediaApproval,
  MediaContractError
} = require('./media-contracts.cjs');

class MediaPipelineError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'MediaPipelineError';
    this.code = code;
    this.status = status;
  }
}

function createMediaPipelineOrchestrator(options = {}) {
  const jobStore = options.jobStore;
  const providerRegistry = options.providerRegistry;
  const approvalGate = options.approvalGate;
  const now = typeof options.now === 'function' ? options.now : () => new Date().toISOString();
  if (!jobStore || typeof jobStore.create !== 'function' || typeof jobStore.get !== 'function' ||
      typeof jobStore.transition !== 'function' || typeof jobStore.list !== 'function' ||
      !providerRegistry || typeof providerRegistry.resolve !== 'function' ||
      typeof approvalGate !== 'function') {
    throw new TypeError('MediaPipelineOrchestrator requer store, registry e approvalGate.');
  }

  const events = new EventEmitter();
  const queue = [];
  const activeControllers = new Map();
  const consumedApprovalIds = new Set();
  let draining = false;
  let closed = false;

  function publish(event, job) {
    events.emit('job', Object.freeze({ event, job }));
  }

  async function submit(rawRequest, context = {}) {
    if (closed) throw new MediaPipelineError('ORCHESTRATOR_CLOSED', 'O orquestrador está encerrado.', 503);
    let request;
    try { request = validateCreateMediaJobRequest(rawRequest); }
    catch (error) {
      if (error instanceof MediaContractError) throw new MediaPipelineError(error.code, error.message, error.status);
      throw error;
    }
    const adapter = providerRegistry.resolve(request.type, request.providerId);
    const costEstimate = await adapter.estimateCost(request);
    let approval = null;
    if (adapter.requiresApproval) {
      const approvalDigest = digestMediaApproval({
        request,
        providerId: adapter.id,
        modelId: request.modelId,
        costEstimate
      });
      const decision = await approvalGate({
        operation: 'media-generation',
        approvalDigest,
        jobType: request.type,
        providerId: adapter.id,
        modelId: request.modelId,
        costEstimate,
        actor: context.actor || null
      });
      const validApprovalId = decision && typeof decision.approvalId === 'string' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(decision.approvalId);
      if (!decision || decision.approved !== true || decision.consumed !== true ||
          !validApprovalId || decision.approvalDigest !== approvalDigest ||
          decision.providerId !== adapter.id ||
          (decision.modelId || null) !== (request.modelId || null)) {
        throw new MediaPipelineError('APPROVAL_REQUIRED', 'A operação exige autorização de uso único vinculada ao pedido, provedor, modelo e custo aprovados.', 403);
      }
      if (consumedApprovalIds.has(decision.approvalId)) {
        throw new MediaPipelineError('APPROVAL_REPLAY', 'A autorização já foi utilizada e não pode ser reutilizada.', 409);
      }
      consumedApprovalIds.add(decision.approvalId);
      approval = {
        approvalId: decision.approvalId,
        digest: approvalDigest,
        providerId: adapter.id,
        modelId: request.modelId || null,
        costEstimate
      };
    }

    const job = createMediaJob({ ...request, providerId: adapter.id }, { now: now(), approval });
    const saved = jobStore.create(job);
    queue.push({ jobId: saved.jobId, adapter });
    publish('created', saved);
    void drainQueue();
    return saved;
  }

  async function drainQueue() {
    if (draining || closed) return;
    draining = true;
    try {
      while (queue.length && !closed) {
        const item = queue.shift();
        try { await runJob(item.jobId, item.adapter); }
        catch (error) { events.emit('fault', error); }
      }
    } finally {
      draining = false;
      if (queue.length && !closed) void drainQueue();
    }
  }

  async function runJob(jobId, adapter) {
    const initial = jobStore.get(jobId);
    if (!initial || initial.status !== 'queued') return;
    let job = jobStore.transition(jobId, 'processing', {
      provider: { id: adapter.id, modelId: initial.request.modelId || null }
    }, now());
    publish('updated', job);
    const controller = new AbortController();
    activeControllers.set(jobId, controller);
    try {
      const result = await adapter.execute(job, {
        signal: controller.signal,
        reportProgress: async progress => {
          if (!Number.isFinite(progress) || progress < 1 || progress > 99) {
            throw new MediaPipelineError('INVALID_PROGRESS', 'Progresso do adaptador inválido.', 502);
          }
          job = jobStore.transition(jobId, 'processing', { progress }, now());
          publish('updated', job);
          return job;
        }
      });
      if (!result || !Array.isArray(result.outputs) || result.outputs.length === 0) {
        throw new MediaPipelineError('OUTPUT_NOT_VALIDATED', 'O provedor não retornou arquivos finais validados.', 502);
      }
      job = jobStore.transition(jobId, 'completed', {
        provider: {
          id: adapter.id,
          modelId: typeof result.modelId === 'string' ? result.modelId : initial.request.modelId || null,
          taskId: typeof result.taskId === 'string' ? result.taskId : null
        },
        outputs: result.outputs
      }, now());
      publish('completed', job);
    } catch (error) {
      const code = typeof error.code === 'string' ? error.code.slice(0, 80) : 'MEDIA_PROVIDER_FAILED';
      const message = typeof error.publicMessage === 'string'
        ? error.publicMessage.slice(0, 500)
        : 'A operação de mídia falhou. Consulte o diagnóstico sanitizado do servidor.';
      try {
        job = jobStore.transition(jobId, 'failed', {
          error: { code, message, retryable: error.retryable === true }
        }, now());
        publish('failed', job);
      } catch (storeError) {
        events.emit('fault', storeError);
      }
      throw error;
    } finally {
      activeControllers.delete(jobId);
    }
  }

  function recover() {
    const jobs = jobStore.list({ limit: 500 });
    const summary = { queued: 0, interrupted: 0 };
    for (const job of jobs) {
      if (job.status === 'queued') {
        try {
          const adapter = providerRegistry.resolve(job.type, job.request.providerId);
          queue.push({ jobId: job.jobId, adapter });
          summary.queued += 1;
        } catch {
          jobStore.transition(job.jobId, 'failed', {
            error: {
              code: 'PROVIDER_UNAVAILABLE_AFTER_RESTART',
              message: 'O adaptador necessário não está disponível após reiniciar o processo.',
              retryable: false
            }
          }, now());
        }
      } else if (job.status === 'processing') {
        // A submissão remota pode ter sido aceita antes da queda: não repetir às cegas.
        jobStore.transition(job.jobId, 'failed', {
          error: {
            code: 'REMOTE_STATE_REQUIRES_RECONCILIATION',
            message: 'A execução foi interrompida. O estado remoto precisa ser reconciliado; não haverá reenvio automático.',
            retryable: false
          }
        }, now());
        summary.interrupted += 1;
      }
    }
    void drainQueue();
    return summary;
  }

  function get(jobId) { return jobStore.get(jobId); }
  function list(query) { return jobStore.list(query); }
  function subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('Listener inválido.');
    events.on('job', listener);
    return () => events.off('job', listener);
  }
  function close() {
    closed = true;
    queue.length = 0;
    for (const controller of activeControllers.values()) controller.abort();
    events.removeAllListeners();
  }

  return Object.freeze({ submit, get, list, recover, subscribe, close });
}

module.exports = { createMediaPipelineOrchestrator, MediaPipelineError };
