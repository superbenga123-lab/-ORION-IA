'use strict';

// Validacao compartilhada do Media Core (Fase 0).
// Sem dependencia externa: os servicos do nucleo validam manualmente, como o
// restante de 05-APLICACAO. Nenhuma funcao aqui toca rede, disco ou Electron.

const crypto = require('node:crypto');

const SCHEMA_VERSION = 1;

const LIMITS = Object.freeze({
  name: 120,
  id: 80,
  text: 4000,
  prompt: 20000,
  tags: 32,
  tag: 60,
  jobsPerProject: 5000,
  projectsIndexed: 2000,
  idempotencyKey: 200,
  errorMessage: 400
});

const PROJECT_STATES = Object.freeze([
  'draft', 'briefing', 'storyboard', 'generating', 'editing', 'rendering', 'delivered', 'archived'
]);

const JOB_KINDS = Object.freeze([
  'media.probe',
  'audio.analyze',
  'music.generate',
  'image.keyframe',
  'video.scene.generate',
  'lipsync.apply',
  'render.timeline',
  'export.render'
]);

// Operacoes que custam dinheiro em provedor externo. Na Fase 0 nao existe
// UserApprovalService: qualquer job pago e recusado antes de sair da maquina.
const PAID_JOB_KINDS = Object.freeze([
  'music.generate',
  'image.keyframe',
  'video.scene.generate',
  'lipsync.apply'
]);

const JOB_STATES = Object.freeze([
  'queued', 'awaiting_approval', 'running', 'retry_wait', 'succeeded', 'failed', 'cancelling', 'cancelled'
]);

const TERMINAL_JOB_STATES = Object.freeze(['succeeded', 'failed', 'cancelled']);

const ID_PREFIXES = Object.freeze({ project: 'prj_', job: 'job_', asset: 'ast_' });

class MediaError extends Error {
  constructor(message, code, details) {
    super(String(message || 'falha no subsistema de midia').slice(0, LIMITS.errorMessage));
    this.name = 'MediaError';
    this.code = String(code || 'MEDIA_ERROR');
    if (details && typeof details === 'object') this.details = details;
  }
}

function fail(message, code, details) {
  throw new MediaError(message, code, details);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assertPlainObject(value, label) {
  if (!isPlainObject(value)) fail(label + ' invalido.', 'INVALID_PAYLOAD');
  return value;
}

function createId(prefix, randomUUID = crypto.randomUUID) {
  if (!Object.values(ID_PREFIXES).includes(prefix)) fail('Prefixo de identificador desconhecido.', 'INVALID_ID_PREFIX');
  return prefix + String(randomUUID()).replace(/-/g, '').slice(0, 24);
}

function isId(value, prefix) {
  if (typeof value !== 'string' || value.length < prefix.length + 8 || value.length > LIMITS.id) return false;
  return value.startsWith(prefix) && /^[a-z0-9_]+$/.test(value);
}

function cleanString(value, label, maxLength, { allowEmpty = false } = {}) {
  if (typeof value !== 'string') fail(label + ' deve ser texto.', 'INVALID_FIELD');
  const trimmed = value.trim();
  if (!allowEmpty && !trimmed) fail(label + ' nao pode ficar vazio.', 'INVALID_FIELD');
  if (trimmed.length > maxLength) fail(label + ' excede ' + maxLength + ' caracteres.', 'INVALID_FIELD');
  if (trimmed.includes('\u0000')) fail(label + ' contem caractere invalido.', 'INVALID_FIELD');
  return trimmed;
}

function cleanText(value, label, maxLength, options) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') fail(label + ' deve ser texto.', 'INVALID_FIELD');
  if (value.length > maxLength) fail(label + ' excede ' + maxLength + ' caracteres.', 'INVALID_FIELD');
  if (value.includes('\u0000')) fail(label + ' contem caractere invalido.', 'INVALID_FIELD');
  return options && options.trim === false ? value : value.trim();
}

