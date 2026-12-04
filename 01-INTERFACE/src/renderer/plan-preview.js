'use strict';

(function (global) {
  function displayText(value, limit = 500) {
    return typeof value === 'string'
      ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim().slice(0, limit)
      : '';
  }

  function formatPlan(plan) {
    const lines = [];
    const metadata = plan.metadata && typeof plan.metadata === 'object' ? plan.metadata : {};
    const risk = displayText(metadata.riskLevel, 80);
    const riskLabels = { low: 'baixo', medium: 'moderado', high: 'alto' };
    if (risk) lines.push('Nível de risco: ' + (riskLabels[risk.toLowerCase()] || risk));
    if (metadata.requiresHumanApproval === true) lines.push('Aprovação humana necessária.');
    lines.push('Etapas previstas:');
    plan.steps.forEach((step, index) => {
      const current = step && typeof step === 'object' ? step : {};
      const data = current.data && typeof current.data === 'object' ? current.data : {};
      const title = displayText(current.title) || displayText(data.description) ||
        displayText(current.kind, 80) || 'Etapa ' + (index + 1);
      lines.push((index + 1) + '. ' + title);
      const description = displayText(data.description);
      if (description && description !== title) lines.push('   ' + description);
    });
    return lines.join('\n');
  }

  function friendlyError(error) {
    const detail = String(error && error.message || error || 'Erro desconhecido')
      .split('\n')[0]
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .trim()
      .slice(0, 220);
    return detail || 'Erro desconhecido';
  }

  function createPlanPreviewController({ bridge, elements, getContext = () => ({}) }) {
    if (!elements || typeof elements !== 'object') {
      throw new Error('Elementos da prévia de plano inválidos.');
    }

    let busy = false;

    function setStatus(message, state) {
      if (!elements.status) return;
      elements.status.textContent = message;
      if (elements.status.dataset) elements.status.dataset.state = state || '';
    }

    async function generate(task) {
      if (busy) return null;
      const request = String(task || '').trim();
      if (!request) {
        setStatus('Descreva a tarefa para gerar uma prévia.', 'error');
        return null;
      }
      if (request.length > 4000) {
        setStatus('A descrição da tarefa excede o limite de 4.000 caracteres.', 'error');
        return null;
      }
      if (!bridge || typeof bridge.previewTaskPlan !== 'function') {
        setStatus('A prévia de planejamento não está disponível neste runtime.', 'error');
        return null;
      }

      busy = true;
      if (elements.generateButton) {
        elements.generateButton.disabled = true;
        elements.generateButton.setAttribute('aria-busy', 'true');
      }
      if (elements.output) {
        elements.output.textContent = '';
        elements.output.hidden = true;
      }
      setStatus('Analisando a tarefa e o workspace autorizado…', 'busy');

      try {
        const context = getContext();
        if (!context || typeof context !== 'object' || Array.isArray(context)) {
          throw new Error('Contexto de planejamento inválido.');
        }
        const plan = await bridge.previewTaskPlan(request, context);
        if (!plan || typeof plan !== 'object' || Array.isArray(plan) ||
            !Array.isArray(plan.steps) || plan.steps.length === 0) {
          throw new Error('O motor retornou um plano inválido ou sem etapas.');
        }
        if (elements.output) {
          elements.output.textContent = formatPlan(plan);
          elements.output.hidden = false;
        }
        setStatus(
          'Prévia gerada com ' + plan.steps.length + ' etapa(s). Nada foi executado.',
          'success'
        );
        return plan;
      } catch (error) {
        setStatus('Falha ao gerar a prévia: ' + friendlyError(error), 'error');
        return null;
      } finally {
        busy = false;
        if (elements.generateButton) {
          elements.generateButton.disabled = false;
          elements.generateButton.setAttribute('aria-busy', 'false');
        }
      }
    }

    return { generate, isBusy: () => busy };
  }

  const api = { createPlanPreviewController, formatPlan };
  global.ORION_PLAN_PREVIEW = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
