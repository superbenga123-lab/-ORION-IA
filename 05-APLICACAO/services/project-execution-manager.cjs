'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const PROJECT_STATUSES = Object.freeze(['DRAFT', 'PLANNING', 'READY', 'RUNNING', 'BLOCKED', 'PAUSED', 'VALIDATING', 'COMPLETED', 'FAILED', 'CANCELLED']);
const TASK_STATUSES = Object.freeze(['PENDING', 'READY', 'QUEUED', 'RUNNING', 'COMPLETED', 'PARTIALLY_COMPLETED', 'BLOCKED', 'INCONCLUSIVE', 'AWAITING_AUTHORIZATION', 'FAILED', 'CANCELLED']);
const DELIVERABLE_STATUSES = Object.freeze(['PENDING', 'IN_PROGRESS', 'VALIDATING', 'ACCEPTED', 'REJECTED', 'BLOCKED']);
const clone = value => JSON.parse(JSON.stringify(value));
const now = () => new Date().toISOString();
const id = prefix => `${prefix}-${crypto.randomBytes(8).toString('hex')}`;

class ProjectExecutionManager {
  constructor(options = {}) {
    this.projectMemory = options.projectMemory || null;
    this.checkpointManager = options.checkpointManager || null;
    this.recoveryManager = options.recoveryManager || null;
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.storeRoot = typeof options.storeRoot === 'string' && path.isAbsolute(options.storeRoot)
      ? path.resolve(options.storeRoot) : null;
    this.storeFile = this.storeRoot ? path.join(this.storeRoot, 'project-execution', 'projects.json') : null;
    this.projects = new Map();
    this._load();
  }

  createProject(input = {}) {
    if (!input.name || !input.objective) throw new Error('PROJECT_NAME_AND_OBJECTIVE_REQUIRED');
    const createdAt = now();
    const project = {
      projectId: input.projectId || id('project'), name: String(input.name), objective: String(input.objective),
      description: String(input.description || ''), workspacePath: typeof input.workspacePath === 'string' ? input.workspacePath : null, scope: input.scope || {}, constraints: input.constraints || {},
      phases: [], deliverables: [], tasks: [], dependencies: {}, owners: input.owners || [], status: 'DRAFT',
      progress: { completed: 0, total: 0, ratio: 0 }, blockers: [], decisions: [], evidence: [],
      history: [], createdAt, updatedAt: createdAt, completedAt: null
    };
    this.projects.set(project.projectId, project);
    this._record(project, 'create', null, 'DRAFT', 'project created');
    this._touch(project);
    return clone(project);
  }

  getProject(projectId) { const p = this.projects.get(projectId); return p ? clone(p) : null; }
  listProjects() { return [...this.projects.values()].map(clone); }

