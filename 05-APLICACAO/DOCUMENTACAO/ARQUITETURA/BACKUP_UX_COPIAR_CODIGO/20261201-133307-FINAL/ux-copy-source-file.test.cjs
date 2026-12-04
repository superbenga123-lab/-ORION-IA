'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP_DIR = path.resolve(__dirname, '..', '..');
const shell = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'pro-shell.js'), 'utf8');
const css = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'pro.css'), 'utf8');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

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
    this.tagName = tagName;
    this.children = [];
    this.dataset = {};
    this.attributes = {};
    this.className = '';
    this.disabled = false;
    this._text = '';
  }
  appendChild(child) { this.children.push(child); return child; }
  append(...children) { this.children.push(...children); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name]; }
  addEventListener(type, callback) { this.listener = callback; }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map(child => child.textContent || '').join(''); }
}
const fakeDocument = { createElement: tag => new FakeNode(tag) };

function copyHarness(data, copyImpl) {
  const state = { codePreview: {
    projectId: 'proj-test', conversationId: 'chat-test', copyState: 'idle', copyMessage: '', truncated: false, ...data
  } };
  let renders = 0;
  const copySourceFile = new Function(
    'state', 'codePreviewGeneration', 'codeCopyTimer', 'renderPreview', 'copyText', 'COPY_FEEDBACK_MS',
    'return ' + extractFunction('copySourceFile')
  )(state, 0, null, () => { renders += 1; }, copyImpl, 1);
  return { state, copySourceFile, renders: () => renders };
}

function buildCopyButton(data) {
  const copyCalls = [];
  const actions = new Function('document', 'copySourceFile', 'icon',
    'return ' + extractFunction('buildCodeCopyButton'))(
    fakeDocument, () => copyCalls.push('click'), name => '<' + name + '>'
  )(data);
  return { actions, copyCalls };
}

test('1. Arquivo Python copia conteúdo integral, indentação, Unicode e feedback temporário', async () => {
  const source = 'class Valente:\n    def responder(self, texto):\n        return "ação ✓ — çãõ"\n';
  const copied = [];
  const harness = copyHarness({ selectedPath: 'model.py', contentStatus: 'ready', content: source, language: 'python' }, async text => {
    copied.push(text);
    return true;
  });
  assert.equal(await harness.copySourceFile(), true);
  assert.deepEqual(copied, [source]);
  assert.equal(harness.state.codePreview.copyState, 'success');
  assert.equal(harness.state.codePreview.copyMessage, 'Código copiado!');
  await sleep(10);
  assert.equal(harness.state.codePreview.copyState, 'idle');
  assert.equal(harness.state.codePreview.copyMessage, '');
  assert.equal(harness.state.codePreview.content, source);
});

test('2. Arquivo JavaScript é copiado sem numeração ou elementos da interface', async () => {
  const source = 'function soma(a, b) {\n  return a + b;\n}\n';
  const copied = [];
  const harness = copyHarness({ selectedPath: 'src/soma.js', contentStatus: 'ready', content: source, language: 'javascript' }, async text => {
    copied.push(text);
    return true;
  });
  assert.equal(await harness.copySourceFile(), true);
  assert.deepEqual(copied, [source]);
  assert.equal(/^\d+\s*function/.test(copied[0]), false);
  assert.equal(copied[0].includes('Copiar código'), false);
  assert.equal(copied[0].includes('pro-code-line-number'), false);
});

test('3. Arquivo CSS preserva comentários, chaves, hífens e quebras de linha', async () => {
  const source = '/* tema ✓ */\n.pro-code {\n  color: #aabbcc;\n  content: "1\\n2";\n}\n';
  const copied = [];
  const harness = copyHarness({ selectedPath: 'src/pro.css', contentStatus: 'ready', content: source, language: 'css' }, async text => {
    copied.push(text);
    return true;
  });
  assert.equal(await harness.copySourceFile(), true);
  assert.deepEqual(copied, [source]);
});

test('4. Arquivo longo copia além das 2.000 linhas visíveis, sem cortar o conteúdo', async () => {
  const source = Array.from({ length: 2500 }, (_, index) => `    linha_${index + 1} = ${index + 1};`).join('\n') + '\n';
  const copied = [];
  const harness = copyHarness({ selectedPath: 'longo.js', contentStatus: 'ready', content: source, language: 'javascript' }, async text => {
    copied.push(text);
    return true;
  });
  assert.equal(await harness.copySourceFile(), true);
  assert.equal(copied[0], source);
  assert.equal(copied[0].includes('linha_2500 = 2500;'), true);
  assert.equal(copied[0].split('\n').length, 2501);
});

test('5. Alternar arquivos copia cada conteúdo selecionado, sem misturar fontes', async () => {
  const copied = [];
  const harness = copyHarness({ selectedPath: 'a.py', contentStatus: 'ready', content: 'print("A")', language: 'python' }, async text => {
    copied.push(text);
    return true;
  });
  assert.equal(await harness.copySourceFile(), true);
  Object.assign(harness.state.codePreview, {
    selectedPath: 'b.js', contentStatus: 'ready', content: 'const b = 2;', language: 'javascript', copyState: 'idle', copyMessage: ''
  });
  assert.equal(await harness.copySourceFile(), true);
  assert.deepEqual(copied, ['print("A")', 'const b = 2;']);
});

test('6. Sem arquivo selecionado o botão fica desabilitado e nada é copiado', async () => {
  let calls = 0;
  const harness = copyHarness({ selectedPath: null, contentStatus: 'empty', content: '' }, async () => { calls += 1; return true; });
  assert.equal(await harness.copySourceFile(), false);
  assert.equal(calls, 0);
  const { actions } = buildCopyButton({ selectedPath: null, contentStatus: 'empty', copyState: 'idle', copyMessage: '', truncated: false });
  assert.equal(actions.children[0].disabled, true);
});

