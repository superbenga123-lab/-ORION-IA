'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEVELOPMENT_MARKERS = Object.freeze([
  path.join('01-INTERFACE', 'main.js'),
  path.join('01-INTERFACE', 'package.json'),
  path.join('03-MOTOR-IA'),
  path.join('05-APLICACAO', 'services')
]);

function isDevelopmentRoot(candidate) {
  if (typeof candidate !== 'string' || !path.isAbsolute(candidate)) return false;
  const root = path.resolve(candidate);
  return DEVELOPMENT_MARKERS.every(marker => {
    try { return fs.existsSync(path.join(root, marker)); } catch { return false; }
  });
}

function findDevelopmentRoot(startPath, envRoot) {
  const candidates = [];
  if (typeof envRoot === 'string' && envRoot.trim()) candidates.push(path.resolve(envRoot.trim()));
  if (typeof startPath === 'string' && startPath.trim()) candidates.push(path.resolve(startPath.trim()));

  for (const candidate of candidates) {
    let current = candidate;
    for (let depth = 0; depth < 10; depth += 1) {
      if (isDevelopmentRoot(current)) return current;
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  throw new Error('Raiz do projeto ORION IA nao encontrada a partir do appPath/launcher.');
}

function assertInstalledResources(resourcesRoot) {
  if (typeof resourcesRoot !== 'string' || !path.isAbsolute(resourcesRoot)) {
    throw new Error('Diretorio de recursos do ORION IA invalido.');
  }
  const required = [
    path.join(resourcesRoot, '05-APLICACAO', 'services'),
    path.join(resourcesRoot, '06-SERVIDOR-LOCAL'),
    path.join(resourcesRoot, '03-MOTOR-IA', 'mcp-filesystem', 'node_modules')
  ];
  if (!required.every(item => fs.existsSync(item))) {
    throw new Error('A instalacao esta incompleta: faltam recursos runtime incluidos no pacote.');
  }
}

function createRuntimeContext(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options) ||
      typeof options.isPackaged !== 'boolean') {
    throw new Error('Parametros do contexto runtime invalidos.');
  }

  const runtimeMode = options.isPackaged ? 'INSTALLED' : 'DEVELOPMENT';
  const runtimeVersion = typeof options.runtimeVersion === 'string' ? options.runtimeVersion : 'unknown';

  if (runtimeMode === 'DEVELOPMENT') {
    const appRoot = findDevelopmentRoot(options.appPath, options.env?.ORION_APP_ROOT);
    const dataRoot = appRoot;
    return Object.freeze({
      runtimeMode,
      appRoot,
      toolsRoot: path.join(appRoot, '.orion-tools'),
      dataRoot,
      workspaceRoot: null,
      resourcesRoot: path.join(appRoot, '03-MOTOR-IA'),
      runtimeVersion
    });
  }

  if (typeof options.execPath !== 'string' || !path.isAbsolute(options.execPath)) {
    throw new Error('Executavel da instalacao ORION IA invalido.');
  }
  const appRoot = path.dirname(path.resolve(options.execPath));
  const resourcesRoot = path.resolve(options.resourcesPath || '');
  assertInstalledResources(resourcesRoot);

  const localAppData = options.localAppData || options.env?.LOCALAPPDATA;
  if (typeof localAppData !== 'string' || !path.isAbsolute(localAppData)) {
    throw new Error('Diretorio LocalAppData indisponivel para perfil instalado.');
  }
  const dataRoot = path.join(path.resolve(localAppData), 'ORION IA', 'Installed');
  const appKey = value => process.platform === 'win32' ? value.toLowerCase() : value;
  const dataKey = appKey(dataRoot);
  const appKeyPath = appKey(appRoot);
  const resourceKey = appKey(resourcesRoot);
  if (dataKey.startsWith(appKeyPath + path.sep) || dataKey.startsWith(resourceKey + path.sep)) {
    throw new Error('Dados instalados nao podem ficar dentro da pasta do programa.');
  }

  return Object.freeze({
    runtimeMode,
    appRoot,
    toolsRoot: path.join(resourcesRoot, 'orion-tools'),
    dataRoot,
    workspaceRoot: null,
    resourcesRoot,
    runtimeVersion
  });
}

module.exports = { createRuntimeContext, findDevelopmentRoot, isDevelopmentRoot, assertInstalledResources };
