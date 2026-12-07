'use strict';

// Fases 1, 2, 4, 7 e 8 sem FFmpeg: analise de WAV nativo, biblioteca com hash
// e lixeira, planejamento de letra/lip-sync, storyboard, timeline, registro de
// motores e orquestracao com renderizador controlado.
//
// Nenhum teste aqui chama rede, instala pacote, gasta credito ou declara
// geracao real de IA. O renderizador e um dublê explicitamente injetado; o
// teste com FFmpeg real esta em media-render.test.cjs e e pulado se o binario
// nao existir.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { JsonStore } = require('../services/json-store.cjs');
const { createMediaCore } = require('../services/media/media-core.cjs');
const { analyzeWaveform } = require('../services/media/audio-analysis.cjs');
const { planLyricsTiming, tokenizeLyrics, countSyllables } = require('../services/media/lyrics-timing.cjs');
const { planStoryboard, validateStoryboard } = require('../services/media/storyboard-planner.cjs');
const { buildTimeline, validateTimeline, toSrt } = require('../services/media/timeline-service.cjs');
const { createEngineRegistry } = require('../services/media/engine-registry.cjs');
const { createMediaProductionService } = require('../services/media/production-service.cjs');
const { MediaAssetStore } = require('../services/media/media-asset-store.cjs');

function workspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-pipeline-'));
  const store = new JsonStore({ root });
  return { root, store };
}

function writeWav(filePath, options = {}) {
  const sampleRate = options.sampleRate || 22050;
  const durationSec = options.durationSec || 12;
  const bpm = options.bpm || 120;
  const mode = options.mode || 'clicks';
  const total = Math.floor(durationSec * sampleRate);
  const buffer = Buffer.alloc(44 + total * 2);
  buffer.write('RIFF', 0, 'latin1');
  buffer.writeUInt32LE(36 + total * 2, 4);
  buffer.write('WAVE', 8, 'latin1');
  buffer.write('fmt ', 12, 'latin1');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'latin1');
  buffer.writeUInt32LE(total * 2, 40);
  const interval = 60 / bpm;
  for (let index = 0; index < total; index += 1) {
    const time = index / sampleRate;
    let value = 0;
    if (mode === 'clicks' || mode === 'full') {
      const phase = time % interval;
      const decay = Math.exp(-phase * 45);
      value += Math.sin(2 * Math.PI * 1000 * phase) * 0.55 * decay;
      value += Math.sin(2 * Math.PI * 90 * phase) * 0.25 * decay;
    }
    if (mode === 'full') {
      const section = Math.floor(time / 8) % 3;
      const pad = [0.05, 0.16, 0.08][section];
      value += Math.sin(2 * Math.PI * 220 * time) * pad;
      value += Math.sin(2 * Math.PI * 330 * time) * pad * 0.4;
    }
    const sample = Math.max(-1, Math.min(1, value));
    buffer.writeInt16LE(Math.round(sample * 32767), 44 + index * 2);
  }
  fs.writeFileSync(filePath, buffer);
  return filePath;
}

function fakeAnalysis(durationSec, overrides = {}) {
  const bpm = 120;
  const interval = 60 / bpm;
  const beats = [];
  for (let time = 0; time < durationSec; time += interval) beats.push(Math.round(time * 1000) / 1000);
  const edges = [0, Math.min(15, durationSec * 0.125), Math.min(60, durationSec * 0.5), Math.min(105, durationSec * 0.875), durationSec];
  const labels = ['intro', 'verse', 'chorus', 'outro'];
  const sections = [];
  for (let index = 0; index < edges.length - 1; index += 1) {
    if (edges[index + 1] - edges[index] < 0.1) continue;
    sections.push({
      index: sections.length,
      label: labels[index] || 'verse',
      startSec: edges[index],
      endSec: edges[index + 1],
      durationSec: edges[index + 1] - edges[index],
      energy: [0.2, 0.55, 0.9, 0.3][index] || 0.5,
      confidence: 0.6
    });
  }
  const energyProfile = [];
  for (let time = 0; time < durationSec; time += 0.5) {
    const section = sections.find((item) => time >= item.startSec && time < item.endSec) || sections[0];
    energyProfile.push({ t: time, v: section ? section.energy : 0.5 });
  }
  return {
    schemaVersion: 1,
    durationSec,
    sampleRate: 11025,
    channels: 1,
    bpm: { value: bpm, confidence: 0.9, candidates: [bpm], source: 'test' },
    beatGrid: { offsetSec: 0, intervalSec: interval, count: beats.length, beats },
    energyProfile,
    energyStats: { mean: 0.5, max: 0.9 },
    sections,
    onsets: { count: 10, strongest: beats.slice(0, 10).map((time) => ({ t: time, strength: 1 })) },
    vocalActivity: {
      available: true,
      source: 'test',
      confidence: 'low',
      segments: [
        { startSec: Math.max(1, durationSec * 0.175), endSec: durationSec * 0.46, confidence: 0.7 },
        { startSec: durationSec * 0.55, endSec: durationSec * 0.83, confidence: 0.7 }
      ]
    },
    capabilities: { vocalSeparation: false, transcription: false, instrumentDetection: false, chordDetection: false },
    warnings: [],
    ...overrides
  };
}

