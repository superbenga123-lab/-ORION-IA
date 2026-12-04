'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ToolIntelligence } = require('../../../05-APLICACAO/services/tool-intelligence.cjs');

const IDS = ['node', 'python', 'git', 'cargo', 'rustc', 'clang', 'cmake', 'ninja'];

function fixture(options = {}) {
  const executed = [];
  const toolManager = {
    listTools: () => IDS.map(id => ({
      id,
      label: id.toUpperCase(),
      enabled: true,
      actions: []
    })),
    verifyRegisteredExecutable: async () => __filename
  };
  const intelligence = new ToolIntelligence({
    toolManager,
    executor: options.executor || null
  });
  return { intelligence, executed };
}

test('selectForGoal publica identificadores reais, nunca null ou undefined', async () => {
  const { intelligence } = fixture();
  await intelligence.initialize();
  const selection = await intelligence.selectForGoal('executar testes', {});

  assert.ok(selection.selected.length > 0);
  assert.ok(selection.selected.every(id => typeof id === 'string' && id.length > 0));
  assert.ok(selection.selected.every(id => IDS.includes(id)));
  assert.ok(selection.alternatives.every(id => typeof id === 'string' && id.length > 0));
  assert.equal(selection.tools.length, selection.selected.length);
  for (let i = 0; i < selection.tools.length; i += 1) {
    assert.equal(selection.tools[i].tool.id, selection.selected[i]);
  }
});

test('selectToolChain devolve passos com toolId e ordem, sem referencias quebradas', async () => {
  const { intelligence } = fixture();
  await intelligence.initialize();
  const selection = await intelligence.selector.selectToolChain('compilar projeto', {});

  assert.ok(selection.chain.length > 0);
  for (const [index, step] of selection.chain.entries()) {
    assert.equal(step.order, index + 1);
    assert.equal(typeof step.toolId, 'string');
    assert.ok(selection.selected.includes(step.toolId));
    assert.equal(step.id, step.toolId);
  }
});

test('executeGoal executa exatamente a ferramenta selecionada', async t => {
  const executed = [];
  const { intelligence } = fixture({
    executor: async (toolId, input) => {
      executed.push({ toolId, input });
      return { success: true, output: `ok:${toolId}` };
    }
  });
  await intelligence.initialize();
  const result = await intelligence.executeGoal('executar testes', { alvo: 'fixture' }, {});

  assert.equal(result.completed, true);
  assert.ok(executed.length > 0);
  const selection = await intelligence.selectForGoal('executar testes', {});
  assert.deepEqual(executed.map(item => item.toolId), selection.selected);
  assert.equal(result.results.every(item => selection.selected.includes(item.tool)), true);
  assert.equal(result.finalOutput, `ok:${selection.selected.at(-1)}`);
});

test('sem executor, executeGoal falha explicitamente e nao inventa sucesso', async () => {
  const { intelligence } = fixture();
  await intelligence.initialize();
  const result = await intelligence.executeGoal('executar testes', {}, {});

  assert.equal(result.completed, false);
  assert.equal(result.results[0].success, false);
  assert.match(result.results[0].output.error, /Executor nao configurado/);
});

test('catalogo sem ferramentas nao produz cadeia ficticia', async () => {
  const { intelligence } = fixture();
  await intelligence.initialize();
  intelligence.catalog.listEnabled = () => [];
  const result = await intelligence.executeGoal('executar testes', {}, {});

  assert.equal(result.completed, false);
  assert.deepEqual(result.results, []);
  assert.match(result.error, /Nenhuma ferramenta selecionada/);
});
