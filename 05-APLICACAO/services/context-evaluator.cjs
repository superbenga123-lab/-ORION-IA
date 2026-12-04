'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// Default thresholds for context evaluation
const CONTEXT_THRESHOLDS = {
  sufficiency: 0.65,       // Minimum score for context to be considered sufficient
  currencyDays: 30,        // Context considered "fresh" within this many days
  reliabilityWeight: 0.5,  // Weight given to reliability in overall score
  contradictionWeight: 0.3 // Weight given to contradictions in overall score
};

// Severity helpers — textual severities are used by contradiction records,
// while the numeric rank is needed for comparison and scoring.
const SEVERITY_RANK = Object.freeze({ none: 0, low: 1, medium: 2, high: 3 });
const SEVERITY_LABEL = Object.freeze({ 0: 'none', 1: 'low', 2: 'medium', 3: 'high' });

// The six contextual sufficiency states defined in ETAPA_H_PHASE_02_ARCHITECTURE.md:372-381.
const SUFFICIENCY_STATUSES = Object.freeze({
  SUFFICIENT: 'SUFFICIENT',
  PARTIALLY_SUFFICIENT: 'PARTIALLY_SUFFICIENT',
  INSUFFICIENT: 'INSUFFICIENT',
  CONFLICTING: 'CONFLICTING',
  STALE: 'STALE',
  UNVERIFIED: 'UNVERIFIED'
});

// ---------------------------------------------------------------------------
// Context Evaluator — responsible for evaluating:
// - Sufficiency of context
// - Currency of information
// - Reliability of sources
// - Contradictions
// - Missing information
// - Need for further investigation
// ---------------------------------------------------------------------------

class ContextEvaluator {
  constructor(options = {}) {
    this.root = path.resolve(options.root || process.cwd());
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.projectMemory = options.projectMemory || null;
    this.modelRouter = options.modelRouter || null;
    this.contextCache = new Map(); // Cache context evaluation results
    this.evaluationHistory = new Map(); // History of context evaluations
    this.logger('ContextEvaluator initialized');
  }

  // -------------------------------------------------------------------------
  // Evaluate the context available for a task
  // -------------------------------------------------------------------------
  evaluateContext(taskId, contextData = {}, requestedInformation = []) {
    try {
      const contextScore = this._calculateContextScore(contextData);
      const currencyAssessment = this._assessCurrency(contextData);
      const reliabilityAssessment = this._assessReliability(contextData);
      const contradictionAnalysis = this._analyzeContradictions(contextData);
      const missingInformation = this._identifyMissingInformation(
        contextData,
        requestedInformation
      );

      const overallAssessment = this._computeOverallAssessment(
        contextScore,
        currencyAssessment,
        reliabilityAssessment,
        contradictionAnalysis
      );

      const evaluationId = `ctx-${crypto.randomBytes(4).toString('hex')}`;

      const evaluationResult = {
        evaluationId,
        taskId,
        contextScore,
        currencyAssessment,
        reliabilityAssessment,
        contradictionAnalysis,
        missingInformation,
        overallAssessment,
        sufficient: overallAssessment.sufficient,
        sufficiencyStatus: overallAssessment.sufficiencyStatus,
        evaluationTimestamp: new Date().toISOString(),
        requiresFurtherInvestigation: !overallAssessment.sufficient
      };

      // Cache the result
      this.contextCache.set(evaluationId, evaluationResult);

      // Store in history
      if (!this.evaluationHistory.has(taskId)) {
        this.evaluationHistory.set(taskId, []);
      }
      this.evaluationHistory.get(taskId).push(evaluationResult);

      this.logger(`Contexto avaliado para task ${taskId}: score=${contextScore.toFixed(3)}, estado=${overallAssessment.sufficiencyStatus}, suficiente=${overallAssessment.sufficient}`);

      return evaluationResult;
    } catch (error) {
      this.logger(`Erro ao avaliar contexto: ${error.message}`);
      return this._getFallbackEvaluation(taskId, requestedInformation);
    }
  }

