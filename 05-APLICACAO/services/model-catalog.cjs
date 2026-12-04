'use strict';

const fs = require('node:fs');
const path = require('node:path');

function inside(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === '' ||
    (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

class ModelCatalog {
  constructor(options = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options) ||
        typeof options.root !== 'string' || !path.isAbsolute(options.root) ||
        typeof options.modelsDir !== 'string' || !path.isAbsolute(options.modelsDir) ||
        typeof options.defaultModelId !== 'string' || !options.defaultModelId.trim() ||
        typeof options.readPreferences !== 'function' ||
        (options.allowedRoots !== undefined &&
          (!Array.isArray(options.allowedRoots) ||
            options.allowedRoots.some(root => typeof root !== 'string' || !path.isAbsolute(root))))) {
      throw new Error('Catalogo de modelos invalido.');
    }
    this.root = path.resolve(options.root);
    this.modelsDir = path.resolve(options.modelsDir);
    this.allowedRoots = [
      this.root,
      ...(options.allowedRoots || []).map(root => path.resolve(root))
    ];
    this.defaultModelId = options.defaultModelId;
    this.readPreferences = options.readPreferences;
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    if (!this.allowedRoots.some(root => inside(root, this.modelsDir))) {
      throw new Error('Modelos fora do repositorio autorizado.');
    }
  }

  scan() {
    if (!fs.existsSync(this.modelsDir)) return [];
    const authorizedRoot = this.allowedRoots.find(root => inside(root, this.modelsDir));
    if (!authorizedRoot) throw new Error('Modelos fora do repositorio autorizado.');
    const authorizedRootReal = fs.realpathSync(authorizedRoot);
    const rootReal = fs.realpathSync(this.modelsDir);
    if (!inside(authorizedRootReal, rootReal)) {
      throw new Error('Diretorio real de modelos fora do repositorio.');
    }
    const found = [];

    const walk = directory => {
      let entries;
      try {
        entries = fs.readdirSync(directory, { withFileTypes: true });
      } catch (error) {
        this.logger('Falha ao listar modelos em ' + directory + ': ' + error.message);
        return;
      }
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          walk(fullPath);
          continue;
        }
        if (!entry.isFile() || path.extname(entry.name).toLowerCase() !== '.gguf') continue;
        try {
          const realPath = fs.realpathSync(fullPath);
          if (!inside(rootReal, realPath)) continue;
          const stat = fs.statSync(realPath);
          if (!stat.isFile() || stat.size <= 0) continue;
          const relativePath = path.relative(rootReal, realPath).split(path.sep).join('/');
          found.push({
            id: relativePath,
            name: path.basename(entry.name, path.extname(entry.name)),
            fileName: entry.name,
            fullPath: realPath,
            sizeBytes: stat.size
          });
        } catch (error) {
          this.logger('Modelo ignorado ' + fullPath + ': ' + error.message);
        }
      }
    };

    walk(rootReal);
    return found.sort((left, right) => left.id.localeCompare(right.id, 'pt-BR'));
  }

  resolve(modelId) {
    if (typeof modelId !== 'string' || !modelId.trim()) throw new Error('Identificador do modelo vazio.');
    const normalized = modelId.replace(/\\/g, '/').replace(/^\/+/, '');
    if (normalized.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new Error('Caminho de modelo invalido.');
    }
    const model = this.scan().find(item => item.id.toLowerCase() === normalized.toLowerCase());
    if (!model) throw new Error('O arquivo GGUF nao existe mais na pasta de modelos. Atualize o catalogo.');
    return model;
  }

  selected() {
    const preferences = this.readPreferences();
    const requested = typeof preferences?.selectedModelId === 'string'
      ? preferences.selectedModelId
      : this.defaultModelId;
    try {
      return this.resolve(requested);
    } catch {
      const models = this.scan();
      const fallback = models.find(item => item.id.toLowerCase() === this.defaultModelId.toLowerCase()) || models[0];
      if (!fallback) throw new Error('Nenhum modelo GGUF disponivel em 02-MODELOS.');
      return fallback;
    }
  }

  catalog(activeModelPath = null) {
    const models = this.scan();
    const selected = this.selected();
    return {
      models: models.map(item => ({
        id: item.id,
        name: item.name,
        fileName: item.fileName,
        sizeBytes: item.sizeBytes
      })),
      selectedModelId: selected.id,
      activeModelId: activeModelPath
        ? (models.find(item => item.fullPath.toLowerCase() === activeModelPath.toLowerCase()) || {}).id || null
        : null
    };
  }
}

module.exports = { ModelCatalog };
