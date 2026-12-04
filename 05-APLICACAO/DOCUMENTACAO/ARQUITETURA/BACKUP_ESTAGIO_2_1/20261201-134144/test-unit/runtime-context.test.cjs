'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRuntimeContext } = require('../../src/main/services/runtime-context.cjs');

function writeMarker(root, relativePath) {
  const full = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, '', 'utf8');
}

function makeDevelopmentRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-runtime-dev-'));
  writeMarker(root, '01-INTERFACE/main.js');
  writeMarker(root, '01-INTERFACE/package.json');
  fs.mkdirSync(path.join(root, '03-MOTOR-IA'), { recursive: true });
  fs.mkdirSync(path.join(root, '05-APLICACAO/services'), { recursive: true });
  return root;
}

function makeInstalledRoots() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-runtime-installed-'));
  const appRoot = path.join(root, 'Program Files', 'ORION IA');
  const resourcesRoot = path.join(appRoot, 'resources');
  const localAppData = path.join(root, 'LocalAppData');
  fs.mkdirSync(path.join(resourcesRoot, '05-APLICACAO/services'), { recursive: true });
  fs.mkdirSync(path.join(resourcesRoot, '06-SERVIDOR-LOCAL'), { recursive: true });
  fs.mkdirSync(path.join(resourcesRoot, '03-MOTOR-IA/mcp-filesystem/node_modules'), { recursive: true });
  return { root, appRoot, resourcesRoot, localAppData };
}

test('DEVELOPMENT descobre a raiz pelo appPath, sem usar cwd, e mantém dados no repositório', () => {
  const root = makeDevelopmentRoot();
  const context = createRuntimeContext({
    isPackaged: false,
    appPath: path.join(root, '01-INTERFACE'),
    env: { ORION_APP_ROOT: 'C:\\caminho-invalido' },
    runtimeVersion: 'test'
  });
  assert.equal(context.runtimeMode, 'DEVELOPMENT');
  assert.equal(context.appRoot, root);
  assert.equal(context.toolsRoot, path.join(root, '.orion-tools'));
  assert.equal(context.dataRoot, root);
  assert.equal(context.workspaceRoot, null);
});

test('INSTALLED usa app/resources da instalação e dados isolados no perfil local', () => {
  const roots = makeInstalledRoots();
  const context = createRuntimeContext({
    isPackaged: true,
    execPath: path.join(roots.appRoot, 'ORION IA.exe'),
    resourcesPath: roots.resourcesRoot,
    localAppData: roots.localAppData,
    runtimeVersion: 'test'
  });
  assert.equal(context.runtimeMode, 'INSTALLED');
  assert.equal(context.appRoot, roots.appRoot);
  assert.equal(context.resourcesRoot, roots.resourcesRoot);
  assert.equal(context.toolsRoot, path.join(roots.resourcesRoot, 'orion-tools'));
  assert.equal(context.dataRoot, path.join(roots.localAppData, 'ORION IA', 'Installed'));
  assert.equal(context.appRoot.includes('ORION IA'), true);
  assert.equal(context.dataRoot.startsWith(roots.appRoot), false);
});

test('INSTALLED falha fechado se recursos runtime ou LocalAppData estiverem ausentes', () => {
  const roots = makeInstalledRoots();
  assert.throws(() => createRuntimeContext({
    isPackaged: true,
    execPath: path.join(roots.appRoot, 'ORION IA.exe'),
    resourcesPath: path.join(roots.root, 'missing'),
    localAppData: roots.localAppData
  }), /instalacao esta incompleta/);
  assert.throws(() => createRuntimeContext({
    isPackaged: true,
    execPath: path.join(roots.appRoot, 'ORION IA.exe'),
    resourcesPath: roots.resourcesRoot
  }), /LocalAppData indisponivel/);
});
