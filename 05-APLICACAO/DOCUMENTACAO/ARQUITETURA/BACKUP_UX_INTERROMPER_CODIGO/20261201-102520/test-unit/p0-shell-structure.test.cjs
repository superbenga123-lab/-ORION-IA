'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP_DIR = path.resolve(__dirname, '..', '..');
const html = fs.readFileSync(path.join(APP_DIR, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(APP_DIR, 'p0.css'), 'utf8');
const shell = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'p0-shell.js'), 'utf8');
const coreSource = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'p0-core.js'), 'utf8');

test('shell P0 carrega a partir da URL autorizada com CSP e scripts na ordem correta', () => {
  assert.equal(html.includes('<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; img-src \'self\' data:; style-src \'self\'; script-src \'self\'; connect-src \'none\';">'), true);
  assert.equal(html.includes('<link rel="stylesheet" href="p0.css">'), true);
  const core = html.indexOf('src="src/renderer/p0-core.js"');
  const renderer = html.indexOf('src="renderer.js"');
  const shellIndex = html.indexOf('src="src/renderer/p0-shell.js"');
  assert.ok(core >= 0 && renderer > core && shellIndex > renderer);
  const legacy = fs.readFileSync(path.join(APP_DIR, 'renderer.js'), 'utf8');
  assert.equal(legacy.includes('if (globalThis.__ORION_P0_ACTIVE__ === true) return;'), true);
});

test('shell P0 declara a area de conversa, o compositor e os indicadores reais', () => {
  for (const needle of [
    'id="p0Shell"', 'id="p0NewChat"', 'id="p0History"', 'id="p0TopTitle"',
    'id="p0StatusDot"', 'id="p0StatusText"', 'id="p0TargetLabel"', 'id="p0TargetDetail"',
    'id="p0ModelChip"', 'id="p0ContextChip"', 'id="p0ToolsChip"', 'id="p0Version"',
    'id="p0Welcome"', 'id="p0Messages"', 'id="p0Scroll"', 'id="p0Input"', 'id="p0Send"',
    'id="p0Cancel"', 'id="p0ModelSelect"', 'id="p0AgentSelect"', 'id="p0EffortSelect"',
    'id="p0Typing"', 'id="p0ActivityText"', 'id="p0ToolList"', 'id="p0Toast"',
    'id="p0ApprovalModal"', 'id="p0ApprovalAllow"', 'id="p0ApprovalDeny"'
  ]) {
    assert.equal(html.includes(needle), true, needle);
  }
});

test('navegacao para etapas posteriores nao finge funcionalidade operacional', () => {
  for (const label of ['Projetos', 'Modelos', 'MCP', 'Configurações']) {
    assert.equal(new RegExp('<button type="button" disabled[^>]*>.*?<span>' + label + '</span></button>').test(html), true, label);
  }
  assert.equal(html.includes('title="Seleção de modelos disponível no compositor; painel reservado para OT posterior"'), true);
});

test('tema P0 e original, deep dark e responsivo', () => {
  assert.equal(css.includes('--p0-bg: #0a0c11'), true);
  assert.equal(css.includes('--p0-sidebar: #0e1118'), true);
  assert.equal(css.includes('--p0-accent: #7aa2ff'), true);
  assert.equal(css.includes('@media (max-width: 1180px)'), true);
  assert.equal(css.includes('@media (max-width: 860px)'), true);
  assert.equal(/bionic/i.test(css), false);
});

test('renderizador P0 nao acessa filesystem, rede ou modulos do Node', () => {
  for (const source of [shell, coreSource]) {
    assert.equal(/\brequire\s*\(/.test(source), false);
    assert.equal(/\bipcRenderer\b/.test(source), false);
    assert.equal(/\bfetch\s*\(/.test(source), false);
    assert.equal(/\blocalStorage\b/.test(source), false);
    assert.equal(/\bprocess\./.test(source), false);
  }
  assert.equal(shell.includes('window.orion.'), true);
  assert.equal(shell.includes("globalThis.OrionP0Core"), true);
});

test('scripts P0 nao redeclaram identificadores de topo', () => {
  for (const source of [shell, coreSource]) {
    assert.equal(/^(?:const|let|var|function|class)\s+[A-Za-z_$]/m.test(source), false);
  }
});
