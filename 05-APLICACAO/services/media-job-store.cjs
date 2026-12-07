'use strict';

const path = require('node:path');
const { JsonStore } = require('./json-store.cjs');
const { assertTaskResult, updateTaskResult } = require('../../03-MOTOR-IA/freebeat-workflows/contracts/task-result-schema.cjs');

const MAX_JOBS = 1000;
const MAX_STORE_BYTES = 8 * 1024 * 1024;

class MediaJobStore {
  constructor(options = {}) {
    if (!options || typeof options.file !== 'string' || !path.isAbsolute(options.file)) {
      throw new TypeError('O arquivo do MediaJobStore deve ser um caminho absoluto.');
    }
    this.file = path.resolve(options.file);
    this.jsonStore = options.jsonStore || new JsonStore({ root: path.dirname(this.file), maxBackups: 3 });
    if (typeof this.jsonStore.read !== 'function' || typeof this.jsonStore.write !== 'function') {
      throw new TypeError('O armazenamento JSON fornecido não implementa read/write.');
    }
  }

  _read() {
    const state = this.jsonStore.read(this.file, { schemaVersion: 1, jobs: [] }, { maxBytes: MAX_STORE_BYTES });
    if (!state || state.schemaVersion !== 1 || !Array.isArray(state.jobs) || state.jobs.length > MAX_JOBS) {
      throw new Error('Estado persistido de jobs de mídia inválido; nenhum dado foi sobrescrito.');
    }
    return { schemaVersion: 1, jobs: state.jobs.map(assertTaskResult) };
  }

  _write(state) {
    this.jsonStore.write(this.file, state, { maxBytes: MAX_STORE_BYTES });
  }

  create(value) {
    const job = assertTaskResult(value);
    const state = this._read();
    if (state.jobs.some(item => item.jobId === job.jobId)) {
      const error = new Error('Já existe um job com este identificador.');
      error.code = 'JOB_ID_CONFLICT';
      throw error;
    }
    if (job.idempotencyKey) {
      const duplicate = state.jobs.find(item => item.ownerId === job.ownerId && item.idempotencyKey === job.idempotencyKey);
      if (duplicate) return duplicate;
    }
    if (state.jobs.length >= MAX_JOBS) {
      const error = new Error('Limite local de jobs atingido; arquive ou exporte o histórico antes de continuar.');
      error.code = 'JOB_LIMIT_REACHED';
      throw error;
    }
    state.jobs.push(job);
    this._write(state);
    return job;
  }

  get(jobId, ownerId) {
    const state = this._read();
    return state.jobs.find(item => item.jobId === jobId && item.ownerId === ownerId) || null;
  }

  findByIdempotencyKey(ownerId, idempotencyKey) {
    if (!idempotencyKey) return null;
    const state = this._read();
    return state.jobs.find(item => item.ownerId === ownerId && item.idempotencyKey === idempotencyKey) || null;
  }

  update(jobId, ownerId, patch) {
    const state = this._read();
    const index = state.jobs.findIndex(item => item.jobId === jobId && item.ownerId === ownerId);
    if (index < 0) return null;
    const updated = updateTaskResult(state.jobs[index], patch);
    state.jobs[index] = updated;
    this._write(state);
    return updated;
  }

  listRecoverable() {
    return this._read().jobs.filter(item => item.status === 'queued' || item.status === 'processing');
  }

  list(ownerId, options = {}) {
    const status = options.status || null;
    const limit = Number.isInteger(options.limit) ? Math.min(Math.max(options.limit, 1), 100) : 50;
    const state = this._read();
    return state.jobs
      .filter(item => item.ownerId === ownerId && (!status || item.status === status))
      .sort((left, right) => right.timestamps.createdAt.localeCompare(left.timestamps.createdAt))
      .slice(0, limit);
  }
}

module.exports = { MediaJobStore, MAX_JOBS, MAX_STORE_BYTES };
