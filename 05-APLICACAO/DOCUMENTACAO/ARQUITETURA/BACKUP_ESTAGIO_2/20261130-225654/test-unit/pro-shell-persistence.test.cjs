'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const shellPath = path.join(__dirname, '..', '..', 'src', 'renderer', 'pro-shell.js');
const source = fs.readFileSync(shellPath, 'utf8');

function extractFunction(name) {
  const start = source.indexOf('async function ' + name + '(');
  assert.notEqual(start, -1, 'função ' + name + ' não encontrada');
  let depth = 0;
  let opened = false;
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (char === '{') { depth += 1; opened = true; }
    else if (char === '}') {
      depth -= 1;
      if (opened && depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error('função ' + name + ' não foi fechada');
}

const persistSource = extractFunction('persistComposerSetting');

function createHarness(saveSettings) {
  const state = {
    settings: { selectedAgentId: 'geral', effort: 'equilibrado', selectedModelId: 'local-a', theme: 'dark', sidebarMode: 'expanded' },
    settingsDraft: { selectedAgentId: 'geral', effort: 'equilibrado', selectedModelId: 'local-a', theme: 'light', sidebarMode: 'expanded' },
    settingsSnapshot: { selectedAgentId: 'geral', effort: 'equilibrado', selectedModelId: 'local-a', theme: 'dark', sidebarMode: 'expanded' }
  };
  const calls = { apply: 0, sync: 0, toasts: [], payloads: [] };
  const normalize = (settings) => ({ ...settings });
  const factory = new Function(
    'bridge', 'state', 'normalizeSettings', 'applySettings', 'syncControlSelections',
    'backendSettingsPayload', 'showToast',
    'return ' + persistSource
  );
  const persist = factory(
    { saveSettings: async (payload) => { calls.payloads.push(payload); return saveSettings(payload); } },
    state,
    normalize,
    () => { calls.apply += 1; },
    () => { calls.sync += 1; },
    (settings) => ({ ...settings }),
    (text) => { calls.toasts.push(text); }
  );
  return { state, calls, persist };
}

test('persistComposerSetting aplica e confirma preferência aceita pelo processo principal', async () => {
  const { state, calls, persist } = createHarness(async () => ({
    selectedAgentId: 'geral', effort: 'forte', selectedModelId: 'local-a'
  }));
  const ok = await persist({ effort: 'forte' }, 'Esforço: Forte.');
  assert.equal(ok, true);
  assert.equal(state.settings.effort, 'forte');
  assert.equal(state.settingsDraft.effort, 'forte');
  assert.equal(state.settingsSnapshot.effort, 'forte');
  assert.equal(state.settingsDraft.theme, 'light', 'alterações pendentes não devem ser descartadas');
  assert.equal(state.settingsSnapshot.theme, 'dark');
  assert.deepEqual(calls.payloads[0], state.settings);
  assert.deepEqual(calls.toasts, ['Esforço: Forte.']);
  assert.equal(calls.sync >= 2, true, 'indicadores devem ser sincronizados antes e depois da confirmação');
});

test('persistComposerSetting reverte indicadores quando o backend rejeita a preferência', async () => {
  const { state, calls, persist } = createHarness(async () => {
    throw new Error('O agente selecionado nao existe ou esta desativado.');
  });
  const ok = await persist({ selectedAgentId: 'ficticio' }, 'Agente ativo: Fictício.');
  assert.equal(ok, false);
  assert.equal(state.settings.selectedAgentId, 'geral');
  assert.equal(state.settingsDraft.selectedAgentId, 'geral');
  assert.equal(state.settingsSnapshot.selectedAgentId, 'geral');
  assert.equal(state.settings.theme, 'dark');
  assert.equal(state.settingsDraft.theme, 'light');
  assert.match(calls.toasts[0], /Não foi possível aplicar a preferência/);
  assert.match(calls.toasts[0], /nao existe ou esta desativado/);
  assert.equal(calls.apply >= 2, true, 'tema/layout devem ser reaplicados ao reverter');
  assert.equal(calls.sync >= 2, true, 'seletores devem ser ressincronizados ao reverter');
});

test('modo da sidebar usa a preferência existente e o mesmo rollback das demais', async () => {
  assert.match(source, /sidebarMode: settings\.sidebarMode/);
  assert.match(source, /async function setSidebarMode\(mode, announce = true\)/);
  assert.match(source, /\{ sidebarMode: target \}/);
  assert.doesNotMatch(source, /localStorage.*sidebarMode/);

  const accepted = createHarness(async (payload) => ({ ...payload }));
  assert.equal(await accepted.persist({ sidebarMode: 'compact' }, 'Sidebar recolhida.'), true);
  assert.equal(accepted.state.settings.sidebarMode, 'compact');
  assert.equal(accepted.state.settingsDraft.sidebarMode, 'compact');
  assert.equal(accepted.state.settingsSnapshot.sidebarMode, 'compact');
  assert.equal(accepted.calls.payloads[0].sidebarMode, 'compact');
  assert.deepEqual(accepted.calls.toasts, ['Sidebar recolhida.']);

  const rejected = createHarness(async () => {
    throw new Error('sidebarMode inválido.');
  });
  assert.equal(await rejected.persist({ sidebarMode: 'compact' }, 'Sidebar recolhida.'), false);
  assert.equal(rejected.state.settings.sidebarMode, 'expanded');
  assert.equal(rejected.state.settingsDraft.sidebarMode, 'expanded');
  assert.equal(rejected.state.settingsSnapshot.sidebarMode, 'expanded');
  assert.equal(rejected.calls.apply >= 2, true);
});

const effortSource = extractFunction('chooseEffort');

function createEffortHarness(initialEffort, persist) {
  const state = { settings: { selectedAgentId: 'geral', effort: initialEffort } };
  const calls = [];
  const factory = new Function(
    'EFFORTS', 'state', 'persistComposerSetting',
    'return ' + effortSource
  );
  const chooseEffort = factory(
    { leve: 'Leve', equilibrado: 'Equilibrado', forte: 'Forte', maximo: 'Máximo' },
    state,
    async (patch, message) => {
      calls.push({ patch, message });
      const ok = await persist(patch, message);
      if (ok) state.settings.effort = patch.effort;
      return ok;
    }
  );
  return { state, calls, chooseEffort };
}

test('agente e esforço são aplicados pela central e pela chavinha do compositor', () => {
  assert.match(source, /persistComposerSetting\(\s*\{ selectedAgentId: agent\.id \}/);
  assert.match(source, /await persistComposerSetting\(\s*\{ selectedModelId: modelId, localModelId: modelId \}/);
  assert.match(source, /async function chooseAgent\(agentId\)/);
  assert.match(source, /async function chooseEffort\(value\)/);
  assert.match(source, /function renderAgentPopover\(\)/);
  assert.match(source, /refs\.proAgentButton\.addEventListener\('click', toggleAgentPopover\)/);
  assert.doesNotMatch(source, /refs\.proAgentButton\.addEventListener\('click', \(\) => openSettings\('models'\)\)/);
  assert.match(source, /settingsField\('Esforço', selectControl\('effort', Object\.entries\(EFFORTS\), s\.effort\)\)/);
  assert.match(source, /function backendSettingsPayload\(settings\)/);
  assert.match(source, /effort: settings\.effort/);
  assert.doesNotMatch(source, /refs\.proAgentSelect/);
  assert.doesNotMatch(source, /id="proAgent"/);
});

test('chooseEffort aceita apenas os quatro valores do backend', async () => {
  const ok = createEffortHarness('equilibrado', async () => true);
  assert.equal(await ok.chooseEffort('forte'), true);
  assert.deepEqual(ok.calls, [{ patch: { effort: 'forte' }, message: 'Esforço: Forte.' }]);
  assert.equal(ok.state.settings.effort, 'forte');

  const same = createEffortHarness('forte', async () => { throw new Error('não deveria persistir'); });
  assert.equal(await same.chooseEffort('forte'), true);
  assert.deepEqual(same.calls, []);

  for (const invalid of ['', 'arbitrario', 'MAXIMO', '1', null, undefined]) {
    const bad = createEffortHarness('equilibrado', async () => { throw new Error('não deveria persistir'); });
    assert.equal(await bad.chooseEffort(invalid), false, 'valor arbitrário aceito: ' + String(invalid));
    assert.deepEqual(bad.calls, []);
    assert.equal(bad.state.settings.effort, 'equilibrado');
  }

  const rejected = createEffortHarness('equilibrado', async () => false);
  assert.equal(await rejected.chooseEffort('maximo'), false);
  assert.equal(rejected.state.settings.effort, 'equilibrado');
});

test('troca de provedor e modelos por provedor usam a persistência transacional', () => {
  assert.match(source, /target === 'nvidia' \? \{ activeProviderId: target, nvidiaModelId: modelId \} : \{ activeProviderId: target \}/);
  assert.match(source, /await persistComposerSetting\(\s*\{ nvidiaModelId: modelId \}/);
  assert.match(source, /function snapshotComposerState\(\)/);
  assert.match(source, /function restoreComposerState\(snapshot\)/);
  assert.match(source, /state\.settingsSnapshot = previousSnapshot/);
  assert.match(source, /state\.provider\.panel = snapshot\.panel/);
  assert.match(source, /state\.status = \{ \.\.\.state\.status, \.\.\.snapshot\.status \}/);
  assert.match(source, /if \(runtimeChanged\)/);
  assert.match(source, /PROVIDER_IDS\.includes\(providerId\)/);
});

test('persistComposerSetting preserva estado independente de cada provedor', async () => {
  const { state, persist } = createHarness(async () => ({
    activeProviderId: 'nvidia', selectedModelId: 'local-a', localModelId: 'local-a', nvidiaModelId: 'nim/x'
  }));
  state.settings.activeProviderId = 'local';
  state.settings.localModelId = 'local-a';
  state.settings.nvidiaModelId = '';
  const ok = await persist({ activeProviderId: 'nvidia', nvidiaModelId: 'nim/x' }, 'NVIDIA NIM ativo.');
  assert.equal(ok, true);
  assert.equal(state.settings.activeProviderId, 'nvidia');
  assert.equal(state.settings.localModelId, 'local-a', 'o GGUF local não pode ser substituído pelo ID NIM');
  assert.equal(state.settings.nvidiaModelId, 'nim/x');
  assert.equal(state.settingsSnapshot.activeProviderId, 'nvidia');
  assert.equal(state.settingsSnapshot.localModelId, 'local-a');
});
