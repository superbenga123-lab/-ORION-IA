'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { UiProjectStore, DEFAULT_PROJECT_ID } = require('../../../05-APLICACAO/services/ui-project-store.cjs');
const { FolderAttachmentService } = require('../../../05-APLICACAO/services/folder-attachment-service.cjs');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-ui-projects-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function zipEntries(filePath) {
  const buffer = fs.readFileSync(filePath);
  let eocd = -1;
  for (let index = buffer.length - 22; index >= 0; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) { eocd = index; break; }
  }
  assert.ok(eocd >= 0, 'EOCD ausente');
  const count = buffer.readUInt16LE(eocd + 10);
  let pointer = buffer.readUInt32LE(eocd + 16);
  const result = new Map();
  for (let index = 0; index < count; index += 1) {
    assert.equal(buffer.readUInt32LE(pointer), 0x02014b50);
    const method = buffer.readUInt16LE(pointer + 10);
    const compressedSize = buffer.readUInt32LE(pointer + 20);
    const size = buffer.readUInt32LE(pointer + 24);
    const nameLength = buffer.readUInt16LE(pointer + 28);
    const extraLength = buffer.readUInt16LE(pointer + 30);
    const commentLength = buffer.readUInt16LE(pointer + 32);
    const offset = buffer.readUInt32LE(pointer + 42);
    const name = buffer.subarray(pointer + 46, pointer + 46 + nameLength).toString('utf8');
    const localNameLength = buffer.readUInt16LE(offset + 26);
    const localExtraLength = buffer.readUInt16LE(offset + 28);
    const dataStart = offset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    const content = method === 8 ? zlib.inflateRawSync(compressed) : compressed;
    assert.equal(content.length, size);
    result.set(name, content.toString('utf8'));
    pointer += 46 + nameLength + extraLength + commentLength;
  }
  return result;
}

test('registro de projetos cria, persiste e rejeita IDs duplicados', async (t) => {
  const dir = fixture(t);
  const file = path.join(dir, 'projetos-interface.json');
  const store = new UiProjectStore({ file });
  const first = await store.create({ name: '  Projeto  A  ', workspacePath: null });
  const second = await store.create({ name: 'Projeto B' });
  assert.equal(first.name, 'Projeto A');
  assert.equal(first.workspacePath, null);
  assert.notEqual(first.id, second.id);
  assert.match(first.id, /^proj-[a-f0-9]{16}$/);

  const reloaded = new UiProjectStore({ file });
  const state = await reloaded.get();
  assert.equal(state.activeProjectId, second.id);
  assert.deepEqual(state.projects.map((item) => item.name), ['Projeto B', 'Projeto A']);
  assert.equal(state.projects[0].id, second.id);

  const selected = reloaded.select(first.id);
  assert.equal(selected.activeProjectId, first.id);
  await assert.rejects(() => store.create({ name: '' }), /nome de projeto/);
});

test('registro revalida workspace após reinício sem apagar o projeto', async (t) => {
  const dir = fixture(t);
  const workspace = path.join(dir, 'workspace');
  fs.mkdirSync(workspace, { recursive: true });
  const file = path.join(dir, 'projetos-interface.json');
  const validate = async (candidate) => {
    fs.statSync(candidate);
    return fs.realpathSync(candidate);
  };
  const store = new UiProjectStore({ file });
  await store.create({ name: 'Com pasta', workspacePath: workspace }, { validateWorkspace: validate });
  fs.rmSync(workspace, { recursive: true, force: true });
  const reloaded = new UiProjectStore({ file });
  const state = await reloaded.get({}, { validateWorkspace: validate });
  assert.equal(state.projects[0].workspaceStatus, 'unavailable');
  assert.equal(state.projects[0].workspacePath, workspace);
});

