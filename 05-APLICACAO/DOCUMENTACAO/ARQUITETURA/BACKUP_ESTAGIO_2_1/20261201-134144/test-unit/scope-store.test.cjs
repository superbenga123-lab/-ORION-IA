'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { ScopeStore } = require('../../../05-APLICACAO/services/scope-store.cjs');

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'orion-e2-scopes-'));
  const workspace = path.join(directory, 'workspace');
  await fs.mkdir(workspace);
  const file = path.join(directory, 'appdata', 'scopes.json');
  const store = new ScopeStore({
    file,
    pathValidator: async candidate => fs.realpath(candidate)
  });
  t.after(async () => {
    await store.close();
    await fs.rm(directory, { recursive: true, force: true });
  });
  await store.load();
  return { directory, workspace, file, store };
}

test('ScopeStore persiste escopo, agente, modo, auditoria e revogacao apos reinicio', async t => {
  const { workspace, file, store } = await fixture(t);
  const created = await store.authorize({
    path: workspace,
    accessMode: 'write',
    agentId: 'dev',
    authorizationOrigin: 'user-interface',
    actor: 'eric',
    reason: 'Projeto de teste'
  });
  assert.equal(created.state, 'active');
  assert.equal(created.path, workspace);
  assert.equal(created.agentId, 'dev');
  assert.equal(created.audit.createdBy, 'eric');
  assert.equal(store.findAuthorized(path.join(workspace, 'src', 'app.js'), 'write', 'dev').id, created.id);
  assert.equal(store.findAuthorized(path.join(workspace, 'src', 'app.js'), 'write', 'geral'), null);
  assert.equal(store.findAuthorized(path.join(workspace, 'src', 'app.js'), 'read', 'dev').id, created.id);
  assert.equal(store.findAuthorized(path.join(workspace, 'src', 'app.js'), 'execute', 'dev'), null);

  const restarted = new ScopeStore({ file, pathValidator: async candidate => fs.realpath(candidate) });
  await restarted.load();
  assert.equal(restarted.get(created.id).state, 'active');
  await restarted.revoke(created.id, 'eric');
  assert.equal(restarted.findAuthorized(workspace, 'write', 'dev'), null);
  assert.equal(restarted.get(created.id).audit.revokedBy, 'eric');

  const restartedAgain = new ScopeStore({ file });
  await restartedAgain.load();
  assert.equal(restartedAgain.get(created.id).state, 'revoked');
  assert.equal(restartedAgain.findAuthorized(workspace, 'read', 'dev'), null);
  await restartedAgain.close();
});

test('ScopeStore grava atomicamente, mantem configuracao anterior e nao deixa temporario', async t => {
  const { workspace, file, store } = await fixture(t);
  const first = await store.authorize({
    path: workspace,
    accessMode: 'read',
    authorizationOrigin: 'user-interface'
  });
  await assert.rejects(fs.readFile(file + '.previous', 'utf8'), { code: 'ENOENT' });
  await store.authorize({
    path: path.join(workspace, '..', 'workspace'),
    accessMode: 'write',
    authorizationOrigin: 'user-interface'
  });
  const previous = JSON.parse(await fs.readFile(file + '.previous', 'utf8'));
  assert.equal(previous.scopes.length, 1);
  assert.equal(previous.scopes[0].id, first.id);
  const names = await fs.readdir(path.dirname(file));
  assert.equal(names.some(name => name.endsWith('.tmp')), false);
  const document = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(document.schemaVersion, 1);
  assert.equal(document.scopes.length, 2);
});

test('ScopeStore recupera backup valido e preserva arquivo corrompido', async t => {
  const { workspace, file, store } = await fixture(t);
  const scope = await store.authorize({
    path: workspace,
    accessMode: 'read',
    authorizationOrigin: 'user-interface'
  });
  await store.authorize({
    path: workspace,
    accessMode: 'write',
    authorizationOrigin: 'user-interface'
  });
  await fs.writeFile(file, '{json invalido', 'utf8');
  const recovered = new ScopeStore({ file });
  await recovered.load();
  assert.equal(recovered.getStatus().healthy, true);
  assert.equal(recovered.getStatus().recovered, true);
  assert.equal(recovered.get(scope.id).state, 'active');
  const names = await fs.readdir(path.dirname(file));
  assert.equal(names.some(name => name.includes('.corrupt-')), true);
  await recovered.close();
});

test('ScopeStore falha fechado quando configuracao e backup estao corrompidos', async t => {
  const { workspace, file, store } = await fixture(t);
  await store.authorize({ path: workspace, accessMode: 'read', authorizationOrigin: 'user-interface' });
  await fs.writeFile(file, '{ruim', 'utf8');
  await fs.writeFile(file + '.previous', '{tambem-ruim', 'utf8');
  const broken = new ScopeStore({ file });
  const status = await broken.load();
  assert.equal(status.healthy, false);
  assert.equal(broken.findAuthorized(workspace, 'read'), null);
  await assert.rejects(broken.authorize({
    path: workspace,
    accessMode: 'write',
    authorizationOrigin: 'user-interface'
  }), /indisponivel/);
  await broken.close();
});

test('ScopeStore migra schema legado sem habilitar execute', async t => {
  const { workspace, file } = await fixture(t);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify({
    version: 1,
    scopes: [{
      id: 'legacy-scope',
      path: workspace,
      mode: 'read',
      createdAt: new Date().toISOString(),
      origin: 'migration',
      active: true,
      reason: 'schema anterior'
    }]
  }), 'utf8');
  const store = new ScopeStore({ file });
  await store.load();
  assert.equal(store.list()[0].accessMode, 'read');
  assert.equal(store.list()[0].authorizationOrigin, 'migration');
  assert.equal(store.list()[0].audit.reason, 'schema anterior');
  await assert.rejects(store.authorize({
    path: workspace,
    accessMode: 'execute',
    authorizationOrigin: 'user-interface'
  }), /Autorizacao de escopo invalida/);
});

test('ScopeStore sincroniza volumes sem duplicar nem reativar escopo revogado', async t => {
  const { workspace, store } = await fixture(t);
  assert.equal(await store.syncVolumes([workspace]), true);
  assert.equal(await store.syncVolumes([workspace]), false);
  const automatic = store.list()[0];
  assert.equal(automatic.accessMode, 'read');
  assert.equal(automatic.authorizationOrigin, 'automatic-volume');
  await store.revoke(automatic.id);
  assert.equal(await store.syncVolumes([workspace]), false);
  assert.equal(store.get(automatic.id).state, 'revoked');
});

test('ScopeStore nao amplia pasta para disco e escolbe escopo mais especifico', async t => {
  const { directory, workspace, store } = await fixture(t);
  const child = path.join(workspace, 'projeto');
  await fs.mkdir(child);
  await store.authorize({ path: workspace, accessMode: 'read', authorizationOrigin: 'user-interface' });
  const specific = await store.authorize({ path: child, accessMode: 'write', authorizationOrigin: 'user-interface' });
  assert.equal(store.findAuthorized(path.join(child, 'arquivo.txt'), 'write').id, specific.id);
  assert.equal(store.findAuthorized(path.join(directory, 'fora.txt'), 'write'), null);
  assert.equal(store.findAuthorized(path.join(workspace, '..', 'fora.txt'), 'write'), null);
});
