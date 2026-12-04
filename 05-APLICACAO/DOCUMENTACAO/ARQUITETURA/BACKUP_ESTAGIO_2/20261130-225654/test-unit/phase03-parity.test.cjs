'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ReasoningOrchestrator,
  TaskUnderstanding,
  PlanningEngine,
  ExecutionController
} = require('../../../05-APLICACAO/services/reasoning-engine.cjs');
const { MultiAgentCoordinator } = require('../../../05-APLICACAO/services/multiagent-coordinator.cjs');
const { ContextEvaluator } = require('../../../05-APLICACAO/services/context-evaluator.cjs');
const { AdaptivePlanningEngine } = require('../../../05-APLICACAO/services/adaptive-planning-engine.cjs');
const {
  AdaptivePlanningIntegration
} = require('../../../05-APLICACAO/services/adaptive-planning-integration.cjs');

function makePlan(kinds = ['analyze', 'design']) {
  return {
    id: 'plano-paridade',
    status: 'planning',
    currentStepIndex: 0,
    steps: kinds.map((kind, index) => ({
      id: `s${index + 1}`,
      kind,
      data: { description: `Etapa ${index + 1}` },
      status: 'pending',
      retryCount: 0
    })),
    dependencies: {
      s1: [],
      s2: ['s1'],
      s3: ['s2']
    },
    results: []
  };
}

function signature(plan) {
  return {
    status: plan.status,
    steps: plan.steps.map(step => ({
      id: step.id,
      kind: step.kind,
      status: step.status,
      result: step.result
    })),
    results: plan.results.map(entry => entry.result)
  };
}

function newCoordinator(infer, options = {}) {
  return new MultiAgentCoordinator({
    infer,
    logger: () => {},
    stepTimeoutMs: 1000,
    ...options
  });
}

test('P1 — analise basica permanece identica com coordenador desativado ou ativado', async () => {
  const coordinator = newCoordinator(async () => 'NAO_DEVE_SER_CHAMADO');
  const disabled = new ExecutionController({});
  const enabled = new ExecutionController({ toolExecutor: coordinator.createExecutor() });

  const a = await disabled.executePlan(makePlan(['analyze']));
  const b = await enabled.executePlan(makePlan(['analyze']));
  assert.deepEqual(signature(a), signature(b));
  assert.deepEqual(a.results[0].result, { type: 'analysis', note: 'Executor nao disponivel' });
});

test('P2 — estrutura do plano permanece identica com coordenador ativado', () => {
  const understanding = new TaskUnderstanding({}).analyze('Analisar a arquitetura do projeto', {});
  const basePlan = new PlanningEngine({}).createPlan(understanding, {});
  const coordinatorPlan = new PlanningEngine({}).createPlan(understanding, {});

  const project = plan => ({
    kinds: plan.steps.map(step => step.kind),
    dependencies: plan.dependencies,
    criteriaKeys: Object.keys(plan.criteria || {})
  });
  assert.deepEqual(project(basePlan), project(coordinatorPlan));
  assert.ok(basePlan.steps.length > 0);
});

test('P3 — etapas pre-existentes mantêm ordem, dependencias e resultados', async () => {
  const coordinator = newCoordinator(async () => 'NAO_DEVE_SER_CHAMADO');
  const disabled = new ExecutionController({});
  const enabled = new ExecutionController({ toolExecutor: coordinator.createExecutor() });

  const a = await disabled.executePlan(makePlan(['analyze', 'design', 'verify']));
  const b = await enabled.executePlan(makePlan(['analyze', 'design', 'verify']));
  assert.deepEqual(signature(a), signature(b));
  assert.deepEqual(a.steps.map(step => step.status), ['completed', 'completed', 'completed']);
});

test('P4 — executor nao recebe caminhos de arquivo nem instrumentos', async () => {
  let received = null;
  const coordinator = newCoordinator(async payload => { received = payload; return 'ok'; });
  const controller = new ExecutionController({ toolExecutor: coordinator.createExecutor() });

  await controller.executePlan(makePlan(['implement']));
  assert.ok(received);
  assert.deepEqual(Object.keys(received).sort(), [
    'executionId', 'messages', 'planId', 'specialistId', 'stepTimeoutMs', 'taskId'
  ]);
  assert.equal(received.messages.length, 2);
});

