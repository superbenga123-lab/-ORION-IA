'use strict';

const { EventEmitter } = require('node:events');
const { createTaskResult } = require('../../03-MOTOR-IA/freebeat-workflows/contracts/task-result-schema.cjs');

const MUSIC_MODES = Object.freeze(['prompt', 'custom_lyrics', 'audio', 'lyrics', 'instrumental']);
const CHARACTER_MODES = Object.freeze(['none', 'upload', 'generate']);
const VIDEO_MODES = Object.freeze(['performance', 'dance', 'lyric_video', 'music_video', 'effects']);
const PROHIBITED_MOOD_TAGS = new Set(['melancolico', 'melancholic', 'romantico', 'romantic']);

class MediaPipelineError extends Error {
  constructor(message, code = 'INVALID_MEDIA_REQUEST', options = {}) {
    super(message);
    this.name = 'MediaPipelineError';
    this.code = code;
    this.status = Number.isInteger(options.status) ? options.status : 400;
    this.retryable = options.retryable === true;
  }
}

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertKeys(value, allowed, label) {
  if (!isPlainObject(value)) throw new MediaPipelineError(`${label} deve ser um objeto.`);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new MediaPipelineError(`Campo ${key} não permitido em ${label}.`);
  }
}

function text(value, label, max = 12000, required = false) {
  if (value === undefined || value === null) {
    if (required) throw new MediaPipelineError(`${label} é obrigatório.`);
    return undefined;
  }
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value) || (required && !value.trim())) {
    throw new MediaPipelineError(`${label} inválido.`);
  }
  return value.trim();
}

function assertAllowedMoodTags(options) {
  if (!isPlainObject(options)) return;
  for (const field of ['mood', 'moods', 'tags']) {
    const values = typeof options[field] === 'string' ? [options[field]] : Array.isArray(options[field]) ? options[field] : [];
    for (const value of values) {
      if (typeof value !== 'string') continue;
      const words = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
      if (words.some(word => PROHIBITED_MOOD_TAGS.has(word))) {
        throw new MediaPipelineError('A direção musical não aceita tags estruturadas melancólicas ou românticas.', 'PROHIBITED_MOOD_TAG');
      }
    }
  }
}

function safeOptions(value, label) {
  if (value === undefined) return {};
  if (!isPlainObject(value)) throw new MediaPipelineError(`Opções de ${label} inválidas.`);
  const serialized = JSON.stringify(value);
  if (Buffer.byteLength(serialized, 'utf8') > 32 * 1024) throw new MediaPipelineError(`Opções de ${label} excedem 32 KiB.`);
  return JSON.parse(serialized);
}

