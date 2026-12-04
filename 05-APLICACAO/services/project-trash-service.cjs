'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');

const SCHEMA_VERSION = 1;
const MANIFEST_FILE = 'manifest.json';
const STORAGE_DIR = 'files';
const MAX_CANDIDATES = 5000;
const MAX_SCAN_ENTRIES = 120000;
const MAX_MANIFEST_ENTRIES = 10000;
const MAX_FILE_BYTES = 512 * 1024 * 1024;
const MAX_QUERY_LENGTH = 120;
const DEFAULT_MIN_AGE_MS = 60 * 60 * 1000;

const ESSENTIAL_TOP = new Set([
  '.orion', '.orion-tools',
  '01-INTERFACE', '02-MODELOS', '03-MOTOR-IA', '05-APLICACAO',
  '06-SERVIDOR-LOCAL', '07-CONFIGURACOES', '08-AGENTES', '09-HISTORICO',
  '10-MEMORIA', '11-BANCO-DE-DADOS', '12-FERRAMENTAS', '13-LOGS',
  '15-INSTALADOR', '90-ARQUIVO-TECNICO',
  'write-audit', 'write-recovery', 'BACKUPS_ORION'
]);

const TEMP_DIR_PATTERN = /^(?:tmp|temp|cache|\.cache|thumbs?|thumbnails?|export-tmp|processing|intermediate)$/i;
const TEMP_FILE_PATTERN = /^(?:tmp-|temp-|~|\.tmp|\.temp)|(?:\.(?:tmp|temp|part|partial|crdownload|swp|swo|bak|old|orig|pyc|pyo|ds_store))$/i;
const SENSITIVE_NAME = /^(?:\.env(?:[._-].*)?|id_(?:rsa|ed25519|ecdsa|dsa)(?:[._-].*)?|\.?(?:credentials?|secrets?)(?:[._-].*)?)$/i;
const SENSITIVE_EXTENSION = /\.(?:pem|key|pfx|p12)$/i;
const PROTECTED_EXTENSION = /\.(?:gguf|safetensors|onnx|pt|pth|ckpt|exe|msi|dll|node|asar|db|sqlite|sqlite3)$/i;

const CATEGORIES_BY_EXTENSION = new Map([
  ['png', 'Imagem'], ['jpg', 'Imagem'], ['jpeg', 'Imagem'], ['gif', 'Imagem'],
  ['webp', 'Imagem'], ['bmp', 'Imagem'], ['svg', 'Imagem'],
  ['mp4', 'Vídeo'], ['mov', 'Vídeo'], ['avi', 'Vídeo'], ['webm', 'Vídeo'],
  ['mp3', 'Áudio'], ['wav', 'Áudio'], ['ogg', 'Áudio'], ['flac', 'Áudio'],
  ['pdf', 'Documento'], ['doc', 'Documento'], ['docx', 'Documento'], ['xls', 'Documento'], ['xlsx', 'Documento'],
  ['txt', 'Texto'], ['md', 'Markdown'], ['json', 'JSON temporário'], ['csv', 'Texto'],
  ['tmp', 'Cache'], ['temp', 'Cache'], ['part', 'Processamento'], ['bak', 'Processamento']
]);

class TrashError extends Error {
  constructor(message, code) {
    super(String(message).slice(0, 300));
    this.name = 'TrashError';
    this.code = String(code || 'TRASH_ERROR');
  }
}

function fail(message, code) {
  throw new TrashError(message, code);
}

