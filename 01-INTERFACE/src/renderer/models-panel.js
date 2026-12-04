'use strict';

// Etapa 5 — painel aditivo de modelos locais. Toda informacao vem do status
// real ou de canais validados no processo principal. Recursos sem backend
// ficam desabilitados pela flag; nenhum dado e inventado.

function parseModelLabel(value) {
  const text = String(value || '');
  const fileName = text.split(/[\\/]/).pop();
  const match = fileName.match(/[Qq][0-9][A-Za-z0-9_]*/);
  return Object.freeze({
    format: /\.gguf$/i.test(fileName) ? 'GGUF' : '',
    quantization: match ? match[0].toUpperCase() : '',
    family: fileName.replace(/\.gguf$/i, '').split(/[-_]/)[0].slice(0, 40)
  });
}

function filterModels(models, query) {
  const term = String(query || '').trim().toLocaleLowerCase('pt-BR');
  const list = Array.isArray(models) ? models.filter((item) => item && typeof item.id === 'string') : [];
  if (!term) return list.slice();
  return list.filter((item) => {
    const label = parseModelLabel(item.name || item.fileName || item.id);
    return [item.id, item.name, item.fileName, label.quantization, label.family]
      .some((value) => String(value || '').toLocaleLowerCase('pt-BR').includes(term));
  });
}

function instancesToView(status = {}) {
  const loaded = String(status.loadedModelId || '');
  const connected = status.connected === true;
  if (!loaded || !connected) return Object.freeze([]);
  return Object.freeze([Object.freeze({
    id: loaded.slice(0, 200),
    state: String(status.localState || status.localApi?.state || 'running').slice(0, 40),
    owned: status.serverOwnedByApp === true
  })]);
}

function apiToView(status = {}) {
  const api = status.localApi && typeof status.localApi === 'object' ? status.localApi : {};
  const operations = Array.isArray(api.operations) ? api.operations : [];
  return Object.freeze({
    active: status.connected === true && status.mode !== 'cloud',
    state: String(api.state || status.localState || 'indefinido').slice(0, 40),
    baseUrl: String(api.baseUrl || '').slice(0, 200),
    port: Number(api.port || status.port || 0),
    logPath: String(api.logPath || status.serverLog || '').slice(0, 500),
    redaction: api.redaction === true,
    logLevel: String(api.logLevel || 'padrao do motor').slice(0, 80),
    operations: Object.freeze(operations.map((item) => String(item).slice(0, 80)))
  });
}

function engineToView(status = {}) {
  const engine = status.engine && typeof status.engine === 'object' ? status.engine : {};
  return Object.freeze({
    name: String(engine.name || 'llama.cpp').slice(0, 60),
    binary: String(engine.binary || '').slice(0, 160),
    available: engine.available === true,
    format: String(engine.format || 'gguf').slice(0, 20),
    context: Number(engine.context || status.context || 0),
    gpuLayers: Number(engine.gpuLayers || 0),
    mode: String(status.mode || 'local').slice(0, 20),
    metricsAvailable: engine.metricsAvailable === true
  });
}

function featureStates(features = {}) {
  return Object.freeze({
    localModelLibrary: features.localModelLibrary === true,
    localModelDirectory: features.localModelDirectory === true,
    localModelUnload: features.localModelUnload === true,
    localApiInspection: features.localApiInspection === true,
    localEngineInspection: features.localEngineInspection === true,
    remoteModelCatalog: features.remoteModelCatalog === true,
    remoteModelSearch: features.remoteModelSearch === true,
    modelDownload: features.modelDownload === true,
    multipleLocalInstances: features.multipleLocalInstances === true,
    hotSwap: features.hotSwap === true,
    autoFitContext: features.autoFitContext === true,
    memoryProfiles: features.memoryProfiles === true,
    gpuOffload: features.gpuOffload === true,
    runtimeMetrics: features.runtimeMetrics === true,
    extendedV1Api: features.extendedV1Api === true,
    engineLogLevel: features.engineLogLevel === true
  });
}

