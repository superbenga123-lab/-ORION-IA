'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { AdaptivePlanningEngine } = require('../../../05-APLICACAO/services/adaptive-planning-engine.cjs');

function engine() {
  return new AdaptivePlanningEngine({ root: process.cwd(), logger: () => {} });
}

test('AdaptivePlanningEngine — compareStrategies sempre retorna array pontuado', () => {
  const ape = engine();
  const samples = [
    'ler arquivo simples',
    'auditar arquitetura com múltiplas dependências',
    'pesquisar e investigar alternativas complexas',
    ''
  ];

  for (const description of samples) {
    const strategies = ape.compareStrategies(description);
    assert.equal(Array.isArray(strategies), true);
    assert.ok(strategies.length > 0);
    for (const strategy of strategies) {
      assert.equal(typeof strategy.id, 'string');
      assert.equal(typeof strategy.name, 'string');
      assert.equal(Number.isFinite(strategy.score), true);
      assert.equal(strategy.preservesObjectives, true);
    }
  }
});

test('AdaptivePlanningEngine — cinco tipos de estratégia são reconhecidos', () => {
  const ape = engine();
  const strategies = ape._generateStrategies(
    'auditar arquitetura complexa e pesquisar dependências',
    [],
    {}
  );
  const types = strategies.map(s => s.type);
  for (const expected of ['direct', 'parallel', 'phased', 'research-first', 'risk-mitigation']) {
    assert.ok(types.includes(expected), `tipo ausente: ${expected}`);
  }
});

test('AdaptivePlanningEngine — restrições são preservadas e respeitadas', () => {
  const ape = engine();
  const strategies = ape.compareStrategies('tarefa simples', [], {
    allowParallel: false,
    fastOnly: true,
    maxDuration: 30,
    maxResources: true
  });

  assert.equal(Array.isArray(strategies), true);
  for (const strategy of strategies) {
    assert.notEqual(strategy.type, 'parallel');
    assert.equal(strategy.constraintsViolated, 0);
    assert.equal(strategy.preservesObjectives, true);
  }
});

test('AdaptivePlanningEngine — replan mantém contrato de saída e motivo', () => {
  const ape = engine();
  const result = ape.replan('migrar banco de dados', 'mudança de requisito', [
    { id: 'step-1', status: 'done' }
  ], { allowParallel: false });

  assert.equal(result.success, true);
  assert.equal(result.reason, 'mudança de requisito');
  assert.equal(Array.isArray(result.strategies), true);
  assert.ok(result.strategies.length > 0);
  assert.ok(result.replannedAt);
});

test('AdaptivePlanningEngine — fallback não retorna objeto único', () => {
  const ape = engine();
  const fallback = ape._getDefaultStrategy();
  assert.equal(Array.isArray(fallback), true);
  assert.equal(fallback[0].score, 0.5);
  assert.equal(fallback[0].type, 'direct');
});
