'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  list, archive, restore, rename, branch, MAX_SESSIONS
} = require('../../src/main/services/session-manager.cjs');

const NOW = '2026-11-28T14:00:00.000Z';

function fixture(overrides = {}) {
  return [{
    id: 'chat-1',
    title: 'Primeira sessão',
    createdAt: '2026-11-28T13:00:00.000Z',
    updatedAt: '2026-11-28T13:05:00.000Z',
    agent: 'geral',
    messages: [
      { role: 'user', content: 'pergunta um' },
      { role: 'assistant', content: 'resposta um' }
    ],
    ...overrides
  }];
}

test('list devolve resumos sem conteudo das mensagens', () => {
  const history = fixture();
  const summaries = list(history);
  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].id, 'chat-1');
  assert.equal(summaries[0].messageCount, 2);
  assert.equal(summaries[0].archived, false);
  assert.equal(Object.hasOwn(summaries[0], 'messages'), false);
  assert.throws(() => list({}), /Histórico de sessões inválido/);
});

test('arquivar marca a sessao e preserva integralmente as mensagens', () => {
  const history = fixture();
  const result = archive(history, 'chat-1', NOW);
  assert.equal(result.session.archived, true);
  assert.equal(result.session.archivedAt, NOW);
  assert.equal(result.history[0].messages.length, 2);
  assert.equal(history[0].archived, undefined, 'a entrada original nao pode ser mutada');
  assert.equal(archive(result.history, 'chat-1', NOW).history, result.history);
});

test('restaurar limpa o estado arquivado e o carimbo', () => {
  const archived = archive(fixture(), 'chat-1', NOW).history;
  const result = restore(archived, 'chat-1', NOW);
  assert.equal(result.session.archived, false);
  assert.equal(Object.hasOwn(result.history[0], 'archivedAt'), false);
  assert.equal(result.history[0].messages.length, 2);
  assert.equal(restore(result.history, 'chat-1', NOW).history, result.history);
});

test('renomear valida titulo e nao aceita caracteres de controle', () => {
  const renamed = rename(fixture(), 'chat-1', '  Novo titulo  ', NOW);
  assert.equal(renamed.session.title, 'Novo titulo');
  assert.equal(renamed.history[0].messages.length, 2);
  assert.throws(() => rename(fixture(), 'chat-1', '', NOW), /até 120 caracteres/);
  assert.throws(() => rename(fixture(), 'chat-1', 'a'.repeat(121), NOW), /até 120 caracteres/);
  assert.throws(() => rename(fixture(), 'chat-1', 'linha\nquebrada', NOW), /caracteres de controle/);
});

test('renomear rejeita identificador inexistente', () => {
  assert.throws(() => rename(fixture(), 'chat-2', 'Titulo', NOW), /não encontrada/i);
  assert.throws(() => rename(fixture(), '../fora', 'Titulo', NOW), /Identificador de sessão inválido/);
});

test('branch duplica mensagens, aplica o prefixo e registra a origem', () => {
  const result = branch(fixture(), 'chat-1', { newId: 'chat-2', autoRename: true }, NOW);
  assert.equal(result.history.length, 2);
  assert.equal(result.history[0].id, 'chat-2');
  assert.equal(result.history[0].parentId, 'chat-1');
  assert.equal(result.history[0].branchFromMessageIndex, 2);
  assert.match(result.session.title, /ramificação/);
  assert.equal(result.history[0].messages.length, 2);
  assert.notEqual(result.history[0].messages[0], fixture()[0].messages[0]);
  assert.equal(result.history[1].messages.length, 2);
});

test('branch respeita o limite de mensagens e o titulo sem renomeacao', () => {
  const result = branch(fixture(), 'chat-1', { newId: 'chat-2', messageLimit: 1 }, NOW);
  assert.equal(result.history[0].messages.length, 1);
  assert.equal(result.session.title, 'Primeira sessão (ramificação)');
  assert.throws(() => branch(fixture(), 'chat-1', { newId: 'chat-2', messageLimit: 101 }, NOW), /Limite de mensagens/);
});

test('branch rejeita ids invalidos, duplicados e limite de sessoes', () => {
  assert.throws(() => branch(fixture(), 'chat-1', {}, NOW), /Identificador de sessão inválido/);
  assert.throws(() => branch(fixture(), 'chat-1', { newId: 'chat-1' }, NOW), /identificador novo/);
  assert.throws(() => branch(fixture(), 'chat-1', { newId: '../fora' }, NOW), /Identificador de sessão inválido/);

  const full = Array.from({ length: MAX_SESSIONS }, (_value, index) => fixture({ id: `chat-${index}` }));
  assert.throws(() => branch(full, 'chat-1', { newId: 'chat-novo' }, NOW), /Limite de sessões atingido/);
});
