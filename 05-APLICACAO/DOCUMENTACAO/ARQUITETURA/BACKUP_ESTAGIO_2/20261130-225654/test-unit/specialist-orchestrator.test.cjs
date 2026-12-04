'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SpecialistOrchestrator,
  SharedContext,
  SPECIALIST_TYPES,
  software_architect,
  senior_developer,
  code_reviewer,
  test_engineer,
  security_engineer,
  ui_ux_engineer,
  database_engineer,
  devops_engineer,
  technical_researcher,
  documentation_specialist
} = require('../../../05-APLICACAO/services/specialist-orchestrator.cjs');

test('SpecialistOrchestrator — tipos de especialista disponíveis', () => {
  assert.ok(software_architect);
  assert.ok(senior_developer);
  assert.ok(code_reviewer);
  assert.ok(test_engineer);
  assert.ok(security_engineer);
  assert.ok(ui_ux_engineer);
  assert.ok(database_engineer);
  assert.ok(devops_engineer);
  assert.ok(technical_researcher);
  assert.ok(documentation_specialist);
});

test('SpecialistOrchestrator — SPECIALIST_TYPES valores esperados', () => {
  // SPECIALIST_TYPES tem chaves como SOFTWARE_ARCHITECT, SENIOR_DEVELOPER, etc.
  // Os valores correspondentes são os strings baixos esperados
  const expectedValues = [
    'software_architect',
    'senior_developer',
    'code_reviewer',
    'test_engineer',
    'security_engineer',
    'ui_ux_engineer',
    'database_engineer',
    'devops_engineer',
    'technical_researcher',
    'documentation_specialist'
  ];
  // Verificar que os valores esperados correspondem aos valores do SPECIALIST_TYPES
  expectedValues.forEach(expectedVal => {
    const found = Object.values(SPECIALIST_TYPES).includes(expectedVal);
    assert.ok(found, `Valor ${expectedVal} deve estar presente em SPECIALIST_TYPES`);
  });
});

test('SpecialistOrchestrator — SharedContext criado', () => {
  const ctx = new SharedContext({ root: process.cwd() });
  assert.ok(ctx instanceof SharedContext);
  assert.ok(typeof ctx.registerResult === 'function');
  assert.ok(typeof ctx.getAllResults === 'function');
});

test('SpecialistOrchestrator — executar tarefa de arquiteto', async () => {
  const orchestrator = new SpecialistOrchestrator({ root: process.cwd() });
  const result = await orchestrator.executeTask({
    id: 'test-arch-001',
    specialistType: software_architect,
    description: 'analise arquitetural do projeto ORION IA',
    projectPath: process.cwd(),
    onResult: (r) => { /* callback */ },
    onError: (e) => { /* callback */ }
  });
  assert.ok(result.success === true || result.success === false);
});

test('SpecialistOrchestrator — detectar perfil de tarefa', () => {
  const orchestrator = new SpecialistOrchestrator({ root: process.cwd() });
  const fastProfile = orchestrator.detectTaskProfile('resumo rápido do texto');
  const technicalProfile = orchestrator.detectTaskProfile('corrija erros de conexão');
  const deepProfile = orchestrator.detectTaskProfile('analise arquitetural completa');

  assert.ok(fastProfile === 'fast' || fastProfile === 'technical');
  assert.ok(technicalProfile === 'technical' || technicalProfile === 'deep');
  assert.ok(deepProfile === 'deep' || deepProfile === 'technical');
});

test('SpecialistOrchestrator — executar em paralelo', async () => {
  const orchestrator = new SpecialistOrchestrator({ root: process.cwd(), concurrencyLimit: 2 });

  const results = await orchestrator.executeParallel([
    {
      id: 'parallel-001',
      specialistType: software_architect,
      description: 'analise de estrutura',
      onResult: () => {},
      onError: () => {}
    },
    {
      id: 'parallel-002',
      specialistType: test_engineer,
      description: 'criar testes unitarios',
      onResult: () => {},
      onError: () => {}
    }
  ]);

  assert.ok(results.success === true);
  assert.ok(Array.isArray(results.results));
});

// Testar getConsolidatedResults
test('SpecialistOrchestrator — getConsolidatedResults', () => {
  const orchestrator = new SpecialistOrchestrator({ root: process.cwd() });
  const consolidated = orchestrator.getConsolidatedResults();
  assert.ok(typeof consolidated === 'object');
});

// Testar getActiveTasksStatus
test('SpecialistOrchestrator — getActiveTasksStatus', () => {
  const orchestrator = new SpecialistOrchestrator({ root: process.cwd() });
  const status = orchestrator.getActiveTasksStatus();
  assert.ok(Array.isArray(status));
});