'use strict';

const { randomUUID } = require('node:crypto');

const JOB_STATUSES = Object.freeze(['queued', 'processing', 'completed', 'failed']);
const JOB_TYPES = Object.freeze(['media_pipeline', 'music_generation', 'image_generation', 'video_generation']);
const OUTPUT_KINDS = Object.freeze(['audio', 'image', 'video', 'document', 'metadata']);
const MAX_OUTPUTS = 32;
const MAX_PAYLOAD_BYTES = 128 * 1024;
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{7,127}$/;
const STORAGE_KEY_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,511}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;
const SENSITIVE_KEY_PATTERN = /(api.?key|authorization|access.?token|refresh.?token|secret|password|credential)/i;

class TaskResultValidationError extends Error {
  constructor(message, code = 'INVALID_TASK_RESULT') {
    super(message);
    this.name = 'TaskResultValidationError';
    this.code = code;
  }
}

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertString(value, label, maximum, minimum = 1) {
  if (typeof value !== 'string' || value.length < minimum || value.length > maximum ||
      /[\u0000-\u001f\u007f]/.test(value)) {
    throw new TaskResultValidationError(`${label} inválido.`);
  }
  return value;
}

function assertSafeJson(value, depth = 0) {
  if (depth > 8) throw new TaskResultValidationError('Payload excede a profundidade permitida.');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TaskResultValidationError('Payload contém número inválido.');
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > 500) throw new TaskResultValidationError('Payload contém itens demais.');
    value.forEach(item => assertSafeJson(item, depth + 1));
    return;
  }
  if (!isPlainObject(value)) throw new TaskResultValidationError('Payload deve conter apenas dados JSON.');
  for (const [key, item] of Object.entries(value)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      throw new TaskResultValidationError('Credenciais não podem fazer parte do payload do job.', 'CREDENTIAL_IN_PAYLOAD');
    }
    assertSafeJson(item, depth + 1);
  }
}

function cloneJson(value) {
  assertSafeJson(value);
  const serialized = JSON.stringify(value);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_PAYLOAD_BYTES) {
    throw new TaskResultValidationError('Payload do job excede 128 KiB.', 'PAYLOAD_TOO_LARGE');
  }
  return JSON.parse(serialized);
}

function normalizeOutput(value) {
  if (!isPlainObject(value)) throw new TaskResultValidationError('Saída de job inválida.');
  const id = assertString(value.id || value.assetId, 'Identificador da saída', 160);
  const kind = assertString(value.kind, 'Tipo da saída', 32);
  if (!OUTPUT_KINDS.includes(kind)) throw new TaskResultValidationError('Tipo da saída não suportado.');
  const name = assertString(value.name, 'Nome da saída', 200);
  const mimeType = assertString(value.mimeType, 'MIME type da saída', 120);
  const storageKey = assertString(value.storageKey, 'Chave de armazenamento da saída', 512);
  if (pathIsAbsolute(storageKey) || storageKey.includes('\\') || !STORAGE_KEY_PATTERN.test(storageKey) ||
      storageKey.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new TaskResultValidationError('Chave de armazenamento inválida.');
  }
  const result = { id, kind, name, mimeType, storageKey };
  if (value.assetId !== undefined) result.assetId = assertString(value.assetId, 'Asset ID', 128);
  if (value.sizeBytes !== undefined) {
    if (!Number.isSafeInteger(value.sizeBytes) || value.sizeBytes < 0) throw new TaskResultValidationError('Tamanho da saída inválido.');
    result.sizeBytes = value.sizeBytes;
  }
  if (value.sha256 !== undefined) {
    if (typeof value.sha256 !== 'string' || !SHA256_PATTERN.test(value.sha256)) throw new TaskResultValidationError('Hash SHA-256 da saída inválido.');
    result.sha256 = value.sha256.toLowerCase();
  }
  if (value.simulated === true) result.simulated = true;
  return result;
}

function pathIsAbsolute(value) {
  return value.startsWith('/') || /^[a-zA-Z]:/.test(value) || value.startsWith('\\\\');
}

function normalizeError(value) {
  if (value === null || value === undefined) return null;
  if (!isPlainObject(value)) throw new TaskResultValidationError('Erro do job inválido.');
  const code = assertString(value.code, 'Código do erro', 80);
  if (!/^[A-Z0-9_]+$/.test(code)) throw new TaskResultValidationError('Código do erro inválido.');
  const message = assertString(value.message, 'Mensagem do erro', 500);
  return { code, message, retryable: value.retryable === true };
}

function normalizeTimestamps(value, now) {
  const source = isPlainObject(value) ? value : {};
  const timestamps = {
    createdAt: source.createdAt || now,
    updatedAt: source.updatedAt || now,
    startedAt: source.startedAt || null,
    finishedAt: source.finishedAt || null
  };
  for (const [key, timestamp] of Object.entries(timestamps)) {
    if (timestamp !== null && (typeof timestamp !== 'string' || Number.isNaN(Date.parse(timestamp)))) {
      throw new TaskResultValidationError(`Timestamp ${key} inválido.`);
    }
  }
  return timestamps;
}

