'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ConflictRegistry } = require('../../../05-APLICACAO/services/conflict-registry.cjs');

const context = {
  taskId: 'plano-conflito',
  executionId: 'ma-123456',
  consensusLevel: 'limited',
  selectedContributionId: 'hash-selecionado'
};

function divergence(withId, reason, contributionId) {
  return {
    with: withId,
    reason,
    contributionId,
    evidenceHash: contributionId
  };
}

function registry() {
  return new ConflictRegistry({ logger: () => {} });
}

test('E4 — divergencia registrada com contexto integral e id deterministico', () => {
  const first = registry();
  const second = registry();
  const entry = divergence('verifier', 'CONTEUDO_DIVERGENTE', 'hash-verifier');

  const a = first.register(entry, context);
  const b = second.register(entry, context);

  assert.equal(a.id, b.id);
  assert.match(a.id, /^conflict-[a-f0-9]{16}$/);
  assert.equal(a.with, 'verifier');
  assert.equal(a.reason, 'CONTEUDO_DIVERGENTE');
  assert.equal(a.contributionId, 'hash-verifier');
  assert.equal(a.evidenceHash, 'hash-verifier');
  assert.equal(a.taskId, 'plano-conflito');
  assert.equal(a.executionId, 'ma-123456');
  assert.equal(a.consensusLevel, 'limited');
  assert.equal(a.selectedContributionId, 'hash-selecionado');
  assert.equal(a.resolved, false);
});

test('E4 — registro duplicado e idempotente', () => {
  const subject = registry();
  const entry = divergence('verifier', 'CONTEUDO_DIVERGENTE', 'hash-verifier');

  const first = subject.register(entry, context);
  const second = subject.register(entry, context);

  assert.equal(second.id, first.id);
  assert.equal(second.duplicate, true);
  assert.equal(subject.stats().total, 1);
  assert.equal(subject.stats().unresolved, 1);
});

test('E4 — registerMany preserva todas as divergencias', () => {
  const subject = registry();
  const entries = subject.registerMany([
    divergence('verifier', 'CONTEUDO_DIVERGENTE', 'hash-1'),
    divergence('observer', 'EVIDENCIA_PARCIAL', 'hash-2')
  ], context);

  assert.equal(entries.length, 2);
  assert.equal(subject.stats().total, 2);
  assert.equal(subject.stats().unresolved, 2);
  assert.equal(subject.stats().byReason.CONTEUDO_DIVERGENTE, 1);
  assert.equal(subject.stats().byReason.EVIDENCIA_PARCIAL, 1);
  assert.deepEqual(subject.unresolved().map(e => e.with), ['verifier', 'observer']);
});

test('E4 — marcar como resolvido nao apaga o registro', () => {
  const subject = registry();
  const entry = subject.register(divergence('verifier', 'CONTEUDO_DIVERGENTE', 'hash-1'), context);

  const resolved = subject.markResolved(entry.id, { rationale: 'intervencao humana' });

  assert.equal(resolved.resolved, true);
  assert.equal(resolved.resolution.rationale, 'intervencao humana');
  assert.equal(subject.stats().total, 1);
  assert.equal(subject.stats().resolved, 1);
  assert.equal(subject.stats().unresolved, 0);
  assert.equal(subject.unresolved().length, 0);
  assert.equal(subject.list().length, 1);
});

test('E4 — list devolve copias e markResolved desconhecido e inofensivo', () => {
  const subject = registry();
  subject.register(divergence('verifier', 'CONTEUDO_DIVERGENTE', 'hash-1'), context);

  const copy = subject.list()[0];
  copy.reason = 'ALTERADO';

  assert.equal(subject.list()[0].reason, 'CONTEUDO_DIVERGENTE');
  assert.equal(subject.markResolved('inexistente', {}), null);
  assert.equal(subject.stats().unresolved, 1);
});

test('E4 — entradas sem campos obrigatorios nao quebram o registro', () => {
  const subject = registry();
  const entry = subject.register({}, context);

  assert.equal(entry.with, 'desconhecido');
  assert.equal(entry.reason, 'SEM_MOTIVO');
  assert.equal(entry.contributionId, null);
  assert.equal(entry.resolved, false);
  assert.equal(subject.register(null, context), null);
});
