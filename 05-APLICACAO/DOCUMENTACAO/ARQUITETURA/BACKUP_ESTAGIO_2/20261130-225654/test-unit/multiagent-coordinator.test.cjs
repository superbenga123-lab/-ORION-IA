'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  MultiAgentCoordinator,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_MAX_CONCURRENCY,
  createCoordinator
} = require('../../../05-APLICACAO/services/multiagent-coordinator.cjs');
const {
  ContextEvaluator,
  SUFFICIENCY_STATUSES
} = require('../../../05-APLICACAO/services/context-evaluator.cjs');

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function tick() {
  return new Promise(resolve => setImmediate(resolve));
}

function hash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function newCoordinator(options = {}) {
  return new MultiAgentCoordinator({
    infer: async () => 'resultado real',
    logger: () => {},
    ...options
  });
}

test('MultiAgentCoordinator — constantes e contrato publico', () => {
  assert.ok(DEFAULT_TIMEOUT_MS > 0);
  assert.ok(DEFAULT_MAX_CONCURRENCY > 0);
  assert.throws(() => new MultiAgentCoordinator({}), /infer real/);
  const coordinator = createCoordinator({ infer: async () => 'ok' });
  assert.equal(typeof coordinator.createExecutor, 'function');
  assert.equal(typeof coordinator.execute, 'function');
  assert.equal(typeof coordinator.cancel, 'function');
  assert.equal(coordinator.getStats().enabled, true);
});

test('MultiAgentCoordinator — executor real gera evidencia primaria', async () => {
  const coordinator = newCoordinator({ infer: async () => 'ORION REAL OK' });
  const result = await coordinator.execute('Responda apenas: ORION REAL OK', { id: 'plano-1' });

  assert.equal(result.type, 'multiagent');
  assert.equal(result.status, 'completed');
  assert.equal(result.contribution, 'ORION REAL OK');
  assert.equal(result.evidence[0].type, 'inference');
  assert.equal(result.evidence[0].value, hash('ORION REAL OK'));
  assert.equal(result.evidence[0].executionId, result.executionId);
  assert.equal(result.simulated, undefined);
  assert.deepEqual(result.divergences, []);
  assert.deepEqual(result.specialists, ['executor', 'verifier']);
  assert.equal(result.contributions.length, 2);
  assert.deepEqual(
    result.contributions.map(c => c.specialistId),
    ['executor', 'verifier']
  );
});

test('MultiAgentCoordinator — createExecutor e compativel com toolExecutor', async () => {
  const coordinator = newCoordinator({ infer: async () => 'etapa concluida' });
  const executor = coordinator.createExecutor();
  const result = await executor({ description: 'Executar etapa' }, { id: 'plano-2' });
  assert.equal(result.type, 'multiagent');
  assert.equal(result.taskId, 'plano-2');
  assert.equal(result.contribution, 'etapa concluida');
});

test('MultiAgentCoordinator — semaforo limita concorrencia', async () => {
  const gate = deferred();
  let calls = 0;
  const coordinator = newCoordinator({
    infer: async () => { calls += 1; await gate.promise; return `resultado-${calls}`; },
    maxConcurrency: 1,
    stepTimeoutMs: 1000,
    specialists: ['executor']
  });

  const first = coordinator.execute('etapa 1');
  await tick();
  const second = coordinator.execute('etapa 2');
  await tick();

  assert.equal(calls, 1);
  assert.equal(coordinator.getStats().active, 1);
  assert.equal(coordinator.getStats().queued, 1);

  gate.resolve(null);
  await first;
  const result = await second;
  assert.equal(result.contribution, 'resultado-2');
  assert.equal(coordinator.getStats().counters.maxActive, 1);
  assert.equal(coordinator.getStats().active, 0);
});

test('MultiAgentCoordinator — timeout gera estado terminal explicito', async () => {
  const coordinator = newCoordinator({
    infer: () => new Promise(() => {}),
    stepTimeoutMs: 25
  });

  await assert.rejects(coordinator.execute('etapa sem resposta'), /STEP_TIMEOUT_25/);
  const stats = coordinator.getStats();
  assert.equal(stats.counters.timedOut, 1);
  assert.equal(stats.counters.completed, 0);
  assert.equal(stats.active, 0);
});

