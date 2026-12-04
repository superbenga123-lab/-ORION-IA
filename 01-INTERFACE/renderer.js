'use strict';

const state = {
  chats: [],
  activeChatId: null,
  settings: { fontScale: 1.125, highContrast: false },
  status: { connected: false, mcpCount: 0 },
  activeAgent: 'geral',
  sending: false,
  pendingApprovalId: null,
  models: [],
  cloud: { providers: [], active: null, encryptionAvailable: true, storage: 'safeStorage', loaded: false },
  cloudBusy: false,
  cloudFormProviderId: '',
  agents: [],
  effort: 'equilibrado',
  selectedModelId: 'QWEN3-4B/Qwen3-4B-Q4_K_M.gguf',
  modelSwitching: false,
  editingAgentId: null,
  pendingAttachments: [],
  folders: [],
  folderSelection: new Set(),
  folderBusy: false,
  destructivePlan: null,
  projects: [],
  projectModal: null,
  features: {
    projects: true, sessions: true, interfacePreferences: true,
    sessionBranching: true, sessionArchiving: true, parallelExploration: false,
    diffLayout: false, agentPolicy: false, mcpManualValidation: false,
    visionSubagent: false, webSearch: false, browserData: false,
    allowedSites: false, crossSessionMemory: false, shellProfiles: false,
    chatCancel: false, voice: false
  },
  sessionSummaries: [],
  selectedSessionId: null,
  agentPolicy: null,
  sessionPanel: null,
  agentPanel: null,
  diffController: null,
  mcpPanel: null,
  modelsPanel: null,
  toolActivity: []
};

const $ = (id) => document.getElementById(id);
const appShell = $('appShell');
const messageInput = $('messageInput');
const sendBtn = $('sendBtn');
const messagesEl = $('messages');
const welcomePanel = $('welcomePanel');
const chatScroll = $('chatScroll');
const toastEl = $('toast');
const toolModal = $('toolModal');
let toastTimer = null;

const agentNames = {
  principal: 'Assistente principal',
  pesquisa: 'Pesquisa e análise',
  programacao: 'Programação',
  documentos: 'Análise de dados'
};

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function simpleMarkdown(value) {
  const text = String(value || '');
  const blocks = [];
  let safe = escapeHtml(text).replace(/```([\s\S]*?)```/g, (_match, code) => {
    const token = `@@CODE${blocks.length}@@`;
    blocks.push(`<pre><code>${code.replace(/^\n|\n$/g, '')}</code></pre>`);
    return token;
  });
  safe = safe
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/^### (.+)$/gm, '<strong>$1</strong>')
    .replace(/^## (.+)$/gm, '<strong>$1</strong>')
    .replace(/^# (.+)$/gm, '<strong>$1</strong>')
    .replace(/^[-•] (.+)$/gm, '• $1')
    .replace(/\n/g, '<br>');
  blocks.forEach((block, index) => { safe = safe.replace(`@@CODE${index}@@`, block); });
  return safe;
}

function showToast(message, duration = 3200) {
  toastEl.textContent = message;
  toastEl.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('visible'), duration);
}

// Etapa 3 — recursos sem backend real ficam desabilitados e explicados,
// nunca simulados. Os dois primeiros sao apenas confirmacoes de presenca.
function applyFeatureFlags(features = {}) {
  state.features = { ...state.features, ...features };
  const cancelBtn = $('cancelBtn');
  const voiceBtn = $('voiceActionBtn');
  const newProjectBtn = $('newProjectBtn');

  if (cancelBtn) {
    cancelBtn.disabled = state.features.chatCancel !== true;
    cancelBtn.setAttribute('aria-disabled', String(cancelBtn.disabled));
    if (cancelBtn.disabled) cancelBtn.title = 'Cancelamento de inferência indisponível neste runtime';
  }
  if (voiceBtn) {
    voiceBtn.disabled = state.features.voice !== true;
    voiceBtn.setAttribute('aria-disabled', String(voiceBtn.disabled));
    if (voiceBtn.disabled) voiceBtn.title = 'Entrada por voz indisponível neste runtime';
  }
  if (newProjectBtn) newProjectBtn.disabled = state.features.projects === false;

  // Etapa 4 — controles sem backend real permanecem desabilitados por flag.
  const flagControls = [
    ['visionToggle', 'visionSubagent', 'Subagente de visão indisponível neste runtime.'],
    ['webSearchToggle', 'webSearch', 'Busca na web indisponível: nenhuma conexão externa é aberta pelo renderer.'],
    ['crossSessionToggle', 'crossSessionMemory', 'Memória entre sessões indisponível neste runtime.'],
    ['browserDataToggle', 'browserData', 'Leitura de dados de navegador indisponível neste runtime.'],
    ['allowedSitesInput', 'allowedSites', 'Sites permitidos indisponíveis neste runtime.'],
    ['shellProfileSelect', 'shellProfiles', 'Perfis de shell bloqueados: processos usam shell:false.'],
    ['shellCommandInput', 'shellProfiles', 'Execução via shell bloqueada neste runtime.'],
    ['shellRunBtn', 'shellProfiles', 'Execução via shell bloqueada neste runtime.']
  ];
  for (const [id, flag, reason] of flagControls) {
    const control = $(id);
    if (!control) continue;
    control.disabled = state.features[flag] !== true;
    control.setAttribute('aria-disabled', String(control.disabled));
    if (control.disabled) control.title = reason;
  }
  if (state.agentPanel && typeof state.agentPanel.applyFlags === 'function') state.agentPanel.applyFlags();
  if (state.modelsPanel && typeof state.modelsPanel.applyFlags === 'function') state.modelsPanel.applyFlags();
}

function setReasoningText(value) {
  const node = $('reasoningText');
  if (node) node.textContent = String(value || 'Sem atividade em andamento.');
}

function renderToolActivity(activity) {
  const list = $('toolActivityList');
  if (!list || !activity || typeof activity !== 'object') return;
  const item = {
    tool: String(activity.tool || 'ferramenta').slice(0, 120),
    state: String(activity.state || 'indefinido').slice(0, 40),
    error: activity.error ? String(activity.error).slice(0, 300) : ''
  };
  state.toolActivity = [item, ...state.toolActivity].slice(0, 5);
  list.replaceChildren();
  for (const entry of state.toolActivity) {
    const row = document.createElement('li');
    row.className = entry.state === 'error' ? 'error' : '';
    row.textContent = entry.error
      ? `${entry.tool} · ${entry.state} · ${entry.error}`
      : `${entry.tool} · ${entry.state}`;
    list.appendChild(row);
  }
}

function renderProjects() {
  const list = $('projectList');
  if (!list) return;
  list.replaceChildren();
  if (!state.projects.length) {
    const empty = document.createElement('div');
    empty.className = 'project-list-empty';
    empty.textContent = 'Nenhum projeto nesta sessão.';
    list.appendChild(empty);
    return;
  }
  for (const project of state.projects.slice(0, 12)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'project-entry';
    button.textContent = `${project.name || 'Projeto'} · ${project.status || 'DRAFT'}`;
    button.title = project.objective || project.name || 'Projeto';
    button.addEventListener('click', () => setView('chat'));
    list.appendChild(button);
  }
}

async function loadProjects() {
  if (!window.orion.projects || typeof window.orion.projects.list !== 'function') return [];
  try {
    const projects = await window.orion.projects.list();
    state.projects = Array.isArray(projects) ? projects.slice().reverse() : [];
    renderProjects();
    return state.projects;
  } catch (error) {
    showToast('Não foi possível carregar projetos: ' + error.message, 6000);
    return [];
  }
}

function createChat() {
  const chat = {
    id: `chat-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`,
    title: 'Nova conversa',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    agent: state.activeAgent,
    messages: []
  };
  state.chats.unshift(chat);
  state.activeChatId = chat.id;
  renderHistory();
  renderCurrentChat();
  saveHistory();
  return chat;
}

function activeChat() {
  return state.chats.find((chat) => chat.id === state.activeChatId) || null;
}

async function saveHistory() {
  try {
    // Sessoes arquivadas vivem no mesmo arquivo, mas fora da lista visivel.
    // Recuperamos do disco para que uma mensagem comum nao as apague.
    let payload = state.chats;
    try {
      const disk = await window.orion.loadHistory();
      if (Array.isArray(disk)) {
        const visibleIds = new Set(state.chats.map((chat) => chat && chat.id));
        const archived = disk.filter((chat) => chat && chat.archived === true && !visibleIds.has(chat.id));
        payload = [...state.chats, ...archived].slice(0, 100);
      }
    } catch {
      payload = state.chats.slice(0, 100);
    }
    await window.orion.saveHistory(payload);
  } catch (error) {
    showToast(`Não foi possível salvar o histórico: ${error.message}`);
  }
}

function renderHistory() {
  const historyList = $('historyList');
  if (!historyList) return;

  historyList.innerHTML = '';

  const visibleChats = state.chats
    .filter((chat) => chat && chat.archived !== true)
    .filter((chat) => Array.isArray(chat.messages) && chat.messages.length > 0)
    .slice(0, 12);

  for (const chat of visibleChats) {
    const row = document.createElement('div');
    row.className = 'history-row';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = `history-item${chat.id === state.activeChatId ? ' active' : ''}`;
    button.textContent = chat.title || 'Conversa';
    button.title = chat.title || 'Conversa';

    button.addEventListener('click', () => {
      state.activeChatId = chat.id;
      state.activeAgent = chat.agent || state.activeAgent || 'geral';
      renderAgentSelection();
      renderHistory();
      renderCurrentChat();
      setView('chat');
    });

    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'history-delete';
    deleteButton.textContent = '×';
    deleteButton.title = 'Excluir conversa';
    deleteButton.setAttribute(
      'aria-label',
      'Excluir conversa: ' + (chat.title || 'Conversa')
    );

    deleteButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      deleteChat(chat.id);
    });

    row.append(button, deleteButton);
    historyList.appendChild(row);
  }
  renderFolderScope();
}

// ---------------------------------------------------------------------------
// ETAPA 4 — painéis aditivos (Agente, Sessões, Desenvolvedor e MCP)
// ---------------------------------------------------------------------------

async function syncHistoryAfterSessionChange() {
  try {
    const history = await window.orion.loadHistory();
    state.chats = Array.isArray(history) ? history : [];
    const visible = state.chats.filter((chat) => chat && chat.archived !== true);
    if (!visible.some((chat) => chat.id === state.activeChatId)) {
      state.activeChatId = visible.length ? visible[0].id : null;
    }
    renderHistory();
    renderCurrentChat();
  } catch (error) {
    showToast(`Não foi possível atualizar o histórico: ${error.message}`, 7000);
  }
}

async function loadSessions(showNotice = false) {
  if (!state.sessionPanel) return;
  try {
    const summaries = await state.sessionPanel.refresh();
    state.sessionSummaries = summaries;
    state.selectedSessionId = state.sessionPanel.selectedId();
    if (showNotice) showToast(`${summaries.length} sessão(ões) carregada(s).`);
  } catch (error) {
    showToast(`Falha ao carregar sessões: ${error.message}`, 7000);
  }
}

async function loadAgentPanel(showNotice = false) {
  if (!state.agentPanel) return;
  state.agentPanel.renderModels(state.models, state.selectedModelId, Boolean(state.cloud.active));
  applyFeatureFlags(state.status.features || {});
  try {
    const policy = await window.orion.agent.policy();
    state.agentPolicy = policy;
    state.agentPanel.renderPolicy(policy);
    renderDeveloperPolicy(policy);
    if (showNotice) showToast('Política de ferramentas atualizada.');
  } catch (error) {
    if ($('agentPolicyStatus')) $('agentPolicyStatus').textContent = `Falha ao ler política: ${error.message}`;
  }
}

