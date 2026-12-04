'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const root = path.resolve(__dirname, '..', '..', '..');
const { ProjectExecutionManager } = require(path.join(root, '05-APLICACAO/services/project-execution-manager.cjs'));
const { DynamicTaskPlanner } = require(path.join(root, '05-APLICACAO/services/dynamic-task-planner.cjs'));
const { ExecutionSupervisor } = require(path.join(root, '05-APLICACAO/services/execution-supervisor.cjs'));
const { ContextEvaluator } = require(path.join(root, '05-APLICACAO/services/context-evaluator.cjs'));
const { AdaptivePlanningEngine } = require(path.join(root, '05-APLICACAO/services/adaptive-planning-engine.cjs'));
const { ProjectMemory } = require(path.join(root, '05-APLICACAO/services/project-memory.cjs'));

test('project completion requires accepted deliverable and evidence-backed tasks', () => {
  const manager = new ProjectExecutionManager();
  const project = manager.createProject({ name: 'A', objective: 'deliver feature' });
  const phase = manager.addPhase(project.projectId, { name: 'build' });
  const deliverable = manager.addDeliverable(project.projectId, { phaseId: phase.phaseId, description: 'artifact', acceptanceCriteria: ['test'] });
  const task = manager.addTask(project.projectId, { title: 'implement', phaseId: phase.phaseId, deliverableId: deliverable.deliverableId, acceptanceCriteria: ['test'] });
  assert.throws(() => manager.transitionTask(project.projectId, task.taskId, 'COMPLETED'), /EVIDENCE/);
  manager.transitionTask(project.projectId, task.taskId, 'COMPLETED', { evidence: [{ type: 'test', passed: true }] });
  assert.notEqual(manager.getProject(project.projectId).status, 'COMPLETED');
  manager.validateDeliverable(project.projectId, deliverable.deliverableId, { passed: true, evidence: [{ type: 'test', passed: true }] });
  assert.equal(manager.getProject(project.projectId).status, 'COMPLETED');
});

test('planner de-duplicates and preserves replan history', async () => {
  const planner = new DynamicTaskPlanner();
  const plan = await planner.buildPlan({ objective: 'build', tasks: [{ title: 'inspect' }, { title: 'Inspect' }] });
  assert.equal(plan.tasks.length, 1);
  const revised = planner.replan(plan, { reason: 'scope update', addTasks: [{ title: 'test' }], obsoleteTaskIds: [plan.tasks[0].taskId] });
  assert.equal(revised.version, 2); assert.equal(revised.history.length, 1); assert.equal(revised.tasks.some(t => t.title === 'test'), true);
});

test('supervisor detects timeout and requires explicit human approval', () => {
  const supervisor = new ExecutionSupervisor({ limits: { taskTimeoutMs: 1 } });
  const task = { taskId: 't1', status: 'RUNNING', startedAt: new Date(Date.now() - 100).toISOString(), attempts: 0 };
  const report = supervisor.inspect({ projectId: 'p', tasks: [task] });
  assert.equal(report.issues.some(x => x.code === 'TASK_TIMEOUT'), true);
  task.status = 'AWAITING_AUTHORIZATION';
  assert.throws(() => supervisor.authorize(task, { approved: true }), /EXPLICIT/);
  supervisor.authorize(task, { approved: true, actor: 'human' }); assert.equal(task.status, 'READY');
});

test('project state survives restart from isolated persistent store without duplicating tasks', () => {
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-project-recovery-'));
  try {
    const first = new ProjectExecutionManager({ storeRoot });
    const project = first.createProject({ name: 'recovery', objective: 'resume' });
    const phase = first.addPhase(project.projectId, { name: 'phase' });
    const task = first.addTask(project.projectId, { title: 'pending', phaseId: phase.phaseId });
    first.transitionTask(project.projectId, task.taskId, 'BLOCKED', { reason: 'controlled interruption' });
    const second = new ProjectExecutionManager({ storeRoot });
    const restored = second.getProject(project.projectId);
    assert.equal(restored.tasks.length, 1); assert.equal(restored.tasks[0].status, 'BLOCKED');
    assert.equal(restored.history.some(entry => entry.operation === 'task-transition'), true);
  } finally { fs.rmSync(storeRoot, { recursive: true, force: true }); }
});

test('planner rejects impossible dependency graphs', async () => {
  const planner = new DynamicTaskPlanner();
  await assert.rejects(() => planner.buildPlan({ objective: 'cycle', tasks: [
    { taskId: 'a', title: 'a', dependencies: ['b'] }, { taskId: 'b', title: 'b', dependencies: ['a'] }
  ] }), /CYCLIC_TASK_DEPENDENCY/);
  await assert.rejects(() => planner.buildPlan({ objective: 'missing', tasks: [{ taskId: 'a', title: 'a', dependencies: ['nope'] }] }), /UNKNOWN_TASK_DEPENDENCY/);
});

test('planner uses real ContextEvaluator and AdaptivePlanningEngine contracts', async () => {
  const contextEvaluator = new ContextEvaluator({ root });
  const adaptivePlanningEngine = new AdaptivePlanningEngine({ root });
  const planner = new DynamicTaskPlanner({ contextEvaluator, adaptivePlanningEngine });
  const plan = await planner.buildPlan({
    objective: 'analisar arquitetura',
    context: { sources: [{ content: 'evidence', reliability: 1, timestamp: new Date().toISOString() }] },
    tasks: [{ taskId: 'inspect', title: 'inspect' }]
  });
  assert.equal(typeof plan.context.evaluationId, 'string');
  assert.equal(Array.isArray(plan.strategies), true); assert.ok(plan.strategies.length > 0);
});

test('project lifecycle records relevant history in real ProjectMemory', () => {
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-project-memory-'));
  const workspace = path.join(storeRoot, 'workspace'); fs.mkdirSync(workspace);
  try {
    const memory = new ProjectMemory({ storeRoot });
    const manager = new ProjectExecutionManager({ storeRoot, projectMemory: memory });
    const project = manager.createProject({ name: 'memory', objective: 'audit', workspacePath: workspace });
    const recorded = memory.getProject(workspace).history;
    assert.equal(recorded.some(item => item.problem.includes(project.projectId)), true);
  } finally { fs.rmSync(storeRoot, { recursive: true, force: true }); }
});
