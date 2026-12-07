'use strict';

// MediaJobService (D-03) — fila persistente do Media Core.
//
// Invariantes da Fase 0:
//  - o job e gravado ANTES de qualquer execucao;
//  - job pago (musica/imagem/video/lipsync) e recusado com MEDIA_APPROVAL_REQUIRED
//    porque ainda nao existe UserApprovalService;
//  - job interrompido volta para a fila no proximo boot (resumePending);
//  - concorrencia 1 por padrao; nada roda em paralelo sem configuracao;
//  - nenhum erro de handler derruba o processo: vira estado `failed` auditavel.
//
// Persistencia:
//   <root>/projects/<projectId>/jobs/<jobId>.json
//   <root>/projects/<projectId>/jobs/index.json

const path = require('node:path');

const {
  SCHEMA_VERSION,
  LIMITS,
  MediaError,
  fail,
  isPlainObject,
  createId,
  isId,
  validateJobRequest,
  normalizeJob,
  isPaidKind,
  isTerminal,
  safeErrorMessage
} = require('./validation.cjs');

const RETRY_DELAYS_MS = [2000, 8000, 30000];

function nowIso(now) {
  const value = now();
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : new Date().toISOString();
}

class MediaJobService {
  constructor(options = {}) {
    if (!options || typeof options.store !== 'object' || !options.store) {
      throw new MediaError('MediaJobService exige um store JSON.', 'INVALID_STORE');
    }
    if (typeof options.root !== 'string' || !path.isAbsolute(options.root)) {
      throw new MediaError('MediaJobService exige raiz absoluta.', 'INVALID_ROOT');
    }
    if (typeof options.projects !== 'object' || !options.projects || typeof options.projects.require !== 'function') {
      throw new MediaError('MediaJobService exige MediaProjectService.', 'INVALID_PROJECTS');
    }
    this.store = options.store;
    this.root = path.resolve(options.root);
    this.projects = options.projects;
    this.events = options.events || null;
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.now = typeof options.now === 'function' ? options.now : () => new Date();
    this.randomUUID = typeof options.randomUUID === 'function' ? options.randomUUID : undefined;
    this.maxConcurrent = Number.isSafeInteger(options.maxConcurrent) && options.maxConcurrent > 0
      ? Math.min(options.maxConcurrent, 4) : 1;
    this.handlers = new Map();
    this._active = new Map();
    this._queue = [];
    this._running = 0;
    this._initialized = false;
    this._draining = false;
  }

  registerHandler(kind, handler) {
    if (typeof kind !== 'string' || !kind) throw new MediaError('Tipo de job invalido.', 'UNKNOWN_JOB_KIND');
    if (typeof handler !== 'function') throw new MediaError('Handler de job invalido.', 'INVALID_HANDLER');
    this.handlers.set(kind, handler);
    return () => { if (this.handlers.get(kind) === handler) this.handlers.delete(kind); };
  }

  hasHandler(kind) {
    return this.handlers.has(kind);
  }

  initialize() {
    this._initialized = true;
    return { root: this.root, ready: true, resumed: this.resumePending() };
  }

  _ensureReady() {
    if (!this._initialized) this.initialize();
  }

  _projectDir(projectId) {
    if (!isId(projectId, 'prj_')) fail('Projeto do job invalido.', 'INVALID_PROJECT_ID');
    return path.join(this.root, 'projects', projectId, 'jobs');
  }

  _jobFile(projectId, jobId) {
    if (!isId(jobId, 'job_')) fail('Identificador de job invalido.', 'INVALID_JOB_ID');
    return path.join(this._projectDir(projectId), jobId + '.json');
  }

  _indexFile(projectId) {
    return path.join(this._projectDir(projectId), 'index.json');
  }

  _readIndex(projectId) {
    const raw = this.store.read(this._indexFile(projectId), null);
    const entries = isPlainObject(raw) && Array.isArray(raw.entries) ? raw.entries : [];
    return entries.filter((entry) => isPlainObject(entry) && isId(entry.id, 'job_'));
  }