function loadDeveloperPanel() {
  if (!state.diffController) return;
  const select = $('diffLayoutSelect');
  if (select && select.value !== (state.settings.diffLayout || 'unified')) {
    select.value = state.settings.diffLayout || 'unified';
  }
  state.diffController.paint();
  if (state.agentPolicy) renderDeveloperPolicy(state.agentPolicy);
}

function renderDeveloperPolicy(policy) {
  const list = $('developerPolicyList');
  if (!list) return;
  list.replaceChildren();
  for (const row of window.ORION_AGENT_PANEL.policyToRows(policy)) {
    const entry = document.createElement('div');
    entry.className = 'control-entry';
    const label = document.createElement('strong');
    label.textContent = row.label;
    const value = document.createElement('span');
    value.className = 'session-badge' + (row.enabled ? '' : ' archived');
    value.textContent = row.value;
    entry.append(label, value);
    list.appendChild(entry);
  }
}

function loadMcpPanel() {
  if (state.mcpPanel) state.mcpPanel.renderStatus(state.status);
}

async function deleteChat(chatId) {
  const chat = state.chats.find((item) => item.id === chatId);
  if (!chat) return;

  if (state.sending && state.activeChatId === chatId) {
    showToast('Aguarde a resposta terminar antes de excluir esta conversa.');
    return;
  }

  const wasActive = state.activeChatId === chatId;

  state.chats = state.chats.filter((item) =>
    item.id !== chatId &&
    Array.isArray(item.messages) &&
    item.messages.length > 0
  );

  if (wasActive) {
    const nextChat = state.chats.find((item) => item && item.archived !== true) || null;
    state.activeChatId = nextChat ? nextChat.id : null;
    state.activeAgent = 'geral';
    renderAgentSelection();
  }

  renderHistory();

  if (wasActive) {
    renderCurrentChat();
  }

  await saveHistory();

  if (wasActive) {
    setView('chat');
  }

  showToast('Conversa excluída.');
}

function formatAttachmentSize(bytes) {
  const value = Number(bytes || 0);
  if (value < 1024) return value + ' B';
  if (value < 1024 * 1024) return (value / 1024).toFixed(0) + ' KB';
  return (value / (1024 * 1024)).toFixed(1) + ' MB';
}

function renderPendingAttachments() {
  const container = $('pendingAttachments');
  if (!container) return;
  container.replaceChildren();
  const attachments = state.pendingAttachments || [];
  container.hidden = attachments.length === 0;
  for (const attachment of attachments) {
    const card = document.createElement('div');
    card.className = 'attachment-chip' + (attachment.kind === 'image' ? ' image-chip' : '');
    if (attachment.kind === 'image' && attachment.previewDataUrl) {
      const preview = document.createElement('img');
      preview.src = attachment.previewDataUrl;
      preview.alt = 'Pre-visualizacao de ' + attachment.name;
      card.appendChild(preview);
    } else {
      const icon = document.createElement('span');
      icon.className = 'attachment-file-icon';
      icon.textContent = attachment.name.toLowerCase().endsWith('.pdf') ? 'PDF' : 'ARQ';
      card.appendChild(icon);
    }
    const details = document.createElement('span');
    details.className = 'attachment-chip-details';
    const name = document.createElement('strong');
    name.textContent = attachment.name;
    const size = document.createElement('small');
    size.textContent = formatAttachmentSize(attachment.sizeBytes) + (attachment.kind === 'image' ? ' · imagem' : ' · conteúdo local');
    details.append(name, size);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'attachment-remove';
    remove.textContent = '×';
    remove.title = 'Remover anexo';
    remove.setAttribute('aria-label', 'Remover ' + attachment.name);
    remove.addEventListener('click', () => {
      state.pendingAttachments = state.pendingAttachments.filter((item) => item.id !== attachment.id);
      renderPendingAttachments();
    });
    card.append(details, remove);
    container.appendChild(card);
  }
}

async function addAttachmentResults(result) {
  const accepted = result.filter((item) => !item.error);
  const rejected = result.filter((item) => item.error);
  const knownIds = new Set(state.pendingAttachments.map((item) => item.id));
  const unique = accepted.filter((item) => {
    if (knownIds.has(item.id)) return false;
    knownIds.add(item.id);
    return true;
  });
  const room = Math.max(0, 8 - state.pendingAttachments.length);
  state.pendingAttachments.push(...unique.slice(0, room));
  renderPendingAttachments();
  if (rejected.length) showToast(rejected.map((item) => item.name + ': ' + item.error).join(' | '), 8000);
  else if (unique.length > room) showToast('O limite e de 8 anexos por mensagem.', 5000);
  else if (unique.length) {
    const hasImage = unique.some((item) => item.kind === 'image');
    showToast(hasImage
      ? 'Anexo adicionado. A imagem aparece na conversa; a leitura visual depende do modelo ativo.'
      : 'Arquivo(s) adicionado(s). O texto sera enviado ao modelo local.', 5000);
  }
}

async function selectChatAttachments() {
  $('attachmentMenu').hidden = true;
  $('attachBtn').setAttribute('aria-expanded', 'false');
  try {
    await addAttachmentResults(await window.orion.selectAttachments());
  } catch (error) {
    showToast('Nao foi possivel anexar os arquivos: ' + error.message, 7000);
  }
  messageInput.focus();
}

async function handleDroppedFiles(files) {
  try {
    const result = await window.orion.readDroppedAttachments(Array.from(files || []));
    await addAttachmentResults(result);
  } catch (error) {
    showToast('Nao foi possivel ler os arquivos arrastados: ' + error.message, 7000);
  }
}

function buildAttachmentContext(attachments) {
  const parts = [];
  let remaining = 9000;
  for (const attachment of attachments) {
    let section = '';
    if (attachment.extractedText) {
      section = 'Arquivo anexado: ' + attachment.name + '\nConteudo extraido:\n' + attachment.extractedText;
      if (attachment.notice) section += '\nAviso: ' + attachment.notice;
    } else if (attachment.kind === 'image') {
      section = 'Imagem anexada: ' + attachment.name + '. O conteudo visual nao foi transmitido ao modelo; nao descreva nem infira o que aparece na imagem sem suporte visual habilitado.';
    } else {
      section = 'Arquivo anexado: ' + attachment.name + '. ' + (attachment.notice || 'Nao foi possivel extrair texto deste arquivo.');
    }
    if (remaining <= 0) break;
    const part = section.slice(0, remaining);
    parts.push(part);
    remaining -= part.length;
  }
  return parts.length ? '[ANEXOS DA MENSAGEM]\n' + parts.join('\n\n') : '';
}

function renderAgentSelection() {
  const list = $('agentSelectionList');
  if (!list) return;
  list.replaceChildren();
  const enabledAgents = state.agents.filter((agent) => agent.enabled);
  if (!enabledAgents.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Nenhum agente ativo. Abra Gerenciar agentes para ativar um perfil.';
    list.appendChild(empty);
    return;
  }
  for (const agent of enabledAgents) {
    const card = document.createElement('article');
    card.className = 'agent-choice-card' + (agent.id === state.activeAgent ? ' selected' : '');
    const info = document.createElement('div');
    info.className = 'agent-choice-info';
    const name = document.createElement('strong');
    name.textContent = agent.name + (agent.id === state.activeAgent ? ' · em uso' : '');
    const description = document.createElement('p');
    description.textContent = agent.description || 'Agente ORION';
    info.append(name, description);
    const choose = document.createElement('button');
    choose.type = 'button';
    choose.className = 'action-button' + (agent.id === state.activeAgent ? ' secondary' : '');
    choose.textContent = agent.id === state.activeAgent ? 'Selecionado' : 'Usar agente';
    choose.disabled = agent.id === state.activeAgent;
    choose.addEventListener('click', () => handleAgentSelection(agent.id));
    card.append(info, choose);
    list.appendChild(card);
  }
}

function renderMessage(message) {
  const wrapper = document.createElement('article');
  wrapper.className = `message ${message.role === 'user' ? 'user' : 'assistant'}`;
  const avatar = document.createElement('div');
  avatar.className = 'message-avatar';
  if (message.role === 'user') {
    avatar.textContent = 'U';
    avatar.setAttribute('aria-label', 'Você');
  } else {
    const image = document.createElement('img');
    image.src = 'assets/orion-robot.gif';
    image.alt = '';
    avatar.appendChild(image);
  }
  const body = document.createElement('div');
  body.className = 'message-body';
  const heading = document.createElement('div');
  heading.className = 'message-heading';
  heading.textContent = message.role === 'user' ? 'Você' : 'ORION IA';
  const content = document.createElement('div');
  content.className = 'message-content';
  content.innerHTML = simpleMarkdown(message.content || '');
  body.append(heading, content);
  if (Array.isArray(message.attachments) && message.attachments.length) {
    const attachments = document.createElement('div');
    attachments.className = 'message-attachments';
    for (const item of message.attachments) {
      const chip = document.createElement('div');
      chip.className = 'message-attachment-chip';
      const icon = document.createElement('span');
      icon.textContent = item.kind === 'image' ? 'IMG' : (String(item.name || '').toLowerCase().endsWith('.pdf') ? 'PDF' : 'ARQ');
      const label = document.createElement('span');
      label.textContent = item.name + ' · ' + formatAttachmentSize(item.sizeBytes);
      chip.append(icon, label);
      attachments.appendChild(chip);
    }
    body.appendChild(attachments);
  }
  wrapper.append(avatar, body);
  return wrapper;
}

function renderCurrentChat() {
  const chat = activeChat();
  messagesEl.innerHTML = '';
  const hasMessages = Boolean(chat && chat.messages.length);
  welcomePanel.hidden = hasMessages;
  chatScroll.hidden = false;
  if (hasMessages) {
    for (const message of chat.messages) messagesEl.appendChild(renderMessage(message));
    requestAnimationFrame(() => { chatScroll.scrollTop = chatScroll.scrollHeight; });
  }
  $('topbarTitle').textContent = chat?.title || state.agents.find((item) => item.id === state.activeAgent)?.name || 'ORION IA';
}

