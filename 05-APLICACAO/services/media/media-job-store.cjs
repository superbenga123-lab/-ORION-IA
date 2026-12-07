'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { validateMediaJobRecord, transitionMediaJob, MediaContractError } = require('./media-contracts.cjs');

const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

class MediaJobStoreError extends Error {
  constructor(code, message, status = 500) {
    super(message);
    this.name = 'MediaJobStoreError';
    this.code = code;
    this.status = status;
  }
}

function createMediaJobStore(options = {}) {
  const jsonStore = options.jsonStore;
  const root = typeof options.root === 'string' ? path.resolve(options.root) : '';
  if (!jsonStore || typeof jsonStore.read !== 'function' || typeof jsonStore.write !== 'function' || !path.isAbsolute(root)) {
    throw new TypeError('MediaJobStore requer JsonStore e raiz absoluta.');
  }
  const directory = path.join(root, 'media', 'jobs');
  fs.mkdirSync(directory, { recursive: true });

  function fileFor(jobId) {
    if (typeof jobId !== 'string' || !JOB_ID.test(jobId)) {
      throw new MediaJobStoreError('INVALID_JOB_ID', 'Identificador de job inválido.', 400);
    }
    return path.join(directory, jobId + '.json');
  }
  function get(jobId) {
    const raw = jsonStore.read(fileFor(jobId), null, { maxBytes: 512 * 1024 });
    if (raw === null) return null;
    try { return validateMediaJobRecord(raw); }
    catch { throw new MediaJobStoreError('CORRUPT_JOB', 'Registro de job corrompido ou incompatível.'); }
  }
  function create(job) {
    validateMediaJobRecord(job);
    if (get(job.jobId)) throw new MediaJobStoreError('JOB_ALREADY_EXISTS', 'O job já existe.', 409);
    jsonStore.write(fileFor(job.jobId), job, { maxBytes: 512 * 1024 });
    return get(job.jobId);
  }
  function transition(jobId, nextStatus, patch, now) {
    const current = get(jobId);
    if (!current) throw new MediaJobStoreError('JOB_NOT_FOUND', 'Job não encontrado.', 404);
    let next;
    try { next = transitionMediaJob(current, nextStatus, patch, now); }
    catch (error) {
      if (error instanceof MediaContractError) throw new MediaJobStoreError(error.code, error.message, error.status);
      throw error;
    }
    jsonStore.write(fileFor(jobId), next, { maxBytes: 512 * 1024 });
    return get(jobId);
  }
  function list(options = {}) {
    const limit = Number.isSafeInteger(options.limit) ? Math.min(Math.max(options.limit, 1), 500) : 100;
    const names = fs.readdirSync(directory, { withFileTypes: true })
      .filter(entry => entry.isFile() && !entry.isSymbolicLink() && JOB_ID.test(entry.name.replace(/\.json$/i, '')) && /\.json$/i.test(entry.name))
      .map(entry => entry.name);
    return names.map(name => get(name.slice(0, -5))).filter(Boolean)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }
  return Object.freeze({ create, get, transition, list, directory });
}

module.exports = { createMediaJobStore, MediaJobStoreError };
