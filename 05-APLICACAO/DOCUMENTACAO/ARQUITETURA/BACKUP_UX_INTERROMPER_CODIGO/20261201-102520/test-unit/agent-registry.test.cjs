'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { JsonStore } = require('../../../05-APLICACAO/services/json-store.cjs');
const { AgentRegistry } = require('../../../05-APLICACAO/services/agent-registry.cjs');

const TEST_TMP = path.join(os.tmpdir(), 'orion-ia-tests');

function fixture(t) {
  fs.mkdirSync(TEST_TMP, { recursive: true });
  const root = fs.mkdtempSync(path.join(TEST_TMP, 'agent-registry-'));
  const file = path.join(root, '07-CONFIGURACOES', 'agentes.json');
  const store = new JsonStore({ root });
  const registry = new AgentRegistry({
    file,
    loadJson: (target, fallback) => store.read(target, fallback),
    saveJson: (target, value) => store.write(target, value),
    createId: () => 'agente-teste'
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, file, registry };
}

test('AgentRegistry cria o agente geral sem migrar o schema existente', t => {
  const { file, registry } = fixture(t);
  const agents = registry.list();
  assert.equal(agents.length, 1);
  assert.equal(agents[0].id, 'geral');
  assert.equal(agents[0].enabled, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { version: 1, agents });
});

test('AgentRegistry preserva arquivo invalido e oferece fallback sem sobrescrever', t => {
  const { root, file, registry } = fixture(t);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{invalido');
  assert.deepEqual(registry.list().map(item => item.id), ['geral']);
  assert.equal(fs.readFileSync(file, 'utf8'), '{invalido');
  assert.ok(root);
});

test('AgentRegistry cria, edita e protege o agente geral', t => {
  const { file, registry } = fixture(t);
  const created = registry.save({ name: 'Pesquisa', description: 'Local', instructions: 'Pesquise com cuidado.' });
  const agent = created.find(item => item.id === 'agente-teste');
  assert.equal(agent.name, 'Pesquisa');
  assert.equal(agent.enabled, true);
  const edited = registry.save({ id: 'agente-teste', name: 'Pesquisa 2', description: 'Local', instructions: 'Seja preciso.', enabled: false });
  assert.equal(edited.find(item => item.id === 'agente-teste').enabled, false);
  assert.equal(registry.get('agente-teste').id, 'geral');
  assert.throws(() => registry.delete('geral'), /protegido/);
  assert.throws(() => registry.save({ id: 'inexistente', name: 'X', instructions: 'Y' }), /nao encontrado/);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).version, 1);
});

test('AgentRegistry normaliza registros e impede remover o ultimo agente ativo', t => {
  const { file, registry } = fixture(t);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({
    version: 1,
    agents: [
      { id: 'geral', name: 'Geral', instructions: 'Base', enabled: false },
      { id: 'agente-1', name: 'Um', instructions: 'Faça', enabled: false },
      { id: 'bad id', name: 'Inválido', instructions: 'Ignorar' }
    ]
  }));
  const agents = registry.list();
  assert.deepEqual(agents.map(item => item.id), ['geral', 'agente-1']);
  assert.equal(agents[0].enabled, true);
  assert.deepEqual(registry.delete('agente-1').map(item => item.id), ['geral']);
});
