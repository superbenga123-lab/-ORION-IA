'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');

function defaultAgent() {
  return {
    id: 'geral',
    name: 'ORION Geral',
    description: 'Agente multidisciplinar para tarefas gerais.',
    instructions: 'Atue como um agente geral, multidisciplinar e colaborativo. Assuma automaticamente a abordagem adequada para pesquisa, analise, programacao, documentos, planejamento e tarefas diversas. Combine capacidades quando necessario. Diferencie fatos, inferencias e limitacoes. Use apenas ferramentas autorizadas e nunca afirme ter realizado uma acao que nao executou.',
    enabled: true,
    builtIn: true
  };
}

class AgentRegistry {
  constructor(options = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options) ||
        typeof options.file !== 'string' || !options.file.trim() ||
        typeof options.loadJson !== 'function' || typeof options.saveJson !== 'function') {
      throw new Error('Registro de agentes invalido.');
    }
    this.file = options.file;
    this.loadJson = options.loadJson;
    this.saveJson = options.saveJson;
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.createId = typeof options.createId === 'function'
      ? options.createId
      : () => 'agente-' + crypto.randomBytes(8).toString('hex');
  }

  list() {
    let parsed = null;
    if (fs.existsSync(this.file)) {
      parsed = this.loadJson(this.file, null);
      if (!Array.isArray(parsed?.agents)) {
        this.logger('Cadastro de agentes sem lista valida; usando ORION Geral sem sobrescrever o arquivo.');
        return [defaultAgent()];
      }
    }

    const source = Array.isArray(parsed?.agents) ? parsed.agents : [];
    const agents = [];
    const seen = new Set();
    for (const raw of source) {
      if (!raw || typeof raw !== 'object') continue;
      const id = String(raw.id || '').trim();
      const name = String(raw.name || '').trim();
      const instructions = String(raw.instructions || '').trim();
      if (!id || !name || !instructions || seen.has(id)) continue;
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) continue;
      agents.push({
        id,
        name: name.slice(0, 48),
        description: String(raw.description || '').trim().slice(0, 180),
        instructions: instructions.slice(0, 4000),
        enabled: id === 'geral' ? true : raw.enabled !== false,
        builtIn: id === 'geral'
      });
      seen.add(id);
    }

    if (!seen.has('geral')) agents.unshift(defaultAgent());
    if (!agents.some(item => item.enabled)) {
      const general = agents.find(item => item.id === 'geral');
      general.enabled = true;
    }
    if (!fs.existsSync(this.file) || !Array.isArray(parsed?.agents)) {
      this.saveJson(this.file, { version: 1, agents });
    }
    return agents;
  }

  get(agentId) {
    const agents = this.list();
    return agents.find(item => item.id === agentId && item.enabled) || agents.find(item => item.id === 'geral');
  }

  save(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Dados do agente invalidos.');
    const agents = this.list();
    const hasId = typeof input.id === 'string' && input.id.trim();
    const existing = hasId ? agents.find(item => item.id === input.id) : null;
    if (hasId && !existing) throw new Error('Agente nao encontrado para edicao.');
    if (!hasId && agents.length >= 24) throw new Error('Limite de 24 agentes atingido.');

    const name = String(input.name || '').trim();
    const description = String(input.description || '').trim();
    const instructions = String(input.instructions || '').trim();
    if (!name || name.length > 48) throw new Error('O nome deve ter entre 1 e 48 caracteres.');
    if (description.length > 180) throw new Error('A descricao deve ter no maximo de 180 caracteres.');
    if (!instructions || instructions.length > 4000) throw new Error('As instrucoes devem ter entre 1 e 4.000 caracteres.');

    const id = existing ? existing.id : this.createId();
    const next = {
      id,
      name,
      description,
      instructions,
      enabled: id === 'geral' ? true : input.enabled !== false,
      builtIn: id === 'geral'
    };
    const index = agents.findIndex(item => item.id === id);
    if (index >= 0) agents[index] = next;
    else agents.push(next);
    if (!agents.some(item => item.enabled)) throw new Error('Mantenha pelo menos um agente ativo.');

    this.saveJson(this.file, { version: 1, agents });
    return agents;
  }

  delete(agentId) {
    if (typeof agentId !== 'string' || !agentId.trim()) throw new Error('Identificador do agente invalido.');
    if (agentId === 'geral') throw new Error('O agente ORION Geral e protegido e nao pode ser excluido.');
    const agents = this.list();
    const next = agents.filter(item => item.id !== agentId);
    if (next.length === agents.length) throw new Error('Agente nao encontrado.');
    if (!next.some(item => item.enabled)) throw new Error('Nao e possivel remover o ultimo agente ativo.');
    this.saveJson(this.file, { version: 1, agents: next });
    return next;
  }
}

module.exports = { AgentRegistry };
