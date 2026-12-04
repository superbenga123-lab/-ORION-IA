'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ContextEvaluator,
  SUFFICIENCY_STATUSES
} = require('../../../05-APLICACAO/services/context-evaluator.cjs');

function evaluator() {
  return new ContextEvaluator({ root: process.cwd(), logger: () => {} });
}

function recentContext(overrides = {}) {
  return {
    projectId: 'p1',
    taskDescription: 'auditar arquitetura',
    projectHistory: [{ createdAt: new Date().toISOString() }],
    knownPatterns: [{ name: 'padrao' }],
    codeStructure: { services: 1 },
    timestamp: new Date().toISOString(),
    sourceTags: ['verified'],
    references: [{ date: new Date().toISOString() }],
    codeExamples: [{ tests: true }],
    ...overrides
  };
}

test('ContextEvaluator — nenhum score retornado é NaN', () => {
  const ce = evaluator();
  const samples = [
    {},
    { timestamp: 'data-invalida' },
    { sourceTags: 'nao-e-array' },
    { references: [{ date: 'invalida' }] },
    recentContext({ solutions: [{ type: 'a' }, { type: 'b' }] })
  ];

  for (const sample of samples) {
    const result = ce.evaluateContext(`task-${Math.random()}`, sample, []);
    assert.equal(Number.isFinite(result.contextScore), true);
    assert.equal(Number.isFinite(result.overallAssessment.score), true);
    assert.equal(Number.isFinite(result.overallAssessment.severityScore), true);
    assert.equal(Number.isFinite(result.currencyAssessment.score), true);
    assert.equal(Number.isFinite(result.reliabilityAssessment.score), true);
  }
});

test('ContextEvaluator — seis estados de suficiência são produzidos', () => {
  const ce = evaluator();
  const oldDate = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();

  const cases = [
    ['sufficient', recentContext(), SUFFICIENCY_STATUSES.SUFFICIENT],
    ['partial', {}, SUFFICIENCY_STATUSES.PARTIALLY_SUFFICIENT],
    ['insufficient', { timestamp: 'invalida', sourceTags: ['rumor', 'speculative'] }, SUFFICIENCY_STATUSES.INSUFFICIENT],
    ['conflicting', recentContext({ solutions: [{ type: 'a' }, { type: 'b' }] }), SUFFICIENCY_STATUSES.CONFLICTING],
    ['stale', recentContext({ timestamp: oldDate }), SUFFICIENCY_STATUSES.STALE],
    ['unverified', recentContext({ sourceTags: ['rumor', 'speculative', 'guess'], references: [], codeExamples: [] }), SUFFICIENCY_STATUSES.UNVERIFIED]
  ];

  for (const [name, contextData, expected] of cases) {
    const result = ce.evaluateContext(`state-${name}`, contextData, []);
    assert.equal(result.sufficiencyStatus, expected, `estado inesperado para ${name}`);
    assert.equal(result.overallAssessment.sufficiencyStatus, expected);
  }
});

test('ContextEvaluator — contradições reais geram severidade e score rastreáveis', () => {
  const ce = evaluator();
  const result = ce.evaluateContext('conflict-1', recentContext({
    solutions: [{ type: 'manual' }, { type: 'automatico' }]
  }), []);

  assert.ok(result.contradictionAnalysis.count >= 1);
  assert.equal(result.contradictionAnalysis.severity, 'high');
  assert.equal(result.contradictionAnalysis.severityRank, 3);
  assert.equal(result.contradictionAnalysis.severityScore, 1);
  assert.equal(result.overallAssessment.severity, 'high');
  assert.equal(result.sufficient, false);
});

test('ContextEvaluator — ausência de evidência não é resultado positivo', () => {
  const ce = evaluator();
  const empty = ce.evaluateContext('empty-1', {}, ['arquitetura']);
  assert.deepEqual(empty.missingInformation, ['arquitetura']);
  assert.equal(empty.sufficient, false);
  assert.equal(empty.requiresFurtherInvestigation, true);

  const invalidDate = ce.evaluateContext('invalid-1', { timestamp: 'invalida' }, []);
  assert.equal(invalidDate.sufficient, false);
  assert.match(invalidDate.currencyAssessment.details.join(' '), /inválida/i);
});

test('ContextEvaluator — histórico e fallback preservam estado consistente', () => {
  const ce = evaluator();
  ce.evaluateContext('history-1', recentContext(), []);
  ce.evaluateContext('history-1', {}, []);
  assert.equal(ce.evaluationHistory.get('history-1').length, 2);

  const fallback = ce._getFallbackEvaluation('fallback-1', ['x']);
  assert.equal(fallback.sufficiencyStatus, SUFFICIENCY_STATUSES.INSUFFICIENT);
  assert.equal(Number.isFinite(fallback.overallAssessment.score), true);
  assert.deepEqual(fallback.missingInformation, ['x']);
});
