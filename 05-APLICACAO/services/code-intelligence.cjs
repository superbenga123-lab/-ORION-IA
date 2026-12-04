'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { JsonStore } = require('./json-store.cjs');

const MAX_FILE_BYTES = 512 * 1024;
const MAX_FILES = 5000;

const IGNORED_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'target', 'out', '.next', '.nuxt',
  '__pycache__', '.venv', 'venv', '.cache', '.idea', '.vscode', 'coverage',
  '15-INSTALADOR', '14-BACKUP', '13-LOGS', '12-FERRAMENTAS', '.json-store'
]);

const BINARY_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico', '.webp', '.mp4', '.mov',
  '.avi', '.mkv', '.mp3', '.wav', '.ogg', '.pdf', '.zip', '.7z', '.tar',
  '.gz', '.exe', '.dll', '.so', '.dylib', '.bin', '.node', '.wasm', '.o',
  '.a', '.lib', '.pyc', '.class', '.jar'
]);

const SECRET_NAME = /(^|\.)(env|secret|secrets|credentials|token|key|pem|keychain)(\.|$)/i;
const SECRET_EXT = new Set(['.pem', '.key', '.crt', '.p12', '.pfx', '.env']);

const LANGUAGE_BY_EXT = {
  '.js': 'javascript', '.cjs': 'javascript', '.mjs': 'javascript',
  '.ts': 'typescript', '.tsx': 'typescript', '.jsx': 'javascript',
  '.py': 'python', '.pyi': 'python',
  '.c': 'c', '.h': 'c',
  '.cpp': 'cpp', '.cc': 'cpp', '.cxx': 'cpp', '.hpp': 'cpp', '.hh': 'cpp',
  '.rs': 'rust',
  '.go': 'go', '.java': 'java', '.kt': 'kotlin', '.swift': 'swift',
  '.json': 'json', '.yaml': 'yaml', '.yml': 'yaml', '.toml': 'toml',
  '.md': 'markdown', '.html': 'html', '.css': 'css', '.scss': 'scss'
};

function isSecretPath(filePath) {
  const base = path.basename(filePath);
  if (SECRET_EXT.has(path.extname(base).toLowerCase())) return true;
  if (SECRET_NAME.test(base)) return true;
  if (base.startsWith('.env')) return true;
  return false;
}