test('7. Arquivo com acesso negado não é copiado nem marcado como sucesso', async () => {
  let calls = 0;
  const harness = copyHarness({ selectedPath: 'negado.js', contentStatus: 'error', error: 'Acesso bloqueado', content: '' }, async () => { calls += 1; return true; });
  assert.equal(await harness.copySourceFile(), false);
  assert.equal(calls, 0);
  assert.notEqual(harness.state.codePreview.copyState, 'success');
  const { actions } = buildCopyButton({ selectedPath: 'negado.js', contentStatus: 'error', copyState: 'idle', copyMessage: '', truncated: false });
  assert.equal(actions.children[0].disabled, true);
});

test('8. Falha na cópia mostra erro e permite nova tentativa', async () => {
  const copied = [];
  let attempts = 0;
  const harness = copyHarness({ selectedPath: 'falha.js', contentStatus: 'ready', content: 'const x = 1;' }, async text => {
    copied.push(text);
    attempts += 1;
    if (attempts === 1) throw new Error('clipboard indisponível');
    return true;
  });
  assert.equal(await harness.copySourceFile(), false);
  assert.equal(harness.state.codePreview.copyState, 'error');
  assert.equal(harness.state.codePreview.copyMessage, 'Não foi possível copiar o código');
  assert.equal(await harness.copySourceFile(), true);
  assert.equal(harness.state.codePreview.copyState, 'success');
  assert.deepEqual(copied, ['const x = 1;', 'const x = 1;']);
});

test('9. Conteúdo truncado ou ainda em leitura não é copiado', async () => {
  let calls = 0;
  const truncated = copyHarness({ selectedPath: 'grande.js', contentStatus: 'ready', content: 'parcial', truncated: true }, async () => { calls += 1; return true; });
  assert.equal(await truncated.copySourceFile(), false);
  const loading = copyHarness({ selectedPath: 'lendo.js', contentStatus: 'loading', content: '' }, async () => { calls += 1; return true; });
  assert.equal(await loading.copySourceFile(), false);
  assert.equal(calls, 0);
  const { actions } = buildCopyButton({ selectedPath: 'grande.js', contentStatus: 'ready', copyState: 'idle', copyMessage: '', truncated: true });
  assert.equal(actions.children[0].disabled, true);
});

test('10. Clique concorrente não inicia duas cópias e não copia conteúdo do chat', async () => {
  const source = 'const somenteCodigo = true;';
  let calls = 0;
  let resolveCopy;
  const pending = new Promise(resolve => { resolveCopy = resolve; });
  const harness = copyHarness({ selectedPath: 'concorrente.js', contentStatus: 'ready', content: source }, async () => {
    calls += 1;
    return pending;
  });
  const first = harness.copySourceFile();
  const second = await harness.copySourceFile();
  assert.equal(second, false);
  assert.equal(calls, 1);
  resolveCopy(true);
  assert.equal(await first, true);
  assert.equal(calls, 1);
  const fn = extractFunction('copySourceFile');
  assert.doesNotMatch(fn, /chat\.messages|assistant\.content|proMessages|requestId/);
});

test('11. Botão fica no canto direito, tem tooltip/ícone, feedback e não altera o arquivo', () => {
  const data = { selectedPath: 'src/arquivo.js', contentStatus: 'ready', copyState: 'success', copyMessage: 'Código copiado!', truncated: false };
  const { actions, copyCalls } = buildCopyButton(data);
  const button = actions.children[0];
  assert.equal(actions.className, 'pro-code-copy-actions');
  assert.equal(button.title, 'Copiar código');
  assert.equal(button.getAttribute('aria-label'), 'Copiar código');
  assert.equal(button.dataset.copySourceFile, 'src/arquivo.js');
  assert.equal(button.dataset.copyState, 'success');
  assert.equal(button.innerHTML, '<check>');
  assert.match(actions.textContent, /Código copiado!/);
  assert.deepEqual(copyCalls, []);
  assert.match(css, /\.pro-code-copy-actions \{[^}]*margin-left: auto/);
  assert.match(css, /\.pro-code-copy-btn \{[^}]*width: 28px; height: 28px/);
  assert.match(shell, /title\.title = data\.selectedPath/);
  assert.doesNotMatch(shell, /clipboard\.writeFile|fs\.writeFile|writeFileSync\(.*copySourceFile/);
});

test('12. Estado copying tem indicador e erro tem ícone de falha; sucesso restaura o original', async () => {
  const copying = buildCopyButton({ selectedPath: 'a.js', contentStatus: 'ready', copyState: 'copying', copyMessage: 'Copiando código…', truncated: false });
  assert.equal(copying.actions.children[0].innerHTML, '<refresh>');
  assert.equal(copying.actions.children[0].disabled, true);
  assert.match(copying.actions.textContent, /Copiando código…/);
  const error = buildCopyButton({ selectedPath: 'a.js', contentStatus: 'ready', copyState: 'error', copyMessage: 'Não foi possível copiar o código', truncated: false });
  assert.equal(error.actions.children[0].innerHTML, '<close>');
  assert.equal(error.actions.children[0].disabled, false, 'erro permite nova tentativa');
  const normal = buildCopyButton({ selectedPath: 'a.js', contentStatus: 'ready', copyState: 'idle', copyMessage: '', truncated: false });
  assert.equal(normal.actions.children[0].innerHTML, '<copy>');
  assert.equal(normal.actions.children[0].disabled, false);
});