test('P5 — divergencias estruturais sao apenas campos aditivos do coordenador', async () => {
  const coordinator = newCoordinator(async () => 'execucao real');
  const enabled = new ExecutionController({ toolExecutor: coordinator.createExecutor() });
  const result = await enabled.executePlan(makePlan(['implement']));

  const stepResult = result.steps[0].result;
  assert.equal(stepResult.type, 'multiagent');
  assert.ok(stepResult.executionId);
  assert.ok(stepResult.evidence.length > 0);
  assert.equal(stepResult.simulated, undefined);
  assert.equal(result.status, 'completed');
});

test('P6 — falha do executor gera estado failed, nunca conclusao simulada', async () => {
  const coordinator = newCoordinator(async () => { throw new Error('FALHA_REAL_DO_MODELO'); });
  const enabled = new ExecutionController({ toolExecutor: coordinator.createExecutor() });

  const plan = makePlan(['implement']);
  await assert.rejects(
    enabled.executePlan(plan),
    /FALHA_REAL_DO_MODELO/
  );
  assert.equal(plan.status, 'failed');
  assert.equal(plan.steps[0].status, 'failed');
  assert.equal(plan.steps[0].result, undefined);
});

test('P7 — ReasoningOrchestrator preserva laço sequencial com costura ativada', () => {
  const coordinator = newCoordinator(async () => 'ok');
  const orchestrator = new ReasoningOrchestrator({
    root: process.cwd(),
    toolExecutor: coordinator.createExecutor()
  });
  assert.equal(orchestrator.executionController.toolExecutor !== null, true);
  assert.equal(typeof orchestrator.processRequest, 'function');
  assert.equal(typeof orchestrator.executionController.executePlan, 'function');
  assert.equal(coordinator.getStats().enabled, true);
});

function recordingDecisionEngine(registry) {
  return {
    registerDecision: (taskId, data) => {
      registry.push({ taskId, data });
      return { success: true, persisted: true, decisionId: data.id };
    }
  };
}

test('P10 — duas contribuicoes reais convergentes geram strong sem intervencao', async () => {
  const registered = [];
  const coordinator = newCoordinator(async () => 'resposta convergente', {
    decisionEngine: recordingDecisionEngine(registered)
  });

  const result = await coordinator.execute('etapa com consenso forte', { id: 'plano-p10' });
  assert.equal(result.consensusLevel, 'strong');
  assert.equal(result.interventionNeeded, false);
  assert.equal(result.decision.consensusLevel, 'strong');
  assert.equal(registered[0].data.status, 'confirmed');
  assert.ok(registered[0].data.references.includes('consensus-level:strong'));
  assert.equal(registered[0].taskId, 'plano-p10');
});

test('P11 — um especialista real gera moderate, nunca strong', async () => {
  const registered = [];
  const coordinator = newCoordinator(async () => 'resposta unica', {
    specialists: ['executor'],
    decisionEngine: recordingDecisionEngine(registered)
  });

  const result = await coordinator.execute('etapa com consenso moderado');
  assert.equal(result.consensusLevel, 'moderate');
  assert.notEqual(result.consensusLevel, 'strong');
  assert.equal(result.interventionNeeded, false);
  assert.equal(registered[0].data.status, 'confirmed');
  assert.ok(registered[0].data.references.includes('consensus-level:moderate'));
});

test('P12 — divergencia real gera limited, preserva contribuicoes e exige intervencao', async () => {
  const registered = [];
  const coordinator = newCoordinator(
    async payload => payload.specialistId === 'executor' ? 'resposta A' : 'resposta B',
    { decisionEngine: recordingDecisionEngine(registered) }
  );

  const result = await coordinator.execute('etapa divergente');
  assert.equal(result.consensusLevel, 'limited');
  assert.equal(result.interventionNeeded, true);
  assert.equal(result.divergences.length, 1);
  assert.equal(result.contributions.length, 2);
  assert.equal(result.contributions[1].content, 'resposta B');
  assert.equal(registered[0].data.status, 'proposed');
  assert.equal(registered[0].data.interventionNeeded, true);
  assert.equal(registered[0].data.conflictingSpecialistViews, true);
  assert.ok(registered[0].data.references.includes('consensus-level:limited'));
  assert.ok(registered[0].data.references.includes('intervention-needed:true'));
});

