'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { MediaAssetStore } = require('../services/media-asset-store.cjs');

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

test('ingere imagem, verifica SHA-256 e restringe asset ao proprietário', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'orion-assets-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = new MediaAssetStore({ root });
  const asset = await store.saveBuffer({ ownerId: 'user-a', kind: 'image', filename: 'avatar.png', mimeType: 'image/png', buffer: PNG });
  assert.equal(asset.kind, 'image');
  assert.equal(asset.sha256.length, 64);
  assert.equal(await store.get(asset.assetId, 'user-b'), null);
  const read = await store.readBuffer(asset.assetId, 'user-a');
  assert.deepEqual(read.buffer, PNG);
  assert.equal((await store.list('user-a')).length, 1);
  assert.equal((await store.list('user-b')).length, 0);
});

test('rejeita extensão e MIME que não correspondem ao conteúdo', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'orion-assets-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = new MediaAssetStore({ root });
  await assert.rejects(store.saveBuffer({ ownerId: 'user-a', kind: 'image', filename: 'avatar.jpg', mimeType: 'image/jpeg', buffer: PNG }));
});