  // -------------------------------------------------------------------------
  // Calculate a score (0-1) for how well the context supports the task
  // -------------------------------------------------------------------------
  _calculateContextScore(contextData) {
    if (!contextData || typeof contextData !== 'object') return 0.3;

    let score = 0;
    let totalWeight = 0;

    // Check for project identity
    if (contextData.projectId) { score += 0.2; totalWeight += 0.2; }

    // Check for task description
    if (contextData.taskDescription) { score += 0.2; totalWeight += 0.2; }

    // Check for project history/previous work
    if (contextData.projectHistory && contextData.projectHistory.length) {
      score += 0.2; totalWeight += 0.2;
    }

    // Check for known patterns
    if (contextData.knownPatterns && contextData.knownPatterns.length) {
      score += 0.2; totalWeight += 0.2;
    }

    // Check for code structure understanding
    if (contextData.codeStructure) { score += 0.1; totalWeight += 0.1; }

    return totalWeight > 0 ? score / totalWeight : 0.3;
  }

  // -------------------------------------------------------------------------
  // Assess how current/currency the context is
  // -------------------------------------------------------------------------
  _assessCurrency(contextData) {
    if (!contextData) return { score: 0.3, details: 'Nenhum dado de contexto' };

    const now = new Date();
    let score = 1.0;
    const details = [];

    // Check timestamp if available — an invalid date is absence of evidence,
    // never a positive or NaN result.
    if (contextData.timestamp) {
      const parsed = new Date(contextData.timestamp).getTime();
      if (!Number.isFinite(parsed)) {
        details.push('Marca temporal de contexto inválida');
        score = 0.3;
      } else {
        const ageDays = (now - parsed) / (1000 * 60 * 60 * 24);
        if (ageDays <= CONTEXT_THRESHOLDS.currencyDays) {
          score = 1 - (ageDays / (CONTEXT_THRESHOLDS.currencyDays * 2)); // Linear decay
        } else {
          score = 0; // Too old
        }
        details.push(`Contexto tem ${Math.max(0, ageDays).toFixed(1)} dias`);
      }
    } else {
      details.push('Não há marca temporal de contexto');
      score = 0.5; // Neutral if no timestamp
    }

    // Check for references to recent events
    if (Array.isArray(contextData.references) && contextData.references.length) {
      const recentRefs = contextData.references.filter(r => {
        if (r && r.date) {
          const parsed = new Date(r.date).getTime();
          if (!Number.isFinite(parsed)) return false;
          const ageDays = (now - parsed) / (1000 * 60 * 60 * 24);
          return ageDays >= 0 && ageDays <= CONTEXT_THRESHOLDS.currencyDays;
        }
        return true; // No date = assume recent
      });
      if (recentRefs.length > 0) {
        details.push(`${recentRefs.length} referência(s) recente(s)`);
      }
    }

    if (!Number.isFinite(score)) score = 0.3;
    score = Math.max(0, Math.min(1, score));
    return { score: parseFloat(score.toFixed(3)), details };
  }

  // -------------------------------------------------------------------------
  // Assess the reliability of sources in the context
  // -------------------------------------------------------------------------
  _assessReliability(contextData) {
    if (!contextData) return { score: 0.3, details: 'Nenhum dado de contexto' };

    let score = 0.5; // Neutral start
    const details = [];
    let reliabilityFactors = 0;

    // Check for source tags/annotations
    if (Array.isArray(contextData.sourceTags)) {
      const reliableTags = ['official', 'verified', 'trusted', 'validated'];
      const unreliableTags = ['unverified', 'rumor', 'speculative', 'guess'];

      contextData.sourceTags.forEach(tag => {
        if (reliableTags.includes(tag)) {
          score += 0.1;
          reliabilityFactors++;
          details.push(`Fonte marcada como: ${tag}`);
        } else if (unreliableTags.includes(tag)) {
          score -= 0.1;
          reliabilityFactors++;
          details.push(`Fonte marcada como: ${tag} (carece de verificação)`);
        }
      });
    }

    // Check for citations/references
    if (Array.isArray(contextData.references) && contextData.references.length) {
      score += 0.1 * Math.min(contextData.references.length, 3) / 3;
      reliabilityFactors += contextData.references.length;
      details.push(`${contextData.references.length} referência(s) citada(s)`);
    }

    // Check for code examples with tests
    if (Array.isArray(contextData.codeExamples)) {
      const hasTests = contextData.codeExamples.some(ce => ce && (ce.tests || ce.test));
      if (hasTests) {
        score += 0.2;
        reliabilityFactors++;
        details.push('Exemplos de código com testes');
      } else {
        details.push('Exemplos de código sem testes identificados');
      }
    }

    // Normalize score to 0-1 range
    if (!Number.isFinite(score)) score = 0.3;
    score = Math.max(0, Math.min(1, score));
    return { score: parseFloat(score.toFixed(3)), details };
  }