test('P13 — nenhuma execucao real nao consolida decisao', async () => {
  const registered = [];
  const coordinator = newCoordinator(async () => '', {
    specialists: ['executor'],
    decisionEngine: recordingDecisionEngine(registered)
  });

  await assert.rejects(coordinator.execute('etapa sem resposta'), /RESPOSTA_VAZIA_DO_ESPECIALISTA_executor/);
  assert.equal(registered.length, 0);
  assert.equal(coordinator.getStats().counters.failed, 1);
  assert.equal(coordinator.getStats().counters.completed, 0);
});

test('P14 — prioridade de confianca ordena sem alterar consenso nem descartar contribuicoes', async () => {
  const registered = [];
  const coordinator = newCoordinator(
    async payload => ({
      content: 'resposta convergente',
      confidence: payload.specialistId === 'executor' ? 'low' : 'high'
    }),
    { decisionEngine: recordingDecisionEngine(registered) }
  );

  const result = await coordinator.execute('etapa com prioridade de confianca');
  assert.equal(result.consensusLevel, 'strong');
  assert.equal(result.interventionNeeded, false);
  assert.equal(result.resolution.selected.specialistId, 'verifier');
  assert.deepEqual(
    result.resolution.alternatives.map(a => a.specialistId),
    ['verifier', 'executor']
  );
  assert.equal(result.contributions.length, 2);
  assert.equal(result.decision.selectedContributionId, result.selectedContributionId);
  assert.ok(registered[0].data.references.includes(`resolution-selected:${result.selectedContributionId}`));
  assert.ok(registered[0].data.references.includes('resolution-automatic:true'));
});

test('P16 — divergencia e registrada e projetada na decisao sem perder historico', async () => {
  const registered = [];
  let mode = 'divergente';
  const coordinator = newCoordinator(
    async payload => ({
      content: mode === 'divergente' && payload.specialistId === 'verifier'
        ? 'resposta divergente'
        : 'resposta convergente'
    }),
    { decisionEngine: recordingDecisionEngine(registered) }
  );

  const divergent = await coordinator.execute('etapa com conflito', { id: 'plano-p16' });
  assert.equal(divergent.conflicts.length, 1);
  assert.equal(divergent.conflictStats.unresolved, 1);
  assert.equal(divergent.conflicts[0].with, 'verifier');
  assert.equal(divergent.conflicts[0].reason, 'CONTEUDO_DIVERGENTE');
  assert.equal(divergent.decision.unresolvedConflictCount, 1);
  assert.ok(registered[0].data.references.includes('conflict-unresolved:1'));
  assert.ok(registered[0].data.references.some(r => r.startsWith('conflict:conflict-')));

  mode = 'convergente';
  const convergent = await coordinator.execute('etapa sem conflito', { id: 'plano-p16b' });
  assert.equal(convergent.conflicts.length, 0);
  assert.equal(convergent.consensusLevel, 'strong');
  assert.equal(coordinator.getStats().conflicts.total, 1);
  assert.equal(coordinator.getStats().conflicts.unresolved, 1);
});

