'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.orion', 'backup', 'backups', 'models',
  'modelos', 'docs', 'documentacao', 'documentação', 'temp', 'tmp'
]);
const JSON_DEFINITIONS = new Set(['agente.json', 'agent.json', 'manifest.json', 'meta.json']);
const MAX_DEPTH = 4;
const MAX_FILES = 240;
const MAX_BYTES = 256 * 1024;

function isSubagentLike(raw) {
  const id = String(raw && raw.id || '').toLowerCase();
  const kind = String(raw && (raw.kind || raw.role || raw.type || raw.finalidade) || '').toLowerCase();
  return Boolean(raw && (raw.subagent === true || raw.isSubagent === true || raw.principal === false)) ||
    kind === 'subagent' || kind === 'subagente' ||
    /^(subagent|sub-agent|subagente|sub-agente)[-_:]/.test(id);
}

function scalar(value) {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function parseFrontmatter(text) {
  const lines = String(text).split(/\r?\n/);
  if (lines.shift().trim() !== '---') return null;
  const meta = {};
  for (const line of lines) {
    if (line.trim() === '---') break;
    const match = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*?)\s*$/);
    if (!match) continue;
    let value = match[2].replace(/^["']|["']$/g, '');
    if (value === 'true') value = true;
    else if (value === 'false') value = false;
    meta[match[1].toLowerCase()] = value;
  }
  return meta;
}

function normalizeDefinition(raw, sourceFile) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const id = scalar(raw.id);
  const name = scalar(raw.name || raw.nome);
  const description = scalar(raw.description || raw.descricao);
  const instructions = scalar(raw.instructions || raw.instrucoes || raw.instruções);
  if (!ID_PATTERN.test(id) || !name || !instructions) return null;
  return {
    id,
    name: name.slice(0, 48),
    description: description.slice(0, 180),
    instructions: instructions.slice(0, 4000),
    enabled: scalar(raw.enabled) !== 'false',
    builtIn: scalar(raw.builtIn) === 'true',
    subagent: isSubagentLike(raw),
    source: sourceFile
  };
}

function readDefinition(file) {
  const base = path.basename(file).toLowerCase();
  if (base.startsWith('readme') || base.startsWith('changelog') || base.startsWith('license')) return null;
  if (!base.endsWith('.json') && !base.endsWith('.md') && !base.endsWith('.yaml') && !base.endsWith('.yml')) return null;
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_BYTES) return null;
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  if (base.endsWith('.json')) {
    if (!JSON_DEFINITIONS.has(base) && !/agent|agente/.test(base)) return null;
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { return { invalid: true, reason: 'json_invalido', source: file }; }
    if (Array.isArray(parsed)) return null;
    const definition = normalizeDefinition(parsed, file);
    return definition || (parsed && Object.keys(parsed).length
      ? { invalid: true, reason: 'definicao_incompleta', source: file }
      : null);
  }
  const meta = parseFrontmatter(text);
  if (!meta) return null;
  const definition = normalizeDefinition(meta, file);
  return definition || { invalid: true, reason: 'definicao_incompleta', source: file };
}

/**
 * Descobre agentes reais a partir da estrutura configurada e cruza o resultado
 * com o AgentRegistry, que é a única fonte aceita pelo backend para execução.
 * Nenhum agente é criado aqui: definições não registradas ficam marcadas como
 * indisponíveis e nunca viram opção executável.
 */
class AgentDiscovery {
  constructor(options = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options) ||
        typeof options.agentsDir !== 'string' || !path.isAbsolute(options.agentsDir) ||
        !options.registry || typeof options.registry.list !== 'function') {
      throw new Error('Descoberta de agentes invalida.');
    }
    this.agentsDir = path.resolve(options.agentsDir);
    this.registry = options.registry;
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
  }

  _scan() {
    const definitions = [];
    const invalid = [];
    let visited = 0;
    const walk = (directory, depth) => {
      if (depth > MAX_DEPTH || visited >= MAX_FILES) return;
      let entries = [];
      try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        if (visited >= MAX_FILES) break;
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          if (!SKIP_DIRS.has(entry.name.toLowerCase())) walk(full, depth + 1);
          continue;
        }
        if (!entry.isFile()) continue;
        visited += 1;
        try {
          const result = readDefinition(full);
          if (!result) continue;
          if (result.invalid) invalid.push({ reason: result.reason, source: relative(full, this.agentsDir) });
          else definitions.push({ ...result, source: relative(full, this.agentsDir) });
        } catch (error) {
          this.logger('Falha ao ler definicao de agente ' + full + ': ' + error.message);
        }
      }
    };
    walk(this.agentsDir, 0);
    return { definitions, invalid, visited };
  }

  discover() {
    const registered = this.registry.list().filter((item) => item && typeof item.id === 'string');
    const byId = new Map(registered.map((item) => [item.id, item]));
    const { definitions, invalid, visited } = this._scan();

    const discovered = new Map();
    const duplicates = [];
    for (const definition of definitions) {
      if (discovered.has(definition.id)) {
        duplicates.push({ id: definition.id, source: definition.source });
        continue;
      }
      discovered.set(definition.id, definition);
    }

    const agents = [];
    const unavailable = [];
    for (const record of registered) {
      const definition = discovered.get(record.id) || null;
      const subagent = definition ? definition.subagent : isSubagentLike(record);
      // O AgentRegistry é a fonte executável: ChatService e PreferencesService
      // leem daqui. Arquivos em 08-AGENTES apenas validam metadados e estado;
      // nunca substituem o que o backend realmente vai usar.
      const enabled = record.enabled !== false && (!definition || definition.enabled !== false);
      const registeredInstructions = typeof record.instructions === 'string' ? record.instructions.trim() : '';
      const item = {
        id: record.id,
        name: String(record.name || (definition && definition.name) || record.id),
        description: String(record.description || (definition && definition.description) || ''),
        enabled,
        builtIn: record.builtIn === true || record.id === 'geral',
        subagent,
        hasInstructions: registeredInstructions.length > 0,
        source: 'registry',
        definitionFile: definition ? definition.source : null
      };
      if (!item.hasInstructions) unavailable.push({ ...item, reason: 'sem_instrucoes' });
      else if (subagent) unavailable.push({ ...item, reason: 'subagente' });
      else if (!enabled) unavailable.push({ ...item, reason: 'desativado' });
      else agents.push(item);
    }

    for (const definition of discovered.values()) {
      if (byId.has(definition.id)) continue;
      unavailable.push({
        id: definition.id,
        name: definition.name,
        description: definition.description,
        enabled: definition.enabled,
        builtIn: false,
        subagent: definition.subagent,
        hasInstructions: true,
        source: 'definition',
        definitionFile: definition.source,
        reason: definition.subagent ? 'subagente' : (definition.enabled ? 'sem_contrato_executavel' : 'desativado')
      });
    }

    return {
      agents,
      unavailable,
      invalid,
      duplicates,
      found: agents.length + unavailable.length,
      available: agents.length,
      scanned: visited,
      sources: { registry: registered.length, definitions: discovered.size }
    };
  }
}

function relative(file, root) {
  const value = path.relative(root, file);
  return value ? value.split(path.sep).join('/') : path.basename(file);
}

module.exports = { AgentDiscovery, isSubagentLike, normalizeDefinition };
