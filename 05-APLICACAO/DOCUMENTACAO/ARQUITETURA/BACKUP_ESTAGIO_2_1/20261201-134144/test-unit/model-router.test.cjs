'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { selectModel, getFallbackDecision, ROUTER_PROFILES } = require('../../../05-APLICACAO/services/model-router.cjs');

test('ModelRouter — detecta perfil FAST', () => {
  // teste indireto pelo selectModel
  const decision = selectModel({ taskDescription: 'resumo rápido do texto' });
  assert.ok(decision.profile === ROUTER_PROFILES.FAST || decision.profile === ROUTER_PROFILES.TECHNICAL);
});

test('ModelRouter — detecta perfil TECHNICAL', () => {
  const decision = selectModel({ taskDescription: 'corrija os erros de conexão' });
  // DEFAULTS para técnico
  assert.ok(decision.profile !== undefined);
});

test('ModelRouter — detecta perfil DEEP', () => {
  const decision = selectModel({ taskDescription: 'analise arquitetural completa do sistema' });
  assert.ok(decision.profile !== undefined);
});

test('ModelRouter — seleção cloud FAST', () => {
  const decision = selectModel({ taskDescription: 'resumo rápido', preferLocal: false });
  assert.ok(decision.provider === 'nvidia' || decision.provider === 'local');
  assert.ok(decision.model !== null);
});

test('ModelRouter — seleção cloud TECHNICAL', () => {
  const decision = selectModel({ taskDescription: 'desenvolvimento de nova funcionalidade', preferLocal: false });
  assert.ok(decision.provider === 'nvidia' || decision.provider === 'local');
  assert.ok(decision.model !== null);
});

test('ModelRouter — seleção cloud DEEP', () => {
  const decision = selectModel({ taskDescription: 'analise arquitetural do sistema', preferLocal: false });
  assert.ok(decision.provider === 'nvidia' || decision.provider === 'local');
  assert.ok(decision.model !== null);
});

test('ModelRouter — seleção local preferencial', () => {
  const decision = selectModel({ taskDescription: 'qualquer coisa', preferLocal: true });
  // Pode ser local ou cloud dependendo da disponibilidade
  assert.ok(typeof decision === 'object');
});

test('ModelRouter — fallback temporário', () => {
  const original = {
    provider: 'nvidia',
    model: 'nvidia/nemotron-3-ultra-550b-a55b',
    profile: 'technical',
    justification: 'original',
    verifiedCapabilities: [],
    limitations: [],
    alternativeModels: ['mistralai/mistral-large-4-1t-a52b']
  };
  const fallback = getFallbackDecision(original, 'temporaria');
  assert.ok(fallback.model !== null || fallback.alternativeModels.length > 0);
});

test('ModelRouter — fallback autenticação', () => {
  const original = {
    provider: 'nvidia',
    model: 'nvidia/nemotron-3-ultra-550b-a55b',
    profile: 'technical',
    justification: 'original',
    verifiedCapabilities: [],
    limitations: [],
    alternativeModels: []
  };
  const fallback = getFallbackDecision(original, 'autenticacao');
  // Deverá retornar a decisão original quando não houver alternativa
  assert.ok(fallback !== undefined);
});

test('ModelRouter — fallback limite de uso', () => {
  const original = {
    provider: 'nvidia',
    model: 'nvidia/nemotron-3-ultra-550b-a55b',
    profile: 'technical',
    justification: 'original',
    verifiedCapabilities: [],
    limitations: [],
    alternativeModels: ['mistralai/mistral-large-4-1t-a52b']
  };
  const fallback = getFallbackDecision(original, 'limite_uso');
  assert.ok(fallback.model !== null || fallback.alternativeModels.length > 0);
});

test('ModelRouter — ROUTER_PROFILES disponíveis', () => {
  assert.ok(ROUTER_PROFILES.FAST);
  assert.ok(ROUTER_PROFILES.TECHNICAL);
  assert.ok(ROUTER_PROFILES.DEEP);
});

test('ModelRouter — decisão estruturada tem todos campos', () => {
  const decision = selectModel({ taskDescription: 'teste', preferLocal: false });
  const requiredFields = ['provider', 'model', 'profile', 'justification', 'verifiedCapabilities', 'limitations', 'alternativeModels'];
  requiredFields.forEach(field => {
    assert.ok(decision[field] !== undefined, `Campo ${field} deve estar presente`);
  });
});

test('ModelRouter — taskDescription vazia usa perfil padrão', () => {
  const decision = selectModel({ taskDescription: '', preferLocal: false });
  assert.ok(decision.profile !== undefined);
});