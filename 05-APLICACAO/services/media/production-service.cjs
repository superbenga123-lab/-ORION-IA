'use strict';

// MediaProductionService — orquestracao do fluxo audiovisual local.
//
// Etapas reais: importar -> analisar -> planejar letra/lip-sync -> storyboard ->
// timeline -> render -> QA. Cada etapa grava um artefato em
// `<root>/projects/<id>/artifacts/` e pode ser reexecutada sem refazer as
// anteriores. Etapas pagas (musica/imagem/video/lip-sync externo) continuam
// bloqueadas pelo MediaJobService: nao ha caminho para gastar credito.
//
// O servico nao inventa midia: se uma cena nao tem clipe, o render falha com
// MISSING_SCENE_MEDIA e a lista de cenas pendentes.

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const {
  MediaError,
  fail,
  isPlainObject,
  cleanText,
  safeErrorMessage
} = require('./validation.cjs');

const { analyzeFile } = require('./audio-analysis.cjs');
const { planLyricsTiming } = require('./lyrics-timing.cjs');
const { planStoryboard, validateStoryboard } = require('./storyboard-planner.cjs');
const { buildTimeline, validateTimeline, toSrt } = require('./timeline-service.cjs');
const { detectTools, probeJson, summarizeProbe } = require('./ffmpeg-tools.cjs');

const PIPELINE_CHANNELS = Object.freeze([
  'assets.import',
  'assets.list',
  'assets.get',
  'assets.verify',
  'assets.trash',
  'assets.restore',
  'assets.stats',
  'analysis.run',
  'analysis.get',
  'storyboard.plan',
  'storyboard.get',
  'lipsync.plan',
  'lipsync.get',
  'timeline.build',
  'timeline.get',
  'timeline.srt',
  'render.start',
  'render.result',
  'sceneMedia.attach',
  'sceneMedia.get',
  'production.run',
  'production.status',
  'engines.status'
]);

const ARTIFACTS = Object.freeze({
  analysis: 'analysis.json',
  storyboard: 'storyboard.json',
  lipsync: 'lipsync.json',
  timeline: 'timeline.json',
  render: 'render.json'
});

function safeRenderId(value) {
  if (typeof value === 'string' && /^[a-z0-9_-]{1,60}$/.test(value)) return value;
  return 'render_' + new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
}

class MediaProductionService {
  constructor(options = {}) {
    this.store = options.store;
    this.root = path.resolve(options.root);
    this.projects = options.projects;
    this.assets = options.assets;
    this.jobs = options.jobs;
    this.events = options.events || null;
    this.renderService = options.renderService;
    this.sceneMedia = options.sceneMedia || null;
    this.engines = options.engines;
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.now = typeof options.now === 'function' ? options.now : () => new Date();
    this.tools = options.tools || null;
    this._registered = false;
  }

  setTools(tools) {
    this.tools = tools;
    if (this.renderService) this.renderService.tools = tools;
    return this.tools;
  }

  requireTools() {
    if (!this.tools) this.tools = detectTools();
    if (this.renderService && !this.renderService.tools) this.renderService.tools = this.tools;
    return this.tools;
  }

  _artifactFile(projectId, file) {
    return path.join(this.root, 'projects', projectId, 'artifacts', file);
  }

  writeArtifact(projectId, file, payload) {
    this.store.write(this._artifactFile(projectId, file), {
      schemaVersion: 1,
      projectId,
      savedAt: this.now().toISOString(),
      ...payload
    });
  }

  readArtifact(projectId, file) {
    const raw = this.store.read(this._artifactFile(projectId, file), null);
    return isPlainObject(raw) && raw.projectId === projectId ? raw : null;
  }

  requireArtifact(projectId, file, code, message) {
    const artifact = this.readArtifact(projectId, file);
    if (!artifact) fail(message, code);
    return artifact;
  }

