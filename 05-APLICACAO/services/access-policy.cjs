'use strict';

const fs = require('node:fs/promises');
const { constants: fsConstants } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');

const IS_WINDOWS = process.platform === 'win32';
const DEFAULT_ROOT = 'D:\\ORION IA';
const MAX_PATH_LENGTH = 4096;
const MAX_PAYLOAD_BYTES = 64 * 1024;
const MAX_LIST_ITEMS = 50;
const MAX_PATTERN_LENGTH = 500;
const MAX_CONFIG_BYTES = 1024 * 1024;
const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|clock\$|com[1-9]|lpt[1-9]|conin\$|conout\$)(?:\.|$)/i;
const READ_FLAGS = fsConstants.O_RDONLY |
  (fsConstants.O_NOFOLLOW || 0) |
  (fsConstants.O_CLOEXEC || 0);

const TOOL_NAMES = Object.freeze([
  'list_allowed_directories',
  'list_directory',
  'read_text_file',
  'read_file',
  'read_multiple_files',
  'list_directory_with_sizes',
  'directory_tree',
  'search_files',
  'get_file_info',
  'read_media_file'
]);
const TOOL_SET = new Set(TOOL_NAMES);

const MESSAGES = Object.freeze({
  INVALID_REQUEST: 'Solicitação inválida.',
  INVALID_PATH: 'Caminho inválido.',
  ACCESS_BLOCKED: 'Acesso bloqueado.',
  NOT_FOUND: 'Caminho indisponível.',
  FS_ERROR: 'Falha ao verificar o sistema de arquivos.',
  LIMIT_EXCEEDED: 'Limite permitido excedido.',
  GRANT_EXPIRED: 'Concessão expirada ou consumida.',
  INVALID_CONFIG: 'Configuração MCP inválida.',
  CLOSED: 'Serviço de política encerrado.'
});

class AccessPolicyError extends Error {
  constructor(code) {
    super(MESSAGES[code]);
    this.name = 'AccessPolicyError';
    this.code = code;
  }
}

function fail(code) {
  throw new AccessPolicyError(code);
}

function sanitized(error) {
  if (error instanceof AccessPolicyError) return error;
  return new AccessPolicyError('FS_ERROR');
}

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertDataKeys(value, allowed, required = [], code = 'INVALID_REQUEST') {
  if (!isPlainObject(value)) fail(code);
  const allowedSet = new Set(allowed);
  const requiredSet = new Set(required);
  const keys = Reflect.ownKeys(value);
  for (const key of keys) {
    if (typeof key !== 'string' || !allowedSet.has(key)) fail(code);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable) fail(code);
  }
  for (const key of requiredSet) {
    if (!Object.hasOwn(value, key)) fail(code);
  }
  return keys;
}

function assertExactKeys(value, keys, code = 'INVALID_REQUEST') {
  const actual = assertDataKeys(value, keys, keys, code);
  if (actual.length !== keys.length) fail(code);
}

function assertArray(value, minimum, maximum, code = 'INVALID_REQUEST') {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype ||
      value.length < minimum || value.length > maximum) {
    fail(code);
  }
  const keys = Reflect.ownKeys(value);
  if (keys.length !== value.length + 1) fail(code);
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable) fail(code);
  }
  return value;
}

function assertJsonSafe(value, seen = new Set(), depth = 0) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail('INVALID_REQUEST');
    return;
  }
  if (depth > 8 || seen.has(value)) fail('INVALID_REQUEST');
  if (Array.isArray(value)) {
    assertArray(value, 0, Number.MAX_SAFE_INTEGER);
    seen.add(value);
    for (const item of value) assertJsonSafe(item, seen, depth + 1);
    seen.delete(value);
    return;
  }
  if (isPlainObject(value)) {
    const keys = Reflect.ownKeys(value);
    assertDataKeys(value, keys, []);
    seen.add(value);
    for (const key of keys) assertJsonSafe(value[key], seen, depth + 1);
    seen.delete(value);
    return;
  }
  fail('INVALID_REQUEST');
}

function assertString(value, maximum, { minimum = 0, code = 'INVALID_REQUEST' } = {}) {
  if (typeof value !== 'string' || value.length < minimum || value.length > maximum ||
      /[\u0000-\u001f\u007f]/.test(value)) {
    fail(code);
  }
  return value;
}

function assertInteger(value, minimum, maximum = Number.MAX_SAFE_INTEGER, code = 'INVALID_REQUEST') {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) fail(code);
  return value;
}