function normalizeRequest(value) {
  assertKeys(value, ['projectId', 'music', 'character', 'video'], 'request');
  if (!isPlainObject(value.music)) throw new MediaPipelineError('A configuração de música é obrigatória.');
  assertKeys(value.music, ['mode', 'prompt', 'lyrics', 'audioAssetId', 'options'], 'music');
  const musicMode = text(value.music.mode, 'Modo de música', 32, true);
  if (!MUSIC_MODES.includes(musicMode)) throw new MediaPipelineError('Modo de música não suportado.');
  const music = { mode: musicMode };
  const prompt = text(value.music.prompt, 'Prompt musical', 12000);
  const lyrics = text(value.music.lyrics, 'Letra', 24000);
  const audioAssetId = text(value.music.audioAssetId, 'Asset de áudio', 128);
  if (prompt !== undefined) music.prompt = prompt;
  if (lyrics !== undefined) music.lyrics = lyrics;
  if (audioAssetId !== undefined) music.audioAssetId = audioAssetId;
  if (value.music.options !== undefined) {
    assertAllowedMoodTags(value.music.options);
    music.options = safeOptions(value.music.options, 'música');
  }
  if (musicMode === 'prompt' && !music.prompt) throw new MediaPipelineError('O modo prompt exige uma descrição musical.');
  if (['custom_lyrics', 'lyrics'].includes(musicMode) && !music.lyrics) throw new MediaPipelineError('Este modo exige uma letra.');
  if (musicMode === 'audio' && !music.audioAssetId) throw new MediaPipelineError('O modo áudio exige um asset de referência.');

  const characterSource = value.character || { mode: 'none' };
  assertKeys(characterSource, ['mode', 'imageAssetId', 'prompt', 'options'], 'character');
  const characterMode = text(characterSource.mode || 'none', 'Modo de personagem', 32, true);
  if (!CHARACTER_MODES.includes(characterMode)) throw new MediaPipelineError('Modo de personagem não suportado.');
  const character = { mode: characterMode };
  const imageAssetId = text(characterSource.imageAssetId, 'Asset de imagem', 128);
  const characterPrompt = text(characterSource.prompt, 'Descrição do personagem', 8000);
  if (imageAssetId !== undefined) character.imageAssetId = imageAssetId;
  if (characterPrompt !== undefined) character.prompt = characterPrompt;
  if (characterSource.options !== undefined) character.options = safeOptions(characterSource.options, 'personagem');
  if (characterMode === 'upload' && !character.imageAssetId) throw new MediaPipelineError('O modo de personagem upload exige uma imagem.');
  if (characterMode === 'generate' && !character.prompt) throw new MediaPipelineError('O modo de personagem generate exige uma descrição.');

  let video = null;
  if (value.video !== undefined && value.video !== null) {
    assertKeys(value.video, ['mode', 'prompt', 'options'], 'video');
    const videoMode = text(value.video.mode, 'Modo de vídeo', 32, true);
    if (!VIDEO_MODES.includes(videoMode)) throw new MediaPipelineError('Modo de vídeo não suportado.');
    video = { mode: videoMode };
    const videoPrompt = text(value.video.prompt, 'Prompt de vídeo', 12000);
    if (videoPrompt !== undefined) video.prompt = videoPrompt;
    if (value.video.options !== undefined) video.options = safeOptions(value.video.options, 'vídeo');
    if (videoMode === 'performance' && character.mode === 'none') {
      throw new MediaPipelineError('O modo performance exige um personagem enviado ou gerado.');
    }
  }
  const request = { music, character };
  if (video) request.video = video;
  const projectId = text(value.projectId, 'Project ID', 160);
  if (projectId !== undefined) request.projectId = projectId;
  return request;
}

function toOutput(asset, kind) {
  return {
    id: asset.assetId || asset.id,
    assetId: asset.assetId || asset.id,
    kind,
    name: asset.name,
    mimeType: asset.mimeType,
    storageKey: asset.storageKey,
    sizeBytes: asset.sizeBytes,
    sha256: asset.sha256,
    simulated: asset.simulated === true
  };
}

