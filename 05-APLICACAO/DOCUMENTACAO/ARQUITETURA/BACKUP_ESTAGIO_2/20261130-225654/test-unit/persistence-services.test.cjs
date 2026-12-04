'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { JsonStore } = require('../../../05-APLICACAO/services/json-store.cjs');
const { ModelCatalog } = require('../../../05-APLICACAO/services/model-catalog.cjs');
const { AgentRegistry } = require('../../../05-APLICACAO/services/agent-registry.cjs');
const { PreferencesService } = require('../../../05-APLICACAO/services/preferences-service.cjs');
const { HistoryStore } = require('../../../05-APLICACAO/services/history-store.cjs');

const TEST_TMP = path.join(os.tmpdir(), 'orion-ia-tests');

function fixture(t) {
  fs.mkdirSync(TEST_TMP, { recursive: true });
  const root = fs.mkdtempSync(path.join(TEST_TMP, 'persistence-services-'));
  const modelsDir = path.join(root, '02-MODELOS');
  const settingsFile = path.join(root, '07-CONFIGURACOES', 'preferencias.json');
  const agentsFile = path.join(root, '07-CONFIGURACOES', 'agentes.json');
  const historyFile = path.join(root, '09-HISTORICO', 'conversas.json');
  fs.mkdirSync(modelsDir, { recursive: true });
  fs.writeFileSync(path.join(modelsDir, 'modelo.gguf'), 'gguf');
  const store = new JsonStore({ root });
  const modelCatalog = new ModelCatalog({
    root, modelsDir, defaultModelId: 'modelo.gguf', readPreferences: () => store.read(settingsFile, {})
  });
  const agentRegistry = new AgentRegistry({
    file: agentsFile,
    loadJson: (file, fallback) => store.read(file, fallback),
    saveJson: (file, value) => store.write(file, value),
    createId: () => 'agente-1'
  });
  const preferences = new PreferencesService({
    file: settingsFile,
    loadJson: (file, fallback) => store.read(file, fallback),
    saveJson: (file, value) => store.write(file, value),
    modelCatalog,
    agentRegistry
  });
  const history = new HistoryStore({
    file: historyFile,
    loadJson: (file, fallback) => store.read(file, fallback),
    saveJson: (file, value) => store.write(file, value)
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, settingsFile, historyFile, preferences, history, agentRegistry };
}

test('PreferencesService preserva campos extras e valida modelo e agente', t => {
  const { settingsFile, preferences, agentRegistry } = fixture(t);
  agentRegistry.save({ name: 'Pesquisa', instructions: 'Pesquise.' });
  storeExtra();
  function storeExtra() {
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    fs.writeFileSync(settingsFile, JSON.stringify({ schemaVersion: 1, custom: 'preservado' }));
  }
  const result = preferences.update({
    selectedModelId: 'modelo.gguf', selectedAgentId: 'agente-1', effort: 'forte', fontScale: 1.25
  });
  assert.equal(result.custom, 'preservado');
  assert.equal(result.schemaVersion, 1);
  assert.equal(result.selectedAgentId, 'agente-1');
  assert.equal(result.effort, 'forte');
  assert.equal(result.fontScale, 1.25);
  assert.equal(result.confirmReadTools, true);
  assert.throws(() => preferences.update({ selectedAgentId: 'inexistente' }), /nao existe/);
  assert.deepEqual(preferences.get(), result);
});

test('PreferencesService mantém domínios separados para GGUF local e ID NIM', t => {
  const { preferences } = fixture(t);
  fs.writeFileSync(path.join(path.dirname(preferences.file), '..', '02-MODELOS', 'outro.gguf'), 'gguf');
  const remote = preferences.update({
    activeProviderId: 'nvidia',
    localModelId: 'outro.gguf',
    nvidiaModelId: 'nvidia/nemotron-3-ultra-550b-a55b',
    effort: 'maximo'
  });
  assert.equal(remote.activeProviderId, 'nvidia');
  assert.equal(remote.localModelId, 'outro.gguf');
  assert.equal(remote.selectedModelId, 'outro.gguf', 'compatibilidade legada continua apontando para o GGUF');
  assert.equal(remote.nvidiaModelId, 'nvidia/nemotron-3-ultra-550b-a55b');

  const local = preferences.update({ activeProviderId: 'local' });
  assert.equal(local.activeProviderId, 'local');
  assert.equal(local.localModelId, 'outro.gguf');
  assert.equal(local.nvidiaModelId, 'nvidia/nemotron-3-ultra-550b-a55b', 'trocar provedor não pode apagar o modelo do outro provedor');
  assert.throws(() => preferences.update({ nvidiaModelId: 'id com espaços' }), /modelo NIM/i);
});

test('HistoryStore preserva conversas e aplica limites sem migrar schema', t => {
  const { historyFile, history } = fixture(t);
  const entries = Array.from({ length: 100 }, (_, index) => ({ id: 'chat-' + index, messages: [] }));
  assert.equal(history.save(entries), true);
  assert.deepEqual(history.load(), entries);
  assert.throws(() => history.save(Array(101).fill({})), /Formato/);
  assert.throws(() => history.save([{ content: 'x'.repeat(2 * 1024 * 1024) }]), /limite/);
  assert.deepEqual(history.load(), entries);
  fs.writeFileSync(historyFile, '{invalido');
  assert.deepEqual(history.load(), []);
});
