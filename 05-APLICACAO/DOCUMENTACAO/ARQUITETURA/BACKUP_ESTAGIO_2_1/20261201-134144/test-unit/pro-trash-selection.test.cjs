'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const APP_DIR = path.resolve(__dirname, '..', '..');
const SHELL_SOURCE = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'pro-shell.js'), 'utf8');
const CSS = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'pro.css'), 'utf8');

const ID_A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const ID_B = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const ID_C = 'cccccccccccccccccccccccc';
const ID_D = 'dddddddddddddddddddddddd';
const ID_DELETED = 'eeeeeeeeeeeeeeeeeeeeeeee';

const clone = (value) => JSON.parse(JSON.stringify(value));

function makeEntries() {
  return [
    { id: ID_A, name: 'a.pdf', extension: 'pdf', category: 'Documentos', originalPath: 'lixeira/a.pdf', size: 100, movedAt: '2026-11-29T10:00:00.000Z', state: 'stored' },
    { id: ID_B, name: 'b.pdf', extension: 'pdf', category: 'Documentos', originalPath: 'lixeira/b.pdf', size: 200, movedAt: '2026-11-29T11:00:00.000Z', state: 'stored' },
    { id: ID_C, name: 'c.txt', extension: 'txt', category: 'Outros', originalPath: 'lixeira/c.txt', size: 300, movedAt: '2026-11-29T12:00:00.000Z', state: 'stored' },
    { id: ID_D, name: 'd.png', extension: 'png', category: 'Imagens', originalPath: 'lixeira/d.png', size: 400, movedAt: '2026-11-29T13:00:00.000Z', state: 'stored' },
    { id: ID_DELETED, name: 'excluido.pdf', extension: 'pdf', category: 'Documentos', originalPath: 'lixeira/excluido.pdf', size: 500, movedAt: '2026-11-29T14:00:00.000Z', state: 'deleted' }
  ];
}

function statsOf(entries) {
  const categories = {};
  let bytes = 0;
  for (const entry of entries) {
    bytes += Number(entry.size) || 0;
    categories[entry.category] = (categories[entry.category] || 0) + 1;
  }
  return {
    total: entries.length,
    bytes,
    lastCleanup: null,
    categories: Object.entries(categories).map(([name, count]) => ({ name, count }))
  };
}

class NodeStub {
  constructor(id) {
    this.id = id;
    this._html = '';
    this._text = '';
    this.disabled = false;
    this.checked = false;
    this.dataset = {};
    this.attributes = {};
    this._classes = new Set();
    this.classList = {
      add: (...names) => names.forEach((name) => this._classes.add(name)),
      remove: (...names) => names.forEach((name) => this._classes.delete(name)),
      contains: (name) => this._classes.has(name),
      toggle: (name, force) => {
        const next = force === undefined ? !this._classes.has(name) : Boolean(force);
        if (next) this._classes.add(name);
        else this._classes.delete(name);
        return next;
      }
    };
  }

  get textContent() { return this._text; }
  set textContent(value) { this._text = String(value); this._html = ''; }

  get innerHTML() { return this._html; }
  set innerHTML(value) {
    this._html = String(value);
    this._text = this._html.replace(/<[^>]*>/g, '');
  }

  setAttribute(key, value) { this.attributes[key] = String(value); }
  getAttribute(key) { return Object.hasOwn(this.attributes, key) ? this.attributes[key] : null; }
  focus() {}
}

