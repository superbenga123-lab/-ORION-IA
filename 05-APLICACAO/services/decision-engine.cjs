'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// Maximum number of decision alternatives to consider
const MAX_DECISION_ALTERNATIVES = 5;

// Maximum age of a decision record before re-evaluation (in milliseconds)
const DECISION_VALIDITY_MS = 86400000; // 24 hours

// ProjectMemory adapter markers. They are stored in the existing `references`
// array so no structural migration of project-memory.json is required.
const PM_REF = Object.freeze({
  TASK: 'task-id:',
  DECISION: 'decision-engine-id:',
  HASH: 'decision-hash:',
  UNCERTAINTIES: 'uncertainties:',
  INTERVENTION: 'intervention-needed:'
});

// Decision types classification
const DECISION_TYPES = Object.freeze({
  TECHNICAL: 'TECHNICAL',
  ARCHITECTURAL: 'ARCHITECTURAL',
  OPERATIONAL: 'OPERATIONAL',
  SECURITY: 'SECURITY',
  RESOURCE: 'RESOURCE',
  RECOVERY: 'RECOVERY',
  EXECUTION: 'EXECUTION',
  SCOPE_CHANGE: 'SCOPE_CHANGE'
});

// Uncertainty classifications
const UNCERTAINTY_TYPES = Object.freeze({
  FACT: 'fact',
  PARTIAL_EVIDENCE: 'partial_evidence',
  HYPOTHESIS: 'hypothesis',
  UNKNOWN: 'unknown'
});

// ---------------------------------------------------------------------------
// Decision Engine — responsible for registering relevant decisions, explaining
// justification, comparing alternatives, identifying uncertainties, and defining
// when to request human intervention.
// ---------------------------------------------------------------------------

class DecisionEngine {
  constructor(options = {}) {
    this.root = path.resolve(options.root || process.cwd());
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.projectMemory = options.projectMemory || null;
    this.decisionHistory = new Map(); // taskId -> decision records
    this.uncertainties = new Map(); // uncertaintyId -> uncertainty record
    this.interventionTriggers = {
      criticalRisk: true,
      unknownModel: true,
      resourceExhaustion: true,
      conflictingSpecialistViews: true
    };
    this.logger('DecisionEngine initialized');
  }

  // -------------------------------------------------------------------------
  // Register a new decision for a task
  // -------------------------------------------------------------------------
  registerDecision(taskId, decisionData) {
    try {
      const { id, description, alternatives, justification, uncertainties } = decisionData;

      if (!id || !description) {
        this.logger('Erro: decisão incompleta — id e description são obrigatórios');
        return { success: false, error: 'Decisão incompleta' };
      }

      const decisionHash = crypto.createHash('sha256').update(JSON.stringify(decisionData)).digest('hex');
      const interventionNeeded = Boolean(
        decisionData.interventionNeeded || decisionData.conflictingSpecialistViews === true
      );

      const decisionRecord = {
        id,
        taskId,
        description,
        alternatives: Array.isArray(alternatives) ? alternatives : [],
        justification: justification || '',
        uncertainties: Array.isArray(uncertainties) ? uncertainties : [],
        interventionNeeded,
        createdAt: new Date().toISOString(),
        validityExpires: new Date(Date.now() + DECISION_VALIDITY_MS).toISOString(),
        decisionHash
      };

      // Local history is always kept: it is the authoritative source for
      // DecisionEngine-specific fields and an explicit fallback on read failures.
      if (!this.decisionHistory.has(taskId)) {
        this.decisionHistory.set(taskId, []);
      }
      const localRecords = this.decisionHistory.get(taskId);
      const alreadyLocal = localRecords.some(r => r.id === id && r.decisionHash === decisionHash);
      if (!alreadyLocal) localRecords.push(decisionRecord);

      if (!this.projectMemory) {
        this.logger(`Decisão registrada apenas em memória: ${id} para task ${taskId}`);
        return { success: true, decisionId: id, persisted: false, storage: 'memory' };
      }

      const persistedMatches = this._getPersistedRecords(taskId, id).filter(r => r.decisionHash === decisionHash);
      if (persistedMatches.length > 0) {
        this.logger(`Decisão já persistida, ignorada como duplicata: ${id}`);
        return { success: true, decisionId: id, persisted: false, duplicate: true, storage: 'project-memory' };
      }

      const encodedUncertainties = JSON.stringify(decisionRecord.uncertainties).slice(0, 4000);
      const references = [
        `${PM_REF.TASK}${taskId}`,
        `${PM_REF.DECISION}${id}`,
        `${PM_REF.HASH}${decisionHash}`,
        `${PM_REF.INTERVENTION}${interventionNeeded}`,
        `${PM_REF.UNCERTAINTIES}${encodedUncertainties}`
      ];

      let entry;
      try {
        entry = this.projectMemory.recordDecision(this.root, {
          type: decisionData.type || 'EXECUTION',
          decision: description,
          alternatives: decisionRecord.alternatives,
          rationale: decisionRecord.justification,
          constraints: decisionData.constraints || [],
          invariants: decisionData.invariants || [],
          references,
          status: ['confirmed', 'proposed', 'hypothesis'].includes(decisionData.status) ? decisionData.status : 'proposed',
          confidence: ['confirmed', 'hypothesis', 'proposed'].includes(decisionData.confidence) ? decisionData.confidence : 'proposed',
          source: taskId
        });
      } catch (error) {
        const message = `Falha de persistência da decisão ${id}: ${error.message}`;
        this.logger(message);
        // Registration remains in local history for traceability, but it is not
        // reported as a successful persistence.
        return { success: false, error: message, decisionId: id, persisted: false, localOnly: true };
      }

      this.logger(`Decisão registrada: ${id} para task ${taskId} (memória: ${entry && entry.id})`);
      return {
        success: true,
        decisionId: id,
        persisted: true,
        storage: 'project-memory',
        memoryDecisionId: entry && entry.id
      };
    } catch (error) {
      this.logger(`Erro ao registrar decisão: ${error.message}`);
      return { success: false, error: error.message };
    }
  }