function cleanMoney(value, label, { max = 100000 } = {}) {
  const number = typeof value === 'string' ? Number(value.replace(',', '.')) : value;
  if (typeof number !== 'number' || !Number.isFinite(number) || number < 0 || number > max) {
    fail(label + ' deve ser um valor entre 0 e ' + max + '.', 'INVALID_FIELD');
  }
  return Math.round(number * 10000) / 10000;
}

function cleanTags(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > LIMITS.tags) fail('Tags invalidas.', 'INVALID_FIELD');
  const tags = [];
  for (const item of value) {
    if (typeof item !== 'string') fail('Tag deve ser texto.', 'INVALID_FIELD');
    const tag = item.trim().slice(0, LIMITS.tag);
    if (tag && !tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

function normalizeBudget(raw) {
  const value = isPlainObject(raw) ? raw : {};
  const limit = value.limitUsd === undefined || value.limitUsd === null ? 25 : cleanMoney(value.limitUsd, 'Orcamento do projeto');
  const spent = value.spentUsd === undefined || value.spentUsd === null ? 0 : cleanMoney(value.spentUsd, 'Gasto do projeto');
  const daily = value.dailyLimitUsd === undefined || value.dailyLimitUsd === null ? 10 : cleanMoney(value.dailyLimitUsd, 'Limite diario');
  return { limitUsd: limit, spentUsd: spent, dailyLimitUsd: daily };
}

function validateProjectInput(input) {
  const payload = assertPlainObject(input, 'Projeto');
  const name = cleanString(payload.name, 'Nome do projeto', LIMITS.name);
  let workspaceId = null;
  if (payload.workspaceId !== undefined && payload.workspaceId !== null) {
    workspaceId = cleanString(payload.workspaceId, 'workspaceId', LIMITS.id);
  }
  return {
    name,
    workspaceId,
    description: cleanText(payload.description, 'Descricao', LIMITS.text),
    budget: normalizeBudget(payload.budget)
  };
}

function normalizeProject(raw) {
  if (!isPlainObject(raw) || raw.schemaVersion !== SCHEMA_VERSION) return null;
  if (!isId(raw.id, ID_PREFIXES.project) || typeof raw.name !== 'string' || !raw.name.trim()) return null;
  if (!PROJECT_STATES.includes(raw.state)) return null;
  return {
    id: raw.id,
    schemaVersion: SCHEMA_VERSION,
    name: raw.name.slice(0, LIMITS.name),
    description: typeof raw.description === 'string' ? raw.description.slice(0, LIMITS.text) : '',
    workspaceId: typeof raw.workspaceId === 'string' && raw.workspaceId ? raw.workspaceId.slice(0, LIMITS.id) : null,
    state: raw.state,
    budget: normalizeBudget(raw.budget),
    musicAssetId: typeof raw.musicAssetId === 'string' ? raw.musicAssetId : null,
    visualBibleId: typeof raw.visualBibleId === 'string' ? raw.visualBibleId : null,
    storyboardId: typeof raw.storyboardId === 'string' ? raw.storyboardId : null,
    timelineId: typeof raw.timelineId === 'string' ? raw.timelineId : null,
    exportAssetIds: Array.isArray(raw.exportAssetIds)
      ? raw.exportAssetIds.filter((id) => typeof id === 'string').slice(0, 200)
      : [],
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date(0).toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date(0).toISOString()
  };
}

function validateJobRequest(kind, request) {
  if (!JOB_KINDS.includes(kind)) fail('Tipo de job de midia desconhecido.', 'UNKNOWN_JOB_KIND');
  const payload = request === undefined || request === null ? {} : assertPlainObject(request, 'Pedido do job');
  const serialized = JSON.stringify(payload);
  if (serialized.length > 64 * 1024) fail('Pedido do job acima de 64 KB.', 'REQUEST_TOO_LARGE');
  return payload;
}

function normalizeJob(raw) {
  if (!isPlainObject(raw) || raw.schemaVersion !== SCHEMA_VERSION) return null;
  if (!isId(raw.id, ID_PREFIXES.job) || !isId(raw.projectId, ID_PREFIXES.project)) return null;
  if (!JOB_KINDS.includes(raw.kind) || !JOB_STATES.includes(raw.state)) return null;
  const attempts = Number.isSafeInteger(raw.attempts) && raw.attempts >= 0 ? raw.attempts : 0;
  const maxAttempts = Number.isSafeInteger(raw.maxAttempts) && raw.maxAttempts > 0 && raw.maxAttempts <= 10
    ? raw.maxAttempts : 3;
  return {
    id: raw.id,
    schemaVersion: SCHEMA_VERSION,
    projectId: raw.projectId,
    kind: raw.kind,
    state: raw.state,
    progress: typeof raw.progress === 'number' && raw.progress >= 0 && raw.progress <= 1 ? raw.progress : 0,
    attempts,
    maxAttempts,
    request: isPlainObject(raw.request) ? raw.request : {},
    estimateUsd: typeof raw.estimateUsd === 'number' ? raw.estimateUsd : 0,
    actualUsd: typeof raw.actualUsd === 'number' ? raw.actualUsd : null,
    approvalId: typeof raw.approvalId === 'string' ? raw.approvalId : null,
    externalId: typeof raw.externalId === 'string' ? raw.externalId : null,
    idempotencyKey: typeof raw.idempotencyKey === 'string' ? raw.idempotencyKey : null,
    artifacts: Array.isArray(raw.artifacts)
      ? raw.artifacts.filter((item) => isPlainObject(item)).slice(0, 100)
      : [],
    error: isPlainObject(raw.error)
      ? { code: String(raw.error.code || 'MEDIA_ERROR'), message: String(raw.error.message || '').slice(0, LIMITS.errorMessage) }
      : null,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date(0).toISOString(),
    startedAt: typeof raw.startedAt === 'string' ? raw.startedAt : null,
    finishedAt: typeof raw.finishedAt === 'string' ? raw.finishedAt : null,
    nextAttemptAt: typeof raw.nextAttemptAt === 'string' ? raw.nextAttemptAt : null
  };
}

function isPaidKind(kind) {
  return PAID_JOB_KINDS.includes(kind);
}

function isTerminal(state) {
  return TERMINAL_JOB_STATES.includes(state);
}

function payloadHash(payload) {
  return 'sha256:' + crypto.createHash('sha256').update(JSON.stringify(payload === undefined ? null : payload)).digest('hex');
}

function safeErrorMessage(error) {
  const raw = String((error && error.message) || error || 'falha na operacao de midia');
  return raw
    .replace(/[A-Za-z]:[\\/][^\s"'<>|]*/g, '[CAMINHO_OCULTO]')
    .replace(/https?:\/\/[^\s"'<>]+/g, '[URL_OCULTA]')
    .replace(/\b(?:sk|pk|xi)-[A-Za-z0-9_-]{8,}/g, '[CHAVE_OCULTA]')
    .slice(0, LIMITS.errorMessage);
}

module.exports = {
  SCHEMA_VERSION,
  LIMITS,
  PROJECT_STATES,
  JOB_KINDS,
  PAID_JOB_KINDS,
  JOB_STATES,
  TERMINAL_JOB_STATES,
  ID_PREFIXES,
  MediaError,
  fail,
  isPlainObject,
  assertPlainObject,
  createId,
  isId,
  cleanString,
  cleanText,
  cleanMoney,
  cleanTags,
  normalizeBudget,
  validateProjectInput,
  normalizeProject,
  validateJobRequest,
  normalizeJob,
  isPaidKind,
  isTerminal,
  payloadHash,
  safeErrorMessage
};
