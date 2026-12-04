'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP_DIR = path.resolve(__dirname, '..', '..');
const shell = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'pro-shell.js'), 'utf8');
const css = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'pro.css'), 'utf8');

function extractFunction(name) {
  const asyncStart = shell.indexOf('async function ' + name + '(');
  const start = asyncStart >= 0 ? asyncStart : shell.indexOf('function ' + name + '(');
  assert.ok(start >= 0, 'função não encontrada: ' + name);
  let depth = 0;
  let opened = false;
  for (let index = start; index < shell.length; index += 1) {
    if (shell[index] === '{') { depth += 1; opened = true; }
    else if (shell[index] === '}') {
      depth -= 1;
      if (opened && depth === 0) return shell.slice(start, index + 1);
    }
  }
  throw new Error('função não fechada: ' + name);
}

class FakeNode {
  constructor(tagName) {
    this.tagName = tagName || 'node';
    this.children = [];
    this.dataset = {};
    this.attributes = {};
    this.className = '';
    this._text = '';
    this.listeners = {};
  }
  appendChild(child) { this.children.push(child); return child; }
  append(...children) { this.children.push(...children); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name]; }
  addEventListener(type, callback) { this.listeners[type] = callback; }
  replaceChildren() { this.children = []; this._text = ''; }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map(child => child.textContent || '').join(''); }
}
const fakeDocument = {
  createElement: tag => new FakeNode(tag),
  createTextNode: text => ({ textContent: String(text) })
};

function stopHarness(state, cancelChat) {
  const activities = [];
  const toasts = [];
  let updates = 0;
  const bridge = { cancelChat };
  const stop = new Function('state', 'bridge', 'setActivity', 'updateComposer', 'showToast',
    'return ' + extractFunction('stopGeneration'))(
    state,
    bridge,
    (text, busy) => activities.push({ text, busy }),
    () => { updates += 1; },
    (text, timeout) => toasts.push({ text, timeout })
  );
  return { stop, activities, toasts, updates: () => updates };
}

