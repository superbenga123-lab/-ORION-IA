#!/usr/bin/env node
/**
 * React Compiler Checker
 * Ensures no manual memoization (useMemo, useCallback, "use no memo")
 * and no unsupported patterns that React Compiler cannot lower.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { resolve, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = resolve(fileURLToPath(import.meta.url), '..');
const ROOT = resolve(__dirname, '..');

const SOURCE_DIRS = [
  resolve(ROOT, 'apps'),
  resolve(ROOT, 'packages'),
  resolve(ROOT, 'plugins'),
];

const EXTENSIONS = ['.ts', '.tsx', '.jsx', '.js'];

const FORBIDDEN_PATTERNS = [
  // Manual memoization
  /\buseMemo\s*\(/g,
  /\buseCallback\s*\(/g,
  // "use no memo" directive
  /["']use no memo["']/g,
  // ForwardRef with inline component (cannot be compiled)
  /forwardRef\s*\(\s*\(\s*[^,)]+\s*,\s*[^)]+\)\s*=>\s*{/g,
  // React.memo with inline component
  /React\.memo\s*\(\s*\(\s*[^,)]+\s*\)\s*=>\s*{/g,
];

const ALLOWED_FILES = new Set([
  'packages/ui/src/components/field.tsx',
  'packages/ui/src/components/sidebar.tsx',
  'plugins/chat/src/web/selection/kilo-model-selector.tsx',
  'plugins/environments/src/web/providers/conda/EnvironmentDetail.tsx',
  'plugins/git/src/web/branches/BranchPickerPopover.tsx',
  'plugins/work-sessions/src/web/list/SessionList.tsx',
]);

function findSourceFiles(dir) {
  const files = [];
  function walk(d) {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = resolve(d, entry.name);
      if (entry.isDirectory()) {
        if (!['node_modules', '.git', 'dist', 'build', 'out', 'release', '.vite', '.vitest', 'coverage', 'test', '__tests__', 'e2e'].includes(entry.name)) {
          walk(full);
        }
      } else if (EXTENSIONS.includes(extname(entry.name))) {
        files.push(full);
      }
    }
  }
  walk(dir);
  return files;
}

function checkFile(file) {
  const relFile = relative(ROOT, file);
  if (ALLOWED_FILES.has(relFile)) return [];

  const content = readFileSync(file, 'utf8');
  const lines = content.split('\n');
  const errors = [];

  for (const pattern of FORBIDDEN_PATTERNS) {
    let match;
    pattern.lastIndex = 0;
    while ((match = pattern.exec(content)) !== null) {
      const lineNumber = content.substring(0, match.index).split('\n').length;
      const line = lines[lineNumber - 1]?.trim() || '';
      errors.push({ file: relFile, line: lineNumber, pattern: pattern.source, code: line });
    }
  }

  return errors;
}

function main() {
  console.log('Checking React Compiler compliance...');
  let totalErrors = 0;

  for (const dir of SOURCE_DIRS) {
    const files = findSourceFiles(dir);
    for (const file of files) {
      const errors = checkFile(file);
      for (const error of errors) {
        console.error(`❌ ${error.file}:${error.line} - Forbidden pattern: ${error.pattern}`);
        console.error(`   ${error.code}`);
        totalErrors++;
      }
    }
  }

  if (totalErrors > 0) {
    console.error(`\n❌ Found ${totalErrors} React Compiler violation(s)`);
    process.exit(1);
  } else {
    console.log('✅ All files comply with React Compiler requirements');
    process.exit(0);
  }
}

main();