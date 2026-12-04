'use strict';

const crypto = require('node:crypto');
const { ConsensusEngine } = require('./consensus-engine.cjs');

function hash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

// ---------------------------------------------------------------------------
// SynthesisEngine — composes a deterministic, traceable view of contributions
// that were really executed. It never invents content, never promotes a
// consensus level and never removes a divergence. Every selected or alternative
// item carries both contributionId and evidenceHash, so the output can always
// be traced back to the primary evidence recorded by the coordinator.
// ---------------------------------------------------------------------------
class SynthesisEngine {
  constructor(options = {}) {
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.consensusEngine = options.consensusEngine || new ConsensusEngine({ logger: this.logger });
  }

  synthesize(input = {}) {
    const contributions = asArray(input.contributions);
    const consensus = input.consensus || {};
    const resolution = input.resolution || {};
    const conflicts = asArray(input.conflicts);
    const explicitDivergences = asArray(input.divergences);
    const rawDivergences = explicitDivergences.length > 0
      ? explicitDivergences
      : asArray(consensus.divergences);
    const decision = input.decision || null;
    // E6: context evaluation is reported as a status, not as fabricated content.
    const contextEvaluation = input.contextEvaluation || null;
    const contextInterventionNeeded = Boolean(input.contextInterventionNeeded);
    const contextStatus = contextEvaluation
      ? (contextEvaluation.sufficiencyStatus
        || (contextEvaluation.overallAssessment && contextEvaluation.overallAssessment.sufficiencyStatus)
        || null)
      : null;
    const level = consensus.level || resolution.consensusLevel || 'moderate';
    const excluded = asArray(resolution.excluded);

    const divergenceKeys = new Set();
    // Every side of a real divergence is marked, not only the later arrival.
    if (asArray(consensus.divergences).length > 0) {
      for (const evidenceHash of asArray(consensus.evidenceHashes)) {
        divergenceKeys.add(String(evidenceHash));
      }
    }
    for (const divergence of [...rawDivergences, ...conflicts]) {
      if (!divergence) continue;
      for (const key of [divergence.contributionId, divergence.evidenceHash]) {
        if (key !== undefined && key !== null) divergenceKeys.add(String(key));
      }
    }

    const alternatives = contributions.map((contribution, index) => {
      const check = this.consensusEngine.validate(contribution);
      const evidence = contribution && contribution.evidence ? contribution.evidence : {};
      const contributionId = evidence.value !== undefined && evidence.value !== null
        ? String(evidence.value)
        : null;
      return {
        specialistId: contribution && contribution.specialistId
          ? String(contribution.specialistId)
          : null,
        contributionId,
        evidenceHash: contributionId,
        content: contribution && typeof contribution.content === 'string'
          ? contribution.content
          : null,
        confidenceDeclared: contribution && contribution.confidence !== undefined
          ? contribution.confidence
          : null,
        divergence: contributionId !== null && divergenceKeys.has(contributionId),
        valid: check.valid,
        invalidReason: check.reason,
        arrivalIndex: index
      };
    });

    let selected = null;
    const selectedRef = resolution.selected;
    if (selectedRef && selectedRef.contributionId) {
      const match = alternatives.find(item => (
        item.valid
        && item.contributionId === String(selectedRef.contributionId)
        && item.specialistId === String(selectedRef.specialistId)
      ));
      if (match) {
        selected = {
          specialistId: match.specialistId,
          contributionId: match.contributionId,
          evidenceHash: match.evidenceHash,
          content: match.content,
          confidenceDeclared: match.confidenceDeclared
        };
      }
    }

    const unresolvedConflicts = conflicts.filter(conflict => conflict && !conflict.resolved);
    const divergences = this._mergeDivergences(conflicts, rawDivergences);
    const interventionNeeded = Boolean(
      consensus.interventionNeeded
      || resolution.requiresIntervention
      || resolution.topConflict
      || unresolvedConflicts.length > 0
      || excluded.length > 0
      || alternatives.some(item => !item.valid)
      || !selected
      || contextInterventionNeeded
    );

    const uncertainties = [...asArray(consensus.uncertainties)];
    if (contextInterventionNeeded) {
      uncertainties.push({
        type: 'context_insufficient',
        description: `Contexto ${contextStatus || 'indefinido'} exige intervencao`
      });
    }
    for (const entry of excluded) {
      uncertainties.push({
        type: 'invalid_evidence',
        description: `${entry.specialistId || 'desconhecido'}: ${entry.reason}`
      });
    }
    for (const conflict of unresolvedConflicts) {
      uncertainties.push({
        type: 'unresolved_conflict',
        description: `${conflict.id} (${conflict.with}: ${conflict.reason})`,
        conflictId: conflict.id,
        evidenceHash: conflict.evidenceHash || null
      });
    }

    const rationale = this._rationale({
      level,
      selected,
      topConflict: Boolean(resolution.topConflict),
      unresolvedCount: unresolvedConflicts.length,
      excludedCount: excluded.length,
      divergenceCount: divergences.length,
      contextInterventionNeeded,
      contextStatus
    });

    const synthesisHash = hash(JSON.stringify({
      taskId: input.taskId || null,
      consensusLevel: level,
      selected: selected
        ? {
          specialistId: selected.specialistId,
          contributionId: selected.contributionId,
          evidenceHash: selected.evidenceHash
        }
        : null,
      alternatives: alternatives.map(item => ({
        specialistId: item.specialistId,
        contributionId: item.contributionId,
        valid: item.valid,
        divergence: item.divergence
      })),
      divergences: divergences.map(item => ({
        id: item.id || null,
        with: item.with || null,
        reason: item.reason || null,
        contributionId: item.contributionId || null,
        evidenceHash: item.evidenceHash || null
      })),
      interventionNeeded,
      contextSufficiencyStatus: contextStatus,
      contextInterventionNeeded
    }));

    const result = {
      taskId: input.taskId || null,
      executionId: input.executionId || null,
      selected,
      consensusLevel: level,
      alternatives,
      uncertainties,
      divergences,
      unresolvedConflictCount: unresolvedConflicts.length,
      contextSufficiencyStatus: contextStatus,
      contextInterventionNeeded,
      interventionNeeded,
      rationale,
      synthesisHash,
      decisionId: decision && decision.decisionId ? decision.decisionId : null,
      persisted: Boolean(decision && decision.persisted),
      createdAt: new Date().toISOString()
    };
    if (input.source) result.source = String(input.source);

    this.logger(`Sintese: ${selected ? selected.contributionId : 'sem selecao'} (${level})`);
    return result;
  }