function createTaskResult(input = {}) {
  if (!isPlainObject(input)) throw new TaskResultValidationError('Dados do job inválidos.');
  const now = input.now || new Date().toISOString();
  const type = input.type || 'media_pipeline';
  if (!JOB_TYPES.includes(type)) throw new TaskResultValidationError('Tipo de job não suportado.');
  const status = input.status || 'queued';
  if (!JOB_STATUSES.includes(status)) throw new TaskResultValidationError('Status de job inválido.');
  const ownerId = assertString(input.ownerId, 'Proprietário do job', 160);
  const jobId = input.jobId || randomUUID();
  if (!ID_PATTERN.test(jobId)) throw new TaskResultValidationError('Job ID inválido.');
  const progress = input.progress === undefined ? 0 : input.progress;
  if (!Number.isInteger(progress) || progress < 0 || progress > 100) throw new TaskResultValidationError('Progresso deve estar entre 0 e 100.');
  const request = cloneJson(input.request || {});
  const outputs = Array.isArray(input.outputs) ? input.outputs.map(normalizeOutput) : [];
  if (outputs.length > MAX_OUTPUTS) throw new TaskResultValidationError('Saídas demais para um único job.');
  if ((status === 'completed' && progress !== 100) || (status === 'queued' && progress !== 0)) {
    throw new TaskResultValidationError('Progresso incompatível com o status do job.');
  }
  const timestamps = normalizeTimestamps(input.timestamps, now);
  if (status === 'processing' && !timestamps.startedAt) timestamps.startedAt = now;
  if ((status === 'completed' || status === 'failed') && !timestamps.finishedAt) timestamps.finishedAt = now;
  const result = {
    schemaVersion: 1,
    jobId,
    ownerId,
    type,
    status,
    progress,
    request,
    outputs,
    error: normalizeError(input.error),
    timestamps
  };
  if (input.idempotencyKey !== undefined && input.idempotencyKey !== null) {
    result.idempotencyKey = assertString(input.idempotencyKey, 'Chave de idempotência', 128, 8);
  }
  if (status === 'completed' && result.error) throw new TaskResultValidationError('Job concluído não pode conter erro.');
  if (status === 'failed' && !result.error) throw new TaskResultValidationError('Job com falha precisa registrar erro.');
  return result;
}

function assertTaskResult(value) {
  if (!isPlainObject(value) || value.schemaVersion !== 1) {
    throw new TaskResultValidationError('Versão ou estrutura de resultado não suportada.');
  }
  return createTaskResult({
    ...value,
    now: value.timestamps?.updatedAt || new Date().toISOString()
  });
}

function updateTaskResult(currentValue, patch, now = new Date().toISOString()) {
  const current = assertTaskResult(currentValue);
  if (!isPlainObject(patch)) throw new TaskResultValidationError('Atualização do job inválida.');
  const allowed = new Set(['status', 'progress', 'outputs', 'error']);
  for (const key of Object.keys(patch)) {
    if (!allowed.has(key)) throw new TaskResultValidationError('Campo de atualização não permitido: ' + key);
  }
  const nextStatus = patch.status === undefined ? current.status : patch.status;
  const transitions = {
    queued: new Set(['queued', 'processing', 'failed']),
    processing: new Set(['processing', 'completed', 'failed']),
    completed: new Set(['completed']),
    failed: new Set(['failed'])
  };
  if (!transitions[current.status].has(nextStatus)) throw new TaskResultValidationError('Transição de status inválida.');
  const progress = patch.progress === undefined ? current.progress : patch.progress;
  if (!Number.isInteger(progress) || progress < current.progress || progress > 100) {
    throw new TaskResultValidationError('Progresso deve ser monotônico e permanecer entre 0 e 100.');
  }
  if (nextStatus === 'queued' && progress !== 0) throw new TaskResultValidationError('Job na fila deve ter progresso zero.');
  if (nextStatus === 'completed' && progress !== 100) throw new TaskResultValidationError('Job concluído deve ter progresso 100%.');
  const outputs = patch.outputs === undefined ? current.outputs : patch.outputs.map(normalizeOutput);
  if (!Array.isArray(outputs) || outputs.length > MAX_OUTPUTS) throw new TaskResultValidationError('Lista de saídas inválida.');
  const error = patch.error === undefined ? current.error : normalizeError(patch.error);
  if (nextStatus === 'completed' && error) throw new TaskResultValidationError('Job concluído não pode conter erro.');
  if (nextStatus === 'failed' && !error) throw new TaskResultValidationError('Job com falha precisa registrar erro.');
  const timestamps = { ...current.timestamps, updatedAt: now };
  if (nextStatus === 'processing' && !timestamps.startedAt) timestamps.startedAt = now;
  if (nextStatus === 'completed' || nextStatus === 'failed') timestamps.finishedAt = now;
  return {
    ...current,
    status: nextStatus,
    progress,
    outputs,
    error,
    timestamps
  };
}

module.exports = {
  JOB_STATUSES,
  JOB_TYPES,
  OUTPUT_KINDS,
  MAX_OUTPUTS,
  TaskResultValidationError,
  createTaskResult,
  assertTaskResult,
  updateTaskResult
};
