#!/usr/bin/env node
/**
 * Test Changed Files
 * Runs only tests that could be affected by changes since origin/main
 */

import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = resolve(fileURLToPath(import.meta.url), '..');
const ROOT = resolve(__dirname, '..');

function main() {
  console.log('Finding changed files since origin/main...');
  try {
    const changedFiles = execSync('git diff --name-only origin/main...HEAD', { cwd: ROOT, encoding: 'utf8' })
      .trim()
      .split('\n')
      .filter(f => f.length > 0);

    if (changedFiles.length === 0) {
      console.log('No changed files detected. Running all tests...');
      execSync('pnpm test', { cwd: ROOT, stdio: 'inherit' });
      return;
    }

    console.log(`Changed files (${changedFiles.length}):`);
    for (const file of changedFiles) {
      console.log(`  ${file}`);
    }

    // Find affected packages
    const affectedPackages = new Set();
    for (const file of changedFiles) {
      // Check if it's in a package/plugin/app
      const parts = file.split('/');
      if (parts[0] === 'packages' || parts[0] === 'plugins' || parts[0] === 'apps') {
        affectedPackages.add(`${parts[0]}/${parts[1]}`);
      }
    }

    if (affectedPackages.size === 0) {
      console.log('No package/plugin/app changes detected. Running all tests...');
      execSync('pnpm test', { cwd: ROOT, stdio: 'inherit' });
      return;
    }

    console.log(`\nAffected packages (${affectedPackages.size}):`);
    for (const pkg of affectedPackages) {
      console.log(`  ${pkg}`);
    }

    // Run tests for affected packages
    const packages = Array.from(affectedPackages).join(' ');
    execSync(`pnpm --filter "${packages}..." test`, { cwd: ROOT, stdio: 'inherit' });
  } catch (error) {
    console.error('Error running test-changed:', error.message);
    process.exit(1);
  }
}

main();