  getStatus(projectId) {
    const project = this.projects.require(projectId);
    const stages = {};
    for (const [key, file] of Object.entries(ARTIFACTS)) stages[key] = Boolean(this.readArtifact(projectId, file));
    const sceneMedia = this.sceneMedia && typeof this.sceneMedia.get === 'function' ? this.sceneMedia.get(projectId) : null;
    return {
      project: { id: project.id, name: project.name, state: project.state },
      musicAssetId: project.musicAssetId,
      stages,
      sceneMedia: sceneMedia ? {
        attachedAt: sceneMedia.attachedAt,
        folderName: sceneMedia.folderName,
        scenes: Object.keys(sceneMedia.mapping).length,
        warnings: sceneMedia.warnings || []
      } : null,
      artifacts: Object.keys(ARTIFACTS).filter((key) => stages[key]),
      nextStage: Object.keys(ARTIFACTS).find((key) => !stages[key]) || 'complete'
    };
  }

  probeAsset(projectId, assetId) {
    const asset = this.assets.require(assetId);
    if (asset.probe && asset.probe.durationSec) return { asset, probe: asset.probe };
    const tools = this.requireTools();
    if (!tools.ffprobe || !tools.ffprobe.available) {
      fail('Probe exige FFprobe instalado para este formato.', 'FFPROBE_UNAVAILABLE');
    }
    const filePath = this.assets.resolvePath(asset.assetId);
    return probeJson(tools.ffprobe.path, filePath).then((raw) => {
      const probe = summarizeProbe(raw);
      if (!probe || !probe.durationSec) fail('Midia sem duracao detectavel.', 'INVALID_MEDIA');
      return { asset, probe };
    });
  }

  async ingest(projectId, input) {
    this.projects.require(projectId);
    if (!isPlainObject(input) || typeof input.filePath !== 'string') {
      fail('Importacao exige filePath.', 'INVALID_PAYLOAD');
    }
    const asset = await this.assets.importFromFile(projectId, input.filePath);
    const patch = {};
    if (asset.kind === 'audio' && !this.projects.require(projectId).musicAssetId) patch.musicAssetId = asset.assetId;
    if (Object.keys(patch).length) {
      if (this.projects.require(projectId).state === 'draft') patch.state = 'briefing';
      this.projects.update(projectId, patch);
    }
    return asset;
  }

  async analyze(projectId, input = {}) {
    const project = this.projects.require(projectId);
    const assetId = input.assetId || project.musicAssetId;
    if (!assetId) fail('Projeto sem faixa musical importada.', 'MUSIC_ASSET_REQUIRED');
    const asset = this.assets.require(assetId);
    if (asset.kind !== 'audio') fail('A analise musical exige um asset de audio.', 'ASSET_NOT_AUDIO');
    const tools = this.requireTools();
    const filePath = this.assets.resolvePath(assetId);
    const analysis = await analyzeFile(filePath, {
      tools,
      signal: input.signal,
      maxDurationSec: input.maxDurationSec
    });
    const verification = await this.assets.verify(assetId);
    if (!verification.ok) fail('Hash do asset musical nao confere; analise recusada.', 'ASSET_HASH_MISMATCH');
    this.writeArtifact(projectId, ARTIFACTS.analysis, {
      assetId,
      sha256: asset.sha256,
      decoder: analysis.decoder || 'wav-native',
      analysis
    });
    if (project.state === 'draft' || project.state === 'briefing') {
      this.projects.update(projectId, { state: 'storyboard' });
    }
    this.logger('media: analise concluida para ' + projectId + ' (' + analysis.durationSec + ' s)');
    return analysis;
  }

  getAnalysis(projectId) {
    return this.requireArtifact(projectId, ARTIFACTS.analysis, 'ANALYSIS_NOT_FOUND', 'Analise musical ainda nao foi executada.');
  }

