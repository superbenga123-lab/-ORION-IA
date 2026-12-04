'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { readAgentPolicy } = require('../../src/main/services/agent-policy.cjs');
const { createMcpConsole } = require('../../src/main/services/mcp-console.cjs');
const { AccessPolicy } = require('../../../05-APLICACAO/services/access-policy.cjs');
const sessionPanel = require('../../src/renderer/session-panel.js');
const agentPanel = require('../../src/renderer/agent-panel.js');
const diffView = require('../../src/renderer/diff-view.js');
const mcpPanel = require('../../src/renderer/mcp-panel.js');

test('agent-policy lê a política real e usa fallback conservador', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-etapa4-policy-'));
  try {
    const file = path.join(dir, 'registry.json');
    fs.writeFileSync(file, JSON.stringify({
      schemaVersion: 1,
      policy: {
        allowShell: false,
        allowArbitraryArguments: false,
        maxTimeoutMs: 15000,
        maxOutputBytes: 32768
      },
      tools: { node: {}, git: {} }
    }));
    const policy = readAgentPolicy(file, { confirmReadTools: true });
    assert.equal(policy.available, true);
    assert.equal(policy.confirmReadTools, true);
    assert.equal(policy.allowShell, false);
    assert.equal(policy.toolCount, 2);
    assert.equal(policy.maxTimeoutMs, 15000);

    fs.writeFileSync(file, '{invalido');
    const fallback = readAgentPolicy(file, {});
    assert.equal(fallback.available, false);
    assert.equal(fallback.confirmReadTools, true);
    assert.equal(fallback.allowShell, false);
    assert.equal(fallback.toolCount, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('mcp-console gera modelo válido e delega a validação estrita', async () => {
  let capturedOptions = null;
  const consoleApi = createMcpConsole({
    validateConfiguration: async (config, options) => { capturedOptions = options; return config; },
    nodeExecutable: 'C:\\node.exe',
    mcpEntry: 'C:\\ORION\\node_modules\\server-filesystem\\dist\\index.js',
    root: 'C:\\ORION'
  });
  const template = consoleApi.template();
  const filesystem = template.mcpServers.filesystem;
  assert.equal(filesystem.command, 'C:\\node.exe');
  assert.deepEqual(filesystem.args.slice(1, 3), ['--read-only', '--confine-roots']);
  assert.equal(filesystem.args[3], 'C:\\ORION');
  assert.equal(filesystem.cwd, 'C:\\ORION\\node_modules\\server-filesystem');

  const result = await consoleApi.validate(template);
  assert.equal(result.valid, true);
  assert.equal(capturedOptions.root, 'C:\\ORION');
  assert.deepEqual(capturedOptions.roots, ['C:\\ORION']);
  await assert.rejects(() => consoleApi.validate([]), /Configuracao MCP invalida/);
  assert.throws(() => createMcpConsole({}), /Console MCP invalida/);
});

test('modelo MCP gerado é aceito pela AccessPolicy real quando o runtime está completo', async (context) => {
  const root = path.resolve(__dirname, '..', '..', '..');
  const entry = path.join(root, '03-MOTOR-IA', 'mcp-filesystem', 'node_modules',
    '@modelcontextprotocol', 'server-filesystem', 'dist', 'index.js');
  if (!fs.existsSync(entry) || path.extname(process.execPath).toLowerCase() !== '.exe') {
    context.skip('runtime de Testes sem pacote MCP filesystem instalado');
    return;
  }
  const policy = new AccessPolicy({ root });
  try {
    const consoleApi = createMcpConsole({
      validateConfiguration: (config, options) => policy.validateMcpConfiguration(config, options),
      nodeExecutable: process.execPath,
      mcpEntry: entry,
      root,
      roots: [root]
    });
    const result = await consoleApi.validate(consoleApi.template());
    assert.equal(result.valid, true);
    assert.equal(result.config.mcpServers.filesystem.args[1], '--read-only');
  } finally {
    policy.close();
  }
});

test('painel de sessões normaliza seleção e produz resumos sem mensagens', () => {
  const summaries = [
    { id: 'chat-a', title: 'A', archived: true, messageCount: 2 },
    { id: 'chat-b', title: 'B', archived: false, messageCount: 1 }
  ];
  assert.equal(sessionPanel.normalizeSelectedId(summaries, 'inexistente'), 'chat-b');
  assert.equal(sessionPanel.normalizeSelectedId(summaries, 'chat-a'), 'chat-a');
  assert.equal(sessionPanel.normalizeSelectedId([], null), null);
  const rows = sessionPanel.summariesToRows(summaries, 'chat-b');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].archived, true);
  assert.equal(rows[1].selected, true);
  assert.match(rows[1].detail, /1 mensagem/);
});

test('painel Agente deriva flags e linhas da política sem confiar no renderer', () => {
  const rows = agentPanel.policyToRows({ confirmReadTools: true, allowShell: false, toolCount: 3 });
  assert.equal(rows[0].value, 'Obrigatória');
  assert.equal(rows[1].enabled, false);
  const flags = agentPanel.toggleStates(
    { visionSubagent: false, webSearch: false, parallelExploration: true },
    { allowParallel: true, confirmReadTools: true }
  );
  assert.equal(flags.visionSubagent, false);
  assert.equal(flags.webSearch, false);
  assert.equal(flags.parallelExploration, true);
  assert.equal(flags.allowParallel, true);
  assert.equal(agentPanel.toggleStates().crossSessionMemory, false);
});

test('visualizador de diff escapa HTML e conta blocos', () => {
  const input = '@@ -1 +1 @@\n-<img src=x onerror=alert(1)>\n+seguro\n@@ -9 +9 @@\n-a\n+b';
  const parsed = diffView.parseUnifiedDiff(input);
  assert.equal(parsed.hunkCount, 2);
  const unified = diffView.renderUnified(parsed);
  assert.match(unified, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(unified, /<img/);
  const sideBySide = diffView.renderSideBySide(parsed);
  assert.match(sideBySide, /diff-add/);
  assert.doesNotMatch(sideBySide, /<img/);
});

test('painel MCP reduz status sem confiar em formato de ferramentas', () => {
  const view = mcpPanel.statusToView({
    mcpConnected: true,
    brokerState: 'connected',
    tools: [{ tool: 'read_text_file', display_name: 'Ler arquivo', permissions: { read: true } }],
    scopes: [{ path: 'D:\\Projeto', label: 'Projeto' }],
    brokerError: undefined
  });
  assert.equal(view.connected, true);
  assert.equal(view.toolCount, 1);
  assert.equal(view.tools[0].tool, 'read_text_file');
  assert.equal(view.scopes[0].label, 'Projeto');
});
