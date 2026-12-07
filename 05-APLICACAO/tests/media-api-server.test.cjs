'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createMediaApiServer } = require('../../06-SERVIDOR-LOCAL/media-api-server.cjs');

const TOKEN = 'local-test-token-' + 'x'.repeat(40);

function fakeOrchestrator() {
  const events = new EventEmitter();
  let job = null;
  return {
    async submit({ ownerId, request }) {
      job = { jobId: 'job-test-0001', ownerId, request, status: 'queued', progress: 0, outputs: [], error: null };
      return job;
    },
    async getJob(id, owner) { return job && job.jobId === id && job.ownerId === owner ? job : null; },
    async listJobs(owner) { return job && job.ownerId === owner && job.status === 'completed' ? [job] : []; },
    subscribe(id, owner, listener) { const key = `${owner}:${id}`; events.on(key, listener); return () => events.off(key, listener); }
  };
}

test('expõe health, serve interface e protege rotas da API', async t => {
  const api = createMediaApiServer({
    orchestrator: fakeOrchestrator(),
    assetStore: { saveBuffer: async () => ({}), list: async () => [] },
    token: TOKEN,
    host: '127.0.0.1',
    port: 0,
    allowedOrigins: ['http://localhost:5173']
  });
  const address = await api.listen();
  t.after(() => api.close());
  const base = `http://127.0.0.1:${address.port}`;
  const health = await fetch(`${base}/api/health`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).status, 'ok');
  const page = await fetch(base);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /ORION — Estúdio Multimídia/);
  const denied = await fetch(`${base}/api/media/jobs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(denied.status, 401);
  const forbidden = await fetch(`${base}/api/media/jobs`, { headers: { Origin: 'https://attacker.example' } });
  assert.equal(forbidden.status, 403);
  const submitted = await fetch(`${base}/api/media/jobs`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ music: { mode: 'prompt', prompt: 'upbeat' } })
  });
  assert.equal(submitted.status, 202);
  assert.equal((await submitted.json()).data.jobId, 'job-test-0001');
});

test('não permite bind remoto sem autenticador explícito', () => {
  assert.throws(() => createMediaApiServer({
    orchestrator: fakeOrchestrator(),
    assetStore: { saveBuffer: async () => ({}), list: async () => [] },
    token: TOKEN,
    host: '0.0.0.0',
    port: 0,
    allowRemote: true
  }), /autenticação de produção injetada/);
});
