'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  AutonomousEngine,
  TASK_TYPES,
  TASK_STATUSES,
  STEP_STATUSES,
  MAX_EXECUTION_STEPS,
  MAX_REPLAN_ATTEMPTS,
  DEFAULT_STEP_TIMEOUT_MS
} = require('../../../05-APLICACAO/services/autonomous-engine.cjs');

function newEngine(options = {}) {
  return new AutonomousEngine({ root: process.cwd(), logger: () => {}, ...options });
}

async function newTask(engine, request = 'Analise a arquitetura do projeto') {
  const received = await engine.receiveRequest(request, 'chat-1', process.cwd());
  assert.equal(received.success, true);
  return received.taskId;
}

test('AutonomousEngine — constantes definidas e exportadas', () => {
  assert.ok(MAX_EXECUTION_STEPS > 0);
  assert.ok(MAX_REPLAN_ATTEMPTS > 0);
  assert.ok(DEFAULT_STEP_TIMEOUT_MS > 0);
  assert.ok(Array.isArray(TASK_TYPES) && TASK_TYPES.length > 0);
  assert.ok(Array.isArray(TASK_STATUSES) && TASK_STATUSES.length > 0);
  assert.ok(Array.isArray(STEP_STATUSES) && STEP_STATUSES.length > 0);
});

test('AutonomousEngine — receber solicitação cria ID real e estado inicial', async () => {
  const engine = newEngine();
  const taskId = await newTask(engine);
  const status = engine.getTaskStatus(taskId);
  assert.equal(status.success, true);
  assert.equal(status.status, 'created');
  assert.match(taskId, /^task-[0-9a-f]{16}$/);
});

test('AutonomousEngine — interpretar objetivo usa o ID retornado', async () => {
  const engine = newEngine();
  const taskId = await newTask(engine, 'Analise a arquitetura do projeto');
  const result = engine.interpretObjective(taskId);
  assert.equal(result.success, true);
  assert.equal(result.objective.type, 'architecture');
  assert.match(result.objective.description, /arquitetura/);
});

test('AutonomousEngine — plano executável deriva objetivo ausente e usa dependências reais', async () => {
  const engine = newEngine();
  const taskId = await newTask(engine, 'desenvolver nova funcionalidade de login');
  const result = await engine.createExecutionPlan(taskId);

  assert.equal(result.success, true);
  assert.ok(Array.isArray(result.steps));
  assert.equal(result.totalSteps, result.steps.length);
  assert.ok(result.totalSteps > 0);

  const ids = new Set(result.steps.map(s => s.id));
  for (const step of result.steps) {
    assert.equal(ids.has(step.id), true);
    for (const dep of step.dependentOn) {
      assert.equal(ids.has(dep), true, `dependência órfã em ${step.name}: ${dep}`);
    }
  }
});

test('AutonomousEngine — distribuir responsabilidades usa o ID retornado', async () => {
  const engine = newEngine();
  const taskId = await newTask(engine, 'corrija erros de conexão');
  await engine.createExecutionPlan(taskId);
  const result = await engine.distributeResponsibilities(taskId);

  assert.equal(result.success, true);
  assert.ok(Array.isArray(result.specialists));
  assert.equal(new Set(result.specialists).size, result.specialists.length);
  assert.equal(result.assignedSteps > 0, true);
  assert.equal(engine.getTaskStatus(taskId).status, 'running');
});

test('AutonomousEngine — transições de estado são validadas', async () => {
  const engine = newEngine();
  const taskId = await newTask(engine, 'qualquer tarefa');
  assert.equal(engine.getTaskStatus(taskId).status, 'created');

  assert.equal((await engine.updateTaskState(taskId, 'planning')).success, true);
  assert.equal((await engine.updateTaskState(taskId, 'ready')).success, true);
  const invalid = await engine.updateTaskState(taskId, 'completed');
  assert.equal(invalid.success, false);
  assert.match(invalid.error, /Transição inválida/);
});

test('AutonomousEngine — finalização exige etapas com resultado real', async () => {
  const engine = newEngine();
  const taskId = await newTask(engine, 'teste de finalizacao');
  await engine.createExecutionPlan(taskId);
  await engine.distributeResponsibilities(taskId);

  const blocked = await engine.finalizeTask(taskId);
  assert.equal(blocked.success, false);
  assert.match(blocked.error, /resultados incompletos/i);

  const task = engine.activeTasks.get(taskId);
  for (const step of task.steps) {
    step.status = 'completed';
    step.result = { stepId: step.id, evidence: 'resultado observado' };
  }
  const finalized = await engine.finalizeTask(taskId);
  assert.equal(finalized.success, true);
  assert.equal(finalized.status, 'completed');
  assert.equal(finalized.evidence.completedSteps, task.steps.length);
  assert.equal(finalized.evidence.steps.every(s => s.result && !s.result.simulated), true);
});

test('AutonomousEngine — ciclo sem executor não reporta conclusão simulada', async () => {
  const engine = newEngine();
  const result = await engine.executeFullCycle('Analise o projeto ORION IA', 'chat-1', process.cwd(), {});

  assert.equal(result.success, false);
  assert.match(result.taskId, /^task-/);
  assert.equal(result.finalStatus, 'failed');
  assert.ok(result.unfinishedSteps > 0);
  assert.equal(result.evidence, null);

  const task = engine.activeTasks.get(result.taskId);
  assert.equal(task.steps.some(s => s.result && s.result.simulated), false);
  assert.equal(task.steps.some(s => s.status === 'blocked' && s.error === 'EXECUTOR_UNAVAILABLE'), true);
});

test('AutonomousEngine — status de uma e todas as tarefas usa IDs reais', async () => {
  const engine = newEngine();
  const first = await newTask(engine, 'tarefa 1');
  await engine.createExecutionPlan(first);
  const second = await newTask(engine, 'tarefa 2');
  await engine.createExecutionPlan(second);

  const one = engine.getTaskStatus(first);
  assert.equal(one.success, true);
  assert.equal(one.taskId, first);

  const all = engine.getAllTasksStatus();
  assert.equal(all.success, true);
  assert.deepEqual(
    all.tasks.map(t => t.taskId).sort(),
    [first, second].sort()
  );
});

test('AutonomousEngine — diagnóstico não lança ReferenceError', async () => {
  const engine = newEngine();
  const taskId = await newTask(engine);
  assert.equal(typeof engine.generateDiagnostics(), 'object');
  const diagnostics = engine.generateDiagnostics();
  assert.equal(diagnostics.components.selfDiagnostics.state, 'unavailable');
  assert.equal(checkpointSafe(engine, taskId), true);
});

function checkpointSafe(engine, taskId) {
  const checkpoint = engine.createCheckpoint(taskId, { reason: 'teste' });
  return checkpoint.success === true && checkpoint.checkpoint.taskId === taskId;
}
