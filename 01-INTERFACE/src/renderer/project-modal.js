'use strict';

// Etapa 3 — estado do modal "Criar novo projeto".
// Este modulo nao toca o DOM diretamente: o renderer injeta os elementos.
// Assim o fluxo de cancelamento/fechamento pode ser testado sem Electron.
(function expose(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else if (root) root.ORION_PROJECT_MODAL = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createModule() {
  'use strict';

  const CONVERSATION_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/i;
  const NAME_MAX = 80;
  const OBJECTIVE_MAX = 2000;

  function text(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function messageOf(error) {
    const raw = error && error.message ? String(error.message) : 'Não foi possível concluir a solicitação.';
    return raw.slice(0, 500);
  }

  function setText(element, value) {
    if (element && 'textContent' in element) element.textContent = String(value || '');
  }

  function setDisabled(element, disabled) {
    if (!element || !('disabled' in element)) return;
    element.disabled = Boolean(disabled);
  }

  function normalizeProjectDraft(draft = {}, conversationId = 'default') {
    const name = text(draft.name);
    const objective = text(draft.objective);
    const workspacePath = text(draft.workspacePath);
    const conversation = text(conversationId) || 'default';

    if (!name || name.length > NAME_MAX) {
      throw new Error('Informe um nome de projeto com até 80 caracteres.');
    }
    if (!objective || objective.length > OBJECTIVE_MAX) {
      throw new Error('Descreva o objetivo do projeto em até 2000 caracteres.');
    }
    if (!CONVERSATION_PATTERN.test(conversation)) {
      throw new Error('Identificador de conversa inválido.');
    }

    return {
      name,
      objective,
      workspacePath: workspacePath || null,
      conversationId: conversation
    };
  }

  function createProjectModalController(options = {}) {
    const elements = options.elements || {};
    const bridge = options.bridge || {};
    const notify = typeof options.notify === 'function' ? options.notify : () => {};
    const onCreated = typeof options.onCreated === 'function' ? options.onCreated : () => {};
    const onClose = typeof options.onClose === 'function' ? options.onClose : () => {};
    const resolveConversationId = () => (
      typeof options.conversationId === 'function'
        ? options.conversationId()
        : options.conversationId
    );

    let busy = false;
    let workspacePath = null;

    function setError(value) {
      setText(elements.error, value);
    }

    function syncWorkspacePath() {
      if (elements.workspacePath && 'value' in elements.workspacePath) {
        elements.workspacePath.value = workspacePath || '';
      }
    }

    function setBusy(value) {
      busy = Boolean(value);
      setDisabled(elements.submit, busy);
      setDisabled(elements.cancel, busy);
      setDisabled(elements.chooseFolder, busy);
    }

    function reset() {
      busy = false;
      workspacePath = null;
      if (elements.name && 'value' in elements.name) elements.name.value = '';
      if (elements.objective && 'value' in elements.objective) elements.objective.value = '';
      setError('');
      syncWorkspacePath();
      setBusy(false);
    }

    function open() {
      reset();
      if (elements.backdrop && 'hidden' in elements.backdrop) elements.backdrop.hidden = false;
      if (elements.name && typeof elements.name.focus === 'function') elements.name.focus();
    }

    function close() {
      if (elements.backdrop && 'hidden' in elements.backdrop) elements.backdrop.hidden = true;
      reset();
      onClose();
    }

    function isOpen() {
      return Boolean(elements.backdrop && elements.backdrop.hidden === false);
    }

    async function chooseFolder() {
      if (busy || !bridge.folders || typeof bridge.folders.choose !== 'function') return null;
      try {
        const paths = await bridge.folders.choose();
        if (!Array.isArray(paths) || !paths.length) return null;
        const picked = text(paths[0]);
        if (!picked) return null;
        // O seletor nativo so escolhe o caminho. A autorizacao de escopo acontece
        // no processo principal, dentro de orion:project:create, somente no submit.
        workspacePath = picked;
        syncWorkspacePath();
        setError('');
        return picked;
      } catch (error) {
        setError(messageOf(error));
        return null;
      }
    }

    async function submit() {
      if (busy) return null;

      let normalized;
      try {
        normalized = normalizeProjectDraft({
          name: elements.name ? elements.name.value : '',
          objective: elements.objective ? elements.objective.value : '',
          workspacePath
        }, resolveConversationId());
      } catch (error) {
        setError(messageOf(error));
        return null;
      }

      setBusy(true);
      setError('');
      try {
        if (!bridge.projects || typeof bridge.projects.create !== 'function') {
          throw new Error('A criação de projetos não está disponível neste runtime.');
        }
        const project = await bridge.projects.create(normalized);
        onCreated(project);
        close();
        notify(`Projeto "${(project && project.name) || normalized.name}" criado.`);
        return project;
      } catch (error) {
        setError(messageOf(error));
        return null;
      } finally {
        setBusy(false);
      }
    }

    return {
      open,
      close,
      isOpen,
      chooseFolder,
      submit,
      reset,
      get workspacePath() { return workspacePath; },
      get busy() { return busy; }
    };
  }

  return { normalizeProjectDraft, createProjectModalController };
});