  planStoryboard(projectId, input = {}) {
    this.projects.require(projectId);
    const analysisArtifact = this.getAnalysis(projectId);
    const analysis = analysisArtifact.analysis;
    const brief = isPlainObject(input.brief) ? input.brief : {};
    const fps = Number.isSafeInteger(input.fps) ? input.fps : 30;
    const lyrics = typeof input.lyrics === 'string' ? cleanText(input.lyrics, 'Letra', 20000) : '';
    const lyricsTiming = lyrics
      ? planLyricsTiming({ lyrics, analysis, fps, characters: brief.characters })
      : null;
    const revision = Number.isSafeInteger(input.revision) && input.revision > 0
      ? input.revision
      : (this.readArtifact(projectId, ARTIFACTS.storyboard)?.storyboard?.revision || 0) + 1;
    const planned = planStoryboard({
      projectId,
      analysis,
      brief,
      lyricsTiming,
      fps,
      revision,
      planning: input.planning,
      now: this.now().toISOString()
    });
    const validation = validateStoryboard(planned.storyboard);
    if (!validation.ok) fail('Storyboard invalido: ' + validation.errors.join('; '), 'INVALID_STORYBOARD', { errors: validation.errors });
    this.writeArtifact(projectId, ARTIFACTS.storyboard, {
      storyboard: planned.storyboard,
      visualBible: planned.visualBible,
      lyricsTiming,
      lyrics,
      brief,
      validation
    });
    if (lyricsTiming) this.writeArtifact(projectId, ARTIFACTS.lipsync, { plan: lyricsTiming, assetId: analysisArtifact.assetId });
    this.projects.update(projectId, {
      state: 'editing',
      storyboardId: planned.storyboard.id,
      visualBibleId: planned.visualBible.id
    });
    return { storyboard: planned.storyboard, visualBible: planned.visualBible, lyricsTiming, lyrics, validation };
  }

  getStoryboard(projectId) {
    return this.requireArtifact(projectId, ARTIFACTS.storyboard, 'STORYBOARD_NOT_FOUND', 'Storyboard ainda nao foi planejado.');
  }

  planLipsync(projectId, input = {}) {
    this.projects.require(projectId);
    const analysis = this.getAnalysis(projectId).analysis;
    const storyboardArtifact = this.readArtifact(projectId, ARTIFACTS.storyboard);
    const existing = storyboardArtifact && storyboardArtifact.lyricsTiming;
    const lyrics = typeof input.lyrics === 'string' && input.lyrics.trim()
      ? cleanText(input.lyrics, 'Letra', 20000)
      : null;
    if (!lyrics && !existing) fail('Lip-sync exige letra da musica.', 'LYRICS_REQUIRED');
    const characters = (storyboardArtifact && storyboardArtifact.brief && storyboardArtifact.brief.characters) || input.characters;
    const plan = lyrics
      ? planLyricsTiming({ lyrics, analysis, fps: input.fps || 30, characters })
      : existing;
    this.writeArtifact(projectId, ARTIFACTS.lipsync, { plan });
    return plan;
  }

  getLipsync(projectId) {
    return this.requireArtifact(projectId, ARTIFACTS.lipsync, 'LIPSYNC_NOT_FOUND', 'Plano de lip-sync ainda nao foi gerado.');
  }

  buildTimeline(projectId, input = {}) {
    this.projects.require(projectId);
    const project = this.projects.require(projectId);
    const analysis = this.getAnalysis(projectId).analysis;
    const storyboardArtifact = this.getStoryboard(projectId);
    const lyrics = this.readArtifact(projectId, ARTIFACTS.lipsync);
    const timeline = buildTimeline({
      projectId,
      analysis,
      storyboard: storyboardArtifact.storyboard,
      lyricsTiming: (lyrics && lyrics.plan) || storyboardArtifact.lyricsTiming,
      audioAssetId: project.musicAssetId,
      fps: input.fps,
      preset: input.preset,
      revision: input.revision,
      now: this.now().toISOString()
    });
    const validation = validateTimeline(timeline, { sceneSources: input.sceneSources });
    if (!validation.ok) fail('Timeline invalida: ' + validation.errors.join('; '), 'INVALID_TIMELINE', { errors: validation.errors });
    this.writeArtifact(projectId, ARTIFACTS.timeline, { timeline, validation });
    this.projects.update(projectId, { timelineId: timeline.id });
    return { timeline, validation };
  }

  getTimeline(projectId) {
    return this.requireArtifact(projectId, ARTIFACTS.timeline, 'TIMELINE_NOT_FOUND', 'Timeline ainda nao foi montada.');
  }

  timelineSrt(projectId) {
    const artifact = this.getTimeline(projectId);
    return toSrt(artifact.timeline);
  }