function createModelsPanelController({ bridge, elements, getStatus = () => ({}), getFeatures = () => ({}), notify = () => {}, onChanged = () => {}, dom = globalThis.document }) {
  if (!bridge || !elements || !elements.library) throw new Error('Controlador de modelos invalido.');
  let query = '';
  let selectedId = '';

  function write(element, text) {
    if (element) element.textContent = String(text);
  }

  function setDisabled(element, disabled, reason) {
    if (!element) return;
    element.disabled = disabled === true;
    element.setAttribute('aria-disabled', String(disabled === true));
    if (disabled === true && reason) element.title = reason;
  }

  function applyFlags() {
    const flags = featureStates(getFeatures());
    const bindings = [
      ['remoteSearchInput', flags.remoteModelSearch, 'Busca remota de GGUF indisponivel: o catalogo local le apenas 02-MODELOS.'],
      ['remoteSearchBtn', flags.remoteModelSearch, 'Nao ha catalogo remoto ou download configurado neste runtime.'],
      ['modelDownloadBtn', flags.modelDownload, 'Download de modelos nao existe neste runtime; adicione arquivos GGUF a pasta de modelos.'],
      ['autoFitToggle', flags.autoFitContext, 'AutoFit indisponivel: o motor usa --ctx-size fixo informado no status.'],
      ['memoryProfileSelect', flags.memoryProfiles, 'Perfis de memoria indisponiveis: o servidor usa parametros fixos e nao expoe VRAM.'],
      ['gpuLayersInput', flags.gpuOffload, 'Offload de GPU indisponivel: o runtime inicia com --n-gpu-layers 0.'],
      ['runtimeMetricsToggle', flags.runtimeMetrics, 'Metricas de processo indisponiveis: nenhum provider de metricas e injetado.'],
      ['engineLogLevelSelect', flags.engineLogLevel, 'Nivel de log do motor nao e configuravel pela interface; use LLAMA_ARG_LOG_VERBOSITY no ambiente.'],
      ['extendedApiToggle', flags.extendedV1Api, 'A API local so permite /health, /tools, /v1/models e /v1/chat/completions.'],
      ['instanceCountInput', flags.multipleLocalInstances, 'Este runtime suporta uma unica instancia local.'],
      ['hotSwapToggle', flags.hotSwap, 'Hot-swap indisponivel: troca de modelo encerra e reinicia o servidor com validacao.']
    ];
    for (const [key, enabled, reason] of bindings) setDisabled(elements[key], !enabled, reason);
    setDisabled(elements.libraryFilter, !flags.localModelLibrary, 'Biblioteca local indisponivel neste runtime.');
    setDisabled(elements.chooseDirectoryBtn, !flags.localModelDirectory, 'Troca de pasta de modelos indisponivel neste runtime.');
    setDisabled(elements.validateDirectoryBtn, !flags.localModelDirectory, 'Validacao de pasta de modelos indisponivel neste runtime.');
    setDisabled(elements.setDirectoryBtn, !flags.localModelDirectory, 'Troca de pasta de modelos indisponivel neste runtime.');
    setDisabled(elements.unloadBtn, !flags.localModelUnload, 'Descarregamento de instancia indisponivel neste runtime.');
    setDisabled(elements.openLogBtn, !flags.localApiInspection, 'Inspecao da API local indisponivel neste runtime.');
    setDisabled(elements.engineLocalBtn, !flags.localEngineInspection, 'Controle do motor indisponivel neste runtime.');
  }

  function renderLibrary(models = [], currentId = '', filter = '') {
    query = String(filter || '');
    selectedId = String(currentId || '');
    const rows = filterModels(models, query);
    elements.library.replaceChildren();
    if (!rows.length) {
      const empty = dom.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = query
        ? 'Nenhum GGUF local corresponde ao filtro.'
        : 'Nenhum GGUF nao vazio foi detectado na pasta de modelos.';
      elements.library.appendChild(empty);
      write(elements.libraryStatus, `${rows.length} modelo(s) exibido(s).`);
      return rows;
    }
    for (const model of rows) {
      const card = dom.createElement('div');
      card.className = 'model-entry';

      const main = dom.createElement('div');
      main.className = 'model-entry-main';
      const title = dom.createElement('strong');
      title.textContent = String(model.name || model.fileName || model.id).slice(0, 160);
      const detail = dom.createElement('small');
      const label = parseModelLabel(model.name || model.fileName || model.id);
      detail.textContent = [label.format || 'GGUF', label.quantization ? `quantizacao ${label.quantization}` : 'quantizacao nao informada',
        `${Number(model.sizeBytes || 0)} bytes`].join(' · ');
      main.append(title, detail);

      const button = dom.createElement('button');
      button.type = 'button';
      button.className = 'action-button secondary';
      button.textContent = model.id === selectedId ? 'Em uso' : 'Usar modelo';
      button.disabled = model.id === selectedId;
      button.addEventListener('click', async () => {
        try {
          const result = await bridge.selectModel(model.id);
          if (result === false) return false;
          notify('Modelo local carregado.');
          onChanged(result);
          return true;
        } catch (error) {
          notify(`Falha ao carregar modelo: ${error.message}`, 8000);
          return false;
        }
      });
      card.append(main, button);
      elements.library.appendChild(card);
    }
    write(elements.libraryStatus, `${rows.length} modelo(s) exibido(s).`);
    return rows;
  }

  function renderInstances(status) {
    const rows = instancesToView(status);
    if (!elements.instances) return rows;
    elements.instances.replaceChildren();
    if (!rows.length) {
      const empty = dom.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'Nenhuma instancia local carregada.';
      elements.instances.appendChild(empty);
    }
    for (const row of rows) {
      const entry = dom.createElement('div');
      entry.className = 'control-entry';
      const label = dom.createElement('strong');
      label.textContent = row.id;
      const value = dom.createElement('span');
      value.className = 'session-badge' + (row.owned ? '' : ' archived');
      value.textContent = `${row.state}${row.owned ? '' : ' (externa)'}`;
      entry.append(label, value);
      elements.instances.appendChild(entry);
    }
    const cloudActive = status?.mode === 'cloud' || status?.localStoppedForCloud === true;
    const canUnload = rows.length > 0 && rows[0].owned && !cloudActive;
    setDisabled(elements.unloadBtn, !canUnload, cloudActive
      ? 'O servidor local ja foi suspenso no modo nuvem.'
      : 'So e possivel descarregar uma instancia iniciada por esta aplicacao.');
    write(elements.instanceState, rows.length
      ? `${rows.length} instancia ativa · ${rows[0].state}`
      : '0 instancias ativas');
    return rows;
  }

  function renderApi(status) {
    const view = apiToView(status);
    if (elements.apiState) elements.apiState.textContent = view.active
      ? `API /v1 ativa · ${view.state} · porta ${view.port}`
      : `API /v1 parada · ${view.state}`;
    if (elements.apiBaseUrl && dom.activeElement !== elements.apiBaseUrl) elements.apiBaseUrl.value = view.baseUrl;
    if (elements.apiPort && dom.activeElement !== elements.apiPort) elements.apiPort.value = String(view.port || '');
    if (elements.apiLogPath && dom.activeElement !== elements.apiLogPath) elements.apiLogPath.value = view.logPath;
    if (elements.apiRedaction) elements.apiRedaction.textContent = view.redaction
      ? 'Redacao ativa: tokens aparecem como [REDACTED] nos logs e erros.'
      : 'Redacao nao confirmada; nenhum segredo e exibido por esta tela.';
    if (elements.apiOperations) {
      elements.apiOperations.replaceChildren();
      for (const operation of view.operations) {
        const item = dom.createElement('li');
        item.textContent = operation;
        elements.apiOperations.appendChild(item);
      }
      if (!view.operations.length) {
        const item = dom.createElement('li');
        item.textContent = 'Nenhuma operacao informada pelo status.';
        elements.apiOperations.appendChild(item);
      }
    }
    if (elements.engineLogLevelSelect && dom.activeElement !== elements.engineLogLevelSelect) {
      elements.engineLogLevelSelect.value = 'padrao';
    }
    return view;
  }

  function renderEngine(status) {
    const view = engineToView(status);
    write(elements.engineState, `${view.name} · ${view.available ? 'binario disponivel' : 'binario indisponivel'} · ${view.format}`);
    if (elements.engineBinary && dom.activeElement !== elements.engineBinary) elements.engineBinary.value = view.binary;
    if (elements.engineContext && dom.activeElement !== elements.engineContext) elements.engineContext.value = String(view.context || '');
    if (elements.engineGpuLayers && dom.activeElement !== elements.engineGpuLayers) elements.engineGpuLayers.value = String(view.gpuLayers);
    if (elements.engineMode) elements.engineMode.textContent = view.mode === 'cloud'
      ? 'Execucao em nuvem: servidor local suspenso.'
      : 'Execucao local: llama.cpp com arquivo GGUF.';
    setDisabled(elements.engineLocalBtn, view.mode !== 'cloud', 'O modo local ja esta ativo.');
    return view;
  }

  function renderDirectory(status) {
    const info = status?.modelsDirectory;
    if (elements.modelDirectory && dom.activeElement !== elements.modelDirectory) {
      elements.modelDirectory.value = String(info?.relative || '');
    }
    write(elements.modelDirectoryStatus, info?.configured === true
      ? 'Pasta configurada; a alteracao passa a valer apos reiniciar a aplicacao.'
      : 'Usando a pasta padrao do runtime.');
    return info;
  }

  async function chooseDirectory() {
    try {
      const result = await bridge.models.chooseDirectory();
      if (!result || result.canceled === true) {
        write(elements.modelDirectoryStatus, 'Selecao cancelada.');
        return null;
      }
      if (elements.modelDirectory) elements.modelDirectory.value = String(result.relative || '');
      write(elements.modelDirectoryStatus, result.valid === true
        ? `Pasta valida: ${result.relative}. Clique em aplicar para salvar.`
        : `Pasta rejeitada: ${result.reason}`);
      return result;
    } catch (error) {
      write(elements.modelDirectoryStatus, `Falha ao escolher pasta: ${error.message}`);
      return null;
    }
  }

  async function validateDirectory() {
    const candidate = String(elements.modelDirectory?.value || '').trim();
    if (!candidate) {
      write(elements.modelDirectoryStatus, 'Escolha ou informe uma pasta antes de validar.');
      return null;
    }
    try {
      const result = await bridge.models.validateDirectory(candidate);
      write(elements.modelDirectoryStatus, result.valid === true
        ? `Pasta valida: ${result.relative}. Clique em aplicar para salvar.`
        : `Pasta rejeitada: ${result.reason}`);
      return result;
    } catch (error) {
      write(elements.modelDirectoryStatus, `Falha ao validar pasta: ${error.message}`);
      return null;
    }
  }

  async function setDirectory() {
    const candidate = String(elements.modelDirectory?.value || '').trim();
    if (!candidate) {
      write(elements.modelDirectoryStatus, 'Escolha ou informe uma pasta antes de aplicar.');
      return null;
    }
    try {
      const result = await bridge.models.setDirectory(candidate);
      write(elements.modelDirectoryStatus, `Pasta salva: ${result.relative}. Reinicie a aplicacao para usar o novo diretorio.`);
      notify('Pasta de modelos salva; reinicie para aplicar.', 8000);
      onChanged(result);
      return result;
    } catch (error) {
      write(elements.modelDirectoryStatus, `Falha ao salvar pasta: ${error.message}`);
      return null;
    }
  }

  async function unload() {
    try {
      await bridge.models.unload();
      notify('Instancia local descarregada com seguranca.');
      onChanged();
      return true;
    } catch (error) {
      notify(`Falha ao descarregar instancia: ${error.message}`, 8000);
      return false;
    }
  }

  async function openLog() {
    try {
      await bridge.models.openLog();
      return true;
    } catch (error) {
      notify(`Falha ao abrir log: ${error.message}`, 8000);
      return false;
    }
  }

  async function useLocal() {
    try {
      await bridge.useLocalCloudModel();
      notify('Execucao local reativada.');
      onChanged();
      return true;
    } catch (error) {
      notify(`Falha ao reativar o modo local: ${error.message}`, 8000);
      return false;
    }
  }

  return {
    applyFlags, renderLibrary, renderInstances, renderApi, renderEngine, renderDirectory,
    chooseDirectory, validateDirectory, setDirectory, unload, openLog, useLocal,
    query: () => query,
    selectedId: () => selectedId
  };
}

// Etapa 6 — cada script e carregado como classic script na mesma pagina.
// Declaracoes top-level com o mesmo nome (api) quebravam os modulos seguintes
// com "Identifier 'api' has already been declared". Cada modulo expoe seu
// proprio identifiedor sem alterar o contrato publico (window.ORION_* / module.exports).
const modelsPanelApi = {
  parseModelLabel, filterModels, instancesToView, apiToView, engineToView,
  featureStates, createModelsPanelController
};
if (typeof window !== 'undefined') window.ORION_MODELS_PANEL = modelsPanelApi;
if (typeof module !== 'undefined' && module.exports) module.exports = modelsPanelApi;