const LYRICS = [
  'A cidade acende devagar',
  'e a rua chama o meu nome',
  'Eu canto pro vento levar',
  'cada palavra que consome',
  '[João]: E quando a noite cai',
  'a gente canta outra vez',
  'O coração não para',
  'e a música nos traz'
].join('\n');

test('WAV nativo: BPM, grade de batidas, secoes e onsets com duracao exata', () => {
  const samples = new Float32Array(22050 * 12);
  for (let index = 0; index < samples.length; index += 1) {
    const time = index / 22050;
    const phase = time % 0.5;
    samples[index] = Math.sin(2 * Math.PI * 1000 * phase) * 0.6 * Math.exp(-phase * 45);
  }
  const analysis = analyzeWaveform(samples, 22050);
  assert.equal(analysis.durationSec, 12);
  assert.ok(Math.abs(analysis.bpm.value - 120) <= 4, 'bpm ~120, obtido ' + analysis.bpm.value);
  assert.ok(analysis.bpm.confidence > 0.5);
  assert.ok(analysis.beatGrid.beats.length >= 20);
  assert.equal(analysis.sections[0].startSec, 0);
  assert.ok(Math.abs(analysis.sections[analysis.sections.length - 1].endSec - 12) < 0.01);
  for (let index = 1; index < analysis.sections.length; index += 1) {
    assert.ok(analysis.sections[index].startSec >= analysis.sections[index - 1].endSec - 0.001);
  }
  assert.ok(analysis.onsets.strongest.length > 0);
  assert.ok(analysis.energyProfile.length > 10);
  assert.equal(analysis.capabilities.vocalSeparation, false);
});

test('analise rejeita amostras vazias e taxa invalida', () => {
  assert.throws(() => analyzeWaveform(new Float32Array(0), 22050), /vazias/);
  assert.throws(() => analyzeWaveform(new Float32Array(1000), 100), /Taxa de amostragem/);
});

test('letra: silabas, visemas e janelas vocais sem cobrir pausa instrumental', () => {
  assert.equal(countSyllables('coração'), 3);
  const parsed = tokenizeLyrics(LYRICS);
  assert.ok(parsed.wordCount > 20);
  const analysis = fakeAnalysis(120);
  const plan = planLyricsTiming({ lyrics: LYRICS, analysis, fps: 30, characters: [{ name: 'Lia' }, { name: 'João' }] });
  assert.equal(plan.alignmentSource, 'estimated');
  assert.equal(plan.totalFrames, 3600);
  assert.ok(plan.words.every((word) => word.endSec > word.startSec && word.endFrame > word.startFrame));
  assert.ok(plan.words.every((word) => word.endSec <= analysis.durationSec + 0.01));
  const track = plan.mouthTracks[0];
  assert.equal(track.cues[0].startFrame, 0);
  assert.equal(track.cues[track.cues.length - 1].endFrame, 3600);
  for (let index = 1; index < track.cues.length; index += 1) {
    assert.equal(track.cues[index].startFrame, track.cues[index - 1].endFrame, 'pista labial deve ser continua');
  }
  const introCues = track.cues.filter((cue) => cue.startFrame < 20 * 30);
  assert.ok(introCues.length > 0);
  assert.ok(introCues.every((cue) => cue.viseme === 'Rest'), 'intro instrumental deve ficar em repouso');
  const sung = plan.voiceSegments.reduce((total, segment) => total + (segment.endSec - segment.startSec), 0);
  assert.ok(sung > 20 && sung < 120);
  const joao = plan.words.filter((word) => word.text === 'João' || word.text === 'quando');
  assert.ok(joao.length > 0);
  assert.ok(plan.mouthTracks.length >= 2);
  assert.ok(plan.blinks.length > 5);
});