test('MultiAgentCoordinator — cancelamento de etapa na fila nao consome slot', async () => {
  const gate = deferred();
  const coordinator = newCoordinator({
    infer: async () => { await gate.promise; return 'concluida'; },
    maxConcurrency: 1,
    stepTimeoutMs: 1000
  });

  const running = coordinator.execute('etapa em execucao');
  await tick();
  const queued = coordinator.execute('etapa cancelada');
  await tick();

  const queuedId = [...coordinator.executions.keys()]
    .find(id => coordinator.executions.get(id).status === 'queued');
  assert.ok(queuedId);
  assert.equal(coordinator.cancel(queuedId).success, true);
  await assert.rejects(queued, /CANCELLED/);

  gate.resolve(null);
  await running;
  assert.equal(coordinator.getStats().counters.cancelled, 1);
  assert.equal(coordinator.getStats().active, 0);
  assert.equal(coordinator.executions.size, 0);
});

test('MultiAgentCoordinator — decisao e registrada via DecisionEngine', async () => {
  const registered = [];
  const decisionEngine = {
    registerDecision: (taskId, data) => {
      registered.push({ taskId, data });
      return { success: true, persisted: true, decisionId: data.id };
    }
  };
  const coordinator = newCoordinator({ decisionEngine });

  const result = await coordinator.execute('analisar riscos', { id: 'plano-3' });
  assert.equal(result.decision.persisted, true);
  assert.equal(result.decision.decisionId, `multiagent-${result.executionId}`);
  assert.equal(registered.length, 1);
  assert.equal(registered[0].taskId, 'plano-3');
  assert.match(registered[0].data.description, /analisar riscos/);
  assert.ok(registered[0].data.references.some(r => r.startsWith('execution-id:')));
  assert.ok(registered[0].data.references.some(r => r.startsWith('evidence-hash:')));
});

test('MultiAgentCoordinator — falha de persistencia nao é reportada como sucesso', async () => {
  const decisionEngine = {
    registerDecision: () => ({ success: false, persisted: false, error: 'FALHA_PERSISTENCIA' })
  };
  const coordinator = newCoordinator({ decisionEngine });

  const result = await coordinator.execute('etapa com persistencia indisponivel');
  assert.equal(result.status, 'completed');
  assert.equal(result.decision.persisted, false);
  assert.equal(result.decision.error, 'FALHA_PERSISTENCIA');
});

test('MultiAgentCoordinator — dispose cancela pendentes sem vazar estado', async () => {
  const coordinator = newCoordinator({
    infer: () => new Promise(() => {}),
    stepTimeoutMs: 5000
  });

  const pending = coordinator.execute('etapa pendente');
  await tick();
  const executionId = [...coordinator.executions.keys()][0];
  assert.equal(coordinator.cancel(executionId).success, true);
  await assert.rejects(pending, /CANCELLED/);
  assert.equal(coordinator.dispose().active, 0);
  assert.equal(coordinator.executions.size, 0);
});

test('E1 — executor e verificador realizam inferencias reais independentes', async () => {
  const chamadas = [];
  const coordinator = newCoordinator({
    infer: async payload => {
      chamadas.push(payload.specialistId);
      return `resposta-${payload.specialistId}`;
    }
  });

  const result = await coordinator.execute('avaliar arquitetura');
  assert.deepEqual(chamadas, ['executor', 'verifier']);
  assert.equal(result.contributions.length, 2);
  assert.notEqual(result.contributions[0].evidence.value, result.contributions[1].evidence.value);
  assert.equal(result.contributions[1].evidence.specialistId, 'verifier');
  assert.equal(result.contributions[0].evidence.specialistId, 'executor');
  assert.equal(result.contribution, 'resposta-executor');
  assert.equal(result.simulated, undefined);
});

test('E1 — divergencia do verificador e preservada integralmente', async () => {
  const coordinator = newCoordinator({
    infer: async payload => payload.specialistId === 'executor' ? 'sim' : 'nao'
  });

  const result = await coordinator.execute('resposta divergente');
  assert.equal(result.divergences.length, 1);
  assert.equal(result.divergences[0].with, 'verifier');
  assert.equal(result.divergences[0].reason, 'CONTEUDO_DIVERGENTE');
  assert.equal(result.divergences[0].contributionId, result.contributions[1].evidence.value);
  assert.equal(result.contributions[1].content, 'nao');
});

test('E1 — falha do verificador nao gera conclusao parcial', async () => {
  const coordinator = newCoordinator({
    infer: async payload => {
      if (payload.specialistId === 'verifier') throw new Error('FALHA_VERIFICADOR_REAL');
      return 'resposta-executor';
    }
  });

  await assert.rejects(coordinator.execute('etapa com verificador falho'), /FALHA_VERIFICADOR_REAL/);
  assert.equal(coordinator.getStats().counters.completed, 0);
  assert.equal(coordinator.getStats().counters.failed, 1);
  assert.equal(coordinator.executions.size, 0);
});

test('E1 — configuracao padrao usa dois especialistas reais', () => {
  const coordinator = newCoordinator({ infer: async () => 'ok' });
  assert.deepEqual(coordinator.getStats().specialists, ['executor', 'verifier']);
});

