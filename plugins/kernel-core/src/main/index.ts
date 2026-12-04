import { definePlugin, type PluginManifest, type PluginSDK } from '@orion-ia/kernel';
import { z } from 'zod';
import { ToolBroker } from './tool-broker.js';
import { MCPGateway } from './mcp-gateway.js';
import type { MCPServerConfig } from './mcp-gateway.js';
import { AccessPolicy } from './access-policy.js';
import type { PermissionOperation } from './access-policy.js';
import { FolderAccessManager } from './folder-access-manager.js';
import type { FolderPermission } from './folder-access-manager.js';
import { activate as activateModelProvider } from './model-provider.js';
import { createModelProviderRegistry } from './model-provider-registry.js';

export const manifest: PluginManifest = definePlugin({
  name: 'kernel-core',
  version: '0.1.0',
  description: 'ORION IA Kernel Core — ACP tool provider, MCP gateway, access policy, folder access',
  main: './dist/main/index.js',
  web: './dist/web/index.js',
  permissions: [
    'filesystem.read',
    'filesystem.write',
    'process.spawn',
    'network.connect',
  ],
  extensionPoints: [
    { name: 'acp/tool', type: 'additive', description: 'ACP Tool implementations' },
    { name: 'acp/modelProvider', type: 'exclusive', description: 'Model provider implementations' },
    { name: 'acp/mcpGateway', type: 'exclusive', description: 'MCP Gateway' },
    { name: 'acp/accessPolicy', type: 'exclusive', description: 'Access policy' },
    { name: 'acp/folderAccessManager', type: 'exclusive', description: 'Folder access manager' },
    { name: 'orion/modelProviderRegistry', type: 'exclusive', description: 'Central registry for model providers' },
  ],
  usesExtensionPoints: [
    'acp/agent',
    'acp/modelProvider',
    'acp/contextKey',
    'acp/flag',
    'acp/command',
  ],
  commands: [
    { name: 'kernel-core.toolBroker.enable', description: 'Enable tool broker' },
    { name: 'kernel-core.toolBroker.disable', description: 'Disable tool broker' },
    { name: 'kernel-core.mcpGateway.start', description: 'Start MCP gateway' },
    { name: 'kernel-core.mcpGateway.stop', description: 'Stop MCP gateway' },
    { name: 'kernel-core.accessPolicy.validate', description: 'Validate path access' },
  ],
  contextKeys: [
    { name: 'kernel-core.toolBroker.enabled', description: 'Tool broker is enabled' },
    { name: 'kernel-core.mcpGateway.running', description: 'MCP gateway is running' },
    { name: 'kernel-core.modelProvider.active', description: 'Active model provider' },
    { name: 'kernel-core.modelProvider.model', description: 'Active model' },
    { name: 'kernel-core.modelProviderRegistry.providers', description: 'Available model providers' },
    { name: 'kernel-core.modelProviderRegistry.activeProvider', description: 'Active model provider from registry' },
    { name: 'kernel-core.modelProviderRegistry.activeModel', description: 'Active model from registry' },
  ],
  flags: [
    { name: 'kernel-core.toolBroker', default: true, description: 'Enable tool broker' },
    { name: 'kernel-core.mcpGateway', default: true, description: 'Enable MCP gateway' },
    { name: 'kernel-core.modelProvider', default: true, description: 'Enable model provider' },
  ],
});

let toolBrokerInstance: ToolBroker | null = null;
let mcpGatewayInstance: MCPGateway | null = null;
let accessPolicyInstance: AccessPolicy | null = null;
let folderAccessManagerInstance: FolderAccessManager | null = null;
let modelProviderInstance: { provider: string; model: string } | null = null;
let modelProviderRegistry!: ReturnType<typeof createModelProviderRegistry>;