test('storyboard cobre 100% da musica sem teto artificial, inclusive 30 minutos', () => {
  for (const duration of [42, 120, 1800]) {
    const analysis = fakeAnalysis(duration);
    const result = planStoryboard({
      projectId: 'prj_abcdefgh1234',
      analysis,
      lyricsTiming: planLyricsTiming({ lyrics: LYRICS, analysis, fps: 30 }),
      brief: {
        title: 'Noite de Verão',
        concept: 'Uma cantora atravessa a cidade cantando',
        style: 'cinematic film still, 35mm',
        palette: ['#0b1020', '#e2b04a'],
        characters: [{ name: 'Lia', invariants: ['cabelo curto preto'] }, { name: 'João' }],
        locations: [{ name: 'Rooftop noturno' }, { name: 'Avenida vazia' }]
      },
      fps: 30
    });
    const storyboard = result.storyboard;
    const validation = validateStoryboard(storyboard);
    assert.equal(validation.ok, true, validation.errors.join(';'));
    assert.equal(storyboard.planning.artificialCap, false);
    assert.ok(Math.abs(storyboard.coverageSec - duration) < 0.06);
    assert.equal(storyboard.scenes[0].startSec, 0);
    assert.ok(Math.abs(storyboard.scenes[storyboard.scenes.length - 1].endSec - duration) < 0.05);
    assert.ok(storyboard.scenes.every((scene) => scene.durationSec >= 4.4));
    assert.ok(storyboard.scenes.every((scene) => scene.prompt.length > 30 && scene.negativePrompt.length > 10));
    assert.ok(storyboard.scenes.some((scene) => scene.lipSync === true));
    assert.ok(storyboard.scenes.some((scene) => scene.shot === 'close'));
    assert.ok(storyboard.scenes.some((scene) => scene.shot === 'wide'));
    if (duration === 1800) {
      assert.ok(storyboard.sceneCount >= 130, '30 min deve gerar muitas cenas, obtido ' + storyboard.sceneCount);
      assert.ok(storyboard.sceneCount < 400);
    }
    assert.ok(!JSON.stringify(result.visualBible).includes('canonicalAssetId":"ast_'), 'biblia nao pode inventar asset');
  }
});

test('storyboard recusa analise invalida e mantem continuidade entre cenas', () => {
  assert.throws(() => planStoryboard({ projectId: 'prj_x12345678', analysis: {}, brief: {} }), /analise musical/);
  const analysis = fakeAnalysis(60);
  const result = planStoryboard({
    projectId: 'prj_abcdefgh1234',
    analysis,
    brief: { characters: [{ name: 'Lia', invariants: ['jaqueta couro'] }], palette: ['#000000', '#ffffff'] }
  });
  assert.ok(result.storyboard.scenes.every((scene) => scene.characters.includes('chr_01')));
  assert.ok(result.storyboard.scenes.every((scene) => scene.prompt.includes('jaqueta couro')));
  assert.ok(result.storyboard.scenes.every((scene) => scene.prompt.includes('#000000')));
  assert.ok(result.storyboard.scenes.every((scene) => scene.prompt.includes('#ffffff')));
});