function containsSecretMaterial(content) {
  if (typeof content !== 'string') return true;
  if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(content)) return true;
  return /(?:["']?(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|private[_-]?key)["']?)\s*[:=]\s*["']([A-Za-z0-9_./+=-]{12,})["']/i.test(content);
}

function languageFromPath(filePath) {
  return LANGUAGE_BY_EXT[path.extname(filePath).toLowerCase()] || 'unknown';
}

function canonicalize(projectPath) {
  if (typeof projectPath !== 'string' || !path.isAbsolute(projectPath)) {
    throw new Error('Caminho de projeto invalido.');
  }
  const resolved = path.resolve(projectPath);
  // resolve symlinks/junctions defensively
  try {
    const real = fs.realpathSync.native(resolved);
    const comparable = value => process.platform === 'win32' ? value.toLowerCase() : value;
    if (comparable(path.resolve(real)) !== comparable(resolved)) {
      throw new Error('Raiz de projeto por link simbolico nao e permitida.');
    }
    return resolved;
  } catch (e) {
    return resolved;
  }
}

function readGitignore(projectPath) {
  const file = path.join(projectPath, '.gitignore');
  const patterns = [];
  try {
    const content = fs.readFileSync(file, 'utf8');
    for (const raw of content.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      patterns.push(line);
    }
  } catch {}
  return patterns;
}

function matchGitignore(relPath, patterns) {
  const normalized = relPath.replace(/\\/g, '/');
  for (const p of patterns) {
    const neg = p.startsWith('!');
    const pat = neg ? p.slice(1) : p;
    // simple glob: support trailing /, *, **
    let regexStr = pat.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    regexStr = regexStr.replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*').replace(/\?/g, '.');
    if (pat.endsWith('/')) regexStr = regexStr.replace(/\/$/, '/.*');
    const re = new RegExp('(^|/)' + regexStr.replace(/^\//, '') + '($|/)', 'i');
    // simpler: test basename or full
    const fullRe = new RegExp('^' + regexStr.replace(/^\//, '') + '$', 'i');
    if (re.test(normalized) || fullRe.test(normalized)) {
      return !neg;
    }
  }
  return false;
}

function walkFiles(projectPath, gitignorePatterns) {
  const result = [];
  const stack = [projectPath];
  while (stack.length && result.length < MAX_FILES) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(projectPath, full);
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        if (matchGitignore(rel + '/', gitignorePatterns)) continue;
        // symlink/junction guard
        try {
          const st = fs.lstatSync(full);
          if (st.isSymbolicLink()) continue;
        } catch { continue; }
        stack.push(full);
      } else if (entry.isFile()) {
        if (matchGitignore(rel, gitignorePatterns)) continue;
        if (isSecretPath(full)) continue;
        const ext = path.extname(entry.name).toLowerCase();
        if (BINARY_EXT.has(ext)) continue;
        try {
          const st = fs.statSync(full);
          if (st.size > MAX_FILE_BYTES) continue;
          if (st.size === 0) continue;
        } catch { continue; }
        result.push(rel);
        if (result.length >= MAX_FILES) break;
      }
    }
  }
  return result;
}

function parseSymbols(content, language) {
  const symbols = [];
  const lines = content.split(/\r?\n/);
  const add = (name, type, line) => {
    if (name && /^[A-Za-z_$][\w$]*$/.test(name)) symbols.push({ name, type, line });
  };

  if (language === 'javascript' || language === 'typescript') {
    lines.forEach((line, idx) => {
      let m;
      m = line.match(/\b(class)\s+([A-Za-z_$][\w$]*)/); if (m) add(m[2], 'class', idx + 1);
      m = line.match(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/); if (m) add(m[1], 'function', idx + 1);
      m = line.match(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(?[^=]*\)?\s*=>/); if (m) add(m[1], 'function', idx + 1);
      m = line.match(/^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/); if (m && !/^(if|for|while|switch|catch|function)$/.test(m[1])) add(m[1], 'method', idx + 1);
      m = line.match(/\bexport\s+(?:default\s+)?(?:class|function|const|let|var)\s+([A-Za-z_$][\w$]*)/); if (m) add(m[1], 'export', idx + 1);
    });
  } else if (language === 'python') {
    lines.forEach((line, idx) => {
      let m;
      m = line.match(/^\s*class\s+([A-Za-z_][\w]*)/); if (m) add(m[1], 'class', idx + 1);
      m = line.match(/^\s*(?:async\s+)?def\s+([A-Za-z_][\w]*)\s*\(/); if (m) add(m[1], 'function', idx + 1);
    });
  } else if (language === 'c' || language === 'cpp') {
    lines.forEach((line, idx) => {
      let m;
      m = line.match(/\bclass\s+([A-Za-z_][\w]*)/); if (m) add(m[1], 'class', idx + 1);
      m = line.match(/\bstruct\s+([A-Za-z_][\w]*)/); if (m) add(m[1], 'struct', idx + 1);
      // function heuristic: type name(...) { not control
      m = line.match(/^\s*(?:[A-Za-z_][\w\s\*&:<>,]*?\s+)?([A-Za-z_][\w]*)\s*\([^;]*\)\s*\{?\s*$/);
      if (m && !/^(if|for|while|switch|catch|return)$/.test(m[1])) add(m[1], 'function', idx + 1);
    });
  } else if (language === 'rust') {
    lines.forEach((line, idx) => {
      let m;
      m = line.match(/\bstruct\s+([A-Za-z_][\w]*)/); if (m) add(m[1], 'struct', idx + 1);
      m = line.match(/\benum\s+([A-Za-z_][\w]*)/); if (m) add(m[1], 'enum', idx + 1);
      m = line.match(/\btrait\s+([A-Za-z_][\w]*)/); if (m) add(m[1], 'trait', idx + 1);
      m = line.match(/\bfn\s+([A-Za-z_][\w]*)\s*\(/); if (m) add(m[1], 'function', idx + 1);
      m = line.match(/\bimpl\s+([A-Za-z_][\w]*)/); if (m) add(m[1], 'impl', idx + 1);
    });
  } else if (language === 'go') {
    lines.forEach((line, idx) => {
      let m;
      m = line.match(/\bfunc\s+(?:\([^)]*\)\s*)?([A-Za-z_][\w]*)\s*\(/); if (m) add(m[1], 'function', idx + 1);
      m = line.match(/\btype\s+([A-Za-z_][\w]*)\s+/); if (m) add(m[1], 'type', idx + 1);
    });
  } else if (language === 'java' || language === 'kotlin') {
    lines.forEach((line, idx) => {
      let m;
      m = line.match(/\bclass\s+([A-Za-z_][\w]*)/); if (m) add(m[1], 'class', idx + 1);
      m = line.match(/\binterface\s+([A-Za-z_][\w]*)/); if (m) add(m[1], 'interface', idx + 1);
      m = line.match(/\b(?:public|private|protected|static|\s)+[\w<>\[\]]+\s+([A-Za-z_][\w]*)\s*\([^;]*\)\s*\{?/);
      if (m && !/^(if|for|while|switch|catch)$/.test(m[1])) add(m[1], 'method', idx + 1);
    });
  }
  return symbols;
}

function parseImports(content, language, filePath) {
  const imports = [];
  const lines = content.split(/\r?\n/);
  if (language === 'javascript' || language === 'typescript') {
    for (const line of lines) {
      let m = line.match(/require\(\s*['"]([^'"]+)['"]\s*\)/); if (m) imports.push(m[1]);
      m = line.match(/from\s+['"]([^'"]+)['"]/); if (m) imports.push(m[1]);
      m = line.match(/import\s+['"]([^'"]+)['"]/); if (m) imports.push(m[1]);
    }
  } else if (language === 'python') {
    for (const line of lines) {
      let m = line.match(/^\s*import\s+([A-Za-z_][\w.]*)/); if (m) imports.push(m[1]);
      m = line.match(/^\s*from\s+([A-Za-z_][\w.]*)\s+import/); if (m) imports.push(m[1]);
    }
  } else if (language === 'c' || language === 'cpp') {
    for (const line of lines) {
      const m = line.match(/#include\s*[<"]([^>"]+)[>"]/); if (m) imports.push(m[1]);
    }
  } else if (language === 'rust') {
    for (const line of lines) {
      const m = line.match(/\buse\s+([A-Za-z_][\w:]*)/); if (m) imports.push(m[1]);
      const m2 = line.match(/\bmod\s+([A-Za-z_][\w]*)/); if (m2) imports.push(m2[1]);
    }
  } else if (language === 'go') {
    for (const line of lines) {
      const m = line.match(/"([^"]+)"/); if (m && line.includes('import')) imports.push(m[1]);
    }
  }
  return [...new Set(imports)];
}

function parseExports(content, language) {
  const exports = [];
  if (language === 'javascript' || language === 'typescript') {
    const m = content.match(/module\.exports\s*=\s*\{([^}]*)\}/);
    if (m) {
      for (const name of m[1].split(',')) {
        const n = name.trim().split(':')[0].trim();
        if (n) exports.push(n);
      }
    }
    for (const mm of content.matchAll(/export\s+(?:default\s+)?(?:class|function|const|let|var)\s+([A-Za-z_$][\w$]*)/g)) {
      exports.push(mm[1]);
    }
  } else if (language === 'python') {
    // __all__
    const m = content.match(/__all__\s*=\s*\[([^\]]*)\]/);
    if (m) for (const n of m[1].matchAll(/['"]([^'"]+)['"]/g)) exports.push(n[1]);
  } else if (language === 'rust') {
    for (const mm of content.matchAll(/pub\s+(?:fn|struct|enum|trait|mod)\s+([A-Za-z_][\w]*)/g)) exports.push(mm[1]);
  }
  return [...new Set(exports)];
}

function detectFrameworks(projectPath, files) {
  const frameworks = [];
  const has = (name) => files.includes(name);
  if (has('package.json')) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(projectPath, 'package.json'), 'utf8'));
      const deps = Object.assign({}, pkg.dependencies, pkg.devDependencies);
      const names = Object.keys(deps);
      const mapping = {
        'react': 'React', 'vue': 'Vue', 'angular': 'Angular', 'next': 'Next.js',
        'express': 'Express', 'fastify': 'Fastify', 'electron': 'Electron',
        'vite': 'Vite', 'webpack': 'Webpack', 'jest': 'Jest', 'mocha': 'Mocha'
      };
      for (const [k, v] of Object.entries(mapping)) {
        if (names.includes(k)) frameworks.push(v);
      }
    } catch {}
  }
  if (has('requirements.txt') || has('pyproject.toml')) frameworks.push('Python');
  if (has('Cargo.toml')) frameworks.push('Rust/Cargo');
  if (has('CMakeLists.txt')) frameworks.push('CMake');
  if (has('go.mod')) frameworks.push('Go');
  return [...new Set(frameworks)];
}

