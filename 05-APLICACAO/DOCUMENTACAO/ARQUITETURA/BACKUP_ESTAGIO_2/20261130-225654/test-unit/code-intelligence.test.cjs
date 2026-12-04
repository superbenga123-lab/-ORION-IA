'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { CodeIntelligence } = require('../../../05-APLICACAO/services/code-intelligence.cjs');

function mkProject(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  }
  return dir;
}

test('CodeIntelligence indexa projeto JS e encontra simbolos', () => {
  const dir = mkProject({
    'index.js': "const x = require('./util');\nfunction foo() {}\nclass Bar {}\nmodule.exports = { foo };\n",
    'util.js': "function helper() {}\nmodule.exports = { helper };\n"
  });
  const ci = new CodeIntelligence();
  const idx = ci.indexProject(dir);
  assert.equal(idx.fileCount, 2);
  assert.ok(idx.languages.includes('javascript'));
  const names = idx.symbols.map(s => s.name);
  assert.ok(names.includes('foo'));
  assert.ok(names.includes('Bar'));
  assert.ok(names.includes('helper'));
  const def = ci.findDefinition(dir, 'foo');
  assert.ok(def && def.file === 'index.js');
  const refs = ci.findReferences(dir, 'foo');
  assert.ok(Array.isArray(refs));
});

test('CodeIntelligence detecta dependencias e impacto', () => {
  const dir = mkProject({
    'a.js': "const b = require('./b');\n",
    'b.js': "module.exports = {};\n"
  });
  const ci = new CodeIntelligence();
  ci.indexProject(dir);
  assert.deepEqual(ci.getDependencies(dir, 'a.js'), ['b.js']);
  const impact = ci.analyzeImpact(dir, 'b.js');
  assert.deepEqual(impact.dependents, ['a.js']);
});

test('CodeIntelligence ignora arquivos secretos', () => {
  const dir = mkProject({
    'index.js': "function x(){}\n",
    '.env': "SECRET=123\n",
    'key.pem': "-----BEGIN-----\n"
  });
  const ci = new CodeIntelligence();
  const idx = ci.indexProject(dir);
  assert.equal(idx.fileCount, 1);
});

test('CodeIntelligence detecta circular', () => {
  const dir = mkProject({
    'a.js': "const b = require('./b');\n",
    'b.js': "const a = require('./a');\n"
  });
  const ci = new CodeIntelligence();
  const idx = ci.indexProject(dir);
  assert.ok(idx.circularDependencies.length > 0);
});

test('CodeIntelligence Python/Rust/C++', () => {
  const dir = mkProject({
    'main.py': "class Foo:\n    pass\ndef bar():\n    pass\n",
    'lib.rs': "pub struct S;\npub fn run() {}\n",
    'main.cpp': "class C {};\nint main() { return 0; }\n"
  });
  const ci = new CodeIntelligence();
  const idx = ci.indexProject(dir);
  const names = idx.symbols.map(s => s.name);
  assert.ok(names.includes('Foo'));
  assert.ok(names.includes('bar'));
  assert.ok(names.includes('S'));
  assert.ok(names.includes('run'));
  assert.ok(names.includes('C'));
});

test('CodeIntelligence getStructure', () => {
  const dir = mkProject({ 'index.js': "function x(){}\n" });
  const ci = new CodeIntelligence();
  ci.indexProject(dir);
  const s = ci.getStructure(dir);
  assert.equal(s.fileCount, 1);
  assert.equal(s.symbolCount, 1);
});

test('CodeIntelligence atualiza somente arquivos novos/modificados e remove arquivos excluidos ou ignorados', () => {
  const dir = mkProject({ '.gitignore': 'ignored/\n', 'a.js': 'function first() {}\n', 'b.js': 'function second() {}\n' });
  const ci = new CodeIntelligence();
  ci.indexProject(dir);
  fs.writeFileSync(path.join(dir, 'a.js'), 'function changed() {}\n', 'utf8');
  fs.rmSync(path.join(dir, 'b.js'));
  fs.mkdirSync(path.join(dir, 'ignored'));
  fs.writeFileSync(path.join(dir, 'ignored', 'secret.js'), 'function hidden() {}\n');

  const next = ci.indexProject(dir);
  assert.deepEqual(next.updatedFiles, ['a.js']);
  assert.deepEqual(next.removedFiles, ['b.js']);
  assert.equal(next.files.some(file => file.path.includes('ignored')), false);
  assert.equal(ci.findDefinition(dir, 'changed')?.file, 'a.js');
  assert.equal(ci.findDefinition(dir, 'second'), null);
});

test('CodeIntelligence persiste o indice por projeto e recupera de arquivo corrompido', () => {
  const dir = mkProject({ 'app.js': 'function app() {}\n' });
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-store-'));
  const first = new CodeIntelligence({ storeRoot });
  first.indexProject(dir);

  const indexDirectory = path.join(storeRoot, 'code-indexes');
  const indexFile = path.join(indexDirectory, fs.readdirSync(indexDirectory)[0]);
  const second = new CodeIntelligence({ storeRoot });
  const restored = second.indexProject(dir);
  assert.equal(restored.symbols.some(symbol => symbol.name === 'app'), true);

  fs.writeFileSync(indexFile, '{corrompido', 'utf8');
  const recovered = new CodeIntelligence({ storeRoot }).indexProject(dir);
  assert.equal(recovered.symbols.some(symbol => symbol.name === 'app'), true);
});