  // -------------------------------------------------------------------------
  // Compare alternatives for a decision and recommend the best one
  // -------------------------------------------------------------------------
  compareAlternatives(taskId, decisionId, criteria = []) {
    const decisionRecords = this._getDecisionRecords(taskId, decisionId);
    if (!decisionRecords || decisionRecords.length === 0) {
      return { success: false, error: 'Decisão não encontrada' };
    }

    const record = decisionRecords[decisionRecords.length - 1]; // Most recent
    const { alternatives = [], justification = '' } = record;

    if (alternatives.length === 0) {
      return { success: false, error: 'Não há alternativas para comparar' };
    }

    // If only one alternative, return it
    if (alternatives.length === 1) {
      return { success: true, recommended: alternatives[0], justification };
    }

    // Score each alternative based on criteria
    const scoredAlternatives = alternatives.map(alt => ({
      ...alt,
      score: this._scoreAlternative(alt, criteria)
    }));

    // Sort by score (descending)
    scoredAlternatives.sort((a, b) => b.score - a.score);

    // Return top alternative with full context
    const topAlternative = scoredAlternatives[0];
    const remaining = scoredAlternatives.slice(1);

    return {
      success: true,
      recommended: topAlternative,
      justification: record.justification || 'Nenhuma justificativa registrada',
      alternatives: remaining.map(a => ({
        ...a,
        score: undefined // Remove score from exported result
      })),
      allCompared: scoredAlternatives.map(a => ({
        ...a,
        score: undefined
      }))
    };
  }

  // -------------------------------------------------------------------------
  // Score an alternative based on provided criteria
  // -------------------------------------------------------------------------
  _scoreAlternative(alternative, criteria) {
    if (!criteria || criteria.length === 0) {
      // Default: simple scoring based on available fields
      let score = 0.5; // neutral
      if (alternative.confidence !== undefined) score = alternative.confidence;
      if (alternative.riskLevel) {
        const riskBonuses = { low: 0.2, medium: 0, high: -0.2 };
        score += (riskBonuses[alternative.riskLevel] || 0);
      }
      return Math.max(0, Math.min(1, score));
    }

    // Score based on specific criteria
    let totalScore = 0;
    let validCriteria = 0;

    criteria.forEach(criterion => {
      const value = alternative[criterion.name];
      if (value !== undefined) {
        let points = 0;
        switch (criterion.type) {
          case 'confidence':
            points = value > 0 && value <= 1 ? value * 1.0 : 0;
            break;
          case 'risk':
            const riskMap = { low: 0.2, medium: 0, high: -0.2 };
            points = (riskMap[value] || 0);
            break;
          case 'cost':
            // Lower cost = higher score; assume 0-1 range
            points = value !== undefined ? (1 - value) * 0.5 : 0;
            break;
          case 'duration':
            // Shorter duration = higher score
            points = value !== undefined ? Math.max(0, 1 - value / 100) * 0.5 : 0;
            break;
          default:
            points = 0;
        }
        totalScore += points;
        validCriteria++;
      }
    });

    return validCriteria > 0 ? totalScore / validCriteria : 0.5;
  }

  // -------------------------------------------------------------------------
  // Identify uncertainties in a decision and suggest monitoring
  // -------------------------------------------------------------------------
  identifyUncertainties(taskId, decisionId) {
    const decisionRecords = this._getDecisionRecords(taskId, decisionId);
    if (!decisionRecords || decisionRecords.length === 0) return [];

    const record = decisionRecords[decisionRecords.length - 1];
    return (record.uncertainties || []).map(u => ({
      ...u,
      // Add suggested mitigation if not present
      mitigation: u.mitigation || this._suggestMitigation(u.type)
    }));
  }

