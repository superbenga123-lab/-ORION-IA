'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DecisionEngine } = require('../../../05-APLICACAO/services/decision-engine.cjs');
const { ProjectMemory } = require('../../../05-APLICACAO/services/project-memory.cjs');

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-decision-'));
  const memory = new ProjectMemory({ storeRoot: root, logger: () => {} });
  const engine = new DecisionEngine({ root, projectMemory: memory, logger: () => {} });
  return { root, memory, engine };
}

function cleanup(root) {
  fs.rmSync(root, { recursive: true, force: true });
}

test('DecisionEngine — registra decisão real no ProjectMemory sem alterar estrutura', () => {
  const { root, memory, engine } = setup();
  try {
    const result = engine.registerDecision('task-1', {
      id: 'dec-1',
      type: 'ARCHITECTURAL',
      description: 'Manter o ReasoningOrchestrator sequencial como fallback',
      alternatives: [
        { name: 'A', confidence: 0.8 },
        { name: 'B', confidence: 0.5 }
      ],
      justification: 'Evidência de runtime ativo e plano de reversão documentado',
      uncertainties: [{ type: 'partial_evidence', description: 'Ainda sem executor real' }]
    });

    assert.equal(result.success, true);
    assert.equal(result.persisted, true);
    assert.equal(result.storage, 'project-memory');

    const decisions = memory.getProject(root).decisions;
    assert.equal(decisions.length, 1);
    assert.equal(decisions[0].decision, 'Manter o ReasoningOrchestrator sequencial como fallback');
    assert.ok(decisions[0].references.some(r => r.startsWith('task-id:task-1')));
  } finally {
    cleanup(root);
  }
});

test('DecisionEngine — decisões anteriores são preservadas e duplicatas evitadas', () => {
  const { root, memory, engine } = setup();
  try {
    const data = {
      id: 'dec-2',
      description: 'Adotar adaptador de persistência',
      alternatives: [{ name: 'adapter' }],
      justification: 'Preserva o ProjectMemory existente',
      type: 'TECHNICAL'
    };
    assert.equal(engine.registerDecision('task-2', data).success, true);
    assert.equal(engine.registerDecision('task-2', data).duplicate, true);

    engine.registerDecision('task-2', {
      id: 'dec-3',
      description: 'Criar fila real de concorrência',
      alternatives: [{ name: 'queue' }],
      justification: 'Substitui recorte silencioso de tarefas',
      type: 'OPERATIONAL'
    });

    const decisions = memory.getProject(root).decisions;
    assert.equal(decisions.length, 2);
  } finally {
    cleanup(root);
  }
});

test('DecisionEngine — leitura, alternativas, incertezas e intervenção usam a persistência', () => {
  const { root, engine } = setup();
  try {
    engine.registerDecision('task-3', {
      id: 'dec-4',
      description: 'Escolher estratégia de integração multiagente',
      alternatives: [
        { name: 'coordenador', confidence: 0.9 },
        { name: 'substituicao', confidence: 0.4 }
      ],
      justification: 'Comparação documentada com ADR e plano de reversão',
      uncertainties: [{ type: 'hypothesis', description: 'Executor real ainda não homologado' }]
    });

    const compared = engine.compareAlternatives('task-3', 'dec-4');
    assert.equal(compared.success, true);
    assert.equal(compared.recommended.name, 'coordenador');

    const uncertainties = engine.identifyUncertainties('task-3', 'dec-4');
    assert.equal(uncertainties.length, 1);
    assert.equal(typeof uncertainties[0].mitigation, 'string');
    assert.equal(engine.shouldRequestIntervention('task-3', 'dec-4'), false);

    engine.registerDecision('task-3', {
      id: 'dec-5',
      description: 'Solicitar intervenção humana',
      alternatives: [{ name: 'manual' }],
      justification: 'Curta',
      conflictingSpecialistViews: true
    });
    assert.equal(engine.shouldRequestIntervention('task-3', 'dec-5'), true);
  } finally {
    cleanup(root);
  }
});

test('DecisionEngine — falha de persistência não é reportada como sucesso', () => {
  const { root } = setup();
  const failingMemory = {
    recordDecision() { throw new Error('disco indisponível'); },
    getProject() { return { decisions: [] }; }
  };
  const engine = new DecisionEngine({ root, projectMemory: failingMemory, logger: () => {} });

  const result = engine.registerDecision('task-4', {
    id: 'dec-6',
    description: 'Decisão com falha de gravação',
    alternatives: [{ name: 'local' }],
    justification: 'Registro local mantido para rastreabilidade'
  });

  assert.equal(result.success, false);
  assert.equal(result.persisted, false);
  assert.equal(result.localOnly, true);
  assert.match(result.error, /disco indisponível/);
  assert.equal(engine.compareAlternatives('task-4', 'dec-6').success, true);
});