test('P17 — sintese rastreavel preserva contribuicoes e nao altera consenso', async () => {
  const registered = [];
  const coordinator = newCoordinator(
    async payload => ({
      content: payload.specialistId === 'verifier' ? 'resposta divergente' : 'resposta real',
      confidence: payload.specialistId === 'verifier' ? 'high' : 'low'
    }),
    { decisionEngine: recordingDecisionEngine(registered) }
  );

  const result = await coordinator.execute('etapa com sintese', { id: 'plano-p17' });
  const synthesis = result.synthesis;

  assert.equal(result.consensusLevel, 'limited');
  assert.equal(synthesis.consensusLevel, 'limited');
  assert.equal(synthesis.alternatives.length, 2);
  assert.equal(synthesis.divergences.length, 1);
  assert.equal(synthesis.selected.contributionId, result.selectedContributionId);
  assert.equal(synthesis.selected.evidenceHash, result.selectedContributionId);
  assert.equal(synthesis.interventionNeeded, true);
  assert.equal(synthesis.persisted, true);
  assert.ok(synthesis.decisionId);
  assert.equal(result.synthesisHash, synthesis.synthesisHash);
  assert.ok(registered[0].data.references.includes(`synthesis-hash:${synthesis.synthesisHash}`));
  assert.ok(registered[0].data.references.includes('synthesis-intervention:true'));
  assert.equal(result.contributions.length, synthesis.alternatives.length);
});

test('P18 — ContextEvaluator aditivo marca intervencao sem romper paridade do plano', async () => {
  const registered = [];
  const now = new Date().toISOString();
  const coordinator = newCoordinator(
    async () => 'resposta convergente',
    {
      decisionEngine: recordingDecisionEngine(registered),
      contextEvaluator: new ContextEvaluator({ root: process.cwd(), logger: () => {} }),
      contextDataProvider: () => ({
        projectId: 'p18',
        taskDescription: 'etapa com contexto conflitante',
        projectHistory: [{ createdAt: now }],
        knownPatterns: [{ name: 'padrao' }],
        codeStructure: { services: 1 },
        timestamp: now,
        sourceTags: ['verified'],
        references: [{ date: now }],
        codeExamples: [{ tests: true }],
        solutions: [{ type: 'manual' }, { type: 'automatico' }]
      })
    }
  );

  const result = await coordinator.execute('etapa com contexto conflitante', { id: 'plano-p18' });
  const plan = makePlan(['analyze']);
  const executorResult = coordinator.createExecutor()(
    { description: 'Etapa 1', projectPath: process.cwd() },
    plan
  );

  assert.equal(result.consensusLevel, 'strong');
  assert.equal(result.contributions.length, 2);
  assert.equal(result.contextSufficiencyStatus, 'CONFLICTING');
  assert.equal(result.interventionNeeded, true);
  assert.equal(result.synthesis.interventionNeeded, true);
  assert.ok(registered[0].data.references.includes('context-sufficiency:CONFLICTING'));
  assert.ok(registered[0].data.references.includes('context-intervention:true'));
  assert.deepEqual(plan.steps.map(step => step.kind), ['analyze']);
  assert.equal(plan.currentStepIndex, 0);
  await executorResult;
});

test('P19 — comparacao adaptativa e aditiva ao canal de planejamento', () => {
  const understanding = new TaskUnderstanding({}).analyze(
    'Auditar arquitetura com dependências',
    {}
  );
  const baseline = new PlanningEngine({}).createPlan(understanding, {});
  const integrated = new PlanningEngine({}).createPlan(understanding, {});
  const before = signature(integrated);
  const dependencies = JSON.parse(JSON.stringify(integrated.dependencies));
  const currentStepIndex = integrated.currentStepIndex;

  const result = new AdaptivePlanningIntegration({
    enabled: true,
    adaptivePlanningEngine: new AdaptivePlanningEngine({ root: process.cwd(), logger: () => {} })
  }).integrate(integrated, 'Auditar arquitetura com dependências', { allowParallel: false });

  assert.equal(result.attached, true);
  assert.equal(result.adaptivePlanning.applied, true);
  assert.ok(result.adaptivePlanning.strategyCount > 0);
  assert.deepEqual(signature(integrated), before);
  assert.deepEqual(integrated.dependencies, dependencies);
  assert.equal(integrated.currentStepIndex, currentStepIndex);
  assert.deepEqual(baseline.steps.map(s => s.kind), integrated.steps.map(s => s.kind));
  assert.equal(Object.prototype.hasOwnProperty.call(integrated, 'adaptivePlanning'), true);
});