function safeMessage(error) {
  const raw = String(error && error.message || error || 'falha na operação da lixeira');
  return raw
    .replace(/[A-Za-z]:[\\/][^\s"'<>|]*/g, '[CAMINHO_OCULTO]')
    .replace(/\\\\[^\\\s"'<>|]+[\\/][^\s"'<>|]*/g, '[CAMINHO_OCULTO]')
    .slice(0, 300);
}

function normalizeRelative(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 1000) return null;
  if (value.includes('\u0000')) return null;
  const normalized = value.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/^\.\//, '').replace(/\/$/, '');
  if (!normalized || normalized.startsWith('/') || path.posix.isAbsolute(normalized) || /^[a-z]:/i.test(normalized)) return null;
  const parts = normalized.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) return null;
  return parts.join('/');
}

function isInside(relative, directory) {
  if (!relative || !directory) return false;
  const base = normalizeRelative(directory);
  const child = normalizeRelative(relative);
  if (!base || !child) return false;
  return child === base || child.startsWith(base + '/');
}

function extensionOf(name) {
  const index = String(name || '').lastIndexOf('.');
  return index > 0 ? String(name).slice(index + 1).toLowerCase() : '';
}

function hasSensitiveName(relative) {
  return normalizeRelative(relative).split('/').some((part) => SENSITIVE_NAME.test(part) || SENSITIVE_EXTENSION.test(part));
}

function isTempName(name) {
  return TEMP_FILE_PATTERN.test(String(name || ''));
}

function isEvidenceSnapshot(top) {
  return /^(?:ORION-AUDIT-|ORION-CONSOLIDACAO-|AUDITORIA-|CONFIABILIDADE-|FASE0-|ORION32-)/i.test(top);
}

function isExportSnapshot(top) {
  return /^EXPORT-AUDITORIA-/i.test(top);
}

function isProtectedTrashPath(relative) {
  const normalized = normalizeRelative(relative);
  if (!normalized) return true;
  const parts = normalized.split('/');
  const top = parts[0];
  const name = parts[parts.length - 1];
  if (isInside(normalized, '.orion/trash') || isInside(normalized, '.orion')) return true;
  if (hasSensitiveName(normalized)) return true;
  if (isInside('13-LOGS/TOOL-MANAGER/TEMP', normalized)) return false;
  if (ESSENTIAL_TOP.has(top)) {
    if (isInside(normalized, '13-LOGS/TOOL-MANAGER/TEMP')) return false;
    return true;
  }
  if (isExportSnapshot(normalized)) return false;
  if (isEvidenceSnapshot(normalized)) return false;
  if (isExportSnapshot(top)) {
    return !(/^tmp-asar-/i.test(name) || isTempName(name));
  }
  if (isEvidenceSnapshot(top)) return !isTempName(name);
  if (PROTECTED_EXTENSION.test(name)) return true;
  return false;
}

function categoryFor(name, inTempDirectory) {
  const extension = extensionOf(name);
  if (CATEGORIES_BY_EXTENSION.has(extension)) return CATEGORIES_BY_EXTENSION.get(extension);
  if (inTempDirectory) return 'Processamento';
  return isTempName(name) ? 'Cache' : 'Outros';
}

function classifyTrashCandidate(relative, stat, minAgeMs = DEFAULT_MIN_AGE_MS) {
  const normalized = normalizeRelative(relative);
  if (!normalized || isProtectedTrashPath(normalized)) return null;
  if (!stat || !stat.isFile()) return null;
  const parts = normalized.split('/');
  const name = parts[parts.length - 1];
  const inTempDirectory = parts.slice(0, -1).some((part) => TEMP_DIR_PATTERN.test(part));
  const temporaryName = isTempName(name);
  if (!inTempDirectory && !temporaryName) return null;
  if (inTempDirectory && !temporaryName && Date.now() - stat.mtimeMs < minAgeMs) return null;
  const top = parts[0];
  const reason = isExportSnapshot(top) && /^tmp-asar-/i.test(name)
    ? 'Exportação temporária reconstruível'
    : inTempDirectory ? 'Arquivo em diretório temporário da aplicação' : 'Arquivo com nome temporário';
  return {
    id: crypto.createHash('sha256').update(normalized.toLowerCase()).digest('hex').slice(0, 24),
    name,
    extension: extensionOf(name),
    originalPath: normalized,
    size: Number(stat.size) || 0,
    category: categoryFor(name, inTempDirectory),
    reason,
    modifiedAt: new Date(stat.mtimeMs).toISOString()
  };
}

function emptyManifest() {
  const now = new Date().toISOString();
  return { schemaVersion: SCHEMA_VERSION, createdAt: now, updatedAt: now, lastCleanup: null, entries: [] };
}

function normalizeManifest(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.schemaVersion !== SCHEMA_VERSION ||
      !Array.isArray(raw.entries)) {
    return null;
  }
  const entries = [];
  for (const item of raw.entries) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' ||
        !normalizeRelative(item.originalPath) || !normalizeRelative(item.storedPath)) continue;
    if (entries.length >= MAX_MANIFEST_ENTRIES) break;
    entries.push({
      id: item.id,
      operationId: typeof item.operationId === 'string' ? item.operationId : '',
      name: String(item.name || path.posix.basename(item.originalPath)).slice(0, 240),
      extension: typeof item.extension === 'string' ? item.extension.slice(0, 20) : '',
      originalPath: normalizeRelative(item.originalPath),
      storedPath: normalizeRelative(item.storedPath),
      movedAt: typeof item.movedAt === 'string' ? item.movedAt : '',
      restoredAt: typeof item.restoredAt === 'string' ? item.restoredAt : '',
      size: Number(item.size) || 0,
      category: typeof item.category === 'string' ? item.category.slice(0, 60) : 'Outros',
      reason: typeof item.reason === 'string' ? item.reason.slice(0, 240) : '',
      hash: /^[a-f0-9]{64}$/i.test(item.hash || '') ? item.hash.toLowerCase() : '',
      state: ['stored', 'moving', 'restoring', 'deleting', 'restored', 'deleted', 'failed'].includes(item.state) ? item.state : 'failed',
      restoredPath: normalizeRelative(item.restoredPath) || ''
    });
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    lastCleanup: typeof raw.lastCleanup === 'string' ? raw.lastCleanup : null,
    entries
  };
}

