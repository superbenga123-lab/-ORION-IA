'use strict';

// Controlador do Estúdio de produção do ORION IA.
//
// Toda comunicação passa por uma ponte (window.orion no Electron ou a ponte de
// prévia no harness web). O DOM é construído com createElement/textContent:
// nenhum texto vindo de projeto, letra ou provedor é interpretado como HTML.
//
// Estados vazios, carregamento, erro e bloqueio são explícitos. Nenhum botão
// decora a tela: cada ação chama um canal real do pipeline.

(function () {
  const Model = globalThis.OrionStudioModel;
  const document = globalThis.document;
  if (!Model || !document) return;

  const NOT_FOUND_CODES = new Set([
    'ANALYSIS_NOT_FOUND', 'STORYBOARD_NOT_FOUND', 'LIPSYNC_NOT_FOUND',
    'TIMELINE_NOT_FOUND', 'RENDER_NOT_FOUND', 'SCENE_MEDIA_UNAVAILABLE'
  ]);
  const SHOT_LABELS = { wide: 'Plano aberto', medium: 'Plano médio', close: 'Close-up', 'close-up': 'Detalhe' };
  const JOB_STATE_LABELS = {
    queued: 'Na fila',
    running: 'Renderizando',
    succeeded: 'Concluído',
    failed: 'Falhou',
    cancelled: 'Cancelado'
  };
  const STATUS_LABELS = {
    available: 'Disponível',
    configured: 'Configurado',
    needs_credentials: 'Falta credencial',
    needs_install: 'Falta instalar',
    adapter_pending: 'Adaptador pendente',
    hardware_unknown: 'Hardware não detectado'
  };
  const TAB_ORDER = ['overview', 'music', 'storyboard', 'lipsync', 'timeline', 'render', 'engines'];
  const MAX_ENGINE_ROWS = 40;

  const state = {
    projects: [],
    projectId: null,
    status: null,
    analysis: null,
    storyboard: null,
    lipsync: null,
    timeline: null,
    render: null,
    sceneMedia: null,
    engines: null,
    assets: [],
    tab: 'overview',
    sceneFilters: { query: '', section: '', shot: '' },
    scenePage: 0,
    busy: null,
    job: null,
    pollTimer: null,
    loading: false,
    fatal: null
  };

  const refs = {};
  let bridge = null;
  let toastTimer = null;

  // ---------- Ponte ----------

  function studioError(code, message, details) {
    const error = new Error(message);
    error.code = code;
    if (details) error.details = details;
    return error;
  }

  function createElectronBridge() {
    const api = globalThis.window && globalThis.window.orion;
    if (!api || typeof api.mediaProjectList !== 'function') return null;
    const required = (name) => {
      if (typeof api[name] !== 'function') {
        return () => Promise.resolve({ ok: false, error: { code: 'BRIDGE_MISSING', message: 'Recurso indisponível nesta versão: ' + name } });
      }
      return api[name].bind(api);
    };
    return {
      listProjects: () => required('mediaProjectList')({}),
      createProject: (name) => required('mediaProjectCreate')({ name }),
      getStatus: (projectId) => required('mediaProductionStatus')({ projectId }),
      listAssets: (projectId) => required('mediaAssetList')({ projectId }),
      getAnalysis: (projectId) => required('mediaAnalysisGet')({ projectId }),
      runAnalysis: (projectId) => required('mediaAnalysisRun')({ projectId }),
      getStoryboard: (projectId) => required('mediaStoryboardGet')({ projectId }),
      planStoryboard: (input) => required('mediaStoryboardPlan')(input),
      getLipsync: (projectId) => required('mediaLipsyncGet')({ projectId }),
      planLipsync: (projectId, fps) => required('mediaLipsyncPlan')({ projectId, fps }),
      getTimeline: (projectId) => required('mediaTimelineGet')({ projectId }),
      buildTimeline: (projectId, fps) => required('mediaTimelineBuild')({ projectId, fps }),
      getSrt: (projectId) => required('mediaTimelineSrt')({ projectId }),
      getRender: (projectId) => required('mediaRenderResult')({ projectId }),
      startRender: (projectId, preset) => required('mediaRenderStart')({ projectId, preset }),
      getJob: (projectId, jobId) => required('mediaJobGet')({ projectId, jobId }),
      getSceneMedia: (projectId) => required('mediaSceneMediaGet')({ projectId }),
      importAudioDialog: (projectId) => required('mediaImportAudioDialog')({ projectId }),
      attachSceneFolderDialog: (projectId) => required('mediaAttachSceneFolderDialog')({ projectId }),
      openRenderOutput: (projectId) => required('mediaOpenRenderOutput')({ projectId }),
      engines: () => required('mediaEnginesStatus')({}),
      onEvent: (handler) => (typeof api.onMediaEvent === 'function' ? api.onMediaEvent(handler) : () => {})
    };
  }

  function resolveBridge() {
    if (globalThis.__STUDIO_BRIDGE__) return globalThis.__STUDIO_BRIDGE__;
    return createElectronBridge();
  }

  async function call(method, ...args) {
    if (!bridge || typeof bridge[method] !== 'function') {
      throw studioError('BRIDGE_MISSING', 'A ponte do estúdio não está disponível.');
    }
    const result = await bridge[method](...args);
    if (result && typeof result === 'object' && Object.prototype.hasOwnProperty.call(result, 'ok')) {
      if (!result.ok) {
        const error = result.error || {};
        throw studioError(error.code || 'MEDIA_ERROR', error.message || 'Falha na operação de mídia.', error.details);
      }
      return result.data === undefined ? null : result.data;
    }
    return result;
  }

  async function optional(method, ...args) {
    try {
      return await call(method, ...args);
    } catch (error) {
      if (error && NOT_FOUND_CODES.has(error.code)) return null;
      if (error && (error.code === 'BRIDGE_MISSING' || error.code === 'UNKNOWN_CHANNEL')) return null;
      throw error;
    }
  }

  // ---------- DOM ----------

  // CSP do estudio nao permite style inline em atributo. Toda largura/cor
  // dinamica entra por CSSOM (style.setProperty), que continua permitido.
  function applyInlineStyle(node, value) {
    if (!value) return;
    if (typeof value === 'object') {
      for (const [property, propertyValue] of Object.entries(value)) {
        if (propertyValue === undefined || propertyValue === null) continue;
        node.style.setProperty(property, String(propertyValue));
      }
      return;
    }
    for (const declaration of String(value).split(';')) {
      const separator = declaration.indexOf(':');
      if (separator <= 0) continue;
      const property = declaration.slice(0, separator).trim();
      const propertyValue = declaration.slice(separator + 1).trim();
      if (property && propertyValue) node.style.setProperty(property, propertyValue);
    }
  }

  function h(tag, attributes, ...children) {
    const node = document.createElement(tag);
    if (attributes) {
      for (const [key, value] of Object.entries(attributes)) {
        if (value === undefined || value === null || value === false) continue;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = String(value);
        else if (key === 'style') applyInlineStyle(node, value);
        else if (key === 'html') node.innerHTML = value;
        else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
        else if (value === true) node.setAttribute(key, '');
        else node.setAttribute(key, String(value));
      }
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child instanceof globalThis.Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function iconText(value) {
    return h('span', { 'aria-hidden': 'true', text: value });
  }

  function badge(text, kind) {
    return h('span', { class: 'badge' + (kind ? ' ' + kind : ''), text });
  }

  function warningList(items, target) {
    clear(target);
    const list = (items || []).filter(Boolean);
    if (!list.length) {
      target.append(h('div', { class: 'callout', text: 'Nenhum aviso pendente.' }));
      return;
    }
    for (const item of list.slice(0, 24)) {
      target.append(h('div', { class: 'warning-item' + (item.kind === 'error' ? ' error' : ''), text: item.text || item }));
    }
  }

  function showToast(message, kind) {
    if (!refs.toast) return;
    refs.toast.textContent = message;
    refs.toast.className = 'toast' + (kind === 'error' ? ' error' : '');
    refs.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { refs.toast.hidden = true; }, kind === 'error' ? 7000 : 4200);
  }

  function setNotice(message, kind) {
    if (!refs.notice) return;
    if (!message) {
      refs.notice.hidden = true;
      return;
    }
    refs.notice.hidden = false;
    refs.notice.dataset.kind = kind || 'error';
    refs.noticeText.textContent = message;
  }

  function setActivity(message) {
    if (refs.activity) refs.activity.textContent = message;
  }

  function setBusy(key, message) {
    state.busy = key;
    document.body.classList.toggle('is-busy', Boolean(key));
    if (message) setActivity(message);
    updateActionStates();
  }

  function updateActionStates() {
    const busy = Boolean(state.busy);
    const hasProject = Boolean(state.projectId);
    const hasAnalysis = Boolean(state.analysis);
    const hasStoryboard = Boolean(state.storyboard);
    const hasTimeline = Boolean(state.timeline);
    const attached = Boolean(state.sceneMedia && state.sceneMedia.mapping && Object.keys(state.sceneMedia.mapping).length);
    const set = (node, disabled, reason) => {
      if (!node) return;
      node.disabled = Boolean(disabled);
      if (reason) node.title = reason;
    };
    set(refs.importBtn, busy || !hasProject, hasProject ? '' : 'Crie um projeto primeiro.');
    set(refs.analyzeBtn, busy || !hasProject || !state.status || !state.status.musicAssetId,
      state.status && state.status.musicAssetId ? '' : 'Importe uma música primeiro.');
    set(refs.planBtn, busy || !hasAnalysis, hasAnalysis ? '' : 'Analise a música antes de planejar.');
    set(refs.lipsyncBtn, busy || !hasStoryboard, hasStoryboard ? '' : 'Planeje a direção antes do lip-sync.');
    set(refs.timelineBtn, busy || !hasStoryboard, hasStoryboard ? '' : 'Planeje a direção antes da timeline.');
    set(refs.srtBtn, busy || !hasTimeline, hasTimeline ? '' : 'Monte a timeline primeiro.');
    set(refs.attachBtn, busy || !hasTimeline, hasTimeline ? '' : 'Monte a timeline primeiro.');
    set(refs.renderBtn, busy || !hasTimeline || !attached,
      !hasTimeline ? 'Monte a timeline primeiro.' : (!attached ? 'Anexe uma pasta com uma mídia por cena.' : ''));
    if (refs.renderBtn) {
      refs.renderBtn.textContent = busy === 'render' ? 'Renderizando…' : 'Renderizar';
    }
  }

  // ---------- Carregamento ----------

  function projectFromStatus() {
    return state.status && state.status.project ? state.status.project : null;
  }

  async function loadProjects() {
    const projects = await call('listProjects');
    state.projects = Array.isArray(projects) ? projects : [];
    const stored = globalThis.localStorage ? localStorage.getItem('orion.studio.project') : null;
    const exists = state.projects.some((project) => project.id === stored);
    state.projectId = exists ? stored : (state.projects[0] ? state.projects[0].id : null);
  }

  async function loadProjectData() {
    if (!state.projectId) {
      state.status = null; state.analysis = null; state.storyboard = null;
      state.lipsync = null; state.timeline = null; state.render = null;
      state.sceneMedia = null; state.assets = [];
      return;
    }
    const projectId = state.projectId;
    const [status, analysis, storyboard, lipsync, timeline, render, sceneMedia, assets] = await Promise.all([
      call('getStatus', projectId),
      optional('getAnalysis', projectId),
      optional('getStoryboard', projectId),
      optional('getLipsync', projectId),
      optional('getTimeline', projectId),
      optional('getRender', projectId),
      optional('getSceneMedia', projectId),
      call('listAssets', projectId).catch(() => ({ assets: [] }))
    ]);
    state.status = status;
    state.analysis = analysis ? analysis.analysis : null;
    state.storyboard = storyboard;
    state.lipsync = lipsync ? lipsync.plan : null;
    state.timeline = timeline;
    state.render = render;
    state.sceneMedia = sceneMedia;
    state.assets = Array.isArray(assets.assets) ? assets.assets : [];
  }

  async function refreshAll(options) {
    if (state.loading) return;
    state.loading = true;
    setActivity('Atualizando dados do projeto…');
    try {
      await loadProjects();
      await loadProjectData();
      if (!state.engines || (options && options.engines)) {
        state.engines = await call('engines').catch(() => null);
      }
      state.fatal = null;
      setNotice('');
      renderAll();
      setActivity(state.projectId ? 'Dados atualizados.' : 'Crie ou selecione um projeto para começar.');
    } catch (error) {
      state.fatal = error;
      setNotice(error.message || 'Falha ao carregar o estúdio.');
      renderAll();
    } finally {
      state.loading = false;
      updateActionStates();
    }
  }

  // ---------- Cabeçalho e navegação ----------

  function renderHeader() {
    clear(refs.projectSelect);
    if (!state.projects.length) {
      refs.projectSelect.append(h('option', { value: '', text: 'Nenhum projeto ainda' }));
      refs.projectSelect.disabled = true;
    } else {
      refs.projectSelect.disabled = false;
      for (const project of state.projects) {
        refs.projectSelect.append(h('option', { value: project.id, text: project.name, selected: project.id === state.projectId }));
      }
    }
    const engines = state.engines;
    if (!engines) {
      refs.engineChip.textContent = 'Motores não verificados';
      refs.engineChip.className = 'chip';
    } else {
      const available = engines.counts && engines.counts.available ? engines.counts.available : 0;
      const ffmpeg = Array.isArray(engines.entries) ? engines.entries.find((entry) => entry.id === 'ffmpeg') : null;
      const ok = ffmpeg && ffmpeg.status === 'available';
      refs.engineChip.textContent = ok ? 'FFmpeg pronto' : 'FFmpeg ausente';
      refs.engineChip.className = 'chip ' + (ok ? 'ok' : 'warn');
      refs.engineChip.title = ok
        ? 'Render e análise de mídia disponíveis. ' + available + ' motor(es) local(is) ativo(s).'
        : 'Instale FFmpeg/FFprobe ou defina ORION_FFMPEG_PATH para renderizar.';
    }
  }

  function stageTarget(stage) {
    if (stage === 'music' || stage === 'analysis') return 'music';
    if (stage === 'storyboard') return 'storyboard';
    if (stage === 'lipsync') return 'lipsync';
    if (stage === 'timeline') return 'timeline';
    if (stage === 'scenes' || stage === 'render') return 'render';
    return 'overview';
  }

  function renderRail() {
    clear(refs.stageList);
    const stages = Model.stageStates(state.status);
    for (let index = 0; index < stages.length; index += 1) {
      const stage = stages[index];
      const button = h('button', {
        class: 'rail-step ' + stage.state,
        type: 'button',
        title: stage.hint,
        'aria-current': stage.state === 'current' ? 'step' : null,
        onclick: () => { state.tab = stageTarget(stage.id); renderTabs(); renderPanels(); }
      },
      h('span', { class: 'step-number', text: String(index + 1) }),
      h('span', { class: 'step-copy' },
        h('strong', { text: stage.label }),
        h('small', { text: stage.state === 'done' ? 'Concluído' : stage.state === 'current' ? 'Próximo passo' : (stage.optional ? 'Opcional' : 'Pendente') })
      ),
      h('span', { class: 'step-dot', 'aria-hidden': 'true' })
      );
      refs.stageList.append(button);
    }
    clear(refs.railSummary);
    const done = stages.filter((stage) => stage.state === 'done').length;
    refs.railSummary.append(
      h('strong', { text: done + ' de ' + stages.length + ' etapas concluídas' }),
      h('div', { text: state.projectId ? 'A produção é retomável: cada etapa fica salva no projeto.' : 'Crie um projeto para iniciar.' })
    );
  }

  function renderTabs() {
    for (const tab of TAB_ORDER) {
      const button = refs['tab-' + tab];
      const selected = tab === state.tab;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    for (const tab of TAB_ORDER) {
      const panel = refs['panel-' + tab];
      if (panel) panel.hidden = tab !== state.tab;
    }
  }

  // ---------- Visão geral ----------

  function renderOverview() {
    const project = projectFromStatus();
    clear(refs.overviewHero);
    if (!project) {
      refs.overviewHero.append(
        h('div', {},
          h('h2', { text: 'Comece uma produção' }),
          h('p', { text: 'Crie um projeto, importe a música e o ORION conduz análise, direção, timeline e render com você no controle.' }),
          h('div', { class: 'row-actions' },
            h('button', { class: 'btn primary', type: 'button', text: 'Criar projeto', onclick: () => openProjectDialog() }),
            h('button', { class: 'btn ghost', type: 'button', text: 'Atualizar', onclick: () => refreshAll({ engines: true }) })
          )
        ),
        h('div', { class: 'hero-metrics' },
          metric('Etapas', '7'),
          metric('Custo local', 'R$ 0'),
          metric('Mídia', 'Importada'),
          metric('Provedores IA', 'Bloqueados')
        )
      );
    } else {
      const analysis = state.analysis;
      const storyboard = state.storyboard && state.storyboard.storyboard;
      const timeline = state.timeline && state.timeline.timeline;
      const render = state.render;
      refs.overviewHero.append(
        h('div', {},
          h('h2', { text: project.name }),
          h('p', { text: analysis
            ? 'Faixa analisada e pronta para direção. ' + (storyboard ? storyboard.sceneCount + ' cenas planejadas.' : 'Planeje o storyboard para continuar.')
            : (state.status && state.status.musicAssetId ? 'Música importada. Rode a análise para extrair a estrutura.' : 'Importe uma música para começar a produção.') }),
          h('div', { class: 'row-actions' },
            !state.status || !state.status.musicAssetId
              ? h('button', { class: 'btn primary', type: 'button', text: 'Importar música', onclick: () => importAudio() })
              : h('button', { class: 'btn', type: 'button', text: state.analysis ? 'Reanalisar' : 'Analisar faixa', onclick: () => runAnalysis() }),
            render
              ? h('button', { class: 'btn ghost', type: 'button', text: 'Abrir render', onclick: () => { state.tab = 'render'; renderTabs(); renderPanels(); } })
              : null
          )
        ),
        h('div', { class: 'hero-metrics' },
          metric('Duração', analysis ? Model.formatDuration(analysis.durationSec) : '—'),
          metric('BPM', analysis ? Math.round(analysis.bpm.value || 0) + ' BPM' : '—'),
          metric('Cenas', storyboard ? String(storyboard.sceneCount) : '—'),
          metric('Timeline', timeline ? Model.formatDuration(timeline.durationSec) : '—')
        )
      );
    }

    clear(refs.stageCards);
    const stages = Model.stageStates(state.status);
    for (const stage of stages) {
      const reasons = stageReasons(stage.id);
      refs.stageCards.append(h('div', { class: 'stage-card ' + stage.state },
        h('div', { class: 'stage-card-head' },
          h('strong', { text: stage.label }),
          stage.state === 'done' ? badge('Concluído') : stage.state === 'current' ? badge('Agora', 'warn') : badge(stage.optional ? 'Opcional' : 'Pendente', 'warn')
        ),
        h('p', { text: reasons.text }),
        h('button', { class: 'btn small', type: 'button', text: reasons.action, onclick: reasons.run })
      ));
    }

    const warnings = collectWarnings();
    warningList(warnings, refs.overviewWarnings);
  }

  function metric(label, value) {
    return h('div', { class: 'metric' }, h('span', { text: label }), h('strong', { text: value }));
  }

  function stageReasons(stageId) {
    const analysis = state.analysis;
    const storyboard = state.storyboard && state.storyboard.storyboard;
    const timeline = state.timeline && state.timeline.timeline;
    const attached = state.sceneMedia && state.sceneMedia.mapping ? Object.keys(state.sceneMedia.mapping).length : 0;
    switch (stageId) {
      case 'music':
        return {
          text: state.status && state.status.musicAssetId ? 'Faixa importada e vinculada ao projeto.' : 'Importe um MP3, WAV, FLAC, OGG ou M4A.',
          action: state.status && state.status.musicAssetId ? 'Reimportar' : 'Importar',
          run: () => importAudio()
        };
      case 'analysis':
        return {
          text: analysis ? 'BPM ' + Math.round(analysis.bpm.value || 0) + ', ' + analysis.sections.length + ' seções, ' + Model.formatDuration(analysis.durationSec) + '.' : 'Extraia BPM, batidas, seções e energia.',
          action: analysis ? 'Reanalisar' : 'Analisar',
          run: () => (state.status && state.status.musicAssetId ? runAnalysis() : importAudio())
        };
      case 'storyboard':
        return {
          text: storyboard ? storyboard.sceneCount + ' cenas cobrindo ' + Model.formatDuration(storyboard.coverageSec) + '.' : 'Defina conceito, personagens e letra.',
          action: storyboard ? 'Revisar direção' : 'Planejar',
          run: () => (analysis ? openStoryboardDialog() : showToast('Analise a música primeiro.', 'error'))
        };
      case 'lipsync':
        return {
          text: state.lipsync ? Model.summarizeLipSync(state.lipsync).cues + ' quadros de boca planejados (estimado).' : 'Planeje boca, expressão e gestos com a letra.',
          action: state.lipsync ? 'Regerar plano' : 'Gerar plano',
          run: () => (storyboard ? runLipsync() : showToast('Planeje a direção primeiro.', 'error'))
        };
      case 'timeline':
        return {
          text: timeline ? videoClips(timeline).length + ' clipes, ' + timeline.fps + ' fps, desvio máx. ' + Model.formatClock(timeline.sync.worstCutDeviationSec) + '.' : 'Monte cortes sincronizados à batida.',
          action: timeline ? 'Remontar' : 'Montar',
          run: () => (storyboard ? buildTimeline() : showToast('Planeje a direção primeiro.', 'error'))
        };
      case 'scenes':
        return {
          text: attached ? attached + ' cena(s) com mídia anexada.' : 'Anexe uma pasta com um clipe/imagem por cena.',
          action: attached ? 'Trocar pasta' : 'Anexar pasta',
          run: () => (timeline ? attachScenes() : showToast('Monte a timeline primeiro.', 'error'))
        };
      default:
        return {
          text: state.render ? 'Render concluído com QA ' + (state.render.qa && state.render.qa.ok ? 'aprovado' : 'reprovado') + '.' : 'Renderize o clipe completo e valide o arquivo.',
          action: state.render ? 'Ver render' : 'Renderizar',
          run: () => { state.tab = 'render'; renderTabs(); renderPanels(); }
        };
    }
  }

  function collectWarnings() {
    const warnings = [];
    const push = (text, kind) => { if (text && !warnings.some((item) => item.text === text)) warnings.push({ text, kind }); };
    if (state.fatal) push(state.fatal.message, 'error');
    if (state.analysis && Array.isArray(state.analysis.warnings)) state.analysis.warnings.forEach((text) => push(text));
    if (state.storyboard && state.storyboard.storyboard && Array.isArray(state.storyboard.storyboard.warnings)) {
      state.storyboard.storyboard.warnings.forEach((text) => push(text));
    }
    if (state.sceneMedia && Array.isArray(state.sceneMedia.warnings)) state.sceneMedia.warnings.forEach((text) => push(text));
    if (state.render && state.render.qa && Array.isArray(state.render.qa.checks)) {
      state.render.qa.checks.filter((check) => !check.ok).forEach((check) => push('QA ' + check.name + ': ' + check.detail, 'error'));
    }
    return warnings;
  }

  // ---------- Música ----------

  function renderMusic() {
    clear(refs.musicFacts);
    if (!state.analysis) {
      refs.musicFacts.append(h('div', { class: 'callout', text: state.status && state.status.musicAssetId
        ? 'Música importada. Execute a análise para ver BPM, seções e energia.'
        : 'Nenhuma música importada ainda.' }));
    } else {
      const analysis = state.analysis;
      const asset = state.assets.find((item) => item.assetId === state.status.musicAssetId);
      const facts = [
        ['Duração', Model.formatDuration(analysis.durationSec), Model.formatClock(analysis.durationSec)],
        ['BPM', analysis.bpm.value ? Math.round(analysis.bpm.value) : '—', 'confiança ' + Math.round((analysis.bpm.confidence || 0) * 100) + '%'],
        ['Batidas', String(analysis.beatGrid.count), analysis.beatGrid.intervalSec ? 'intervalo ' + analysis.beatGrid.intervalSec + ' s' : ''],
        ['Seções', String(analysis.sections.length), analysis.sections.map((section) => section.label).filter((value, index, all) => all.indexOf(value) === index).join(', ')],
        ['Decodificador', analysis.decoder || 'wav-native', analysis.channels ? analysis.channels + ' canal(is) · ' + analysis.sampleRate + ' Hz' : ''],
        ['Arquivo', asset ? Model.formatBytes(asset.sizeBytes) : '—', asset ? asset.originalName || asset.extension : '']
      ];
      for (const [label, value, note] of facts) {
        refs.musicFacts.append(h('div', { class: 'fact' }, h('span', { text: label }), h('strong', { text: value }), h('small', { text: note })));
      }
    }

    clear(refs.sectionBar);
    clear(refs.sectionLegend);
    if (state.analysis && state.analysis.sections.length) {
      const duration = state.analysis.durationSec || 1;
      for (const section of state.analysis.sections) {
        const width = Math.max(1.5, ((section.endSec - section.startSec) / duration) * 100);
        refs.sectionBar.append(h('div', {
          class: 'section-seg',
          style: 'width:' + width + '%;background:' + Model.sectionColor(section.label),
          title: section.label + ' · ' + Model.formatDuration(section.startSec) + '–' + Model.formatDuration(section.endSec)
        },
        h('strong', { text: section.label }),
        h('span', { text: Model.formatDuration(section.startSec) })
        ));
      }
      const labels = [...new Set(state.analysis.sections.map((section) => section.label))];
      for (const label of labels) {
        refs.sectionLegend.append(h('span', { class: 'legend-item' },
          h('span', { class: 'legend-swatch', style: 'background:' + Model.sectionColor(label) }),
          label
        ));
      }
    } else {
      refs.sectionBar.append(h('div', { class: 'callout', text: 'Sem análise musical.' }));
    }

    const svg = refs.energyChart;
    clear(svg);
    if (state.analysis && state.analysis.energyProfile && state.analysis.energyProfile.length) {
      const values = state.analysis.energyProfile.map((point) => point.v);
      const namespace = 'http://www.w3.org/2000/svg';
      for (let index = 1; index < 4; index += 1) {
        const line = document.createElementNS(namespace, 'line');
        line.setAttribute('x1', '0');
        line.setAttribute('x2', '640');
        line.setAttribute('y1', String((120 / 4) * index));
        line.setAttribute('y2', String((120 / 4) * index));
        line.setAttribute('class', 'grid-line');
        svg.append(line);
      }
      const path = Model.sparklinePath(values, 640, 116);
      const area = document.createElementNS(namespace, 'path');
      area.setAttribute('d', path + ' L640 120 L0 120 Z');
      area.setAttribute('class', 'area');
      const line = document.createElementNS(namespace, 'path');
      line.setAttribute('d', path);
      line.setAttribute('class', 'line');
      svg.append(area, line);
    }

    clear(refs.vocalList);
    const segments = state.analysis && state.analysis.vocalActivity ? state.analysis.vocalActivity.segments : [];
    if (!segments.length) {
      refs.vocalList.append(h('div', { class: 'callout', text: 'Nenhuma janela vocal detectada pela heurística. O lip-sync usará as seções cantadas da estrutura.' }));
    } else {
      for (const segment of segments.slice(0, 40)) {
        refs.vocalList.append(h('div', { class: 'vocal-item' },
          h('span', { text: Model.formatDuration(segment.startSec) + ' – ' + Model.formatDuration(segment.endSec) }),
          h('span', { class: 'mono', text: 'confiança ' + Math.round((segment.confidence || 0) * 100) + '%' })
        ));
      }
    }
    warningList(state.analysis ? state.analysis.warnings : [], refs.musicWarnings);
    refs.sectionHint.textContent = state.analysis
      ? state.analysis.sections.length + ' seções · ' + state.analysis.sections.reduce((total, item) => total + item.durationSec, 0).toFixed(1) + ' s'
      : '';
  }

  // ---------- Storyboard ----------

  function storyboardScenes() {
    return state.storyboard && state.storyboard.storyboard ? state.storyboard.storyboard.scenes : [];
  }

  function characterName(characterId) {
    const bible = state.storyboard && state.storyboard.visualBible;
    const character = bible && Array.isArray(bible.characters) ? bible.characters.find((item) => item.id === characterId) : null;
    return character ? character.name : characterId;
  }

  function locationName(locationId) {
    const bible = state.storyboard && state.storyboard.visualBible;
    const location = bible && Array.isArray(bible.locations) ? bible.locations.find((item) => item.id === locationId) : null;
    return location ? location.name : locationId || '—';
  }

  function renderStoryboard() {
    const scenes = storyboardScenes();
    const storyboard = state.storyboard ? state.storyboard.storyboard : null;
    refs.storyboardSubtitle.textContent = storyboard
      ? storyboard.sceneCount + ' cenas · ' + Model.formatDuration(storyboard.coverageSec) + ' de ' + Model.formatDuration(storyboard.totalDurationSec) + ' · ' + (storyboard.planning ? storyboard.planning.scenesPerMinute + ' cenas/min' : '')
      : 'Cenas derivadas da estrutura musical, cobrindo a faixa inteira.';

    const sections = [...new Set(scenes.map((scene) => scene.sectionLabel))];
    const filter = refs.sceneSectionFilter;
    const current = state.sceneFilters.section;
    clear(filter);
    filter.append(h('option', { value: '', text: 'Todas as seções' }));
    for (const section of sections) filter.append(h('option', { value: section, text: section, selected: section === current }));

    const filtered = Model.filterScenes(scenes, state.sceneFilters);
    const page = Model.scenePage(filtered, state.scenePage, 36);
    state.scenePage = page.page;
    refs.sceneCount.textContent = filtered.length + ' de ' + scenes.length + ' cenas';

    clear(refs.sceneGrid);
    if (!scenes.length) {
      refs.sceneGrid.append(h('div', { class: 'callout', text: state.analysis
        ? 'Nenhum storyboard ainda. Use “Planejar direção” para criar as cenas a partir da música.'
        : 'A análise musical é o ponto de partida do storyboard.' }));
    } else if (!filtered.length) {
      refs.sceneGrid.append(h('div', { class: 'callout', text: 'Nenhuma cena corresponde ao filtro.' }));
    } else {
      for (const scene of page.items) {
        refs.sceneGrid.append(h('button', {
          class: 'scene-card',
          type: 'button',
          onclick: () => openSceneDialog(scene),
          title: 'Abrir detalhes da cena ' + scene.id
        },
        h('div', { class: 'scene-card-head' },
          h('span', { class: 'scene-index', text: '#' + String(scene.index + 1).padStart(3, '0') + ' · ' + Model.formatClock(scene.durationSec, 1) }),
          h('span', { class: 'scene-meta' },
            h('span', { class: 'badge', style: 'background:' + Model.sectionColor(scene.sectionLabel) + '22;border-color:' + Model.sectionColor(scene.sectionLabel) + '66;color:' + Model.sectionColor(scene.sectionLabel), text: scene.sectionLabel }),
            scene.lipSync ? badge('lip-sync') : null
          )
        ),
        h('p', { text: scene.lyricRange && scene.lyricRange.text ? '“' + scene.lyricRange.text + '”' : scene.action }),
        h('div', { class: 'scene-foot' },
          h('span', { text: SHOT_LABELS[scene.shot] || scene.shot }),
          h('span', { text: Model.formatDuration(scene.startSec) + ' – ' + Model.formatDuration(scene.endSec) })
        )
        ));
      }
    }

    clear(refs.scenePager);
    if (page.pages > 1) {
      refs.scenePager.append(
        h('button', { class: 'btn small', type: 'button', text: 'Anterior', disabled: page.page === 0, onclick: () => { state.scenePage = Math.max(0, state.scenePage - 1); renderStoryboard(); } }),
        h('span', { class: 'muted small', text: 'Página ' + (page.page + 1) + ' de ' + page.pages }),
        h('button', { class: 'btn small', type: 'button', text: 'Próxima', disabled: page.page >= page.pages - 1, onclick: () => { state.scenePage = Math.min(page.pages - 1, state.scenePage + 1); renderStoryboard(); } })
      );
    }
  }

  function openSceneDialog(scene) {
    refs.sceneDialogTitle.textContent = 'Cena ' + String(scene.index + 1).padStart(3, '0');
    const body = refs.sceneDialogBody;
    clear(body);
    const characters = (scene.characters || []).map(characterName).join(', ') || '—';
    body.append(h('div', { class: 'scene-detail' },
      h('dl', {},
        h('dt', { text: 'Tempo' }), h('dd', { text: Model.formatDuration(scene.startSec) + ' – ' + Model.formatDuration(scene.endSec) + ' (' + Model.formatClock(scene.durationSec, 1) + ')' }),
        h('dt', { text: 'Seção' }), h('dd', { text: scene.sectionLabel }),
        h('dt', { text: 'Plano' }), h('dd', { text: (SHOT_LABELS[scene.shot] || scene.shot) + ' · ' + scene.cameraMovement }),
        h('dt', { text: 'Ação' }), h('dd', { text: scene.action }),
        h('dt', { text: 'Personagens' }), h('dd', { text: characters }),
        h('dt', { text: 'Cenário' }), h('dd', { text: locationName(scene.locationId) }),
        h('dt', { text: 'Batida' }), h('dd', { text: scene.beatAnchorSec !== null ? Model.formatClock(scene.beatAnchorSec) : '—' }),
        h('dt', { text: 'Letra' }), h('dd', { text: scene.lyricRange && scene.lyricRange.text ? scene.lyricRange.text : 'Instrumental' })
      ),
      h('div', {}, h('h3', { text: 'Prompt da cena' }), h('div', { class: 'prompt', text: scene.prompt })),
      h('div', {}, h('h3', { text: 'Prompt negativo' }), h('div', { class: 'prompt', text: scene.negativePrompt })),
      h('div', { class: 'row-actions' },
        h('button', {
          class: 'btn small', type: 'button', text: 'Copiar prompt',
          onclick: async () => {
            try {
              await navigator.clipboard.writeText(scene.prompt);
              showToast('Prompt copiado.');
            } catch {
              showToast('Não foi possível copiar o prompt.', 'error');
            }
          }
        }),
        h('button', { class: 'btn small ghost', type: 'button', text: 'Fechar', onclick: () => refs.sceneDialog.close() })
      )
    ));
    if (typeof refs.sceneDialog.showModal === 'function') refs.sceneDialog.showModal();
  }

  // ---------- Lip-sync ----------

  function renderLipsync() {
    const plan = state.lipsync;
    const summary = Model.summarizeLipSync(plan);
    clear(refs.lipsyncStats);
    const stats = [
      ['Palavras', summary.words],
      ['Personagens', summary.characters],
      ['Cues de boca', summary.cues],
      ['Janelas de voz', summary.voiceSegments]
    ];
    for (const [label, value] of stats) {
      refs.lipsyncStats.append(h('div', { class: 'stat' }, h('span', { text: label }), h('strong', { text: String(value) })));
    }

    clear(refs.mouthTracks);
    if (!plan) {
      refs.mouthTracks.append(h('div', { class: 'callout', text: state.storyboard
        ? 'Nenhum plano de lip-sync ainda. Inclua a letra na direção e gere o plano.'
        : 'O lip-sync depende do storyboard e da letra.' }));
      refs.mouthHint.textContent = '';
    } else {
      refs.mouthHint.textContent = plan.totalFrames + ' quadros · ' + plan.fps + ' fps · ' + (plan.alignmentSource === 'estimated' ? 'estimado' : plan.alignmentSource);
      for (const track of plan.mouthTracks.slice(0, 6)) {
        const cues = track.cues || [];
        const strip = h('div', { class: 'mouth-strip', role: 'img', 'aria-label': track.name + ': ' + track.cueCount + ' cues' });
        const stride = Math.max(1, Math.floor(cues.length / 320));
        for (let index = 0; index < cues.length; index += stride) {
          const cue = cues[index];
          const span = Math.max(1, (cue.endFrame - cue.startFrame) * stride);
          const width = Math.max(0.25, (span / plan.totalFrames) * 100);
          strip.append(h('div', {
            class: 'mouth-cue' + (cue.viseme === 'Rest' ? ' rest' : ''),
            'data-viseme': cue.viseme,
            style: 'width:' + width + '%',
            title: cue.viseme + ' · ' + (cue.startFrame / plan.fps).toFixed(2) + '–' + (cue.endFrame / plan.fps).toFixed(2) + ' s'
          }));
        }
        refs.mouthTracks.append(h('div', { class: 'mouth-track' },
          h('h4', {}, h('span', { text: track.name }), h('span', { class: 'mono muted', text: (track.sungFrames / plan.fps).toFixed(1) + ' s cantados' })),
          strip
        ));
      }
    }
    refs.lipsyncNote.innerHTML = '';
    refs.lipsyncNote.append(
      h('strong', { text: 'Alinhamento estimado. ' }),
      'Os instantes por palavra vêm da distribuição silábica nas janelas vocais, não de um alinhador forçado. A boca fica em repouso nas pausas instrumentais. Para precisão de ±1 quadro, conecte separação vocal e alinhamento forçado.'
    );
  }

  // ---------- Timeline ----------

  function videoClips(timeline) {
    const track = timeline && Array.isArray(timeline.tracks) ? timeline.tracks.find((item) => item.id === 'video.main') : null;
    return track && Array.isArray(track.clips) ? track.clips : [];
  }

  function renderTimeline() {
    const artifact = state.timeline;
    const timeline = artifact ? artifact.timeline : null;
    clear(refs.timelineStats);
    if (!timeline) {
      refs.timelineStats.append(h('div', { class: 'callout', text: state.storyboard ? 'Monte a timeline para sincronizar os cortes à batida.' : 'A timeline depende do storyboard.' }));
    } else {
      const clips = videoClips(timeline);
      const subs = timeline.tracks.find((track) => track.id === 'subs');
      const stats = [
        ['Duração', Model.formatDuration(timeline.durationSec)],
        ['Quadros', String(timeline.totalFrames)],
        ['FPS', String(timeline.fps)],
        ['Clipes', String(clips.length)],
        ['Legendas', String(subs ? subs.lines.length : 0)],
        ['Desvio máx.', Model.formatClock(timeline.sync.worstCutDeviationSec)]
      ];
      for (const [label, value] of stats) {
        refs.timelineStats.append(h('div', { class: 'stat' }, h('span', { text: label }), h('strong', { text: value })));
      }
    }

    clear(refs.timelineRuler);
    clear(refs.clipStrip);
    clear(refs.timelineLegend);
    if (timeline) {
      const clips = videoClips(timeline);
      const duration = timeline.durationSec || 1;
      for (let index = 0; index <= 10; index += 1) {
        refs.timelineRuler.append(h('span', { class: 'ruler-tick', style: 'left:' + index * 10 + '%', text: Model.formatDuration((duration * index) / 10) }));
      }
      const widths = Model.timelineClipWidths(clips);
      for (let index = 0; index < clips.length; index += 1) {
        const clip = clips[index];
        refs.clipStrip.append(h('button', {
          class: 'clip',
          type: 'button',
          role: 'listitem',
          style: 'width:' + widths[index] + '%;background:' + Model.sectionColor(clip.sectionLabel),
          title: clip.sceneId + ' · ' + clip.sectionLabel + ' · ' + Model.formatClock(clip.durationSec, 1),
          onclick: () => {
            const scene = storyboardScenes().find((item) => item.id === clip.sceneId);
            if (scene) openSceneDialog(scene);
          }
        },
        h('strong', { text: String(index + 1).padStart(2, '0') }),
        h('small', { text: clip.sectionLabel }),
        clip.lipSync ? h('span', { class: 'lip', text: '◉', title: 'Cena com lip-sync' }) : null
        ));
      }
      const labels = [...new Set(videoClips(timeline).map((clip) => clip.sectionLabel))];
      for (const label of labels) {
        refs.timelineLegend.append(h('span', { class: 'legend-item' },
          h('span', { class: 'legend-swatch', style: 'background:' + Model.sectionColor(label) }), label));
      }
    }

    if (timeline) {
      const within = timeline.sync.withinTolerance;
      refs.syncNote.innerHTML = '';
      refs.syncNote.append(
        h('strong', { text: within ? 'Cortes dentro da tolerância. ' : 'Cortes fora da tolerância. ' }),
        timeline.sync.alignedCuts + ' de ' + timeline.sync.totalCuts + ' cortes alinhados a uma batida (tolerância ' + timeline.sync.toleranceSec + ' s). Desvio médio ' + Model.formatClock(timeline.sync.averageCutDeviationSec) + '.'
      );
    } else {
      refs.syncNote.textContent = 'Sem timeline montada.';
    }
  }

  // ---------- Render ----------

  function renderRender() {
    const timeline = state.timeline ? state.timeline.timeline : null;
    const scenes = storyboardScenes();
    const mapping = state.sceneMedia && state.sceneMedia.mapping ? state.sceneMedia.mapping : {};
    const attached = Object.keys(mapping).filter((sceneId) => scenes.some((scene) => scene.id === sceneId));
    const missing = scenes.filter((scene) => !mapping[scene.id]);

    clear(refs.scenesStatus);
    if (!scenes.length) {
      refs.scenesStatus.append(h('div', { class: 'muted', text: 'Planeje o storyboard para saber quantas cenas anexar.' }));
    } else if (!attached.length) {
      refs.scenesStatus.append(h('div', { text: '0 de ' + scenes.length + ' cenas com mídia.' }));
      refs.scenesStatus.append(h('div', { class: 'warn small', text: 'Sem mídia não há render: o ORION não inventa cenas.' }));
    } else {
      refs.scenesStatus.append(h('div', { text: attached.length + ' de ' + scenes.length + ' cenas com mídia.' }));
      if (state.sceneMedia && state.sceneMedia.folderName) {
        refs.scenesStatus.append(h('div', { class: 'small muted', text: 'Pasta: ' + state.sceneMedia.folderName }));
      }
      if (missing.length) {
        refs.scenesStatus.append(h('div', { class: 'warn small', text: 'Faltam: ' + missing.slice(0, 6).map((scene) => '#' + (scene.index + 1)).join(', ') + (missing.length > 6 ? '…' : '') }));
      }
    }

    clear(refs.renderStatus);
    if (state.job) {
      const job = state.job;
      refs.renderJobLabel.textContent = JOB_STATE_LABELS[job.state] || job.state;
      refs.renderProgress.hidden = false;
      refs.renderProgressBar.style.setProperty('--value', Math.round((job.progress || 0) * 100) + '%');
      refs.renderProgressText.textContent = Math.round((job.progress || 0) * 100) + '%';
      refs.renderStatus.append(h('div', { text: 'Job ' + job.id + ' · ' + (JOB_STATE_LABELS[job.state] || job.state) + (job.error ? ' · ' + job.error.message : '') }));
    } else {
      refs.renderJobLabel.textContent = state.render ? 'concluído' : '';
      refs.renderProgress.hidden = true;
      if (state.render) {
        refs.renderStatus.append(
          h('div', { text: Model.formatDuration(state.render.durationSec) + ' renderizados · alvo ' + Model.formatDuration(state.render.targetDurationSec) }),
          h('div', { class: 'mono small', text: state.render.sha256 ? 'sha256 ' + state.render.sha256.slice(0, 16) + '…' : '' })
        );
      } else {
        refs.renderStatus.append(h('div', { class: 'muted', text: !timeline
          ? 'Monte a timeline primeiro.'
          : attached.length ? 'Pronto para renderizar.' : 'Anexe a mídia das cenas para renderizar.' }));
      }
    }
    refs.openOutputBtn.hidden = !state.render;

    const result = state.render;
    refs.renderResultCard.hidden = !result;
    clear(refs.renderQa);
    if (result && result.qa) {
      const summary = Model.renderQaSummary(result.qa);
      refs.renderQaBadge.textContent = summary.ok ? 'Aprovado' : 'Reprovado';
      refs.renderQaBadge.className = 'badge' + (summary.ok ? '' : ' error');
      for (const check of (result.qa.checks || []).slice(0, 24)) {
        refs.renderQa.append(h('div', { class: 'qa-item' + (check.ok ? '' : check.severity === 'warn' ? ' warn' : ' fail') },
          h('span', { class: 'qa-state', 'aria-hidden': 'true' }),
          h('div', {}, h('strong', { text: check.name }), ' ', h('span', { text: check.detail }))
        ));
      }
    }
    updateActionStates();
  }

  // ---------- Motores ----------

  function renderEngines() {
    const engines = state.engines;
    clear(refs.engineTable);
    if (!engines) {
      refs.engineTable.append(h('div', { class: 'callout', text: 'Registro de motores indisponível.' }));
      return;
    }
    refs.engineTable.append(h('div', { class: 'engine-row head' },
      h('span', { text: 'Motor' }),
      h('span', { text: 'Estado' }),
      h('span', { text: 'Capacidades' }),
      h('span', { text: 'Preço ref.' })
    ));
    const entries = (engines.entries || []).slice(0, MAX_ENGINE_ROWS);
    for (const entry of entries) {
      const price = entry.pricing
        ? 'US$ ' + Number(entry.pricing.usd).toFixed(2) + ' / ' + entry.pricing.unit
        : 'local';
      refs.engineTable.append(h('div', { class: 'engine-row' },
        h('div', { class: 'engine-name' },
          h('strong', { text: entry.name }),
          h('small', { text: entry.scope === 'local' ? 'Local' : 'Provedor externo' })
        ),
        h('span', { class: 'chip ' + (entry.status === 'available' ? 'ok' : 'warn'), text: STATUS_LABELS[entry.status] || entry.status, title: entry.detail || '' }),
        h('span', { class: 'muted small', text: (entry.capabilities || []).slice(0, 3).join(', ') }),
        h('span', { class: 'engine-price', text: price })
      ));
    }
    refs.engineNote.innerHTML = '';
    refs.engineNote.append(
      h('strong', { text: 'Transparência: ' }),
      engines.note || 'Somente motores com implementação e credencial validada ficam selecionáveis.',
      ' Preços de referência em ' + (engines.priceReferenceDate || '—') + '.'
    );
  }

  // ---------- Lateral ----------

  function renderSide() {
    clear(refs.sideProject);
    const project = projectFromStatus();
    if (project) {
      const stages = Model.stageStates(state.status);
      const done = stages.filter((stage) => stage.state === 'done').length;
      refs.sideProject.append(
        h('h3', { text: 'Produção' }),
        h('div', { class: 'value', text: project.name }),
        h('ul', { class: 'side-list' },
          h('li', {}, 'Etapa', h('strong', { text: done + '/' + stages.length })),
          h('li', {}, 'Estado', h('strong', { text: project.state })),
          h('li', {}, 'Música', h('strong', { text: state.status.musicAssetId ? 'vinculada' : 'pendente' })),
          h('li', {}, 'Mídia de cena', h('strong', { text: state.status.sceneMedia ? state.status.sceneMedia.scenes + ' cenas' : 'pendente' }))
        )
      );
    } else {
      refs.sideProject.append(h('h3', { text: 'Produção' }), h('p', { class: 'muted small', text: 'Nenhum projeto selecionado.' }));
    }

    clear(refs.sideWarnings);
    refs.sideWarnings.append(h('h3', { text: 'Pontos de atenção' }));
    const warnings = collectWarnings();
    if (!warnings.length) {
      refs.sideWarnings.append(h('p', { class: 'muted small', text: 'Nada pendente. Siga para a próxima etapa.' }));
    } else {
      const list = h('ul', { class: 'side-list' });
      for (const warning of warnings.slice(0, 6)) {
        list.append(h('li', {}, h('span', { text: warning.text })));
      }
      refs.sideWarnings.append(list);
    }
  }

  function renderPanels() {
    renderOverview();
    renderMusic();
    renderStoryboard();
    renderLipsync();
    renderTimeline();
    renderRender();
    renderEngines();
    renderSide();
  }

  function renderAll() {
    renderHeader();
    renderRail();
    renderTabs();
    renderPanels();
    updateActionStates();
  }

  // ---------- Diálogo de formulário ----------

  function openFormDialog(options) {
    refs.formDialogTitle.textContent = options.title;
    clear(refs.formDialogBody);
    const fields = {};
    for (const field of options.fields) {
      const input = field.type === 'textarea'
        ? h('textarea', { class: 'input', id: 'field-' + field.name, rows: field.rows || 4, placeholder: field.placeholder || '' })
        : field.type === 'select'
          ? h('select', { class: 'input', id: 'field-' + field.name })
          : h('input', { class: 'input', id: 'field-' + field.name, type: field.type || 'text', placeholder: field.placeholder || '' });
      if (field.type === 'select') {
        for (const option of field.options || []) input.append(h('option', { value: option.value, text: option.label, selected: option.value === field.value }));
      } else {
        input.value = field.value || '';
      }
      fields[field.name] = input;
      refs.formDialogBody.append(h('label', { class: 'field' },
        h('span', { text: field.label }),
        input,
        field.hint ? h('small', { text: field.hint }) : null
      ));
    }
    refs.formDialogConfirm.textContent = options.confirmLabel || 'Confirmar';
    refs.formDialog.returnValue = '';
    if (typeof refs.formDialog.showModal === 'function') refs.formDialog.showModal();
    const first = Object.values(fields)[0];
    if (first) setTimeout(() => first.focus(), 30);
    return new Promise((resolve) => {
      const onClose = () => {
        refs.formDialog.removeEventListener('close', onClose);
        if (refs.formDialog.returnValue !== 'confirm') {
          resolve(null);
          return;
        }
        const values = {};
        for (const [name, input] of Object.entries(fields)) values[name] = input.value;
        resolve(values);
      };
      refs.formDialog.addEventListener('close', onClose);
    });
  }

  async function openProjectDialog() {
    const values = await openFormDialog({
      title: 'Novo projeto de produção',
      confirmLabel: 'Criar projeto',
      fields: [{
        name: 'name',
        label: 'Nome do projeto',
        placeholder: 'Ex.: Noite de Verão — clipe oficial',
        hint: 'Até 120 caracteres. O projeto guarda música, storyboard, timeline e render.'
      }]
    });
    if (!values) return;
    const name = String(values.name || '').trim();
    if (!name) { showToast('Informe um nome para o projeto.', 'error'); return; }
    try {
      setBusy('project', 'Criando projeto…');
      const project = await call('createProject', name);
      state.projectId = project.id;
      if (globalThis.localStorage) localStorage.setItem('orion.studio.project', project.id);
      await refreshAll({ engines: true });
      showToast('Projeto criado.');
      if (state.projectId) importAudio();
    } catch (error) {
      showToast(error.message || 'Falha ao criar projeto.', 'error');
    } finally {
      setBusy(null);
    }
  }

  function briefFromStoryboard() {
    const artifact = state.storyboard;
    const brief = artifact && artifact.brief ? artifact.brief : {};
    const characters = Array.isArray(brief.characters)
      ? brief.characters.map((character) => [character.name, character.description, (character.invariants || []).join(', ')].filter(Boolean).join(' | ')).join('\n')
      : '';
    return {
      title: brief.title || '',
      concept: brief.concept || '',
      style: brief.style || '',
      mood: brief.mood || '',
      characters,
      lyrics: artifact && artifact.lyrics ? artifact.lyrics : ''
    };
  }

  async function openStoryboardDialog() {
    const existing = briefFromStoryboard();
    const values = await openFormDialog({
      title: 'Direção criativa',
      confirmLabel: 'Gerar storyboard',
      fields: [
        { name: 'title', label: 'Título', value: existing.title, placeholder: 'Noite de Verão' },
        { name: 'concept', label: 'Conceito visual', type: 'textarea', rows: 3, value: existing.concept, placeholder: 'Uma cantora atravessa a cidade enquanto a noite se acende.' },
        { name: 'style', label: 'Estilo', value: existing.style, placeholder: 'cinematic film still, 35mm, shallow depth of field' },
        { name: 'mood', label: 'Atmosfera', value: existing.mood, placeholder: 'melancólico e luminoso' },
        { name: 'characters', label: 'Personagens (um por linha)', type: 'textarea', rows: 3, value: existing.characters, placeholder: 'Lia | cantora de jaqueta | cabelo curto, jaqueta bordô', hint: 'Formato: Nome | descrição | invariantes separadas por vírgula.' },
        { name: 'lyrics', label: 'Letra (opcional, mas necessária para lip-sync)', type: 'textarea', rows: 8, value: existing.lyrics, placeholder: 'Uma linha por verso…' }
      ]
    });
    if (!values) return;
    const validation = Model.validateBrief(values);
    if (!validation.ok) { showToast(validation.errors[0], 'error'); return; }
    const brief = {
      title: values.title,
      concept: values.concept,
      style: values.style,
      mood: values.mood,
      characters: Model.parseCharacters(values.characters)
    };
    try {
      setBusy('storyboard', 'Planejando storyboard a partir da música…');
      await call('planStoryboard', {
        projectId: state.projectId,
        brief,
        lyrics: values.lyrics || '',
        fps: (state.storyboard && state.storyboard.storyboard && state.storyboard.storyboard.fps) || 30
      });
      await refreshAll();
      showToast('Storyboard gerado.');
    } catch (error) {
      showToast(error.message || 'Falha ao planejar o storyboard.', 'error');
    } finally {
      setBusy(null);
    }
  }

  // ---------- Ações ----------

  async function importAudio() {
    if (!state.projectId) { openProjectDialog(); return; }
    try {
      setBusy('import', 'Aguardando seleção da música…');
      await call('importAudioDialog', state.projectId);
      await refreshAll({ engines: true });
      showToast('Música importada.');
    } catch (error) {
      if (error.code === 'CANCELLED') showToast('Importação cancelada.');
      else showToast(error.message || 'Falha ao importar a música.', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function runAnalysis() {
    try {
      setBusy('analysis', 'Analisando BPM, batidas e seções…');
      await call('runAnalysis', state.projectId);
      await refreshAll();
      showToast('Análise concluída.');
    } catch (error) {
      showToast(error.message || 'Falha na análise musical.', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function runLipsync() {
    try {
      setBusy('lipsync', 'Planejando boca, expressão e gestos…');
      await call('planLipsync', state.projectId, (state.storyboard && state.storyboard.storyboard && state.storyboard.storyboard.fps) || 30);
      await refreshAll();
      showToast('Plano de lip-sync gerado.');
    } catch (error) {
      showToast(error.message || 'Falha ao gerar o lip-sync.', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function buildTimeline() {
    try {
      setBusy('timeline', 'Montando cortes sincronizados…');
      await call('buildTimeline', state.projectId, (state.storyboard && state.storyboard.storyboard && state.storyboard.storyboard.fps) || 30);
      await refreshAll();
      showToast('Timeline montada.');
    } catch (error) {
      showToast(error.message || 'Falha ao montar a timeline.', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function attachScenes() {
    try {
      setBusy('scenes', 'Aguardando a pasta de cenas…');
      await call('attachSceneFolderDialog', state.projectId);
      await refreshAll();
      showToast('Cenas anexadas.');
    } catch (error) {
      if (error.code === 'CANCELLED') showToast('Seleção cancelada.');
      else showToast(error.message || 'Falha ao anexar as cenas.', 'error');
    } finally {
      setBusy(null);
    }
  }

  function stopPolling() {
    if (state.pollTimer) clearTimeout(state.pollTimer);
    state.pollTimer = null;
  }

  async function startRender() {
    if (!state.projectId) return;
    const preset = refs.presetSelect.value;
    try {
      setBusy('render', 'Iniciando renderização…');
      stopPolling();
      const job = await call('startRender', state.projectId, preset);
      state.job = job;
      renderRender();
      pollJob(job.id);
    } catch (error) {
      setBusy(null);
      showToast(error.message || 'Falha ao iniciar o render.', 'error');
    }
  }

  function pollJob(jobId) {
    stopPolling();
    const tick = async () => {
      try {
        const job = await call('getJob', state.projectId, jobId);
        state.job = job;
        renderRender();
        if (['succeeded', 'failed', 'cancelled'].includes(job.state)) {
          stopPolling();
          setBusy(null);
          await refreshAll();
          if (job.state === 'succeeded') {
            showToast('Render concluído.');
            setActivity('Render concluído e validado.');
          } else {
            const message = job.error ? job.error.message : 'Render não foi concluído.';
            showToast(message, 'error');
            setActivity('Render não concluído: ' + message);
          }
          return;
        }
        setActivity('Render: ' + Math.round((job.progress || 0) * 100) + '% · ' + (JOB_STATE_LABELS[job.state] || job.state));
        state.pollTimer = setTimeout(tick, 1500);
      } catch (error) {
        stopPolling();
        setBusy(null);
        showToast(error.message || 'Falha ao acompanhar o render.', 'error');
      }
    };
    state.pollTimer = setTimeout(tick, 800);
  }

  async function openOutput() {
    try {
      await call('openRenderOutput', state.projectId);
    } catch (error) {
      showToast(error.message || 'Não foi possível abrir o arquivo.', 'error');
    }
  }

  async function copySrt() {
    try {
      const result = await call('getSrt', state.projectId);
      const text = result && result.srt ? result.srt : '';
      if (!text) { showToast('A timeline não tem legendas.', 'error'); return; }
      await navigator.clipboard.writeText(text);
      showToast('SRT copiado para a área de transferência.');
    } catch (error) {
      showToast(error.message || 'Falha ao obter o SRT.', 'error');
    }
  }

  // ---------- Eventos ----------

  function bindEvents() {
    refs.projectSelect.addEventListener('change', async () => {
      state.projectId = refs.projectSelect.value || null;
      state.job = null;
      stopPolling();
      if (state.projectId && globalThis.localStorage) localStorage.setItem('orion.studio.project', state.projectId);
      await refreshAll();
    });
    refs.newProjectBtn.addEventListener('click', openProjectDialog);
    refs.importBtn.addEventListener('click', importAudio);
    refs.refreshBtn.addEventListener('click', () => refreshAll({ engines: true }));
    refs.themeBtn.addEventListener('click', toggleTheme);
    refs.analyzeBtn.addEventListener('click', runAnalysis);
    refs.planBtn.addEventListener('click', openStoryboardDialog);
    refs.lipsyncBtn.addEventListener('click', runLipsync);
    refs.timelineBtn.addEventListener('click', buildTimeline);
    refs.attachBtn.addEventListener('click', attachScenes);
    refs.renderBtn.addEventListener('click', startRender);
    refs.openOutputBtn.addEventListener('click', openOutput);
    refs.srtBtn.addEventListener('click', copySrt);
    refs.noticeClose.addEventListener('click', () => setNotice(''));
    refs.sceneDialogClose.addEventListener('click', () => refs.sceneDialog.close());
    refs.formDialogClose.addEventListener('click', () => refs.formDialog.close('cancel'));
    refs.formDialogCancel.addEventListener('click', () => refs.formDialog.close('cancel'));

    refs.sceneSearch.addEventListener('input', () => {
      state.sceneFilters.query = refs.sceneSearch.value;
      state.scenePage = 0;
      renderStoryboard();
    });
    refs.sceneSectionFilter.addEventListener('change', () => {
      state.sceneFilters.section = refs.sceneSectionFilter.value;
      state.scenePage = 0;
      renderStoryboard();
    });
    refs.sceneShotFilter.addEventListener('change', () => {
      state.sceneFilters.shot = refs.sceneShotFilter.value;
      state.scenePage = 0;
      renderStoryboard();
    });

    const tabs = TAB_ORDER.map((tab) => refs['tab-' + tab]);
    tabs.forEach((button, index) => {
      button.addEventListener('click', () => { state.tab = TAB_ORDER[index]; renderTabs(); });
      button.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'Home' && event.key !== 'End') return;
        event.preventDefault();
        let next = index;
        if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
        if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
        if (event.key === 'Home') next = 0;
        if (event.key === 'End') next = tabs.length - 1;
        state.tab = TAB_ORDER[next];
        renderTabs();
        tabs[next].focus();
      });
    });

    document.addEventListener('keydown', (event) => {
      if (refs.formDialog.open || refs.sceneDialog.open) return;
      if (event.target && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const digit = Number(event.key);
      if (digit >= 1 && digit <= TAB_ORDER.length) {
        state.tab = TAB_ORDER[digit - 1];
        renderTabs();
      } else if (event.key.toLowerCase() === 'r') {
        refreshAll({ engines: true });
      }
    });
  }

  function toggleTheme() {
    const root = refs.studioApp;
    const next = root.dataset.theme === 'light' ? 'dark' : 'light';
    root.dataset.theme = next;
    if (globalThis.localStorage) localStorage.setItem('orion.studio.theme', next);
  }

  function subscribeEvents() {
    if (!bridge || typeof bridge.onEvent !== 'function') return;
    bridge.onEvent((event) => {
      if (!event || !state.job || event.jobId !== state.job.id) return;
      if (event.progress !== undefined) {
        state.job = { ...state.job, state: event.state || state.job.state, progress: event.progress };
        renderRender();
      }
      if (event.type === 'job.succeeded' || event.type === 'job.failed') {
        stopPolling();
        call('getJob', state.projectId, state.job.id).then((job) => {
          state.job = job;
          renderRender();
          if (event.type === 'job.succeeded') refreshAll();
          else setBusy(null);
        }).catch(() => setBusy(null));
      }
    });
  }

  // ---------- Boot ----------

  function cacheRefs() {
    const ids = [
      'studioApp', 'projectSelect', 'newProjectBtn', 'engineChip', 'importBtn', 'refreshBtn', 'themeBtn',
      'stageList', 'railSummary', 'notice', 'noticeText', 'noticeClose',
      'auto', 'overviewHero', 'stageCards', 'overviewWarnings',
      'analyzeBtn', 'musicFacts', 'sectionBar', 'sectionLegend', 'energyChart', 'vocalList', 'musicWarnings', 'sectionHint',
      'planBtn', 'storyboardSubtitle', 'sceneSearch', 'sceneSectionFilter', 'sceneShotFilter', 'sceneCount', 'sceneGrid', 'scenePager',
      'lipsyncBtn', 'lipsyncStats', 'mouthTracks', 'mouthHint', 'lipsyncNote',
      'timelineBtn', 'srtBtn', 'timelineStats', 'timelineRuler', 'clipStrip', 'timelineLegend', 'syncNote',
      'presetSelect', 'attachBtn', 'renderBtn', 'scenesStatus', 'renderProgress', 'renderProgressBar', 'renderProgressText',
      'renderJobLabel', 'renderStatus', 'openOutputBtn', 'renderResultCard', 'renderQaBadge', 'renderQa',
      'engineTable', 'engineNote', 'sideProject', 'sideWarnings', 'activity', 'progressWrap', 'progressBar', 'progressText',
      'formDialog', 'formDialogForm', 'formDialogTitle', 'formDialogBody', 'formDialogConfirm', 'formDialogClose', 'formDialogCancel',
      'sceneDialog', 'sceneDialogTitle', 'sceneDialogBody', 'sceneDialogClose', 'toast'
    ];
    for (const id of ids) {
      refs[id] = document.getElementById(id);
      if (id.startsWith('panel-')) continue;
    }
    for (const tab of TAB_ORDER) {
      refs['tab-' + tab] = document.getElementById('tab-' + tab);
      refs['panel-' + tab] = document.getElementById('panel-' + tab);
    }
  }

  async function boot() {
    cacheRefs();
    bridge = resolveBridge();
    if (!bridge) {
      setNotice('Este estúdio precisa ser aberto pelo ORION IA (janela Estúdio) ou pela prévia local.');
      setActivity('Ponte indisponível.');
      return;
    }
    const savedTheme = globalThis.localStorage ? localStorage.getItem('orion.studio.theme') : null;
    if (savedTheme === 'light' || savedTheme === 'dark') refs.studioApp.dataset.theme = savedTheme;
    bindEvents();
    subscribeEvents();
    renderHeader();
    setActivity('Carregando projetos…');
    await refreshAll({ engines: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  // Expõe apenas o essencial para a prévia/smoke test; não é usado pela UI.
  globalThis.OrionStudio = Object.freeze({ refresh: () => refreshAll({ engines: true }), getState: () => state });
})();
