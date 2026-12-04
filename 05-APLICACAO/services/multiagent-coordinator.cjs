'use strict';

const crypto = require('node:crypto');
const { ConsensusEngine, CONSENSUS_LEVELS } = require('./consensus-engine.cjs');
const { ConflictResolution } = require('./conflict-resolution.cjs');
const { ConflictRegistry } = require('./conflict-registry.cjs');
const { SynthesisEngine } = require('./synthesis-engine.cjs');
const { SUFFICIENCY_STATUSES } = require('./context-evaluator.cjs');

const CONTEXT_INTERVENTION_STATUSES = new Set([
  SUFFICIENCY_STATUSES.CONFLICTING,
  SUFFICIENCY_STATUSES.UNVERIFIED,
  SUFFICIENCY_STATUSES.STALE
]);

const DEFAULT_TIMEOUT_MS = 120000;
const DEFAULT_MAX_CONCURRENCY = 2;
const MAX_PROMPT_CHARS = 12000;
const MAX_DECISION_TEXT = 240;

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function hash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

// ---------------------------------------------------------------------------
// MultiAgentCoordinator — first additive executor for Fase 03.
// It never replaces ReasoningOrchestrator: it is injected only through the
// existing ExecutionController.toolExecutor seam and only when explicitly
// enabled by the host application.
// ---------------------------------------------------------------------------

class MultiAgentCoordinator {
  constructor(options = {}) {
    if (typeof options.infer !== 'function') {
      throw new Error('MultiAgentCoordinator exige funcao infer real.');
    }

    this.infer = options.infer;
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.consensusEngine = options.consensusEngine || new ConsensusEngine({ logger: this.logger });
    this.conflictResolution = options.conflictResolution || new ConflictResolution({
      consensusEngine: this.consensusEngine,
      logger: this.logger
    });
    this.conflictRegistry = options.conflictRegistry || new ConflictRegistry({ logger: this.logger });
    this.synthesisEngine = options.synthesisEngine || new SynthesisEngine({
      consensusEngine: this.consensusEngine,
      logger: this.logger
    });
    this.decisionEngine = options.decisionEngine || null;
    this.projectMemory = options.projectMemory || null;
    // E6: optional context layer. It never touches orion:send-message.
    this.contextEvaluator = options.contextEvaluator || null;
    this.contextDataProvider = typeof options.contextDataProvider === 'function'
      ? options.contextDataProvider
      : null;
    this.maxConcurrency = positiveInteger(options.maxConcurrency, DEFAULT_MAX_CONCURRENCY);
    this.stepTimeoutMs = positiveInteger(options.stepTimeoutMs, DEFAULT_TIMEOUT_MS);
    // E1: two real specialists. Each one performs an independent inference.
    this.specialists = Array.isArray(options.specialists) && options.specialists.length
      ? options.specialists.map(String)
      : ['executor', 'verifier'];

    this.active = 0;
    this.queue = [];
    this.executions = new Map();
    this.counters = {
      accepted: 0,
      completed: 0,
      failed: 0,
      timedOut: 0,
      cancelled: 0,
      maxActive: 0
    };
  }

  // Contract expected by ExecutionController._executeToolAction.
  createExecutor() {
    return (stepData, plan) => this.execute(stepData, plan);
  }

