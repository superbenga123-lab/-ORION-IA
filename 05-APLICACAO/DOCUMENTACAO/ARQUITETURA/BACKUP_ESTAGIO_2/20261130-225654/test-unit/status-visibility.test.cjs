'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP_DIR = path.resolve(__dirname, '..', '..');
const html = fs.readFileSync(path.join(APP_DIR, 'index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(APP_DIR, 'renderer.js'), 'utf8');
const main = fs.readFileSync(path.join(APP_DIR, 'main.js'), 'utf8');

test('HTML declara os detalhes de broker e autorizacao de pastas', () => {
  for (const id of ['statusText', 'mcpDetail', 'brokerDetail', 'folderAuthDetail', 'folderScope']) {
    assert.equal(html.includes(`id="${id}"`), true, id);
  }
});

test('getServerStatus ja fornece brokerState, mcpCount, folderAccess e ultima execucao', () => {
  for (const needle of [
    'mcpCount: tools.length',
    'brokerState: broker.state',
    'brokerError: broker.error',
    'lastFileExecution: broker.lastExecution || null',
    'folderAccess: folderAccessManager.getStatus()'
  ]) {
    assert.equal(main.includes(needle), true, needle);
  }
});

test('renderer torna visiveis estado do broker e autorizacao necessaria', () => {
  for (const needle of [
    "$('brokerDetail')", "$('folderAuthDetail')",
    'Broker: ${brokerState}',
    'ferramentas MCP',
    'Pastas: nenhuma autorizada',
    'autorize e ative um diretório em Pastas',
    '· ferramentas MCP indisponíveis'
  ]) {
    assert.equal(renderer.includes(needle), true, needle);
  }
});

test('nenhum canal IPC novo foi introduzido para o status', () => {
  assert.equal(main.includes("ipcMain.handle('orion:get-status'"), true);
  assert.equal(main.includes("ipcMain.handle('orion:broker-status'"), false);
  assert.equal(renderer.includes("invoke('orion:broker-status'"), false);
});
