'use strict';

// TimelineService + SyncPlanner (D-17/D-18).
//
// A timeline e uma lista de referencias imutaveis: nao recodifica nada. Tempo
// e sempre quantizado em quadros inteiros, e o ultimo clipe absorve a sobra de
// arredondamento para que a soma dos quadros bata com a duracao da musica.
//
// O SyncPlanner mede o desvio de cada corte em relacao a batida mais proxima e
// declara o pior caso — nao "garante" sincronia que nao pode medir.

const { fail, isPlainObject } = require('./validation.cjs');

const SUPPORTED_FPS = Object.freeze([24, 25, 30, 50, 60]);
const CUT_TOLERANCE_SEC = 0.08;

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function nearestBeatTime(beats, time) {
  if (!Array.isArray(beats) || !beats.length) return { time: null, deviationSec: null };
  let best = beats[0];
  for (const beat of beats) {
    if (Math.abs(beat - time) < Math.abs(best - time)) best = beat;
  }
  return { time: round3(best), deviationSec: round3(Math.abs(best - time)) };
}

function quantizeBoundaries(scenes, fps, durationSec) {
  const totalFrames = Math.max(1, Math.round(durationSec * fps));
  const frames = scenes.map((scene) => Math.round(scene.startSec * fps));
  frames.push(Math.round(durationSec * fps));
  frames[0] = 0;
  for (let index = 1; index < frames.length; index += 1) {
    if (frames[index] <= frames[index - 1]) frames[index] = frames[index - 1] + 1;
  }
  if (frames[frames.length - 1] < totalFrames) frames[frames.length - 1] = totalFrames;
  return { frames, totalFrames: frames[frames.length - 1] };
}

function buildSubtitleLines(lyricsTiming, durationSec) {
  if (!lyricsTiming || !Array.isArray(lyricsTiming.words) || !lyricsTiming.words.length) return [];
  const lines = [];
  let current = null;
  for (const word of lyricsTiming.words) {
    if (!current) {
      current = { startSec: word.startSec, endSec: word.endSec, words: [word.text], characterId: word.characterId };
      continue;
    }
    const prospective = [...current.words, word.text].join(' ');
    const tooLong = prospective.length > 46 || word.endSec - current.startSec > 7;
    const newSpeaker = word.characterId !== current.characterId;
    const gap = word.startSec - current.endSec > 0.6;
    if (tooLong || newSpeaker || gap) {
      lines.push(current);
      current = { startSec: word.startSec, endSec: word.endSec, words: [word.text], characterId: word.characterId };
    } else {
      current.words.push(word.text);
      current.endSec = word.endSec;
    }
  }
  if (current) lines.push(current);
  return lines.map((line, index) => ({
    id: 'sub_' + String(index + 1).padStart(4, '0'),
    index,
    startSec: round3(Math.min(line.startSec, Math.max(0, durationSec - 0.2))),
    endSec: round3(Math.min(durationSec, line.endSec)),
    text: line.words.join(' '),
    characterId: line.characterId,
    format: 'srt'
  })).filter((line) => line.endSec > line.startSec);
}