  async execute(stepData, plan = {}) {
    const executionId = `ma-${crypto.randomBytes(6).toString('hex')}`;
    const description = typeof stepData === 'string'
      ? stepData
      : (stepData && (stepData.description || stepData.instruction || stepData.prompt));
    const taskId = (plan && plan.id) || executionId;

    if (!description || typeof description !== 'string') {
      throw new Error('Etapa sem descricao executavel.');
    }

    const execution = {
      id: executionId,
      taskId,
      status: 'queued',
      createdAt: new Date().toISOString(),
      timedOut: false,
      cancelled: false,
      cancelHandler: null
    };
    this.executions.set(executionId, execution);
    this.counters.accepted += 1;

    let acquired = false;

    try {
      await this._acquire(execution);
      acquired = true;
      execution.status = 'running';
      const contextEvaluation = this._evaluateContext(
        taskId, stepData, description, plan, execution
      );
      const contextIntervention = this._contextRequiresIntervention(contextEvaluation);
      const contribution = await this._guarded(
        () => this._run(description, execution, plan),
        execution
      );

      const consensus = this.consensusEngine.evaluate(contribution.contributions, {
        source: execution.id
      });
      const resolution = this.conflictResolution.resolve(contribution.contributions, consensus, {
        source: execution.id
      });
      const conflicts = this.conflictRegistry.registerMany(contribution.divergences, {
        taskId,
        executionId: execution.id,
        consensusLevel: consensus.level,
        selectedContributionId: resolution.selected ? resolution.selected.contributionId : null
      });
      const executionIntervention = Boolean(
        consensus.interventionNeeded
        || resolution.requiresIntervention
        || contextIntervention
        || conflicts.some(conflict => !conflict.resolved)
      );
      const synthesis = this.synthesisEngine.synthesize({
        taskId,
        executionId: execution.id,
        contributions: contribution.contributions,
        divergences: contribution.divergences,
        consensus,
        resolution,
        conflicts,
        contextEvaluation,
        contextInterventionNeeded: contextIntervention,
        source: execution.id
      });
      const decision = this._registerDecision(
        taskId, execution, description, contribution, plan, consensus, resolution, conflicts,
        synthesis, contextEvaluation, contextIntervention
      );
      const finalSynthesis = this.synthesisEngine.attachDecision(synthesis, decision);
      execution.status = 'completed';
      this.counters.completed += 1;

      return {
        type: 'multiagent',
        executionId,
        taskId,
        status: 'completed',
        contribution: contribution.content,
        contributions: contribution.contributions,
        evidence: contribution.evidence,
        specialists: contribution.specialists,
        divergences: contribution.divergences,
        consensus,
        consensusLevel: consensus.level,
        interventionNeeded: executionIntervention,
        contextEvaluation,
        contextSufficiencyStatus: contextEvaluation
          ? contextEvaluation.sufficiencyStatus || null
          : null,
        contextInterventionNeeded: contextIntervention,
        resolution,
        selectedContributionId: resolution.selected ? resolution.selected.contributionId : null,
        conflicts,
        conflictStats: this.conflictRegistry.stats(),
        synthesis: finalSynthesis,
        synthesisHash: finalSynthesis.synthesisHash,
        decision,
        completedAt: new Date().toISOString()
      };
    } catch (error) {
      if (execution.cancelled) {
        execution.status = 'cancelled';
        this.counters.cancelled += 1;
      } else if (execution.timedOut) {
        execution.status = 'timed_out';
        this.counters.timedOut += 1;
      } else {
        execution.status = 'failed';
        this.counters.failed += 1;
      }
      throw error;
    } finally {
      if (acquired) this._release();
      this.executions.delete(executionId);
    }
  }

