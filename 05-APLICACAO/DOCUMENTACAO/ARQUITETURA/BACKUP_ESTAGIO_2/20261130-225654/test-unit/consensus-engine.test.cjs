'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  ConsensusEngine,
  CONSENSUS_LEVELS
} = require('../../../05-APLICACAO/services/consensus-engine.cjs');

function hash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function contribution(specialistId, content, overrides = {}) {
  return {
    specialistId,
    content,
    evidence: {
      type: 'inference',
      value: hash(content),
      model: 'modelo-local-real',
      promptTokens: 10,
      completionTokens: 3,
      executionId: `exec-${specialistId}`,
      specialistId,
      at: '2026-11-28T02:00:00.000Z'
    },
    ...overrides
  };
}

function engine() {
  return new ConsensusEngine({ logger: () => {} });
}

test('E2 — strong exige dois especialistas reais com evidencia valida e sem divergencia', () => {
  const result = engine().evaluate([
    contribution('executor', 'resposta convergente'),
    contribution('verifier', 'resposta convergente')
  ]);

  assert.equal(result.level, CONSENSUS_LEVELS.STRONG);
  assert.equal(result.interventionNeeded, false);
  assert.equal(result.realSpecialistCount, 2);
  assert.deepEqual(result.validContributions, ['executor', 'verifier']);
  assert.deepEqual(result.divergences, []);
  assert.deepEqual(result.invalidContributions, []);
});

test('E2 — moderate e um real mais verificacao deterministica, nunca strong', () => {
  const result = engine().evaluate([
    contribution('executor', 'resposta unica', { confidence: 0.99 })
  ]);

  assert.equal(result.level, CONSENSUS_LEVELS.MODERATE);
  assert.equal(result.interventionNeeded, false);
  assert.equal(result.realSpecialistCount, 1);
  assert.notEqual(result.level, CONSENSUS_LEVELS.STRONG);
});

test('E2 — limited preserva divergencia integralmente e exige intervencao', () => {
  const diverging = contribution('verifier', 'resposta divergente', { confidence: 0.99 });
  const result = engine().evaluate([
    contribution('executor', 'resposta original'),
    diverging
  ]);

  assert.equal(result.level, CONSENSUS_LEVELS.LIMITED);
  assert.equal(result.interventionNeeded, true);
  assert.equal(result.divergences.length, 1);
  assert.equal(result.divergences[0].with, 'verifier');
  assert.equal(result.divergences[0].reason, 'CONTEUDO_DIVERGENTE');
  assert.equal(result.divergences[0].evidenceHash, diverging.evidence.value);
  assert.equal(result.uncertainties.some(u => u.type === 'divergent_contribution'), true);
});

test('E2 — evidencia parcial rebaixa para limited mesmo sem divergencia', () => {
  const result = engine().evaluate([
    contribution('executor', 'resposta valida'),
    contribution('verifier', 'resposta valida'),
    contribution('observer', '', { evidence: null })
  ]);

  assert.equal(result.level, CONSENSUS_LEVELS.LIMITED);
  assert.equal(result.interventionNeeded, true);
  assert.equal(result.realSpecialistCount, 2);
  assert.equal(result.invalidContributions.length, 1);
  assert.equal(result.invalidContributions[0].reason, 'CONTEUDO_VAZIO');
});

test('E2 — nenhuma evidencia valida gera nivel no', () => {
  const result = engine().evaluate([
    contribution('executor', 'resposta simulada', { simulated: true }),
    contribution('verifier', '', { evidence: null }),
    contribution('observer', 'resposta com hash adulterado', {
      evidence: { type: 'inference', value: hash('outra coisa') }
    })
  ]);

  assert.equal(result.level, CONSENSUS_LEVELS.NONE);
  assert.equal(result.interventionNeeded, true);
  assert.equal(result.validContributions.length, 0);
  assert.deepEqual(result.invalidContributions.map(i => i.reason), [
    'EXECUCAO_SIMULADA',
    'CONTEUDO_VAZIO',
    'HASH_DE_EVIDENCIA_INCONSISTENTE'
  ]);
});

test('E2 — confianca nunca promove moderate ou limited', () => {
  const moderate = engine().evaluate([
    contribution('executor', 'unica', { confidence: 1, importance: 'critical' })
  ]);
  const limited = engine().evaluate([
    contribution('executor', 'a', { confidence: 1 }),
    contribution('verifier', 'b', { confidence: 1 })
  ]);

  assert.equal(moderate.level, CONSENSUS_LEVELS.MODERATE);
  assert.equal(limited.level, CONSENSUS_LEVELS.LIMITED);
  assert.equal(limited.interventionNeeded, true);
});

test('E2 — IDs repetidos nao fabricam strong', () => {
  const result = engine().evaluate([
    contribution('executor', 'resposta repetida'),
    contribution('executor', 'resposta repetida')
  ]);

  assert.equal(result.level, CONSENSUS_LEVELS.MODERATE);
  assert.equal(result.realSpecialistCount, 1);
});

test('E2 — verificacao deterministica rejeita evidencia inconsistente', () => {
  const result = engine().evaluate([
    contribution('executor', 'conteudo original', {
      evidence: { type: 'inference', value: hash('conteudo diferente') }
    })
  ]);

  assert.equal(result.level, CONSENSUS_LEVELS.NONE);
  assert.equal(result.invalidContributions[0].reason, 'HASH_DE_EVIDENCIA_INCONSISTENTE');
});
