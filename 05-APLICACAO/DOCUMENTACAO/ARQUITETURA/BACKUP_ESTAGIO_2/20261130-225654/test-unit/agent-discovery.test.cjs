'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { AgentDiscovery } = require('../../../05-APLICACAO/services/agent-discovery.cjs');

function fixture(registered = [], files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-agent-discovery-'));
  const agentsDir = path.join(root, '08-AGENTES');
  fs.mkdirSync(agentsDir, { recursive: true });
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(agentsDir, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, 'utf8');
  }
  const registry = { list: () => registered.map((item) => ({ ...item })) };
  return { root, agentsDir, registry, discover: () => new AgentDiscovery({ agentsDir, registry }).discover() };
}

const general = {
  id: 'geral', name: 'ORION Geral', description: 'Agente multidisciplinar para tarefas gerais.',
  instructions: 'Instruções reais do agente geral.', enabled: true, builtIn: true
};

test('descobre um agente real quando a pasta não contém definições executáveis', () => {
  const setup = fixture([general]);
  const result = setup.discover();
  assert.equal(result.found, 1);
  assert.equal(result.available, 1);
  assert.deepEqual(result.agents.map((item) => item.id), ['geral']);
  assert.equal(result.agents[0].name, 'ORION Geral');
  assert.equal(result.agents[0].source, 'registry');
  assert.equal(result.agents[0].hasInstructions, true);
  assert.equal(Object.hasOwn(result.agents[0], 'instructions'), false, 'instruções privadas não vão para o renderer');
  assert.deepEqual(result.unavailable, []);
  fs.rmSync(setup.root, { recursive: true, force: true });
});

test('descobre vários agentes sem lista fixa', () => {
  const setup = fixture([
    general,
    { id: 'pesquisa', name: 'ORION Pesquisa', description: 'Pesquisa local.', instructions: 'Instruções reais de pesquisa.', enabled: true },
    { id: 'programacao', name: 'ORION Programação', description: 'Código local.', instructions: 'Instruções reais de código.', enabled: true }
  ]);
  const result = setup.discover();
  assert.equal(result.found, 3);
  assert.deepEqual(result.agents.map((item) => item.id), ['geral', 'pesquisa', 'programacao']);
  assert.equal(result.sources.registry, 3);
  fs.rmSync(setup.root, { recursive: true, force: true });
});

test('definição na pasta é descoberta sem substituir o contrato executável do registro', () => {
  const setup = fixture([general, { id: 'principal', name: 'ORION Principal', description: 'Contrato do backend.', instructions: 'Instruções reais do registro.', enabled: true }], {
    'AGENTE-PRINCIPAL/agente.json': JSON.stringify({
      id: 'principal', name: 'Nome apenas da pasta', description: 'Descrição apenas da pasta.',
      instructions: 'Instruções apenas da pasta.', enabled: true
    })
  });
  const result = setup.discover();
  const principal = result.agents.find((item) => item.id === 'principal');
  assert.ok(principal, 'agente registrado com definição real deve ser executável');
  assert.equal(principal.name, 'ORION Principal');
  assert.equal(principal.description, 'Contrato do backend.');
  assert.equal(principal.source, 'registry');
  assert.equal(principal.definitionFile, 'AGENTE-PRINCIPAL/agente.json');
  assert.equal(result.sources.definitions, 1);
  fs.rmSync(setup.root, { recursive: true, force: true });
});

test('definição desativada impede execução mesmo que o registro esteja ativo', () => {
  const setup = fixture([
    general,
    { id: 'principal', name: 'ORION Principal', description: 'Contrato do backend.', instructions: 'Instruções reais.', enabled: true }
  ], {
    'AGENTE-PRINCIPAL/agente.json': JSON.stringify({
      id: 'principal', name: 'ORION Principal', description: 'Definição desativada.',
      instructions: 'Instruções reais.', enabled: false
    })
  });
  const result = setup.discover();
  assert.deepEqual(result.agents.map((item) => item.id), ['geral']);
  assert.equal(result.unavailable.find((item) => item.id === 'principal').reason, 'desativado');
  fs.rmSync(setup.root, { recursive: true, force: true });
});

