'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { CloudProviderService } = require('../../../05-APLICACAO/services/cloud-provider-service.cjs');

function fixture(providerId, modelId, apiKey) {
  const state = {
    schemaVersion: 1,
    active: { providerId, modelId, updatedAt: '2026-11-27T00:00:00.000Z' },
    providers: {
      [providerId]: {
        baseUrl: providerId === 'nvidia'
          ? 'https://integrate.api.nvidia.com/v1'
          : 'https://api.groq.com/openai/v1',
        accountId: '',
        credential: {
          scheme: 'safeStorage',
          data: Buffer.from('synthetic-test-credential').toString('base64'),
          maskedKey: 'â€¢â€¢â€¢â€¢TEST'
        },
        models: [modelId]
      }
    }
  };

  const service = new CloudProviderService({
    file: path.join(path.parse(process.cwd()).root, 'orion-test', 'providers.json'),
    loadJson: () => state,
    saveJson: () => {},
    safeStorage: {
      isEncryptionAvailable: () => true,
      decryptString: () => apiKey
    },
    fetchImpl: async () => {
      throw new Error('Teste nao deve realizar requisicao HTTP real.');
    }
  });

  let captured = null;
  service._requestJson = async (url, options) => {
    captured = { url, body: options.body };
    return { choices: [{ message: { role: 'assistant', content: 'ok' } }] };
  };

  return {
    service,
    captured: () => captured
  };
}

const tool = {
  type: 'function',
  function: {
    name: 'filesystem_read_text_file',
    description: 'Le um arquivo dentro do escopo autorizado.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string' } },
      required: ['path']
    }
  }
};

const messages = [
  { role: 'system', content: 'Use ferramentas quando necessario.' },
  { role: 'user', content: 'Leia o arquivo de teste.' }
];

test('NVIDIA Nemotron 3 Ultra recebe flags de template e catalogo de ferramentas', async () => {
  const modelId = 'nvidia/nemotron-3-ultra-550b-a55b';
  const { service, captured } = fixture('nvidia', modelId, 'nvapi-synthetic-test-key');

  await service.chat({ messages, tools: [tool], tool_choice: 'auto', temperature: 0.3, max_tokens: 900 });

  const request = captured();
  assert.equal(request.url, 'https://integrate.api.nvidia.com/v1/chat/completions');
  assert.equal(request.body.model, modelId);
  assert.equal(request.body.tool_choice, 'auto');
  assert.equal(request.body.tools.length, 1);
  assert.deepEqual(request.body.chat_template_kwargs, {
    enable_thinking: true,
    force_nonempty_content: true
  });
});

test('Outros provedores nao recebem parametros exclusivos do Nemotron', async () => {
  const { service, captured } = fixture('groq', 'llama-3.3-70b-versatile', 'gsk_synthetic_test_key');

  await service.chat({ messages, tools: [tool], tool_choice: 'auto', temperature: 0.3, max_tokens: 900 });

  const request = captured();
  assert.equal(request.body.tool_choice, 'auto');
  assert.equal(request.body.tools.length, 1);
  assert.equal(Object.hasOwn(request.body, 'chat_template_kwargs'), false);
});

test('alias do Nemotron recebe flags e tool_choice explicita e preservada', async () => {
  const modelId = 'nvidia/nemotron-3-ultra-550b-a55b-alias';
  const { service, captured } = fixture('nvidia', modelId, 'nvapi-synthetic-test-key');

  await service.chat({ messages, tools: [tool], tool_choice: 'required', temperature: 0.3, max_tokens: 900 });

  const request = captured();
  assert.equal(request.body.tool_choice, 'required');
  assert.deepEqual(request.body.chat_template_kwargs, {
    enable_thinking: true,
    force_nonempty_content: true
  });
  assert.equal(request.body.tools.length, 1);
});