import { useExtensions, useContextKey } from '@orion-ia/kernel/web';

export function useToolBroker() {
  const enabled = useContextKey('kernel-core.toolBroker.enabled');
  const tools = useExtensions<unknown>('acp/tool');
  return { enabled, tools };
}

export function useMCPGateway() {
  const running = useContextKey('kernel-core.mcpGateway.running');
  const gateway = useExtensions<unknown>('acp/mcpGateway')[0];
  return { running, gateway };
}

export function useAccessPolicy() {
  return useExtensions<unknown>('acp/accessPolicy')[0];
}

export function useFolderAccessManager() {
  return useExtensions<unknown>('acp/folderAccessManager')[0];
}

export function useToolBrokerEnabled(): boolean {
  return useContextKey('kernel-core.toolBroker.enabled');
}

export function useMCPGatewayRunning(): boolean {
  return useContextKey('kernel-core.mcpGateway.running');
}