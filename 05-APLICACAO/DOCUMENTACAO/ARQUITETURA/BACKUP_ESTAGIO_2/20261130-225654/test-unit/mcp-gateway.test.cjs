'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { McpGateway } = require('../../../05-APLICACAO/services/mcp-gateway.cjs');

function tool(name, write = false) {
  return {
    tool: name,
    type: 'mcp',
    permissions: { read: !write, write, execute: false },
    definition: { type: 'function', function: { name } }
  };
}

function fixture(options = {}) {
  const calls = [];
  const approvals = [];
  const activities = [];
  const validations = [];
  const supervisor = {
    listTools: async () => options.tools || [
      tool('filesystem_read_text_file'),
      tool('filesystem_write_file', true),
      tool('unknown')
    ],
    callTool: async (name, args) => {
      calls.push({ name, args });
      return options.result || { plain_text_response: 'conteudo' };
    }
  };
  const accessPolicy = {
    validateMcpToolCall: async (name, args) => {
      validations.push({ name, args });
      if (options.policyError) throw options.policyError;
      return options.validatedArgs || { ...args, path: 'D:\\ORION IA\\arquivo.txt' };
    }
  };
  const gateway = new McpGateway({
    supervisor,
    accessPolicy,
    requestApproval: async (name, args) => {
      approvals.push({ name, args });
      return options.approved !== false;
    },
    emitActivity: value => activities.push(value)
  });
  return { gateway, calls, approvals, activities, validations };
}

test('McpGateway expõe somente ferramentas MCP read-only conhecidas', async () => {
  const { gateway } = fixture();
  assert.deepEqual((await gateway.listTools()).map(item => item.tool), ['filesystem_read_text_file']);
});

test('McpGateway valida politica antes da aprovacao e executa argumentos canonicalizados', async () => {
  const { gateway, calls, approvals, activities, validations } = fixture();
  const args = { path: 'arquivo.txt' };
  const result = await gateway.execute('filesystem_read_text_file', args);
  assert.equal(result, 'conteudo');
  assert.deepEqual(validations, [{ name: 'read_text_file', args }]);
  assert.deepEqual(approvals, [{ name: 'filesystem_read_text_file', args: { path: 'D:\\ORION IA\\arquivo.txt' } }]);
  assert.deepEqual(calls, approvals);
  assert.deepEqual(activities, [
    { tool: 'filesystem_read_text_file', state: 'running' },
    { tool: 'filesystem_read_text_file', state: 'done' }
  ]);
});

test('McpGateway bloqueia ferramenta desconhecida, politica reprovada e decisao negada', async () => {
  const unknown = fixture();
  await assert.rejects(unknown.gateway.execute('filesystem_write_file', {}), /não reconhecida/);
  assert.equal(unknown.validations.length, 0);

  const suppliedWrite = fixture();
  await assert.rejects(
    suppliedWrite.gateway.execute('filesystem_write_file', {}, [tool('filesystem_write_file', true)]),
    /não autorizada/
  );
  assert.equal(suppliedWrite.validations.length, 0);

  const rejected = fixture({ policyError: new Error('Acesso bloqueado.') });
  await assert.rejects(rejected.gateway.execute('filesystem_read_text_file', {}), /Acesso bloqueado/);
  assert.equal(rejected.approvals.length, 0);
  assert.equal(rejected.calls.length, 0);

  const denied = fixture({ approved: false });
  assert.match(await denied.gateway.execute('filesystem_read_text_file', {}), /não autorizou/);
  assert.equal(denied.calls.length, 0);
});

test('McpGateway usa o ToolBroker sem aprovação por consulta', async () => {
  const executions = [];
  const broker = {
    listTools: async () => [tool('filesystem_read_text_file')],
    execute: async (name, args) => {
      executions.push({ name, args });
      return 'conteudo do broker';
    }
  };
  const gateway = new McpGateway({ broker, emitActivity: () => {} });
  assert.equal(await gateway.execute('filesystem_read_text_file', { path: 'C:\\a.txt' }), 'conteudo do broker');
  assert.deepEqual(executions, [{ name: 'filesystem_read_text_file', args: { path: 'C:\\a.txt' } }]);
});

test('McpGateway não transforma falha do broker em catálogo vazio', async () => {
  const broker = {
    listTools: async () => { throw new Error('Ferramentas indisponiveis: sem unidades'); },
    execute: async () => ''
  };
  const gateway = new McpGateway({ broker, emitActivity: () => {} });
  await assert.rejects(gateway.listTools(), /Ferramentas indisponiveis/);
});

test('McpGateway trunca resultados grandes e propaga erro do servidor', async () => {
  const large = fixture({ result: { plain_text_response: 'x'.repeat(25000) } });
  const content = await large.gateway.execute('filesystem_read_text_file', {});
  assert.equal(content.length, 24000 + '\n[Resultado truncado pelo ORION para preservar o contexto.]'.length);
  const failed = fixture({ result: { error: 'falha MCP' } });
  await assert.rejects(failed.gateway.execute('filesystem_read_text_file', {}), /falha MCP/);
});

test('McpGateway admite ferramentas broker somente no modo broker e encaminha contexto', async () => {
  const executions = [];
  const native = [{
    tool: 'filesystem_create_file', type: 'broker',
    permissions: { read: true, write: true, execute: false },
    definition: { type: 'function', function: { name: 'filesystem_create_file' } }
  }];
  const broker = {
    listTools: async () => [...native, tool('filesystem_read_text_file')],
    execute: async (...args) => { executions.push(args); return '{"ok":true}'; }
  };
  const gateway = new McpGateway({ broker, emitActivity: () => {} });
  assert.deepEqual((await gateway.listTools()).map(item => item.tool), ['filesystem_create_file', 'filesystem_read_text_file']);
  assert.equal(await gateway.execute('filesystem_create_file', { path: 'D:\\fixture.txt' }, null,
    { agentId: 'dev', conversationId: 'chat-1' }), '{"ok":true}');
  assert.deepEqual(executions, [['filesystem_create_file', { path: 'D:\\fixture.txt' },
    { agentId: 'dev', conversationId: 'chat-1' }]]);

  const legacy = fixture();
  await assert.rejects(legacy.gateway.execute('filesystem_create_file', {}, native), /não reconhecida/);
});