function validComponent(name) {
  if (typeof name !== 'string' || name.length === 0 || name.length > 255) return false;
  const normalized = name.normalize('NFKC');
  return normalized !== '.' && normalized !== '..' &&
    !/[\\/:\u0000-\u001f\u007f<>"|?*]/.test(normalized) &&
    !/[ .]$/.test(normalized) &&
    !WINDOWS_DEVICE.test(normalized);
}

function sensitiveName(name) {
  const value = name.normalize('NFKC').toLowerCase().replace(/[ .]+$/g, '');
  return value === '.env' || value.startsWith('.env.') ||
    /^id_(?:rsa|ed25519|ecdsa|dsa)(?:[._-].*)?$/.test(value) ||
    /^\.?(?:credentials?|secrets?)(?:[._-].*)?$/.test(value) ||
    /\.(?:pem|key|pfx|p12)$/.test(value) ||
    value === '.git' || value === '.qoder' || value === 'electron-user-data' || value === '.json-store';
}

function checkSensitivePath(absolutePath) {
  const anchor = path.parse(absolutePath).root;
  const components = absolutePath.slice(anchor.length).split(/[\\/]/).filter(Boolean);
  if (components.some(sensitiveName)) fail('ACCESS_BLOCKED');
}

function pathKey(value) {
  const resolved = path.resolve(value);
  return IS_WINDOWS ? resolved.toLowerCase() : resolved;
}

function samePath(left, right) {
  return pathKey(left) === pathKey(right);
}

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' ||
    (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function parseAbsolutePath(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_PATH_LENGTH ||
      /[\u0000-\u001f\u007f]/.test(value) || /^[\\/]{2}/.test(value)) {
    fail('INVALID_PATH');
  }

  let anchor;
  if (IS_WINDOWS) {
    if (!/^[a-z]:[\\/]/i.test(value) || value.slice(2).includes(':')) fail('INVALID_PATH');
    anchor = path.win32.parse(value).root;
  } else {
    if (!value.startsWith('/') || value.includes('\\') || /^[a-z]:/i.test(value) ||
        value.includes(':')) {
      fail('INVALID_PATH');
    }
    anchor = path.posix.parse(value).root;
  }

  const components = value.slice(anchor.length).split(/[\\/]/).filter(Boolean);
  if (components.some(component => !validComponent(component))) fail('INVALID_PATH');
  return path.resolve(value);
}

// Espelho da normalizacao do registry: caminhos absolutos da raiz de origem
// sao rebaseados para a raiz atual. Todas as validacoes de parseAbsolutePath
// (traversal, UNC, dispositivos, sensiveis) continuam sendo aplicadas.
const LEGACY_ORION_MARKER = /(?:^|[\\/])ORION[ ]IA(?=[\\/]|$)/i;

function relocateLegacyPath(value, baseRoot) {
    const absolute = parseAbsolutePath(value);
    const base = baseRoot === undefined ? path.resolve(process.cwd()) : parseAbsolutePath(baseRoot);
    if (inside(base, absolute)) return absolute;

    const marker = LEGACY_ORION_MARKER.exec(absolute);
    if (!marker) return absolute;
    const suffix = absolute.slice(marker.index + marker[0].length).replace(/^[\\/]/, '');
    const relocated = path.resolve(base, suffix || '.');
    const validated = parseAbsolutePath(relocated);
    if (!inside(base, validated)) fail('INVALID_PATH');
    return validated;
}

function relativeComponents(value, { allowEmpty = true } = {}) {
  if (typeof value !== 'string' || value.length > MAX_PATH_LENGTH ||
      /[\u0000-\u001f\u007f]/.test(value) || /^[\\/]/.test(value) ||
      path.isAbsolute(value) || path.win32.isAbsolute(value) || /^[a-z]:/i.test(value) ||
      value.includes(':')) {
    fail('INVALID_PATH');
  }
  const components = value.replace(/\\/g, '/').split('/').filter(Boolean);
  if (!allowEmpty && components.length === 0) fail('INVALID_PATH');
  if (components.some(component => !validComponent(component))) fail('INVALID_PATH');
  return components;
}

function validatePattern(value) {
  assertString(value, MAX_PATTERN_LENGTH, { minimum: 1, code: 'INVALID_REQUEST' });
  if (/^[\\/]/.test(value) || /^[a-z]:/i.test(value) || value.includes(':') ||
      value.includes('\\')) {
    fail('INVALID_REQUEST');
  }
  const components = value.split('/');
  for (const component of components) {
    const normalized = component.normalize('NFKC');
    if (normalized === '.' || normalized === '..' || normalized.length === 0 ||
        normalized.length > 255 || /[ .]$/.test(normalized) || WINDOWS_DEVICE.test(normalized)) {
      fail('INVALID_REQUEST');
    }
  }
  return value;
}

function sameIdentity(left, right) {
  return left.dev === right.dev && left.ino === right.ino;
}

function sameFileSnapshot(stat, expected) {
  const expectedSize = Object.hasOwn(expected, 'sizeBytes') ? expected.sizeBytes : expected.size;
  return sameIdentity(stat, expected) && stat.size === expectedSize &&
    stat.mtimeMs === expected.mtimeMs;
}

async function filesystemBoundary(operation) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof AccessPolicyError) throw error;
    const code = error && error.code;
    if (code === 'EACCES' || code === 'EPERM' || code === 'ELOOP') fail('ACCESS_BLOCKED');
    if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'ESTALE') fail('NOT_FOUND');
    fail('FS_ERROR');
  }
}

const POWERSHELL_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)',
  '$payload = $env:ORION_REPARSE_PATHS_JSON | ConvertFrom-Json',
  '$paths = @($payload.paths)',
  '$result = @(foreach ($itemPath in $paths) {',
  '  $item = @(Get-Item -LiteralPath $itemPath -Force -ErrorAction Stop)',
  "  if ($item.Count -ne 1) { throw 'Invalid path result' }",
  '  $attributes = [int]$item[0].Attributes',
  '  [pscustomobject]@{ path = $itemPath; reparsePoint = [bool]($attributes -band 1024) }',
  '})',
  'ConvertTo-Json -InputObject $result -Compress -Depth 3'
].join('\n');