function setView(view) {
  const ids = ['chatView', 'agentsView', 'modelsView', 'foldersView', 'settingsView',
    'agentView', 'sessionsView', 'developerView', 'mcpView'];
  const map = {
    chat: 'chatView', agents: 'agentsView', models: 'modelsView', folders: 'foldersView',
    settings: 'settingsView', agent: 'agentView', sessions: 'sessionsView',
    developer: 'developerView', mcp: 'mcpView'
  };
  for (const id of ids) $(id).hidden = id !== map[view];
  document.querySelectorAll('.nav-item[data-view]').forEach((button) => {
    button.classList.toggle('active', button.dataset.view === view);
  });
  const titles = {
    chat: state.agents.find((item) => item.id === state.activeAgent)?.name || 'ORION Geral',
    agents: 'Agentes', models: 'Modelos e provedores', folders: 'Pastas autorizadas',
    settings: 'Configurações', agent: 'Agente', sessions: 'Sessões',
    developer: 'Desenvolvedor', mcp: 'MCP'
  };
  $('topbarTitle').textContent = titles[view] || 'ORION IA';
  if (view === 'models' || view === 'agents') loadRuntimeCatalog(false);
  if (view === 'models') refreshStatus(false);
  if (view === 'agents') renderAgentSelection();
  if (view === 'folders') loadFolders(false);
  if (view === 'sessions') loadSessions(false);
  if (view === 'agent') loadAgentPanel(false);
  if (view === 'developer') loadDeveloperPanel();
  if (view === 'mcp') loadMcpPanel();
}
function updateStatus(status) {
  state.status = { ...state.status, ...status };
  const connected = Boolean(state.status.connected);
  const cloud = state.status.mode === 'cloud' ? state.status.activeProvider : null;
  const cloudUsable = Boolean(cloud && cloud.ready !== false);
  const online = cloud ? cloudUsable : connected;
  const starting = !connected && (state.status.starting || state.status.startState === 'starting');
  const failed = !connected && Boolean(state.status.error);
  const localStoppedForCloud = Boolean(cloud && state.status.localStoppedForCloud);
  const cloudStopping = Boolean(cloud && state.status.cloudStopping);
  const brokerConnected = Boolean(state.status.mcpConnected);
  const brokerError = state.status.brokerError;
  const brokerState = state.status.brokerState || 'indefinido';
  const brokerStarting = brokerState === 'starting';
  const brokerTools = Number(state.status.mcpCount || 0);
  const scopeCount = Array.isArray(state.status.scopes) ? state.status.scopes.length : 0;
  const toolsText = brokerConnected
    ? `Ferramentas MCP: ${brokerTools} de leitura`
    : brokerError
      ? `Ferramentas indisponíveis: ${brokerError}`
      : brokerStarting
        ? 'Ferramentas: iniciando...'
        : 'Ferramentas: indisponíveis';
  const lastExecution = state.status.lastFileExecution;
  const lastText = lastExecution && lastExecution.tool
    ? ` · última operação: ${lastExecution.tool} (${lastExecution.state || 'indefinido'})`
    : '';
  const brokerText = `Broker: ${brokerState} · ${brokerTools} ferramentas MCP · ${scopeCount} escopo(s)${lastText}`;
  const folderAccess = state.status.folderAccess || {};
  const folderCount = Number(folderAccess.count || 0);
  const activeCount = Number(folderAccess.activeCount || 0);
  const availableCount = Number(folderAccess.availableCount || 0);
  const folderText = folderCount === 0
    ? 'Pastas: nenhuma autorizada · abra Pastas para autorizar um diretório.'
    : availableCount === 0
      ? `Pastas: ${activeCount} ativa(s), porém nenhuma disponível · autorize e ative um diretório em Pastas.`
      : `Pastas: ${availableCount}/${activeCount} ativas e disponíveis de ${folderCount} autorizadas.`;
  const dot = $('statusDot');
  dot.classList.toggle('online', online);
  dot.classList.toggle('offline', !online);
  const statusBase = cloud
    ? (cloudUsable
        ? 'Nuvem: ' + cloud.name +
          (cloudStopping ? ' · desligando servidor local' : localStoppedForCloud ? ' · RAM local liberada' : '')
        : 'Nuvem: ' + cloud.name + ' · chave indisponível')
    : connected
      ? 'Servidor local conectado'
      : starting
        ? 'Iniciando servidor local...'
        : failed
          ? 'Servidor indisponível'
          : 'Servidor local desconectado';
  const brokerSuffix = brokerConnected ? '' : ' · ferramentas MCP indisponíveis';
  $('statusText').textContent = statusBase + brokerSuffix;
  if (cloud) {
    $('contextDetail').textContent = 'Provedor: ' + cloud.name;
    if ($('currentModelDetail')) $('currentModelDetail').textContent = 'Modelo: ' + cloud.modelId;
    $('mcpDetail').textContent = toolsText;
  } else {
    $('contextDetail').textContent = `Contexto: ${(state.status.context || 8192).toLocaleString('pt-BR')} tokens`;
    $('mcpDetail').textContent = toolsText;
    if ($('currentModelDetail') && state.status.model) $('currentModelDetail').textContent = 'Modelo: ' + state.status.model;
  }
  if ($('brokerDetail')) $('brokerDetail').textContent = brokerText;
  if ($('folderAuthDetail')) $('folderAuthDetail').textContent = folderText;
  if ($('reconnectBtn')) {
    $('reconnectBtn').textContent = cloud ? 'Conectar servidor local' : 'Verificar conexão';
  }
  $('connectionLabel').innerHTML = `<span class="status-dot small ${online ? 'online' : 'offline'}"></span>${cloud ? (cloudUsable ? cloud.name + ' · Nuvem' : 'Nuvem indisponível') : connected ? 'Servidor local' : starting ? 'Iniciando' : 'Desconectado'}`;
  const targetLabel = $('executionTargetLabel');
  const targetDetail = $('executionTargetDetail');
  const targetDot = $('targetDot');
  if (targetLabel) targetLabel.textContent = cloud ? (cloudUsable ? cloud.name : 'Nuvem indisponível') : 'Este dispositivo';
  if (targetDetail) {
    targetDetail.textContent = cloud
      ? `Nuvem · ${cloud.modelId || 'modelo não informado'}`
      : connected ? 'Servidor local conectado' : starting ? 'Iniciando servidor local' : 'Servidor local desconectado';
  }
  if (targetDot) {
    targetDot.classList.toggle('online', online);
    targetDot.classList.toggle('offline', !online);
  }
  const cloudTargetDetail = $('cloudTargetDetail');
  if (cloudTargetDetail) {
    cloudTargetDetail.textContent = cloud
      ? `Nuvem ativa: ${cloud.name}${cloud.modelId ? ' · ' + cloud.modelId : ''}.`
      : 'Nuvem: nenhum provedor ativo.';
  }
  const useLocalTargetBtn = $('useLocalTargetBtn');
  if (useLocalTargetBtn) useLocalTargetBtn.disabled = !cloud;
  applyFeatureFlags(state.status.features || {});
  renderModelsRuntime(state.status);
  if (state.mcpPanel && typeof state.mcpPanel.renderStatus === 'function') state.mcpPanel.renderStatus(state.status);
  if ($('shellPolicyStatus') && state.agentPolicy) {
    $('shellPolicyStatus').textContent = state.agentPolicy.allowShell
      ? 'Política permite shell; a interface ainda não expõe execução.'
      : 'Política bloqueia shell: todos os processos usam shell:false.';
  }
  if ($('appVersion') && state.status.version) $('appVersion').textContent = 'ORION IA · Versão ' + state.status.version;
  if (status.error) showToast(status.error, 7000);
}

function currentConversationId() {
  return state.activeChatId || 'default';
}

function renderFolderScope() {
  const scope = $('folderScope');
  if (!scope) return;
  const conversationId = currentConversationId();
  const active = state.folders.filter((entry) =>
    entry.state === 'active' && entry.availability === 'available' &&
    Array.isArray(entry.conversationIds) && entry.conversationIds.includes(conversationId)
  );
  scope.hidden = false;
  scope.classList.toggle('none', active.length === 0);
  scope.textContent = active.length
    ? 'Pastas ativas nesta conversa: ' + active.map((entry) => entry.name || entry.path).join(' · ')
    : 'Nenhuma pasta ativa nesta conversa · abra Pastas para autorizar ou ativar um diretório.';
}

function renderFolders() {
  const list = $('folderList');
  if (!list) return;
  const conversationId = currentConversationId();
  if (!state.folders.length) {
    list.innerHTML = '<div class="empty-state">Nenhuma pasta autorizada. Use Adicionar pastas para escolher diretórios do Windows.</div>';
    renderFolderScope();
    return;
  }
  const validIds = new Set(state.folders.map((entry) => entry.id));
  state.folderSelection = new Set([...state.folderSelection].filter((id) => validIds.has(id)));
  for (const entry of state.folders) {
    if (Array.isArray(entry.conversationIds) && entry.conversationIds.includes(conversationId)) {
      state.folderSelection.add(entry.id);
    }
  }
  list.innerHTML = state.folders.map((entry) => {
    const active = Array.isArray(entry.conversationIds) && entry.conversationIds.includes(conversationId);
    const perms = entry.permissions || {};
    return `<article class="folder-entry${entry.availability === 'available' ? '' : ' unavailable'}" data-folder-entry="${escapeHtml(entry.id)}">
      <div class="folder-entry-head">
        <strong>${escapeHtml(entry.name || entry.path)}</strong>
        <span class="folder-badge ${entry.state === 'active' ? 'active' : 'revoked'}">${entry.state === 'active' ? 'Ativa' : 'Revogada'}</span>
      </div>
      <div class="folder-entry-path">${escapeHtml(entry.path)}</div>
      <div class="folder-entry-meta">
        <span>Origem: ${escapeHtml(entry.origin || '—')}</span>
        <span>Disponibilidade: ${escapeHtml(entry.availability || '—')}</span>
        <span>Autorizada em: ${escapeHtml(entry.authorizedAt || '—')}</span>
      </div>
      <div class="folder-permissions">
        <label><input type="checkbox" data-permission="read" data-id="${escapeHtml(entry.id)}" ${perms.read ? 'checked' : ''}> Leitura</label>
        <label><input type="checkbox" data-permission="write" data-id="${escapeHtml(entry.id)}" ${perms.write ? 'checked' : ''}> Trabalho</label>
        <label><input type="checkbox" data-permission="destructive" data-id="${escapeHtml(entry.id)}" ${perms.destructive ? 'checked' : ''}> Destrutivo</label>
      </div>
      <div class="folder-entry-actions">
        <label class="folder-persist"><input type="checkbox" data-folder-select data-id="${escapeHtml(entry.id)}" ${active ? 'checked' : ''}> Nesta conversa</label>
        <button class="action-button secondary" type="button" data-folder-action="check" data-id="${escapeHtml(entry.id)}">Verificar</button>
        <button class="action-button secondary" type="button" data-folder-action="revoke" data-id="${escapeHtml(entry.id)}">Revogar</button>
      </div>
    </article>`;
  }).join('');
  renderFolderScope();
}

async function loadFolders(showMessage = false) {
  const persistToggle = $('persistFoldersToggle');
  if (persistToggle) persistToggle.checked = Boolean(state.status.folderAccess?.persistEnabled);
  try {
    state.folders = await window.orion.folders.list();
    renderFolders();
    if (showMessage) showToast(`${state.folders.length} pasta(s) autorizada(s).`);
    return state.folders;
  } catch (error) {
    showToast('Não foi possível carregar as pastas: ' + error.message, 7000);
    return [];
  }
}

async function chooseFolders() {
  if (state.folderBusy) return;
  state.folderBusy = true;
  try {
    const paths = await window.orion.folders.choose();
    if (!paths || !paths.length) return;
    const results = await window.orion.folders.authorize(paths, {
      conversationId: currentConversationId(),
      persist: Boolean($('persistFoldersToggle')?.checked),
      origin: 'user-picker'
    });
    showToast(`${results.length} pasta(s) autorizada(s) em modo leitura.`);
    await loadFolders(false);
  } catch (error) {
    showToast('Não foi possível autorizar as pastas: ' + error.message, 9000);
  } finally {
    state.folderBusy = false;
  }
}

async function activateFolders() {
  if (!state.folderSelection.size) {
    showToast('Selecione ao menos uma pasta para ativar nesta conversa.');
    return;
  }
  try {
    await window.orion.folders.activate({
      conversationId: currentConversationId(),
      ids: [...state.folderSelection]
    });
    showToast('Pastas ativadas nesta conversa.');
    await loadFolders(false);
    await refreshStatus(false);
  } catch (error) {
    showToast('Não foi possível ativar as pastas: ' + error.message, 8000);
  }
}

