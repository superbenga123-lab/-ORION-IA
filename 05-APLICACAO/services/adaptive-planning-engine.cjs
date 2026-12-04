'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_STRATEGY_COMPARISONS = 10;
const STRATEGY_SCORE_THRESHOLD = 0.55;
const PLAN_PRESERVATION_DEPTH = 3;

// ---------------------------------------------------------------------------
// Adaptive Planning Engine — responsible for comparing execution strategies,
// evaluating costs and risks, identifying dependencies, and choosing the most
// efficient sequence while preserving original objectives and constraints.
// ---------------------------------------------------------------------------

class AdaptivePlanningEngine {
  constructor(options = {}) {
    this.root = path.resolve(options.root || process.cwd());
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.reasoningEngine = options.reasoningEngine || null;
    this.codeIntelligence = options.codeIntelligence || null;
    this.projectMemory = options.projectMemory || null;
    this.modelRouter = options.modelRouter || null;
    this.logger(`AdaptivePlanningEngine initialized for root: ${this.root}`);
  }

  // -------------------------------------------------------------------------
  // Compare multiple execution strategies and score them
  // -------------------------------------------------------------------------
  compareStrategies(taskDescription, existingPlan = [], constraints = {}) {
    try {
      const lower = String(taskDescription).toLowerCase();

      // Strategy categories based on task type
      const strategies = this._generateStrategies(lower, existingPlan, constraints);

      if (strategies.length === 0) {
        return this._getDefaultStrategy();
      }

      // Score each strategy
      const scoredStrategies = strategies.map(strategy => ({
        ...strategy,
        score: this._scoreStrategy(strategy, constraints)
      }));

      // Sort by score (descending)
      scoredStrategies.sort((a, b) => b.score - a.score);

      // Return top strategy or top 3 if multiple are viable
      const viable = scoredStrategies.filter(s => s.score >= STRATEGY_SCORE_THRESHOLD);
      return viable.length > 0 ? viable : [scoredStrategies[0]];
    } catch (error) {
      this.logger(`Erro ao comparar estratégias: ${error.message}`);
      return this._getDefaultStrategy();
    }
  }

  // -------------------------------------------------------------------------
  // Generate strategy options based on task analysis
  // -------------------------------------------------------------------------
  _generateStrategies(lower, existingPlan, constraints) {
    const strategies = [];

    // Strategy 1: Direct execution ( fastest, lowest overhead)
    strategies.push({
      id: 'strategy-direct',
      name: 'Execução Direta',
      description: 'Executar as etapas sequencialmente sem otimizações complexas',
      type: 'direct',
      estimatedDuration: this._estimateDuration(lower, 'fast'),
      riskLevel: 'low',
      resourceEfficiency: 'high',
      dependencies: this._identifyDependencies(lower, 'simple'),
      preservesObjectives: true,
      constraintsViolated: this._checkConstraints('direct', constraints)
    });

    // Strategy 2: Parallel execution (when tasks are independent)
    strategies.push({
      id: 'strategy-parallel',
      name: 'Execução Paralela Controlada',
      description: 'Executar etapas independentes em paralelo dentro do limite de concorrência',
      type: 'parallel',
      estimatedDuration: this._estimateDuration(lower, 'medium'),
      riskLevel: 'medium',
      resourceEfficiency: 'medium',
      dependencies: this._identifyDependencies(lower, 'complex'),
      preservesObjectives: true,
      constraintsViolated: this._checkConstraints('parallel', constraints)
    });

    // Strategy 3: Phased approach with checkpoints
    strategies.push({
      id: 'strategy-phased',
      name: 'Abordagem em fases com checkpoints',
      description: 'Dividir em fases com checkpoints de validação entre fases',
      type: 'phased',
      estimatedDuration: this._estimateDuration(lower, 'long'),
      riskLevel: 'low',
      resourceEfficiency: 'medium',
      dependencies: this._identifyDependencies(lower, 'moderate'),
      preservesObjectives: true,
      constraintsViolated: this._checkConstraints('phased', constraints)
    });

    // Strategy 4: Research-first approach
    if (lower.includes('pesquis') || lower.includes('investig') || lower.includes('analisar')) {
      strategies.push({
        id: 'strategy-research-first',
        name: 'Pesquisa First',
        description: 'Coletar informações e analisar antes de implementar',
        type: 'research-first',
        estimatedDuration: this._estimateDuration(lower, 'long'),
        riskLevel: 'medium',
        resourceEfficiency: 'medium',
        dependencies: this._identifyDependencies(lower, 'research'),
        preservesObjectives: true,
        constraintsViolated: this._checkConstraints('research', constraints)
      });
    }

    // Strategy 5: Risk-mitigation approach for complex tasks
    if (lower.includes('complex') || lower.includes('risk') || lower.includes('risco')) {
      strategies.push({
        id: 'strategy-risk-mitigation',
        name: 'Mitigação de Riscos',
        description: 'Identificar riscos potenciais primeiro e planejar contingências',
        type: 'risk-mitigation',
        estimatedDuration: this._estimateDuration(lower, 'long'),
        riskLevel: 'high',
        resourceEfficiency: 'low',
        dependencies: this._identifyDependencies(lower, 'complex'),
        preservesObjectives: true,
        constraintsViolated: this._checkConstraints('risk-mitigation', constraints)
      });
    }

    return strategies.filter(s => this._strategyMeetsConstraints(s, constraints));
  }