function buildTimeline(input) {
  const storyboard = input.storyboard;
  if (!isPlainObject(storyboard) || !Array.isArray(storyboard.scenes) || !storyboard.scenes.length) {
    fail('Timeline exige storyboard com cenas.', 'INVALID_STORYBOARD');
  }
  if (!isPlainObject(input.analysis) || !Number.isFinite(input.analysis.durationSec)) {
    fail('Timeline exige analise com duracao.', 'INVALID_ANALYSIS');
  }
  const durationSec = input.analysis.durationSec;
  const fps = Number.isSafeInteger(input.fps) ? input.fps : (storyboard.fps || 30);
  if (!SUPPORTED_FPS.includes(fps)) fail('FPS nao suportado: ' + fps + '.', 'UNSUPPORTED_FPS');
  if (typeof input.audioAssetId !== 'string' || !/^ast_[a-z0-9]{8,}$/.test(input.audioAssetId)) {
    fail('Timeline exige um asset de audio da biblioteca.', 'AUDIO_ASSET_REQUIRED');
  }
  const beats = input.analysis.beatGrid && Array.isArray(input.analysis.beatGrid.beats)
    ? input.analysis.beatGrid.beats
    : [];
  const { frames, totalFrames } = quantizeBoundaries(storyboard.scenes, fps, durationSec);
  const scenesById = new Map(storyboard.scenes.map((scene) => [scene.id, scene]));
  const clips = [];
  let worstDeviation = 0;
  let deviationSum = 0;
  let aligned = 0;
  for (let index = 0; index < storyboard.scenes.length; index += 1) {
    const scene = storyboard.scenes[index];
    const startFrame = frames[index];
    const endFrame = frames[index + 1];
    const startSec = startFrame / fps;
    const endSec = endFrame / fps;
    const beat = nearestBeatTime(beats, startSec);
    if (beat.deviationSec !== null) {
      deviationSum += beat.deviationSec;
      worstDeviation = Math.max(worstDeviation, beat.deviationSec);
      if (beat.deviationSec <= CUT_TOLERANCE_SEC) aligned += 1;
    }
    const previous = clips[clips.length - 1];
    const sectionChanged = previous && previous.sectionLabel !== scene.sectionLabel;
    clips.push({
      id: 'clp_' + String(index + 1).padStart(4, '0'),
      index,
      sceneId: scene.id,
      sceneRevision: scene.revision || 1,
      sectionLabel: scene.sectionLabel,
      shot: scene.shot,
      startFrame,
      endFrame,
      durationFrames: endFrame - startFrame,
      startSec: round3(startSec),
      endSec: round3(endSec),
      durationSec: round3((endFrame - startFrame) / fps),
      beatAnchorSec: beat.time,
      beatDeviationSec: beat.deviationSec,
      transitionIn: sectionChanged ? { type: 'fade', durationSec: 0.4 } : { type: 'cut', durationSec: 0 },
      sourceAssetId: null,
      enabled: true,
      lipSync: scene.lipSync === true
    });
  }

  const totalDurationSec = round3(totalFrames / fps);
  const subtitles = buildSubtitleLines(input.lyricsTiming, durationSec);
  const timeline = {
    schemaVersion: 1,
    id: 'tl_' + String(input.projectId || 'projeto').slice(-10) + '_r' + (input.revision || 1),
    projectId: input.projectId || null,
    revision: Number.isSafeInteger(input.revision) && input.revision > 0 ? input.revision : 1,
    storyboardId: storyboard.id,
    storyboardRevision: storyboard.revision,
    visualBibleRevision: storyboard.visualBibleRevision,
    fps,
    timebase: '1/' + fps,
    durationSec: round3(durationSec),
    totalFrames,
    width: input.width || (storyboard.brief && storyboard.brief.aspect === '9:16' ? 1080 : 1920),
    height: input.height || (storyboard.brief && storyboard.brief.aspect === '1:1' ? 1080 : storyboard.brief && storyboard.brief.aspect === '9:16' ? 1920 : 1080),
    tracks: [
      {
        id: 'audio.music',
        type: 'audio',
        clips: [{
          id: 'aud_0001',
          assetId: input.audioAssetId,
          startFrame: 0,
          endFrame: totalFrames,
          startSec: 0,
          endSec: round3(durationSec),
          durationSec: round3(durationSec),
          fadeInSec: 0.3,
          fadeOutSec: 1.2,
          gainDb: 0,
          role: 'music'
        }]
      },
      { id: 'video.main', type: 'video', clips },
      { id: 'video.overlay', type: 'overlay', clips: [] },
      { id: 'subs', type: 'subtitles', lines: subtitles },
      { id: 'markers', type: 'markers', markers: (input.analysis.sections || []).map((section) => ({
        timeSec: section.startSec,
        label: section.label,
        sectionIndex: section.index
      })) }
    ],
    sync: {
      source: 'beatGrid',
      toleranceSec: CUT_TOLERANCE_SEC,
      worstCutDeviationSec: round3(worstDeviation),
      averageCutDeviationSec: clips.length ? round3(deviationSum / clips.length) : 0,
      alignedCuts: aligned,
      totalCuts: clips.length,
      withinTolerance: worstDeviation <= CUT_TOLERANCE_SEC || !beats.length
    },
    createdAt: input.now || new Date().toISOString()
  };
  return timeline;
}

