'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { ToolBroker } = require('../../../05-APLICACAO/services/tool-broker.cjs');
const { parseVolumeOutput } = require('../../../05-APLICACAO/services/local-volumes.cjs');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const MCP_ENTRY = path.join(ROOT, '03-MOTOR-IA', 'mcp-filesystem', 'node_modules',
  '@modelcontextprotocol', 'server-filesystem', 'dist', 'index.js');
const MCP_CWD = path.dirname(path.dirname(MCP_ENTRY));

const TOOL_NAMES = [
  'list_allowed_directories', 'list_directory', 'read_text_file', 'read_file',
  'read_multiple_files', 'list_directory_with_sizes', 'directory_tree',
  'search_files', 'get_file_info', 'read_media_file'
];

function rawTools() {
  return TOOL_NAMES.map(name => ({
    name,
    title: name,
    description: 'Leitura de ' + name,
    inputSchema: { type: 'object', properties: {} }
  }));
}

function fixture(options = {}) {
  const hosts = [];
  const rootsCalls = [];
  const policyCalls = [];
  const activities = [];
  const hostFactory = hostOptions => {
    const host = {
      options: hostOptions,
      connected: false,
      closed: false,
      calls: [],
      async start() {
        if (options.failStart) throw new Error('processo MCP indisponivel');
        host.connected = true;
        return host;
      },
      async listTools() {
        return rawTools();
      },
      async callTool(name, args) {
        host.calls.push({ name, args });
        return 'resultado de ' + name;
      },
      async close() {
        host.closed = true;
        host.connected = false;
      }
    };
    hosts.push(host);
    return host;
  };
  const policy = {
    roots: [],
    setRoots(next) {
      rootsCalls.push([...next]);
      policy.roots = [...next];
      return policy.roots;
    },
    async validateMcpToolCall(name, args) {
      policyCalls.push({ name, args });
      if (args.path && /^[\\/]{2}/.test(args.path)) {
        const error = new Error('Acesso bloqueado.');
        error.code = 'ACCESS_BLOCKED';
        throw error;
      }
      return { ...args };
    }
  };
  const broker = new ToolBroker({
    accessPolicy: policy,
    scopeStore: options.scopeStore || null,
    workspaceSession: options.workspaceSession || null,
    writeService: options.writeService || null,
    mcpEntry: MCP_ENTRY,
    mcpCwd: MCP_CWD,
    discoverVolumes: async () => ['C:\\', 'D:\\', 'E:\\', path.join(ROOT)],
    hostFactory,
    fallbackRoots: [ROOT],
    refreshIntervalMs: 60000,
    onActivity: activity => activities.push(activity)
  });
  return { broker, hosts, rootsCalls, policyCalls, activities, policy };
}

function memoryScopes() {
  const scopes = [];
  const store = {
    loaded: false,
    version: 0,
    async load() { this.loaded = true; this.version += 1; },
    async syncVolumes(volumes) {
      for (const volume of volumes) {
        if (!scopes.some(scope => scope.path.toLowerCase() === volume.toLowerCase())) {
          scopes.push({ id: 'scope-' + scopes.length, path: volume, accessMode: 'read', state: 'active', agentId: null, authorizationOrigin: 'automatic-volume', createdAt: new Date().toISOString() });
        }
      }
      this.version += 1;
    },
    list() { return scopes.map(scope => ({ ...scope })); },
    findAuthorized(candidate, mode = 'read', agentId = null) {
      const key = candidate.toLowerCase();
      return scopes.find(scope => scope.state === 'active' && (!scope.agentId || scope.agentId === agentId) &&
        (mode === 'read' ? ['read', 'write'].includes(scope.accessMode) : scope.accessMode === mode) &&
        (key === scope.path.toLowerCase() || key.startsWith(scope.path.toLowerCase().replace(/\\$/, '') + '\\'))) || null;
    },
    getStatus() { return { healthy: true }; }
  };
  return { store, scopes };
}

test('descoberta de unidades inclui fixas/removíveis e exclui rede', () => {
  const parsed = parseVolumeOutput(JSON.stringify([
    { DeviceID: 'C:', DriveType: 3 },
    { DeviceID: 'D:', DriveType: 3 },
    { DeviceID: 'E:', DriveType: 2 },
    { DeviceID: 'Z:', DriveType: 4 }
  ]));
  assert.deepEqual(parsed, ['C:\\', 'D:\\', 'E:\\']);
});

