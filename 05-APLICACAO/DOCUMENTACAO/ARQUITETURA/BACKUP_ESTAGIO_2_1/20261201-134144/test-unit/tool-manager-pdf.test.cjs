'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { ToolManager } = require('../../src/main/services/tool-manager/index.cjs');
const { AccessPolicy } = require('../../../05-APLICACAO/services/access-policy.cjs');

const TEST_TMP = path.join(os.tmpdir(), 'orion-ia-tests');

function fixture() {
  fs.mkdirSync(TEST_TMP, { recursive: true });
  const root = fs.mkdtempSync(path.join(TEST_TMP, 'orion-pdf-'));
  const project = path.join(root, '01-INTERFACE');
  const executable = path.join(root, '12-FERRAMENTAS', 'pdf', 'pdftotext.exe');
  fs.mkdirSync(path.join(project, 'config', 'tools'), { recursive: true });
  fs.mkdirSync(path.join(project, 'config', 'security'), { recursive: true });
  fs.mkdirSync(path.join(root, '03-MOTOR-IA'), { recursive: true });
  fs.mkdirSync(path.dirname(executable), { recursive: true });
  fs.writeFileSync(executable, 'fake-pdftotext');
  const sha256 = crypto.createHash('sha256').update('fake-pdftotext').digest('hex').toUpperCase();
  fs.writeFileSync(path.join(project, 'config', 'tools', 'registry.json'), JSON.stringify({
    schemaVersion: 1,
    tools: {
      pdftotext: { label: 'PDF', executable, sha256, enabled: true }
    }
  }));
  fs.writeFileSync(path.join(project, 'config', 'security', 'workspaces.json'), JSON.stringify({
    schemaVersion: 1,
    workspaces: []
  }));
  return { root, executable };
}

function fakeChild() {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.exitCode = null;
  child.kill = () => true;
  return child;
}

