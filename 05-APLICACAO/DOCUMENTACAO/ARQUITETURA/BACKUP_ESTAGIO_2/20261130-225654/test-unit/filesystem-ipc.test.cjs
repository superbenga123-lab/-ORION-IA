'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { AccessPolicy } = require('../../../05-APLICACAO/services/access-policy.cjs');
const { WorkspaceSession } = require('../../../05-APLICACAO/services/workspace-session.cjs');
const { ChatService } = require('../../../05-APLICACAO/services/chat-service.cjs');

async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'orion-chat-workspace-'));
  const workspaceA = path.join(base, 'Projeto A');
  const workspaceB = path.join(base, 'Projeto B');
  const protectedPath = path.join(base, '07-CONFIGURACOES');
  await Promise.all([workspaceA, workspaceB, protectedPath].map(dir => fs.mkdir(dir)));
  const accessPolicy = new AccessPolicy({ root: base });
  const workspaceSession = new WorkspaceSession({ accessPolicy, protectedPaths: [protectedPath] });
  const calls = [];
  const chatService = new ChatService({
    root: base,
    supervisor: {
      listModels: async () => ({ data: [{ id: 'test-model' }] }),
      chat: async payload => {
        calls.push(payload);
        return { choices: [{ message: { content: 'ok' } }] };
      }
    },
    mcpGateway: { listTools: async () => [], execute: async () => '' },
    agentRegistry: { get: () => ({ name: 'Geral', description: '', instructions: '' }) },
    ensureServer: async () => {},
    emitActivity: () => {},
    workspaceSession
  });
  t.after(async () => {
    workspaceSession.clearAll();
    accessPolicy.close();
    await fs.rm(base, { recursive: true, force: true });
  });
  return { base, workspaceA, workspaceB, protectedPath, workspaceSession, chatService, calls };
}

const send = (pathText, conversationId = 'chat-1') => ({
  messages: [{ role: 'user', content: pathText }],
  agentId: 'geral',
  effortId: 'equilibrado',
  conversationId
});

test('chat ativa e troca o workspace pelo caminho absoluto informado', async t => {
  const f = await fixture(t);
  const first = await f.chatService.run(...Object.values(send(f.workspaceA)));
  assert.equal(first.workspace.path, await fs.realpath(f.workspaceA));
  assert.match(f.calls[0].messages[0].content, /Diretorio de trabalho ativo nesta conversa/);

  const second = await f.chatService.run(...Object.values(send(f.workspaceB)));
  assert.equal(second.workspace.path, await fs.realpath(f.workspaceB));
  assert.equal(second.workspace.previousPath, await fs.realpath(f.workspaceA));
  assert.equal(f.workspaceSession.get('chat-1').path, await fs.realpath(f.workspaceB));
});

test('chat mantém workspaces isolados por conversa', async t => {
  const f = await fixture(t);
  await f.chatService.run(...Object.values(send(f.workspaceA, 'chat-a')));
  await f.chatService.run(...Object.values(send(f.workspaceB, 'chat-b')));
  assert.equal(f.workspaceSession.get('chat-a').path, await fs.realpath(f.workspaceA));
  assert.equal(f.workspaceSession.get('chat-b').path, await fs.realpath(f.workspaceB));
});

test('chat não ativa caminho inválido ou armazenamento interno', async t => {
  const f = await fixture(t);
  const invalid = await f.chatService.run(...Object.values(send(path.join(f.base, 'missing'))));
  assert.equal(invalid.workspace, null);
  assert.equal(f.workspaceSession.get('chat-1'), null);

  const protectedResult = await f.chatService.run(...Object.values(send(f.protectedPath)));
  assert.equal(protectedResult.workspace, null);
  assert.equal(f.workspaceSession.get('chat-1'), null);
});
