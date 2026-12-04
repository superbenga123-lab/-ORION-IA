'use strict';

// Interface P0 — App Shell + Chat. Toda comunicação passa por window.orion.
// Nenhum acesso direto a filesystem, rede, processos ou módulos do Node.
(function () {
  // A nova shell PRO assume a interação quando carregada; este guard evita
  // dois estados de chat concorrentes durante a transição.
  if (globalThis.__ORION_PRO_SHELL_ACTIVE__ === true) return;
  const core = globalThis.OrionP0Core;
  if (!core) {
    document.body.classList.add('p0-fatal');
    return;
  }

  const $ = (id) => document.getElementById(id);
  const state = {
    chats: [],
    activeChatId: null,
    status: { features: {} },
    models: [],
    agents: [],
    effort: 'equilibrado',
    activeAgent: 'geral',
    sending: false,
    streamingId: null,
    streamUsed: false,
    pendingApprovalId: null,
    toolActivity: [],
    initialized: false
  };

  const refs = {};
  let toastTimer = null;

  function cacheRefs() {
    [
      'p0Shell', 'p0NewChat', 'p0History', 'p0TopTitle', 'p0StatusDot', 'p0StatusText',
      'p0TargetLabel', 'p0TargetDetail', 'p0ModelChip', 'p0ContextChip', 'p0ToolsChip',
      'p0Version', 'p0Welcome', 'p0Messages', 'p0Scroll', 'p0Input', 'p0Send', 'p0Cancel',
      'p0ModelSelect', 'p0AgentSelect', 'p0EffortSelect', 'p0Typing', 'p0ActivityText',
      'p0ToolList', 'p0Toast', 'p0ApprovalModal', 'p0ApprovalTool', 'p0ApprovalArgs',
      'p0ApprovalAllow', 'p0ApprovalDeny'
    ].forEach((id) => { refs[id] = $(id); });
  }

  function showToast(message, duration) {
    if (!refs.p0Toast) return;
    refs.p0Toast.textContent = String(message || '');
    refs.p0Toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => refs.p0Toast.classList.remove('visible'), duration || 3600);
  }

  function activeChat() {
    return state.chats.find((chat) => chat.id === state.activeChatId) || null;
  }

  function setActivity(text, busy) {
    if (refs.p0ActivityText) refs.p0ActivityText.textContent = String(text || 'Sem atividade em andamento.');
    if (refs.p0Typing) refs.p0Typing.hidden = !busy;
    document.body.classList.toggle('p0-busy', Boolean(busy));
  }

  function updateStatus(status) {
    if (!status || typeof status !== 'object') return;
    state.status = { ...state.status, ...status };
    const normalized = core.normalizeStatus(state.status);
    if (refs.p0StatusText) refs.p0StatusText.textContent = core.statusLabel(state.status);
    if (refs.p0StatusDot) {
      refs.p0StatusDot.classList.toggle('online', normalized.connected);
      refs.p0StatusDot.classList.toggle('offline', !normalized.connected);
      refs.p0StatusDot.classList.toggle('starting', normalized.starting && !normalized.connected);
    }
    if (refs.p0TargetLabel) {
      refs.p0TargetLabel.textContent = normalized.mode === 'cloud' ? normalized.provider : 'Este dispositivo';
    }
    if (refs.p0TargetDetail) {
      refs.p0TargetDetail.textContent = normalized.mode === 'cloud'
        ? 'Nuvem · ' + (normalized.cloudModelId || 'modelo não informado')
        : normalized.connected ? 'Servidor local conectado' : 'Servidor local desconectado';
    }
    if (refs.p0ModelChip) refs.p0ModelChip.textContent = core.modelLabel(state.status);
    if (refs.p0ContextChip) refs.p0ContextChip.textContent = normalized.context.toLocaleString('pt-BR') + ' tokens';
    if (refs.p0ToolsChip) {
      refs.p0ToolsChip.textContent = normalized.mcpConnected
        ? normalized.tools + ' ferramentas'
        : 'Ferramentas indisponíveis';
    }
    if (refs.p0ModelSelect && normalized.mode === 'local' && normalized.modelId &&
        Array.from(refs.p0ModelSelect.children).some((option) => option.value === normalized.modelId)) {
      refs.p0ModelSelect.value = normalized.modelId;
    }
    if (refs.p0Version && normalized.version) refs.p0Version.textContent = 'ORION IA · ' + normalized.version;
    if (refs.p0Cancel) {
      const enabled = state.sending && normalized.features.chatCancel === true;
      refs.p0Cancel.disabled = !enabled;
      refs.p0Cancel.title = enabled
        ? 'Cancelar geração'
        : 'Cancelamento de inferência indisponível neste runtime';
    }
    if (status.error) showToast(status.error, 6000);
  }

  function renderHistory() {
    if (!refs.p0History) return;
    refs.p0History.replaceChildren();
    state.chats.slice(0, 30).forEach((chat) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'p0-history-item' + (chat.id === state.activeChatId ? ' active' : '');
      button.dataset.chatId = chat.id;
      button.title = chat.title || 'Conversa';
      const label = document.createElement('span');
      label.className = 'p0-history-label';
      label.textContent = chat.title || 'Nova conversa';
      button.appendChild(label);
      refs.p0History.appendChild(button);
    });
  }

  function renderMessages() {
    if (!refs.p0Messages) return;
    refs.p0Messages.replaceChildren();
    const chat = activeChat();
    if (!chat || !chat.messages.length) {
      if (refs.p0Welcome) refs.p0Welcome.hidden = false;
      return;
    }
    if (refs.p0Welcome) refs.p0Welcome.hidden = true;
    chat.messages.forEach((message) => {
      const row = document.createElement('article');
      row.className = 'p0-message ' + (message.role === 'user' ? 'user' : 'assistant');
      row.dataset.messageId = message.id || '';
      const head = document.createElement('div');
      head.className = 'p0-message-head';
      head.textContent = message.role === 'user' ? 'Você' : 'ORION IA';
      const body = document.createElement('div');
      body.className = 'p0-message-body';
      body.innerHTML = core.simpleMarkdown(message.content || '');
      row.appendChild(head);
      row.appendChild(body);
      if (Array.isArray(message.toolActions) && message.toolActions.length) {
        const tools = document.createElement('div');
        tools.className = 'p0-message-tools';
        tools.textContent = core.toolSummary(message.toolActions);
        row.appendChild(tools);
      }
      refs.p0Messages.appendChild(row);
    });
    requestAnimationFrame(() => { if (refs.p0Scroll) refs.p0Scroll.scrollTop = refs.p0Scroll.scrollHeight; });
  }

  function selectChat(id) {
    if (!state.chats.some((chat) => chat.id === id)) return;
    state.activeChatId = id;
    const chat = activeChat();
    if (refs.p0TopTitle) refs.p0TopTitle.textContent = chat ? chat.title : 'Conversa';
    renderHistory();
    renderMessages();
  }

  function newChat() {
    const chat = core.createConversation();
    state.chats.unshift(chat);
    selectChat(chat.id);
    if (refs.p0Input) refs.p0Input.focus();
  }

  function renderToolActivity() {
    if (!refs.p0ToolList) return;
    refs.p0ToolList.replaceChildren();
    state.toolActivity.slice(0, 8).forEach((activity) => {
      const item = document.createElement('li');
      item.className = 'p0-tool-item ' + String(activity.state || '');
      item.textContent = (activity.tool || 'ferramenta') + ' · ' + (activity.state || 'indefinido') +
        (activity.error ? ' · ' + activity.error : '');
      refs.p0ToolList.appendChild(item);
    });
  }

  async function persistActiveChat() {
    const chat = activeChat();
    if (!chat || typeof window.orion.saveHistory !== 'function' || typeof window.orion.loadHistory !== 'function') return;
    try {
      const disk = core.normalizeHistory(await window.orion.loadHistory());
      await window.orion.saveHistory(core.mergeConversation(disk, chat));
    } catch (error) {
      showToast('Não foi possível salvar o histórico: ' + error.message, 5000);
    }
  }

  function payloadFromChat(chat) {
    return core.buildPayload(chat.messages
      .filter((message) => String(message.content || '').trim())
      .map((message) => ({
        role: message.role,
        content: [message.content || '', message.attachmentContext || ''].filter(Boolean).join('\n\n')
      })));
  }

  function streamingEnabled() {
    return core.canStream(state.status) && typeof window.orion.streamMessage === 'function';
  }

  async function sendMessage() {
    if (state.sending) return;
    const content = String(refs.p0Input ? refs.p0Input.value : '').trim();
    if (!content) return;
    let chat = activeChat();
    if (!chat) { newChat(); chat = activeChat(); }
    const now = new Date().toISOString();
    chat.messages.push({ id: core.uniqueId(), role: 'user', content, createdAt: now });
    if (chat.title === 'Nova conversa') chat.title = content.slice(0, 42) + (content.length > 42 ? '…' : '');
    chat.updatedAt = now;
    if (refs.p0Input) { refs.p0Input.value = ''; refs.p0Input.style.height = ''; }
    renderHistory();
    renderMessages();
    await persistActiveChat();

    const assistantMessage = { id: core.uniqueId(), role: 'assistant', content: '', createdAt: new Date().toISOString() };
    chat.messages.push(assistantMessage);
    renderMessages();
    state.sending = true;
    state.streamUsed = false;
    state.streamingId = streamingEnabled() ? chat.id : null;
    if (refs.p0Send) refs.p0Send.disabled = true;
    setActivity(streamingEnabled() ? 'Gerando resposta com streaming do servidor local…' : 'Gerando resposta…', true);

    const payload = payloadFromChat(chat);
    try {
      const useStream = streamingEnabled();
      const result = typeof window.orion.sendMessage === 'function'
        ? (useStream
          ? await window.orion.streamMessage(payload, state.activeAgent, state.effort, chat.id)
          : await window.orion.sendMessage(payload, state.activeAgent, state.effort, chat.id))
        : null;
      if (!result) throw new Error('Contrato de chat indisponível no runtime.');
      assistantMessage.content = String(result.reply || 'O modelo finalizou sem retornar texto.');
      assistantMessage.toolActions = Array.isArray(result.toolActions) ? result.toolActions : [];
      assistantMessage.usage = result.usage || null;
      assistantMessage.workspace = result.workspace || null;
      chat.updatedAt = new Date().toISOString();
      renderMessages();
      await persistActiveChat();
      if (!useStream) setActivity('Resposta recebida integralmente (streaming não disponível nesta rodada).', false);
      else setActivity('Resposta concluída com streaming real.', false);
    } catch (error) {
      assistantMessage.content = 'Não foi possível concluir a solicitação.\n\n' + (error && error.message ? error.message : String(error));
      assistantMessage.error = true;
      renderMessages();
      setActivity('Falha na solicitação.', false);
      showToast('Falha ao enviar mensagem: ' + (error && error.message ? error.message : String(error)), 6000);
    } finally {
      state.sending = false;
      state.streamingId = null;
      if (refs.p0Send) refs.p0Send.disabled = false;
      if (typeof window.orion.getStatus === 'function') {
        try { updateStatus(await window.orion.getStatus()); } catch {}
      }
      if (refs.p0Input) refs.p0Input.focus();
    }
  }

  function appendDelta(content) {
    if (!state.streamingId || typeof content !== 'string' || !content) return;
    const chat = activeChat();
    if (!chat || chat.id !== state.streamingId) return;
    const assistant = [...chat.messages].reverse().find((message) => message.role === 'assistant');
    if (!assistant) return;
    assistant.content = String(assistant.content || '') + content;
    state.streamUsed = true;
    const row = refs.p0Messages && refs.p0Messages.querySelector('[data-message-id="' + assistant.id + '"]');
    if (row) {
      const body = row.querySelector('.p0-message-body');
      if (body) body.textContent = assistant.content;
    }
    if (refs.p0Scroll) refs.p0Scroll.scrollTop = refs.p0Scroll.scrollHeight;
  }

  function showApproval(request) {
    if (!request || typeof request.id !== 'string') return;
    state.pendingApprovalId = request.id;
    if (refs.p0ApprovalTool) refs.p0ApprovalTool.textContent = String(request.tool || 'ferramenta');
    if (refs.p0ApprovalArgs) refs.p0ApprovalArgs.textContent = JSON.stringify(request.args || {}, null, 2);
    if (refs.p0ApprovalModal) refs.p0ApprovalModal.hidden = false;
    if (refs.p0ApprovalAllow) refs.p0ApprovalAllow.focus();
  }

  async function decideApproval(approved) {
    if (!state.pendingApprovalId) return;
    const id = state.pendingApprovalId;
    state.pendingApprovalId = null;
    if (refs.p0ApprovalModal) refs.p0ApprovalModal.hidden = true;
    try { await window.orion.decideTool(id, approved); }
    catch (error) { showToast('Falha na decisão de ferramenta: ' + error.message, 5000); }
  }

  async function reloadCatalog() {
    const calls = [
      ['getModels', (value) => { state.models = Array.isArray(value?.models) ? value.models : (Array.isArray(value) ? value : []); }],
      ['getAgents', (value) => { state.agents = Array.isArray(value) ? value : (Array.isArray(value?.agents) ? value.agents : []); }],
      ['getSettings', (value) => {
        if (!value || typeof value !== 'object') return;
        if (typeof value.effort === 'string') state.effort = value.effort;
        if (typeof value.selectedAgentId === 'string') state.activeAgent = value.selectedAgentId;
      }]
    ];
    for (const [method, apply] of calls) {
      if (typeof window.orion[method] !== 'function') continue;
      try { apply(await window.orion[method]()); } catch (error) { showToast(method + ': ' + error.message, 4000); }
    }
    fillSelect(refs.p0ModelSelect, state.models.map((model) => ({
      value: model.id || model.modelId || '',
      label: model.label || model.name || model.id || model.modelId || 'modelo'
    })), state.status.modelId, 'Modelo indisponível');
    fillSelect(refs.p0AgentSelect, state.agents.map((agent) => ({
      value: agent.id || agent.name || 'geral',
      label: agent.name || agent.id || 'geral'
    })), state.activeAgent, 'geral');
    fillSelect(refs.p0EffortSelect, [
      { value: 'leve', label: 'Leve' },
      { value: 'equilibrado', label: 'Equilibrado' },
      { value: 'forte', label: 'Forte' },
      { value: 'maximo', label: 'Máximo' }
    ], state.effort, 'equilibrado');
  }

  function fillSelect(select, options, selected, emptyLabel) {
    if (!select) return;
    select.replaceChildren();
    if (!options.length) {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = emptyLabel;
      select.appendChild(option);
      select.disabled = true;
      return;
    }
    select.disabled = false;
    options.forEach((item) => {
      const option = document.createElement('option');
      option.value = item.value;
      option.textContent = item.label;
      select.appendChild(option);
    });
    if (selected && options.some((item) => item.value === selected)) select.value = selected;
  }

  async function persistPreference(patch) {
    if (typeof window.orion.getSettings !== 'function' || typeof window.orion.saveSettings !== 'function') return;
    try {
      const current = await window.orion.getSettings();
      await window.orion.saveSettings({ ...(current || {}), ...patch });
    } catch (error) { showToast('Preferência não salva: ' + error.message, 4000); }
  }

  function bindEvents() {
    if (refs.p0NewChat) refs.p0NewChat.addEventListener('click', newChat);
    refs.p0History.addEventListener('click', (event) => {
      const button = event.target.closest('[data-chat-id]');
      if (button) selectChat(button.dataset.chatId);
    });
    if (refs.p0Send) refs.p0Send.addEventListener('click', () => { sendMessage(); });
    if (refs.p0Input) {
      refs.p0Input.addEventListener('input', () => {
        refs.p0Input.style.height = 'auto';
        refs.p0Input.style.height = Math.min(refs.p0Input.scrollHeight, 170) + 'px';
      });
      refs.p0Input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendMessage(); }
      });
    }
    if (refs.p0Welcome) {
      refs.p0Welcome.addEventListener('click', (event) => {
        const chip = event.target.closest('[data-p0-prompt]');
        if (!chip || !refs.p0Input) return;
        refs.p0Input.value = chip.dataset.p0Prompt;
        refs.p0Input.focus();
      });
    }
    if (refs.p0ModelSelect) refs.p0ModelSelect.addEventListener('change', async () => {
      const id = refs.p0ModelSelect.value;
      if (!id || typeof window.orion.selectModel !== 'function') return;
      try {
        await window.orion.selectModel(id);
        await persistPreference({ selectedModelId: id });
        updateStatus(await window.orion.getStatus());
      } catch (error) { showToast('Falha ao selecionar modelo: ' + error.message, 5000); }
    });
    if (refs.p0AgentSelect) refs.p0AgentSelect.addEventListener('change', async () => {
      state.activeAgent = refs.p0AgentSelect.value || 'geral';
      await persistPreference({ selectedAgentId: state.activeAgent });
    });
    if (refs.p0EffortSelect) refs.p0EffortSelect.addEventListener('change', async () => {
      state.effort = refs.p0EffortSelect.value || 'equilibrado';
      await persistPreference({ effort: state.effort });
    });
    if (refs.p0ApprovalAllow) refs.p0ApprovalAllow.addEventListener('click', () => { decideApproval(true); });
    if (refs.p0ApprovalDeny) refs.p0ApprovalDeny.addEventListener('click', () => { decideApproval(false); });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && state.pendingApprovalId) decideApproval(false);
    });
  }

  function bindSubscriptions() {
    const bridge = window.orion;
    if (typeof bridge.onStatus === 'function') bridge.onStatus((status) => updateStatus(status));
    if (typeof bridge.onModelsChanged === 'function') bridge.onModelsChanged(() => { reloadCatalog(); });
    if (typeof bridge.onChatDelta === 'function') bridge.onChatDelta((data) => {
      if (data && typeof data.content === 'string') appendDelta(data.content);
    });
    if (typeof bridge.onToolActivity === 'function') bridge.onToolActivity((activity) => {
      state.toolActivity.unshift(activity || {});
      state.toolActivity = state.toolActivity.slice(0, 20);
      renderToolActivity();
      if (activity && activity.state === 'running') setActivity('Consultando ferramenta: ' + (activity.tool || 'ferramenta'), true);
      if (activity && ['done', 'error'].includes(activity.state) && !state.sending) {
        setActivity('Ferramenta ' + activity.state + ': ' + (activity.tool || 'ferramenta'), false);
      }
    });
    if (typeof bridge.onToolApproval === 'function') bridge.onToolApproval((request) => showApproval(request));
  }

  async function init() {
    // A shell PRO pode ter sido carregada depois deste arquivo; a checagem
    // aqui garante que apenas uma interface controle o chat.
    if (globalThis.__ORION_PRO_SHELL_ACTIVE__ === true) return;
    if (state.initialized) return;
    state.initialized = true;
    document.body.classList.add('p0-active');
    cacheRefs();
    bindEvents();
    bindSubscriptions();
    await reloadCatalog();
    if (typeof window.orion.loadHistory === 'function') {
      try { state.chats = core.normalizeHistory(await window.orion.loadHistory()); } catch { state.chats = []; }
    }
    if (!state.chats.length) state.chats.push(core.createConversation());
    selectChat(state.chats[0].id);
    await reloadCatalog();
    if (typeof window.orion.getStatus === 'function') {
      try { updateStatus(await window.orion.getStatus()); } catch (error) { showToast(error.message, 5000); }
    }
    setActivity('Pronto. Envie uma mensagem para iniciar.', false);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