class ProjectTrashService {
  constructor(options = {}) {
    if (!options || typeof options.root !== 'string' || !path.isAbsolute(options.root)) {
      throw new TrashError('Raiz do projeto inválida para a lixeira.', 'INVALID_ROOT');
    }
    this.root = path.resolve(options.root);
    this.trashRoot = options.trashRoot && typeof options.trashRoot === 'string'
      ? path.resolve(options.trashRoot)
      : path.join(this.root, '.orion', 'trash');
    this.manifestFile = path.join(this.trashRoot, MANIFEST_FILE);
    this.storageRoot = path.join(this.trashRoot, STORAGE_DIR);
    this.accessPolicy = options.accessPolicy || null;
    this.now = typeof options.now === 'function' ? options.now : () => new Date();
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.minAgeMs = Number.isFinite(options.minAgeMs) && options.minAgeMs >= 0 ? options.minAgeMs : DEFAULT_MIN_AGE_MS;
    this._pending = new Map();
    this._pendingAt = Date.now();
    this._writeChain = Promise.resolve();
  }

  _isoNow() {
    const value = this.now();
    const date = value instanceof Date ? value : new Date(value);
    return Number.isFinite(date.getTime()) ? date.toISOString() : new Date().toISOString();
  }

  async initialize() {
    await fsp.mkdir(this.storageRoot, { recursive: true });
    await this._readManifest(true);
    await this._recoverManifest();
    return { root: path.relative(this.root, this.trashRoot).replace(/\\/g, '/'), ready: true };
  }

  async _recoverManifest() {
    let manifest = await this._readManifest();
    let changed = false;
    for (const entry of manifest.entries) {
      if (!['moving', 'restoring', 'deleting'].includes(entry.state)) continue;
      const stored = path.resolve(this.trashRoot, ...entry.storedPath.split('/'));
      const storedExists = await fsp.stat(stored).then(() => true, (error) => error.code === 'ENOENT' ? false : false);
      let storedValid = false;
      if (storedExists) {
        try { storedValid = (await this._hashFile(stored)).hash === entry.hash; } catch {}
      }
      if (entry.state === 'moving') {
        const source = this._absolute(entry.originalPath);
        const sourceExists = await fsp.stat(source).then(() => true, (error) => error.code === 'ENOENT' ? false : false);
        if (storedValid && !sourceExists) entry.state = 'stored';
        else {
          if (storedExists) await fsp.rm(stored, { force: true }).catch(() => {});
          entry.state = 'failed';
        }
        changed = true;
      } else if (entry.state === 'restoring') {
        const destination = this._absolute(entry.restoredPath || entry.originalPath);
        let restoredValid = false;
        try { restoredValid = (await this._hashFile(destination)).hash === entry.hash; } catch {}
        if (restoredValid && !storedExists) {
          entry.state = 'restored';
          entry.restoredAt = entry.restoredAt || this._isoNow();
        } else entry.state = 'stored';
        changed = true;
      } else if (entry.state === 'deleting') {
        if (!storedExists) entry.state = 'deleted';
        else entry.state = 'stored';
        changed = true;
      }
    }
    if (changed) await this._writeManifest(manifest);
  }