function defaultReparsePointCheck(paths) {
  if (!IS_WINDOWS) {
    return Promise.all(paths.map(candidate => fs.lstat(candidate)))
      .then(stats => stats.map(stat => stat.isSymbolicLink()));
  }

  return new Promise((resolve, reject) => {
    try {
      const systemRoot = parseAbsolutePath(process.env.SystemRoot || process.env.WINDIR || '');
      const executable = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const serializedPaths = JSON.stringify({ paths });
      if (Buffer.byteLength(serializedPaths, 'utf8') > 30000) fail('FS_ERROR');
      execFile(executable, [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        POWERSHELL_SCRIPT
      ], {
        shell: false,
        windowsHide: true,
        encoding: 'utf8',
        timeout: 10000,
        maxBuffer: 1024 * 1024,
        env: {
          SystemRoot: systemRoot,
          WINDIR: systemRoot,
          ORION_REPARSE_PATHS_JSON: serializedPaths
        }
      }, (error, stdout) => {
        if (error) {
          reject(new AccessPolicyError('FS_ERROR'));
          return;
        }
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(new AccessPolicyError('FS_ERROR'));
        }
      });
    } catch {
      reject(new AccessPolicyError('FS_ERROR'));
    }
  });
}

function resultPath(item) {
  for (const key of ['path', 'Path', 'fullName', 'FullName']) {
    if (Object.hasOwn(item, key)) return item[key];
  }
  return undefined;
}

function resultFlag(item) {
  for (const key of ['reparsePoint', 'ReparsePoint', 'isReparsePoint', 'IsReparsePoint']) {
    if (Object.hasOwn(item, key)) {
      if (typeof item[key] !== 'boolean') fail('FS_ERROR');
      return item[key];
    }
  }
  for (const key of ['attributes', 'Attributes']) {
    if (Object.hasOwn(item, key)) {
      if (!Number.isSafeInteger(item[key])) fail('FS_ERROR');
      return (item[key] & 1024) !== 0;
    }
  }
  fail('FS_ERROR');
}

function parseReparseResult(result, paths) {
  const expected = new Map(paths.map(candidate => [pathKey(candidate), candidate]));
  const flags = new Map();
  const mark = (candidate, flag) => {
    let absolute;
    try {
      absolute = parseAbsolutePath(candidate);
    } catch {
      fail('FS_ERROR');
    }
    const key = pathKey(absolute);
    if (!expected.has(key) || typeof flag !== 'boolean') fail('FS_ERROR');
    flags.set(key, flag);
  };

  if (Array.isArray(result)) {
    if (result.length === 0) {
      if (paths.length > 0) fail('FS_ERROR');
      return;
    }
    if (result.every(value => typeof value === 'boolean')) {
      if (result.length !== paths.length) fail('FS_ERROR');
      result.forEach((flag, index) => mark(paths[index], flag));
    } else if (result.every(value => typeof value === 'string')) {
      result.forEach(candidate => mark(candidate, true));
    } else if (result.every(isPlainObject)) {
      for (let index = 0; index < result.length; index += 1) {
        const item = result[index];
        const candidate = resultPath(item);
        if (candidate !== undefined) {
          mark(candidate, resultFlag(item));
        } else {
          if (result.length !== paths.length) fail('FS_ERROR');
          mark(paths[index], resultFlag(item));
        }
      }
    } else {
      fail('FS_ERROR');
    }
  } else if (isPlainObject(result)) {
    if (Object.hasOwn(result, 'reparsePoints') || Object.hasOwn(result, 'ReparsePoints')) {
      parseReparseResult(result.reparsePoints ?? result.ReparsePoints, paths);
    } else if (resultPath(result) !== undefined ||
      ['reparsePoint', 'ReparsePoint', 'isReparsePoint', 'IsReparsePoint', 'attributes', 'Attributes']
        .some(key => Object.hasOwn(result, key))) {
      const candidate = resultPath(result);
      const flag = resultFlag(result);
      if (candidate === undefined) {
        paths.forEach(item => mark(item, flag));
      } else {
        mark(candidate, flag);
      }
    } else if (Reflect.ownKeys(result).length === 0) {
      if (paths.length > 0) fail('FS_ERROR');
      return;
    } else {
      for (const key of Reflect.ownKeys(result)) {
        if (typeof key !== 'string') fail('FS_ERROR');
        const value = result[key];
        if (typeof value === 'boolean') {
          mark(key, value);
        } else if (isPlainObject(value)) {
          mark(key, resultFlag(value));
        } else {
          fail('FS_ERROR');
        }
      }
    }
  } else {
    fail('FS_ERROR');
  }

  if ([...flags.values()].some(Boolean)) fail('ACCESS_BLOCKED');
  // Uma resposta parcial nao pode ser tratada como "sem reparse points": falha fechado.
  if (paths.length > 0 && flags.size !== expected.size) fail('FS_ERROR');
}

