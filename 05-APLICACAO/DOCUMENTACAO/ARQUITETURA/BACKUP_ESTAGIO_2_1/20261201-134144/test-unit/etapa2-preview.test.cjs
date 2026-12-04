'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const APP_DIR = path.resolve(__dirname, '..', '..');
const shell = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'pro-shell.js'), 'utf8');
const css = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'pro.css'), 'utf8');
const main = fs.readFileSync(path.join(APP_DIR, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(APP_DIR, 'index.html'), 'utf8');

function loadApi() {
  const context = vm.createContext({
    window: { orion: {} },
    document: { getElementById: () => null, readyState: 'complete' },
    setTimeout,
    clearTimeout,
    console
  });
  context.__ORION_PRO_NO_BOOT__ = true;
  vm.runInContext(shell, context);
  return context.__ORION_PRO_TEST__;
}

function extractFunction(name) {
  const marker = sourceStart(name);
  assert.notEqual(marker, -1, 'função ' + name + ' não encontrada');
  let depth = 0;
  let opened = false;
  for (let index = marker; index < shell.length; index += 1) {
    const char = shell[index];
    if (char === '{') { depth += 1; opened = true; }
    else if (char === '}') {
      depth -= 1;
      if (opened && depth === 0) return shell.slice(marker, index + 1);
    }
  }
  throw new Error('função ' + name + ' não foi fechada');
}

function sourceStart(name) {
  const asyncStart = shell.indexOf('async function ' + name + '(');
  if (asyncStart >= 0) return asyncStart;
  return shell.indexOf('function ' + name + '(');
}

test('Etapa 2 preserva a sidebar da Etapa 1 e o compositor homologado', () => {
  assert.equal((shell.match(/id="proSidebarModeBtn"/g) || []).length, 1);
  assert.match(shell, /applySidebarMode\(clean\.sidebarMode\)/);
  assert.doesNotMatch(shell, /id="proSidebarToggle"|id="proSidebarCollapse"/);
  assert.match(css, /\.pro-app\[data-sidebar-mode="compact"\]/);
  assert.match(css, /@media \(max-width: 900px\) \{\n  \.pro-app \{ grid-template-columns: minmax\(0, 1fr\); \}\n  \.pro-main \{ grid-column: 1; \}/);
  const header = shell.match(/<header class="pro-header"[\s\S]*?<\/header>/);
  assert.ok(header);
  assert.equal((header[0].match(/class="pro-icon-btn"/g) || []).length, 2);
  assert.doesNotMatch(header[0], /proSidebarModeBtn/);
  const composer = shell.match(/<div class="pro-composer-row">[\s\S]*?<button class="pro-send-btn" id="proSend"/);
  assert.ok(composer);
  assert.match(composer[0], /id="proAttach"[^>]*aria-label="Anexar arquivos"/);
  assert.match(composer[0], /id="proAgentButton"[\s\S]*?<button class="pro-send-btn" id="proSend"/);
  assert.doesNotMatch(composer[0], /proAttachFolder|id="proClear"/);
});

test('Chat e Preview são irmãos no pro-main com divisória acessível', () => {
  const mainBlock = shell.match(/<main class="pro-main" id="proMain">([\s\S]*?)<\/main>/);
  assert.ok(mainBlock, 'pro-main não encontrado');
  const body = mainBlock[1];
  for (const id of ['proHeader', 'proScroll', 'proComposer']) {
    assert.equal(body.includes(id === 'proHeader' ? 'class="pro-header"' : id === 'proScroll' ? 'id="proScroll"' : 'id="proComposer"'), true);
  }
  assert.match(body, /<div class="pro-splitter" id="proSplitter"[^>]*role="separator"[^>]*tabindex="0"[^>]*aria-orientation="vertical"[^>]*aria-label="Redimensionar Chat e Preview"[^>]*aria-valuemin="\d+"[^>]*aria-valuemax="\d+"[^>]*aria-valuenow="\d+"/);
  assert.match(body, /<span class="pro-splitter-grip" aria-hidden="true"><i><\/i><i><\/i><\/span>/);
  assert.match(body, /<section class="pro-preview" id="proPreview"[^>]*aria-label="Pré-visualização"/);
  assert.match(body, /<h2>Pré-visualização \(Preview\)<\/h2>/);
  assert.match(body, /id="proPreviewRefresh"/);
  assert.match(body, /id="proPreviewExpand"[^>]*aria-pressed="false"/);
  assert.match(body, /id="proPreviewMeta" hidden/);
  assert.match(body, /id="proPreviewContent" tabindex="-1"/);
  assert.doesNotMatch(body, /proPreviewPick|Escolher arquivo/);
  assert.doesNotMatch(shell, /Selecione um arquivo, gere um conteúdo ou solicite uma visualização na conversa para exibir aqui\./);
  for (const id of ['proMain', 'proSplitter', 'proPreview', 'proPreviewRefresh', 'proPreviewExpand', 'proPreviewMeta', 'proPreviewContent']) {
    assert.equal((shell.match(new RegExp('id="' + id + '"', 'g')) || []).length, 1, 'id duplicado: ' + id);
    assert.ok(shell.includes("'" + id + "'"), 'ref ausente: ' + id);
  }
  assert.match(shell, /refs\.proSplitter\.addEventListener\('pointerdown', onSplitterPointerDown\)/);
  assert.match(shell, /refs\.proSplitter\.addEventListener\('pointermove', onSplitterPointerMove\)/);
  assert.match(shell, /refs\.proSplitter\.addEventListener\('pointerup', onSplitterPointerUp\)/);
  assert.match(shell, /refs\.proSplitter\.addEventListener\('pointercancel', onSplitterPointerCancel\)/);
  assert.match(shell, /refs\.proSplitter\.addEventListener\('keydown', onSplitterKeyDown\)/);
  assert.match(shell, /setPointerCapture\(event\.pointerId\)/);
  assert.match(shell, /releasePointerCapture\(event\.pointerId\)/);
  assert.match(shell, /event\.key === 'ArrowLeft'/);
  assert.match(shell, /event\.key === 'ArrowRight'/);
  assert.match(shell, /event\.key === 'Home'/);
  assert.match(shell, /event\.key === 'End'/);
  assert.match(shell, /window\.addEventListener\('resize'/);
});

test('limites dinâmicos preservam Chat e Preview em todas as larguras', () => {
  const api = loadApi();
  assert.equal(typeof api.previewBounds, 'function');
  for (const available of [1656, 1302, 1102, 1018, 760, 814]) {
    const bounds = api.previewBounds(available);
    assert.ok(bounds.chatMin >= 180 && bounds.chatMin <= 420);
    assert.ok(bounds.previewMin >= 150 && bounds.previewMin <= 360);
    assert.ok(bounds.chatMax >= bounds.chatMin);
    assert.ok(bounds.chatMax <= Math.min(available - bounds.previewMin, available * 0.75 + 0.001));
    assert.ok(bounds.chatMin + bounds.previewMin <= available);
  }
  const wide = api.previewBounds(1656);
  assert.equal(wide.chatMin, 420);
  assert.equal(wide.previewMin, 360);
  const narrow = api.previewBounds(760);
  assert.ok(narrow.chatMin < 420 && narrow.previewMin < 360);
  assert.match(shell, /const PREVIEW_SPLITTER_PX = 6;/);
  assert.match(shell, /const PREVIEW_DEFAULT_RATIO = 0\.55;/);
  assert.match(css, /grid-template-columns: var\(--pro-chat-width, minmax\(0, 1fr\)\) var\(--pro-splitter-width, 6px\) var\(--pro-preview-width, minmax\(0, 1fr\)\)/);
  assert.match(css, /\.pro-main\.preview-expanded \{ grid-template-columns: minmax\(0, 1fr\) 0 0; \}/);
  assert.match(css, /@media \(max-width: 759px\) \{\n  \.pro-main \{ grid-template-columns: minmax\(0, 1fr\) 0 0; \}/);
  assert.match(css, /\.pro-splitter[\s\S]{0,400}?cursor: col-resize/);
  assert.match(css, /body\.pro-resizing,\nbody\.pro-resizing \* \{ cursor: col-resize !important; user-select: none; \}/);
});

test('proporção chatPreviewRatio usa somente a preferência existente', async () => {
  const api = loadApi();
  assert.equal(api.DEFAULTS.chatPreviewRatio, 0.55);
  assert.equal(api.normalizeSettings({ chatPreviewRatio: 0.7 }).chatPreviewRatio, 0.7);
  assert.equal(api.normalizeSettings({ chatPreviewRatio: 5 }).chatPreviewRatio, 0.8);
  assert.equal(api.normalizeSettings({ chatPreviewRatio: -1 }).chatPreviewRatio, 0.2);
  assert.equal(api.normalizeSettings({ chatPreviewRatio: 'abc' }).chatPreviewRatio, 0.55);
  assert.match(shell, /chatPreviewRatio: settings\.chatPreviewRatio/);
  assert.match(shell, /async function setChatPreviewRatio\(ratio\)/);
  assert.match(shell, /\{ chatPreviewRatio: value \}/);
  assert.doesNotMatch(shell, /localStorage.*chatPreviewRatio/);
  assert.match(shell, /await setChatPreviewRatio\(renderedChatRatio\(\)\)/);

  const sourceFn = extractFunction('setChatPreviewRatio');
  const payloads = [];
  const state = { settings: { chatPreviewRatio: 0.55 } };
  const setRatio = new Function('state', 'clampPreviewRatio', 'persistComposerSetting',
    'return ' + sourceFn)(
    state,
    (value) => Math.min(0.8, Math.max(0.2, value)),
    async (patch) => { payloads.push(patch); Object.assign(state.settings, patch); return true; }
  );
  assert.equal(await setRatio(0.61), true);
  assert.deepEqual(payloads, [{ chatPreviewRatio: 0.61 }]);
  assert.equal(await setRatio(0.61), true);
  assert.equal(payloads.length, 1, 'valor igual não deve gravar novamente');
});

test('backend valida e persiste a proporção sem novo storage ou IPC', () => {
  assert.match(main, /function sanitizeUiSettings\(input\) \{[\s\S]*?chatPreviewRatio:/);
  assert.match(main, /raw\.chatPreviewRatio === undefined \|\| !Number\.isFinite\(ratio\)/);
  assert.match(main, /Math\.min\(0\.8, Math\.max\(0\.2, ratio\)\)/);
  assert.match(main, /\.\.\.sanitizeUiSettings\(current\)/);
  assert.match(main, /\.\.\.ui/);
  assert.match(main, /saveJsonAtomic\(SETTINGS_FILE, persisted\)/);
  assert.doesNotMatch(preload, /preview|splitter/i);
  assert.doesNotMatch(shell, /ipcRenderer|orion:save-settings|orion:get-settings/);
  assert.match(indexHtml, /default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'none'/);
  assert.doesNotMatch(shell, /src="\$|innerHTML = attachment|onclick=|javascript:/);
  assert.match(shell, /image\.src = imageUrl/);
  assert.ok(shell.includes('data:image\\/(?:png|jpeg|webp);base64,'));
  assert.doesNotMatch(shell, /createObjectURL|new Function\(|eval\(|<iframe|allow-scripts|blob:/i);
  assert.equal((shell.match(/selectAttachments\(\)/g) || []).length, 1, 'seletor de arquivos deve pertencer somente ao compositor');
});

test('Preview implementa estados reais e fontes sem mensagens artificiais', () => {
  for (const status of ['empty', 'loading', 'content', 'unsupported', 'unavailable', 'error']) {
    assert.ok(shell.includes("'" + status + "'"), 'estado ausente: ' + status);
  }
  assert.match(shell, /if \(preview\.status === 'empty'\)/);
  assert.match(shell, /if \(preview\.status === 'loading'\)/);
  assert.match(shell, /if \(preview\.status === 'content'\)|preview\.status !== 'content'/);
  assert.match(shell, /if \(preview\.status === 'unsupported'\)/);
  assert.match(shell, /if \(preview\.status === 'unavailable'\)/);
  assert.match(shell, /if \(preview\.status === 'error'\)/);
  assert.match(shell, /attachment\.previewDataUrl/);
  assert.match(shell, /attachment\.extractedText/);
  assert.doesNotMatch(shell, /lastAssistantMessage\(\)/);
  assert.equal((shell.match(/selectAttachments\(\)/g) || []).length, 1);
  assert.doesNotMatch(shell, /sendMessage\([^)]*preview|preview.*sendMessage/);
  assert.match(shell, /togglePreviewExpanded\(force\)/);
  assert.match(shell, /main\.classList\.toggle\('preview-expanded', expanded\)/);
  assert.match(shell, /aria-pressed', String\(expanded\)/);
  assert.match(shell, /function showPreviewText\(name, text, markdown\)/);
  assert.match(shell, /setPreviewState\(unsupported \? 'unsupported' : 'error', reason\)/);
  assert.match(shell, /text: typeof attachment\.extractedText === 'string' \? attachment\.extractedText : ''/);
  assert.match(shell, /refs\.proPreview\.dataset\.state = preview\.status/);
  assert.doesNotMatch(shell, /setInterval\([^)]*preview/i);
});

test('Preview remove o estado vazio, o selo e o botão de escolher arquivo', () => {
  const mainBlock = shell.match(/<main class="pro-main" id="proMain">([\s\S]*?)<\/main>/);
  const body = mainBlock[1];
  assert.doesNotMatch(body, /proPreviewPick|proPreviewFoot|Escolher arquivo/);
  assert.doesNotMatch(body, /pro-preview-empty|pro-preview-sources|pro-preview-source/);
  assert.doesNotMatch(shell, /Última resposta ORION IA/);
  assert.doesNotMatch(shell, /Selecione um arquivo, gere um conteúdo|solicite uma visualização/);
  assert.doesNotMatch(shell, /function pickPreviewFile/);
  assert.doesNotMatch(css, /\.pro-preview-empty|\.pro-preview-sources|\.pro-preview-source|\.pro-preview-foot/);
  assert.doesNotMatch(css, /grid-template-rows: auto auto minmax\(0, 1fr\) auto/);
  assert.match(css, /grid-template-rows: auto auto minmax\(0, 1fr\)/);
});

test('seletor CÓDIGO | INTERFACE é compacto, imediato e sem efeitos colaterais', () => {
  const head = shell.match(/<header class="pro-preview-head">([\s\S]*?)<\/header>/);
  assert.ok(head);
  assert.match(head[0], /<h2>Pré-visualização \(Preview\)<\/h2>/);
  assert.match(head[0], /id="proPreviewMode"[^>]*role="radiogroup"[^>]*aria-label="Modo de visualização"/);
  assert.match(head[0], /id="proPreviewModeCode"[^>]*role="radio"[^>]*aria-checked="true"[^>]*data-preview-mode="code"[^>]*>CÓDIGO<\/button>/);
  assert.match(head[0], /id="proPreviewModeInterface"[^>]*role="radio"[^>]*aria-checked="false"[^>]*data-preview-mode="interface"[^>]*>INTERFACE<\/button>/);
  assert.ok(head[0].indexOf('Pré-visualização (Preview)') < head[0].indexOf('proPreviewMode'));
  assert.ok(head[0].indexOf('proPreviewMode') < head[0].indexOf('proPreviewRefresh'));
  assert.match(head[0], /id="proPreviewRefresh"/);
  assert.match(head[0], /id="proPreviewExpand"/);
  assert.match(css, /\.pro-preview-mode-btn \{[^}]*font-size: 9px/);
  assert.match(shell, /function normalizePreviewMode\(value\)/);
  assert.match(shell, /function syncPreviewMode\(render\)/);
  assert.match(shell, /function setPreviewMode\(mode\)/);
  assert.match(shell, /refs\.proPreviewModeCode\.addEventListener\('click', \(\) => setPreviewMode\('code'\)\)/);
  assert.match(shell, /refs\.proPreviewModeInterface\.addEventListener\('click', \(\) => setPreviewMode\('interface'\)\)/);
  assert.doesNotMatch(shell, /setPreviewMode[\s\S]{0,160}selectAttachments|setPreviewMode[\s\S]{0,160}sendMessage/);
  assert.match(shell, /previewMode: item\.previewMode === 'interface' \? 'interface' : 'code'/);
  assert.match(shell, /previewMode: 'code'/);
  assert.match(shell, /chat\.previewMode = value/);
  assert.match(shell, /resetPreviewForChatChange\(\)/);
});

test('modo CÓDIGO usa pré monoespaçado e modo INTERFACE exige fonte renderizável', () => {
  assert.match(shell, /function extractRenderableHtml\(value\)/);
  assert.match(shell, /function sanitizePreviewHtml\(html\)/);
  assert.match(shell, /function stripUnsafeInlineStyles\(html\)/);
  assert.match(shell, /parseFromString\(stripUnsafeInlineStyles\(html\), 'text\/html'\)/);
  assert.ok(shell.includes(".replace(/<style\\b[^>]*>[\\s\\S]*?(?:<\\/style\\s*>|$)/gi, '')"));
  assert.ok(shell.includes(".replace(/\\sstyle\\s*=\\s*(?:\"[^\"]*\"?|'[^']*'?|[^\\s>]+)/gi, '')"));
  assert.match(shell, /PREVIEW_MAX_HTML_CHARS = 20000/);
  assert.match(shell, /PREVIEW_MAX_NODES = 1200/);
  assert.match(shell, /if \(mode === 'interface'\)/);
  assert.match(shell, /imageUrl/);
  assert.ok(shell.includes('preview.markdown === true || /\\.md$/i.test(name)'));
  assert.match(shell, /const html = extractRenderableHtml\(text\)/);
  assert.match(shell, /const visual = html \? sanitizePreviewHtml\(html\) : null/);
  assert.match(shell, /note\('Sem visualização renderizável', 'Não há HTML renderizável para este item\.'/);
  assert.doesNotMatch(shell, /note\([^)]*code\.textContent[^)]*\)/);
  assert.match(shell, /className = 'pro-code-viewer'/);
  assert.match(shell, /className = 'pro-code-line-content'/);
  assert.match(shell, /appendHighlightedCode\(content, text, language\)/);
  assert.match(css, /\.pro-code-viewer \{[^}]*font-family: Consolas, "Cascadia Code", ui-monospace, monospace/);
  assert.match(css, /\.pro-code-line-content \{[^}]*white-space: pre/);
  assert.match(css, /\.pro-preview-interface \{/);
  assert.doesNotMatch(shell, /createElement\('iframe'|<iframe|allow-scripts|createObjectURL|blob:/i);
});

test('streaming nunca alimenta CÓDIGO e só atualiza INTERFACE na conversa de origem', () => {
  const fn = extractFunction('appendDelta');
  assert.match(fn, /assistant\.content \+= data\.content/);
  assert.match(fn, /state\.requestConversationId && data\.conversationId && data\.conversationId !== state\.requestConversationId/);
  assert.match(fn, /state\.activeChatId !== chat\.id/);
  assert.match(fn, /state\.previewMode === 'interface'/);
  assert.match(fn, /source: 'generated'/);
  assert.doesNotMatch(fn, /state\.codePreview|renderWorkspaceCodePreview|showPreviewText|showPreviewAttachment|sendMessage|selectAttachments/);
  assert.match(shell, /assistant\.notice = useStream/);
  assert.match(shell, /bridge\.onChatDelta\(appendDelta\)/);
});

test('botão de copiar do CÓDIGO reusa o clipboard do chat e confirma a ação', () => {
  assert.match(shell, /async function copyText\(text\)/);
  assert.match(shell, /async function copyCodeButton\(button\)/);
  assert.match(shell, /function setCopyFeedback\(button, ok\)/);
  assert.match(shell, /button\.closest\('\.pro-code, \.pro-preview-code-block'\)/);
  assert.match(shell, /block\.querySelector\('code'\) \|\| block\.querySelector\('\.pro-preview-code'\)/);
  assert.match(shell, /await copyText\(target \? target\.textContent : ''\)/);
  assert.match(shell, /refs\.proPreviewContent\.addEventListener\('click', async \(event\)/);
  assert.match(shell, /icon\('copy'\)/);
  assert.match(css, /\.pro-preview-code-block \{ position: relative; \}/);
  assert.match(css, /\.pro-preview-code-block \.pro-code-copy \{[^}]*top: 6px; right: 8px/);
  assert.match(css, /\.pro-code-copy\[data-copy-state="ok"\]::after \{ content: 'Copiado'/);
  assert.match(css, /\.pro-code-copy\[data-copy-state="error"\]::after \{ content: 'Falha'/);
  assert.match(preload, /copyText: \(text\) => ipcRenderer\.invoke\('orion:copy-text', text\)/);
});

test('paleta escura é centralizada e harmoniza chat, sidebar e Preview', () => {
  const dark = css.match(/body\.pro-active \{([\s\S]*?)\}/);
  assert.ok(dark);
  assert.match(dark[1], /--pro-bg: #121216;/);
  assert.match(dark[1], /--pro-sidebar: #16161b;/);
  assert.match(dark[1], /--pro-panel: #19191e;/);
  assert.match(dark[1], /--pro-code: #101014;/);
  assert.match(css, /\.pro-main \{[^}]*background: var\(--pro-bg\)/);
  assert.match(css, /\.pro-preview \{[^}]*background: var\(--pro-panel\)/);
  assert.match(css, /\.pro-preview-code \{[^}]*background: var\(--pro-code\)/);
  assert.match(css, /\.pro-code \{[^}]*background: var\(--pro-code\)/);
  assert.doesNotMatch(css, /#0a0a0c|#101013|#17171b/);
});