test('timeline e continua, quantizada em quadros e com legenda e sync declarados', () => {
  const analysis = fakeAnalysis(97.3);
  const lyricsTiming = planLyricsTiming({ lyrics: LYRICS, analysis, fps: 24 });
  const planned = planStoryboard({ projectId: 'prj_abcdefgh1234', analysis, lyricsTiming, brief: { characters: [{ name: 'Lia' }] }, fps: 24 });
  const timeline = buildTimeline({
    projectId: 'prj_abcdefgh1234',
    analysis,
    storyboard: planned.storyboard,
    lyricsTiming,
    audioAssetId: 'ast_0123456789abcdef01234567',
    fps: 24
  });
  const validation = validateTimeline(timeline);
  assert.equal(validation.ok, true, validation.errors.join(';'));
  const clips = timeline.tracks.find((track) => track.id === 'video.main').clips;
  assert.equal(clips[0].startFrame, 0);
  assert.equal(clips[clips.length - 1].endFrame, timeline.totalFrames);
  assert.equal(timeline.totalFrames, Math.round(97.3 * 24));
  for (let index = 1; index < clips.length; index += 1) assert.equal(clips[index].startFrame, clips[index - 1].endFrame);
  const subs = timeline.tracks.find((track) => track.id === 'subs');
  assert.ok(subs.lines.length > 2);
  assert.match(toSrt(timeline), /-->/);
  assert.ok(timeline.sync.totalCuts === clips.length);
  assert.ok(timeline.sync.worstCutDeviationSec <= 0.5);
  assert.throws(() => buildTimeline({ analysis, storyboard: planned.storyboard, audioAssetId: 'ast_x', fps: 24 }), /audio/);
});

test('biblioteca: importa, deduplica, verifica hash, lixeira e restauracao', async () => {
  const ctx = workspace();
  const core = createMediaCore({ store: ctx.store, dataRoot: ctx.root });
  const assets = new MediaAssetStore({ store: ctx.store, root: core.root, projects: core.projects });
  const project = core.dispatch('project.create', { name: 'Biblioteca' }).data;
  const wavPath = writeWav(path.join(ctx.root, 'entrada.wav'), { durationSec: 3 });

  const first = await assets.importFromFile(project.id, wavPath);
  assert.match(first.assetId, /^ast_/);
  assert.equal(first.kind, 'audio');
  assert.equal(first.sha256.length, 64);
  assert.ok(first.durationSec >= 2.9 && first.durationSec <= 3.1);
  const originalHash = fs.readFileSync(wavPath).toString('base64');

  const second = await assets.importFromFile(project.id, wavPath);
  assert.equal(second.assetId, first.assetId);
  assert.equal(assets.list(project.id).length, 1);
  const verified = await assets.verify(first.assetId);
  assert.equal(verified.ok, true);
  const resolved = assets.resolvePath(first.assetId);
  assert.ok(fs.existsSync(resolved));
  assert.equal(fs.readFileSync(wavPath).toString('base64'), originalHash, 'original do usuario intacto');

  const trashed = assets.moveToTrash(first.assetId, 'teste');
  assert.equal(trashed.trashed, true);
  assert.equal(assets.list(project.id).length, 0);
  assert.equal(assets.list(project.id, { includeTrashed: true }).length, 1);
  const restored = await assets.restore(first.assetId);
  assert.equal(restored.trashed, false);
  assert.equal((await assets.verify(first.assetId)).ok, true);
  assert.equal(assets.stats().assets, 1);
});

test('biblioteca recusa extensao enganosa, arquivo vazio e asset id invalido', async () => {
  const ctx = workspace();
  const core = createMediaCore({ store: ctx.store, dataRoot: ctx.root });
  const assets = new MediaAssetStore({ store: ctx.store, root: core.root, projects: core.projects });
  const project = core.dispatch('project.create', { name: 'Validacao' }).data;
  const wavPath = writeWav(path.join(ctx.root, 'real.wav'), { durationSec: 1 });
  const disguised = path.join(ctx.root, 'falso.mp3');
  fs.copyFileSync(wavPath, disguised);
  await assert.rejects(() => assets.importFromFile(project.id, disguised), (error) => error.code === 'MIME_MISMATCH');
  const empty = path.join(ctx.root, 'vazio.wav');
  fs.writeFileSync(empty, '');
  await assert.rejects(() => assets.importFromFile(project.id, empty), (error) => error.code === 'EMPTY_FILE');
  const big = writeWav(path.join(ctx.root, 'grande.wav'), { durationSec: 2 });
  const tinyStore = new MediaAssetStore({ store: ctx.store, root: core.root, projects: core.projects, maxAssetBytes: 1024 });
  await assert.rejects(() => tinyStore.importFromFile(project.id, big), (error) => error.code === 'ASSET_TOO_LARGE');
  assert.throws(() => assets.resolvePath('../../etc/passwd'), /inv[aá]lido/i);
});

