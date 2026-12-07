'use strict';

const crypto = require('node:crypto');

const MEDIA_JOB_SCHEMA_VERSION = 1;
const MEDIA_JOB_STATUSES = Object.freeze(['queued', 'processing', 'completed', 'failed']);
const MEDIA_JOB_TYPES = Object.freeze([
  'music.create', 'image.create', 'video.performance', 'video.dance',
  'video.lyric', 'video.music', 'video.effects'
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ID = /^[a-z0-9][a-z0-9._-]{0,127}$/i;
const SHA256 = /^[a-f0-9]{64}$/i;
const SECRET_FIELD = /(?:api.?key|access.?token|refresh.?token|authorization|password|passwd|secret|credential)/i;

class MediaContractError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'MediaContractError';
    this.code = code;
    this.status = status;
  }
}

function fail(code, message, status) {
  throw new MediaContractError(code, message, status);
}

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertNoSecrets(value, depth = 0) {
  if (depth > 8) fail('INVALID_METADATA', 'Parâmetros excedem a profundidade permitida.');
  if (Array.isArray(value)) {
    if (value.length > 100) fail('INVALID_METADATA', 'Lista de parâmetros muito extensa.');
    for (const item of value) assertNoSecrets(item, depth + 1);
    return;
  }
  if (!isPlainObject(value)) return;
  for (const [key, item] of Object.entries(value)) {
    if (SECRET_FIELD.test(key)) fail('SECRET_IN_REQUEST', 'Credenciais e tokens não podem entrar no payload de mídia.');
    assertNoSecrets(item, depth + 1);
  }
}

function cloneJson(value, maximumBytes = 16 * 1024) {
  if (!isPlainObject(value)) fail('INVALID_METADATA', 'Parâmetros devem ser um objeto JSON.');
  assertNoSecrets(value);
  let encoded;
  try { encoded = JSON.stringify(value); } catch {
    fail('INVALID_METADATA', 'Parâmetros não podem ser serializados como JSON.');
  }
  if (Buffer.byteLength(encoded, 'utf8') > maximumBytes) {
    fail('INVALID_METADATA', 'Parâmetros excedem o tamanho permitido.');
  }
  return JSON.parse(encoded);
}

function validateCreateMediaJobRequest(input) {
  if (!isPlainObject(input)) fail('INVALID_REQUEST', 'A solicitação de mídia deve ser um objeto.');
  const allowed = new Set([
    'type', 'projectId', 'providerId', 'modelId', 'prompt', 'lyrics',
    'inputAssetIds', 'parameters', 'numberOfOutputs'
  ]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) fail('UNKNOWN_FIELD', 'Campo não permitido na solicitação: ' + key);
  }
  if (!MEDIA_JOB_TYPES.includes(input.type)) {
    fail('UNSUPPORTED_JOB_TYPE', 'Tipo de tarefa de mídia não suportado.');
  }

  const projectId = input.projectId == null ? null : String(input.projectId).trim();
  if (projectId !== null && !ID.test(projectId)) fail('INVALID_PROJECT_ID', 'Identificador de projeto inválido.');

  const providerId = input.providerId == null ? null : String(input.providerId).trim().toLowerCase();
  if (providerId !== null && !ID.test(providerId)) fail('INVALID_PROVIDER_ID', 'Identificador de provedor inválido.');

  const modelId = input.modelId == null ? null : String(input.modelId).trim();
  if (modelId !== null && (!modelId || modelId.length > 200 || /[\u0000-\u001f\u007f]/.test(modelId))) {
    fail('INVALID_MODEL_ID', 'Identificador de modelo inválido.');
  }

  const prompt = input.prompt == null ? '' : String(input.prompt).trim();
  const lyrics = input.lyrics == null ? '' : String(input.lyrics).trim();
  if (prompt.length > 12000) fail('PROMPT_TOO_LONG', 'O prompt excede 12.000 caracteres.');
  if (lyrics.length > 30000) fail('LYRICS_TOO_LONG', 'A letra excede 30.000 caracteres.');
  if (/[\u0000]/.test(prompt) || /[\u0000]/.test(lyrics)) fail('INVALID_TEXT', 'O texto contém caracteres inválidos.');

  const inputAssetIds = input.inputAssetIds === undefined ? [] : input.inputAssetIds;
  if (!Array.isArray(inputAssetIds) || inputAssetIds.length > 12 ||
      inputAssetIds.some(id => typeof id !== 'string' || !UUID.test(id))) {
    fail('INVALID_ASSET_IDS', 'A lista de assets de entrada é inválida.');
  }

  const numberOfOutputs = input.numberOfOutputs === undefined ? 1 : input.numberOfOutputs;
  if (!Number.isSafeInteger(numberOfOutputs) || numberOfOutputs < 1 || numberOfOutputs > 4) {
    fail('INVALID_OUTPUT_COUNT', 'A quantidade de resultados deve estar entre 1 e 4.');
  }

  return Object.freeze({
    type: input.type,
    projectId,
    providerId,
    modelId,
    prompt,
    lyrics,
    inputAssetIds: Object.freeze([...new Set(inputAssetIds)]),
    parameters: Object.freeze(cloneJson(input.parameters === undefined ? {} : input.parameters)),
    numberOfOutputs
  });
}

