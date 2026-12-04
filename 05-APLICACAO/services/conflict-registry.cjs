'use strict';

const crypto = require('node:crypto');

function hash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

// ---------------------------------------------------------------------------
// ConflictRegistry — in-memory authoritative record of divergences, with a
// deterministic id so it can be projected into ProjectMemory via decision
// references. No new mandatory field and no schema migration.
// ---------------------------------------------------------------------------
class ConflictRegistry {
  constructor(options = {}) {
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.entries = [];
  }

  register(conflict, context = {}) {
    if (!conflict || typeof conflict !== 'object') return null;

    const withId = conflict.with !== undefined && conflict.with !== null
      ? String(conflict.with)
      : 'desconhecido';
    const reason = conflict.reason !== undefined && conflict.reason !== null
      ? String(conflict.reason)
      : 'SEM_MOTIVO';
    const contributionId = conflict.contributionId !== undefined && conflict.contributionId !== null
      ? String(conflict.contributionId)
      : null;
    const evidenceHash = conflict.evidenceHash !== undefined && conflict.evidenceHash !== null
      ? String(conflict.evidenceHash)
      : contributionId;

    const id = 'conflict-' + hash([
      context.taskId || '',
      context.executionId || '',
      withId,
      reason,
      contributionId || '',
      evidenceHash || ''
    ].join('|')).slice(0, 16);

    const existing = this.entries.find(entry => entry.id === id);
    if (existing) return { ...existing, duplicate: true };

    const entry = {
      id,
      taskId: context.taskId || null,
      executionId: context.executionId || null,
      with: withId,
      reason,
      contributionId,
      evidenceHash,
      consensusLevel: context.consensusLevel || null,
      selectedContributionId: context.selectedContributionId || null,
      resolved: false,
      resolution: null,
      createdAt: new Date().toISOString()
    };

    this.entries.push(entry);
    this.logger(`Divergencia registrada: ${id} (${withId}: ${reason})`);
    return entry;
  }

  registerMany(conflicts = [], context = {}) {
    const list = Array.isArray(conflicts) ? conflicts : [];
    return list
      .map(conflict => this.register(conflict, context))
      .filter(Boolean);
  }

  list() {
    return this.entries.map(entry => ({ ...entry }));
  }

  unresolved() {
    return this.entries.filter(entry => !entry.resolved).map(entry => ({ ...entry }));
  }

  getById(id) {
    const entry = this.entries.find(item => item.id === id);
    return entry ? { ...entry } : null;
  }

  markResolved(id, resolution) {
    const entry = this.entries.find(item => item.id === id);
    if (!entry) return null;
    entry.resolved = true;
    entry.resolution = resolution && typeof resolution === 'object'
      ? { ...resolution }
      : { value: resolution === undefined ? null : resolution };
    entry.resolvedAt = new Date().toISOString();
    return { ...entry };
  }

  stats() {
    const byReason = {};
    for (const entry of this.entries) {
      byReason[entry.reason] = (byReason[entry.reason] || 0) + 1;
    }
    const unresolved = this.entries.filter(entry => !entry.resolved).length;
    return {
      total: this.entries.length,
      unresolved,
      resolved: this.entries.length - unresolved,
      byReason
    };
  }
}

module.exports = { ConflictRegistry };
