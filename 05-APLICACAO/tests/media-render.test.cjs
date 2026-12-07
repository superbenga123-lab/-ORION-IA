'use strict';

// Integracao REAL com FFmpeg (Fase 8): importa WAV, analisa, planeja, monta a
// timeline, renderiza em segmentos, concatena, injeta a musica integral e mede
// a duracao do arquivo final por FFprobe.
//
// Se FFmpeg/FFprobe nao estiverem instalados, os testes sao PULADOS e o relatorio
// deixa claro que a renderizacao real nao foi executada. Nao ha simulacao
// apresentada como render.
//
// As cenas usam cartoes de cor gerados pelo proprio FFmpeg como FIXTURE de
// midia. Eles provam o pipeline de montagem, nao geracao de video por IA.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { JsonStore } = require('../services/json-store.cjs');
const { createMediaCore } = require('../services/media/media-core.cjs');
const { MediaAssetStore } = require('../services/media/media-asset-store.cjs');
const { RenderService } = require('../services/media/render-service.cjs');
const { createMediaProductionService } = require('../services/media/production-service.cjs');
const { createEngineRegistry } = require('../services/media/engine-registry.cjs');
const { detectTools, runProcess, probeJson, summarizeProbe } = require('../services/media/ffmpeg-tools.cjs');

const tools = detectTools();
const ffmpegReady = Boolean(tools.ffmpeg.available && tools.ffprobe.available);
const skipReason = ffmpegReady ? false : 'FFmpeg/FFprobe ausentes neste host; render real nao executado.';

function writeWav(filePath, { durationSec = 12, bpm = 120, sampleRate = 22050 } = {}) {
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
    const phase = time % interval;
    const beat = Math.sin(2 * Math.PI * 880 * phase) * 0.5 * Math.exp(-phase * 40);
    const pad = Math.sin(2 * Math.PI * 220 * time) * 0.12 + Math.sin(2 * Math.PI * 330 * time) * 0.06;
    const value = Math.max(-1, Math.min(1, beat + pad));
    buffer.writeInt16LE(Math.round(value * 32767), 44 + index * 2);
  }
  fs.writeFileSync(filePath, buffer);
  return filePath;
}

async function makeFixturePng(directory, name, color) {
  const target = path.join(directory, name);
  const result = await runProcess(tools.ffmpeg.path, [
    '-v', 'error', '-y',
    '-f', 'lavfi',
    '-i', 'color=c=' + color + ':s=640x360',
    '-frames:v', '1',
    target
  ], { timeoutMs: 30000 });
  if (result.code !== 0) throw new Error('fixture falhou: ' + result.stderr);
  return target;
}

async function createPipeline(ctx) {
  const core = createMediaCore({ store: ctx.store, dataRoot: ctx.root, logger: () => {} });
  const assets = new MediaAssetStore({ store: ctx.store, root: core.root, projects: core.projects, tools });
  const renderService = new RenderService({ store: ctx.store, root: core.root, tools });
  const pipeline = createMediaProductionService({
    store: ctx.store,
    root: core.root,
    projects: core.projects,
    assets,
    jobs: core.jobs,
    events: core.events,
    renderService,
    engines: createEngineRegistry({ tools }),
    tools
  });
  core.attachPipeline(pipeline);
  return { core, pipeline, assets, renderService };
}

const LYRICS = 'A noite acende a cidade\nEu canto pra te encontrar\nO vento leva o meu nome\nE a gente vai se encontrar';