async function handleFolderChange(event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  if (target.hasAttribute('data-folder-select')) {
    if (target.checked) state.folderSelection.add(target.dataset.id);
    else state.folderSelection.delete(target.dataset.id);
    renderFolderScope();
    return;
  }
  if (!target.hasAttribute('data-permission')) return;
  const entry = state.folders.find((item) => item.id === target.dataset.id);
  if (!entry) return;
  if (target.dataset.permission === 'destructive' && target.checked) {
    const approved = window.confirm('Ativar operações destrutivas nesta pasta? Exige confirmação explícita para cada operação e cria cópia de recuperação antes de excluir ou substituir arquivos.');
    if (!approved) {
      target.checked = false;
      return;
    }
  }
  const permissions = {
    read: entry.permissions?.read !== false,
    write: entry.permissions?.write === true,
    destructive: entry.permissions?.destructive === true
  };
  permissions[target.dataset.permission] = target.checked;
  try {
    await window.orion.folders.setPermissions(entry.id, {
      ...permissions,
      confirmed: target.dataset.permission === 'destructive' && target.checked
    });
    showToast('Permissões atualizadas.');
    await loadFolders(false);
  } catch (error) {
    showToast('Não foi possível atualizar as permissões: ' + error.message, 8000);
    await loadFolders(false);
  }
}

async function handleFolderAction(event) {
  const button = event.target.closest('[data-folder-action]');
  if (!button) return;
  const id = button.dataset.id;
  try {
    if (button.dataset.folderAction === 'check') {
      await window.orion.folders.check(id);
      showToast('Disponibilidade verificada.');
    } else if (button.dataset.folderAction === 'revoke') {
      await window.orion.folders.revoke(id);
      showToast('Acesso revogado.');
    }
    await loadFolders(false);
  } catch (error) {
    showToast('Falha na operação da pasta: ' + error.message, 8000);
  }
}

async function submitDestructivePlan(event) {
  event.preventDefault();
  const sources = $('destructiveSources').value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!sources.length) {
    showToast('Informe ao menos um arquivo de origem.');
    return;
  }
  const operation = $('destructiveOperation').value;
  const destination = $('destructiveDestination').value.trim();
  if (operation === 'move' && !destination) {
    showToast('Informe o destino da movimentação.');
    return;
  }
  try {
    const plan = await window.orion.folders.planDestructive({
      operation,
      sources,
      destination: operation === 'move' ? destination : null,
      conversationId: currentConversationId(),
      reason: $('destructiveReason').value.trim()
    });
    state.destructivePlan = plan;
    $('destructivePlanDetail').textContent = JSON.stringify(plan, null, 2);
    $('destructiveModal').hidden = false;
  } catch (error) {
    showToast('Plano rejeitado: ' + error.message, 9000);
  }
}

async function confirmDestructivePlan() {
  const plan = state.destructivePlan;
  if (!plan) return;
  try {
    const confirmation = await window.orion.folders.confirmDestructive(plan.id, true);
    const results = await window.orion.folders.executeDestructive(confirmation.token);
    closeInternalWindow('destructive');
    state.destructivePlan = null;
    showToast(`Operação destrutiva concluída: ${results.length} arquivo(s) com cópia de recuperação.`);
    await loadFolders(false);
  } catch (error) {
    showToast('Execução bloqueada: ' + error.message, 10000);
  }
}

async function cancelDestructivePlan() {
  const plan = state.destructivePlan;
  if (plan) {
    try { await window.orion.folders.confirmDestructive(plan.id, false); } catch {}
  }
  closeInternalWindow('destructive');
  state.destructivePlan = null;
}

async function refreshStatus(showMessage = false) {
  try {
    const status = await window.orion.getStatus();
    updateStatus(status);
    if (showMessage) showToast(status.connected ? 'Servidor local conectado.' : 'Servidor ainda não está disponível.');
    return status;
  } catch (error) {
    updateStatus({ connected: false, error: error.message });
    return null;
  }
}

function showTyping() {
  const wrapper = document.createElement('div');
  wrapper.className = 'message assistant';
  wrapper.id = 'typingIndicator';
  const avatar = document.createElement('div');
  avatar.className = 'message-avatar';
  avatar.classList.add('orion-thinking');
  const image = document.createElement('img');
  image.src = 'assets/orion-robot.gif';
  image.alt = '';
  avatar.appendChild(image);
  const body = document.createElement('div');
  body.className = 'message-body';
  body.innerHTML = '<div class="message-heading">ORION IA</div><div class="typing"><span>Preparando resposta</span><span class="typing-dots"><i></i><i></i><i></i></span></div>';
  wrapper.append(avatar, body);
  messagesEl.appendChild(wrapper);
  chatScroll.hidden = false;
  welcomePanel.hidden = true;
  requestAnimationFrame(() => { chatScroll.scrollTop = chatScroll.scrollHeight; });
}

function addToolTrace(actions) {
  if (!actions || !actions.length) return;
  const trace = document.createElement('div');
  trace.className = 'tool-trace';
  const successful = actions.filter((item) => item.ok).length;
  trace.textContent = `Consultas MCP: ${successful} concluída(s) de ${actions.length}.`;
  messagesEl.appendChild(trace);
}

async function sendMessage(prefill = null) {
  if (state.sending) return;
  const content = String(prefill ?? messageInput.value).trim();
  const attachments = prefill === null ? [...state.pendingAttachments] : [];
  if (!content && !attachments.length) return;
  let chat = activeChat();
  if (!chat) chat = createChat();
  chat.agent = state.activeAgent;
  const attachmentContext = buildAttachmentContext(attachments);
  chat.messages.push({
    role: 'user',
    content,
    attachments: attachments.map(({ id, name, sizeBytes, mimeType, kind }) => ({ id, name, sizeBytes, mimeType, kind })),
    attachmentContext,
    createdAt: new Date().toISOString()
  });
  if (chat.title === 'Nova conversa' && chat.messages.length === 1) {
    const titleBase = content || attachments[0]?.name || 'Arquivos anexados';
    chat.title = titleBase.length > 38 ? titleBase.slice(0, 38) + '…' : titleBase;
  }
  chat.updatedAt = new Date().toISOString();
  state.pendingAttachments = [];
  renderPendingAttachments();
  renderHistory();
  renderCurrentChat();
  messageInput.value = '';
  autoResizeInput();
  state.sending = true;
  sendBtn.disabled = true;
  setReasoningText('Montando resposta no alvo de execução selecionado…');
  showTyping();
  await saveHistory();
  try {
    const payload = chat.messages.map((message) => ({
      role: message.role,
      content: [message.content || '', message.attachmentContext || ''].filter(Boolean).join('\n\n')
    }));
    const result = await window.orion.sendMessage(payload, state.activeAgent, state.effort, state.activeChatId);
    const indicator = $('typingIndicator');
    if (indicator) indicator.remove();
    chat.messages.push({ role: 'assistant', content: result.reply || 'Não recebi texto do modelo.', createdAt: new Date().toISOString(), toolActions: result.toolActions || [] });
    renderCurrentChat();
    addToolTrace(result.toolActions || []);
    chat.updatedAt = new Date().toISOString();
    await saveHistory();
  } catch (error) {
    const indicator = $('typingIndicator');
    if (indicator) indicator.remove();
    chat.messages.push({ role: 'assistant', content: 'Não consegui concluir a solicitação.\n\n' + error.message + '\n\nConfira o estado do servidor e o arquivo de log em 13-LOGS.', createdAt: new Date().toISOString() });
    renderCurrentChat();
    await saveHistory();
  } finally {
    state.sending = false;
    sendBtn.disabled = false;
    setReasoningText('Sem atividade em andamento.');
    messageInput.focus();
    refreshStatus(false);
  }
}

function autoResizeInput() {
  messageInput.style.height = 'auto';
  messageInput.style.height = `${Math.min(messageInput.scrollHeight, 180)}px`;
}

function showToolApproval(request) {
  state.pendingApprovalId = request.id;
  $('toolModalDescription').textContent = `O modelo pediu para executar a ferramenta ${request.tool}. Ela está marcada pelo servidor como somente leitura.`;
  $('toolArgs').textContent = JSON.stringify(request.args || {}, null, 2);
  toolModal.hidden = false;
  $('allowToolBtn').focus();
}

async function decideTool(approved) {
  if (!state.pendingApprovalId) return;
  const id = state.pendingApprovalId;
  state.pendingApprovalId = null;
  toolModal.hidden = true;
  await window.orion.decideTool(id, approved);
  if (approved) showToast('Consulta de leitura autorizada.');
  else showToast('Consulta não autorizada.');
}


function formatModelSize(bytes) {
  const gb = Number(bytes || 0) / (1024 ** 3);
  return gb.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' GB';
}

const CLOUD_KEY_PREFIXES = [
  { prefix: 'nvapi-', providerId: 'nvidia' },
  { prefix: 'gsk_', providerId: 'groq' },
  { prefix: 'AIza', providerId: 'gemini' },
  { prefix: 'sk-or-v1-', providerId: 'openrouter' }
];

function detectCloudProviderLocally(apiKey) {
  const key = String(apiKey || '').trim();
  if (!key) return null;
  for (const rule of CLOUD_KEY_PREFIXES) {
    if (key.startsWith(rule.prefix)) return state.cloud.providers.find((item) => item.id === rule.providerId) || null;
  }
  return null;
}

function cloudProviderById(providerId) {
  return state.cloud.providers.find((item) => item.id === providerId) || null;
}

function applyCloudState(cloud) {
  if (!cloud || typeof cloud !== 'object' || !Array.isArray(cloud.providers)) return;
  state.cloud = {
    providers: cloud.providers,
    active: cloud.active && typeof cloud.active === 'object' ? cloud.active : null,
    encryptionAvailable: Boolean(cloud.encryptionAvailable),
    storage: cloud.storage === 'safeStorage' ? 'safeStorage' : 'session-only',
    loaded: true
  };
  renderCloudProviders();
}

function formatCloudDate(value) {
  if (!value) return 'nunca';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'nunca' : date.toLocaleString('pt-BR');
}

function populateCloudProviderSelect() {
  const select = $('cloudProviderSelect');
  if (!select) return;
  const current = select.value;
  const providers = state.cloud.providers;
  if (select.options.length !== providers.length) {
    select.replaceChildren();
    for (const provider of providers) {
      const option = document.createElement('option');
      option.value = provider.id;
      option.textContent = provider.name + (provider.id === 'nvidia' ? ' · principal' : '');
      select.appendChild(option);
    }
  }
  const preferred = providers.some((item) => item.id === current)
    ? current
    : providers.find((item) => item.id === 'nvidia')?.id || providers[0]?.id || '';
  select.value = preferred;
  populateCloudForm(preferred);
}

function populateCloudForm(providerId, reset = false) {
  const provider = cloudProviderById(providerId);
  if (!provider) return;
  const select = $('cloudProviderSelect');
  if (select && select.value !== provider.id) select.value = provider.id;
  const changedProvider = state.cloudFormProviderId !== provider.id;
  const baseUrl = $('cloudBaseUrl');
  if (baseUrl) {
    if (reset || changedProvider || !baseUrl.value) {
      baseUrl.value = provider.baseUrl || provider.defaultBaseUrl || '';
    }
    baseUrl.placeholder = provider.defaultBaseUrl || 'https://seu-provedor.com/v1';
  }
  const accountId = $('cloudAccountId');
  if (accountId && (reset || changedProvider)) accountId.value = provider.accountId || '';
  const accountRow = $('cloudAccountRow');
  if (accountRow) accountRow.hidden = !provider.requiresAccountId;
  state.cloudFormProviderId = provider.id;
  const key = $('cloudApiKey');
  if (key) {
    key.placeholder = provider.hasKey
      ? 'Chave salva: ' + provider.maskedKey + '. Informe outra para substituir.'
      : provider.keyPrefixes[0] ? provider.keyPrefixes[0] + '...' : 'Cole a chave do provedor';
  }
  const status = $('cloudFormStatus');
  if (status && !state.cloudBusy) {
    status.textContent = provider.hasKey
      ? 'Chave ' + provider.maskedKey + ' salva em ' + formatCloudDate(provider.lastValidatedAt) + '.'
      : 'A validação consulta /models antes de salvar a chave.';
  }
  updateCloudDetectionHint();
}

