'use strict';

const { ConsensusEngine } = require('./consensus-engine.cjs');

// Confidence is an auxiliary tie-breaker only. It never proves execution and
// never upgrades a consensus level.
const PRIORITY_BY_CONFIDENCE = Object.freeze({
  confirmed: 1,
  high: 0.9,
  medium: 0.6,
  proposed: 0.5,
  low: 0.3,
  none: 0
});

const NEUTRAL_PRIORITY = PRIORITY_BY_CONFIDENCE.proposed;

function normalizeConfidence(value) {
  if (value === null || value === undefined || typeof value === 'boolean') {
    return NEUTRAL_PRIORITY;
  }
  if (typeof value === 'string') {
    const key = value.toLowerCase();
    if (key.trim() === '') return NEUTRAL_PRIORITY;
    if (Object.prototype.hasOwnProperty.call(PRIORITY_BY_CONFIDENCE, key)) {
      return PRIORITY_BY_CONFIDENCE[key];
    }
  }
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return NEUTRAL_PRIORITY;
  return Math.max(0, Math.min(1, numeric));
}

// ---------------------------------------------------------------------------
// ConflictResolution — ranks only contributions whose primary evidence has
// already been validated by ConsensusEngine. Invalid evidence is listed as
// excluded for traceability, never silently dropped.
// ---------------------------------------------------------------------------
class ConflictResolution {
  constructor(options = {}) {
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.consensusEngine = options.consensusEngine || new ConsensusEngine({ logger: this.logger });
  }

  resolve(contributions = [], consensus = {}, options = {}) {
    const list = Array.isArray(contributions) ? contributions : [];
    const ranking = [];
    const excluded = [];

    list.forEach((contribution, index) => {
      const check = this.consensusEngine.validate(contribution);
      if (!check.valid) {
        excluded.push({
          specialistId: contribution && contribution.specialistId
            ? String(contribution.specialistId)
            : null,
          reason: check.reason
        });
        return;
      }

      ranking.push({
        specialistId: String(contribution.specialistId),
        contributionId: String(contribution.evidence.value),
        content: contribution.content,
        confidenceDeclared: contribution.confidence === undefined || contribution.confidence === null
          ? null
          : contribution.confidence,
        priority: normalizeConfidence(contribution.confidence),
        arrivalIndex: index,
        executionId: String(contribution.evidence.executionId || ''),
        model: contribution.evidence.model || null
      });
    });

    ranking.sort((a, b) => (
      b.priority - a.priority
      || a.arrivalIndex - b.arrivalIndex
      || a.executionId.localeCompare(b.executionId)
    ));

    const selected = ranking.length ? ranking[0] : null;
    const level = consensus && consensus.level ? String(consensus.level) : 'moderate';
    const divergences = consensus && Array.isArray(consensus.divergences)
      ? consensus.divergences
      : [];

    const topConflict = ranking.length > 1
      && ranking[0].contributionId !== ranking[1].contributionId
      && divergences.some(d => (
        d && (
          d.evidenceHash === ranking[0].contributionId
          || d.evidenceHash === ranking[1].contributionId
          || d.contributionId === ranking[0].contributionId
          || d.contributionId === ranking[1].contributionId
        )
      ));

    const resolvableLevel = level === 'strong' || level === 'moderate';
    const automatic = Boolean(selected) && resolvableLevel && !topConflict && excluded.length === 0;
    const requiresIntervention = !automatic
      || Boolean(consensus && consensus.interventionNeeded)
      || topConflict;

    let rationale;
    if (!selected) {
      rationale = 'Nenhuma contribuicao com evidencia primaria valida; sem selecao automatica.';
    } else if (topConflict) {
      rationale = `Divergencia substantiva entre ${ranking[0].specialistId} e `
        + `${ranking[1].specialistId}; resolucao exige intervencao.`;
    } else if (!resolvableLevel || excluded.length > 0) {
      rationale = `Consenso ${level} ou evidencia parcial; selecao e apenas indicativa.`;
    } else {
      rationale = `Selecionado ${selected.specialistId} por prioridade de confianca `
        + `(${selected.priority}) apos validacao de evidencia.`;
    }

    const result = {
      selected,
      alternatives: ranking,
      excluded,
      topConflict,
      automatic,
      requiresIntervention,
      consensusLevel: level,
      rationale,
      resolvedAt: new Date().toISOString()
    };
    if (options.source) result.source = String(options.source);

    this.logger(`Resolucao: ${automatic ? 'automatica' : 'com intervencao'} (${level})`);
    return result;
  }
}

module.exports = {
  ConflictResolution,
  PRIORITY_BY_CONFIDENCE,
  normalizeConfidence
};
