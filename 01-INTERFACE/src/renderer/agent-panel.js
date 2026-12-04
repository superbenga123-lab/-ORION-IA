'use strict';

// Etapa 4 — painel Agente. Recursos sem backend real ficam desabilitados
// pela flag enviada pelo processo principal; nunca sao simulados.

function policyToRows(policy = {}) {
  return Object.freeze([
    { label: 'Confirmação de consultas de leitura', value: policy.confirmReadTools === true ? 'Obrigatória' : 'Desligada', enabled: policy.confirmReadTools === true },
    { label: 'Execução via shell', value: policy.allowShell === true ? 'Permitida' : 'Bloqueada', enabled: policy.allowShell === true },
    { label: 'Argumentos arbitrários', value: policy.allowArbitraryArguments === true ? 'Permitidos' : 'Bloqueados', enabled: policy.allowArbitraryArguments === true },
    { label: 'Timeout máximo', value: `${Number(policy.maxTimeoutMs || 0)} ms`, enabled: Number(policy.maxTimeoutMs || 0) > 0 },
    { label: 'Ferramentas registradas', value: String(Number(policy.toolCount || 0)), enabled: Number(policy.toolCount || 0) > 0 }
  ]);
}

function toggleStates(features = {}, settings = {}) {
  return Object.freeze({
    visionSubagent: features.visionSubagent === true,
    webSearch: features.webSearch === true,
    crossSessionMemory: features.crossSessionMemory === true,
    browserData: features.browserData === true,
    allowedSites: features.allowedSites === true,
    parallelExploration: features.parallelExploration === true,
    autoRenameOnBranch: settings.autoRenameOnBranch === true,
    allowParallel: settings.allowParallel === true,
    confirmReadTools: settings.confirmReadTools === true
  });
}

function createAgentPanelController({ bridge, elements, getSettings = () => ({}), getFeatures = () => ({}), notify = () => {}, onSettingsChange = () => {} }) {
  if (!bridge || !elements || !elements.modelSelect) throw new Error('Controlador do painel Agente invalido.');

  function renderModels(models, selectedModelId, cloudActive) {
    const select = elements.modelSelect;
    select.replaceChildren();
    const list = Array.isArray(models) ? models : [];
    if (!list.length) {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = 'Nenhum modelo GGUF detectado';
      select.appendChild(option);
      select.disabled = true;
      return;
    }
    select.disabled = Boolean(cloudActive);
    for (const model of list) {
      const option = document.createElement('option');
      option.value = String(model.id);
      option.textContent = String(model.name || model.id).slice(0, 120);
      select.appendChild(option);
    }
    const preferred = list.some((model) => model.id === selectedModelId) ? selectedModelId : list[0].id;
    select.value = String(preferred);
  }

  function renderPolicy(policy) {
    if (!elements.policyList) return;
    elements.policyList.replaceChildren();
    for (const row of policyToRows(policy)) {
      const entry = document.createElement('div');
      entry.className = 'control-entry';
      const label = document.createElement('strong');
      label.textContent = row.label;
      const value = document.createElement('span');
      value.className = 'session-badge' + (row.enabled ? '' : ' archived');
      value.textContent = row.value;
      entry.append(label, value);
      elements.policyList.appendChild(entry);
    }
    if (elements.policyStatus) {
      elements.policyStatus.textContent = policy.available
        ? 'Política lida do registro de ferramentas deste runtime.'
        : 'Registro de ferramentas indisponível; valores conservadores aplicados.';
    }
  }

  function applyFlags() {
    const flags = toggleStates(getFeatures(), getSettings());
    const bindings = [
      ['visionToggle', flags.visionSubagent, 'Subagente de visão indisponível neste runtime.'],
      ['webSearchToggle', flags.webSearch, 'Busca na web indisponível: o renderer não abre conexões externas.'],
      ['crossSessionToggle', flags.crossSessionMemory, 'Memória entre sessões indisponível neste runtime.'],
      ['browserDataToggle', flags.browserData, 'Leitura de dados do navegador indisponível neste runtime.'],
      ['allowedSitesInput', flags.allowedSites, 'Lista de sites permitidos indisponível neste runtime.'],
      ['parallelToggle', flags.parallelExploration, 'Pré-visualização paralela de planos indisponível neste runtime.']
    ];
    for (const [key, enabled, reason] of bindings) {
      const control = elements[key];
      if (!control) continue;
      control.disabled = !enabled;
      control.setAttribute('aria-disabled', String(!enabled));
      if (!enabled) control.title = reason;
    }
    if (elements.parallelToggle) elements.parallelToggle.checked = flags.allowParallel;
    if (elements.confirmToggle) {
      elements.confirmToggle.checked = flags.confirmReadTools;
      elements.confirmToggle.disabled = true;
      elements.confirmToggle.title = 'A confirmação de leitura é obrigatória e não pode ser desativada.';
    }
    if (elements.planButton) elements.planButton.disabled = !flags.parallelExploration;
  }

  async function refreshPolicy() {
    try {
      const policy = await bridge.agent.policy();
      renderPolicy(policy);
      return policy;
    } catch (error) {
      if (elements.policyStatus) elements.policyStatus.textContent = `Falha ao ler política: ${error.message}`;
      return null;
    }
  }

  async function previewPlan() {
    const task = String(elements.planInput?.value || '').trim();
    if (!task) {
      notify('Descreva a tarefa para gerar um plano.');
      return null;
    }
    if (elements.planStatus) elements.planStatus.textContent = 'Gerando plano...';
    try {
      const plan = await bridge.reasoning.plan(task, {
        allowParallel: elements.parallelToggle?.checked === true,
        preventRisky: true
      });
      if (elements.planOutput) {
        elements.planOutput.textContent = JSON.stringify(plan, null, 2).slice(0, 12000);
      }
      if (elements.planStatus) elements.planStatus.textContent = 'Plano gerado pelo motor de raciocínio real.';
      return plan;
    } catch (error) {
      if (elements.planStatus) elements.planStatus.textContent = `Falha ao gerar plano: ${error.message}`;
      return null;
    }
  }

  return { renderModels, renderPolicy, applyFlags, refreshPolicy, previewPlan, policyToRows, toggleStates };
}

const agentPanelApi = { policyToRows, toggleStates, createAgentPanelController };
if (typeof window !== 'undefined') window.ORION_AGENT_PANEL = agentPanelApi;
if (typeof module !== 'undefined' && module.exports) module.exports = agentPanelApi;
