export const bundledPlugins = [
  'kernel-core',
] as const;

export type BundledPluginName = typeof bundledPlugins[number];

export const pluginEntryMap: Record<BundledPluginName, { main: string; web: string }> = {
  'kernel-core': {
    main: '@orion-ia/plugin-kernel-core',
    web: '@orion-ia/plugin-kernel-core/web',
  },
};

export function getPluginEntry(name: BundledPluginName) {
  return pluginEntryMap[name];
}

export function getAllPluginEntries() {
  return bundledPlugins.map(name => ({
    name,
    ...pluginEntryMap[name],
  }));
}