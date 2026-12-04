'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../src/renderer/p0-core.js');

test('escapeHtml e simpleMarkdown nao injetam HTML', () => {
  assert.equal(core.escapeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
  const rendered = core.simpleMarkdown('<img src=x onerror=1> **negrito**');
  assert.equal(rendered.includes('<img'), false);
  assert.equal(rendered.includes('&lt;img'), true);
  assert.equal(rendered.includes('<strong>negrito</strong>'), true);
});

test('simpleMarkdown preserva bloco de codigo sem executar conteudo', () => {
  const rendered = core.simpleMarkdown('```\nconst x = <seguro>;\n```');
  assert.equal(rendered.includes('<pre><code>const x = &lt;seguro&gt;;</code></pre>'), true);
});

test('createConversation e normalizeHistory descartam entradas invalidas', () => {
  const chat = core.createConversation('Teste');
  assert.equal(typeof chat.id, 'string');
  assert.equal(chat.title, 'Teste');
  assert.deepEqual(chat.messages, []);
  assert.ok(chat.createdAt && chat.updatedAt);
  assert.deepEqual(core.normalizeHistory(null), []);
  assert.deepEqual(core.normalizeHistory([null, { id: 'x' }, { id: 'y', messages: [] }]), [{ id: 'y', messages: [] }]);
});

test('mergeConversation substitui por id, ordena e limita a 100 conversas', () => {
  const older = { id: 'a', messages: [], updatedAt: '2026-01-01T00:00:00Z' };
  const newer = { id: 'b', messages: [], updatedAt: '2026-02-01T00:00:00Z' };
  const edited = { id: 'a', messages: [{ role: 'user', content: 'x' }], updatedAt: '2026-03-01T00:00:00Z' };
  const merged = core.mergeConversation([older, newer], edited);
  assert.deepEqual(merged.map((item) => item.id), ['a', 'b']);
  assert.equal(merged[0].messages.length, 1);
  const many = Array.from({ length: 120 }, (_unused, index) => ({ id: 'c' + index, messages: [], updatedAt: '2026-01-01T00:00:' + String(index).padStart(2, '0') + 'Z' }));
  assert.equal(core.mergeConversation(many, edited).length, 100);
  assert.deepEqual(core.mergeConversation([], null), []);
});

test('buildPayload normaliza papeis, limita rodada e tamanho', () => {
  const messages = Array.from({ length: 20 }, (_unused, index) => ({ role: index % 2 ? 'assistant' : 'other', content: 'x'.repeat(13000) }));
  const payload = core.buildPayload(messages);
  assert.equal(payload.length, 12);
  assert.ok(payload.every((item) => ['user', 'assistant'].includes(item.role)));
  assert.ok(payload.every((item) => item.content.length === 12000));
  assert.deepEqual(core.buildPayload(null), []);
});

test('normalizeStatus interpreta nuvem, local, inicializacao e erro', () => {
  const cloud = core.normalizeStatus({
    connected: false, mode: 'cloud', activeProvider: { id: 'nvidia', name: 'NVIDIA', modelId: 'meta/llama', ready: true },
    context: 4096, mcpCount: 3, mcpConnected: true, features: { chatStream: true }
  });
  assert.equal(cloud.connected, true);
  assert.equal(cloud.mode, 'cloud');
  assert.equal(cloud.provider, 'NVIDIA');
  assert.equal(cloud.cloudModelId, 'meta/llama');
  assert.equal(cloud.tools, 3);
  assert.equal(cloud.features.chatStream, true);

  const local = core.normalizeStatus({ connected: true, modelId: 'local.gguf', starting: false, scopes: ['a'], folderAccess: { count: 2 } });
  assert.equal(local.mode, 'local');
  assert.equal(local.scopes, 1);
  assert.equal(local.folderCount, 2);
  assert.equal(local.context, 8192);
  assert.equal(core.normalizeStatus({ startState: 'starting' }).starting, true);
});

test('canStream exige feature, conexao e streaming declarado no runtime', () => {
  assert.equal(core.canStream({ features: { chatStream: true }, connected: true, mode: 'local' }), true);
  assert.equal(core.canStream({ features: { chatStream: true }, connected: true, mode: 'cloud', activeProvider: { ready: true } }), false);
  assert.equal(core.canStream({
    features: { chatStream: true, nimStreaming: true }, connected: true,
    mode: 'cloud', activeProvider: { ready: true }
  }), true);
  assert.equal(core.canStream({ features: { chatStream: false }, connected: true, mode: 'local' }), false);
  assert.equal(core.canStream({ features: { chatStream: true }, connected: false, mode: 'local' }), false);
});

test('rotulos e resumo de ferramentas refletem o estado real', () => {
  const local = { connected: true, modelId: 'modelo.gguf', mcpCount: 2, mcpConnected: true };
  assert.equal(core.statusLabel(local), 'Servidor local conectado');
  assert.equal(core.modelLabel(local), 'modelo.gguf');
  assert.equal(core.statusLabel({ starting: true }), 'Iniciando servidor local');
  assert.equal(core.statusLabel({ error: 'falha' }), 'Servidor indisponível');
  assert.equal(core.statusLabel({ mode: 'cloud', activeProvider: { name: 'NVIDIA', ready: true } }), 'Nuvem ativa · NVIDIA');
  assert.equal(core.modelLabel({ mode: 'cloud', activeProvider: { modelId: 'meta/x' } }), 'meta/x');
  assert.equal(core.toolSummary([{ ok: true }, { ok: false }]), 'Ferramentas: 1/2 concluídas');
  assert.equal(core.toolSummary([]), '');
});