  // -------------------------------------------------------------------------
  // Analyze contradictions in the context
  // -------------------------------------------------------------------------
  _analyzeContradictions(contextData) {
    if (!contextData) {
      return { contradictions: [], severity: 'none', count: 0 };
    }

    const contradictions = [];

    // Check for conflicting task descriptions — distinct descriptions are a
    // conflict; repeated identical descriptions are only redundancy.
    if (Array.isArray(contextData.taskDescriptions) && contextData.taskDescriptions.length > 1) {
      const uniqueDescriptions = new Set(contextData.taskDescriptions.map(d => String(d)));
      if (uniqueDescriptions.size > 1) {
        contradictions.push({
          type: 'task-description-conflict',
          severity: 'medium',
          description: 'Descrições de tarefa divergentes identificadas no contexto',
          suggestion: 'Clarificar qual é o objetivo principal'
        });
      }
    }

    // Check for conflicting information about solutions — distinct solution
    // types indicate competing proposals that need evidence-based selection.
    if (Array.isArray(contextData.solutions) && contextData.solutions.length > 1) {
      const uniqueSolutionTypes = new Set(contextData.solutions.map(s => String(s && s.type ? s.type : s)));
      if (uniqueSolutionTypes.size > 1) {
        contradictions.push({
          type: 'solution-conflict',
          severity: 'high',
          description: 'Múltiplas soluções contraditórias identificadas',
          suggestion: 'Avaliar qual solução tem melhor suporte evidencial'
        });
      }
    }

    // Check for repeated dependencies — redundancy, not a semantic contradiction.
    if (Array.isArray(contextData.dependencies) && contextData.dependencies.length > 1) {
      const depSets = contextData.dependencies.map(d => String(d && d.name ? d.name : d));
      const uniqueDeps = new Set(depSets);
      if (uniqueDeps.size < depSets.length) {
        contradictions.push({
          type: 'dependency-conflict',
          severity: 'low',
          description: 'Dependências redundantes identificadas',
          suggestion: 'Revisar e consolidar dependências'
        });
      }
    }

    // Determine overall severity using the textual rank, not mapSeverity[c.severity].
    const maxRank = contradictions.reduce(
      (max, c) => Math.max(max, SEVERITY_RANK[c.severity] || 0),
      0
    );

    return {
      contradictions,
      severity: SEVERITY_LABEL[maxRank] || 'none',
      severityRank: maxRank,
      severityScore: Number((maxRank / 3).toFixed(3)),
      count: contradictions.length
    };
  }

  // -------------------------------------------------------------------------
  // Identify what information is missing from the context given what's requested
  // -------------------------------------------------------------------------
  _identifyMissingInformation(contextData, requestedInformation) {
    if (!requestedInformation || !contextData) {
      return requestedInformation ? requestedInformation : [];
    }

    const missing = [];

    requestedInformation.forEach(req => {
      const reqLower = String(req).toLowerCase();
      const found = Object.keys(contextData).some(key => {
        const keyLower = String(key).toLowerCase();
        return keyLower.includes(reqLower) || reqLower.includes(keyLower);
      });

      if (!found) {
        missing.push(req);
      }
    });

    return missing;
  }

