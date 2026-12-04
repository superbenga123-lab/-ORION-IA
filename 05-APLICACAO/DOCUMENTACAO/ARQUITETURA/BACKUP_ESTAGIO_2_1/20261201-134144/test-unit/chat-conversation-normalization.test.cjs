'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const SERVICE = path.resolve(__dirname, '..', '..', '..', '05-APLICACAO', 'services', 'chat-service.cjs');
const { normalizeConversation } = require(SERVICE);

test('agrupa mensagens consecutivas do mesmo papel', () => {
  const result = normalizeConversation([
    { role: 'user', content: 'Quem é você?' },
    { role: 'user', content: 'Responda apenas PONG.' }
  ]);
  assert.deepEqual(result, [{ role: 'user', content: 'Quem é você?\n\nResponda apenas PONG.' }]);
});

test('remove assistência pendente no fim da conversa', () => {
  const result = normalizeConversation([
    { role: 'user', content: 'pergunta' },
    { role: 'assistant', content: '' },
    { role: 'user', content: 'outra' },
    { role: 'assistant', content: 'rascunho' }
  ]);
  assert.deepEqual(result, [
    { role: 'user', content: 'pergunta\n\noutra' }
  ]);
});

test('descarta mensagens vazias e preserva alternância válida', () => {
  const result = normalizeConversation([
    { role: 'user', content: '   ' },
    { role: 'user', content: 'A' },
    { role: 'assistant', content: 'B' },
    { role: 'user', content: 'C' }
  ]);
  assert.deepEqual(result, [
    { role: 'user', content: 'A' },
    { role: 'assistant', content: 'B' },
    { role: 'user', content: 'C' }
  ]);
});

test('renderer aplica a mesma normalização antes de chamar o bridge', () => {
  const shell = fs.readFileSync(
    path.resolve(__dirname, '..', '..', 'src', 'renderer', 'pro-shell.js'), 'utf8'
  );
  const start = shell.indexOf('function payloadFromChat(chat)');
  assert.ok(start >= 0);
  const block = shell.slice(start, shell.indexOf('function canStream()', start));
  assert.match(block, /previous\.role === role/);
  assert.match(block, /normalized\[normalized\.length - 1\]\.role === 'assistant'/);
  assert.match(block, /slice\(-12\)/);
});