  attachDecision(synthesis, decision) {
    if (!synthesis) return synthesis;
    return {
      ...synthesis,
      decisionId: decision && decision.decisionId ? decision.decisionId : null,
      persisted: Boolean(decision && decision.persisted)
    };
  }

  toReferences(synthesis) {
    if (!synthesis) return [];
    return [
      `synthesis-hash:${synthesis.synthesisHash}`,
      `synthesis-selection:${synthesis.selected ? synthesis.selected.contributionId : 'none'}`,
      `synthesis-intervention:${Boolean(synthesis.interventionNeeded)}`
    ];
  }

  _mergeDivergences(conflicts, rawDivergences) {
    const merged = [];
    const seen = new Set();
    for (const item of [...conflicts, ...rawDivergences]) {
      if (!item) continue;
      const key = [
        item.with || '',
        item.reason || '',
        item.contributionId || '',
        item.evidenceHash || ''
      ].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({
        id: item.id || null,
        with: item.with || null,
        reason: item.reason || null,
        contributionId: item.contributionId || null,
        evidenceHash: item.evidenceHash || null,
        resolved: item.resolved === true
      });
    }
    return merged;
  }

  _rationale({
    level, selected, topConflict, unresolvedCount, excludedCount, divergenceCount,
    contextInterventionNeeded, contextStatus
  }) {
    const contextNote = contextInterventionNeeded
      ? ` Contexto ${contextStatus || 'indefinido'} exige intervencao.`
      : '';
    if (!selected) {
      return 'Nenhuma contribuicao real valida; sintese sem selecao e com intervencao.' + contextNote;
    }
    if (topConflict || unresolvedCount > 0) {
      return `Selecionado ${selected.specialistId} apenas como indicador; `
        + `divergencia nao resolvida impediu sintese automatica.` + contextNote;
    }
    return `Sintese rastreada para ${selected.contributionId} (${selected.evidenceHash}) `
      + `com consenso ${level}, ${divergenceCount} divergencia(s) preservada(s) `
      + `e ${excludedCount} evidencia(s) invalida(s) registrada(s).` + contextNote;
  }
}

module.exports = { SynthesisEngine };
