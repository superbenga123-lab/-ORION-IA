'use strict';

// MediaProjectService (D-23) — dono unico do estado de projeto audiovisual.
//
// Persistencia:
//   <root>/projects/<projectId>/project.json
//   <root>/projects/index.json
//
// Regras: escrita sempre pelo JsonStore (atomica + backup); leitura valida o
// schema e descarta documento corrompido em vez de "consertar" dados; o indice
// e derivado e pode ser reconstruido a partir dos documentos.

const path = require('node:path');

const {
  SCHEMA_VERSION,
  LIMITS,
  PROJECT_STATES,
  MediaError,
  fail,
  isPlainObject,
  createId,
  isId,
  validateProjectInput,
  normalizeProject,
  cleanString,
  cleanMoney,
  safeErrorMessage
} = require('./validation.cjs');

const INDEX_FILE = 'index.json';

function nowIso(now) {
  const value = now();
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : new Date().toISOString();
}

class MediaProjectService {
  constructor(options = {}) {
    if (!options || typeof options.store !== 'object' || !options.store) {
      throw new MediaError('MediaProjectService exige um store JSON.', 'INVALID_STORE');
    }
    if (typeof options.root !== 'string' || !path.isAbsolute(options.root)) {
      throw new MediaError('MediaProjectService exige raiz absoluta.', 'INVALID_ROOT');
    }
    this.store = options.store;
    this.root = path.resolve(options.root);
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.now = typeof options.now === 'function' ? options.now : () => new Date();
    this.randomUUID = typeof options.randomUUID === 'function' ? options.randomUUID : undefined;
    this._initialized = false;
    this._projects = new Map();
  }

  initialize() {
    this._initialized = true;
    return { root: this.root, ready: true };
  }

  _ensureReady() {
    if (!this._initialized) this.initialize();
  }

  _projectFile(projectId) {
    if (!isId(projectId, 'prj_')) fail('Identificador de projeto invalido.', 'INVALID_PROJECT_ID');
    return path.join(this.root, 'projects', projectId, 'project.json');
  }

  _indexFile() {
    return path.join(this.root, 'projects', INDEX_FILE);
  }

  _readIndex() {
    const raw = this.store.read(this._indexFile(), null);
    const entries = isPlainObject(raw) && Array.isArray(raw.entries) ? raw.entries : [];
    return entries.filter((entry) => isPlainObject(entry) && isId(entry.id, 'prj_'));
  }

  _writeIndex(entries) {
    const unique = [];
    const seen = new Set();
    for (const entry of entries) {
      if (!entry || seen.has(entry.id)) continue;
      seen.add(entry.id);
      unique.push({
        id: entry.id,
        name: String(entry.name || '').slice(0, LIMITS.name),
        state: PROJECT_STATES.includes(entry.state) ? entry.state : 'draft',
        updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : ''
      });
      if (unique.length >= LIMITS.projectsIndexed) break;
    }
    this.store.write(this._indexFile(), { schemaVersion: SCHEMA_VERSION, entries: unique });
  }

  _touchIndex(project) {
    const entries = this._readIndex().filter((entry) => entry.id !== project.id);
    entries.unshift({ id: project.id, name: project.name, state: project.state, updatedAt: project.updatedAt });
    this._writeIndex(entries);
  }

  _persist(project) {
    const normalized = normalizeProject(project);
    if (!normalized) fail('Projeto invalido para gravacao.', 'INVALID_PROJECT');
    this.store.write(this._projectFile(normalized.id), normalized);
    this._projects.set(normalized.id, normalized);
    this._touchIndex(normalized);
    return normalized;
  }

  create(input) {
    this._ensureReady();
    const data = validateProjectInput(input);
    const createdAt = nowIso(this.now);
    const project = {
      id: createId('prj_', this.randomUUID),
      schemaVersion: SCHEMA_VERSION,
      name: data.name,
      description: data.description,
      workspaceId: data.workspaceId,
      state: 'draft',
      budget: data.budget,
      musicAssetId: null,
      visualBibleId: null,
      storyboardId: null,
      timelineId: null,
      exportAssetIds: [],
      createdAt,
      updatedAt: createdAt
    };
    const saved = this._persist(project);
    this.logger('media: projeto criado ' + saved.id);
    return saved;
  }