test('registro de motores nao declara provedor remoto sem adaptador e credencial', () => {
  const registry = createEngineRegistry({
    env: {},
    tools: { ffmpeg: { available: false, version: null }, ffprobe: { available: false } },
    gpu: { detected: false, tool: null, vramGb: null, note: 'sem GPU' }
  });
  const status = registry.status();
  assert.ok(status.counts.available >= 2, 'apenas implementacoes locais devem estar disponiveis');
  assert.ok(status.entries.filter((entry) => entry.scope === 'remote').every((entry) => entry.selectable === false));
  const ffmpeg = registry.find('ffmpeg');
  assert.equal(ffmpeg.status, 'needs_install');
  const eleven = registry.find('elevenlabs-music');
  assert.notEqual(eleven.status, 'available');
  assert.equal(eleven.selectable, false);
  assert.equal(eleven.pricing.verifiedAt, '2026-12-06');
  assert.ok(status.entries.every((entry) => entry.pricing === null || typeof entry.pricing.usd === 'number'));

  const configured = createEngineRegistry({
    env: { ELEVENLABS_API_KEY: 'presente' },
    tools: { ffmpeg: { available: true, version: '7.0' }, ffprobe: { available: true } }
  });
  assert.equal(configured.find('elevenlabs-music').status, 'adapter_pending');
  assert.equal(configured.find('ffmpeg').status, 'available');
  assert.equal(configured.find('ffmpeg').selectable, true);
});

function createPipelineWithStub(ctx, calls) {
  const core = createMediaCore({ store: ctx.store, dataRoot: ctx.root });
  const assets = new MediaAssetStore({ store: ctx.store, root: core.root, projects: core.projects });
  const stubRender = {
    tools: null,
    presetNames: () => ['preview-720p'],
    async render(input) {
      calls.push(input);
      fs.mkdirSync(path.dirname(input.outputPath), { recursive: true });
      fs.writeFileSync(input.outputPath, 'mp4-de-teste');
      return {
        outputPath: input.outputPath,
        sha256: 'a'.repeat(64),
        preset: input.preset,
        width: 1280,
        height: 720,
        fps: input.timeline.fps,
        durationSec: input.timeline.durationSec,
        targetDurationSec: input.timeline.durationSec,
        segments: 1,
        segmentsReused: 0,
        qa: { ok: true, checks: [], measured: {} },
        inspection: {}
      };
    }
  };
  const pipeline = createMediaProductionService({
    store: ctx.store,
    root: core.root,
    projects: core.projects,
    assets,
    jobs: core.jobs,
    events: core.events,
    renderService: stubRender,
    engines: createEngineRegistry({ env: {} })
  });
  core.attachPipeline(pipeline);
  return { core, pipeline, assets };
}

test('producao: etapas persistem artefatos e o render exige midia de cena', async () => {
  const ctx = workspace();
  const calls = [];
  const { core, pipeline } = createPipelineWithStub(ctx, calls);
  const project = core.dispatch('project.create', { name: 'Producao' }).data;
  const wavPath = writeWav(path.join(ctx.root, 'musica.wav'), { durationSec: 20, mode: 'full' });

  const imported = await pipeline.ingest(project.id, { filePath: wavPath });
  assert.equal(imported.kind, 'audio');
  assert.equal(core.dispatch('project.get', { projectId: project.id }).data.musicAssetId, imported.assetId);

  const analysis = await pipeline.analyze(project.id, {});
  assert.ok(analysis.durationSec >= 19.9);
  const status = pipeline.getStatus(project.id);
  assert.equal(status.stages.analysis, true);
  assert.equal(status.stages.storyboard, false);

  const planned = pipeline.planStoryboard(project.id, {
    brief: { title: 'Teste', characters: [{ name: 'Lia' }] },
    lyrics: LYRICS,
    fps: 30
  });
  assert.ok(planned.storyboard.sceneCount > 0);
  assert.equal(pipeline.getStatus(project.id).stages.storyboard, true);
  assert.equal(pipeline.getStatus(project.id).stages.lipsync, true);

  const built = pipeline.buildTimeline(project.id, { fps: 30 });
  assert.equal(built.validation.ok, true);
  assert.equal(pipeline.getStatus(project.id).stages.timeline, true);
  const srt = pipeline.timelineSrt(project.id);
  assert.match(srt, /-->/);

  const stopped = await pipeline.run(project.id, {});
  assert.equal(stopped.ok, false);
  assert.equal(stopped.stoppedAt, 'render');
  assert.ok(stopped.pendingScenes.length > 0);

  const sceneSources = {};
  for (const scene of planned.storyboard.scenes) sceneSources[scene.id] = { path: 'cena.mp4', kind: 'video' };
  const rendered = await pipeline.render(project.id, {
    sceneSources,
    preset: 'preview-720p',
    renderId: 'teste_render'
  });
  assert.equal(rendered.qa.ok, true);
  assert.equal(rendered.durationSec, built.timeline.durationSec);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].timeline.durationSec, built.timeline.durationSec);
  assert.equal(pipeline.getStatus(project.id).stages.render, true);
  assert.equal(core.dispatch('project.get', { projectId: project.id }).data.state, 'delivered');
});

