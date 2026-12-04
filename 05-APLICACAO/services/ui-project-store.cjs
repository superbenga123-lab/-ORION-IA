'use strict';

// Registro persistente dos projetos da interface PRO. Este arquivo é novo e
// não substitui projects.json (autonomia), scopes.json, folder-access.json nem
// conversas.json. Apenas guarda a lista visível na sidebar e o projeto ativo.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SCHEMA_VERSION = 1;
const DEFAULT_PROJECT_ID = 'proj-local';
const MAX_PROJECTS = 200;
const MAX_NAME = 80;
const MAX_PATH = 1000;
const PROJECT_ID_PATTERN = /^proj-[a-z0-9]{4,32}$/i;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assertProjectId(value) {
  if (typeof value !== 'string' || !PROJECT_ID_PATTERN.test(value)) {
    throw new Error('Identificador de projeto inválido.');
  }
  return value;
}

function cleanName(value) {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!name || name.length > MAX_NAME) {
    throw new Error('Informe um nome de projeto de até 80 caracteres.');
  }
  return name;
}

function cleanWorkspacePath(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !value.trim() || value.trim().length > MAX_PATH) {
    throw new Error('Caminho de trabalho inválido.');
  }
  if (!path.isAbsolute(value.trim())) {
    throw new Error('A pasta de trabalho deve ser um caminho absoluto.');
  }
  return path.resolve(value.trim());
}

function sanitizeProject(input, usedIds) {
  if (!isPlainObject(input)) throw new Error('Dados do projeto inválidos.');
  const allowed = ['id', 'name', 'workspacePath'];
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) throw new Error('Campo de projeto não permitido: ' + key);
  }
  let id = input.id === undefined ? null : assertProjectId(input.id);
  if (id && usedIds.has(id.toLowerCase())) {
    if (id === DEFAULT_PROJECT_ID) throw new Error('Identificador de projeto duplicado.');
    id = null;
  }
  if (!id) {
    do {
      id = 'proj-' + crypto.randomBytes(8).toString('hex');
    } while (usedIds.has(id.toLowerCase()));
  }
  usedIds.add(id.toLowerCase());
  return {
    id,
    name: cleanName(input.name),
    workspacePath: cleanWorkspacePath(input.workspacePath),
    workspaceStatus: cleanWorkspacePath(input.workspacePath) ? 'pending' : 'none',
    workspaceRealPath: null,
    createdAt: typeof input.createdAt === 'string' ? input.createdAt : null,
    updatedAt: typeof input.updatedAt === 'string' ? input.updatedAt : null,
    archived: false,
    archivedAt: null
  };
}

function defaultProject(now) {
  return {
    id: DEFAULT_PROJECT_ID,
    name: 'ORION IA · Local',
    workspacePath: null,
    workspaceStatus: 'none',
    workspaceRealPath: null,
    createdAt: now,
    updatedAt: now,
    archived: false,
    archivedAt: null
  };
}

class UiProjectStore {
  constructor(options = {}) {
    if (!isPlainObject(options) || typeof options.file !== 'string' || !path.isAbsolute(options.file)) {
      throw new Error('Arquivo do registro de projetos inválido.');
    }
    this.file = path.resolve(options.file);
    this.now = typeof options.now === 'function' ? options.now : () => new Date().toISOString();
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
  }

  _read() {
    let raw;
    try {
      raw = fs.readFileSync(this.file, 'utf8').replace(/^\uFEFF/, '');
    } catch (error) {
      if (error.code === 'ENOENT') return { schemaVersion: SCHEMA_VERSION, activeProjectId: null, projects: [] };
      throw error;
    }
    let document;
    try {
      document = JSON.parse(raw);
    } catch (error) {
      const quarantine = this.file + '.corrupt-' + Date.now() + '-' + crypto.randomBytes(4).toString('hex');
      try { fs.renameSync(this.file, quarantine); } catch {}
      this.logger('Registro de projetos corrompido movido para quarentena: ' + quarantine);
      return { schemaVersion: SCHEMA_VERSION, activeProjectId: null, projects: [] };
    }
    if (!isPlainObject(document) || document.schemaVersion !== SCHEMA_VERSION ||
        !Array.isArray(document.projects)) {
      this.logger('Registro de projetos com schema inválido; recriando.');
      return { schemaVersion: SCHEMA_VERSION, activeProjectId: null, projects: [] };
    }
    return document;
  }