  _resolveSceneSources(projectId, sceneSources) {
    const hasInput = isPlainObject(sceneSources) && Object.keys(sceneSources).length > 0;
    if (!hasInput && this.sceneMedia) {
      const attached = this.sceneMedia.resolveSources(projectId);
      if (attached && Object.keys(attached).length) return attached;
    }
    if (!isPlainObject(sceneSources)) return null;
    const resolved = {};
    for (const [sceneId, value] of Object.entries(sceneSources)) {
      if (typeof value === 'string' && value.startsWith('ast_')) {
        const asset = this.assets.require(value);
        resolved[sceneId] = { path: this.assets.resolvePath(value), kind: asset.kind === 'image' ? 'image' : 'video', assetId: value };
      } else if (isPlainObject(value) && typeof value.path === 'string') {
        resolved[sceneId] = { path: value.path, kind: value.kind === 'image' ? 'image' : 'video' };
      } else {
        fail('Origem de cena invalida: ' + sceneId + '.', 'INVALID_SCENE_SOURCE');
      }
    }
    return resolved;
  }

  async render(projectId, input = {}, context = {}) {
    this.projects.require(projectId);
    const timelineArtifact = this.getTimeline(projectId);
    const timeline = timelineArtifact.timeline;
    const audioTrack = timeline.tracks.find((track) => track.id === 'audio.music');
    if (!audioTrack || !audioTrack.clips.length) fail('Timeline sem trilha de audio.', 'AUDIO_ASSET_REQUIRED');
    const audioPath = this.assets.resolvePath(audioTrack.clips[0].assetId);
    const sceneSources = this._resolveSceneSources(projectId, input.sceneSources);
    if (!sceneSources || !Object.keys(sceneSources).length) {
      fail(
        'Nenhuma midia de cena foi associada. Anexe uma pasta com um clipe/imagem por cena antes de renderizar.',
        'MISSING_SCENE_MEDIA',
        { pendingScenes: this._pendingScenes(projectId) }
      );
    }
    const preset = input.preset || 'preview-720p';
    const renderId = safeRenderId(input.renderId);
    const outputDir = path.join(this.root, 'renders', projectId);
    await fsp.mkdir(outputDir, { recursive: true });
    const outputPath = path.join(outputDir, renderId + '.mp4');

    const result = await this.renderService.render({
      timeline,
      sceneSources,
      audioPath,
      preset,
      outputPath,
      renderId,
      signal: context.signal,
      reportProgress: context.reportProgress,
      deepCheck: input.deepCheck,
      maxSegmentSec: input.maxSegmentSec
    });

    const relativeOutput = path.relative(this.root, result.outputPath).split(path.sep).join('/');
    const artifact = {
      ...result,
      outputPath: relativeOutput,
      projectId,
      renderId,
      savedAt: this.now().toISOString()
    };
    this.writeArtifact(projectId, ARTIFACTS.render, artifact);
    this.projects.update(projectId, { state: 'delivered' });
    this.logger('media: projeto ' + projectId + ' renderizado (' + result.durationSec + ' s)');
    return artifact;
  }

  getRender(projectId) {
    return this.requireArtifact(projectId, ARTIFACTS.render, 'RENDER_NOT_FOUND', 'Nenhum render foi concluido.');
  }

  getSceneMedia(projectId) {
    if (!this.sceneMedia) fail('Servico de midia por cena indisponivel.', 'SCENE_MEDIA_UNAVAILABLE');
    this.projects.require(projectId);
    return this.sceneMedia.get(projectId);
  }

  async attachSceneFolder(projectId, folderPath) {
    if (!this.sceneMedia) fail('Servico de midia por cena indisponivel.', 'SCENE_MEDIA_UNAVAILABLE');
    return this.sceneMedia.attachFolder(projectId, folderPath);
  }

  async startRender(projectId, input = {}) {
    this.getTimeline(projectId);
    const hasInput = isPlainObject(input.sceneSources) && Object.keys(input.sceneSources).length > 0;
    const attached = this.sceneMedia ? this.sceneMedia.get(projectId) : null;
    if (!hasInput && !attached) {
      fail('Render exige a midia de cada cena. Anexe uma pasta de cenas ou envie sceneSources.', 'MISSING_SCENE_MEDIA');
    }
    const job = this.jobs.create({
      projectId,
      kind: 'render.timeline',
      request: {
        preset: input.preset || 'preview-720p',
        sceneSources: input.sceneSources,
        renderId: safeRenderId(input.renderId),
        deepCheck: input.deepCheck !== false
      }
    });
    this.jobs.start(projectId, job.id);
    return job;
  }

