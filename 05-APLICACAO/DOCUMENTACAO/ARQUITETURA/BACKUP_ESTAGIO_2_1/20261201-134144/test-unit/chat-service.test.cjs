'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ChatService } = require('../../../05-APLICACAO/services/chat-service.cjs');

function fixture(responses, options = {}) {
  const chats = [];
  const executions = [];
  const activities = [];
  const tools = [{
    tool: 'filesystem_read_text_file',
    definition: { type: 'function', name: 'filesystem_read_text_file' }
  }];
  let ensured = 0;
  const queue = [...responses];
  const service = new ChatService({
    root: 'D:\\ORION IA',
    supervisor: {
      listModels: async () => options.modelFailure ? { error: 'indisponivel' } : { data: [{ id: 'qwen-local' }] },
      chat: async payload => {
        chats.push(structuredClone(payload));
        const response = queue.shift();
        if (response instanceof Error) throw response;
        return response || { choices: [{ message: { content: 'resposta' } }], usage: { total_tokens: 7 } };
      }
    },
    mcpGateway: {
      listTools: async () => tools,
      execute: async (name, args, available) => {
        executions.push({ name, args, available });
        if (options.gatewayError) throw new Error('consulta negada');
        return 'dados do arquivo';
      }
    },
    agentRegistry: {
      get: () => ({ name: 'Pesquisa', description: 'Agente local', instructions: 'Responda com evidencias.' })
    },
    ensureServer: async () => { ensured += 1; },
    emitActivity: value => activities.push(value),
    workspaceSession: options.workspaceSession,
    codeIntelligence: options.codeIntelligence,
    projectMemory: options.projectMemory
  });
  return { service, chats, executions, activities, tools, ensured: () => ensured };
}

test('ChatService valida mensagens, agente e perfil antes de iniciar o servidor', async () => {
  const { service, ensured } = fixture([]);
  await assert.rejects(service.run([]), /vazia ou excede/);
  await assert.rejects(service.run([{ role: 'system', content: 'x' }]), /Formato/);
  await assert.rejects(service.run([{ role: 'user', content: 'x' }], '../agente'), /Identificador/);
  await assert.rejects(service.run([{ role: 'user', content: 'x' }], 'geral', 'invalido'), /esforco/);
  assert.equal(ensured(), 0);
});

test('ChatService monta contexto limitado e retorna texto, uso e fallback de modelo', async () => {
  const messages = Array.from({ length: 14 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: `m${index}` }));
  const { service, chats, ensured } = fixture([{ choices: [{ message: { content: '  resposta final  ' } }], usage: { total_tokens: 12 } }], { modelFailure: true });
  const result = await service.run(messages, 'pesquisa', 'forte');
  assert.deepEqual(result, { reply: 'resposta final', toolActions: [], usage: { total_tokens: 12 }, workspace: null });
  assert.equal(ensured(), 1);
  assert.equal(chats[0].messages.length, 13);
  // A assistência final pendente (m13) é removida para manter alternância
  // user/assistant exigida pelo motor local; a janela passa a ser m1..m12.
  assert.equal(chats[0].messages[1].content, 'm1');
  assert.equal(chats[0].messages[12].content, 'm12');
  assert.match(chats[0].messages[0].content, /D:\\ORION IA/);
  assert.match(chats[0].messages[0].content, /Pesquisa/);
  assert.equal(chats[0].model, 'local-model');
  assert.equal(chats[0].temperature, 0.3);
  assert.equal(chats[0].max_tokens, 1600);
  assert.equal(chats[0].tool_choice, 'auto');
});

