'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');

const {
  ProjectTrashService,
  classifyTrashCandidate,
  isProtectedTrashPath,
  normalizeRelative,
  safeMessage
} = require('../../../05-APLICACAO/services/project-trash-service.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-trash-'));
  const trashRoot = path.join(root, '.orion', 'trash');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const service = new ProjectTrashService({ root, trashRoot, minAgeMs: 0, logger: () => {} });
  return { root, trashRoot, service };
}

function writeFile(root, relative, content) {
  const target = path.join(root, ...relative.split('/'));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content || 'conteudo sintetico');
  return target;
}

function hashOf(absolute) {
  return crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
}

async function analyze(service) {
  const result = await service.analyze();
  assert.equal(result.truncated, false);
  return result.candidates;
}

function byPath(candidates, relative) {
  const item = candidates.find((entry) => entry.originalPath === relative);
  assert.ok(item, 'candidato ausente: ' + relative);
  return item;
}

test('classificação identifica temporários, imagens, vídeos, áudios, PDFs, textos e caches', async (t) => {
  const { root, service } = fixture(t);
  const temp = '13-LOGS/TOOL-MANAGER/TEMP';
  writeFile(root, temp + '/tmp-processing.txt', 'temporario');
  writeFile(root, temp + '/thumb.png', 'imagem');
  writeFile(root, temp + '/clip.mp4', 'video');
  writeFile(root, temp + '/voice.mp3', 'audio');
  writeFile(root, temp + '/sample.wav', 'audio wav');
  writeFile(root, temp + '/documento.pdf', 'pdf temporario');
  writeFile(root, temp + '/notas.md', 'markdown');
  writeFile(root, temp + '/cache.tmp', 'cache');
  writeFile(root, 'EXPORT-AUDITORIA-TESTE/tmp-asar-123.bin', 'exportacao');
  await service.initialize();

  const candidates = await analyze(service);
  const expected = new Map([
    [temp + '/tmp-processing.txt', 'Texto'],
    [temp + '/thumb.png', 'Imagem'],
    [temp + '/clip.mp4', 'Vídeo'],
    [temp + '/voice.mp3', 'Áudio'],
    [temp + '/sample.wav', 'Áudio'],
    [temp + '/documento.pdf', 'Documento'],
    [temp + '/notas.md', 'Markdown'],
    [temp + '/cache.tmp', 'Cache'],
    ['EXPORT-AUDITORIA-TESTE/tmp-asar-123.bin', 'Cache']
  ]);
  for (const [relative, category] of expected) {
    assert.equal(byPath(candidates, relative).category, category, relative);
  }
  assert.ok(byPath(candidates, 'EXPORT-AUDITORIA-TESTE/tmp-asar-123.bin').reason.includes('Exportação'));
});

test('regras protegem código, documentação, configurações, credenciais, modelos e a própria lixeira', () => {
  assert.equal(isProtectedTrashPath('01-INTERFACE/src/tmp-arquivo.js'), true);
  assert.equal(isProtectedTrashPath('07-CONFIGURACOES/tmp-preferencias.json'), true);
  assert.equal(isProtectedTrashPath('09-HISTORICO/tmp-conversas.json'), true);
  assert.equal(isProtectedTrashPath('02-MODELOS/modelo.gguf'), true);
  assert.equal(isProtectedTrashPath('13-LOGS/TOOL-MANAGER/TEMP/tmp-valido.txt'), false);
  assert.equal(isProtectedTrashPath('.orion/trash/files/2026-11-29/tmp.txt'), true);
  assert.equal(isProtectedTrashPath('tmp/.env.local'), true);
  assert.equal(isProtectedTrashPath('tmp/id_rsa'), true);
  assert.equal(isProtectedTrashPath('tmp/chave.pem'), true);
  assert.equal(isProtectedTrashPath('tmp/documento-importante.pdf'), false);
  assert.equal(normalizeRelative('../fora.txt'), null);
  assert.equal(normalizeRelative('C:/fora.txt'), null);
  assert.match(safeMessage('C:\\Users\\public\\segredo.txt falhou'), /CAMINHO_OCULTO/);
});