class AccessPolicy {
  constructor(options = {}) {
    assertDataKeys(options, ['root', 'roots', 'workspacesFile', 'reparsePointCheck']);
    const rootInput = options.root === undefined ?
      (process.env.ORION_ROOT === undefined ? DEFAULT_ROOT : process.env.ORION_ROOT) : options.root;
    const root = parseAbsolutePath(rootInput);
    const workspacesFile = options.workspacesFile === undefined ?
      path.join(root, '01-INTERFACE', 'config', 'security', 'workspaces.json') :
      parseAbsolutePath(options.workspacesFile);
    if (!inside(root, workspacesFile)) fail('ACCESS_BLOCKED');
    if (options.reparsePointCheck !== undefined && typeof options.reparsePointCheck !== 'function') {
      fail('INVALID_REQUEST');
    }
    const roots = options.roots === undefined ? [root] : this._normaliseRoots(options.roots);

    this._root = root;
    this._roots = roots;
    this._workspacesFile = workspacesFile;
    this._reparsePointCheck = options.reparsePointCheck || defaultReparsePointCheck;
    this._rootIdentity = null;
    this._grants = new Map();
    this._closed = false;
  }

  _normaliseRoots(input) {
    assertArray(input, 1, MAX_LIST_ITEMS);
    const roots = [];
    for (const candidate of input) {
      const root = relocateLegacyPath(candidate, this._root || path.resolve(process.cwd()));
      const key = IS_WINDOWS ? root.toLowerCase() : root;
      if (!roots.some(item => item.key === key)) roots.push({ key, path: root });
    }
    return roots.map(item => item.path);
  }

  setRoots(input) {
    this._assertOpen();
    this._roots = this._normaliseRoots(input);
    this._rootIdentity = null;
    return this._roots.slice();
  }

  getRoots() {
    return this._roots.slice();
  }

  _assertOpen() {
    if (this._closed) fail('CLOSED');
  }

  async _verifyReparse(paths) {
    let result;
    try {
      result = await this._reparsePointCheck(Object.freeze([...paths]));
    } catch {
      fail('FS_ERROR');
    }
    this._assertOpen();
    parseReparseResult(result, paths);
  }

  async _inspectPath(absolutePath, expectedKind) {
    const lexicalPath = parseAbsolutePath(absolutePath);
    const anchor = path.parse(lexicalPath).root;
    const chain = [anchor];
    const stats = [];
    let current = anchor;
    let stat = await filesystemBoundary(() => fs.lstat(current));
    if (stat.isSymbolicLink() || !stat.isDirectory()) fail('ACCESS_BLOCKED');
    stats.push(stat);

    const components = lexicalPath.slice(anchor.length).split(/[\\/]/).filter(Boolean);
    for (let index = 0; index < components.length; index += 1) {
      current = path.join(current, components[index]);
      chain.push(current);
      stat = await filesystemBoundary(() => fs.lstat(current));
      if (stat.isSymbolicLink()) fail('ACCESS_BLOCKED');
      const isFinal = index === components.length - 1;
      if (!isFinal && !stat.isDirectory()) fail('NOT_FOUND');
      if (isFinal && expectedKind === 'directory' && !stat.isDirectory()) fail('NOT_FOUND');
      if (isFinal && expectedKind === 'file' && !stat.isFile()) fail('NOT_FOUND');
      if (isFinal && expectedKind === 'any' && !stat.isFile() && !stat.isDirectory()) fail('ACCESS_BLOCKED');
      stats.push(stat);
    }

    await this._verifyReparse(chain);
    const canonicalPath = await filesystemBoundary(() => fs.realpath(lexicalPath));
    if (!samePath(canonicalPath, lexicalPath)) fail('ACCESS_BLOCKED');
    const finalStat = await filesystemBoundary(() => fs.lstat(canonicalPath));
    if (finalStat.isSymbolicLink() || !sameIdentity(finalStat, stats[stats.length - 1])) {
      fail('ACCESS_BLOCKED');
    }
    if (expectedKind === 'directory' && !finalStat.isDirectory()) fail('NOT_FOUND');
    if (expectedKind === 'file' && !finalStat.isFile()) fail('NOT_FOUND');
    if (expectedKind === 'any' && !finalStat.isFile() && !finalStat.isDirectory()) fail('ACCESS_BLOCKED');
    this._assertOpen();
    return { realPath: canonicalPath, stat: finalStat };
  }

  async _resolvePhysical(candidate, boundaryRoot, expectedKind = 'any', blockSensitive = false) {
    const lexicalPath = parseAbsolutePath(candidate);
    let boundary = null;
    if (boundaryRoot !== null && boundaryRoot !== undefined) {
      const lexicalBoundary = parseAbsolutePath(boundaryRoot);
      if (!inside(lexicalBoundary, lexicalPath)) fail('ACCESS_BLOCKED');
      boundary = await this._inspectPath(lexicalBoundary, 'directory');
    }

    const info = await this._inspectPath(lexicalPath, expectedKind);
    if (boundary && !inside(boundary.realPath, info.realPath)) fail('ACCESS_BLOCKED');
    if (blockSensitive) {
      checkSensitivePath(lexicalPath);
      checkSensitivePath(info.realPath);
    }
    return info;
  }

  async _policyRoot() {
    const info = await this._resolvePhysical(this._root, null, 'directory', true);
    const identity = { dev: info.stat.dev, ino: info.stat.ino };
    if (this._rootIdentity && !sameIdentity(this._rootIdentity, identity)) fail('ACCESS_BLOCKED');
    this._rootIdentity = identity;
    return info;
  }