  addPhase(projectId, phase = {}) {
    const p = this._project(projectId); const item = { phaseId: phase.phaseId || id('phase'), name: phase.name || 'Untitled phase', status: phase.status || 'PENDING', deliverableIds: [], taskIds: [] };
    p.phases.push(item); this._touch(p); return clone(item);
  }
  addDeliverable(projectId, value = {}) {
    const p = this._project(projectId); if (!value.description || !value.phaseId) throw new Error('DELIVERABLE_DESCRIPTION_AND_PHASE_REQUIRED');
    const phase = p.phases.find(x => x.phaseId === value.phaseId); if (!phase) throw new Error('PHASE_NOT_FOUND');
    const item = { deliverableId: value.deliverableId || id('deliverable'), description: value.description, phaseId: value.phaseId, acceptanceCriteria: value.acceptanceCriteria || [], owner: value.owner || null, status: 'PENDING', files: value.files || [], evidence: [], validation: null };
    p.deliverables.push(item); phase.deliverableIds.push(item.deliverableId); this._touch(p); return clone(item);
  }
  addTask(projectId, value = {}) {
    const p = this._project(projectId); if (!value.title) throw new Error('TASK_TITLE_REQUIRED');
    const task = { taskId: value.taskId || id('task'), title: String(value.title), objective: value.objective || value.title, phaseId: value.phaseId || null, deliverableId: value.deliverableId || null, owner: value.owner || null, competencies: value.competencies || [], acceptanceCriteria: value.acceptanceCriteria || [], status: value.requiresAuthorization ? 'AWAITING_AUTHORIZATION' : 'PENDING', evidence: [], attempts: 0, createdAt: now(), updatedAt: now() };
    p.tasks.push(task); p.dependencies[task.taskId] = [...new Set(value.dependencies || [])];
    const phase = p.phases.find(x => x.phaseId === task.phaseId); if (phase) phase.taskIds.push(task.taskId);
    this._refresh(p); return clone(task);
  }
  transitionTask(projectId, taskId, status, details = {}) {
    if (!TASK_STATUSES.includes(status)) throw new Error('INVALID_TASK_STATUS');
    const p = this._project(projectId); const task = p.tasks.find(x => x.taskId === taskId); if (!task) throw new Error('TASK_NOT_FOUND');
    const before = task.status;
    if (status === 'COMPLETED' && !this._accepted(task, details.evidence)) throw new Error('TASK_ACCEPTANCE_EVIDENCE_REQUIRED');
    task.status = status; task.evidence = details.evidence || task.evidence; task.updatedAt = now();
    if (details.reason && status === 'BLOCKED') p.blockers.push({ taskId, reason: details.reason, at: now() });
    this._record(p, 'task-transition', before, status, details.reason || '', details.evidence || []); this._refresh(p); return clone(task);
  }
  validateDeliverable(projectId, deliverableId, validation = {}) {
    const p = this._project(projectId); const d = p.deliverables.find(x => x.deliverableId === deliverableId); if (!d) throw new Error('DELIVERABLE_NOT_FOUND');
    const passed = validation.passed === true && Array.isArray(validation.evidence) && validation.evidence.length > 0;
    d.validation = { passed, evidence: validation.evidence || [], validatedAt: now(), result: validation.result || null }; d.evidence = validation.evidence || [];
    d.status = passed ? 'ACCEPTED' : 'REJECTED'; this._refresh(p); return clone(d);
  }
  setStatus(projectId, status, reason = '') { if (!PROJECT_STATUSES.includes(status)) throw new Error('INVALID_PROJECT_STATUS'); const p = this._project(projectId); this._record(p, 'project-transition', p.status, status, reason); p.status = status; this._touch(p); return clone(p); }
  checkpoint(projectId) { const p = this._project(projectId); const snapshot = clone(p); if (this.checkpointManager && typeof this.checkpointManager.save === 'function') this.checkpointManager.save(projectId, snapshot); return snapshot; }
  restore(project) { if (!project || !project.projectId) throw new Error('INVALID_PROJECT_CHECKPOINT'); this.projects.set(project.projectId, clone(project)); this._persist(); return this.getProject(project.projectId); }
  _accepted(task, evidence) { return (!task.acceptanceCriteria || task.acceptanceCriteria.length === 0) ? Array.isArray(evidence) && evidence.length > 0 : Array.isArray(evidence) && evidence.length >= task.acceptanceCriteria.length; }
  _refresh(p) { const total = p.tasks.length; const completed = p.tasks.filter(t => t.status === 'COMPLETED').length; p.progress = { completed, total, ratio: total ? completed / total : 0 }; const blocked = p.tasks.some(t => ['BLOCKED', 'AWAITING_AUTHORIZATION'].includes(t.status)); const unfinished = p.tasks.some(t => !['COMPLETED', 'CANCELLED'].includes(t.status)); const accepted = p.deliverables.every(d => d.status === 'ACCEPTED'); if (blocked) p.status = 'BLOCKED'; else if (total && !unfinished && accepted) { p.status = 'COMPLETED'; p.completedAt = now(); } else if (p.tasks.some(t => t.status === 'RUNNING')) p.status = 'RUNNING'; else if (total) p.status = 'READY'; this._touch(p); }
  _record(p, operation, previousState, nextState, rationale, evidence = []) {
    const entry = { operationId: id('op'), operation, previousState, nextState, responsible: 'system', rationale, evidence, source: 'project-execution-manager', at: now() };
    p.history.push(entry);
    if (p.workspacePath && this.projectMemory && typeof this.projectMemory.recordHistory === 'function') {
      try {
        this.projectMemory.recordHistory(p.workspacePath, {
          problem: `project:${p.projectId}:${operation}`,
          cause: rationale,
          results: `${previousState || 'none'} -> ${nextState || 'none'}`,
          references: evidence
        });
      } catch (error) { this.logger(`ProjectMemory history unavailable: ${error.message}`); }
    }
  }
  _touch(p) { p.updatedAt = now(); this._persist(); }
  _load() {
    if (!this.storeFile) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.storeFile, 'utf8'));
      if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.projects)) throw new Error('INVALID_PROJECT_STORE');
      for (const project of parsed.projects) if (project && typeof project.projectId === 'string') this.projects.set(project.projectId, project);
    } catch (error) {
      if (error.code !== 'ENOENT') this.logger(`ProjectExecutionManager store ignored: ${error.message}`);
    }
  }
  _persist() {
    if (!this.storeFile) return;
    const directory = path.dirname(this.storeFile); const temporary = this.storeFile + '.tmp';
    try {
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(temporary, JSON.stringify({ version: 1, projects: [...this.projects.values()] }, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(temporary, this.storeFile);
    } catch (error) {
      try { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); } catch {}
      throw new Error(`PROJECT_PERSISTENCE_FAILED: ${error.message}`);
    }
  }
  _project(id) { const p = this.projects.get(id); if (!p) throw new Error('PROJECT_NOT_FOUND'); return p; }
}
module.exports = { ProjectExecutionManager, PROJECT_STATUSES, TASK_STATUSES, DELIVERABLE_STATUSES };
