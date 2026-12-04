import { describe, it, expect, beforeEach, vi } from 'vitest';
import { OllamaClient, OpenAIClient, AnthropicClient, LMStudioClient } from './model-provider.js';

describe('Model Providers', () => {
  describe('OllamaClient', () => {
    let client: any;
    
    beforeEach(() => {
      client = new OllamaClient({ 
        provider: 'ollama', 
        model: 'qwen3:4b',
        baseURL: 'http://localhost:11434'
      });
    });

    it('should create client with default baseURL', () => {
      const client = new OllamaClient({ provider: 'ollama', model: 'test' });
      expect(client).toBeDefined();
    });

    it('should handle connection errors gracefully', async () => {
      // Mock fetch to simulate connection failure
      global.fetch = vi.fn().mockRejectedValue(new Error('Connection refused'));
      
      await expect(client.chat([{ role: 'user', content: 'test' }]))
        .rejects.toThrow('Ollama API error');
    });
  });

  describe('OpenAIClient', () => {
    let client: any;
    
    beforeEach(() => {
      client = new OpenAIClient({ 
        provider: 'openai', 
        model: 'gpt-4o',
        apiKey: 'test-key'
      });
    });

    it('should create client with API key', () => {
      const client = new OpenAIClient({ 
        provider: 'openai', 
        model: 'gpt-4o',
        apiKey: 'test-key'
      });
      expect(client).toBeDefined();
    });

    it('should include API key in headers', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ choices: [{ message: { content: 'test' } }] })
      });
      
      await client.chat([{ role: 'user', content: 'test' }]);
      
      expect(global.fetch).toHaveBeenCalledWith(
        'https://api.openai.com/v1/chat/completions',
        expect.objectContaining({
          headers: expect.objectContaining({
            'Authorization': 'Bearer test-key'
          })
        })
      );
    });
  });

  describe('AnthropicClient', () => {
    let client: any;
    
    beforeEach(() => {
      client = new AnthropicClient({ 
        provider: 'anthropic', 
        model: 'claude-3-5-sonnet',
        apiKey: 'test-key'
      });
    });

    it('should create client with API key', () => {
      const client = new AnthropicClient({ 
        provider: 'anthropic', 
        model: 'claude-3-5-sonnet',
        apiKey: 'test-key'
      });
      expect(client).toBeDefined();
    });
  });

  describe('LMStudioClient', () => {
    let client: any;
    
    beforeEach(() => {
      client = new LMStudioClient({ 
        provider: 'lmstudio', 
        model: 'local-model',
        baseURL: 'http://localhost:1234/v1'
      });
    });

    it('should create client with default baseURL', () => {
      const client = new LMStudioClient({ 
        provider: 'lmstudio', 
        model: 'local-model'
      });
      expect(client).toBeDefined();
    });
  });
});