function recentContext(overrides = {}) {
  const now = new Date().toISOString();
  return {
    projectId: 'p1',
    taskDescription: 'avaliar implementacao',
    projectHistory: [{ createdAt: now }],
    knownPatterns: [{ name: 'padrao' }],
    codeStructure: { services: 1 },
    timestamp: now,
    sourceTags: ['verified'],
    references: [{ date: now }],
    codeExamples: [{ tests: true }],
    ...overrides
  };
}

function contextCoordinator(overrides = {}) {
  const registered = [];
  const evaluator = new ContextEvaluator({ root: process.cwd(), logger: () => {} });
  const coordinator = newCoordinator({
    contextEvaluator: evaluator,
    contextDataProvider: () => recentContext(overrides),
    decisionEngine: {
      registerDecision: (taskId, data) => {
        registered.push({ taskId, data });
        return { success: true, persisted: true, decisionId: data.id };
      }
    }
  });
  return { coordinator, registered };
}

test('E6 — contexto conflitante forca intervencao sem alterar consenso', async () => {
  const { coordinator, registered } = contextCoordinator({
    solutions: [{ type: 'manual' }, { type: 'automatico' }]
  });
  const result = await coordinator.execute('etapa com contexto conflitante', { id: 'plano-e6-conflict' });

  assert.equal(result.consensusLevel, 'strong');
  assert.equal(result.contextSufficiencyStatus, SUFFICIENCY_STATUSES.CONFLICTING);
  assert.equal(result.contextInterventionNeeded, true);
  assert.equal(result.interventionNeeded, true);
  assert.equal(registered[0].data.status, 'proposed');
  assert.ok(registered[0].data.references.includes('context-sufficiency:CONFLICTING'));
  assert.ok(registered[0].data.references.includes('context-intervention:true'));
  assert.ok(registered[0].data.uncertainties.some(u => u.type === 'context_insufficient'));
  assert.equal(result.synthesis.contextSufficiencyStatus, SUFFICIENCY_STATUSES.CONFLICTING);
  assert.equal(result.synthesis.contextInterventionNeeded, true);
  assert.equal(result.synthesis.interventionNeeded, true);
});

test('E6 — contexto suficiente nao cria intervencao', async () => {
  const { coordinator, registered } = contextCoordinator();
  const result = await coordinator.execute('etapa com contexto suficiente', { id: 'plano-e6-ok' });

  assert.equal(result.contextSufficiencyStatus, SUFFICIENCY_STATUSES.SUFFICIENT);
  assert.equal(result.contextInterventionNeeded, false);
  assert.equal(result.interventionNeeded, false);
  assert.equal(registered[0].data.status, 'confirmed');
  assert.ok(registered[0].data.references.includes('context-sufficiency:SUFFICIENT'));
  assert.ok(registered[0].data.references.includes('context-intervention:false'));
  assert.equal(result.synthesis.contextInterventionNeeded, false);
  assert.equal(result.synthesis.interventionNeeded, false);
});

test('E6 — provedor com falha vira UNVERIFIED e nao interrompe execucao', async () => {
  const registered = [];
  const coordinator = newCoordinator({
    contextEvaluator: new ContextEvaluator({ root: process.cwd(), logger: () => {} }),
    contextDataProvider: () => { throw new Error('FALHA_PROVEDOR_CONTEXTUAL'); },
    decisionEngine: {
      registerDecision: (taskId, data) => {
        registered.push({ taskId, data });
        return { success: true, persisted: true, decisionId: data.id };
      }
    }
  });
  const result = await coordinator.execute('etapa com provedor falho', { id: 'plano-e6-error' });

  assert.equal(result.contextSufficiencyStatus, SUFFICIENCY_STATUSES.UNVERIFIED);
  assert.equal(result.contextEvaluation.contextError, 'FALHA_PROVEDOR_CONTEXTUAL');
  assert.equal(result.contextInterventionNeeded, true);
  assert.equal(result.interventionNeeded, true);
  assert.ok(registered[0].data.references.includes('context-sufficiency:UNVERIFIED'));
});

test('E6 — ausencia do avaliador preserva compatibilidade', async () => {
  const coordinator = newCoordinator({ infer: async () => 'resultado sem contexto' });
  const result = await coordinator.execute('etapa sem contexto', { id: 'plano-e6-absent' });

  assert.equal(result.contextEvaluation, null);
  assert.equal(result.contextSufficiencyStatus, null);
  assert.equal(result.contextInterventionNeeded, false);
  assert.equal(result.synthesis.contextSufficiencyStatus, null);
  assert.equal(result.synthesis.contextInterventionNeeded, false);
});