test('render real: video completo com duracao igual a musica, QA e retomada', { skip: skipReason }, async () => {
  const ctx = { root: fs.mkdtempSync(path.join(os.tmpdir(), 'orion-render-')) };
  ctx.store = new JsonStore({ root: ctx.root });
  const { core, pipeline, renderService } = await createPipeline(ctx);

  const project = core.dispatch('project.create', { name: 'Clipe real' }).data;
  const musicPath = writeWav(path.join(ctx.root, 'musica.wav'), { durationSec: 24 });
  const asset = await pipeline.ingest(project.id, { filePath: musicPath });
  assert.equal(asset.kind, 'audio');

  const analysis = await pipeline.analyze(project.id, {});
  assert.ok(analysis.durationSec >= 23.99 && analysis.durationSec <= 24.01);

  const planned = pipeline.planStoryboard(project.id, {
    brief: {
      title: 'Noite',
      concept: 'Cantora na cidade',
      characters: [{ name: 'Lia', invariants: ['cabelo curto preto'] }],
      locations: [{ name: 'Rua molhada' }],
      palette: ['#101820', '#e2b04a']
    },
    lyrics: LYRICS,
    fps: 30
  });
  pipeline.buildTimeline(project.id, { fps: 30 });

  const images = [
    await makeFixturePng(ctx.root, 'cena-a.png', 'navy'),
    await makeFixturePng(ctx.root, 'cena-b.png', 'maroon'),
    await makeFixturePng(ctx.root, 'cena-c.png', 'darkgreen')
  ];
  const sceneSources = {};
  planned.storyboard.scenes.forEach((scene, index) => {
    sceneSources[scene.id] = { path: images[index % images.length], kind: 'image' };
  });

  const first = await pipeline.render(project.id, {
    sceneSources,
    preset: 'preview-720p',
    renderId: 'principal',
    maxSegmentSec: 5
  });
  const outputPath = path.join(ctx.root, 'media', first.outputPath);
  assert.ok(fs.existsSync(outputPath));
  assert.ok(fs.statSync(outputPath).size > 10000);
  assert.equal(first.qa.ok, true, JSON.stringify(first.qa.checks));
  assert.ok(first.segments >= 2, '24 s com corte de 5 s deve gerar 2+ segmentos');
  assert.equal(first.segmentsReused, 0);
  assert.equal(first.sha256.length, 64);

  const raw = await probeJson(tools.ffprobe.path, outputPath);
  const summary = summarizeProbe(raw);
  assert.ok(summary.video, 'arquivo final precisa ter video');
  assert.ok(summary.audio, 'arquivo final precisa ter audio');
  assert.ok(Math.abs(summary.video.width - 1280) <= 1);
  assert.ok(Math.abs(summary.video.height - 720) <= 1);
  const videoDuration = Number(raw.streams.find((stream) => stream.codec_type === 'video').duration);
  const audioDuration = Number(raw.streams.find((stream) => stream.codec_type === 'audio').duration);
  assert.ok(Math.abs(videoDuration - 24) <= 0.25, 'video deve durar ~24 s, medido ' + videoDuration);
  assert.ok(Math.abs(audioDuration - 24) <= 0.15, 'audio deve durar ~24 s, medido ' + audioDuration);
  assert.ok(Math.abs(videoDuration - audioDuration) <= 0.15, 'video e audio nao podem divergir');

  const second = await pipeline.render(project.id, {
    sceneSources,
    preset: 'preview-720p',
    renderId: 'repeticao',
    maxSegmentSec: 5,
    deepCheck: false
  });
  assert.equal(second.segmentsReused, first.segments, 'segunda renderizacao deve reaproveitar os segmentos');
  assert.equal(second.qa.ok, true);
  assert.notEqual(second.sha256, '', 'hash do segundo arquivo precisa existir');

  const inspected = await renderService.inspect(outputPath, { deepCheck: false });
  assert.equal(inspected.decodeOk, null);
  assert.ok(inspected.video);
});

test('render sem midia de cena falha com lista explicita e nao grava arquivo', { skip: skipReason }, async () => {
  const ctx = { root: fs.mkdtempSync(path.join(os.tmpdir(), 'orion-render-missing-')) };
  ctx.store = new JsonStore({ root: ctx.root });
  const { core, pipeline } = await createPipeline(ctx);
  const project = core.dispatch('project.create', { name: 'Sem cenas' }).data;
  const musicPath = writeWav(path.join(ctx.root, 'curta.wav'), { durationSec: 5 });
  await pipeline.ingest(project.id, { filePath: musicPath });
  await pipeline.analyze(project.id, {});
  pipeline.planStoryboard(project.id, { brief: { characters: [{ name: 'Lia' }] } });
  pipeline.buildTimeline(project.id, { fps: 30 });
  await assert.rejects(
    () => pipeline.render(project.id, { preset: 'preview-720p', renderId: 'vazio' }),
    (error) => error.code === 'MISSING_SCENE_MEDIA'
  );
  const rendersRoot = path.join(ctx.root, 'media', 'renders');
  const mp4Files = fs.existsSync(rendersRoot)
    ? fs.readdirSync(rendersRoot, { recursive: true }).filter((name) => String(name).endsWith('.mp4'))
    : [];
  assert.deepEqual(mp4Files, [], 'nenhum arquivo de video deve ser gravado sem midia');
});
