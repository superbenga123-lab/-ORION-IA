'use strict';

const { OUTPUT_KINDS } = require('../../03-MOTOR-IA/freebeat-workflows/contracts/task-result-schema.cjs');

class MediaProviderError extends Error {
  constructor(message, code = 'MEDIA_PROVIDER_ERROR', options = {}) {
    super(message);
    this.name = 'MediaProviderError';
    this.code = code;
    this.status = Number.isInteger(options.status) ? options.status : 502;
    this.retryable = options.retryable === true;
  }
}

function normalizeProviderOutputs(value, expectedKind) {
  const outputs = Array.isArray(value) ? value : value && Array.isArray(value.outputs) ? value.outputs : null;
  if (!outputs || outputs.length < 1 || outputs.length > 32) {
    throw new MediaProviderError('O provedor não retornou saídas válidas.', 'INVALID_PROVIDER_OUTPUT');
  }
  return outputs.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new MediaProviderError('O provedor retornou uma saída malformada.', 'INVALID_PROVIDER_OUTPUT');
    }
    const kind = typeof item.kind === 'string' ? item.kind : expectedKind;
    if (!OUTPUT_KINDS.includes(kind) || kind !== expectedKind) {
      throw new MediaProviderError('O tipo de saída do provedor não corresponde à operação.', 'INVALID_PROVIDER_OUTPUT');
    }
    if (typeof item.storageKey !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,511}$/.test(item.storageKey) ||
        item.storageKey.split('/').some(part => !part || part === '.' || part === '..') ||
        !/^[a-f0-9-]{36}$/i.test(String(item.assetId || ''))) {
      throw new MediaProviderError('O provedor deve entregar um asset já ingerido no armazenamento gerenciado.', 'INVALID_PROVIDER_OUTPUT');
    }
    if (typeof item.name !== 'string' || !item.name.trim() || typeof item.mimeType !== 'string' || !item.mimeType.trim()) {
      throw new MediaProviderError('Metadados da saída do provedor estão incompletos.', 'INVALID_PROVIDER_OUTPUT');
    }
    const result = {
      id: typeof item.id === 'string' ? item.id : item.storageKey,
      assetId: item.assetId,
      kind,
      name: item.name.slice(0, 200),
      mimeType: item.mimeType.slice(0, 120),
      storageKey: item.storageKey
    };
    if (typeof item.assetId === 'string') result.assetId = item.assetId;
    if (Number.isSafeInteger(item.sizeBytes) && item.sizeBytes >= 0) result.sizeBytes = item.sizeBytes;
    if (typeof item.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(item.sha256)) result.sha256 = item.sha256.toLowerCase();
    if (item.simulated === true) result.simulated = true;
    return result;
  });
}

function createMediaProvidersAdapter(options = {}) {
  const providers = options.providers || {};
  if (!providers || typeof providers !== 'object' || Array.isArray(providers)) {
    throw new TypeError('Registro de adaptadores de mídia inválido.');
  }

  async function invoke(group, payload, context, expectedKind) {
    const adapter = providers[group];
    if (!adapter || typeof adapter.generate !== 'function') {
      throw new MediaProviderError(`Nenhum adaptador de ${group} foi configurado.`, 'MEDIA_PROVIDER_NOT_CONFIGURED', { status: 503 });
    }
    try {
      const result = await adapter.generate(payload, context);
      return normalizeProviderOutputs(result, expectedKind);
    } catch (error) {
      if (error instanceof MediaProviderError) throw error;
      const wrapped = new MediaProviderError('O provedor de mídia não concluiu a operação.', 'MEDIA_PROVIDER_FAILED', {
        status: Number.isInteger(error?.status) ? error.status : 502,
        retryable: error?.retryable === true
      });
      throw wrapped;
    }
  }

  return Object.freeze({
    generateMusic: (payload, context) => invoke('music', payload, context, 'audio'),
    generateImage: (payload, context) => invoke('image', payload, context, 'image'),
    generateVideo: (payload, context) => invoke('video', payload, context, 'video')
  });
}

module.exports = { MediaProviderError, normalizeProviderOutputs, createMediaProvidersAdapter };