function createMediaJob(input, options = {}) {
  const request = validateCreateMediaJobRequest(input);
  const jobId = options.jobId || crypto.randomUUID();
  if (!UUID.test(jobId)) fail('INVALID_JOB_ID', 'Identificador de job inválido.');
  const now = options.now || new Date().toISOString();
  return {
    schemaVersion: MEDIA_JOB_SCHEMA_VERSION,
    jobId,
    projectId: request.projectId,
    type: request.type,
    status: 'queued',
    progress: 0,
    request,
    approval: options.approval ? {
      approvalId: options.approval.approvalId,
      digest: options.approval.digest,
      providerId: options.approval.providerId,
      modelId: options.approval.modelId || null,
      costEstimate: options.approval.costEstimate === undefined ? null : options.approval.costEstimate
    } : null,
    provider: null,
    outputs: [],
    error: null,
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    completedAt: null
  };
}

function validateMediaJobRecord(job) {
  if (!isPlainObject(job) || job.schemaVersion !== MEDIA_JOB_SCHEMA_VERSION ||
      typeof job.jobId !== 'string' || !UUID.test(job.jobId) ||
      !MEDIA_JOB_TYPES.includes(job.type) || !MEDIA_JOB_STATUSES.includes(job.status) ||
      !Number.isFinite(job.progress) || job.progress < 0 || job.progress > 100 ||
      !Array.isArray(job.outputs) || typeof job.createdAt !== 'string' ||
      typeof job.updatedAt !== 'string') {
    fail('INVALID_JOB_RECORD', 'Registro de job inválido ou incompatível.');
  }
  return job;
}

function validateMediaOutput(output) {
  if (!isPlainObject(output) || typeof output.assetId !== 'string' || !UUID.test(output.assetId) ||
      !['audio', 'image', 'video', 'other'].includes(output.kind) ||
      typeof output.mimeType !== 'string' || output.mimeType.length > 120 ||
      !Number.isSafeInteger(output.sizeBytes) || output.sizeBytes <= 0 ||
      typeof output.sha256 !== 'string' || !SHA256.test(output.sha256) ||
      output.validated !== true) {
    fail('INVALID_PROVIDER_OUTPUT', 'A saída não possui validação técnica suficiente.', 502);
  }
  return {
    assetId: output.assetId,
    kind: output.kind,
    mimeType: output.mimeType,
    sizeBytes: output.sizeBytes,
    sha256: output.sha256.toLowerCase(),
    validated: true,
    fileName: typeof output.fileName === 'string' ? output.fileName.slice(0, 240) : null
  };
}