  // -------------------------------------------------------------------------
  // Compute overall assessment from all sub-evaluations
  // -------------------------------------------------------------------------
  _computeOverallAssessment(contextScore, currency, reliability, contradiction) {
    // Weighted combination
    const weights = {
      context: 0.4,
      currency: 0.25,
      reliability: 0.25,
      contradiction: -0.1 // Negative weight — contradictions reduce score
    };

    const severityScore = Number.isFinite(contradiction.severityScore)
      ? contradiction.severityScore
      : 0;

    let overallScore = (
      contextScore * weights.context +
      currency.score * weights.currency +
      reliability.score * weights.reliability +
      severityScore * weights.contradiction
    );

    // A malformed input must never become a valid NaN score.
    if (!Number.isFinite(overallScore)) overallScore = 0;
    overallScore = Math.max(0, Math.min(1, overallScore));

    const severity = contradiction.severity || 'none';
    let sufficiencyStatus;
    if (severity === 'high') {
      sufficiencyStatus = SUFFICIENCY_STATUSES.CONFLICTING;
    } else if (currency.score < 0.3) {
      sufficiencyStatus = SUFFICIENCY_STATUSES.STALE;
    } else if (reliability.score < 0.3) {
      sufficiencyStatus = SUFFICIENCY_STATUSES.UNVERIFIED;
    } else if (overallScore >= CONTEXT_THRESHOLDS.sufficiency) {
      sufficiencyStatus = SUFFICIENCY_STATUSES.SUFFICIENT;
    } else if (overallScore >= 0.3) {
      sufficiencyStatus = SUFFICIENCY_STATUSES.PARTIALLY_SUFFICIENT;
    } else {
      sufficiencyStatus = SUFFICIENCY_STATUSES.INSUFFICIENT;
    }

    const sufficient = sufficiencyStatus === SUFFICIENCY_STATUSES.SUFFICIENT;

    // Generate recommendations tied to the concrete state.
    const recommendations = [];
    if (sufficiencyStatus === SUFFICIENCY_STATUSES.CONFLICTING) {
      recommendations.push('Resolver contradições de alta severidade antes de prosseguir');
    }
    if (sufficiencyStatus === SUFFICIENCY_STATUSES.STALE) {
      recommendations.push('Atualizar informações temporais do contexto');
    }
    if (sufficiencyStatus === SUFFICIENCY_STATUSES.UNVERIFIED) {
      recommendations.push('Verificar confiabilidade das fontes de informação');
    }
    if (sufficiencyStatus === SUFFICIENCY_STATUSES.INSUFFICIENT ||
        sufficiencyStatus === SUFFICIENCY_STATUSES.PARTIALLY_SUFFICIENT) {
      if (contextScore < CONTEXT_THRESHOLDS.sufficiency * 0.8) {
        recommendations.push('Coletar mais informações de fundo sobre o projeto');
      }
      if (contradiction.count > 0) {
        recommendations.push('Revisar contradições identificadas no contexto');
      }
    }
    if (sufficient) {
      recommendations.push('Contexto suficiente para prosseguimento da tarefa');
    }

    return {
      score: parseFloat(overallScore.toFixed(3)),
      sufficient,
      sufficiencyStatus,
      severity,
      severityScore,
      recommendations
    };
  }

  // -------------------------------------------------------------------------
  // Get a "fallback" evaluation when the main evaluation fails
  // -------------------------------------------------------------------------
  _getFallbackEvaluation(taskId, requestedInformation) {
    return {
      evaluationId: `ctx-fallback-${crypto.randomBytes(4).toString('hex')}`,
      taskId,
      contextScore: 0.3,
      currencyAssessment: { score: 0.3, details: 'Erro na avaliação — usando padrão' },
      reliabilityAssessment: { score: 0.3, details: 'Erro na avaliação — usando padrão' },
      contradictionAnalysis: { contradictions: [], severity: 'none', severityRank: 0, severityScore: 0, count: 0 },
      missingInformation: requestedInformation || [],
      overallAssessment: {
        score: 0.3,
        sufficient: false,
        sufficiencyStatus: SUFFICIENCY_STATUSES.INSUFFICIENT,
        severity: 'none',
        severityScore: 0,
        recommendations: ['Reexaminar dados de contexto']
      },
      sufficiencyStatus: SUFFICIENCY_STATUSES.INSUFFICIENT,
      evaluationTimestamp: new Date().toISOString(),
      requiresFurtherInvestigation: true
    };
  }
}

// ---------------------------------------------------------------------------
// Helper: severity number to string (already defined via mapSeverity above)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Exportations
// ---------------------------------------------------------------------------

module.exports = {
  ContextEvaluator,
  CONTEXT_THRESHOLDS,
  SUFFICIENCY_STATUSES,
  createEngine: (options) => new ContextEvaluator(options)
};

// ---------------------------------------------------------------------------
// Quick test when required
// ---------------------------------------------------------------------------
if (require.main === module) {
  // eslint-disable-next-line no-console
  console.log('🔧 ContextEvaluator — módulo carregado');
  // eslint-disable-next-line no-console
  console.log('   Avalia suficiência, moeda, confiabilidade e contradições do contexto');
  // eslint-disable-next-line no-console
  console.log('   Limiar de suficiência:', CONTEXT_THRESHOLDS.sufficiency);
  // eslint-disable-next-line no-console
  console.log('   Pesos: contexto=0.4, moeda=0.25, confiabilidade=0.25, contradições=-0.1');
}