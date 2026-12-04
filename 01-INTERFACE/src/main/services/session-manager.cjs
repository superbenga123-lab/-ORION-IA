'use strict';

// Etapa 4 — operações de sessão sobre o histórico existente.
// Modulo aditivo: nao altera HistoryStore, ChatService nem o formato legado
// { id, title, createdAt, updatedAt, agent, messages[] }. Toda mutação passa
// por validação estrita antes de chegar ao disco.

const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/i;
const MAX_SESSIONS = 100;
const MAX_TITLE = 120;
const MAX_BRANCH_MESSAGES = 100;

function fail(message, code) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeId(value) {
  const id = text(value);
  if (!id || !ID_PATTERN.test(id) || id.length > 128) fail('Identificador de sessão inválido.', 'INVALID_ID');
  return id;
}

function normalizeTitle(value) {
  const title = text(value);
  if (!title || title.length > MAX_TITLE) fail('Informe um título de até 120 caracteres.', 'INVALID_TITLE');
  if (/[\u0000-\u001f\u007f]/.test(title)) fail('O título contém caracteres de controle.', 'INVALID_TITLE');
  return title;
}

function requireHistory(history) {
  if (!Array.isArray(history)) fail('Histórico de sessões inválido.', 'INVALID_HISTORY');
  return history;
}

function locate(history, id) {
  const index = history.findIndex((chat) => chat && typeof chat === 'object' && chat.id === id);
  if (index < 0) fail('Sessão não encontrada.', 'NOT_FOUND');
  return index;
}

function summary(chat) {
  return Object.freeze({
    id: String(chat.id),
    title: typeof chat.title === 'string' ? chat.title.slice(0, MAX_TITLE) : 'Conversa',
    createdAt: typeof chat.createdAt === 'string' ? chat.createdAt : null,
    updatedAt: typeof chat.updatedAt === 'string' ? chat.updatedAt : null,
    agent: typeof chat.agent === 'string' ? chat.agent : 'geral',
    archived: chat.archived === true,
    archivedAt: typeof chat.archivedAt === 'string' ? chat.archivedAt : null,
    parentId: typeof chat.parentId === 'string' ? chat.parentId : null,
    messageCount: Array.isArray(chat.messages) ? chat.messages.length : 0
  });
}

function updated(history, index, patch, now) {
  const next = history.slice();
  const current = next[index];
  if (!current || typeof current !== 'object' || Array.isArray(current)) {
    fail('Sessão inválida no histórico.', 'INVALID_SESSION');
  }
  next[index] = { ...current, ...patch, updatedAt: now };
  return { history: next, session: summary(next[index]) };
}

function list(history) {
  return requireHistory(history)
    .filter((chat) => chat && typeof chat === 'object' && !Array.isArray(chat) && typeof chat.id === 'string')
    .map(summary);
}

function archive(history, sessionId, now) {
  const source = requireHistory(history);
  const index = locate(source, normalizeId(sessionId));
  if (source[index].archived === true) return { history: source, session: summary(source[index]) };
  return updated(source, index, { archived: true, archivedAt: now }, now);
}

function restore(history, sessionId, now) {
  const source = requireHistory(history);
  const index = locate(source, normalizeId(sessionId));
  if (source[index].archived !== true) return { history: source, session: summary(source[index]) };
  // archivedAt precisa ser removido do objeto, nao apenas ausente no patch.
  const next = source.slice();
  const restored = { ...source[index], archived: false, updatedAt: now };
  delete restored.archivedAt;
  next[index] = restored;
  return { history: next, session: summary(restored) };
}

function rename(history, sessionId, title, now) {
  const source = requireHistory(history);
  const index = locate(source, normalizeId(sessionId));
  return updated(source, index, { title: normalizeTitle(title) }, now);
}

function remove(history, sessionId) {
  const source = requireHistory(history);
  const index = locate(source, normalizeId(sessionId));
  const removed = source[index];
  const next = source.slice();
  next.splice(index, 1);
  return { history: next, session: summary(removed) };
}

function branch(history, sessionId, options = {}, now = new Date().toISOString()) {
  const source = requireHistory(history);
  if (source.length >= MAX_SESSIONS) fail('Limite de sessões atingido.', 'LIMIT_EXCEEDED');
  const index = locate(source, normalizeId(sessionId));
  const original = source[index];
  if (!original || typeof original !== 'object' || Array.isArray(original)) {
    fail('Sessão inválida no histórico.', 'INVALID_SESSION');
  }

  const newId = normalizeId(options.newId);
  if (newId === original.id) fail('A ramificação precisa de um identificador novo.', 'DUPLICATE_ID');
  if (source.some((chat) => chat && chat.id === newId)) fail('Identificador de sessão já existente.', 'DUPLICATE_ID');

  const messages = Array.isArray(original.messages) ? original.messages : [];
  let messageLimit = messages.length;
  if (options.messageLimit !== undefined && options.messageLimit !== null) {
    if (!Number.isInteger(options.messageLimit) || options.messageLimit < 0 || options.messageLimit > MAX_BRANCH_MESSAGES) {
      fail('Limite de mensagens da ramificação inválido.', 'INVALID_MESSAGE_LIMIT');
    }
    messageLimit = Math.min(options.messageLimit, messages.length);
  }

  const baseTitle = typeof original.title === 'string' && original.title.trim()
    ? original.title.trim() : 'Conversa';
  const suffix = options.autoRename === true
    ? ` — ramificação ${String(now).slice(0, 19)}`
    : ' (ramificação)';
  const title = (baseTitle + suffix).slice(0, MAX_TITLE);

  const branched = {
    ...original,
    id: newId,
    title,
    createdAt: now,
    updatedAt: now,
    archived: false,
    archivedAt: null,
    parentId: original.id,
    branchFromMessageIndex: messageLimit,
    messages: messages.slice(0, messageLimit).map((message) => (
      message && typeof message === 'object' && !Array.isArray(message) ? { ...message } : message
    ))
  };

  return { history: [branched, ...source], session: summary(branched) };
}

module.exports = {
  list,
  archive,
  restore,
  rename,
  remove,
  delete: remove,
  branch,
  MAX_SESSIONS,
  MAX_TITLE
};