test('ChatService adiciona índice lexical e memória do workspace ativo em pedidos de código', async () => {
  const workspace = { path: 'D:\\Projeto', realPath: 'D:\\Projeto', conversationId: 'chat-code' };
  let indexed = 0;
  const { service, chats } = fixture([{ choices: [{ message: { content: 'análise concluída' } }] }], {
    workspaceSession: {
      activateFromText: async () => ({ status: 'unchanged' }),
      get: () => workspace
    },
    codeIntelligence: {
      getIndex: root => { indexed += 1; assert.equal(root, workspace.path); return { files: [{}], languages: ['JavaScript'], frameworks: ['Electron'], entryPoints: ['main.js'] }; },
      searchSymbols: (root, term) => term === 'foo' ? [{ name: 'Foo', kind: 'function', file: 'src/foo.js', line: 8 }] : []
    },
    projectMemory: { search: (root, query) => [{ section: 'decisions', item: { decision: 'usar IPC' }, searchMode: 'lexical' }] }
  });
  await service.run([{ role: 'user', content: 'Analise a arquitetura do código da função Foo' }], 'geral', 'leve', 'chat-code');
  assert.equal(indexed, 1);
  assert.match(chats[0].messages[0].content, /busca lexical/);
  assert.match(chats[0].messages[0].content, /src\\foo\.js|src\/foo\.js/);
  assert.match(chats[0].messages[0].content, /usar IPC/);
});

test('ChatService executa chamada MCP e devolve o resultado ao modelo', async () => {
  const call = { id: 'call-1', function: { name: 'filesystem_read_text_file', arguments: '{"path":"arquivo.txt"}' } };
  const { service, chats, executions, activities } = fixture([
    { choices: [{ message: { content: null, tool_calls: [call] } }] },
    { choices: [{ message: { content: 'concluido' } }] }
  ]);
  const result = await service.run([{ role: 'user', content: 'leia o arquivo' }]);
  assert.equal(result.reply, 'concluido');
  assert.deepEqual(result.toolActions, [{ name: 'filesystem_read_text_file', ok: true }]);
  assert.deepEqual(executions[0].args, { path: 'arquivo.txt' });
  assert.equal(executions[0].available.length, 1);
  assert.deepEqual(chats[1].messages.at(-1), {
    role: 'tool', tool_call_id: 'call-1', name: 'filesystem_read_text_file', content: 'dados do arquivo'
  });
  assert.deepEqual(activities, []);
});

test('ChatService registra falha da ferramenta sem encerrar a conversa', async () => {
  const call = { id: 'call-1', function: { name: 'filesystem_read_text_file', arguments: '{}' } };
  const { service, chats, activities } = fixture([
    { choices: [{ message: { content: null, tool_calls: [call] } }] },
    { choices: [{ message: { content: 'recuperado' } }] }
  ], { gatewayError: true });
  const result = await service.run([{ role: 'user', content: 'leia' }]);
  assert.equal(result.reply, 'recuperado');
  assert.deepEqual(result.toolActions, [{ name: 'filesystem_read_text_file', ok: false, error: 'consulta negada' }]);
  assert.match(chats[1].messages.at(-1).content, /consulta negada/);
  assert.deepEqual(activities, [{ tool: 'filesystem_read_text_file', state: 'error', error: 'consulta negada' }]);
});

test('ChatService respeita cinco rodadas e resposta vazia do servidor', async () => {
  const call = { id: 'call-1', function: { name: 'filesystem_read_text_file', arguments: '{}' } };
  const repeated = Array.from({ length: 5 }, () => ({ choices: [{ message: { content: null, tool_calls: [call] } }] }));
  const { service, chats } = fixture(repeated);
  const result = await service.run([{ role: 'user', content: 'leia' }]);
  assert.equal(chats.length, 5);
  assert.equal(result.toolActions.length, 5);
  assert.match(result.reply, /limite de consultas/);
  assert.equal(result.usage, null);

  const empty = fixture([{ choices: [] }]);
  await assert.rejects(empty.service.run([{ role: 'user', content: 'oi' }]), /resposta vazia/);
});

test('ChatService usa reasoning_content e mensagem final padrao quando necessario', async () => {
  const reasoning = fixture([{ choices: [{ message: { reasoning_content: 'raciocinio' } }] }]);
  assert.equal((await reasoning.service.run([{ role: 'user', content: 'oi' }])).reply, 'raciocinio');
  const empty = fixture([{ choices: [{ message: { content: '' } }] }]);
  assert.equal((await empty.service.run([{ role: 'user', content: 'oi' }])).reply, 'O modelo finalizou sem retornar texto.');
});