function boot(options = {}) {
  let stored = clone(options.entries || makeEntries()).filter((entry) => entry.state === 'stored');
  const calls = [];
  const failRestore = new Set(options.failRestore || []);
  const failDelete = new Set(options.failDelete || []);
  const ids = [
    'proTrashList', 'proTrashDetails', 'proTrashSelectAll', 'proTrashRestoreSelected',
    'proTrashDeleteSelected', 'proTrashSelectionCount', 'proToast', 'proTrashTotal',
    'proTrashBytes', 'proTrashLastCleanup', 'proTrashCategories'
  ];
  const elements = new Map(ids.map((id) => [id, new NodeStub(id)]));
  const bridge = {
    trashList: async () => {
      calls.push(['trashList']);
      return { entries: clone(stored), total: stored.length, stats: statsOf(stored) };
    },
    trashStats: async () => statsOf(stored),
    trashRestore: async (input) => {
      const restored = [];
      const failed = [];
      for (const id of input.ids) {
        const entry = stored.find((item) => item.id === id);
        if (!entry || failRestore.has(id)) {
          failed.push({ id, reason: failRestore.has(id) ? 'falha simulada' : 'Item não encontrado na lixeira' });
          continue;
        }
        restored.push({ id, name: entry.name, path: entry.originalPath, renamed: false });
        stored = stored.filter((item) => item.id !== id);
      }
      calls.push(['trashRestore', clone(input), clone(restored), clone(failed)]);
      return { restored, failed, conflicts: [], stats: statsOf(stored) };
    },
    trashDelete: async (input) => {
      const deleted = [];
      const failed = [];
      for (const id of input.ids) {
        const entry = stored.find((item) => item.id === id);
        if (!entry || failDelete.has(id)) {
          failed.push({ id, reason: failDelete.has(id) ? 'falha simulada' : 'Item não encontrado na lixeira' });
          continue;
        }
        deleted.push({ id, name: entry.name, size: entry.size });
        stored = stored.filter((item) => item.id !== id);
      }
      calls.push(['trashDelete', clone(input), clone(deleted), clone(failed)]);
      return { deleted, failed, stats: statsOf(stored) };
    }
  };
  const context = vm.createContext({
    window: { orion: bridge },
    document: { getElementById: (id) => elements.get(id) || null, readyState: 'complete' },
    setTimeout,
    clearTimeout,
    console
  });
  context.__ORION_PRO_NO_BOOT__ = true;
  vm.runInContext(SHELL_SOURCE, context);
  const api = context.__ORION_PRO_TEST__.trash;
  api.setConfirm(false);
  api.setToastNode(elements.get('proToast'));
  api.state.allEntries = clone(stored);
  api.state.entries = clone(stored);
  api.render();
  const el = (id) => elements.get(id);
  return {
    api,
    calls,
    el,
    failRestore,
    failDelete,
    store: () => clone(stored),
    html: (id) => el(id).innerHTML,
    toast: () => el('proToast').textContent
  };
}

const asSet = (values) => [...values].sort();

test('cenário 1 — seleciona um único arquivo pelo ID estável', () => {
  const app = boot();
  assert.equal(app.el('proTrashRestoreSelected').disabled, true);
  assert.equal(app.el('proTrashDeleteSelected').disabled, true);
  app.api.setSelection(ID_A, true);
  assert.deepEqual(asSet(app.api.selectedIds()), [ID_A]);
  assert.match(app.html('proTrashList'), new RegExp('data-trash-stored-id="' + ID_A + '" checked'));
  assert.equal(app.el('proTrashSelectionCount').textContent, '1 selecionado');
  assert.equal(app.el('proTrashRestoreSelected').disabled, false);
  assert.equal(app.el('proTrashDeleteSelected').disabled, false);
});

test('cenário 2 — selecionar todos marca apenas os arquivos visíveis e atualiza o botão', () => {
  const app = boot();
  assert.equal(app.el('proTrashSelectAll').textContent.trim(), 'Selecionar todos');
  app.api.toggleAll();
  assert.deepEqual(asSet(app.api.selectedIds()), asSet([ID_A, ID_B, ID_C, ID_D]));
  assert.equal(app.el('proTrashSelectAll').textContent.trim(), 'Desmarcar todos');
  assert.equal(app.el('proTrashSelectAll').getAttribute('aria-pressed'), 'true');
  assert.equal(app.el('proTrashSelectAll').classList.contains('active'), true);
  assert.equal(app.el('proTrashSelectionCount').textContent, '4 selecionados');
  assert.doesNotMatch(app.html('proTrashList'), new RegExp('data-trash-stored-id="' + ID_DELETED + '"'));
});

test('cenário 3 — desmarcar todos limpa o estado, o texto e as ações', () => {
  const app = boot();
  app.api.toggleAll();
  app.api.toggleAll();
  assert.deepEqual(asSet(app.api.selectedIds()), []);
  assert.equal(app.el('proTrashSelectAll').textContent.trim(), 'Selecionar todos');
  assert.equal(app.el('proTrashSelectAll').getAttribute('aria-pressed'), 'false');
  assert.equal(app.el('proTrashSelectionCount').textContent, '0 selecionados');
  assert.equal(app.el('proTrashRestoreSelected').disabled, true);
  assert.equal(app.el('proTrashDeleteSelected').disabled, true);
});

