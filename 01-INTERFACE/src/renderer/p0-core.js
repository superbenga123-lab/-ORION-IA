'use strict';

// Helpers puros da interface P0. Nenhum acesso a DOM, IPC, rede ou filesystem.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else {
    root.OrionP0Core = api;
    // Sinaliza ao renderer legado que a UI P0 assumiu a interacao; evita
    // dois estados de chat concorrentes e gravacoes duplicadas de historico.
    root.__ORION_P0_ACTIVE__ = true;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }

  function simpleMarkdown(value) {
    const text = String(value == null ? '' : value);
    const blocks = [];
    let safe = escapeHtml(text).replace(/```([\s\S]*?)```/g, (_match, code) => {
      const token = '@@CODE' + blocks.length + '@@';
      blocks.push('<pre><code>' + code.replace(/^\n|\n$/g, '') + '</code></pre>');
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
    blocks.forEach((block, index) => { safe = safe.replace('@@CODE' + index + '@@', block); });
    return safe;
  }

  function uniqueId() {
    if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
    return 'c-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function createConversation(title) {
    const now = new Date().toISOString();
    return {
      id: uniqueId(),
      title: String(title || 'Nova conversa').slice(0, 120),
      messages: [],
      createdAt: now,
      updatedAt: now
    };
  }

  function normalizeHistory(history) {
    if (!Array.isArray(history)) return [];
    return history.filter((item) => item && typeof item === 'object' && Array.isArray(item.messages));
  }

  function mergeConversation(history, conversation) {
    if (!conversation || typeof conversation.id !== 'string') return normalizeHistory(history);
    const existing = normalizeHistory(history);
    const index = existing.findIndex((item) => item.id === conversation.id);
    if (index >= 0) existing[index] = conversation;
    else existing.unshift(conversation);
    const sorted = existing.slice().sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    return sorted.slice(0, 100);
  }

  function buildPayload(messages) {
    if (!Array.isArray(messages)) return [];
    return messages.slice(-12).map((message) => ({
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content: String(message.content || '').slice(0, 12000)
    }));
  }

  function normalizeStatus(status) {
    const source = status && typeof status === 'object' ? status : {};
    const features = source.features && typeof source.features === 'object' ? source.features : {};
    const cloud = source.mode === 'cloud' ? source.activeProvider : null;
    const connected = Boolean(cloud ? cloud.ready !== false : source.connected);
    return {
      connected,
      starting: Boolean(source.starting || source.startState === 'starting'),
      mode: cloud ? 'cloud' : 'local',
      model: String(source.model || ''),
      modelId: String(source.modelId || ''),
      provider: cloud ? String(cloud.name || cloud.id || 'Nuvem') : '',
      cloudModelId: cloud ? String(cloud.modelId || '') : '',
      context: Number(source.context || 8192),
      tools: Number(source.mcpCount || 0),
      mcpConnected: Boolean(source.mcpConnected),
      brokerState: String(source.brokerState || 'indefinido'),
      scopes: Array.isArray(source.scopes) ? source.scopes.length : 0,
      folderCount: Number(source.folderAccess?.count || 0),
      version: String(source.version || ''),
      error: source.error ? String(source.error) : '',
      features: features
    };
  }

  function canStream(status) {
    const normalized = normalizeStatus(status);
    if (normalized.features.chatStream !== true || !normalized.connected) return false;
    return normalized.mode === 'local' ||
      (normalized.mode === 'cloud' && normalized.features.nimStreaming === true);
  }

  function statusLabel(status) {
    const normalized = normalizeStatus(status);
    if (normalized.mode === 'cloud') {
      return normalized.connected
        ? 'Nuvem ativa · ' + normalized.provider
        : 'Nuvem indisponível · ' + normalized.provider;
    }
    if (normalized.connected) return 'Servidor local conectado';
    if (normalized.starting) return 'Iniciando servidor local';
    if (normalized.error) return 'Servidor indisponível';
    return 'Servidor local desconectado';
  }

  function modelLabel(status) {
    const normalized = normalizeStatus(status);
    if (normalized.mode === 'cloud') return normalized.cloudModelId || 'Modelo da nuvem';
    return normalized.modelId || normalized.model || 'Modelo não informado';
  }

  function toolSummary(actions) {
    if (!Array.isArray(actions) || !actions.length) return '';
    const ok = actions.filter((action) => action && action.ok === true).length;
    return 'Ferramentas: ' + ok + '/' + actions.length + ' concluídas';
  }

  return {
    escapeHtml,
    simpleMarkdown,
    uniqueId,
    createConversation,
    normalizeHistory,
    mergeConversation,
    buildPayload,
    normalizeStatus,
    canStream,
    statusLabel,
    modelLabel,
    toolSummary
  };
});
