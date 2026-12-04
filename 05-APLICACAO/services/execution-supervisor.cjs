'use strict';
const now = () => new Date().toISOString();
class ExecutionSupervisor {
  constructor(options = {}) { this.limits = { taskTimeoutMs: 120000, maxAttempts: 3, maxReplans: 5, maxConcurrentTasks: 3, maxModelCalls: 100, ...(options.limits || {}) }; this.logger = typeof options.logger === 'function' ? options.logger : () => {}; this.events = []; }
  inspect(project, runtime = {}) {
    const issues = []; const tasks = project?.tasks || []; const active = tasks.filter(t => t.status === 'RUNNING');
    if (active.length > this.limits.maxConcurrentTasks) issues.push(this._issue('CONCURRENCY_LIMIT', 'high', 'pause', { active: active.length }));
    for (const task of tasks) { if (task.status === 'RUNNING' && task.startedAt && Date.now() - Date.parse(task.startedAt) > this.limits.taskTimeoutMs) issues.push(this._issue('TASK_TIMEOUT', 'high', 'block', { taskId: task.taskId })); if ((task.attempts || 0) >= this.limits.maxAttempts) issues.push(this._issue('ATTEMPT_LIMIT', 'high', 'block', { taskId: task.taskId })); if (task.status === 'RUNNING' && task.lastProgressAt && Date.now() - Date.parse(task.lastProgressAt) > this.limits.taskTimeoutMs) issues.push(this._issue('NO_PROGRESS', 'medium', 'replan', { taskId: task.taskId })); }
    if ((runtime.replans || 0) > this.limits.maxReplans) issues.push(this._issue('REPLAN_LIMIT', 'high', 'pause', {})); if ((runtime.modelCalls || 0) > this.limits.maxModelCalls) issues.push(this._issue('MODEL_CALL_LIMIT', 'high', 'await_authorization', {}));
    const report = { projectId: project?.projectId || null, inspectedAt: now(), issues, safe: issues.length === 0 }; this.events.push(report); return report;
  }
  authorize(task, authorization) { if (!authorization || authorization.approved !== true || !authorization.actor) throw new Error('EXPLICIT_HUMAN_AUTHORIZATION_REQUIRED'); if (task.status !== 'AWAITING_AUTHORIZATION') throw new Error('TASK_NOT_AWAITING_AUTHORIZATION'); task.status = 'READY'; task.authorization = { actor: authorization.actor, approvedAt: now(), reason: authorization.reason || '' }; return task; }
  _issue(code, severity, action, evidence) { return { code, severity, action, evidence, at: now() }; }
}
module.exports = { ExecutionSupervisor };