test('cenário 4 — seleção parcial seguida de selecionar todos', () => {
  const app = boot();
  app.api.setSelection(ID_A, true);
  assert.deepEqual(asSet(app.api.selectedIds()), [ID_A]);
  app.api.toggleAll();
  assert.deepEqual(asSet(app.api.selectedIds()), asSet([ID_A, ID_B, ID_C, ID_D]));
  assert.equal(app.el('proTrashSelectionCount').textContent, '4 selecionados');
  assert.equal(app.html('proTrashList').split(' checked').length - 1, 4);
});

test('cenário 5 — filtro por extensão limita selecionar todos aos arquivos exibidos', () => {
  const app = boot();
  app.api.setFilter('proTrashExtension', 'pdf');
  app.api.toggleAll();
  assert.deepEqual(asSet(app.api.selectedIds()), asSet([ID_A, ID_B]));
  assert.equal(app.el('proTrashSelectionCount').textContent, '2 selecionados');
  assert.doesNotMatch(app.html('proTrashList'), new RegExp('data-trash-stored-id="' + ID_C + '"'));
  assert.doesNotMatch(app.html('proTrashList'), new RegExp('data-trash-stored-id="' + ID_D + '"'));
});

test('cenário 6 — filtro por categoria limita selecionar todos aos arquivos exibidos', () => {
  const app = boot();
  app.api.setFilter('proTrashCategory', 'Imagens');
  app.api.toggleAll();
  assert.deepEqual(asSet(app.api.selectedIds()), [ID_D]);
  assert.equal(app.el('proTrashSelectionCount').textContent, '1 selecionado');
  assert.equal(app.el('proTrashRestoreSelected').disabled, false);
});

test('cenário 7 — alterar filtro remove seleção invisível e bloqueia ações fantasma', async () => {
  const app = boot();
  app.api.setSelection(ID_A, true);
  app.api.setSelection(ID_B, true);
  app.api.setFilter('proTrashExtension', 'txt');
  assert.deepEqual(asSet(app.api.selectedIds()), []);
  assert.equal(app.el('proTrashSelectionCount').textContent, '0 selecionados');
  assert.equal(app.el('proTrashRestoreSelected').disabled, true);
  assert.equal(app.el('proTrashDeleteSelected').disabled, true);
  await app.api.restore(app.api.selectedIds(), 'rename');
  await app.api.delete(app.api.selectedIds());
  assert.equal(app.calls.some((call) => call[0] === 'trashRestore' || call[0] === 'trashDelete'), false);
});

test('cenário 8 — restaura exatamente os arquivos selecionados e limpa a seleção', async () => {
  const app = boot();
  app.api.setSelection(ID_A, true);
  app.api.setSelection(ID_B, true);
  await app.api.restore(app.api.selectedIds(), 'rename');
  const restoreCall = app.calls.find((call) => call[0] === 'trashRestore');
  assert.ok(restoreCall);
  assert.deepEqual(asSet(restoreCall[1].ids), asSet([ID_A, ID_B]));
  assert.equal(restoreCall[1].confirmed, true);
  assert.deepEqual(asSet(app.store().map((entry) => entry.id)), asSet([ID_C, ID_D]));
  assert.deepEqual(asSet(app.api.selectedIds()), []);
  assert.match(app.toast(), /2 restaurado\(s\)/);
});

test('cenário 9 — exclui exatamente os arquivos selecionados e atualiza estatísticas', async () => {
  const app = boot();
  app.api.setSelection(ID_C, true);
  app.api.setSelection(ID_D, true);
  await app.api.delete(app.api.selectedIds());
  const deleteCall = app.calls.find((call) => call[0] === 'trashDelete');
  assert.ok(deleteCall);
  assert.deepEqual(asSet(deleteCall[1].ids), asSet([ID_C, ID_D]));
  assert.equal(deleteCall[1].confirmed, true);
  assert.deepEqual(asSet(app.store().map((entry) => entry.id)), asSet([ID_A, ID_B]));
  assert.equal(app.el('proTrashTotal').textContent, '2');
  assert.equal(app.el('proTrashSelectionCount').textContent, '0 selecionados');
});

test('cenário 10 — operações sem seleção não chamam o bridge', async () => {
  const app = boot();
  await app.api.restore([], 'rename');
  await app.api.delete([]);
  assert.equal(app.calls.some((call) => call[0] === 'trashRestore' || call[0] === 'trashDelete'), false);
  assert.match(app.toast(), /Selecione ao menos um arquivo visível/);
});

