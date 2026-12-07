'use strict';

// Servico de midia por cena + integracao real com o pipeline.
//
// Cobre o caminho que a interface usa: pasta com um arquivo por cena, ordem
// natural, mapa cena→asset, reanexacao, arquivos extras ignorados com aviso,
// contagem insuficiente recusada e render usando a midia anexada sem
// sceneSources explicitos.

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
const { createSceneMediaService, listSceneFolder } = require('../services/media/scene-media-service.cjs');
const { createEngineRegistry } = require('../services/media/engine-registry.cjs');
const { detectTools, runProcess } = require('../services/media/ffmpeg-tools.cjs');

const tools = detectTools();
const ffmpegReady = Boolean(tools.ffmpeg.available && tools.ffprobe.available);
const skipReason = ffmpegReady ? false : 'FFmpeg/FFprobe ausentes neste host; midia por cena nao executada.';

function writeWav(filePath, durationSec = 8, sampleRate = 22050) {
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
  for (let index = 0; index < total; index += 1) {
    const time = index / sampleRate;
    const phase = time % 0.5;
    const beat = Math.sin(2 * Math.PI * 880 * phase) * 0.5 * Math.exp(-phase * 40);
    const pad = Math.sin(2 * Math.PI * 220 * time) * 0.1;
    const value = Math.max(-1, Math.min(1, beat + pad));
    buffer.writeInt16LE(Math.round(value * 32767), 44 + index * 2);
  }
  fs.writeFileSync(filePath, buffer);
  return filePath;
}

async function makePng(directory, name, color) {
  const target = path.join(directory, name);
  const result = await runProcess(tools.ffmpeg.path, [
    '-v', 'error', '-y', '-f', 'lavfi',
    '-i', 'color=c=' + color + ':s=480x270',
    '-frames:v', '1', target
  ], { timeoutMs: 30000 });
  if (result.code !== 0) throw new Error('fixture png falhou: ' + result.stderr);
  return target;
}

async function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-scenes-'));
  const store = new JsonStore({ root });
  const core = createMediaCore({ store, dataRoot: root, logger: () => {} });
  const assets = new MediaAssetStore({ store, root: core.root, projects: core.projects, tools });
  const renderService = new RenderService({ store, root: core.root, tools });
  const pipeline = createMediaProductionService({
    store,
    root: core.root,
    projects: core.projects,
    assets,
    jobs: core.jobs,
    events: core.events,
    renderService,
    engines: createEngineRegistry({ tools }),
    tools
  });
  const sceneMedia = createSceneMediaService({
    store,
    root: core.root,
    projects: core.projects,
    assets,
    getStoryboard: (projectId) => pipeline.getStoryboard(projectId),
    logger: () => {}
  });
  pipeline.sceneMedia = sceneMedia;
  core.attachPipeline(pipeline);
  const project = core.dispatch('project.create', { name: 'Cenas reais' }).data;
  const music = writeWav(path.join(root, 'musica.wav'), 8);
  await pipeline.ingest(project.id, { filePath: music });
  await pipeline.analyze(project.id, {});
  const planned = pipeline.planStoryboard(project.id, {
    brief: {
      title: 'Cenas',
      concept: 'Uma personagem atravessa a cidade.',
      style: 'cinematic film still',
      characters: [{ id: 'chr_01', name: 'Lia', description: 'cantora', invariants: ['jaqueta'] }]
    }
  });
  pipeline.buildTimeline(project.id, { fps: 30 });
  return { root, core, pipeline, sceneMedia, assets, project, scenes: planned.storyboard.scenes };
}

test('lista pasta em ordem natural e recusa pasta vazia', { skip: skipReason }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-folder-'));
  await makePng(root, 'cena-10.png', 'red');
  await makePng(root, 'cena-2.png', 'blue');
  const folder = await listSceneFolder(root);
  assert.equal(folder.files.length, 2);
  assert.equal(folder.files[0].name, 'cena-2.png');
  assert.equal(folder.files[1].name, 'cena-10.png');
  await assert.rejects(() => listSceneFolder(path.join(root, 'nao-existe')), /nao encontrada|not found/i);
});