test('ToolBroker descobre múltiplas unidades, publica o catálogo e não depende de inferência', async t => {
  const f = fixture();
  t.after(() => f.broker.stop());
  const status = await f.broker.start();
  assert.equal(status.state, 'connected');
  assert.deepEqual(f.policy.roots.map(item => item.toLowerCase()),
    ['c:\\', 'd:\\', 'e:\\']);
  assert.deepEqual(status.scopes.map(scope => scope.label),
    ['Unidade C:', 'Unidade D:', 'Unidade E:']);
  assert.equal(status.count, 10);
  assert.deepEqual(status.tools.map(tool => tool.tool).sort(), [
    'filesystem_directory_tree',
    'filesystem_get_file_info',
    'filesystem_list_allowed_directories',
    'filesystem_list_directory',
    'filesystem_list_directory_with_sizes',
    'filesystem_read_file',
    'filesystem_read_media_file',
    'filesystem_read_multiple_files',
    'filesystem_read_text_file',
    'filesystem_search_files'
  ]);
  assert.equal(f.hosts.length, 1);
  assert.deepEqual(f.hosts[0].options.roots, f.policy.roots);
  assert.equal((await f.broker.listTools()).length, 10);
});

test('ToolBroker valida a política e executa leitura sem aprovação repetida', async t => {
  const f = fixture();
  t.after(() => f.broker.stop());
  await f.broker.start();
  const result = await f.broker.execute('filesystem_read_text_file', { path: 'C:\\fixture.txt' });
  assert.equal(result, 'resultado de read_text_file');
  assert.deepEqual(f.policyCalls, [{ name: 'read_text_file', args: { path: 'C:\\fixture.txt' } }]);
  assert.deepEqual(f.hosts[0].calls, [{ name: 'read_text_file', args: { path: 'C:\\fixture.txt' } }]);
  assert.deepEqual(f.activities, [
    { tool: 'filesystem_read_text_file', state: 'running' },
    { tool: 'filesystem_read_text_file', state: 'done' }
  ]);
});

test('ToolBroker falha de forma explícita e nunca devolve catálogo vazio falso', async t => {
  const f = fixture({ failStart: true });
  t.after(() => f.broker.stop());
  await assert.rejects(f.broker.start(), /Ferramentas indisponiveis/);
  assert.equal(f.broker.getStatus().state, 'error');
  assert.equal(f.broker.getStatus().count, 0);
  await assert.rejects(f.broker.listTools(), /Ferramentas indisponiveis/);
  assert.equal(f.hosts[0].closed, true);
});

test('ToolBroker aplica escopos persistidos e bloqueia leitura revogada imediatamente', async t => {
  const { store, scopes } = memoryScopes();
  const f = fixture({ scopeStore: store });
  t.after(() => f.broker.stop());
  const status = await f.broker.start();
  assert.equal(status.count, 10);
  assert.equal(status.scopes.length, 3);
  assert.equal(status.scopes[0].accessMode, 'read');
  assert.equal(status.availableVolumes.length, 3);

  scopes.find(scope => scope.path === 'D:\\').state = 'revoked';
  store.version += 1;
  await assert.rejects(f.broker.execute('filesystem_read_text_file', { path: 'D:\\arquivo.txt' }), /SCOPE_REQUIRED|Acesso bloqueado/);
  assert.deepEqual(f.policy.roots.map(item => item.toLowerCase()), ['c:\\', 'e:\\']);
  assert.equal(f.hosts.length, 2);
  assert.equal(f.hosts[0].closed, true);
});

test('ToolBroker atualiza escopos quando uma unidade é adicionada', async t => {
  const sequences = [
    ['C:\\', 'D:\\', 'E:\\'],
    ['C:\\', 'D:\\', 'E:\\', 'F:\\']
  ];
  const hosts = [];
  const broker = new ToolBroker({
    accessPolicy: {
      async setRoots() { return []; },
      async validateMcpToolCall(_name, args) { return args; }
    },
    mcpEntry: MCP_ENTRY,
    mcpCwd: MCP_CWD,
    discoverVolumes: async () => sequences.shift() || ['C:\\', 'D:\\', 'E:\\', 'F:\\'],
    hostFactory: hostOptions => {
      const host = {
        options: hostOptions, connected: false, closed: false,
        async start() { host.connected = true; return host; },
        async listTools() { return rawTools(); },
        async callTool() { return ''; },
        async close() { host.closed = true; host.connected = false; }
      };
      hosts.push(host);
      return host;
    },
    refreshIntervalMs: 60000
  });
  t.after(() => broker.stop());
  await broker.start();
  assert.equal(hosts.length, 1);
  assert.equal(await broker.refreshScopes(), true);
  assert.equal(hosts.length, 2);
  assert.equal(hosts[0].closed, true);
  assert.deepEqual(hosts[1].options.roots, ['C:\\', 'D:\\', 'E:\\', 'F:\\']);
  assert.equal(broker.getStatus().count, 10);
  assert.equal(await broker.refreshScopes(), false);
});

