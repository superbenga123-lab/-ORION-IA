'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { AccessPolicy } = require('../../../05-APLICACAO/services/access-policy.cjs');

const TEST_TMP = path.join(os.tmpdir(), 'orion-ia-tests');

function pathKey(value) {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

async function write(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content);
}

async function rejectsSanitized(promise, code, forbiddenPaths = []) {
  await assert.rejects(promise, error => {
    assert.ok(error instanceof Error);
    assert.equal(typeof error.message, 'string');
    if (code !== undefined) assert.equal(error.code, code);
    const exposed = `${error.name}\n${error.message}\n${error.stack || ''}`;
    for (const rawPath of forbiddenPaths) {
      assert.ok(!exposed.includes(rawPath), 'Erro expôs um caminho bruto.');
    }
    return true;
  });
}

async function fixture(t, options = {}) {
  await fs.mkdir(TEST_TMP, { recursive: true });
  const container = await fs.mkdtemp(path.join(TEST_TMP, 'access-policy-'));
  const root = path.join(container, 'root');
  const workspace = path.join(root, 'workspace');
  const external = path.join(container, 'external');
  const workspacesFile = path.join(root, 'config', 'workspaces.json');
  const policies = [];
  const links = [];

  t.after(async () => {
    await Promise.all(policies.map(policy => policy.close()));
    for (const link of links.reverse()) await fs.rm(link, { recursive: true, force: true });
    await fs.rm(container, { recursive: true, force: true });
  });

  await fs.mkdir(path.join(workspace, 'sub'), { recursive: true });
  await fs.mkdir(path.join(root, 'bin'), { recursive: true });
  await fs.mkdir(external, { recursive: true });
  await write(path.join(workspace, 'hello.txt'), 'hello\n');
  await write(path.join(workspace, 'sub', 'second.txt'), 'second\n');
  await write(path.join(root, 'bin', 'tool.exe'), 'MZ-fixture');
  await write(path.join(root, 'bin', 'not-a-tool.txt'), 'text');
  await write(path.join(external, 'outside.exe'), 'MZ-outside');
  await write(path.join(external, 'attachment.bin'), Buffer.from([0, 1, 2, 255]));
  await write(workspacesFile, JSON.stringify({
    schemaVersion: 1,
    workspaces: [
      {
        id: 'sandbox',
        label: 'Sandbox',
        path: workspace,
        enabled: true,
        permissions: { read: true, write: false, execute: false }
      },
      {
        id: 'disabled',
        label: 'Disabled',
        path: workspace,
        enabled: false,
        permissions: { read: true, write: true, execute: true }
      }
    ]
  }));

  const policy = new AccessPolicy({
    root,
    workspacesFile,
    reparsePointCheck: options.reparsePointCheck || (async paths => paths.map(path => ({ path, reparsePoint: false })))
  });
  policies.push(policy);

  return {
    container,
    root,
    workspace,
    external,
    workspacesFile,
    policy,
    policies,
    links,
    addPolicy(checker) {
      const created = new AccessPolicy({
        root,
        workspacesFile,
        ...(checker === undefined ? {} : { reparsePointCheck: checker })
      });
      policies.push(created);
      return created;
    },
    async junction(target, linkPath) {
      assert.ok(pathKey(target).startsWith(`${pathKey(container)}${path.sep}`));
      assert.ok(pathKey(linkPath).startsWith(`${pathKey(container)}${path.sep}`));
      try {
        await fs.symlink(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
      } catch (error) {
        if (['EPERM', 'EACCES', 'ENOTSUP', 'ENOSYS'].includes(error.code)) {
          t.skip(`Criação de junction indisponível (${error.code}).`);
          return false;
        }
        throw error;
      }
      links.push(linkPath);
      assert.ok((await fs.lstat(linkPath)).isSymbolicLink());
      return true;
    }
  };
}

async function mcpConfigurationFixture(f) {
  const nodeExecutable = path.join(f.root, 'runtime', 'node.exe');
  const mcpEntry = path.join(f.root, 'mcp', 'dist', 'index.js');
  await write(nodeExecutable, 'MZ-node');
  await write(mcpEntry, "'use strict';\n");
  const options = { nodeExecutable, mcpEntry, root: f.root };
  const config = {
    mcpServers: {
      filesystem: {
        command: nodeExecutable,
        args: [mcpEntry, '--read-only', '--confine-roots', f.root],
        cwd: path.dirname(path.dirname(mcpEntry)),
        timeout_ms: 30000
      }
    }
  };
  return { config, options, nodeExecutable, mcpEntry };
}

test('listWorkspaces expõe somente workspaces habilitados e permissões booleanas', async t => {
  const f = await fixture(t);
  assert.deepEqual(await f.policy.listWorkspaces(), [{
    id: 'sandbox',
    label: 'Sandbox',
    permissions: { read: true, write: false, execute: false }
  }]);
});

test('resolveWorkspacePath autoriza leitura e bloqueia permissões/ids inválidos', async t => {
  const f = await fixture(t);
  const expected = await fs.realpath(path.join(f.workspace, 'sub', 'second.txt'));
  assert.equal(
    pathKey(await f.policy.resolveWorkspacePath('sandbox', 'sub\\second.txt')),
    pathKey(expected)
  );
  await rejectsSanitized(f.policy.resolveWorkspacePath('sandbox', '', 'write'), 'ACCESS_BLOCKED');
  await rejectsSanitized(f.policy.resolveWorkspacePath('sandbox', '', 'execute'), 'ACCESS_BLOCKED');
  await rejectsSanitized(f.policy.resolveWorkspacePath('unknown', ''), 'ACCESS_BLOCKED');
  await rejectsSanitized(f.policy.resolveWorkspacePath('disabled', ''), 'ACCESS_BLOCKED');
  await rejectsSanitized(f.policy.resolveWorkspacePath('sandbox', '', 'admin'), 'INVALID_REQUEST');
  if (process.platform === 'win32') {
    const expectedHello = await fs.realpath(path.join(f.workspace, 'hello.txt'));
    assert.equal(
      pathKey(await f.policy.resolveWorkspacePath('sandbox', 'HELLO.TXT')),
      pathKey(expectedHello)
    );
  }
});

test('resolveWorkspacePath bloqueia traversal, absolutos, UNC, ADS, devices e componentes inválidos', async t => {
  const f = await fixture(t);
  const invalid = [
    '../external/attachment.bin',
    '..\\external\\attachment.bin',
    path.join(f.external, 'attachment.bin'),
    '\\\\server\\share\\file.txt',
    'hello.txt:stream',
    'NUL',
    'nul.txt',
    'bad\0name',
    'bad:name',
    'trailing.',
    '.',
    'sub/../hello.txt',
    '/etc/passwd',
    'C:\\Windows\\win.ini'
  ];
  for (const candidate of invalid) {
    await rejectsSanitized(
      f.policy.resolveWorkspacePath('sandbox', candidate),
      undefined,
      [f.root, f.external]
    );
  }
});

test('authorizeExecutable aceita apenas .exe real dentro de uma raiz permitida', async t => {
  const f = await fixture(t);
  const allowedRoot = path.join(f.root, 'bin');
  const expected = await fs.realpath(path.join(allowedRoot, 'tool.exe'));
  assert.equal(pathKey(await f.policy.authorizeExecutable(path.join(allowedRoot, 'tool.exe'), [allowedRoot])),
    pathKey(expected));
  await rejectsSanitized(f.policy.authorizeExecutable(path.join(f.external, 'outside.exe'), [allowedRoot]),
    'ACCESS_BLOCKED', [f.external]);
  await rejectsSanitized(f.policy.authorizeExecutable(path.join(allowedRoot, 'not-a-tool.txt'), [allowedRoot]),
    'ACCESS_BLOCKED');
  await rejectsSanitized(f.policy.authorizeExecutable(allowedRoot, [allowedRoot]), 'NOT_FOUND');
  await rejectsSanitized(f.policy.authorizeExecutable(`${expected}:stream`, [allowedRoot]), 'INVALID_PATH');
  await rejectsSanitized(f.policy.authorizeExecutable('\\\\server\\share\\tool.exe', [allowedRoot]),
    'INVALID_PATH');
  await rejectsSanitized(f.policy.authorizeExecutable(expected, []), 'INVALID_REQUEST');
  await rejectsSanitized(f.policy.authorizeExecutable(expected, ['bin']), 'INVALID_PATH');
});

test('authorizeMcpPath confina caminhos e bloqueia nomes sensíveis do filesystem-tree', async t => {
  const f = await fixture(t);
  const sensitive = [
    '.env',
    '.env.local',
    'credentials.json',
    'secrets.yml',
    'id_ed25519',
    'private.key',
    '.git',
    '.qoder',
    'electron-user-data'
  ];
  for (const name of sensitive) {
    const target = path.join(f.workspace, name);
    if (name.includes('.')) await write(target, 'fixture');
    else await fs.mkdir(target, { recursive: true });
    await rejectsSanitized(f.policy.authorizeMcpPath(target, 'get_file_info'), 'ACCESS_BLOCKED');
  }
  assert.equal(
    pathKey(await f.policy.authorizeMcpPath('workspace/hello.txt', 'read_text_file')),
    pathKey(await fs.realpath(path.join(f.workspace, 'hello.txt')))
  );
  await rejectsSanitized(
    f.policy.authorizeMcpPath(path.join(f.external, 'attachment.bin'), 'read_media_file'),
    'ACCESS_BLOCKED',
    [f.external]
  );
  await rejectsSanitized(f.policy.authorizeMcpPath('../external/attachment.bin', 'read_media_file'),
    'INVALID_PATH');
  await rejectsSanitized(f.policy.authorizeMcpPath('workspace/hello.txt:stream', 'read_text_file'),
    'INVALID_PATH');
  await rejectsSanitized(f.policy.authorizeMcpPath('workspace/NUL', 'read_text_file'), 'INVALID_PATH');
  await rejectsSanitized(f.policy.authorizeMcpPath('workspace/hello.txt', 'write_file'), 'INVALID_REQUEST');
});

test('reparsePointCheck recebe caminhos absolutos e falha fechada em resultado ambíguo/erro', async t => {
  const seen = [];
  const blocked = await fixture(t, {
    async reparsePointCheck(paths) {
      seen.push([...paths]);
      return [{ path: paths[paths.length - 1], reparsePoint: true }];
    }
  });
  await rejectsSanitized(blocked.policy.authorizeMcpPath('workspace/hello.txt', 'read_text_file'),
    'ACCESS_BLOCKED');
  assert.ok(seen.length > 0);
  assert.ok(seen.every(paths => paths.every(candidate => path.isAbsolute(candidate))));

  const throwing = await fixture(t, { reparsePointCheck: () => { throw new Error('raw-path-secret'); } });
  await rejectsSanitized(throwing.policy.listWorkspaces(), 'FS_ERROR', [throwing.root]);

  const malformed = await fixture(t, { reparsePointCheck: () => ({ unexpected: true }) });
  await rejectsSanitized(malformed.policy.listWorkspaces(), 'FS_ERROR', [malformed.root]);
});

test('validateMcpToolCall aceita exatamente as dez ferramentas read-only', async t => {
  const f = await fixture(t);
  const file = path.join(f.workspace, 'hello.txt');
  const second = path.join(f.workspace, 'sub', 'second.txt');
  const realFile = await fs.realpath(file);
  const cases = [
    ['list_allowed_directories', {}],
    ['list_directory', { path: f.workspace }],
    ['read_text_file', { path: 'workspace/hello.txt', head: 1, tail: 0 }],
    ['read_file', { path: file }],
    ['read_multiple_files', { paths: ['workspace/hello.txt', second] }],
    ['list_directory_with_sizes', { path: 'workspace', sortBy: 'size' }],
    ['directory_tree', { path: 'workspace', depth: 8, excludePatterns: ['*.tmp', 'node_modules'] }],
    ['search_files', { path: 'workspace', pattern: '**/*.txt', excludePatterns: [] }],
    ['get_file_info', { path: file }],
    ['read_media_file', { path: file }]
  ];
  for (const [toolName, args] of cases) {
    const result = await f.policy.validateMcpToolCall(toolName, args);
    assert.equal(typeof result, 'object');
    if (Object.hasOwn(result, 'path')) assert.equal(pathKey(result.path), pathKey(await fs.realpath(result.path)));
    if (Object.hasOwn(result, 'paths')) {
      assert.equal(result.paths.length, 2);
      assert.equal(pathKey(result.paths[0]), pathKey(realFile));
    }
  }
});

test('validateMcpToolCall rejeita tools/args extras, tipos, listas, payload, profundidade e padrões', async t => {
  const f = await fixture(t);
  const file = path.join(f.workspace, 'hello.txt');
  const invalid = [
    ['write_file', { path: file, content: 'x' }],
    ['list_allowed_directories', { extra: true }],
    ['read_text_file', { path: file, content: 'x' }],
    ['read_text_file', { path: 1 }],
    ['read_text_file', { path: file, head: -1 }],
    ['read_text_file', { path: file, tail: 1.5 }],
    ['read_multiple_files', { paths: file }],
    ['read_multiple_files', { paths: [] }],
    ['list_directory_with_sizes', { path: f.workspace, sortBy: 'date' }],
    ['directory_tree', { path: f.workspace, depth: 0 }],
    ['directory_tree', { path: f.workspace, depth: 9 }],
    ['directory_tree', { path: f.workspace, depth: 1.5 }],
    ['directory_tree', { path: f.workspace, excludePatterns: 'x' }],
    ['search_files', { path: f.workspace, pattern: '' }],
    ['search_files', { path: f.workspace, pattern: 1 }],
    ['search_files', { path: f.workspace, pattern: '../*.txt' }],
    ['search_files', { path: f.workspace, pattern: '\\\\server\\share\\*' }],
    ['read_multiple_files', { paths: Array(51).fill(file) }],
    ['directory_tree', { path: f.workspace, excludePatterns: Array(51).fill('x') }],
    ['search_files', { path: f.workspace, pattern: 'x'.repeat(501) }],
    ['read_multiple_files', { paths: Array(50).fill('a'.repeat(1400)) }],
    ['list_directory', { path: file }],
    ['read_text_file', { path: f.workspace }],
    ['read_text_file', { path: path.join(f.external, 'attachment.bin') }],
    ['read_text_file', { path: '../external/attachment.bin' }],
    ['read_text_file', { path: 'workspace/.env' }]
  ];
  for (const [toolName, args] of invalid) {
    await rejectsSanitized(f.policy.validateMcpToolCall(toolName, args), undefined, [f.root, f.external]);
  }

  let getterCalled = false;
  const accessorArgs = {};
  Object.defineProperty(accessorArgs, 'path', {
    enumerable: true,
    get() {
      getterCalled = true;
      return file;
    }
  });
  await rejectsSanitized(f.policy.validateMcpToolCall('read_text_file', accessorArgs), 'INVALID_REQUEST');
  assert.equal(getterCalled, false);
});

test('junction real é bloqueado e o verificador PowerShell padrão funciona quando suportado', async t => {
  const f = await fixture(t);
  const target = path.join(f.external, 'junction-target');
  const link = path.join(f.workspace, 'junction');
  await write(path.join(target, 'secret.txt'), 'fixture');
  if (!await f.junction(target, link)) return;

  const defaultPolicy = f.addPolicy();
  assert.equal((await defaultPolicy.listWorkspaces())[0].id, 'sandbox');
  await rejectsSanitized(defaultPolicy.authorizeMcpPath(path.join(link, 'secret.txt'), 'read_text_file'),
    'ACCESS_BLOCKED', [target, link]);
  await rejectsSanitized(defaultPolicy.resolveWorkspacePath('sandbox', 'junction/secret.txt'),
    'ACCESS_BLOCKED', [target, link]);
  await rejectsSanitized(defaultPolicy.grantAttachments([path.join(link, 'secret.txt')], {
    source: 'chat',
    agentId: 'agent-1'
  }), 'ACCESS_BLOCKED', [target, link]);
});

test('AccessPolicy aceita múltiplas raízes e bloqueia caminho fora delas', async t => {
  const f = await fixture(t);
  const outside = path.join(f.external, 'attachment.bin');
  const allowed = await f.policy.authorizeMcpPath(outside, 'read_text_file').catch(error => error);
  assert.equal(allowed.code, 'ACCESS_BLOCKED');

  f.policy.setRoots([f.root, f.external]);
  assert.deepEqual(f.policy.getRoots().map(pathKey), [pathKey(f.root), pathKey(f.external)]);
  assert.equal(pathKey(await f.policy.authorizeMcpPath(outside, 'read_text_file')), pathKey(outside));

  f.policy.setRoots([f.root]);
  await rejectsSanitized(f.policy.authorizeMcpPath(outside, 'read_text_file'), 'ACCESS_BLOCKED');
});

test('validateScopePath canonica somente diretorios reais e bloqueia nomes sensíveis', async t => {
  const f = await fixture(t);
  assert.equal(pathKey(await f.policy.validateScopePath(f.workspace)), pathKey(f.workspace));
  assert.equal(pathKey(await f.policy.validateScopePath(f.external)), pathKey(f.external));
  await rejectsSanitized(f.policy.validateScopePath(path.join(f.workspace, 'hello.txt')), 'NOT_FOUND');
  await rejectsSanitized(f.policy.validateScopePath('..\\externo'), 'INVALID_PATH');
  const sensitive = path.join(f.root, '.env');
  await fs.mkdir(sensitive);
  await rejectsSanitized(f.policy.validateScopePath(sensitive), 'ACCESS_BLOCKED');
});

test('validateMcpConfiguration aceita configuração MCP exata', async t => {
  const f = await fixture(t);
  const { config, options, nodeExecutable, mcpEntry } = await mcpConfigurationFixture(f);
  const result = await f.policy.validateMcpConfiguration(config, options);
  assert.deepEqual(result, {
    mcpServers: {
      filesystem: {
        command: await fs.realpath(nodeExecutable),
        args: [await fs.realpath(mcpEntry), '--read-only', '--confine-roots', await fs.realpath(f.root)],
        cwd: await fs.realpath(path.dirname(path.dirname(mcpEntry))),
        timeout_ms: 30000
      }
    }
  });
});

test('validateMcpConfiguration rejeita servidores/campos/args/cwd/timeout fora do contrato', async t => {
  const f = await fixture(t);
  const { config, options } = await mcpConfigurationFixture(f);
  const mutations = [
    value => { value.extra = true; },
    value => { value.mcpServers.other = {}; },
    value => { value.mcpServers.filesystem.env = { SECRET: 'x' }; },
    value => { value.mcpServers.filesystem.command = path.join(f.root, 'other.exe'); },
    value => { value.mcpServers.filesystem.args = value.mcpServers.filesystem.args.slice(1); },
    value => { value.mcpServers.filesystem.args.push('--extra'); },
    value => { value.mcpServers.filesystem.args[2] = '--read-only-dir'; },
    value => { value.mcpServers.filesystem.args[3] = f.external; },
    value => { value.mcpServers.filesystem.cwd = f.root; },
    value => { value.mcpServers.filesystem.timeout_ms = 0; },
    value => { value.mcpServers.filesystem.timeout_ms = 60001; },
    value => { value.mcpServers.filesystem.timeout_ms = 1.5; },
    value => { value.mcpServers.filesystem.timeout_ms = '30000'; }
  ];
  for (const mutate of mutations) {
    const changed = structuredClone(config);
    mutate(changed);
    await rejectsSanitized(f.policy.validateMcpConfiguration(changed, options), 'INVALID_CONFIG');
  }
  await rejectsSanitized(f.policy.validateMcpConfiguration(config, {
    ...options,
    root: f.external
  }), 'INVALID_CONFIG');
});

test('grantAttachments aceita arquivo externo explícito e readGrantedAttachment é de uso único', async t => {
  const f = await fixture(t);
  const externalFile = path.join(f.external, 'attachment.bin');
  const [descriptor] = await f.policy.grantAttachments([externalFile], {
    source: 'chat',
    agentId: 'agent-1'
  });
  assert.deepEqual(Object.keys(descriptor).sort(), [
    'dev', 'expiresAt', 'grantId', 'ino', 'mtimeMs', 'realPath', 'sizeBytes'
  ]);
  const stat = await fs.stat(externalFile);
  assert.equal(pathKey(descriptor.realPath), pathKey(await fs.realpath(externalFile)));
  assert.equal(descriptor.sizeBytes, stat.size);
  assert.equal(descriptor.mtimeMs, stat.mtimeMs);
  assert.equal(descriptor.dev, stat.dev);
  assert.equal(descriptor.ino, stat.ino);
  assert.ok(descriptor.expiresAt > Date.now());

  const grantedRealPath = descriptor.realPath;
  descriptor.realPath = path.join(f.external, 'tampered.bin');
  const observed = [];
  const originalLstat = fs.lstat.bind(fs);
  t.mock.method(fs, 'lstat', async (...args) => {
    const value = await originalLstat(...args);
    observed.push({
      dev: value.dev,
      ino: value.ino,
      size: value.size,
      mtimeMs: value.mtimeMs,
      sameGrantedPath: pathKey(args[0]) === pathKey(grantedRealPath)
    });
    return value;
  });
  let readError;
  let content;
  try {
    content = await f.policy.readGrantedAttachment(descriptor.grantId, stat.size);
  } catch (error) {
    readError = error;
  }
  assert.deepEqual(observed[observed.length - 1], {
    dev: descriptor.dev,
    ino: descriptor.ino,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    sameGrantedPath: true
  });
  assert.equal(pathKey(grantedRealPath), pathKey(await fs.realpath(externalFile)));
  if (readError) throw readError;
  assert.deepEqual(content, Buffer.from([0, 1, 2, 255]));
  await rejectsSanitized(f.policy.readGrantedAttachment(descriptor.grantId, stat.size), 'GRANT_EXPIRED');
});

test('grantAttachments rejeita caminhos inválidos, diretórios, opções inválidas e links', async t => {
  const f = await fixture(t);
  const validOptions = { source: 'chat', agentId: 'agent-1' };
  const invalidPaths = [
    'relative.txt',
    '\\\\server\\share\\file.txt',
    `${path.join(f.external, 'attachment.bin')}:stream`,
    'NUL',
    'bad\0name',
    f.external,
    path.join(f.external, 'missing.bin')
  ];
  for (const candidate of invalidPaths) {
    await rejectsSanitized(f.policy.grantAttachments([candidate], validOptions), undefined, [f.root, f.external]);
  }
  await rejectsSanitized(f.policy.grantAttachments([], validOptions), 'INVALID_REQUEST');
  await rejectsSanitized(f.policy.grantAttachments('not-an-array', validOptions), 'INVALID_REQUEST');
  await rejectsSanitized(f.policy.grantAttachments([path.join(f.external, 'attachment.bin')], {}),
    'INVALID_REQUEST');
  await rejectsSanitized(f.policy.grantAttachments([path.join(f.external, 'attachment.bin')], {
    source: 'chat', agentId: 1
  }), 'INVALID_REQUEST');
  await rejectsSanitized(f.policy.grantAttachments([path.join(f.external, 'attachment.bin')], {
    source: 'chat', agentId: 'agent-1', expiresInMs: 0
  }), 'INVALID_REQUEST');
  await rejectsSanitized(f.policy.grantAttachments([path.join(f.external, 'attachment.bin')], {
    source: 'chat', agentId: 'agent-1', extra: true
  }), 'INVALID_REQUEST');

  const target = path.join(f.external, 'link-target.txt');
  const link = path.join(f.external, 'link.txt');
  await write(target, 'fixture');
  try {
    await fs.symlink(target, link, 'file');
    f.links.push(link);
  } catch (error) {
    if (!['EPERM', 'EACCES', 'ENOTSUP', 'ENOSYS'].includes(error.code)) throw error;
    t.skip(`Criação de symlink indisponível (${error.code}).`);
    return;
  }
  await rejectsSanitized(f.policy.grantAttachments([link], validOptions), 'ACCESS_BLOCKED', [link, target]);
});

test('grant expirado é rejeitado e não pode ser reutilizado', async t => {
  const f = await fixture(t);
  const [descriptor] = await f.policy.grantAttachments([path.join(f.external, 'attachment.bin')], {
    source: 'chat',
    agentId: 'agent-1',
    expiresInMs: 10
  });
  await new Promise(resolve => setTimeout(resolve, 30));
  await rejectsSanitized(f.policy.readGrantedAttachment(descriptor.grantId, 4), 'GRANT_EXPIRED');
  await rejectsSanitized(f.policy.readGrantedAttachment(descriptor.grantId, 4), 'GRANT_EXPIRED');
});

test('substituição de arquivo após grant invalida identidade mesmo com size/mtime preservados', async t => {
  const f = await fixture(t);
  const file = path.join(f.external, 'replace.bin');
  await write(file, 'aaaa');
  const wholeSecond = new Date(Math.floor(Date.now() / 1000) * 1000);
  await fs.utimes(file, wholeSecond, wholeSecond);
  const before = await fs.stat(file);
  const [descriptor] = await f.policy.grantAttachments([file], {
    source: 'chat',
    agentId: 'agent-1'
  });
  await fs.rename(file, `${file}.old`);
  await write(file, 'bbbb');
  await fs.utimes(file, before.atime, before.mtime);
  const after = await fs.stat(file);
  assert.equal(after.size, before.size);
  assert.equal(after.mtimeMs, before.mtimeMs);
  await rejectsSanitized(f.policy.readGrantedAttachment(descriptor.grantId, 4), 'ACCESS_BLOCKED', [file]);
  await rejectsSanitized(f.policy.readGrantedAttachment(descriptor.grantId, 4), 'GRANT_EXPIRED', [file]);
});

test('readGrantedAttachment limita maxBytes e valida o tipo do limite', async t => {
  const f = await fixture(t);
  const file = path.join(f.external, 'limited.bin');
  await write(file, 'abcd');
  const [descriptor] = await f.policy.grantAttachments([file], {
    source: 'chat',
    agentId: 'agent-1'
  });
  await rejectsSanitized(f.policy.readGrantedAttachment(descriptor.grantId, -1), 'INVALID_REQUEST');
  await rejectsSanitized(f.policy.readGrantedAttachment(descriptor.grantId, 1.5), 'INVALID_REQUEST');
  await rejectsSanitized(f.policy.readGrantedAttachment(descriptor.grantId, 3), 'LIMIT_EXCEEDED');
  await rejectsSanitized(f.policy.readGrantedAttachment(descriptor.grantId, 4), 'GRANT_EXPIRED');

  const [second] = await f.policy.grantAttachments([file], { source: 'chat', agentId: 'agent-1' });
  assert.equal((await f.policy.readGrantedAttachment(second.grantId, 4)).toString(), 'abcd');
});

test('readGrantedAttachment revalida fstat depois da leitura por handle', async t => {
  const f = await fixture(t);
  const file = path.join(f.external, 'changing.bin');
  await write(file, 'abcd');
  const [descriptor] = await f.policy.grantAttachments([file], {
    source: 'chat',
    agentId: 'agent-1'
  });
  const originalOpen = fs.open.bind(fs);
  t.mock.method(fs, 'open', async (...args) => {
    const handle = await originalOpen(...args);
    return {
      stat: () => handle.stat(),
      async read(...readArgs) {
        const changedTime = new Date(Date.now() + 5000);
        await fs.utimes(file, changedTime, changedTime);
        return handle.read(...readArgs);
      },
      close: () => handle.close()
    };
  });
  await rejectsSanitized(f.policy.readGrantedAttachment(descriptor.grantId, 4), 'ACCESS_BLOCKED', [file]);
});

test('close limpa concessões e bloqueia novas operações', async t => {
  const f = await fixture(t);
  const [descriptor] = await f.policy.grantAttachments([path.join(f.external, 'attachment.bin')], {
    source: 'chat',
    agentId: 'agent-1'
  });
  await f.policy.close();
  await rejectsSanitized(f.policy.readGrantedAttachment(descriptor.grantId, 4), 'CLOSED');
  await rejectsSanitized(f.policy.listWorkspaces(), 'CLOSED');
  await f.policy.close();
});