function updateCloudDetectionHint() {
  const hint = $('cloudDetectionHint');
  const input = $('cloudApiKey');
  if (!hint || !input) return;
  const detected = detectCloudProviderLocally(input.value);
  if (detected) {
    hint.textContent = 'Chave reconhecida: ' + detected.name + '. Provedor ajustado automaticamente.';
    hint.classList.add('detected');
  } else {
    hint.textContent = input.value.trim()
      ? 'Prefixo não reconhecido. Escolha o provedor e, se necessário, ajuste a URL base.'
      : 'Cole a chave para detectar o provedor automaticamente.';
    hint.classList.remove('detected');
  }
}

function handleCloudKeyInput() {
  const input = $('cloudApiKey');
  if (!input) return;
  const detected = detectCloudProviderLocally(input.value);
  if (detected && $('cloudProviderSelect').value !== detected.id) {
    populateCloudForm(detected.id, true);
  } else {
    updateCloudDetectionHint();
  }
}

function setCloudBusy(busy, message = '') {
  state.cloudBusy = busy;
  const save = $('cloudSaveBtn');
  if (save) {
    save.disabled = busy;
    save.textContent = busy ? 'Validando...' : 'Validar e salvar chave';
  }
  const status = $('cloudFormStatus');
  if (status && message) status.textContent = message;
}

function finishCloudAction() {
  const notice = $('cloudFormStatus')?.textContent || '';
  setCloudBusy(false);
  renderCloudProviders();
  if (notice && $('cloudFormStatus')) $('cloudFormStatus').textContent = notice;
}

function renderCloudProviders() {
  const list = $('cloudProviderList');
  if (!list) return;
  const badge = $('cloudStorageBadge');
  if (badge) {
    badge.classList.remove('secure', 'session');
    if (!state.cloud.loaded) {
      badge.textContent = 'Verificando cofre';
    } else if (state.cloud.encryptionAvailable) {
      badge.textContent = 'Chaves no cofre do sistema';
      badge.classList.add('secure');
    } else {
      badge.textContent = 'Chaves apenas nesta sessão';
      badge.classList.add('session');
    }
  }

  const summary = $('cloudActiveSummary');
  if (summary) {
    summary.replaceChildren();
    summary.classList.toggle('active', Boolean(state.cloud.active));
    if (state.cloud.active) {
      const active = state.cloud.active;
      const text = document.createElement('span');
      text.append('Em uso na nuvem: ');
      const strong = document.createElement('strong');
      strong.textContent = active.providerName + ' · ' + active.modelId;
      text.appendChild(strong);
      if (active.ready === false) text.appendChild(document.createTextNode(' — chave indisponível; salve a chave novamente.'));
      const localButton = document.createElement('button');
      localButton.type = 'button';
      localButton.className = 'action-button secondary';
      localButton.style.marginLeft = '10px';
      localButton.textContent = 'Voltar ao modelo local';
      localButton.addEventListener('click', useLocalCloudModel);
      summary.append(text, localButton);
    } else {
      summary.textContent = 'Nenhum provedor na nuvem ativo. O modelo local continua em uso.';
    }
  }

  populateCloudProviderSelect();
  list.replaceChildren();
  if (!state.cloud.providers.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = state.cloud.loaded ? 'Nenhum provedor disponível.' : 'Carregando provedores...';
    list.appendChild(empty);
    return;
  }

  for (const provider of state.cloud.providers) {
    const card = document.createElement('div');
    card.className = 'cloud-provider-card';
    if (provider.id === 'nvidia') card.classList.add('primary');
    if (state.cloud.active?.providerId === provider.id) card.classList.add('active');

    const head = document.createElement('div');
    head.className = 'cloud-provider-head';
    const title = document.createElement('div');
    title.className = 'cloud-provider-title';
    const name = document.createElement('strong');
    name.textContent = provider.name;
    const endpoint = document.createElement('small');
    endpoint.textContent = provider.baseUrl || provider.defaultBaseUrl || 'URL base personalizada';
    title.append(name, endpoint);
    const tags = document.createElement('div');
    tags.className = 'cloud-provider-tags';
    if (provider.id === 'nvidia') tags.appendChild(cloudTag('Principal', 'primary'));
    if (provider.hasKey) tags.appendChild(cloudTag(provider.sessionOnly ? 'Somente sessão' : 'Chave salva', 'ready'));
    else tags.appendChild(cloudTag('Sem chave'));
    if (state.cloud.active?.providerId === provider.id) tags.appendChild(cloudTag('Ativo', 'primary'));
    head.append(title, tags);

    const meta = document.createElement('div');
    meta.className = 'cloud-provider-meta';
    if (provider.hasKey) {
      const keyLine = document.createElement('span');
      keyLine.className = 'cloud-provider-key';
      keyLine.textContent = provider.maskedKey;
      meta.appendChild(keyLine);
    } else {
      const noKey = document.createElement('span');
      noKey.textContent = 'Nenhuma chave salva.';
      meta.appendChild(noKey);
    }
    if (provider.requiresAccountId && provider.accountId) {
      const account = document.createElement('span');
      account.textContent = 'Conta: ' + provider.accountId.slice(0, 6) + '…' + provider.accountId.slice(-4);
      meta.appendChild(account);
    }
    if (provider.models.length) {
      const count = document.createElement('span');
      count.textContent = provider.models.length + ' modelo(s) · validado em ' + formatCloudDate(provider.lastValidatedAt);
      meta.appendChild(count);
    }

    const modelSelect = document.createElement('select');
    modelSelect.className = 'cloud-model-select';
    modelSelect.setAttribute('aria-label', 'Modelo de ' + provider.name);
    if (provider.models.length) {
      for (const modelId of provider.models) {
        const option = document.createElement('option');
        option.value = modelId;
        option.textContent = modelId;
        modelSelect.appendChild(option);
      }
      if (state.cloud.active?.providerId === provider.id) modelSelect.value = state.cloud.active.modelId;
    } else {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = provider.hasKey ? 'Atualize os modelos deste provedor' : 'Salve a chave para listar modelos';
      modelSelect.appendChild(option);
      modelSelect.disabled = true;
    }

    const actions = document.createElement('div');
    actions.className = 'cloud-provider-actions';
    const activate = document.createElement('button');
    activate.type = 'button';
    activate.className = 'action-button';
    activate.textContent = state.cloud.active?.providerId === provider.id ? 'Usar este modelo' : 'Ativar na nuvem';
    activate.disabled = state.cloudBusy || !provider.hasKey || !provider.models.length;
    activate.addEventListener('click', () => activateCloudProvider(provider.id, modelSelect.value));

    const refresh = document.createElement('button');
    refresh.type = 'button';
    refresh.className = 'action-button secondary';
    refresh.textContent = 'Atualizar modelos';
    refresh.disabled = state.cloudBusy || !provider.hasKey;
    refresh.addEventListener('click', () => refreshCloudProvider(provider.id));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'action-button secondary';
    remove.textContent = 'Remover chave';
    remove.disabled = state.cloudBusy || !provider.hasKey;
    remove.addEventListener('click', () => removeCloudProvider(provider.id));

    actions.append(activate, refresh, remove);
    card.append(head, meta, modelSelect, actions);
    list.appendChild(card);
  }
}

function cloudTag(text, kind = '') {
  const tag = document.createElement('span');
  tag.className = 'cloud-tag' + (kind ? ' ' + kind : '');
  tag.textContent = text;
  return tag;
}

async function saveCloudProvider(event) {
  event.preventDefault();
  if (state.cloudBusy) return;
  const provider = cloudProviderById($('cloudProviderSelect').value);
  if (!provider) return;
  const apiKey = $('cloudApiKey').value.trim();
  if (!apiKey) {
    $('cloudFormStatus').textContent = 'Informe a chave API que será validada e protegida.';
    $('cloudApiKey').focus();
    return;
  }
  const detected = detectCloudProviderLocally(apiKey);
  if (detected && detected.id !== provider.id) {
    $('cloudFormStatus').textContent = 'Esta chave pertence a ' + detected.name + '. O provedor foi ajustado; salve novamente.';
    populateCloudForm(detected.id, true);
    return;
  }
  setCloudBusy(true, 'Consultando /models e protegendo a chave...');
  try {
    const cloud = await window.orion.saveCloudProvider({
      providerId: provider.id,
      apiKey,
      baseUrl: $('cloudBaseUrl').value.trim(),
      accountId: $('cloudAccountId').value.trim()
    });
    $('cloudApiKey').value = '';
    $('cloudApiKey').type = 'password';
    $('cloudKeyVisibilityBtn').textContent = 'Mostrar';
    applyCloudState(cloud);
    renderModelsPanel();
    await refreshStatus(false);
    const updated = cloudProviderById(provider.id);
    $('cloudFormStatus').textContent = 'Chave validada. ' + (updated?.models.length || 0) + ' modelo(s) disponível(is).';
    showToast(provider.name + ' validado. Selecione um modelo na nuvem.', 5000);
  } catch (error) {
    $('cloudFormStatus').textContent = error.message;
    showToast('Não foi possível validar o provedor: ' + error.message, 9000);
  } finally {
    finishCloudAction();
  }
}

async function refreshCloudProvider(providerId) {
  if (state.cloudBusy) return;
  const provider = cloudProviderById(providerId);
  if (!provider) return;
  setCloudBusy(true, 'Atualizando modelos de ' + provider.name + '...');
  try {
    const cloud = await window.orion.refreshCloudProvider(providerId);
    applyCloudState(cloud);
    renderModelsPanel();
    const updated = cloudProviderById(providerId);
    $('cloudFormStatus').textContent = 'Modelos atualizados: ' + (updated?.models.length || 0) + '.';
    showToast(provider.name + ': ' + (updated?.models.length || 0) + ' modelo(s) disponível(is).', 5000);
  } catch (error) {
    $('cloudFormStatus').textContent = error.message;
    showToast('Falha ao atualizar modelos: ' + error.message, 8000);
  } finally {
    finishCloudAction();
  }
}

async function activateCloudProvider(providerId, modelId) {
  if (state.cloudBusy) return;
  const provider = cloudProviderById(providerId);
  if (!provider || !modelId) return;
  setCloudBusy(true, 'Ativando ' + provider.name + ' · ' + modelId + '...');
  try {
    const cloud = await window.orion.selectCloudModel(providerId, modelId);
    applyCloudState(cloud);
    renderModelsPanel();
    await refreshStatus(false);
    $('cloudFormStatus').textContent = 'Modelo na nuvem ativo: ' + provider.name + ' · ' + modelId + '. Servidor local desligado para liberar RAM.';
    showToast('Conversa roteada para ' + provider.name + ' · ' + modelId + '. RAM local liberada.', 6000);
  } catch (error) {
    $('cloudFormStatus').textContent = error.message;
    showToast('Não foi possível ativar o modelo na nuvem: ' + error.message, 8000);
  } finally {
    finishCloudAction();
  }
}

async function useLocalCloudModel() {
  if (state.cloudBusy) return;
  setCloudBusy(true, 'Restaurando o modelo local...');
  try {
    const cloud = await window.orion.useLocalCloudModel();
    applyCloudState(cloud);
    renderModelsPanel();
    await refreshStatus(false);
    $('cloudFormStatus').textContent = 'Modelo local restaurado. Iniciando o servidor local...';
    showToast('Conversa roteada novamente para o modelo local. Iniciando servidor.', 5000);
  } catch (error) {
    $('cloudFormStatus').textContent = error.message;
    showToast('Falha ao restaurar o modelo local: ' + error.message, 7000);
  } finally {
    finishCloudAction();
  }
}

