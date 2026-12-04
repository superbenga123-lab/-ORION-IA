'use strict';

// Validação estrutural da interface sem abrir o Electron:
// todo id referenciado pelo renderer existe no HTML, não há ids duplicados
// e as classes introduzidas pela view Pastas possuem estilo declarado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP_DIR = path.resolve(__dirname, '..', '..');
const html = fs.readFileSync(path.join(APP_DIR, 'index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(APP_DIR, 'renderer.js'), 'utf8');
const css = fs.readFileSync(path.join(APP_DIR, 'styles.css'), 'utf8');

test('todos os ids usados pelo renderer existem no HTML', () => {
  const declared = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  const dynamic = [...renderer.matchAll(/\.id\s*=\s*'([^']+)'/g)].map(match => match[1]);
  const referenced = [...renderer.matchAll(/\$\('([^']+)'\)/g)].map(match => match[1]);
  const missing = [...new Set(referenced)].filter(id => !declared.includes(id) && !dynamic.includes(id));
  assert.deepEqual(missing, [], 'ids referenciados e ausentes no HTML');
});

test('o HTML não declara ids duplicados', () => {
  const declared = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  const duplicates = declared.filter((id, index) => declared.indexOf(id) !== index);
  assert.deepEqual([...new Set(duplicates)], []);
});

test('a view Pastas, o indicador de escopo e o modal destrutivo estão presentes', () => {
  for (const needle of [
    'data-view="folders"', 'id="foldersView"', 'id="folderScope"',
    'id="folderList"', 'id="chooseFoldersBtn"', 'id="activateFoldersBtn"',
    'id="persistFoldersToggle"', 'id="destructiveModal"', 'id="destructiveForm"',
    'id="confirmDestructiveBtn"'
  ]) {
    assert.equal(html.includes(needle), true, needle);
  }
});

test('as classes da view Pastas possuem estilo declarado', () => {
  for (const className of [
    'folder-toolbar', 'folder-list', 'folder-entry', 'folder-entry-head',
    'folder-entry-path', 'folder-entry-meta', 'folder-permissions',
    'folder-entry-actions', 'folder-badge', 'folder-actions', 'folder-field',
    'folder-scope', 'folder-persist', 'destructive-form', 'destructive-modal'
  ]) {
    assert.equal(css.includes('.' + className), true, className);
  }
});

test('o renderer conecta todos os controles da view Pastas', () => {
  for (const needle of [
    "chooseFoldersBtn').addEventListener('click', chooseFolders",
    "refreshFoldersBtn').addEventListener('click'",
    "activateFoldersBtn').addEventListener('click', activateFolders",
    "persistFoldersToggle').addEventListener('change'",
    "folderList').addEventListener('change', handleFolderChange",
    "folderList').addEventListener('click', handleFolderAction",
    "destructiveForm').addEventListener('submit', submitDestructivePlan",
    "confirmDestructiveBtn').addEventListener('click', confirmDestructivePlan",
    'folders.onChanged('
  ]) {
    assert.equal(renderer.includes(needle), true, needle);
  }
});