test('ChatService roteia para a nuvem sem iniciar o servidor local e envia o mesmo catalogo', async () => {
  const cloudCalls = [];
  const localCalls = [];
  const cloudTools = [{
    tool: 'filesystem_read_text_file',
    definition: { type: 'function', function: { name: 'filesystem_read_text_file' } }
  }];
  let ensured = 0;
  const service = new ChatService({
    root: 'D:\ORION IA',
    supervisor: {
      listModels: async () => ({ data: [{ id: 'qwen-local' }] }),
      chat: async payload => { localCalls.push(payload); return { choices: [{ message: { content: 'local' } }] }; }
    },
    mcpGateway: {
      listTools: async () => cloudTools,
      execute: async () => ''
    },
    agentRegistry: {
      get: () => ({ name: 'Geral', description: '', instructions: '' })
    },
    ensureServer: async () => { ensured += 1; },
    workspaceSession: {
      activateFromText: async () => ({ status: 'none' }),
      get: () => ({ path: 'D:\\ORION IA', realPath: 'D:\\ORION IA', conversationId: 'chat-1' })
    },
    cloudProvider: {
      getActiveRuntime: () => ({ providerName: 'NVIDIA NIM', modelId: 'meta/llama-3.1-70b-instruct' }),
      chat: async payload => {
        cloudCalls.push(structuredClone(payload));
        return { choices: [{ message: { content: 'resposta nuvem' } }], usage: { total_tokens: 5 } };
      }
    },
    emitActivity: () => {}
  });
  const result = await service.run([{ role: 'user', content: 'oi' }], 'geral', 'leve');
  assert.deepEqual(result, { reply: 'resposta nuvem', toolActions: [], usage: { total_tokens: 5 }, workspace: { path: 'D:\\ORION IA', realPath: 'D:\\ORION IA', conversationId: 'chat-1' } });
  assert.equal(ensured, 0);
  assert.equal(localCalls.length, 0);
  assert.equal(cloudCalls.length, 1);
  assert.equal(Object.hasOwn(cloudCalls[0], 'model'), false);
  assert.equal(cloudCalls[0].stream, false);
  assert.equal(cloudCalls[0].tools.length, 1);
  assert.match(cloudCalls[0].messages[0].content, /D:\\ORION IA/);
});

test('ChatService publica escrita broker para nuvem, contextualiza execução e exige confirmação local', async () => {
  const cloudCalls = [];
  const executions = [];
  const nativeTools = [{
    tool: 'filesystem_create_file', type: 'broker',
    permissions: { read: true, write: true, execute: false },
    definition: { type: 'function', function: { name: 'filesystem_create_file' } }
  }];
  const call = { id: 'write-1', function: {
    name: 'filesystem_create_file',
    arguments: JSON.stringify({ path: 'D:\\Projeto\\a.txt', content: 'oi' })
  } };
  const service = new ChatService({
    root: 'D:\\ORION IA',
    supervisor: {
      listModels: async () => ({ data: [] }),
      chat: async () => ({ choices: [{ message: { content: 'local' } }] })
    },
    mcpGateway: {
      listTools: async () => nativeTools,
      execute: async (...args) => { executions.push(args); return '{"ok":true,"committed":true}'; }
    },
    agentRegistry: { get: () => ({ name: 'Geral', description: '', instructions: '' }) },
    ensureServer: async () => { throw new Error('não deve iniciar inferência'); },
    workspaceSession: {
      activateFromText: async () => ({ status: 'none' }),
      get: () => ({ path: 'D:\\Projeto', realPath: 'D:\\Projeto', conversationId: 'chat-1' })
    },
    cloudProvider: {
      getActiveRuntime: () => ({ providerName: 'NVIDIA NIM', modelId: 'modelo' }),
      chat: async payload => {
        cloudCalls.push(structuredClone(payload));
        return { choices: [{ message: { content: null, tool_calls: [call] } }] };
      }
    },
    emitActivity: () => {}
  });
  const result = await service.run([{ role: 'user', content: 'crie o arquivo' }], 'dev', 'leve', 'chat-1');
  assert.equal(result.toolActions[0].ok, true);
  assert.deepEqual(executions[0].slice(2), [nativeTools, { agentId: 'dev', conversationId: 'chat-1' }]);
  const prompt = cloudCalls[0].messages[0].content;
  assert.match(prompt, /ToolBroker local valida o caminho/);
  assert.match(prompt, /não.*ok true/);
  assert.doesNotMatch(prompt, /filesystem_request_scope/);
  assert.doesNotMatch(prompt, /Peça autoriza|solicite uma autorização de pasta/i);
  assert.match(prompt, /D:\\Projeto/);
  assert.match(prompt, /Não copie, mova, renomeie, exclua/);
});