test('análise não classifica documento permanente fora de diretório temporário', async (t) => {
  const { root, service } = fixture(t);
  writeFile(root, '90-ARQUIVO-TECNICO/manual.pdf', 'documentação oficial');
  writeFile(root, '90-ARQUIVO-TECNICO/relatorio.txt', 'texto oficial');
  await service.initialize();
  assert.deepEqual(await analyze(service), []);
  assert.equal(classifyTrashCandidate('90-ARQUIVO-TECNICO/manual.pdf', fs.statSync(path.join(root, '90-ARQUIVO-TECNICO/manual.pdf'))), null);
});

test('análise nunca examina a própria lixeira como origem', async (t) => {
  const { root, trashRoot, service } = fixture(t);
  await service.initialize();
  writeFile(trashRoot, 'files/2026-11-29/tmp-dentro-da-lixeira.txt', 'residuo interno');
  const candidates = await analyze(service);
  assert.equal(candidates.some((item) => item.originalPath.includes('.orion/trash')), false);
});

test('movimentação copia, verifica, registra manifesto e remove a origem', async (t) => {
  const { root, service } = fixture(t);
  const relative = '13-LOGS/TOOL-MANAGER/TEMP/tmp-mover.txt';
  const source = writeFile(root, relative, 'conteudo para movimentar');
  const expectedHash = hashOf(source);
  const expectedSize = fs.statSync(source).size;
  await service.initialize();
  const candidate = byPath(await analyze(service), relative);
  const result = await service.moveToTrash({ ids: [candidate.id] });

  assert.equal(result.moved.length, 1);
  assert.equal(result.moved[0].originalPath, relative);
  assert.equal(result.bytes, expectedSize);
  assert.equal(fs.existsSync(source), false);
  assert.deepEqual(result.failed, []);
  assert.equal(result.stats.total, 1);

  const manifest = JSON.parse(fs.readFileSync(path.join(service.trashRoot, 'manifest.json'), 'utf8'));
  const entry = manifest.entries[0];
  assert.equal(entry.id, candidate.id);
  assert.equal(entry.name, 'tmp-mover.txt');
  assert.equal(entry.extension, 'txt');
  assert.equal(entry.originalPath, relative);
  assert.equal(entry.size, expectedSize);
  assert.equal(entry.category, 'Texto');
  assert.match(entry.reason, /temporário/);
  assert.equal(entry.hash, expectedHash);
  assert.equal(entry.state, 'stored');
  assert.ok(entry.movedAt);
  assert.ok(entry.storedPath.startsWith('files/'));
  assert.equal(hashOf(path.join(service.trashRoot, ...entry.storedPath.split('/'))), expectedHash);
  const leftovers = fs.readdirSync(path.dirname(path.join(service.trashRoot, ...entry.storedPath.split('/'))));
  assert.equal(leftovers.some((name) => name.endsWith('.tmp')), false);
});

test('restauração detecta conflito, cria novo nome e nunca sobrescreve o arquivo atual', async (t) => {
  const { root, service } = fixture(t);
  const relative = '13-LOGS/TOOL-MANAGER/TEMP/tmp-restaurar.txt';
  const source = writeFile(root, relative, 'versao original');
  await service.initialize();
  const candidate = byPath(await analyze(service), relative);
  await service.moveToTrash({ ids: [candidate.id] });
  writeFile(root, relative, 'versao atual do usuario');

  const result = await service.restore({ ids: [candidate.id], confirmed: true, conflict: 'rename' });
  assert.equal(result.restored.length, 1);
  assert.equal(result.restored[0].renamed, true);
  assert.equal(fs.readFileSync(source, 'utf8'), 'versao atual do usuario');
  const renamed = path.join(root, '13-LOGS/TOOL-MANAGER/TEMP/tmp-restaurar (restaurado 1).txt');
  assert.equal(fs.readFileSync(renamed, 'utf8'), 'versao original');

  const manifest = JSON.parse(fs.readFileSync(path.join(service.trashRoot, 'manifest.json'), 'utf8'));
  assert.equal(manifest.entries[0].state, 'restored');
  assert.equal(manifest.entries[0].restoredPath, '13-LOGS/TOOL-MANAGER/TEMP/tmp-restaurar (restaurado 1).txt');
});