async function removeCloudProvider(providerId) {
  if (state.cloudBusy) return;
  const provider = cloudProviderById(providerId);
  if (!provider) return;
  if (!window.confirm('Remover a chave e os modelos salvos de ' + provider.name + '?')) return;
  setCloudBusy(true, 'Removendo ' + provider.name + '...');
  try {
    const cloud = await window.orion.removeCloudProvider(providerId);
    applyCloudState(cloud);
    renderModelsPanel();
    await refreshStatus(false);
    $('cloudFormStatus').textContent = 'Provedor removido.';
    showToast('Chave de ' + provider.name + ' removida do ORION.', 5000);
  } catch (error) {
    $('cloudFormStatus').textContent = error.message;
    showToast('Falha ao remover o provedor: ' + error.message, 7000);
  } finally {
    finishCloudAction();
  }
}

function renderRuntimeSelectors() {
  const enabled = state.agents.filter((item) => item.enabled);
  if (!enabled.some((item) => item.id === state.activeAgent)) {
    state.activeAgent = enabled.find((item) => item.id === 'geral')?.id || enabled[0]?.id || 'geral';
  }
  if (state.models.length && !state.models.some((item) => item.id === state.selectedModelId)) {
    state.selectedModelId = state.models[0].id;
  }
  const effortControl = $('effortSettingsSelect');
  if (effortControl) effortControl.value = state.effort;
  renderAgentSelection();
  renderModelsPanel();
  if (state.modelsPanel && typeof state.modelsPanel.renderLibrary === 'function') {
    state.modelsPanel.renderLibrary(state.models, state.selectedModelId, state.modelsPanel.query());
  }
}

function renderModelsRuntime(status = state.status) {
  const panel = state.modelsPanel;
  if (!panel) return;
  panel.renderInstances(status);
  panel.renderApi(status);
  panel.renderEngine(status);
  panel.renderDirectory(status);
}

function renderModelsPanel() {
  renderCloudProviders();
  const list = $('modelCatalogList');
  if (!list) return;
  const cloudActive = Boolean(state.cloud.active);
  list.replaceChildren();
  if (!state.models.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Nenhum arquivo GGUF encontrado no diretório de modelos deste perfil.';
    list.appendChild(empty);
    return;
  }

  for (const model of state.models) {
    const card = document.createElement('div');
    card.className = 'model-catalog-card';
    const info = document.createElement('div');
    info.className = 'model-catalog-info';
    const name = document.createElement('strong');
    name.textContent = model.name;
    const pathText = document.createElement('small');
    pathText.textContent = model.id + ' · ' + formatModelSize(model.sizeBytes);
    info.append(name, pathText);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'action-button secondary';
    const selected = !cloudActive && model.id === state.selectedModelId;
    button.textContent = selected ? 'Em uso' : 'Usar modelo';
    button.disabled = selected || state.modelSwitching;
    button.addEventListener('click', async () => {
      await handleModelSelection(model.id);
    });
    card.append(info, button);
    if (selected) card.classList.add('selected');
    list.appendChild(card);
  }
}

async function loadRuntimeCatalog(showNotice = false) {
  try {
    const [modelData, agents, cloud] = await Promise.all([
      window.orion.getModels(),
      window.orion.getAgents(),
      window.orion.getCloudProviders().catch(() => null)
    ]);
    state.models = Array.isArray(modelData.models) ? modelData.models : [];
    state.agents = Array.isArray(agents) ? agents : [];
    state.selectedModelId = modelData.selectedModelId || state.settings.selectedModelId || state.selectedModelId;
    state.activeAgent = activeChat()?.agent || state.activeAgent || state.settings.selectedAgentId || 'geral';
    state.effort = state.settings.effort || state.effort || 'equilibrado';
    if (cloud) applyCloudState(cloud);
    renderRuntimeSelectors();
    renderModelsPanel();
    renderAgentSelection();
    if (showNotice) showToast(state.models.length + ' modelo(s) GGUF detectado(s).');
  } catch (error) {
    showToast('Falha ao carregar agentes e modelos: ' + error.message, 7000);
  }
}

async function persistRuntimePreferences() {
  const settings = await window.orion.saveSettings({
    fontScale: Number(state.settings.fontScale || 1.125),
    highContrast: Boolean(state.settings.highContrast),
    surfaceTone: state.settings.surfaceTone || 'deep',
    sidebarMode: state.settings.sidebarMode || 'expanded',
    selectedAgentId: state.activeAgent,
    effort: state.effort,
    autoRenameOnBranch: state.settings.autoRenameOnBranch === true,
    allowParallel: state.settings.allowParallel === true,
    diffLayout: ['unified', 'side-by-side'].includes(state.settings.diffLayout) ? state.settings.diffLayout : 'unified'
  });
  state.settings = settings;
}

async function loadCloudState() {
  try {
    applyCloudState(await window.orion.getCloudProviders());
  } catch (error) {
    showToast('Falha ao consultar provedores na nuvem: ' + error.message, 7000);
  }
}

async function handleModelSelection(requestedModelId = state.selectedModelId) {
  if (state.modelSwitching || !requestedModelId) return;
  const previous = state.selectedModelId;
  const requested = requestedModelId;
  if (requested === previous && !state.cloud.active) return;
  state.modelSwitching = true;
  $('sendBtn').disabled = true;
  showToast('Carregando o modelo selecionado. Modelos maiores podem levar mais tempo...', 7000);
  let succeeded = false;
  try {
    const result = await window.orion.selectModel(requested);
    state.selectedModelId = result.selectedModelId;
    state.models = Array.isArray(result.models) ? result.models : state.models;
    state.settings.selectedModelId = state.selectedModelId;
    await loadCloudState();
    renderRuntimeSelectors();
    await refreshStatus(false);
    showToast('Modelo carregado: ' + (state.models.find((item) => item.id === state.selectedModelId)?.name || state.selectedModelId), 5000);
    succeeded = true;
    return true;
  } catch (error) {
    state.selectedModelId = previous;
    await loadCloudState();
    renderRuntimeSelectors();
    await refreshStatus(false);
    showToast('Nao foi possivel trocar o modelo: ' + error.message, 9000);
    return succeeded;
  } finally {
    state.modelSwitching = false;
    $('sendBtn').disabled = state.sending;
    renderModelsPanel();
  }
}

async function handleAgentSelection(agentId) {
  const agent = state.agents.find((item) => item.id === agentId && item.enabled);
  if (!agent) return;
  state.activeAgent = agent.id;
  const chat = activeChat();
  if (chat) {
    chat.agent = state.activeAgent;
    await saveHistory();
  }
  try {
    await persistRuntimePreferences();
    renderAgentSelection();
    showToast('Agente ativo: ' + agent.name);
  } catch (error) {
    showToast('Falha ao salvar agente: ' + error.message, 6000);
  }
}

async function handleEffortChange() {
  state.effort = $('effortSettingsSelect').value || 'equilibrado';
  try {
    await persistRuntimePreferences();
    const labels = { leve: 'Leve', equilibrado: 'Equilibrado', forte: 'Forte', maximo: 'Maximo' };
    showToast('Nivel de esforco: ' + labels[state.effort]);
  } catch (error) {
    showToast('Falha ao salvar nivel de esforco: ' + error.message, 6000);
  }
}

function resetAgentForm() {
  state.editingAgentId = null;
  $('agentFormId').value = '';
  $('agentName').value = '';
  $('agentDescription').value = '';
  $('agentInstructions').value = '';
  $('agentEnabled').checked = true;
  $('agentFormTitle').textContent = 'Novo agente';
}

function fillAgentForm(agent) {
  state.editingAgentId = agent.id;
  $('agentFormId').value = agent.id;
  $('agentName').value = agent.name;
  $('agentDescription').value = agent.description || '';
  $('agentInstructions').value = agent.instructions;
  $('agentEnabled').checked = Boolean(agent.enabled);
  $('agentFormTitle').textContent = 'Editar agente: ' + agent.name;
  $('agentName').focus();
}

function renderAgentManagerList() {
  const list = $('agentList');
  if (!list) return;
  list.replaceChildren();
  for (const agent of state.agents) {
    const row = document.createElement('div');
    row.className = 'agent-manager-row';
    const info = document.createElement('div');
    info.className = 'agent-manager-info';
    const title = document.createElement('strong');
    title.textContent = agent.name + (agent.builtIn ? ' · padrao' : '');
    const description = document.createElement('small');
    description.textContent = agent.description || 'Sem descricao';
    const status = document.createElement('small');
    status.textContent = agent.enabled ? 'Ativo' : 'Desativado';
    status.className = agent.enabled ? 'agent-enabled' : 'agent-disabled';
    info.append(title, description, status);

    const actions = document.createElement('div');
    actions.className = 'agent-manager-actions';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'action-button secondary';
    edit.textContent = 'Editar';
    edit.addEventListener('click', () => fillAgentForm(agent));
    actions.appendChild(edit);

    if (!agent.builtIn) {
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'action-button secondary';
      toggle.textContent = agent.enabled ? 'Desativar' : 'Ativar';
      toggle.addEventListener('click', async () => {
        try {
          state.agents = await window.orion.saveAgent({ ...agent, enabled: !agent.enabled });
          if (agent.enabled && state.activeAgent === agent.id) {
            state.activeAgent = 'geral';
            const chat = activeChat();
            if (chat) chat.agent = 'geral';
            await persistRuntimePreferences();
            await saveHistory();
          }
          renderAgentManagerList();
          renderRuntimeSelectors();
          showToast(agent.enabled ? 'Agente desativado.' : 'Agente ativado.');
        } catch (error) {
          showToast('Nao foi possivel alterar o agente: ' + error.message, 6000);
        }
      });
      actions.appendChild(toggle);

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'action-button agent-delete';
      remove.textContent = 'Excluir';
      remove.addEventListener('click', async () => {
        if (!window.confirm('Excluir o agente ' + agent.name + '?')) return;
        try {
          state.agents = await window.orion.deleteAgent(agent.id);
          if (state.activeAgent === agent.id) {
            state.activeAgent = 'geral';
            const chat = activeChat();
            if (chat) chat.agent = 'geral';
          }
          await persistRuntimePreferences();
          await saveHistory();
          renderAgentManagerList();
          renderRuntimeSelectors();
          showToast('Agente excluido.');
        } catch (error) {
          showToast('Nao foi possivel excluir o agente: ' + error.message, 6000);
        }
      });
      actions.appendChild(remove);
    }

    row.append(info, actions);
    list.appendChild(row);
  }
}

async function openAgentManager() {
  await loadRuntimeCatalog(false);
  resetAgentForm();
  renderAgentManagerList();
  $('agentManagerModal').hidden = false;
  $('agentName').focus();
}

function closeAgentManager() {
  $('agentManagerModal').hidden = true;
  resetAgentForm();
}

async function saveAgentFromForm(event) {
  event.preventDefault();
  const input = {
    id: $('agentFormId').value || undefined,
    name: $('agentName').value,
    description: $('agentDescription').value,
    instructions: $('agentInstructions').value,
    enabled: $('agentEnabled').checked
  };
  try {
    state.agents = await window.orion.saveAgent(input);
    renderAgentManagerList();
    renderRuntimeSelectors();
    resetAgentForm();
    showToast('Agente salvo no disco D:.');
  } catch (error) {
    showToast('Nao foi possivel salvar o agente: ' + error.message, 7000);
  }
}