  async _readManifest(create = false) {
    let raw = null;
    try {
      raw = JSON.parse(await fsp.readFile(this.manifestFile, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        try {
          await fsp.rename(this.manifestFile, path.join(this.trashRoot, 'manifest.corrupt-' + Date.now() + '.json'));
        } catch {}
      }
    }
    const manifest = normalizeManifest(raw);
    if (manifest) return manifest;
    if (!create) return emptyManifest();
    const created = emptyManifest();
    await this._writeManifest(created);
    return created;
  }

  async _writeManifest(manifest) {
    const normalized = normalizeManifest(manifest) || emptyManifest();
    normalized.updatedAt = this._isoNow();
    const temporary = path.join(this.trashRoot, '.' + crypto.randomUUID() + '.tmp');
    const handle = await fsp.open(temporary, 'wx', 0o600);
    try {
      await handle.writeFile(JSON.stringify(normalized, null, 2), 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fsp.rename(temporary, this.manifestFile);
    const check = await fsp.readFile(this.manifestFile, 'utf8').catch(() => null);
    if (!check || JSON.parse(check).schemaVersion !== SCHEMA_VERSION) fail('Falha ao validar o manifesto da lixeira.', 'MANIFEST_ERROR');
    return normalized;
  }

  _serializeWrites(task) {
    const result = this._writeChain.then(task, task);
    this._writeChain = result.then(() => undefined, () => undefined);
    return result;
  }

  _absolute(relative) {
    const normalized = normalizeRelative(relative);
    if (!normalized) fail('Caminho relativo inválido.', 'INVALID_PATH');
    return path.resolve(this.root, ...normalized.split('/'));
  }

  _relative(absolute) {
    const relative = path.relative(this.root, path.resolve(absolute));
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) fail('Caminho fora da raiz autorizada.', 'OUTSIDE_ROOT');
    return relative.replace(/\\/g, '/');
  }

  async _assertSafePath(absolute, { kind = 'file', allowMissing = false, scope = null } = {}) {
    const target = path.resolve(absolute);
    const base = scope ? path.resolve(scope) : this.root;
    const relative = path.relative(base, target);
    if (!relative && kind !== 'directory') fail('A raiz autorizada não pode ser alvo de operação.', 'PROTECTED_PATH');
    if (relative.startsWith('..') || path.isAbsolute(relative)) fail('Caminho fora da raiz autorizada.', 'OUTSIDE_ROOT');
    if (target.includes('\u0000') || /^[\\/]{2}/.test(target) || target.slice(2).includes(':')) fail('Caminho inválido.', 'INVALID_PATH');
    const relativeToRoot = this._relative(target);
    if (hasSensitiveName(relativeToRoot)) fail('Arquivo sensível protegido.', 'SENSITIVE_PATH');
    if (!allowMissing && scope !== this.trashRoot && isProtectedTrashPath(relativeToRoot)) fail('Arquivo essencial ou protegido.', 'PROTECTED_PATH');

    let current = base;
    const components = relative.split(/[\\/]/).filter(Boolean);
    for (const component of components) {
      current = path.join(current, component);
      let stat;
      try {
        stat = await fsp.lstat(current);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        if (!allowMissing) fail('Caminho inexistente.', 'NOT_FOUND');
        const parentReal = await fsp.realpath(path.dirname(current));
        if (path.normalize(parentReal).toLowerCase() !== path.dirname(current).toLowerCase()) fail('Link detectado no caminho.', 'LINK_ESCAPE');
        break;
      }
      if (stat.isSymbolicLink()) fail('Links e junctions não são permitidos.', 'LINK_ESCAPE');
      const isFinal = current === target;
      if (!isFinal && !stat.isDirectory()) fail('Componente do caminho inválido.', 'INVALID_PATH');
      if (isFinal && kind === 'file' && !stat.isFile()) fail('O alvo não é um arquivo.', 'INVALID_PATH');
      if (isFinal && kind === 'directory' && !stat.isDirectory()) fail('O alvo não é um diretório.', 'INVALID_PATH');
    }
    if (relative === '') return target;
    const real = await fsp.realpath(target).catch((error) => {
      if (error.code === 'ENOENT' && allowMissing) return null;
      throw error;
    });
    if (real) {
      const realRelative = path.relative(base, path.resolve(real));
      if (realRelative.startsWith('..') || path.isAbsolute(realRelative)) fail('Link aponta para fora da raiz.', 'LINK_ESCAPE');
      if (path.normalize(real).toLowerCase() !== target.toLowerCase()) fail('Caminho físico diverge do caminho lógico.', 'LINK_ESCAPE');
    }
    if (this.accessPolicy && typeof this.accessPolicy.inspectWriteTarget === 'function') {
      const inspected = await this.accessPolicy.inspectWriteTarget(target, {
        scopePath: base, kind, allowMissing
      });
      if (inspected && inspected.sensitive) fail('Arquivo sensível protegido.', 'SENSITIVE_PATH');
    }
    return target;
  }

  async _hashFile(absolute) {
    const hash = crypto.createHash('sha256');
    let size = 0;
    const handle = await fsp.open(absolute, 'r');
    try {
      for await (const chunk of handle.createReadStream({ autoClose: false })) {
        size += chunk.length;
        if (size > MAX_FILE_BYTES) fail('Arquivo acima do limite da lixeira.', 'FILE_TOO_LARGE');
        hash.update(chunk);
      }
    } finally {
      await handle.close();
    }
    return { hash: hash.digest('hex'), size };
  }

  async _assertNotInUse(absolute) {
    let handle;
    try {
      handle = await fsp.open(absolute, 'r+');
    } catch (error) {
      if (error.code === 'EBUSY' || error.code === 'EPERM' || error.code === 'EACCES') {
        fail('Arquivo em utilização ou sem permissão de gravação.', 'FILE_IN_USE');
      }
      throw error;
    } finally {
      if (handle) await handle.close();
    }
  }

  async analyze(options = {}) {
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
    const minAgeMs = Number.isFinite(options.minAgeMs) ? Math.max(0, options.minAgeMs) : this.minAgeMs;
    const manifest = await this._readManifest();
    const storedPaths = new Set(manifest.entries.filter((entry) => entry.state === 'stored').map((entry) => entry.originalPath));
    const candidates = [];
    const skipped = [];
    let scanned = 0;
    let truncated = false;
    const report = (phase) => {
      if (!onProgress) return;
      try { onProgress({ phase, scanned, candidates: candidates.length }); } catch {}
    };

    const walk = async (relativeDirectory) => {
      if (truncated || scanned >= MAX_SCAN_ENTRIES) { truncated = true; return; }
      const absoluteDirectory = relativeDirectory ? this._absolute(relativeDirectory) : this.root;
      let entries;
      try {
        entries = await fsp.readdir(absoluteDirectory, { withFileTypes: true });
      } catch (error) {
        skipped.push({ path: relativeDirectory || '.', reason: safeMessage(error) });
        return;
      }
      for (const entry of entries) {
        if (truncated || scanned >= MAX_SCAN_ENTRIES) { truncated = true; return; }
        scanned += 1;
        if (scanned % 100 === 0) {
          report('scan');
          await new Promise((resolve) => setImmediate(resolve));
        }
        const relative = relativeDirectory ? relativeDirectory + '/' + entry.name : entry.name;
        const absolute = path.join(absoluteDirectory, entry.name);
        if (entry.isSymbolicLink()) { skipped.push({ path: relative, reason: 'Link simbólico ou junction ignorado' }); continue; }
        if (entry.isDirectory()) {
          if (isProtectedTrashPath(relative + '/')) { skipped.push({ path: relative, reason: 'Diretório protegido ou essencial' }); continue; }
          const real = await fsp.realpath(absolute).catch(() => null);
          if (!real || path.normalize(real).toLowerCase() !== absolute.toLowerCase()) {
            skipped.push({ path: relative, reason: 'Diretório físico divergente ignorado' });
            continue;
          }
          await walk(relative);
          continue;
        }
        if (!entry.isFile()) { skipped.push({ path: relative, reason: 'Tipo de arquivo não suportado' }); continue; }
        let stat;
        try { stat = await fsp.stat(absolute); } catch (error) { skipped.push({ path: relative, reason: safeMessage(error) }); continue; }
        if (minAgeMs && Date.now() - stat.mtimeMs < minAgeMs) { skipped.push({ path: relative, reason: 'Arquivo recente; ainda em utilização' }); continue; }
        const candidate = classifyTrashCandidate(relative, stat, minAgeMs);
        if (!candidate) { skipped.push({ path: relative, reason: 'Não classificado como resíduo' }); continue; }
        if (storedPaths.has(candidate.originalPath)) { skipped.push({ path: relative, reason: 'Já está na lixeira' }); continue; }
        if (candidates.length >= MAX_CANDIDATES) { truncated = true; return; }
        candidates.push(candidate);
      }
    };

    await walk('');
    this._pending = new Map(candidates.map((candidate) => [candidate.id, candidate]));
    this._pendingAt = Date.now();
    report('done');
    return {
      generatedAt: this._isoNow(),
      scanned,
      candidates,
      ignored: skipped.length,
      truncated,
      protectedRoots: [...ESSENTIAL_TOP].sort()
    };
  }

  async moveToTrash(input = {}) {
    if (Date.now() - this._pendingAt > 30 * 60 * 1000) this._pending.clear();
    const ids = Array.isArray(input.ids) ? [...new Set(input.ids.filter((id) => typeof id === 'string'))] : [];
    if (!ids.length || ids.length > 500) fail('Selecione de 1 a 500 arquivos.', 'INVALID_REQUEST');
    const reason = typeof input.reason === 'string' && input.reason.trim()
      ? input.reason.trim().slice(0, 240) : 'Limpeza solicitada pelo usuário';
    const operationId = crypto.randomUUID();
    const moved = [];
    const ignored = [];
    const protectedItems = [];
    const failed = [];
    let bytes = 0;

    for (const id of ids) {
      const candidate = this._pending.get(id);
      if (!candidate) { ignored.push({ id, reason: 'Item não está na análise atual' }); continue; }
      try {
        const result = await this._serializeWrites(async () => {
          const absolute = this._absolute(candidate.originalPath);
          await this._assertSafePath(absolute, { kind: 'file', allowMissing: false });
          await this._assertNotInUse(absolute);
          const verified = await this._hashFile(absolute);
          if (verified.size !== candidate.size) fail('O arquivo mudou desde a análise.', 'CHANGED');
          const date = this._isoNow().slice(0, 10);
          const storedRelative = STORAGE_DIR + '/' + date + '/' + id + (candidate.extension ? '.' + candidate.extension : '');
          const storedAbsolute = path.resolve(this.trashRoot, ...storedRelative.split('/'));
          await this._assertSafePath(storedAbsolute, { kind: 'file', allowMissing: true, scope: this.trashRoot });
          await fsp.mkdir(path.dirname(storedAbsolute), { recursive: true });
          const temporary = path.join(path.dirname(storedAbsolute), '.' + crypto.randomUUID() + '.tmp');
          const handle = await fsp.open(temporary, 'wx', 0o600);
          let copiedHash = '';
          let copiedSize = 0;
          try {
            const source = await fsp.open(absolute, 'r');
            try {
              const hash = crypto.createHash('sha256');
              for await (const chunk of source.createReadStream({ autoClose: false })) {
                copiedSize += chunk.length;
                if (copiedSize > MAX_FILE_BYTES) fail('Arquivo acima do limite da lixeira.', 'FILE_TOO_LARGE');
                hash.update(chunk);
                await handle.write(chunk);
              }
              copiedHash = hash.digest('hex');
            } finally {
              await source.close();
            }
            await handle.sync();
          } catch (error) {
            await fsp.rm(temporary, { force: true });
            throw error;
          } finally {
            await handle.close();
          }
          if (copiedHash !== verified.hash || copiedSize !== verified.size) {
            await fsp.rm(temporary, { force: true });
            fail('A cópia não passou na verificação de integridade.', 'VERIFY_FAILED');
          }
          await fsp.rename(temporary, storedAbsolute);
          let manifest = await this._readManifest();
          if (manifest.entries.some((entry) => entry.state === 'stored' && entry.originalPath === candidate.originalPath)) {
            await fsp.rm(storedAbsolute, { force: true });
            fail('Movimentação duplicada.', 'DUPLICATE');
          }
          const entry = {
            id,
            operationId,
            name: candidate.name,
            extension: candidate.extension,
            originalPath: candidate.originalPath,
            storedPath: storedRelative,
            movedAt: this._isoNow(),
            restoredAt: '',
            size: verified.size,
            category: candidate.category,
            reason: reason + ' — ' + candidate.reason,
            hash: verified.hash,
            state: 'moving',
            restoredPath: ''
          };
          manifest.entries.push(entry);
          await this._writeManifest(manifest);
          try {
            await fsp.unlink(absolute);
          } catch (error) {
            await fsp.rm(storedAbsolute, { force: true });
            manifest = await this._readManifest();
            const found = manifest.entries.find((item) => item.id === id && item.state === 'moving');
            if (found) { found.state = 'failed'; await this._writeManifest(manifest); }
            throw error;
          }
          manifest = await this._readManifest();
          const storedEntry = manifest.entries.find((item) => item.id === id);
          if (!storedEntry) {
            await fsp.rm(storedAbsolute, { force: true });
            fail('Manifesto inconsistente após a movimentação.', 'MANIFEST_ERROR');
          }
          storedEntry.state = 'stored';
          await this._writeManifest(manifest);
          this._pending.delete(id);
          return { id, name: candidate.name, originalPath: candidate.originalPath, size: verified.size, category: candidate.category };
        });
        moved.push(result);
        bytes += result.size;
      } catch (error) {
        if (/protegido|sensível/i.test(error.message)) protectedItems.push({ id, reason: safeMessage(error) });
        else failed.push({ id, reason: safeMessage(error), code: error.code || 'MOVE_FAILED' });
        this._pending.delete(id);
      }
    }

    const manifest = await this._readManifest();
    manifest.lastCleanup = this._isoNow();
    await this._writeManifest(manifest);
    return { operationId, moved, ignored, protected: protectedItems, failed, bytes, stats: await this.stats() };
  }

  async _measureStoredPath(absolute, isStoredRoot = false) {
    const stat = await fsp.lstat(absolute);
    if (stat.isSymbolicLink()) {
      if (isStoredRoot) fail('Link detectado na entrada da lixeira.', 'LINK_ESCAPE');
      return 0;
    }
    if (stat.isFile()) return stat.size;
    if (!stat.isDirectory()) fail('Tipo de entrada não suportado na lixeira.', 'TRASH_INCOMPLETE');
    let bytes = 0;
    const children = await fsp.readdir(absolute, { withFileTypes: true });
    for (const child of children) {
      if (child.isSymbolicLink()) continue;
      bytes += await this._measureStoredPath(path.join(absolute, child.name));
    }
    return bytes;
  }

  async _measureStoredEntries(manifest) {
    const stored = manifest.entries.filter((entry) => entry.state === 'stored');
    const measured = [];
    const seen = new Set();
    for (const entry of stored) {
      const storedPath = normalizeRelative(entry.storedPath);
      if (!storedPath || storedPath === STORAGE_DIR || !isInside(storedPath, STORAGE_DIR)) {
        fail('Caminho armazenado inválido no manifesto.', 'INVALID_STORED_PATH');
      }
      const key = storedPath.toLowerCase();
      if (seen.has(key)) fail('Há entradas da lixeira apontando para o mesmo conteúdo.', 'DUPLICATE_STORED_PATH');
      seen.add(key);
      const absolute = path.resolve(this.trashRoot, ...storedPath.split('/'));
      try {
        await this._assertSafePath(absolute, { kind: 'any', scope: this.trashRoot });
        const size = await this._measureStoredPath(absolute, true);
        measured.push({ ...entry, size });
      } catch (error) {
        if (error instanceof TrashError && ['LINK_ESCAPE', 'OUTSIDE_ROOT', 'INVALID_PATH', 'SENSITIVE_PATH', 'PROTECTED_PATH'].includes(error.code)) throw error;
        fail('Não foi possível medir todo o conteúdo armazenado na lixeira.', 'TRASH_INCOMPLETE');
      }
    }
    return measured;
  }

  _statsFrom(manifest, measuredEntries = null) {
    const stored = measuredEntries || manifest.entries.filter((entry) => entry.state === 'stored');
    const categories = {};
    let bytes = 0;
    for (const entry of stored) {
      bytes += Number(entry.size) || 0;
      categories[entry.category] = (categories[entry.category] || 0) + 1;
    }
    return {
      total: stored.length,
      bytes,
      lastCleanup: manifest.lastCleanup,
      categories: Object.entries(categories).map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    };
  }

  async stats() {
    const manifest = await this._readManifest();
    const measured = await this._measureStoredEntries(manifest);
    return this._statsFrom(manifest, measured);
  }

  async listTrash(options = {}) {
    const query = typeof options.query === 'string' ? options.query.trim().slice(0, MAX_QUERY_LENGTH).toLocaleLowerCase('pt-BR') : '';
    const extension = typeof options.extension === 'string' ? options.extension.replace(/^\./, '').toLowerCase().slice(0, 20) : '';
    const category = typeof options.category === 'string' ? options.category.slice(0, 60) : '';
    const sortBy = ['date', 'size', 'name'].includes(options.sortBy) ? options.sortBy : 'date';
    const order = options.order === 'asc' ? 'asc' : 'desc';
    const manifest = await this._readManifest();
    const measured = await this._measureStoredEntries(manifest);
    let entries = measured;
    if (query) entries = entries.filter((entry) => (entry.name + ' ' + entry.originalPath).toLocaleLowerCase('pt-BR').includes(query));
    if (extension) entries = entries.filter((entry) => entry.extension.toLowerCase() === extension);
    if (category) entries = entries.filter((entry) => entry.category === category);
    entries.sort((left, right) => {
      let value = 0;
      if (sortBy === 'size') value = (Number(left.size) || 0) - (Number(right.size) || 0);
      else if (sortBy === 'name') value = left.name.localeCompare(right.name, 'pt-BR');
      else value = String(left.movedAt).localeCompare(String(right.movedAt));
      return order === 'asc' ? value : -value;
    });
    return { entries: entries.slice(0, 1000), total: entries.length, stats: this._statsFrom(manifest, measured) };
  }

  async restore(input = {}) {
    if (input.confirmed !== true) fail('Confirmação explícita necessária para restaurar.', 'CONFIRMATION_REQUIRED');
    const ids = Array.isArray(input.ids) ? [...new Set(input.ids.filter((id) => typeof id === 'string'))] : [];
    if (!ids.length || ids.length > 500) fail('Selecione de 1 a 500 arquivos.', 'INVALID_REQUEST');
    const conflict = input.conflict === 'cancel' ? 'cancel' : 'rename';
    const restored = [];
    const conflicts = [];
    const failed = [];

    for (const id of ids) {
      await this._serializeWrites(async () => {
        let manifest = await this._readManifest();
        const entry = manifest.entries.find((item) => item.id === id && item.state === 'stored');
        if (!entry) { failed.push({ id, reason: 'Item não encontrado na lixeira' }); return; }
        const storedAbsolute = path.resolve(this.trashRoot, ...entry.storedPath.split('/'));
        try {
          await this._assertSafePath(storedAbsolute, { kind: 'file', allowMissing: false, scope: this.trashRoot });
          const verified = await this._hashFile(storedAbsolute);
          if (verified.hash !== entry.hash) fail('Integridade do arquivo na lixeira divergente.', 'VERIFY_FAILED');
          let destinationRelative = entry.originalPath;
          let destination = this._absolute(destinationRelative);
          await this._assertSafePath(destination, { kind: 'file', allowMissing: true });
          const exists = await fsp.stat(destination).then(() => true, (error) => {
            if (error.code === 'ENOENT') return false;
            throw error;
          });
          if (exists) {
            if (conflict === 'cancel') { conflicts.push({ id, name: entry.name, reason: 'O destino original já existe' }); return; }
            const parsed = path.posix.parse(entry.originalPath);
            let suffix = 1;
            let candidatePath = '';
            for (;;) {
              const name = parsed.name + ' (restaurado ' + suffix + ')' + parsed.ext;
              candidatePath = parsed.dir ? parsed.dir + '/' + name : name;
              const destinationCandidate = this._absolute(candidatePath);
              await this._assertSafePath(destinationCandidate, { kind: 'file', allowMissing: true });
              if (!await fsp.stat(destinationCandidate).then(() => true, (error) => error.code === 'ENOENT' ? false : Promise.reject(error))) break;
              suffix += 1;
              if (suffix > 200) fail('Não foi possível resolver o conflito de nomes.', 'CONFLICT');
            }
            destinationRelative = candidatePath;
            destination = this._absolute(destinationRelative);
          }
          await fsp.mkdir(path.dirname(destination), { recursive: true });
          await this._assertSafePath(destination, { kind: 'file', allowMissing: true });
          entry.state = 'restoring';
          await this._writeManifest(manifest);
          const temporary = path.join(path.dirname(destination), '.orion-restore-' + crypto.randomUUID() + '.tmp');
          const handle = await fsp.open(temporary, 'wx', 0o600);
          try {
            const source = await fsp.open(storedAbsolute, 'r');
            try { await handle.writeFile(await source.readFile()); } finally { await source.close(); }
            await handle.sync();
          } finally {
            await handle.close();
          }
          const restoredHash = await this._hashFile(temporary);
          if (restoredHash.hash !== entry.hash) {
            await fsp.rm(temporary, { force: true });
            fail('A restauração não passou na verificação.', 'VERIFY_FAILED');
          }
          await fsp.rename(temporary, destination);
          await fsp.rm(storedAbsolute, { force: true });
          manifest = await this._readManifest();
          const target = manifest.entries.find((item) => item.id === id);
          if (target) {
            target.state = 'restored';
            target.restoredAt = this._isoNow();
            target.restoredPath = destinationRelative;
          }
          await this._writeManifest(manifest);
          restored.push({ id, name: entry.name, path: destinationRelative, renamed: destinationRelative !== entry.originalPath });
        } catch (error) {
          failed.push({ id, reason: safeMessage(error), code: error.code || 'RESTORE_FAILED' });
          manifest = await this._readManifest();
          const target = manifest.entries.find((item) => item.id === id);
          if (target && target.state === 'restoring') { target.state = 'stored'; await this._writeManifest(manifest); }
        }
      });
    }
    return { restored, conflicts, failed, stats: await this.stats() };
  }

  async deleteEntries(input = {}) {
    if (input.confirmed !== true) fail('Confirmação explícita necessária para excluir arquivos.', 'CONFIRMATION_REQUIRED');
    const ids = Array.isArray(input.ids) ? [...new Set(input.ids.filter((id) => typeof id === 'string'))] : [];
    if (!ids.length || ids.length > 1000) fail('Selecione de 1 a 1000 arquivos.', 'INVALID_REQUEST');
    const deleted = [];
    const failed = [];
    for (const id of ids) {
      await this._serializeWrites(async () => {
        let manifest = await this._readManifest();
        const entry = manifest.entries.find((item) => item.id === id && item.state === 'stored');
        if (!entry) { failed.push({ id, reason: 'Item não encontrado na lixeira' }); return; }
        const absolute = path.resolve(this.trashRoot, ...entry.storedPath.split('/'));
        try {
          await this._assertSafePath(absolute, { kind: 'file', allowMissing: false, scope: this.trashRoot });
          entry.state = 'deleting';
          await this._writeManifest(manifest);
          await fsp.rm(absolute, { force: true });
          manifest = await this._readManifest();
          const target = manifest.entries.find((item) => item.id === id);
          if (target) target.state = 'deleted';
          await this._writeManifest(manifest);
          deleted.push({ id, name: entry.name, size: entry.size });
        } catch (error) {
          failed.push({ id, reason: safeMessage(error), code: error.code || 'DELETE_FAILED' });
          manifest = await this._readManifest();
          const target = manifest.entries.find((item) => item.id === id);
          if (target && target.state === 'deleting') { target.state = 'stored'; await this._writeManifest(manifest); }
        }
      });
    }
    return { deleted, failed, stats: await this.stats() };
  }

  async empty(input = {}) {
    if (input.confirmed !== true) fail('Confirmação explícita necessária para esvaziar a lixeira.', 'CONFIRMATION_REQUIRED');
    const stats = await this.stats();
    if (!Number.isSafeInteger(input.expectedCount) || input.expectedCount !== stats.total) {
      fail('A lixeira mudou desde a confirmação. Analise novamente.', 'STALE_CONFIRMATION');
    }
    const ids = (await this.listTrash({ sortBy: 'date', order: 'desc' })).entries.map((entry) => entry.id);
    const result = await this.deleteEntries({ ids, confirmed: true });
    return { ...result, bytes: result.deleted.reduce((total, item) => total + (Number(item.size) || 0), 0) };
  }
}

module.exports = {
  ProjectTrashService,
  TrashError,
  classifyTrashCandidate,
  isProtectedTrashPath,
  normalizeRelative,
  safeMessage
};
