'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP_DIR = path.resolve(__dirname, '..', '..');
const html = fs.readFileSync(path.join(APP_DIR, 'index.html'), 'utf8');
const shell = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'pro-shell.js'), 'utf8');
const css = fs.readFileSync(path.join(APP_DIR, 'src', 'renderer', 'pro.css'), 'utf8');
const main = fs.readFileSync(path.join(APP_DIR, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(APP_DIR, 'preload.js'), 'utf8');
const preferences = fs.readFileSync(path.join(APP_DIR, '..', '05-APLICACAO', 'services', 'preferences-service.cjs'), 'utf8');
const cloud = fs.readFileSync(path.join(APP_DIR, '..', '05-APLICACAO', 'services', 'cloud-provider-service.cjs'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8'));

test('index.html executa apenas a shell PRO desktop', () => {
  assert.match(html, /<meta http-equiv="Content-Security-Policy"[^>]*connect-src 'none'/);
  assert.match(html, /<link rel="stylesheet" href="src\/renderer\/pro\.css">/);
  const scripts = [...html.matchAll(/<script\b([^>]*)>/g)].map((match) => match[1]);
  const executable = scripts
    .filter((attrs) => !/type\s*=\s*["']text\/plain["']/i.test(attrs))
    .map((attrs) => (attrs.match(/src\s*=\s*["']([^"']+)["']/) || [])[1])
    .filter(Boolean);
  assert.deepEqual(executable, ['src/renderer/pro-shell.js']);
  // Decisao anterior: legado preservado em disco e em template inerte, nunca executado.
  assert.match(html, /<template id="legacyUiArchive">/);
  assert.equal(scripts.filter((attrs) => /type\s*=\s*["']text\/plain["']/i.test(attrs)).length, 9);
});

test('build desktop empacota a shell PRO e os servicos locais', () => {
  const files = pkg.build.files;
  for (const required of [
    'main.js', 'preload.js', 'index.html',
    'src/renderer/*.js', 'src/renderer/*.css',
    'src/main/services/*.cjs', 'src/main/services/tool-manager/**/*'
  ]) {
    assert.ok(files.includes(required), 'ausente no build: ' + required);
  }
  assert.equal(pkg.build.win.target.includes('nsis'), true);
  assert.equal(pkg.main, 'main.js');
});

test('shell PRO não contém acesso direto a rede ou serviços externos', () => {
  assert.doesNotMatch(shell, /https?:\/\//i);
  assert.doesNotMatch(shell, /\bfetch\s*\(/);
  assert.doesNotMatch(shell, /XMLHttpRequest/i);
  assert.match(shell, /window\.orion/);
  assert.match(shell, /__ORION_PRO_SHELL_ACTIVE__\s*=\s*true/);
});

test('shell PRO declara todos os controles necessários', () => {
  const ids = [
    'proApp', 'proSidebar', 'proSidebarModeBtn', 'proNewChat', 'proAddProject', 'proProjectChip', 'proHistory', 'proStatusText',
    'proStatusDot', 'proProfileName',
    'proTitle', 'proAgentButton', 'proStatusPill',
    'proChatMenuBtn', 'proChatMenu', 'proExport', 'proScroll',
    'proMessages', 'proActivityText', 'proToolList', 'proAttachments', 'proInput',
    'proAttach', 'proCharCount', 'proStop', 'proSend', 'proApprovalBackdrop',
    'proApprovalTool', 'proApprovalArgs', 'proApprovalDeny', 'proApprovalAllow',
    'proConfirmBackdrop', 'proConfirmOk', 'proConfirmCancel', 'proSettingsPanel',
    'proSettingsClose', 'proSettingsNavRoot', 'proSettingsNavCollapse', 'proSettingsSearch',
    'proSettingsNav', 'proSettingsResults', 'proSettingsMain', 'proSettingsContent',
    'proSettingsRestore', 'proSettingsCancel', 'proSettingsSave', 'proToast'
  ];
  const start = shell.indexOf('function cacheRefs()');
  assert.ok(start >= 0, 'cacheRefs ausente');
  const block = shell.slice(start, shell.indexOf('].forEach', start));
  for (const id of ids) {
    assert.ok(
      shell.includes('id="' + id + '"') || block.includes("'" + id + "'"),
      'controle ausente: ' + id
    );
  }
  for (const id of ['proExportHistory', 'proImportHistory', 'proClearArchived',
    'proExportHistoryPrivacy', 'proImportHistoryPrivacy', 'proClearArchivedPrivacy',
    'proTrashSection', 'proTrashStats', 'proTrashAnalyze', 'proTrashClean',
    'proTrashOpen', 'proTrashEmpty', 'proTrashBack', 'proTrashQuery',
    'proTrashExtension', 'proTrashCategory', 'proTrashSort', 'proTrashOrder',
    'proTrashSelectAll', 'proTrashRestoreSelected', 'proTrashDeleteSelected',
    'proTrashList', 'proTrashDetails']) {
    assert.ok(shell.includes('id="' + id + '"'), 'ação de configuração ausente: ' + id);
  }
  for (const key of ['theme', 'fontScale', 'highContrast', 'reducedMotion', 'density',
    'showTimes', 'showRoles', 'showToolActivity', 'showSuggestions',
    'autoFocusInput', 'confirmDestructive', 'autoRenameOnBranch', 'allowParallel',
    'diffLayout', 'selectedModelId', 'selectedAgentId', 'effort']) {
    assert.ok(shell.includes("selectControl('" + key + "'") ||
      shell.includes("toggleControl('" + key + "'"), 'preferência ausente: ' + key);
  }
  for (const category of ['general', 'personalization', 'models', 'history', 'shortcuts', 'privacy', 'about']) {
    assert.ok(shell.includes("['" + category + "',"), 'categoria ausente: ' + category);
  }
  assert.ok(shell.includes('data-prompt='));
  assert.ok(shell.includes('streamMessage'));
  assert.ok(shell.includes('cancelChat'));
  assert.ok(shell.includes('exportTranscript'));
  assert.ok(shell.includes('copyText'));
});

test('barra superior não contém botões duplicados de copiar e configurações', () => {
  assert.doesNotMatch(shell, /id="proCopy"/);
  assert.doesNotMatch(shell, /id="proSettings"/);
  assert.doesNotMatch(shell, /refs\.proCopy\b/);
  assert.doesNotMatch(shell, /refs\.proSettings\b/);
  assert.match(shell, /id="proOpenSettingsSide"/);
  assert.match(shell, /id="proChatMenuBtn"/);
  assert.match(shell, /id="proExport"/);
});

test('sidebar separa cabeçalho, histórico rolável e rodapé fixo com configurações', () => {
  const sidebarMatch = shell.match(/<aside class="pro-sidebar"[\s\S]*?<\/aside>/);
  assert.ok(sidebarMatch, 'sidebar PRO não encontrada');
  const sidebar = sidebarMatch[0];
  const head = sidebar.indexOf('class="pro-sidebar-head"');
  const body = sidebar.indexOf('class="pro-sidebar-body"');
  const foot = sidebar.indexOf('class="pro-side-foot"');
  const history = sidebar.indexOf('id="proHistory"');
  const settings = sidebar.indexOf('id="proOpenSettingsSide"');

  assert.ok(head >= 0 && body > head && foot > body, 'regiões da sidebar fora de ordem');
  assert.ok(history > body && history < foot, 'histórico deve ficar na região intermediária');
  assert.ok(settings > foot, 'Configurações deve ficar no rodapé');
  assert.doesNotMatch(sidebar.slice(0, foot), /id="proOpenSettingsSide"/);
  assert.equal((sidebar.match(/id="proOpenSettingsSide"/g) || []).length, 1, 'não pode haver segunda engrenagem');
  assert.match(sidebar, /id="proProfileName"/);
  assert.match(sidebar, /id="proStatusDot"/);
  assert.match(shell, /refs\.proOpenSettingsSide\.addEventListener\('click', \(\) => openSettings\(\)\)/);
  assert.match(shell, /if \(mod && event\.key === ','\)[\s\S]{0,200}openSettings\(\)/);

  assert.match(css, /\.pro-sidebar-head\s*\{[^}]*flex:\s*0 0 auto/);
  assert.match(css, /\.pro-sidebar-body\s*\{[^}]*flex:\s*1 1 auto[^}]*min-height:\s*0/);
  assert.match(css, /\.pro-history\s*\{[^}]*flex:\s*1 1 auto[^}]*min-height:\s*0[^}]*overflow-y:\s*auto/);
  assert.match(css, /\.pro-side-foot\s*\{[^}]*flex:\s*0 0 auto/);
});

test('controle único da sidebar fica ao lado da identidade, sem voltar os IDs antigos', () => {
  for (const id of ['proSidebarToggle', 'proSidebarCollapse', 'proHeaderMeta', 'proRuntimeLabel', 'proVersion']) {
    assert.doesNotMatch(shell, new RegExp('id="' + id + '"'), 'elemento removido voltou ao DOM: ' + id);
    assert.doesNotMatch(shell, new RegExp('refs\\.' + id + '\\b'), 'referência órfã: ' + id);
  }
  assert.doesNotMatch(shell, /sidebar-hidden/);
  assert.doesNotMatch(css, /sidebar-hidden/);
  assert.doesNotMatch(shell, /selectControl\('sidebarMode'/);
  assert.doesNotMatch(shell, /target: 'sidebarMode'/);
  assert.doesNotMatch(shell, /Runtime local · /);
  assert.match(shell, /refs\.proApp\.classList\.toggle\('is-compact', clean\.density === 'compact'\)/);
  assert.match(shell, /refs\.proProfileName\.textContent = 'ORION IA · v' \+ n\.version/);
  assert.equal((shell.match(/id="proSidebarModeBtn"/g) || []).length, 1, 'deve existir um único controle da sidebar');
  assert.match(shell, /async function setSidebarMode\(mode, announce = true\)/);
  assert.match(shell, /refs\.proSidebarModeBtn\.addEventListener\('click', toggleSidebarMode\)/);
  assert.match(shell, /refs\.proSidebarModeBtn\.setAttribute\('aria-expanded', String\(expanded\)\)/);
  assert.match(shell, /refs\.proSidebarModeBtn\.innerHTML = icon\(expanded \? 'sidebarCollapse' : 'sidebarExpand'\)/);

  const header = shell.match(/<header class="pro-header"[\s\S]*?<\/header>/);
  assert.ok(header, 'cabeçalho PRO não encontrado');
  assert.match(header[0], /<h1 id="proTitle">Nova conversa<\/h1>/);
  assert.match(header[0], /id="proStatusPill"/);
  assert.match(header[0], /id="proChatMenuBtn"/);
  assert.match(header[0], /id="proExport"/);
  assert.equal((header[0].match(/class="pro-icon-btn"/g) || []).length, 2, 'devem restar apenas os ícones de ações e exportação');
  assert.doesNotMatch(header[0], /proSidebarModeBtn/, 'não pode haver segundo botão no cabeçalho do chat');
  assert.match(css, /\.pro-header\s*\{[^}]*border-bottom:\s*1px solid/);

  const sidebarHead = shell.match(/<div class="pro-sidebar-head">[\s\S]*?<div class="pro-sidebar-body">/);
  assert.ok(sidebarHead, 'cabeçalho da sidebar não encontrado');
  assert.match(sidebarHead[0], /<strong>ORION <b>IA<\/b><\/strong>/);
  assert.match(sidebarHead[0], /id="proNewChat"/);
  assert.match(sidebarHead[0], /id="proAddProject"/);
  assert.match(sidebarHead[0], /id="proSidebarModeBtn"[^>]*aria-controls="proSidebar"[^>]*aria-expanded="true"/);
  assert.equal((sidebarHead[0].match(/class="pro-icon-btn pro-sidebar-toggle"/g) || []).length, 1, 'um único ícone no cabeçalho da sidebar');
});

test('sidebar recolhida usa trilho de 64 px preservando chat e breakpoint', () => {
  assert.match(css, /\.pro-app\s*\{[\s\S]*grid-template-columns:\s*264px minmax\(0,\s*1fr\)/);
  assert.match(css, /\.pro-app\[data-sidebar-mode="compact"\]\s*\{[^}]*grid-template-columns:\s*64px minmax\(0,\s*1fr\)/);
  assert.match(css, /\.pro-app\[data-sidebar-mode="compact"\] \.pro-sidebar\s*\{[^}]*overflow-x:\s*hidden/);
  assert.match(css, /\.pro-search-rail\s*\{\s*display:\s*none;\s*\}/);
  assert.match(css, /\.pro-rail-icon\s*\{\s*display:\s*none;\s*\}/);
  assert.match(shell, /refs\.proApp\.dataset\.sidebarMode = expanded \? 'expanded' : 'compact'/);
  assert.match(shell, /focusConversationSearch\(\)/);
  assert.match(css, /@media \(max-width: 900px\) \{\n  \.pro-app \{ grid-template-columns: minmax\(0, 1fr\); \}\n  \.pro-main \{ grid-column: 1; \}/);
});

test('Adicionar projeto tem botão, canal próprio e fluxo separado dos anexos', () => {
  const sidebar = shell.match(/<aside class="pro-sidebar"[\s\S]*?<\/aside>/)[0];
  assert.match(sidebar, /id="proAddProject"[^>]*aria-label="Adicionar projeto"/);
  assert.match(sidebar, /<span>Adicionar projeto<\/span>/);
  assert.match(sidebar, /id="proProjectChip"/);
  assert.match(shell, /refs\.proAddProject\.addEventListener\('click', addProject\)/);
  assert.match(shell, /async function addProject\(\)/);
  assert.match(shell, /bridge\.uiProjectsAddFromFolder\(state\.activeChatId/);
  assert.match(shell, /function attachFiles\(\)[\s\S]*?bridge\.selectAttachments\(\)/);
  assert.doesNotMatch(shell, /function addProject\(\)[\s\S]{0,900}selectAttachments/);
  assert.match(preload, /uiProjectsAddFromFolder:\s*\(conversationId\).*orion:ui-project:add-from-folder/);
  assert.match(main, /ipcMain\.handle\('orion:ui-project:add-from-folder'/);
  assert.match(main, /title:\s*'Selecionar pasta do projeto'/);
  assert.match(main, /buttonLabel:\s*'Selecionar pasta'/);
  assert.match(main, /properties:\s*\['openDirectory'\]/);
  assert.match(main, /function compactProjectContext\(root\)/);
  assert.match(main, /codeIntelligence\.getStructure\(root\)/);
  assert.match(main, /context:\s*compactProjectContext\(root\)/);
  assert.match(shell, /Projeto.*adicionado e ativo/);
  assert.doesNotMatch(main, /chooseProjectFolder[\s\S]{0,2200}directory_tree/);
  assert.match(css, /\.pro-add-project\s*\{/);
});

test('compositor usa foco neutro sem borda verde dupla no campo interno', () => {
  assert.match(css, /\.pro-composer\s*\{[^}]*border:\s*1px solid var\(--pro-line\)[^}]*border-radius:\s*20px[^}]*background:\s*var\(--pro-panel\)/);
  assert.match(css, /\.pro-composer:focus-within\s*\{[^}]*border-color:\s*color-mix\(in srgb, var\(--pro-muted\)/);
  assert.doesNotMatch(css, /\.pro-composer:focus-within\s*\{[^}]*var\(--pro-accent\)/);
  assert.match(css, /\.pro-input\s*\{[^}]*border:\s*0;[^}]*outline:\s*0;[^}]*caret-color:\s*var\(--pro-text\)/);
  assert.match(css, /\.pro-composer \.pro-input:focus,\s*\.pro-composer \.pro-input:focus-visible\s*\{[^}]*outline:\s*0[^}]*box-shadow:\s*none/);
  assert.match(css, /button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible, \[tabindex\]:focus-visible \{ outline: 2px solid var\(--pro-accent\)/);
  assert.match(shell, /<textarea class="pro-input" id="proInput"/);
});

test('compositor permanece limpo e [≡] abre somente agentes ORION e esforço', () => {
  const header = shell.match(/<header class="pro-header"[\s\S]*?<\/header>/);
  assert.ok(header, 'cabeçalho PRO não encontrado');
  assert.doesNotMatch(header[0], /id="proAgent"|id="proAgentSelect"|id="proModel"|id="proEffort"|pro-select-wrap/);
  const row = shell.match(/<div class="pro-composer-row">[\s\S]*?<\/div>\s*<div class="pro-hint">/);
  assert.ok(row, 'linha do compositor não encontrada');
  const html = row[0];
  for (const id of ['proAttach', 'proAgentButton', 'proSend']) {
    assert.equal((html.match(new RegExp('id="' + id + '"', 'g')) || []).length, 1, 'controle duplicado: ' + id);
  }
  for (const id of ['proProviderSelect', 'proAgentSelect', 'proModel', 'proEffort', 'proPopoverNote',
    'proAttachFolder', 'proClear']) {
    assert.equal(html.includes('id="' + id + '"'), false, 'botão removido continua no compositor: ' + id);
  }
  const at = (needle) => html.indexOf(needle);
  assert.ok(at('id="proAttach"') < at('pro-composer-spacer'));
  assert.ok(at('pro-composer-spacer') < at('id="proAgentButton"'));
  assert.ok(at('id="proAgentButton"') < at('id="proSend"'));
  assert.doesNotMatch(html, /<select|role="dialog"|pro-agent-popover/);

  // Os botões saíram da barra, mas os serviços continuam intactos.
  assert.match(shell, /async function attachFolder\(\)[\s\S]*?bridge\.chooseFolderAttachment\(/);
  assert.match(shell, /async function prepareFolderAttachment\(attachment\)[\s\S]*?bridge\.archiveFolderAttachment\(/);
  assert.match(shell, /function clearComposer\(\)/);
  assert.match(shell, /id="proAddProject"[^>]*aria-label="Adicionar projeto"/);
  assert.match(shell, /id="proProjectChooseFolder"/);
  assert.doesNotMatch(shell, /refs\.proAttachFolder\.addEventListener/);
  assert.doesNotMatch(shell, /refs\.proClear\.addEventListener/);

  assert.match(shell, /<button class="pro-composer-settings" id="proAgentButton"[^>]*aria-haspopup="dialog"[^>]*aria-expanded="false"[^>]*aria-controls="proAgentPopover"[^>]*aria-label="Selecionar agente ORION e esforço"/);
  assert.match(shell, /id="proAgentButton"[\s\S]*?\$\{icon\('sliders'\)\}/);
  assert.match(shell, /sliders: '<svg/);
  assert.match(shell, /refs\.proAgentButton\.addEventListener\('click', toggleAgentPopover\)/);
  assert.doesNotMatch(shell, /refs\.proAgentButton\.addEventListener\('click', \(\) => openSettings\('models'\)\)/);
  assert.match(shell, /function openSettings\(category\) \{\n    if \(!refs\.proSettingsPanel\) return;\n    closeAgentPopover\(false\);/);
  assert.match(shell, /function openSettings\(category\)/);
  assert.match(shell, /const wanted = SETTINGS_CATEGORIES\.some/);
  assert.match(shell, /refs\.proOpenSettingsSide\.addEventListener\('click', \(\) => openSettings\(\)\)/);

  const popoverStart = shell.indexOf('id="proAgentPopover"');
  const popoverEnd = shell.indexOf('id="proAgentPopoverStatus"') + 'id="proAgentPopoverStatus"'.length;
  assert.ok(popoverStart > -1 && popoverEnd > popoverStart, 'popover do agente não encontrado');
  const popover = shell.slice(popoverStart, popoverEnd);
  assert.match(popover, /role="dialog"[^>]*aria-modal="false"/);
  assert.match(popover, /AGENTES ORION IA/);
  assert.match(popover, /pro-agent-popover-field-label">AGENTE</);
  assert.match(popover, /pro-agent-popover-count" id="proAgentPopoverCount"/);
  assert.match(popover, /<label for="proAgentPopoverEffort">ESFORÇO<\/label>/);
  assert.match(popover, /id="proAgentPopoverAgent"[^>]*role="listbox"[^>]*aria-label="Agente ORION"/);
  assert.match(popover, /id="proAgentPopoverEffort"[^>]*aria-label="Esforço do agente"/);
  assert.match(shell, /'Agentes encontrados: '/);
  assert.doesNotMatch(popover, /NVIDIA|NIM|provedor|Modelo ativo|catálogo/i, 'popover não pode conter opções NVIDIA/provedor/modelo');

  assert.match(shell, /async function openAgentPopover\(\)/);
  assert.match(shell, /await reloadAgentCatalog\(\);/);
  assert.match(shell, /async function reloadAgentCatalog\(\)/);
  assert.match(shell, /bridge\.getAgentCatalog/);
  assert.match(shell, /function closeAgentPopover\(restore = true\)/);
  assert.match(shell, /if \(restore\) restoreFocus\(refs\.proAgentButton, null\)/);
  assert.match(shell, /function toggleAgentPopover\(\)/);
  assert.match(shell, /function chooseEffort\(value\)/);
  assert.match(shell, /Object\.prototype\.hasOwnProperty\.call\(EFFORTS, id\)/);
  assert.match(shell, /persistComposerSetting\(\{ effort: id \}/);
  assert.match(shell, /refs\.proAgentPopoverAgent\.addEventListener\('click'/);
  assert.match(shell, /refs\.proAgentPopoverAgent\.addEventListener\('keydown'/);
  assert.match(shell, /refs\.proAgentPopoverEffort\.addEventListener\('change'/);
  assert.match(shell, /setAgentPopoverStatus\(ok \?/);
  assert.match(shell, /!event\.target\.closest\('\.pro-agent-popover'\) && !event\.target\.closest\('#proAgentButton'\)/);
  assert.match(shell, /else if \(refs\.proAgentPopover && !refs\.proAgentPopover\.hidden\) closeAgentPopover\(\)/);
  assert.match(shell, /refs\.proSettingsPanel, refs\.proAgentPopover\]/);
  assert.match(shell, /renderAgentPopover\(\);\n    syncControlSelections\(\);/);
  assert.match(shell, /function syncControlSelections\(\) \{\n    const busy = isComposerBusy\(\);[\s\S]*?renderAgentPopover\(\);/);

  assert.match(css, /\.pro-composer-controls\s*\{[^}]*margin-right:/);
  assert.match(css, /\.pro-composer-settings\s*\{[^}]*border-radius:\s*10px/);
  assert.match(css, /\.pro-agent-popover\s*\{[^}]*position:\s*absolute;[^}]*bottom:\s*calc\(100% \+ 8px\)[^}]*right:/);
  assert.match(css, /\.pro-agent-popover\[hidden\]\s*\{\s*display:\s*none;\s*\}/);
  assert.match(css, /\.pro-agent-popover select\s*\{[^}]*width:\s*100%/);
  assert.match(css, /\.pro-agent-list\s*\{[^}]*max-height:/);
  assert.match(css, /\.pro-agent-option\s*\{[^}]*grid-template-columns:/);
  assert.match(css, /\.pro-agent-option\[aria-selected="true"\]/);
  assert.match(css, /\.pro-agent-option\.unavailable/);
  for (const kind of ['busy', 'ok', 'error']) {
    assert.match(css, new RegExp('\\.pro-agent-popover-status\\.' + kind));
  }
  assert.doesNotMatch(css, /\.pro-popover-grid|\.pro-popover-select|\.pro-composer-settings\[aria-expanded/);
  assert.match(css, /@media \(max-width: 900px\) \{\n  \.pro-app \{ grid-template-columns: minmax\(0, 1fr\); \}\n  \.pro-main \{ grid-column: 1; \}/);
});

test('central usa catálogos reais e a seleção altera a próxima mensagem', () => {
  assert.match(shell, /function selectableAgents\(\)/);
  assert.match(shell, /agent\.enabled !== false/);
  assert.match(shell, /agent\.instructions\.trim\(\)\.length > 0/);
  assert.match(shell, /function isSubagentLike\(agent\)/);
  assert.match(shell, /bridge\.getAgentCatalog/);
  assert.match(shell, /bridge\.getAgents/);
  assert.match(shell, /agentCatalog\(\)\.agents/);
  assert.doesNotMatch(shell, /const AGENTS = \[/);
  assert.match(shell, /async function persistComposerSetting\(patch, message\)/);
  assert.match(shell, /bridge\.saveSettings\(backendSettingsPayload\(state\.settings\)\)/);
  assert.match(shell, /state\.settingsSnapshot = previousSnapshot/);
  assert.match(shell, /streamMessage\(payload, state\.settings\.selectedAgentId, state\.settings\.effort/);
  assert.match(main, /chatService\.run\(messages, agentId, effortId, conversationId/);
  assert.match(shell, /settingsField\('Agente ORION', selectControl\('selectedAgentId'/);
  assert.match(shell, /Object\.entries\(EFFORTS\)/);
});

test('central consolida seis seções e ativa NIM com rollback atômico', () => {
  for (const heading of ['01. PROVEDOR DE IA', '02. CREDENCIAL NVIDIA NIM', '03. CATÁLOGO DE MODELOS NVIDIA',
    '04. AGENTE ORION E ESFORÇO', '05. MODELO LOCAL', '06. EXECUÇÃO ATIVA']) {
    assert.ok(shell.includes(heading), 'seção ausente: ' + heading);
  }
  assert.match(shell, /function renderProviderSection\(\)/);
  assert.match(shell, /function renderProviderCredentialSection\(\)/);
  assert.match(shell, /function renderProviderCatalogSection\(\)/);
  assert.match(shell, /data-settings-target="models-runtime"/);
  assert.match(shell, /data-settings-target="local-models"/);
  assert.match(shell, /activeRuntimeStatus\(\)/);
  assert.match(shell, /function currentProviderId\(\)/);
  assert.match(shell, /function runtimeProviderId\(\)/);
  assert.match(shell, /async function chooseProvider\(providerId, modelIdOverride = ''\)/);
  assert.match(shell, /bridge\.providerSelect\(\{ providerId: 'nvidia', modelId, consent \}\)/);
  assert.match(shell, /bridge\.providerUseLocal\(\)/);
  assert.match(shell, /const snapshot = snapshotComposerState\(\)/);
  assert.match(shell, /restoreComposerState\(snapshot\)/);
  assert.match(shell, /state\.provider\.switching = true/);
  assert.match(shell, /if \(state\.sending\)/);
  assert.match(shell, /\['available', 'Disponíveis'\]/);
  assert.match(shell, /\['undeclared', 'Capacidades não declaradas pela API'\]/);
  assert.match(shell, /\['incompatible', 'Incompatíveis com chat'\]/);
  assert.match(shell, /\['unavailable', 'Indisponíveis ou descontinuados'\]/);
  assert.match(shell, /const local = state\.models\.some\(\(item\) => String\(item && \(item\.id \|\| item\.value\) \|\| ''\) === id\)/);
  assert.match(shell, /const remote = providerCards\(providerPanel\(\)\)\.some\(\(card\) => card && card\.id === id\)/);
  assert.match(shell, /if \(remote\) return chooseNvidiaModel\(id\)/);
  assert.doesNotMatch(shell, /currentProviderId\(\) === 'nvidia' \? chooseNvidiaModel\(id\) : chooseLocalModel\(id\)/);
  assert.match(shell, /function nvidiaModelSelectable\(card, activeId = ''\)/);
  assert.match(shell, /state\.settings\.nvidiaModelId \|\| activeId/);
  assert.match(shell, /state\.settings\.localModelId \|\| state\.settings\.selectedModelId/);
  assert.match(shell, /action === 'test-model'/);
  assert.match(shell, /bridge\.providerTest\(\{ providerId: 'nvidia', modelId \}\)/);
  assert.match(cloud, /async testModel\(modelId\)/);
  assert.match(cloud, /status: 'model_tested'/);
  assert.match(cloud, /Modelo nao encontrado no catalogo atual/);
  assert.match(main, /cloudProviderService\.testModel\(String\(raw\.modelId\)\)/);
  assert.match(shell, /createdMs >= Date\.UTC\(2000, 0, 1\)/);
  assert.match(shell, /activeProviderId: settings\.activeProviderId/);
  assert.match(shell, /nvidiaModelId: settings\.nvidiaModelId/);
  assert.match(main, /activeProviderId,|localModelId,|nvidiaModelId,/);
  assert.match(main, /nvidiaCatalogAllowlist\(\)/);
  assert.match(preferences, /const PROVIDERS = \['local', 'nvidia'\]/);
  assert.doesNotMatch(shell, /status\.modelId \|\| 'Modelo NIM'/);
});

test('configurações abrem como página completa com navegação própria e pesquisa funcional', () => {
  assert.match(shell, /settings\.id = 'proSettingsPanel'/);
  assert.match(shell, /refs\.proApp\.hidden = true/);
  assert.match(shell, /refs\.proApp\.hidden = false/);
  assert.match(shell, /id="proSettingsClose"[^>]*aria-label="Voltar ao aplicativo"/);
  assert.match(shell, /id="proSettingsNavCollapse"/);
  assert.match(shell, /id="proSettingsSearch"[^>]*aria-label="Pesquisar configurações"/);
  assert.match(shell, /id="proSettingsResults"/);
  assert.match(shell, /function renderSettingsSearch\(\)/);
  assert.match(shell, /function selectSettingsCategory\(category, target\)/);
  assert.match(shell, /function focusSettingTarget\(target\)/);
  assert.match(shell, /dataset\.settingsResultCategory/);
  assert.match(shell, /data-settings-target="/);
  assert.match(shell, /class="pro-settings-page-head"/);
  for (const target of ['theme', 'fontScale', 'selectedModelId', 'proExportHistory', 'proTrashSection', 'proTrashAnalyze', 'proTrashOpen', 'proTrashEmpty', 'shortcuts-list', 'about-version']) {
    assert.ok(shell.includes("target: '" + target + "'"), 'alvo de pesquisa ausente: ' + target);
  }
  assert.match(css, /\.pro-settings\s*\{[^}]*position:\s*fixed;\s*inset:\s*0;[^}]*grid-template-columns:\s*272px minmax\(0,\s*1fr\)/);
  assert.match(css, /\.pro-settings-nav\s*\{[^}]*overflow-y:\s*auto/);
  assert.match(css, /\.pro-settings-content\s*\{[^}]*overflow-y:\s*auto/);
  assert.match(css, /\.pro-settings\.nav-collapsed/);
  assert.doesNotMatch(css, /\.pro-settings\s*\{[^}]*width:\s*min\(620px/);
});

test('CSS PRO define identidade desktop e oculta shells antigas', () => {
  assert.match(css, /\.pro-app\s*\{[\s\S]*grid-template-columns:\s*264px minmax\(0,\s*1fr\)/);
  assert.match(css, /\.pro-composer\s*\{[\s\S]*border-radius:\s*20px/);
  assert.match(css, /\.pro-send-btn,\s*\.pro-stop-btn\s*\{[\s\S]*border-radius:\s*50%/);
  assert.match(css, /body\.pro-active \.p0-shell[\s\S]*display:\s*none\s*!important/);
  assert.match(css, /body\.pro-active\[data-theme="light"\]/);
  assert.match(css, /body\.pro-active\[data-contrast="high"\]/);
  assert.match(css, /body\.pro-active\[data-motion="reduced"\]/);
  assert.match(css, /:focus-visible/);
});

test('contratos de cópia e exportação existem no processo principal e no preload', () => {
  assert.match(main, /ipcMain\.handle\('orion:copy-text'/);
  assert.match(main, /ipcMain\.handle\('orion:export-transcript'/);
  assert.match(main, /clipboard\.writeText/);
  assert.match(preload, /copyText:\s*\(text\).*orion:copy-text/);
  assert.match(preload, /exportTranscript:\s*\(payload\).*orion:export-transcript/);
});