function brokerWriteService() {
  const calls = [];
  return {
    calls,
    async createDirectory(args, context) { calls.push(['directory', args, context]); return { ok: true }; },
    async createFile(args, context) { calls.push(['file', args, context]); return { ok: true, committed: true }; },
    async editFile(args, context) { calls.push(['edit', args, context]); return { ok: true, committed: true }; },
    async patchFile(args, context) { calls.push(['patch', args, context]); return { ok: true, committed: true }; },
    getStatus: () => ({ enabled: true })
  };
}

function memoryWorkspace(paths = []) {
  const entries = new Map(paths.map((item, index) => [item.conversationId || 'chat-1', {
    id: 'ws-' + index,
    conversationId: item.conversationId || 'chat-1',
    path: item.path,
    realPath: item.path,
    accessMode: 'write',
    state: 'active'
  }]));
  const inside = (root, candidate) => {
    const key = value => process.platform === 'win32' ? value.toLowerCase() : value;
    const base = key(root);
    const target = key(candidate);
    return target === base || target.startsWith(base.endsWith('\\') ? base : base + '\\');
  };
  return {
    entries,
    list: () => [...entries.values()],
    get: conversationId => entries.get(conversationId || 'chat-1') || null,
    isInside: (workspace, candidate) => Boolean(workspace) && inside(workspace.path, candidate)
  };
}

test('ToolBroker E2 preserva catálogo nativo após atualização MCP e encaminha execução local', async t => {
  const writeService = brokerWriteService();
  const f = fixture({ writeService });
  t.after(() => f.broker.stop());
  const status = await f.broker.start();
  assert.equal(status.count, 14);
  assert.equal(status.readOnly, false);
  assert.equal(status.writeService.enabled, true);
  await f.broker.refreshTools();
  assert.equal((await f.broker.listTools()).length, 14);

  const result = await f.broker.execute('filesystem_create_file', { path: 'D:\\fixture.txt', content: 'oi' },
    { agentId: 'dev', conversationId: 'chat-1' });
  assert.deepEqual(JSON.parse(result), { ok: true, committed: true });
  assert.deepEqual(writeService.calls, [['file', { path: 'D:\\fixture.txt', content: 'oi' },
    { agentId: 'dev', conversationId: 'chat-1' }]]);
  assert.deepEqual(f.hosts[0].calls, []);
  await assert.rejects(f.broker.execute('filesystem_create_file', {}, { agentId: '../dev' }), /Agente de execucao invalido/);
});

test('ToolBroker não expõe escrita antes da inicialização verificada do serviço local', async t => {
  const writeService = brokerWriteService();
  writeService.getStatus = () => ({ ready: false });
  const f = fixture({ writeService });
  t.after(() => f.broker.stop());
  const status = await f.broker.start();
  assert.equal(status.readOnly, true);
  const readNames = new Set(TOOL_NAMES.map(name => 'filesystem_' + name));
  assert.deepEqual(status.tools.map(tool => tool.tool).filter(name => !readNames.has(name)), []);
  await assert.rejects(f.broker.execute('filesystem_create_file', {}, { agentId: 'dev' }), /nao habilitada/);
});

test('ToolBroker sem diretorio ativo usa apenas a raiz inicial e nao oferece solicitacao de pasta', async t => {
  const writeService = brokerWriteService();
  const workspaceSession = memoryWorkspace();
  const f = fixture({ workspaceSession, writeService });
  t.after(() => f.broker.stop());
  const status = await f.broker.start();
  assert.deepEqual(f.policy.roots, [ROOT]);
  assert.equal(status.tools.some(tool => tool.tool === 'filesystem_request_scope'), false);
  await assert.rejects(
    f.broker.execute('filesystem_request_scope', { path: 'D:\\Projeto', accessMode: 'write' }, { agentId: 'dev' }),
    /nao autorizada/
  );
  assert.equal(writeService.calls.length, 0);
});

test('ToolBroker usa somente o diretorio de trabalho da conversa e bloqueia fuga da raiz', async t => {
  const writeService = brokerWriteService();
  const workspaceSession = memoryWorkspace([{ path: ROOT, conversationId: 'chat-1' }]);
  const f = fixture({ workspaceSession, writeService });
  t.after(() => f.broker.stop());
  await f.broker.start();
  assert.deepEqual(f.policy.roots, [ROOT]);
  assert.deepEqual(f.hosts[0].options.roots, [ROOT]);

  const inside = await f.broker.execute('filesystem_list_directory',
    { path: path.join(ROOT, 'src') }, { agentId: 'dev', conversationId: 'chat-1' });
  assert.match(inside, /resultado de list_directory/);

  await assert.rejects(
    f.broker.execute('filesystem_list_directory',
      { path: 'D:\\Outro' }, { agentId: 'dev', conversationId: 'chat-1' }),
    /Acesso bloqueado/
  );
  await assert.rejects(
    f.broker.execute('filesystem_list_directory',
      { path: path.join(ROOT, 'src') }, { agentId: 'dev', conversationId: 'chat-2' }),
    /Nenhum diretorio de trabalho ativo/
  );
});

