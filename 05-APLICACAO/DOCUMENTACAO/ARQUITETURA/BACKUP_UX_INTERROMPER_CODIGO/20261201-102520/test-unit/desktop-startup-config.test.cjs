'use strict';

// Garante que a configuracao de inicializacao desktop nao reproduza a falha
// recorrente "Ferramentas indisponiveis: nenhum diretorio de trabalho ativo".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP_DIR = path.resolve(__dirname, '..', '..');
const main = fs.readFileSync(path.join(APP_DIR, 'main.js'), 'utf8');
const composition = fs.readFileSync(
  path.resolve(APP_DIR, '..', '05-APLICACAO', 'services', 'nucleo', 'composition.cjs'), 'utf8'
);
const brokerSource = fs.readFileSync(
  path.resolve(APP_DIR, '..', '05-APLICACAO', 'services', 'tool-broker.cjs'), 'utf8'
);

test('ToolBroker recebe a raiz do projeto como escopo inicial', () => {
  assert.match(main, /createCompositionRoot\(/);
  const start = composition.indexOf('new ToolBroker({');
  assert.ok(start >= 0, 'ToolBroker nao instanciado no Composition Root');
  const block = composition.slice(start, composition.indexOf('});', start));
  assert.match(composition, /const ROOT = paths\.PROJECT_ROOT;/);
  assert.match(block, /fallbackRoots:\s*\[ROOT\]/);
  assert.doesNotMatch(block, /fallbackRoots:\s*\[\]/);
});

test('_discoverRoots preserva o escopo inicial quando nao ha workspace ativo', () => {
  assert.match(brokerSource, /normaliseRoots\(active, active\.length \? \[\] : this\.fallbackRoots\)/);
});

test('escrita sensível dispara a aprovação real da shell PRO', () => {
  const start = composition.indexOf('new WriteService({');
  assert.ok(start >= 0, 'WriteService nao instanciado no Composition Root');
  const block = composition.slice(start, composition.indexOf('});', start));
  assert.match(block, /approveSensitiveFile:/);
  assert.match(block, /requestToolApproval\('filesystem_' \+ input\.operation/);
  assert.match(main, /ipcMain\.handle\('orion:tool-decision'/);
  assert.match(main, /webContents\.send\('orion:tool-approval'/);
});

test('servidor local permanece restrito ao loopback 127.0.0.1', () => {
  const client = fs.readFileSync(
    path.resolve(APP_DIR, '..', '06-SERVIDOR-LOCAL', 'http-client.cjs'), 'utf8'
  );
  assert.match(client, /127\.0\.0\.1/);
  assert.doesNotMatch(client, /https?:\/\/(?!127\.0\.0\.1)/);
  assert.match(main, /baseUrl:\s*`http:\/\/127\.0\.0\.1:\$\{PORT\}`/);
  assert.match(main, /const PORT\s*=\s*8081/);
});