  // -------------------------------------------------------------------------
  // Bounded concurrency: queued executions never bypass the semaphore.
  // -------------------------------------------------------------------------
  _acquire(execution) {
    if (this.active < this.maxConcurrency) {
      this._enter();
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      const entry = { execution, resolve, reject };
      this.queue.push(entry);
      execution.cancelHandler = () => {
        const index = this.queue.indexOf(entry);
        if (index >= 0) this.queue.splice(index, 1);
        execution.cancelHandler = null;
        execution.cancelled = true;
        reject(new Error('CANCELLED'));
      };
    });
  }

  _enter() {
    this.active += 1;
    if (this.active > this.counters.maxActive) this.counters.maxActive = this.active;
  }

  _release() {
    const next = this.queue.shift();
    if (next) {
      next.execution.cancelHandler = null;
      next.resolve();
      return;
    }
    this.active = Math.max(0, this.active - 1);
  }

  // -------------------------------------------------------------------------
  // Timeout and cancellation are enforced at the coordinator boundary.
  // The underlying infer implementation may still finish in background; its
  // late result is never accepted as evidence for a cancelled step.
  // -------------------------------------------------------------------------
  _guarded(operation, execution) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        execution.timedOut = true;
        reject(new Error(`STEP_TIMEOUT_${this.stepTimeoutMs}`));
      }, this.stepTimeoutMs);

      execution.cancelHandler = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        execution.cancelled = true;
        reject(new Error('CANCELLED'));
      };

      Promise.resolve()
        .then(operation)
        .then(value => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(value);
        })
        .catch(error => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(error);
        });
    });
  }

  async _run(description, execution, plan) {
    const contributions = [];

    for (const specialistId of this.specialists) {
      const messages = [
        {
          role: 'system',
          content: specialistId === 'executor'
            ? 'Voce e o executor ORION. Responda de forma objetiva e verificavel. '
              + 'Nao invente execucao de ferramentas.'
            : 'Voce e o verificador ORION. Analise a mesma etapa de forma independente '
              + 'e responda com uma verificacao objetiva. Nao repita cegamente o executor.'
        },
        {
          role: 'user',
          content: String(description).slice(0, MAX_PROMPT_CHARS)
        }
      ];

      const response = await this.infer({
        messages,
        executionId: execution.id,
        specialistId,
        taskId: execution.taskId,
        stepTimeoutMs: this.stepTimeoutMs,
        planId: plan && plan.id
      });

      const content = typeof response === 'string'
        ? response
        : (response && (response.content || (response.choices && response.choices[0]
          && response.choices[0].message && response.choices[0].message.content)));

      if (typeof content !== 'string' || content.length === 0) {
        throw new Error(`RESPOSTA_VAZIA_DO_ESPECIALISTA_${specialistId}`);
      }

      contributions.push({
        specialistId,
        content,
        confidence: response && response.confidence !== undefined ? response.confidence : null,
        evidence: {
          type: 'inference',
          value: hash(content),
          model: response && response.model ? response.model : null,
          promptTokens: response && response.usage ? response.usage.prompt_tokens : null,
          completionTokens: response && response.usage ? response.usage.completion_tokens : null,
          executionId: execution.id,
          specialistId,
          at: new Date().toISOString()
        }
      });
    }

    const primary = contributions[0];
    const divergences = [];
    for (const contribution of contributions.slice(1)) {
      if (contribution.evidence.value !== primary.evidence.value) {
        divergences.push({
          with: contribution.specialistId,
          reason: 'CONTEUDO_DIVERGENTE',
          contributionId: contribution.evidence.value,
          evidenceHash: contribution.evidence.value
        });
      }
    }

    return {
      content: primary.content,
      contributions,
      evidence: contributions.map(c => c.evidence),
      specialists: contributions.map(c => c.specialistId),
      divergences
    };
  }

  // -------------------------------------------------------------------------
  // E6: context evaluation is additive and reads only data already available
  // to the step. It never reaches orion:send-message or the sequential loop.
  // -------------------------------------------------------------------------
  _evaluateContext(taskId, stepData, description, plan, execution) {
    if (!this.contextEvaluator || typeof this.contextEvaluator.evaluateContext !== 'function') {
      return null;
    }

    try {
      const contextData = this.contextDataProvider
        ? this.contextDataProvider(stepData, description, plan, execution)
        : {
          projectId: plan && plan.id ? String(plan.id) : execution.taskId,
          taskDescription: String(description).slice(0, MAX_PROMPT_CHARS),
          timestamp: execution.createdAt,
          references: [],
          knownPatterns: plan && Array.isArray(plan.alternatives)
            ? plan.alternatives.map(String)
            : [],
          codeStructure: Boolean(plan && Array.isArray(plan.steps))
        };
      const evaluation = this.contextEvaluator.evaluateContext(
        taskId, contextData, ['taskDescription']
      );
      return evaluation && typeof evaluation === 'object' ? evaluation : null;
    } catch (error) {
      return {
        evaluationId: null,
        taskId,
        sufficiencyStatus: SUFFICIENCY_STATUSES.UNVERIFIED,
        overallAssessment: { sufficient: false, sufficiencyStatus: SUFFICIENCY_STATUSES.UNVERIFIED },
        contextError: error.message
      };
    }
  }

  _contextRequiresIntervention(evaluation) {
    if (!evaluation) return false;
    const status = evaluation.sufficiencyStatus
      || (evaluation.overallAssessment && evaluation.overallAssessment.sufficiencyStatus);
    return CONTEXT_INTERVENTION_STATUSES.has(String(status));
  }

  _registerDecision(taskId, execution, description, contribution, plan, consensus, resolution, conflicts, synthesis, contextEvaluation, contextIntervention) {
    if (!this.decisionEngine || typeof this.decisionEngine.registerDecision !== 'function') {
      return { persisted: false, reason: 'DECISION_ENGINE_UNAVAILABLE' };
    }

    const level = consensus && consensus.level ? consensus.level : CONSENSUS_LEVELS.MODERATE;
    const conflictList = Array.isArray(conflicts) ? conflicts : [];
    const unresolvedCount = conflictList.filter(conflict => !conflict.resolved).length;
    const interventionNeeded = Boolean(
      (consensus ? consensus.interventionNeeded : contribution.divergences.length > 0)
      || (resolution && resolution.requiresIntervention)
      || unresolvedCount > 0
      || contextIntervention
    );
    const status = level === CONSENSUS_LEVELS.LIMITED
      || level === CONSENSUS_LEVELS.NONE
      || interventionNeeded
      ? 'proposed'
      : 'confirmed';
    const confidence = status === 'confirmed' ? 'confirmed' : 'proposed';
    const selectedId = resolution && resolution.selected ? resolution.selected.contributionId : null;
    const automatic = Boolean(resolution && resolution.automatic);
    const contextStatus = contextEvaluation
      ? (contextEvaluation.sufficiencyStatus
        || (contextEvaluation.overallAssessment && contextEvaluation.overallAssessment.sufficiencyStatus)
        || null)
      : null;

    const uncertainties = [
      ...(consensus && Array.isArray(consensus.uncertainties) ? consensus.uncertainties : []),
      ...contribution.divergences.map(d => ({
        type: 'partial_evidence',
        description: `${d.with}: ${d.reason}`
      })),
      ...(contextIntervention
        ? [{
          type: 'context_insufficient',
          description: `Contexto ${contextStatus || 'indefinido'} exige intervencao`
        }]
        : [])
    ];

    const result = this.decisionEngine.registerDecision(taskId, {
      id: `multiagent-${execution.id}`,
      type: 'EXECUTION',
      description: `Executar etapa: ${String(description).slice(0, MAX_DECISION_TEXT)}`,
      alternatives: Array.isArray(plan && plan.alternatives) ? plan.alternatives : [],
      justification: 'Executor real injetado na costura do ReasoningOrchestrator',
      uncertainties,
      constraints: [],
      invariants: [
        'AccessPolicy e ToolBroker permanecem intactos',
        'ReasoningOrchestrator sequencial preservado',
        `consenso:${level}`
      ],
      references: [
        `execution-id:${execution.id}`,
        `evidence-hash:${contribution.evidence[0].value}`,
        `consensus-level:${level}`,
        `intervention-needed:${interventionNeeded}`,
        `resolution-selected:${selectedId || 'none'}`,
        `resolution-automatic:${automatic}`,
        `conflict-unresolved:${unresolvedCount}`,
        ...conflictList.map(conflict => `conflict:${conflict.id}`),
        `context-sufficiency:${contextStatus || 'none'}`,
        `context-intervention:${Boolean(contextIntervention)}`,
        ...this.synthesisEngine.toReferences(synthesis)
      ],
      status,
      confidence,
      interventionNeeded,
      conflictingSpecialistViews: contribution.divergences.length > 0,
      resolutionSelected: selectedId,
      resolutionAutomatic: automatic,
      conflictCount: conflictList.length,
      unresolvedConflictCount: unresolvedCount,
      contextSufficiencyStatus: contextStatus,
      contextInterventionNeeded: Boolean(contextIntervention),
      synthesisHash: synthesis ? synthesis.synthesisHash : null,
      synthesisIntervention: Boolean(synthesis && synthesis.interventionNeeded),
      source: taskId
    });

    return {
      persisted: Boolean(result && result.persisted),
      decisionId: result && result.decisionId ? result.decisionId : null,
      error: result && result.error ? result.error : null,
      consensusLevel: level,
      interventionNeeded,
      selectedContributionId: selectedId,
      automaticResolution: automatic,
      conflictCount: conflictList.length,
      unresolvedConflictCount: unresolvedCount,
      contextSufficiencyStatus: contextStatus,
      contextInterventionNeeded: Boolean(contextIntervention),
      synthesisHash: synthesis ? synthesis.synthesisHash : null,
      synthesisIntervention: Boolean(synthesis && synthesis.interventionNeeded)
    };
  }

  cancel(executionId) {
    const execution = this.executions.get(executionId);
    if (!execution) return { success: false, error: 'EXECUTION_NOT_FOUND' };
    if (typeof execution.cancelHandler !== 'function') {
      return { success: false, error: 'EXECUTION_NOT_CANCELLABLE' };
    }
    execution.cancelHandler();
    return { success: true, executionId };
  }

  getStats() {
    return {
      enabled: true,
      maxConcurrency: this.maxConcurrency,
      stepTimeoutMs: this.stepTimeoutMs,
      specialists: [...this.specialists],
      conflicts: this.conflictRegistry.stats(),
      active: this.active,
      queued: this.queue.length,
      counters: { ...this.counters }
    };
  }

  dispose() {
    for (const execution of this.executions.values()) {
      if (typeof execution.cancelHandler === 'function') execution.cancelHandler();
    }
    this.queue.length = 0;
    return this.getStats();
  }
}

module.exports = {
  MultiAgentCoordinator,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_MAX_CONCURRENCY,
  createCoordinator: options => new MultiAgentCoordinator(options)
};
