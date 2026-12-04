'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { FilesystemTree } = require('../../src/main/services/filesystem-tree.cjs');

const FIXTURE_BASE = path.resolve(__dirname, '..', 'fixtures');
const AUTHORIZED_BASE = path.resolve(__dirname, '../../..');

function pathKey(value) {
  return process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
}

function confined(base, candidate) {
  const relative = path.relative(base, candidate);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative));
}

async function fixture(t) {
  assert.ok(confined(AUTHORIZED_BASE, FIXTURE_BASE));
  const baseStat = await fs.lstat(FIXTURE_BASE);
  assert.ok(baseStat.isDirectory() && !baseStat.isSymbolicLink());
  assert.equal(pathKey(await fs.realpath(FIXTURE_BASE)), pathKey(FIXTURE_BASE));
  const container = await fs.mkdtemp(path.join(FIXTURE_BASE, 'filesystem-tree-'));
  const root = path.join(container, 'root');
  const trees = [];
  const links = [];
  t.after(async () => {
    try {
      await Promise.all(trees.map(tree => tree.close()));
    } finally {
      for (const link of links.reverse()) await fs.rm(link, { recursive: true, force: true });
      await fs.rm(container, { recursive: true, force: true });
    }
  });
  await fs.mkdir(root);
  return {
    root,
    container,
    tree(options = {}) {
      const tree = new FilesystemTree({ root, ...options });
      trees.push(tree);
      return tree;
    },
    async link(target, linkPath) {
      assert.ok(confined(container, target), 'O destino do link deve ser uma fixture própria.');
      assert.ok(confined(container, linkPath), 'O link deve estar na fixture própria.');
      try {
        await fs.symlink(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
      } catch (error) {
        if (['EPERM', 'EACCES', 'ENOTSUP', 'ENOSYS'].includes(error.code)) {
          t.skip(`Criação real de link/junction proibida pelo sistema de arquivos (${error.code}).`);
          return false;
        }
        throw error;
      }
      links.push(linkPath);
      assert.ok((await fs.lstat(linkPath)).isSymbolicLink());
      return true;
    }
  };
}

function adapter(overrides = {}) {
  const forbidden = () => { throw new Error('Operação de conteúdo, escrita ou readdir não permitida.'); };
  return {
    lstat: (...args) => fs.lstat(...args),
    realpath: (...args) => fs.realpath(...args),
    opendir: (...args) => fs.opendir(...args),
    stat: forbidden,
    readFile: forbidden,
    readdir: forbidden,
    writeFile: forbidden,
    mkdir: forbidden,
    appendFile: forbidden,
    ...overrides
  };
}

function trackedFs({ beforeRead, afterClose } = {}) {
  const state = { opens: 0, closes: 0, active: 0, peak: 0, reads: 0, lstats: [], openOptions: [] };
  state.fs = adapter({
    async lstat(absolutePath) {
      state.lstats.push(absolutePath);
      return fs.lstat(absolutePath);
    },
    async opendir(absolutePath, options) {
      const dir = await fs.opendir(absolutePath, options);
      state.openOptions.push(options);
      state.opens += 1;
      state.active += 1;
      state.peak = Math.max(state.peak, state.active);
      return {
        async read() {
          state.reads += 1;
          if (beforeRead) await beforeRead(state.reads);
          return dir.read();
        },
        async close() {
          await dir.close();
          state.closes += 1;
          state.active -= 1;
          if (afterClose) afterClose();
        }
      };
    }
  });
  return state;
}

function assertFailure(result, code, forbiddenPaths = []) {
  assert.deepEqual(Object.keys(result).sort(), ['error', 'ok']);
  assert.equal(result.ok, false);
  assert.deepEqual(Object.keys(result.error).sort(), ['code', 'message']);
  assert.equal(result.error.code, code);
  assert.equal(typeof result.error.message, 'string');
  for (const value of forbiddenPaths) assert.ok(!JSON.stringify(result).includes(value));
}

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

async function deadline(promise, milliseconds = 3000) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Operação de teste não concluiu no prazo.')), milliseconds);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

async function files(directory, names) {
  for (const name of names) await fs.writeFile(path.join(directory, name), 'fixture');
}

test('raiz real, metadata exata, apenas um nível e ordenação pt-BR numérica', async t => {
  const f = await fixture(t);
  await fs.mkdir(path.join(f.root, 'pasta10'));
  await fs.mkdir(path.join(f.root, 'pasta2'));
  await files(f.root, ['arquivo10.txt', 'arquivo2.txt']);
  await files(path.join(f.root, 'pasta2'), ['nao-expandir.txt']);
  const tracked = trackedFs();
  const tree = f.tree({ fs: tracked.fs });
  assert.deepEqual(await tree.getRoot(), {
    ok: true, root: { name: 'root', relativePath: '', path: f.root, kind: 'directory' }
  });
  const result = await tree.listDirectory();
  assert.deepEqual(Object.keys(result).sort(), ['cursor', 'directory', 'done', 'entries', 'hiddenCount', 'ok']);
  assert.equal(result.ok, true);
  assert.deepEqual(result.directory, { name: 'root', relativePath: '', path: f.root });
  assert.deepEqual(result.entries.map(entry => entry.name),
    ['pasta2', 'pasta10', 'arquivo2.txt', 'arquivo10.txt']);
  assert.deepEqual(result.entries.map(entry => entry.kind), ['directory', 'directory', 'file', 'file']);
  for (const entry of result.entries) {
    assert.deepEqual(Object.keys(entry).sort(), ['blocked', 'kind', 'name', 'path', 'relativePath']);
    assert.equal(entry.relativePath, entry.name);
    assert.equal(entry.path, path.join(f.root, entry.name));
    assert.equal(entry.blocked, false);
    assert.ok(!tracked.lstats.includes(entry.path), 'Não deve fazer lstat em todos os filhos.');
  }
  assert.equal(result.hiddenCount, 0);
  assert.equal(result.done, true);
  assert.equal(result.cursor, null);
  assert.equal(tracked.opens, 1);
  assert.equal(tracked.closes, 1);
  assert.ok(tracked.openOptions[0].bufferSize <= 32);
});

test('diretório vazio conclui imediatamente e fecha o handle', async t => {
  const f = await fixture(t);
  const tracked = trackedFs();
  const result = await f.tree({ fs: tracked.fs }).listDirectory();
  assert.equal(result.ok, true);
  assert.deepEqual(result.entries, []);
  assert.equal(result.hiddenCount, 0);
  assert.equal(result.done, true);
  assert.equal(result.cursor, null);
  assert.equal(tracked.reads, 1);
  assert.equal(tracked.active, 0);
});

test('separadores normalizados e ids sempre com barra, sem expandir filhos', async t => {
  const f = await fixture(t);
  await fs.mkdir(path.join(f.root, 'pasta', 'sub'), { recursive: true });
  await files(path.join(f.root, 'pasta', 'sub'), ['arquivo.txt']);
  const result = await f.tree().listDirectory({ relativePath: 'pasta\\sub//' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.directory, {
    name: 'sub', relativePath: 'pasta/sub', path: path.join(f.root, 'pasta', 'sub')
  });
  assert.equal(result.entries[0].relativePath, 'pasta/sub/arquivo.txt');
  assert.equal(result.entries[0].path, path.join(f.root, 'pasta', 'sub', 'arquivo.txt'));
});

test('paginação mantém Dir, gira tokens de consumo único e pode concluir com página vazia', async t => {
  const f = await fixture(t);
  await files(f.root, ['a.txt', 'b.txt', 'c.txt', 'd.txt']);
  const tracked = trackedFs();
  const tree = f.tree({ pageSize: 2, fs: tracked.fs });
  const first = await tree.listDirectory();
  assert.equal(first.ok, true);
  assert.equal(first.entries.length, 2);
  assert.equal(first.done, false);
  assert.match(first.cursor, /^[0-9a-f-]{36}$/);
  const second = await tree.listDirectory({ cursor: first.cursor });
  assert.equal(second.ok, true);
  assert.equal(second.entries.length, 2);
  assert.notEqual(second.cursor, first.cursor);
  assertFailure(await tree.listDirectory({ cursor: first.cursor }), 'CURSOR_EXPIRED');
  const third = await tree.listDirectory({ cursor: second.cursor });
  assert.equal(third.ok, true);
  assert.deepEqual(third.entries, []);
  assert.equal(third.done, true);
  assert.equal(third.cursor, null);
  assert.deepEqual([...first.entries, ...second.entries].map(entry => entry.name).sort(),
    ['a.txt', 'b.txt', 'c.txt', 'd.txt']);
  assert.equal(tracked.opens, 1);
  assert.equal(tracked.closes, 1);
  assertFailure(await tree.listDirectory({ cursor: second.cursor }), 'CURSOR_EXPIRED');
});

test('diretório grande: no máximo 200 examinados por página, inclusive ocultos', async t => {
  const f = await fixture(t);
  const hidden = Array.from({ length: 221 }, (_, index) => `.env.fixture${index}`);
  const visible = Array.from({ length: 17 }, (_, index) => `arquivo${index}.txt`);
  await files(f.root, [...hidden, ...visible]);
  const tracked = trackedFs();
  const tree = f.tree({ fs: tracked.fs });
  let cursor = null;
  let hiddenTotal = 0;
  const names = [];
  let pageCount = 0;
  do {
    const before = tracked.reads;
    const page = await tree.listDirectory({ cursor });
    assert.equal(page.ok, true);
    assert.ok(tracked.reads - before <= 200);
    assert.ok(page.entries.length + page.hiddenCount <= 200);
    assert.equal(page.done, page.cursor === null);
    hiddenTotal += page.hiddenCount;
    names.push(...page.entries.map(entry => entry.name));
    cursor = page.cursor;
    pageCount += 1;
    assert.ok(pageCount <= 3, 'Não deve varrer ocultos além do orçamento da página.');
  } while (cursor !== null);
  assert.equal(pageCount, 2);
  assert.equal(hiddenTotal, hidden.length);
  assert.deepEqual(names.sort(), visible.sort());
  assert.equal(new Set(names).size, visible.length);
  assert.equal(tracked.opens, 1);
  assert.equal(tracked.active, 0);
});

test('página inteira oculta mantém cursor sem tentar preencher com varredura ilimitada', async t => {
  const f = await fixture(t);
  await files(f.root, ['.env.a', '.env.b', '.env.c']);
  const tracked = trackedFs();
  const tree = f.tree({ pageSize: 2, fs: tracked.fs });
  const first = await tree.listDirectory();
  assert.equal(first.ok, true);
  assert.deepEqual(first.entries, []);
  assert.equal(first.hiddenCount, 2);
  assert.equal(first.done, false);
  assert.equal(tracked.reads, 2);
  const second = await tree.listDirectory({ cursor: first.cursor });
  assert.equal(second.hiddenCount, 1);
  assert.equal(second.done, true);
});

test('rejeita absolutos, traversal, ADS, device, drive-relative, NUL, tipos e limite', async t => {
  const f = await fixture(t);
  const tracked = trackedFs();
  const tree = f.tree({ fs: tracked.fs });
  const invalid = [
    '..', '.', '../outside', 'a/../outside', './a', 'a/./b', 'a\\..\\b',
    f.root, '/etc', '\\root', 'C:\\Windows', 'C:/Windows', 'C:Windows',
    '\\\\server\\share', '//server/share', '\\\\?\\C:\\Windows', '\\\\.\\C:',
    'arquivo.txt:stream', 'file:///root', 'a\0b', 'x'.repeat(4097),
    'pasta.', 'pasta ', 'CON', 'aux.txt', 'a\nb', null, undefined, 42, true, [], {}
  ];
  for (const relativePath of invalid) {
    assertFailure(await tree.listDirectory({ relativePath }), 'INVALID_PATH', [f.container]);
  }
  assert.equal(tracked.lstats.length, 0);
  assert.equal(tracked.opens, 0);
});

test('rejeita schemas extras, objetos não simples, símbolos e accessors sem invocá-los', async t => {
  const f = await fixture(t);
  const tree = f.tree();
  const getter = Object.defineProperty({}, 'relativePath', {
    enumerable: true, get() { throw new Error('Getter não deve ser executado.'); }
  });
  const invalid = [null, [], 'root', 42, new Date(), Object.create({}), getter,
    { root: f.root }, { relativePath: '', preview: true }, { relativePath: '', pageSize: 1000 },
    { relativePath: '', path: f.root }, { relativePath: '', [Symbol('extra')]: true }];
  for (const options of invalid) assertFailure(await tree.listDirectory(options), 'INVALID_REQUEST');
  assert.equal((await tree.listDirectory(Object.create(null))).ok, true);
});

test('inexistente e arquivo como diretório têm erros sanitizados específicos', async t => {
  const f = await fixture(t);
  await files(f.root, ['arquivo.txt']);
  const tree = f.tree();
  const unavailable = await tree.listDirectory({ relativePath: 'nao-existe' });
  assertFailure(unavailable, 'ENOENT', [f.root, f.container]);
  assert.equal(unavailable.error.message, 'Indisponível.');
  assertFailure(await tree.listDirectory({ relativePath: 'arquivo.txt' }), 'ENOTDIR', [f.root]);
  assertFailure(await tree.listDirectory({ relativePath: 'arquivo.txt/filho' }), 'ENOTDIR', [f.root]);
});

test('filtra segredos e pastas sensíveis na listagem e bloqueia acesso direto e descendentes', async t => {
  const f = await fixture(t);
  const sensitive = [
    '.env', '.env.local', '.ENV.production', 'id_rsa', 'id_rsa.pub', 'id_ed25519',
    'id_ed25519_sk', 'id_ecdsa', 'id_dsa', '.credentials', 'credentials', 'credentials.json',
    'secrets', 'secrets.yaml', '.secrets', 'cert.pem', 'private.KEY', 'cert.pfx', 'cert.p12',
    '.git', '.qoder', 'electron-user-data'
  ];
  const directories = new Set(['credentials', 'secrets', '.git', '.qoder', 'electron-user-data']);
  for (const name of sensitive) {
    if (directories.has(name)) await fs.mkdir(path.join(f.root, name));
    else await files(f.root, [name]);
  }
  await files(f.root, ['normal.txt']);
  await fs.mkdir(path.join(f.root, 'public'));
  const tracked = trackedFs();
  const tree = f.tree({ fs: tracked.fs });
  const result = await tree.listDirectory();
  assert.deepEqual(result.entries.map(entry => entry.name), ['public', 'normal.txt']);
  assert.equal(result.hiddenCount, sensitive.length);
  const before = tracked.lstats.length;
  for (const relativePath of [...sensitive, '.env/filho', '.git/objects', 'public/secrets/config']) {
    assertFailure(await tree.listDirectory({ relativePath }), 'ACCESS_BLOCKED', [f.container]);
  }
  assert.equal(tracked.lstats.length, before, 'Segredos devem ser bloqueados antes de qualquer lookup.');
});

test('alias canônico para pasta sensível é bloqueado antes de opendir', async t => {
  const f = await fixture(t);
  await fs.mkdir(path.join(f.root, 'alias'));
  await fs.mkdir(path.join(f.root, 'credentials'));
  let opens = 0;
  const tree = f.tree({ fs: adapter({
    realpath: absolutePath => pathKey(absolutePath) === pathKey(path.join(f.root, 'alias')) ?
      Promise.resolve(path.join(f.root, 'credentials')) : fs.realpath(absolutePath),
    opendir() { opens += 1; throw new Error('Alias sensível não deve ser aberto.'); }
  }) });
  assertFailure(await tree.listDirectory({ relativePath: 'alias' }), 'ACCESS_BLOCKED',
    [path.join(f.root, 'credentials'), f.container]);
  assert.equal(opens, 0);
});

test('alias físico externo ao root de teste nunca é aberto nem revela destino', async t => {
  const f = await fixture(t);
  const outside = path.join(f.container, 'outside');
  await fs.mkdir(outside);
  await fs.mkdir(path.join(f.root, 'alias'));
  const tree = f.tree({ fs: adapter({
    realpath: absolutePath => pathKey(absolutePath) === pathKey(path.join(f.root, 'alias')) ?
      Promise.resolve(outside) : fs.realpath(absolutePath),
    opendir() { throw new Error('Alias externo não deve ser aberto.'); }
  }) });
  assertFailure(await tree.listDirectory({ relativePath: 'alias' }), 'ACCESS_BLOCKED', [outside]);
});

test('links/junctions externos, internos e quebrados são metadata bloqueada, nunca seguidos', async t => {
  const f = await fixture(t);
  const outside = path.join(f.container, 'outside');
  const internal = path.join(f.root, 'internal-target');
  const missing = path.join(f.container, 'missing-target');
  await fs.mkdir(outside);
  await fs.mkdir(internal);
  await files(outside, ['outside-only.txt']);
  await files(internal, ['inside-only.txt']);
  for (const [name, target] of [['external-link', outside], ['internal-link', internal], ['broken-link', missing]]) {
    if (!await f.link(target, path.join(f.root, name))) return;
  }
  const tracked = trackedFs();
  const tree = f.tree({ fs: tracked.fs });
  const page = await tree.listDirectory();
  assert.equal(page.ok, true);
  for (const name of ['external-link', 'internal-link', 'broken-link']) {
    const entry = page.entries.find(item => item.name === name);
    assert.deepEqual(entry, {
      name, relativePath: name, path: path.join(f.root, name), kind: 'link', blocked: true
    });
    assertFailure(await tree.listDirectory({ relativePath: name }), 'ACCESS_BLOCKED', [outside, missing]);
    assertFailure(await tree.listDirectory({ relativePath: `${name}/filho` }), 'ACCESS_BLOCKED', [outside, missing]);
  }
  assert.ok(!JSON.stringify(page).includes(outside));
  assert.ok(!JSON.stringify(page).includes('outside-only.txt'));
  assert.ok(!JSON.stringify(page).includes('inside-only.txt'));
  assert.equal(tracked.opens, 1);
  assert.equal(await fs.readFile(path.join(outside, 'outside-only.txt'), 'utf8'), 'fixture');
});

test('raiz symlink/junction é rejeitada sem expor o destino', async t => {
  const f = await fixture(t);
  const alias = path.join(f.container, 'root-alias');
  if (!await f.link(f.root, alias)) return;
  const tree = f.tree({ root: alias });
  assertFailure(await tree.getRoot(), 'ACCESS_BLOCKED', [f.root]);
  assertFailure(await tree.listDirectory(), 'ACCESS_BLOCKED', [f.root]);
});

test('raiz através de ancestral symlink/junction também é rejeitada', async t => {
  const f = await fixture(t);
  const alias = path.join(f.container, 'parent-alias');
  await fs.mkdir(path.join(f.root, 'child'));
  if (!await f.link(f.root, alias)) return;
  const tree = f.tree({ root: path.join(alias, 'child') });
  assertFailure(await tree.getRoot(), 'ACCESS_BLOCKED', [f.root]);
});

test('raiz inexistente, arquivo como raiz e raiz sensível são rejeitados', async t => {
  const f = await fixture(t);
  await files(f.root, ['arquivo.txt']);
  await fs.mkdir(path.join(f.container, '.qoder'));
  const missing = f.tree({ root: path.join(f.container, 'missing-root') });
  assertFailure(await missing.getRoot(), 'ENOENT', [f.container]);
  assertFailure(await missing.listDirectory(), 'ENOENT', [f.container]);
  assertFailure(await f.tree({ root: path.join(f.root, 'arquivo.txt') }).getRoot(), 'ENOTDIR');
  assertFailure(await f.tree({ root: path.join(f.container, '.qoder') }).getRoot(), 'ACCESS_BLOCKED');
});

test('cursor inválido ou desconhecido não abre leitores', async t => {
  const f = await fixture(t);
  const tracked = trackedFs();
  const tree = f.tree({ fs: tracked.fs });
  for (const cursor of ['', 'not-a-token', '../outside', f.root, 42, undefined, {}, [], true]) {
    assertFailure(await tree.listDirectory({ cursor }), 'CURSOR_INVALID', [f.container]);
  }
  assertFailure(await tree.listDirectory({ cursor: randomUUID() }), 'CURSOR_EXPIRED');
  assert.equal(tracked.opens, 0);
});

test('path mismatch não consome cursor válido', async t => {
  const f = await fixture(t);
  await fs.mkdir(path.join(f.root, 'a'));
  await fs.mkdir(path.join(f.root, 'b'));
  await files(path.join(f.root, 'a'), ['1.txt', '2.txt']);
  const tree = f.tree({ pageSize: 1 });
  const first = await tree.listDirectory({ relativePath: 'a' });
  assertFailure(await tree.listDirectory({ relativePath: 'b', cursor: first.cursor }), 'CURSOR_MISMATCH');
  const next = await tree.listDirectory({ relativePath: 'a', cursor: first.cursor });
  assert.equal(next.ok, true);
  assert.notEqual(next.entries[0].name, first.entries[0].name);
});

test('cursor concorrente é rejeitado sem fechar ou consumir o leitor ativo', async t => {
  const f = await fixture(t);
  await files(f.root, ['1.txt', '2.txt', '3.txt']);
  const started = deferred();
  const release = deferred();
  const tracked = trackedFs({ beforeRead: async count => {
    if (count === 2) { started.resolve(); await release.promise; }
  } });
  const tree = f.tree({ pageSize: 1, fs: tracked.fs });
  const first = await tree.listDirectory();
  const pending = tree.listDirectory({ cursor: first.cursor });
  try {
    await deadline(started.promise);
    assertFailure(await tree.listDirectory({ cursor: first.cursor }), 'CURSOR_IN_USE');
    assert.equal(tracked.closes, 0);
  } finally {
    release.resolve();
  }
  const next = await deadline(pending);
  assert.equal(next.ok, true);
  assert.notEqual(next.cursor, first.cursor);
  assertFailure(await tree.listDirectory({ cursor: first.cursor }), 'CURSOR_EXPIRED');
});

test('nova listagem do mesmo path fecha leitor anterior, inclusive com separadores diferentes', async t => {
  const f = await fixture(t);
  await fs.mkdir(path.join(f.root, 'pasta', 'sub'), { recursive: true });
  await files(path.join(f.root, 'pasta', 'sub'), ['1.txt', '2.txt']);
  const tracked = trackedFs();
  const tree = f.tree({ pageSize: 1, fs: tracked.fs });
  const first = await tree.listDirectory({ relativePath: 'pasta/sub' });
  const restarted = await tree.listDirectory({ relativePath: 'pasta\\sub/' });
  assert.equal(restarted.ok, true);
  assert.equal(tracked.opens, 2);
  assert.equal(tracked.closes, 1);
  assert.equal(tracked.active, 1);
  assertFailure(await tree.listDirectory({ relativePath: 'pasta/sub', cursor: first.cursor }), 'CURSOR_EXPIRED');
});

test('reinício durante leitura aguarda fechamento seguro e invalida resposta antiga', async t => {
  const f = await fixture(t);
  await files(f.root, ['1.txt', '2.txt', '3.txt']);
  const started = deferred();
  const release = deferred();
  const tracked = trackedFs({ beforeRead: async count => {
    if (count === 2) { started.resolve(); await release.promise; }
  } });
  const tree = f.tree({ pageSize: 1, fs: tracked.fs });
  const first = await tree.listDirectory();
  const pending = tree.listDirectory({ cursor: first.cursor });
  let restarted;
  try {
    await deadline(started.promise);
    restarted = tree.listDirectory();
    await new Promise(resolve => setImmediate(resolve));
  } finally {
    release.resolve();
  }
  assertFailure(await deadline(pending), 'CURSOR_EXPIRED');
  assert.equal((await deadline(restarted)).ok, true);
  assert.equal(tracked.opens, 2);
  assert.equal(tracked.closes, 1);
  assert.equal(tracked.peak, 1);
});

test('no Windows, reiniciar com outra capitalização também fecha o mesmo diretório', async t => {
  if (process.platform !== 'win32') { t.skip('Semântica de caminhos sem distinção de caixa do Windows.'); return; }
  const f = await fixture(t);
  await fs.mkdir(path.join(f.root, 'Pasta'));
  await files(path.join(f.root, 'Pasta'), ['1.txt', '2.txt']);
  const tracked = trackedFs();
  const tree = f.tree({ pageSize: 1, fs: tracked.fs });
  const first = await tree.listDirectory({ relativePath: 'Pasta' });
  assert.equal((await tree.listDirectory({ relativePath: 'pasta' })).ok, true);
  assert.equal(tracked.closes, 1);
  assertFailure(await tree.listDirectory({ relativePath: 'Pasta', cursor: first.cursor }), 'CURSOR_EXPIRED');
});

test('limite de leitores inclui reservas concorrentes e close fecha todos', async t => {
  const f = await fixture(t);
  for (const name of ['a', 'b', 'c']) {
    await fs.mkdir(path.join(f.root, name));
    await files(path.join(f.root, name), ['1.txt', '2.txt']);
  }
  const tracked = trackedFs();
  const tree = f.tree({ pageSize: 1, maxReaders: 2, fs: tracked.fs });
  const results = await Promise.all(['a', 'b', 'c'].map(relativePath => tree.listDirectory({ relativePath })));
  assert.equal(results.filter(result => result.ok).length, 2);
  assertFailure(results.find(result => !result.ok), 'TOO_MANY_READERS');
  assert.equal(tracked.opens, 2);
  assert.equal(tracked.peak, 2);
  assert.equal((await tree.listDirectory({ relativePath: 'a' })).ok, true);
  assert.equal(tracked.active, 2);
  assert.equal(tracked.peak, 2);
  await tree.close();
  assert.equal(tracked.active, 0);
  assert.equal(tracked.opens, tracked.closes);
  await tree.close();
  assertFailure(await tree.getRoot(), 'CLOSED');
  assertFailure(await tree.listDirectory(), 'CLOSED');
});

test('cursores expiram com timer unref e fechamento real, mensagem orienta atualizar', async t => {
  const f = await fixture(t);
  await files(f.root, ['1.txt', '2.txt']);
  const closed = deferred();
  const tracked = trackedFs({ afterClose: () => closed.resolve() });
  const tree = f.tree({ pageSize: 1, readerTimeoutMs: 500, fs: tracked.fs });
  const first = await tree.listDirectory();
  assert.equal(first.ok, true);
  for (const reader of tree._readers) assert.equal(reader.timer.hasRef(), false);
  await deadline(closed.promise);
  assert.equal(tracked.active, 0);
  assert.equal(tracked.closes, 1);
  const expired = await tree.listDirectory({ cursor: first.cursor });
  assertFailure(expired, 'CURSOR_EXPIRED');
  assert.match(expired.error.message, /Atualize/);
  assert.equal((await tree.listDirectory()).ok, true);
});

test('close durante read pendente cancela a página e aguarda o handle fechar', async t => {
  const f = await fixture(t);
  await files(f.root, ['1.txt', '2.txt']);
  const started = deferred();
  const release = deferred();
  const tracked = trackedFs({ beforeRead: async count => {
    if (count === 2) { started.resolve(); await release.promise; }
  } });
  const tree = f.tree({ pageSize: 1, fs: tracked.fs });
  const first = await tree.listDirectory();
  const pending = tree.listDirectory({ cursor: first.cursor });
  let closing;
  try {
    await deadline(started.promise);
    closing = tree.close();
  } finally {
    release.resolve();
  }
  assertFailure(await deadline(pending), 'CLOSED');
  await deadline(closing);
  assert.equal(tracked.active, 0);
  assert.equal(tracked.closes, 1);
});

test('revalida componentes antes de retomar: diretório substituído por junction é bloqueado', async t => {
  const f = await fixture(t);
  const sub = path.join(f.root, 'sub');
  const outside = path.join(f.container, 'outside');
  await fs.mkdir(sub);
  await fs.mkdir(outside);
  await files(sub, ['1.txt', '2.txt']);
  await files(outside, ['outside-only.txt']);
  const tracked = trackedFs();
  const tree = f.tree({ pageSize: 1, fs: tracked.fs });
  const first = await tree.listDirectory({ relativePath: 'sub' });
  assert.equal(first.ok, true);
  await fs.rename(sub, path.join(f.root, 'old-sub'));
  if (!await f.link(outside, sub)) return;
  const readsBefore = tracked.reads;
  assertFailure(await tree.listDirectory({ relativePath: 'sub', cursor: first.cursor }), 'ACCESS_BLOCKED', [outside]);
  assert.equal(tracked.reads, readsBefore);
  assert.equal(tracked.closes, 1);
});

test('revalida identidade da raiz e do diretório, não apenas confinamento textual', async t => {
  const f = await fixture(t);
  const sub = path.join(f.root, 'sub');
  await fs.mkdir(sub);
  await files(sub, ['1.txt', '2.txt']);
  const tree = f.tree({ pageSize: 1 });
  const first = await tree.listDirectory({ relativePath: 'sub' });
  await fs.rename(sub, path.join(f.root, 'old-sub'));
  await fs.mkdir(sub);
  assertFailure(await tree.listDirectory({ relativePath: 'sub', cursor: first.cursor }), 'ACCESS_BLOCKED');
  await fs.rename(f.root, path.join(f.container, 'old-root'));
  await fs.mkdir(f.root);
  assertFailure(await tree.getRoot(), 'ACCESS_BLOCKED');
});

test('revalida depois de opendir e não lê handle se o caminho virar link', async t => {
  const f = await fixture(t);
  const sub = path.join(f.root, 'sub');
  const outside = path.join(f.container, 'outside');
  await fs.mkdir(sub);
  await fs.mkdir(outside);
  let replaced = false;
  let reads = 0;
  let closes = 0;
  const tree = f.tree({ fs: adapter({
    async lstat(absolutePath) {
      if (replaced && pathKey(absolutePath) === pathKey(sub)) {
        return { isSymbolicLink: () => true, isDirectory: () => true };
      }
      return fs.lstat(absolutePath);
    },
    async opendir() {
      replaced = true;
      return { read() { reads += 1; throw new Error('Handle inseguro não deve ser lido.'); },
        async close() { closes += 1; } };
    }
  }) });
  assertFailure(await tree.listDirectory({ relativePath: 'sub' }), 'ACCESS_BLOCKED', [outside]);
  assert.equal(reads, 0);
  assert.equal(closes, 1);
});

test('EACCES e EPERM injetados em lstat, realpath, opendir e read são sanitizados', async t => {
  const f = await fixture(t);
  const outside = path.join(f.container, 'outside-private-target');
  for (const code of ['EACCES', 'EPERM']) {
    for (const method of ['lstat', 'realpath', 'opendir', 'read']) {
      const denied = () => { throw Object.assign(new Error(`raw ${outside}`), { code, path: outside }); };
      let closes = 0;
      const overrides = method === 'read' ? {
        async opendir() { return { read: denied, async close() { closes += 1; } }; }
      } : { [method]: denied };
      const tree = f.tree({ fs: adapter(overrides) });
      const result = await tree.listDirectory();
      assertFailure(result, 'EACCES', [outside, 'raw', f.container]);
      assert.equal(result.error.message, 'Acesso negado.');
      if (method === 'read') assert.equal(closes, 1);
      if (method === 'lstat' || method === 'realpath') {
        assertFailure(await tree.getRoot(), 'EACCES', [outside]);
      }
    }
  }
});

test('outros erros de FS têm código seguro, sem stack, paths ou mensagem raw', async t => {
  const f = await fixture(t);
  const tree = f.tree({ fs: adapter({
    opendir() { throw Object.assign(new Error(`raw ${f.container}`), { code: 'EIO', path: f.container }); }
  }) });
  assertFailure(await tree.listDirectory(), 'FS_ERROR', [f.container, 'raw', 'stack']);
});

test('falha conhecida de close é sanitizada e o handle continua rastreado para nova tentativa', async t => {
  const f = await fixture(t);
  let closes = 0;
  const tree = f.tree({ fs: adapter({
    async opendir() {
      return { async read() { return null; }, async close() {
        closes += 1;
        if (closes === 1) throw Object.assign(new Error(`raw ${f.container}`), { code: 'EIO' });
      } };
    }
  }) });
  assertFailure(await tree.listDirectory(), 'FS_ERROR', [f.container, 'raw']);
  await tree.close();
  assert.equal(closes, 2);
});

test('erros de programação não são escondidos como falhas de acesso', async t => {
  const f = await fixture(t);
  const bug = new TypeError('Bug do adaptador.');
  const tree = f.tree({ fs: adapter({ opendir() { throw bug; } }) });
  await assert.rejects(tree.listDirectory(), error => error === bug);
  const plainBug = new Error('Bug sem errno.');
  await assert.rejects(f.tree({ fs: adapter({ lstat() { throw plainBug; } }) }).getRoot(),
    error => error === plainBug);
  let closes = 0;
  const badDirent = f.tree({ fs: adapter({ async opendir() {
    return { async read() { return { name: 123 }; }, async close() { closes += 1; } };
  } }) });
  await assert.rejects(badDirent.listDirectory(), TypeError);
  assert.equal(closes, 1);
});

test('Dirent other e nomes inseguros: metadata limitada, sem interpretar paths de filhos', async t => {
  const f = await fixture(t);
  const values = [
    { name: 'pipe', isSymbolicLink: () => false, isDirectory: () => false, isFile: () => false },
    ...['../outside', 'a/b', 'a\\b', 'file:stream', '.env.local'].map(name => ({ name }))
  ];
  const tree = f.tree({ fs: adapter({ async opendir() {
    let index = 0;
    return { async read() { return values[index++] ?? null; }, async close() {} };
  } }) });
  const page = await tree.listDirectory();
  assert.equal(page.ok, true);
  assert.deepEqual(page.entries, [{ name: 'pipe', relativePath: 'pipe', path: path.join(f.root, 'pipe'),
    kind: 'other', blocked: true }]);
  assert.equal(page.hiddenCount, 5);
  assert.equal(page.done, true);
});

test('constructor exige raiz absoluta do principal e limites bounded sem fallback de raiz', async t => {
  const f = await fixture(t);
  for (const root of [undefined, '', 'relative/root', 'C:relative', null, 42, `${f.root}\0`]) {
    assert.throws(() => new FilesystemTree({ root }), TypeError);
  }
  for (const pageSize of [0, 201, 1.5, '200']) {
    assert.throws(() => new FilesystemTree({ root: f.root, pageSize }), RangeError);
  }
  for (const maxReaders of [0, 9, 1.5]) {
    assert.throws(() => new FilesystemTree({ root: f.root, maxReaders }), RangeError);
  }
  for (const readerTimeoutMs of [0, 120001, 1.5]) {
    assert.throws(() => new FilesystemTree({ root: f.root, readerTimeoutMs }), RangeError);
  }
  assert.throws(() => new FilesystemTree({ root: f.root, fs: {} }), TypeError);
});