  get(projectId) {
    this._ensureReady();
    if (!isId(projectId, 'prj_')) fail('Identificador de projeto invalido.', 'INVALID_PROJECT_ID');
    const cached = this._projects.get(projectId);
    if (cached) return cached;
    let raw;
    try {
      raw = this.store.read(this._projectFile(projectId), null);
    } catch (error) {
      this.logger('media: falha ao ler projeto ' + projectId + ': ' + safeErrorMessage(error));
      return null;
    }
    const project = normalizeProject(raw);
    if (!project) {
      if (raw !== null && raw !== undefined) this.logger('media: projeto invalido descartado ' + projectId);
      return null;
    }
    this._projects.set(project.id, project);
    return project;
  }

  require(projectId) {
    const project = this.get(projectId);
    if (!project) fail('Projeto de midia nao encontrado.', 'PROJECT_NOT_FOUND');
    return project;
  }

  list(options = {}) {
    this._ensureReady();
    const includeArchived = options.includeArchived === true;
    const limit = Number.isSafeInteger(options.limit) && options.limit > 0
      ? Math.min(options.limit, 500) : 200;
    const projects = [];
    for (const entry of this._readIndex()) {
      const project = this.get(entry.id);
      if (!project) continue;
      if (!includeArchived && project.state === 'archived') continue;
      projects.push(project);
      if (projects.length >= limit) break;
    }
    projects.sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)));
    return projects;
  }

  update(projectId, patch) {
    this._ensureReady();
    const project = this.require(projectId);
    if (!isPlainObject(patch)) fail('Alteracao de projeto invalida.', 'INVALID_PAYLOAD');
    const updated = { ...project };
    if (patch.name !== undefined) updated.name = cleanString(patch.name, 'Nome do projeto', LIMITS.name);
    if (patch.description !== undefined) {
      updated.description = typeof patch.description === 'string'
        ? patch.description.slice(0, LIMITS.text) : '';
    }
    if (patch.state !== undefined) {
      if (!PROJECT_STATES.includes(patch.state)) fail('Estado de projeto invalido.', 'INVALID_STATE');
      updated.state = patch.state;
    }
    if (patch.budget !== undefined) {
      const budget = isPlainObject(patch.budget) ? patch.budget : {};
      updated.budget = {
        limitUsd: budget.limitUsd === undefined ? project.budget.limitUsd : cleanMoney(budget.limitUsd, 'Orcamento do projeto'),
        spentUsd: budget.spentUsd === undefined ? project.budget.spentUsd : cleanMoney(budget.spentUsd, 'Gasto do projeto'),
        dailyLimitUsd: budget.dailyLimitUsd === undefined
          ? project.budget.dailyLimitUsd
          : cleanMoney(budget.dailyLimitUsd, 'Limite diario')
      };
    }
    // Referencias de midia: aceita null para desvincular, valida ids conhecidos.
    for (const [field, prefix] of [
      ['musicAssetId', 'ast_'],
      ['visualBibleId', 'vbs_'],
      ['storyboardId', 'sbd_'],
      ['timelineId', 'tl_']
    ]) {
      if (patch[field] === undefined) continue;
      if (patch[field] === null) {
        updated[field] = null;
        continue;
      }
      if (typeof patch[field] !== 'string' || !patch[field].startsWith(prefix) || patch[field].length > LIMITS.id) {
        fail('Referencia invalida para ' + field + '.', 'INVALID_FIELD');
      }
      updated[field] = patch[field];
    }
    updated.updatedAt = nowIso(this.now);
    return this._persist(updated);
  }

  archive(projectId) {
    return this.update(projectId, { state: 'archived' });
  }

  summary(projectId) {
    const project = this.require(projectId);
    return {
      id: project.id,
      name: project.name,
      state: project.state,
      budget: project.budget,
      updatedAt: project.updatedAt
    };
  }

  dispose() {
    this._projects.clear();
    this._initialized = false;
  }
}

module.exports = { MediaProjectService, INDEX_FILE };
