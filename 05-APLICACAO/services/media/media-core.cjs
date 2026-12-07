'use strict';

// MediaCore (D-01 + D-26) — fachada do subsistema de midia.
//
// A fachada existe para que a interface (IPC) nao conheca servicos internos e
// para que todo canal tenha validacao e resposta padronizada. Nada aqui fala
// com provedor, rede, FFmpeg ou credencial: na Fase 0 o dominio apenas cria e
// acompanha projetos e jobs locais.

const path = require('node:path');

const { MediaEventBus } = require('./media-event-bus.cjs');
const { MediaProjectService } = require('./media-project-service.cjs');
const { MediaJobService } = require('./media-job-service.cjs');
const { MediaError, isPlainObject, safeErrorMessage, LIMITS } = require('./validation.cjs');
const { PIPELINE_CHANNELS } = require('./production-service.cjs');

const CORE_CHANNELS = Object.freeze([
  'core.status',
  'project.create',
  'project.list',
  'project.get',
  'project.update',
  'project.archive',
  'job.create',
  'job.list',
  'job.get',
  'job.cancel',
  'job.retry',
  'job.stats'
]);

const CHANNELS = Object.freeze([...CORE_CHANNELS, ...PIPELINE_CHANNELS]);

function ok(data) {
  return { ok: true, data: data === undefined ? null : data };
}

function errorResult(error) {
  const code = error instanceof MediaError ? error.code : 'MEDIA_ERROR';
  return { ok: false, error: { code, message: safeErrorMessage(error) } };
}

class MediaCore {
  constructor(options = {}) {
    if (!options || typeof options.store !== 'object' || !options.store) {
      throw new MediaError('MediaCore exige o store JSON do nucleo.', 'INVALID_STORE');
    }
    if (typeof options.dataRoot !== 'string' || !path.isAbsolute(options.dataRoot)) {
      throw new MediaError('MediaCore exige dataRoot absoluto.', 'INVALID_ROOT');
    }
    this.dataRoot = path.resolve(options.dataRoot);
    this.root = path.join(this.dataRoot, 'media');
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.now = typeof options.now === 'function' ? options.now : () => new Date();
    this.events = new MediaEventBus({ logger: this.logger });
    this.projects = new MediaProjectService({
      store: options.store,
      root: this.root,
      logger: this.logger,
      now: this.now
    });
    this.jobs = new MediaJobService({
      store: options.store,
      root: this.root,
      projects: this.projects,
      events: this.events,
      logger: this.logger,
      now: this.now,
      maxConcurrent: options.maxConcurrent
    });
    this.pipeline = null;
    this._initialized = false;
  }

  // O pipeline e ligado depois da criacao porque depende de projects/jobs que
  // pertencem a esta fachada (evita dependencia circular no construtor).
  attachPipeline(pipeline) {
    if (!pipeline || typeof pipeline.dispatch !== 'function') {
      throw new MediaError('Pipeline de midia invalido.', 'INVALID_PIPELINE');
    }
    this.pipeline = pipeline;
    return this;
  }

  initialize() {
    if (this._initialized) return this.status();
    this.projects.initialize();
    this.jobs.initialize();
    this._initialized = true;
    return this.status();
  }

  status() {
    const projects = this.projects.list({ includeArchived: true, limit: 500 });
    return {
      ready: this._initialized,
      root: this.root,
      projects: projects.length,
      jobsQueued: this.jobs.list({ limit: 1000 }).filter((job) => job.state === 'queued' || job.state === 'running').length,
      paidOperationsEnabled: false,
      pipeline: Boolean(this.pipeline),
      handlers: [...this.jobs.handlers.keys()]
    };
  }

  dispatch(channel, payload) {
    if (!CHANNELS.includes(channel)) return errorResult(new MediaError('Canal de midia desconhecido.', 'UNKNOWN_CHANNEL'));
    try {
      this.initialize();
      const input = payload === undefined || payload === null ? {} : payload;
      if (!isPlainObject(input)) throw new MediaError('Payload de midia invalido.', 'INVALID_PAYLOAD');
      if (this.pipeline && PIPELINE_CHANNELS.includes(channel)) {
        // Canais de producao sao assincronos (probe, analise, render): a IPC
        // aguarda a promessa e recebe o mesmo envelope dos canais sincronos.
        return Promise.resolve()
          .then(() => this.pipeline.dispatch(channel, input))
          .then((data) => ok(data))
          .catch((error) => errorResult(error));
      }
      switch (channel) {
        case 'core.status':
          return ok(this.status());
        case 'project.create':
          return ok(this.projects.create(input));
        case 'project.list':
          return ok(this.projects.list({
            includeArchived: input.includeArchived === true,
            limit: Number.isSafeInteger(input.limit) ? input.limit : undefined
          }));
        case 'project.get': {
          const project = this.projects.get(input.projectId);
          if (!project) throw new MediaError('Projeto de midia nao encontrado.', 'PROJECT_NOT_FOUND');
          return ok(project);
        }
        case 'project.update':
          return ok(this.projects.update(input.projectId, input.patch));
        case 'project.archive':
          return ok(this.projects.archive(input.projectId));
        case 'job.create':
          return ok(this.jobs.create(input));
        case 'job.list':
          return ok(this.jobs.list({
            projectId: typeof input.projectId === 'string' ? input.projectId : undefined,
            state: typeof input.state === 'string' ? input.state : undefined,
            limit: Number.isSafeInteger(input.limit) ? input.limit : undefined
          }));
        case 'job.get': {
          const job = this.jobs.get(input.projectId, input.jobId);
          if (!job) throw new MediaError('Job de midia nao encontrado.', 'JOB_NOT_FOUND');
          return ok(job);
        }
        case 'job.cancel':
          return ok(this.jobs.cancel(input.projectId, input.jobId));
        case 'job.retry':
          return ok(this.jobs.retry(input.projectId, input.jobId));
        case 'job.stats':
          return ok(this.jobs.stats(input.projectId));
        default:
          return errorResult(new MediaError('Canal de midia nao implementado.', 'UNKNOWN_CHANNEL'));
      }
    } catch (error) {
      this.logger('media: ' + channel + ' falhou: ' + safeErrorMessage(error));
      return errorResult(error);
    }
  }

  subscribe(handler) {
    return this.events.subscribe(handler);
  }

  dispose() {
    if (this.pipeline && typeof this.pipeline.dispose === 'function') this.pipeline.dispose();
    this.jobs.dispose();
    this.projects.dispose();
    this._initialized = false;
  }
}

function createMediaCore(options = {}) {
  return new MediaCore(options);
}

module.exports = { createMediaCore, MediaCore, CHANNELS, CORE_CHANNELS, LIMITS };
