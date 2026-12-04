'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { JsonStore } = require('./json-store.cjs');

const MEMORY_FILE = (root) => path.join(root, 'project-memory.json');

function canonicalize(p) {
  if (typeof p !== 'string' || !path.isAbsolute(p)) throw new Error('Caminho de projeto invalido.');
  const resolved = path.resolve(p);
  try { return path.resolve(fs.realpathSync.native(resolved)); }
  catch { throw new Error('Projeto indisponivel para memoria tecnica.'); }
}

function emptyMemory(projectPath) {
  return {
    version: 1,
    identity: {
      name: path.basename(projectPath),
      canonicalPath: projectPath,
      languages: [],
      frameworks: [],
      gitRef: null
    },
    architecture: {
      components: [],
      responsibilities: [],
      dependencies: [],
      contracts: [],
      flows: []
    },
    decisions: [],
    history: [],
    continuity: {
      lastContext: null,
      nextSteps: [],
      areasInDevelopment: [],
      knownRisks: []
    },
    updatedAt: new Date().toISOString()
  };
}

function redactSecrets(value) {
  if (typeof value === 'string') {
    return value.replace(/(token|secret|password|api[_-]?key)\s*[:=]\s*\S+/gi, '$1: [REDACTED]');
  }
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value)) {
      if (/token|secret|password|apiKey|api_key/i.test(k)) out[k] = '[REDACTED]';
      else out[k] = redactSecrets(value[k]);
    }
    return out;
  }
  return value;
}

class ProjectMemory {
  constructor(options = {}) {
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.storeRoot = options.storeRoot;
    this.store = options.store || (this.storeRoot ? new JsonStore({ root: this.storeRoot }) : null);
    this.memories = new Map(); // canonical path -> memory
    this.loaded = new Set();
  }