  _writeIndex(projectId, entries) {
    const unique = [];
    const seen = new Set();
    for (const entry of entries) {
      if (!entry || seen.has(entry.id)) continue;
      seen.add(entry.id);
      unique.push({
        id: entry.id,
        kind: String(entry.kind || '').slice(0, 60),
        state: String(entry.state || 'queued').slice(0, 24),
        createdAt: String(entry.createdAt || ''),
        updatedAt: String(entry.updatedAt || entry.createdAt || '')
      });
      if (unique.length >= LIMITS.jobsPerProject) break;
    }
    this.store.write(this._indexFile(projectId), { schemaVersion: SCHEMA_VERSION, entries: unique });
  }

  _touchIndex(job) {
    const entries = this._readIndex(job.projectId).filter((entry) => entry.id !== job.id);
    entries.unshift({ ...job, updatedAt: job.finishedAt || job.startedAt || job.createdAt });
    this._writeIndex(job.projectId, entries);
  }

  _persist(job) {
    const normalized = normalizeJob(job);
    if (!normalized) fail('Job invalido para gravacao.', 'INVALID_JOB');
    this.store.write(this._jobFile(normalized.projectId, normalized.id), normalized);
    this._touchIndex(normalized);
    return normalized;
  }

  _emit(type, job, extra) {
    if (!this.events || typeof this.events.publish !== 'function') return;
    this.events.publish({
      type,
      jobId: job.id,
      projectId: job.projectId,
      state: job.state,
      progress: job.progress,
      costUsd: job.actualUsd,
      ...(extra || {})
    });
  }

  create(input) {
    this._ensureReady();
    if (!isPlainObject(input)) fail('Pedido de job invalido.', 'INVALID_PAYLOAD');
    const project = this.projects.require(input.projectId);
    const kind = input.kind;
    const request = validateJobRequest(kind, input.request);
    if (isPaidKind(kind)) {
      // Fase 0: sem UserApprovalService nao existe caminho para gastar dinheiro.
      fail('Esta operacao custa creditos e exige aprovacao financeira, que ainda nao foi habilitada.', 'MEDIA_APPROVAL_REQUIRED');
    }
    if (project.state === 'archived') fail('Projeto arquivado nao aceita novos jobs.', 'PROJECT_ARCHIVED');

    const idempotencyKey = input.idempotencyKey === undefined || input.idempotencyKey === null
      ? null
      : String(input.idempotencyKey).slice(0, LIMITS.idempotencyKey);
    if (idempotencyKey) {
      const existing = this._findByIdempotency(project.id, idempotencyKey);
      if (existing) return existing;
    }

    const index = this._readIndex(project.id);
    if (index.length >= LIMITS.jobsPerProject) fail('Limite de jobs do projeto atingido.', 'JOB_LIMIT_REACHED');

    const createdAt = nowIso(this.now);
    const job = {
      id: createId('job_', this.randomUUID),
      schemaVersion: SCHEMA_VERSION,
      projectId: project.id,
      kind,
      state: 'queued',
      progress: 0,
      attempts: 0,
      maxAttempts: Number.isSafeInteger(input.maxAttempts) && input.maxAttempts > 0 && input.maxAttempts <= 10
        ? input.maxAttempts : 3,
      request,
      estimateUsd: 0,
      actualUsd: null,
      approvalId: null,
      externalId: null,
      idempotencyKey,
      artifacts: [],
      error: null,
      createdAt,
      startedAt: null,
      finishedAt: null,
      nextAttemptAt: null
    };
    const saved = this._persist(job);
    this._emit('job.created', saved);
    return saved;
  }

  _findByIdempotency(projectId, key) {
    for (const entry of this._readIndex(projectId)) {
      const job = this.get(projectId, entry.id);
      if (job && job.idempotencyKey === key) return job;
    }
    return null;
  }

  get(projectId, jobId) {
    this._ensureReady();
    let raw;
    try {
      raw = this.store.read(this._jobFile(projectId, jobId), null);
    } catch (error) {
      this.logger('media: falha ao ler job ' + jobId + ': ' + safeErrorMessage(error));
      return null;
    }
    const job = normalizeJob(raw);
    if (!job) {
      if (raw !== null && raw !== undefined) this.logger('media: job invalido descartado ' + jobId);
      return null;
    }
    return job;
  }

  require(projectId, jobId) {
    const job = this.get(projectId, jobId);
    if (!job) fail('Job de midia nao encontrado.', 'JOB_NOT_FOUND');
    return job;
  }

