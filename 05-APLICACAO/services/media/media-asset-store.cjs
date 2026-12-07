'use strict';

// MediaAssetStore (D-02/B-01/B-02) — biblioteca de binarios do projeto.
//
// Invariantes:
//  - um asset = um hash SHA-256; conteudo identico e deduplicado;
//  - o arquivo original do usuario NUNCA e movido, alterado ou apagado;
//  - a extensao e o tipo real (magic bytes) precisam concordar;
//  - lixeira e reversivel e a restauracao verifica o hash antes de voltar;
//  - nenhum caminho absoluto sai pela API publica (so o main resolve).
//
// Layout:
//   <root>/assets/<2>/<2>/<sha256>.<ext>
//   <root>/assets/<2>/<2>/<sha256>.json
//   <root>/asset-index.json
//   <root>/trash/<assetId>-<timestamp>/

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const {
  SCHEMA_VERSION,
  MediaError,
  fail,
  isPlainObject,
  isId,
  cleanString,
  safeErrorMessage
} = require('./validation.cjs');

const { sha256File, probeJson, summarizeProbe } = require('./ffmpeg-tools.cjs');

const ASSET_PREFIX = 'ast_';
const DEFAULT_MAX_ASSET_BYTES = 2 * 1024 * 1024 * 1024;
const ASSETS_INDEXED_LIMIT = 20000;

const MEDIA_TYPES = Object.freeze({
  mp3: { mime: 'audio/mpeg', kind: 'audio' },
  wav: { mime: 'audio/wav', kind: 'audio' },
  flac: { mime: 'audio/flac', kind: 'audio' },
  ogg: { mime: 'audio/ogg', kind: 'audio' },
  m4a: { mime: 'audio/mp4', kind: 'audio' },
  aac: { mime: 'audio/aac', kind: 'audio' },
  mp4: { mime: 'video/mp4', kind: 'video' },
  mov: { mime: 'video/quicktime', kind: 'video' },
  webm: { mime: 'video/webm', kind: 'video' },
  mkv: { mime: 'video/x-matroska', kind: 'video' },
  png: { mime: 'image/png', kind: 'image' },
  jpg: { mime: 'image/jpeg', kind: 'image' },
  jpeg: { mime: 'image/jpeg', kind: 'image' },
  webp: { mime: 'image/webp', kind: 'image' },
  gif: { mime: 'image/gif', kind: 'image' }
});

function sniffMagic(buffer) {
  if (!buffer || buffer.length < 12) return null;
  const ascii = (start, end) => buffer.subarray(start, end).toString('latin1');
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'wav';
  if (ascii(0, 4) === 'fLaC') return 'flac';
  if (ascii(0, 4) === 'OggS') return 'ogg';
  if (ascii(0, 4) === 'ID3') return 'mp3';
  if (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) return 'mp3';
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12);
    if (brand.startsWith('M4A') || brand.startsWith('M4B')) return 'm4a';
    if (brand.startsWith('qt')) return 'mov';
    return 'mp4';
  }
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) return 'mkv';
  if (buffer[0] === 0x89 && ascii(1, 4) === 'PNG') return 'png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (ascii(0, 3) === 'GIF') return 'gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  return null;
}

function compatible(extension, detected) {
  if (!detected) return false;
  if (extension === detected) return true;
  if ((extension === 'jpg' || extension === 'jpeg') && detected === 'jpg') return true;
  if (extension === 'mov' && detected === 'mp4') return true;
  if (extension === 'm4a' && detected === 'mp4') return true;
  if (extension === 'mkv' && detected === 'webm') return true;
  if (extension === 'webm' && detected === 'mkv') return true;
  return false;
}

function readWavHeader(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44) return null;
  if (buffer.toString('latin1', 0, 4) !== 'RIFF' || buffer.toString('latin1', 8, 12) !== 'WAVE') return null;
  let offset = 12;
  let format = null;
  let dataSize = null;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('latin1', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ' && body + 16 <= buffer.length) {
      format = {
        audioFormat: buffer.readUInt16LE(body),
        channels: buffer.readUInt16LE(body + 2),
        sampleRate: buffer.readUInt32LE(body + 4),
        byteRate: buffer.readUInt32LE(body + 8),
        bitsPerSample: buffer.readUInt16LE(body + 14)
      };
    } else if (id === 'data') {
      dataSize = Math.min(size, buffer.length - body);
      break;
    }
    offset = body + size + (size % 2);
  }
  if (!format || dataSize === null || !format.byteRate) return null;
  return {
    ...format,
    dataSize,
    durationSec: Math.round((dataSize / format.byteRate) * 1000) / 1000
  };
}

