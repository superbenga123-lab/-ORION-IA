'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { ProjectMemory } = require('../../../05-APLICACAO/services/project-memory.cjs');

test('ProjectMemory cria e recupera', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-'));
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pmstore-'));
  const pm = new ProjectMemory({ storeRoot });
  const p1 = path.join(root, 'proj1');
  fs.mkdirSync(p1);
  const mem = pm.getProject(p1);
  assert.equal(mem.identity.canonicalPath, path.resolve(p1));
  const mem2 = pm.getProject(p1);
  assert.equal(mem2.identity.canonicalPath, path.resolve(p1));
});

test('ProjectMemory persiste entre instancias', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-'));
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pmstore-'));
  const p1 = path.join(root, 'proj1');
  fs.mkdirSync(p1);
  const pm = new ProjectMemory({ storeRoot });
  pm.recordDecision(p1, { decision: 'usar X', rationale: 'Y' });
  const pm2 = new ProjectMemory({ storeRoot });
  const mem = pm2.getProject(p1);
  assert.equal(mem.decisions.length, 1);
  assert.equal(mem.decisions[0].decision, 'usar X');
});

test('ProjectMemory isolamento entre projetos', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-'));
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pmstore-'));
  const p1 = path.join(root, 'proj1');
  const p2 = path.join(root, 'proj2');
  fs.mkdirSync(p1); fs.mkdirSync(p2);
  const pm = new ProjectMemory({ storeRoot });
  pm.recordDecision(p1, { decision: 'dec1' });
  const m2 = pm.getProject(p2);
  assert.equal(m2.decisions.length, 0);
});

test('ProjectMemory redacta segredos', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-'));
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pmstore-'));
  const p1 = path.join(root, 'proj1');
  fs.mkdirSync(p1);
  const pm = new ProjectMemory({ storeRoot });
  pm.recordDecision(p1, { decision: 'token: supersecret123' });
  const mem = pm.getProject(p1);
  assert.ok(!JSON.stringify(mem).includes('supersecret123'));
});

test('ProjectMemory invalidacao e dedup', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-'));
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pmstore-'));
  const p1 = path.join(root, 'proj1');
  fs.mkdirSync(p1);
  const pm = new ProjectMemory({ storeRoot });
  const e1 = pm.recordDecision(p1, { decision: 'dec' });
  pm.recordDecision(p1, { decision: 'dec' }); // dup
  const mem = pm.getProject(p1);
  assert.equal(mem.decisions.length, 1);
  pm.invalidate(p1, e1.id);
  const mem2 = pm.getProject(p1);
  assert.equal(mem2.decisions.length, 0);
});

test('ProjectMemory search', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-'));
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pmstore-'));
  const p1 = path.join(root, 'proj1');
  fs.mkdirSync(p1);
  const pm = new ProjectMemory({ storeRoot });
  pm.recordDecision(p1, { decision: 'usar cache redis' });
  const res = pm.search(p1, 'redis');
  assert.ok(res.length > 0);
});