'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { ChatService } = require('../../../05-APLICACAO/services/chat-service.cjs');
const { ToolBroker } = require('../../../05-APLICACAO/services/tool-broker.cjs');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const MCP_ENTRY = path.join(ROOT, '03-MOTOR-IA', 'mcp-filesystem', 'node_modules',
  '@modelcontextprotocol', 'server-filesystem', 'dist', 'index.js');
const MCP_CWD = path.dirname(path.dirname(MCP_ENTRY));

function chatFixture(responses, options = {}) {
  const contexts = [];
  const tools = options.tools || [{
    tool: 'filesystem_read_text_file',
    definition: { type: 'function', name: 'filesystem_read_text_file' }
  }];
  return {
    contexts,
    service: new ChatService({
      root: ROOT,
      supervisor: {
        listModels: async () => ({ data: [{ id: 'qwen-local' }] }),
        chat: async () => responses.shift()
      },
      mcpGateway: {
        listTools: async () => tools,
        execute: async (_name, _args, _tools, context) => {
          contexts.push({ ...context });
          if (options.fail) throw new Error('consulta negada');
          return 'conteudo real do arquivo';
        },
        get lastExecution() {
          return options.execution || null;
        }
      },
      agentRegistry: { get: () => ({ name: 'Geral', description: '', instructions: '' }) },
      ensureServer: async () => {},
      emitActivity: () => {}
    })
  };
}

function brokerFixture() {
  const host = {
    connected: false,
    async start() { this.connected = true; return this; },
    async listTools() {
      return [
        'list_allowed_directories', 'list_directory', 'read_text_file', 'read_file',
        'read_multiple_files', 'list_directory_with_sizes', 'directory_tree',
        'search_files', 'get_file_info', 'read_media_file'
      ].map(name => ({ name, description: 'leitura', inputSchema: { type: 'object', properties: {} } }));
    },
    async callTool(_name, args) { return 'conteudo de ' + args.path; },
    async close() { this.connected = false; }
  };
  const policy = {
    roots: [],
    setRoots(next) { this.roots = [...next]; return this.roots; },
    async validateMcpToolCall(_name, args) { return { ...args }; }
  };
  const broker = new ToolBroker({
    accessPolicy: policy,
    scopeStore: null,
    workspaceSession: null,
    writeService: null,
    mcpEntry: MCP_ENTRY,
    mcpCwd: MCP_CWD,
    discoverVolumes: async () => ['C:\\', 'D:\\'],
    hostFactory: () => host,
    fallbackRoots: [ROOT],
    refreshIntervalMs: 60000
  });
  return { broker, host };
}

test('sem ferramenta, pedido de leitura nao apresenta conteudo como fato', async () => {
  const f = chatFixture([{ choices: [{ message: { content: 'Exemplo de conteúdo de arquivo.' } }] }], { tools: [] });
  const result = await f.service.run([{ role: 'user', content: 'leia o arquivo exemplo.txt' }]);
  assert.match(result.reply, /Não há ferramenta de arquivo disponível/);
  assert.match(result.reply, /não posso confirmar este conteúdo/);
  assert.deepEqual(result.toolActions, []);
});

test('com ferramenta disponivel, mas sem chamada, a resposta nao e confirmada', async () => {
  const f = chatFixture([{ choices: [{ message: { content: 'conteúdo inventado' } }] }]);
  const result = await f.service.run([{ role: 'user', content: 'abra o arquivo e mostre o conteúdo' }]);
  assert.match(result.reply, /Nenhuma ferramenta de arquivo foi executada/);
  assert.match(result.reply, /sem confirmação/);
  assert.deepEqual(result.toolActions, []);
});

test('mensagem sem intenção de arquivo permanece inalterada', async () => {
  const f = chatFixture([{ choices: [{ message: { content: 'Responda apenas: OK' } }] }]);
  const result = await f.service.run([{ role: 'user', content: 'Responda apenas: OK' }]);
  assert.equal(result.reply, 'Responda apenas: OK');
});

test('leitura bem-sucedida preserva toolActions e registra evidencia nao enumeravel', async () => {
  const execution = {
    id: 'exec-1', tool: 'filesystem_read_text_file', path: 'D:\\tmp\\exemplo.txt',
    state: 'done', ok: true, resultHash: 'a'.repeat(64), completedAt: '2026-11-28T12:00:00.000Z'
  };
  const call = { id: 'call-1', function: { name: 'filesystem_read_text_file', arguments: '{"path":"D:\\\\tmp\\\\exemplo.txt"}' } };
  const f = chatFixture([
    { choices: [{ message: { content: null, tool_calls: [call] } }] },
    { choices: [{ message: { content: 'concluido' } }] }
  ], { execution });
  const result = await f.service.run([{ role: 'user', content: 'leia o arquivo' }]);
  assert.deepEqual(result.toolActions, [{ name: 'filesystem_read_text_file', ok: true }]);
  assert.equal(result.reply, 'concluido');
  const evidence = result.toolActions[0].evidence;
  assert.equal(evidence.id, 'exec-1');
  assert.equal(evidence.reference, 'tool-broker.executions');
  assert.equal(evidence.path, 'D:\\tmp\\exemplo.txt');
  assert.equal(evidence.resultHash, 'a'.repeat(64));
  assert.equal(Object.keys(result.toolActions[0]).includes('evidence'), false);
});

test('falha de ferramenta registra estado de erro sem afirmar sucesso', async () => {
  const call = { id: 'call-1', function: { name: 'filesystem_read_text_file', arguments: '{"path":"D:\\\\tmp\\\\x.txt"}' } };
  const f = chatFixture([
    { choices: [{ message: { content: null, tool_calls: [call] } }] },
    { choices: [{ message: { content: 'nao encontrei' } }] }
  ], { fail: true });
  const result = await f.service.run([{ role: 'user', content: 'leia o arquivo' }]);
  assert.equal(result.toolActions[0].ok, false);
  assert.equal(result.toolActions[0].evidence.state, 'error');
  assert.equal(result.toolActions[0].evidence.ok, false);
});

test('ToolBroker registra id, caminho, resultado e conclusao da execucao', async t => {
  const { broker } = brokerFixture();
  t.after(() => broker.stop());
  await broker.start();
  const pathArg = 'C:\\fixture-integridade.txt';
  const result = await broker.execute('filesystem_read_text_file', { path: pathArg });
  assert.equal(result, 'conteudo de ' + pathArg);
  const records = broker.getExecutions(10);
  assert.equal(records.length, 1);
  assert.equal(records[0].tool, 'filesystem_read_text_file');
  assert.equal(records[0].path, pathArg);
  assert.equal(records[0].state, 'done');
  assert.equal(records[0].ok, true);
  assert.match(records[0].id, /^[0-9a-f-]{36}$/i);
  assert.match(records[0].resultHash, /^[0-9a-f]{64}$/);
  assert.ok(records[0].completedAt);
  assert.deepEqual(broker.getExecution(records[0].id), records[0]);
  assert.equal(broker.getStatus().executionCount, 1);
  assert.equal(broker.getStatus().lastExecution.id, records[0].id);
});

test('ToolBroker registra falha de escopo como execucao erronea', async t => {
  const { broker } = brokerFixture();
  t.after(() => broker.stop());
  await broker.start();
  await assert.rejects(
    broker.execute('filesystem_ferramenta_inexistente', { path: 'D:\\fora.txt' }),
    /nao autorizada/
  );
  const record = broker.getExecutions(1)[0];
  assert.equal(record.state, 'error');
  assert.equal(record.ok, false);
  assert.match(record.error, /nao autorizada/);
});
