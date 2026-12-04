import { z } from 'zod';
import { definePlugin, implementation } from '@orion-ia/kernel';
import type { ModelProvider, ModelProviderConfig, ModelInfo } from './model-provider.js';

export interface ModelProviderRegistry {
  register(provider: any): void;
  unregister(providerId: string): void;
  get(providerId: string): any | undefined;
  getAll(): any[];
  getActiveProvider(): any | undefined;
  setActiveProvider(providerId: string): void;
  getActiveModel(): { providerId: string; modelId: string } | undefined;
  setActiveModel(providerId: string, modelId: string): void;
  testConnection(providerId: string): Promise<{ success: boolean; error?: string }>;
  listModels(providerId: string): Promise<any[]>;
  getModelCapabilities(providerId: string, modelId: string): string[] | undefined;
}

const ModelProviderRegistrySchema = z.object({
  register: z.function({ input: [z.any()], output: z.void() }),
  unregister: z.function({ input: [z.string()], output: z.void() }),
  get: z.function({ input: [z.string()], output: z.unknown() }),
  getAll: z.function({ input: [], output: z.array(z.any()) }),
  getActiveProvider: z.function({ input: [], output: z.unknown() }),
  setActiveProvider: z.function({ input: [z.string()], output: z.void() }),
  getActiveModel: z.function({ input: [], output: z.unknown() }),
  setActiveModel: z.function({ input: [z.string(), z.string()], output: z.void() }),
  testConnection: z.function({ input: [z.string()], output: z.promise(z.object({ success: z.boolean(), error: z.string().optional() })) }),
  listModels: z.function({ input: [z.string()], output: z.promise(z.array(z.any())) }),
  getModelCapabilities: z.function({ input: [z.string(), z.string()], output: z.array(z.string()).optional() }),
});

export const ModelProviderRegistryExtensionPoint = {
  name: 'orion/modelProviderRegistry',
  type: 'exclusive' as const,
  schema: z.any() as any,
  description: 'Central registry for model providers',
};

export function createModelProviderRegistry() {
  const providers = new Map<string, any>();
  let activeProviderId: string | null = null;
  let activeModelId: string | null = null;

  return {
    register(provider: any) {
      if (providers.has(provider.id)) {
        throw new Error(`Provider ${provider.id} already registered`);
      }
      providers.set(provider.id, provider);
    },

    unregister(providerId: string) {
      providers.delete(providerId);
    },

    get(providerId: string) {
      return providers.get(providerId);
    },

    getAll() {
      return Array.from(providers.values());
    },

    getActiveProvider() {
      if (!activeProviderId) return undefined;
      return this.providers.get(activeProviderId);
    },

    setActiveProvider(providerId: string) {
      if (!this.providers.has(providerId)) {
        throw new Error(`Provider ${providerId} not registered`);
      }
      activeProviderId = providerId;
    },

    getActiveModel() {
      if (!activeProviderId || !activeModelId) return undefined;
      return { providerId: activeProviderId, modelId: activeModelId };
    },

    setActiveModel(providerId: string, modelId: string) {
      if (!this.providers.has(providerId)) {
        throw new Error(`Provider ${providerId} not registered`);
      }
      const provider = providers.get(providerId);
      const model = provider.models.find((m: any) => m.id === modelId);
      if (!model) {
        throw new Error(`Model ${modelId} not found in provider ${providerId}`);
      }
      activeModelId = modelId;
    },

    async testConnection(providerId: string) {
      const provider = providers.get(providerId);
      if (!provider) {
        return { success: false, error: `Provider ${providerId} not registered` };
      }
      try {
        const client = await provider.createClient({ provider: provider.id, model: provider.models[0]?.id || '' });
        if (client && typeof client.chat === 'function') {
          await client.chat([{ role: 'user', content: 'test' }], { maxTokens: 1 });
        }
        return { success: true };
      } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
      }
    },

    async listModels(providerId: string) {
      const provider = providers.get(providerId);
      if (!provider) {
        throw new Error(`Provider ${providerId} not registered`);
      }
      return provider.models;
    },

    getModelCapabilities(providerId: string, modelId: string) {
      const provider = providers.get(providerId);
      if (!provider) return undefined;
      const model = provider.models.find((m: any) => m.id === modelId);
      return model?.capabilities;
    },
  };
}

export const ModelProviderRegistryExtensionPoint = {
  name: 'orion/modelProviderRegistry',
  type: 'exclusive' as const,
  schema: z.any() as any,
  description: 'Central registry for model providers',
};