test('inspeção de pasta preserva hierarquia, detecta segredos e não segue junções', async (t) => {
  const dir = fixture(t);
  const root = path.join(dir, 'raiz');
  const outside = path.join(dir, 'fora');
  fs.mkdirSync(path.join(root, 'src', 'lib'), { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'app.js'), 'module.exports = 1;');
  fs.writeFileSync(path.join(root, 'src', 'lib', 'util.js'), 'module.exports = 2;');
  fs.writeFileSync(path.join(root, '.env'), 'API_KEY="abc123456789"');
  fs.writeFileSync(path.join(outside, 'segredo.txt'), 'fora da raiz');
  try {
    fs.symlinkSync(outside, path.join(root, 'link-externo'), 'junction');
  } catch {
    t.skip('junções não disponíveis neste sistema');
    return;
  }
  const service = new FolderAttachmentService();
  const inspection = await service.inspect(root);
  assert.equal(inspection.name, 'raiz');
  assert.equal(inspection.fileCount, 3);
  assert.equal(inspection.folderCount, 2);
  assert.equal(inspection.truncated, false);
  assert.ok(inspection.flagged.sensitive >= 1);
  assert.ok(inspection.flagged.links >= 1);
  assert.ok(inspection.flagged.outsideLinks >= 1);
  assert.equal(inspection.entries.some((entry) => entry.relativePath.includes('link-externo')), false);
  const summary = service.publicSummary(inspection);
  assert.equal(summary.entries, undefined);

  const zip = await service.archive(inspection, { acknowledged: true, outputDirectory: path.join(dir, 'tmp') });
  const entries = zipEntries(zip.path);
  assert.deepEqual([...entries.keys()].sort(), ['.env', 'src/app.js', 'src/lib/util.js']);
  assert.equal(entries.get('src/lib/util.js'), 'module.exports = 2;');
  // Junções nunca entram na lista de arquivos, portanto não são "excluídas" no ZIP.
  assert.equal(zip.excludedFiles, 0);
  assert.equal(fs.existsSync(path.join(root, 'src', 'app.js')), true);
});

test('ZIP exige confirmação quando a pasta contém sensíveis', async (t) => {
  const dir = fixture(t);
  const root = path.join(dir, 'dados');
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'id_rsa'), 'chave privada simulada');
  const service = new FolderAttachmentService();
  const inspection = await service.inspect(root);
  assert.equal(inspection.requiresConfirmation, true);
  await assert.rejects(() => service.archive(inspection, { outputDirectory: path.join(dir, 'tmp') }), /Confirme o resumo/);
});

test('ZIP confirmação inclui itens sinalizados e limpa arquivos temporários antigos', async (t) => {
  const dir = fixture(t);
  const root = path.join(dir, 'projeto');
  const output = path.join(dir, 'tmp');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(root, 'src.js'), 'const valor = 1;');
  fs.writeFileSync(path.join(root, '.env'), 'API_KEY="abc123456789"');
  fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(root, 'node_modules', 'lib.js'), 'module.exports = {};');

  const stale = path.join(output, 'antigo.zip');
  const recent = path.join(output, 'recente.zip');
  fs.writeFileSync(stale, 'antigo');
  fs.writeFileSync(recent, 'recente');
  const old = Date.now() - 48 * 60 * 60 * 1000;
  fs.utimesSync(stale, new Date(old), new Date(old));

  const service = new FolderAttachmentService();
  const removed = service.cleanupArchives({ outputDirectory: output, maxAgeMs: 60 * 60 * 1000 });
  assert.equal(removed, 1);
  assert.equal(fs.existsSync(stale), false);
  assert.equal(fs.existsSync(recent), true);

  const inspection = await service.inspect(root);
  assert.equal(inspection.requiresConfirmation, true);
  const zip = await service.archive(inspection, { acknowledged: true, outputDirectory: output });
  const entries = zipEntries(zip.path);
  assert.equal(entries.has('.env'), true);
  assert.equal(entries.has('node_modules/lib.js'), true);
  assert.equal(zip.excludedFiles, 0);
});