function sanitizeError(error) {
  let message = String(error && error.message || 'Falha ao executar o pipeline de mídia.');
  message = message.replace(/Bearer\s+[^\s"']+/gi, 'Bearer [REDACTED]');
  message = message.replace(/\b(nvapi-[A-Za-z0-9._-]+|gsk_[A-Za-z0-9]+|AIza[A-Za-z0-9_-]+|sk-or-v1-[A-Za-z0-9_-]+)\b/g, '[REDACTED]');
  message = message.replace(/\b(api[_-]?key|token|secret|password|authorization)\s*[:=]\s*([^\s"',;]+)/gi, '$1=[REDACTED]');
  return message.slice(0, 500);
}

class MediaPipelineOrchestrator {
  constructor(options = {}) {
    if (!options.jobStore || !['create', 'get', 'update', 'list'].every(method => typeof options.jobStore[method] === 'function')) {
      throw new TypeError('MediaPipelineOrchestrator exige um jobStore compatível.');
    }
    if (!options.providers || !['generateMusic', 'generateImage', 'generateVideo'].every(method => typeof options.providers[method] === 'function')) {
      throw new TypeError('MediaPipelineOrchestrator exige um registro de provedores compatível.');
    }
    this.jobStore = options.jobStore;
    this.assetStore = options.assetStore || null;
    this.providers = options.providers;
    if (options.concurrency !== undefined && options.concurrency !== 1) {
      throw new TypeError('A persistência JSON local exige concorrência 1; filas paralelas serão habilitadas com um backend transacional.');
    }
    this.concurrency = 1;
    this.events = new EventEmitter();
    this.events.setMaxListeners(100);
    this.queue = [];
    this.running = 0;
    this.idleWaiters = [];
    this.scheduled = false;
  }

  async submit({ ownerId, request, idempotencyKey } = {}) {
    if (typeof ownerId !== 'string' || !ownerId.trim() || ownerId.length > 160) {
      throw new MediaPipelineError('Identidade do usuário inválida.', 'UNAUTHENTICATED', { status: 401 });
    }
    if (idempotencyKey !== undefined && idempotencyKey !== null &&
        (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey))) {
      throw new MediaPipelineError('Chave de idempotência inválida.');
    }
    const normalizedRequest = normalizeRequest(request);
    if (idempotencyKey && typeof this.jobStore.findByIdempotencyKey === 'function') {
      const existing = await this.jobStore.findByIdempotencyKey(ownerId, idempotencyKey);
      if (existing) return existing;
    }
    const job = createTaskResult({ ownerId, type: 'media_pipeline', request: normalizedRequest, idempotencyKey });
    const stored = await this.jobStore.create(job);
    if (stored.jobId !== job.jobId) return stored;
    this.queue.push({ jobId: stored.jobId, ownerId });
    this._schedule();
    return stored;
  }

  async getJob(jobId, ownerId) {
    return this.jobStore.get(jobId, ownerId);
  }

  async listJobs(ownerId, options = {}) {
    return this.jobStore.list(ownerId, options);
  }

  subscribe(jobId, ownerId, listener) {
    if (typeof listener !== 'function') throw new TypeError('Listener de job inválido.');
    const key = `job:${ownerId}:${jobId}`;
    this.events.on(key, listener);
    return () => this.events.off(key, listener);
  }

  async recover() {
    if (typeof this.jobStore.listRecoverable !== 'function') return { queued: 0, interrupted: 0 };
    const recoverable = await this.jobStore.listRecoverable();
    let queued = 0;
    let interrupted = 0;
    for (const job of recoverable) {
      if (job.status === 'processing') {
        await this._update(job.jobId, job.ownerId, {
          status: 'failed',
          error: { code: 'JOB_INTERRUPTED_BY_RESTART', message: 'O servidor reiniciou antes da conclusão deste job. Envie uma nova solicitação para tentar novamente.', retryable: true }
        });
        interrupted += 1;
      } else if (job.status === 'queued') {
        this.queue.push({ jobId: job.jobId, ownerId: job.ownerId });
        queued += 1;
      }
    }
    if (queued) this._schedule();
    return { queued, interrupted };
  }

  async waitForIdle() {
    if (this.queue.length === 0 && this.running === 0) return;
    await new Promise(resolve => this.idleWaiters.push(resolve));
  }

  _schedule() {
    if (this.scheduled) return;
    this.scheduled = true;
    setImmediate(() => {
      this.scheduled = false;
      this._drain();
    });
  }

  _drain() {
    while (this.running < this.concurrency && this.queue.length > 0) {
      const item = this.queue.shift();
      this.running += 1;
      this._execute(item).catch(() => undefined).finally(() => {
        this.running -= 1;
        this._drain();
        this._resolveIdle();
      });
    }
    this._resolveIdle();
  }

  _resolveIdle() {
    if (this.queue.length || this.running) return;
    const waiters = this.idleWaiters.splice(0);
    for (const resolve of waiters) resolve();
  }

  async _update(jobId, ownerId, patch) {
    const updated = await this.jobStore.update(jobId, ownerId, patch);
    if (updated) this.events.emit(`job:${ownerId}:${jobId}`, updated);
    return updated;
  }

  async _requireAsset(assetId, ownerId, expectedKind) {
    if (!this.assetStore || typeof this.assetStore.get !== 'function') {
      throw new MediaPipelineError('Armazenamento de mídia indisponível.', 'MEDIA_ASSET_STORE_UNAVAILABLE', { status: 503 });
    }
    const asset = await this.assetStore.get(assetId, ownerId);
    if (!asset || asset.kind !== expectedKind) {
      throw new MediaPipelineError('Asset não encontrado ou incompatível com a operação.', 'MEDIA_ASSET_NOT_FOUND', { status: 404 });
    }
    return asset;
  }

  async _validatedProviderOutputs(outputs, ownerId, expectedKind) {
    if (!Array.isArray(outputs) || outputs.length < 1 || !this.assetStore ||
        typeof this.assetStore.get !== 'function' || typeof this.assetStore.readBuffer !== 'function') {
      throw new MediaPipelineError('Saídas do provedor não estão disponíveis no armazenamento gerenciado.', 'MEDIA_PROVIDER_OUTPUT_NOT_INGESTED', { status: 502 });
    }
    const validated = [];
    for (const output of outputs) {
      const stored = await this._requireAsset(output && output.assetId, ownerId, expectedKind);
      if (stored.storageKey !== output.storageKey || stored.mimeType !== output.mimeType) {
        throw new MediaPipelineError('Metadados do provedor não correspondem ao asset gerenciado.', 'MEDIA_PROVIDER_OUTPUT_MISMATCH', { status: 502 });
      }
      await this.assetStore.readBuffer(stored.assetId, ownerId);
      validated.push(toOutput(stored, expectedKind));
    }
    return validated;
  }

  async _execute({ jobId, ownerId }) {
    let job = await this.jobStore.get(jobId, ownerId);
    if (!job || job.status !== 'queued') return;
    await this._update(jobId, ownerId, { status: 'processing', progress: 1, error: null });
    try {
      job = await this.jobStore.get(jobId, ownerId);
      const request = job.request;
      const outputs = [];
      let audio = null;
      let character = null;

      if (request.music.mode === 'audio') {
        audio = await this._requireAsset(request.music.audioAssetId, ownerId, 'audio');
        outputs.push(toOutput(audio, 'audio'));
      } else {
        const generated = await this.providers.generateMusic({
          mode: request.music.mode,
          prompt: request.music.prompt,
          lyrics: request.music.lyrics,
          options: request.music.options || {}
        }, { jobId, ownerId });
        const validated = await this._validatedProviderOutputs(generated, ownerId, 'audio');
        outputs.push(...validated);
        audio = await this._requireAsset(validated[0].assetId, ownerId, 'audio');
      }
      await this._update(jobId, ownerId, { progress: 35, outputs });

      if (request.character.mode === 'upload') {
        character = await this._requireAsset(request.character.imageAssetId, ownerId, 'image');
        outputs.push(toOutput(character, 'image'));
      } else if (request.character.mode === 'generate') {
        const generated = await this.providers.generateImage({
          prompt: request.character.prompt,
          options: request.character.options || {}
        }, { jobId, ownerId });
        const validated = await this._validatedProviderOutputs(generated, ownerId, 'image');
        outputs.push(...validated);
        character = await this._requireAsset(validated[0].assetId, ownerId, 'image');
      }
      await this._update(jobId, ownerId, { progress: request.video ? 60 : 90, outputs });

      if (request.video) {
        const generated = await this.providers.generateVideo({
          mode: request.video.mode,
          prompt: request.video.prompt,
          options: request.video.options || {},
          audio,
          character
        }, { jobId, ownerId });
        outputs.push(...await this._validatedProviderOutputs(generated, ownerId, 'video'));
      }
      await this._update(jobId, ownerId, { status: 'completed', progress: 100, outputs, error: null });
    } catch (error) {
      const code = typeof error?.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'MEDIA_JOB_FAILED';
      await this._update(jobId, ownerId, {
        status: 'failed',
        error: { code, message: sanitizeError(error), retryable: error?.retryable === true }
      });
    }
  }
}

module.exports = {
  MediaPipelineOrchestrator,
  MediaPipelineError,
  normalizeRequest,
  MUSIC_MODES,
  CHARACTER_MODES,
  VIDEO_MODES,
  PROHIBITED_MOOD_TAGS
};
