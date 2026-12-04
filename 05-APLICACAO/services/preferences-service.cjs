'use strict';

const VALID_FONT_SCALES = [1, 1.125, 1.25, 1.375];
const EFFORTS = ['leve', 'equilibrado', 'forte', 'maximo'];
const PROVIDERS = ['local', 'nvidia'];
const NIM_MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,199}$/;

class PreferencesService {
  constructor(options = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options) ||
        typeof options.file !== 'string' || !options.file.trim() ||
        typeof options.loadJson !== 'function' || typeof options.saveJson !== 'function' ||
        !options.modelCatalog || typeof options.modelCatalog.resolve !== 'function' ||
        typeof options.modelCatalog.selected !== 'function' ||
        !options.agentRegistry || typeof options.agentRegistry.list !== 'function') {
      throw new Error('Preferencias invalidas.');
    }
    this.file = options.file;
    this.loadJson = options.loadJson;
    this.saveJson = options.saveJson;
    this.modelCatalog = options.modelCatalog;
    this.agentRegistry = options.agentRegistry;
  }

  get() {
    return this.loadJson(this.file, {});
  }

  update(patch = {}) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Preferencias invalidas.');
    const previous = this.get();
    const enabledAgents = this.agentRegistry.list().filter(item => item.enabled);
    const previousAgent = enabledAgents.find(item => item.id === previous.selectedAgentId) ||
      enabledAgents.find(item => item.id === 'geral');

    // ID GGUF e ID NIM são domínios distintos: cada um é validado no seu
    // catálogo e nunca substitui o outro. selectedModelId é mantido como
    // compatibilidade com o contrato legado do modelo local.
    let localModelId;
    if (typeof patch.localModelId === 'string') {
      localModelId = this.modelCatalog.resolve(patch.localModelId).id;
    } else if (typeof patch.selectedModelId === 'string') {
      localModelId = this.modelCatalog.resolve(patch.selectedModelId).id;
    } else {
      try {
        localModelId = this.modelCatalog.resolve(previous.localModelId || previous.selectedModelId || this.modelCatalog.defaultModelId).id;
      } catch {
        localModelId = this.modelCatalog.selected().id;
      }
    }
    const selectedModelId = localModelId;

    let nvidiaModelId = typeof previous.nvidiaModelId === 'string' ? previous.nvidiaModelId : '';
    if (typeof patch.nvidiaModelId === 'string') {
      const candidate = patch.nvidiaModelId.trim();
      if (candidate && !NIM_MODEL_ID.test(candidate)) throw new Error('Identificador de modelo NIM invalido.');
      nvidiaModelId = candidate;
    }

    const activeProviderId = PROVIDERS.includes(patch.activeProviderId)
      ? patch.activeProviderId
      : (PROVIDERS.includes(previous.activeProviderId) ? previous.activeProviderId : 'local');

    let selectedAgentId = previousAgent ? previousAgent.id : 'geral';
    if (typeof patch.selectedAgentId === 'string') {
      const chosen = enabledAgents.find(item => item.id === patch.selectedAgentId);
      if (!chosen) throw new Error('O agente selecionado nao existe ou esta desativado.');
      selectedAgentId = chosen.id;
    }

    const next = {
      ...previous,
      fontScale: patch.fontScale !== undefined
        ? (VALID_FONT_SCALES.includes(Number(patch.fontScale)) ? Number(patch.fontScale) : 1.125)
        : (VALID_FONT_SCALES.includes(Number(previous.fontScale)) ? Number(previous.fontScale) : 1.125),
      highContrast: patch.highContrast !== undefined
        ? Boolean(patch.highContrast)
        : Boolean(previous.highContrast),
      confirmReadTools: true,
      activeProviderId,
      selectedModelId,
      localModelId,
      nvidiaModelId,
      selectedAgentId,
      effort: EFFORTS.includes(patch.effort) ? patch.effort : (EFFORTS.includes(previous.effort) ? previous.effort : 'equilibrado')
    };
    this.saveJson(this.file, next);
    return next;
  }
}

module.exports = { PreferencesService };
