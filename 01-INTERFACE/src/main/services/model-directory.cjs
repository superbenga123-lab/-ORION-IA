'use strict';

// Etapa 5 — validacao de diretorio de modelos locais.
// Nenhuma pasta e criada aqui: o diretorio precisa existir, ser um diretorio
// real, lexical e fisicamente confinado a raiz autorizada, e nao pode ser
// symlink/junction. A troca so persiste uma preferencia e passa a valer no
// proximo inicio, sem mexer no servidor em execucao.

const fs = require('node:fs');
const path = require('node:path');

const MAX_PATH_LENGTH = 1000;

function invalid(reason) {
  return Object.freeze({ valid: false, reason: String(reason).slice(0, 300) });
}

function relativeInside(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  if (relative === '' || relative === '.') return '';
  if (relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative)) return null;
  return relative.split(path.sep).join('/');
}

function validateModelsDirectory(candidate, options = {}) {
  if (typeof candidate !== 'string' || !candidate.trim() || candidate.length > MAX_PATH_LENGTH) {
    return invalid('Caminho da pasta de modelos invalido.');
  }
  if (candidate.includes('\0') || !path.isAbsolute(candidate)) {
    return invalid('Informe um caminho absoluto dentro da raiz autorizada.');
  }
  if (typeof options.root !== 'string' || !path.isAbsolute(options.root)) {
    return invalid('Raiz autorizada indisponivel.');
  }
  const resolved = path.resolve(candidate.trim());
  const additionalRoots = options.allowedRoots === undefined ? [] : options.allowedRoots;
  if (!Array.isArray(additionalRoots) ||
      additionalRoots.some(root => typeof root !== 'string' || !path.isAbsolute(root))) {
    return invalid('Raizes adicionais de modelos invalidas.');
  }
  const roots = [options.root, ...additionalRoots].map(root => path.resolve(root));
  const lexicalRoot = roots.find(root => relativeInside(root, resolved) !== null);
  if (!lexicalRoot) return invalid('A pasta de modelos precisa estar dentro de uma raiz autorizada.');

  try {
    const stats = fs.lstatSync(resolved);
    if (!stats.isDirectory() || stats.isSymbolicLink()) {
      return invalid('A pasta de modelos deve ser um diretorio real, sem links simbolicos.');
    }
    const real = fs.realpathSync(resolved);
    const realRelative = relativeInside(fs.realpathSync(lexicalRoot), real);
    if (realRelative === null) return invalid('O destino real da pasta esta fora da raiz autorizada.');
    return Object.freeze({
      valid: true,
      path: resolved,
      relative: realRelative,
      reason: ''
    });
  } catch (error) {
    return invalid('Nao foi possivel validar a pasta de modelos: ' + error.message);
  }
}

function resolveConfiguredModelsDirectory(options = {}) {
  const fallback = typeof options.defaultDir === 'string' && path.isAbsolute(options.defaultDir)
    ? path.resolve(options.defaultDir) : null;
  if (!fallback) throw new Error('Diretorio padrao de modelos invalido.');
  const configured = typeof options.configured === 'string' && options.configured.trim()
    ? options.configured.trim() : null;
  if (!configured) return Object.freeze({ path: fallback, configured: false, warning: '' });
  // A preferencia e gravada como caminho relativo a raiz do perfil. Caminhos
  // absolutos legados continuam aceitos, mas ainda precisam passar pelo mesmo
  // confinamento antes de substituir o diretorio padrao.
  const configuredPath = path.isAbsolute(configured)
    ? path.resolve(configured)
    : (path.isAbsolute(options.root) ? path.resolve(options.root, configured) : configured);
  const validated = validateModelsDirectory(configuredPath, {
    root: options.root,
    allowedRoots: options.allowedRoots
  });
  if (!validated.valid) {
    const warning = 'Pasta de modelos configurada rejeitada; usando o diretorio padrao: ' + validated.reason;
    if (typeof options.logger === 'function') options.logger(warning);
    return Object.freeze({ path: fallback, configured: false, warning });
  }
  return Object.freeze({ path: validated.path, configured: true, warning: '' });
}

function publicDirectoryView(validated, root) {
  if (!validated || validated.valid !== true) {
    return Object.freeze({ valid: false, relative: '', reason: validated?.reason || 'Pasta invalida.' });
  }
  const relative = typeof validated.relative === 'string'
    ? validated.relative
    : relativeInside(root, validated.path);
  return Object.freeze({ valid: true, relative: relative || '', reason: '' });
}

module.exports = { validateModelsDirectory, resolveConfiguredModelsDirectory, publicDirectoryView };