test('cenário 11 — lista vazia desabilita seleção e operações', () => {
  const app = boot({ entries: [] });
  assert.equal(app.el('proTrashSelectAll').disabled, true);
  assert.equal(app.el('proTrashRestoreSelected').disabled, true);
  assert.equal(app.el('proTrashDeleteSelected').disabled, true);
  assert.equal(app.el('proTrashSelectionCount').textContent, '0 selecionados');
  assert.match(app.html('proTrashList'), /Nenhum arquivo na lixeira/);
  app.api.toggleAll();
  assert.deepEqual(asSet(app.api.selectedIds()), []);
});

test('cenário 12 — a lista é recarregada após exclusão, sem registros removidos', async () => {
  const app = boot();
  app.api.setSelection(ID_A, true);
  await app.api.delete(app.api.selectedIds());
  assert.doesNotMatch(app.html('proTrashList'), new RegExp('data-trash-stored-id="' + ID_A + '"'));
  for (const id of [ID_B, ID_C, ID_D]) {
    assert.match(app.html('proTrashList'), new RegExp('data-trash-stored-id="' + id + '"'));
  }
  assert.equal(app.el('proTrashSelectionCount').textContent, '0 selecionados');
});

test('cenário 13 — falha parcial na restauração preserva registro, seleção e informa o nome', async () => {
  const app = boot({ failRestore: [ID_A] });
  app.api.setSelection(ID_A, true);
  app.api.setSelection(ID_B, true);
  await app.api.restore(app.api.selectedIds(), 'rename');
  assert.deepEqual(asSet(app.api.selectedIds()), [ID_A]);
  assert.ok(app.store().some((entry) => entry.id === ID_A && entry.state === 'stored'));
  assert.match(app.html('proTrashList'), new RegExp('data-trash-stored-id="' + ID_A + '" checked'));
  assert.match(app.toast(), /a\.pdf: falha simulada/);
});

test('cenário 14 — nenhuma operação afeta arquivos não selecionados', async () => {
  const app = boot();
  app.api.setSelection(ID_B, true);
  await app.api.delete(app.api.selectedIds());
  const deleteCall = app.calls.find((call) => call[0] === 'trashDelete');
  assert.deepEqual(deleteCall[1].ids, [ID_B]);
  assert.deepEqual(asSet(app.store().map((entry) => entry.id)), asSet([ID_A, ID_C, ID_D]));
  assert.deepEqual(asSet(app.api.selectedIds()), []);
});

test('ícones vetoriais seguem o padrão PRO e a lixeira usa ações distintas', () => {
  const app = boot();
  const icons = app.api.icons;
  for (const name of ['trash', 'trashDelete', 'restore', 'selectAll', 'selectAllOn', 'back']) {
    assert.match(icons[name], /^<svg viewBox="0 0 24 24" aria-hidden="true">/);
    assert.doesNotMatch(icons[name], /fill=|[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
    assert.ok(/^[\x00-\x7F]+$/.test(icons[name]), name + ' contém caracteres não ASCII');
  }
  const manager = app.api.manager();
  assert.match(manager, /<h2 id="proSettingsCategoryTitle"><svg /);
  assert.match(manager, /id="proTrashSelectAll" aria-pressed="false"/);
  assert.match(manager, /id="proTrashRestoreSelected" disabled/);
  assert.match(manager, /id="proTrashDeleteSelected" disabled/);
  for (const svg of [icons.trash, icons.restore, icons.trashDelete, icons.selectAll, icons.back]) {
    assert.ok(manager.includes(svg));
  }
});

test('CSS padroniza traço, contraste, foco e estados de seleção', () => {
  assert.match(CSS, /\.pro-btn svg \{[^}]*width:\s*15px;[^}]*height:\s*15px;[^}]*fill:\s*none;[^}]*stroke:\s*currentColor;[^}]*stroke-width:\s*1\.7/);
  assert.match(CSS, /\.pro-settings-page-head h2 svg \{[^}]*stroke:\s*currentColor/);
  assert.match(CSS, /\.pro-btn\[aria-pressed="true"\]/);
  assert.match(CSS, /\.pro-btn:disabled \{[^}]*opacity:\s*\.45;[^}]*cursor:\s*not-allowed/);
  assert.match(CSS, /\.pro-trash-row\.is-selected \{[^}]*border-color:[^}]*background:/);
  assert.match(CSS, /\.pro-trash-selection-count \{[^}]*color:\s*var\(--pro-dim\)/);
  assert.match(CSS, /\.pro-trash-row input\[type="checkbox"\] \{[^}]*accent-color:\s*var\(--pro-accent\)/);
  assert.doesNotMatch(CSS, /fill:\s*#000/i);
});