function detectBuildSystems(files) {
  const systems = [];
  const map = {
    'package.json': 'npm', 'Cargo.toml': 'cargo', 'CMakeLists.txt': 'cmake',
    'Makefile': 'make', 'pyproject.toml': 'python-build', 'go.mod': 'go',
    'pom.xml': 'maven', 'build.gradle': 'gradle'
  };
  for (const [f, s] of Object.entries(map)) if (files.includes(f)) systems.push(s);
  if (files.some(f => f.endsWith('.csproj'))) systems.push('dotnet');
  return [...new Set(systems)];
}

function detectTestSystems(files) {
  const systems = [];
  if (files.some(f => /test/i.test(f))) systems.push('test-files');
  if (files.includes('package.json')) systems.push('npm-test');
  if (files.includes('Cargo.toml')) systems.push('cargo-test');
  if (files.includes('pytest.ini') || files.includes('conftest.py')) systems.push('pytest');
  return [...new Set(systems)];
}

function detectEntryPoints(files) {
  const entries = [];
  const candidates = ['main.js', 'index.js', 'app.js', 'server.js', 'main.py', 'app.py',
    'main.rs', 'lib.rs', 'main.go', 'main.c', 'main.cpp', 'index.html', 'package.json'];
  for (const c of candidates) if (files.includes(c)) entries.push(c);
  // package main
  if (files.includes('package.json')) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
    } catch {}
  }
  return entries;
}

