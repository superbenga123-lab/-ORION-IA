'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { ModelCatalog } = require('../../../05-APLICACAO/services/model-catalog.cjs');

const TEST_TMP = path.join(os.tmpdir(), 'orion-ia-tests');

function fixture(t, selectedModelId = 'PADRAO/modelo.gguf') {
  fs.mkdirSync(TEST_TMP, { recursive: true });
  const root = fs.mkdtempSync(path.join(TEST_TMP, 'model-catalog-'));
  const modelsDir = path.join(root, '02-MODELOS');
  fs.mkdirSync(path.join(modelsDir, 'PADRAO'), { recursive: true });
  fs.mkdirSync(path.join(modelsDir, 'OUTRO'), { recursive: true });
  fs.writeFileSync(path.join(modelsDir, 'PADRAO', 'modelo.gguf'), 'gguf-fixture');
  fs.writeFileSync(path.join(modelsDir, 'OUTRO', 'segundo.gguf'), 'gguf-fixture-2');
  fs.writeFileSync(path.join(modelsDir, 'ignorar.txt'), 'texto');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const catalog = new ModelCatalog({
    root,
    modelsDir,
    defaultModelId: 'PADRAO/modelo.gguf',
    readPreferences: () => ({ selectedModelId })
  });
  return { root, modelsDir, catalog };
}

test('ModelCatalog lista somente GGUF reais, ordena e nao expoe caminho interno no catalogo', t => {
  const { modelsDir, catalog } = fixture(t);
  const result = catalog.catalog();
  assert.deepEqual(result.models.map(item => item.id), ['OUTRO/segundo.gguf', 'PADRAO/modelo.gguf']);
  assert.equal(result.selectedModelId, 'PADRAO/modelo.gguf');
  assert.equal(result.activeModelId, null);
  assert.deepEqual(Object.keys(result.models[0]).sort(), ['fileName', 'id', 'name', 'sizeBytes']);
  assert.equal(catalog.resolve('PADRAO\\modelo.gguf').fullPath, fs.realpathSync(path.join(modelsDir, 'PADRAO', 'modelo.gguf')));
});

test('ModelCatalog usa fallback sem alterar preferencias e rejeita travessia', t => {
  const { catalog } = fixture(t, 'inexistente.gguf');
  assert.equal(catalog.selected().id, 'PADRAO/modelo.gguf');
  assert.throws(() => catalog.resolve('../segundo.gguf'), /invalido/);
  assert.throws(() => catalog.resolve(''), /vazio/);
});

test('ModelCatalog identifica modelo ativo por caminho real', t => {
  const { modelsDir, catalog } = fixture(t);
  const active = fs.realpathSync(path.join(modelsDir, 'OUTRO', 'segundo.gguf'));
  assert.equal(catalog.catalog(active).activeModelId, 'OUTRO/segundo.gguf');
});