test('restauração pode cancelar conflito sem tocar no destino existente', async (t) => {
  const { root, service } = fixture(t);
  const relative = '13-LOGS/TOOL-MANAGER/TEMP/tmp-conflito.txt';
  writeFile(root, relative, 'original');
  await service.initialize();
  const candidate = byPath(await analyze(service), relative);
  await service.moveToTrash({ ids: [candidate.id] });
  writeFile(root, relative, 'atual');
  const result = await service.restore({ ids: [candidate.id], confirmed: true, conflict: 'cancel' });
  assert.equal(result.restored.length, 0);
  assert.equal(result.conflicts.length, 1);
  assert.equal(fs.readFileSync(path.join(root, ...relative.split('/')), 'utf8'), 'atual');
});

test('exclusão individual e esvaziamento exigem confirmação e contagem atual', async (t) => {
  const { root, service } = fixture(t);
  writeFile(root, '13-LOGS/TOOL-MANAGER/TEMP/tmp-um.txt', 'um');
  writeFile(root, '13-LOGS/TOOL-MANAGER/TEMP/tmp-dois.txt', 'dois');
  await service.initialize();
  const candidates = await analyze(service);
  await service.moveToTrash({ ids: candidates.map((item) => item.id) });

  await assert.rejects(service.deleteEntries({ ids: [candidates[0].id] }), /Confirmação explícita/);
  await assert.rejects(service.empty({ confirmed: true, expectedCount: 999 }), /mudou desde a confirmação/);

  const one = await service.deleteEntries({ ids: [candidates[0].id], confirmed: true });
  assert.equal(one.deleted.length, 1);
  assert.equal((await service.stats()).total, 1);

  const stats = await service.stats();
  const empty = await service.empty({ confirmed: true, expectedCount: stats.total });
  assert.equal(empty.deleted.length, 1);
  assert.equal(empty.bytes, stats.bytes);
  assert.equal((await service.stats()).total, 0);
});

test('falha de remoção da origem mantém arquivo, remove cópia e marca item como falho', async (t) => {
  const { root, service } = fixture(t);
  const relative = '13-LOGS/TOOL-MANAGER/TEMP/tmp-falha-unlink.txt';
  const source = writeFile(root, relative, 'preservar');
  await service.initialize();
  const candidate = byPath(await analyze(service), relative);
  const original = fsp.unlink;
  fsp.unlink = async (target, ...rest) => {
    if (path.resolve(target) === path.resolve(source)) throw Object.assign(new Error('unlink simulado'), { code: 'EPERM' });
    return original(target, ...rest);
  };
  t.after(() => { fsp.unlink = original; });

  const result = await service.moveToTrash({ ids: [candidate.id] });
  assert.equal(result.moved.length, 0);
  assert.equal(result.failed.length, 1);
  assert.equal(fs.existsSync(source), true);
  assert.equal(fs.readFileSync(source, 'utf8'), 'preservar');
  const manifest = JSON.parse(fs.readFileSync(path.join(service.trashRoot, 'manifest.json'), 'utf8'));
  assert.equal(manifest.entries[0].state, 'failed');
  const stored = path.join(service.trashRoot, 'files', ...manifest.entries[0].storedPath.split('/').slice(1));
  assert.equal(fs.existsSync(stored), false);
});