  async run(projectId, input = {}) {
    const stages = [];
    const status = this.getStatus(projectId);
    const force = input.force === true;
    const upsert = (name, result) => stages.push({ stage: name, ok: true, ...result });
    let storyboardChanged = false;

    if (force || !status.stages.analysis) {
      if (!status.musicAssetId) {
        return { ok: false, stoppedAt: 'analysis', error: { code: 'MUSIC_ASSET_REQUIRED', message: 'Importe uma musica antes de produzir.' }, stages };
      }
      const analysis = await this.analyze(projectId, { assetId: status.musicAssetId });
      upsert('analysis', { durationSec: analysis.durationSec, bpm: analysis.bpm.value, sections: analysis.sections.length });
    } else {
      const analysis = this.getAnalysis(projectId).analysis;
      upsert('analysis', { durationSec: analysis.durationSec, bpm: analysis.bpm.value, sections: analysis.sections.length, cached: true });
    }

    if (force || !this.readArtifact(projectId, ARTIFACTS.storyboard) || input.brief) {
      const planned = this.planStoryboard(projectId, {
        brief: input.brief,
        lyrics: input.lyrics,
        fps: input.fps,
        revision: force ? undefined : input.revision
      });
      storyboardChanged = true;
      upsert('storyboard', { sceneCount: planned.storyboard.sceneCount, warnings: planned.storyboard.warnings });
    } else {
      upsert('storyboard', { sceneCount: this.getStoryboard(projectId).storyboard.sceneCount, cached: true });
    }

    if (force || storyboardChanged || !this.readArtifact(projectId, ARTIFACTS.timeline)) {
      const built = this.buildTimeline(projectId, { fps: input.fps, revision: input.revision });
      upsert('timeline', { durationSec: built.timeline.durationSec, clips: built.timeline.tracks[1].clips.length, sync: built.timeline.sync });
    } else {
      const timeline = this.getTimeline(projectId).timeline;
      upsert('timeline', { durationSec: timeline.durationSec, clips: timeline.tracks[1].clips.length, sync: timeline.sync, cached: true });
    }

    const lipsync = this.readArtifact(projectId, ARTIFACTS.lipsync);
    if (lipsync) {
      upsert('lipsync', { words: lipsync.plan.words.length, tracks: lipsync.plan.mouthTracks.length, alignmentSource: lipsync.plan.alignmentSource });
    } else {
      stages.push({ stage: 'lipsync', ok: true, skipped: true, reason: 'Sem letra fornecida; nenhum plano de canto foi gerado.' });
    }

    const hasSceneSources = isPlainObject(input.sceneSources) && Object.keys(input.sceneSources).length > 0;
    const attachedScenes = this.sceneMedia ? this.sceneMedia.get(projectId) : null;
    if (!hasSceneSources && !attachedScenes) {
      stages.push({
        stage: 'render',
        ok: false,
        skipped: true,
        reason: 'Nenhuma midia de cena foi fornecida. O planejamento esta pronto; a geracao de cenas exige provedor ou midia importada.'
      });
      return { ok: false, stoppedAt: 'render', stages, pendingScenes: this._pendingScenes(projectId) };
    }

    const rendered = await this.render(projectId, {
      preset: input.preset,
      sceneSources: input.sceneSources,
      renderId: input.renderId,
      deepCheck: input.deepCheck
    });
    upsert('render', {
      durationSec: rendered.durationSec,
      targetDurationSec: rendered.targetDurationSec,
      qa: rendered.qa.ok,
      outputPath: rendered.outputPath,
      sha256: rendered.sha256
    });
    return { ok: true, stages };
  }

  _pendingScenes(projectId) {
    const storyboard = this.readArtifact(projectId, ARTIFACTS.storyboard);
    return storyboard ? storyboard.storyboard.scenes.map((scene) => scene.id) : [];
  }

