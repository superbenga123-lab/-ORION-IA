'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { JsonStore } = require('../../../05-APLICACAO/services/json-store.cjs');
const { AgentRegistry } = require('../../../05-APLICACAO/services/agent-registry.cjs');
const { AgentDiscovery } = require('../../../05-APLICACAO/services/agent-discovery.cjs');
const { PreferencesService } = require('../../../05-APLICACAO/services/preferences-service.cjs');

function fixture(t, agents, files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-agent-catalog-'));
  const store = new JsonStore({ root });
  const agentsFile = path.join(root, '07-CONFIGURACOES', 'agentes.json');
  const prefsFile = path.join(root, '07-CONFIGURACOES', 'preferencias.json');
  fs.mkdirSync(path.dirname(agentsFile), { recursive: true });
  fs.writeFileSync(agentsFile, JSON.stringify({ version: 1, agents }), 'utf8');
  const agentsDir = path.join(root, '08-AGENTES');
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(agentsDir, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, 'utf8');
  }
  const registry = new AgentRegistry({
    file: agentsFile,
    loadJson: (target, fallback) => store.read(target, fallback),
    saveJson: (target, value) => store.write(target, value)
  });
  const discovery = new AgentDiscovery({
    agentsDir,
    registry
  });
  const preferences = new PreferencesService({
    file: prefsFile,
    loadJson: (target, fallback) => store.read(target, fallback),
    saveJson: (target, value) => store.write(target, value),
    agentRegistry: registry,
    modelCatalog: {
      defaultModelId: 'modelo-teste',
      resolve: (id) => ({ id: String(id || 'modelo-teste') }),
      selected: () => ({ id: 'modelo-teste' })
    }
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { registry, discovery, preferences };
}

const agent = (id, name, enabled = true) => ({
  id, name, description: 'Descrição de ' + name,
  instructions: 'Instruções reais de ' + name, enabled
});

test('catálogo descoberto contém exatamente os agentes aceitos pelo backend', (t) => {
  const { registry, discovery, preferences } = fixture(t, [
    agent('geral', 'ORION Geral'),
    agent('pesquisa', 'ORION Pesquisa'),
    agent('inativo', 'ORION Inativo', false)
  ]);
  const catalog = discovery.discover();

  assert.deepEqual(catalog.agents.map((item) => item.id), ['geral', 'pesquisa']);
  assert.deepEqual(catalog.unavailable.map((item) => item.id), ['inativo']);
  const accepted = registry.list().filter((item) => item.enabled).map((item) => item.id);
  assert.deepEqual(catalog.agents.map((item) => item.id), accepted);

  for (const item of catalog.agents) {
    const saved = preferences.update({ selectedAgentId: item.id });
    assert.equal(saved.selectedAgentId, item.id);
  }
  assert.throws(() => preferences.update({ selectedAgentId: 'inativo' }), /desativado/);
  for (const item of catalog.unavailable) {
    assert.throws(() => preferences.update({ selectedAgentId: item.id }), /nao existe|desativado/);
  }
});

test('definição sem contrato no registro aparece como indisponível e é rejeitada pelo backend', (t) => {
  const { discovery, preferences } = fixture(t, [agent('geral', 'ORION Geral')], {
    'AGENTE-PESQUISADOR/agente.json': JSON.stringify({
      id: 'sem-registro',
      name: 'ORION Pesquisa',
      description: 'Definição real encontrada em 08-AGENTES.',
      instructions: 'Instruções reais da definição.',
      enabled: true
    })
  });
  const catalog = discovery.discover();
  const unregistered = catalog.unavailable.find((item) => item.id === 'sem-registro');
  assert.ok(unregistered);
  assert.equal(unregistered.reason, 'sem_contrato_executavel');
  assert.deepEqual(catalog.agents.map((item) => item.id), ['geral']);
  assert.throws(() => preferences.update({ selectedAgentId: 'sem-registro' }), /nao existe|desativado/);
});