test('render.start cria job persistente e executa pelo handler registrado', async () => {
  const ctx = workspace();
  const calls = [];
  const { core, pipeline } = createPipelineWithStub(ctx, calls);
  const project = core.dispatch('project.create', { name: 'Job render' }).data;
  const wavPath = writeWav(path.join(ctx.root, 'musica.wav'), { durationSec: 8 });
  await pipeline.ingest(project.id, { filePath: wavPath });
  await pipeline.analyze(project.id, {});
  const planned = pipeline.planStoryboard(project.id, { brief: { characters: [{ name: 'Lia' }] } });
  pipeline.buildTimeline(project.id, { fps: 30 });
  const sceneSources = {};
  for (const scene of planned.storyboard.scenes) sceneSources[scene.id] = { path: 'cena.mp4', kind: 'video' };
  const job = await pipeline.startRender(project.id, { sceneSources, renderId: 'job_render' });
  assert.match(job.id, /^job_/);
  await new Promise((resolve) => setTimeout(resolve, 80));
  const finished = core.dispatch('job.get', { projectId: project.id, jobId: job.id }).data;
  assert.equal(finished.state, 'succeeded');
  assert.equal(finished.artifacts[0].kind, 'video');
  assert.equal(finished.artifacts[0].qa, true);
});

test('fachada roteia canais de producao e recusa projeto sem musica', async () => {
  const ctx = workspace();
  const { core } = createPipelineWithStub(ctx, []);
  const project = core.dispatch('project.create', { name: 'Roteamento' }).data;
  const missing = await core.dispatch('analysis.run', { projectId: project.id });
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, 'MUSIC_ASSET_REQUIRED');
  const status = await core.dispatch('production.status', { projectId: project.id });
  assert.equal(status.ok, true);
  assert.equal(status.data.stages.analysis, false);
  const engines = await core.dispatch('engines.status', {});
  assert.equal(engines.ok, true);
  assert.ok(Array.isArray(engines.data.entries));
  const unknown = core.dispatch('assets.deleteEverything', {});
  assert.equal(unknown.error.code, 'UNKNOWN_CHANNEL');
});

test('IPC expoe canais de producao e devolve promessa resolvida', async () => {
  const ctx = workspace();
  const { core, pipeline } = createPipelineWithStub(ctx, []);
  const handlers = new Map();
  const { createIpcRegistrar, ALLOWED_CHANNELS } = require('../../01-INTERFACE/src/main/services/media-ipc.cjs');
  createIpcRegistrar({ ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) }, mediaCore: core });
  assert.equal(harnessesCount(handlers), ALLOWED_CHANNELS.length);
  const project = core.dispatch('project.create', { name: 'IPC producao' }).data;
  const wavPath = writeWav(path.join(ctx.root, 'ipc.wav'), { durationSec: 4 });
  const imported = await handlers.get('orion:media:assets:import')({}, { projectId: project.id, filePath: wavPath });
  assert.equal(imported.ok, true);
  const analyzed = await handlers.get('orion:media:analysis:run')({}, { projectId: project.id });
  assert.equal(analyzed.ok, true);
  assert.ok(analyzed.data.durationSec > 3.9);
  const listed = await handlers.get('orion:media:assets:list')({}, { projectId: project.id });
  assert.equal(listed.data.assets.length, 1);
});

function harnessesCount(map) {
  let count = 0;
  for (const key of map.keys()) if (key.startsWith('orion:media:')) count += 1;
  return count;
}