test('verifyRegisteredExecutable resolve somente ferramenta habilitada e integra', async () => {
  const { root, executable } = fixture();
  const manager = new ToolManager({ root });
  try {
    assert.equal(await manager.verifyRegisteredExecutable('pdftotext'), fs.realpathSync.native(executable));
    await assert.rejects(manager.verifyRegisteredExecutable('inexistente'), /nao cadastrada/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('extractPdf usa argumentos fixos, staging privado e remove o temporario', async () => {
  const { root } = fixture();
  let captured;
  const manager = new ToolManager({
    root,
    spawnProcess: (executable, args, options) => {
      captured = { executable, args, options };
      const child = fakeChild();
      process.nextTick(() => {
        assert.equal(fs.existsSync(args[1]), true);
        child.stdout.end('texto extraido');
        child.exitCode = 0;
        child.emit('close', 0);
      });
      return child;
    }
  });
  try {
    const text = await manager.extractPdf(Buffer.from('%PDF-1.4\nconteudo'));
    assert.equal(text, 'texto extraido');
    assert.equal(captured.options.shell, false);
    assert.equal(captured.args[0], '-layout');
    assert.equal(captured.args[2], '-');
    assert.match(captured.args[1], /pdf-[0-9a-f-]+\.pdf$/i);
    assert.equal(fs.existsSync(captured.args[1]), false);
    const audit = fs.readFileSync(path.join(root, '13-LOGS', 'TOOL-MANAGER', 'execucoes-' + new Date().toISOString().slice(0, 10) + '.jsonl'), 'utf8');
    assert.match(audit, /extractPdf/);
    assert.match(audit, /authorized/);
    assert.match(audit, /"status":"ok"/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('extractPdf rejeita assinatura invalida e argumentos livres', async () => {
  const { root } = fixture();
  let spawns = 0;
  const manager = new ToolManager({ root, spawnProcess: () => { spawns += 1; return fakeChild(); } });
  try {
    await assert.rejects(manager.extractPdf(Buffer.from('nao e pdf')), /assinatura PDF/);
    await assert.rejects(manager.extractPdf(Buffer.from('%PDF-1.4'), ['-cmd']), /argumentos livres/);
    assert.equal(spawns, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('extractPdf bloqueia executavel com hash divergente', async () => {
  const { root, executable } = fixture();
  fs.writeFileSync(executable, 'conteudo alterado');
  const manager = new ToolManager({ root, spawnProcess: () => { throw new Error('nao deveria executar'); } });
  try {
    await assert.rejects(manager.extractPdf(Buffer.from('%PDF-1.4')), /Integridade/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('ToolManager bloqueia junction no diretorio interno de logs', () => {
  const { root } = fixture();
  const external = fs.mkdtempSync(path.join(TEST_TMP, 'orion-pdf-external-'));
  fs.symlinkSync(external, path.join(root, '13-LOGS'), 'junction');
  try {
    assert.throws(() => new ToolManager({ root }), /symlink|junction/);
    assert.deepEqual(fs.readdirSync(external), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(external, { recursive: true, force: true });
  }
});

test('extractPdf sanitiza falha do processo e remove o staging', async () => {
  const { root } = fixture();
  let staging;
  const manager = new ToolManager({
    root,
    spawnProcess: (_executable, args) => {
      staging = args[1];
      const child = fakeChild();
      process.nextTick(() => {
        child.stderr.end('arquivo invalido: ' + staging);
        child.exitCode = 2;
        child.emit('close', 2);
      });
      return child;
    }
  });
  try {
    await assert.rejects(manager.extractPdf(Buffer.from('%PDF-1.4')), error => {
      assert.match(error.message, /pdftotext nao conseguiu extrair/);
      assert.match(error.message, /\[PDF\]/);
      assert.equal(error.message.includes(staging), false);
      return true;
    });
    assert.equal(fs.existsSync(staging), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('extractPdf interrompe saida acima de 5 MB', async () => {
  const { root } = fixture();
  let staging;
  let killed = false;
  const manager = new ToolManager({
    root,
    spawnProcess: (_executable, args) => {
      staging = args[1];
      const child = fakeChild();
      child.kill = () => { killed = true; return true; };
      process.nextTick(() => child.stdout.write(Buffer.alloc(5 * 1024 * 1024 + 1)));
      return child;
    }
  });
  try {
    await assert.rejects(manager.extractPdf(Buffer.from('%PDF-1.4')), /Limite de saida/);
    assert.equal(killed, true);
    assert.equal(fs.existsSync(staging), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('extractPdf aplica timeout de 30 segundos e remove o staging', async t => {
  const { root } = fixture();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let staging;
  let killed = false;
  let markStarted;
  const started = new Promise(resolve => { markStarted = resolve; });
  const manager = new ToolManager({
    root,
    spawnProcess: (_executable, args) => {
      staging = args[1];
      const child = fakeChild();
      child.kill = () => { killed = true; return true; };
      markStarted();
      return child;
    }
  });
  try {
    const pending = manager.extractPdf(Buffer.from('%PDF-1.4'));
    await started;
    t.mock.timers.tick(30000);
    await assert.rejects(pending, /Tempo limite/);
    assert.equal(killed, true);
    assert.equal(fs.existsSync(staging), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('extractPdf aguarda a autorizacao assincrona da politica central', async t => {
  const { root } = fixture();
  const policy = new AccessPolicy({
    root,
    workspacesFile: path.join(root, '01-INTERFACE', 'config', 'security', 'workspaces.json'),
    reparsePointCheck: async paths => paths.map(path => ({ path, reparsePoint: false }))
  });
  t.after(() => policy.close());
  const manager = new ToolManager({
    root,
    accessPolicy: policy,
    spawnProcess: () => {
      const child = fakeChild();
      process.nextTick(() => {
        child.stdout.end('texto autorizado');
        child.exitCode = 0;
        child.emit('close', 0);
      });
      return child;
    }
  });
  try {
    assert.equal(await manager.extractPdf(Buffer.from('%PDF-1.4')), 'texto autorizado');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