  async _readHandle(handle, maxBytes, expectedStat) {
    this._assertOpen();
    const before = await filesystemBoundary(() => handle.stat());
    if (!before.isFile() || !sameFileSnapshot(before, expectedStat)) fail('ACCESS_BLOCKED');
    if (before.size > maxBytes) fail('LIMIT_EXCEEDED');
    const allocation = Math.min(before.size, maxBytes) + 1;
    if (allocation > 0x7fffffff) fail('LIMIT_EXCEEDED');
    const buffer = Buffer.alloc(allocation);
    let total = 0;
    while (total < buffer.length) {
      const read = await filesystemBoundary(() => handle.read(
        buffer, total, buffer.length - total, total
      ));
      if (!Number.isSafeInteger(read.bytesRead) || read.bytesRead < 0) fail('FS_ERROR');
      if (read.bytesRead === 0) break;
      total += read.bytesRead;
    }
    if (total > maxBytes) fail('LIMIT_EXCEEDED');
    const after = await filesystemBoundary(() => handle.stat());
    if (!after.isFile() || !sameFileSnapshot(after, expectedStat) ||
        !sameFileSnapshot(after, before) || total !== after.size) {
      fail('ACCESS_BLOCKED');
    }
    this._assertOpen();
    return Buffer.from(buffer.subarray(0, total));
  }

  async _readInfoFile(info, maxBytes) {
    const handle = await filesystemBoundary(() => fs.open(info.realPath, READ_FLAGS));
    try {
      return await this._readHandle(handle, maxBytes, info.stat);
    } finally {
      await filesystemBoundary(() => handle.close());
    }
  }

  async _loadWorkspaces() {
    await this._policyRoot();
    const configInfo = await this._resolvePhysical(this._workspacesFile, this._root, 'file');
    const content = await this._readInfoFile(configInfo, MAX_CONFIG_BYTES);
    let config;
    try {
      config = JSON.parse(content.toString('utf8').replace(/^\uFEFF/, ''));
    } catch {
      fail('INVALID_REQUEST');
    }
    assertExactKeys(config, ['schemaVersion', 'workspaces']);
    if (config.schemaVersion !== 1) fail('INVALID_REQUEST');
    assertArray(config.workspaces, 0, MAX_LIST_ITEMS);
    const ids = new Set();
    const entries = config.workspaces.map(item => {
      assertExactKeys(item, ['id', 'label', 'path', 'enabled', 'permissions']);
      assertString(item.id, 64, { minimum: 1 });
      if (!ID_PATTERN.test(item.id)) fail('INVALID_REQUEST');
      const idKey = IS_WINDOWS ? item.id.toLowerCase() : item.id;
      if (ids.has(idKey)) fail('INVALID_REQUEST');
      ids.add(idKey);
      assertString(item.label, 200, { minimum: 1 });
      const workspacePath = relocateLegacyPath(item.path, this._root);
      if (!inside(this._root, workspacePath)) fail('ACCESS_BLOCKED');
      if (typeof item.enabled !== 'boolean') fail('INVALID_REQUEST');
      assertExactKeys(item.permissions, ['read', 'write', 'execute']);
      for (const permission of ['read', 'write', 'execute']) {
        if (typeof item.permissions[permission] !== 'boolean') fail('INVALID_REQUEST');
      }
      return {
        id: item.id,
        label: item.label,
        path: workspacePath,
        enabled: item.enabled,
        permissions: {
          read: item.permissions.read,
          write: item.permissions.write,
          execute: item.permissions.execute
        }
      };
    });
    return entries;
  }

  async listWorkspaces() {
    try {
      this._assertOpen();
      const entries = await this._loadWorkspaces();
      return entries.filter(entry => entry.enabled).map(entry => ({
        id: entry.id,
        label: entry.label,
        permissions: { ...entry.permissions }
      }));
    } catch (error) {
      throw sanitized(error);
    }
  }

  async resolveWorkspacePath(workspaceId, relativePath = '', permission = 'read') {
    try {
      this._assertOpen();
      assertString(workspaceId, 64, { minimum: 1 });
      if (!ID_PATTERN.test(workspaceId)) fail('INVALID_REQUEST');
      if (!['read', 'write', 'execute'].includes(permission)) fail('INVALID_REQUEST');
      const components = relativeComponents(relativePath);
      const entries = await this._loadWorkspaces();
      const workspace = entries.find(entry => entry.id === workspaceId && entry.enabled);
      if (!workspace) fail('ACCESS_BLOCKED');
      if (workspace.permissions[permission] !== true) fail('ACCESS_BLOCKED');
      const workspaceInfo = await this._resolvePhysical(workspace.path, this._root, 'directory', true);
      const candidate = path.resolve(workspaceInfo.realPath, ...components);
      const info = await this._resolvePhysical(candidate, workspaceInfo.realPath, 'any', true);
      return info.realPath;
    } catch (error) {
      throw sanitized(error);
    }
  }

  async authorizeExecutable(candidate, allowedRoots) {
    try {
      this._assertOpen();
      const lexicalCandidate = parseAbsolutePath(candidate);
      assertArray(allowedRoots, 1, MAX_LIST_ITEMS);
      const roots = [];
      for (const allowedRoot of allowedRoots) {
        const lexicalRoot = parseAbsolutePath(allowedRoot);
        const info = await this._resolvePhysical(lexicalRoot, null, 'directory');
        roots.push({ lexicalPath: lexicalRoot, realPath: info.realPath });
      }
      if (!roots.some(root => inside(root.lexicalPath, lexicalCandidate))) fail('ACCESS_BLOCKED');
      const info = await this._resolvePhysical(lexicalCandidate, null, 'file');
      if (!roots.some(root => inside(root.realPath, info.realPath))) fail('ACCESS_BLOCKED');
      if (path.extname(info.realPath).toLowerCase() !== '.exe') fail('ACCESS_BLOCKED');
      return info.realPath;
    } catch (error) {
      throw sanitized(error);
    }
  }