test('ChatService ativa o caminho enviado no chat e faz reconhecimento somente leitura quando so ha o caminho', async () => {
  const order = [];
  const prompts = [];
  const workspaceSession = {
    activateFromText: async (conversationId, text) => {
      order.push(['activate', conversationId, text]);
      return { status: 'activated', bare: true };
    },
    get: () => ({ path: 'D:\\Projeto', realPath: 'D:\\Projeto', conversationId: 'chat-1' })
  };
  const service = new ChatService({
    root: 'D:\\ORION IA',
    supervisor: {
      listModels: async () => ({ data: [{ id: 'qwen-local' }] }),
      chat: async payload => {
        prompts.push(payload.messages[0].content);
        return { choices: [{ message: { content: 'Diretório ativado.' } }] };
      }
    },
    mcpGateway: {
      listTools: async () => { order.push(['listTools']); return []; },
      execute: async () => ''
    },
    agentRegistry: { get: () => ({ name: 'Geral', description: '', instructions: '' }) },
    ensureServer: async () => {},
    workspaceSession,
    onWorkspaceChange: async () => { order.push(['refresh']); },
    emitActivity: () => {}
  });
  const result = await service.run([{ role: 'user', content: 'D:\\Projeto' }], 'geral', 'leve', 'chat-1');
  assert.equal(result.workspace.path, 'D:\\Projeto');
  assert.deepEqual(order, [['activate', 'chat-1', 'D:\\Projeto'], ['refresh'], ['listTools']]);
  assert.match(prompts[0], /reconhecimento somente leitura/i);
  assert.match(prompts[0], /D:\\Projeto/);
  assert.doesNotMatch(prompts[0], /filesystem_request_scope/);
});

test('ChatService repete o reconhecimento quando o mesmo caminho e enviado sozinho de novo', async () => {
  const prompts = [];
  const service = new ChatService({
    root: 'D:\\ORION IA',
    supervisor: {
      listModels: async () => ({ data: [{ id: 'qwen-local' }] }),
      chat: async payload => {
        prompts.push(payload.messages[0].content);
        return { choices: [{ message: { content: 'ok' } }] };
      }
    },
    mcpGateway: { listTools: async () => [], execute: async () => '' },
    agentRegistry: { get: () => ({ name: 'Geral', description: '', instructions: '' }) },
    ensureServer: async () => {},
    workspaceSession: {
      activateFromText: async () => ({ status: 'unchanged', bare: true }),
      get: () => ({ path: 'D:\\Projeto', realPath: 'D:\\Projeto', conversationId: 'chat-1' })
    },
    emitActivity: () => {}
  });
  await service.run([{ role: 'user', content: 'D:\\Projeto' }], 'geral', 'leve', 'chat-1');
  assert.match(prompts[0], /reconhecimento somente leitura/i);
});

test('ChatService com caminho e tarefa executa sem pedir autorizacao de pasta', async () => {
  let prompts = [];
  const service = new ChatService({
    root: 'D:\\ORION IA',
    supervisor: {
      listModels: async () => ({ data: [{ id: 'qwen-local' }] }),
      chat: async payload => {
        prompts = payload.messages[0].content;
        return { choices: [{ message: { content: 'Feito.' } }] };
      }
    },
    mcpGateway: { listTools: async () => [], execute: async () => '' },
    agentRegistry: { get: () => ({ name: 'Geral', description: '', instructions: '' }) },
    ensureServer: async () => {},
    workspaceSession: {
      activateFromText: async () => ({ status: 'switched', bare: false }),
      get: () => ({ path: 'D:\\Projeto', realPath: 'D:\\Projeto', conversationId: 'chat-1' })
    },
    onWorkspaceChange: async () => {},
    emitActivity: () => {}
  });
  await service.run([{ role: 'user', content: 'D:\\Projeto crie um resumo' }], 'geral', 'leve', 'chat-1');
  assert.doesNotMatch(prompts, /reconhecimento somente leitura/i);
  assert.doesNotMatch(prompts, /solicite uma autoriza|pe[cç]a uma autoriza/i);
  assert.match(prompts, /Diretorio de trabalho ativo nesta conversa: D:\\Projeto/);
});

