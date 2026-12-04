'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  TaskUnderstanding,
  PlanningEngine,
  RecoveryManager
} = require('../../../05-APLICACAO/services/reasoning-engine.cjs');

function buildPlan() {
  const understanding = new TaskUnderstanding({}).analyze('auditar arquitetura com dependências', {});
  return new PlanningEngine({ maxReplanAttempts: 1 }).createPlan(understanding, {});
}

test('E8 — falha real gera replan com historico e sem mutar o plano original', async () => {
  const plan = buildPlan();
  const originalAttempts = plan.replanAttempts;
  const originalMissing = JSON.parse(JSON.stringify(plan.understanding.missingInfo || []));
  const recovery = new RecoveryManager({
    planningEngine: new PlanningEngine({ maxReplanAttempts: 1 }),
    maxReplanAttempts: 1
  });

  const result = await recovery.handleFailure(plan, new Error('FALHA_REAL_E8'), []);

  assert.equal(result.action, 'replan');
  assert.equal(result.newPlan.replanAttempts, originalAttempts + 1);
  assert.equal(result.newPlan.previousPlanId, plan.id);
  assert.equal(result.newPlan.understanding.missingInfo.some(x => x.includes('FALHA_REAL_E8')), true);
  assert.equal(result.failureInfo.error, 'FALHA_REAL_E8');
  assert.equal(result.failureInfo.failedStepId, plan.steps[plan.currentStepIndex].id);
  assert.deepEqual(result.failureInfo.completedSteps, []);
  assert.equal(plan.replanAttempts, originalAttempts);
  assert.deepEqual(plan.understanding.missingInfo, originalMissing);
});

test('E8 — esgotado o limite, a recuperacao falha explicitamente', async () => {
  const plan = buildPlan();
  const recovery = new RecoveryManager({
    planningEngine: new PlanningEngine({ maxReplanAttempts: 1 }),
    maxReplanAttempts: 1
  });

  const first = await recovery.handleFailure(plan, new Error('PRIMEIRA_FALHA'), []);
  assert.equal(first.action, 'replan');

  const second = await recovery.handleFailure(first.newPlan, new Error('SEGUNDA_FALHA'), []);
  assert.equal(second.action, 'fail');
  assert.equal(second.plan, first.newPlan);
  assert.equal(second.failureInfo.error, 'SEGUNDA_FALHA');
});

test('E8 — rollback executa compensacoes uma unica vez em ordem inversa', async () => {
  const calls = [];
  const plan = {
    steps: [
      {
        id: 'step-1',
        status: 'completed',
        result: { rollback: () => calls.push('step-1') }
      },
      {
        id: 'step-2',
        status: 'completed',
        result: { rollback: () => calls.push('step-2') }
      },
      { id: 'step-3', status: 'pending' }
    ],
    currentStepIndex: 2
  };

  const result = await new RecoveryManager({}).attemptRecovery(plan, 'rollback');

  assert.equal(result.action, 'rolled_back');
  assert.equal(result.stepsRolledBack, 2);
  assert.deepEqual(calls, ['step-2', 'step-1']);
});

test('E8 — retry e skip mantêm estados terminais coerentes', async () => {
  const retryPlan = {
    steps: [{ id: 'step-retry', status: 'failed', error: 'FALHA', retryCount: 0 }],
    currentStepIndex: 0
  };
  const skipPlan = {
    steps: [{ id: 'step-skip', status: 'failed', error: 'FALHA' }],
    currentStepIndex: 0
  };
  const recovery = new RecoveryManager({});

  const retry = await recovery.attemptRecovery(retryPlan, 'retry');
  const skip = await recovery.attemptRecovery(skipPlan, 'skip');

  assert.equal(retry.action, 'retry');
  assert.equal(retry.retriedStepId, 'step-retry');
  assert.equal(retryPlan.steps[0].status, 'pending');
  assert.equal(retryPlan.steps[0].error, null);
  assert.equal(skip.action, 'skipped');
  assert.equal(skipPlan.steps[0].status, 'skipped');
});