function assetIdFor(sha256) {
  return ASSET_PREFIX + String(sha256).slice(0, 24);
}

function nowIso(now) {
  const value = now();
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : new Date().toISOString();
}

class MediaAssetStore {
  constructor(options = {}) {
    if (!options || typeof options.store !== 'object' || !options.store) {
      throw new MediaError('MediaAssetStore exige um store JSON.', 'INVALID_STORE');
    }
    if (typeof options.root !== 'string' || !path.isAbsolute(options.root)) {
      throw new MediaError('MediaAssetStore exige raiz absoluta.', 'INVALID_ROOT');
    }
    this.store = options.store;
    this.root = path.resolve(options.root);
    this.projects = options.projects || null;
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.now = typeof options.now === 'function' ? options.now : () => new Date();
    this.tools = options.tools || null;
    this.maxAssetBytes = Number.isSafeInteger(options.maxAssetBytes) && options.maxAssetBytes > 0
      ? options.maxAssetBytes
      : DEFAULT_MAX_ASSET_BYTES;
    this._initialized = false;
  }

  initialize() {
    this._initialized = true;
    return { root: this.root, ready: true };
  }

  _ensureReady() {
    if (!this._initialized) this.initialize();
  }

  _indexFile() {
    return path.join(this.root, 'asset-index.json');
  }

  _readIndex() {
    const raw = this.store.read(this._indexFile(), null);
    const entries = isPlainObject(raw) && Array.isArray(raw.entries) ? raw.entries : [];
    return entries.filter((entry) => isPlainObject(entry) && typeof entry.assetId === 'string' && entry.assetId.startsWith(ASSET_PREFIX));
  }

  _writeIndex(entries) {
    const unique = [];
    const seen = new Set();
    for (const entry of entries) {
      if (!entry || seen.has(entry.assetId)) continue;
      seen.add(entry.assetId);
      unique.push(entry);
      if (unique.length >= ASSETS_INDEXED_LIMIT) break;
    }
    this.store.write(this._indexFile(), { schemaVersion: SCHEMA_VERSION, entries: unique });
  }

  _relPath(sha256, extension) {
    return path.join('assets', sha256.slice(0, 2), sha256.slice(2, 4), sha256 + '.' + extension);
  }

  _sidecarRel(sha256) {
    return path.join('assets', sha256.slice(0, 2), sha256.slice(2, 4), sha256 + '.json');
  }

