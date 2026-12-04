'use strict';
const crypto = require('node:crypto');
const clone = x => JSON.parse(JSON.stringify(x));
const now = () => new Date().toISOString();
class DynamicTaskPlanner {
  constructor(options = {}) { this.contextEvaluator = options.contextEvaluator || null; this.adaptivePlanningEngine = options.adaptivePlanningEngine || null; this.maxTasks = options.maxTasks || 100; this.maxReplans = options.maxReplans || 5; }
  async buildPlan(input = {}) {
    if (!input.objective) throw new Error('OBJECTIVE_REQUIRED');
    const context = this.contextEvaluator && typeof this.contextEvaluator.evaluateContext === 'function'
      ? await this.contextEvaluator.evaluateContext(input.context?.taskId || input.objective, input.context || {}, input.requestedInformation || [])
      : null;
    const candidates = Array.isArray(input.tasks) && input.tasks.length ? input.tasks : [{ title: input.objective, objective: input.objective }];
    if (candidates.length > this.maxTasks) throw new Error('TASK_LIMIT_EXCEEDED');
    const tasks = []; for (const raw of candidates) { if (this._duplicate(tasks, raw)) continue; tasks.push({ taskId: raw.taskId || `task-${crypto.randomBytes(6).toString('hex')}`, title: raw.title || raw.objective, objective: raw.objective || raw.title, dependencies: [...new Set(raw.dependencies || [])], competencies: raw.competencies || [], acceptanceCriteria: raw.acceptanceCriteria || [], status: 'PENDING', obsolete: false }); }
    this._validateDependencies(tasks);
    const strategies = this.adaptivePlanningEngine && typeof this.adaptivePlanningEngine.compareStrategies === 'function' ? this.adaptivePlanningEngine.compareStrategies(input.objective, tasks, input.constraints || {}) : [];
    return { planId: `plan-${crypto.randomBytes(6).toString('hex')}`, objective: input.objective, context, tasks, strategies, version: 1, history: [], createdAt: now(), updatedAt: now() };
  }
  replan(plan, change = {}) {
    if (!plan || !Array.isArray(plan.tasks)) throw new Error('INVALID_PLAN'); if ((plan.history || []).length >= this.maxReplans) throw new Error('REPLAN_LIMIT_EXCEEDED');
    const before = clone(plan); const preserved = plan.tasks.filter(t => !change.removeTaskIds?.includes(t.taskId)); const additions = (change.addTasks || []).filter(t => !this._duplicate(preserved, t)).map(t => ({ ...t, taskId: t.taskId || `task-${crypto.randomBytes(6).toString('hex')}`, status: 'PENDING', obsolete: false }));
    for (const t of plan.tasks) if (change.obsoleteTaskIds?.includes(t.taskId)) { t.obsolete = true; t.status = 'CANCELLED'; }
    plan.tasks = [...preserved, ...additions]; plan.version += 1; plan.updatedAt = now(); plan.history.push({ reason: change.reason || 'context changed', previousPlan: before, preservedTaskIds: preserved.map(t => t.taskId), addedTaskIds: additions.map(t => t.taskId), removedTaskIds: change.removeTaskIds || [], changedDependencies: change.changedDependencies || [], impacts: change.impacts || [], at: now() }); return clone(plan);
  }
  _duplicate(tasks, raw) { const signature = String(raw.objective || raw.title || '').trim().toLowerCase(); return tasks.some(t => String(t.objective || t.title).trim().toLowerCase() === signature && !t.obsolete); }
  _validateDependencies(tasks) {
    const ids = new Set(tasks.map(task => task.taskId));
    const visiting = new Set(); const visited = new Set();
    const visit = task => {
      if (visiting.has(task.taskId)) throw new Error('CYCLIC_TASK_DEPENDENCY');
      if (visited.has(task.taskId)) return;
      visiting.add(task.taskId);
      for (const depId of task.dependencies) {
        if (!ids.has(depId)) throw new Error('UNKNOWN_TASK_DEPENDENCY');
        visit(tasks.find(item => item.taskId === depId));
      }
      visiting.delete(task.taskId); visited.add(task.taskId);
    };
    for (const task of tasks) visit(task);
  }
}
module.exports = { DynamicTaskPlanner };
