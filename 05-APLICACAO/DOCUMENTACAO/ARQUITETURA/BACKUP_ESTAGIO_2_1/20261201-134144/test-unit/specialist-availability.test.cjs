'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {
  SpecialistOrchestrator,
  SPECIALIST_TYPES,
  SPECIALIST_MODULE_FILES,
  SPECIALIST_FACTORY_GETTERS
} = require('../../../05-APLICACAO/services/specialist-orchestrator.cjs');

const TYPES = Object.values(SPECIALIST_TYPES);

test('dez especialistas declarados possuem modulo, getter e disponibilidade explicita', () => {
  assert.equal(TYPES.length, 10);
  const orchestrator = new SpecialistOrchestrator({ root: process.cwd() });
  const availability = orchestrator.getSpecialistAvailability();

  assert.equal(availability.length, 10);
  for (const type of TYPES) {
    assert.ok(SPECIALIST_MODULE_FILES[type], `modulo mapeado: ${type}`);
    assert.ok(SPECIALIST_FACTORY_GETTERS[type], `getter mapeado: ${type}`);
    assert.equal(typeof orchestrator[SPECIALIST_FACTORY_GETTERS[type]], 'function');
    const entry = availability.find(item => item.type === type);
    assert.ok(entry, `disponibilidade de ${type}`);
    assert.equal(entry.modulePath, orchestrator.specialistModulePath(type));
    assert.equal(entry.available, fs.existsSync(entry.modulePath));
    assert.equal(entry.source, entry.available ? 'modulo-local' : 'ausente');
    if (!entry.available) assert.match(entry.reason, /inexistente/);
  }
});

test('os dez modulos de especialista estao ausentes nesta linha 0.2.7', () => {
  const orchestrator = new SpecialistOrchestrator({ root: process.cwd() });
  const availability = orchestrator.getSpecialistAvailability();
  assert.deepEqual(availability.map(item => item.available), Array(10).fill(false));
});

test('execucao sem modulo falha com codigo explicito, sem especialista ficticio', async () => {
  const orchestrator = new SpecialistOrchestrator({ root: process.cwd() });
  let callbackError = null;
  const result = await orchestrator.executeTask({
    id: 'availability-1',
    specialistType: SPECIALIST_TYPES.SOFTWARE_ARCHITECT,
    description: 'analise arquitetural',
    onError: error => { callbackError = error; }
  });

  assert.equal(result.success, false);
  assert.equal(result.code, 'SPECIALIST_UNAVAILABLE');
  assert.equal(result.available, false);
  assert.match(result.error, /software_architect indisponivel/);
  assert.ok(callbackError);
  assert.equal(orchestrator.getActiveTasksStatus().length, 0);
  assert.deepEqual(orchestrator.getConsolidatedResults(), {});
});

test('factory injetada e resolvida pelo mapa executa tarefa real', async () => {
  let constructed = 0;
  const orchestrator = new SpecialistOrchestrator({
    root: process.cwd(),
    specialistFactories: {
      [SPECIALIST_TYPES.TEST_ENGINEER]: options => {
        constructed += 1;
        assert.equal(options.root, process.cwd());
        return {};
      }
    }
  });
  let received = null;
  const result = await orchestrator.executeTask({
    id: 'availability-2',
    specialistType: SPECIALIST_TYPES.TEST_ENGINEER,
    description: 'desenhar testes unitarios',
    onResult: value => { received = value; }
  });

  assert.equal(result.success, true);
  assert.equal(constructed, 1);
  assert.equal(received.specialistType, SPECIALIST_TYPES.TEST_ENGINEER);
  assert.equal(received.status, 'test_designed');
  assert.equal(
    orchestrator.getSpecialistAvailability().find(item => item.type === SPECIALIST_TYPES.TEST_ENGINEER).source,
    'factory-injetada'
  );
});

test('tipo desconhecido e rejeitado antes de registrar tarefa', async () => {
  const orchestrator = new SpecialistOrchestrator({ root: process.cwd() });
  let callbackError = null;
  const result = await orchestrator.executeTask({
    id: 'availability-3',
    specialistType: 'ficticio',
    description: 'tarefa invalida',
    onError: error => { callbackError = error; }
  });

  assert.equal(result.success, false);
  assert.match(result.error, /desconhecido/);
  assert.ok(callbackError);
  assert.equal(orchestrator.getActiveTasksStatus().length, 0);
});