  registerJobHandlers() {
    if (this._registered) return;
    this._registered = true;
    this.jobs.registerHandler('media.probe', async ({ job }) => {
      const result = await this.probeAsset(job.projectId, job.request.assetId);
      return { artifacts: [{ kind: 'probe', durationSec: result.probe.durationSec }] };
    });
    this.jobs.registerHandler('audio.analyze', async ({ job, signal, reportProgress }) => {
      reportProgress(0.1);
      const analysis = await this.analyze(job.projectId, { assetId: job.request.assetId, signal });
      reportProgress(1);
      return {
        artifacts: [{
          kind: 'analysis',
          file: ARTIFACTS.analysis,
          durationSec: analysis.durationSec,
          bpm: analysis.bpm.value,
          sections: analysis.sections.length
        }]
      };
    });
    this.jobs.registerHandler('render.timeline', async ({ job, signal, reportProgress }) => {
      const artifact = await this.render(job.projectId, {
        ...job.request,
        deepCheck: job.request.deepCheck !== false
      }, { signal, reportProgress });
      return {
        artifacts: [{
          kind: 'video',
          file: ARTIFACTS.render,
          outputPath: artifact.outputPath,
          durationSec: artifact.durationSec,
          sha256: artifact.sha256,
          qa: artifact.qa.ok
        }]
      };
    });
    this.jobs.registerHandler('export.render', async (context) => {
      // Exportacao usa o mesmo pipeline local; formatos extras entram em fase propria.
      const artifact = await this.render(context.job.projectId, {
        ...context.job.request,
        deepCheck: context.job.request.deepCheck !== false
      }, { signal: context.signal, reportProgress: context.reportProgress });
      return {
        artifacts: [{
          kind: 'video',
          file: ARTIFACTS.render,
          outputPath: artifact.outputPath,
          durationSec: artifact.durationSec,
          sha256: artifact.sha256,
          qa: artifact.qa.ok
        }]
      };
    });
  }

  dispatch(channel, payload) {
    const input = payload === undefined || payload === null ? {} : payload;
    if (!isPlainObject(input)) throw new MediaError('Payload de midia invalido.', 'INVALID_PAYLOAD');
    switch (channel) {
      case 'assets.import':
        return this.ingest(input.projectId, input);
      case 'assets.list':
        return { assets: this.assets.list(input.projectId, { kind: input.kind, includeTrashed: input.includeTrashed }), stats: this.assets.stats() };
      case 'assets.get':
        return this.assets.require(input.assetId);
      case 'assets.verify':
        return this.assets.verify(input.assetId);
      case 'assets.trash':
        return this.assets.moveToTrash(input.assetId, input.reason);
      case 'assets.restore':
        return this.assets.restore(input.assetId);
      case 'assets.stats':
        return this.assets.stats();
      case 'analysis.run':
        return this.analyze(input.projectId, input);
      case 'analysis.get':
        return this.getAnalysis(input.projectId);
      case 'storyboard.plan':
        return this.planStoryboard(input.projectId, input);
      case 'storyboard.get':
        return this.getStoryboard(input.projectId);
      case 'lipsync.plan':
        return this.planLipsync(input.projectId, input);
      case 'lipsync.get':
        return this.getLipsync(input.projectId);
      case 'timeline.build':
        return this.buildTimeline(input.projectId, input);
      case 'timeline.get':
        return this.getTimeline(input.projectId);
      case 'timeline.srt':
        return { srt: this.timelineSrt(input.projectId) };
      case 'render.start':
        return this.startRender(input.projectId, input);
      case 'render.result':
        return this.getRender(input.projectId);
      case 'sceneMedia.attach':
        return this.attachSceneFolder(input.projectId, input.folderPath);
      case 'sceneMedia.get':
        return this.getSceneMedia(input.projectId);
      case 'production.status':
        return this.getStatus(input.projectId);
      case 'production.run':
        return this.run(input.projectId, input);
      case 'engines.status':
        return this.engines.status();
      default:
        throw new MediaError('Canal de producao desconhecido.', 'UNKNOWN_CHANNEL');
    }
  }

  dispose() {
    this._registered = false;
  }
}

function createMediaProductionService(options = {}) {
  const service = new MediaProductionService(options);
  service.registerJobHandlers();
  return service;
}

module.exports = {
  MediaProductionService,
  createMediaProductionService,
  PIPELINE_CHANNELS,
  ARTIFACTS
};
