'use strict';

// Interface PRO — desktop, local e isolada. Toda comunicação passa por window.orion.
// Nenhum acesso direto a filesystem, rede, processos ou módulos do Node.
globalThis.__ORION_PRO_SHELL_ACTIVE__ = true;

(function () {
  const bridge = globalThis.window && window.orion ? window.orion : null;
  const $ = (id) => document.getElementById(id);

  const DEFAULTS = Object.freeze({
    theme: 'dark',
    fontScale: 1,
    highContrast: false,
    density: 'comfortable',
    showTimes: true,
    showRoles: true,
    showToolActivity: true,
    reducedMotion: false,
    sidebarMode: 'expanded',
    chatPreviewRatio: 0.55,
    autoRenameOnBranch: false,
    allowParallel: false,
    diffLayout: 'unified',
    confirmDestructive: true,
    autoFocusInput: true,
    showSuggestions: true,
    activeProviderId: 'local',
    selectedAgentId: 'geral',
    effort: 'equilibrado',
    selectedModelId: '',
    localModelId: '',
    nvidiaModelId: ''
  });
  const PROVIDER_IDS = Object.freeze(['local', 'nvidia']);
  const DEFAULT_PROJECT_ID = 'proj-local';
  const FONT_SCALES = Object.freeze([1, 1.125, 1.25, 1.375]);
  const PREVIEW_SPLITTER_PX = 6;
  const PREVIEW_DEFAULT_RATIO = 0.55;
  const PREVIEW_RATIO_MIN = 0.2;
  const PREVIEW_RATIO_MAX = 0.8;

  function clampPreviewRatio(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return PREVIEW_DEFAULT_RATIO;
    return Math.min(PREVIEW_RATIO_MAX, Math.max(PREVIEW_RATIO_MIN, number));
  }

  const EFFORTS = Object.freeze({
    leve: 'Leve',
    equilibrado: 'Equilibrado',
    forte: 'Forte',
    maximo: 'Máximo'
  });
  const SHORTCUTS = Object.freeze([
    ['Ctrl/⌘ + N', 'Nova conversa'],
    ['Ctrl/⌘ + K', 'Pesquisar no histórico'],
    ['Ctrl/⌘ + ,', 'Abrir configurações'],
    ['Ctrl/⌘ + E', 'Exportar conversa atual'],
    ['Ctrl/⌘ + Shift + Backspace', 'Excluir conversa atual'],
    ['Enter', 'Enviar mensagem'],
    ['Shift + Enter', 'Nova linha no campo'],
    ['Esc', 'Fechar menu, modal ou configurações']
  ]);
  const ICONS = Object.freeze({
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    folder: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4.5l2 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/></svg>',
    sliders: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h6M14 7h6M4 17h10M18 17h2M12 4v6M8 14v6"/></svg>',
    search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/></svg>',
    sidebar: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></svg>',
    sidebarCollapse: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m5.5-10.5L12 12l2.5 2.5"/></svg>',
    sidebarExpand: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m2.5-10.5L14 12l-2.5 2.5"/></svg>',
    chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4V5Z"/></svg>',
    eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.5"/></svg>',
    file: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6V3Z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></svg>',
    expandPreview: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/></svg>',
    collapsePreview: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6v5h-5M4 18v-5h5"/><path d="M6.3 9A7 7 0 0 1 18 7l2 4M17.7 15A7 7 0 0 1 6 17l-2-4"/></svg>',
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3"/></svg>',
    download: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0 4-4m-4 4-4-4M5 19h14"/></svg>',
    studio: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18M8 5v4M16 5v4M8 13h3M8 16h7"/></svg>',
    settings: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06-2.1 2.1-.06-.06A1.7 1.7 0 0 0 15.8 18.6a1.7 1.7 0 0 0-1 1.56V21h-3v-.84A1.7 1.7 0 0 0 10.8 18.6a1.7 1.7 0 0 0-1.87.34l-.06.06-2.1-2.1.06-.06A1.7 1.7 0 0 0 7.17 15a1.7 1.7 0 0 0-1.56-1H4.8v-3h.81A1.7 1.7 0 0 0 7.17 10a1.7 1.7 0 0 0-.34-1.87l-.06-.06 2.1-2.1.06.06A1.7 1.7 0 0 0 10.8 6.3a1.7 1.7 0 0 0 1-1.56V3.9h3v.84a1.7 1.7 0 0 0 1 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06 2.1 2.1-.06.06A1.7 1.7 0 0 0 19.4 10c.34.6.97 1 1.66 1H21v3h-.94a1.7 1.7 0 0 0-1.66 1Z"/></svg>',
    more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>',
    attach: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5 12.3 19a5 5 0 0 1-7-7L14 3.3a3.4 3.4 0 0 1 4.8 4.8l-8.7 8.7a1.8 1.8 0 0 1-2.5-2.5L15.8 6"/></svg>',
    clear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg>',
    send: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m0 0-6 6m6-6 6 6"/></svg>',
    stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/></svg>',
    trashDelete: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10l4 4m0-4-4 4"/></svg>',
    archive: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="4" rx="1"/><path d="M5 9v10h14V9M10 13h4"/></svg>',
    restore: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 1 2.2 5.3M4.5 6.5V12H10"/></svg>',
    selectAll: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 12h8M8 15h5"/></svg>',
    selectAllOn: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 12 2.5 2.5L16 9"/></svg>',
    plan: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h13v17H4V7"/><path d="M8 3H4v4M8 11h8M8 15h8M8 19h5"/></svg>',
    edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 20 4-.8L19 8.2 15.8 5 4.8 16 4 20Z"/><path d="m14 7 3 3"/></svg>',
    branch: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="7" cy="5" r="2"/><circle cx="7" cy="19" r="2"/><circle cx="18" cy="12" r="2"/><path d="M7 7v10M9 5h4a5 5 0 0 1 5 5"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6M8 12h11"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>',
    shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 5 6v5c0 4.6 3 8.4 7 10 4-1.6 7-5.4 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></svg>'
  });

  const state = {
    chats: [],
    activeChatId: null,
    projects: [],
    archivedProjects: [],
    activeProjectId: null,
    projectDraft: { workspacePath: null },
    projectBusy: false,
    project: null,
    status: { features: {} },
    models: [],
    agents: [],
    agentCatalog: null,
    settings: { ...DEFAULTS },
    settingsDraft: { ...DEFAULTS },
    settingsSnapshot: { ...DEFAULTS },
    settingsDirty: false,
    settingsOpen: false,
    settingsCategory: 'general',
    previewMode: 'code',
    preview: { status: 'empty', message: '', attachment: null, text: '', source: null },
    codePreview: emptyCodePreviewState(),
    workspaceStatus: { status: 'idle', detail: '' },
    provider: {
      panel: null,
      busy: false,
      keyVisible: false,
      catalogQuery: '',
      draftModelId: '',
      switching: false,
      message: '',
      messageKind: ''
    },
    trash: {
      view: 'section',
      busy: false,
      stats: null,
      preview: [],
      selected: new Set(),
      entries: [],
      allEntries: [],
      selectedStored: new Set(),
      query: '',
      extension: '',
      category: '',
      sortBy: 'date',
      order: 'desc',
      detailsId: null
    },
    sending: false,
    requestId: null,
    requestConversationId: null,
    cancellingRequestId: null,
    cancelledRequestId: null,
    approvals: [],
    approvalTimer: null,
    toolActivity: [],
    confirmResolver: null,
    booted: false,
    lastSystemDark: null
  };

  let refs = {};
  let planPreviewController = null;
  let toastTimer = null;
  let historyMenu = null;
  let lastModelMode = null;
  let lastProviderId = null;
  let modalReturnFocus = null;
  let projectModalReturnFocus = null;
  let planModalReturnFocus = null;
  let settingsReturnFocus = null;
  let settingsHighlightTimer = null;
  let persistChain = Promise.resolve();

  function icon(name) {
    return ICONS[name] || '';
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }

  function uid() {
    if (globalThis.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    return 'p-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function friendlyError(error) {
    const raw = String(error && error.message || error || 'Erro desconhecido').split('\n')[0];
    return raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 220) || 'Erro desconhecido';
  }

  // A conversa recebe uma unica frase de estado. O texto tecnico fica em
  // message.errorDetail (detalhes expansaveis), sem repeticao em aviso/toast.
  function describeChatFailure(error, cloud) {
    const detail = friendlyError(error);
    const runtime = cloud ? 'NVIDIA NIM' : 'servidor local';
    if (/recusou a solicitacao \((401|403)\)|authorization failed|unauthorized|forbidden|chave.*recusad/i.test(detail)) {
      const status = /\(401\)/.test(detail) ? 401 : 403;
      return {
        friendly: 'Não foi possível autenticar na NVIDIA NIM. A credencial foi recusada (HTTP ' +
          status + '). Verifique a chave em Configurações → Modelos.',
        detail
      };
    }
    if (/tempo limite|timeout/i.test(detail)) {
      return { friendly: 'O ' + runtime + ' não respondeu a tempo. Tente novamente.', detail };
    }
    if (/(429)/.test(detail)) {
      return { friendly: 'O ' + runtime + ' está limitando solicitações (429). Aguarde e tente novamente.', detail };
    }
    if (/\((500|502|503|504)\)/.test(detail)) {
      return { friendly: 'O ' + runtime + ' está indisponível no momento. Tente novamente.', detail };
    }
    return { friendly: 'Não foi possível concluir a solicitação no ' + runtime + '.', detail };
  }

  function slug(value) {
    return String(value || 'conversa-orion')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'conversa-orion';
  }

  function readJsonStore(key, fallback) {
    try {
      const raw = globalThis.localStorage && localStorage.getItem('orion.pro.v2.' + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch { return fallback; }
  }

  function writeJsonStore(key, value) {
    try {
      if (globalThis.localStorage) localStorage.setItem('orion.pro.v2.' + key, JSON.stringify(value));
    } catch { /* preferência local é best-effort */ }
  }

  function normalizeSettings(raw) {
    const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const pick = (value, allowed, fallback) => allowed.includes(value) ? value : fallback;
    return {
      theme: pick(source.theme, ['light', 'dark', 'system'], DEFAULTS.theme),
      fontScale: FONT_SCALES.includes(Number(source.fontScale)) ? Number(source.fontScale) : DEFAULTS.fontScale,
      highContrast: source.highContrast === true,
      density: pick(source.density, ['comfortable', 'compact'], DEFAULTS.density),
      showTimes: source.showTimes !== false,
      showRoles: source.showRoles !== false,
      showToolActivity: source.showToolActivity !== false,
      reducedMotion: source.reducedMotion === true,
      sidebarMode: pick(source.sidebarMode, ['expanded', 'compact'], DEFAULTS.sidebarMode),
      chatPreviewRatio: clampPreviewRatio(source.chatPreviewRatio),
      autoRenameOnBranch: source.autoRenameOnBranch === true,
      allowParallel: source.allowParallel === true,
      diffLayout: pick(source.diffLayout, ['unified', 'side-by-side'], DEFAULTS.diffLayout),
      confirmDestructive: source.confirmDestructive !== false,
      autoFocusInput: source.autoFocusInput !== false,
      showSuggestions: source.showSuggestions !== false,
      activeProviderId: pick(source.activeProviderId, PROVIDER_IDS, DEFAULTS.activeProviderId),
      selectedAgentId: typeof source.selectedAgentId === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(source.selectedAgentId)
        ? source.selectedAgentId : DEFAULTS.selectedAgentId,
      effort: Object.prototype.hasOwnProperty.call(EFFORTS, source.effort) ? source.effort : DEFAULTS.effort,
      selectedModelId: typeof source.selectedModelId === 'string' ? source.selectedModelId : '',
      localModelId: typeof source.localModelId === 'string'
        ? source.localModelId
        : (typeof source.selectedModelId === 'string' ? source.selectedModelId : ''),
      nvidiaModelId: typeof source.nvidiaModelId === 'string' ? source.nvidiaModelId : ''
    };
  }

  function systemPrefersDark() {
    return !globalThis.matchMedia || matchMedia('(prefers-color-scheme: dark)').matches;
  }

  function resolvedTheme(settings) {
    if (settings.theme === 'system') return systemPrefersDark() ? 'dark' : 'light';
    return settings.theme === 'light' ? 'light' : 'dark';
  }

  function applySidebarMode(mode) {
    const expanded = mode !== 'compact';
    if (refs.proApp) {
      refs.proApp.dataset.sidebarMode = expanded ? 'expanded' : 'compact';
      refs.proApp.classList.toggle('sidebar-collapsed', !expanded);
    }
    if (!refs.proSidebarModeBtn) return;
    const label = expanded ? 'Recolher barra lateral' : 'Expandir barra lateral';
    refs.proSidebarModeBtn.setAttribute('aria-expanded', String(expanded));
    refs.proSidebarModeBtn.setAttribute('aria-label', label);
    refs.proSidebarModeBtn.title = label;
    refs.proSidebarModeBtn.innerHTML = icon(expanded ? 'sidebarCollapse' : 'sidebarExpand');
  }

  // ETAPA 2 — chat e preview derivam a largura da proporção persistida.
  // Nenhum valor em pixels é gravado: a proporção é recalculada a cada resize
  // e a cada mudança da sidebar, respeitando mínimos dinâmicos.
  function previewBounds(available) {
    const width = Math.max(1, Number(available) || 1);
    const chatMin = Math.min(420, Math.max(180, width * 0.42));
    const previewMin = Math.min(360, Math.max(150, width * 0.34));
    const chatMax = Math.max(chatMin, Math.min(width - previewMin, width * 0.75));
    return { chatMin, previewMin, chatMax };
  }

  function applyPreviewLayout(ratio) {
    const main = refs.proMain;
    if (!main) return null;
    const available = Math.max(0, Math.floor(main.clientWidth) - PREVIEW_SPLITTER_PX);
    if (available <= 0) return null;
    const bounds = previewBounds(available);
    const current = clampPreviewRatio(typeof ratio === 'number' ? ratio : state.settings.chatPreviewRatio);
    const chatWidth = Math.round(Math.min(bounds.chatMax, Math.max(bounds.chatMin, available * current)));
    const previewWidth = Math.max(0, available - chatWidth);
    main.style.setProperty('--pro-chat-width', chatWidth + 'px');
    main.style.setProperty('--pro-preview-width', previewWidth + 'px');
    if (refs.proSplitter) {
      refs.proSplitter.setAttribute('aria-valuemin', String(Math.round(bounds.chatMin / available * 100)));
      refs.proSplitter.setAttribute('aria-valuemax', String(Math.round(bounds.chatMax / available * 100)));
      refs.proSplitter.setAttribute('aria-valuenow', String(Math.round(chatWidth / available * 100)));
      refs.proSplitter.setAttribute('aria-valuetext', 'Conversa ' + chatWidth + ' px · Pré-visualização ' + previewWidth + ' px');
    }
    return { available, chatWidth, previewWidth, bounds, ratio: current };
  }

  function renderedChatRatio() {
    const main = refs.proMain;
    if (!main) return clampPreviewRatio(state.settings.chatPreviewRatio);
    const available = Math.max(1, Math.floor(main.clientWidth) - PREVIEW_SPLITTER_PX);
    const bounds = previewBounds(available);
    const parsed = Number.parseFloat(main.style.getPropertyValue('--pro-chat-width'));
    const width = Number.isFinite(parsed) ? parsed : available * clampPreviewRatio(state.settings.chatPreviewRatio);
    return Math.min(bounds.chatMax / available, Math.max(bounds.chatMin / available, width / available));
  }

  function applySettings(settings) {
    const clean = normalizeSettings(settings);
    if (document.body) {
      document.body.dataset.theme = resolvedTheme(clean);
      document.body.dataset.density = clean.density;
      document.body.dataset.motion = clean.reducedMotion ? 'reduced' : 'normal';
      document.body.dataset.contrast = clean.highContrast ? 'high' : 'normal';
      document.body.style.setProperty('--pro-font-scale', String(clean.fontScale));
    }
    if (refs.proApp) {
      refs.proApp.classList.toggle('is-compact', clean.density === 'compact');
    }
    applySidebarMode(clean.sidebarMode);
    applyPreviewLayout(clean.chatPreviewRatio);
    if (globalThis.matchMedia && state.lastSystemDark === null) {
      const media = matchMedia('(prefers-color-scheme: dark)');
      const onChange = () => {
        state.lastSystemDark = systemPrefersDark();
        if (state.settings.theme === 'system') applySettings(state.settings);
      };
      state.lastSystemDark = media.matches;
      if (typeof media.addEventListener === 'function') media.addEventListener('change', onChange);
    }
  }

  function normalizeHistory(history) {
    if (!Array.isArray(history)) return [];
    return history.filter((item) => item && typeof item === 'object' && !Array.isArray(item) &&
      typeof item.id === 'string' && Array.isArray(item.messages))
      .map((item) => ({
        id: item.id,
        title: String(item.title || 'Nova conversa').slice(0, 120),
        createdAt: item.createdAt || new Date().toISOString(),
        updatedAt: item.updatedAt || item.createdAt || new Date().toISOString(),
        archived: item.archived === true,
        archivedAt: typeof item.archivedAt === 'string' ? item.archivedAt : null,
        parentId: typeof item.parentId === 'string' ? item.parentId : null,
        projectId: typeof item.projectId === 'string' && /^proj-[a-z0-9]{4,32}$/i.test(item.projectId)
          ? item.projectId : null,
        previewMode: item.previewMode === 'interface' ? 'interface' : 'code',
        messages: item.messages.filter((message) => message && typeof message === 'object' && !Array.isArray(message))
          .map((message) => ({
            ...message,
            id: typeof message.id === 'string' ? message.id : uid(),
            role: message.role === 'assistant' ? 'assistant' : 'user',
            content: typeof message.content === 'string' ? message.content : String(message.content || ''),
            displayContent: typeof message.displayContent === 'string' ? message.displayContent : undefined,
            toolActions: Array.isArray(message.toolActions) ? message.toolActions : undefined
          }))
      }))
      .slice(0, 100);
  }

  function baseName(value) {
    const parts = String(value || '').split(/[\\/]+/).filter(Boolean);
    return parts[parts.length - 1] || String(value || '');
  }

  function normalizeProjects(raw) {
    const list = Array.isArray(raw) ? raw : [];
    const seen = new Set();
    const projects = [];
    for (const item of list) {
      if (!item || typeof item !== 'object' || typeof item.id !== 'string') continue;
      const id = /^proj-[a-z0-9]{4,32}$/i.test(item.id) ? item.id : null;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const name = String(item.name || '').trim().slice(0, 80) || 'Projeto';
      const workspacePath = typeof item.workspacePath === 'string' && item.workspacePath
        ? item.workspacePath : null;
      projects.push({
        id,
        name,
        workspacePath,
        workspaceRealPath: typeof item.workspaceRealPath === 'string' ? item.workspaceRealPath : null,
        workspaceStatus: ['none', 'available', 'unavailable', 'pending'].includes(item.workspaceStatus)
          ? item.workspaceStatus : (workspacePath ? 'pending' : 'none'),
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : null,
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : null,
        archived: item.archived === true,
        archivedAt: item.archived === true && typeof item.archivedAt === 'string' ? item.archivedAt : null
      });
    }
    // Sem projeto padrão fixo: se não houver projetos, a lista fica vazia
    // e a sidebar exibe uma mensagem informativa em seu lugar.
    return projects;
  }

  function activeProject() {
    return state.projects.find((project) => project.id === state.activeProjectId) || state.projects[0] || null;
  }

  function chatsForProject(projectId) {
    const id = projectId !== undefined ? projectId : state.activeProjectId;
    return state.chats.filter((chat) => (chat.projectId || null) === id);
  }

  function normalizeStatus(status) {
    const source = status && typeof status === 'object' ? status : {};
    const features = source.features && typeof source.features === 'object' ? source.features : {};
    const cloud = source.mode === 'cloud' ? source.activeProvider : null;
    return {
      connected: Boolean(cloud ? cloud.ready !== false : source.connected),
      starting: Boolean(source.starting || source.startState === 'starting'),
      mode: cloud ? 'cloud' : 'local',
      configured: cloud ? cloud.configured !== false : Boolean(source.connected),
      authStatus: cloud ? String(cloud.authStatus || (cloud.authenticated === false ? 'auth_failed' : 'unknown')) : 'unknown',
      authenticated: cloud
        ? (cloud.authStatus === 'auth_failed' ? false : cloud.authenticated === true || cloud.authStatus === 'authenticated')
        : false,
      authHttpStatus: cloud && Number(cloud.authHttpStatus) ? Number(cloud.authHttpStatus) : null,
      authMessage: cloud ? String(cloud.authMessage || '') : '',
      model: String(source.model || ''),
      modelId: String(source.modelId || ''),
      providerName: cloud ? String(cloud.name || cloud.id || 'Nuvem') : '',
      activeProviderModelId: cloud ? String(cloud.modelId || '') : '',
      context: Number(source.context || 8192),
      tools: Number(source.mcpCount || 0),
      mcpConnected: Boolean(source.mcpConnected),
      version: String(source.version || '0.2.7'),
      error: source.error ? String(source.error) : '',
      gpuLayers: source.gpuLayers === undefined ? null : Number(source.gpuLayers),
      provider: source.provider && typeof source.provider === 'object' ? source.provider : null,
      providerNim: features.providerNim === true,
      nimStreaming: features.nimStreaming === true,
      features
    };
  }

  function activeChat() {
    return state.chats.find((chat) => chat.id === state.activeChatId) || null;
  }

  function messageText(message) {
    return String(message && (message.displayContent || message.content) || '');
  }

  function groupHistory(chats, filter = '', limit = 100) {
    const term = String(filter || '').trim().toLocaleLowerCase('pt-BR');
    const now = new Date();
    const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const day = 24 * 60 * 60 * 1000;
    const today = startOfDay(now);
    const buckets = [
      { label: 'Hoje', items: [] },
      { label: 'Ontem', items: [] },
      { label: 'Últimos 7 dias', items: [] },
      { label: 'Últimos 30 dias', items: [] },
      { label: 'Anteriores', items: [] },
      { label: 'Arquivadas', items: [] }
    ];
    const source = Array.isArray(chats) ? chats.slice() : [];
    source.sort((a, b) => String(b && b.updatedAt || '').localeCompare(String(a && a.updatedAt || '')));
    let count = 0;
    for (const chat of source) {
      if (!chat || typeof chat !== 'object') continue;
      if (term && !String(chat.title || '').toLocaleLowerCase('pt-BR').includes(term)) continue;
      let index;
      if (chat.archived === true) index = 5;
      else {
        const time = new Date(chat.updatedAt || chat.createdAt || 0).getTime();
        if (!Number.isFinite(time)) index = 4;
        else if (time >= today) index = 0;
        else if (time >= today - day) index = 1;
        else if (time >= today - 7 * day) index = 2;
        else if (time >= today - 30 * day) index = 3;
        else index = 4;
      }
      if (count >= limit && index !== 5) continue;
      buckets[index].items.push(chat);
      count += 1;
    }
    return buckets.filter((bucket) => bucket.items.length);
  }

  function payloadFromChat(chat) {
    const normalized = [];
    const messages = Array.isArray(chat && chat.messages) ? chat.messages.slice(-24) : [];
    for (const message of messages) {
      const role = message && message.role === 'assistant' ? 'assistant' : 'user';
      const content = String(message && message.content || '').trim().slice(0, 12000);
      if (!content) continue;
      const previous = normalized[normalized.length - 1];
      if (previous && previous.role === role) {
        previous.content = (previous.content + '\n\n' + content).slice(0, 12000);
      } else {
        normalized.push({ role, content });
      }
    }
    while (normalized.length && normalized[normalized.length - 1].role === 'assistant') normalized.pop();
    return normalized.slice(-12);
  }

  function validateOutgoing(text, attachments) {
    const content = String(text || '').trim();
    const extra = (Array.isArray(attachments) ? attachments : [])
      .map((item) => String(item && (item.extractedText || item.notice || '') || ''))
      .join('\n\n');
    const total = content.length + extra.length;
    if (!content && !(Array.isArray(attachments) && attachments.length)) {
      return 'Digite uma mensagem ou anexe um arquivo.';
    }
    if (total > 12000) return 'A mensagem excede o limite de 12.000 caracteres.';
    return null;
  }

  function sanitizeLang(lang) {
    return String(lang || '').toLowerCase().replace(/[^a-z0-9+#-]/g, '').slice(0, 20);
  }

  function codeBlockHtml(block) {
    return '<div class="pro-code"><div class="pro-code-head"><span>' + esc(block.lang || 'texto') +
      '</span><button type="button" class="pro-mini-btn pro-code-copy" data-copy-code aria-label="Copiar código" title="Copiar código">' +
      icon('copy') + '</button></div>' +
      '<pre><code>' + esc(block.code) + '</code></pre></div>';
  }

  function renderMarkdown(value) {
    const source = String(value == null ? '' : value).replace(/\r\n?/g, '\n');
    const codeBlocks = [];
    const inlineCodes = [];
    let text = source.replace(/```([^\n`]*)\n?([\s\S]*?)```/g, (match, lang, code) => {
      const index = codeBlocks.push({
        lang: sanitizeLang(lang),
        code: String(code).replace(/^\n|\n$/g, '')
      }) - 1;
      return '\u0000CODE' + index + '\u0000';
    });
    text = text.replace(/`([^`\n]+)`/g, (match, code) => {
      const index = inlineCodes.push(code) - 1;
      return '\u0001INL' + index + '\u0001';
    });
    text = esc(text);
    text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g,
      (match, label, url) => label + ' <span class="pro-url">' + url + '</span>');
    text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');

    const lines = text.split('\n');
    const out = [];
    let paragraph = [];
    let listType = null;
    let table = [];

    function flushParagraph() {
      if (!paragraph.length) return;
      out.push('<p>' + paragraph.join('<br>') + '</p>');
      paragraph = [];
    }
    function flushList() {
      if (!listType) return;
      out.push('<' + listType + '>' + (listType === 'ol'
        ? state._listBuffer.map((item) => '<li>' + item + '</li>').join('')
        : state._listBuffer.map((item) => '<li>' + item + '</li>').join('')) + '</' + listType + '>');
      listType = null;
      state._listBuffer = [];
    }
    function flushTable() {
      if (!table.length) return;
      const rows = table.filter((row, index) => !(index === 1 && /^[\s|:-]+$/.test(row)));
      const cells = rows.map((row) => row.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim()));
      if (cells.length) {
        out.push('<table><thead><tr>' + cells[0].map((cell) => '<th>' + cell + '</th>').join('') + '</tr></thead><tbody>' +
          cells.slice(1).map((row) => '<tr>' + row.map((cell) => '<td>' + cell + '</td>').join('') + '</tr>').join('') +
          '</tbody></table>');
      }
      table = [];
    }
    state._listBuffer = [];

    for (const line of lines) {
      const trimmed = line.trim();
      const codeMatch = trimmed.match(/^\u0000CODE(\d+)\u0000$/);
      if (codeMatch) {
        flushParagraph(); flushList(); flushTable();
        out.push(codeBlocks[Number(codeMatch[1])] ? codeBlockHtml(codeBlocks[Number(codeMatch[1])]) : '');
        continue;
      }
      if (/^\|.*\|$/.test(trimmed)) {
        flushParagraph(); flushList();
        table.push(trimmed);
        continue;
      }
      flushTable();
      const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
      if (heading) {
        flushParagraph(); flushList();
        const level = Math.min(heading[1].length + 2, 6);
        out.push('<h' + level + '>' + heading[2] + '</h' + level + '>');
        continue;
      }
      const quote = trimmed.match(/^&gt;\s?(.*)$/);
      if (quote) {
        flushParagraph(); flushList();
        out.push('<blockquote>' + quote[1] + '</blockquote>');
        continue;
      }
      const ordered = trimmed.match(/^\d+[.)]\s+(.*)$/);
      const unordered = trimmed.match(/^[-*]\s+(.*)$/);
      if (ordered || unordered) {
        flushParagraph();
        const type = ordered ? 'ol' : 'ul';
        if (listType && listType !== type) flushList();
        listType = type;
        state._listBuffer.push((ordered || unordered)[1]);
        continue;
      }
      flushList();
      if (!trimmed) flushParagraph();
      else paragraph.push(trimmed);
    }
    flushParagraph(); flushList(); flushTable();

    let html = out.join('\n');
    html = html.replace(/\u0000CODE(\d+)\u0000/g, (match, index) => (
      codeBlocks[Number(index)] ? codeBlockHtml(codeBlocks[Number(index)]) : ''
    ));
    html = html.replace(/\u0001INL(\d+)\u0001/g, (match, index) => (
      '<code>' + esc(inlineCodes[Number(index)] || '') + '</code>'
    ));
    return html;
  }

  function buildDom() {
    if ($('proApp')) return;
    const app = document.createElement('div');
    app.className = 'pro-app';
    app.id = 'proApp';
    app.innerHTML = `
      <aside class="pro-sidebar" id="proSidebar" aria-label="Navegação do ORION IA">
        <div class="pro-sidebar-head">
          <div class="pro-sidebar-top">
            <div class="pro-brand">
              <span class="pro-brand-mark" aria-hidden="true"><img src="assets/orion.svg" alt=""></span>
              <span class="pro-brand-copy"><strong>ORION <b>IA</b></strong><small>Assistente de IA</small></span>
            </div>
            <button class="pro-icon-btn pro-sidebar-toggle" id="proSidebarModeBtn" type="button" aria-controls="proSidebar" aria-expanded="true" aria-label="Recolher barra lateral" title="Recolher barra lateral">${icon('sidebarCollapse')}</button>
          </div>
          <button class="pro-new-chat" id="proNewChat" type="button" title="Nova conversa (Ctrl+N)" aria-label="Nova conversa">${icon('plus')}<span>Nova conversa</span><kbd>Ctrl N</kbd></button>
          <button class="pro-add-project" id="proAddProject" type="button" title="Selecionar pasta inteira do projeto" aria-label="Adicionar projeto">${icon('folder')}<span>Adicionar projeto</span></button>
        </div>
        <div class="pro-sidebar-body">
          <div class="pro-project-chip" id="proProjectChip"></div>
          <section class="pro-side-section" aria-labelledby="proProjectsLabel">
            <div class="pro-section-head">
              <span class="pro-section-title" id="proProjectsLabel">PROJETOS</span>
              <button class="pro-section-action" id="proNewProject" type="button" title="Criar novo projeto" aria-label="Criar novo projeto">${icon('plus')}<span>Novo projeto</span></button>
            </div>
            <div class="pro-project-list" id="proProjectList" role="list" aria-label="Projetos"></div>
          </section>
          <section class="pro-side-section pro-chats-section" aria-labelledby="proChatsLabel">
            <div class="pro-section-head">
              <span class="pro-section-title" id="proChatsLabel">CONVERSAS</span>
              <button class="pro-section-action" id="proNewChatSection" type="button" title="Criar nova conversa no projeto atual" aria-label="Nova conversa">${icon('plus')}<span>Nova conversa</span></button>
            </div>
            <div class="pro-history" id="proHistory" role="list" aria-label="Histórico de conversas"></div>
          </section>
        </div>
        <div class="pro-side-foot">
          <div class="pro-profile">
            <span class="pro-profile-mark" aria-hidden="true"><img src="assets/orion.svg" alt=""></span>
            <span class="pro-profile-copy"><strong id="proProfileName">ORION IA</strong><small id="proStatusText">Verificando conexão…</small></span>
            <span class="pro-dot" id="proStatusDot" role="img" aria-label="Verificando conexão" title="Verificando conexão"></span>
          </div>
          <button class="pro-side-link pro-side-link-studio" id="proOpenStudio" type="button" title="Abrir o Estúdio de produção musical e audiovisual" aria-label="Abrir Estúdio">${icon('studio')}<span>Estúdio de produção</span></button>
          <button class="pro-side-link" id="proOpenSettingsSide" type="button" title="Configurações (Ctrl+,)" aria-label="Configurações">${icon('settings')}<span>Configurações</span><kbd>Ctrl ,</kbd></button>
        </div>
      </aside>

      <main class="pro-main" id="proMain">
        <header class="pro-header">
          <div class="pro-header-title">
            <h1 id="proTitle">Nova conversa</h1>
          </div>
          <div class="pro-header-actions">
            <span class="pro-status-pill" id="proStatusPill"><i class="pro-dot" id="proHeaderDot"></i><span id="proStatusShort">Local</span></span>
            <button class="pro-icon-btn" id="proPlanOpen" type="button" title="Planejar tarefa" aria-label="Planejar tarefa">${icon('plan')}</button>
            <div class="pro-menu-anchor">
              <button class="pro-icon-btn" id="proChatMenuBtn" type="button" aria-haspopup="true" aria-expanded="false" aria-label="Ações da conversa">${icon('more')}</button>
              <div class="pro-menu" id="proChatMenu" role="menu" hidden>
                <button type="button" role="menuitem" data-chat-action="rename">${icon('edit')} Renomear</button>
                <button type="button" role="menuitem" data-chat-action="archive">${icon('archive')} Arquivar</button>
                <button type="button" role="menuitem" data-chat-action="restore">${icon('restore')} Restaurar</button>
                <button type="button" role="menuitem" data-chat-action="duplicate">${icon('branch')} Duplicar</button>
                <button type="button" role="menuitem" data-chat-action="export">${icon('download')} Exportar</button>
                <button type="button" role="menuitem" class="danger" data-chat-action="delete">${icon('trash')} Excluir</button>
              </div>
            </div>
            <button class="pro-icon-btn" id="proExport" type="button" title="Exportar conversa" aria-label="Exportar conversa">${icon('download')}</button>
          </div>
        </header>

        <div class="pro-scroll" id="proScroll">
          <div class="pro-messages" id="proMessages" role="log" aria-live="off" aria-label="Histórico de mensagens"></div>
          <div class="pro-activity" id="proActivity" role="status" aria-live="polite">
            <span class="pro-activity-dot" aria-hidden="true"></span>
            <span><span id="proActivityText">Pronto. Envie uma mensagem para começar.</span><ul class="pro-tool-list" id="proToolList"></ul></span>
          </div>
        </div>

        <div class="pro-composer-wrap">
          <div class="pro-composer" id="proComposer">
            <div class="pro-attachments" id="proAttachments"></div>
            <textarea class="pro-input" id="proInput" rows="1" placeholder="Pergunte ao ORION IA…" aria-label="Mensagem"></textarea>
            <div class="pro-composer-row">
              <button class="pro-icon-btn" id="proAttach" type="button" title="Anexar arquivos" aria-label="Anexar arquivos">${icon('attach')}</button>
              <span class="pro-composer-spacer"></span>
              <span class="pro-char-count" id="proCharCount" aria-live="off"></span>
              <div class="pro-composer-controls">
                <button class="pro-composer-settings" id="proAgentButton" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="proAgentPopover" aria-label="Selecionar agente ORION e esforço" title="Agentes ORION IA">${icon('sliders')}</button>
              </div>
              <button class="pro-stop-btn" id="proStop" type="button" title="Interromper geração" aria-label="Interromper geração" hidden>${icon('stop')}</button>
              <button class="pro-send-btn" id="proSend" type="button" title="Enviar mensagem" aria-label="Enviar mensagem">${icon('send')}</button>
            </div>
            <div class="pro-hint">Enter envia · Shift + Enter cria uma nova linha</div>
          </div>
          <div class="pro-agent-popover" id="proAgentPopover" role="dialog" aria-labelledby="proAgentPopoverTitle" aria-modal="false" hidden>
            <div class="pro-agent-popover-head">
              <span id="proAgentPopoverTitle">AGENTES ORION IA</span>
              <button class="pro-agent-popover-close" id="proAgentPopoverClose" type="button" aria-label="Fechar seleção de agente" title="Fechar">${icon('close')}</button>
            </div>
            <div class="pro-agent-popover-field">
              <div class="pro-agent-popover-field-head">
                <span class="pro-agent-popover-field-label">AGENTE</span>
                <span class="pro-agent-popover-count" id="proAgentPopoverCount" aria-live="polite">Agentes encontrados: 0</span>
              </div>
              <div class="pro-agent-list" id="proAgentPopoverAgent" role="listbox" aria-label="Agente ORION" tabindex="-1"></div>
            </div>
            <div class="pro-agent-popover-field">
              <label for="proAgentPopoverEffort">ESFORÇO</label>
              <select class="pro-select" id="proAgentPopoverEffort" aria-label="Esforço do agente"></select>
            </div>
            <p class="pro-agent-popover-status" id="proAgentPopoverStatus" role="status" aria-live="polite"></p>
          </div>
        </div>

        <div class="pro-splitter" id="proSplitter" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Redimensionar conversa e pré-visualização" aria-valuemin="42" aria-valuemax="75" aria-valuenow="55" title="Arraste para ajustar a conversa e a pré-visualização">
          <span class="pro-splitter-grip" aria-hidden="true"><i></i><i></i></span>
        </div>

        <section class="pro-preview" id="proPreview" aria-label="Pré-visualização" data-state="empty" data-mode="code">
          <header class="pro-preview-head">
            <span class="pro-preview-icon" aria-hidden="true">${icon('eye')}</span>
            <h2>Pré-visualização</h2>
            <span class="pro-preview-spacer"></span>
            <div class="pro-preview-mode" id="proPreviewMode" role="radiogroup" aria-label="Modo de visualização">
              <button class="pro-preview-mode-btn" id="proPreviewModeCode" type="button" role="radio" aria-checked="true" data-preview-mode="code" title="Exibir código">CÓDIGO</button>
              <button class="pro-preview-mode-btn" id="proPreviewModeInterface" type="button" role="radio" aria-checked="false" data-preview-mode="interface" title="Exibir interface">INTERFACE</button>
            </div>
            <div class="pro-preview-actions">
              <button class="pro-icon-btn" id="proPreviewRefresh" type="button" title="Atualizar visualização" aria-label="Atualizar visualização">${icon('refresh')}</button>
              <button class="pro-icon-btn" id="proPreviewExpand" type="button" aria-pressed="false" title="Expandir pré-visualização" aria-label="Expandir pré-visualização">${icon('expandPreview')}</button>
            </div>
          </header>
          <div class="pro-preview-meta" id="proPreviewMeta" hidden></div>
          <div class="pro-preview-content" id="proPreviewContent" tabindex="-1"></div>
        </section>
      </main>
    `;

    const approval = document.createElement('div');
    approval.className = 'pro-backdrop';
    approval.id = 'proApprovalBackdrop';
    approval.hidden = true;
    approval.innerHTML = `
      <div class="pro-modal" role="dialog" aria-modal="true" aria-labelledby="proApprovalTitle">
        <div class="pro-modal-head"><span class="pro-modal-icon">${icon('shield')}</span><div><h2 id="proApprovalTitle">Autorização de ferramenta</h2><p id="proApprovalQueue">Solicitação 1 de 1</p></div></div>
        <p>O modelo solicitou a ferramenta <strong id="proApprovalTool">—</strong>.</p>
        <pre id="proApprovalArgs">{}</pre>
        <p class="pro-countdown" id="proApprovalCountdown">Expira em 90 s</p>
        <div class="pro-modal-actions">
          <button class="pro-btn" id="proApprovalDeny" type="button">Negar</button>
          <button class="pro-btn primary" id="proApprovalAllow" type="button">Autorizar</button>
        </div>
      </div>`;

    const confirm = document.createElement('div');
    confirm.className = 'pro-backdrop';
    confirm.id = 'proConfirmBackdrop';
    confirm.hidden = true;
    confirm.innerHTML = `
      <div class="pro-modal pro-confirm" role="dialog" aria-modal="true" aria-labelledby="proConfirmTitle">
        <h2 id="proConfirmTitle">Confirmar ação</h2>
        <p id="proConfirmMessage">Esta ação não pode ser desfeita.</p>
        <div class="pro-modal-actions">
          <button class="pro-btn" id="proConfirmCancel" type="button">Cancelar</button>
          <button class="pro-btn danger solid" id="proConfirmOk" type="button">Confirmar</button>
        </div>
      </div>`;

    const projectModal = document.createElement('div');
    projectModal.className = 'pro-backdrop';
    projectModal.id = 'proProjectModalBackdrop';
    projectModal.hidden = true;
    projectModal.innerHTML = `
      <div class="pro-modal pro-project-modal" role="dialog" aria-modal="true" aria-labelledby="proProjectModalTitle">
        <div class="pro-modal-head"><span class="pro-modal-icon">${icon('folder')}</span><div><h2 id="proProjectModalTitle">Criar novo projeto</h2><p>A pasta de trabalho é opcional. As conversas ficam separadas por projeto.</p></div></div>
        <form id="proProjectForm" novalidate>
          <label class="pro-form-field" for="proProjectName">
            <span>Nome do projeto</span>
            <input id="proProjectName" type="text" maxlength="80" autocomplete="off" aria-label="Nome do projeto" placeholder="Ex.: Pesquisa local">
          </label>
          <div class="pro-form-field">
            <span>Pasta de trabalho <small>opcional</small></span>
            <div class="pro-folder-picker">
              <button class="pro-btn" id="proProjectChooseFolder" type="button">Escolher uma pasta</button>
              <span class="pro-folder-name" id="proProjectFolderName" title="Nenhuma pasta selecionada">Nenhuma pasta selecionada</span>
              <button class="pro-folder-clear" id="proProjectClearFolder" type="button" aria-label="Remover pasta selecionada" title="Remover pasta selecionada" hidden>${icon('close')}</button>
            </div>
          </div>
          <p class="pro-form-error" id="proProjectModalError" role="alert" hidden></p>
          <div class="pro-modal-actions">
            <button class="pro-btn" id="proProjectCancel" type="button">Cancelar</button>
            <button class="pro-btn primary" id="proProjectCreate" type="submit">Criar</button>
          </div>
        </form>
      </div>`;

    const planModal = document.createElement('div');
    planModal.className = 'pro-backdrop';
    planModal.id = 'proPlanBackdrop';
    planModal.hidden = true;
    planModal.innerHTML = `
      <section class="pro-modal pro-plan-modal" role="dialog" aria-modal="true" aria-labelledby="proPlanTitle">
        <div class="pro-modal-head">
          <span class="pro-modal-icon">${icon('plan')}</span>
          <div><h2 id="proPlanTitle">Planejar tarefa</h2><p>Revise uma prévia antes de decidir como prosseguir.</p></div>
        </div>
        <p class="pro-plan-note">Esta ação analisa a tarefa e a pasta do projeto autorizada. Ela não inicia nem executa etapas.</p>
        <p class="pro-plan-scope" id="proPlanScope"></p>
        <label class="pro-form-field" for="proPlanInput">
          <span>Descreva a tarefa</span>
          <textarea class="pro-plan-input" id="proPlanInput" rows="4" maxlength="4000" placeholder="O que você quer planejar?"></textarea>
        </label>
        <p class="pro-plan-status" id="proPlanStatus" role="status" aria-live="polite"></p>
        <pre class="pro-plan-output" id="proPlanOutput" tabindex="0" aria-label="Etapas previstas" hidden></pre>
        <div class="pro-modal-actions">
          <button class="pro-btn" id="proPlanClose" type="button">Fechar</button>
          <button class="pro-btn primary" id="proPlanGenerate" type="button">Gerar prévia</button>
        </div>
      </section>`;

    const settings = document.createElement('section');
    settings.className = 'pro-settings';
    settings.id = 'proSettingsPanel';
    settings.hidden = true;
    settings.setAttribute('aria-label', 'Central de configurações');
    settings.innerHTML = `
      <nav class="pro-settings-nav" id="proSettingsNavRoot" aria-label="Navegação de configurações">
        <div class="pro-settings-nav-top">
          <button class="pro-settings-back" id="proSettingsClose" type="button" aria-label="Voltar ao aplicativo">${icon('back')}<span>Voltar ao aplicativo</span></button>
          <button class="pro-icon-btn" id="proSettingsNavCollapse" type="button" aria-label="Recolher navegação" aria-expanded="true" title="Recolher navegação">${icon('sidebar')}</button>
        </div>
        <div class="pro-settings-search-wrap" role="search">
          ${icon('search')}
          <input class="pro-settings-search" id="proSettingsSearch" type="search" placeholder="Pesquisar configurações" aria-label="Pesquisar configurações" autocomplete="off">
        </div>
        <div class="pro-settings-nav-list" id="proSettingsNav" role="list" aria-label="Categorias de configuração"></div>
        <div class="pro-settings-results" id="proSettingsResults" role="list" aria-label="Resultados da pesquisa" aria-live="polite" hidden></div>
        <div class="pro-settings-nav-foot"><span class="pro-brand-mark" aria-hidden="true"><img src="assets/orion.svg" alt=""></span><span><strong>ORION IA</strong><small>Configurações locais</small></span></div>
      </nav>
      <div class="pro-settings-main" id="proSettingsMain">
        <section class="pro-settings-content" id="proSettingsContent" aria-label="Conteúdo da categoria selecionada"></section>
      </div>
      <footer class="pro-settings-foot">
        <span class="pro-settings-foot-label">Alterações salvas neste dispositivo</span>
        <span class="pro-settings-spacer"></span>
        <button class="pro-btn" id="proSettingsRestore" type="button">Restaurar padrões</button>
        <button class="pro-btn" id="proSettingsCancel" type="button">Cancelar</button>
        <button class="pro-btn primary" id="proSettingsSave" type="button">Salvar</button>
      </footer>`;

    const toast = document.createElement('div');
    toast.className = 'pro-toast';
    toast.id = 'proToast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');

    document.body.append(app, approval, confirm, projectModal, planModal, settings, toast);
  }

  function cacheRefs() {
    [
      'proApp', 'proSidebar', 'proSidebarModeBtn', 'proNewChat', 'proAddProject', 'proProjectChip', 'proProjectsLabel',
      'proNewProject', 'proProjectList', 'proChatsLabel', 'proNewChatSection', 'proHistory',
      'proOpenSettingsSide', 'proOpenStudio', 'proStatusText', 'proStatusDot', 'proProfileName',
      'proTitle', 'proAgentButton', 'proStatusPill', 'proHeaderDot',
      'proStatusShort', 'proChatMenuBtn', 'proChatMenu', 'proExport',
      'proMain', 'proSplitter', 'proPreview', 'proPreviewRefresh', 'proPreviewExpand',
      'proPreviewMeta', 'proPreviewContent', 'proPreviewMode',
      'proPreviewModeCode', 'proPreviewModeInterface',
      'proPreviewSource', 'proPreviewEditor', 'proPreviewInterfaceFrame',
      'proScroll', 'proMessages', 'proActivityText', 'proToolList', 'proAttachments', 'proInput',
      'proAttach', 'proCharCount', 'proStop', 'proSend', 'proApprovalBackdrop',
      'proAgentPopover', 'proAgentPopoverClose', 'proAgentPopoverAgent', 'proAgentPopoverCount',
      'proAgentPopoverEffort', 'proAgentPopoverStatus',
      'proApprovalTool', 'proApprovalArgs', 'proApprovalQueue', 'proApprovalCountdown',
      'proApprovalDeny', 'proApprovalAllow', 'proConfirmBackdrop', 'proConfirmTitle',
      'proConfirmMessage', 'proConfirmOk', 'proConfirmCancel',
      'proProjectModalBackdrop', 'proProjectForm', 'proProjectName', 'proProjectChooseFolder',
      'proProjectFolderName', 'proProjectClearFolder', 'proProjectModalError',
      'proProjectCancel', 'proProjectCreate', 'proPlanOpen', 'proPlanBackdrop', 'proPlanScope',
      'proPlanInput', 'proPlanStatus', 'proPlanOutput', 'proPlanClose', 'proPlanGenerate', 'proSettingsPanel',
      'proSettingsClose', 'proSettingsNavRoot', 'proSettingsNavCollapse', 'proSettingsSearch',
      'proSettingsNav', 'proSettingsResults', 'proSettingsMain', 'proSettingsContent',
      'proSettingsRestore', 'proSettingsCancel', 'proSettingsSave', 'proToast'
    ].forEach((id) => { refs[id] = $(id); });
  }

  function updateInert() {
    const modalOpen = !!(refs.proConfirmBackdrop && !refs.proConfirmBackdrop.hidden) ||
      !!(refs.proApprovalBackdrop && !refs.proApprovalBackdrop.hidden) ||
      !!(refs.proProjectModalBackdrop && !refs.proProjectModalBackdrop.hidden) ||
      !!(refs.proPlanBackdrop && !refs.proPlanBackdrop.hidden);
    const settingsOpen = !!(refs.proSettingsPanel && !refs.proSettingsPanel.hidden);
    if (refs.proApp) refs.proApp.inert = settingsOpen || modalOpen;
    if (refs.proSettingsPanel) refs.proSettingsPanel.inert = settingsOpen && modalOpen;
  }

  function restoreFocus(element, fallback) {
    const target = element && typeof element.focus === 'function' && document.contains && document.contains(element)
      ? element : fallback;
    if (target && typeof target.focus === 'function') target.focus();
  }

  function showToast(message, duration) {
    if (!refs.proToast) return;
    refs.proToast.textContent = String(message || '');
    refs.proToast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => refs.proToast.classList.remove('visible'), duration || 3600);
  }

  function setActivity(text, busy) {
    if (refs.proActivityText) refs.proActivityText.textContent = String(text || 'Sem atividade em andamento.');
    if (refs.proActivityText) refs.proActivityText.parentElement.parentElement.classList.toggle('busy', Boolean(busy));
    if (refs.proToolList) {
      refs.proToolList.replaceChildren();
      state.toolActivity.slice(0, 6).forEach((activity) => {
        const item = document.createElement('li');
        item.textContent = String(activity.tool || 'ferramenta') + ' · ' + String(activity.state || '—');
        refs.proToolList.appendChild(item);
      });
    }
  }

  function isNearBottom() {
    if (!refs.proScroll) return true;
    const el = refs.proScroll;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 96;
  }

  function scrollBottom(force) {
    if (!refs.proScroll) return;
    if (force || isNearBottom()) refs.proScroll.scrollTop = refs.proScroll.scrollHeight;
  }

  function setBody(element, content, streaming) {
    if (!element) return;
    if (content) {
      element.innerHTML = renderMarkdown(content);
      element.dataset.empty = 'false';
    } else {
      element.textContent = '';
      element.dataset.empty = streaming ? 'true' : 'false';
    }
  }

  function renderProjects() {
    if (!refs.proProjectList) return;
    const activeProjects = state.projects || [];
    const archivedProjects = state.archivedProjects || [];
    refs.proProjectList.replaceChildren();
    if (!activeProjects.length && !archivedProjects.length) {
      const empty = document.createElement('div');
      empty.className = 'pro-empty';
      empty.textContent = 'Nenhum projeto importado.';
      const hint = document.createElement('div');
      hint.className = 'pro-empty-hint';
      hint.textContent = 'Use “Adicionar projeto” para importar uma pasta.';
      refs.proProjectList.appendChild(empty);
      refs.proProjectList.appendChild(hint);
      return;
    }
    if (!activeProjects.length) {
      const empty = document.createElement('div');
      empty.className = 'pro-empty';
      empty.textContent = 'Nenhum projeto ativo.';
      refs.proProjectList.appendChild(empty);
    }
    const appendProject = (project) => {
      const isArchived = project.archived === true;
      const isActive = !isArchived && project.id === state.activeProjectId;
      const row = document.createElement('div');
      row.className = 'pro-project-item' + (isActive ? ' active' : '') + (isArchived ? ' archived' : '');
      row.setAttribute('role', 'listitem');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pro-project-select';
      button.dataset.projectSelect = project.id;
      button.setAttribute('aria-current', isActive ? 'true' : 'false');
      if (isArchived) {
        button.disabled = true;
        button.setAttribute('aria-disabled', 'true');
      }
      const rail = document.createElement('span');
      rail.className = 'pro-rail-icon';
      rail.setAttribute('aria-hidden', 'true');
      rail.innerHTML = icon(isArchived ? 'archive' : 'folder');
      button.appendChild(rail);
      const name = document.createElement('span');
      name.className = 'pro-project-name';
      name.textContent = project.name;
      button.appendChild(name);
      if (project.workspacePath) {
        const meta = document.createElement('span');
        meta.className = 'pro-project-meta' + (project.workspaceStatus === 'unavailable' ? ' unavailable' : '');
        meta.textContent = (project.workspaceStatus === 'unavailable' ? 'Pasta indisponível · ' : 'Pasta · ') +
          baseName(project.workspacePath);
        button.appendChild(meta);
        button.title = project.name + ' · ' + project.workspacePath +
          (project.workspaceStatus === 'unavailable' ? ' (indisponível)' : '');
      } else {
        button.title = 'Projeto: ' + project.name;
      }
      if (isArchived) button.title = 'Projeto arquivado: ' + project.name;
      button.setAttribute('aria-label', button.title);
      row.appendChild(button);
      // Botão de menu de contexto (três pontinhos)
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'pro-project-more';
      moreBtn.dataset.projectMore = project.id;
      moreBtn.title = 'Ações do projeto';
      moreBtn.setAttribute('aria-label', 'Ações do projeto: ' + project.name);
      moreBtn.innerHTML = icon('more');
      row.appendChild(moreBtn);
      refs.proProjectList.appendChild(row);
    };
    for (const project of activeProjects) appendProject(project);
    if (archivedProjects.length) {
      const heading = document.createElement('div');
      heading.className = 'pro-empty-hint pro-project-archived-heading';
      heading.setAttribute('role', 'heading');
      heading.setAttribute('aria-level', '3');
      heading.textContent = 'Arquivados (' + archivedProjects.length + ')';
      refs.proProjectList.appendChild(heading);
      for (const project of archivedProjects) appendProject(project);
    }
  }

  function renderHistory() {
    if (!refs.proHistory) return;
    const groups = groupHistory(chatsForProject(state.activeProjectId), '');
    refs.proHistory.replaceChildren();
    closeHistoryMenu();
    if (!groups.length) {
      const empty = document.createElement('div');
      empty.className = 'pro-empty';
      empty.textContent = 'Nenhuma conversa neste projeto. Crie uma nova.';
      refs.proHistory.appendChild(empty);
      return;
    }
    for (const group of groups) {
      const label = document.createElement('div');
      label.className = 'pro-section-label';
      label.textContent = group.label;
      refs.proHistory.appendChild(label);
      for (const chat of group.items) {
        const row = document.createElement('div');
        row.className = 'pro-history-item' + (chat.id === state.activeChatId ? ' active' : '');
        row.dataset.chatId = chat.id;
        row.setAttribute('role', 'listitem');
        const select = document.createElement('button');
        select.type = 'button';
        select.className = 'pro-history-select';
        select.dataset.historySelect = chat.id;
        const title = chat.title || 'Conversa';
        const rail = document.createElement('span');
        rail.className = 'pro-rail-icon';
        rail.setAttribute('aria-hidden', 'true');
        rail.innerHTML = icon('chat');
        const label = document.createElement('span');
        label.className = 'pro-history-label';
        label.textContent = title;
        select.append(rail, label);
        select.title = title;
        select.setAttribute('aria-label', 'Conversa: ' + title);
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'pro-history-more';
        more.dataset.historyMore = chat.id;
        more.title = 'Ações da conversa';
        more.setAttribute('aria-label', 'Ações da conversa: ' + title);
        more.innerHTML = icon('more');
        row.append(select, more);
        refs.proHistory.appendChild(row);
      }
    }
  }

  function closeHistoryMenu() {
    if (!historyMenu) return;
    historyMenu.remove();
    historyMenu = null;
    document.removeEventListener('click', closeHistoryMenuOnOutsideClick);
  }

  function openHistoryMenu(chatId, button) {
    closeHistoryMenu();
    const chat = state.chats.find((item) => item.id === chatId);
    if (!chat) return;
    const menu = document.createElement('div');
    menu.className = 'pro-history-menu';
    menu.setAttribute('role', 'menu');
    const actions = [
      ['rename', 'Renomear', 'edit'],
      [chat.archived ? 'restore' : 'archive', chat.archived ? 'Restaurar' : 'Arquivar', chat.archived ? 'restore' : 'archive'],
      ['duplicate', 'Duplicar', 'branch'],
      ['delete', 'Excluir', 'trash']
    ];
    for (const [action, label, glyph] of actions) {
      const item = document.createElement('button');
      item.type = 'button';
      item.setAttribute('role', 'menuitem');
      item.className = action === 'delete' ? 'danger' : '';
      item.dataset.historyAction = action;
      item.dataset.chatId = chatId;
      item.innerHTML = icon(glyph) + '<span>' + label + '</span>';
      menu.appendChild(item);
    }
    // Anexa ao body para evitar clipping por overflow da sidebar
    document.body.appendChild(menu);
    // Posiciona o menu alinhado à direita do botão (dropdown)
    const rect = button.getBoundingClientRect();
    const menuWidth = 200; // largura fixa do dropdown
    let left = rect.right - menuWidth;
    let top = rect.bottom + 4;
    
    // Ajusta se sair da tela à esquerda
    const viewportWidth = window.innerWidth;
    if (left < 8) left = 8;
    // Ajusta se sair da tela à direita
    if (left + menuWidth > viewportWidth - 8) left = viewportWidth - menuWidth - 8;
    // Ajusta se sair da tela embaixo (prefere abrir acima)
    const viewportHeight = window.innerHeight;
    if (top + 200 > viewportHeight - 8) {
      top = rect.top - 200 - 4;
    }
    
    menu.style.position = 'fixed';
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    menu.style.width = menuWidth + 'px';
    menu.style.zIndex = '10000';
    historyMenu = menu;
    // Fecha ao clicar fora
    setTimeout(() => {
      document.addEventListener('click', closeHistoryMenuOnOutsideClick, { once: true });
    }, 0);
  }

  function closeHistoryMenuOnOutsideClick(event) {
    if (historyMenu && !historyMenu.contains(event.target)) {
      const moreBtn = event.target.closest('[data-history-more]');
      if (!moreBtn) {
        closeHistoryMenu();
      }
    }
  }

  let projectMenu = null;

  function closeProjectMenu() {
    if (!projectMenu) return;
    projectMenu.remove();
    projectMenu = null;
    document.removeEventListener('click', closeProjectMenuOnOutsideClick);
  }

  function closeProjectMenuOnOutsideClick(event) {
    if (projectMenu && !projectMenu.contains(event.target)) {
      const moreBtn = event.target.closest('[data-project-more]');
      if (!moreBtn) {
        closeProjectMenu();
      }
    }
  }

  function openProjectMenu(projectId, button) {
    closeProjectMenu();
    closeHistoryMenu();
    const project = [...state.projects, ...(state.archivedProjects || [])].find((item) => item.id === projectId);
    if (!project) return;
    const menu = document.createElement('div');
    menu.className = 'pro-history-menu'; // Reusa o mesmo estilo
    menu.setAttribute('role', 'menu');
    const isArchived = project.archived === true;
    const actions = isArchived ? [
      ['restore', 'Restaurar', 'restore'],
      ['remove', 'Remover da lista', 'trash']
    ] : [
      ['select', 'Abrir projeto', 'folder'],
      ['archive', 'Arquivar', 'archive'],
      ['remove', 'Remover da lista', 'trash']
    ];
    for (const [action, label, glyph] of actions) {
      const item = document.createElement('button');
      item.type = 'button';
      item.setAttribute('role', 'menuitem');
      item.className = action === 'remove' ? 'danger' : '';
      item.dataset.projectAction = action;
      item.dataset.projectId = projectId;
      item.innerHTML = icon(glyph) + '<span>' + label + '</span>';
      menu.appendChild(item);
    }
    // Anexa ao body para evitar clipping por overflow da sidebar
    document.body.appendChild(menu);
    // Posiciona o menu alinhado à direita do botão (dropdown)
    const rect = button.getBoundingClientRect();
    const menuWidth = 200;
    let left = rect.right - menuWidth;
    let top = rect.bottom + 4;

    const viewportWidth = window.innerWidth;
    if (left < 8) left = 8;
    if (left + menuWidth > viewportWidth - 8) left = viewportWidth - menuWidth - 8;

    const viewportHeight = window.innerHeight;
    if (top + 200 > viewportHeight - 8) {
      top = rect.top - 200 - 4;
    }

    menu.style.position = 'fixed';
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    menu.style.width = menuWidth + 'px';
    menu.style.zIndex = '10000';
    projectMenu = menu;
    setTimeout(() => {
      document.addEventListener('click', closeProjectMenuOnOutsideClick, { once: true });
    }, 0);
  }

  async function handleProjectAction(action, projectId) {
    closeProjectMenu();
    const project = [...state.projects, ...(state.archivedProjects || [])].find((p) => p.id === projectId);
    if (!project) return;

    try {
      if (action === 'select') {
        await selectProject(projectId);
      } else if (action === 'archive') {
        const wasActive = state.activeProjectId === projectId;
        if (bridge && typeof bridge.uiProjectsArchive === 'function') {
          await bridge.uiProjectsArchive(projectId);
        }
        await reloadProjects();
        if (wasActive) {
          syncProjectChip();
          ensureActiveChatForProject();
          renderHistory();
          renderMessages(true);
        }
        showToast('Projeto arquivado.');
      } else if (action === 'restore') {
        if (bridge && typeof bridge.uiProjectsRestore === 'function') {
          await bridge.uiProjectsRestore(projectId);
        }
        await reloadProjects();
        showToast('Projeto restaurado.');
      } else if (action === 'remove') {
        const ok = await openConfirm({
          title: 'Remover projeto da lista',
          message: 'O projeto “' + project.name + '” será removido da lista. A pasta original e as conversas não serão excluídas.',
          confirmLabel: 'Remover',
          danger: true
        });
        if (!ok) return;
        if (bridge && typeof bridge.uiProjectsRemove === 'function') {
          await bridge.uiProjectsRemove(projectId);
        }
        await reloadProjects();
        showToast('Projeto removido da lista.');
      }
    } catch (error) {
      showToast('Falha: ' + error.message, 5000);
    }
  }

  function startRename(chatId, button) {
    const chat = state.chats.find((item) => item.id === chatId);
    const row = button && button.closest('.pro-history-item');
    const label = row && row.querySelector('.pro-history-select');
    if (!chat || !row || !label) return;
    let done = false;
    const input = document.createElement('input');
    input.className = 'pro-history-edit';
    input.type = 'text';
    input.maxLength = 120;
    input.value = chat.title || '';
    label.hidden = true;
    row.insertBefore(input, label.nextSibling);
    input.focus();
    input.select();
    async function commit() {
      if (done) return;
      done = true;
      const value = input.value.trim();
      if (value && value !== chat.title) {
        try {
          if (bridge && typeof bridge.sessionRename === 'function') await bridge.sessionRename(chatId, value.slice(0, 120));
          else { chat.title = value.slice(0, 120); await persistHistory(); }
          await reloadHistory();
        } catch (error) { showToast('Falha ao renomear: ' + error.message, 5000); }
      }
      renderHistory();
      renderMessages();
    }
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); commit(); }
      if (event.key === 'Escape') { done = true; renderHistory(); }
    });
    input.addEventListener('blur', commit, { once: true });
  }

  function persistHistory(history) {
    const payload = (Array.isArray(history) ? history : state.chats).slice(0, 100);
    persistChain = persistChain.then(async () => {
      if (!bridge || typeof bridge.saveHistory !== 'function') return;
      try { await bridge.saveHistory(payload); }
      catch (error) { showToast('Não foi possível salvar o histórico: ' + error.message, 5000); }
    });
    return persistChain;
  }

  async function reloadHistory() {
    if (!bridge || typeof bridge.loadHistory !== 'function') return;
    try {
      state.chats = normalizeHistory(await bridge.loadHistory());
      if (!state.chats.length) {
        state.chats.push(createConversation());
        await persistHistory();
      }
      if (!state.chats.some((chat) => chat.id === state.activeChatId)) {
        state.activeChatId = state.chats[0].id;
      }
      syncPreviewMode(false);
      renderHistory();
      renderMessages();
    } catch (error) { showToast('Não foi possível carregar o histórico: ' + error.message, 5000); }
  }

  async function reloadProjects() {
    state.projects = normalizeProjects([]);
    state.archivedProjects = normalizeProjects([]);
    state.activeProjectId = null;
    state.project = null;
    if (bridge && typeof bridge.uiProjectsList === 'function') {
      try {
        const result = await bridge.uiProjectsList();
        state.projects = normalizeProjects(result && result.projects)
          .filter((project) => project.archived !== true);
        const requested = result && result.activeProjectId;
        if (state.projects.length) {
          state.activeProjectId = state.projects.some((project) => project.id === requested)
            ? requested : state.projects[0].id;
          state.project = state.projects.find((p) => p.id === state.activeProjectId) || null;
        }
        if (typeof bridge.uiProjectsListArchived === 'function') {
          const archivedResult = await bridge.uiProjectsListArchived();
          state.archivedProjects = normalizeProjects(archivedResult && archivedResult.projects)
            .filter((project) => project.archived === true);
        }
      } catch (error) {
        showToast('Não foi possível carregar os projetos: ' + error.message, 5000);
      }
    }
    renderProjects();
  }

  function ensureActiveChatForProject() {
    const scoped = chatsForProject(state.activeProjectId);
    if (!scoped.length) {
      const chat = createConversation('Nova conversa', state.activeProjectId);
      state.chats.unshift(chat);
      state.chats = state.chats.slice(0, 100);
      state.activeChatId = chat.id;
      resetPreviewForChatChange();
      persistHistory();
      return true;
    }
    if (!scoped.some((chat) => chat.id === state.activeChatId)) {
      const sorted = scoped.slice().sort((a, b) =>
        String(b && b.updatedAt || '').localeCompare(String(a && a.updatedAt || '')));
      state.activeChatId = sorted[0].id;
      resetPreviewForChatChange();
      return true;
    }
    return false;
  }

  function workspaceStatusLabel(status) {
    return {
      preparing: 'preparando…',
      'ready-read': 'leitura',
      'ready-write': 'escrita autorizada',
      'permission-required': 'permissão necessária',
      'workspace-unavailable': 'pasta indisponível',
      'project-not-found': 'projeto não encontrado',
      general: 'conversa geral'
    }[status] || '';
  }

  function setWorkspaceStatus(status, detail = '') {
    state.workspaceStatus = { status, detail: String(detail || '') };
    syncProjectChip();
  }

  function workspaceStatusError(status) {
    return {
      'permission-required': 'A leitura desta pasta precisa ser autorizada pelo usuário.',
      'workspace-unavailable': 'A pasta do projeto está indisponível.',
      'project-not-found': 'O projeto associado não foi encontrado.'
    }[status] || 'Não foi possível preparar a pasta do projeto.';
  }

  async function prepareWorkspaceForProject(projectId, conversationId) {
    setWorkspaceStatus('preparing');
    if (!bridge || typeof bridge.uiProjectsSelect !== 'function') return { ok: true, workspace: null };
    try {
      const result = await bridge.uiProjectsSelect({ projectId, conversationId });
      if (!result || result.ok === false || !result.workspace || result.workspace.status !== 'ready') {
        const status = result && result.workspace && result.workspace.status || 'workspace-unavailable';
        setWorkspaceStatus(status, result && result.workspace && result.workspace.message || workspaceStatusError(status));
        return { ok: false, status, error: workspaceStatusError(status) };
      }
      setWorkspaceStatus(result.workspace.accessMode === 'write' ? 'ready-write' : 'ready-read');
      return { ok: true, workspace: result.workspace };
    } catch (error) {
      setWorkspaceStatus('workspace-unavailable', error.message);
      return { ok: false, status: 'workspace-unavailable', error: error.message };
    }
  }

  function preferredConversationForProject(projectId) {
    const scoped = chatsForProject(projectId);
    if (scoped.some(chat => chat.id === state.activeChatId)) return state.activeChatId;
    return scoped.length ? scoped[0].id : 'default';
  }

  async function selectProject(projectId) {
    if (!state.projects.some((project) => project.id === projectId) || projectId === state.activeProjectId) return;
    const previousProjectId = state.activeProjectId;
    const previousChatId = state.activeChatId;
    const previousProject = state.project;
    const previousWorkspace = state.workspaceStatus;
    const conversationId = preferredConversationForProject(projectId);
    const prepared = await prepareWorkspaceForProject(projectId, conversationId);
    if (!prepared.ok) {
      showToast(prepared.error, 5500);
      return;
    }
    state.activeProjectId = projectId;
    state.project = state.projects.find((p) => p.id === projectId) || null;
    syncProjectChip();
    ensureActiveChatForProject();
    if (state.activeChatId !== conversationId) {
      const next = await prepareWorkspaceForProject(projectId, state.activeChatId);
      if (!next.ok) {
        if (previousProjectId) await prepareWorkspaceForProject(previousProjectId, previousChatId || 'default');
        state.activeProjectId = previousProjectId;
        state.project = previousProject;
        state.activeChatId = previousChatId;
        state.workspaceStatus = previousWorkspace;
        syncProjectChip();
        renderProjects();
        renderHistory();
        renderMessages(true);
        showToast(next.error, 5500);
        return;
      }
    }
    clearComposer();
    closeMenus();
    renderProjects();
    renderHistory();
    renderMessages(true);
    const project = activeProject();
    showToast('Projeto "' + (project && project.name || 'sem nome') + '" ativado; pasta de trabalho pronta.', 3500);
  }

  function createConversation(title, projectId) {
    const now = new Date().toISOString();
    return {
      id: 'chat-' + uid(),
      title: String(title || 'Nova conversa').slice(0, 120),
      projectId: /^proj-[a-z0-9]{4,32}$/i.test(String(projectId || ''))
        ? projectId : (state.activeProjectId || null),
      messages: [],
      createdAt: now,
      updatedAt: now,
      archived: false,
      previewMode: 'code'
    };
  }

  async function newChat() {
    const chat = createConversation('Nova conversa', state.activeProjectId);
    if (chat.projectId) {
      const prepared = await prepareWorkspaceForProject(chat.projectId, chat.id);
      if (!prepared.ok) {
        showToast(prepared.error, 5500);
        return;
      }
    } else {
      setWorkspaceStatus('general');
    }
    state.chats.unshift(chat);
    state.chats = state.chats.slice(0, 100);
    state.activeChatId = chat.id;
    state.project = null;
    syncProjectChip();
    clearComposer();
    resetPreviewForChatChange();
    renderHistory();
    renderMessages();
    persistHistory();
    if (refs.proInput && state.settings.autoFocusInput) refs.proInput.focus();
    showToast('Nova conversa criada.');
  }

  async function selectChat(chatId) {
    const target = state.chats.find((chat) => chat.id === chatId);
    if (!target || (target.projectId || null) !== state.activeProjectId) return;
    if (target.projectId) {
      const prepared = await prepareWorkspaceForProject(target.projectId, chatId);
      if (!prepared.ok) {
        showToast(prepared.error, 5500);
        return;
      }
    } else {
      setWorkspaceStatus('general');
    }
    state.activeChatId = chatId;
    state.project = null;
    syncProjectChip();
    clearComposer();
    closeMenus();
    resetPreviewForChatChange();
    renderHistory();
    renderMessages(true);
  }

  async function renameCurrent(title) {
    const chat = activeChat();
    if (!chat) return;
    const value = String(title || '').trim().slice(0, 120);
    if (!value || value === chat.title) return;
    try {
      if (bridge && typeof bridge.sessionRename === 'function') await bridge.sessionRename(chat.id, value);
      else { chat.title = value; await persistHistory(); }
      await reloadHistory();
      showToast('Conversa renomeada.');
    } catch (error) { showToast('Falha ao renomear: ' + error.message, 5000); }
  }

  async function archiveCurrent(archived) {
    const chat = activeChat();
    if (!chat) return;
    try {
      const method = archived ? 'sessionArchive' : 'sessionRestore';
      if (bridge && typeof bridge[method] === 'function') await bridge[method](chat.id);
      else { chat.archived = archived; await persistHistory(); }
      await reloadHistory();
      showToast(archived ? 'Conversa arquivada.' : 'Conversa restaurada.');
    } catch (error) { showToast('Falha ao atualizar conversa: ' + error.message, 5000); }
  }

  function needsConfirmation() {
    return state.settings.confirmDestructive !== false;
  }

  async function deleteChat(chatId) {
    const chat = state.chats.find((item) => item.id === chatId);
    if (!chat) return;
    if (needsConfirmation()) {
      const ok = await openConfirm({
        title: 'Excluir conversa',
        message: 'A conversa “' + (chat.title || 'Conversa') + '” será removida do histórico local. Esta ação não pode ser desfeita.',
        confirmLabel: 'Excluir',
        danger: true
      });
      if (!ok) return;
    }
    const wasActive = state.activeChatId === chatId;
    const previousChats = state.chats.slice();
    try {
      // Remove imediatamente do estado local para feedback visual instantâneo.
      state.chats = state.chats.filter((item) => item.id !== chatId);
      if (bridge && typeof bridge.sessionDelete === 'function') {
        await bridge.sessionDelete(chatId);
      }
      // Sincroniza com o armazenamento persistente para confirmar a exclusão.
      await reloadHistory();
      // Verifica se a conversa realmente foi removida do armazenamento.
      const stillExists = state.chats.some((item) => item.id === chatId);
      if (stillExists) {
        // Rollback: o armazenamento não confirmou a exclusão, restaura localmente.
        state.chats = previousChats;
        throw new Error('O armazenamento não confirmou a exclusão da conversa.');
      }
      // Ajusta a conversa ativa se a excluída estava aberta.
      if (wasActive) {
        if (state.chats.length) {
          state.activeChatId = state.chats[0].id;
        } else {
          state.activeChatId = null;
        }
      }
      // Garante integridade: remove referências órfãs.
      state.chats = state.chats.filter((item) => item && typeof item.id === 'string');
      if (!state.chats.length) {
        state.chats.push(createConversation());
        await persistHistory();
        state.activeChatId = state.chats[0].id;
      }
      syncProjectChip();
      renderHistory();
      renderMessages(true);
      showToast('Conversa excluída.');
    } catch (error) {
      // Restaura o estado anterior em caso de falha.
      state.chats = previousChats;
      showToast('Falha ao excluir: ' + error.message, 5000);
    }
  }

  async function duplicateChat(chatId) {
    const source = state.chats.find((item) => item.id === chatId);
    if (!source) return;
    const copy = createConversation(String(source.title || 'Conversa').slice(0, 110) + ' (cópia)', source.projectId);
    copy.messages = source.messages.map((message) => ({ ...message, id: uid() }));
    state.chats.unshift(copy);
    state.chats = state.chats.slice(0, 100);
    state.activeChatId = copy.id;
    renderHistory();
    renderMessages(true);
    await persistHistory();
    showToast('Conversa duplicada.');
  }

  async function clearArchived() {
    const archived = state.chats.filter((chat) => chat.archived === true);
    if (!archived.length) { showToast('Não há conversas arquivadas.'); return; }
    if (needsConfirmation()) {
      const ok = await openConfirm({
        title: 'Limpar arquivadas',
        message: 'As ' + archived.length + ' conversas arquivadas serão excluídas permanentemente.',
        confirmLabel: 'Excluir',
        danger: true
      });
      if (!ok) return;
    }
    try {
      for (const chat of archived) {
        if (bridge && typeof bridge.sessionDelete === 'function') await bridge.sessionDelete(chat.id);
      }
      await reloadHistory();
      showToast('Conversas arquivadas removidas.');
    } catch (error) { showToast('Falha ao limpar arquivadas: ' + error.message, 5000); }
  }

  function formatBytes(bytes) {
    const value = Number(bytes);
    if (!Number.isFinite(value) || value < 0) return '—';
    if (value < 1024) return Math.round(value) + ' B';
    const units = ['KiB', 'MiB', 'GiB', 'TiB'];
    let scaled = value / 1024;
    let index = 0;
    while (scaled >= 1024 && index < units.length - 1) { scaled /= 1024; index += 1; }
    return scaled.toFixed(scaled >= 100 ? 0 : 1).replace('.', ',') + ' ' + units[index];
  }

  let trashBridgeOverride = null;

  function trashBridge(method, input) {
    const target = (trashBridgeOverride && trashBridgeOverride[method]) || (bridge && bridge[method]);
    if (typeof target !== 'function') return Promise.reject(new Error('A lixeira não está disponível nesta sessão.'));
    return target(input);
  }

  function applyTrashStats() {
    const stats = state.trash.stats || { total: 0, bytes: 0, lastCleanup: null, categories: [] };
    const set = (id, value) => { const node = $(id); if (node) node.textContent = value; };
    set('proTrashTotal', String(stats.total || 0));
    set('proTrashBytes', formatBytes(stats.bytes));
    set('proTrashLastCleanup', stats.lastCleanup ? new Date(stats.lastCleanup).toLocaleString('pt-BR') : 'Nunca');
    set('proTrashCategories', stats.categories && stats.categories.length
      ? stats.categories.map((item) => item.name + ' (' + item.count + ')').join(', ')
      : 'Nenhuma');
  }

  function renderTrashPreview() {
    const host = $('proTrashPreview');
    if (!host) return;
    const preview = state.trash.preview;
    if (!preview.length) {
      host.innerHTML = '<p class="pro-note">Nenhuma prévia disponível. Execute “Analisar resíduos” para examinar o projeto sem mover arquivos.</p>';
      return;
    }
    const categories = [...new Set(preview.map((item) => item.category))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    let html = '<p class="pro-note">' + preview.length + ' resíduo' + (preview.length === 1 ? '' : 's') + ' identificado' + (preview.length === 1 ? '' : 's') + '. A análise não moveu nenhum arquivo.</p>' +
      '<div class="pro-action-list">' + categories.map((category) =>
        '<button type="button" class="pro-btn" data-trash-category="' + esc(category) + '">Selecionar ' + esc(category) + '</button>').join('') + '</div>' +
      '<div class="pro-trash-list">';
    for (const item of preview) {
      html += '<label class="pro-trash-row">' +
        '<input type="checkbox" data-trash-preview-id="' + esc(item.id) + '"' + (state.trash.selected.has(item.id) ? ' checked' : '') + '>' +
        '<span><strong>' + esc(item.name) + '</strong><small>' + esc(item.category) + ' · ' + formatBytes(item.size) + ' · ' + esc(item.originalPath) + '</small><small>' + esc(item.reason) + '</small></span>' +
        '</label>';
    }
    host.innerHTML = html + '</div>';
  }

  const TRASH_ID_PATTERN = /^[a-f0-9]{24}$/;

  function isTrashSelectable(entry) {
    return Boolean(entry && TRASH_ID_PATTERN.test(String(entry.id || '')) && entry.state === 'stored');
  }

  function uniqueTrashEntries(entries) {
    const seen = new Set();
    return (Array.isArray(entries) ? entries : []).filter((entry) => {
      if (!isTrashSelectable(entry) || seen.has(entry.id)) return false;
      seen.add(entry.id);
      return true;
    });
  }

  function trashFiltered() {
    const t = state.trash;
    let entries = uniqueTrashEntries(t.allEntries);
    const query = t.query.trim().toLocaleLowerCase('pt-BR');
    if (query) entries = entries.filter((item) => (item.name + ' ' + item.originalPath).toLocaleLowerCase('pt-BR').includes(query));
    if (t.extension) entries = entries.filter((item) => String(item.extension || '').toLowerCase() === t.extension);
    if (t.category) entries = entries.filter((item) => item.category === t.category);
    entries.sort((left, right) => {
      let value = 0;
      if (t.sortBy === 'size') value = (Number(left.size) || 0) - (Number(right.size) || 0);
      else if (t.sortBy === 'name') value = String(left.name).localeCompare(String(right.name), 'pt-BR');
      else value = String(left.movedAt).localeCompare(String(right.movedAt));
      return t.order === 'asc' ? value : -value;
    });
    return entries;
  }

  function visibleTrashIds() {
    return trashFiltered().map((entry) => entry.id);
  }

  function trashSelectedIds() {
    const visible = new Set(visibleTrashIds());
    return [...new Set(state.trash.selectedStored)].filter((id) => visible.has(id));
  }

  function syncTrashSelectionToVisible() {
    const visible = new Set(visibleTrashIds());
    state.trash.selectedStored = new Set([...state.trash.selectedStored].filter((id) => visible.has(id)));
  }

  function setTrashSelection(id, checked) {
    if (!visibleTrashIds().includes(id)) return;
    if (checked) state.trash.selectedStored.add(id);
    else state.trash.selectedStored.delete(id);
    renderTrashList();
  }

  function toggleAllTrashSelection() {
    const visible = trashFiltered();
    if (!visible.length) return;
    const ids = visible.map((item) => item.id);
    const allSelected = ids.every((id) => state.trash.selectedStored.has(id));
    state.trash.selectedStored = allSelected ? new Set() : new Set(ids);
    renderTrashList();
  }

  function setTrashQuery(value) {
    state.trash.query = String(value || '');
    renderTrashList();
  }

  function setTrashFilter(key, value) {
    const allowed = { proTrashExtension: 'extension', proTrashCategory: 'category', proTrashSort: 'sortBy', proTrashOrder: 'order' };
    const target = allowed[key];
    if (!target) return;
    state.trash[target] = String(value || '');
    renderTrashList();
  }

  function applyTrashSelectionState() {
    const visible = visibleTrashIds();
    const selected = trashSelectedIds();
    const allSelected = visible.length > 0 && selected.length === visible.length;
    const selectAll = $('proTrashSelectAll');
    if (selectAll) {
      selectAll.innerHTML = icon(allSelected ? 'selectAllOn' : 'selectAll') + ' ' +
        (allSelected ? 'Desmarcar todos' : 'Selecionar todos');
      selectAll.setAttribute('aria-pressed', String(allSelected));
      selectAll.classList.toggle('active', allSelected);
      selectAll.disabled = visible.length === 0;
    }
    const restore = $('proTrashRestoreSelected');
    if (restore) restore.disabled = selected.length === 0;
    const remove = $('proTrashDeleteSelected');
    if (remove) remove.disabled = selected.length === 0;
    const count = $('proTrashSelectionCount');
    if (count) count.textContent = selected.length + ' selecionado' + (selected.length === 1 ? '' : 's');
  }

  function renderTrashList() {
    const host = $('proTrashList');
    if (!host) return;
    syncTrashSelectionToVisible();
    const entries = trashFiltered();
    applyTrashSelectionState();
    if (!entries.length) {
      host.innerHTML = '<p class="pro-note">Nenhum arquivo na lixeira para os filtros atuais.</p>';
      return;
    }
    let html = '<div class="pro-trash-list">';
    for (const item of entries) {
      const selected = state.trash.selectedStored.has(item.id);
      html += '<div class="pro-trash-row' + (selected ? ' is-selected' : '') + '">' +
        '<input type="checkbox" class="pro-trash-checkbox" data-trash-stored-id="' + esc(item.id) + '"' + (selected ? ' checked' : '') + ' aria-label="Selecionar ' + esc(item.name) + '">' +
        '<span><strong>' + esc(item.name) + '</strong><small>' + esc(item.category || 'Outros') + ' · ' + formatBytes(item.size) + ' · ' + esc(item.originalPath) + '</small><small>Movido em ' + esc(new Date(item.movedAt).toLocaleString('pt-BR')) + '</small></span>' +
        '<button type="button" class="pro-btn" data-trash-details="' + esc(item.id) + '">Detalhes</button>' +
        '</div>';
    }
    host.innerHTML = html + '</div>';
  }

  function renderTrashDetails() {
    const host = $('proTrashDetails');
    if (!host) return;
    const entry = state.trash.allEntries.find((item) => item.id === state.trash.detailsId);
    if (!entry) {
      host.innerHTML = '<p class="pro-note">Selecione “Detalhes” para inspecionar um arquivo.</p>';
      return;
    }
    const rows = [
      ['Nome original', entry.name], ['Extensão', entry.extension || '—'],
      ['Caminho original', entry.originalPath], ['Categoria', entry.category],
      ['Tamanho', formatBytes(entry.size)], ['Movido em', entry.movedAt],
      ['Motivo', entry.reason], ['Hash SHA-256', entry.hash || '—']
    ];
    host.innerHTML = '<div class="pro-info-grid">' + rows.map(([label, value]) =>
      '<div><span>' + esc(label) + '</span><strong>' + esc(value) + '</strong></div>').join('') + '</div>';
  }

  function renderTrashManager() {
    const categories = [...new Set(state.trash.allEntries.map((item) => item.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const extensions = [...new Set(state.trash.allEntries.map((item) => item.extension).filter(Boolean))].sort();
    return '<header class="pro-settings-page-head">' +
      '<span class="pro-kicker">Configurações · Lixeira do projeto</span>' +
      '<h2 id="proSettingsCategoryTitle">' + icon('trash') + ' Lixeira do projeto</h2>' +
      '<p>Arquivos quarentenados dentro do projeto. Restauração e exclusão exigem confirmação explícita.</p>' +
      '</header><div class="pro-settings-page">' +
      '<div class="pro-action-list"><button type="button" class="pro-btn" id="proTrashBack">' + icon('back') + ' Voltar às configurações</button></div>' +
      '<h3>Filtros</h3><div class="pro-trash-toolbar">' +
      '<input id="proTrashQuery" type="search" placeholder="Pesquisar nome ou localização" aria-label="Pesquisar arquivos na lixeira" value="' + esc(state.trash.query) + '">' +
      '<select id="proTrashExtension" class="pro-select" aria-label="Filtrar por extensão"><option value="">Todas as extensões</option>' +
      extensions.map((value) => '<option value="' + esc(value) + '"' + (state.trash.extension === value ? ' selected' : '') + '>' + esc(value) + '</option>').join('') + '</select>' +
      '<select id="proTrashCategory" class="pro-select" aria-label="Filtrar por categoria"><option value="">Todas as categorias</option>' +
      categories.map((value) => '<option value="' + esc(value) + '"' + (state.trash.category === value ? ' selected' : '') + '>' + esc(value) + '</option>').join('') + '</select>' +
      '<select id="proTrashSort" class="pro-select" aria-label="Ordenar arquivos"><option value="date"' + (state.trash.sortBy === 'date' ? ' selected' : '') + '>Data</option><option value="size"' + (state.trash.sortBy === 'size' ? ' selected' : '') + '>Tamanho</option><option value="name"' + (state.trash.sortBy === 'name' ? ' selected' : '') + '>Nome</option></select>' +
      '<select id="proTrashOrder" class="pro-select" aria-label="Ordem"><option value="desc"' + (state.trash.order === 'desc' ? ' selected' : '') + '>Decrescente</option><option value="asc"' + (state.trash.order === 'asc' ? ' selected' : '') + '>Crescente</option></select>' +
      '</div><div class="pro-action-list">' +
      '<button type="button" class="pro-btn" id="proTrashSelectAll" aria-pressed="false">' + icon('selectAll') + ' Selecionar todos</button>' +
      '<span id="proTrashSelectionCount" class="pro-trash-selection-count" aria-live="polite">0 selecionados</span>' +
      '<button type="button" class="pro-btn" id="proTrashRestoreSelected" disabled>' + icon('restore') + ' Restaurar selecionados</button>' +
      '<button type="button" class="pro-btn danger" id="proTrashDeleteSelected" disabled>' + icon('trashDelete') + ' Excluir selecionados</button>' +
      '</div><h3>Arquivos</h3><div id="proTrashList"></div><h3>Detalhes</h3><div id="proTrashDetails"></div>' +
      '<p class="pro-note">Restaurar preserva o caminho original; se ele já existir, o ORION IA cria um novo nome. Nada é sobrescrito silenciosamente.</p>';
  }

  async function loadTrashStats() {
    try {
      state.trash.stats = await trashBridge('trashStats');
      applyTrashStats();
      return state.trash.stats;
    } catch (error) {
      showToast('Falha ao consultar a lixeira: ' + friendlyError(error), 5000);
      return null;
    }
  }

  async function analyzeTrash() {
    if (state.trash.busy) return;
    state.trash.busy = true;
    showToast('Analisando resíduos do projeto…');
    try {
      const result = await trashBridge('trashAnalyze', {});
      state.trash.preview = Array.isArray(result.candidates) ? result.candidates : [];
      state.trash.selected = new Set();
      renderSettingsContent();
      renderTrashPreview();
      showToast(result.truncated
        ? 'Análise concluída com limite de varredura. Revise a prévia.'
        : 'Análise concluída: ' + state.trash.preview.length + ' resíduo(s) identificado(s).');
    } catch (error) {
      showToast('Falha na análise: ' + friendlyError(error), 5000);
    } finally {
      state.trash.busy = false;
    }
  }

  async function cleanTrash() {
    const ids = [...state.trash.selected];
    if (!ids.length) { showToast('Selecione ao menos um resíduo na prévia.'); return; }
    if (needsConfirmation()) {
      const ok = await openConfirm({
        title: 'Mover resíduos para a lixeira',
        message: ids.length + ' arquivo(s) serão movidos para a quarentena interna do ORION IA. Eles poderão ser restaurados depois.',
        confirmLabel: 'Mover',
        danger: false
      });
      if (!ok) return;
    }
    try {
      const result = await trashBridge('trashMove', { ids });
      const movedIds = new Set((result.moved || []).map((item) => item.id));
      state.trash.preview = state.trash.preview.filter((item) => !movedIds.has(item.id));
      state.trash.selected = new Set();
      renderSettingsContent();
      renderTrashPreview();
      showToast('Lixeira: ' + (result.moved || []).length + ' movido(s), ' +
        (result.ignored || []).length + ' ignorado(s), ' + (result.protected || []).length + ' protegido(s), ' +
        (result.failed || []).length + ' falha(s). ' + formatBytes(result.bytes) + ' transferidos.');
      await loadTrashStats();
    } catch (error) {
      showToast('Falha ao mover arquivos: ' + friendlyError(error), 5000);
    }
  }

  async function loadTrashList() {
    try {
      const result = await trashBridge('trashList', { sortBy: 'date', order: 'desc' });
      state.trash.allEntries = Array.isArray(result.entries) ? result.entries : [];
      state.trash.entries = state.trash.allEntries;
      syncTrashSelectionToVisible();
      if (!state.trash.allEntries.some((entry) => entry.id === state.trash.detailsId)) state.trash.detailsId = null;
      renderTrashList();
      renderTrashDetails();
      return result;
    } catch (error) {
      showToast('Falha ao listar a lixeira: ' + friendlyError(error), 5000);
      return null;
    }
  }

  async function openTrashManager() {
    state.trash.view = 'manager';
    state.trash.detailsId = null;
    state.trash.selectedStored = new Set();
    renderSettingsContent();
    await loadTrashList();
  }

  function trashItemNames() {
    const names = new Map();
    for (const entry of state.trash.allEntries) {
      if (entry && typeof entry.id === 'string') names.set(entry.id, String(entry.name || entry.id));
    }
    return names;
  }

  function trashFailureDetails(items, names) {
    return (Array.isArray(items) ? items : []).map((item) => {
      const id = String(item && item.id || '');
      const name = names.get(id) || (item && item.name) || id || 'item desconhecido';
      return item && item.reason ? name + ': ' + item.reason : name;
    }).join('; ');
  }

  async function restoreTrash(ids, conflict) {
    if (state.trash.busy) return;
    const requested = [...new Set((Array.isArray(ids) ? ids : []).map(String))];
    const eligible = new Set(trashSelectedIds());
    const targets = requested.filter((id) => eligible.has(id));
    if (!targets.length) { showToast('Selecione ao menos um arquivo visível para restaurar.'); return; }
    if (needsConfirmation()) {
      const ok = await openConfirm({
        title: 'Restaurar arquivos',
        message: targets.length + ' arquivo(s) serão restaurados para sua localização original. Conflitos serão resolvidos com novo nome.',
        confirmLabel: 'Restaurar',
        danger: false
      });
      if (!ok) return;
    }
    state.trash.busy = true;
    try {
      const result = await trashBridge('trashRestore', { ids: targets, confirmed: true, conflict: conflict || 'rename' });
      const restoredIds = new Set((result.restored || []).map((item) => item.id));
      for (const id of targets) if (restoredIds.has(id)) state.trash.selectedStored.delete(id);
      const names = trashItemNames();
      const failures = trashFailureDetails([...(result.failed || []), ...(result.conflicts || [])], names);
      showToast((result.restored || []).length + ' restaurado(s), ' + (result.conflicts || []).length + ' conflito(s), ' +
        (result.failed || []).length + ' falha(s).' + (failures ? ' Falhas: ' + failures : ''));
      await loadTrashList();
      await loadTrashStats();
    } catch (error) {
      showToast('Falha ao restaurar: ' + friendlyError(error), 5000);
    } finally {
      state.trash.busy = false;
    }
  }

  async function deleteTrash(ids) {
    if (state.trash.busy) return;
    const requested = [...new Set((Array.isArray(ids) ? ids : []).map(String))];
    const eligible = new Set(trashSelectedIds());
    const targets = requested.filter((id) => eligible.has(id));
    if (!targets.length) { showToast('Selecione ao menos um arquivo visível para excluir.'); return; }
    if (needsConfirmation()) {
      const ok = await openConfirm({
        title: 'Excluir definitivamente',
        message: targets.length + ' arquivo(s) da lixeira serão excluídos permanentemente. Esta ação não pode ser desfeita.',
        confirmLabel: 'Excluir',
        danger: true
      });
      if (!ok) return;
    }
    state.trash.busy = true;
    try {
      const result = await trashBridge('trashDelete', { ids: targets, confirmed: true });
      const deletedIds = new Set((result.deleted || []).map((item) => item.id));
      for (const id of targets) if (deletedIds.has(id)) state.trash.selectedStored.delete(id);
      const failures = trashFailureDetails(result.failed, trashItemNames());
      showToast((result.deleted || []).length + ' arquivo(s) excluído(s) definitivamente.' +
        (failures ? ' Falhas: ' + failures : ''));
      await loadTrashList();
      await loadTrashStats();
    } catch (error) {
      showToast('Falha ao excluir: ' + friendlyError(error), 5000);
    } finally {
      state.trash.busy = false;
    }
  }

  async function emptyTrash() {
    let stats = state.trash.stats;
    try { stats = await trashBridge('trashStats'); state.trash.stats = stats; applyTrashStats(); }
    catch (error) { showToast('Falha ao consultar a lixeira: ' + friendlyError(error), 5000); return; }
    const total = Number(stats && stats.total) || 0;
    if (!total) { showToast('A lixeira já está vazia.'); return; }
    if (needsConfirmation()) {
      const ok = await openConfirm({
        title: 'Esvaziar lixeira',
        message: total + ' arquivo(s) e ' + formatBytes(stats.bytes) + ' serão excluídos permanentemente. Esta ação não pode ser desfeita.',
        confirmLabel: 'Esvaziar',
        danger: true
      });
      if (!ok) return;
    }
    try {
      const result = await trashBridge('trashEmpty', { confirmed: true, expectedCount: total });
      showToast('Lixeira esvaziada: ' + (result.deleted || []).length + ' arquivo(s), ' + formatBytes(result.bytes) + ' liberados.');
      state.trash.selectedStored = new Set();
      await loadTrashStats();
      if (state.trash.view === 'manager') await loadTrashList();
    } catch (error) {
      showToast('Falha ao esvaziar: ' + friendlyError(error), 5000);
    }
  }

  function renderMessages(forceScroll) {
    if (!refs.proMessages) return;
    const chat = activeChat();
    const near = isNearBottom();
    refs.proMessages.replaceChildren();
    if (refs.proTitle) refs.proTitle.textContent = chat ? chat.title || 'Nova conversa' : 'Nova conversa';
    if (!chat || !chat.messages.length) {
      const welcome = document.createElement('div');
      welcome.className = 'pro-welcome';
      const suggestions = state.settings.showSuggestions
        ? '<div class="pro-suggestions" role="group" aria-label="Sugestões para começar">' +
          [
            {
              glyph: 'refresh',
              title: 'Conferir conexão e modelo',
              detail: 'Verificar o ambiente ativo',
              prompt: 'Descreva o estado atual do servidor local e do modelo ativo.'
            },
            {
              glyph: 'selectAll',
              title: 'Explorar ferramentas',
              detail: 'Consultar recursos disponíveis',
              prompt: 'Quais ferramentas estão disponíveis nesta sessão?'
            },
            {
              glyph: 'plan',
              title: 'Resumir conversa',
              detail: 'Organizar os pontos principais',
              prompt: 'Resuma em tópicos a conversa atual.'
            }
          ].map((item) =>
            '<button type="button" class="pro-suggestion" data-prompt="' + esc(item.prompt) + '">' +
            '<span class="pro-suggestion-icon" aria-hidden="true">' + icon(item.glyph) + '</span>' +
            '<span class="pro-suggestion-copy"><strong>' + esc(item.title) + '</strong><small>' +
            esc(item.detail) + '</small></span></button>'
          ).join('') +
          '</div>'
        : '';
      welcome.innerHTML =
        '<div class="pro-welcome-mark" aria-hidden="true"><img src="assets/orion.svg" alt=""></div>' +
        '<h2>Como posso ajudar?</h2>' +
        '<p>Escolha uma sugestão ou descreva o que deseja fazer. O provedor ativo define onde o processamento acontece.</p>' +
        suggestions;
      refs.proMessages.appendChild(welcome);
      scrollBottom(true);
      return;
    }
    for (const message of chat.messages) {
      const row = document.createElement('article');
      row.className = 'pro-message ' + (message.role === 'user' ? 'user' : 'assistant') + (message.error ? ' error' : '');
      row.dataset.messageId = message.id || '';
      const avatar = document.createElement('div');
      avatar.className = 'pro-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      if (message.role === 'user') {
        avatar.textContent = 'V';
      } else {
        const mark = document.createElement('img');
        mark.src = 'assets/orion.svg';
        mark.alt = '';
        mark.setAttribute('aria-hidden', 'true');
        avatar.appendChild(mark);
      }
      const card = document.createElement('div');
      card.className = 'pro-message-card';
      const head = document.createElement('div');
      head.className = 'pro-message-head';
      const identity = document.createElement('div');
      identity.className = 'pro-message-identity';
      if (state.settings.showRoles) {
        const role = document.createElement('span');
        role.className = 'pro-role';
        role.textContent = message.role === 'user' ? 'VOCÊ' : 'ORION IA';
        identity.appendChild(role);
      }
      if (state.settings.showTimes && message.createdAt) {
        const time = document.createElement('span');
        time.className = 'pro-time';
        time.textContent = new Date(message.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        identity.appendChild(time);
      }
      const actions = document.createElement('div');
      actions.className = 'pro-message-actions';
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'pro-mini-btn';
      copy.dataset.copyId = message.id || '';
      copy.title = 'Copiar mensagem';
      copy.setAttribute('aria-label', 'Copiar mensagem');
      copy.innerHTML = icon('copy');
      actions.appendChild(copy);
      head.append(identity, actions);
      const body = document.createElement('div');
      body.className = 'pro-message-body';
      setBody(body, messageText(message), message.role === 'assistant' && state.sending && !message.content);
      card.append(head, body);
      if (message.notice && !message.error) {
        const note = document.createElement('div');
        note.className = 'pro-attachment-note';
        note.textContent = message.notice;
        card.appendChild(note);
      }
      if (message.errorDetail) {
        const details = document.createElement('details');
        details.className = 'pro-error-details';
        const summary = document.createElement('summary');
        summary.textContent = 'Detalhes técnicos';
        const pre = document.createElement('pre');
        pre.textContent = String(message.errorDetail).slice(0, 600);
        details.append(summary, pre);
        card.appendChild(details);
      }
      if (state.settings.showToolActivity && Array.isArray(message.toolActions) && message.toolActions.length) {
        const note = document.createElement('div');
        note.className = 'pro-attachment-note';
        note.textContent = 'Ferramentas: ' + message.toolActions.map((item) =>
          String(item && item.name || 'ferramenta') + (item && item.ok ? ' ✓' : ' ✕')).join(', ');
        card.appendChild(note);
      }
      row.append(avatar, card);
      refs.proMessages.appendChild(row);
    }
    scrollBottom(forceScroll || near);
  }

  function renderAttachments() {
    if (!refs.proAttachments) return;
    refs.proAttachments.replaceChildren();
    state._attachments = Array.isArray(state._attachments) ? state._attachments : [];
    state._attachments.forEach((attachment, index) => {
      const chip = document.createElement('span');
      if (attachment.kind === 'folder') {
        chip.className = 'pro-attachment-chip pro-attachment-folder';
        chip.title = attachment.root || attachment.name || 'pasta';
        const glyph = document.createElement('span');
        glyph.className = 'pro-attachment-folder-icon';
        glyph.innerHTML = icon('folder');
        chip.appendChild(glyph);
        const copy = document.createElement('span');
        copy.className = 'pro-attachment-folder-copy';
        const name = document.createElement('strong');
        name.textContent = attachment.name || 'pasta';
        const detail = document.createElement('small');
        detail.textContent = (attachment.fileCount || 0) + ' arquivos · ' +
          (attachment.folderCount || 0) + ' subpastas · ' + formatBytes(attachment.totalBytes) +
          (attachment.truncated ? ' · lista limitada' : '');
        copy.append(name, detail);
        chip.appendChild(copy);
      } else {
        chip.className = 'pro-attachment-chip';
        chip.textContent = attachment.name || 'arquivo';
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.removeAttachment = String(index);
      button.title = 'Remover anexo';
      button.setAttribute('aria-label', 'Remover anexo ' + (attachment.name || 'arquivo'));
      button.innerHTML = icon('close');
      chip.appendChild(button);
      refs.proAttachments.appendChild(chip);
    });
    if (state.preview && state.preview.status === 'empty') renderPreview();
  }

  function clearComposer() {
    if (refs.proInput) {
      refs.proInput.value = '';
      refs.proInput.style.height = '';
    }
    state._attachments = [];
    renderAttachments();
    updateCharCount();
  }

  function updateCharCount() {
    if (!refs.proCharCount) return;
    const length = refs.proInput ? refs.proInput.value.length : 0;
    refs.proCharCount.textContent = length > 9000 ? length + ' / 12000' : '';
    refs.proCharCount.classList.toggle('warn', length > 9000);
  }

  function updateComposer() {
    if (refs.proSend) refs.proSend.hidden = state.sending;
    if (refs.proStop) {
      const stopping = state.sending && (state.cancellingRequestId === state.requestId || state.cancelledRequestId === state.requestId);
      refs.proStop.hidden = !state.sending;
      refs.proStop.disabled = stopping;
      refs.proStop.setAttribute('aria-busy', String(stopping));
    }
    if (refs.proInput) refs.proInput.readOnly = state.sending;
    if (refs.proAttach) refs.proAttach.disabled = state.sending;
    syncControlSelections();
  }

  function openConfirm({ title, message, confirmLabel, danger }) {
    return new Promise((resolve) => {
      if (!modalReturnFocus && document.activeElement && document.activeElement !== document.body) {
        modalReturnFocus = document.activeElement;
      }
      state.confirmResolver = resolve;
      if (refs.proConfirmTitle) refs.proConfirmTitle.textContent = String(title || 'Confirmar ação');
      if (refs.proConfirmMessage) refs.proConfirmMessage.textContent = String(message || '');
      if (refs.proConfirmOk) {
        refs.proConfirmOk.textContent = String(confirmLabel || 'Confirmar');
        refs.proConfirmOk.classList.toggle('danger', Boolean(danger));
      }
      if (refs.proConfirmBackdrop) refs.proConfirmBackdrop.hidden = false;
      updateInert();
      if (refs.proConfirmCancel) refs.proConfirmCancel.focus();
    });
  }

  function closeConfirm(value) {
    if (!refs.proConfirmBackdrop || refs.proConfirmBackdrop.hidden) return;
    refs.proConfirmBackdrop.hidden = true;
    updateInert();
    const resolve = state.confirmResolver;
    state.confirmResolver = null;
    if (resolve) resolve(Boolean(value));
    const target = modalReturnFocus;
    modalReturnFocus = null;
    restoreFocus(target, refs.proInput);
  }

  function setProjectModalError(message) {
    if (!refs.proProjectModalError) return;
    const text = String(message || '');
    refs.proProjectModalError.textContent = text;
    refs.proProjectModalError.hidden = !text;
  }

  function syncProjectFolderLabel() {
    if (!refs.proProjectFolderName) return;
    const selected = state.projectDraft.workspacePath;
    refs.proProjectFolderName.textContent = selected ? baseName(selected) : 'Nenhuma pasta selecionada';
    refs.proProjectFolderName.title = selected || 'Nenhuma pasta selecionada';
    if (refs.proProjectClearFolder) refs.proProjectClearFolder.hidden = !selected;
  }

  function openProjectModal() {
    if (!refs.proProjectModalBackdrop || !refs.proProjectModalBackdrop.hidden) return;
    if (!projectModalReturnFocus && document.activeElement && document.activeElement !== document.body) {
      projectModalReturnFocus = document.activeElement;
    }
    state.projectDraft = { workspacePath: null };
    state.projectBusy = false;
    setProjectModalError('');
    syncProjectFolderLabel();
    if (refs.proProjectForm) refs.proProjectForm.reset();
    if (refs.proProjectCreate) refs.proProjectCreate.disabled = false;
    if (refs.proProjectChooseFolder) refs.proProjectChooseFolder.disabled = false;
    refs.proProjectModalBackdrop.hidden = false;
    updateInert();
    if (refs.proProjectName) refs.proProjectName.focus();
  }

  function closeProjectModal() {
    if (!refs.proProjectModalBackdrop || refs.proProjectModalBackdrop.hidden) return;
    refs.proProjectModalBackdrop.hidden = true;
    updateInert();
    const target = projectModalReturnFocus;
    projectModalReturnFocus = null;
    restoreFocus(target, refs.proNewProject);
  }

  function updatePlanScope() {
    if (!refs.proPlanScope) return;
    const project = activeProject();
    refs.proPlanScope.textContent = project
      ? 'Projeto: ' + project.name + (project.workspacePath ? ' · ' + baseName(project.workspacePath) : ' · raiz local do ORION IA')
      : 'Espaço de trabalho: raiz local do ORION IA';
  }

  function openPlanModal() {
    if (!refs.proPlanBackdrop || !refs.proPlanBackdrop.hidden) return;
    const blocked = (refs.proSettingsPanel && !refs.proSettingsPanel.hidden) ||
      (refs.proConfirmBackdrop && !refs.proConfirmBackdrop.hidden) ||
      (refs.proApprovalBackdrop && !refs.proApprovalBackdrop.hidden) ||
      (refs.proProjectModalBackdrop && !refs.proProjectModalBackdrop.hidden);
    if (blocked) return;
    closeMenus();
    closeAgentPopover(false);
    planModalReturnFocus = document.activeElement && document.activeElement !== document.body
      ? document.activeElement : refs.proPlanOpen;
    updatePlanScope();
    refs.proPlanBackdrop.hidden = false;
    updateInert();
    if (refs.proPlanInput) refs.proPlanInput.focus();
  }

  function closePlanModal(restore = true) {
    if (!refs.proPlanBackdrop || refs.proPlanBackdrop.hidden) return;
    refs.proPlanBackdrop.hidden = true;
    updateInert();
    const target = planModalReturnFocus;
    planModalReturnFocus = null;
    if (restore) restoreFocus(target, refs.proPlanOpen);
  }

  async function chooseProjectWorkspace() {
    if (!bridge || typeof bridge.chooseWorkspaceFolder !== 'function') {
      setProjectModalError('Seletor de pastas indisponível neste runtime.');
      return;
    }
    if (refs.proProjectChooseFolder) refs.proProjectChooseFolder.disabled = true;
    try {
      const result = await bridge.chooseWorkspaceFolder();
      if (!result || result.canceled) return;
      const selected = typeof result.workspacePath === 'string' ? result.workspacePath.trim() : '';
      if (!/^(?:[a-z]:[\\/]|[\\/])/i.test(selected)) {
        throw new Error('A pasta selecionada deve ser um caminho absoluto.');
      }
      state.projectDraft.workspacePath = selected;
      setProjectModalError('');
      syncProjectFolderLabel();
    } catch (error) {
      setProjectModalError(friendlyError(error));
    } finally {
      if (refs.proProjectChooseFolder) refs.proProjectChooseFolder.disabled = false;
    }
  }

  function clearProjectWorkspace() {
    state.projectDraft.workspacePath = null;
    setProjectModalError('');
    syncProjectFolderLabel();
    if (refs.proProjectChooseFolder) refs.proProjectChooseFolder.focus();
  }

  async function submitProject(event) {
    if (event) event.preventDefault();
    if (state.projectBusy) return;
    const name = String(refs.proProjectName ? refs.proProjectName.value : '').trim().replace(/\s+/g, ' ');
    if (!name) { setProjectModalError('Informe o nome do projeto.'); if (refs.proProjectName) refs.proProjectName.focus(); return; }
    if (name.length > 80) { setProjectModalError('O nome do projeto deve ter até 80 caracteres.'); return; }
    if (!bridge || typeof bridge.uiProjectsCreate !== 'function') {
      setProjectModalError('Criação de projetos indisponível neste runtime.');
      return;
    }
    state.projectBusy = true;
    if (refs.proProjectCreate) refs.proProjectCreate.disabled = true;
    setProjectModalError('');
    try {
      await bridge.uiProjectsCreate({
        name,
        workspacePath: state.projectDraft.workspacePath || null,
        conversationId: state.activeChatId || 'default'
      });
      await reloadProjects();
      ensureActiveChatForProject();
      closeProjectModal();
      clearComposer();
      renderHistory();
      renderMessages(true);
      const project = activeProject();
      showToast('Projeto "' + (project && project.name || name) + '" criado.');
    } catch (error) {
      setProjectModalError(friendlyError(error));
    } finally {
      state.projectBusy = false;
      if (refs.proProjectCreate) refs.proProjectCreate.disabled = false;
    }
  }

  function renderApproval() {
    if (!refs.proApprovalBackdrop) return;
    const request = state.approvals[0];
    const wasHidden = refs.proApprovalBackdrop.hidden;
    if (!request) {
      if (state.approvalTimer) clearInterval(state.approvalTimer);
      state.approvalTimer = null;
      refs.proApprovalBackdrop.hidden = true;
      updateInert();
      if (!wasHidden) {
        const target = modalReturnFocus;
        modalReturnFocus = null;
        restoreFocus(target, refs.proInput);
      }
      return;
    }
    if (wasHidden && document.activeElement && document.activeElement !== document.body) {
      modalReturnFocus = document.activeElement;
    }
    refs.proApprovalBackdrop.hidden = false;
    if (refs.proApprovalTool) refs.proApprovalTool.textContent = String(request.tool || 'ferramenta');
    if (refs.proApprovalArgs) refs.proApprovalArgs.textContent = JSON.stringify(request.args || {}, null, 2);
    if (refs.proApprovalQueue) refs.proApprovalQueue.textContent = 'Solicitação 1 de ' + state.approvals.length;
    updateInert();
    if (state.approvalTimer) clearInterval(state.approvalTimer);
    const tick = () => {
      const left = Math.max(0, 90 - Math.floor((Date.now() - request.receivedAt) / 1000));
      if (refs.proApprovalCountdown) refs.proApprovalCountdown.textContent = 'Expira em ' + left + ' s';
    };
    tick();
    state.approvalTimer = setInterval(tick, 1000);
    if (refs.proApprovalAllow) refs.proApprovalAllow.focus();
  }

  async function decideApproval(approved) {
    const request = state.approvals[0];
    if (!request) return;
    state.approvals.shift();
    renderApproval();
    try {
      if (bridge && typeof bridge.decideTool === 'function') await bridge.decideTool(request.id, approved);
      showToast(approved ? 'Ferramenta autorizada.' : 'Ferramenta negada.');
    } catch (error) {
      showToast('Falha na decisão: ' + error.message, 5000);
    }
  }

  function attachFiles() {
    if (!bridge || typeof bridge.selectAttachments !== 'function') {
      showToast('Anexos indisponíveis neste runtime.');
      return;
    }
    bridge.selectAttachments().then((files) => {
      if (!Array.isArray(files)) return;
      const valid = files.filter((item) => item && typeof item === 'object' && !item.error);
      const failed = files.length - valid.length;
      state._attachments = (state._attachments || []).concat(valid).slice(0, 8);
      renderAttachments();
      if (failed) showToast(failed + ' arquivo(s) não pôde(ram) ser lido(s).', 5000);
      if (valid.length) showToast(valid.length + ' anexo(s) preparado(s).');
    }).catch((error) => showToast('Falha ao anexar: ' + error.message, 5000));
  }

  function flaggedSummary(attachment) {
    const flags = attachment && attachment.flagged && typeof attachment.flagged === 'object'
      ? attachment.flagged : {};
    const labels = [
      ['sensitive', 'credenciais/chaves'],
      ['dependencies', 'dependências externas'],
      ['temporary', 'temporários/caches'],
      ['models', 'modelos/binários grandes'],
      ['largeFiles', 'arquivos muito grandes'],
      ['links', 'links simbólicos/junções']
    ];
    const parts = labels.filter(([key]) => Number(flags[key]) > 0)
      .map(([key, label]) => Number(flags[key]) + ' ' + label);
    if (Number(flags.outsideLinks) > 0) parts.push(Number(flags.outsideLinks) + ' link(s) fora da raiz');
    return parts.length ? parts.join(', ') : 'nenhum item sensível detectado';
  }

  function sampleSummary(attachment) {
    const samples = attachment && attachment.samples && typeof attachment.samples === 'object'
      ? attachment.samples : {};
    return Object.values(samples).flat().filter(Boolean).slice(0, 5).join(', ');
  }

  // Fluxo B — uma pasta é um único anexo lógico. Nunca chama attachFiles.
  async function attachFolder() {
    if (!bridge || typeof bridge.chooseFolderAttachment !== 'function') {
      showToast('Anexo de pasta indisponível neste runtime.', 5000);
      return;
    }
    try {
      const result = await bridge.chooseFolderAttachment({ conversationId: state.activeChatId || 'default' });
      if (!result || result.canceled || !result.attachment) return;
      const attachment = result.attachment;
      state._attachments = (state._attachments || []).filter((item) => item.kind !== 'folder');
      state._attachments.push(attachment);
      renderAttachments();
      showToast('Pasta "' + (attachment.name || 'selecionada') + '": ' +
        (attachment.fileCount || 0) + ' arquivo(s), ' + (attachment.folderCount || 0) +
        ' subpasta(s), ' + formatBytes(attachment.totalBytes) + '.', 5500);
      if (attachment.truncated) showToast('A pasta tem muitos itens; o resumo foi limitado.', 5000);
    } catch (error) {
      showToast('Falha ao anexar pasta: ' + friendlyError(error), 6000);
    }
  }

  async function prepareFolderAttachment(attachment) {
    if (!bridge || typeof bridge.archiveFolderAttachment !== 'function') {
      throw new Error('Transporte de pasta indisponível neste runtime.');
    }
    if (attachment.archive) return attachment.archive;
    if (attachment.requiresConfirmation === true && attachment.acknowledged !== true) {
      const samples = sampleSummary(attachment);
      const ok = await openConfirm({
        title: 'Confirmar anexo de pasta',
        message: 'A pasta "' + (attachment.name || 'selecionada') + '" tem ' +
          (attachment.fileCount || 0) + ' arquivo(s) e ' + (attachment.folderCount || 0) + ' subpasta(s), totalizando ' +
          formatBytes(attachment.totalBytes) + '.\n\nItens que exigem atenção: ' + flaggedSummary(attachment) +
          (samples ? '\nExemplos: ' + samples : '') +
          '\n\nNenhum arquivo original será alterado. O ZIP será criado por streaming em pasta temporária fora da origem. Deseja continuar?',
        confirmLabel: 'Compactar e anexar',
        danger: true
      });
      if (!ok) {
        const error = new Error('Anexo de pasta cancelado.');
        error.cancelledFolder = true;
        throw error;
      }
      attachment.acknowledged = true;
    }
    const result = await bridge.archiveFolderAttachment({
      root: attachment.realRoot || attachment.root,
      conversationId: attachment.conversationId || state.activeChatId || 'default',
      acknowledged: attachment.acknowledged === true
    });
    if (!result || result.canceled || !result.archive) throw new Error('Não foi possível preparar o ZIP da pasta.');
    attachment.archive = result.archive;
    return result.archive;
  }

  function syncProjectChip() {
    if (!refs.proProjectChip) return;
    const project = state.project;
    const label = state.workspaceStatus && workspaceStatusLabel(state.workspaceStatus.status);
    if (!project) {
      refs.proProjectChip.hidden = true;
      refs.proProjectChip.textContent = '';
      refs.proProjectChip.removeAttribute('title');
      return;
    }
    const name = project.name || project.workspacePath || project.path || 'Projeto';
    const workspacePath = project.workspaceRealPath || project.workspacePath || project.path || name;
    refs.proProjectChip.hidden = false;
    refs.proProjectChip.innerHTML = icon('folder') + '<span>' + esc(name + (label ? ' · ' + label : '')) + '</span>';
    refs.proProjectChip.title = workspacePath + (label ? ' · ' + label : '');
  }

  // Fluxo A — adiciona pasta como projeto persistente na lista de projetos.
  async function addProject() {
    if (!bridge || typeof bridge.uiProjectsAddFromFolder !== 'function') {
      showToast('Seletor de pastas indisponível neste runtime.', 5000);
      return;
    }
    if (refs.proAddProject) refs.proAddProject.disabled = true;
    try {
      const result = await bridge.uiProjectsAddFromFolder(state.activeChatId || 'default');
      if (!result || result.canceled) return;
      // Recarrega a lista de projetos do store persistente
      await reloadProjects();
      // Seleciona o projeto recém-criado (já será o ativo via store)
      const project = activeProject();
      if (project) {
        state.project = project;
        syncProjectChip();
        ensureActiveChatForProject();
        if (state.activeChatId) await prepareWorkspaceForProject(project.id, state.activeChatId);
        renderHistory();
        renderMessages(true);
        showToast('Projeto "' + (project.name || 'pasta selecionada') + '" adicionado e ativo.', 5500);
      }
    } catch (error) {
      showToast('Não foi possível adicionar o projeto: ' + (error && error.message ? error.message : String(error)), 6000);
    } finally {
      if (refs.proAddProject) refs.proAddProject.disabled = false;
    }
  }

  function messageContentWithAttachments(content, attachments) {
    const parts = [String(content || '').trim()];
    for (const attachment of attachments || []) {
      if (attachment.kind === 'folder') {
        const archive = attachment.archive;
        parts.push('[Pasta: ' + (attachment.name || 'pasta') + '] ' +
          (attachment.fileCount || 0) + ' arquivo(s), ' + (attachment.folderCount || 0) + ' subpasta(s), ' +
          formatBytes(attachment.totalBytes) + '; hierarquia relativa preservada no ZIP ' +
          (archive ? '"' + archive.fileName + '" (' + archive.includedFiles + ' arquivo(s), sha256 ' +
            String(archive.sha256 || '').slice(0, 12) + '…, arquivo temporário: ' + archive.path + ')'
            : '(não gerado)') + '.');
      } else if (attachment.kind === 'image') {
        parts.push('[Anexo: ' + (attachment.name || 'imagem') + ']\n' + (attachment.notice || 'Imagem anexada.'));
      } else {
        const text = String(attachment.extractedText || '').trim();
        parts.push('[Arquivo: ' + (attachment.name || 'arquivo') + ']\n' + (text || attachment.notice || 'Sem texto extraído.'));
      }
    }
    return parts.filter(Boolean).join('\n\n');
  }

  async function sendMessage() {
    if (state.sending) return;
    const typed = String(refs.proInput ? refs.proInput.value : '').trim();
    const attachments = (state._attachments || []).slice();
    const invalid = validateOutgoing(typed, attachments);
    if (invalid) { showToast(invalid); return; }
    for (const attachment of attachments) {
      if (attachment.kind !== 'folder') continue;
      try {
        await prepareFolderAttachment(attachment);
      } catch (error) {
        if (!error || error.cancelledFolder !== true) {
          showToast('Falha ao preparar a pasta: ' + friendlyError(error), 6000);
        }
        return;
      }
    }
    state.sending = true;
    state.requestId = uid();
    state.requestConversationId = null;
    state.cancellingRequestId = null;
    state.cancelledRequestId = null;
    updateComposer();
    const runtimeName = normalizeStatus(state.status).mode === 'cloud' ? 'NVIDIA NIM' : 'servidor local';
    setActivity('Preparando solicitação no ' + runtimeName + '…', true);

    let chat = activeChat();
    if (!chat || chat.archived) { newChat(); chat = activeChat(); }
    state.requestConversationId = chat ? chat.id : null;
    const now = new Date().toISOString();
    const fullContent = messageContentWithAttachments(typed, attachments);
    const userMessage = {
      id: uid(),
      role: 'user',
      content: fullContent,
      displayContent: typed || attachments.map((item) => item.name || 'anexo').join(', '),
      attachments: attachments.map((item) => item.kind === 'folder'
        ? {
            id: item.id, name: item.name, kind: 'folder', root: item.root,
            fileCount: item.fileCount, folderCount: item.folderCount,
            totalBytes: item.totalBytes, flagged: item.flagged,
            archive: item.archive && {
              fileName: item.archive.fileName, bytes: item.archive.bytes,
              sha256: item.archive.sha256, path: item.archive.path,
              includedFiles: item.archive.includedFiles,
              excludedFiles: item.archive.excludedFiles
            }
          }
        : { id: item.id, name: item.name, kind: item.kind, sizeBytes: item.sizeBytes }),
      createdAt: now
    };
    chat.messages.push(userMessage);
    const assistant = { id: uid(), role: 'assistant', content: '', createdAt: new Date().toISOString() };
    chat.messages.push(assistant);
    if (chat.title === 'Nova conversa') chat.title = (typed || attachments[0] && attachments[0].name || 'Nova conversa').slice(0, 42);
    chat.updatedAt = now;
    clearComposer();
    renderHistory();
    renderMessages(true);
    persistHistory();

    const requestId = state.requestId;
    const useStream = canStream() && typeof bridge.streamMessage === 'function';
    setActivity(useStream ? 'Gerando resposta com streaming real no ' + runtimeName + '…' : 'Gerando resposta…', true);
    try {
      const payload = payloadFromChat(chat);
      const result = useStream
        ? await bridge.streamMessage(payload, state.settings.selectedAgentId, state.settings.effort, chat.id, requestId)
        : (typeof bridge.sendMessage === 'function'
          ? await bridge.sendMessage(payload, state.settings.selectedAgentId, state.settings.effort, chat.id)
          : null);
      if (!result) throw new Error('Contrato de chat indisponível no runtime.');
      if (state.cancelledRequestId === requestId) {
        assistant.notice = 'Geração interrompida pelo usuário.';
        setActivity(assistant.notice, false);
      } else {
        assistant.content = String(result.reply || 'O modelo finalizou sem retornar texto.');
        assistant.toolActions = Array.isArray(result.toolActions) ? result.toolActions : [];
        assistant.usage = result.usage || null;
        assistant.workspace = result.workspace || null;
        assistant.notice = useStream
          ? 'Resposta concluída com streaming real no ' + runtimeName + '.'
          : 'Resposta recebida integralmente do ' + runtimeName + '.';
        setActivity(assistant.notice, false);
      }
      chat.updatedAt = new Date().toISOString();
    } catch (error) {
      const cancelled = state.cancelledRequestId === requestId || /CANCELLED|interrompida|cancelado/i.test(String(error && error.message || ''));
      if (cancelled) {
        assistant.notice = 'Geração interrompida pelo usuário.';
        setActivity(assistant.notice, false);
      } else {
        const failure = describeChatFailure(error, normalizeStatus(state.status).mode === 'cloud');
        assistant.content = failure.friendly;
        assistant.error = true;
        assistant.errorDetail = failure.detail;
        delete assistant.notice;
        setActivity('Solicitação não concluída. Veja o detalhe na conversa.', false);
      }
    } finally {
      state.sending = false;
      state.requestId = null;
      state.requestConversationId = null;
      state.cancellingRequestId = null;
      chat.updatedAt = new Date().toISOString();
      updateComposer();
      renderHistory();
      renderMessages();
      if (state.previewMode === 'interface' && state.activeChatId === chat.id && state.preview && state.preview.source === 'generated') {
        state.preview.text = String(assistant.content || '');
        state.preview.message = '';
        renderPreview();
      }
      persistHistory();
      if (refs.proInput && state.settings.autoFocusInput) refs.proInput.focus();
      reloadStatus();
    }
  }

  async function stopGeneration() {
    if (!state.sending || !state.requestId || state.cancellingRequestId || state.cancelledRequestId === state.requestId) return false;
    const requestId = state.requestId;
    state.cancellingRequestId = requestId;
    setActivity('Interrompendo geração…', true);
    updateComposer();
    if (!bridge || typeof bridge.cancelChat !== 'function') {
      state.cancellingRequestId = null;
      updateComposer();
      showToast('O cancelamento não está disponível neste runtime.', 5000);
      return false;
    }
    try {
      const confirmed = await bridge.cancelChat(requestId);
      if (state.requestId !== requestId) return false;
      if (confirmed === true) {
        state.cancelledRequestId = requestId;
        setActivity('Interrompendo geração…', true);
        return true;
      }
      // O backend remove o controller ao concluir: false significa que a
      // resposta já terminou naturalmente, não que outra requisição foi abortada.
      setActivity('A resposta foi concluída antes da interrupção.', false);
      return false;
    } catch (error) {
      if (state.requestId === requestId) {
        setActivity('Falha ao interromper a geração.', false);
        showToast('Falha ao interromper: ' + error.message, 5000);
      }
      return false;
    } finally {
      if (state.cancellingRequestId === requestId) state.cancellingRequestId = null;
      updateComposer();
    }
  }

  function appendDelta(data) {
    if (!data || typeof data.content !== 'string' || !data.content) return;
    if (state.requestId && data.requestId && data.requestId !== state.requestId) return;
    if (data.requestId && state.cancelledRequestId === data.requestId) return;
    if (state.requestId && (state.cancellingRequestId === state.requestId || state.cancelledRequestId === state.requestId)) return;
    if (state.requestConversationId && data.conversationId && data.conversationId !== state.requestConversationId) return;
    const conversationId = state.requestConversationId || data.conversationId || state.activeChatId;
    const chat = state.chats.find(item => item.id === conversationId) || null;
    if (!chat) return;
    const assistant = [...chat.messages].reverse().find((message) => message.role === 'assistant');
    if (!assistant) return;
    assistant.content += data.content;
    // O streaming pertence à conversa que originou requestId. Trocar a seleção
    // não pode desenhar deltas dessa requisição em outra conversa.
    if (state.activeChatId !== chat.id) return;
    const body = refs.proMessages && refs.proMessages.querySelector('[data-message-id="' + assistant.id + '"] .pro-message-body');
    if (body) setBody(body, assistant.content, true);
    else renderMessages();
    scrollBottom();
    if (state.previewMode === 'interface' &&
        (!state.preview || state.preview.status === 'empty' || state.preview.source === 'generated')) {
      state.preview = {
        status: 'content', message: 'Gerando…',
        attachment: { name: 'Visualização em geração', mimeType: 'text/plain' },
        text: assistant.content, markdown: false, source: 'generated'
      };
      renderPreview();
    }
  }

  function buildMarkdown(chat) {
    const status = normalizeStatus(state.status);
    const lines = [
      '# ' + (chat.title || 'Conversa'),
      '',
      '- Exportado em: ' + new Date().toLocaleString('pt-BR'),
      '- Modelo: ' + (status.modelId || status.model || 'não informado'),
      '- Agente: ' + (state.settings.selectedAgentId || 'geral'),
      '- Esforço: ' + (EFFORTS[state.settings.effort] || state.settings.effort),
      '- Provedor: ' + (status.mode === 'local' ? 'local' : status.providerName),
      '',
      '---',
      ''
    ];
    for (const message of chat.messages || []) {
      lines.push('## ' + (message.role === 'user' ? 'Você' : 'ORION IA'), '');
      if (message.createdAt) lines.push('_' + new Date(message.createdAt).toLocaleString('pt-BR') + '_', '');
      lines.push(message.content || '(sem texto)', '');
      if (Array.isArray(message.toolActions) && message.toolActions.length) {
        lines.push('**Ferramentas:**');
        for (const action of message.toolActions) {
          lines.push('- ' + String(action && action.name || 'ferramenta') + ': ' + (action && action.ok ? 'sucesso' : 'falha'));
        }
        lines.push('');
      }
    }
    return lines.join('\n');
  }

  function exportTranscript() {
    const chat = activeChat();
    if (!chat || !chat.messages.length) { showToast('Não há mensagens para exportar.'); return; }
    if (!bridge || typeof bridge.exportTranscript !== 'function') {
      showToast('Exportação indisponível neste runtime.');
      return;
    }
    bridge.exportTranscript({
      markdown: buildMarkdown(chat),
      fileName: slug(chat.title),
      open: false
    }).then((result) => {
      if (result && !result.canceled) showToast('Conversa exportada: ' + result.filePath, 5200);
    }).catch((error) => showToast('Falha ao exportar: ' + error.message, 6000));
  }

  const COPY_FEEDBACK_MS = 1500;
  const copyFeedbackTimers = new WeakMap();

  function setCopyFeedback(button, ok) {
    if (!button) return;
    const previous = copyFeedbackTimers.get(button);
    if (previous) clearTimeout(previous);
    const label = button.getAttribute('aria-label') || 'Copiar código';
    button.dataset.copyState = ok ? 'ok' : 'error';
    button.setAttribute('aria-label', ok ? 'Copiado' : 'Falha ao copiar');
    button.title = ok ? 'Copiado' : 'Falha ao copiar';
    const timer = setTimeout(() => {
      delete button.dataset.copyState;
      button.setAttribute('aria-label', label);
      button.title = label;
      copyFeedbackTimers.delete(button);
    }, COPY_FEEDBACK_MS);
    copyFeedbackTimers.set(button, timer);
  }

  async function copyCodeButton(button) {
    const block = button.closest('.pro-code, .pro-preview-code-block') || button.parentElement;
    const target = block && (block.querySelector('code') || block.querySelector('.pro-preview-code'));
    const ok = await copyText(target ? target.textContent : '');
    setCopyFeedback(button, ok);
    showToast(ok ? 'Código copiado.' : 'Não foi possível copiar o código.');
    return ok;
  }

  async function copyText(text) {
    if (bridge && typeof bridge.copyText === 'function') {
      try { return Boolean(await bridge.copyText(text)); } catch { /* fallback abaixo */ }
    }
    try {
      if (globalThis.navigator && navigator.clipboard) {
        await navigator.clipboard.writeText(String(text));
        return true;
      }
    } catch { /* fallback abaixo */ }
    try {
      const area = document.createElement('textarea');
      area.value = String(text);
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch { return false; }
  }

  async function copyLastResponse() {
    const chat = activeChat();
    const last = chat && [...chat.messages].reverse().find((message) => message.role === 'assistant' && message.content);
    if (!last) { showToast('Não há resposta para copiar.'); return; }
    const ok = await copyText(last.content);
    showToast(ok ? 'Resposta copiada.' : 'Não foi possível copiar a resposta.');
  }

  function fillSelect(select, items, selected, emptyLabel) {
    if (!select) return;
    select.replaceChildren();
    const list = Array.isArray(items) ? items : [];
    if (!list.length) {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = emptyLabel || 'Nenhum disponível';
      select.appendChild(option);
      select.disabled = true;
      return;
    }
    select.disabled = false;
    for (const item of list) {
      const option = document.createElement('option');
      option.value = String(item.id || item.value || '');
      option.textContent = String(item.label || item.name || item.id || 'item');
      select.appendChild(option);
    }
    if (selected && list.some((item) => String(item.id || item.value || '') === selected)) select.value = selected;
    else if (list.length) select.value = String(list[0].id || list[0].value || '');
  }

  // O registro real nao contem subagentes: apenas agentes habilitados e com
  // instrucoes podem iniciar uma sessao. Campos extras de subagente, quando
  // presentes em uma fonte externa, sao descartados antes da exibicao.
  function isSubagentLike(agent) {
    const id = String(agent && agent.id || '').toLowerCase();
    const kind = String(agent && (agent.kind || agent.role || agent.type) || '').toLowerCase();
    return Boolean(agent && (agent.subagent === true || agent.isSubagent === true || agent.principal === false)) ||
      kind === 'subagent' || kind === 'subagente' ||
      /^(subagent|sub-agent|subagente|sub-agente)[-_:]/.test(id);
  }

  // Catálogo dinâmico descoberto no processo principal. O fallback mantém
  // compatibilidade com runtime que ainda expõe apenas `getAgents`.
  function agentCatalog() {
    const catalog = state.agentCatalog;
    if (catalog && Array.isArray(catalog.agents)) return catalog;
    const agents = Array.isArray(state.agents) ? state.agents : [];
    return {
      agents,
      unavailable: [],
      invalid: [],
      duplicates: [],
      found: agents.length,
      available: agents.length,
      scanned: 0,
      sources: { registry: agents.length, definitions: 0 },
      legacy: true
    };
  }

  function selectableAgents() {
    const list = agentCatalog().agents;
    return list.filter((agent) => agent && typeof agent === 'object' &&
      typeof agent.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(agent.id) &&
      agent.enabled !== false &&
      (agent.hasInstructions === true ||
        (typeof agent.instructions === 'string' && agent.instructions.trim().length > 0)) &&
      !isSubagentLike(agent));
  }

  function isComposerBusy() {
    return state.sending === true || state.provider.busy === true || state.provider.switching === true;
  }

  // O provedor exibido é o runtime real. A preferência só é usada quando o
  // status ainda não chegou, para não pintar um modo que não está em execução.
  function currentProviderId() {
    return state.settings.activeProviderId === 'nvidia' ? 'nvidia' : 'local';
  }

  function runtimeProviderId() {
    const n = normalizeStatus(state.status);
    if (n.mode === 'cloud') return 'nvidia';
    const panel = providerPanel();
    if (panel && panel.active && panel.active.providerId === 'nvidia') return 'nvidia';
    return 'local';
  }

  function reconcileRuntimeProvider() {
    if (isComposerBusy()) return;
    const runtime = runtimeProviderId();
    state.settings.activeProviderId = runtime;
    if (runtime === 'nvidia') {
      const panel = providerPanel();
      const activeId = panel && panel.active ? String(panel.active.modelId || '') : '';
      if (activeId) state.settings.nvidiaModelId = activeId;
    } else {
      const localId = state.settings.localModelId || state.settings.selectedModelId;
      if (localId) {
        state.settings.localModelId = localId;
        state.settings.selectedModelId = localId;
      }
    }
  }

  function snapshotComposerState() {
    return {
      settings: { ...state.settings },
      settingsDraft: { ...state.settingsDraft },
      settingsSnapshot: { ...state.settingsSnapshot },
      panel: state.provider.panel ? { ...state.provider.panel } : null,
      status: { ...state.status }
    };
  }

  function restoreComposerState(snapshot) {
    state.settings = normalizeSettings(snapshot.settings);
    state.settingsDraft = { ...snapshot.settingsDraft };
    state.settingsSnapshot = { ...snapshot.settingsSnapshot };
    state.provider.panel = snapshot.panel;
    state.status = { ...state.status, ...snapshot.status };
    applySettings(state.settings);
    renderModelOptions();
    renderAgentPopover();
    syncControlSelections();
  }

  // A chavinha do compositor é exclusiva de agente ORION e esforço. Provedor,
  // credencial, catálogo NIM e modelo ativo continuam apenas na central
  // Configurações → Modelos e agentes.
  function renderAgentButton() {
    if (!refs.proAgentButton) return;
    const agent = selectableAgents().find((item) => item.id === state.settings.selectedAgentId);
    const agentName = agent ? String(agent.name || agent.id) : String(state.settings.selectedAgentId || 'ORION Geral');
    const effortLabel = EFFORTS[state.settings.effort] || EFFORTS.equilibrado;
    const label = 'Agentes ORION IA · Agente: ' + agentName + '. Esforço: ' + effortLabel + '.';
    refs.proAgentButton.title = label;
    refs.proAgentButton.setAttribute('aria-label', label);
    refs.proAgentButton.dataset.agentName = agentName;
    refs.proAgentButton.dataset.effort = state.settings.effort;
  }

  function setAgentPopoverStatus(text, kind) {
    const node = refs.proAgentPopoverStatus;
    if (!node) return;
    node.textContent = text || '';
    node.className = 'pro-agent-popover-status' + (kind ? ' ' + kind : '');
  }

  function setAgentPopoverBusy(busy) {
    const blocked = Boolean(busy) || isComposerBusy();
    const agentList = refs.proAgentPopoverAgent;
    if (agentList) {
      agentList.setAttribute('aria-disabled', blocked ? 'true' : 'false');
      for (const option of agentList.querySelectorAll('[data-agent-id]')) option.disabled = blocked;
    }
    if (refs.proAgentPopoverEffort) refs.proAgentPopoverEffort.disabled = blocked;
  }

  function agentUnavailableLabel(reason) {
    return ({
      desativado: 'desativado',
      subagente: 'subagente',
      sem_instrucoes: 'sem instruções',
      sem_contrato_executavel: 'sem contrato executável',
      definicao_invalida: 'definição inválida',
      json_invalido: 'definição inválida',
      definicao_incompleta: 'definição inválida'
    })[String(reason || '')] || 'indisponível';
  }

  function renderAgentPopover() {
    const agentList = refs.proAgentPopoverAgent;
    const effortSelect = refs.proAgentPopoverEffort;
    if (!agentList || !effortSelect) return;
    const catalog = agentCatalog();
    const selectable = selectableAgents();
    const selectedId = state.settings.selectedAgentId;
    const rows = [
      ...selectable.map((agent) => ({ ...agent, unavailable: false })),
      ...(Array.isArray(catalog.unavailable) ? catalog.unavailable : [])
        .filter((agent) => agent && typeof agent.id === 'string')
        .map((agent) => ({ ...agent, unavailable: true }))
    ];
    agentList.replaceChildren();
    for (const row of rows) {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'pro-agent-option' + (row.unavailable ? ' unavailable' : '');
      option.setAttribute('role', 'option');
      option.setAttribute('aria-label', String(row.name || row.id));
      option.dataset.agentId = row.id;
      const selected = !row.unavailable && row.id === selectedId;
      option.setAttribute('aria-selected', selected ? 'true' : 'false');
      option.setAttribute('aria-disabled', row.unavailable ? 'true' : 'false');
      if (row.unavailable) option.disabled = true;
      option.innerHTML =
        '<span class="pro-agent-option-check" aria-hidden="true">' + (selected ? icon('check') : '') + '</span>' +
        '<span class="pro-agent-option-body">' +
        '<span class="pro-agent-option-name">' + esc(row.name || row.id) + '</span>' +
        '<span class="pro-agent-option-desc">' + esc(row.description || 'Sem descrição disponível.') + '</span>' +
        '</span>' +
        '<span class="pro-agent-option-badge">' + (row.unavailable
          ? 'Indisponível · ' + esc(agentUnavailableLabel(row.reason)) : 'Disponível') + '</span>';
      agentList.appendChild(option);
    }
    if (!rows.length) {
      const empty = document.createElement('p');
      empty.className = 'pro-agent-option-empty';
      empty.textContent = 'Nenhum agente ORION habilitado no registro.';
      agentList.appendChild(empty);
    }
    if (refs.proAgentPopoverCount) {
      refs.proAgentPopoverCount.textContent = 'Agentes encontrados: ' +
        (Number.isFinite(catalog.found) ? catalog.found : rows.length);
    }
    effortSelect.replaceChildren();
    for (const [id, label] of Object.entries(EFFORTS)) {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = label;
      effortSelect.appendChild(option);
    }
    effortSelect.value = EFFORTS[state.settings.effort] ? state.settings.effort : 'equilibrado';
    setAgentPopoverBusy(false);
    renderAgentButton();
  }

  async function openAgentPopover() {
    const panel = refs.proAgentPopover;
    if (!panel || !panel.hidden) return;
    const blocked = (refs.proSettingsPanel && !refs.proSettingsPanel.hidden) ||
      (refs.proConfirmBackdrop && !refs.proConfirmBackdrop.hidden) ||
      (refs.proApprovalBackdrop && !refs.proApprovalBackdrop.hidden) ||
      (refs.proProjectModalBackdrop && !refs.proProjectModalBackdrop.hidden);
    if (blocked) return;
    closeMenus();
    // Rele o catalogo ao abrir: agentes podem ter sido incluidos, removidos ou
    // desativados desde a inicializacao.
    await reloadAgentCatalog();
    renderAgentPopover();
    setAgentPopoverStatus('');
    panel.hidden = false;
    if (refs.proAgentButton) refs.proAgentButton.setAttribute('aria-expanded', 'true');
    const list = refs.proAgentPopoverAgent;
    const focusTarget = list && list.querySelector('[data-agent-id][aria-selected="true"]:not([disabled])') ||
      (list && list.querySelector('[data-agent-id]:not([disabled])')) || refs.proAgentPopoverClose;
    if (focusTarget && !focusTarget.disabled) focusTarget.focus();
  }

  function closeAgentPopover(restore = true) {
    const panel = refs.proAgentPopover;
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    setAgentPopoverStatus('');
    if (refs.proAgentButton) refs.proAgentButton.setAttribute('aria-expanded', 'false');
    if (restore) restoreFocus(refs.proAgentButton, null);
  }

  function toggleAgentPopover() {
    if (refs.proAgentPopover && !refs.proAgentPopover.hidden) closeAgentPopover();
    else openAgentPopover();
  }

  async function chooseEffort(value) {
    const id = String(value || '');
    if (!Object.prototype.hasOwnProperty.call(EFFORTS, id)) return false;
    if (state.settings.effort === id) return true;
    return persistComposerSetting({ effort: id }, 'Esforço: ' + EFFORTS[id] + '.');
  }

  function currentModelId() {
    if (currentProviderId() === 'nvidia') {
      const panel = providerPanel();
      const activeId = panel && panel.active ? String(panel.active.modelId || '') : '';
      return state.settings.nvidiaModelId || activeId || '';
    }
    return state.settings.localModelId || state.settings.selectedModelId || '';
  }

  function currentModelLabel() {
    const id = currentModelId();
    if (currentProviderId() === 'nvidia') return id ? 'NIM · ' + id : 'Modelo NIM';
    const selected = state.models.find((item) => String(item && (item.id || item.value) || '') === id);
    return selected ? String(selected.label || selected.name || selected.id) : (id || 'Modelo local');
  }

  // Atualizacao otimista com reversao: se o processo principal rejeitar a
  // preferencia (agente desativado/inexistente, perfil desconhecido), nenhum
  // indicador fica divergente do agente/modelo/esforco realmente em uso.
  async function persistComposerSetting(patch, message) {
    const previousSettings = { ...state.settings };
    const previousDraft = { ...state.settingsDraft };
    const previousSnapshot = { ...state.settingsSnapshot };
    state.settings = normalizeSettings({ ...state.settings, ...patch });
    state.settingsDraft = { ...state.settingsDraft, ...patch };
    applySettings(state.settings);
    syncControlSelections();
    try {
      let persisted = null;
      if (bridge && typeof bridge.saveSettings === 'function') {
        persisted = await bridge.saveSettings(backendSettingsPayload(state.settings));
      }
      state.settings = normalizeSettings({
        ...state.settings,
        ...(persisted && typeof persisted === 'object' ? persisted : {})
      });
      // O snapshot acompanha tudo que o backend confirmou; o rascunho so
      // acompanha as chaves desta operacao, preservando edicoes pendentes.
      const draftPatch = {};
      for (const key of Object.keys(patch)) draftPatch[key] = state.settings[key];
      state.settingsDraft = { ...state.settingsDraft, ...draftPatch };
      if (persisted && typeof persisted === 'object') {
        state.settingsSnapshot = { ...state.settingsSnapshot, ...persisted };
      }
      syncControlSelections();
      if (message) showToast(message);
      return true;
    } catch (error) {
      state.settings = previousSettings;
      state.settingsDraft = previousDraft;
      state.settingsSnapshot = previousSnapshot;
      applySettings(state.settings);
      syncControlSelections();
      showToast('Não foi possível aplicar a preferência: ' + (error && error.message ? error.message : String(error)), 5000);
      return false;
    }
  }

  // A sidebar usa a mesma preferencia sidebarMode ja validada pelo backend.
  // Nenhum storage novo é introduzido e uma rejeicao reverte o modo aplicado.
  async function setSidebarMode(mode, announce = true) {
    const target = mode === 'compact' ? 'compact' : 'expanded';
    if (state.settings.sidebarMode === target) return true;
    return persistComposerSetting(
      { sidebarMode: target },
      announce ? (target === 'compact' ? 'Sidebar recolhida.' : 'Sidebar expandida.') : ''
    );
  }

  function toggleSidebarMode() {
    const next = state.settings.sidebarMode === 'compact' ? 'expanded' : 'compact';
    return setSidebarMode(next);
  }

  async function focusConversationSearch() {
    if (state.settings.sidebarMode === 'compact') {
      const ok = await setSidebarMode('expanded', false);
      if (!ok) return;
    }
    if (refs.proSearch) refs.proSearch.focus();
  }

  // ETAPA 2 — painel Preview. Nenhum novo canal IPC: as fontes são anexos já
  // lidos pelo AttachmentService e conteúdo gerado na conversa, sem gravar
  // mensagens artificiais e sem abrir seletor de arquivos a partir do Preview.
  const PREVIEW_IMAGE_URL = /^data:image\/(?:png|jpeg|webp);base64,/i;
  const PREVIEW_MAX_HTML_CHARS = 20000;
  const PREVIEW_MAX_NODES = 1200;

  function normalizePreviewMode(value) {
    return value === 'interface' ? 'interface' : 'code';
  }

  function syncPreviewMode(render) {
    const chat = activeChat();
    const mode = normalizePreviewMode(chat && chat.previewMode);
    state.previewMode = mode;
    if (refs.proPreview) refs.proPreview.dataset.mode = mode;
    if (refs.proPreviewModeCode) refs.proPreviewModeCode.setAttribute('aria-checked', String(mode === 'code'));
    if (refs.proPreviewModeInterface) refs.proPreviewModeInterface.setAttribute('aria-checked', String(mode === 'interface'));
    if (render) renderPreview();
    return mode;
  }

  function resetPreviewForChatChange() {
    state.preview = { status: 'empty', message: '', attachment: null, text: '', markdown: false, source: null };
    resetCodePreview();
    syncPreviewMode(false);
    renderPreview();
  }

  function setPreviewMode(mode) {
    const value = normalizePreviewMode(mode);
    if (state.previewMode !== value) {
      state.previewMode = value;
      const chat = activeChat();
      if (chat) {
        chat.previewMode = value;
        persistHistory();
      }
    }
    syncPreviewMode(false);
    renderPreview();
    return state.previewMode;
  }

  function extractRenderableHtml(value) {
    const source = String(value == null ? '' : value).replace(/\r\n?/g, '\n').trim();
    if (!source) return null;
    const candidates = [];
    source.replace(/```([^\n`]*)\n?([\s\S]*?)```/g, (match, lang, code) => {
      const body = String(code || '').trim();
      if (/\b(html|markup|xhtml|xml)\b/i.test(lang) ||
          /^\s*<(!doctype|html|body|div|section|main|article|header|footer|nav|p|h[1-6]|ul|ol|table|form)/i.test(body)) {
        candidates.push(body);
      }
      return match;
    });
    candidates.push(source);
    const tag = /<\/?(?:!doctype|html|head|body|div|section|main|article|header|footer|nav|aside|p|h[1-6]|ul|ol|li|table|thead|tbody|tfoot|tr|td|th|span|a|form|fieldset|legend|label|button|img|br|hr|strong|em|b|i|u|small|blockquote|pre|code|output|progress|meter)\b[^>]*>/i;
    for (const candidate of candidates) {
      if (candidate && tag.test(candidate)) return candidate.slice(0, PREVIEW_MAX_HTML_CHARS);
    }
    return null;
  }

  function stripUnsafeInlineStyles(html) {
    return String(html || '')
      .replace(/<style\b[^>]*>[\s\S]*?(?:<\/style\s*>|$)/gi, '')
      .replace(/\sstyle\s*=\s*(?:"[^"]*"?|'[^']*'?|[^\s>]+)/gi, '');
  }

  function sanitizePreviewHtml(html) {
    if (typeof DOMParser === 'undefined') return null;
    const parsed = new DOMParser().parseFromString(stripUnsafeInlineStyles(html), 'text/html');
    if (!parsed || !parsed.body) return null;
    const allowed = new Set([
      'div', 'span', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
      'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'section', 'article',
      'header', 'footer', 'main', 'nav', 'aside', 'figure', 'figcaption', 'blockquote', 'pre',
      'code', 'strong', 'em', 'b', 'i', 'u', 'small', 'br', 'hr', 'form', 'fieldset', 'legend',
      'label', 'output', 'progress', 'meter'
    ]);
    const dropTree = new Set([
      'script', 'style', 'iframe', 'object', 'embed', 'link', 'meta', 'base', 'svg', 'math',
      'canvas', 'video', 'audio', 'source', 'track', 'noscript'
    ]);
    let nodes = 0;
    const build = (node) => {
      if (nodes >= PREVIEW_MAX_NODES) return null;
      if (node.nodeType === 3) return document.createTextNode(String(node.nodeValue || '').slice(0, 2000));
      if (node.nodeType !== 1) return null;
      const name = String(node.tagName || '').toLowerCase();
      if (dropTree.has(name)) return null;
      if (name === 'img') {
        const src = String(node.getAttribute('src') || '');
        if (!PREVIEW_IMAGE_URL.test(src)) return null;
        const image = document.createElement('img');
        image.className = 'pro-preview-image';
        image.src = src;
        image.alt = 'Visualização';
        nodes += 1;
        return image;
      }
      if (name === 'a' || name === 'button') {
        const leaf = document.createElement('span');
        leaf.className = name === 'button' ? 'pro-preview-fake-button' : 'pro-preview-link';
        for (const child of Array.from(node.childNodes)) {
          const built = build(child);
          if (built) leaf.appendChild(built);
        }
        return leaf;
      }
      if (name === 'template') {
        const fragment = document.createDocumentFragment();
        const children = node.content ? Array.from(node.content.childNodes) : Array.from(node.childNodes);
        for (const child of children) {
          const built = build(child);
          if (built) fragment.appendChild(built);
        }
        return fragment;
      }
      if (!allowed.has(name)) {
        const fragment = document.createDocumentFragment();
        for (const child of Array.from(node.childNodes)) {
          const built = build(child);
          if (built) fragment.appendChild(built);
        }
        return fragment;
      }
      const element = document.createElement(name);
      nodes += 1;
      for (const child of Array.from(node.childNodes)) {
        const built = build(child);
        if (built) element.appendChild(built);
      }
      return element;
    };
    const wrap = document.createElement('div');
    wrap.className = 'pro-preview-interface';
    for (const child of Array.from(parsed.body.childNodes)) {
      const built = build(child);
      if (built) wrap.appendChild(built);
    }
    return wrap.childNodes.length || String(wrap.textContent || '').trim() ? wrap : null;
  }

  function setPreviewState(status, message) {
    state.preview = { status, message: String(message || ''), attachment: null, text: '', markdown: false, source: null };
    renderPreview();
  }

  function showPreviewAttachment(attachment) {
    if (!attachment || typeof attachment !== 'object') { setPreviewState('unavailable'); return; }
    if (attachment.kind === 'folder') { setPreviewState('unsupported', 'Pastas são resumidas no chat; abra um arquivo específico.'); return; }
    if (attachment.error) {
      const reason = String(attachment.error || '');
      const unsupported = /formato (n[ãa]o|nao) permitido|extens(ãa|ao) n[ãa]o permitida|formato (n[ãa]o|nao) suportado/i.test(reason);
      setPreviewState(unsupported ? 'unsupported' : 'error', reason);
      return;
    }
    state.preview = {
      status: 'content', message: String(attachment.notice || ''), attachment,
      text: typeof attachment.extractedText === 'string' ? attachment.extractedText : '', markdown: false,
      source: 'attachment'
    };
    renderPreview();
  }

  function showPreviewText(name, text, markdown) {
    state.preview = {
      status: 'content', message: '',
      attachment: { name: String(name || 'Conteúdo'), mimeType: markdown ? 'text/markdown' : 'text/plain' },
      text: String(text || ''), markdown: markdown === true, source: 'generated'
    };
    renderPreview();
  }

  // --------------------------------------------------------------------------
  // Preview CÓDIGO — somente arquivos reais do workspace, nunca conversa.
  // --------------------------------------------------------------------------

  const CODE_PREVIEW_EMPTY_MESSAGE = 'Nenhum arquivo de código está sendo visualizado. Os arquivos consultados ou modificados pelo agente aparecerão aqui durante o trabalho.';
  const CODE_PREVIEW_MAX_LINES = 2000;
  const CODE_PREVIEW_KEYWORDS = Object.freeze({
    'javascript': 'break case catch class const continue debugger default delete do else export extends finally for function if implements import in instanceof interface let new of package private protected public return static super switch this throw try typeof undefined var void while with yield async await null true false',
    typescript: 'break case catch class const continue debugger default delete do else export extends finally for function if implements import in instanceof interface let new of package private protected public return static super switch this throw try typeof undefined var void while with yield async await null true false type enum namespace readonly',
    python: 'and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield None True False',
    json: 'true false null',
    html: 'html head body meta title link script style div section main article header footer nav aside p span button form label input textarea select option h1 h2 h3 h4 h5 h6 ul ol li table thead tbody tr td th',
    css: 'import media supports keyframes font-face page namespace important root'
  });

  let previewEditSource = null; // Compatibilidade da aba INTERFACE; nunca editado na aba CÓDIGO.
  let codePreviewGeneration = 0;
  let codePreviewRenderId = 0;
  let codePreviewFileRequestId = 0;
  let codePreviewListPromise = null;
  let codeCopyTimer = null;

  async function loadProjectSource(fileName) {
    if (!bridge || typeof bridge.projectSource !== 'function') return null;
    try { return await bridge.projectSource(fileName); } catch { return null; }
  }

  function emptyCodePreviewState() {
    return {
      projectId: null,
      conversationId: null,
      projectName: '',
      status: 'empty',
      files: [],
      selectedPath: null,
      contentStatus: 'empty',
      content: '',
      language: '',
      truncated: false,
      error: null,
      copyState: 'idle',
      copyMessage: ''
    };
  }

  function resetCodePreview() {
    codePreviewGeneration += 1;
    codePreviewFileRequestId += 1;
    codePreviewListPromise = null;
    if (codeCopyTimer) {
      clearTimeout(codeCopyTimer);
      codeCopyTimer = null;
    }
    state.codePreview = emptyCodePreviewState();
  }

  function codePreviewContext() {
    const chat = activeChat();
    const projectId = chat && chat.projectId ? chat.projectId : null;
    if (!chat || !projectId) return null;
    const project = (state.projects || []).find(item => item.id === projectId) || null;
    return {
      projectId,
      conversationId: chat.id,
      projectName: project && project.name ? project.name : 'Projeto'
    };
  }

  async function requestWorkspaceCode(context, fileName) {
    if (!context || !bridge || typeof bridge.projectSource !== 'function') {
      return { ok: false, error: { code: 'IPC_UNAVAILABLE', message: 'A leitura de código não está disponível.' } };
    }
    try {
      return await bridge.projectSource({
        projectId: context.projectId,
        conversationId: context.conversationId,
        ...(fileName ? { fileName } : {})
      });
    } catch (error) {
      return { ok: false, error: { code: 'IPC_UNAVAILABLE', message: String(error && error.message || 'Falha ao consultar o workspace.').slice(0, 300) } };
    }
  }

  async function loadSelectedCodeFile(fileName, generation = codePreviewGeneration) {
    const data = state.codePreview;
    const context = codePreviewContext();
    if (!context || !fileName) return;
    const requestId = ++codePreviewFileRequestId;
    data.selectedPath = fileName;
    data.contentStatus = 'loading';
    data.content = '';
    data.error = null;
    data.copyState = 'idle';
    data.copyMessage = '';
    const result = await requestWorkspaceCode(context, fileName);
    if (generation !== codePreviewGeneration || requestId !== codePreviewFileRequestId ||
        state.codePreview.selectedPath !== fileName) return;
    if (!result || result.ok !== true) {
      data.contentStatus = 'error';
      data.error = result && result.error && result.error.message || 'Não foi possível ler o arquivo selecionado.';
      return;
    }
    data.contentStatus = 'ready';
    data.content = String(result.content || '');
    data.language = result.file && result.file.language || 'unknown';
    data.truncated = result.truncated === true;
    data.error = null;
    if (result.file) {
      const index = data.files.findIndex(file => file.path === fileName);
      if (index >= 0) data.files[index] = { ...data.files[index], ...result.file };
    }
  }

  async function ensureCodePreviewFiles() {
    const context = codePreviewContext();
    if (!context) {
      if (state.codePreview.projectId !== null) resetCodePreview();
      return;
    }
    if (state.codePreview.projectId !== context.projectId || state.codePreview.conversationId !== context.conversationId) {
      resetCodePreview();
      state.codePreview.projectId = context.projectId;
      state.codePreview.conversationId = context.conversationId;
      state.codePreview.projectName = context.projectName;
    }
    const data = state.codePreview;
    if (data.status === 'ready' || data.status === 'error') return;
    if (codePreviewListPromise) return codePreviewListPromise;
    const generation = codePreviewGeneration;
    data.status = 'loading';
    codePreviewListPromise = (async () => {
      const result = await requestWorkspaceCode(context);
      if (generation !== codePreviewGeneration) return;
      if (!result || result.ok !== true) {
        data.status = result && result.error && result.error.code === 'WORKSPACE_NOT_ACTIVE' ? 'empty' : 'error';
        data.error = result && result.error && result.error.message || 'Não foi possível consultar os arquivos do projeto.';
        return;
      }
      data.status = 'ready';
      data.files = Array.isArray(result.files) ? result.files : [];
      data.projectName = result.project && result.project.name || context.projectName;
      data.error = null;
      const involved = data.files.find(file => file.modified || file.consulted);
      if (involved && !data.selectedPath) await loadSelectedCodeFile(involved.path, generation);
    })();
    try { await codePreviewListPromise; } finally { codePreviewListPromise = null; }
  }

  async function selectCodePreviewFile(fileName) {
    await loadSelectedCodeFile(fileName, codePreviewGeneration);
    await renderPreview();
  }

  function codeNote(title, detail, kind) {
    const wrap = document.createElement('div');
    wrap.className = 'pro-preview-note' + (kind ? ' pro-preview-' + kind : '');
    const strong = document.createElement('strong');
    strong.textContent = String(title || '');
    const span = document.createElement('span');
    span.textContent = String(detail || '');
    wrap.append(strong, span);
    return wrap;
  }

  function codeKeywords(language) {
    const normalized = language === 'typescript' ? 'typescript' : language === 'python' ? 'python'
      : language === 'json' ? 'json' : language === 'html' ? 'html' : language === 'css' ? 'css' : 'javascript';
    return new Set(String(CODE_PREVIEW_KEYWORDS[normalized] || CODE_PREVIEW_KEYWORDS.javascript).split(/\s+/));
  }

  function appendCodeText(parent, text, keywords) {
    const pattern = /[A-Za-z_$][\w$-]*|\d+(?:\.\d+)?/g;
    let offset = 0;
    for (let match; (match = pattern.exec(text)) !== null;) {
      if (match.index > offset) parent.appendChild(document.createTextNode(text.slice(offset, match.index)));
      const token = match[0];
      const span = document.createElement('span');
      if (keywords.has(token)) span.className = 'pro-token-keyword';
      else if (/^\d/.test(token)) span.className = 'pro-token-number';
      else {
        parent.appendChild(document.createTextNode(token));
        offset = pattern.lastIndex;
        continue;
      }
      span.textContent = token;
      parent.appendChild(span);
      offset = pattern.lastIndex;
    }
    if (offset < text.length) parent.appendChild(document.createTextNode(text.slice(offset)));
  }

  function appendHighlightedCode(parent, line, language) {
    const keywords = codeKeywords(language);
    const tokens = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|#[^\n]*|<!--[\s\S]*?-->|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)/g;
    let offset = 0;
    for (let match; (match = tokens.exec(line)) !== null;) {
      if (match.index > offset) appendCodeText(parent, line.slice(offset, match.index), keywords);
      const token = match[0];
      const span = document.createElement('span');
      span.className = /^(?:\/\*|\/\/|#|<!--)/.test(token) ? 'pro-token-comment' : 'pro-token-string';
      span.textContent = token;
      parent.appendChild(span);
      offset = tokens.lastIndex;
    }
    if (offset < line.length) appendCodeText(parent, line.slice(offset), keywords);
    if (!line) parent.appendChild(document.createTextNode('​'));
  }

  function buildCodeLine(number, text, language) {
    const row = document.createElement('div');
    row.className = 'pro-code-line';
    row.dataset.lineNumber = String(number);
    const lineNumber = document.createElement('span');
    lineNumber.className = 'pro-code-line-number';
    lineNumber.textContent = String(number);
    lineNumber.setAttribute('aria-hidden', 'true');
    const content = document.createElement('code');
    content.className = 'pro-code-line-content';
    appendHighlightedCode(content, text, language);
    row.append(lineNumber, content);
    return row;
  }

  function buildCodeCopyButton(data) {
    const actions = document.createElement('div');
    actions.className = 'pro-code-copy-actions';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pro-code-copy-btn';
    button.dataset.copySourceFile = data.selectedPath;
    button.dataset.copyState = data.copyState;
    button.disabled = data.contentStatus !== 'ready' || data.copyState === 'copying' || data.truncated === true;
    button.title = 'Copiar código';
    button.setAttribute('aria-label', 'Copiar código');
    const iconName = data.copyState === 'success' ? 'check' : data.copyState === 'error' ? 'close' : data.copyState === 'copying' ? 'refresh' : 'copy';
    button.innerHTML = icon(iconName);
    button.addEventListener('click', copySourceFile);
    actions.appendChild(button);
    if (data.copyMessage) {
      const feedback = document.createElement('span');
      feedback.className = 'pro-code-copy-feedback';
      feedback.setAttribute('role', 'status');
      feedback.setAttribute('aria-live', 'polite');
      feedback.textContent = data.copyMessage;
      actions.appendChild(feedback);
    }
    return actions;
  }

  async function copySourceFile() {
    const data = state.codePreview;
    if (!data.selectedPath || data.contentStatus !== 'ready' || data.copyState === 'copying' || data.truncated === true) return false;
    const selectedPath = data.selectedPath;
    const generation = codePreviewGeneration;
    const content = String(data.content || '');
    data.copyState = 'copying';
    data.copyMessage = 'Copiando código…';
    renderPreview();
    let copied = false;
    try { copied = await copyText(content); } catch { copied = false; }
    if (generation !== codePreviewGeneration || state.codePreview.selectedPath !== selectedPath) return false;
    data.copyState = copied ? 'success' : 'error';
    data.copyMessage = copied ? 'Código copiado!' : 'Não foi possível copiar o código';
    renderPreview();
    if (codeCopyTimer) clearTimeout(codeCopyTimer);
    codeCopyTimer = setTimeout(() => {
      if (generation === codePreviewGeneration && state.codePreview.selectedPath === selectedPath) {
        data.copyState = 'idle';
        data.copyMessage = '';
        renderPreview();
      }
      codeCopyTimer = null;
    }, COPY_FEEDBACK_MS);
    return copied;
  }

  function buildCodeFileList(files, selectedPath) {
    const list = document.createElement('div');
    list.className = 'pro-code-file-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Arquivos do projeto');
    for (const file of files) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pro-code-file';
      button.dataset.codeFile = file.path;
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', String(file.path === selectedPath));
      const name = document.createElement('span');
      name.className = 'pro-code-file-name';
      name.textContent = file.name;
      const pathLabel = document.createElement('span');
      pathLabel.className = 'pro-code-file-path';
      pathLabel.textContent = file.path;
      button.append(name, pathLabel);
      if (file.modified || file.consulted) {
        const badge = document.createElement('span');
        badge.className = 'pro-code-file-badge' + (file.modified ? ' modified' : ' consulted');
        badge.textContent = file.modified ? 'MODIFICADO' : 'CONSULTADO';
        button.appendChild(badge);
      }
      button.addEventListener('click', () => selectCodePreviewFile(file.path));
      list.appendChild(button);
    }
    return list;
  }

  function buildCodeViewer(data) {
    const section = document.createElement('section');
    section.className = 'pro-code-viewer-section';
    section.setAttribute('aria-label', 'Código-fonte selecionado');
    if (data.contentStatus === 'loading') {
      section.appendChild(codeNote('Carregando arquivo…', data.selectedPath, 'loading'));
      return section;
    }
    if (data.contentStatus === 'error') {
      section.appendChild(codeNote('Não foi possível exibir o arquivo', data.error || 'Falha na leitura autorizada.', 'error'));
      return section;
    }
    if (data.contentStatus !== 'ready' || !data.selectedPath) {
      section.appendChild(codeNote('Nenhum arquivo selecionado', CODE_PREVIEW_EMPTY_MESSAGE, 'empty'));
      return section;
    }
    const selected = data.files.find(file => file.path === data.selectedPath) || null;
    const head = document.createElement('div');
    head.className = 'pro-code-viewer-head';
    const title = document.createElement('strong');
    title.textContent = data.selectedPath;
    title.title = data.selectedPath;
    const detail = document.createElement('span');
    detail.textContent = (data.language || 'text') + ' · somente leitura';
    head.append(title, detail);
    if (selected && (selected.modified || selected.consulted)) {
      const badge = document.createElement('span');
      badge.className = 'pro-code-file-badge' + (selected.modified ? ' modified' : ' consulted');
      badge.textContent = selected.modified ? 'MODIFICADO PELO AGENTE' : 'CONSULTADO PELO AGENTE';
      head.appendChild(badge);
    }
    head.appendChild(buildCodeCopyButton(data));
    section.appendChild(head);
    if (selected && selected.modified) {
      section.appendChild(codeNote('Conteúdo atual do workspace', 'O arquivo foi modificado pelo fluxo autorizado. Diff não disponível para esta execução.', 'note'));
    }
    const viewer = document.createElement('div');
    viewer.className = 'pro-code-viewer';
    viewer.setAttribute('role', 'document');
    viewer.setAttribute('aria-label', 'Conteúdo de ' + data.selectedPath);
    const lines = String(data.content || '').replace(/\r\n?/g, '\n').split('\n');
    const visible = lines.slice(0, CODE_PREVIEW_MAX_LINES);
    visible.forEach((line, index) => viewer.appendChild(buildCodeLine(index + 1, line, data.language)));
    if (lines.length > visible.length || data.truncated) {
      viewer.appendChild(codeNote('Conteúdo truncado', 'A visualização foi limitada para preservar o desempenho da interface.', 'note'));
    }
    section.appendChild(viewer);
    return section;
  }

  async function renderWorkspaceCodePreview(host, meta, scrollTop, renderId) {
    await ensureCodePreviewFiles();
    if (renderId !== codePreviewRenderId) return;
    const data = state.codePreview;
    if (refs.proPreview) refs.proPreview.dataset.state = data.status;
    host.replaceChildren();
    meta.replaceChildren();
    const projectTitle = document.createElement('strong');
    projectTitle.textContent = data.projectName || 'Projeto';
    const projectDetail = document.createElement('small');
    projectDetail.textContent = (data.projectId || 'sem projeto') + ' · ' + data.files.length + ' arquivo(s) real(is) no índice autorizado';
    meta.append(projectTitle, projectDetail);
    meta.hidden = false;
    if (!data.projectId) {
      host.appendChild(codeNote('Nenhum arquivo de código selecionado', CODE_PREVIEW_EMPTY_MESSAGE, 'empty'));
      return;
    }
    if (data.status === 'loading') {
      host.appendChild(codeNote('Consultando arquivos do projeto…', data.projectName, 'loading'));
      return;
    }
    if (data.status === 'error') {
      host.appendChild(codeNote('Não foi possível consultar os arquivos', data.error || 'Falha na leitura autorizada.', 'error'));
      return;
    }
    const layout = document.createElement('div');
    layout.className = 'pro-code-workspace';
    const aside = document.createElement('aside');
    aside.className = 'pro-code-sidebar';
    const heading = document.createElement('div');
    heading.className = 'pro-code-sidebar-title';
    heading.textContent = 'ARQUIVOS DO PROJETO';
    aside.appendChild(heading);
    if (data.files.length) aside.appendChild(buildCodeFileList(data.files, data.selectedPath));
    else aside.appendChild(codeNote('Nenhum arquivo-fonte encontrado', 'O índice autorizado não encontrou arquivos de código neste projeto.', 'empty'));
    layout.appendChild(aside);
    layout.appendChild(buildCodeViewer(data));
    host.appendChild(layout);
    host.scrollTop = scrollTop;
  }

  async function renderPreview() {
    const host = refs.proPreviewContent;
    const meta = refs.proPreviewMeta;
    if (!host || !meta) return;
    const preview = state.preview || { status: 'empty' };
    const mode = syncPreviewMode(false);
    const scrollTop = host.scrollTop || 0;
    const renderId = ++codePreviewRenderId;
    if (refs.proPreview) refs.proPreview.dataset.mode = mode;
    if (mode === 'code') {
      await renderWorkspaceCodePreview(host, meta, scrollTop, renderId);
      return;
    }
    if (refs.proPreview) refs.proPreview.dataset.state = preview.status;
    host.replaceChildren();
    meta.replaceChildren();
    meta.hidden = true;

    const add = (tag, className, text) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text != null) node.textContent = String(text);
      host.appendChild(node);
      return node;
    };
    const note = (title, detail, kind) => {
      const wrap = document.createElement('div');
      wrap.className = 'pro-preview-note' + (kind ? ' pro-preview-' + kind : '');
      const strong = document.createElement('strong');
      strong.textContent = title;
      const span = document.createElement('span');
      span.textContent = String(detail || '');
      wrap.append(strong, span);
      host.appendChild(wrap);
      return wrap;
    };

    if (preview.status === 'empty') { host.scrollTop = 0; return; }
    if (preview.status === 'loading') { note('Carregando…', 'Preparando a visualização do arquivo.', 'loading'); return; }
    if (preview.status === 'unsupported') { note('Formato não suportado', preview.message || 'Este formato não pode ser exibido com segurança neste dispositivo.', 'unsupported'); return; }
    if (preview.status === 'unavailable') { note('Arquivo indisponível', preview.message || 'O conteúdo selecionado não está mais disponível.', 'unavailable'); return; }
    if (preview.status === 'error') { note('Erro de visualização', preview.message || 'Não foi possível exibir este conteúdo.', 'error'); return; }
    if (preview.status !== 'content') { note('Pré-visualização', 'Nada para exibir.', 'empty'); return; }

    // ---------- MODO INTERFACE ----------
    if (mode === 'interface') {
      // Se houver imagem de anexo, mostrar
      const attachment = preview.attachment || {};
      const name = attachment.name || 'Conteúdo';
      const imageUrl = attachment.previewDataUrl && PREVIEW_IMAGE_URL.test(attachment.previewDataUrl)
        ? attachment.previewDataUrl : '';
      if (imageUrl) {
        const image = document.createElement('img');
        image.className = 'pro-preview-image';
        image.src = imageUrl;
        image.alt = 'Pré-visualização de ' + (attachment.name || 'Conteúdo');
        host.appendChild(image);
        if (preview.message) note('Anexo', preview.message, 'note');
        host.scrollTop = scrollTop;
        return;
      }
      // Se houver markdown, renderizar
      const textForMd = typeof preview.text === 'string' ? preview.text : '';
      if (preview.markdown === true || /\.md$/i.test(name)) {
        const article = document.createElement('div');
        article.className = 'pro-preview-markdown pro-message-body';
        article.innerHTML = renderMarkdown(textForMd);
        host.appendChild(article);
        if (preview.message) note('Anexo', preview.message, 'note');
        host.scrollTop = scrollTop;
        return;
      }
      // Caso geral: renderizar interface do ORION IA diretamente no DOM (sem iframe)
      let fileName = 'index.html';
      let content = typeof preview.text === 'string' ? preview.text : '';
      if (!content || !/<html/i.test(content)) {
        const result = await loadProjectSource('index.html');
        if (result && result.ok) {
          fileName = result.fileName;
          content = result.content;
        }
      }
      // Se houver edição ativa do index.html, usar o conteúdo editado
      if (previewEditSource && previewEditSource.fileName === 'index.html') {
        content = previewEditSource.content;
      }
      // Extrair HTML renderizável e aplicar sanitização
      const text = content;
      const html = extractRenderableHtml(text);
      const visual = html ? sanitizePreviewHtml(html) : null;
      if (visual) {
        host.appendChild(visual);
        if (preview.message) note('Visualização da interface', preview.message, 'note');
        host.scrollTop = scrollTop;
        return;
      }
      note('Sem visualização renderizável', 'Não há HTML renderizável para este item.', 'no-view');
      return;
    }

  }

  function refreshPreview() {
    if (state.previewMode === 'code') resetCodePreview();
    renderPreview();
  }

  function togglePreviewExpanded(force) {
    const main = refs.proMain;
    if (!main) return;
    const expanded = typeof force === 'boolean' ? force : !main.classList.contains('preview-expanded');
    main.classList.toggle('preview-expanded', expanded);
    if (refs.proPreviewExpand) {
      refs.proPreviewExpand.setAttribute('aria-pressed', String(expanded));
      refs.proPreviewExpand.setAttribute('aria-label', expanded ? 'Restaurar modo dividido' : 'Expandir pré-visualização');
      refs.proPreviewExpand.title = expanded ? 'Restaurar modo dividido' : 'Expandir pré-visualização';
      refs.proPreviewExpand.innerHTML = icon(expanded ? 'collapsePreview' : 'expandPreview');
    }
    if (!expanded) applyPreviewLayout();
    const target = expanded ? refs.proPreviewContent : refs.proSplitter;
    if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
  }

  async function setChatPreviewRatio(ratio) {
    const value = Math.round(clampPreviewRatio(ratio) * 1000) / 1000;
    if (state.settings.chatPreviewRatio === value) return true;
    return persistComposerSetting({ chatPreviewRatio: value }, '');
  }

  let previewPointer = null;

  function onSplitterPointerDown(event) {
    const main = refs.proMain;
    if (!main || !refs.proSplitter) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    previewPointer = { id: event.pointerId, rect: main.getBoundingClientRect() };
    try { refs.proSplitter.setPointerCapture(event.pointerId); } catch { /* ignorado */ }
    refs.proSplitter.classList.add('is-dragging');
    document.body.classList.add('pro-resizing');
    event.preventDefault();
  }

  function onSplitterPointerMove(event) {
    if (!previewPointer || event.pointerId !== previewPointer.id) return;
    const available = Math.max(1, previewPointer.rect.width - PREVIEW_SPLITTER_PX);
    const bounds = previewBounds(available);
    const raw = (Number(event.clientX) - previewPointer.rect.left) / available;
    const ratio = Math.min(bounds.chatMax / available, Math.max(bounds.chatMin / available, raw));
    applyPreviewLayout(ratio);
    event.preventDefault();
  }

  async function onSplitterPointerUp(event) {
    if (!previewPointer || event.pointerId !== previewPointer.id) return;
    previewPointer = null;
    try { refs.proSplitter.releasePointerCapture(event.pointerId); } catch { /* ignorado */ }
    refs.proSplitter.classList.remove('is-dragging');
    document.body.classList.remove('pro-resizing');
    await setChatPreviewRatio(renderedChatRatio());
    scrollBottom(false);
  }

  function onSplitterPointerCancel(event) {
    if (!previewPointer || event.pointerId !== previewPointer.id) return;
    previewPointer = null;
    try { refs.proSplitter.releasePointerCapture(event.pointerId); } catch { /* ignorado */ }
    refs.proSplitter.classList.remove('is-dragging');
    document.body.classList.remove('pro-resizing');
    applyPreviewLayout();
  }

  function onSplitterKeyDown(event) {
    const main = refs.proMain;
    if (!main) return;
    const available = Math.max(1, Math.floor(main.clientWidth) - PREVIEW_SPLITTER_PX);
    const bounds = previewBounds(available);
    const current = available * renderedChatRatio();
    const step = Math.max(16, available * 0.02);
    let next = current;
    if (event.key === 'ArrowLeft') next = current - step;
    else if (event.key === 'ArrowRight') next = current + step;
    else if (event.key === 'Home') next = bounds.chatMin;
    else if (event.key === 'End') next = bounds.chatMax;
    else return;
    event.preventDefault();
    setChatPreviewRatio(Math.min(bounds.chatMax / available, Math.max(bounds.chatMin / available, next / available)));
  }

  async function chooseAgent(agentId) {
    const agent = selectableAgents().find((item) => item.id === agentId);
    if (!agent) return false;
    return persistComposerSetting(
      { selectedAgentId: agent.id },
      'Agente ativo: ' + (agent.name || agent.id) + '.'
    );
  }

  // Troca real de mecanismo de inferência. Nenhuma preferência muda antes de o
  // processo principal confirmar o runtime; se a confirmação falhar, runtime,
  // painel, indicadores e preferências voltam ao snapshot original.
  async function chooseProvider(providerId, modelIdOverride = '') {
    const target = providerId === 'nvidia' ? 'nvidia' : 'local';
    if (!PROVIDER_IDS.includes(providerId) || target === currentProviderId()) return true;
    if (state.provider.busy || state.provider.switching) {
      syncControlSelections();
      return false;
    }
    if (state.sending) {
      showToast('Aguarde a resposta atual terminar antes de trocar o provedor.', 5000);
      syncControlSelections();
      return false;
    }
    if (!bridge) return false;
    const panel = providerPanel();
    let consent = false;
    let modelId = '';
    if (target === 'nvidia') {
      modelId = String(modelIdOverride || '') || state.settings.nvidiaModelId ||
        (panel && panel.active ? String(panel.active.modelId || '') : '');
      const activeId = panel && panel.active ? String(panel.active.modelId || '') : '';
      const card = providerCards(panel).find((item) => item && item.id === modelId);
      if (!nvidiaModelSelectable(card, activeId)) {
        showToast('Selecione um modelo NIM válido no catálogo oficial antes de alternar.', 5000);
        syncControlSelections();
        return false;
      }
      if (!panel || !panel.connection || !panel.connection.hasKey) {
        showToast('Configure a credencial NVIDIA NIM em Configurações antes de alternar.', 5000);
        syncControlSelections();
        return false;
      }
      const sessionAuthorization = panel && panel.sessionAuthorization;
      const remoteAuthorized = Boolean(sessionAuthorization && sessionAuthorization.valid === true &&
        String(sessionAuthorization.providerId || '') === 'nvidia' &&
        String(sessionAuthorization.modelId || '') === String(modelId || ''));
      consent = !remoteAuthorized;
      if (consent) {
        const ok = await openConfirm({
          title: 'Ativar NVIDIA NIM',
          message: 'Ao ativar o NIM, mensagens, contexto e anexos desta conversa podem sair do computador e ser enviados à API NVIDIA. Conversas anteriores não são transferidas automaticamente. Deseja continuar?',
          confirmLabel: 'Entendi e ativar'
        });
        if (!ok) {
          showToast('Alternância cancelada. Nenhum dado foi enviado.');
          syncControlSelections();
          return false;
        }
      }
      if (typeof bridge.providerSelect !== 'function') return false;
    } else if (typeof bridge.providerUseLocal !== 'function') {
      return false;
    }

    const snapshot = snapshotComposerState();
    state.provider.busy = true;
    state.provider.switching = true;
    syncControlSelections();
    showToast(target === 'nvidia' ? 'Ativando NVIDIA NIM…' : 'Restaurando inferência local…', 1200);
    let runtimeChanged = false;
    try {
      if (target === 'nvidia') {
        applyProviderState(await bridge.providerSelect({ providerId: 'nvidia', modelId, consent }));
      } else {
        applyProviderState(await bridge.providerUseLocal());
      }
      runtimeChanged = true;
      const ok = await persistComposerSetting(
        target === 'nvidia' ? { activeProviderId: target, nvidiaModelId: modelId } : { activeProviderId: target },
        target === 'nvidia' ? 'NVIDIA NIM ativo.' : 'Servidor local ativo.'
      );
      if (!ok) throw new Error('A preferência de provedor foi rejeitada.');
      renderModelOptions();
      return true;
    } catch (error) {
      if (runtimeChanged) {
        try {
          if (target === 'nvidia') {
            if (typeof bridge.providerUseLocal === 'function') applyProviderState(await bridge.providerUseLocal());
          } else if (snapshot.settings.nvidiaModelId && typeof bridge.providerSelect === 'function') {
            applyProviderState(await bridge.providerSelect({
              providerId: 'nvidia', modelId: snapshot.settings.nvidiaModelId, consent: false
            }));
          }
        } catch (rollbackError) {
          showToast('Falha ao reverter o provedor: ' + friendlyError(rollbackError), 6000);
        }
      }
      restoreComposerState(snapshot);
      showToast('Não foi possível alternar o provedor: ' + friendlyError(error), 6000);
      return false;
    } finally {
      state.provider.busy = false;
      state.provider.switching = false;
      syncControlSelections();
    }
  }

  async function chooseLocalModel(modelId) {
    const exists = state.models.some((item) => String(item && (item.id || item.value) || '') === modelId);
    if (!exists || !bridge || typeof bridge.selectModel !== 'function') return false;
    const previous = state.settings.localModelId || state.settings.selectedModelId;
    let runtimeChanged = false;
    try {
      await bridge.selectModel(modelId);
      runtimeChanged = true;
      const ok = await persistComposerSetting(
        { selectedModelId: modelId, localModelId: modelId },
        'Modelo local selecionado.'
      );
      if (!ok) throw new Error('A preferência de modelo local foi rejeitada.');
      await reloadStatus();
      return true;
    } catch (error) {
      if (runtimeChanged && previous && previous !== modelId) {
        try { await bridge.selectModel(previous); } catch { /* mantém o último runtime conhecido */ }
      }
      showToast('Falha ao selecionar modelo local: ' + friendlyError(error), 6000);
      return false;
    }
  }

  async function chooseNvidiaModel(modelId) {
    const panel = providerPanel();
    const activeId = panel && panel.active ? String(panel.active.modelId || '') : '';
    const card = providerCards(panel).find((item) => item && item.id === modelId);
    if (!nvidiaModelSelectable(card, activeId)) {
      showToast('Este modelo não está disponível para chat no catálogo oficial da NVIDIA.', 5000);
      syncControlSelections();
      return false;
    }
    if (currentProviderId() === 'local') {
      // Pré-seleção sem rede: o modelo só será ativado quando o usuário trocar
      // explicitamente para NIM no seletor de provedor.
      return persistComposerSetting({ nvidiaModelId: modelId }, 'Modelo NIM selecionado para a próxima ativação.');
    }
    const sessionAuthorization = providerPanel() && providerPanel().sessionAuthorization;
    const authorizedForModel = Boolean(sessionAuthorization && sessionAuthorization.valid === true &&
      String(sessionAuthorization.providerId || '') === 'nvidia' &&
      String(sessionAuthorization.modelId || '') === String(modelId || ''));
    if (!authorizedForModel) {
      providerSetMessage('A autorização desta sessão não cobre o modelo ' + modelId + '. Confirme o aviso de privacidade antes de ativá-lo.', 'warn');
      syncControlSelections();
      return false;
    }
    if (!bridge || typeof bridge.providerSelect !== 'function') return false;
    const previous = state.settings.nvidiaModelId || activeId;
    let runtimeChanged = false;
    try {
      applyProviderState(await bridge.providerSelect({ providerId: 'nvidia', modelId, consent: false }));
      runtimeChanged = true;
      const ok = await persistComposerSetting({ nvidiaModelId: modelId }, 'Modelo NIM ativo.');
      if (!ok) throw new Error('A preferência de modelo NIM foi rejeitada.');
      renderModelOptions();
      return true;
    } catch (error) {
      if (runtimeChanged && previous && previous !== modelId) {
        try {
          applyProviderState(await bridge.providerSelect({ providerId: 'nvidia', modelId: previous, consent: false }));
        } catch { /* mantém o último runtime conhecido */ }
      }
      showToast('Falha ao selecionar modelo NIM: ' + friendlyError(error), 6000);
      return false;
    }
  }

  function chooseModel(modelId) {
    if (isComposerBusy()) {
      syncControlSelections();
      return Promise.resolve(false);
    }
    const id = String(modelId || '');
    if (!id) return Promise.resolve(false);
    // A central lista GGUF locais e IDs NIM em seções distintas: o destino da
    // seleção é determinado pelo catálogo de origem, nunca pelo provedor ativo.
    const local = state.models.some((item) => String(item && (item.id || item.value) || '') === id);
    if (local) return chooseLocalModel(id);
    const remote = providerCards(providerPanel()).some((card) => card && card.id === id);
    if (remote) return chooseNvidiaModel(id);
    return Promise.resolve(false);
  }

  function syncControlSelections() {
    const busy = isComposerBusy();
    const provider = currentProviderId();
    renderAgentButton();
    // Reabilita os controles da chavinha quando o envio termina (inclusive em falha).
    renderAgentPopover();
    if (refs.proSettingsContent) {
      const panel = refs.proSettingsContent;
      // A página mostra o rascunho enquanto editing; o painel de execução ativa
      // continua usando state.settings, confirmado pelo processo principal.
      const s = state.settingsOpen ? state.settingsDraft : state.settings;
      const setPanelValue = (key, value) => {
        const control = panel.querySelector('select[data-setting="' + key + '"]');
        if (control) {
          control.value = value;
          control.disabled = busy;
        }
      };
      setPanelValue('selectedAgentId', s.selectedAgentId);
      setPanelValue('effort', EFFORTS[s.effort] ? s.effort : 'equilibrado');
      if (provider === 'local') setPanelValue('selectedModelId', s.localModelId || s.selectedModelId);
    }
  }

  async function reloadAgentCatalog() {
    if (!bridge) return agentCatalog();
    if (typeof bridge.getAgentCatalog === 'function') {
      try {
        const catalog = await bridge.getAgentCatalog();
        if (catalog && Array.isArray(catalog.agents)) {
          state.agentCatalog = catalog;
          state.agents = catalog.agents;
          sanitizeCatalogState();
          return catalog;
        }
      } catch { /* fallback para o contrato antigo */ }
    }
    if (typeof bridge.getAgents === 'function') {
      try {
        const value = await bridge.getAgents();
        state.agents = Array.isArray(value && value.agents) ? value.agents : (Array.isArray(value) ? value : []);
        state.agentCatalog = null;
        sanitizeCatalogState();
      } catch { /* catálogo opcional */ }
    }
    return agentCatalog();
  }

  async function reloadCatalog() {
    if (!bridge) return;
    const calls = [
      ['getModels', (value) => {
        state.models = Array.isArray(value && value.models) ? value.models : (Array.isArray(value) ? value : []);
      }]
    ];
    await Promise.all(calls.map(async ([method, apply]) => {
      if (typeof bridge[method] !== 'function') return;
      try { apply(await bridge[method]()); } catch { /* catálogo opcional */ }
    }));
    await reloadAgentCatalog();
    renderModelOptions();
    renderAgentPopover();
    syncControlSelections();
  }

  function renderModelOptions() {
    // A página de configurações é a única fonte de verdade: quando ela está
    // aberta, um catálogo atualizado provoca nova renderização completa.
    if (state.settingsOpen && state.settingsCategory === 'models' && refs.proSettingsContent) {
      renderSettingsContent();
      return;
    }
    syncControlSelections();
  }

  function sanitizeCatalogState() {
    const ids = selectableAgents().map((item) => item.id);
    if (!ids.includes(state.settings.selectedAgentId)) {
      state.settings.selectedAgentId = ids.includes('geral') ? 'geral' : (ids[0] || 'geral');
    }
    const modelIds = state.models.map((item) => String(item && item.id || item && item.value || ''));
    if (!modelIds.includes(state.settings.localModelId)) {
      state.settings.localModelId = modelIds.includes(state.settings.selectedModelId)
        ? state.settings.selectedModelId : (modelIds[0] || '');
    }
    if (!modelIds.includes(state.settings.selectedModelId)) {
      state.settings.selectedModelId = state.settings.localModelId;
    }
    const nimIds = new Set(providerCards(providerPanel()).map((card) => String(card && card.id || '')));
    if (nimIds.size && state.settings.nvidiaModelId && !nimIds.has(state.settings.nvidiaModelId)) {
      const activeId = providerPanel() && providerPanel().active ? String(providerPanel().active.modelId || '') : '';
      state.settings.nvidiaModelId = nimIds.has(activeId) ? activeId : '';
    }
    if (state.settingsDraft) {
      state.settingsDraft.selectedAgentId = state.settings.selectedAgentId;
      state.settingsDraft.selectedModelId = state.settings.selectedModelId;
      state.settingsDraft.localModelId = state.settings.localModelId;
      state.settingsDraft.nvidiaModelId = state.settings.nvidiaModelId;
    }
  }

  function updateStatus(status) {
    if (!status || typeof status !== 'object') return;
    state.status = { ...state.status, ...status };
    reconcileRuntimeProvider();
    const n = normalizeStatus(state.status);
    if (lastModelMode !== n.mode || lastProviderId !== state.settings.activeProviderId) {
      lastModelMode = n.mode;
      lastProviderId = state.settings.activeProviderId;
      renderModelOptions();
      syncControlSelections();
    }
    // Uma credencial salva nao significa autenticacao validada. A recusa
    // (401/403) deve aparecer no indicador, sem desligar o modo nuvem nem
    // trocar o modelo/configuracoes do usuario.
    const authRejected = n.mode === 'cloud' && (n.authStatus === 'auth_failed' || n.authHttpStatus === 401 || n.authHttpStatus === 403);
    const label = authRejected
      ? (n.providerName || 'NVIDIA NIM') + ' · autenticação recusada'
      : n.connected
        ? (n.mode === 'cloud' ? 'Nuvem ativa · ' + n.providerName : 'Servidor local conectado')
        : n.starting ? 'Iniciando servidor local…'
          : n.error ? 'Servidor indisponível' : 'Servidor local desconectado';
    if (refs.proStatusText) refs.proStatusText.textContent = label;
    if (refs.proStatusShort) refs.proStatusShort.textContent = authRejected ? 'Recusado'
      : n.connected ? (n.mode === 'local' ? 'Local' : 'Nuvem') : 'Offline';
    const dotState = authRejected ? 'offline' : n.connected ? 'online' : n.starting ? 'starting' : 'offline';
    const dotClass = 'pro-dot ' + dotState;
    if (refs.proStatusDot && authRejected) refs.proStatusDot.setAttribute('data-auth', 'failed');
    else if (refs.proStatusDot) refs.proStatusDot.removeAttribute('data-auth');
    if (refs.proStatusDot) {
      refs.proStatusDot.className = dotClass;
      refs.proStatusDot.setAttribute('aria-label', label);
      refs.proStatusDot.title = label;
    }
    if (refs.proHeaderDot) refs.proHeaderDot.className = dotClass;
    if (refs.proProfileName) refs.proProfileName.textContent = 'ORION IA · v' + n.version;
    renderMessages();
    if (state.settingsOpen && ['about', 'models'].includes(state.settingsCategory)) renderSettingsContent();
  }

  async function reloadStatus() {
    if (!bridge || typeof bridge.getStatus !== 'function') return;
    try { updateStatus(await bridge.getStatus()); } catch { /* status opcional */ }
  }

  function canStream() {
    const n = normalizeStatus(state.status);
    if (n.features.chatStream !== true || !n.connected || !['local', 'cloud'].includes(n.mode)) return false;
    return n.mode === 'local' || n.nimStreaming;
  }

  function closeMenus() {
    if (refs.proChatMenu) refs.proChatMenu.hidden = true;
    if (refs.proChatMenuBtn) refs.proChatMenuBtn.setAttribute('aria-expanded', 'false');
    closeHistoryMenu();
  }

  function trapFocus(event) {
    if (event.key !== 'Tab') return false;
    const layers = [refs.proProjectModalBackdrop, refs.proConfirmBackdrop, refs.proApprovalBackdrop, refs.proPlanBackdrop,
      refs.proSettingsPanel, refs.proAgentPopover];
    const active = layers.find((element) => element && !element.hidden);
    if (!active || typeof active.querySelectorAll !== 'function') return false;
    const focusables = [...active.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )].filter((element) => (
      typeof element.getClientRects === 'function' ? element.getClientRects().length > 0 : true
    ) || element === document.activeElement);
    if (!focusables.length) return false;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && (document.activeElement === first || !active.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !active.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
    return true;
  }

  const SETTINGS_CATEGORIES = Object.freeze([
    ['general', 'Geral', 'settings', 'Aparência e comportamento básico da interface.'],
    ['personalization', 'Personalização', 'edit', 'Como as conversas são apresentadas e como a interface interage.'],
    ['models', 'Modelos e agentes', 'branch', 'Modelo local, provedor NVIDIA NIM, credencial, catálogo e agentes.'],
    ['history', 'Conversas e histórico', 'archive', 'Exportação, importação e conservação das conversas.'],
    ['shortcuts', 'Atalhos de teclado', 'chevron', 'Atalhos implementados para navegação e envio.'],
    ['privacy', 'Privacidade e dados', 'shield', 'Armazenamento local, limites de rede e controle dos dados.'],
    ['about', 'Sobre', 'check', 'Identidade, versão e capacidades do ORION IA.']
  ]);

  const SETTINGS_SEARCH_INDEX = Object.freeze([
    { category: 'general', label: 'Tema', description: 'Escuro, claro ou conforme o sistema.', target: 'theme' },
    { category: 'general', label: 'Escala de fonte', description: 'Tamanho do texto da interface em toda a aplicação.', target: 'fontScale' },
    { category: 'general', label: 'Alto contraste', description: 'Reforça bordas e textos para leitura com maior contraste.', target: 'highContrast' },
    { category: 'general', label: 'Movimento reduzido', description: 'Desativa animações discretas da interface.', target: 'reducedMotion' },
    { category: 'general', label: 'Densidade das mensagens', description: 'Espaçamento das mensagens na conversa.', target: 'density' },
    { category: 'general', label: 'Mostrar horários', description: 'Exibe o horário das mensagens.', target: 'showTimes' },
    { category: 'personalization', label: 'Mostrar identificação das mensagens', description: 'Identifica usuário e assistente na conversa.', target: 'showRoles' },
    { category: 'personalization', label: 'Mostrar atividade de ferramentas', description: 'Exibe consultas e resultados de ferramentas locais.', target: 'showToolActivity' },
    { category: 'personalization', label: 'Sugestões na conversa vazia', description: 'Mostra sugestões quando ainda não há mensagens.', target: 'showSuggestions' },
    { category: 'personalization', label: 'Focar campo ao abrir', description: 'Coloca o cursor no campo de mensagem ao abrir o aplicativo.', target: 'autoFocusInput' },
    { category: 'personalization', label: 'Confirmar operações destrutivas', description: 'Solicita confirmação antes de excluir, importar ou restaurar.', target: 'confirmDestructive' },
    { category: 'personalization', label: 'Renomear automaticamente ao ramificar', description: 'Cria um título novo ao duplicar uma conversa.', target: 'autoRenameOnBranch' },
    { category: 'personalization', label: 'Permitir execução paralela', description: 'Habilita execução paralela de ferramentas compatíveis.', target: 'allowParallel' },
    { category: 'personalization', label: 'Layout de diferenças', description: 'Formato de exibição de diferenças entre versões.', target: 'diffLayout' },
    { category: 'models', label: 'Modelo', description: 'Modelo local ativo carregado pelo servidor.', target: 'selectedModelId' },
    { category: 'models', label: 'Agente', description: 'Agente ativo usado nas conversas.', target: 'selectedAgentId' },
    { category: 'models', label: 'Esforço', description: 'Nível de esforço aplicado às respostas.', target: 'effort' },
    { category: 'models', label: 'Serviço local', description: 'Modo, modelo em uso, contexto, ferramentas e versão.', target: 'models-runtime' },
    { category: 'models', label: 'PROVEDOR DE IA', description: 'Escolha entre servidor local ORION IA e NVIDIA NIM.', target: 'provider-choice' },
    { category: 'models', label: 'Credencial NVIDIA NIM', description: 'Salvar, testar, mostrar ou remover a chave de API com storage protegido.', target: 'provider-credential' },
    { category: 'models', label: 'Status da conexão NIM', description: 'Não configurado, conectando, conectado, credencial inválida ou erro real.', target: 'provider-status' },
    { category: 'models', label: 'Catálogo dinâmico NIM', description: 'Todos os modelos retornados pela API oficial, com capacidades declaradas.', target: 'provider-catalog' },
    { category: 'models', label: 'Modelo NIM ativo', description: 'Selecionar e ativar um modelo do catálogo NVIDIA NIM.', target: 'provider-model' },
    { category: 'history', label: 'Exportar histórico completo', description: 'Salva todas as conversas em arquivo local.', target: 'proExportHistory' },
    { category: 'history', label: 'Importar histórico', description: 'Substitui o histórico atual por um arquivo local.', target: 'proImportHistory' },
    { category: 'history', label: 'Limpar conversas arquivadas', description: 'Remove conversas arquivadas após confirmação.', target: 'proClearArchived' },
    { category: 'history', label: 'Confirmação antes de excluir', description: 'Controla a confirmação para ações destrutivas no histórico.', target: 'confirmDestructive' },
    { category: 'history', label: 'Lixeira do projeto', description: 'Gerencie temporários, caches e resíduos da inteligência artificial dentro do projeto.', target: 'proTrashSection' },
    { category: 'history', label: 'Analisar resíduos', description: 'Prévia de arquivos temporários sem mover ou apagar nada.', target: 'proTrashAnalyze' },
    { category: 'history', label: 'Abrir lixeira', description: 'Pesquisar, filtrar, restaurar e excluir arquivos quarentenados.', target: 'proTrashOpen' },
    { category: 'history', label: 'Esvaziar lixeira', description: 'Excluir definitivamente os arquivos armazenados, após confirmação.', target: 'proTrashEmpty' },
    { category: 'shortcuts', label: 'Atalhos implementados', description: 'Nova conversa, pesquisa, configurações, exportação e envio.', target: 'shortcuts-list' },
    { category: 'privacy', label: 'Armazenamento local', description: 'Caminhos das preferências, conversas e sessão do aplicativo.', target: 'privacy-storage' },
    { category: 'privacy', label: 'Backend', description: 'Servidor local usado pelo ORION IA.', target: 'privacy-backend' },
    { category: 'privacy', label: 'Rede externa', description: 'Nenhuma conexão direta no renderizador; chamadas apenas no processo principal.', target: 'privacy-network' },
    { category: 'privacy', label: 'NVIDIA NIM', description: 'Envio remoto explícito, com aviso antes da primeira ativação.', target: 'privacy-cloud' },
    { category: 'about', label: 'Versão', description: 'Versão instalada exibida pelo runtime.', target: 'about-version' },
    { category: 'about', label: 'Streaming', description: 'Disponibilidade de respostas em streaming.', target: 'about-streaming' }
  ]);

  function settingsCategoryLabel(id) {
    const category = SETTINGS_CATEGORIES.find((item) => item[0] === id);
    return category ? category[1] : String(id || '');
  }

  function settingsField(label, control, hint) {
    const match = String(control).match(/data-setting="([^"]+)"/);
    const target = match ? match[1] : '';
    return '<label class="pro-setting-row" data-settings-target="' + esc(target) + '"><span class="pro-setting-copy"><strong>' + esc(label) + '</strong>' +
      (hint ? '<small>' + esc(hint) + '</small>' : '') + '</span><span class="pro-setting-control">' + control + '</span></label>';
  }

  function selectControl(key, options, value) {
    return '<select class="pro-select" data-setting="' + esc(key) + '">' + options.map(([id, label]) =>
      '<option value="' + esc(id) + '"' + (String(value) === String(id) ? ' selected' : '') + '>' + esc(label) + '</option>').join('') + '</select>';
  }

  function toggleControl(key, checked) {
    return '<input type="checkbox" data-setting="' + esc(key) + '"' + (checked ? ' checked' : '') + '>';
  }

  function renderSettingsNav() {
    if (!refs.proSettingsNav) return;
    refs.proSettingsNav.replaceChildren();
    for (const [id, label, glyph] of SETTINGS_CATEGORIES) {
      const item = document.createElement('div');
      item.setAttribute('role', 'listitem');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pro-settings-nav-item' + (id === state.settingsCategory ? ' active' : '');
      button.dataset.settingsCategory = id;
      button.innerHTML = icon(glyph) + '<span>' + esc(label) + '</span>';
      if (id === state.settingsCategory) button.setAttribute('aria-current', 'page');
      item.appendChild(button);
      refs.proSettingsNav.appendChild(item);
    }
  }

  const PROVIDER_STATUS_LABELS = Object.freeze({
    not_configured: 'Não configurado',
    connecting: 'Conectando…',
    connected: 'Conectado',
    configured: 'Configurado, mas inativo',
    catalog_updated: 'Conectado · Catálogo atualizado',
    invalid_credential: 'Credencial inválida',
    service_unavailable: 'Serviço indisponível',
    communication_error: 'Erro de comunicação',
    authentication_failed: 'Autenticação recusada',
    consent_required: 'Aviso de privacidade necessário'
  });

  function providerPanel() {
    if (state.provider.panel && typeof state.provider.panel === 'object') return state.provider.panel;
    if (state.status.provider && typeof state.status.provider === 'object') return state.status.provider;
    return null;
  }

  function providerStatusLabel(status) {
    return PROVIDER_STATUS_LABELS[status] || 'Erro de comunicação';
  }

  function providerSetMessage(text, kind = 'info') {
    state.provider.message = String(text || '').slice(0, 400);
    state.provider.messageKind = ['info', 'ok', 'error', 'warn'].includes(kind) ? kind : 'info';
    const node = refs.proSettingsContent && refs.proSettingsContent.querySelector('#proProviderMessage');
    if (node) {
      node.textContent = state.provider.message || 'Nenhuma operação de provedor foi executada nesta sessão.';
      node.dataset.providerMessageKind = state.provider.messageKind;
    }
  }

  function providerCredentialText(panel) {
    if (!panel) return 'Estado do provedor indisponível neste runtime.';
    const connection = panel.connection || {};
    if (!connection.hasKey) return 'Credencial ausente. Nenhuma chave está armazenada.';
    const storage = connection.persisted
      ? 'armazenada com proteção do sistema (' + esc(panel.storage || 'safeStorage') + ')'
      : 'válida apenas nesta sessão';
    const masked = panel.provider && panel.provider.maskedKey ? ' · ' + esc(panel.provider.maskedKey) : '';
    return 'Credencial configurada, ' + storage + masked + '.';
  }

  function providerCardLabel(card) {
    if (!card || typeof card !== 'object') return '';
    const id = String(card.id || '');
    return card.name && card.name !== id ? String(card.name) + ' · ' + id : id;
  }

  function providerCardDetailRow(label, value) {
    return '<div><span>' + esc(label) + '</span><strong>' + esc(value) + '</strong></div>';
  }

  function providerCardDetailsHtml(card) {
    if (!card) return '<p class="pro-note">Selecione um modelo para ver apenas as informações declaradas oficialmente pela API.</p>';
    const rows = [];
    rows.push(providerCardDetailRow('ID', card.id));
    if (card.name) rows.push(providerCardDetailRow('Nome', card.name));
    if (card.status) {
      rows.push(providerCardDetailRow('Situação', card.status === 'available' ? 'Disponível'
        : card.status === 'undeclared' ? 'Capacidades não declaradas'
          : card.status === 'incompatible' ? 'Incompatível com chat'
            : 'Indisponível ou descontinuado'));
    }
    if (card.reason) rows.push(providerCardDetailRow('Critério', card.reason));
    if (card.modelType) rows.push(providerCardDetailRow('Tipo declarado', card.modelType));
    if (card.contextWindow) rows.push(providerCardDetailRow('Contexto', Number(card.contextWindow).toLocaleString('pt-BR') + ' tokens'));
    if (card.supportsStreaming !== null && card.supportsStreaming !== undefined) {
      rows.push(providerCardDetailRow('Streaming', card.supportsStreaming ? 'Declarado' : 'Não declarado'));
    }
    if (card.supportsTools !== null && card.supportsTools !== undefined) {
      rows.push(providerCardDetailRow('Ferramentas', card.supportsTools ? 'Declaradas' : 'Não declaradas'));
    }
    if (card.supportsStructuredOutput === true) rows.push(providerCardDetailRow('Saída estruturada', 'Declarada'));
    if (card.supportsThinking === true) rows.push(providerCardDetailRow('Raciocínio', 'Declarado'));
    if (Array.isArray(card.inputModalities) && card.inputModalities.length) {
      rows.push(providerCardDetailRow('Modalidades de entrada', card.inputModalities.join(', ')));
    }
    if (Array.isArray(card.capabilities) && card.capabilities.length) {
      rows.push(providerCardDetailRow('Capacidades', card.capabilities.join(', ')));
    }
    if (card.ownedBy) rows.push(providerCardDetailRow('Proprietário', card.ownedBy));
    if (card.object) rows.push(providerCardDetailRow('Objeto', card.object));
    // A API NIM nem sempre fornece uma data confiável. Timestamps absurdamente
    // antigos (ex.: 25/04/1993) são descartados em vez de exibidos como fatos.
    const created = Number(card.created);
    const createdMs = Number.isFinite(created) && created > 0 ? created * 1000 : 0;
    if (createdMs >= Date.UTC(2000, 0, 1) && createdMs <= Date.now() + 86400000) {
      rows.push(providerCardDetailRow('Publicado', new Date(createdMs).toLocaleDateString('pt-BR')));
    }
    for (const attribute of Array.isArray(card.attributes) ? card.attributes.slice(0, 8) : []) {
      if (attribute && typeof attribute.key === 'string') {
        rows.push(providerCardDetailRow(attribute.key, String(attribute.value || '')));
      }
    }
    if (!rows.length) rows.push(providerCardDetailRow('Detalhes', 'A API não declarou capacidades para este modelo.'));
    return '<div class="pro-info-grid" data-settings-target="provider-model-details">' + rows.join('') + '</div>';
  }

  function providerCards(panel) {
    const provider = panel && panel.provider ? panel.provider : {};
    const cards = Array.isArray(provider.modelCards) ? provider.modelCards.slice() : [];
    for (const missing of Array.isArray(provider.unavailableModels) ? provider.unavailableModels : []) {
      if (missing && typeof missing.id === 'string' && !cards.some(card => card.id === missing.id)) {
        cards.push({ id: missing.id, status: 'unavailable', reason: missing.reason });
      }
    }
    return cards;
  }

  function nvidiaModelSelectable(card, activeId = '') {
    if (!card || typeof card.id !== 'string' || !card.id) return false;
    if (card.id === activeId) return true;
    return card.status === 'available' || card.status === 'undeclared';
  }

  function renderProviderCatalog() {
    if (!refs.proSettingsContent) return;
    const select = refs.proSettingsContent.querySelector('#proProviderModel');
    const details = refs.proSettingsContent.querySelector('#proProviderModelDetails');
    if (!select || !details) return;
    const panel = providerPanel();
    const cards = providerCards(panel);
    const activeId = panel && panel.active ? String(panel.active.modelId || '') : '';
    const selectedId = state.provider.draftModelId || activeId;
    const query = state.provider.catalogQuery.trim().toLocaleLowerCase('pt-BR');
    const filtered = cards.filter((card) => !query ||
      [card.id, card.name || '', card.modelType || ''].join(' ').toLocaleLowerCase('pt-BR').includes(query));
    const order = [
      ['available', 'Disponíveis'],
      ['undeclared', 'Capacidades não declaradas pela API'],
      ['incompatible', 'Incompatíveis com chat'],
      ['unavailable', 'Indisponíveis ou descontinuados']
    ];
    let html = '<option value="">Selecione um modelo do catálogo</option>';
    for (const [status, label] of order) {
      const group = filtered.filter((card) => card.status === status);
      if (!group.length) continue;
      html += '<optgroup label="' + esc(label) + '">' + group.map((card) => {
        const disabled = card.status === 'unavailable' && card.id !== activeId ? ' disabled' : '';
        return '<option value="' + esc(card.id) + '"' + (card.id === selectedId ? ' selected' : '') + disabled + '>' +
          esc(providerCardLabel(card)) + '</option>';
      }).join('') + '</optgroup>';
    }
    const current = cards.find((card) => card.id === selectedId) || null;
    select.innerHTML = html;
    select.value = cards.some((card) => card.id === selectedId) ? selectedId : '';
    details.innerHTML = providerCardDetailsHtml(current);
  }

  function providerConnectionSnapshot() {
    const panel = providerPanel();
    return {
      panel,
      connection: panel && panel.connection ? panel.connection : { status: 'not_configured', hasKey: false },
      active: panel && panel.active ? panel.active : null
    };
  }

  function activeRuntimeStatus() {
    const { connection, active } = providerConnectionSnapshot();
    return active ? 'Conectado' : providerStatusLabel(connection.status);
  }

  // Seção 01 — o destaque do provedor vem SEMPRE do runtime real do main.
  function renderProviderSection() {
    const { panel, connection, active } = providerConnectionSnapshot();
    const remote = currentProviderId() === 'nvidia';
    const status = state.provider.messageKind === 'error'
      ? 'Erro de comunicação'
      : active ? 'Conectado' : providerStatusLabel(connection.status);
    const statusKind = active || connection.status === 'connected' || connection.status === 'configured'
      ? 'ok' : connection.status === 'not_configured' ? 'idle' : 'warn';
    return '<h3 class="pro-section-title">01. PROVEDOR DE IA</h3>' +
      '<p class="pro-settings-lead">Escolha onde as respostas são geradas. O destaque reflete o runtime confirmado pelo processo principal.</p>' +
      '<div class="pro-provider-status" data-settings-target="provider-choice">' +
      settingsField('Provedor de IA', '<select id="proProviderChoice" class="pro-select" data-provider-setting="providerChoice">' +
        '<option value="local"' + (remote ? '' : ' selected') + '>Servidor local ORION IA</option>' +
        '<option value="nvidia"' + (remote ? ' selected' : '') + '>NVIDIA NIM</option></select>',
      'Alternar entre inferência local e remota.') +
      '<div class="pro-provider-badge ' + statusKind + '" data-settings-target="provider-status">' +
      '<span></span><strong>' + esc(status) + '</strong><small>' +
      esc(active ? 'NIM ativo · ' + (active.modelId || 'modelo não informado') : providerCredentialText(panel)) +
      '</small></div></div>';
  }

  // Seção 02 — credencial protegida por safeStorage; o renderer só vê metadados.
  function renderProviderCredentialSection() {
    const { panel } = providerConnectionSnapshot();
    return '<h3 class="pro-section-title">02. CREDENCIAL NVIDIA NIM</h3>' +
      '<div class="pro-provider-block" data-settings-target="provider-credential">' +
      '<p class="pro-note">' + providerCredentialText(panel) + '</p>' +
      '<div class="pro-provider-actions">' +
      '<input id="proProviderKey" class="pro-input" type="password" data-provider-key placeholder="Cole aqui a chave da NVIDIA NIM" autocomplete="off" spellcheck="false" maxlength="4096" aria-label="Chave de API NVIDIA NIM">' +
      '<button type="button" class="pro-btn" data-provider-action="toggle-key">Mostrar</button>' +
      '<button type="button" class="pro-btn primary" data-provider-action="save-key">Salvar</button>' +
      '<button type="button" class="pro-btn" data-provider-action="test">Testar conexão</button>' +
      '<button type="button" class="pro-btn danger" data-provider-action="remove">Remover</button>' +
      '</div></div>';
  }

  // Seção 03 — catálogo real do CloudProviderService, com classificações explícitas.
  function renderProviderCatalogSection() {
    return '<h3 class="pro-section-title">03. CATÁLOGO DE MODELOS NVIDIA</h3>' +
      '<div class="pro-provider-block" data-settings-target="provider-catalog">' +
      '<div class="pro-provider-actions">' +
      '<input id="proProviderCatalogSearch" class="pro-input" type="search" placeholder="Pesquisar modelo" aria-label="Pesquisar modelo no catálogo NVIDIA NIM">' +
      '<button type="button" class="pro-btn" data-provider-action="refresh">Atualizar catálogo</button>' +
      '</div>' +
      '<label class="pro-setting-row" data-settings-target="provider-model"><span class="pro-setting-copy">' +
      '<strong>Modelo NIM</strong><small>Todos os modelos retornados pela API oficial.</small></span>' +
      '<span class="pro-setting-control"><select id="proProviderModel" class="pro-select" data-provider-setting="modelId" aria-label="Modelo NVIDIA NIM"></select></span></label>' +
      '<div id="proProviderModelDetails"></div>' +
      '<div class="pro-provider-actions">' +
      '<button type="button" class="pro-btn" data-provider-action="test-model">Testar modelo</button>' +
      '<button type="button" class="pro-btn primary" data-provider-action="activate">Ativar modelo selecionado</button>' +
      '<button type="button" class="pro-btn" data-provider-action="use-local">Voltar ao servidor local</button>' +
      '</div>' +
      '<p class="pro-warning"><strong>Aviso de privacidade:</strong> ao ativar o NIM, mensagens, contexto e anexos desta conversa podem sair do computador e ser enviados à API NVIDIA. Conversas anteriores não são transferidas automaticamente. Envie somente o contexto necessário.</p>' +
      '<p class="pro-note" id="proProviderMessage" data-provider-message-kind="' + esc(state.provider.messageKind || 'info') + '">' +
      esc(state.provider.message || 'Nenhuma operação de provedor foi executada nesta sessão.') + '</p>' +
      '</div>';
  }

  function applyProviderState(next) {
    if (!next || typeof next !== 'object') return;
    state.provider.panel = next;
    state.status.provider = next;
    state.provider.draftModelId = next.active && typeof next.active.modelId === 'string' ? next.active.modelId : '';
    reconcileRuntimeProvider();
    sanitizeCatalogState();
    if (state.settingsOpen && state.settingsCategory === 'models') renderSettingsContent();
    renderModelOptions();
    syncControlSelections();
    reloadStatus();
  }

  async function loadProviderState() {
    if (!bridge || typeof bridge.providerState !== 'function') return;
    try { applyProviderState(await bridge.providerState()); } catch { /* painel permanece com o ultimo estado conhecido */ }
  }

  function providerKeyField() {
    return refs.proSettingsContent && refs.proSettingsContent.querySelector('[data-provider-key]') || null;
  }

  function clearProviderKeyField() {
    const field = providerKeyField();
    if (!field) return;
    field.value = '';
    field.type = 'password';
    state.provider.keyVisible = false;
    const toggle = refs.proSettingsContent && refs.proSettingsContent.querySelector('[data-provider-action="toggle-key"]');
    if (toggle) toggle.textContent = 'Mostrar';
  }

  async function providerAction(action, button) {
    if (!bridge || state.provider.busy) return;
    const panel = providerPanel();
    if (action === 'toggle-key') {
      const field = providerKeyField();
      if (!field) return;
      state.provider.keyVisible = !state.provider.keyVisible;
      field.type = state.provider.keyVisible ? 'text' : 'password';
      if (button) button.textContent = state.provider.keyVisible ? 'Ocultar' : 'Mostrar';
      field.focus();
      return;
    }
    if (action === 'refresh-local') {
      await reloadCatalog();
      providerSetMessage('Catálogo local atualizado: ' + state.models.length + ' GGUF disponíveis.', 'ok');
      return;
    }
    if (action === 'test-model') {
      if (typeof bridge.providerTest !== 'function') return;
      const select = refs.proSettingsContent && refs.proSettingsContent.querySelector('#proProviderModel');
      const modelId = String(select && select.value || '').trim();
      if (!modelId) { providerSetMessage('Selecione um modelo do catálogo antes de testar.', 'warn'); return; }
      state.provider.busy = true;
      providerSetMessage('Testando ' + modelId + ' com uma requisição mínima, sem histórico nem anexos…', 'info');
      try {
        const result = await bridge.providerTest({ providerId: 'nvidia', modelId });
        const status = result && typeof result.status === 'string' ? result.status : 'communication_error';
        const ok = status === 'model_tested';
        providerSetMessage(
          (ok ? 'Modelo testado com sucesso' : 'Teste do modelo falhou') + ' · ' + modelId +
          ' · HTTP ' + String(result && result.httpStatus || '—') +
          (result && result.stream === true ? ' · streaming confirmado' : '') +
          (result && result.message ? ' — ' + String(result.message) : ''),
          ok ? 'ok' : 'error'
        );
      } catch (error) { providerSetMessage('Teste do modelo falhou — ' + friendlyError(error), 'error'); }
      finally { state.provider.busy = false; }
      return;
    }
    if (action === 'activate') {
      const select = refs.proSettingsContent && refs.proSettingsContent.querySelector('#proProviderModel');
      const modelId = String(select && select.value || '').trim();
      if (!modelId) { providerSetMessage('Selecione um modelo do catálogo antes de ativar o NIM.', 'warn'); return; }
      providerSetMessage('Ativando NVIDIA NIM…', 'info');
      const ok = currentProviderId() === 'nvidia'
        ? await chooseNvidiaModel(modelId)
        : await chooseProvider('nvidia', modelId);
      if (ok) state.settingsDraft.nvidiaModelId = modelId;
      providerSetMessage(ok ? 'NVIDIA NIM ativo com ' + modelId + '.' : 'Não foi possível ativar o NVIDIA NIM.', ok ? 'ok' : 'error');
      return;
    }
    if (action === 'use-local') {
      providerSetMessage('Restaurando o servidor local…', 'info');
      const ok = await chooseProvider('local');
      providerSetMessage(ok ? 'Servidor local selecionado. Nenhum dado é enviado para fora do computador.' : 'Não foi possível restaurar o servidor local.', ok ? 'ok' : 'error');
      return;
    }
    if (action === 'remove') {
      if (typeof bridge.providerRemove !== 'function') return;
      const ok = await openConfirm({
        title: 'Remover credencial NIM',
        message: 'A credencial armazenada será removida deste dispositivo e o roteamento voltará ao servidor local. Esta ação não pode ser desfeita.',
        confirmLabel: 'Remover',
        danger: true
      });
      if (!ok) return;
      state.provider.busy = true;
      providerSetMessage('Removendo credencial…', 'info');
      try {
        applyProviderState(await bridge.providerRemove('nvidia'));
        clearProviderKeyField();
        providerSetMessage('Credencial removida. Nenhum serviço remoto está ativo.', 'ok');
      } catch (error) { providerSetMessage(friendlyError(error), 'error'); }
      finally { state.provider.busy = false; }
      return;
    }
    if (action === 'save-key') {
      if (typeof bridge.providerSaveKey !== 'function') return;
      const field = providerKeyField();
      const apiKey = String(field && field.value || '').trim();
      if (!apiKey) { providerSetMessage('Informe a chave de API antes de salvar.', 'warn'); return; }
      state.provider.busy = true;
      providerSetMessage('Salvando e validando a credencial na NVIDIA…', 'info');
      try {
        applyProviderState(await bridge.providerSaveKey({ providerId: 'nvidia', apiKey }));
        clearProviderKeyField();
        providerSetMessage('Credencial salva com Proteção de Dados do Windows e catálogo atualizado.', 'ok');
        showToast('Credencial NVIDIA NIM salva.');
      } catch (error) {
        clearProviderKeyField();
        providerSetMessage('Falha ao salvar: ' + friendlyError(error), 'error');
      } finally { state.provider.busy = false; }
      return;
    }
    if (action === 'test') {
      if (typeof bridge.providerTest !== 'function') return;
      const field = providerKeyField();
      const apiKey = String(field && field.value || '').trim();
      state.provider.busy = true;
      providerSetMessage(providerStatusLabel('connecting'), 'info');
      try {
        const result = await bridge.providerTest(apiKey ? { providerId: 'nvidia', apiKey } : { providerId: 'nvidia' });
        const status = result && typeof result.status === 'string' ? result.status : 'communication_error';
        const kind = status === 'catalog_updated' ? 'ok'
          : ['not_configured', 'invalid_credential', 'service_unavailable', 'communication_error'].includes(status)
            ? 'error' : 'info';
        providerSetMessage(providerStatusLabel(status) + ' — ' + String(result && result.message || ''), kind);
        if (apiKey) clearProviderKeyField();
        if (status === 'catalog_updated') await loadProviderState();
      } catch (error) { providerSetMessage('Erro de comunicação — ' + friendlyError(error), 'error'); }
      finally { state.provider.busy = false; }
      return;
    }
    if (action === 'refresh') {
      if (typeof bridge.providerRefresh !== 'function') return;
      state.provider.busy = true;
      providerSetMessage('Consultando o catálogo oficial NVIDIA…', 'info');
      try {
        applyProviderState(await bridge.providerRefresh('nvidia'));
        providerSetMessage('Catálogo atualizado a partir da API oficial.', 'ok');
      } catch (error) { providerSetMessage(friendlyError(error), 'error'); }
      finally { state.provider.busy = false; }
    }
  }

  function renderSettingsContent() {
    if (!refs.proSettingsContent) return;
    const s = state.settingsDraft;
    const n = normalizeStatus(state.status);
    const category = SETTINGS_CATEGORIES.find((item) => item[0] === state.settingsCategory) || SETTINGS_CATEGORIES[0];
    if (state.trash.view === 'manager') {
      refs.proSettingsContent.innerHTML = renderTrashManager();
      renderTrashList();
      renderTrashDetails();
      return;
    }
    let html = '<header class="pro-settings-page-head">' +
      '<span class="pro-kicker">Configurações · ' + esc(category[1]) + '</span>' +
      '<h2 id="proSettingsCategoryTitle">' + esc(category[1]) + '</h2>' +
      '<p>' + esc(category[3] || '') + '</p>' +
      '</header><div class="pro-settings-page">';
    if (state.settingsCategory === 'general') {
      html += '<h3>Aparência</h3><p class="pro-settings-lead">Preferências visuais aplicadas imediatamente e salvas neste dispositivo.</p>' +
        settingsField('Tema', selectControl('theme', [['dark', 'Escuro'], ['light', 'Claro'], ['system', 'Sistema']], s.theme), 'Escuro, claro ou conforme o sistema.') +
        settingsField('Escala de fonte', selectControl('fontScale', FONT_SCALES.map((v) => [String(v), ({ 1: 'Padrão', 1.125: 'Ampla', 1.25: 'Maior', 1.375: 'Máxima' })[v]]), s.fontScale)) +
        settingsField('Alto contraste', toggleControl('highContrast', s.highContrast)) +
        settingsField('Movimento reduzido', toggleControl('reducedMotion', s.reducedMotion), 'Desativa animações discretas da interface.') +
        '<h3>Interface</h3>' +
        settingsField('Densidade das mensagens', selectControl('density', [['comfortable', 'Confortável'], ['compact', 'Compacta']], s.density)) +
        settingsField('Mostrar horários', toggleControl('showTimes', s.showTimes));
    } else if (state.settingsCategory === 'personalization') {
      html += '<h3>Apresentação das conversas</h3>' +
        settingsField('Mostrar identificação das mensagens', toggleControl('showRoles', s.showRoles)) +
        settingsField('Mostrar atividade de ferramentas', toggleControl('showToolActivity', s.showToolActivity)) +
        settingsField('Sugestões na conversa vazia', toggleControl('showSuggestions', s.showSuggestions)) +
        '<h3>Interação</h3>' +
        settingsField('Focar campo ao abrir', toggleControl('autoFocusInput', s.autoFocusInput)) +
        settingsField('Confirmar operações destrutivas', toggleControl('confirmDestructive', s.confirmDestructive)) +
        settingsField('Renomear automaticamente ao ramificar', toggleControl('autoRenameOnBranch', s.autoRenameOnBranch)) +
        settingsField('Permitir execução paralela', toggleControl('allowParallel', s.allowParallel)) +
        settingsField('Layout de diferenças', selectControl('diffLayout', [['unified', 'Unificado'], ['side-by-side', 'Lado a lado']], s.diffLayout));
    } else if (state.settingsCategory === 'models') {
      const localModels = Array.isArray(state.models) ? state.models : [];
      html += renderProviderSection() +
        renderProviderCredentialSection() +
        renderProviderCatalogSection() +
        '<h3 class="pro-section-title">04. AGENTE ORION E ESFORÇO</h3>' +
        '<p class="pro-settings-lead">Agentes ORION habilitados no AgentRegistry. O provedor remoto não cria agentes fictícios.</p>' +
        settingsField('Agente ORION', selectControl('selectedAgentId', selectableAgents().map((item) => [String(item.id || ''), String(item.name || item.id || '')]), s.selectedAgentId)) +
        settingsField('Esforço', selectControl('effort', Object.entries(EFFORTS), s.effort)) +
        '<p class="pro-note">Perfis: Leve, Equilibrado, Forte e Máximo. O backend valida o perfil e o agente antes da inferência.</p>' +
        '<h3 class="pro-section-title">05. MODELO LOCAL</h3>' +
        '<p class="pro-settings-lead">Somente arquivos GGUF realmente disponíveis no servidor local. Nenhum ID NIM é misturado aqui.</p>' +
        settingsField('Modelo local', selectControl('selectedModelId', localModels.map((item) => [String(item.id || item.value || ''), String(item.label || item.name || item.id || '')]), s.localModelId || s.selectedModelId)) +
        '<div class="pro-provider-actions"><button type="button" class="pro-btn" data-provider-action="refresh-local">Atualizar catálogo local</button></div>' +
        '<div class="pro-info-grid" data-settings-target="local-models">' +
        (localModels.length
          ? localModels.slice(0, 12).map((item) => '<div><span>' + esc(String(item.label || item.name || item.id || 'modelo')) + '</span><strong>' + esc(String(item.id || item.value || '')) + '</strong></div>').join('')
          : '<div><span>Modelos instalados</span><strong>Nenhum GGUF disponível</strong></div>') +
        '</div>' +
        '<h3 class="pro-section-title">06. EXECUÇÃO ATIVA</h3>' +
        '<p class="pro-settings-lead">Resumo lido do estado real do processo principal e dos serviços — nunca de valores estáticos.</p>' +
        '<div class="pro-info-grid" data-settings-target="models-runtime">' +
        '<div><span>Provedor ativo</span><strong>' + esc(n.mode === 'local' ? 'Local' : n.providerName) + '</strong></div>' +
        '<div><span>Modelo ativo</span><strong>' + esc(n.modelId || n.model || currentModelLabel()) + '</strong></div>' +
        '<div><span>Agente ativo</span><strong>' + esc(selectableAgents().find((item) => item.id === state.settings.selectedAgentId)?.name || state.settings.selectedAgentId) + '</strong></div>' +
        '<div><span>Esforço ativo</span><strong>' + esc(EFFORTS[state.settings.effort] || state.settings.effort) + '</strong></div>' +
        '<div><span>Estado do serviço</span><strong>' + esc(n.mode === 'local' ? 'Local' : (activeRuntimeStatus())) + '</strong></div>' +
        '<div><span>Contexto disponível</span><strong>' + esc(Number(n.context || 0).toLocaleString('pt-BR')) + ' tokens</strong></div>' +
        '<div><span>Capacidades confirmadas</span><strong>' + esc(n.mcpConnected ? 'Ferramentas: ' + n.tools : 'Ferramentas: 0') + '</strong></div>' +
        '<div><span>Camadas GPU</span><strong>' + esc(n.gpuLayers === null ? '—' : n.gpuLayers) + '</strong></div>' +
        '<div><span>Versão</span><strong>' + esc(n.version) + '</strong></div>' +
        '</div><p class="pro-note">Os perfis de esforço são aplicados ao servidor local e ao NVIDIA NIM conforme as capacidades declaradas pelo modelo.</p>';
    } else if (state.settingsCategory === 'history') {
      html += '<h3>Histórico</h3><p class="pro-settings-lead">Conversas são mantidas localmente, com limite de 100 itens e 2 MiB.</p>' +
        '<div class="pro-action-list">' +
        '<button type="button" class="pro-btn" id="proExportHistory">Exportar histórico completo</button>' +
        '<button type="button" class="pro-btn" id="proImportHistory">Importar histórico</button>' +
        '<button type="button" class="pro-btn danger" id="proClearArchived">Limpar conversas arquivadas</button>' +
        '</div><h3>Persistência</h3>' +
        settingsField('Confirmação antes de excluir', toggleControl('confirmDestructive', s.confirmDestructive)) +
        '<p class="pro-note">Exportação e importação usam o seletor de arquivos do sistema. Nenhum dado é enviado para fora do dispositivo.</p>' +
        '<h3>Lixeira do projeto</h3>' +
        '<p class="pro-settings-lead" id="proTrashSection" data-settings-target="proTrashSection">Gerencie arquivos temporários, caches e resíduos utilizados pela inteligência artificial. Os arquivos são armazenados dentro do projeto e podem ser restaurados.</p>' +
        '<div class="pro-info-grid" id="proTrashStats" data-settings-target="proTrashStats">' +
        '<div><span>Total de itens</span><strong id="proTrashTotal">—</strong></div>' +
        '<div><span>Espaço ocupado</span><strong id="proTrashBytes">—</strong></div>' +
        '<div><span>Última limpeza</span><strong id="proTrashLastCleanup">—</strong></div>' +
        '<div><span>Categorias</span><strong id="proTrashCategories">—</strong></div>' +
        '</div><div class="pro-action-list">' +
        '<button type="button" class="pro-btn" id="proTrashAnalyze">Analisar resíduos</button>' +
        '<button type="button" class="pro-btn" id="proTrashClean">' + icon('trash') + ' Limpar lixo</button>' +
        '<button type="button" class="pro-btn" id="proTrashOpen">' + icon('trash') + ' Abrir lixeira</button>' +
        '<button type="button" class="pro-btn danger" id="proTrashEmpty">' + icon('trashDelete') + ' Esvaziar lixeira</button>' +
        '</div><div id="proTrashPreview" data-settings-target="proTrashPreview"></div>' +
        '<p class="pro-note">A análise não move nem apaga arquivos. Somente resíduos selecionados são transferidos para a quarentena. Código-fonte, configurações, histórico, credenciais, modelos, dependências e dados pessoais são protegidos.</p>';
    } else if (state.settingsCategory === 'shortcuts') {
      html += '<h3>Atalhos implementados</h3><div class="pro-shortcuts" data-settings-target="shortcuts-list">' + SHORTCUTS.map(([keys, label]) =>
        '<div><kbd>' + esc(keys) + '</kbd><span>' + esc(label) + '</span></div>').join('') + '</div>';
    } else if (state.settingsCategory === 'privacy') {
      html += '<h3>Armazenamento local</h3>' +
        '<p class="pro-settings-lead">Preferências em <code>07-CONFIGURACOES/preferencias.json</code>; conversas em <code>09-HISTORICO/conversas.json</code>; sessão do aplicativo em <code>09-HISTORICO/electron-user-data</code>.</p>' +
        '<div class="pro-info-grid" data-settings-target="privacy-storage">' +
        '<div data-settings-target="privacy-backend"><span>Backend</span><strong>Servidor local 127.0.0.1:8081</strong></div>' +
        '<div data-settings-target="privacy-network"><span>Rede externa</span><strong>Somente o processo principal, se NIM estiver ativo</strong></div>' +
        '<div data-settings-target="privacy-cloud"><span>NVIDIA NIM</span><strong>Envio explícito e sob controle do usuário</strong></div>' +
        '</div><h3>Dados</h3><div class="pro-action-list">' +
        '<button type="button" class="pro-btn" id="proExportHistoryPrivacy">Exportar histórico</button>' +
        '<button type="button" class="pro-btn" id="proImportHistoryPrivacy">Importar histórico</button>' +
        '<button type="button" class="pro-btn danger" id="proClearArchivedPrivacy">Limpar arquivadas</button>' +
        '</div>';
    } else if (state.settingsCategory === 'about') {
      html += '<div class="pro-about"><span class="pro-about-mark"><img src="assets/orion.svg" alt="" aria-hidden="true"></span><h3>ORION IA</h3>' +
        '<p class="pro-settings-lead">Assistente desktop de inteligência local.</p></div>' +
        '<div class="pro-info-grid">' +
        '<div data-settings-target="about-version"><span>Versão</span><strong>' + esc(n.version) + '</strong></div>' +
        '<div><span>Provedor</span><strong>' + esc(n.mode === 'local' ? 'Local' : n.providerName) + '</strong></div>' +
        '<div><span>Modelo</span><strong>' + esc(n.modelId || n.model || '—') + '</strong></div>' +
        '<div><span>Contexto</span><strong>' + esc(Number(n.context || 0).toLocaleString('pt-BR')) + '</strong></div>' +
        '<div><span>Ferramentas</span><strong>' + esc(n.mcpConnected ? n.tools : 0) + '</strong></div>' +
        '<div data-settings-target="about-streaming"><span>Streaming</span><strong>' + (n.features.chatStream ? 'Disponível' : 'Indisponível') + '</strong></div>' +
        '</div><p class="pro-note">Identidade e interface próprias do ORION IA. Nenhum ativo de marca externa é utilizado.</p>';
    }
    html += '</div>';
    refs.proSettingsContent.innerHTML = html;
    if (state.settingsCategory === 'history') {
      applyTrashStats();
      renderTrashPreview();
    }
    if (state.settingsCategory === 'models') {
      const search = refs.proSettingsContent.querySelector('#proProviderCatalogSearch');
      if (search) search.value = state.provider.catalogQuery;
      renderProviderCatalog();
    }
  }

  function focusSettingTarget(target) {
    if (!target || !refs.proSettingsContent) return;
    const safe = String(target).replace(/"/g, '\\"');
    const node = refs.proSettingsContent.querySelector('[data-settings-target="' + safe + '"]') ||
      refs.proSettingsContent.querySelector('[id="' + safe + '"]');
    if (!node) return;
    if (typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'center', inline: 'nearest' });
    else if (typeof node.offsetTop === 'number') refs.proSettingsContent.scrollTop = node.offsetTop;
    node.classList.add('pro-setting-highlight');
    clearTimeout(settingsHighlightTimer);
    settingsHighlightTimer = setTimeout(() => node.classList.remove('pro-setting-highlight'), 2400);
    const focusable = node.matches && node.matches('input:not([disabled]), select:not([disabled]), button:not([disabled]), textarea:not([disabled])')
      ? node
      : (node.querySelector ? node.querySelector('input:not([disabled]), select:not([disabled]), button:not([disabled]), textarea:not([disabled])') : null);
    if (focusable && typeof focusable.focus === 'function') focusable.focus();
    else if (typeof node.focus === 'function') {
      if ('tabIndex' in node) node.tabIndex = -1;
      node.focus();
    }
  }

  function selectSettingsCategory(category, target) {
    state.settingsCategory = category;
    state.trash.view = 'section';
    renderSettingsNav();
    renderSettingsContent();
    if (category === 'history') loadTrashStats();
    if (refs.proSettingsContent) refs.proSettingsContent.scrollTop = 0;
    if (target) focusSettingTarget(target);
  }

  function renderSettingsSearch() {
    if (!refs.proSettingsSearch || !refs.proSettingsNav || !refs.proSettingsResults) return;
    const query = String(refs.proSettingsSearch.value || '').trim().toLocaleLowerCase('pt-BR');
    refs.proSettingsResults.replaceChildren();
    if (!query) {
      refs.proSettingsNav.hidden = false;
      refs.proSettingsResults.hidden = true;
      return;
    }
    const matches = SETTINGS_SEARCH_INDEX.filter((item) => {
      const haystack = [settingsCategoryLabel(item.category), item.label, item.description]
        .join(' ').toLocaleLowerCase('pt-BR');
      return haystack.includes(query);
    }).slice(0, 40);
    refs.proSettingsNav.hidden = true;
    refs.proSettingsResults.hidden = false;
    const info = document.createElement('p');
    info.className = 'pro-settings-results-info';
    info.textContent = matches.length
      ? matches.length + ' resultado' + (matches.length === 1 ? '' : 's') + ' para “' + refs.proSettingsSearch.value.trim() + '”'
      : 'Nenhuma configuração encontrada.';
    refs.proSettingsResults.appendChild(info);
    for (const item of matches) {
      const row = document.createElement('div');
      row.setAttribute('role', 'listitem');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pro-settings-result';
      button.dataset.settingsResultCategory = item.category;
      button.dataset.settingsResultTarget = item.target;
      button.setAttribute('aria-label', settingsCategoryLabel(item.category) + ': ' + item.label + '. ' + item.description);
      button.innerHTML = '<span class="pro-settings-result-cat">' + esc(settingsCategoryLabel(item.category)) + '</span>' +
        '<strong>' + esc(item.label) + '</strong><small>' + esc(item.description) + '</small>';
      row.appendChild(button);
      refs.proSettingsResults.appendChild(row);
    }
  }

  function clearSettingsSearch() {
    if (!refs.proSettingsSearch) return;
    refs.proSettingsSearch.value = '';
    renderSettingsSearch();
  }

  function toggleSettingsNav() {
    if (!refs.proSettingsPanel || !refs.proSettingsNavCollapse) return;
    const collapsed = refs.proSettingsPanel.classList.toggle('nav-collapsed');
    refs.proSettingsNavCollapse.setAttribute('aria-expanded', String(!collapsed));
    refs.proSettingsNavCollapse.setAttribute('aria-label', collapsed ? 'Expandir navegação' : 'Recolher navegação');
    refs.proSettingsNavCollapse.title = collapsed ? 'Expandir navegação' : 'Recolher navegação';
  }

  async function openStudio() {
    if (!bridge || typeof bridge.mediaStudioOpen !== 'function') {
      showToast('O Estúdio de produção não está disponível nesta versão.', 5000);
      return;
    }
    try {
      const result = await bridge.mediaStudioOpen();
      if (result && result.ok === false) {
        throw new Error((result.error && result.error.message) || 'Falha ao abrir o estúdio.');
      }
    } catch (error) {
      showToast('Não foi possível abrir o Estúdio: ' + friendlyError(error), 5000);
    }
  }

  function openSettings(category) {
    if (!refs.proSettingsPanel) return;
    if (refs.proPlanBackdrop && !refs.proPlanBackdrop.hidden) closePlanModal();
    closeAgentPopover(false);
    if (refs.proSettingsPanel.hidden && document.activeElement && document.activeElement !== document.body) {
      settingsReturnFocus = document.activeElement;
    }
    state.settingsSnapshot = normalizeSettings(state.settings);
    state.settingsDraft = { ...state.settingsSnapshot };
    state.settingsDirty = false;
    state.settingsOpen = true;
    state.trash.view = 'section';
    if (refs.proApp) refs.proApp.hidden = true;
    refs.proSettingsPanel.hidden = false;
    clearSettingsSearch();
    // A central continua sendo a única fonte administrativa; a chavinha do
    // compositor agora abre somente agente ORION e esforço.
    const wanted = SETTINGS_CATEGORIES.some((item) => item[0] === category) ? category : 'general';
    selectSettingsCategory(wanted);
    loadProviderState();
    updateInert();
    if (refs.proSettingsClose) refs.proSettingsClose.focus();
  }

  function closeSettings(force) {
    if (!refs.proSettingsPanel || refs.proSettingsPanel.hidden) return;
    if (!force && state.settingsDirty) {
      openConfirm({
        title: 'Descartar alterações',
        message: 'Existem preferências não salvas. Deseja descartá-las?',
        confirmLabel: 'Descartar',
        danger: true
      }).then((ok) => { if (ok) closeSettings(true); });
      return;
    }
    state.settingsOpen = false;
    clearSettingsSearch();
    refs.proSettingsPanel.hidden = true;
    if (refs.proApp) refs.proApp.hidden = false;
    state.settingsDirty = false;
    updateInert();
    const target = settingsReturnFocus;
    settingsReturnFocus = null;
    restoreFocus(target, refs.proInput);
  }

  function updateSettingsDraft(key, value) {
    state.settingsDraft[key] = value;
    state.settingsDirty = true;
    state.settings = normalizeSettings({ ...state.settings, ...state.settingsDraft });
    applySettings(state.settings);
    syncControlSelections();
    renderMessages();
    if (key === 'theme' || key === 'density' || key === 'showRoles' || key === 'showTimes' || key === 'showToolActivity') {
      renderSettingsContent();
    }
  }

  function backendSettingsPayload(settings) {
    return {
      fontScale: settings.fontScale,
      highContrast: settings.highContrast,
      sidebarMode: settings.sidebarMode,
      chatPreviewRatio: settings.chatPreviewRatio,
      autoRenameOnBranch: settings.autoRenameOnBranch,
      allowParallel: settings.allowParallel,
      diffLayout: settings.diffLayout,
      theme: settings.theme,
      density: settings.density,
      showTimes: settings.showTimes,
      showRoles: settings.showRoles,
      showToolActivity: settings.showToolActivity,
      reducedMotion: settings.reducedMotion,
      confirmDestructive: settings.confirmDestructive,
      autoFocusInput: settings.autoFocusInput,
      showSuggestions: settings.showSuggestions,
      activeProviderId: settings.activeProviderId,
      selectedAgentId: settings.selectedAgentId,
      selectedModelId: settings.selectedModelId,
      localModelId: settings.localModelId,
      nvidiaModelId: settings.nvidiaModelId,
      effort: settings.effort
    };
  }

  async function saveSettings() {
    const clean = normalizeSettings({ ...state.settings, ...state.settingsDraft });
    try {
      let persisted = null;
      if (bridge && typeof bridge.saveSettings === 'function') {
        persisted = await bridge.saveSettings(backendSettingsPayload(clean));
      }
      state.settings = normalizeSettings({ ...clean, ...(persisted && typeof persisted === 'object' ? persisted : {}) });
      state.settingsSnapshot = { ...state.settings };
      state.settingsDraft = { ...state.settings };
      state.settingsDirty = false;
      applySettings(state.settings);
      sanitizeCatalogState();
      syncControlSelections();
      await reloadCatalog();
      renderSettingsNav();
      renderSettingsContent();
      renderMessages();
      showToast('Configurações salvas.');
    } catch (error) {
      showToast('Falha ao salvar configurações: ' + error.message, 5000);
    }
  }

  function cancelSettings() {
    state.settingsDraft = { ...state.settingsSnapshot };
    state.settings = normalizeSettings(state.settingsSnapshot);
    state.settingsDirty = false;
    applySettings(state.settings);
    syncControlSelections();
    renderSettingsNav();
    renderSettingsContent();
    renderMessages();
    closeSettings(true);
    showToast('Alterações descartadas.');
  }

  async function restoreDefaults() {
    if (needsConfirmation()) {
      const ok = await openConfirm({
        title: 'Restaurar padrões',
        message: 'As preferências de interface voltarão aos valores originais e serão salvas.',
        confirmLabel: 'Restaurar'
      });
      if (!ok) return;
    }
    const defaultAgent = state.agents.some((item) => item.id === 'geral')
      ? 'geral' : (state.agents[0] && state.agents[0].id) || DEFAULTS.selectedAgentId;
    const defaultModel = state.models[0] && String(state.models[0].id || state.models[0].value || '') || '';
    state.settingsDraft = normalizeSettings({ ...DEFAULTS, selectedAgentId: defaultAgent, selectedModelId: defaultModel });
    await saveSettings();
  }

  async function exportAllHistory() {
    if (!bridge || typeof bridge.exportHistory !== 'function') { showToast('Exportação de histórico indisponível.'); return; }
    try {
      const result = await bridge.exportHistory();
      if (result && !result.canceled) showToast('Histórico exportado: ' + result.filePath, 5200);
    } catch (error) { showToast('Falha ao exportar histórico: ' + error.message, 5000); }
  }

  async function importAllHistory() {
    if (!bridge || typeof bridge.importHistory !== 'function') { showToast('Importação de histórico indisponível.'); return; }
    if (needsConfirmation()) {
      const ok = await openConfirm({
        title: 'Importar histórico',
        message: 'O histórico atual será substituído pelo arquivo selecionado.',
        confirmLabel: 'Importar'
      });
      if (!ok) return;
    }
    try {
      const result = await bridge.importHistory();
      if (!result || result.canceled) return;
      state.chats = normalizeHistory(result.history);
      if (!state.chats.length) state.chats.push(createConversation());
      state.activeChatId = state.chats[0].id;
      renderHistory();
      renderMessages(true);
      showToast('Histórico importado.');
    } catch (error) { showToast('Falha ao importar histórico: ' + error.message, 5000); }
  }

  function runChatAction(action) {
    const chat = activeChat();
    if (!chat) return;
    if (action === 'rename') {
      const value = globalThis.prompt('Novo título da conversa:', chat.title || '');
      if (value !== null) renameCurrent(value);
    } else if (action === 'archive') archiveCurrent(true);
    else if (action === 'restore') archiveCurrent(false);
    else if (action === 'duplicate') duplicateChat(chat.id);
    else if (action === 'export') exportTranscript();
    else if (action === 'delete') deleteChat(chat.id);
  }

  function bindEvents() {
    if (refs.proSplitter) {
      refs.proSplitter.addEventListener('pointerdown', onSplitterPointerDown);
      refs.proSplitter.addEventListener('pointermove', onSplitterPointerMove);
      refs.proSplitter.addEventListener('pointerup', onSplitterPointerUp);
      refs.proSplitter.addEventListener('pointercancel', onSplitterPointerCancel);
      refs.proSplitter.addEventListener('keydown', onSplitterKeyDown);
    }
    if (refs.proPreviewModeCode) refs.proPreviewModeCode.addEventListener('click', () => setPreviewMode('code'));
    if (refs.proPreviewModeInterface) refs.proPreviewModeInterface.addEventListener('click', () => setPreviewMode('interface'));
    if (refs.proPreviewRefresh) refs.proPreviewRefresh.addEventListener('click', refreshPreview);
    if (refs.proPreviewExpand) refs.proPreviewExpand.addEventListener('click', () => togglePreviewExpanded());
    if (refs.proPreviewContent) refs.proPreviewContent.addEventListener('click', async (event) => {
      const code = event.target.closest('[data-copy-code]');
      if (code) await copyCodeButton(code);
    });
    window.addEventListener('resize', () => { applyPreviewLayout(); scrollBottom(false); });
    if (refs.proSidebarModeBtn) refs.proSidebarModeBtn.addEventListener('click', toggleSidebarMode);
    if (refs.proNewChat) refs.proNewChat.addEventListener('click', newChat);
    if (refs.proNewChatSection) refs.proNewChatSection.addEventListener('click', newChat);
    if (refs.proAddProject) refs.proAddProject.addEventListener('click', addProject);
    if (refs.proNewProject) refs.proNewProject.addEventListener('click', openProjectModal);
    if (refs.proProjectList) refs.proProjectList.addEventListener('click', (event) => {
      const projectMore = event.target.closest('[data-project-more]');
      if (projectMore) { openProjectMenu(projectMore.dataset.projectMore, projectMore); return; }
      const button = event.target.closest('[data-project-select]');
      if (button) selectProject(button.dataset.projectSelect);
    });
    if (refs.proOpenStudio) refs.proOpenStudio.addEventListener('click', openStudio);
    if (refs.proOpenSettingsSide) refs.proOpenSettingsSide.addEventListener('click', () => openSettings());
    if (refs.proSettingsClose) refs.proSettingsClose.addEventListener('click', () => closeSettings(false));
    if (refs.proSettingsSave) refs.proSettingsSave.addEventListener('click', saveSettings);
    if (refs.proSettingsCancel) refs.proSettingsCancel.addEventListener('click', cancelSettings);
    if (refs.proSettingsRestore) refs.proSettingsRestore.addEventListener('click', restoreDefaults);
    if (refs.proSettingsNavCollapse) refs.proSettingsNavCollapse.addEventListener('click', toggleSettingsNav);
    if (refs.proSettingsSearch) refs.proSettingsSearch.addEventListener('input', renderSettingsSearch);
    if (refs.proSettingsResults) refs.proSettingsResults.addEventListener('click', (event) => {
      const button = event.target.closest('[data-settings-result-category]');
      if (!button) return;
      clearSettingsSearch();
      selectSettingsCategory(button.dataset.settingsResultCategory, button.dataset.settingsResultTarget);
    });
    if (refs.proSettingsNav) refs.proSettingsNav.addEventListener('click', (event) => {
      const button = event.target.closest('[data-settings-category]');
      if (!button) return;
      selectSettingsCategory(button.dataset.settingsCategory);
    });
    if (refs.proSettingsContent) {
      refs.proSettingsContent.addEventListener('input', (event) => {
        const trashQuery = event.target.closest('#proTrashQuery');
        if (trashQuery) {
          setTrashQuery(trashQuery.value || '');
          return;
        }
        const providerSearch = event.target.closest('#proProviderCatalogSearch');
        if (providerSearch) {
          state.provider.catalogQuery = String(providerSearch.value || '');
          renderProviderCatalog();
          return;
        }
        const control = event.target.closest('[data-setting]');
        if (!control) return;
        let value = control.type === 'checkbox' ? control.checked : control.value;
        if (control.dataset.setting === 'fontScale') value = Number(value);
        updateSettingsDraft(control.dataset.setting, value);
      });
      refs.proSettingsContent.addEventListener('change', (event) => {
        const previewCheck = event.target.closest('[data-trash-preview-id]');
        if (previewCheck) {
          if (!state.trash.busy) {
            const id = previewCheck.dataset.trashPreviewId;
            if (previewCheck.checked) state.trash.selected.add(id);
            else state.trash.selected.delete(id);
          }
          return;
        }
        const storedCheck = event.target.closest('[data-trash-stored-id]');
        if (storedCheck) {
          if (!state.trash.busy) setTrashSelection(storedCheck.dataset.trashStoredId, storedCheck.checked);
          return;
        }
        const trashFilter = event.target.closest('#proTrashExtension, #proTrashCategory, #proTrashSort, #proTrashOrder');
        if (trashFilter) {
          setTrashFilter(trashFilter.id, trashFilter.value || '');
          return;
        }
        const providerControl = event.target.closest('[data-provider-setting]');
        if (providerControl) {
          if (providerControl.dataset.providerSetting === 'modelId') {
            state.provider.draftModelId = String(providerControl.value || '');
            renderProviderCatalog();
          } else if (providerControl.dataset.providerSetting === 'providerChoice') {
            if (providerControl.value === 'local') chooseProvider('local');
            else {
              const modelId = state.settings.nvidiaModelId || state.provider.draftModelId;
              if (modelId) {
                chooseProvider('nvidia', modelId);
              } else {
                providerSetMessage('Selecione um modelo do catálogo e confirme o aviso de privacidade para ativar o NIM.', 'info');
              }
            }
          }
          return;
        }
        const control = event.target.closest('[data-setting]');
        if (!control || control.type === 'checkbox') return;
        let value = control.value;
        if (control.dataset.setting === 'fontScale') value = Number(value);
        updateSettingsDraft(control.dataset.setting, value);
      });
      refs.proSettingsContent.addEventListener('click', (event) => {
        const categoryButton = event.target.closest('[data-trash-category]');
        if (categoryButton) {
          const category = categoryButton.dataset.trashCategory;
          state.trash.preview.filter((item) => item.category === category).forEach((item) => state.trash.selected.add(item.id));
          renderTrashPreview();
          return;
        }
        const detailsButton = event.target.closest('[data-trash-details]');
        if (detailsButton) {
          state.trash.detailsId = detailsButton.dataset.trashDetails;
          renderTrashDetails();
          return;
        }
        const providerButton = event.target.closest('[data-provider-action]');
        if (providerButton) { providerAction(providerButton.dataset.providerAction, providerButton); return; }
        const button = event.target.closest('button');
        if (!button) return;
        if (button.id === 'proExportHistory' || button.id === 'proExportHistoryPrivacy') exportAllHistory();
        if (button.id === 'proImportHistory' || button.id === 'proImportHistoryPrivacy') importAllHistory();
        if (button.id === 'proClearArchived' || button.id === 'proClearArchivedPrivacy') clearArchived();
        if (button.id === 'proTrashAnalyze') analyzeTrash();
        if (button.id === 'proTrashClean') cleanTrash();
        if (button.id === 'proTrashOpen') openTrashManager();
        if (button.id === 'proTrashEmpty') emptyTrash();
        if (button.id === 'proTrashBack') {
          state.trash.view = 'section';
          state.trash.selectedStored = new Set();
          renderSettingsContent();
          loadTrashStats();
        }
        if (button.id === 'proTrashSelectAll') {
          if (!state.trash.busy) toggleAllTrashSelection();
        }
        if (button.id === 'proTrashRestoreSelected') restoreTrash(trashSelectedIds(), 'rename');
        if (button.id === 'proTrashDeleteSelected') deleteTrash(trashSelectedIds());
      });
    }
    if (refs.proHistory) refs.proHistory.addEventListener('click', (event) => {
      const action = event.target.closest('[data-history-action]');
      if (action) {
        closeHistoryMenu();
        if (action.dataset.historyAction === 'rename') startRename(action.dataset.chatId, action);
        else if (action.dataset.historyAction === 'delete') deleteChat(action.dataset.chatId);
        else if (action.dataset.historyAction === 'archive') {
          const chat = state.chats.find((item) => item.id === action.dataset.chatId);
          if (chat) { state.activeChatId = chat.id; archiveCurrent(true); }
        } else if (action.dataset.historyAction === 'restore') {
          state.activeChatId = action.dataset.chatId;
          archiveCurrent(false);
        } else if (action.dataset.historyAction === 'duplicate') duplicateChat(action.dataset.chatId);
        return;
      }
      const more = event.target.closest('[data-history-more]');
      if (more) { openHistoryMenu(more.dataset.historyMore, more); return; }
      const select = event.target.closest('[data-history-select]');
      if (select) selectChat(select.dataset.historySelect);
    });
    // Delegação para ações do menu de histórico (agora no body)
    document.addEventListener('click', (event) => {
      const action = event.target.closest('[data-history-action]');
      if (action && historyMenu && historyMenu.contains(action)) {
        closeHistoryMenu();
        if (action.dataset.historyAction === 'rename') startRename(action.dataset.chatId, action);
        else if (action.dataset.historyAction === 'delete') deleteChat(action.dataset.chatId);
        else if (action.dataset.historyAction === 'archive') {
          const chat = state.chats.find((item) => item.id === action.dataset.chatId);
          if (chat) { state.activeChatId = chat.id; archiveCurrent(true); }
        } else if (action.dataset.historyAction === 'restore') {
          state.activeChatId = action.dataset.chatId;
          archiveCurrent(false);
        } else if (action.dataset.historyAction === 'duplicate') duplicateChat(action.dataset.chatId);
      }
      const projectAction = event.target.closest('[data-project-action]');
      if (projectAction && projectMenu && projectMenu.contains(projectAction)) {
        handleProjectAction(projectAction.dataset.projectAction, projectAction.dataset.projectId);
      }
    });
    if (refs.proChatMenuBtn) refs.proChatMenuBtn.addEventListener('click', () => {
      if (!refs.proChatMenu) return;
      refs.proChatMenu.hidden = !refs.proChatMenu.hidden;
      refs.proChatMenuBtn.setAttribute('aria-expanded', String(!refs.proChatMenu.hidden));
    });
    if (refs.proChatMenu) refs.proChatMenu.addEventListener('click', (event) => {
      const button = event.target.closest('[data-chat-action]');
      if (!button) return;
      closeMenus();
      runChatAction(button.dataset.chatAction);
    });
    if (refs.proExport) refs.proExport.addEventListener('click', exportTranscript);
    if (refs.proAttach) refs.proAttach.addEventListener('click', attachFiles);
    if (refs.proSend) refs.proSend.addEventListener('click', sendMessage);
    if (refs.proStop) refs.proStop.addEventListener('click', stopGeneration);
    if (refs.proInput) {
      refs.proInput.addEventListener('input', () => {
        refs.proInput.style.height = 'auto';
        refs.proInput.style.height = Math.min(refs.proInput.scrollHeight, 170) + 'px';
        updateCharCount();
      });
      refs.proInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendMessage(); }
      });
    }
    if (refs.proAttachments) refs.proAttachments.addEventListener('click', (event) => {
      const button = event.target.closest('[data-remove-attachment]');
      if (!button) return;
      (state._attachments || []).splice(Number(button.dataset.removeAttachment), 1);
      renderAttachments();
    });
    if (refs.proMessages) refs.proMessages.addEventListener('click', async (event) => {
      const code = event.target.closest('[data-copy-code]');
      if (code) {
        await copyCodeButton(code);
        return;
      }
      const prompt = event.target.closest('[data-prompt]');
      if (prompt) {
        if (!refs.proInput) return;
        refs.proInput.value = prompt.dataset.prompt || '';
        refs.proInput.dispatchEvent(new Event('input', { bubbles: true }));
        refs.proInput.focus();
        return;
      }
      const button = event.target.closest('[data-copy-id]');
      if (!button) return;
      const chat = activeChat();
      const message = chat && chat.messages.find((item) => item.id === button.dataset.copyId);
      if (!message) return;
      const ok = await copyText(message.content || messageText(message));
      showToast(ok ? 'Mensagem copiada.' : 'Não foi possível copiar a mensagem.');
    });
    if (refs.proAgentButton) refs.proAgentButton.addEventListener('click', toggleAgentPopover);
    if (refs.proAgentPopoverClose) refs.proAgentPopoverClose.addEventListener('click', () => closeAgentPopover());
    if (refs.proAgentPopoverAgent) {
      refs.proAgentPopoverAgent.addEventListener('click', async (event) => {
        const option = event.target.closest('[data-agent-id]');
        if (!option || option.disabled || option.getAttribute('aria-disabled') === 'true') return;
        const agent = selectableAgents().find((item) => item.id === option.dataset.agentId);
        if (!agent) { setAgentPopoverStatus('Agente indisponível no registro.', 'error'); return; }
        if (state.settings.selectedAgentId === agent.id) return;
        setAgentPopoverStatus('Aplicando agente…', 'busy');
        setAgentPopoverBusy(true);
        const ok = await chooseAgent(agent.id);
        setAgentPopoverBusy(false);
        renderAgentPopover();
        setAgentPopoverStatus(ok ? 'Agente atualizado: ' + (agent.name || agent.id) + '.' :
          'Não foi possível aplicar o agente. Valor anterior restaurado.', ok ? 'ok' : 'error');
        if (ok) {
          const current = refs.proAgentPopoverAgent.querySelector('[aria-selected="true"]:not([disabled])');
          if (current) current.focus();
        }
      });
      refs.proAgentPopoverAgent.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        const options = [...refs.proAgentPopoverAgent.querySelectorAll('[data-agent-id]:not([disabled])')];
        if (!options.length) return;
        event.preventDefault();
        const index = options.indexOf(document.activeElement);
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const next = options[(index + delta + options.length) % options.length];
        if (next) next.focus();
      });
    }
    if (refs.proAgentPopoverEffort) refs.proAgentPopoverEffort.addEventListener('change', async () => {
      if (refs.proAgentPopoverEffort.disabled) return;
      const selected = refs.proAgentPopoverEffort.value;
      if (!Object.prototype.hasOwnProperty.call(EFFORTS, selected)) { renderAgentPopover(); return; }
      if (state.settings.effort === selected) return;
      setAgentPopoverStatus('Aplicando esforço…', 'busy');
      setAgentPopoverBusy(true);
      const ok = await chooseEffort(selected);
      setAgentPopoverBusy(false);
      renderAgentPopover();
      setAgentPopoverStatus(ok ? 'Esforço atualizado: ' + EFFORTS[selected] + '.' :
        'Não foi possível aplicar o esforço. Valor anterior restaurado.', ok ? 'ok' : 'error');
    });
    if (refs.proApprovalAllow) refs.proApprovalAllow.addEventListener('click', () => decideApproval(true));
    if (refs.proApprovalDeny) refs.proApprovalDeny.addEventListener('click', () => decideApproval(false));
    if (refs.proConfirmOk) refs.proConfirmOk.addEventListener('click', () => closeConfirm(true));
    if (refs.proConfirmCancel) refs.proConfirmCancel.addEventListener('click', () => closeConfirm(false));
    if (refs.proProjectForm) refs.proProjectForm.addEventListener('submit', submitProject);
    if (refs.proProjectCancel) refs.proProjectCancel.addEventListener('click', closeProjectModal);
    if (refs.proProjectChooseFolder) refs.proProjectChooseFolder.addEventListener('click', chooseProjectWorkspace);
    if (refs.proProjectClearFolder) refs.proProjectClearFolder.addEventListener('click', clearProjectWorkspace);
    if (refs.proProjectName) refs.proProjectName.addEventListener('input', () => setProjectModalError(''));
    if (refs.proProjectModalBackdrop) refs.proProjectModalBackdrop.addEventListener('click', (event) => {
      if (event.target === refs.proProjectModalBackdrop) closeProjectModal();
    });
    if (refs.proPlanOpen) refs.proPlanOpen.addEventListener('click', openPlanModal);
    if (refs.proPlanClose) refs.proPlanClose.addEventListener('click', () => closePlanModal());
    if (refs.proPlanGenerate) refs.proPlanGenerate.addEventListener('click', () => {
      if (planPreviewController) planPreviewController.generate(refs.proPlanInput && refs.proPlanInput.value);
      else if (refs.proPlanStatus) {
        refs.proPlanStatus.textContent = 'A prévia de planejamento não está disponível neste runtime.';
        refs.proPlanStatus.dataset.state = 'error';
      }
    });
    if (refs.proPlanBackdrop) refs.proPlanBackdrop.addEventListener('click', (event) => {
      if (event.target === refs.proPlanBackdrop) closePlanModal();
    });
    document.addEventListener('click', (event) => {
      if (historyMenu && !event.target.closest('.pro-history-menu') && !event.target.closest('[data-history-more]')) closeHistoryMenu();
      if (projectMenu && !event.target.closest('.pro-history-menu') && !event.target.closest('[data-project-more]')) closeProjectMenu();
      if (refs.proChatMenu && !refs.proChatMenu.hidden && !event.target.closest('.pro-menu-anchor')) closeMenus();
      if (refs.proAgentPopover && !refs.proAgentPopover.hidden &&
          !event.target.closest('.pro-agent-popover') && !event.target.closest('#proAgentButton')) {
        closeAgentPopover();
      }
    });
    document.addEventListener('keydown', (event) => {
      if (trapFocus(event)) return;
      const mod = event.ctrlKey || event.metaKey;
      if (mod && String(event.key).toLowerCase() === 'n') { event.preventDefault(); newChat(); return; }

      if (mod && event.key === ',') {
        event.preventDefault();
        if (refs.proSettingsPanel.hidden) openSettings();
        else {
          if (refs.proSettingsPanel.classList.contains('nav-collapsed')) toggleSettingsNav();
          if (refs.proSettingsSearch) refs.proSettingsSearch.focus();
        }
        return;
      }
      if (mod && String(event.key).toLowerCase() === 'e') { event.preventDefault(); exportTranscript(); return; }
      if (mod && event.shiftKey && event.key === 'Backspace') { event.preventDefault(); deleteChat(state.activeChatId); return; }
      if (event.key === 'Escape') {
        if (projectMenu) { closeProjectMenu(); return; }
        if (refs.proProjectModalBackdrop && !refs.proProjectModalBackdrop.hidden) closeProjectModal();
        else if (!refs.proConfirmBackdrop.hidden) closeConfirm(false);
        else if (!refs.proApprovalBackdrop.hidden) decideApproval(false);
        else if (refs.proPlanBackdrop && !refs.proPlanBackdrop.hidden) closePlanModal();
        else if (!refs.proSettingsPanel.hidden) {
          if (refs.proSettingsSearch && refs.proSettingsSearch.value) {
            clearSettingsSearch();
            refs.proSettingsSearch.focus();
          } else closeSettings(false);
        } else if (refs.proAgentPopover && !refs.proAgentPopover.hidden) closeAgentPopover();
        else closeMenus();
      }
    });
  }

  function bindSubscriptions() {
    if (!bridge) return;
    if (typeof bridge.onStatus === 'function') bridge.onStatus(updateStatus);
    if (typeof bridge.onModelsChanged === 'function') bridge.onModelsChanged(reloadCatalog);
    if (typeof bridge.onChatDelta === 'function') bridge.onChatDelta(appendDelta);
    if (typeof bridge.onToolActivity === 'function') bridge.onToolActivity((activity) => {
      state.toolActivity.unshift(activity || {});
      state.toolActivity = state.toolActivity.slice(0, 20);
      setActivity(activity && activity.state === 'running'
        ? 'Consultando ferramenta: ' + (activity.tool || 'ferramenta')
        : 'Ferramenta ' + String(activity && activity.state || 'atualizada') + ': ' + (activity.tool || 'ferramenta'), state.sending);
    });
    if (typeof bridge.onToolApproval === 'function') bridge.onToolApproval((request) => {
      if (!request || typeof request.id !== 'string') return;
      if (state.approvals.some((item) => item.id === request.id)) return;
      state.approvals.push({ ...request, receivedAt: Date.now() });
      renderApproval();
    });
  }

  async function init() {
    if (state.booted) return;
    state.booted = true;
    if (document.body) document.body.classList.add('pro-active');
    buildDom();
    cacheRefs();
    if (globalThis.ORION_PLAN_PREVIEW &&
        typeof globalThis.ORION_PLAN_PREVIEW.createPlanPreviewController === 'function') {
      planPreviewController = globalThis.ORION_PLAN_PREVIEW.createPlanPreviewController({
        bridge,
        elements: {
          status: refs.proPlanStatus,
          output: refs.proPlanOutput,
          generateButton: refs.proPlanGenerate
        },
        getContext: () => {
          const project = activeProject();
          const context = {
            allowParallel: state.settings.allowParallel === true,
            preventRisky: true
          };
          if (project && project.workspacePath) context.workspacePath = project.workspacePath;
          return context;
        }
      });
    }
    const local = readJsonStore('settings', {});
    let backend = {};
    if (bridge && typeof bridge.getSettings === 'function') {
      try { backend = await bridge.getSettings(); } catch { backend = {}; }
    }
    state.settings = normalizeSettings({
      ...DEFAULTS,
      ...local,
      ...backend,
      activeProviderId: 'local'
    });
    state.settingsSnapshot = { ...state.settings };
    state.settingsDraft = { ...state.settings };
    applySettings(state.settings);
    bindEvents();
    bindSubscriptions();
    updateComposer();
    renderAttachments();
    await reloadCatalog();
    await reloadHistory();
    await reloadProjects();
    syncProjectChip();
    ensureActiveChatForProject();
    await reloadStatus();
    await loadProviderState();
    renderProjects();
    renderHistory();
    renderMessages(true);
    syncPreviewMode(false);
    renderPreview();
    setActivity('Pronto. Envie uma mensagem para começar.', false);
  }

  globalThis.__ORION_PRO_TEST__ = {
    DEFAULTS,
    EFFORTS,
    SHORTCUTS,
    normalizeSettings,
    DEFAULT_PROJECT_ID,
    normalizeHistory,
    normalizeProjects,
    normalizeStatus,
    updateStatus,
    describeChatFailure,
    groupHistory,
    messageContentWithAttachments,
    flaggedSummary,
    sampleSummary,
    setProjects: (projects, activeProjectId) => {
      state.projects = normalizeProjects(projects);
      state.archivedProjects = normalizeProjects([]);
      state.activeProjectId = state.projects.some((project) => project.id === activeProjectId)
        ? activeProjectId : state.projects[0].id;
      renderProjects();
      return { projects: state.projects.slice(), activeProjectId: state.activeProjectId };
    },
    reloadProjects,
    projectState: () => ({
      projects: state.projects.map(project => ({ ...project })),
      archivedProjects: state.archivedProjects.map(project => ({ ...project })),
      activeProjectId: state.activeProjectId
    }),
    setChats: (chats) => {
      state.chats = normalizeHistory(chats);
      return state.chats.slice();
    },
    projectChats: (projectId) => chatsForProject(projectId).map((chat) => chat.id),
    payloadFromChat,
    validateOutgoing,
    renderMarkdown,
    backendSettingsPayload,
    openSettings,
    selectSettingsCategory,
    selectableAgents,
    chooseAgent,
    chooseEffort,
    attachFolder,
    clearComposer,
    openAgentPopover,
    closeAgentPopover,
    toggleAgentPopover,
    renderAgentPopover,
    chooseProvider,
    chooseModel,
    syncControlSelections,
    isComposerBusy,
    currentProviderId,
    currentModelId,
    currentModelLabel,
    runtimeProviderId,
    getSettings: () => ({ ...state.settings }),
    previewBounds,
    applyPreviewLayout,
    renderedChatRatio,
    setChatPreviewRatio,
    showPreviewAttachment,
    showPreviewText,
    setPreviewState,
    setPreviewMode,
    syncPreviewMode,
    getPreviewMode: () => state.previewMode,
    extractRenderableHtml,
    sanitizePreviewHtml,
    appendDelta,
    stopGeneration,
    updateComposer,
    selectProject,
    newChat,
    selectChat,
    prepareWorkspaceForProject,
    workspaceStatusLabel,
    getWorkspaceStatus: () => ({ ...state.workspaceStatus }),
    getRequestState: () => ({
      sending: state.sending,
      requestId: state.requestId,
      requestConversationId: state.requestConversationId,
      cancellingRequestId: state.cancellingRequestId,
      cancelledRequestId: state.cancelledRequestId
    }),
    setRequestState: (patch) => {
      Object.assign(state, patch || {});
      updateComposer();
      return state.requestId;
    },
    resetCodePreview,
    selectCodePreviewFile,
    copySourceFile,
    buildCodeCopyButton,
    getCodePreviewState: () => ({ ...state.codePreview }),
    CODE_PREVIEW_EMPTY_MESSAGE,
    setActiveChat: (chatId) => {
      if (!state.chats.some((chat) => chat.id === chatId)) return null;
      state.activeChatId = chatId;
      resetPreviewForChatChange();
      renderMessages();
      return chatId;
    },
    togglePreviewExpanded,
    renderPreview,
    getPreviewState: () => ({ ...state.preview }),
    agentCatalog,
    reloadAgentCatalog,
    setAgents: (agents) => {
      state.agents = Array.isArray(agents) ? agents : [];
      state.agentCatalog = null;
      sanitizeCatalogState();
      syncControlSelections();
      return selectableAgents();
    },
    sanitizeCatalogState: (agents, models, settings) => {
      state.agents = Array.isArray(agents) ? agents : [];
      state.agentCatalog = null;
      state.models = Array.isArray(models) ? models : [];
      state.settings = normalizeSettings(settings);
      sanitizeCatalogState();
      return state.settings;
    },
    trash: {
      state: state.trash,
      icons: ICONS,
      isSelectable: isTrashSelectable,
      filtered: trashFiltered,
      visibleIds: visibleTrashIds,
      selectedIds: trashSelectedIds,
      setSelection: setTrashSelection,
      toggleAll: toggleAllTrashSelection,
      setQuery: setTrashQuery,
      setFilter: setTrashFilter,
      render: renderTrashList,
      manager: renderTrashManager,
      load: loadTrashList,
      loadStats: loadTrashStats,
      restore: restoreTrash,
      delete: deleteTrash,
      setBridge: (value) => { trashBridgeOverride = value || null; },
      setConfirm: (value) => { state.settings.confirmDestructive = value !== false; },
      setToastNode: (node) => { refs.proToast = node || null; }
    }
  };

  if (globalThis.__ORION_PRO_NO_BOOT__ !== true) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
    else init();
  }
})();
