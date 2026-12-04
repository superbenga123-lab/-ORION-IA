'use strict';

// Etapa 4 — visualizador local de diff unificado. Nao ha servico de diff no
// runtime; a ferramenta apenas apresenta, com escape, um texto colado pelo
// usuario. Nenhum comando e executado e nenhum HTML externo e confiado.

function escapeHtml(value) {
  return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function parseUnifiedDiff(input) {
  const text = String(input || '').replace(/\r\n?/g, '\n');
  if (!text.trim()) return Object.freeze({ lines: Object.freeze([]), hunkCount: 0 });
  let hunkIndex = -1;
  const lines = text.split('\n').map((raw) => {
    if (/^@@/.test(raw)) {
      hunkIndex += 1;
      return Object.freeze({ type: 'hunk', text: raw, hunkIndex });
    }
    if (/^(diff --git|--- |\+\+\+ |index |new file|deleted file)/.test(raw)) {
      return Object.freeze({ type: 'meta', text: raw, hunkIndex: Math.max(hunkIndex, 0) });
    }
    if (raw.startsWith('+')) return Object.freeze({ type: 'add', text: raw.slice(1), hunkIndex });
    if (raw.startsWith('-')) return Object.freeze({ type: 'remove', text: raw.slice(1), hunkIndex });
    return Object.freeze({ type: 'context', text: raw.replace(/^ /, ''), hunkIndex });
  });
  return Object.freeze({ lines: Object.freeze(lines), hunkCount: hunkIndex + 1 });
}

function renderUnified(input) {
  const parsed = typeof input === 'string' ? parseUnifiedDiff(input) : input;
  if (!parsed.lines.length) return '<p class="empty-state">Cole um diff unificado para visualizar.</p>';
  return parsed.lines.map((line, index) => {
    const marker = line.type === 'add' ? '+' : line.type === 'remove' ? '-' : line.type === 'hunk' ? '§' : ' ';
    const kind = line.type === 'add' ? 'diff-add' : line.type === 'remove' ? 'diff-remove' : line.type === 'hunk' ? 'diff-hunk' : '';
    const attrs = line.type === 'hunk' ? ` data-hunk="${line.hunkIndex}"` : '';
    return `<div class="diff-line ${kind}"${attrs} data-line="${index}"><span class="diff-marker">${marker}</span><span>${escapeHtml(line.text)}</span></div>`;
  }).join('');
}

function renderSideBySide(input) {
  const parsed = typeof input === 'string' ? parseUnifiedDiff(input) : input;
  if (!parsed.lines.length) return '<p class="empty-state">Cole um diff unificado para visualizar.</p>';
  const rows = [];
  let pendingRemove = [];
  const flush = () => {
    const count = Math.max(pendingRemove.length, 1);
    for (let index = 0; index < count; index += 1) {
      const removed = pendingRemove[index];
      const lineClass = removed ? 'diff-remove' : '';
      rows.push(`<div class="diff-pair"><span class="${lineClass}">${removed ? '-' + escapeHtml(removed) : ''}</span><span></span></div>`);
    }
    pendingRemove = [];
  };
  for (const line of parsed.lines) {
    if (line.type === 'remove') {
      pendingRemove.push(line.text);
      continue;
    }
    if (line.type === 'add') {
      const removed = pendingRemove.shift();
      rows.push(`<div class="diff-pair"><span class="${removed ? 'diff-remove' : ''}">${removed ? '-' + escapeHtml(removed) : ''}</span><span class="diff-add">+${escapeHtml(line.text)}</span></div>`);
      continue;
    }
    flush();
    const kind = line.type === 'hunk' ? 'diff-hunk' : '';
    rows.push(`<div class="diff-pair"><span class="${kind}">${escapeHtml(line.type === 'hunk' ? line.text : '')}</span><span class="${kind}">${escapeHtml(line.type === 'hunk' ? '' : line.text)}</span></div>`);
  }
  flush();
  return rows.join('');
}

function createDiffController({ elements, layout = () => 'unified' }) {
  if (!elements || !elements.output) throw new Error('Controlador de diff invalido.');
  let current = { lines: [], hunkCount: 0 };
  let activeHunk = 0;

  function render(text = elements.input?.value || '') {
    current = parseUnifiedDiff(text);
    activeHunk = 0;
    paint();
    return current;
  }

  function paint() {
    const mode = layout() === 'side-by-side' ? 'side-by-side' : 'unified';
    elements.output.innerHTML = mode === 'side-by-side'
      ? renderSideBySide(current)
      : renderUnified(current);
    if (elements.status) {
      elements.status.textContent = current.lines.length
        ? `${current.lines.length} linha(s) · ${current.hunkCount} bloco(s) · layout ${mode === 'side-by-side' ? 'lado a lado' : 'unificado'}`
        : 'Nenhum diff carregado.';
    }
    highlight();
  }

  function moveHunk(delta) {
    if (!current.hunkCount) return activeHunk;
    activeHunk = Math.max(0, Math.min(current.hunkCount - 1, activeHunk + delta));
    highlight();
    return activeHunk;
  }

  function highlight() {
    const nodes = elements.output.querySelectorAll('[data-hunk]');
    for (const node of nodes) {
      node.classList.toggle('active-hunk', Number(node.dataset.hunk) === activeHunk);
    }
    if (elements.status && current.hunkCount) {
      elements.status.textContent += ` · bloco ${activeHunk + 1}/${current.hunkCount}`;
    }
  }

  return { render, paint, moveHunk, parsed: () => current };
}

const diffViewApi = { escapeHtml, parseUnifiedDiff, renderUnified, renderSideBySide, createDiffController };
if (typeof window !== 'undefined') window.ORION_DIFF_VIEW = diffViewApi;
if (typeof module !== 'undefined' && module.exports) module.exports = diffViewApi;