  list(options = {}) {
    this._ensureReady();
    const projectId = options.projectId;
    const state = typeof options.state === 'string' ? options.state : null;
    const limit = Number.isSafeInteger(options.limit) && options.limit > 0
      ? Math.min(options.limit, 1000) : 200;
    const projectIds = projectId ? [projectId] : this.projects.list({ includeArchived: true, limit: 500 }).map((item) => item.id);
    const jobs = [];
    for (const id of projectIds) {
      for (const entry of this._readIndex(id)) {
        const job = this.get(id, entry.id);
        if (!job) continue;
        if (state && job.state !== state) continue;
        jobs.push(job);
        if (jobs.length >= limit) return jobs;
      }
    }
    return jobs;
  }

  resumePending() {
    this._ensureReady();
    let resumed = 0;
    for (const project of this.projects.list({ includeArchived: true, limit: 500 })) {
      for (const entry of this._readIndex(project.id)) {
        const job = this.get(project.id, entry.id);
        if (!job || isTerminal(job.state)) continue;
        if (job.state === 'running' || job.state === 'cancelling') {
          // Processo caiu no meio: volta para a fila sem inventar sucesso.
          const recovered = job.state === 'cancelling'
            ? { ...job, state: 'cancelled', finishedAt: nowIso(this.now), progress: job.progress }
            : { ...job, state: 'queued', startedAt: null, progress: 0 };
          const saved = this._persist(recovered);
          if (saved.state === 'cancelled') this._emit('job.cancelled', saved);
          else { this._emit('job.queued', saved); this._enqueue(saved.id, saved.projectId); }
          resumed += 1;
        } else if (job.state === 'awaiting_approval' || job.state === 'retry_wait' || job.state === 'queued') {
          this._enqueue(job.id, job.projectId);
          resumed += 1;
        }
      }
    }
    if (resumed) this.logger('media: ' + resumed + ' job(s) retomado(s)');
    return resumed;
  }

  start(projectId, jobId) {
    this._ensureReady();
    const job = this.require(projectId, jobId);
    if (job.state === 'running') fail('Job ja esta em execucao.', 'JOB_RUNNING');
    if (isTerminal(job.state)) fail('Job ja terminou.', 'JOB_FINISHED');
    this._enqueue(job.id, job.projectId);
    return this.get(projectId, jobId);
  }

  _enqueue(jobId, projectId) {
    const key = projectId + '/' + jobId;
    if (this._queue.some((item) => item.key === key)) return;
    this._queue.push({ key, jobId, projectId });
    this._drain();
  }

  _drain() {
    if (this._draining) return;
    this._draining = true;
    try {
      while (this._running < this.maxConcurrent && this._queue.length) {
        const next = this._queue.shift();
        this._running += 1;
        this._execute(next.projectId, next.jobId)
          .catch((error) => this.logger('media: falha inesperada no job ' + next.jobId + ': ' + safeErrorMessage(error)))
          .finally(() => {
            this._running -= 1;
            this._drain();
          });
      }
    } finally {
      this._draining = false;
    }
  }

