#!/usr/bin/env node
/**
 * Plugin Dependency Graph Generator
 * Outputs a Mermaid diagram of plugin dependencies
 */

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = resolve(fileURLToPath(import.meta.url), '..');
const ROOT = resolve(__dirname, '..');
const PLUGINS_DIR = resolve(ROOT, 'plugins');

function getPluginDirs() {
  try {
    return readdirSync(PLUGINS_DIR, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => d.name);
  } catch {
    return [];
  }
}

function readPluginManifest(pluginName) {
  const manifestPath = resolve(PLUGINS_DIR, pluginName, 'plugin.json');
  if (!existsSync(manifestPath)) return null;
  try {
    return JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch {
    return null;
  }
}

function main() {
  const plugins = getPluginDirs();
  const pluginData = {};

  for (const plugin of plugins) {
    const manifest = readPluginManifest(plugin);
    if (manifest) {
      pluginData[plugin] = {
        uses: manifest.usesExtensionPoints || [],
        provides: (manifest.extensionPoints || []).map(ep => ep.name),
        domainObjects: (manifest.domainObjects || []).map(d => d.name),
      };
    }
  }

  let mermaid = 'graph TD\n';
  mermaid += '  classDef core fill:#1e3a5f,color:#fff\n';
  mermaid += '  classDef shell fill:#2d5a8a,color:#fff\n';
  mermaid += '  classDef session fill:#3d7ab8,color:#fff\n';
  mermaid += '  classDef feature fill:#5a9ce6,color:#fff\n';
  mermaid += '  classDef external fill:#666,color:#fff\n\n';

  // Categorize plugins
  const corePlugins = ['core', 'kernel'];
  const shellPlugins = ['shell', 'chat', 'files', 'git', 'terminal', 'notebook', 'browser', 'developer', 'domain-map', 'workspace-board'];
  const sessionPlugins = ['work-sessions', 'work-sessions/vcs'];
  const featurePlugins = ['anaconda', 'local-inference', 'environments', 'marketplace', 'agent-registry'];

  for (const [plugin] of Object.entries(pluginData)) {
    let className = 'external';
    if (corePlugins.includes(plugin)) className = 'core';
    else if (shellPlugins.includes(plugin)) className = 'shell';
    else if (sessionPlugins.includes(plugin)) className = 'session';
    else if (featurePlugins.includes(plugin)) className = 'feature';

    mermaid += `  ${plugin.replace(/\./g, '_')}["${plugin}"]::: ${className}\n`;
  }

  mermaid += '\n';

  // Draw dependencies
  for (const [plugin] of Object.entries(pluginData)) {
    const from = plugin.replace(/\./g, '_');
    for (const used of pluginData[plugin].uses) {
      const to = used.replace(/\./g, '_');
      mermaid += `  ${to} --> ${from}\n`;
    }
  }

  console.log(mermaid);
}

main();