test('1. Envio normal e Interromper dividem o mesmo slot, tamanho e ícones acessíveis', () => {
  const row = shell.match(/<div class="pro-composer-row">[\s\S]*?<div class="pro-hint">/)[0];
  assert.ok(row.indexOf('id="proAgentButton"') < row.indexOf('id="proStop"'));
  assert.ok(row.indexOf('id="proStop"') < row.indexOf('id="proSend"'));
  assert.match(row, /id="proStop" type="button" title="Interromper geração" aria-label="Interromper geração" hidden>\$\{icon\('stop'\)\}<\/button>/);
  assert.doesNotMatch(row, /<span>Interromper<\/span>/);
  assert.match(css, /\.pro-send-btn, \.pro-stop-btn \{[^}]*width: 34px; height: 34px; flex: 0 0 34px/);
  assert.match(css, /\.pro-stop-btn \{ width: 34px; height: 34px; flex: 0 0 34px/);
  assert.doesNotMatch(css, /\.pro-stop-btn \{ width: auto/);
  assert.match(shell, /stop: '<svg[^']*<rect x="7" y="7" width="10" height="10"/);
});

test('2. Durante streaming, Interromper aparece e cancela exatamente o requestId atual', async () => {
  const state = { sending: true, requestId: 'req-stream', cancellingRequestId: null, cancelledRequestId: null };
  const calls = [];
  const harness = stopHarness(state, async requestId => { calls.push(requestId); return true; });
  assert.equal(await harness.stop(), true);
  assert.deepEqual(calls, ['req-stream']);
  assert.equal(state.cancelledRequestId, 'req-stream');
  assert.equal(state.cancellingRequestId, null);
  assert.match(harness.activities.at(-1).text, /Interrompendo/);
  assert.ok(harness.updates() >= 2);
});

test('3. Clique repetido durante o cancelamento não emite dois cancelamentos', async () => {
  const state = { sending: true, requestId: 'req-repeat', cancellingRequestId: null, cancelledRequestId: null };
  const calls = [];
  let resolveCancel;
  const pending = new Promise(resolve => { resolveCancel = resolve; });
  const harness = stopHarness(state, requestId => { calls.push(requestId); return pending; });
  const first = harness.stop();
  const second = harness.stop();
  assert.equal(await second, false);
  assert.equal(calls.length, 1);
  resolveCancel(true);
  assert.equal(await first, true);
  assert.equal(calls.length, 1);
});

test('4. Resposta concluída naturalmente não é convertida em cancelamento', async () => {
  const state = { sending: true, requestId: 'req-natural', cancellingRequestId: null, cancelledRequestId: null };
  const harness = stopHarness(state, async () => false);
  assert.equal(await harness.stop(), false);
  assert.equal(state.cancelledRequestId, null);
  assert.match(harness.activities.at(-1).text, /concluída antes da interrupção/);
});

test('5. Se a requisição terminar durante o clique, nenhum estado novo é marcado como cancelado', async () => {
  const state = { sending: true, requestId: 'req-race', cancellingRequestId: null, cancelledRequestId: null };
  let resolveCancel;
  const pending = new Promise(resolve => { resolveCancel = resolve; });
  const harness = stopHarness(state, () => pending);
  const result = harness.stop();
  state.requestId = null;
  state.sending = false;
  resolveCancel(true);
  assert.equal(await result, false);
  assert.equal(state.cancelledRequestId, null);
  assert.equal(state.cancellingRequestId, null);
});

test('6. Nova mensagem após cancelar recebe requestId próprio, sem reutilizar o anterior', async () => {
  const state = { sending: true, requestId: 'req-old', cancellingRequestId: null, cancelledRequestId: 'req-old' };
  const first = stopHarness(state, async () => true);
  assert.equal(await first.stop(), false, 'o requestId já cancelado não pode ser cancelado de novo');
  state.requestId = 'req-new';
  state.cancelledRequestId = null;
  state.cancellingRequestId = null;
  const calls = [];
  const second = stopHarness(state, async requestId => { calls.push(requestId); return true; });
  assert.equal(await second.stop(), true);
  assert.deepEqual(calls, ['req-new']);
  assert.equal(state.cancelledRequestId, 'req-new');
});

test('7. Outra conversa selecionada não recebe deltas nem altera o alvo do cancelamento', async () => {
  const state = {
    sending: true,
    requestId: 'req-a',
    requestConversationId: 'chat-a',
    activeChatId: 'chat-b',
    cancellingRequestId: null,
    cancelledRequestId: null,
    chats: [
      { id: 'chat-a', messages: [{ role: 'assistant', content: '' }] },
      { id: 'chat-b', messages: [{ role: 'assistant', content: '' }] }
    ]
  };
  let renders = 0;
  const append = new Function('state', 'refs', 'setBody', 'renderMessages', 'scrollBottom',
    'return ' + extractFunction('appendDelta'))(
    state, { proMessages: null }, () => {}, () => { renders += 1; }, () => {}
  );
  append({ requestId: 'req-a', conversationId: 'chat-a', content: 'STREAM-A' });
  assert.equal(state.chats[0].messages[0].content, 'STREAM-A');
  assert.equal(state.chats[1].messages[0].content, '');
  assert.equal(renders, 0, 'a conversa selecionada B não pode ser redesenhada com deltas de A');
  const harness = stopHarness(state, async () => true);
  assert.equal(await harness.stop(), true);
  assert.equal(state.cancelledRequestId, 'req-a');
  assert.equal(state.activeChatId, 'chat-b');
});

test('8. Retorno ao botão Enviar reabilita compositor; cancelamento pendente desabilita repetição', () => {
  const refs = {
    proSend: { hidden: false }, proStop: { hidden: true, disabled: false, setAttribute(name, value) { this[name] = value; } },
    proInput: { readOnly: false }, proAttach: { disabled: false }
  };
  const state = { sending: true, requestId: 'req-ui', cancellingRequestId: null, cancelledRequestId: null };
  const update = new Function('refs', 'state', 'syncControlSelections', 'return ' + extractFunction('updateComposer'))(refs, state, () => {});
  update();
  assert.equal(refs.proSend.hidden, true);
  assert.equal(refs.proStop.hidden, false);
  assert.equal(refs.proStop.disabled, false);
  assert.equal(refs.proInput.readOnly, true);
  state.cancellingRequestId = 'req-ui';
  update();
  assert.equal(refs.proStop.disabled, true);
  Object.assign(state, { sending: false, requestId: null, requestConversationId: null, cancellingRequestId: null });
  update();
  assert.equal(refs.proSend.hidden, false);
  assert.equal(refs.proStop.hidden, true);
  assert.equal(refs.proStop.disabled, false);
  assert.equal(refs.proInput.readOnly, false);
  assert.equal(refs.proAttach.disabled, false);
});

test('9. Aba CÓDIGO usa estado próprio, mensagem vazia adequada e nunca texto da conversa', () => {
  const append = extractFunction('appendDelta');
  assert.match(append, /state\.previewMode === 'interface'/);
  assert.doesNotMatch(append, /state\.codePreview|renderWorkspaceCodePreview/);
  assert.match(shell, /codePreview: emptyCodePreviewState\(\)/);
  assert.match(shell, /const CODE_PREVIEW_EMPTY_MESSAGE = 'Nenhum arquivo de código está sendo visualizado\. Os arquivos consultados ou modificados pelo agente aparecerão aqui durante o trabalho\.'/);
  assert.match(shell, /async function renderWorkspaceCodePreview/);
  const renderer = extractFunction('renderWorkspaceCodePreview');
  assert.match(renderer, /state\.codePreview/);
  assert.doesNotMatch(renderer, /assistant\.content|chat\.messages|state\.preview\b/);
  assert.match(shell, /note\('Sem visualização renderizável', 'Não há HTML renderizável para este item\.'/);
});

test('10. Lista real distingue MODIFICADO e CONSULTADO e seleciona o arquivo por caminho relativo', () => {
  const selections = [];
  const build = new Function('document', 'selectCodePreviewFile', 'return ' + extractFunction('buildCodeFileList'))(
    fakeDocument, path => selections.push(path)
  );
  const list = build([
    { path: 'src/modificado.js', name: 'modificado.js', modified: true, consulted: true },
    { path: 'src/lido.js', name: 'lido.js', modified: false, consulted: true },
    { path: 'src/disponivel.js', name: 'disponivel.js', modified: false, consulted: false }
  ], 'src/lido.js');
  assert.match(list.textContent, /MODIFICADO/);
  assert.match(list.textContent, /CONSULTADO/);
  assert.match(list.textContent, /src\/modificado\.js/);
  const buttons = list.children;
  assert.equal(buttons.length, 3);
  assert.equal(buttons[1].getAttribute('aria-selected'), 'true');
  buttons[0].listeners.click();
  assert.deepEqual(selections, ['src/modificado.js']);
});

test('11. Visualizador mostra conteúdo real, linhas, sintaxe e identificação de modificação, sem editor', () => {
  const build = new Function('document', 'codeNote', 'buildCodeLine', 'CODE_PREVIEW_EMPTY_MESSAGE', 'CODE_PREVIEW_MAX_LINES', 'buildCodeCopyButton',
    'return ' + extractFunction('buildCodeViewer'))(
    fakeDocument,
    (title, detail) => ({ textContent: title + ': ' + detail }),
    (number, text) => ({ textContent: number + ': ' + text }),
    'VAZIO',
    2000,
    () => ({ textContent: 'Copiar código' })
  );
  const viewer = build({
    selectedPath: 'src/real.js',
    contentStatus: 'ready',
    content: 'const valor = 42;\nreturn valor;',
    language: 'javascript',
    truncated: false,
    files: [{ path: 'src/real.js', modified: true, consulted: true }]
  });
  assert.match(viewer.textContent, /src\/real\.js/);
  assert.match(viewer.textContent, /const valor = 42;/);
  assert.match(viewer.textContent, /1: const valor/);
  assert.match(viewer.textContent, /MODIFICADO PELO AGENTE/);
  assert.match(viewer.textContent, /somente leitura/);
  assert.doesNotMatch(shell, /id="proPreviewEditor"|id="proPreviewSourceSelect"|Aplicar no INTERFACE/);
});

test('12. Destaque de sintaxe usa nós de texto, não HTML executável', () => {
  const build = new Function('document', 'appendHighlightedCode', 'return ' + extractFunction('buildCodeLine'))(
    fakeDocument,
    (parent, line) => {
      const tokens = /(\/\/[^\n]*|"(?:\\.|[^"\\])*"|\bconst\b)/g;
      let offset = 0;
      for (let match; (match = tokens.exec(line)) !== null;) {
        if (match.index > offset) parent.appendChild(fakeDocument.createTextNode(line.slice(offset, match.index)));
        const span = new FakeNode('span');
        span.className = match[0] === 'const' ? 'pro-token-keyword' : match[0].startsWith('//') ? 'pro-token-comment' : 'pro-token-string';
        span.textContent = match[0];
        parent.appendChild(span);
        offset = tokens.lastIndex;
      }
      if (offset < line.length) parent.appendChild(fakeDocument.createTextNode(line.slice(offset)));
    }
  );
  const line = build(1, 'const x = "<script>alert(1)</script>"; // comentário', 'javascript');
  assert.match(line.textContent, /<script>alert\(1\)<\/script>/);
  assert.equal(line.children.some(child => child.tagName === 'script'), false);
  assert.equal(line.children[0].textContent, '1');
});

test('13. Renderer envia projectId/conversationId/arquivo relativo no contrato de preview', async () => {
  const calls = [];
  const bridge = {
    projectSource: async input => { calls.push(input); return { ok: true, project: { id: input.projectId }, files: [] }; }
  };
  const request = new Function('bridge', 'return ' + extractFunction('requestWorkspaceCode'))(bridge);
  const context = { projectId: 'proj-alpha', conversationId: 'chat-a', projectName: 'Alpha' };
  await request(context);
  await request(context, 'src/main.js');
  assert.deepEqual(calls, [
    { projectId: 'proj-alpha', conversationId: 'chat-a' },
    { projectId: 'proj-alpha', conversationId: 'chat-a', fileName: 'src/main.js' }
  ]);
  assert.match(shell, /resetPreviewForChatChange\(\)[\s\S]*?resetCodePreview\(\)/);
});

test('14. CSS oferece rolagens independentes e INTERFACE mantém sanitização própria', () => {
  assert.match(css, /\.pro-code-sidebar \{[^}]*overflow: auto/);
  assert.match(css, /\.pro-code-viewer \{[^}]*overflow: auto/);
  assert.match(css, /\.pro-code-workspace \{[^}]*grid-template-columns: minmax\(150px, 220px\) minmax\(0, 1fr\)/);
  assert.match(css, /\.pro-code-line-number \{[^}]*user-select: none/);
  assert.match(shell, /function sanitizePreviewHtml\(html\)/);
  assert.match(shell, /parseFromString\(stripUnsafeInlineStyles\(html\), 'text\/html'\)/);
  const sanitizer = extractFunction('sanitizePreviewHtml');
  assert.match(sanitizer, /name === 'template'/);
  assert.match(sanitizer, /node\.content \? Array\.from\(node\.content\.childNodes\)/);
  assert.doesNotMatch(sanitizer, /'noscript', 'template'/);
  assert.doesNotMatch(shell, /createElement\('iframe'|<iframe|allow-scripts/i);
});
