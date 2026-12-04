'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { ToolManager } = require('../../../01-INTERFACE/src/main/services/tool-manager/index.cjs');
const { relocateLegacyPath } = require('../../../05-APLICACAO/services/access-policy.cjs');

function tempFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-registry-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const toolsRoot = path.join(root, '12-FERRAMENTAS');
  const binDir = path.join(toolsRoot, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const executable = path.join(binDir, 'fake.exe');
  fs.writeFileSync(executable, 'conteudo de teste');
  const registryPath = path.join(root, 'registry.json');
  const workspacesPath = path.join(root, 'workspaces.json');
  fs.writeFileSync(workspacesPath, JSON.stringify({ schemaVersion: 1, workspaces: [] }));
  const sha256 = crypto.createHash('sha256').update('conteudo de teste').digest('hex').toUpperCase();
  const manager = new ToolManager({
    root,
    dataRoot: root,
    executionRoot: root,
    configRoot: root,
    registryPath,
    workspacesPath,
    toolsRoots: [toolsRoot],
    runtimeMode: 'DEVELOPMENT',
    logDir: path.join(root, 'logs')
  });
  return { root, toolsRoot, binDir, executable, registryPath, sha256, manager };
}

function writeRegistry(fixture, executableValue, sha256 = fixture.sha256) {
  fs.writeFileSync(fixture.registryPath, JSON.stringify({
    schemaVersion: 1,
    tools: {
      fake: { label: 'Fake', executable: executableValue, sha256, enabled: true }
    }
  }));
}

test('registry rebaseia caminho absoluto legado para a raiz atual', t => {
  const f = tempFixture(t);
  const legacy = 'D:\\ORION IA\\12-FERRAMENTAS\\bin\\fake.exe';
  const normalized = f.manager._normalizeExecutable(legacy, [f.toolsRoot]);
  assert.equal(normalized, f.executable);
  assert.equal(normalized, path.resolve(f.root, '12-FERRAMENTAS', 'bin', 'fake.exe'));
});

test('registry preserva caminho absoluto legado ainda valido', t => {
  const f = tempFixture(t);
  assert.equal(f.manager._normalizeExecutable(f.executable, [f.toolsRoot]), f.executable);
});

test('registry aceita caminho relativo dentro da raiz', t => {
  const f = tempFixture(t);
  assert.equal(
    f.manager._normalizeExecutable('12-FERRAMENTAS\\bin\\fake.exe', [f.toolsRoot]),
    f.executable
  );
});

test('registry rejeita caminho relativo com traversal', t => {
  const f = tempFixture(t);
  assert.equal(f.manager._normalizeExecutable('..\\fora\\fake.exe', [f.toolsRoot]), null);
  assert.equal(
    f.manager._normalizeExecutable('D:\\ORION IA\\..\\..\\fora\\fake.exe', [f.toolsRoot]),
    null
  );
});

test('resolucao continua exigindo sha256 e .exe apos rebase', async t => {
  const f = tempFixture(t);
  const legacy = 'D:\\ORION IA\\12-FERRAMENTAS\\bin\\fake.exe';

  writeRegistry(f, legacy, f.sha256);
  const valid = await f.manager.verifyRegisteredExecutable('fake');
  assert.equal(valid, f.executable);

  writeRegistry(f, legacy, 'A'.repeat(64));
  await assert.rejects(f.manager.verifyRegisteredExecutable('fake'), /Integridade do executavel/);
});

test('access-policy espelha o rebase e mantem travessia e UNC bloqueadas', () => {
  const base = 'C:\\Atual\\ORION IA';
  assert.equal(
    relocateLegacyPath('D:\\ORION IA\\03-MOTOR-IA\\node.exe', base),
    path.win32.resolve(base, '03-MOTOR-IA', 'node.exe')
  );
  assert.equal(
    relocateLegacyPath('C:\\Atual\\ORION IA\\03-MOTOR-IA\\node.exe', base),
    path.win32.resolve(base, '03-MOTOR-IA', 'node.exe')
  );
  assert.equal(
    relocateLegacyPath('C:\\Ferramentas\\node.exe', base),
    'C:\\Ferramentas\\node.exe'
  );
  assert.throws(
    () => relocateLegacyPath('D:\\ORION IA\\..\\..\\Windows\\node.exe', base),
    error => error.code === 'INVALID_PATH'
  );
  assert.throws(
    () => relocateLegacyPath('\\\\servidor\\compartilhamento\\node.exe', base),
    error => error.code === 'INVALID_PATH'
  );
});