  // -------------------------------------------------------------------------
  // Score a strategy based on constraints, risk, duration, and objectives
  // -------------------------------------------------------------------------
  _scoreStrategy(strategy, constraints) {
    let score = 1.0;

    // Penalize based on risk level
    const riskPenalties = { low: 0, medium: 0.15, high: 0.35 };
    score -= (riskPenalties[strategy.riskLevel] || 0.15);

    // Penalize based on resource efficiency
    const efficiencyBonuses = { high: 0.1, medium: 0, low: -0.1 };
    score += (efficiencyBonuses[strategy.resourceEfficiency] || 0);

    // Penalize based on duration vs constraints
    if (constraints.maxDuration && strategy.estimatedDuration > constraints.maxDuration) {
      score -= 0.2 * (strategy.estimatedDuration / constraints.maxDuration);
    }

    // Preserve objectives bonus
    if (strategy.preservesObjectives) score += 0.1;

    // Penalize constraints violations
    score -= (strategy.constraintsViolated || 0) * 0.1;

    // Ensure score stays in valid range
    return Math.max(0, Math.min(1, score));
  }

  // -------------------------------------------------------------------------
  // Check if strategy meets all constraints
  // -------------------------------------------------------------------------
  _strategyMeetsConstraints(strategy, constraints) {
    if (!constraints) return true;

    const issues = [];

    if (constraints.maxDuration && strategy.estimatedDuration > constraints.maxDuration) {
      issues.push(`Duração ${strategy.estimatedDuration}s excede limite ${constraints.maxDuration}s`);
    }

    if (constraints.maxResources && strategy.resourceEfficiency === 'low') {
      issues.push('Eficiência de recursos baixa para limitações configuradas');
    }

    if (constraints.allowParallel === false && strategy.type === 'parallel') {
      issues.push('Execução paralela não permitida');
    }

    if (constraints.requiredSpecialists && !strategy.assignedSpecialists) {
      issues.push('Especialistas obrigatórios não asignados');
    }

    return issues.length === 0;
  }

  // -------------------------------------------------------------------------
  // Identify dependencies for a task description
  // -------------------------------------------------------------------------
  _identifyDependencies(lower, complexity) {
    const deps = [];
    const depPatterns = {
      simple: ['arquivo', 'leitura', 'escrita'],
      moderate: ['api', 'integração', 'banco de dados'],
      complex: ['arquitetura', 'migração', 'múltiplas dependências']
    };

    const patternSet = depPatterns[complexity] || depPatterns.moderate;
    patternSet.forEach(p => {
      if (lower.includes(p)) deps.push(p);
    });
    return deps.length > 0 ? deps : ['análise'];
  }

  // -------------------------------------------------------------------------
  // Estimate duration based on task description and complexity
  // -------------------------------------------------------------------------
  _estimateDuration(lower, complexity) {
    const baseTimes = { fast: 30, medium: 120, long: 300 };
    const base = baseTimes[complexity] || 120;

    // Adjust based on keywords
    if (lower.includes('rapido') || lower.includes('simples')) return base * 0.7;
    if (lower.includes('complexo') || lower.includes('auditoria')) return base * 1.5;
    if (lower.includes('pesquis')) return base * 1.3;
    return base;
  }

  // -------------------------------------------------------------------------
  // Check if constraints are violated by a strategy
  // -------------------------------------------------------------------------
  _checkConstraints(strategyType, constraints) {
    if (!constraints) return 0;
    let violations = 0;
    if (constraints.allowParallel === false && strategyType === 'parallel') violations++;
    if (constraints.fastOnly && strategyType !== 'direct') violations++;
    if (constraints.preventRisky && strategyType === 'risk-mitigation') violations++;
    return violations;
  }

  // -------------------------------------------------------------------------
  // Get default strategy when none are viable
  // -------------------------------------------------------------------------
  _getDefaultStrategy() {
    // compareStrategies always returns an array; the fallback must honour the
    // same contract as the scored strategies.
    return [{
      id: 'strategy-default',
      name: 'Padrão',
      description: 'Execução sequencial padrão',
      type: 'direct',
      estimatedDuration: 120,
      riskLevel: 'medium',
      resourceEfficiency: 'medium',
      dependencies: ['análise'],
      preservesObjectives: true,
      constraintsViolated: 0,
      score: 0.5
    }];
  }

  // -------------------------------------------------------------------------
  // Replanning entry point — re-evaluates strategies when constraints change.
  // -------------------------------------------------------------------------
  replan(taskDescription, reason, existingPlan = [], constraints = {}) {
    try {
      const strategies = this.compareStrategies(taskDescription, existingPlan, constraints);
      return {
        success: true,
        reason: reason || 'Reavaliação de plano',
        strategies,
        replannedAt: new Date().toISOString()
      };
    } catch (error) {
      this.logger(`Erro ao replanejar: ${error.message}`);
      return { success: false, error: error.message, strategies: this._getDefaultStrategy() };
    }
  }
}

// ---------------------------------------------------------------------------
// Exportations
// ---------------------------------------------------------------------------

module.exports = {
  AdaptivePlanningEngine,
  createEngine: (options) => new AdaptivePlanningEngine(options)
};

// ---------------------------------------------------------------------------
// Quick test when required
// ---------------------------------------------------------------------------
if (require.main === module) {
  // eslint-disable-next-line no-console
  console.log('🔧 AdaptivePlanningEngine — módulo carregado');
  // eslint-disable-next-line no-console
  console.log('   Estratégias geradas automaticamente baseadas na descrição da tarefa');
  // eslint-disable-next-line no-console
  console.log('   Perfis suportados: direct, parallel, phased, research-first, risk-mitigation');
}