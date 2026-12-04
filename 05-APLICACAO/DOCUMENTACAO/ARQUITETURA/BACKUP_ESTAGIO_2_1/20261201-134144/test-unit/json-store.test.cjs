'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { JsonStore } = require('../../../05-APLICACAO/services/json-store.cjs');

const TEST_TMP = path.join(os.tmpdir(), 'orion-ia-tests');

function fixture(t) {
  fs.mkdirSync(TEST_TMP, { recursive: true });
  const root = fs.mkdtempSync(path.join(TEST_TMP, 'json-store-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, store: new JsonStore({ root }), file: path.join(root, '09-HISTORICO', 'conversas.json') };
}

test('JsonStore preserva o schema JSON e usa escrita atomica sem temporario residual', t => {
  const { store, file, root } = fixture(t);
  const value = [{ id: 'chat-1', messages: [{ role: 'user', content: 'oi' }] }];
  store.write(file, value);
  assert.deepEqual(store.read(file, []), value);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['conversas.json']);
  assert.throws(() => store.write(path.join(root, '..', 'outside.json'), {}), /fora do repositorio/);
});

test('JsonStore retorna fallback sem sobrescrever JSON invalido ou excessivo', t => {
  const { store, file } = fixture(t);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{invalido');
  const fallback = { preserved: true };
  assert.deepEqual(store.read(file, fallback), fallback);
  assert.equal(fs.readFileSync(file, 'utf8'), '{invalido');
  fs.writeFileSync(file, '123456');
  assert.deepEqual(store.read(file, fallback, { maxBytes: 5 }), fallback);
  assert.equal(fs.readFileSync(file, 'utf8'), '123456');
});

test('JsonStore rejeita limites invalidos e caminhos relativos', t => {
  const { store, file } = fixture(t);
  assert.throws(() => store.read('relative.json', []), /Caminho/);
  assert.throws(() => store.read(file, [], { maxBytes: 0 }), /Limite/);
  assert.throws(() => store.write(file, {}, { maxBytes: 1 }), /excede o limite/);
});

test('JsonStore bloqueia junction em ancestral e nao escreve no destino externo', t => {
  const { root } = fixture(t);
  const external = fs.mkdtempSync(path.join(TEST_TMP, 'json-store-external-'));
  t.after(() => fs.rmSync(external, { recursive: true, force: true }));
  const alias = path.join(root, 'config-externo');
  fs.symlinkSync(external, alias, 'junction');
  const store = new JsonStore({ root });
  const linkedFile = path.join(alias, 'preferencias.json');
  assert.throws(() => store.read(linkedFile, {}), /symlink|junction/);
  assert.throws(() => store.write(linkedFile, { alterado: true }), /symlink|junction/);
  assert.equal(fs.existsSync(path.join(external, 'preferencias.json')), false);
});

test('JsonStore rejeita raiz que seja junction', t => {
  const { root } = fixture(t);
  const alias = root + '-alias';
  fs.symlinkSync(root, alias, 'junction');
  t.after(() => fs.rmSync(alias, { force: true }));
  const store = new JsonStore({ root: alias });
  assert.throws(() => store.write(path.join(alias, 'preferencias.json'), {}), /symlink|junction/);
  assert.equal(fs.existsSync(path.join(root, 'preferencias.json')), false);
});