  _filePath(projectPath) {
    // store under storeRoot if available, keyed by hash of project path; else inside project .orion
    const root = canonicalize(projectPath);
    if (this.store && this.storeRoot) {
      const hash = crypto.createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 16);
      return path.join(this.storeRoot, 'memories', hash + '.json');
    }
    return path.join(root, '.orion', 'memory.json');
  }

  _load(projectPath) {
    const root = canonicalize(projectPath);
    if (this.memories.has(root)) return this.memories.get(root);
    let mem = null;
    const file = this._filePath(root);
    if (this.store) {
      mem = this.store.read(file, null);
    } else {
      try {
        mem = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch { mem = null; }
    }
    if (!mem) mem = emptyMemory(root);
    // ensure identity path
    mem.identity = mem.identity || {};
    mem.identity.canonicalPath = root;
    mem.identity.name = mem.identity.name || path.basename(root);
    this.memories.set(root, mem);
    return mem;
  }

  getProject(projectPath, patch = {}) {
    const root = canonicalize(projectPath);
    const mem = this._load(root);
    if (patch && Object.keys(patch).length) {
      Object.assign(mem, redactSecrets(patch));
      mem.updatedAt = new Date().toISOString();
      this._save(root);
    }
    return JSON.parse(JSON.stringify(mem));
  }

  updateProject(projectPath, patch = {}) {
    return this.getProject(projectPath, patch);
  }

  search(projectPath, query, limit = 8) {
    const mem = this._load(canonicalize(projectPath));
    const q = typeof query === 'string' ? query.slice(0, 500).toLowerCase() : '';
    if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error('Limite de busca de memoria invalido.');
    const terms = [...new Set(q.match(/[\p{L}\p{N}_-]{3,}/gu) || [])];
    if (!terms.length) return [];
    const results = [];
    const push = (section, item, text) => {
      if (!text) return;
      const lower = text.toLowerCase();
      const score = terms.reduce((count, term) => count + (lower.includes(term) ? 1 : 0), 0);
      if (score) results.push({ section, item, score, searchMode: 'lexical' });
    };
    for (const d of mem.decisions || []) push('decisions', d, JSON.stringify(d));
    for (const h of mem.history || []) push('history', h, JSON.stringify(h));
    for (const c of mem.architecture?.components || []) push('architecture', c, JSON.stringify(c));
    for (const f of mem.architecture?.flows || []) push('architecture', f, JSON.stringify(f));
    for (const r of mem.continuity?.knownRisks || []) push('continuity', r, String(r));
    return results.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  recordDecision(projectPath, decision = {}) {
    const root = canonicalize(projectPath);
    const mem = this._load(root);
    const entry = redactSecrets({
      id: 'dec-' + crypto.randomBytes(4).toString('hex'),
      type: decision.type || 'architectural',
      decision: decision.decision || '',
      alternatives: decision.alternatives || [],
      rationale: decision.rationale || '',
      constraints: decision.constraints || [],
      invariants: decision.invariants || [],
      references: decision.references || [],
      status: ['confirmed', 'proposed', 'hypothesis'].includes(decision.status) ? decision.status : 'proposed',
      confidence: ['confirmed', 'hypothesis', 'proposed'].includes(decision.confidence) ? decision.confidence : 'proposed',
      source: typeof decision.source === 'string' ? decision.source.slice(0, 500) : 'chat',
      createdAt: new Date().toISOString()
    });
    // dedup: skip if identical decision text exists
    const dup = (mem.decisions || []).some(d => d.decision === entry.decision && d.type === entry.type);
    if (!dup) mem.decisions.push(entry);
    mem.updatedAt = new Date().toISOString();
    this._save(root);
    return entry;
  }

  invalidate(projectPath, idOrPredicate) {
    const root = canonicalize(projectPath);
    const mem = this._load(root);
    if (typeof idOrPredicate === 'string') {
      mem.decisions = (mem.decisions || []).filter(d => d.id !== idOrPredicate);
      mem.history = (mem.history || []).filter(h => h.id !== idOrPredicate);
    } else if (typeof idOrPredicate === 'function') {
      mem.decisions = (mem.decisions || []).filter(d => !idOrPredicate(d));
      mem.history = (mem.history || []).filter(h => !idOrPredicate(h));
    }
    mem.updatedAt = new Date().toISOString();
    this._save(root);
  }

  recordHistory(projectPath, entry = {}) {
    const root = canonicalize(projectPath);
    const mem = this._load(root);
    const h = redactSecrets({
      id: 'hist-' + crypto.randomBytes(4).toString('hex'),
      problem: entry.problem || '',
      cause: entry.cause || '',
      fix: entry.fix || '',
      tests: entry.tests || [],
      results: entry.results || '',
      pending: entry.pending || [],
      references: entry.references || [],
      createdAt: new Date().toISOString()
    });
    mem.history = mem.history || [];
    mem.history.push(h);
    // cap history
    if (mem.history.length > 200) mem.history = mem.history.slice(-200);
    mem.updatedAt = new Date().toISOString();
    this._save(root);
    return h;
  }

  setContinuity(projectPath, patch = {}) {
    const root = canonicalize(projectPath);
    const mem = this._load(root);
    mem.continuity = Object.assign({}, mem.continuity, redactSecrets(patch));
    mem.updatedAt = new Date().toISOString();
    this._save(root);
    return mem.continuity;
  }

  _save(projectPath) {
    const root = canonicalize(projectPath);
    const mem = this.memories.get(root);
    if (!mem) return;
    const file = this._filePath(root);
    const content = JSON.stringify(mem, null, 2);
    if (this.store && this.storeRoot) {
      this.store.write(file, mem, { maxBytes: 2 * 1024 * 1024 });
    } else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content, { encoding: 'utf8', mode: 0o600 });
    }
  }

  // for testing: clear in-memory cache
  clearCache() { this.memories.clear(); this.loaded.clear(); }
}

module.exports = { ProjectMemory, redactSecrets, emptyMemory };