class CodeIntelligence {
  constructor(options = {}) {
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.indexes = new Map();
    this.storeRoot = typeof options.storeRoot === 'string' && path.isAbsolute(options.storeRoot)
      ? path.resolve(options.storeRoot) : null;
    this.store = options.store || (this.storeRoot ? new JsonStore({ root: this.storeRoot, logger: this.logger }) : null);
  }

  _indexFile(root) {
    if (!this.store || !this.storeRoot) return null;
    const key = crypto.createHash('sha256').update(process.platform === 'win32' ? root.toLowerCase() : root).digest('hex');
    return path.join(this.storeRoot, 'code-indexes', key + '.json');
  }

  _loadPrevious(root) {
    if (this.indexes.has(root)) return this.indexes.get(root);
    const file = this._indexFile(root);
    if (file) {
      const cached = this.store.read(file, null, { maxBytes: 16 * 1024 * 1024 });
      if (cached && cached.schemaVersion === 1 && cached.projectPath === root &&
          Array.isArray(cached.files) && Array.isArray(cached.symbols)) return cached;
    }
    return null;
  }

  indexProject(projectPath, options = {}) {
    const root = canonicalize(projectPath);
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
      throw new Error('Projeto inexistente: ' + root);
    }
    const gitignore = readGitignore(root);
    const relFiles = walkFiles(root, gitignore);
    const absFiles = relFiles.map(f => path.join(root, f));

