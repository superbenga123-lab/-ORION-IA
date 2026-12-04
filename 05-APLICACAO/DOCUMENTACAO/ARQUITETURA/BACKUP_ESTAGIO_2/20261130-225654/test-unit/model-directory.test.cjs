'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  validateModelsDirectory,
  resolveConfiguredModelsDirectory,
  publicDirectoryView
} = require('../../src/main/services/model-directory.cjs');
const { createRuntimeContext } = require('../../src/main/services/runtime-context.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-model-dir-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const modelsDir = path.join(root, '02-MODELOS');
  fs.mkdirSync(modelsDir);
  const outside = path.join(root, '..', path.basename(root) + '-fora');
  fs.mkdirSync(outside);
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'arquivo.txt'), 'nao e diretorio');
  return { root, modelsDir, outside };
}

test('diretório de modelos aceita somente pasta real dentro da raiz', (t) => {
  const { root, modelsDir, outside } = fixture(t);
  const valid = validateModelsDirectory(modelsDir, { root });
  assert.equal(valid.valid, true);
  assert.equal(valid.relative, '02-MODELOS');
  assert.equal(valid.reason, '');

  assert.match(validateModelsDirectory(outside, { root }).reason, /raiz autorizada/i);
  assert.match(validateModelsDirectory(path.join(root, 'arquivo.txt'), { root }).reason, /diretorio real/i);
  assert.match(validateModelsDirectory(path.join(root, 'ausente'), { root }).reason, /Nao foi possivel validar/i);
  assert.match(validateModelsDirectory('', { root }).reason, /Caminho da pasta de modelos invalido/i);
  assert.match(validateModelsDirectory('02-MODELOS', { root }).reason, /caminho absoluto/i);
  assert.match(validateModelsDirectory('a'.repeat(1001), { root }).reason, /Caminho da pasta de modelos invalido/i);
});

test('links simbolicos são recusados quando o sistema permite criá-los', (t) => {
  const { root, modelsDir, outside } = fixture(t);
  const link = path.join(root, 'link-modelos');
  try {
    fs.symlinkSync(outside, link, 'junction');
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP', 'ENOSYS'].includes(error.code)) {
      t.skip('criacao de junction indisponivel (' + error.code + ')');
      return;
    }
    throw error;
  }
  const result = validateModelsDirectory(link, { root });
  assert.equal(result.valid, false);
  assert.match(result.reason, /diretorio real|links simbolicos/i);
});

test('configuração inválida cai no padrão com aviso e sem expor caminho absoluto', (t) => {
  const { root, modelsDir, outside } = fixture(t);
  const warnings = [];
  const fallback = resolveConfiguredModelsDirectory({
    root,
    defaultDir: modelsDir,
    configured: outside,
    logger: (message) => warnings.push(message)
  });
  assert.equal(fallback.path, modelsDir);
  assert.equal(fallback.configured, false);
  assert.match(fallback.warning, /usando o diretorio padrao/i);
  assert.equal(warnings.length, 1);

  const configured = resolveConfiguredModelsDirectory({ root, defaultDir: outside, configured: modelsDir });
  assert.equal(configured.path, modelsDir);
  assert.equal(configured.configured, true);
  assert.equal(configured.warning, '');

  // Formato gravado pela preferencia: relativo a raiz do perfil.
  const relative = resolveConfiguredModelsDirectory({ root, defaultDir: outside, configured: '02-MODELOS' });
  assert.equal(relative.path, modelsDir);
  assert.equal(relative.configured, true);
  const escape = resolveConfiguredModelsDirectory({
    root,
    defaultDir: modelsDir,
    configured: '../' + path.basename(root) + '-fora'
  });
  assert.equal(escape.path, modelsDir);
  assert.equal(escape.configured, false);
  assert.match(escape.warning, /raiz autorizada/i);

  const view = publicDirectoryView({ valid: true, path: modelsDir }, root);
  assert.deepEqual(view, { valid: true, relative: '02-MODELOS', reason: '' });
  assert.equal(JSON.stringify(view).includes(root), false);
});

test('preferência relativa sobrevive a reinício em perfil isolado', (t) => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-etapa6-profile-'));
  t.after(() => fs.rmSync(profile, { recursive: true, force: true }));
  const localAppData = path.join(profile, 'AppData', 'Local');
  const appRoot = path.join(profile, 'Programas', 'ORION IA');
  const resources = path.join(appRoot, 'resources');
  for (const dir of [
    path.join(resources, '05-APLICACAO', 'services'),
    path.join(resources, '06-SERVIDOR-LOCAL'),
    path.join(resources, '03-MOTOR-IA', 'mcp-filesystem', 'node_modules')
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const executable = path.join(appRoot, 'ORION IA.exe');
  fs.writeFileSync(executable, '');
  const contextOptions = {
    isPackaged: true,
    execPath: executable,
    resourcesPath: resources,
    localAppData,
    runtimeVersion: '0.2.7'
  };
  const context = createRuntimeContext(contextOptions);
  const modelsDir = path.join(context.dataRoot, '02-MODELOS');
  fs.mkdirSync(modelsDir, { recursive: true });
  const settingsFile = path.join(context.dataRoot, '07-CONFIGURACOES', 'preferencias.json');
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(settingsFile, JSON.stringify({ modelsDirectory: '02-MODELOS' }), 'utf8');

  // Novo contexto = novo processo após reinício, com o mesmo perfil isolado.
  const restarted = createRuntimeContext(contextOptions);
  const raw = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  const applied = resolveConfiguredModelsDirectory({
    root: restarted.dataRoot,
    defaultDir: path.join(restarted.dataRoot, 'models'),
    configured: raw.modelsDirectory
  });
  assert.equal(applied.path, path.join(restarted.dataRoot, '02-MODELOS'));
  assert.equal(applied.configured, true);
  assert.equal(applied.warning, '');
  assert.equal(publicDirectoryView({ valid: true, path: applied.path }, restarted.dataRoot).relative, '02-MODELOS');

  fs.writeFileSync(settingsFile, JSON.stringify({ modelsDirectory: '../fora' }), 'utf8');
  const rejected = resolveConfiguredModelsDirectory({
    root: restarted.dataRoot,
    defaultDir: path.join(restarted.dataRoot, 'models'),
    configured: JSON.parse(fs.readFileSync(settingsFile, 'utf8')).modelsDirectory
  });
  assert.equal(rejected.path, path.join(restarted.dataRoot, 'models'));
  assert.equal(rejected.configured, false);
  assert.match(rejected.warning, /raiz autorizada/i);
});
