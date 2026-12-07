'use strict';

// SceneMediaService — associa midia real a cada cena do storyboard.
//
// O usuario escolhe uma pasta com clipes/imagens na ordem das cenas. O servico
// valida extensao, importa pelo MediaAssetStore (hash/dedupe) e grava o mapa
// `sceneId -> assetId` em `artifacts/scene-media.json`. Nenhum caminho absoluto
// e exposto: o render resolve o binario internamente.
//
// Regras:
//  - e preciso pelo menos um arquivo por cena;
//  - arquivos extras sao ignorados com aviso, nunca reaproveitados em loop;
//  - a ordem e natural (cena-2 antes de cena-10);
//  - a pasta e lida apenas no nivel raiz.

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const { fail, isPlainObject, safeErrorMessage } = require('./validation.cjs');

const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'webm', 'mkv', 'm4v']);
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp']);
const SCENE_MEDIA_FILE = 'scene-media.json';

function naturalCompare(left, right) {
  return String(left).localeCompare(String(right), 'pt-BR', { numeric: true, sensitivity: 'base' });
}

async function listSceneFolder(folderPath) {
  if (typeof folderPath !== 'string' || !folderPath.trim()) fail('Pasta de cenas ausente.', 'INVALID_PATH');
  let realPath;
  try {
    realPath = fs.realpathSync.native(folderPath);
  } catch {
    fail('Pasta de cenas nao encontrada.', 'SCENE_FOLDER_NOT_FOUND');
  }
  let stat;
  try {
    stat = await fsp.stat(realPath);
  } catch {
    fail('Pasta de cenas nao pode ser lida.', 'SCENE_FOLDER_NOT_FOUND');
  }
  if (!stat.isDirectory()) fail('Selecione uma pasta com os clipes das cenas.', 'NOT_A_DIRECTORY');
  const entries = await fsp.readdir(realPath, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const extension = path.extname(entry.name).slice(1).toLowerCase();
    const kind = VIDEO_EXTENSIONS.has(extension) ? 'video' : IMAGE_EXTENSIONS.has(extension) ? 'image' : null;
    if (!kind) continue;
    files.push({
      name: entry.name,
      path: path.join(realPath, entry.name),
      extension,
      kind
    });
  }
  files.sort((left, right) => naturalCompare(left.name, right.name));
  if (!files.length) {
    fail('A pasta nao contem clipes de video ou imagens suportados (mp4, mov, webm, mkv, png, jpg, webp).', 'SCENE_FOLDER_EMPTY');
  }
  return { realPath, files };
}

class SceneMediaService {
  constructor(options = {}) {
    if (!options || typeof options.store !== 'object' || !options.store) {
      throw new Error('SceneMediaService exige store JSON.');
    }
    if (typeof options.root !== 'string' || !path.isAbsolute(options.root)) {
      throw new Error('SceneMediaService exige raiz absoluta.');
    }
    this.store = options.store;
    this.root = path.resolve(options.root);
    this.projects = options.projects;
    this.assets = options.assets;
    this.getStoryboard = typeof options.getStoryboard === 'function' ? options.getStoryboard : null;
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.now = typeof options.now === 'function' ? options.now : () => new Date();
  }

  _file(projectId) {
    return path.join(this.root, 'projects', projectId, 'artifacts', SCENE_MEDIA_FILE);
  }

  get(projectId) {
    if (this.projects && typeof this.projects.require === 'function') this.projects.require(projectId);
    const raw = this.store.read(this._file(projectId), null);
    if (!isPlainObject(raw) || raw.projectId !== projectId || !isPlainObject(raw.mapping)) return null;
    return raw;
  }

  async attachFolder(projectId, folderPath) {
    if (this.projects && typeof this.projects.require === 'function') this.projects.require(projectId);
    if (!this.getStoryboard) fail('Storyboard indisponivel para associar cenas.', 'STORYBOARD_NOT_FOUND');
    const storyboardArtifact = this.getStoryboard(projectId);
    const scenes = storyboardArtifact && storyboardArtifact.storyboard && Array.isArray(storyboardArtifact.storyboard.scenes)
      ? storyboardArtifact.storyboard.scenes
      : [];
    if (!scenes.length) fail('Planeje o storyboard antes de anexar as cenas.', 'STORYBOARD_NOT_FOUND');

    const folder = await listSceneFolder(folderPath);
    if (folder.files.length < scenes.length) {
      fail(
        'A pasta tem ' + folder.files.length + ' arquivo(s) para ' + scenes.length + ' cenas. Faltam ' + (scenes.length - folder.files.length) + '.',
        'SCENE_COUNT_MISMATCH',
        { files: folder.files.length, scenes: scenes.length }
      );
    }

    const mapping = {};
    const imported = [];
    const failures = [];
    for (let index = 0; index < scenes.length; index += 1) {
      const scene = scenes[index];
      const file = folder.files[index];
      try {
        const asset = await this.assets.importFromFile(projectId, file.path);
        mapping[scene.id] = asset.assetId;
        imported.push({
          sceneId: scene.id,
          assetId: asset.assetId,
          kind: asset.kind,
          name: file.name,
          durationSec: asset.durationSec,
          width: asset.width,
          height: asset.height
        });
      } catch (error) {
        failures.push({ sceneId: scene.id, file: file.name, code: error.code || 'IMPORT_FAILED', message: safeErrorMessage(error) });
      }
    }
    if (failures.length) {
      fail(
        'Nao foi possivel importar ' + failures.length + ' cena(s): ' + failures.map((item) => item.file).join(', '),
        'SCENE_IMPORT_FAILED',
        { failures }
      );
    }

    const extra = folder.files.slice(scenes.length).map((file) => file.name);
    const record = {
      schemaVersion: 1,
      projectId,
      mapping,
      assets: imported,
      folderName: path.basename(folder.realPath),
      extraFiles: extra,
      warnings: extra.length ? [extra.length + ' arquivo(s) extra(s) foram ignorados: ' + extra.slice(0, 8).join(', ')] : [],
      attachedAt: this.now().toISOString()
    };
    this.store.write(this._file(projectId), record);
    this.logger('media: ' + imported.length + ' cena(s) associadas ao projeto ' + projectId);
    return record;
  }

  // Resolve o mapa para caminhos reais validados pelo MediaAssetStore.
  resolveSources(projectId) {
    const record = this.get(projectId);
    if (!record) return null;
    const sources = {};
    for (const [sceneId, assetId] of Object.entries(record.mapping)) {
      const asset = this.assets.require(assetId);
      sources[sceneId] = {
        path: this.assets.resolvePath(assetId),
        kind: asset.kind === 'image' ? 'image' : 'video',
        assetId
      };
    }
    return sources;
  }
}

function createSceneMediaService(options = {}) {
  return new SceneMediaService(options);
}

module.exports = {
  SceneMediaService,
  createSceneMediaService,
  listSceneFolder,
  SCENE_MEDIA_FILE,
  VIDEO_EXTENSIONS,
  IMAGE_EXTENSIONS
};