  _inside(candidate) {
    const relative = path.relative(this.root, candidate);
    return relative !== '' && !relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative);
  }

  _entry(assetId) {
    if (!isId(assetId, ASSET_PREFIX)) fail('Identificador de asset invalido.', 'INVALID_ASSET_ID');
    return this._readIndex().find((entry) => entry.assetId === assetId) || null;
  }

  _sidecar(assetId) {
    const entry = this._entry(assetId);
    if (!entry) return null;
    const raw = this.store.read(path.join(this.root, this._sidecarRel(entry.sha256)), null);
    if (!isPlainObject(raw) || raw.sha256 !== entry.sha256) return null;
    return raw;
  }

  _publicView(entry, sidecar) {
    const probe = sidecar && isPlainObject(sidecar.probe) ? sidecar.probe : null;
    return {
      assetId: entry.assetId,
      sha256: entry.sha256,
      kind: entry.kind,
      mime: entry.mime,
      extension: entry.ext,
      sizeBytes: entry.size,
      originalName: sidecar ? String(sidecar.originalName || '') : '',
      projectIds: Array.isArray(entry.projectIds) ? entry.projectIds : [],
      trashed: entry.trashed === true,
      createdAt: entry.createdAt,
      durationSec: probe && Number.isFinite(probe.durationSec) ? probe.durationSec : null,
      width: probe && probe.video ? probe.video.width : null,
      height: probe && probe.video ? probe.video.height : null,
      sampleRate: probe && probe.audio ? probe.audio.sampleRate : null,
      channels: probe && probe.audio ? probe.audio.channels : null,
      probe
    };
  }

  async importFromFile(projectId, filePath) {
    this._ensureReady();
    if (this.projects && typeof this.projects.require === 'function') this.projects.require(projectId);
    if (typeof filePath !== 'string' || !filePath.trim()) fail('Caminho de importacao vazio.', 'INVALID_PATH');

    let realPath;
    try {
      realPath = fs.realpathSync.native(filePath);
    } catch {
      fail('Arquivo de midia nao encontrado.', 'FILE_NOT_FOUND');
    }
    let stat;
    try {
      stat = fs.statSync(realPath);
    } catch {
      fail('Arquivo de midia nao pode ser lido.', 'FILE_NOT_FOUND');
    }
    if (!stat.isFile()) fail('A importacao exige um arquivo, nao uma pasta.', 'NOT_A_FILE');
    if (stat.size <= 0) fail('Arquivo vazio nao pode ser importado.', 'EMPTY_FILE');
    if (stat.size > this.maxAssetBytes) {
      fail('Arquivo acima do limite de ' + Math.round(this.maxAssetBytes / (1024 * 1024)) + ' MB.', 'ASSET_TOO_LARGE');
    }

    const rawExtension = path.extname(realPath).slice(1).toLowerCase();
    const declared = MEDIA_TYPES[rawExtension];
    if (!declared) fail('Extensao de midia nao suportada: ' + (rawExtension || '(sem extensao)') + '.', 'UNSUPPORTED_MEDIA_TYPE');

    const magic = Buffer.alloc(16);
    const handle = await fsp.open(realPath, 'r');
    try {
      await handle.read(magic, 0, 16, 0);
    } finally {
      await handle.close();
    }
    const detected = sniffMagic(magic);
    if (!detected || !compatible(rawExtension, detected)) {
      fail('O conteudo do arquivo nao corresponde a extensao .' + rawExtension + '.', 'MIME_MISMATCH');
    }
    const canonicalExtension = rawExtension === 'jpeg' ? 'jpg' : rawExtension;
    const type = MEDIA_TYPES[canonicalExtension];

    const sha256 = await sha256File(realPath);
    const assetId = assetIdFor(sha256);
    const existing = this._entry(assetId);
    if (existing && existing.size === stat.size && !existing.trashed) {
      const projectIds = Array.isArray(existing.projectIds) ? existing.projectIds.slice() : [];
      if (!projectIds.includes(projectId)) projectIds.push(projectId);
      const deduped = { ...existing, projectIds, updatedAt: nowIso(this.now) };
      this._writeIndex(this._readIndex().map((entry) => entry.assetId === assetId ? deduped : entry));
      this.logger('media: asset deduplicado ' + assetId);
      return this._publicView(deduped, this._sidecar(assetId));
    }

    const destination = path.join(this.root, this._relPath(sha256, canonicalExtension));
    await fsp.mkdir(path.dirname(destination), { recursive: true });
    if (!this._inside(destination)) fail('Destino de asset fora da raiz autorizada.', 'PATH_OUTSIDE_ROOT');

    if (!fs.existsSync(destination)) {
      const temporary = destination + '.part-' + process.pid + '-' + Date.now();
      await fsp.copyFile(realPath, temporary);
      const copiedHash = await sha256File(temporary);
      if (copiedHash !== sha256) {
        await fsp.rm(temporary, { force: true });
        fail('Copia do asset perdeu integridade durante a importacao.', 'COPY_HASH_MISMATCH');
      }
      await fsp.rename(temporary, destination);
    }

    let probe = null;
    if (this.tools && this.tools.ffprobe && this.tools.ffprobe.available) {
      try {
        probe = summarizeProbe(await probeJson(this.tools.ffprobe.path, destination));
      } catch (error) {
        this.logger('media: probe indisponivel para ' + assetId + ': ' + safeErrorMessage(error));
        probe = null;
      }
    }
    if (!probe && canonicalExtension === 'wav') {
      const buffer = await fsp.readFile(destination);
      const header = readWavHeader(buffer);
      if (header) {
        probe = {
          durationSec: header.durationSec,
          formatName: 'wav',
          sizeBytes: stat.size,
          bitRate: header.byteRate * 8,
          video: null,
          audio: {
            codec: 'pcm_s16le',
            sampleRate: header.sampleRate,
            channels: header.channels,
            bitRate: header.byteRate * 8
          }
        };
      }
    }

    const createdAt = nowIso(this.now);
    const sidecar = {
      schemaVersion: SCHEMA_VERSION,
      assetId,
      sha256,
      kind: type.kind,
      mime: type.mime,
      extension: canonicalExtension,
      size: stat.size,
      originalName: path.basename(realPath).slice(0, 200),
      source: 'import',
      license: null,
      probe,
      createdAt
    };
    this.store.write(path.join(this.root, this._sidecarRel(sha256)), sidecar);

    const entry = {
      assetId,
      sha256,
      ext: canonicalExtension,
      kind: type.kind,
      mime: type.mime,
      size: stat.size,
      projectIds: [projectId],
      trashed: false,
      createdAt,
      updatedAt: createdAt
    };
    this._writeIndex([entry, ...this._readIndex().filter((item) => item.assetId !== assetId)]);
    this.logger('media: asset importado ' + assetId + ' (' + type.kind + ')');
    return this._publicView(entry, sidecar);
  }

  get(assetId) {
    this._ensureReady();
    const entry = this._entry(assetId);
    if (!entry) return null;
    return this._publicView(entry, this._sidecar(assetId));
  }

  require(assetId) {
    const asset = this.get(assetId);
    if (!asset) fail('Asset de midia nao encontrado.', 'ASSET_NOT_FOUND');
    return asset;
  }

  list(projectId, filter = {}) {
    this._ensureReady();
    if (projectId !== undefined && projectId !== null) {
      if (!isId(projectId, 'prj_')) fail('Projeto do filtro invalido.', 'INVALID_PROJECT_ID');
    }
    const kind = typeof filter.kind === 'string' ? filter.kind : null;
    const result = [];
    for (const entry of this._readIndex()) {
      if (projectId && !(entry.projectIds || []).includes(projectId)) continue;
      if (filter.includeTrashed !== true && entry.trashed) continue;
      if (kind && entry.kind !== kind) continue;
      result.push(this._publicView(entry, this._sidecar(entry.assetId)));
    }
    return result;
  }

  // Somente o processo main usa este metodo: resolve o caminho fisico validado.
  resolvePath(assetId) {
    this._ensureReady();
    const entry = this._entry(assetId);
    if (!entry) fail('Asset de midia nao encontrado.', 'ASSET_NOT_FOUND');
    if (entry.trashed) fail('Asset esta na lixeira.', 'ASSET_TRASHED');
    const filePath = path.join(this.root, this._relPath(entry.sha256, entry.ext));
    if (!this._inside(filePath)) fail('Caminho de asset fora da raiz.', 'PATH_OUTSIDE_ROOT');
    if (!fs.existsSync(filePath)) fail('Binario do asset esta ausente no disco.', 'ASSET_BINARY_MISSING');
    return filePath;
  }

  async verify(assetId) {
    const entry = this._entry(assetId);
    if (!entry) fail('Asset de midia nao encontrado.', 'ASSET_NOT_FOUND');
    const filePath = path.join(this.root, this._relPath(entry.sha256, entry.ext));
    if (!fs.existsSync(filePath)) return { ok: false, reason: 'missing', expectedSha256: entry.sha256, actualSha256: null };
    const actual = await sha256File(filePath);
    return {
      ok: actual === entry.sha256,
      reason: actual === entry.sha256 ? null : 'hash_mismatch',
      expectedSha256: entry.sha256,
      actualSha256: actual
    };
  }

  moveToTrash(assetId, reason) {
    this._ensureReady();
    const entry = this._entry(assetId);
    if (!entry) fail('Asset de midia nao encontrado.', 'ASSET_NOT_FOUND');
    if (entry.trashed) return this.get(assetId);
    const source = path.join(this.root, this._relPath(entry.sha256, entry.ext));
    if (!fs.existsSync(source)) fail('Binario do asset esta ausente no disco.', 'ASSET_BINARY_MISSING');
    const stamp = nowIso(this.now).replace(/[:.]/g, '-');
    const trashDir = path.join(this.root, 'trash', assetId + '-' + stamp);
    fs.mkdirSync(trashDir, { recursive: true });
    fs.renameSync(source, path.join(trashDir, entry.sha256 + '.' + entry.ext));
    const sidecar = path.join(this.root, this._sidecarRel(entry.sha256));
    if (fs.existsSync(sidecar)) fs.renameSync(sidecar, path.join(trashDir, entry.sha256 + '.json'));
    const updated = {
      ...entry,
      trashed: true,
      trashDir: path.relative(this.root, trashDir),
      trashReason: cleanString(reason || 'removido pelo usuario', 'Motivo', 200),
      updatedAt: nowIso(this.now)
    };
    this._writeIndex(this._readIndex().map((item) => item.assetId === assetId ? updated : item));
    this.logger('media: asset movido para lixeira ' + assetId);
    return this.get(assetId);
  }

  async restore(assetId) {
    this._ensureReady();
    const entry = this._entry(assetId);
    if (!entry) fail('Asset de midia nao encontrado.', 'ASSET_NOT_FOUND');
    if (!entry.trashed) return this.get(assetId);
    if (typeof entry.trashDir !== 'string' || entry.trashDir.includes('..')) {
      fail('Entrada de lixeira invalida.', 'INVALID_TRASH_ENTRY');
    }
    const trashDir = path.join(this.root, entry.trashDir);
    const trashedFile = path.join(trashDir, entry.sha256 + '.' + entry.ext);
    if (!fs.existsSync(trashedFile)) fail('Arquivo nao existe mais na lixeira.', 'TRASH_ENTRY_MISSING');
    const actual = await sha256File(trashedFile);
    if (actual !== entry.sha256) fail('Hash da lixeira nao confere; restauracao recusada.', 'TRASH_HASH_MISMATCH');
    const destination = path.join(this.root, this._relPath(entry.sha256, entry.ext));
    if (!this._inside(destination)) fail('Destino de restauracao fora da raiz.', 'PATH_OUTSIDE_ROOT');
    await fsp.mkdir(path.dirname(destination), { recursive: true });
    if (fs.existsSync(destination)) await fsp.rm(destination, { force: true });
    await fsp.rename(trashedFile, destination);
    const trashedSidecar = path.join(trashDir, entry.sha256 + '.json');
    if (fs.existsSync(trashedSidecar)) {
      await fsp.mkdir(path.dirname(path.join(this.root, this._sidecarRel(entry.sha256))), { recursive: true });
      await fsp.rename(trashedSidecar, path.join(this.root, this._sidecarRel(entry.sha256)));
    }
    try { fs.rmdirSync(trashDir); } catch { /* diretorio pode ter sobrado */ }
    const updated = { ...entry, trashed: false, trashDir: null, trashReason: null, updatedAt: nowIso(this.now) };
    this._writeIndex(this._readIndex().map((item) => item.assetId === assetId ? updated : item));
    this.logger('media: asset restaurado ' + assetId);
    return this.get(assetId);
  }

  stats() {
    const entries = this._readIndex();
    const byKind = {};
    let totalBytes = 0;
    for (const entry of entries) {
      if (entry.trashed) continue;
      byKind[entry.kind] = (byKind[entry.kind] || 0) + 1;
      totalBytes += Number(entry.size) || 0;
    }
    return { assets: entries.filter((entry) => !entry.trashed).length, trashed: entries.filter((entry) => entry.trashed).length, byKind, totalBytes };
  }

  dispose() {
    this._initialized = false;
  }
}

module.exports = {
  MediaAssetStore,
  MEDIA_TYPES,
  ASSET_PREFIX,
  DEFAULT_MAX_ASSET_BYTES,
  sniffMagic,
  readWavHeader,
  assetIdFor
};
