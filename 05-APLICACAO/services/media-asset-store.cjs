'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_ASSET_BYTES = 256 * 1024 * 1024;
const MIME_TYPES = Object.freeze({
  'audio/mpeg': { extension: '.mp3', kind: 'audio' },
  'audio/wav': { extension: '.wav', kind: 'audio' },
  'audio/x-wav': { extension: '.wav', kind: 'audio' },
  'image/png': { extension: '.png', kind: 'image' },
  'image/jpeg': { extension: '.jpg', kind: 'image' },
  'image/webp': { extension: '.webp', kind: 'image' },
  'video/mp4': { extension: '.mp4', kind: 'video' },
  'video/webm': { extension: '.webm', kind: 'video' }
});

class MediaAssetError extends Error {
  constructor(message, code = 'INVALID_MEDIA_ASSET', status = 400) {
    super(message);
    this.name = 'MediaAssetError';
    this.code = code;
    this.status = status;
  }
}

function ownerDirectory(ownerId) {
  return crypto.createHash('sha256').update(ownerId).digest('hex').slice(0, 32);
}

function isInside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function sniffMimeType(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WAVE') return 'audio/wav';
  if (buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp') return 'video/mp4';
  if (buffer.length >= 4 && buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) return 'video/webm';
  if (buffer.length >= 3 && (buffer.toString('ascii', 0, 3) === 'ID3' ||
      (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0))) return 'audio/mpeg';
  return null;
}

function safeFilename(value, extension) {
  const raw = typeof value === 'string' ? value.replace(/\\/g, '/').split('/').pop() : '';
  const name = String(raw || `upload${extension}`).replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').trim().slice(0, 180);
  if (!name || path.extname(name).toLowerCase() !== extension) {
    throw new MediaAssetError('O nome do arquivo não corresponde ao tipo de mídia informado.');
  }
  return name;
}

class MediaAssetStore {
  constructor(options = {}) {
    if (!options || typeof options.root !== 'string' || !path.isAbsolute(options.root)) {
      throw new TypeError('A raiz do MediaAssetStore deve ser um caminho absoluto.');
    }
    this.root = path.resolve(options.root);
    this.maxBytes = Number.isSafeInteger(options.maxBytes) && options.maxBytes > 0 && options.maxBytes <= MAX_ASSET_BYTES
      ? options.maxBytes : MAX_ASSET_BYTES;
  }

  async _ensureDirectory(directory) {
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const stat = await fs.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new MediaAssetError('Diretório de mídia não é um diretório físico seguro.', 'UNSAFE_STORAGE_PATH', 500);
    const real = await fs.realpath(directory);
    if (path.resolve(real) !== path.resolve(directory)) throw new MediaAssetError('Diretório de mídia contém redirecionamento de caminho.', 'UNSAFE_STORAGE_PATH', 500);
  }

  async saveBuffer({ ownerId, kind, filename, mimeType, buffer }) {
    if (typeof ownerId !== 'string' || !ownerId.trim() || ownerId.length > 160) {
      throw new MediaAssetError('Proprietário do arquivo inválido.');
    }
    if (!Buffer.isBuffer(buffer) || buffer.length < 12 || buffer.length > this.maxBytes) {
      throw new MediaAssetError('Arquivo vazio, inválido ou acima do limite permitido.', 'ASSET_SIZE_INVALID', 413);
    }
    const declared = MIME_TYPES[String(mimeType || '').toLowerCase()];
    const detected = sniffMimeType(buffer);
    if (!declared || !detected || (declared.kind !== kind) || (detected !== mimeType && !(mimeType === 'audio/x-wav' && detected === 'audio/wav'))) {
      throw new MediaAssetError('O conteúdo do arquivo não corresponde ao MIME type e à categoria declarados.');
    }
    const name = safeFilename(filename, declared.extension);
    await this._ensureDirectory(this.root);
    const ownerDir = path.join(this.root, ownerDirectory(ownerId));
    await this._ensureDirectory(ownerDir);
    const assetId = crypto.randomUUID();
    const assetDir = path.join(ownerDir, assetId);
    if (!isInside(this.root, assetDir)) throw new MediaAssetError('Destino do asset fora da raiz permitida.', 'UNSAFE_STORAGE_PATH', 500);
    await fs.mkdir(assetDir, { recursive: false, mode: 0o700 });
    const contentName = `content${declared.extension}`;
    const contentPath = path.join(assetDir, contentName);
    const metadataPath = path.join(assetDir, 'metadata.json');
    const metadata = {
      schemaVersion: 1,
      assetId,
      ownerId,
      kind,
      name,
      mimeType: declared.kind === 'audio' && mimeType === 'audio/x-wav' ? 'audio/wav' : mimeType,
      sizeBytes: buffer.length,
      sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
      storageKey: `${ownerDirectory(ownerId)}/${assetId}/${contentName}`,
      createdAt: new Date().toISOString()
    };
    try {
      const handle = await fs.open(contentPath, 'wx', 0o600);
      try { await handle.writeFile(buffer); await handle.sync(); } finally { await handle.close(); }
      const metaHandle = await fs.open(metadataPath, 'wx', 0o600);
      try { await metaHandle.writeFile(JSON.stringify(metadata, null, 2), 'utf8'); await metaHandle.sync(); } finally { await metaHandle.close(); }
    } catch (error) {
      await fs.rm(assetDir, { recursive: true, force: true });
      throw error;
    }
    return { ...metadata };
  }

  async get(assetId, ownerId) {
    if (typeof ownerId !== 'string' || !ownerId.trim() || typeof assetId !== 'string' ||
        !/^[a-f0-9-]{36}$/i.test(assetId)) return null;
    const ownerDir = path.join(this.root, ownerDirectory(ownerId));
    const assetDir = path.join(ownerDir, assetId);
    if (!isInside(this.root, assetDir)) return null;
    try {
      for (const directory of [this.root, ownerDir, assetDir]) {
        const stat = await fs.lstat(directory);
        if (!stat.isDirectory() || stat.isSymbolicLink()) return null;
        const real = await fs.realpath(directory);
        if (path.resolve(real) !== path.resolve(directory)) return null;
      }
      const metadataPath = path.join(assetDir, 'metadata.json');
      const metadataStat = await fs.lstat(metadataPath);
      if (!metadataStat.isFile() || metadataStat.isSymbolicLink() || metadataStat.size > 16 * 1024) return null;
      const metadata = JSON.parse(await fs.readFile(metadataPath, 'utf8'));
      if (metadata.schemaVersion !== 1 || metadata.assetId !== assetId || metadata.ownerId !== ownerId) return null;
      const contentPath = path.join(assetDir, `content${path.extname(metadata.name).toLowerCase()}`);
      if (!isInside(assetDir, contentPath)) return null;
      const contentStat = await fs.lstat(contentPath);
      if (!contentStat.isFile() || contentStat.isSymbolicLink() || contentStat.size !== metadata.sizeBytes) return null;
      return { ...metadata, filePath: contentPath };
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
      throw error;
    }
  }

  async readBuffer(assetId, ownerId) {
    const asset = await this.get(assetId, ownerId);
    if (!asset) return null;
    const buffer = await fs.readFile(asset.filePath);
    if (buffer.length !== asset.sizeBytes || crypto.createHash('sha256').update(buffer).digest('hex') !== asset.sha256) {
      throw new MediaAssetError('Integridade do asset não confere.', 'ASSET_INTEGRITY_FAILED', 500);
    }
    return { asset, buffer };
  }

  async list(ownerId, limit = 100) {
    if (typeof ownerId !== 'string' || !ownerId.trim()) return [];
    const ownerDir = path.join(this.root, ownerDirectory(ownerId));
    try {
      const stat = await fs.lstat(ownerDir);
      if (!stat.isDirectory() || stat.isSymbolicLink()) return [];
      const entries = await fs.readdir(ownerDir, { withFileTypes: true });
      const assets = [];
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
        const asset = await this.get(entry.name, ownerId);
        if (asset) {
          const { filePath, ...publicAsset } = asset;
          assets.push(publicAsset);
        }
        if (assets.length >= Math.min(Math.max(limit, 1), 100)) break;
      }
      return assets.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }
}

module.exports = { MediaAssetStore, MediaAssetError, MAX_ASSET_BYTES, sniffMimeType };
