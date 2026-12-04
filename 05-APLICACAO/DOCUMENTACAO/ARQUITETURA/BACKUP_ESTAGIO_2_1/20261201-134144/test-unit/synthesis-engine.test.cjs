'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { SynthesisEngine } = require('../../../05-APLICACAO/services/synthesis-engine.cjs');
const { ConsensusEngine } = require('../../../05-APLICACAO/services/consensus-engine.cjs');
const { ConflictResolution } = require('../../../05-APLICACAO/services/conflict-resolution.cjs');
const { ConflictRegistry } = require('../../../05-APLICACAO/services/conflict-registry.cjs');

function hash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function contribution(specialistId, content, confidence = null) {
  return {
    specialistId,
    content,
    confidence,
    evidence: {
      type: 'inference',
      value: hash(content),
      model: 'modelo-local-real',
      executionId: `ma-${specialistId}`,
      specialistId,
      at: '2026-11-28T02:00:00.000Z'
    }
  };
}

function engine() {
  return new SynthesisEngine({ logger: () => {} });
}

function build(contributions) {
  const consensusEngine = new ConsensusEngine({ logger: () => {} });
  const consensus = consensusEngine.evaluate(contributions);
  const resolution = new ConflictResolution({ consensusEngine, logger: () => {} })
    .resolve(contributions, consensus);
  return { consensus, resolution };
}

test('E5 — selecao aponta para contribuicao real com contributionId e evidenceHash', () => {
  const contributions = [
    contribution('executor', 'resposta real', 'low'),
    contribution('verifier', 'resposta real', 'high')
  ];
  const { consensus, resolution } = build(contributions);
  const synthesis = engine().synthesize({
    taskId: 'plano-sintese', contributions, consensus, resolution
  });

  assert.equal(synthesis.consensusLevel, 'strong');
  assert.equal(synthesis.selected.specialistId, 'verifier');
  assert.equal(synthesis.selected.contributionId, hash('resposta real'));
  assert.equal(synthesis.selected.evidenceHash, hash('resposta real'));
  assert.equal(synthesis.selected.content, 'resposta real');
  assert.equal(synthesis.interventionNeeded, false);
});

test('E5 — alternativas preservam todas as contribuicoes e marcam divergencia', () => {
  const contributions = [
    contribution('executor', 'resposta A'),
    contribution('verifier', 'resposta B')
  ];
  const { consensus, resolution } = build(contributions);
  const synthesis = engine().synthesize({
    taskId: 'plano-divergente', contributions, consensus, resolution
  });

  assert.equal(synthesis.alternatives.length, 2);
  assert.deepEqual(synthesis.alternatives.map(a => a.specialistId), ['executor', 'verifier']);
  assert.equal(synthesis.alternatives[0].divergence, true);
  assert.equal(synthesis.alternatives[1].divergence, true);
  assert.equal(synthesis.divergences.length, 1);
  assert.equal(synthesis.divergences[0].with, 'verifier');
  assert.equal(synthesis.divergences[0].evidenceHash, hash('resposta B'));
});

test('E5 — evidencia invalida e registrada, nunca selecionada', () => {
  const valid = contribution('executor', 'resposta valida', 'high');
  const invalid = contribution('verifier', '', 'confirmed');
  const { consensus, resolution } = build([valid, invalid]);
  const synthesis = engine().synthesize({
    taskId: 'plano-evidencia', contributions: [valid, invalid], consensus, resolution
  });

  assert.equal(synthesis.selected.specialistId, 'executor');
  assert.equal(synthesis.alternatives.length, 2);
  assert.equal(synthesis.alternatives[1].valid, false);
  assert.equal(synthesis.alternatives[1].invalidReason, 'CONTEUDO_VAZIO');
  assert.ok(synthesis.uncertainties.some(u => u.type === 'invalid_evidence'));
  assert.equal(synthesis.interventionNeeded, true);
});

