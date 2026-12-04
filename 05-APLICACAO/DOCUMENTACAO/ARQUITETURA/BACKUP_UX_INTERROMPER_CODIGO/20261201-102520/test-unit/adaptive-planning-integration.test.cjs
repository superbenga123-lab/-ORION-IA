'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  AdaptivePlanningEngine
} = require('../../../05-APLICACAO/services/adaptive-planning-engine.cjs');
const {
  AdaptivePlanningIntegration
} = require('../../../05-APLICACAO/services/adaptive-planning-integration.cjs');
const {
  TaskUnderstanding,
  PlanningEngine
} = require('../../../05-APLICACAO/services/reasoning-engine.cjs');

function engine() {
  return new AdaptivePlanningEngine({ root: process.cwd(), logger: () => {} });
}

function buildPlan() {
  const understanding = new TaskUnderstanding({}).analyze(
    'Auditar arquitetura com dependências e planejar implementação',
    {}
  );
  return new PlanningEngine({}).createPlan(understanding, {});
}

function core(plan) {
  return {
    status: plan.status,
    currentStepIndex: plan.currentStepIndex,
    steps: plan.steps,
    dependencies: plan.dependencies,
    criteria: plan.criteria,
    results: plan.results
  };
}

test('E7 — desativado nao altera o plano', () => {
  const plan = buildPlan();
  const before = JSON.parse(JSON.stringify(core(plan)));
  const result = new AdaptivePlanningIntegration({
    enabled: false,
    adaptivePlanningEngine: engine()
  }).integrate(plan, 'auditar arquitetura');

  assert.equal(result.attached, false);
  assert.equal(result.adaptivePlanning.reason, 'DISABLED');
  assert.equal(Object.prototype.hasOwnProperty.call(plan, 'adaptivePlanning'), false);
  assert.deepEqual(core(plan), before);
});

test('E7 — ativado compara estrategias reais sem tocar o plano sequencial', () => {
  const plan = buildPlan();
  const before = JSON.parse(JSON.stringify(core(plan)));
  const result = new AdaptivePlanningIntegration({
    enabled: true,
    adaptivePlanningEngine: engine()
  }).integrate(plan, 'auditar arquitetura com dependências');

  assert.equal(result.attached, true);
  assert.equal(result.adaptivePlanning.applied, true);
  assert.ok(result.adaptivePlanning.strategyCount > 0);
  assert.ok(result.adaptivePlanning.selected.id);
  assert.equal(Number.isFinite(result.adaptivePlanning.selected.score), true);
  assert.equal(result.adaptivePlanning.selected.preservesObjectives, true);
  assert.equal(result.adaptivePlanning.preserved, true);
  assert.deepEqual(core(plan), before);
  assert.notEqual(plan.currentStepIndex, undefined);
});

test('E7 — restricoes do contexto sao respeitadas na comparacao', () => {
  const plan = buildPlan();
  const result = new AdaptivePlanningIntegration({
    enabled: true,
    adaptivePlanningEngine: engine()
  }).integrate(plan, 'auditar arquitetura com dependências', {
    allowParallel: false,
    fastOnly: true,
    maxDuration: 30,
    maxResources: true
  });

  assert.equal(result.adaptivePlanning.applied, true);
  assert.equal(result.adaptivePlanning.strategies.length > 0, true);
  for (const strategy of result.adaptivePlanning.strategies) {
    assert.notEqual(strategy.type, 'parallel');
    assert.equal(strategy.preservesObjectives, true);
  }
});

test('E7 — falha do motor nao promove estrategia nem quebra o plano', () => {
  const plan = buildPlan();
  const before = JSON.parse(JSON.stringify(core(plan)));
  const faulty = {
    compareStrategies: () => { throw new Error('FALHA_ADAPTATIVA'); }
  };
  const result = new AdaptivePlanningIntegration({
    enabled: true,
    adaptivePlanningEngine: faulty
  }).integrate(plan, 'auditar arquitetura');

  assert.equal(result.adaptivePlanning.applied, false);
  assert.equal(result.adaptivePlanning.reason, 'ADAPTIVE_COMPARISON_FAILED');
  assert.equal(result.adaptivePlanning.error, 'FALHA_ADAPTATIVA');
  assert.equal(result.adaptivePlanning.preserved, true);
  assert.deepEqual(core(plan), before);
});

test('E7 — motor indisponivel e explicito', () => {
  const plan = buildPlan();
  const result = new AdaptivePlanningIntegration({ enabled: true }).integrate(plan, 'tarefa');
  assert.equal(result.attached, false);
  assert.equal(result.adaptivePlanning.reason, 'ENGINE_UNAVAILABLE');
  assert.equal(Object.prototype.hasOwnProperty.call(plan, 'adaptivePlanning'), false);
});

test('E7 — mutacao do nucleo do plano e detectada e revertida', () => {
  const plan = buildPlan();
  const intrusive = {
    compareStrategies: (_description, existingPlan) => {
      existingPlan.push({ id: 'intruso', kind: 'analyze', status: 'pending' });
      return [{ id: 'strategy-intrusa', score: 1, preservesObjectives: true }];
    }
  };

  assert.throws(
    () => new AdaptivePlanningIntegration({
      enabled: true,
      adaptivePlanningEngine: intrusive
    }).integrate(plan, 'tarefa'),
    /ADAPTIVE_PLAN_CORE_MUTATED/
  );
  assert.equal(Object.prototype.hasOwnProperty.call(plan, 'adaptivePlanning'), false);
});