function validateTimeline(timeline, options = {}) {
  const errors = [];
  const warnings = [];
  if (!isPlainObject(timeline) || !Array.isArray(timeline.tracks)) {
    return { ok: false, errors: ['timeline invalida'], warnings: [] };
  }
  if (!SUPPORTED_FPS.includes(timeline.fps)) errors.push('fps nao suportado');
  const videoTrack = timeline.tracks.find((track) => track.id === 'video.main');
  const audioTrack = timeline.tracks.find((track) => track.id === 'audio.music');
  if (!videoTrack || !Array.isArray(videoTrack.clips) || !videoTrack.clips.length) errors.push('trilha de video vazia');
  if (!audioTrack || !Array.isArray(audioTrack.clips) || !audioTrack.clips.length) errors.push('trilha de audio vazia');
  if (errors.length) return { ok: false, errors, warnings };

  let expected = 0;
  for (const clip of videoTrack.clips) {
    if (clip.startFrame !== expected) errors.push('lacuna ou sobreposicao no clipe ' + clip.id);
    if (clip.endFrame <= clip.startFrame) errors.push('clipe sem quadros: ' + clip.id);
    expected = clip.endFrame;
    if (options.sceneSources && !options.sceneSources[clip.sceneId]) {
      warnings.push('clipe sem midia de cena: ' + clip.sceneId);
    }
  }
  if (expected !== timeline.totalFrames) errors.push('timeline termina em ' + expected + ' quadros, esperado ' + timeline.totalFrames);
  const audio = audioTrack.clips[0];
  if (Math.abs(audio.durationSec - timeline.durationSec) > 0.08) {
    errors.push('audio da timeline (' + audio.durationSec + ' s) difere da duracao total (' + timeline.durationSec + ' s)');
  }
  const subtitleOut = timeline.tracks.find((track) => track.id === 'subs');
  if (subtitleOut && subtitleOut.lines.some((line) => line.endSec > timeline.durationSec + 0.01)) {
    errors.push('legenda passa do fim da timeline');
  }
  return { ok: errors.length === 0, errors, warnings };
}

function toSrt(timeline) {
  const track = timeline.tracks.find((item) => item.id === 'subs');
  if (!track || !track.lines.length) return '';
  const stamp = (seconds) => {
    const ms = Math.max(0, Math.round(seconds * 1000));
    const hours = String(Math.floor(ms / 3600000)).padStart(2, '0');
    const minutes = String(Math.floor((ms % 3600000) / 60000)).padStart(2, '0');
    const secs = String(Math.floor((ms % 60000) / 1000)).padStart(2, '0');
    const millis = String(ms % 1000).padStart(3, '0');
    return hours + ':' + minutes + ':' + secs + ',' + millis;
  };
  return track.lines.map((line, index) =>
    (index + 1) + '\n' + stamp(line.startSec) + ' --> ' + stamp(line.endSec) + '\n' + line.text + '\n'
  ).join('\n');
}

module.exports = {
  buildTimeline,
  validateTimeline,
  toSrt,
  buildSubtitleLines,
  quantizeBoundaries,
  SUPPORTED_FPS,
  CUT_TOLERANCE_SEC
};
