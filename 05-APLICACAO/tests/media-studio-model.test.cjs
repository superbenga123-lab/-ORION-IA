'use strict';

// Modelo puro da interface do Estudio: formatos, etapas, filtros, paginacao,
// validacao de briefing e resumo de lip-sync/QA. Sem DOM e sem IPC.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const Model = require('../../01-INTERFACE/src/renderer/studio-model.js');

test('formatDuration usa minutos e horas sem valores negativos', () => {
  assert.equal(Model.formatDuration(0), '0:00');
  assert.equal(Model.formatDuration(9.6), '0:10');
  assert.equal(Model.formatDuration(65), '1:05');
  assert.equal(Model.formatDuration(3725), '1:02:05');
  assert.equal(Model.formatDuration(-2), '—');
  assert.equal(Model.formatDuration(undefined), '—');
});

test('formatBytes e formatPercent nao inventam precisao', () => {
  assert.equal(Model.formatBytes(512), '512 B');
  assert.equal(Model.formatBytes(1536), '1.5 KB');
  assert.equal(Model.formatBytes(5 * 1024 * 1024), '5.0 MB');
  assert.equal(Model.formatBytes(null), '—');
  assert.equal(Model.formatPercent(0.256), '26%');
  assert.equal(Model.formatPercent(0.256, 1), '25.6%');
});

test('stageStates marca a primeira etapa pendente como atual e ignora opcional', () => {
  const stages = Model.stageStates({
    musicAssetId: 'ast_1',
    stages: { analysis: true, storyboard: false, lipsync: false, timeline: false },
    sceneMedia: null
  });
  const byId = Object.fromEntries(stages.map((stage) => [stage.id, stage.state]));
  assert.equal(byId.music, 'done');
  assert.equal(byId.analysis, 'done');
  assert.equal(byId.storyboard, 'current');
  assert.equal(byId.lipsync, 'pending');
  assert.equal(byId.timeline, 'pending');
  assert.equal(byId.render, 'pending');
  assert.equal(Model.nextAction({ musicAssetId: 'ast_1', stages: { analysis: true } }), 'storyboard');
  assert.equal(Model.nextAction({ musicAssetId: 'ast_1', stages: { analysis: true, storyboard: true, timeline: true, render: true }, sceneMedia: { scenes: 3 } }), 'complete');
});

test('downsample limita pontos preservando a media dos intervalos', () => {
  const values = Array.from({ length: 1000 }, (_, index) => index % 2);
  const result = Model.downsample(values, 100);
  assert.equal(result.length, 100);
  assert.ok(result.every((value) => value >= 0 && value <= 1));
  assert.equal(Model.downsample([0.5], 10).length, 1);
});

test('sparklinePath gera um caminho valido e com um ponto por amostra', () => {
  const path = Model.sparklinePath([0, 1, 0.5], 100, 50);
  assert.match(path, /^M0\.0 /);
  assert.equal((path.match(/[ML]/g) || []).length, 3);
  assert.equal(Model.sparklinePath([], 100, 50), '');
});

test('filterScenes combina busca textual, secao e plano', () => {
  const scenes = [
    { id: 'sc_1', sectionLabel: 'verse', shot: 'wide', action: 'Lia caminha', prompt: 'rua molhada', lyricRange: { text: 'a cidade acende' } },
    { id: 'sc_2', sectionLabel: 'chorus', shot: 'close', action: 'Lia canta', prompt: 'close no rosto', lyricRange: null }
  ];
  assert.equal(Model.filterScenes(scenes, {}).length, 2);
  assert.equal(Model.filterScenes(scenes, { query: 'rua' }).length, 1);
  assert.equal(Model.filterScenes(scenes, { query: 'CIDADE' }).length, 1);
  assert.equal(Model.filterScenes(scenes, { section: 'chorus' }).length, 1);
  assert.equal(Model.filterScenes(scenes, { shot: 'wide', section: 'chorus' }).length, 0);
});

test('scenePage limita paginas e mantem indices coerentes', () => {
  const scenes = Array.from({ length: 25 }, (_, index) => ({ id: 's' + index }));
  const first = Model.scenePage(scenes, 0, 10);
  assert.equal(first.items.length, 10);
  assert.equal(first.pages, 3);
  assert.equal(first.total, 25);
  const last = Model.scenePage(scenes, 99, 10);
  assert.equal(last.page, 2);
  assert.equal(last.items.length, 5);
});

test('validateBrief exige titulo e conceito e limita personagens', () => {
  assert.equal(Model.validateBrief({ title: 'A', concept: 'B' }).ok, true);
  assert.equal(Model.validateBrief({ title: '', concept: 'B' }).ok, false);
  assert.equal(Model.validateBrief({ title: 'A', concept: '  ' }).ok, false);
  const characters = Array.from({ length: 13 }, (_, index) => ({ name: 'P' + index }));
  assert.equal(Model.validateBrief({ title: 'A', concept: 'B', characters }).ok, false);
});

test('parseCharacters aceita Nome | descricao | invariantes', () => {
  const parsed = Model.parseCharacters('Lia | cantora | cabelo curto, jaqueta bordô\nBeto\n\n');
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].name, 'Lia');
  assert.deepEqual(parsed[0].invariants, ['cabelo curto', 'jaqueta bordô']);
  assert.equal(parsed[1].name, 'Beto');
  assert.deepEqual(parsed[1].invariants, []);
});

test('summarizeLipSync e timelineClipWidths resumem sem alterar dados', () => {
  const summary = Model.summarizeLipSync({
    alignmentSource: 'estimated',
    words: [{}, {}, {}],
    voiceSegments: [{}],
    mouthTracks: [{ cueCount: 4 }, { cues: [{}, {}] }]
  });
  assert.deepEqual(summary, {
    words: 3, characters: 2, cues: 6, voiceSegments: 1, alignmentSource: 'estimated', confidence: null
  });
  assert.deepEqual(Model.summarizeLipSync(null).words, 0);
  const widths = Model.timelineClipWidths([{ durationSec: 1 }, { durationSec: 3 }]);
  assert.deepEqual(widths, [25, 75]);
  assert.deepEqual(Model.timelineClipWidths([]), []);
});

test('renderQaSummary separa falhas bloqueantes de avisos', () => {
  const summary = Model.renderQaSummary({
    ok: false,
    checks: [
      { name: 'duration', ok: true },
      { name: 'audio', ok: false, severity: 'block' },
      { name: 'loudness', ok: false, severity: 'warn' }
    ]
  });
  assert.equal(summary.ok, false);
  assert.equal(summary.total, 3);
  assert.equal(summary.failed, 1);
  assert.equal(summary.warned, 1);
  assert.deepEqual(summary.failedNames, ['audio']);
});
