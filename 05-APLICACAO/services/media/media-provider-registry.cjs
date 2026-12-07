'use strict';

const { MEDIA_JOB_TYPES, isPlainObject } = require('./media-contracts.cjs');

class MediaProviderRegistryError extends Error {
  constructor(code, message, status = 503) {
    super(message);
    this.name = 'MediaProviderRegistryError';
    this.code = code;
    this.status = status;
  }
}

function createMediaProviderRegistry(initialAdapters = []) {
  const adapters = new Map();

  function register(adapter) {
    if (!isPlainObject(adapter) || typeof adapter.id !== 'string' ||
        !/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(adapter.id) ||
        !Array.isArray(adapter.jobTypes) || adapter.jobTypes.length === 0 ||
        adapter.jobTypes.some(type => !MEDIA_JOB_TYPES.includes(type)) ||
        typeof adapter.execute !== 'function') {
      throw new TypeError('Adaptador de mídia inválido.');
    }
    if (adapters.has(adapter.id)) throw new Error('Adaptador já registrado: ' + adapter.id);
    const normalized = Object.freeze({
      id: adapter.id,
      name: typeof adapter.name === 'string' ? adapter.name.slice(0, 100) : adapter.id,
      jobTypes: Object.freeze([...new Set(adapter.jobTypes)]),
      capabilities: Object.freeze(Array.isArray(adapter.capabilities) ? adapter.capabilities.filter(x => typeof x === 'string').slice(0, 40) : []),
      models: Object.freeze(Array.isArray(adapter.models) ? adapter.models.filter(x => typeof x === 'string').slice(0, 100) : []),
      requiresApproval: adapter.requiresApproval !== false,
      estimateCost: typeof adapter.estimateCost === 'function' ? adapter.estimateCost : async () => null,
      execute: adapter.execute
    });
    adapters.set(normalized.id, normalized);
    return normalized.id;
  }

  function resolve(jobType, preferredProviderId = null) {
    if (!MEDIA_JOB_TYPES.includes(jobType)) {
      throw new MediaProviderRegistryError('UNSUPPORTED_JOB_TYPE', 'Tipo de tarefa não suportado.', 400);
    }
    if (preferredProviderId) {
      const selected = adapters.get(preferredProviderId);
      if (selected && selected.jobTypes.includes(jobType)) return selected;
      throw new MediaProviderRegistryError('PROVIDER_NOT_AVAILABLE', 'O provedor selecionado não oferece esta capacidade.');
    }
    const adapter = [...adapters.values()].find(item => item.jobTypes.includes(jobType));
    if (!adapter) {
      throw new MediaProviderRegistryError('PROVIDER_NOT_CONFIGURED', 'Nenhum adaptador homologado está configurado para esta operação.');
    }
    return adapter;
  }

  function list() {
    return [...adapters.values()].map(adapter => ({
      id: adapter.id,
      name: adapter.name,
      jobTypes: [...adapter.jobTypes],
      capabilities: [...adapter.capabilities],
      models: [...adapter.models],
      requiresApproval: adapter.requiresApproval
    }));
  }

  for (const adapter of initialAdapters) register(adapter);
  return Object.freeze({ register, resolve, list });
}

module.exports = { createMediaProviderRegistry, MediaProviderRegistryError };
