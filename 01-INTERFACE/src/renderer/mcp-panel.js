'use strict';

// Etapa 4 — painel MCP. Exibe exclusivamente o estado real do broker e
// valida configuracoes manuais no processo principal, sem abrir conexoes.

function statusToView(status = {}) {
  const connected = status.mcpConnected === true;
  const state = String(status.brokerState || 'indefinido').slice(0, 40);
  const error = status.brokerError ? String(status.brokerError).slice(0, 500) : '';
  const tools = Array.isArray(status.tools) ? status.tools : [];
  const scopes = Array.isArray(status.scopes) ? status.scopes : [];
  return Object.freeze({
    connected,
    state,
    error,
    toolCount: tools.length,
    tools: Object.freeze(tools.map((tool) => ({
      tool: String(tool.tool || '').slice(0, 120),
      displayName: String(tool.display_name || tool.tool || '').slice(0, 120),
      permissions: tool.permissions && typeof tool.permissions === 'object' ? tool.permissions : {}
    }))),
    scopes: Object.freeze(scopes.map((scope) => ({
      path: String(scope.path || '').slice(0, 500),
      label: String(scope.label || scope.path || 'escopo').slice(0, 160)
    })))
  });
}

function createMcpPanelController({ bridge, elements, notify = () => {} }) {
  if (!bridge || !elements || !elements.state) throw new Error('Controlador MCP invalido.');

  function renderStatus(status) {
    const view = statusToView(status);
    elements.state.textContent = view.connected
      ? `Conectado · broker ${view.state} · ${view.toolCount} ferramenta(s)`
      : `Desconectado · broker ${view.state}${view.error ? ' · ' + view.error : ''}`;
    if (elements.toolList) {
      elements.toolList.replaceChildren();
      if (!view.tools.length) {
        const empty = document.createElement('li');
        empty.textContent = 'Nenhuma ferramenta disponível.';
        elements.toolList.appendChild(empty);
      }
      for (const tool of view.tools) {
        const item = document.createElement('li');
        item.textContent = `${tool.displayName} (${tool.tool})`;
        elements.toolList.appendChild(item);
      }
    }
    if (elements.scopes) {
      elements.scopes.replaceChildren();
      if (!view.scopes.length) {
        const empty = document.createElement('li');
        empty.textContent = 'Nenhum escopo ativo.';
        elements.scopes.appendChild(empty);
      }
      for (const scope of view.scopes) {
        const item = document.createElement('li');
        item.textContent = scope.label;
        item.title = scope.path;
        elements.scopes.appendChild(item);
      }
    }
    return view;
  }

  async function insertTemplate() {
    try {
      const result = await bridge.mcp.template();
      const config = result?.config || result;
      if (elements.configInput) {
        elements.configInput.value = JSON.stringify(config, null, 2);
      }
      if (elements.validationStatus) {
        elements.validationStatus.textContent = 'Modelo real carregado. A validação consulta a AccessPolicy antes de qualquer aplicação.';
      }
      return config;
    } catch (error) {
      if (elements.validationStatus) elements.validationStatus.textContent = `Falha ao carregar modelo: ${error.message}`;
      return null;
    }
  }

  async function validate() {
    const raw = String(elements.configInput?.value || '').trim();
    if (!raw) {
      notify('Cole uma configuração MCP antes de validar.');
      return null;
    }
    let config;
    try {
      config = JSON.parse(raw);
    } catch {
      if (elements.validationStatus) elements.validationStatus.textContent = 'JSON inválido.';
      return null;
    }
    if (elements.validationStatus) elements.validationStatus.textContent = 'Validando configuração...';
    try {
      const result = await bridge.mcp.validateConfig(config);
      if (elements.validationStatus) {
        elements.validationStatus.textContent = result?.valid
          ? 'Configuração válida para o runtime atual. Nenhum servidor adicional foi iniciado.'
          : 'Configuração rejeitada.';
      }
      notify('Configuração MCP validada.');
      return result;
    } catch (error) {
      if (elements.validationStatus) elements.validationStatus.textContent = `Configuração rejeitada: ${error.message}`;
      return null;
    }
  }

  return { renderStatus, insertTemplate, validate, statusToView };
}

const mcpPanelApi = { statusToView, createMcpPanelController };
if (typeof window !== 'undefined') window.ORION_MCP_PANEL = mcpPanelApi;
if (typeof module !== 'undefined' && module.exports) module.exports = mcpPanelApi;