export function activate(sdk: PluginSDK) {
  const { extensions, commands, contextKeys, flags, logger } = sdk;

  accessPolicyInstance = new AccessPolicy();
  folderAccessManagerInstance = new FolderAccessManager(accessPolicyInstance);
  toolBrokerInstance = new ToolBroker(accessPolicyInstance, folderAccessManagerInstance);
  mcpGatewayInstance = new MCPGateway();

  // Create and register ModelProviderRegistry
  modelProviderRegistry = createModelProviderRegistry();
  extensions.contribute('orion/modelProviderRegistry', 'kernel-core', modelProviderRegistry);

  // Activate Model Provider
  activateModelProvider(sdk);

  extensions.contribute('acp/tool', 'kernel-core', {
    name: 'read_file',
    description: 'Read a file from the workspace',
    inputSchema: z.object({
      path: z.string(),
      encoding: z.string().optional(),
    }),
    outputSchema: z.object({
      content: z.string(),
      encoding: z.string(),
    }),
    handler: async ({ path, encoding = 'utf-8' }: { path: string; encoding?: string }) => {
      const result = await toolBrokerInstance!.readFile(path, encoding);
      return { content: result.content, encoding: result.encoding };
    },
  });

  extensions.contribute('acp/tool', 'kernel-core', {
    name: 'write_file',
    description: 'Write a file to the workspace',
    inputSchema: z.object({
      path: z.string(),
      content: z.string(),
      encoding: z.string().optional(),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      path: z.string(),
    }),
    handler: async ({ path, content, encoding = 'utf-8' }: { path: string; content: string; encoding?: string }) => {
      const result = await toolBrokerInstance!.writeFile(path, content, encoding);
      return { success: result.success, path: result.path };
    },
  });

  extensions.contribute('acp/tool', 'kernel-core', {
    name: 'list_directory',
    description: 'List directory contents',
    inputSchema: z.object({
      path: z.string(),
      recursive: z.boolean().optional(),
    }),
    outputSchema: z.object({
      entries: z.array(z.object({
        name: z.string(),
        path: z.string(),
        type: z.enum(['file', 'directory', 'symlink']),
        size: z.number().optional(),
        modified: z.string().optional(),
      })),
    }),
    handler: async ({ path, recursive = false }: { path: string; recursive?: boolean }) => {
      const result = await toolBrokerInstance!.listDirectory(path, recursive);
      return { entries: result.entries };
    },
  });

  extensions.contribute('acp/tool', 'kernel-core', {
    name: 'delete_file',
    description: 'Delete a file or directory',
    inputSchema: z.object({
      path: z.string(),
      recursive: z.boolean().optional(),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      path: z.string(),
    }),
    handler: async ({ path, recursive = false }: { path: string; recursive?: boolean }) => {
      const result = await toolBrokerInstance!.deleteFile(path, recursive);
      return { success: result.success, path: result.path };
    },
  });

  extensions.contribute('acp/mcpGateway', 'kernel-core', {
    id: 'kernel-core-mcp',
    name: 'Kernel Core MCP Gateway',
    servers: [],
    connect: async (serverConfig: MCPServerConfig) => {
      return mcpGatewayInstance!.connect(serverConfig);
    },
    disconnect: async (serverId: string) => {
      return mcpGatewayInstance!.disconnect(serverId);
    },
    listTools: async () => {
      return mcpGatewayInstance!.listTools();
    },
    callTool: async (serverId: string, toolName: string, args: Record<string, unknown>) => {
      return mcpGatewayInstance!.callTool(serverId, toolName, args);
    },
  });

  extensions.contribute('acp/accessPolicy', 'kernel-core', {
    id: 'kernel-core-access-policy',
    validatePath: (path: string, operation: PermissionOperation) => accessPolicyInstance!.validatePath(path, operation),
    validateDestructiveOperation: (path: string) => accessPolicyInstance!.validateDestructiveOperation(path),
    isProtectedPath: (path: string) => accessPolicyInstance!.isProtectedPath(path),
  });

  extensions.contribute('acp/folderAccessManager', 'kernel-core', {
    id: 'kernel-core-folder-access',
    authorizeFolder: (conversationId: string, folderPath: string, permissions: FolderPermission[]) => folderAccessManagerInstance!.authorizeFolder(conversationId, folderPath, permissions),
    revokeFolder: (conversationId: string, folderPath: string) => folderAccessManagerInstance!.revokeFolder(conversationId, folderPath),
    getAuthorizedFolders: (conversationId: string) => folderAccessManagerInstance!.getAuthorizedFolders(conversationId),
    checkAccess: (conversationId: string, folderPath: string, operation: FolderPermission) => folderAccessManagerInstance!.checkAccess(conversationId, folderPath, operation),
  });

  commands.defineCommand(
    'kernel-core.toolBroker.enable',
    { name: 'kernel-core.toolBroker.enable', description: 'Enable tool broker', schema: z.object({}) },
    async () => {
      flags.setFlag('kernel-core.toolBroker', true);
      contextKeys.defineContextKey('kernel-core.toolBroker.enabled', () => true);
      logger.info('Tool broker enabled');
    }
  );

  commands.defineCommand(
    'kernel-core.toolBroker.disable',
    { name: 'kernel-core.toolBroker.disable', description: 'Disable tool broker', schema: z.object({}) },
    async () => {
      flags.setFlag('kernel-core.toolBroker', false);
      contextKeys.defineContextKey('kernel-core.toolBroker.enabled', () => false);
      logger.info('Tool broker disabled');
    }
  );

  commands.defineCommand(
    'kernel-core.mcpGateway.start',
    { name: 'kernel-core.mcpGateway.start', description: 'Start MCP gateway', schema: z.object({}) },
    async () => {
      await mcpGatewayInstance!.start();
      flags.setFlag('kernel-core.mcpGateway', true);
      contextKeys.defineContextKey('kernel-core.mcpGateway.running', () => true);
      logger.info('MCP gateway started');
    }
  );

  commands.defineCommand(
    'kernel-core.mcpGateway.stop',
    { name: 'kernel-core.mcpGateway.stop', description: 'Stop MCP gateway', schema: z.object({}) },
    async () => {
      await mcpGatewayInstance!.stop();
      flags.setFlag('kernel-core.mcpGateway', false);
      contextKeys.defineContextKey('kernel-core.mcpGateway.running', () => false);
      logger.info('MCP gateway stopped');
    }
  );

  commands.defineCommand(
    'kernel-core.accessPolicy.validate',
    {
      name: 'kernel-core.accessPolicy.validate',
      description: 'Validate path access',
      schema: z.object({
        path: z.string(),
        operation: z.enum(['read', 'write', 'delete', 'execute']),
      }),
    },
    async (args) => {
      const { path, operation } = args as { path: string; operation: 'read' | 'write' | 'delete' | 'execute' };
      return accessPolicyInstance!.validatePath(path, operation);
    }
  );

  contextKeys.defineContextKey('kernel-core.toolBroker.enabled', () => flags.getFlag('kernel-core.toolBroker'));
  contextKeys.defineContextKey('kernel-core.mcpGateway.running', () => flags.getFlag('kernel-core.mcpGateway'));
  contextKeys.defineContextKey('kernel-core.modelProvider.active', () => (modelProviderInstance?.provider ?? 'none') as unknown as boolean);
  contextKeys.defineContextKey('kernel-core.modelProvider.model', () => (modelProviderInstance?.model ?? 'none') as unknown as boolean);

  commands.defineCommand(
    'kernel-core.modelProvider.setProvider',
    {
      name: 'kernel-core.modelProvider.setProvider',
      description: 'Set active model provider',
      schema: z.object({
        provider: z.enum(['ollama', 'openai', 'anthropic', 'lmstudio']),
      }),
    },
    async (args) => {
      const { provider } = args as { provider: string };
      modelProviderInstance = { provider, model: '' };
      logger.info(`Model provider set to ${provider}`);
    }
  );

  commands.defineCommand(
    'kernel-core.modelProvider.setModel',
    {
      name: 'kernel-core.modelProvider.setModel',
      description: 'Set active model',
      schema: z.object({
        model: z.string(),
      }),
    },
    async (args) => {
      const { model } = args as { model: string };
      if (!modelProviderInstance) {
        modelProviderInstance = { provider: 'ollama', model };
      } else {
        modelProviderInstance.model = model;
      }
      logger.info(`Model set to ${model}`);
    }
  );

  commands.defineCommand(
    'kernel-core.modelProvider.listProviders',
    { name: 'kernel-core.modelProvider.listProviders', description: 'List available model providers', schema: z.object({}) },
    async () => {
      const providers = sdk.extensions.getImplementations('acp/modelProvider');
      return Array.from(providers.entries()).map(([id, impl]) => {
        const provider = impl as { name?: string; models?: unknown };
        return { id, name: provider.name, models: provider.models };
      });
    }
  );

  commands.defineCommand(
    'kernel-core.modelProvider.listModels',
    { name: 'kernel-core.modelProvider.listModels', description: 'List models for active provider', schema: z.object({}) },
    async () => {
      const providerId = modelProviderInstance?.provider;
      if (!providerId) return [];
      const providers = sdk.extensions.getImplementations('acp/modelProvider');
      const provider = providers.get(providerId) as { models?: unknown[] } | undefined;
      return provider?.models || [];
    }
  );

  commands.defineCommand(
    'kernel-core.modelProviderRegistry.listProviders',
    {
      name: 'kernel-core.modelProviderRegistry.listProviders',
      description: 'List all registered model providers',
      schema: z.object({}),
    },
    async () => {
      return modelProviderRegistry.getAll().map((p: { id: string; name: string; models: unknown }) => ({
        id: p.id,
        name: p.name,
        models: p.models,
      }));
    }
  );

  commands.defineCommand(
    'kernel-core.modelProviderRegistry.listModels',
    {
      name: 'kernel-core.modelProviderRegistry.listModels',
      description: 'List models for a provider',
      schema: z.object({
        providerId: z.string(),
      }),
    },
    async (args) => {
      const { providerId } = args as { providerId: string };
      return modelProviderRegistry.listModels(providerId);
    }
  );

  commands.defineCommand(
    'kernel-core.modelProviderRegistry.testConnection',
    {
      name: 'kernel-core.modelProviderRegistry.testConnection',
      description: 'Test connection to a model provider',
      schema: z.object({
        providerId: z.string(),
      }),
    },
    async (args) => {
      const { providerId } = args as { providerId: string };
      return modelProviderRegistry.testConnection(providerId);
    }
  );

  commands.defineCommand(
    'kernel-core.modelProviderRegistry.setProvider',
    {
      name: 'kernel-core.modelProviderRegistry.setProvider',
      description: 'Set active model provider',
      schema: z.object({
        providerId: z.string(),
      }),
    },
    async (args) => {
      const { providerId } = args as { providerId: string };
      modelProviderRegistry.setActiveProvider(providerId);
      logger.info(`Model provider set to ${providerId}`);
    }
  );

  commands.defineCommand(
    'kernel-core.modelProviderRegistry.setModel',
    {
      name: 'kernel-core.modelProviderRegistry.setModel',
      description: 'Set active model',
      schema: z.object({
        providerId: z.string(),
        modelId: z.string(),
      }),
    },
    async (args) => {
      const { providerId, modelId } = args as { providerId: string; modelId: string };
      modelProviderRegistry.setActiveModel(providerId, modelId);
      logger.info(`Model set to ${modelId} for provider ${providerId}`);
    }
  );

  commands.defineCommand(
    'kernel-core.modelProviderRegistry.getActive',
    {
      name: 'kernel-core.modelProviderRegistry.getActive',
      description: 'Get active provider and model',
      schema: z.object({}),
    },
    async () => {
      const provider = modelProviderRegistry.getActiveProvider();
      const model = modelProviderRegistry.getActiveModel();
      return {
        provider: provider ? { id: provider.id, name: provider.name } : null,
        model: model ? { providerId: model.providerId, modelId: model.modelId } : null,
      };
    }
  );
}