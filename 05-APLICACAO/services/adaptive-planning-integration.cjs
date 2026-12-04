'use strict';

// ---------------------------------------------------------------------------
// AdaptivePlanningIntegration — additive bridge used only by orion:reasoning:plan.
// It compares strategies without changing the sequential plan produced by
// PlanningEngine: currentStepIndex, steps and dependencies are never touched.
// ---------------------------------------------------------------------------

const CORE_KEYS = ['id', 'status', 'currentStepIndex', 'steps', 'dependencies', 'criteria', 'results'];

function coreSnapshot(plan) {
  const snapshot = {};
  for (const key of CORE_KEYS) {
    if (plan && Object.prototype.hasOwnProperty.call(plan, key)) {
      snapshot[key] = JSON.parse(JSON.stringify(plan[key]));
    }
  }
  return snapshot;
}

function sameCore(before, after) {
  return JSON.stringify(before) === JSON.stringify(after);
}

class AdaptivePlanningIntegration {
  constructor(options = {}) {
    this.enabled = options.enabled === true;
    this.engine = options.adaptivePlanningEngine || null;
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
  }

  integrate(plan, taskDescription, constraints = {}) {
    const before = coreSnapshot(plan);
    const metadata = {
      enabled: this.enabled,
      applied: false,
      strategyCount: 0,
      strategies: [],
      selected: null,
      reason: null,
      preserved: true
    };

    if (!this.enabled) {
      metadata.reason = 'DISABLED';
      return { plan, adaptivePlanning: metadata, attached: false };
    }
    if (!this.engine || typeof this.engine.compareStrategies !== 'function') {
      metadata.reason = 'ENGINE_UNAVAILABLE';
      return { plan, adaptivePlanning: metadata, attached: false };
    }

    try {
      const existingPlan = plan && Array.isArray(plan.steps) ? plan.steps : [];
      const strategies = this.engine.compareStrategies(
        typeof taskDescription === 'string' ? taskDescription : '',
        existingPlan,
        constraints && typeof constraints === 'object' ? constraints : {}
      );
      const list = Array.isArray(strategies) ? strategies : [];
      metadata.strategies = list.map(strategy => ({
        id: strategy && strategy.id ? String(strategy.id) : null,
        name: strategy && strategy.name ? String(strategy.name) : null,
        type: strategy && strategy.type ? String(strategy.type) : null,
        score: strategy && Number.isFinite(strategy.score) ? strategy.score : null,
        estimatedDuration: strategy && strategy.estimatedDuration !== undefined
          ? strategy.estimatedDuration
          : null,
        riskLevel: strategy && strategy.riskLevel ? String(strategy.riskLevel) : null,
        preservesObjectives: Boolean(strategy && strategy.preservesObjectives)
      }));
      metadata.strategyCount = metadata.strategies.length;
      metadata.selected = metadata.strategies[0] || null;
      metadata.applied = metadata.strategyCount > 0;
      if (!metadata.applied) metadata.reason = 'NO_STRATEGY';
    } catch (error) {
      metadata.reason = 'ADAPTIVE_COMPARISON_FAILED';
      metadata.error = error.message;
    }

    if (!plan || typeof plan !== 'object') {
      metadata.reason = 'PLAN_UNAVAILABLE';
      return { plan, adaptivePlanning: metadata, attached: false };
    }

    Object.defineProperty(plan, 'adaptivePlanning', {
      value: metadata,
      enumerable: true,
      configurable: true,
      writable: false
    });

    metadata.preserved = sameCore(before, coreSnapshot(plan));
    if (!metadata.preserved) {
      delete plan.adaptivePlanning;
      metadata.attached = false;
      throw new Error('ADAPTIVE_PLAN_CORE_MUTATED');
    }

    this.logger(`Planejamento adaptativo: ${metadata.strategyCount} estrategia(s), preservacao=${metadata.preserved}`);
    return { plan, adaptivePlanning: metadata, attached: true };
  }
}

module.exports = {
  AdaptivePlanningIntegration,
  CORE_KEYS
};
