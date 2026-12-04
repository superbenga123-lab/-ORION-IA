import { z } from 'zod';
import { definePlugin, implementation } from '@orion-ia/kernel';

export interface ModelInfo {
  id: string;
  name: string;
  contextWindow?: number;
  maxOutputTokens?: number;
  capabilities?: string[];
}

export interface ModelProviderCapabilities {
  chat: boolean;
  streaming: boolean;
  toolCalling: boolean;
  vision: boolean;
  structuredOutput: boolean;
  systemPrompts: boolean;
  maxContextWindow: number;
  maxOutputTokens: number;
}

export interface ModelProvider {
  id: string;
  name: string;
  models: ModelInfo[];
  capabilities: ModelProviderCapabilities;
  createClient(config: ModelProviderConfig): Promise<ModelClient>;
  testConnection(): Promise<{ success: boolean; error?: string }>;
  listModels(): Promise<ModelInfo[]>;
  getModelCapabilities(modelId: string): string[] | undefined;
}

export interface ModelProviderConfig {
  provider: string;
  model: string;
  apiKey?: string;
  baseURL?: string;
  options?: Record<string, unknown>;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ChatResponse {
  message: ChatMessage;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

export interface ModelClient {
  chat(messages: ChatMessage[], options?: ChatOptions): Promise<ChatResponse>;
  streamChat(messages: ChatMessage[], options?: ChatOptions): AsyncIterable<ChatStreamChunk>;
  cancel(): Promise<void>;
}

export interface ChatOptions {
  temperature?: number;
  maxTokens?: number;
  tools?: ToolDefinition[];
  toolChoice?: 'auto' | 'none' | 'required';
  signal?: AbortSignal;
  maxRetries?: number;
  retryDelay?: number;
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatStreamChunk {
  type: 'content' | 'tool_call' | 'tool_result' | 'done' | 'error';
  content?: string;
  toolCall?: ToolCall;
  toolResult?: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  error?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatStreamChunk {
  type: 'content' | 'tool_call' | 'tool_result' | 'done' | 'error';
  content?: string;
  toolCall?: ToolCall;
  toolResult?: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  error?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatStreamChunk {
  type: 'content' | 'tool_call' | 'tool_result' | 'done' | 'error';
  content?: string;
  toolCall?: ToolCall;
  toolResult?: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  error?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatResponse {
  message: ChatMessage;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

export interface ModelClient {
  chat(messages: ChatMessage[], options?: ChatOptions): Promise<ChatResponse>;
  streamChat(messages: ChatMessage[], options?: ChatOptions): AsyncIterable<ChatStreamChunk>;
  cancel(): Promise<void>;
}

export interface ChatOptions {
  temperature?: number;
  maxTokens?: number;
  tools?: ToolDefinition[];
  toolChoice?: 'auto' | 'none' | 'required';
  signal?: AbortSignal;
  maxRetries?: number;
  retryDelay?: number;
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatStreamChunk {
  type: 'content' | 'tool_call' | 'tool_result' | 'done' | 'error';
  content?: string;
  toolCall?: ToolCall;
  toolResult?: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  error?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatResponse {
  message: ChatMessage;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

export interface ModelClient {
  chat(messages: ChatMessage[], options?: ChatOptions): Promise<ChatResponse>;
  streamChat(messages: ChatMessage[], options?: ChatOptions): AsyncIterable<ChatStreamChunk>;
  cancel(): Promise<void>;
}

export interface ChatOptions {
  temperature?: number;
  maxTokens?: number;
  tools?: ToolDefinition[];
  toolChoice?: 'auto' | 'none' | 'required';
  signal?: AbortSignal;
  maxRetries?: number;
  retryDelay?: number;
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatStreamChunk {
  type: 'content' | 'tool_call' | 'tool_result' | 'done' | 'error';
  content?: string;
  toolCall?: ToolCall;
  toolResult?: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  error?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatResponse {
  message: ChatMessage;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

export interface ModelClient {
  chat(messages: ChatMessage[], options?: ChatOptions): Promise<ChatResponse>;
  streamChat(messages: ChatMessage[], options?: ChatOptions): AsyncIterable<ChatStreamChunk>;
  cancel(): Promise<void>;
}

export interface ChatOptions {
  temperature?: number;
  maxTokens?: number;
  tools?: ToolDefinition[];
  toolChoice?: 'auto' | 'none' | 'required';
  signal?: AbortSignal;
  maxRetries?: number;
  retryDelay?: number;
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatStreamChunk {
  type: 'content' | 'tool_call' | 'tool_result' | 'done' | 'error';
  content?: string;
  toolCall?: ToolCall;
  toolResult?: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  error?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ModelInfo {
  id: string;
  name: string;
  contextWindow?: number;
  maxOutputTokens?: number;
  capabilities?: string[];
}

export interface ModelProviderCapabilities {
  chat: boolean;
  streaming: boolean;
  toolCalling: boolean;
  vision: boolean;
  structuredOutput: boolean;
  systemPrompts: boolean;
  maxContextWindow: number;
  maxOutputTokens: number;
}

export interface ModelProvider {
  id: string;
  name: string;
  models: ModelInfo[];
  capabilities: ModelProviderCapabilities;
  createClient(config: ModelProviderConfig): Promise<ModelClient>;
  testConnection(): Promise<{ success: boolean; error?: string }>;
  listModels(): Promise<ModelInfo[]>;
  getModelCapabilities(modelId: string): string[] | undefined;
}

export interface ModelProviderConfig {
  provider: string;
  model: string;
  apiKey?: string;
  baseURL?: string;
  options?: Record<string, unknown>;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ChatResponse {
  message: ChatMessage;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

export interface ModelClient {
  chat(messages: ChatMessage[], options?: ChatOptions): Promise<ChatResponse>;
  streamChat(messages: ChatMessage[], options?: ChatOptions): AsyncIterable<ChatStreamChunk>;
  cancel(): Promise<void>;
}

export interface ChatOptions {
  temperature?: number;
  maxTokens?: number;
  tools?: ToolDefinition[];
  toolChoice?: 'auto' | 'none' | 'required';
  signal?: AbortSignal;
  maxRetries?: number;
  retryDelay?: number;
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatStreamChunk {
  type: 'content' | 'tool_call' | 'tool_result' | 'done' | 'error';
  content?: string;
  toolCall?: ToolCall;
  toolResult?: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  error?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatStreamChunk {
  type: 'content' | 'tool_call' | 'tool_result' | 'done' | 'error';
  content?: string;
  toolCall?: ToolCall;
  toolResult?: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  error?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatResponse {
  message: ChatMessage;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

export interface ModelClient {
  chat(messages: ChatMessage[], options?: ChatOptions): Promise<ChatResponse>;
  streamChat(messages: ChatMessage[], options?: ChatOptions): AsyncIterable<ChatStreamChunk>;
  cancel(): Promise<void>;
}

export interface ChatOptions {
  temperature?: number;
  maxTokens?: number;
  tools?: ToolDefinition[];
  toolChoice?: 'auto' | 'none' | 'required';
  signal?: AbortSignal;
  maxRetries?: number;
  retryDelay?: number;
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatStreamChunk {
  type: 'content' | 'tool_call' | 'tool_result' | 'done' | 'error';
  content?: string;
  toolCall?: ToolCall;
  toolResult?: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  error?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

const ModelProviderSchema = z.object({
  id: z.string(),
  name: z.string(),
  models: z.array(z.object({
    id: z.string(),
    name: z.string(),
    contextWindow: z.number().optional(),
    maxOutputTokens: z.number().optional(),
    capabilities: z.array(z.string()).optional(),
  })),
  createClient: z.function({ input: [z.unknown()], output: z.promise(z.unknown()) }),
});

export const ModelProviderExtensionPoint = {
  name: 'acp/modelProvider',
  type: 'exclusive' as const,
  schema: z.any() as any,
  description: 'Model provider implementations (local, cloud, hybrid)',
};

let modelProviderInstance: any = null;

export function activate(sdk: any) {
  const { extensions, logger } = sdk;

  extensions.contribute('acp/modelProvider', 'kernel-core', {
    id: 'ollama',
    name: 'Ollama (Local)',
    models: [
      { id: 'qwen3:4b', name: 'Qwen3 4B', contextWindow: 32768, maxOutputTokens: 8192, capabilities: ['chat', 'tools'] },
      { id: 'gemma-3-1b-it', name: 'Gemma 3 1B IT', contextWindow: 8192, maxOutputTokens: 2048, capabilities: ['chat', 'tools'] },
      { id: 'gemma-4-e4b-it', name: 'Gemma 4 E4B IT', contextWindow: 8192, maxOutputTokens: 2048, capabilities: ['chat', 'tools'] },
    ],
    createClient: async (config: any) => {
      return new OllamaClient(config);
    },
  });

  extensions.contribute('acp/modelProvider', 'kernel-core', {
    id: 'openai',
    name: 'OpenAI',
    models: [
      { id: 'gpt-4o', name: 'GPT-4o', contextWindow: 128000, maxOutputTokens: 16384, capabilities: ['chat', 'tools', 'vision'] },
      { id: 'gpt-4o-mini', name: 'GPT-4o Mini', contextWindow: 128000, maxOutputTokens: 16384, capabilities: ['chat', 'tools', 'vision'] },
      { id: 'gpt-4-turbo', name: 'GPT-4 Turbo', contextWindow: 128000, maxOutputTokens: 4096, capabilities: ['chat', 'tools', 'vision'] },
    ],
    createClient: async (config: any) => {
      return new OpenAIClient(config);
    },
  });

  extensions.contribute('acp/modelProvider', 'kernel-core', {
    id: 'anthropic',
    name: 'Anthropic',
    models: [
      { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet', contextWindow: 200000, maxOutputTokens: 8192, capabilities: ['chat', 'tools', 'vision'] },
      { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku', contextWindow: 200000, maxOutputTokens: 8192, capabilities: ['chat', 'tools', 'vision'] },
      { id: 'claude-3-opus-20240229', name: 'Claude 3 Opus', contextWindow: 200000, maxOutputTokens: 4096, capabilities: ['chat', 'tools', 'vision'] },
    ],
    createClient: async (config: any) => {
      return new AnthropicClient(config);
    },
  });

  extensions.contribute('acp/modelProvider', 'kernel-core', {
    id: 'lmstudio',
    name: 'LM Studio (Local)',
    models: [],
    createClient: async (config: any) => {
      return new LMStudioClient(config);
    },
  });

  logger.info('Model Providers registered: ollama, openai, anthropic, lmstudio');
}

export class OllamaClient {
  private baseURL: string;
  private model: string;
  private defaultOptions: any;

  constructor(config: any) {
    this.baseURL = config.baseURL || 'http://localhost:11434';
    this.model = config.model;
    this.defaultOptions = config.options || {};
  }

  async chat(messages: any[], options: any = {}): Promise<any> {
    let response: Response;
    try {
      response = await fetch(`${this.baseURL}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          messages: messages,
          stream: false,
          options: { ...this.defaultOptions, ...options },
          tools: options.tools,
        }),
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'connection failed';
      throw new Error(`Ollama API error: ${detail}`, { cause: error });
    }

    if (!response.ok) {
      throw new Error(`Ollama API error: ${response.statusText}`);
    }

    return response.json();
  }

  async *streamChat(messages: any[], options: any = {}): AsyncIterable<any> {
    const response = await fetch(`${this.baseURL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        messages: messages,
        stream: true,
        options: { ...this.defaultOptions, ...options },
        tools: options.tools,
      }),
    });

    if (!response.ok) {
      throw new Error(`Ollama API error: ${response.statusText}`);
    }

    const reader = response.body?.getReader();
    if (!reader) return;

    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader!.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.trim()) {
          try {
            const chunk = JSON.parse(line);
            if (chunk.message?.content) {
              yield { type: 'content', content: chunk.message.content };
            }
            if (chunk.message?.tool_calls) {
              yield { type: 'tool_call', toolCall: chunk.message.tool_calls[0] };
            }
            if (chunk.done) {
              yield { type: 'done', usage: chunk.usage };
            }
          } catch (e) {
            // Ignore parse errors
          }
        }
      }
    }
  }
}

export class OpenAIClient {
  private apiKey: string;
  private baseURL: string;
  private model: string;
  private defaultOptions: any;

  constructor(config: any) {
    this.apiKey = config.apiKey;
    this.baseURL = config.baseURL || 'https://api.openai.com/v1';
    this.model = config.model;
    this.defaultOptions = config.options || {};
  }

  async chat(messages: any[], options: any = {}): Promise<any> {
    const response = await fetch(`${this.baseURL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages: messages,
        stream: false,
        ...this.defaultOptions,
        ...options,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`OpenAI API error: ${response.status} ${error}`);
    }

    return response.json();
  }

  async *streamChat(messages: any[], options: any = {}): AsyncIterable<any> {
    const response = await fetch(`${this.baseURL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages: messages,
        stream: true,
        ...this.defaultOptions,
        ...options,
      }),
    });

    if (!response.ok) {
      throw new Error(`OpenAI API error: ${response.statusText}`);
    }

    const reader = response.body?.getReader();
    if (!reader) return;

    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader!.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6).trim();
          if (data === '[DONE]') {
            yield { type: 'done' };
            continue;
          }
          try {
            const chunk = JSON.parse(data);
            const delta = chunk.choices[0]?.delta;
            if (delta?.content) {
              yield { type: 'content', content: delta.content };
            }
            if (delta?.tool_calls) {
              yield { type: 'tool_call', toolCall: delta.tool_calls[0] };
            }
          } catch (e) {
            // Ignore parse errors
          }
        }
      }
    }
  }
}

export class AnthropicClient {
  private apiKey: string;
  private baseURL: string;
  private model: string;
  private defaultOptions: any;

  constructor(config: any) {
    this.apiKey = config.apiKey;
    this.baseURL = config.baseURL || 'https://api.anthropic.com/v1';
    this.model = config.model;
    this.defaultOptions = config.options || {};
  }

  async chat(messages: any[], options: any = {}): Promise<any> {
    const systemMessage = messages.find(m => m.role === 'system');
    const userMessages = messages.filter(m => m.role !== 'system');

    const response = await fetch(`${this.baseURL}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.model,
        system: systemMessage?.content,
        messages: userMessages,
        stream: false,
        ...this.defaultOptions,
        ...options,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Anthropic API error: ${response.status} ${error}`);
    }

    return response.json();
  }

  async *streamChat(messages: any[], options: any = {}): AsyncIterable<any> {
    const systemMessage = messages.find(m => m.role === 'system');
    const userMessages = messages.filter(m => m.role !== 'system');

    const response = await fetch(`${this.baseURL}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.model,
        system: systemMessage?.content,
        messages: userMessages,
        stream: true,
        ...this.defaultOptions,
        ...options,
      }),
    });

    if (!response.ok) {
      throw new Error(`Anthropic API error: ${response.statusText}`);
    }

    const reader = response.body?.getReader();
    if (!reader) return;

    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader!.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6).trim();
          if (data === '[DONE]') {
            yield { type: 'done' };
            continue;
          }
          try {
            const chunk = JSON.parse(data);
            if (chunk.type === 'content_block_delta' && chunk.delta?.text) {
              yield { type: 'content', content: chunk.delta.text };
            }
            if (chunk.type === 'message_delta' && chunk.usage) {
              yield { type: 'done', usage: chunk.usage };
            }
          } catch (e) {
            // Ignore parse errors
          }
        }
      }
    }
  }
}

export class LMStudioClient {
  private baseURL: string;
  private model: string;
  private defaultOptions: any;

  constructor(config: any) {
    this.baseURL = config.baseURL || 'http://localhost:1234/v1';
    this.model = config.model;
    this.defaultOptions = config.options || {};
  }

  async chat(messages: any[], options: any = {}): Promise<any> {
    const response = await fetch(`${this.baseURL}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        messages: messages,
        stream: false,
        ...this.defaultOptions,
        ...options,
      }),
    });

    if (!response.ok) {
      throw new Error(`LM Studio API error: ${response.statusText}`);
    }

    return response.json();
  }

  async *streamChat(messages: any[], options: any = {}): AsyncIterable<any> {
    const response = await fetch(`${this.baseURL}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        messages: messages,
        stream: true,
        ...this.defaultOptions,
        ...options,
      }),
    });

    if (!response.ok) {
      throw new Error(`LM Studio API error: ${response.statusText}`);
    }

    const reader = response.body?.getReader();
    if (!reader) return;

    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader!.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6).trim();
          if (data === '[DONE]') {
            yield { type: 'done' };
            continue;
          }
          try {
            const chunk = JSON.parse(data);
            const delta = chunk.choices[0]?.delta;
            if (delta?.content) {
              yield { type: 'content', content: delta.content };
            }
            if (delta?.tool_calls) {
              yield { type: 'tool_call', toolCall: delta.tool_calls[0] };
            }
          } catch (e) {
            // Ignore parse errors
          }
        }
      }
    }
  }
}