  // -------------------------------------------------------------------------
  // Check if intervention is needed based on decision characteristics
  // -------------------------------------------------------------------------
  shouldRequestIntervention(taskId, decisionId) {
    const decisionRecords = this._getDecisionRecords(taskId, decisionId);
    if (!decisionRecords || decisionRecords.length === 0) return false;

    const record = decisionRecords[decisionRecords.length - 1];

    // Check various intervention triggers
    const justification = String(record.justification || '');
    const needsIntervention = [
      record.interventionNeeded,
      record.uncertainties && record.uncertainties.some(u => u.severity === 'critical'),
      record.alternatives && record.alternatives.length > 3, // Many alternatives = uncertainty
      justification.length > 0 && justification.length < 20 // Very short justification = potential issue
    ].some(Boolean);

    return needsIntervention;
  }

  // -------------------------------------------------------------------------
  // Get decision records for a task
  // -------------------------------------------------------------------------
  _getDecisionRecords(taskId, decisionId) {
    if (!this.projectMemory) {
      const local = this.decisionHistory.get(taskId) || [];
      return decisionId ? local.filter(r => r.id === decisionId) : local;
    }

    try {
      const persisted = this._getPersistedRecords(taskId, decisionId);
      if (persisted.length > 0) return persisted;
      this.logger('Nenhuma decisão persistida encontrada; usando histórico local');
    } catch (error) {
      this.logger(`Falha ao ler decisões persistidas: ${error.message}; usando histórico local`);
    }

    const local = this.decisionHistory.get(taskId) || [];
    return decisionId ? local.filter(r => r.id === decisionId) : local;
  }

  _getPersistedRecords(taskId, decisionId) {
    const memory = this.projectMemory.getProject(this.root);
    const entries = Array.isArray(memory.decisions) ? memory.decisions : [];
    const wantedTask = `${PM_REF.TASK}${taskId}`;
    const wantedDecision = decisionId ? `${PM_REF.DECISION}${decisionId}` : null;

    return entries
      .filter(entry => {
        const refs = Array.isArray(entry.references) ? entry.references : [];
        return refs.includes(wantedTask) && (!wantedDecision || refs.includes(wantedDecision));
      })
      .map(entry => this._mapPersistedRecord(taskId, entry));
  }

  _mapPersistedRecord(taskId, entry) {
    const refs = Array.isArray(entry.references) ? entry.references : [];
    const readRef = prefix => {
      const found = refs.find(r => typeof r === 'string' && r.startsWith(prefix));
      return found ? found.slice(prefix.length) : null;
    };
    const decisionId = readRef(PM_REF.DECISION) || entry.id;
    const decisionHash = readRef(PM_REF.HASH) || '';
    const createdAt = entry.createdAt || new Date().toISOString();
    const local = (this.decisionHistory.get(taskId) || []).find(
      r => r.decisionHash === decisionHash || r.id === decisionId
    );

    let uncertainties = local && local.uncertainties ? local.uncertainties : [];
    const encoded = readRef(PM_REF.UNCERTAINTIES);
    if (encoded) {
      try {
        const parsed = JSON.parse(encoded);
        if (Array.isArray(parsed)) uncertainties = parsed;
      } catch {
        // Keep the local value; an unreadable projection is not evidence.
      }
    }

    const createdMs = new Date(createdAt).getTime();
    const validityMs = Number.isFinite(createdMs) ? createdMs + DECISION_VALIDITY_MS : Date.now() + DECISION_VALIDITY_MS;

    return {
      id: decisionId,
      taskId,
      description: entry.decision || '',
      alternatives: Array.isArray(entry.alternatives) ? entry.alternatives : [],
      justification: entry.rationale || (local && local.justification) || '',
      uncertainties,
      interventionNeeded: readRef(PM_REF.INTERVENTION) === 'true' || Boolean(local && local.interventionNeeded),
      createdAt,
      validityExpires: new Date(validityMs).toISOString(),
      decisionHash
    };
  }

  _suggestMitigation(type) {
    const mitigations = {
      fact: 'Confirmar o fato com fonte primária antes de decidir',
      partial_evidence: 'Coletar evidências adicionais antes de consolidar a decisão',
      hypothesis: 'Marcar como hipótese evalidar com teste controlado',
      unknown: 'Solicitar informação ou intervenção humana'
    };
    return mitigations[type] || 'Coletar evidências adicionais e reavaliar';
  }
}

// ---------------------------------------------------------------------------
// Exportations
// ---------------------------------------------------------------------------

module.exports = {
  DecisionEngine,
  DECISION_TYPES,
  UNCERTAINTY_TYPES,
  createEngine: (options) => new DecisionEngine(options)
};

// ---------------------------------------------------------------------------
// Quick test when required
// ---------------------------------------------------------------------------
if (require.main === module) {
  // eslint-disable-next-line no-console
  console.log('🔧 DecisionEngine — módulo carregado');
  // eslint-disable-next-line no-console
  console.log('   Registro de decisões com comparação de alternativas');
  // eslint-disable-next-line no-console
  console.log('   Gatilhos de intervenção: risco crítico, modelo desconhecido,');
  // eslint-disable-next-line no-console
  console.log('   exausto de recursos, visões conflitantes entre especialistas');
}