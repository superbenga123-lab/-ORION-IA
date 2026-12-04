'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const appDir = path.resolve(__dirname, '..', '..');

test('scripts classic da UI não redeclaram identificadores top-level', () => {
  const html = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script[^>]*\bsrc="([^"]+\.js)"/g)]
    .map(match => match[1])
    .filter(file => file.startsWith('src/renderer/'));
  assert.ok(scripts.length >= 6, 'scripts aditivos da UI não encontrados no index.html');

  const owners = new Map();
  const conflicts = [];
  for (const script of scripts) {
    const source = fs.readFileSync(path.join(appDir, script), 'utf8');
    for (const match of source.matchAll(/^(?:const|let|class)\s+([A-Za-z_$][\w$]*)/gm)) {
      const name = match[1];
      if (owners.has(name) && owners.get(name) !== script) conflicts.push({ name, first: owners.get(name), second: script });
      else owners.set(name, script);
    }
  }
  assert.deepEqual(conflicts, [], 'redeclaração global quebraria os scripts seguintes');
});

test('cada módulo aditivo continua expondo seu contrato público', () => {
  for (const [file, globalName] of [
    ['session-panel.js', 'ORION_SESSION_PANEL'],
    ['agent-panel.js', 'ORION_AGENT_PANEL'],
    ['diff-view.js', 'ORION_DIFF_VIEW'],
    ['mcp-panel.js', 'ORION_MCP_PANEL'],
    ['models-panel.js', 'ORION_MODELS_PANEL']
  ]) {
    const source = fs.readFileSync(path.join(appDir, 'src', 'renderer', file), 'utf8');
    assert.match(source, new RegExp('window\\.' + globalName + '\\s*=\\s*[A-Za-z_$][\\w$]*'), file);
    assert.match(source, /module\.exports\s*=\s*[A-Za-z_$][\w$]*/, file);
  }
});
