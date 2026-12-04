'use strict';

const crypto = require('node:crypto');

const CONSENSUS_LEVELS = Object.freeze({
  STRONG: 'strong',
  MODERATE: 'moderate',
  LIMITED: 'limited',
  NONE: 'no'
});

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function hash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

// ---------------------------------------------------------------------------
// ConsensusEngine — classifies real specialist contributions.
// Confidence metadata never upgrades a level and is never proof of execution.
// ---------------------------------------------------------------------------
class ConsensusEngine {
  constructor(options = {}) {
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.minRealSpecialists = positiveInteger(options.minRealSpecialists, 2);
  }

  evaluate(contributions = [], options = {}) {
    const list = Array.isArray(contributions) ? contributions : [];
    const valid = [];
    const invalid = [];

    for (const contribution of list) {
      const reason = this._invalidReason(contribution);
      if (reason) {
        invalid.push({
          specialistId: contribution && contribution.specialistId,
          reason
        });
      } else {
        valid.push(contribution);
      }
    }

    const realSpecialists = new Set(valid.map(c => String(c.specialistId)));
    const hashes = valid.map(c => c.evidence.value);
    const distinctHashes = [...new Set(hashes)];
    const divergences = this._detectDivergences(valid);

    let level;
    if (valid.length === 0 || realSpecialists.size === 0) {
      level = CONSENSUS_LEVELS.NONE;
    } else if (divergences.length > 0 || invalid.length > 0) {
      // Divergence or partial/invalid evidence can never be consolidated as
      // strong, regardless of confidence metadata.
      level = CONSENSUS_LEVELS.LIMITED;
    } else if (realSpecialists.size >= this.minRealSpecialists && valid.length >= this.minRealSpecialists) {
      level = CONSENSUS_LEVELS.STRONG;
    } else {
      // One valid real contribution plus deterministic evidence-integrity
      // verification. Never promoted to strong by confidence alone.
      level = CONSENSUS_LEVELS.MODERATE;
    }

    const uncertainties = [];
    for (const entry of invalid) {
      uncertainties.push({
        type: 'invalid_evidence',
        description: `${entry.specialistId || 'desconhecido'}: ${entry.reason}`
      });
    }
    for (const divergence of divergences) {
      uncertainties.push({
        type: 'divergent_contribution',
        description: `${divergence.with}: ${divergence.reason}`
      });
    }

    const result = {
      level,
      interventionNeeded: level === CONSENSUS_LEVELS.LIMITED
        || level === CONSENSUS_LEVELS.NONE
        || invalid.length > 0,
      validContributions: valid.map(c => String(c.specialistId)),
      invalidContributions: invalid,
      realSpecialistCount: realSpecialists.size,
      evidenceHashes: hashes,
      distinctEvidenceHashes: distinctHashes,
      divergences,
      uncertainties,
      evaluatedAt: new Date().toISOString()
    };

    if (options.source) result.source = String(options.source);
    this.logger(`Consenso avaliado: ${level} (${realSpecialists.size} especialistas reais)`);
    return result;
  }

  _invalidReason(contribution) {
    if (!contribution || typeof contribution !== 'object') return 'CONTRIBUICAO_AUSENTE';
    if (contribution.simulated === true || (contribution.result && contribution.result.simulated === true)) {
      return 'EXECUCAO_SIMULADA';
    }
    const specialistId = contribution.specialistId;
    if (typeof specialistId !== 'string' || specialistId.length === 0) {
      return 'ESPECIALISTA_DESCONHECIDO';
    }
    if (typeof contribution.content !== 'string' || contribution.content.length === 0) {
      return 'CONTEUDO_VAZIO';
    }
    const evidence = contribution.evidence;
    if (!evidence || typeof evidence !== 'object') return 'EVIDENCIA_AUSENTE';
    if (evidence.type !== 'inference') return 'TIPO_DE_EVIDENCIA_INVALIDO';
    if (typeof evidence.value !== 'string' || evidence.value.length === 0) {
      return 'HASH_DE_EVIDENCIA_AUSENTE';
    }
    if (evidence.value !== hash(contribution.content)) return 'HASH_DE_EVIDENCIA_INCONSISTENTE';
    return null;
  }

  // Public reuse point for ConflictResolution: evidence validation happens
  // once, in this engine, and is never reimplemented by consumers.
  validate(contribution) {
    const reason = this._invalidReason(contribution);
    return { valid: !reason, reason: reason || null };
  }

  _detectDivergences(valid) {
    if (valid.length < 2) return [];
    const first = valid[0];
    const divergences = [];
    for (const contribution of valid.slice(1)) {
      if (contribution.evidence.value !== first.evidence.value) {
        divergences.push({
          with: String(contribution.specialistId),
          reason: 'CONTEUDO_DIVERGENTE',
          contributionId: contribution.evidence.value,
          evidenceHash: contribution.evidence.value
        });
      }
    }
    return divergences;
  }
}

module.exports = { ConsensusEngine, CONSENSUS_LEVELS };