test('anexa uma midia por cena, mapeia por sceneId e resolve caminhos reais', { skip: skipReason }, async () => {
  const ctx = await setup();
  const folder = path.join(ctx.root, 'cenas');
  fs.mkdirSync(folder);
  for (let index = 0; index < ctx.scenes.length; index += 1) {
    await makePng(folder, String(index + 1).padStart(2, '0') + '.png', index % 2 ? 'green' : 'purple');
  }
  const record = await ctx.sceneMedia.attachFolder(ctx.project.id, folder);
  assert.equal(Object.keys(record.mapping).length, ctx.scenes.length);
  for (const scene of ctx.scenes) assert.ok(record.mapping[scene.id].startsWith('ast_'));
  assert.equal(record.folderName, 'cenas');
  assert.equal(record.warnings.length, 0);

  const sources = ctx.sceneMedia.resolveSources(ctx.project.id);
  assert.equal(Object.keys(sources).length, ctx.scenes.length);
  for (const source of Object.values(sources)) {
    assert.equal(source.kind, 'image');
    assert.ok(fs.existsSync(source.path));
  }

  const status = ctx.pipeline.getStatus(ctx.project.id);
  assert.equal(status.sceneMedia.scenes, ctx.scenes.length);
  assert.deepEqual(status.sceneMedia.warnings, []);
});

test('reanexar substitui o mapa e avisa sobre arquivos extras', { skip: skipReason }, async () => {
  const ctx = await setup();
  const first = path.join(ctx.root, 'primeira');
  fs.mkdirSync(first);
  for (let index = 0; index < ctx.scenes.length; index += 1) {
    await makePng(first, 'a-' + index + '.png', 'red');
  }
  await ctx.sceneMedia.attachFolder(ctx.project.id, first);

  const second = path.join(ctx.root, 'segunda');
  fs.mkdirSync(second);
  for (let index = 0; index <= ctx.scenes.length; index += 1) {
    await makePng(second, 'b-' + index + '.png', 'blue');
  }
  const record = await ctx.sceneMedia.attachFolder(ctx.project.id, second);
  assert.equal(record.folderName, 'segunda');
  assert.equal(record.extraFiles.length, 1);
  assert.match(record.warnings[0], /extra/);
});

test('pasta com menos arquivos que cenas falha com codigo explicito', { skip: skipReason }, async () => {
  const ctx = await setup();
  assert.ok(ctx.scenes.length >= 1);
  const folder = path.join(ctx.root, 'curta');
  fs.mkdirSync(folder);
  for (let index = 0; index < ctx.scenes.length - 1; index += 1) {
    await makePng(folder, 'cena-' + index + '.png', 'black');
  }
  await assert.rejects(
    () => ctx.sceneMedia.attachFolder(ctx.project.id, folder),
    (error) => (error.code === 'SCENE_COUNT_MISMATCH' && /Faltam/.test(error.message)) || error.code === 'SCENE_FOLDER_EMPTY'
  );
});

test('render usa a midia anexada sem sceneSources e entrega a duracao da musica', { skip: skipReason, timeout: 180000 }, async () => {
  const ctx = await setup();
  const folder = path.join(ctx.root, 'render-cenas');
  fs.mkdirSync(folder);
  for (let index = 0; index < ctx.scenes.length; index += 1) {
    await makePng(folder, String(index + 1).padStart(3, '0') + '.png', index % 2 ? 'teal' : 'navy');
  }
  await ctx.sceneMedia.attachFolder(ctx.project.id, folder);

  const job = await ctx.pipeline.startRender(ctx.project.id, { preset: 'preview-720p' });
  let current = job;
  const started = Date.now();
  while (!['succeeded', 'failed', 'cancelled'].includes(current.state) && Date.now() - started < 150000) {
    await new Promise((resolve) => setTimeout(resolve, 800));
    current = ctx.core.dispatch('job.get', { projectId: ctx.project.id, jobId: job.id }).data;
  }
  assert.equal(current.state, 'succeeded', current.error ? current.error.message : 'render nao concluiu');

  const artifact = ctx.pipeline.getRender(ctx.project.id);
  assert.ok(fs.existsSync(path.resolve(ctx.core.root, artifact.outputPath)));
  assert.ok(Math.abs(artifact.durationSec - 8) < 0.6, 'duracao do render deve acompanhar a musica');
  assert.equal(artifact.qa.ok, true);
});