async function applySettings() {
  const settings = await window.orion.getSettings();
  state.settings = settings;
  state.activeAgent = settings.selectedAgentId || 'geral';
  state.effort = settings.effort || 'equilibrado';
  state.selectedModelId = settings.selectedModelId || state.selectedModelId;
  document.documentElement.style.setProperty('--font-scale', String(settings.fontScale || 1.125));
  document.documentElement.style.fontSize = `${16 * (settings.fontScale || 1.125)}px`;
  appShell.classList.toggle('high-contrast', Boolean(settings.highContrast));
  appShell.dataset.surface = ['deep', 'graphite'].includes(settings.surfaceTone) ? settings.surfaceTone : 'deep';
  appShell.dataset.sidebarMode = ['expanded', 'compact'].includes(settings.sidebarMode) ? settings.sidebarMode : 'expanded';
  $('fontScaleSelect').value = String(settings.fontScale || 1.125);
  $('contrastToggle').checked = Boolean(settings.highContrast);
  $('surfaceToneSelect').value = appShell.dataset.surface;
  $('sidebarModeSelect').value = appShell.dataset.sidebarMode;
  $('effortSettingsSelect').value = state.effort;
  if ($('autoRenameBranchToggle')) $('autoRenameBranchToggle').checked = settings.autoRenameOnBranch === true;
  if ($('parallelToggle')) $('parallelToggle').checked = settings.allowParallel === true;
  if ($('diffLayoutSelect')) {
    $('diffLayoutSelect').value = ['unified', 'side-by-side'].includes(settings.diffLayout) ? settings.diffLayout : 'unified';
  }
  syncSidebarToggle();
  if (state.agentPanel) applyFeatureFlags(state.status.features || {});
}

function syncSidebarToggle() {
  const button = $('sidebarToggleBtn');
  if (!button) return;
  const compact = appShell.dataset.sidebarMode === 'compact';
  button.setAttribute('aria-expanded', String(!compact));
  button.setAttribute('aria-label', compact ? 'Expandir barra lateral' : 'Recolher barra lateral');
  button.textContent = compact ? '›' : '‹';
}

async function saveSettingsFromUi() {
  const layout = ['unified', 'side-by-side'].includes($('diffLayoutSelect')?.value)
    ? $('diffLayoutSelect').value : 'unified';
  const settings = await window.orion.saveSettings({
    fontScale: Number($('fontScaleSelect').value),
    highContrast: $('contrastToggle').checked,
    surfaceTone: $('surfaceToneSelect').value,
    sidebarMode: $('sidebarModeSelect').value,
    selectedAgentId: state.activeAgent,
    effort: state.effort,
    autoRenameOnBranch: $('autoRenameBranchToggle')?.checked === true,
    allowParallel: $('parallelToggle')?.checked === true,
    diffLayout: layout
  });
  state.settings = settings;
  document.documentElement.style.setProperty('--font-scale', String(settings.fontScale));
  document.documentElement.style.fontSize = `${16 * settings.fontScale}px`;
  appShell.classList.toggle('high-contrast', settings.highContrast);
  appShell.dataset.surface = ['deep', 'graphite'].includes(settings.surfaceTone) ? settings.surfaceTone : 'deep';
  appShell.dataset.sidebarMode = ['expanded', 'compact'].includes(settings.sidebarMode) ? settings.sidebarMode : 'expanded';
  syncSidebarToggle();
  if (state.agentPanel) applyFeatureFlags(state.status.features || {});
  if (state.diffController) state.diffController.paint();
  showToast('Preferências de leitura salvas no disco D:.');
}

// Fechamento centralizado das janelas internas. Cada tipo preserva o comportamento
// específico do componente (painel, modal de agentes, aprovação de ferramenta ou menu).
function closeInternalWindow(target, options = {}) {
  switch (target) {
    case 'panel':
      setView('chat');
      if (messageInput && !messageInput.disabled) messageInput.focus();
      return true;
    case 'project':
      if (state.projectModal && state.projectModal.isOpen()) {
        state.projectModal.close();
        return true;
      }
      return false;
    case 'agentManager':
      closeAgentManager();
      return true;
    case 'toolApproval':
      if (!toolModal.hidden) {
        decideTool(Boolean(options.approved));
        return true;
      }
      return false;
    case 'destructive':
      $('destructiveModal').hidden = true;
      return true;
    case 'attachmentMenu':
      $('attachmentMenu').hidden = true;
      $('attachBtn').setAttribute('aria-expanded', 'false');
      return true;
    default:
      return false;
  }
}