function transitionMediaJob(current, nextStatus, patch = {}, now = new Date().toISOString()) {
  validateMediaJobRecord(current);
  const allowed = {
    queued: new Set(['processing', 'failed']),
    processing: new Set(['processing', 'completed', 'failed']),
    completed: new Set(),
    failed: new Set()
  };
  if (!allowed[current.status].has(nextStatus)) {
    fail('INVALID_JOB_TRANSITION', 'Transição inválida: ' + current.status + ' -> ' + nextStatus, 409);
  }
  if (!isPlainObject(patch)) fail('INVALID_JOB_PATCH', 'Atualização de job inválida.');
  const patchKeys = new Set(['progress', 'provider', 'outputs', 'error']);
  if (Object.keys(patch).some(key => !patchKeys.has(key))) {
    fail('INVALID_JOB_PATCH', 'A atualização contém campos protegidos.');
  }
  const next = { ...current, status: nextStatus, updatedAt: now };
  if (patch.provider !== undefined) {
    if (!isPlainObject(patch.provider) || typeof patch.provider.id !== 'string' || !ID.test(patch.provider.id)) {
      fail('INVALID_PROVIDER_METADATA', 'Metadados do provedor inválidos.');
    }
    next.provider = {
      id: patch.provider.id,
      modelId: typeof patch.provider.modelId === 'string' ? patch.provider.modelId.slice(0, 200) : null,
      taskId: typeof patch.provider.taskId === 'string' ? patch.provider.taskId.slice(0, 240) : null
    };
  }
  if (nextStatus === 'processing') {
    next.startedAt = current.startedAt || now;
    next.progress = Math.max(current.progress, 1);
    if (patch.progress !== undefined) {
      if (!Number.isFinite(patch.progress) || patch.progress < next.progress || patch.progress > 99) {
        fail('INVALID_PROGRESS', 'O progresso deve ser crescente e ficar entre 1 e 99.');
      }
      next.progress = patch.progress;
    }
    next.error = null;
  } else if (nextStatus === 'completed') {
    if (!Array.isArray(patch.outputs) || patch.outputs.length < 1 || patch.outputs.length > 16) {
      fail('OUTPUT_REQUIRED', 'Um job só pode ser concluído com pelo menos um asset validado.', 502);
    }
    next.outputs = patch.outputs.map(validateMediaOutput);
    next.progress = 100;
    next.completedAt = now;
    next.error = null;
  } else if (nextStatus === 'failed') {
    if (!isPlainObject(patch.error) || typeof patch.error.code !== 'string' ||
        typeof patch.error.message !== 'string') {
      fail('ERROR_REQUIRED', 'Uma falha precisa conter código e mensagem sanitizada.');
    }
    next.error = {
      code: patch.error.code.slice(0, 80),
      message: patch.error.message.slice(0, 500),
      retryable: patch.error.retryable === true
    };
    next.completedAt = now;
  }
  return validateMediaJobRecord(next);
}


function stableJson(value) {
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  if (isPlainObject(value)) {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableJson(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

function digestMediaApproval({ request, providerId, modelId, costEstimate }) {
  if (typeof providerId !== 'string' || !ID.test(providerId)) {
    fail('INVALID_PROVIDER_ID', 'Identificador de provedor inválido.');
  }
  if (modelId !== null && modelId !== undefined &&
      (typeof modelId !== 'string' || modelId.length > 200)) {
    fail('INVALID_MODEL_ID', 'Identificador de modelo inválido.');
  }
  const cost = costEstimate === undefined ? null : costEstimate;
  assertNoSecrets(cost);
  let normalizedCost;
  try { normalizedCost = JSON.parse(JSON.stringify(cost)); }
  catch { fail('INVALID_COST_ESTIMATE', 'Estimativa de custo inválida.'); }
  const payload = {
    schemaVersion: 1,
    request: validateCreateMediaJobRequest(request),
    providerId,
    modelId: modelId || null,
    costEstimate: normalizedCost
  };
  return crypto.createHash('sha256').update(stableJson(payload)).digest('hex');
}

function digestMediaRequest(request) {
  const normalized = validateCreateMediaJobRequest(request);
  return crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

module.exports = {
  MEDIA_JOB_SCHEMA_VERSION,
  MEDIA_JOB_STATUSES,
  MEDIA_JOB_TYPES,
  MediaContractError,
  isPlainObject,
  validateCreateMediaJobRequest,
  createMediaJob,
  validateMediaJobRecord,
  validateMediaOutput,
  transitionMediaJob,
  digestMediaRequest,
  digestMediaApproval
};