    const previous = this._loadPrevious(root);
    const previousFiles = new Map((previous?.files || []).map(file => [file.path, file]));
    const previousSymbols = new Map();
    for (const symbol of previous?.symbols || []) {
      if (!previousSymbols.has(symbol.file)) previousSymbols.set(symbol.file, []);
      previousSymbols.get(symbol.file).push(symbol);
    }
    const previousImports = new Map((previous?.imports || []).map(item => [item.file, item.imports]));
    const previousExports = new Map((previous?.exports || []).map(item => [item.file, item.exports]));
    const fileRecords = [];
    const allSymbols = [];
    const allImports = [];
    const allExports = [];
    const languageSet = new Set();

    for (const rel of relFiles) {
      const full = path.join(root, rel);
      const language = languageFromPath(full);
      if (language !== 'unknown') languageSet.add(language);
      let stat;
      try { stat = fs.lstatSync(full); } catch { continue; }
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_FILE_BYTES) continue;
      const prior = previousFiles.get(rel);
      const reusable = prior && prior.size === stat.size && prior.mtimeMs === stat.mtimeMs &&
        previousSymbols.has(rel) && previousImports.has(rel) && previousExports.has(rel);
      let content = '';
      let symbols;
      let imports;
      let exports;
      let hash = prior?.hash || null;
      if (reusable) {
        symbols = previousSymbols.get(rel).map(item => ({ ...item }));
        imports = [...previousImports.get(rel)];
        exports = [...previousExports.get(rel)];
      } else {
        try { content = fs.readFileSync(full, 'utf8'); } catch { continue; }
        if (Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES || /\0/.test(content) || containsSecretMaterial(content)) continue;
        hash = crypto.createHash('sha256').update(content).digest('hex');
        symbols = parseSymbols(content, language).map(s => Object.assign({}, s, { file: rel }));
        imports = parseImports(content, language, rel);
        exports = parseExports(content, language);
      }
      allSymbols.push(...symbols);
      allImports.push({ file: rel, imports });
      allExports.push({ file: rel, exports });
      fileRecords.push({ path: rel, language, size: stat.size, mtimeMs: stat.mtimeMs, hash, symbols: symbols.length });
    }

    // module graph: resolve relative imports
    const fileSet = new Set(relFiles);
    const importGraph = {}; // file -> [files]
    for (const entry of allImports) {
      const deps = [];
      for (const imp of entry.imports) {
        if (imp.startsWith('.')) {
          const base = path.dirname(entry.file);
          let resolved = path.join(base, imp).replace(/\\/g, '/');
          // try extensions
          const candidates = [resolved, resolved + '.js', resolved + '.ts', resolved + '.py', resolved + '/index.js'];
          for (const c of candidates) {
            const norm = c.replace(/^\.\//, '');
            if (fileSet.has(norm)) { deps.push(norm); break; }
          }
        }
      }
      importGraph[entry.file] = [...new Set(deps)];
    }

    // circular deps detection
    const circular = [];
    const visited = new Set();
    const stack = new Set();
    const dfs = (node, pathArr) => {
      if (stack.has(node)) {
        const idx = pathArr.indexOf(node);
        if (idx >= 0) circular.push(pathArr.slice(idx).concat(node));
        return;
      }
      if (visited.has(node)) return;
      visited.add(node);
      stack.add(node);
      for (const dep of (importGraph[node] || [])) dfs(dep, pathArr.concat(node));
      stack.delete(node);
    };
    for (const f of relFiles) dfs(f, []);

    // duplicates: symbols with same name in multiple files
    const nameCount = new Map();
    for (const s of allSymbols) {
      if (!nameCount.has(s.name)) nameCount.set(s.name, []);
      nameCount.get(s.name).push(s.file);
    }
    const duplicates = [];
    for (const [name, files] of nameCount) {
      const uniq = [...new Set(files)];
      if (uniq.length > 1) duplicates.push({ symbol: name, files: uniq });
    }

    // references: count symbol occurrences across files (lexical, labeled as such)
    const references = {};
    for (const s of allSymbols) {
      if (!references[s.name]) references[s.name] = new Set();
      references[s.name].add(s.file);
    }
    const referencesObj = {};
    for (const k of Object.keys(references)) referencesObj[k] = [...references[k]];

    const configs = relFiles.filter(f => /(^|\/)(package\.json|tsconfig\.json|pyproject\.toml|Cargo\.toml|CMakeLists\.txt|requirements\.txt|go\.mod|pom\.xml)$/i.test(f));

    const index = {
      schemaVersion: 1,
      projectPath: root,
      generatedAt: new Date().toISOString(),
      fileCount: relFiles.length,
      languages: [...languageSet],
      frameworks: detectFrameworks(root, relFiles),
      configFiles: configs,
      entryPoints: detectEntryPoints(relFiles),
      buildSystems: detectBuildSystems(relFiles),
      testSystems: detectTestSystems(relFiles),
      files: fileRecords,
      symbols: allSymbols,
      imports: allImports,
      exports: allExports,
      importGraph,
      circularDependencies: circular.slice(0, 50),
      duplicates: duplicates.slice(0, 100),
      references: referencesObj,
      updatedFiles: fileRecords.filter(item => !previousFiles.has(item.path) || previousFiles.get(item.path).hash !== item.hash).map(item => item.path),
      removedFiles: [...previousFiles.keys()].filter(file => !fileSet.has(file))
    };

    this.indexes.set(root, index);
    const indexFile = this._indexFile(root);
    if (indexFile) this.store.write(indexFile, index, { maxBytes: 16 * 1024 * 1024 });
    return index;
  }

  getIndex(projectPath) {
    const root = canonicalize(projectPath);
    return this.indexProject(root);
  }

  searchSymbols(projectPath, query) {
    const idx = this.getIndex(projectPath);
    const q = String(query || '').toLowerCase();
    return idx.symbols.filter(s => s.name.toLowerCase().includes(q));
  }

  findDefinition(projectPath, symbol) {
    const idx = this.getIndex(projectPath);
    return idx.symbols.find(s => s.name === symbol) || null;
  }

  findReferences(projectPath, symbol) {
    const idx = this.getIndex(projectPath);
    if (typeof symbol !== 'string' || !/^[A-Za-z_$][\w$]*$/.test(symbol)) return [];
    const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matcher = new RegExp('\\b' + escaped + '\\b');
    const results = [];
    for (const file of idx.files) {
      const full = path.join(idx.projectPath, file.path);
      try {
        const stat = fs.lstatSync(full);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_FILE_BYTES) continue;
        const content = fs.readFileSync(full, 'utf8');
        if (containsSecretMaterial(content)) continue;
        const lines = content.split(/\r?\n/);
        lines.forEach((line, index) => {
          if (matcher.test(line)) results.push({ file: file.path, line: index + 1, text: line.trim().slice(0, 500) });
        });
      } catch {}
    }
    return results;
  }

  getDependencies(projectPath, file) {
    const idx = this.getIndex(projectPath);
    return idx.importGraph[file] || [];
  }

  analyzeImpact(projectPath, file) {
    const idx = this.getIndex(projectPath);
    const dependents = [];
    for (const [f, deps] of Object.entries(idx.importGraph)) {
      if (deps.includes(file)) dependents.push(f);
    }
    return { file, dependents };
  }

  getStructure(projectPath) {
    const idx = this.getIndex(projectPath);
    return {
      projectPath: idx.projectPath,
      languages: idx.languages,
      frameworks: idx.frameworks,
      fileCount: idx.fileCount,
      symbolCount: idx.symbols.length,
      configFiles: idx.configFiles,
      entryPoints: idx.entryPoints,
      buildSystems: idx.buildSystems,
      testSystems: idx.testSystems,
      circularDependencies: idx.circularDependencies.length,
      duplicates: idx.duplicates.length
    };
  }

  invalidate(projectPath) {
    const root = canonicalize(projectPath);
    this.indexes.delete(root);
  }
}

module.exports = {
  CodeIntelligence,
  languageFromPath,
  isSecretPath,
  canonicalize
};