  _write(document) {
    const directory = path.dirname(this.file);
    fs.mkdirSync(directory, { recursive: true });
    const content = JSON.stringify(document, null, 2);
    if (Buffer.byteLength(content, 'utf8') > 2 * 1024 * 1024) {
      throw new Error('Registro de projetos excede o limite de tamanho.');
    }
    const temporary = path.join(directory, '.' + path.basename(this.file) + '.' + crypto.randomUUID() + '.tmp');
    try {
      fs.writeFileSync(temporary, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      const readBack = fs.readFileSync(temporary, 'utf8');
      if (readBack !== content) throw new Error('Falha na verificação do registro de projetos.');
      fs.renameSync(temporary, this.file);
    } finally {
      try { fs.unlinkSync(temporary); } catch {}
    }
  }

  _ensureDefault(document) {
    const used = new Set();
    const projects = [];
    for (const item of document.projects) {
      if (!isPlainObject(item) || typeof item.id !== 'string') continue;
      const key = item.id.toLowerCase();
      if (used.has(key)) continue;
      used.add(key);
      projects.push({
        id: item.id,
        name: cleanName(item.name || 'Projeto'),
        workspacePath: cleanWorkspacePath(item.workspacePath),
        workspaceStatus: item.workspaceStatus === 'unavailable' ? 'unavailable'
          : (cleanWorkspacePath(item.workspacePath) ? 'pending' : 'none'),
        workspaceRealPath: typeof item.workspaceRealPath === 'string' ? item.workspaceRealPath : null,
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : this.now(),
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : this.now(),
        archived: item.archived === true,
        archivedAt: item.archived === true && typeof item.archivedAt === 'string' ? item.archivedAt : null
      });
    }
    // Não adicionar projeto padrão: se não houver projetos, a lista fica vazia
    // e a sidebar exibe uma mensagem informativa.
    const activeProjects = projects.filter((item) => item.archived !== true);
    const active = activeProjects.length
      ? (activeProjects.some((item) => item.id === document.activeProjectId)
        ? document.activeProjectId : activeProjects[0].id)
      : null;
    return { schemaVersion: SCHEMA_VERSION, activeProjectId: active, projects };
  }

  async _revalidate(document, validateWorkspace) {
    let changed = false;
    for (const project of document.projects) {
      if (!project.workspacePath) {
        if (project.workspaceStatus !== 'none' || project.workspaceRealPath !== null) {
          project.workspaceStatus = 'none';
          project.workspaceRealPath = null;
          changed = true;
        }
        continue;
      }
      try {
        const realPath = typeof validateWorkspace === 'function'
          ? await validateWorkspace(project.workspacePath) : project.workspacePath;
        project.workspaceRealPath = realPath || project.workspacePath;
        if (project.workspaceStatus !== 'available') {
          project.workspaceStatus = 'available';
          changed = true;
        }
      } catch (error) {
        this.logger('Workspace indisponível (' + project.id + '): ' + error.message);
        if (project.workspaceStatus !== 'unavailable') {
          project.workspaceStatus = 'unavailable';
          changed = true;
        }
      }
    }
    if (changed) this._write(document);
    return document;
  }

  async list(options = {}) {
    const document = this._ensureDefault(this._read());
    await this._revalidate(document, options.validateWorkspace);
    return document.projects.filter((project) => project.archived !== true).map((project) => ({ ...project }));
  }

  async get(activeProjectId, options = {}) {
    const document = this._ensureDefault(this._read());
    await this._revalidate(document, options.validateWorkspace);
    return {
      activeProjectId: document.activeProjectId,
      projects: document.projects.filter((project) => project.archived !== true).map((project) => ({ ...project }))
    };
  }

  async create(input, options = {}) {
    const document = this._ensureDefault(this._read());
    const usedIds = new Set(document.projects.map((project) => project.id.toLowerCase()));
    const now = this.now();
    const project = sanitizeProject({ ...input }, usedIds);
    project.createdAt = now;
    project.updatedAt = now;
    if (document.projects.length >= MAX_PROJECTS) throw new Error('Limite de projetos atingido.');
    if (project.workspacePath) {
      const realPath = typeof options.validateWorkspace === 'function'
        ? await options.validateWorkspace(project.workspacePath) : project.workspacePath;
      project.workspaceRealPath = realPath || project.workspacePath;
      project.workspaceStatus = 'available';
    }
    document.projects.unshift(project);
    document.activeProjectId = project.id;
    this._write(document);
    return { ...project };
  }

  select(projectId) {
    const document = this._ensureDefault(this._read());
    if (!document.projects.some((project) => project.id === projectId && project.archived !== true)) {
      throw new Error('Projeto não encontrado.');
    }
    document.activeProjectId = projectId;
    this._write(document);
    return {
      activeProjectId: document.activeProjectId,
      projects: document.projects.filter((project) => project.archived !== true).map((project) => ({ ...project }))
    };
  }

  archive(projectId) {
    const document = this._ensureDefault(this._read());
    const index = document.projects.findIndex((project) => project.id === projectId);
    if (index < 0) throw new Error('Projeto não encontrado.');
    const project = document.projects[index];
    if (project.archived === true) return { project: { ...project } };
    project.archived = true;
    project.archivedAt = this.now();
    project.updatedAt = this.now();
    if (document.activeProjectId === projectId) {
      const remaining = document.projects.filter((p) => p.id !== projectId && !p.archived);
      document.activeProjectId = remaining.length ? remaining[0].id : null;
    }
    this._write(document);
    return { project: { ...project } };
  }

  restore(projectId) {
    const document = this._ensureDefault(this._read());
    const index = document.projects.findIndex((project) => project.id === projectId);
    if (index < 0) throw new Error('Projeto não encontrado.');
    const project = document.projects[index];
    if (project.archived !== true) return { project: { ...project } };
    project.archived = false;
    project.archivedAt = null;
    project.updatedAt = this.now();
    this._write(document);
    return { project: { ...project } };
  }

  remove(projectId) {
    const document = this._ensureDefault(this._read());
    const index = document.projects.findIndex((project) => project.id === projectId);
    if (index < 0) throw new Error('Projeto não encontrado.');
    const removed = document.projects.splice(index, 1)[0];
    if (document.activeProjectId === projectId) {
      const remaining = document.projects.filter((p) => !p.archived);
      document.activeProjectId = remaining.length ? remaining[0].id : null;
    }
    this._write(document);
    return { project: { ...removed } };
  }

  listArchived() {
    const document = this._ensureDefault(this._read());
    return document.projects
      .filter((p) => p.archived === true)
      .map((project) => ({ ...project }));
  }
}

module.exports = {
  UiProjectStore,
  DEFAULT_PROJECT_ID,
  PROJECT_ID_PATTERN,
  cleanName,
  cleanWorkspacePath
};