function wireEvents() {
  $('newChatBtn').addEventListener('click', () => createChat());

  if (window.ORION_PROJECT_MODAL && typeof window.ORION_PROJECT_MODAL.createProjectModalController === 'function') {
    state.projectModal = window.ORION_PROJECT_MODAL.createProjectModalController({
      bridge: window.orion,
      elements: {
        backdrop: $('projectModal'),
        name: $('projectName'),
        objective: $('projectObjective'),
        workspacePath: $('projectWorkspacePath'),
        error: $('projectModalError'),
        submit: $('submitProjectBtn'),
        cancel: $('cancelProjectBtn'),
        chooseFolder: $('chooseProjectFolderBtn')
      },
      conversationId: () => currentConversationId(),
      notify: showToast,
      onCreated: (project) => {
        if (!project || !project.projectId) return;
        state.projects = [project, ...state.projects.filter((item) => item.projectId !== project.projectId)].slice(0, 40);
        renderProjects();
      }
    });
  }

  if (window.ORION_SESSION_PANEL && typeof window.ORION_SESSION_PANEL.createSessionPanelController === 'function') {
    state.sessionPanel = window.ORION_SESSION_PANEL.createSessionPanelController({
      bridge: window.orion,
      elements: {
        list: $('sessionList'),
        status: $('sessionStatus'),
        renameInput: $('sessionRenameInput')
      },
      notify: showToast,
      onChanged: () => syncHistoryAfterSessionChange()
    });
  }

  if (window.ORION_AGENT_PANEL && typeof window.ORION_AGENT_PANEL.createAgentPanelController === 'function') {
    state.agentPanel = window.ORION_AGENT_PANEL.createAgentPanelController({
      bridge: window.orion,
      elements: {
        modelSelect: $('agentModelSelect'),
        modelStatus: $('agentModelStatus'),
        policyList: $('agentPolicyList'),
        policyStatus: $('agentPolicyStatus'),
        visionToggle: $('visionToggle'),
        webSearchToggle: $('webSearchToggle'),
        crossSessionToggle: $('crossSessionToggle'),
        browserDataToggle: $('browserDataToggle'),
        allowedSitesInput: $('allowedSitesInput'),
        parallelToggle: $('parallelToggle'),
        confirmToggle: $('confirmToolsToggle'),
        planInput: $('agentPlanInput'),
        planButton: $('agentPlanBtn'),
        planOutput: $('agentPlanOutput'),
        planStatus: $('agentPlanStatus')
      },
      getSettings: () => state.settings,
      getFeatures: () => state.features,
      notify: showToast
    });
  }

  if (window.ORION_MODELS_PANEL && typeof window.ORION_MODELS_PANEL.createModelsPanelController === 'function' && window.orion.models) {
    state.modelsPanel = window.ORION_MODELS_PANEL.createModelsPanelController({
      bridge: {
        selectModel: async (modelId) => handleModelSelection(modelId),
        models: window.orion.models,
        useLocalCloudModel: () => window.orion.useLocalCloudModel()
      },
      elements: {
        library: $('library'),
        libraryStatus: $('libraryStatus'),
        libraryFilter: $('libraryFilter'),
        remoteSearchInput: $('remoteSearchInput'),
        remoteSearchBtn: $('remoteSearchBtn'),
        modelDownloadBtn: $('modelDownloadBtn'),
        instances: $('instances'),
        instanceState: $('instanceState'),
        instanceCountInput: $('instanceCountInput'),
        hotSwapToggle: $('hotSwapToggle'),
        unloadBtn: $('unloadBtn'),
        apiState: $('apiState'),
        apiBaseUrl: $('apiBaseUrl'),
        apiPort: $('apiPort'),
        apiLogPath: $('apiLogPath'),
        apiRedaction: $('apiRedaction'),
        apiOperations: $('apiOperations'),
        openLogBtn: $('openLogBtn'),
        engineLogLevelSelect: $('engineLogLevelSelect'),
        extendedApiToggle: $('extendedApiToggle'),
        runtimeMetricsToggle: $('runtimeMetricsToggle'),
        engineState: $('engineState'),
        engineBinary: $('engineBinary'),
        engineContext: $('engineContext'),
        engineGpuLayers: $('engineGpuLayers'),
        engineMode: $('engineMode'),
        engineLocalBtn: $('engineLocalBtn'),
        autoFitToggle: $('autoFitToggle'),
        memoryProfileSelect: $('memoryProfileSelect'),
        gpuLayersInput: $('gpuLayersInput'),
        modelDirectory: $('modelDirectory'),
        modelDirectoryStatus: $('modelDirectoryStatus'),
        chooseDirectoryBtn: $('chooseDirectoryBtn'),
        validateDirectoryBtn: $('validateDirectoryBtn'),
        setDirectoryBtn: $('setDirectoryBtn')
      },
      getStatus: () => state.status,
      getFeatures: () => state.features,
      notify: showToast,
      onChanged: async () => {
        await loadRuntimeCatalog(false);
        await refreshStatus(false);
      }
    });
  }

  if (window.ORION_DIFF_VIEW && typeof window.ORION_DIFF_VIEW.createDiffController === 'function') {
    state.diffController = window.ORION_DIFF_VIEW.createDiffController({
      elements: { input: $('diffInput'), output: $('diffOutput'), status: $('diffStatus') },
      layout: () => (['unified', 'side-by-side'].includes($('diffLayoutSelect')?.value)
        ? $('diffLayoutSelect').value : 'unified')
    });
  }

  if (window.ORION_MCP_PANEL && typeof window.ORION_MCP_PANEL.createMcpPanelController === 'function') {
    state.mcpPanel = window.ORION_MCP_PANEL.createMcpPanelController({
      bridge: window.orion,
      elements: {
        state: $('mcpState'),
        toolList: $('mcpToolList'),
        scopes: $('mcpScopeList'),
        configInput: $('mcpConfigInput'),
        validationStatus: $('mcpValidationStatus')
      },
      notify: showToast
    });
  }

  $('newProjectBtn').addEventListener('click', () => {
    if (state.projectModal) state.projectModal.open();
    else showToast('Criação de projetos indisponível neste runtime.', 6000);
  });
  $('chooseProjectFolderBtn').addEventListener('click', () => {
    if (state.projectModal) state.projectModal.chooseFolder();
  });
  $('cancelProjectBtn').addEventListener('click', () => closeInternalWindow('project'));
  $('closeProjectModalBtn').addEventListener('click', () => closeInternalWindow('project'));
  $('projectModal').addEventListener('click', (event) => {
    if (event.target === $('projectModal')) closeInternalWindow('project');
  });
  $('projectForm').addEventListener('submit', (event) => {
    event.preventDefault();
    if (state.projectModal) state.projectModal.submit();
  });
  $('sidebarToggleBtn').addEventListener('click', () => {
    appShell.dataset.sidebarMode = appShell.dataset.sidebarMode === 'compact' ? 'expanded' : 'compact';
    syncSidebarToggle();
    saveSettingsFromUi();
  });
  $('scopeQuickBtn').addEventListener('click', () => setView('folders'));
  $('modelQuickBtn').addEventListener('click', () => setView('models'));
  $('executionTargetBtn').addEventListener('click', () => {
    const menu = $('executionTargetMenu');
    menu.hidden = !menu.hidden;
    $('executionTargetBtn').setAttribute('aria-expanded', String(!menu.hidden));
  });
  $('useLocalTargetBtn').addEventListener('click', async () => {
    $('executionTargetMenu').hidden = true;
    $('executionTargetBtn').setAttribute('aria-expanded', 'false');
    await useLocalCloudModel();
  });

  $('effortSettingsSelect').addEventListener('change', handleEffortChange);
  $('manageAgentsPageBtn').addEventListener('click', openAgentManager);
  $('attachBtn').addEventListener('click', () => {
    const menu = $('attachmentMenu');
    menu.hidden = !menu.hidden;
    $('attachBtn').setAttribute('aria-expanded', String(!menu.hidden));
  });
  $('chooseFilesBtn').addEventListener('click', selectChatAttachments);
  $('chooseFoldersBtn').addEventListener('click', chooseFolders);
  $('refreshFoldersBtn').addEventListener('click', () => loadFolders(true));
  $('activateFoldersBtn').addEventListener('click', activateFolders);
  $('persistFoldersToggle').addEventListener('change', async (event) => {
    try {
      await window.orion.folders.setPersistence(event.target.checked);
      showToast(event.target.checked
        ? 'Autorizações serão mantidas neste dispositivo.'
        : 'Autorizações passam a valer somente nesta sessão.');
    } catch (error) {
      showToast('Não foi possível alterar a persistência: ' + error.message, 8000);
      event.target.checked = !event.target.checked;
    }
  });
  $('folderList').addEventListener('change', handleFolderChange);
  $('folderList').addEventListener('click', handleFolderAction);
  $('destructiveForm').addEventListener('submit', submitDestructivePlan);
  $('closeDestructiveModalBtn').addEventListener('click', cancelDestructivePlan);
  $('cancelDestructiveBtn').addEventListener('click', cancelDestructivePlan);
  $('confirmDestructiveBtn').addEventListener('click', confirmDestructivePlan);
  document.addEventListener('dragover', (event) => {
    if (Array.from(event.dataTransfer?.types || []).includes('Files')) {
      event.preventDefault();
      const target = event.target instanceof Element ? event.target : event.target?.parentElement;
      if (target?.closest('.composer')) document.querySelector('.composer')?.classList.add('drag-over');
    }
  });
  document.addEventListener('dragleave', (event) => {
    const target = event.target instanceof Element ? event.target : event.target?.parentElement;
    const related = event.relatedTarget instanceof Element ? event.relatedTarget : null;
    if (!related?.closest('.composer')) document.querySelector('.composer')?.classList.remove('drag-over');
  });
  document.addEventListener('drop', (event) => {
    if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
    event.preventDefault();
    const target = event.target instanceof Element ? event.target : event.target?.parentElement;
    document.querySelector('.composer')?.classList.remove('drag-over');
    if (target?.closest('.composer') && event.dataTransfer.files?.length) {
      handleDroppedFiles(Array.from(event.dataTransfer.files));
    }
  });
  $('closeAgentManagerBtn').addEventListener('click', () => closeInternalWindow('agentManager'));
  $('resetAgentFormBtn').addEventListener('click', resetAgentForm);
  $('agentForm').addEventListener('submit', saveAgentFromForm);
  $('refreshModelsBtn').addEventListener('click', () => loadRuntimeCatalog(true));
  if ($('libraryFilter')) {
    $('libraryFilter').addEventListener('input', () => {
      if (state.modelsPanel) state.modelsPanel.renderLibrary(state.models, state.selectedModelId, $('libraryFilter').value);
    });
  }
  if ($('chooseDirectoryBtn')) $('chooseDirectoryBtn').addEventListener('click', () => state.modelsPanel?.chooseDirectory());
  if ($('validateDirectoryBtn')) $('validateDirectoryBtn').addEventListener('click', () => state.modelsPanel?.validateDirectory());
  if ($('setDirectoryBtn')) $('setDirectoryBtn').addEventListener('click', () => state.modelsPanel?.setDirectory());
  if ($('unloadBtn')) $('unloadBtn').addEventListener('click', () => state.modelsPanel?.unload());
  if ($('openLogBtn')) $('openLogBtn').addEventListener('click', () => state.modelsPanel?.openLog());
  if ($('engineLocalBtn')) $('engineLocalBtn').addEventListener('click', () => state.modelsPanel?.useLocal());
  $('cloudProviderSelect').addEventListener('change', (event) => populateCloudForm(event.target.value, true));
  $('cloudApiKey').addEventListener('input', handleCloudKeyInput);
  $('cloudKeyVisibilityBtn').addEventListener('click', () => {
    const input = $('cloudApiKey');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    $('cloudKeyVisibilityBtn').textContent = show ? 'Ocultar' : 'Mostrar';
  });
  $('cloudProviderForm').addEventListener('submit', saveCloudProvider);
  document.querySelectorAll('.nav-item[data-view]').forEach((button) => button.addEventListener('click', () => setView(button.dataset.view)));

  $('refreshSessionsBtn').addEventListener('click', () => loadSessions(true));
  $('autoRenameBranchToggle').addEventListener('change', () => saveSettingsFromUi());
  $('parallelToggle').addEventListener('change', () => saveSettingsFromUi());
  $('renameSessionBtn').addEventListener('click', async () => {
    if (!state.sessionPanel) return;
    const title = $('sessionRenameInput').value;
    await state.sessionPanel.rename(title);
  });
  $('branchSessionBtn').addEventListener('click', () => state.sessionPanel?.branch());
  $('archiveSessionBtn').addEventListener('click', () => state.sessionPanel?.archive());
  $('restoreSessionBtn').addEventListener('click', () => state.sessionPanel?.restore());

  $('agentApplyModelBtn').addEventListener('click', async () => {
    const modelId = $('agentModelSelect').value;
    if (!modelId) {
      $('agentModelStatus').textContent = 'Nenhum modelo GGUF disponível neste runtime.';
      return;
    }
    await handleModelSelection(modelId);
    $('agentModelStatus').textContent = 'Modelo padrão aplicado.';
  });
  $('agentRefreshPolicyBtn').addEventListener('click', () => loadAgentPanel(true));
  $('agentPlanBtn').addEventListener('click', () => state.agentPanel?.previewPlan());

  $('renderDiffBtn').addEventListener('click', () => state.diffController?.render());
  $('diffLayoutSelect').addEventListener('change', () => saveSettingsFromUi());
  $('diffPrevHunkBtn').addEventListener('click', () => state.diffController?.moveHunk(-1));
  $('diffNextHunkBtn').addEventListener('click', () => state.diffController?.moveHunk(1));

  $('mcpTemplateBtn').addEventListener('click', () => state.mcpPanel?.insertTemplate());
  $('mcpValidateBtn').addEventListener('click', () => state.mcpPanel?.validate());

  sendBtn.addEventListener('click', () => sendMessage());
  messageInput.addEventListener('paste', () => setTimeout(autoResizeInput, 0));
  messageInput.addEventListener('input', autoResizeInput);
  messageInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  });



  // LEGADO: #exploreFilesBtn e #checkLocalToolsBtn nao existem mais no DOM.
  // Registra-los incondicionalmente interrompia wireEvents() e impedia todos os
  // handlers de fechamento registrados depois deste ponto.

  $('reconnectBtn').addEventListener('click', async () => {
    showToast('Verificando servidor local…');
    try { updateStatus(await window.orion.connect()); }
    catch (error) { updateStatus({ connected: false, error: error.message }); }
  });
  $('settingsReconnectBtn').addEventListener('click', async () => {
    try { updateStatus(await window.orion.connect()); showToast('Verificação concluída.'); }
    catch (error) { updateStatus({ connected: false, error: error.message }); }
  });
  $('openProjectBtn').addEventListener('click', () => window.orion.openProjectFolder());
  $('settingsFolderBtn').addEventListener('click', () => window.orion.openProjectFolder());
  $('settingsTopBtn').addEventListener('click', () => setView('settings'));
  $('fontScaleSelect').addEventListener('change', saveSettingsFromUi);
  $('contrastToggle').addEventListener('change', saveSettingsFromUi);
  $('surfaceToneSelect').addEventListener('change', saveSettingsFromUi);
  $('sidebarModeSelect').addEventListener('change', saveSettingsFromUi);
  $('allowToolBtn').addEventListener('click', () => decideTool(true));
  $('denyToolBtn').addEventListener('click', () => decideTool(false));
  $('agentManagerModal').addEventListener('click', (event) => {
    if (event.target === $('agentManagerModal')) closeInternalWindow('agentManager');
  });

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element
      ? event.target
      : event.target?.parentElement;

    if (!target?.closest('[data-close-panel]')) return;

    event.preventDefault();
    closeInternalWindow('panel');
  });
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : event.target?.parentElement;
    if (!target?.closest('#attachmentMenu, #attachBtn')) {
      closeInternalWindow('attachmentMenu');
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.ctrlKey && event.key.toLowerCase() === 'n') {
      event.preventDefault();
      createChat();
      return;
    }
    if (event.key !== 'Escape') return;

    if (state.projectModal && state.projectModal.isOpen()) {
      state.projectModal.close();
      return;
    }
    if (!$('executionTargetMenu').hidden) {
      $('executionTargetMenu').hidden = true;
      $('executionTargetBtn').setAttribute('aria-expanded', 'false');
      return;
    }
    if (!toolModal.hidden) {
      decideTool(false);
      return;
    }
    if (!$('agentManagerModal').hidden) {
      closeInternalWindow('agentManager');
      return;
    }
    if (!$('destructiveModal').hidden) {
      cancelDestructivePlan();
      return;
    }
    if (!$('attachmentMenu').hidden) {
      closeInternalWindow('attachmentMenu');
      return;
    }
    const openPanel = ['agentsView', 'modelsView', 'foldersView', 'settingsView',
      'agentView', 'sessionsView', 'developerView', 'mcpView'].find((id) => !$(id).hidden);
    if (openPanel) closeInternalWindow('panel');
  });
}

async function init() {
  // UI P0 ativa: o renderer legado permanece no pacote apenas para
  // compatibilidade/regressao, mas nao inicializa um segundo chat.
  if (globalThis.__ORION_P0_ACTIVE__ === true) return;
  wireEvents();
  try {
    const history = await window.orion.loadHistory();
    const loadedHistory = Array.isArray(history) ? history : [];

    state.chats = loadedHistory.filter(
      (chat) => Array.isArray(chat.messages) && chat.messages.length > 0
    );

    if (state.chats.length !== loadedHistory.length) {
      await window.orion.saveHistory(state.chats);
    }
  } catch (error) {
    showToast(`Histórico indisponível: ${error.message}`);
  }

  state.activeChatId = state.chats.length
    ? state.chats[0].id
    : null;

  state.activeAgent = 'geral';
  await applySettings();
  await loadRuntimeCatalog(false);
  renderHistory();
  renderCurrentChat();
  await refreshStatus(false);
  await loadFolders(false);
  await loadProjects();
  await loadSessions(false);
  loadMcpPanel();
  window.orion.onModelsChanged(() => loadRuntimeCatalog(false));
  window.orion.onStatus((status) => updateStatus(status));
  window.orion.folders.onChanged(() => loadFolders(false));
  window.orion.onToolApproval((request) => showToolApproval(request));
  window.orion.onToolActivity((activity) => {
    renderToolActivity(activity);
    if (activity.state === 'running') showToast(`Consultando: ${activity.tool}…`, 2500);
    if (activity.state === 'done') showToast(`Consulta concluída: ${activity.tool}`, 2200);
    if (activity.state === 'error') showToast(`Falha na consulta: ${activity.error}`, 5000);
  });
}

init().catch((error) => showToast(`Falha ao abrir ORION IA: ${error.message}`, 8000));
