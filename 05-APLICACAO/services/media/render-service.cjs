'use strict';

// RenderService + QA (D-19/D-20).
//
// Renderiza a timeline em segmentos normalizados, concatena sem recodificar,
// injeta a faixa musical integral e verifica o arquivo final por probe e por
// decodificacao completa. O video nunca passa da musica nem termina antes dela:
// a duracao alvo e a duracao da timeline (que e a duracao da faixa).
//
// Nada aqui usa shell, filtro digitado pelo usuario ou caminho arbitrario:
// `sceneSources` e resolvido pelo chamador (MediaAssetStore) e o filtergraph e
// montado apenas com numeros e presets versionados.

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const { fail, isPlainObject } = require('./validation.cjs');
const { runProcess, probeJson, summarizeProbe, sha256File, sha256Text, parseFps } = require('./ffmpeg-tools.cjs');

const RENDER_VERSION = 1;
const MAX_SEGMENT_SEC = 120;
const PRESETS = Object.freeze({
  'preview-720p': {
    width: 1280, height: 720, crf: 28, preset: 'veryfast', audioBitrate: '128k', videoCodec: 'libx264'
  },
  'master-1080p': {
    width: 1920, height: 1080, crf: 20, preset: 'medium', audioBitrate: '320k', videoCodec: 'libx264'
  },
  'master-4k': {
    width: 3840, height: 2160, crf: 21, preset: 'medium', audioBitrate: '320k', videoCodec: 'libx264'
  },
  'social-vertical': {
    width: 1080, height: 1920, crf: 23, preset: 'veryfast', audioBitrate: '256k', videoCodec: 'libx264'
  }
});

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function quoteConcatPath(fileName) {
  return "file '" + String(fileName).replace(/'/g, "'\\''") + "'";
}

function buildSegmentPlan(timeline, sceneSources, options = {}) {
  const presetName = options.preset || 'preview-720p';
  const preset = PRESETS[presetName];
  if (!preset) fail('Preset de render desconhecido: ' + presetName + '.', 'UNKNOWN_RENDER_PRESET');
  const fps = timeline.fps;
  if (!Number.isSafeInteger(fps) || fps < 1) fail('Timeline sem fps valido.', 'INVALID_TIMELINE');
  const clips = [];
  for (const track of timeline.tracks) {
    if (track.id !== 'video.main') continue;
    for (const clip of track.clips) {
      const source = sceneSources && sceneSources[clip.sceneId];
      if (!source || typeof source.path !== 'string') {
        fail('Cena sem midia de origem: ' + clip.sceneId + '. Gere a cena antes de renderizar.', 'MISSING_SCENE_MEDIA', { sceneId: clip.sceneId });
      }
      clips.push({
        sceneId: clip.sceneId,
        clipId: clip.id,
        path: source.path,
        sourceKind: source.kind === 'image' ? 'image' : 'video',
        durationSec: clip.durationSec,
        startFrame: clip.startFrame,
        endFrame: clip.endFrame
      });
    }
  }
  if (!clips.length) fail('Timeline sem clipes de video.', 'EMPTY_TIMELINE');

  const maxSegmentSec = options.maxSegmentSec || MAX_SEGMENT_SEC;
  const segments = [];
  let current = [];
  let currentDuration = 0;
  for (const clip of clips) {
    if (current.length && currentDuration + clip.durationSec > maxSegmentSec + 0.001) {
      segments.push(current);
      current = [];
      currentDuration = 0;
    }
    current.push(clip);
    currentDuration += clip.durationSec;
  }
  if (current.length) segments.push(current);

  return {
    presetName,
    preset,
    width: options.width || preset.width,
    height: options.height || preset.height,
    fps,
    segments: segments.map((items, index) => ({
      index,
      clips: items,
      startFrame: items[0].startFrame,
      endFrame: items[items.length - 1].endFrame,
      durationSec: round3(items.reduce((total, clip) => total + clip.durationSec, 0))
    })),
    totalDurationSec: timeline.durationSec
  };
}

function buildSegmentArgs(segment, plan) {
  const args = ['-v', 'error', '-y'];
  for (const clip of segment.clips) {
    if (clip.sourceKind === 'image') {
      args.push('-loop', '1', '-framerate', String(plan.fps), '-i', clip.path);
    } else {
      args.push('-i', clip.path);
    }
  }
  const filters = [];
  segment.clips.forEach((clip, index) => {
    filters.push(
      '[' + index + ':v]' +
      'scale=' + plan.width + ':' + plan.height + ':force_original_aspect_ratio=decrease,' +
      'pad=' + plan.width + ':' + plan.height + ':(ow-iw)/2:(oh-ih)/2:color=black,' +
      'setsar=1,' +
      'fps=' + plan.fps + ',' +
      'trim=duration=' + round3(clip.durationSec) + ',' +
      'setpts=PTS-STARTPTS,' +
      'format=yuv420p' +
      '[c' + index + ']'
    );
  });
  if (segment.clips.length === 1) {
    filters.push('[c0]tpad=stop_mode=clone:stop_duration=1,trim=duration=' + round3(segment.durationSec) + ',setpts=PTS-STARTPTS[outv]');
  } else {
    const inputs = segment.clips.map((clip, index) => '[c' + index + ']').join('');
    filters.push(inputs + 'concat=n=' + segment.clips.length + ':v=1:a=0[tv]');
    filters.push('[tv]tpad=stop_mode=clone:stop_duration=1,trim=duration=' + round3(segment.durationSec) + ',setpts=PTS-STARTPTS[outv]');
  }
  args.push('-filter_complex', filters.join(';'));
  args.push(
    '-map', '[outv]',
    '-t', String(round3(segment.durationSec)),
    '-r', String(plan.fps),
    '-c:v', plan.preset.videoCodec,
    '-preset', plan.preset.preset,
    '-crf', String(plan.preset.crf),
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    '-an'
  );
  return args;
}

function buildMuxArgs(plan, audioPath, listName, durationSec) {
  return [
    '-v', 'error', '-y',
    '-f', 'concat', '-safe', '0', '-i', listName,
    '-i', audioPath,
    '-map', '0:v:0',
    '-map', '1:a:0',
    '-c:v', 'copy',
    '-c:a', 'aac',
    '-ar', '48000',
    '-b:a', plan.preset.audioBitrate,
    '-af', 'loudnorm=I=-14:TP=-1.0:LRA=11',
    '-t', String(round3(durationSec)),
    '-movflags', '+faststart',
    '-map_metadata', '-1'
  ];
}

async function inspectFile(filePath, tools, options = {}) {
  if (!tools || !tools.ffprobe || !tools.ffprobe.available) {
    fail('QA exige FFprobe instalado.', 'FFPROBE_UNAVAILABLE');
  }
  const raw = await probeJson(tools.ffprobe.path, filePath);
  const summary = summarizeProbe(raw);
  const duration = summary.durationSec;
  const stat = await fsp.stat(filePath);
  const expectedFrames = duration ? Math.round(duration * (summary.video && summary.video.fps ? summary.video.fps : (options.fps || 30))) : 0;
  const frameCount = summary.video && summary.video.frames ? summary.video.frames : null;

  let decodeOk = null;
  let decodeOutput = '';
  if (options.deepCheck !== false && tools.ffmpeg && tools.ffmpeg.available) {
    const decode = await runProcess(tools.ffmpeg.path, ['-v', 'error', '-i', filePath, '-f', 'null', '-'], {
      timeoutMs: options.decodeTimeoutMs || 20 * 60 * 1000,
      maxOutputBytes: 512 * 1024,
      signal: options.signal
    });
    decodeOk = decode.code === 0 && !decode.timedOut;
    decodeOutput = decode.stderr.trim().slice(0, 300);
  }

  return {
    filePath,
    sizeBytes: stat.size,
    durationSec: duration,
    formatName: summary.formatName,
    video: summary.video,
    audio: summary.audio,
    expectedFrames,
    frameCount,
    decodeOk,
    decodeOutput,
    probe: summary
  };
}

function qaReport(inspection, plan) {
  const checks = [];
  const tolerance = Math.max(0.2, 2 / (plan.fps || 30));
  const push = (name, ok, detail, severity) => checks.push({ name, ok, detail, severity: severity || (ok ? 'info' : 'block') });
  push('arquivo_nao_vazio', inspection.sizeBytes > 0, inspection.sizeBytes + ' bytes');
  push('trilha_video', Boolean(inspection.video), inspection.video ? inspection.video.codec + ' ' + inspection.video.width + 'x' + inspection.video.height : 'ausente');
  push('trilha_audio', Boolean(inspection.audio), inspection.audio ? inspection.audio.codec + ' ' + inspection.audio.sampleRate + ' Hz' : 'ausente');
  push('duracao', inspection.durationSec !== null && Math.abs(inspection.durationSec - plan.totalDurationSec) <= tolerance,
    'medida ' + inspection.durationSec + ' s, alvo ' + plan.totalDurationSec + ' s (tolerancia ' + round3(tolerance) + ' s)');
  if (inspection.video) {
    push('resolucao', inspection.video.width === plan.width && inspection.video.height === plan.height,
      inspection.video.width + 'x' + inspection.video.height + ' vs ' + plan.width + 'x' + plan.height);
    push('fps', inspection.video.fps !== null && Math.abs(inspection.video.fps - plan.fps) <= 0.05,
      String(inspection.video.fps) + ' vs ' + plan.fps);
  }
  if (inspection.frameCount !== null && inspection.expectedFrames) {
    push('quadros', Math.abs(inspection.frameCount - inspection.expectedFrames) <= 2,
      inspection.frameCount + ' quadros, esperado ~' + inspection.expectedFrames, 'warn');
  }
  if (inspection.decodeOk !== null) {
    push('decodificacao_completa', inspection.decodeOk === true, inspection.decodeOk ? 'sem erros' : inspection.decodeOutput || 'falha ao decodificar');
  }
  return {
    ok: checks.every((check) => check.ok || check.severity !== 'block'),
    checks,
    measured: {
      durationSec: inspection.durationSec,
      width: inspection.video ? inspection.video.width : null,
      height: inspection.video ? inspection.video.height : null,
      fps: inspection.video ? inspection.video.fps : null,
      sizeBytes: inspection.sizeBytes,
      frameCount: inspection.frameCount
    }
  };
}

class RenderService {
  constructor(options = {}) {
    if (!options || typeof options.store !== 'object' || !options.store) {
      throw new Error('RenderService exige store JSON.');
    }
    if (typeof options.root !== 'string' || !path.isAbsolute(options.root)) {
      throw new Error('RenderService exige raiz absoluta.');
    }
    this.store = options.store;
    this.root = path.resolve(options.root);
    this.tools = options.tools || null;
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.run = typeof options.run === 'function' ? options.run : runProcess;
    this._cache = new Map();
  }

  _requireTools() {
    if (!this.tools) this.tools = require('./ffmpeg-tools.cjs').detectTools();
    if (!this.tools.ffmpeg || !this.tools.ffmpeg.available) {
      fail('Renderizacao exige FFmpeg instalado (detector: ausente).', 'FFMPEG_UNAVAILABLE');
    }
    if (!this.tools.ffprobe || !this.tools.ffprobe.available) {
      fail('Renderizacao exige FFprobe instalado (detector: ausente).', 'FFPROBE_UNAVAILABLE');
    }
    return this.tools;
  }

  presetNames() {
    return Object.keys(PRESETS);
  }

  async validateSources(plan, signal) {
    const tools = this._requireTools();
    const errors = [];
    for (const segment of plan.segments) {
      for (const clip of segment.clips) {
        if (!fs.existsSync(clip.path)) {
          errors.push({ code: 'SCENE_MEDIA_MISSING', sceneId: clip.sceneId, message: 'arquivo nao encontrado' });
          continue;
        }
        try {
          const probe = summarizeProbe(await probeJson(tools.ffprobe.path, clip.path, { signal }));
          if (!probe || (!probe.video && clip.sourceKind === 'video')) {
            errors.push({ code: 'SCENE_MEDIA_INVALID', sceneId: clip.sceneId, message: 'sem trilha de video' });
            continue;
          }
          if (clip.sourceKind === 'video' && probe.durationSec !== null && probe.durationSec + 0.05 < clip.durationSec) {
            errors.push({
              code: 'SCENE_MEDIA_TOO_SHORT',
              sceneId: clip.sceneId,
              message: 'cena de ' + clip.durationSec + ' s usa clipe de ' + probe.durationSec + ' s'
            });
          }
        } catch (error) {
          errors.push({ code: 'SCENE_MEDIA_UNREADABLE', sceneId: clip.sceneId, message: String(error.message || error).slice(0, 200) });
        }
      }
    }
    return { ok: errors.length === 0, errors };
  }

  async _segmentCachePath(plan, segment) {
    const signature = sha256Text(JSON.stringify({
      version: RENDER_VERSION,
      width: plan.width,
      height: plan.height,
      fps: plan.fps,
      crf: plan.preset.crf,
      preset: plan.preset.preset,
      clips: segment.clips.map((clip) => ({ path: clip.path, kind: clip.sourceKind, duration: clip.durationSec }))
    }));
    return path.join(this.root, 'renders', 'segments', 'seg_' + signature.slice(0, 32) + '.mp4');
  }

  async render(input) {
    const tools = this._requireTools();
    const timeline = input.timeline;
    const plan = buildSegmentPlan(timeline, input.sceneSources || {}, {
      preset: input.preset,
      width: input.width,
      height: input.height,
      maxSegmentSec: input.maxSegmentSec
    });
    if (!plan.segments.length) fail('Nenhum segmento para renderizar.', 'EMPTY_TIMELINE');
    if (!input.audioPath || !fs.existsSync(input.audioPath)) {
      fail('Faixa de audio da timeline nao encontrada no disco.', 'AUDIO_ASSET_MISSING');
    }
    const validation = await this.validateSources(plan, input.signal);
    if (!validation.ok) {
      fail('Midia de cena ausente ou invalida: ' + validation.errors.map((item) => item.sceneId + ' (' + item.code + ')').join(', '),
        'SCENE_MEDIA_INVALID', { errors: validation.errors });
    }

    const workDir = path.join(this.root, 'tmp', 'render-' + (input.renderId || Date.now()));
    await fsp.mkdir(workDir, { recursive: true });
    await fsp.mkdir(path.dirname(input.outputPath), { recursive: true });
    await fsp.mkdir(path.join(this.root, 'renders', 'segments'), { recursive: true });
    const report = typeof input.reportProgress === 'function' ? input.reportProgress : () => {};

    const segmentFiles = [];
    let reused = 0;
    for (let index = 0; index < plan.segments.length; index += 1) {
      const segment = plan.segments[index];
      const target = await this._segmentCachePath(plan, segment);
      let usable = false;
      if (fs.existsSync(target)) {
        try {
          const probe = summarizeProbe(await probeJson(tools.ffprobe.path, target, { signal: input.signal }));
          usable = probe && probe.video && probe.durationSec !== null && Math.abs(probe.durationSec - segment.durationSec) <= 0.12;
          if (usable) reused += 1;
        } catch {
          usable = false;
        }
      }
      if (!usable) {
        const partial = target + '.part.mp4';
        const args = buildSegmentArgs(segment, plan);
        args.push(partial);
        const result = await this.run(tools.ffmpeg.path, args, {
          timeoutMs: input.segmentTimeoutMs || 30 * 60 * 1000,
          signal: input.signal
        });
        if (result.code !== 0) {
          await fsp.rm(partial, { force: true });
          fail('FFmpeg falhou no segmento ' + (index + 1) + ': ' + String(result.stderr || '').trim().slice(0, 300), 'RENDER_SEGMENT_FAILED');
        }
        await fsp.rename(partial, target);
      }
      segmentFiles.push(target);
      report(Math.min(0.9, ((index + 1) / plan.segments.length) * 0.9));
    }

    const listName = 'concat-list.txt';
    await fsp.writeFile(path.join(workDir, listName), segmentFiles.map((file) => quoteConcatPath(path.basename(file))).join('\n') + '\n');
    for (const file of segmentFiles) {
      const link = path.join(workDir, path.basename(file));
      if (!fs.existsSync(link)) await fsp.symlink(file, link).catch(async () => {
        await fsp.copyFile(file, link);
      });
    }

    const partialOutput = input.outputPath + '.part.mp4';
    const muxArgs = buildMuxArgs(plan, input.audioPath, listName, timeline.durationSec);
    muxArgs.push(partialOutput);
    const mux = await this.run(tools.ffmpeg.path, muxArgs, {
      cwd: workDir,
      timeoutMs: input.muxTimeoutMs || 30 * 60 * 1000,
      signal: input.signal
    });
    if (mux.code !== 0) {
      await fsp.rm(partialOutput, { force: true });
      fail('FFmpeg falhou ao montar o arquivo final: ' + String(mux.stderr || '').trim().slice(0, 300), 'RENDER_MUX_FAILED');
    }

    const inspection = await inspectFile(partialOutput, tools, {
      fps: plan.fps,
      deepCheck: input.deepCheck !== false,
      signal: input.signal,
      decodeTimeoutMs: input.decodeTimeoutMs
    });
    const qa = qaReport(inspection, plan);
    if (!qa.ok) {
      await fsp.rm(partialOutput, { force: true });
      fail('QA reprovou o render: ' + qa.checks.filter((check) => !check.ok).map((check) => check.name).join(', '), 'RENDER_QA_FAILED', { qa });
    }

    const sha256 = await sha256File(partialOutput);
    await fsp.rename(partialOutput, input.outputPath);
    report(1);
    this.logger('media: render concluido ' + path.basename(input.outputPath) + ' (' + plan.totalDurationSec + ' s)');

    if (input.cleanWorkDir !== false) {
      await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }

    return {
      schemaVersion: 1,
      outputPath: input.outputPath,
      sha256,
      preset: plan.presetName,
      width: plan.width,
      height: plan.height,
      fps: plan.fps,
      durationSec: inspection.durationSec,
      targetDurationSec: plan.totalDurationSec,
      segments: plan.segments.length,
      segmentsReused: reused,
      qa,
      inspection: {
        sizeBytes: inspection.sizeBytes,
        video: inspection.video,
        audio: inspection.audio,
        decodeOk: inspection.decodeOk
      }
    };
  }

  async inspect(filePath, options = {}) {
    return inspectFile(filePath, this._requireTools(), options);
  }
}

module.exports = {
  RenderService,
  PRESETS,
  RENDER_VERSION,
  buildSegmentPlan,
  buildSegmentArgs,
  buildMuxArgs,
  inspectFile,
  qaReport,
  MAX_SEGMENT_SEC
};
