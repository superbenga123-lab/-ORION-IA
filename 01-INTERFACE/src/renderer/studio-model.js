'use strict';

// Modelo puro do Estúdio de produção (sem DOM, sem IPC).
// Usado pela interface e pelos testes de unidade, para que regras de formato,
// etapas, filtros e sincronização não fiquem presas ao navegador.

(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.OrionStudioModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const STAGE_DEFINITIONS = Object.freeze([
    { id: 'music', label: 'Música', hint: 'Importe a faixa que vai guiar o clipe.' },
    { id: 'analysis', label: 'Análise', hint: 'Extraia BPM, batidas, seções e energia.' },
    { id: 'storyboard', label: 'Direção', hint: 'Defina conceito, personagens e letra.' },
    { id: 'lipsync', label: 'Lip-sync', hint: 'Planeje boca, expressão e gestos por quadro.', optional: true },
    { id: 'timeline', label: 'Timeline', hint: 'Monte os cortes sincronizados à música.' },
    { id: 'scenes', label: 'Cenas', hint: 'Anexe um clipe ou imagem por cena.' },
    { id: 'render', label: 'Render', hint: 'Renderize e valide o arquivo final.' }
  ]);

  const SECTION_COLORS = Object.freeze({
    intro: '#3f6f8f',
    verse: '#2f8f6a',
    'pre-chorus': '#a8823c',
    chorus: '#b2546f',
    bridge: '#705a9c',
    solo: '#8a6a3f',
    outro: '#5b6470'
  });

  function formatDuration(seconds) {
    const value = Number(seconds);
    if (!Number.isFinite(value) || value < 0) return '—';
    const total = Math.round(value);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hours > 0) return hours + ':' + String(minutes).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
    return minutes + ':' + String(secs).padStart(2, '0');
  }

  function formatClock(seconds, decimals) {
    const value = Number(seconds);
    if (!Number.isFinite(value)) return '—';
    return value.toFixed(decimals === undefined ? 2 : decimals) + ' s';
  }

  function formatBytes(bytes) {
    if (bytes === null || bytes === undefined || bytes === '') return '—';
    const value = Number(bytes);
    if (!Number.isFinite(value) || value < 0) return '—';
    if (value < 1024) return value + ' B';
    if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB';
    if (value < 1024 * 1024 * 1024) return (value / (1024 * 1024)).toFixed(1) + ' MB';
    return (value / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  }

  function formatPercent(value, decimals) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '—';
    return (number * 100).toFixed(decimals === undefined ? 0 : decimals) + '%';
  }

  function formatBpm(bpm) {
    if (!bpm || !Number.isFinite(Number(bpm.value))) return '—';
    const confidence = Number(bpm.confidence);
    const suffix = Number.isFinite(confidence) ? ' · confiança ' + Math.round(confidence * 100) + '%' : '';
    return Math.round(Number(bpm.value)) + ' BPM' + suffix;
  }

  function stageStates(status) {
    const state = status || {};
    const stages = state.stages || {};
    const done = {
      music: Boolean(state.musicAssetId),
      analysis: Boolean(stages.analysis),
      storyboard: Boolean(stages.storyboard),
      lipsync: Boolean(stages.lipsync),
      timeline: Boolean(stages.timeline),
      scenes: Boolean(state.sceneMedia && state.sceneMedia.scenes),
      render: Boolean(stages.render)
    };
    let currentAssigned = false;
    return STAGE_DEFINITIONS.map((definition) => {
      let stageState = done[definition.id] ? 'done' : 'pending';
      if (!done[definition.id] && !currentAssigned && !definition.optional) {
        stageState = 'current';
        currentAssigned = true;
      }
      return {
        ...definition,
        state: stageState,
        done: Boolean(done[definition.id])
      };
    });
  }

  function sectionColor(label) {
    return SECTION_COLORS[label] || '#5b6470';
  }

  function downsample(values, maximum) {
    const list = Array.isArray(values) ? values : [];
    const limit = Number.isFinite(maximum) && maximum > 1 ? Math.floor(maximum) : 160;
    if (list.length <= limit) return list.slice();
    const step = list.length / limit;
    const result = [];
    for (let index = 0; index < limit; index += 1) {
      const start = Math.floor(index * step);
      const end = Math.max(start + 1, Math.floor((index + 1) * step));
      let total = 0;
      for (let cursor = start; cursor < end && cursor < list.length; cursor += 1) total += Number(list[cursor]) || 0;
      result.push(total / (end - start));
    }
    return result;
  }

  function sparklinePath(values, width, height) {
    const list = downsample(values, 160).map((value) => Math.max(0, Math.min(1, Number(value) || 0)));
    if (!list.length) return '';
    const w = Number(width) || 320;
    const h = Number(height) || 64;
    const step = list.length > 1 ? w / (list.length - 1) : w;
    return list.map((value, index) => {
      const x = (index * step).toFixed(1);
      const y = (h - value * (h - 4) - 2).toFixed(1);
      return (index === 0 ? 'M' : 'L') + x + ' ' + y;
    }).join(' ');
  }

  function filterScenes(scenes, filters) {
    const options = filters || {};
    const query = String(options.query || '').trim().toLowerCase();
    const section = options.section || '';
    const shot = options.shot || '';
    return (Array.isArray(scenes) ? scenes : []).filter((scene) => {
      if (section && scene.sectionLabel !== section) return false;
      if (shot && scene.shot !== shot) return false;
      if (!query) return true;
      const haystack = [scene.id, scene.action, scene.prompt, scene.sectionLabel, scene.shot, scene.lyricRange && scene.lyricRange.text]
        .filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(query);
    });
  }

  function scenePage(scenes, page, pageSize) {
    const size = Number.isFinite(pageSize) && pageSize > 0 ? Math.floor(pageSize) : 48;
    const total = Array.isArray(scenes) ? scenes.length : 0;
    const pages = Math.max(1, Math.ceil(total / size));
    const current = Math.min(pages - 1, Math.max(0, Math.floor(Number(page) || 0)));
    return {
      items: (scenes || []).slice(current * size, current * size + size),
      page: current,
      pages,
      total,
      pageSize: size
    };
  }

  function validateBrief(input) {
    const brief = input || {};
    const errors = [];
    if (!String(brief.title || '').trim()) errors.push('Informe um título para a produção.');
    if (!String(brief.concept || '').trim()) errors.push('Descreva o conceito visual em uma frase.');
    const lyrics = String(brief.lyrics || '');
    if (lyrics.length > 20000) errors.push('A letra excede 20.000 caracteres.');
    const characters = Array.isArray(brief.characters) ? brief.characters : [];
    if (characters.length > 12) errors.push('Use no máximo 12 personagens.');
    return { ok: errors.length === 0, errors };
  }

  function parseCharacters(text) {
    return String(text || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 12).map((line, index) => {
      const parts = line.split('|').map((part) => part.trim());
      return {
        id: 'chr_' + String(index + 1).padStart(2, '0'),
        name: parts[0] || 'Personagem ' + (index + 1),
        description: parts[1] || '',
        invariants: parts[2] ? parts[2].split(',').map((item) => item.trim()).filter(Boolean) : []
      };
    });
  }

  function summarizeLipSync(plan) {
    if (!plan || !Array.isArray(plan.mouthTracks)) {
      return { words: 0, characters: 0, cues: 0, voiceSegments: 0, alignmentSource: null, confidence: null };
    }
    return {
      words: Array.isArray(plan.words) ? plan.words.length : 0,
      characters: plan.mouthTracks.length,
      cues: plan.mouthTracks.reduce((total, track) => total + (Number(track.cueCount) || (track.cues ? track.cues.length : 0)), 0),
      voiceSegments: Array.isArray(plan.voiceSegments) ? plan.voiceSegments.length : 0,
      alignmentSource: plan.alignmentSource || null,
      confidence: plan.confidence || null
    };
  }

  function timelineClipWidths(clips) {
    const list = Array.isArray(clips) ? clips : [];
    const total = list.reduce((sum, clip) => sum + Math.max(0, Number(clip.durationSec) || 0), 0);
    if (!total) return list.map(() => 0);
    return list.map((clip) => (Math.max(0, Number(clip.durationSec) || 0) / total) * 100);
  }

  function renderQaSummary(qa) {
    const checks = qa && Array.isArray(qa.checks) ? qa.checks : [];
    const failed = checks.filter((check) => !check.ok && check.severity === 'block');
    const warned = checks.filter((check) => !check.ok && check.severity === 'warn');
    return {
      ok: Boolean(qa && qa.ok),
      total: checks.length,
      passed: checks.filter((check) => check.ok).length,
      failed: failed.length,
      warned: warned.length,
      failedNames: failed.map((check) => check.name)
    };
  }

  function nextAction(status) {
    const stages = stageStates(status);
    const current = stages.find((stage) => stage.state === 'current');
    return current ? current.id : 'complete';
  }

  return {
    STAGE_DEFINITIONS,
    SECTION_COLORS,
    formatDuration,
    formatClock,
    formatBytes,
    formatPercent,
    formatBpm,
    stageStates,
    sectionColor,
    downsample,
    sparklinePath,
    filterScenes,
    scenePage,
    validateBrief,
    parseCharacters,
    summarizeLipSync,
    timelineClipWidths,
    renderQaSummary,
    nextAction
  };
});
