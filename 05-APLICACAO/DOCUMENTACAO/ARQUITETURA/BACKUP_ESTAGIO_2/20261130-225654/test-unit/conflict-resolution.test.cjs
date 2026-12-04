'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  ConflictResolution,
  PRIORITY_BY_CONFIDENCE,
  normalizeConfidence
} = require('../../../05-APLICACAO/services/conflict-resolution.cjs');
const { ConsensusEngine } = require('../../../05-APLICACAO/services/consensus-engine.cjs');

function hash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function contribution(specialistId, content, confidence = null, executionId = `exec-${specialistId}`) {
  return {
    specialistId,
    content,
    confidence,
    evidence: {
      type: 'inference',
      value: hash(content),
      model: 'modelo-local-real',
      executionId,
      specialistId,
      at: '2026-11-28T02:00:00.000Z'
    }
  };
}

function resolver() {
  return new ConflictResolution({ logger: () => {} });
}

test('E3 — PRIORITY_BY_CONFIDENCE e normalizacao deterministica', () => {
  assert.equal(PRIORITY_BY_CONFIDENCE.confirmed, 1);
  assert.equal(PRIORITY_BY_CONFIDENCE.high, 0.9);
  assert.equal(PRIORITY_BY_CONFIDENCE.low, 0.3);
  assert.equal(normalizeConfidence('HIGH'), 0.9);
  assert.equal(normalizeConfidence('confirmado-inexistente'), 0.5);
  assert.equal(normalizeConfidence(0.75), 0.75);
  assert.equal(normalizeConfidence(42), 1);
  assert.equal(normalizeConfidence(null), 0.5);
});

test('E3 — prioridade de confianca seleciona a contribuicao valida maior', () => {
  const low = contribution('executor', 'resposta comum', 'low');
  const high = contribution('verifier', 'resposta comum', 'high');
  const consensus = new ConsensusEngine({ logger: () => {} }).evaluate([low, high]);
  const result = resolver().resolve([low, high], consensus);

  assert.equal(result.selected.specialistId, 'verifier');
  assert.equal(result.selected.priority, 0.9);
  assert.deepEqual(result.alternatives.map(a => a.specialistId), ['verifier', 'executor']);
  assert.equal(result.automatic, true);
  assert.equal(result.requiresIntervention, false);
});

test('E3 — empate resolve por ordem de chegada de forma deterministica', () => {
  const a = contribution('executor', 'resposta comum', 0.7, 'exec-a');
  const b = contribution('verifier', 'resposta comum', 0.7, 'exec-b');
  const first = resolver().resolve([a, b], { level: 'strong', divergences: [] });
  const second = resolver().resolve([b, a], { level: 'strong', divergences: [] });

  assert.equal(first.selected.specialistId, 'executor');
  assert.equal(second.selected.specialistId, 'verifier');
  assert.equal(first.selected.executionId, 'exec-a');
  assert.equal(second.selected.executionId, 'exec-b');
});

test('E3 — evidencia invalida nao entra no ranking, mas e registrada', () => {
  const valid = contribution('executor', 'resposta valida', 'high');
  const invalid = contribution('verifier', '', 'confirmed');
  const result = resolver().resolve([valid, invalid], { level: 'limited', divergences: [] });

  assert.deepEqual(result.alternatives.map(a => a.specialistId), ['executor']);
  assert.equal(result.excluded.length, 1);
  assert.equal(result.excluded[0].specialistId, 'verifier');
  assert.equal(result.excluded[0].reason, 'CONTEUDO_VAZIO');
  assert.equal(result.automatic, false);
  assert.equal(result.requiresIntervention, true);
});

test('E3 — divergencia entre os dois primeiros bloqueia resolucao automatica', () => {
  const engine = new ConsensusEngine({ logger: () => {} });
  const first = contribution('executor', 'resposta A', 'confirmed');
  const second = contribution('verifier', 'resposta B', 'low');
  const consensus = engine.evaluate([first, second]);
  const result = resolver().resolve([first, second], consensus);

  assert.equal(consensus.level, 'limited');
  assert.equal(result.topConflict, true);
  assert.equal(result.automatic, false);
  assert.equal(result.requiresIntervention, true);
  assert.equal(result.selected.specialistId, 'executor');
  assert.ok(result.selected.contributionId === first.evidence.value);
});

test('E3 — confianca maxima nao altera o nivel de consenso', () => {
  const engine = new ConsensusEngine({ logger: () => {} });
  const first = contribution('executor', 'resposta A', 1);
  const second = contribution('verifier', 'resposta B', 1);
  const consensus = engine.evaluate([first, second]);
  const result = resolver().resolve([first, second], consensus);

  assert.equal(consensus.level, 'limited');
  assert.equal(result.consensusLevel, 'limited');
  assert.equal(result.requiresIntervention, true);
});

test('E3 — confianca ausente e neutra, nao promove', () => {
  const neutral = contribution('executor', 'resposta comum');
  const high = contribution('verifier', 'resposta comum', 'high');
  const result = resolver().resolve([neutral, high], { level: 'strong', divergences: [] });

  assert.equal(result.selected.specialistId, 'verifier');
  assert.equal(neutral.confidence, null);
});

test('E3 — sem contribuicoes validas nao ha selecao', () => {
  const invalid = contribution('executor', 'resposta');
  invalid.simulated = true;
  const result = resolver().resolve([invalid], { level: 'no', divergences: [] });

  assert.equal(result.selected, null);
  assert.equal(result.automatic, false);
  assert.equal(result.requiresIntervention, true);
  assert.equal(result.excluded.length, 1);
});