test('E5 — conflito nao resolvido impede sintese automatica', () => {
  const contributions = [contribution('executor', 'resposta real')];
  const { consensus, resolution } = build(contributions);
  const conflicts = new ConflictRegistry({ logger: () => {} }).registerMany(
    [{ with: 'verifier', reason: 'CONTEUDO_DIVERGENTE', contributionId: hash('outra') }],
    { taskId: 'plano-conflito', executionId: 'ma-1' }
  );
  const synthesis = engine().synthesize({
    taskId: 'plano-conflito', contributions, consensus, resolution, conflicts
  });

  assert.equal(resolution.automatic, true);
  assert.equal(synthesis.unresolvedConflictCount, 1);
  assert.equal(synthesis.interventionNeeded, true);
  assert.ok(synthesis.uncertainties.some(u => u.type === 'unresolved_conflict'));
  assert.equal(synthesis.divergences[0].resolved, false);
});

test('E5 — confianca nao promove nivel nem inventa conteudo', () => {
  const contributions = [
    contribution('executor', 'resposta A', 1),
    contribution('verifier', 'resposta B', 1)
  ];
  const { consensus, resolution } = build(contributions);
  const synthesis = engine().synthesize({
    taskId: 'plano-confianca', contributions, consensus, resolution
  });

  assert.equal(consensus.level, 'limited');
  assert.equal(synthesis.consensusLevel, 'limited');
  assert.equal(synthesis.interventionNeeded, true);
  assert.ok(['resposta A', 'resposta B'].includes(synthesis.selected.content));
  assert.equal(synthesis.alternatives[0].confidenceDeclared, 1);
});

test('E5 — hash e deterministo e muda com a selecao', () => {
  const first = contribution('executor', 'resposta comum', 'low');
  const firstHigh = contribution('verifier', 'resposta comum', 'high');
  const secondLow = contribution('verifier', 'resposta comum', 'low');
  const a = build([first, firstHigh]);
  const b = build([first, secondLow]);

  const one = engine().synthesize({
    taskId: 'plano-hash', contributions: [first, firstHigh], consensus: a.consensus,
    resolution: a.resolution
  });
  const two = engine().synthesize({
    taskId: 'plano-hash', contributions: [first, firstHigh], consensus: a.consensus,
    resolution: a.resolution
  });
  const other = engine().synthesize({
    taskId: 'plano-hash', contributions: [first, secondLow], consensus: b.consensus,
    resolution: b.resolution
  });

  assert.equal(one.synthesisHash, two.synthesisHash);
  assert.equal(one.selected.specialistId, 'verifier');
  assert.equal(other.selected.specialistId, 'executor');
  assert.notEqual(one.synthesisHash, other.synthesisHash);
});

test('E5 — decisao projetada por marcadores, sem campo obrigatorio novo', () => {
  const contributions = [contribution('executor', 'resposta real')];
  const { consensus, resolution } = build(contributions);
  const subject = engine();
  const synthesis = subject.synthesize({
    taskId: 'plano-decisao', contributions, consensus, resolution
  });
  const final = subject.attachDecision(synthesis, {
    decisionId: 'multiagent-ma-1', persisted: true
  });

  assert.equal(final.decisionId, 'multiagent-ma-1');
  assert.equal(final.persisted, true);
  assert.deepEqual(subject.toReferences(final), [
    `synthesis-hash:${final.synthesisHash}`,
    `synthesis-selection:${final.selected.contributionId}`,
    'synthesis-intervention:false'
  ]);
});

test('E5 — selecao inexistente nao gera conteudo sintetico', () => {
  const contributions = [contribution('executor', 'resposta real')];
  const { consensus, resolution } = build(contributions);
  const unknown = {
    ...resolution,
    selected: {
      ...resolution.selected,
      specialistId: 'inexistente',
      contributionId: hash('conteudo inventado')
    }
  };
  const synthesis = engine().synthesize({
    taskId: 'plano-sem-selecao', contributions, consensus, resolution: unknown
  });

  assert.equal(synthesis.selected, null);
  assert.equal(synthesis.interventionNeeded, true);
  assert.ok(synthesis.rationale.includes('sem selecao'));
  assert.equal(synthesis.alternatives.length, 1);
});

test('E5 — entrada vazia e segura', () => {
  const synthesis = engine().synthesize({ taskId: 'plano-vazio' });

  assert.equal(synthesis.selected, null);
  assert.deepEqual(synthesis.alternatives, []);
  assert.deepEqual(synthesis.divergences, []);
  assert.equal(synthesis.interventionNeeded, true);
  assert.match(synthesis.synthesisHash, /^[a-f0-9]{64}$/);
});