test('arquivo em utilização não é movido', async (t) => {
  const { root, service } = fixture(t);
  const relative = '13-LOGS/TOOL-MANAGER/TEMP/tmp-em-uso.txt';
  const source = writeFile(root, relative, 'em uso');
  await service.initialize();
  const candidate = byPath(await analyze(service), relative);
  const original = fsp.open;
  fsp.open = async (target, flags, ...rest) => {
    if (path.resolve(target) === path.resolve(source) && String(flags).includes('+')) {
      throw Object.assign(new Error('arquivo ocupado'), { code: 'EBUSY' });
    }
    return original(target, flags, ...rest);
  };
  t.after(() => { fsp.open = original; });

  const result = await service.moveToTrash({ ids: [candidate.id] });
  assert.equal(result.moved.length, 0);
  assert.equal(result.failed[0].code, 'FILE_IN_USE');
  assert.equal(fs.existsSync(source), true);
});

test('path traversal é rejeitado antes de qualquer operação de filesystem', async (t) => {
  const { root, service } = fixture(t);
  await service.initialize();
  for (const candidate of ['../fora.txt', '13-LOGS/../../fora.txt', 'C:/fora.txt']) {
    assert.throws(() => service._absolute(candidate), (error) => error.code === 'INVALID_PATH', candidate);
  }
  await assert.rejects(
    service._assertSafePath(path.resolve(root, '..', 'fora.txt'), { kind: 'file', allowMissing: true }),
    (error) => error.code === 'OUTSIDE_ROOT' || error.code === 'INVALID_PATH'
  );
});

test('junction externo é ignorado na análise e bloqueado na validação', async (t) => {
  const { root, service } = fixture(t);
  const external = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-externo-'));
  t.after(() => fs.rmSync(external, { recursive: true, force: true }));
  writeFile(external, 'tmp-externo.txt', 'fora da raiz');
  let junction;
  try {
    junction = path.join(root, 'link-externo');
    fs.symlinkSync(external, junction, 'junction');
  } catch (error) {
    t.skip('junctions indisponíveis neste ambiente: ' + error.message);
    return;
  }
  await service.initialize();
  const candidates = await analyze(service);
  assert.equal(candidates.some((item) => item.originalPath.startsWith('link-externo/')), false);
  await assert.rejects(
    service._assertSafePath(path.join(junction, 'tmp-externo.txt'), { kind: 'file', allowMissing: false }),
    (error) => ['LINK_ESCAPE', 'OUTSIDE_ROOT', 'PROTECTED_PATH'].includes(error.code)
  );
});

test('manifesto corrompido é preservado como evidência e recriado com segurança', async (t) => {
  const { service } = fixture(t);
  fs.mkdirSync(service.trashRoot, { recursive: true });
  fs.writeFileSync(path.join(service.trashRoot, 'manifest.json'), '{ manifesto invalido');
  await service.initialize();
  assert.equal((await service.stats()).total, 0);
  const files = fs.readdirSync(service.trashRoot);
  assert.ok(files.some((name) => name.startsWith('manifest.corrupt-')));
});

test('estado persiste em uma nova instância do serviço', async (t) => {
  const { root, trashRoot, service } = fixture(t);
  const relative = '13-LOGS/TOOL-MANAGER/TEMP/tmp-persistir.txt';
  writeFile(root, relative, 'persistencia');
  await service.initialize();
  const candidate = byPath(await analyze(service), relative);
  await service.moveToTrash({ ids: [candidate.id] });

  const restarted = new ProjectTrashService({ root, trashRoot, minAgeMs: 0, logger: () => {} });
  await restarted.initialize();
  const stats = await restarted.stats();
  assert.equal(stats.total, 1);
  assert.equal(stats.bytes, 'persistencia'.length);
  const listed = await restarted.listTrash({ query: 'tmp-persistir', extension: 'txt', category: 'Texto', sortBy: 'date', order: 'desc' });
  assert.equal(listed.total, 1);
  assert.equal(listed.entries[0].originalPath, relative);
});