test('agente removido do registro continua visível como indisponível, nunca executável', () => {
  const setup = fixture([general], {
    'AGENTE-PESQUISADOR/agente.json': JSON.stringify({
      id: 'pesquisa', name: 'ORION Pesquisa', description: 'Pesquisa.',
      instructions: 'Instruções reais de pesquisa.', enabled: true
    })
  });
  const result = setup.discover();
  assert.deepEqual(result.agents.map((item) => item.id), ['geral']);
  const unavailable = result.unavailable.find((item) => item.id === 'pesquisa');
  assert.equal(unavailable.reason, 'sem_contrato_executavel');
  assert.equal(unavailable.hasInstructions, true);
  fs.rmSync(setup.root, { recursive: true, force: true });
});

test('agente desativado é identificado como indisponível', () => {
  const setup = fixture([
    general,
    { id: 'inativo', name: 'ORION Inativo', description: 'Desativado.', instructions: 'Instruções reais.', enabled: false }
  ]);
  const result = setup.discover();
  assert.deepEqual(result.agents.map((item) => item.id), ['geral']);
  assert.equal(result.unavailable.find((item) => item.id === 'inativo').reason, 'desativado');
  fs.rmSync(setup.root, { recursive: true, force: true });
});

test('definições inválidas e arquivos de documentação não viram agentes', () => {
  const setup = fixture([general], {
    'AGENTE-PROGRAMADOR/agente.json': '{invalido',
    'AGENTE-ADMINISTRADOR/README.md': '# Documentação administrativa\n\nTexto sem frontmatter.',
    'AGENTE-ADMINISTRADOR/manifest.json': JSON.stringify({ name: 'sem id', description: 'incompleto' })
  });
  const result = setup.discover();
  assert.deepEqual(result.agents.map((item) => item.id), ['geral']);
  assert.equal(result.unavailable.length, 0);
  assert.equal(result.invalid.length, 2);
  assert.ok(result.invalid.some((item) => item.reason === 'json_invalido'));
  assert.ok(result.invalid.some((item) => item.reason === 'definicao_incompleta'));
  fs.rmSync(setup.root, { recursive: true, force: true });
});

test('identificadores duplicados são reportados e o primeiro prevalece', () => {
  const setup = fixture([general], {
    'A/agente.json': JSON.stringify({ id: 'duplicado', name: 'Primeiro', description: 'Primeira definição.', instructions: 'Instruções reais.', enabled: true }),
    'B/agente.json': JSON.stringify({ id: 'duplicado', name: 'Segundo', description: 'Segunda definição.', instructions: 'Instruções reais.', enabled: true })
  });
  const result = setup.discover();
  assert.equal(result.duplicates.length, 1);
  assert.equal(result.duplicates[0].id, 'duplicado');
  assert.equal(result.unavailable.find((item) => item.id === 'duplicado').name, 'Primeiro');
  fs.rmSync(setup.root, { recursive: true, force: true });
});

test('agente sem instruções não é executável', () => {
  const setup = fixture([
    general,
    { id: 'sem-instrucoes', name: 'ORION Sem Instruções', description: 'Definição incompleta no registro.', instructions: '', enabled: true }
  ]);
  const result = setup.discover();
  assert.deepEqual(result.agents.map((item) => item.id), ['geral']);
  assert.equal(result.unavailable.find((item) => item.id === 'sem-instrucoes').reason, 'sem_instrucoes');
  fs.rmSync(setup.root, { recursive: true, force: true });
});

test('subagente respeita metadados e não recebe contrato de execução principal', () => {
  const setup = fixture([
    general,
    { id: 'analise-auxiliar', name: 'Auxiliar de análise', description: 'Subagente.', instructions: 'Instruções reais.', enabled: true }
  ], {
    'AGENTE-PESQUISADOR/subagente.md': '---\nid: analise-auxiliar\nname: Auxiliar de análise\ndescription: Subagente.\ninstructions: Instruções reais.\nsubagent: true\n---\n# Não é agente principal'
  });
  const result = setup.discover();
  assert.deepEqual(result.agents.map((item) => item.id), ['geral']);
  const sub = result.unavailable.find((item) => item.id === 'analise-auxiliar');
  assert.equal(sub.reason, 'subagente');
  assert.equal(sub.subagent, true);
  fs.rmSync(setup.root, { recursive: true, force: true });
});

test('a descoberta é somente leitura e não altera o registro', () => {
  const registered = [general];
  const setup = fixture(registered);
  const before = JSON.stringify(setup.registry.list());
  setup.discover();
  assert.equal(JSON.stringify(setup.registry.list()), before);
  assert.equal(fs.readdirSync(setup.agentsDir).length, 0);
  fs.rmSync(setup.root, { recursive: true, force: true });
});