  async _execute(projectId, jobId) {
    const job = this.get(projectId, jobId);
    if (!job || isTerminal(job.state)) return;
    const handler = this.handlers.get(job.kind);
    if (!handler) {
      const failed = {
        ...job,
        state: 'failed',
        error: { code: 'NO_HANDLER', message: 'Nenhum executor registrado para ' + job.kind + '.' },
        finishedAt: nowIso(this.now)
      };
      this._persist(failed);
      this._emit('job.failed', failed, { error: failed.error });
      return;
    }

    const running = {
      ...job,
      state: 'running',
      attempts: job.attempts + 1,
      startedAt: job.startedAt || nowIso(this.now),
      progress: 0,
      error: null,
      nextAttemptAt: null
    };
    this._persist(running);
    this._emit('job.started', running);

    const controller = new AbortController();
    this._active.set(job.id, controller);
    try {
      const result = await handler({
        job: running,
        signal: controller.signal,
        reportProgress: (progress) => {
          const current = this.get(projectId, jobId);
          if (!current || isTerminal(current.state)) return;
          const clamped = Math.min(1, Math.max(0, Number(progress) || 0));
          const updated = this._persist({ ...current, progress: clamped });
          this._emit('job.progress', updated);
        }
      });
      const latest = this.get(projectId, jobId);
      if (!latest) return;
      if (latest.state === 'cancelling' || controller.signal.aborted) {
        const cancelled = { ...latest, state: 'cancelled', finishedAt: nowIso(this.now) };
        this._persist(cancelled);
        this._emit('job.cancelled', cancelled);
        return;
      }
      const artifacts = isPlainObject(result) && Array.isArray(result.artifacts)
        ? result.artifacts.filter((item) => isPlainObject(item)).slice(0, 100)
        : [];
      const succeeded = {
        ...latest,
        state: 'succeeded',
        progress: 1,
        artifacts,
        actualUsd: isPlainObject(result) && typeof result.actualUsd === 'number' ? result.actualUsd : (latest.actualUsd || 0),
        finishedAt: nowIso(this.now)
      };
      this._persist(succeeded);
      this._emit('job.succeeded', succeeded);
    } catch (error) {
      const latest = this.get(projectId, jobId) || running;
      const retryable = Boolean(error && error.retryable === true);
      const canRetry = retryable && latest.attempts < latest.maxAttempts;
      const payload = {
        ...latest,
        state: canRetry ? 'retry_wait' : 'failed',
        error: { code: String((error && error.code) || 'JOB_FAILED'), message: safeErrorMessage(error) },
        nextAttemptAt: canRetry
          ? new Date(Date.now() + RETRY_DELAYS_MS[Math.min(latest.attempts - 1, RETRY_DELAYS_MS.length - 1)]).toISOString()
          : null,
        finishedAt: canRetry ? null : nowIso(this.now)
      };
      this._persist(payload);
      this._emit(canRetry ? 'job.retry_wait' : 'job.failed', payload, { error: payload.error });
      if (canRetry) {
        const delay = RETRY_DELAYS_MS[Math.min(latest.attempts - 1, RETRY_DELAYS_MS.length - 1)];
        const timer = setTimeout(() => this._enqueue(jobId, projectId), delay);
        if (typeof timer.unref === 'function') timer.unref();
      }
    } finally {
      this._active.delete(job.id);
    }
  }

  cancel(projectId, jobId) {
    this._ensureReady();
    const job = this.require(projectId, jobId);
    if (isTerminal(job.state)) return job;
    if (job.state === 'queued' || job.state === 'retry_wait' || job.state === 'awaiting_approval') {
      this._queue = this._queue.filter((item) => item.jobId !== jobId);
      const cancelled = { ...job, state: 'cancelled', finishedAt: nowIso(this.now), nextAttemptAt: null };
      this._persist(cancelled);
      this._emit('job.cancelled', cancelled);
      return cancelled;
    }
    const controller = this._active.get(jobId);
    const cancelling = { ...job, state: 'cancelling' };
    this._persist(cancelling);
    this._emit('job.cancelling', cancelling);
    if (controller) controller.abort();
    return this.get(projectId, jobId);
  }

  retry(projectId, jobId) {
    this._ensureReady();
    const job = this.require(projectId, jobId);
    if (job.state !== 'failed' && job.state !== 'cancelled') {
      fail('Somente jobs falhos ou cancelados podem ser reenfileirados.', 'JOB_NOT_RETRYABLE');
    }
    const requeued = {
      ...job,
      state: 'queued',
      attempts: 0,
      progress: 0,
      error: null,
      startedAt: null,
      finishedAt: null,
      nextAttemptAt: null
    };
    const saved = this._persist(requeued);
    this._emit('job.queued', saved);
    this._enqueue(saved.id, saved.projectId);
    return saved;
  }

  stats(projectId) {
    const jobs = this.list({ projectId, limit: 1000 });
    const byState = {};
    for (const job of jobs) byState[job.state] = (byState[job.state] || 0) + 1;
    return { total: jobs.length, byState };
  }

  dispose() {
    for (const controller of this._active.values()) controller.abort();
    this._active.clear();
    this._queue = [];
    this._running = 0;
    this.handlers.clear();
    this._initialized = false;
  }
}

module.exports = { MediaJobService, RETRY_DELAYS_MS };