test('ChatService não oculta falha do broker e não inicia inferência nem nuvem', async () => {
  let ensured = 0;
  let cloudChats = 0;
  const service = new ChatService({
    root: 'D:\ORION IA',
    supervisor: {
      listModels: async () => ({ data: [{ id: 'qwen-local' }] }),
      chat: async () => ({ choices: [{ message: { content: 'local' } }] })
    },
    mcpGateway: {
      listTools: async () => { throw new Error('Ferramentas indisponiveis: broker sem unidades'); },
      execute: async () => ''
    },
    agentRegistry: { get: () => ({ name: 'Geral', description: '', instructions: '' }) },
    ensureServer: async () => { ensured += 1; },
    cloudProvider: {
      getActiveRuntime: () => ({ providerName: 'NVIDIA NIM', modelId: 'modelo' }),
      chat: async () => { cloudChats += 1; return {}; }
    },
    emitActivity: () => {}
  });
  await assert.rejects(service.run([{ role: 'user', content: 'oi' }]), /Ferramentas indisponiveis/);
  assert.equal(ensured, 0);
  assert.equal(cloudChats, 0);
});

test('ChatService propaga falha de chave ausente sem cair para o modelo local', async () => {
  let ensured = 0;
  const service = new ChatService({
    root: 'D:\ORION IA',
    supervisor: {
      listModels: async () => ({ data: [] }),
      chat: async () => ({ choices: [{ message: { content: 'local' } }] })
    },
    mcpGateway: { listTools: async () => [], execute: async () => '' },
    agentRegistry: { get: () => ({ name: 'Geral', description: '', instructions: '' }) },
    ensureServer: async () => { ensured += 1; },
    cloudProvider: {
      getActiveRuntime: () => { throw new Error('A chave do provedor NVIDIA NIM nao esta disponivel.'); },
      chat: async () => ({})
    },
    emitActivity: () => {}
  });
  await assert.rejects(service.run([{ role: 'user', content: 'oi' }]), /chave do provedor/);
  assert.equal(ensured, 0);
});

test('ChatService normaliza function_call legado e gera tool_call_id ausente', async () => {
  const legacy = {
    choices: [{
      message: {
        role: 'assistant',
        content: null,
        function_call: {
          name: 'filesystem_read_text_file',
          arguments: JSON.stringify({ path: 'D:\\ORION IA\\exemplo.txt' })
        }
      }
    }]
  };
  const final = { choices: [{ message: { role: 'assistant', content: 'ok' } }] };
  const { service, executions, chats } = fixture([legacy, final]);
  await service.run([{ role: 'user', content: 'leia o arquivo' }], 'pesquisa', 'leve');
  assert.equal(executions.length, 1);
  assert.equal(executions[0].name, 'filesystem_read_text_file');
  const tools = chats[1].messages.filter(message => message.role === 'tool');
  assert.equal(tools.length, 1);
  assert.match(tools[0].tool_call_id, /^call_/);

  const withoutId = {
    choices: [{
      message: {
        role: 'assistant',
        content: null,
        tool_calls: [{
          type: 'function',
          function: { name: 'filesystem_read_text_file', arguments: '{}' }
        }]
      }
    }]
  };
  const second = fixture([withoutId, final]);
  await second.service.run([{ role: 'user', content: 'leia o arquivo' }], 'pesquisa', 'leve');
  const emitted = second.chats[1].messages.filter(message => message.role === 'tool');
  assert.equal(emitted.length, 1);
  assert.match(emitted[0].tool_call_id, /^call_/);
});