  assertToolName(toolName) {
    if (typeof toolName !== 'string' || !TOOL_SET.has(toolName)) fail('INVALID_REQUEST');
  }

  async _authorizeMcpInfo(candidate, toolName, expectedKind = 'any') {
    this.assertToolName(toolName);
    let lexicalPath;
    if (typeof candidate === 'string' && (/^[\\/]/.test(candidate) || /^[a-z]:/i.test(candidate))) {
      lexicalPath = parseAbsolutePath(candidate);
    } else {
      const components = relativeComponents(candidate, { allowEmpty: false });
      lexicalPath = path.resolve(this._root, ...components);
    }
    const scope = this._roots
      .map(root => path.resolve(root))
      .find(root => inside(root, lexicalPath));
    if (!scope) fail('ACCESS_BLOCKED');
    const rootInfo = await this._resolvePhysical(scope, null, 'directory', true);
    return this._resolvePhysical(lexicalPath, rootInfo.realPath, expectedKind, true);
  }

  async validateScopePath(candidate) {
    try {
      this._assertOpen();
      const info = await this._resolvePhysical(parseAbsolutePath(candidate), null, 'directory', true);
      return info.realPath;
    } catch (error) {
      throw sanitized(error);
    }
  }

  async inspectWriteTarget(candidate, options = {}) {
    try {
      this._assertOpen();
      assertExactKeys(options, ['scopePath', 'kind', 'allowMissing']);
      if (!['file', 'directory', 'any'].includes(options.kind) || typeof options.allowMissing !== 'boolean') {
        fail('INVALID_REQUEST');
      }
      const lexicalPath = parseAbsolutePath(candidate);
      const lexicalScope = parseAbsolutePath(options.scopePath);
      if (!inside(lexicalScope, lexicalPath) ||
          (options.kind === 'file' && samePath(lexicalScope, lexicalPath))) {
        fail('ACCESS_BLOCKED');
      }
      const scopeInfo = await this._resolvePhysical(lexicalScope, null, 'directory');
      const relative = path.relative(scopeInfo.realPath, lexicalPath);
      if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        fail('ACCESS_BLOCKED');
      }
      const components = relative.split(/[\\/]/).filter(Boolean);
      const chain = [scopeInfo.realPath];
      const stats = [scopeInfo.stat];
      let current = scopeInfo.realPath;
      let exists = true;
      let missingIndex = -1;
      for (let index = 0; index < components.length; index += 1) {
        current = path.join(current, components[index]);
        let stat;
        try {
          stat = await filesystemBoundary(() => fs.lstat(current));
        } catch (error) {
          if (error.code !== 'NOT_FOUND') throw error;
          if (!options.allowMissing) fail('NOT_FOUND');
          exists = false;
          missingIndex = index;
          break;
        }
        if (stat.isSymbolicLink()) fail('ACCESS_BLOCKED');
        const isFinal = index === components.length - 1;
        if (!isFinal && !stat.isDirectory()) fail('NOT_FOUND');
        if (isFinal && options.kind === 'directory' && !stat.isDirectory()) fail('NOT_FOUND');
        if (isFinal && options.kind === 'file' && !stat.isFile()) fail('NOT_FOUND');
        if (isFinal && options.kind === 'any' && !stat.isFile() && !stat.isDirectory()) fail('ACCESS_BLOCKED');
        chain.push(current);
        stats.push(stat);
      }
      await this._verifyReparse(chain);
      let realPath = lexicalPath;
      let finalStat = null;
      if (exists) {
        realPath = await filesystemBoundary(() => fs.realpath(lexicalPath));
        if (!samePath(realPath, lexicalPath) || !inside(scopeInfo.realPath, realPath)) fail('ACCESS_BLOCKED');
        finalStat = await filesystemBoundary(() => fs.lstat(realPath));
        if (finalStat.isSymbolicLink() || !sameIdentity(finalStat, stats[stats.length - 1])) {
          fail('ACCESS_BLOCKED');
        }
      } else {
        const parent = path.dirname(current);
        const canonicalParent = await filesystemBoundary(() => fs.realpath(parent));
        if (!samePath(canonicalParent, parent) || !inside(scopeInfo.realPath, canonicalParent)) {
          fail('ACCESS_BLOCKED');
        }
        try {
          await filesystemBoundary(() => fs.lstat(lexicalPath));
          fail('ACCESS_BLOCKED');
        } catch (error) {
          if (error.code !== 'NOT_FOUND') throw error;
        }
        realPath = path.join(canonicalParent, ...components.slice(missingIndex));
      }
      this._assertOpen();
      const anchor = path.parse(lexicalPath).root;
      const sensitive = lexicalPath.slice(anchor.length).split(/[\\/]/).filter(Boolean).some(sensitiveName);
      return { path: lexicalPath, realPath, exists, stat: finalStat, scopePath: scopeInfo.realPath, sensitive };
    } catch (error) {
      throw sanitized(error);
    }
  }

  async authorizeMcpPath(candidate, toolName) {
    try {
      this._assertOpen();
      const info = await this._authorizeMcpInfo(candidate, toolName, 'any');
      return info.realPath;
    } catch (error) {
      throw sanitized(error);
    }
  }

  async validateMcpToolCall(toolName, args) {
    try {
      this._assertOpen();
      this.assertToolName(toolName);
      if (!isPlainObject(args)) fail('INVALID_REQUEST');
      assertJsonSafe(args);
      let payload;
      try {
        payload = JSON.stringify(args);
      } catch {
        fail('INVALID_REQUEST');
      }
      if (typeof payload !== 'string' || Buffer.byteLength(payload, 'utf8') > MAX_PAYLOAD_BYTES) {
        fail('LIMIT_EXCEEDED');
      }

      const validated = {};
      if (toolName === 'list_allowed_directories') {
        assertExactKeys(args, []);
        return validated;
      }

      if (['list_directory', 'get_file_info'].includes(toolName)) {
        assertExactKeys(args, ['path'], ['path']);
        const kind = toolName === 'list_directory' ? 'directory' : 'any';
        validated.path = (await this._authorizeMcpInfo(args.path, toolName, kind)).realPath;
        return validated;
      }

      if (toolName === 'read_text_file' || toolName === 'read_file') {
        assertDataKeys(args, ['path', 'head', 'tail'], ['path']);
        validated.path = (await this._authorizeMcpInfo(args.path, toolName, 'file')).realPath;
        for (const key of ['head', 'tail']) {
          if (Object.hasOwn(args, key)) {
            assertInteger(args[key], 0);
            validated[key] = args[key];
          }
        }
        return validated;
      }

      if (toolName === 'read_media_file') {
        assertExactKeys(args, ['path'], ['path']);
        validated.path = (await this._authorizeMcpInfo(args.path, toolName, 'file')).realPath;
        return validated;
      }

      if (toolName === 'read_multiple_files') {
        assertExactKeys(args, ['paths'], ['paths']);
        assertArray(args.paths, 1, MAX_LIST_ITEMS);
        validated.paths = [];
        for (const candidate of args.paths) {
          validated.paths.push((await this._authorizeMcpInfo(candidate, toolName, 'file')).realPath);
        }
        return validated;
      }

      if (toolName === 'list_directory_with_sizes') {
        assertDataKeys(args, ['path', 'sortBy'], ['path']);
        validated.path = (await this._authorizeMcpInfo(args.path, toolName, 'directory')).realPath;
        if (Object.hasOwn(args, 'sortBy')) {
          if (args.sortBy !== 'name' && args.sortBy !== 'size') fail('INVALID_REQUEST');
          validated.sortBy = args.sortBy;
        }
        return validated;
      }

      if (toolName === 'directory_tree') {
        assertDataKeys(args, ['path', 'excludePatterns', 'depth'], ['path']);
        validated.path = (await this._authorizeMcpInfo(args.path, toolName, 'directory')).realPath;
        if (Object.hasOwn(args, 'excludePatterns')) {
          assertArray(args.excludePatterns, 0, MAX_LIST_ITEMS);
          validated.excludePatterns = args.excludePatterns.map(validatePattern);
        }
        if (Object.hasOwn(args, 'depth')) {
          assertInteger(args.depth, 1, 8);
          validated.depth = args.depth;
        }
        return validated;
      }

      assertDataKeys(args, ['path', 'pattern', 'excludePatterns'], ['path', 'pattern']);
      validated.path = (await this._authorizeMcpInfo(args.path, toolName, 'directory')).realPath;
      validated.pattern = validatePattern(args.pattern);
      if (Object.hasOwn(args, 'excludePatterns')) {
        assertArray(args.excludePatterns, 0, MAX_LIST_ITEMS);
        validated.excludePatterns = args.excludePatterns.map(validatePattern);
      }
      return validated;
    } catch (error) {
      throw sanitized(error);
    }
  }

  async validateMcpConfiguration(config, options = {}) {
    try {
      this._assertOpen();
      assertDataKeys(options, ['nodeExecutable', 'mcpEntry', 'root', 'roots'],
        ['nodeExecutable', 'mcpEntry', 'root'], 'INVALID_CONFIG');
      const configuredRoot = relocateLegacyPath(options.root, this._root);
      const roots = options.roots === undefined ? [configuredRoot] : this._normaliseRoots(options.roots);
      const rootInfos = [];
      for (const root of roots) {
        rootInfos.push(await this._resolvePhysical(root, null, 'directory', true));
      }
      if (!rootInfos.some(info => inside(info.realPath, configuredRoot))) fail('INVALID_CONFIG');
      const nodePath = relocateLegacyPath(options.nodeExecutable, this._root);
      const entryPath = relocateLegacyPath(options.mcpEntry, this._root);
      if (path.basename(entryPath) !== 'index.js' || path.basename(path.dirname(entryPath)) !== 'dist') {
        fail('INVALID_CONFIG');
      }
      const expectedCwd = path.dirname(path.dirname(entryPath));
      const entryRoot = rootInfos.find(info => inside(info.realPath, entryPath));
      if (!entryRoot) fail('INVALID_CONFIG');

      assertExactKeys(config, ['mcpServers'], 'INVALID_CONFIG');
      assertExactKeys(config.mcpServers, ['filesystem'], 'INVALID_CONFIG');
      const filesystem = config.mcpServers.filesystem;
      assertExactKeys(filesystem, ['command', 'args', 'cwd', 'timeout_ms'], 'INVALID_CONFIG');
      assertArray(filesystem.args, 3 + roots.length, 3 + roots.length, 'INVALID_CONFIG');
      const configuredCommand = relocateLegacyPath(filesystem.command, this._root);
      const configuredEntry = relocateLegacyPath(filesystem.args[0], this._root);
      const configuredCwd = relocateLegacyPath(filesystem.cwd, this._root);
      const configuredRoots = filesystem.args.slice(3).map(item => relocateLegacyPath(item, this._root));
      if (!samePath(configuredCommand, nodePath) || !samePath(configuredCwd, expectedCwd) ||
          !samePath(configuredEntry, entryPath) ||
          filesystem.args[1] !== '--read-only' ||
          filesystem.args[2] !== '--confine-roots' ||
          !roots.every((root, index) => samePath(configuredRoots[index], root))) {
        fail('INVALID_CONFIG');
      }
      assertInteger(filesystem.timeout_ms, 1, 60000, 'INVALID_CONFIG');

      const nodeInfo = await this._resolvePhysical(nodePath, null, 'file');
      if (path.extname(nodeInfo.realPath).toLowerCase() !== '.exe') fail('INVALID_CONFIG');
      const entryInfo = await this._resolvePhysical(entryPath, entryRoot.realPath, 'file', true);
      const cwdInfo = await this._resolvePhysical(expectedCwd, entryRoot.realPath, 'directory', true);
      if (!samePath(cwdInfo.realPath, path.dirname(path.dirname(entryInfo.realPath)))) fail('INVALID_CONFIG');

      return {
        mcpServers: {
          filesystem: {
            command: nodeInfo.realPath,
            args: [entryInfo.realPath, '--read-only', '--confine-roots',
              ...rootInfos.map(info => info.realPath)],
            cwd: cwdInfo.realPath,
            timeout_ms: filesystem.timeout_ms
          }
        }
      };
    } catch (error) {
      throw sanitized(error);
    }
  }

  async grantAttachments(filePaths, options = {}) {
    try {
      this._assertOpen();
      assertDataKeys(options, ['source', 'agentId', 'expiresInMs']);
      assertString(options.source, 256, { minimum: 1 });
      assertString(options.agentId, 256, { minimum: 1 });
      const expiresInMs = options.expiresInMs === undefined ? 60000 : options.expiresInMs;
      assertInteger(expiresInMs, 1);
      const expiresAt = Date.now() + expiresInMs;
      if (!Number.isSafeInteger(expiresAt)) fail('INVALID_REQUEST');
      assertArray(filePaths, 1, Number.MAX_SAFE_INTEGER);

      const verified = [];
      for (const candidate of filePaths) {
        const info = await this._resolvePhysical(parseAbsolutePath(candidate), null, 'file');
        verified.push(info);
      }

      const descriptors = verified.map(info => {
        const descriptor = Object.freeze({
          grantId: randomUUID(),
          realPath: info.realPath,
          sizeBytes: info.stat.size,
          mtimeMs: info.stat.mtimeMs,
          dev: info.stat.dev,
          ino: info.stat.ino,
          expiresAt
        });
        this._grants.set(descriptor.grantId, {
          descriptor,
          source: options.source,
          agentId: options.agentId
        });
        return { ...descriptor };
      });
      return descriptors;
    } catch (error) {
      throw sanitized(error);
    }
  }

  async readGrantedAttachment(grantId, maxBytes) {
    let handle = null;
    try {
      this._assertOpen();
      assertString(grantId, 64, { minimum: 1 });
      assertInteger(maxBytes, 0);
      const grant = this._grants.get(grantId);
      this._grants.delete(grantId);
      if (!grant || Date.now() >= grant.descriptor.expiresAt) fail('GRANT_EXPIRED');
      if (grant.descriptor.sizeBytes > maxBytes) fail('LIMIT_EXCEEDED');

      const beforeOpen = await this._resolvePhysical(grant.descriptor.realPath, null, 'file');
      if (!samePath(beforeOpen.realPath, grant.descriptor.realPath) ||
          !sameFileSnapshot(beforeOpen.stat, grant.descriptor)) {
        fail('ACCESS_BLOCKED');
      }
      handle = await filesystemBoundary(() => fs.open(beforeOpen.realPath, READ_FLAGS));
      const afterOpen = await this._resolvePhysical(grant.descriptor.realPath, null, 'file');
      if (!samePath(afterOpen.realPath, grant.descriptor.realPath) ||
          !sameFileSnapshot(afterOpen.stat, grant.descriptor)) {
        fail('ACCESS_BLOCKED');
      }
      const content = await this._readHandle(handle, maxBytes, grant.descriptor);
      this._assertOpen();
      return content;
    } catch (error) {
      throw sanitized(error);
    } finally {
      if (handle) await filesystemBoundary(() => handle.close());
    }
  }

  async close() {
    this._closed = true;
    this._grants.clear();
  }
}

module.exports = { AccessPolicy, relocateLegacyPath, parseAbsolutePath };
