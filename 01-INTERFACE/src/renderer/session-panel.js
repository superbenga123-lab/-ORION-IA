'use strict';

// Etapa 4 — logica pura e controlador da view Sessoes. O controlador so usa
// a ponte window.orion; nenhum canal IPC e chamado diretamente aqui.

function normalizeSelectedId(summaries, selectedId) {
  if (!Array.isArray(summaries) || !summaries.length) return null;
  const exists = summaries.some((item) => item && item.id === selectedId);
  if (exists) return selectedId;
  const firstActive = summaries.find((item) => item && !item.archived);
  return firstActive ? firstActive.id : summaries[0].id;
}

function summariesToRows(summaries, selectedId) {
  if (!Array.isArray(summaries)) return [];
  return summaries.map((item) => ({
    id: String(item.id || ''),
    title: String(item.title || 'Conversa').slice(0, 120),
    detail: [
      item.parentId ? 'ramificação' : 'original',
      Number(item.messageCount || 0) + ' mensagem(s)',
      item.updatedAt ? String(item.updatedAt).slice(0, 19).replace('T', ' ') : 'sem data'
    ].join(' · '),
    archived: item.archived === true,
    selected: item.id === selectedId
  }));
}

function createSessionPanelController({ bridge, elements, notify = () => {}, onChanged = () => {} }) {
  if (!bridge || !elements || !elements.list) throw new Error('Controlador de sessoes invalido.');
  let summaries = [];
  let selectedId = null;

  function render() {
    const rows = summariesToRows(summaries, selectedId);
    elements.list.replaceChildren();
    if (!rows.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'Nenhuma sessão registrada no histórico.';
      elements.list.appendChild(empty);
      return;
    }
    for (const row of rows) {
      const entry = document.createElement('div');
      entry.className = 'session-entry' + (row.selected ? ' selected' : '');
      entry.dataset.sessionId = row.id;

      const main = document.createElement('div');
      main.className = 'session-entry-main';
      const title = document.createElement('strong');
      title.textContent = row.title;
      const detail = document.createElement('small');
      detail.textContent = row.detail;
      main.append(title, detail);

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'action-button secondary';
      button.dataset.sessionAction = 'select';
      button.textContent = row.selected ? 'Selecionada' : 'Selecionar';
      button.disabled = row.selected;
      button.addEventListener('click', () => {
        selectedId = row.id;
        render();
      });

      entry.append(main, button);
      if (row.archived) {
        const badge = document.createElement('span');
        badge.className = 'session-badge archived';
        badge.textContent = 'arquivada';
        entry.appendChild(badge);
      }
      elements.list.appendChild(entry);
    }
    if (elements.status) {
      const current = summaries.find((item) => item.id === selectedId);
      elements.status.textContent = current
        ? `Sessão selecionada: ${current.title}${current.archived ? ' (arquivada)' : ''}.`
        : 'Selecione uma sessão na lista.';
    }
    if (elements.renameInput && document.activeElement !== elements.renameInput) {
      elements.renameInput.value = currentTitle();
    }
  }

  function currentTitle() {
    const current = summaries.find((item) => item.id === selectedId);
    return current ? current.title : '';
  }

  async function refresh() {
    const data = await bridge.sessions.list();
    summaries = Array.isArray(data) ? data : [];
    selectedId = normalizeSelectedId(summaries, selectedId);
    render();
    return summaries;
  }

  async function run(operation, successMessage) {
    if (!selectedId) {
      notify('Selecione uma sessão antes de continuar.');
      return null;
    }
    try {
      const result = await operation(selectedId);
      await refresh();
      notify(successMessage);
      onChanged();
      return result;
    } catch (error) {
      notify(`Falha na operação de sessão: ${error.message}`, 8000);
      return null;
    }
  }

  return {
    refresh,
    render,
    select: (id) => { selectedId = id; render(); },
    selectedId: () => selectedId,
    summaries: () => summaries.slice(),
    rename: (title) => run((id) => bridge.sessions.rename(id, title), 'Sessão renomeada.'),
    branch: () => run((id) => bridge.sessions.branch(id), 'Sessão ramificada.'),
    archive: () => run((id) => bridge.sessions.archive(id), 'Sessão arquivada.'),
    restore: () => run((id) => bridge.sessions.restore(id), 'Sessão restaurada.')
  };
}

const sessionPanelApi = { normalizeSelectedId, summariesToRows, createSessionPanelController };
if (typeof window !== 'undefined') window.ORION_SESSION_PANEL = sessionPanelApi;
if (typeof module !== 'undefined' && module.exports) module.exports = sessionPanelApi;
