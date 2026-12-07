'use strict';

// StoryboardPlanner (D-13/D-14) — transforma analise musical + briefing em
// roteiro visual, biblia visual e cenas com cobertura exata da faixa.
//
// Regras:
//  - a duracao das cenas cobre [0, duracao] sem lacunas e sem passar do fim;
//  - o numero de cenas vem da musica (secoes + batidas), nunca de um teto fixo;
//  - cada cena carrega personagens, local, camera, prompt, negativo, ancora de
//    batida e referencia a revisao da biblia visual;
//  - cenas com letra no intervalo recebem lipSync: true;
//  - nada aqui gera imagem ou video: apenas planeja. Cena sem asset continua
//    `planned`, e o render exige midia real da cena.

const { fail, isPlainObject, cleanString, cleanText } = require('./validation.cjs');

const SHOT_CYCLE = ['wide', 'medium', 'close', 'medium', 'wide', 'close-up'];
const MOVES = ['slow push in', 'lateral dolly', 'handheld drift', 'crane up', 'gentle orbit', 'static tripod'];
const SECTION_ACTION = {
  intro: 'estabelece o mundo e apresenta o protagonista',
  verse: 'narra a primeira estrofe com acao concreta',
  'pre-chorus': 'acelera o movimento e aproxima a camera',
  chorus: 'interpreta o refrao olhando para a camera',
  bridge: 'quebra a narrativa com imagem metafórica',
  solo: 'mostra o instrumental com movimento de camera',
  outro: 'resolve a historia e se afasta'
};

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function isHexColor(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

function normalizePalette(palette) {
  if (!Array.isArray(palette)) return ['#0b1020', '#e2b04a', '#f2f2f2'];
  const colors = palette.filter(isHexColor).slice(0, 8);
  return colors.length ? colors : ['#0b1020', '#e2b04a', '#f2f2f2'];
}

function normalizeBrief(raw) {
  const input = isPlainObject(raw) ? raw : {};
  const concept = cleanText(input.concept || input.title || 'Videoclipe musical', 'Conceito', 2000) || 'Videoclipe musical';
  const charactersInput = Array.isArray(input.characters) ? input.characters.slice(0, 12) : [];
  const characters = charactersInput.map((character, index) => {
    const source = isPlainObject(character) ? character : {};
    return {
      id: typeof source.id === 'string' && /^chr_[a-z0-9]{1,50}$/.test(source.id)
        ? source.id
        : 'chr_' + String(index + 1).padStart(2, '0'),
      name: cleanText(source.name || 'Personagem ' + (index + 1), 'Nome', 80) || 'Personagem ' + (index + 1),
      description: cleanText(source.description, 'Descricao', 600),
      invariants: Array.isArray(source.invariants)
        ? source.invariants.filter((item) => typeof item === 'string' && item.trim()).slice(0, 12).map((item) => item.trim().slice(0, 160))
        : [],
      avoid: Array.isArray(source.avoid)
        ? source.avoid.filter((item) => typeof item === 'string' && item.trim()).slice(0, 12).map((item) => item.trim().slice(0, 160))
        : [],
      voice: cleanText(source.voice || (index === 0 ? 'lead' : 'support'), 'Voz', 40) || 'lead'
    };
  });
  if (!characters.length) {
    characters.push({
      id: 'chr_01',
      name: 'Protagonista',
      description: 'Cantor principal do videoclipe',
      invariants: ['aparencia consistente em todas as cenas', 'figurino definido pela direcao'],
      avoid: ['troca de rosto entre cenas'],
      voice: 'lead'
    });
  }
  const locationsInput = Array.isArray(input.locations) ? input.locations.slice(0, 20) : [];
  const locations = locationsInput.map((location, index) => {
    const source = isPlainObject(location) ? location : {};
    return {
      id: typeof source.id === 'string' && /^loc_[a-z0-9]{1,50}$/.test(source.id)
        ? source.id
        : 'loc_' + String(index + 1).padStart(2, '0'),
      name: cleanText(source.name || 'Cenario ' + (index + 1), 'Cenario', 100) || 'Cenario ' + (index + 1),
      description: cleanText(source.description, 'Descricao do cenario', 600),
      invariants: Array.isArray(source.invariants)
        ? source.invariants.filter((item) => typeof item === 'string' && item.trim()).slice(0, 10).map((item) => item.trim().slice(0, 160))
        : [],
      timeOfDay: cleanText(source.timeOfDay || 'noite', 'Horario', 40) || 'noite'
    };
  });
  if (!locations.length) {
    locations.push({
      id: 'loc_01',
      name: 'Palco noturno',
      description: 'Palco com luz pratica e fundo urbano',
      invariants: ['mesmo palco em todas as cenas de performance'],
      timeOfDay: 'noite'
    });
  }
  return {
    title: cleanText(input.title || 'Sem titulo', 'Titulo', 120) || 'Sem titulo',
    concept,
    treatment: cleanText(input.treatment, 'Tratamento', 4000),
    genre: cleanText(input.genre, 'Genero', 120),
    mood: cleanText(input.mood, 'Atmosfera', 120) || 'cinematografico',
    style: cleanText(input.style, 'Estilo', 300) || 'cinematic film still, 35mm, shallow depth of field',
    lighting: cleanText(input.lighting, 'Iluminacao', 300) || 'dramatic practical lighting',
    aspect: ['16:9', '9:16', '1:1', '4:3'].includes(input.aspect) ? input.aspect : '16:9',
    palette: normalizePalette(input.palette),
    negativePrompt: cleanText(input.negativePrompt, 'Prompt negativo', 1000) ||
      'text, watermark, logo, extra limbs, deformed hands, duplicate face, identity drift',
    characters,
    locations
  };
}

function snapToBeat(ideal, beats, toleranceSec) {
  if (!Array.isArray(beats) || !beats.length) return ideal;
  let best = null;
  let bestDistance = Infinity;
  for (let index = 0; index < beats.length; index += 1) {
    const distance = Math.abs(beats[index] - ideal);
    const downbeatBonus = index % 4 === 0 ? 0.02 : 0;
    if (distance - downbeatBonus < bestDistance - 0.02) {
      bestDistance = distance;
      best = beats[index];
    }
  }
  return best !== null && bestDistance <= toleranceSec ? best : ideal;
}

function buildCutPoints(durationSec, sections, beats, options = {}) {
  const minSceneSec = options.minSceneSec || 4.5;
  const targetSceneSec = options.targetSceneSec || 10;
  const points = new Set([0, round3(durationSec)]);
  for (const section of sections || []) {
    if (section.startSec > 0 && section.startSec < durationSec) points.add(round3(section.startSec));
  }
  const base = [...points].sort((left, right) => left - right);
  const extra = [];
  for (let index = 0; index < base.length - 1; index += 1) {
    const start = base[index];
    const end = base[index + 1];
    const length = end - start;
    if (length <= targetSceneSec * 1.3) continue;
    const parts = Math.max(2, Math.ceil(length / targetSceneSec));
    for (let part = 1; part < parts; part += 1) {
      const ideal = start + (length * part) / parts;
      const snapped = snapToBeat(ideal, beats, 0.22);
      const candidate = snapped > start + minSceneSec && snapped < end - minSceneSec ? snapped : ideal;
      extra.push(round3(candidate));
    }
  }
  const all = [...new Set([...base, ...extra])].sort((left, right) => left - right);
  const filtered = [all[0]];
  for (let index = 1; index < all.length; index += 1) {
    const previous = filtered[filtered.length - 1];
    const isLast = index === all.length - 1;
    if (all[index] - previous >= minSceneSec) filtered.push(all[index]);
    else if (isLast) filtered[filtered.length - 1] = all[index];
  }
  if (filtered[filtered.length - 1] !== round3(durationSec)) filtered.push(round3(durationSec));
  return filtered.filter((value, index) => index === 0 || value > filtered[index - 1]);
}

function sectionFor(sections, time) {
  if (!Array.isArray(sections) || !sections.length) return null;
  for (const section of sections) {
    if (time >= section.startSec - 0.001 && time < section.endSec) return section;
  }
  return sections[sections.length - 1] || null;
}

function nearestBeat(beats, time) {
  if (!Array.isArray(beats) || !beats.length) return null;
  let best = beats[0];
  for (const beat of beats) {
    if (Math.abs(beat - time) < Math.abs(best - time)) best = beat;
  }
  return round3(best);
}

function pickShot(index, section, durationSec) {
  if (section && section.label === 'intro') return 'wide';
  if (section && section.label === 'outro') return 'wide';
  if (section && section.label === 'chorus') return index % 2 === 0 ? 'close' : 'medium';
  return SHOT_CYCLE[index % SHOT_CYCLE.length];
}

function pickLocation(locations, section, index) {
  if (!locations.length) return null;
  if (section && section.label === 'chorus') return locations[0];
  return locations[index % locations.length];
}

function sceneCharacters(brief, section, index) {
  const lead = brief.characters[0];
  if (section && (section.label === 'chorus' || section.label === 'verse')) return [lead.id];
  const support = brief.characters[index % brief.characters.length];
  return [lead.id, ...(support && support.id !== lead.id && index % 3 === 0 ? [support.id] : [])];
}

function wordsInRange(lyricsTiming, startSec, endSec) {
  if (!lyricsTiming || !Array.isArray(lyricsTiming.words)) return { from: null, to: null, text: '', count: 0 };
  const matches = lyricsTiming.words.filter((word) => word.endSec > startSec + 0.001 && word.startSec < endSec - 0.001);
  if (!matches.length) return { from: null, to: null, text: '', count: 0 };
  return {
    from: matches[0].index,
    to: matches[matches.length - 1].index,
    text: matches.map((word) => word.text).join(' ').slice(0, 400),
    count: matches.length
  };
}

function buildPrompt(brief, scene, characterDetails, location) {
  const invariants = characterDetails.flatMap((character) => character.invariants).slice(0, 8).join(', ');
  const parts = [
    'cinematic music video still',
    brief.style,
    scene.shot + ' shot',
    scene.cameraMovement,
    location ? location.name : '',
    characterDetails.map((character) => character.name + (character.description ? ', ' + character.description : '')).join('; '),
    scene.action,
    brief.lighting,
    'mood: ' + brief.mood,
    'palette: ' + brief.palette.join(' '),
    invariants ? 'continuity: ' + invariants : '',
    'aspect ' + brief.aspect
  ].filter(Boolean);
  return parts.join(', ').slice(0, 1800);
}

function buildNegativePrompt(brief, characterDetails) {
  const avoid = characterDetails.flatMap((character) => character.avoid).slice(0, 10).join(', ');
  return [brief.negativePrompt, avoid].filter(Boolean).join(', ').slice(0, 1000);
}

function planStoryboard(input) {
  const analysis = input.analysis;
  if (!isPlainObject(analysis) || !Number.isFinite(analysis.durationSec) || analysis.durationSec <= 0) {
    fail('Storyboard exige analise musical valida.', 'INVALID_ANALYSIS');
  }
  const durationSec = analysis.durationSec;
  const brief = normalizeBrief(input.brief);
  const revision = Number.isSafeInteger(input.revision) && input.revision > 0 ? input.revision : 1;
  const fps = Number.isSafeInteger(input.fps) && input.fps > 0 ? input.fps : 30;
  const sections = Array.isArray(analysis.sections) ? analysis.sections : [];
  const beats = analysis.beatGrid && Array.isArray(analysis.beatGrid.beats) ? analysis.beatGrid.beats : [];
  const cutPoints = buildCutPoints(durationSec, sections, beats, input.planning || {});
  const totalFrames = Math.max(1, Math.round(durationSec * fps));

  const charactersById = new Map(brief.characters.map((character) => [character.id, character]));
  const scenes = [];
  for (let index = 0; index < cutPoints.length - 1; index += 1) {
    const startSec = cutPoints[index];
    const endSec = cutPoints[index + 1];
    const section = sectionFor(sections, startSec);
    const label = section ? section.label : 'verse';
    const shot = pickShot(index, section, durationSec);
    const location = pickLocation(brief.locations, section, index);
    const characterIds = sceneCharacters(brief, section, index);
    const characterDetails = characterIds.map((id) => charactersById.get(id)).filter(Boolean);
    const lyricRange = wordsInRange(input.lyricsTiming, startSec, endSec);
    const energy = section && Number.isFinite(section.energy) ? section.energy : 0.5;
    const cameraMovement = shot === 'close'
      ? 'slow push in'
      : shot === 'wide'
        ? 'lateral dolly'
        : MOVES[index % MOVES.length];
    const scene = {
      id: 'scn_' + String(index + 1).padStart(4, '0'),
      index,
      revision,
      startSec: round3(startSec),
      endSec: round3(endSec),
      durationSec: round3(endSec - startSec),
      startFrame: Math.min(totalFrames - 1, Math.round(startSec * fps)),
      endFrame: Math.min(totalFrames, Math.round(endSec * fps)),
      beatAnchorSec: nearestBeat(beats, startSec),
      sectionIndex: section ? section.index : null,
      sectionLabel: label,
      shot,
      cameraMovement,
      action: SECTION_ACTION[label] || SECTION_ACTION.verse,
      characters: characterIds,
      locationId: location ? location.id : null,
      lyricRange,
      lipSync: lyricRange.count > 0,
      mood: brief.mood,
      intensity: round3(energy),
      prompt: '',
      negativePrompt: '',
      referenceAssetIds: [],
      providerHint: null,
      state: 'planned',
      approvedRevisionId: null
    };
    scene.prompt = buildPrompt(brief, scene, characterDetails, location);
    scene.negativePrompt = buildNegativePrompt(brief, characterDetails);
    scenes.push(scene);
  }

  const visualBible = {
    schemaVersion: 1,
    id: 'vbs_' + String(input.projectId || 'projeto').slice(-10) + '_r' + revision,
    projectId: input.projectId || null,
    revision,
    createdAt: input.now || new Date().toISOString(),
    identity: {
      palette: brief.palette,
      aspect: brief.aspect,
      style: brief.style,
      lighting: brief.lighting,
      filmStock: '35mm grain',
      mood: brief.mood
    },
    characters: brief.characters.map((character) => ({
      id: character.id,
      name: character.name,
      canonicalAssetId: null,
      referenceAssetIds: [],
      invariants: character.invariants,
      avoid: character.avoid,
      consent: 'synthetic-person'
    })),
    locations: brief.locations.map((location) => ({
      id: location.id,
      name: location.name,
      canonicalAssetIds: [],
      invariants: location.invariants,
      timeOfDay: location.timeOfDay
    }))
  };

  const warnings = [];
  const shortScenes = scenes.filter((scene) => scene.durationSec < 4.5).length;
  const longScenes = scenes.filter((scene) => scene.durationSec > 14).length;
  if (shortScenes) warnings.push(shortScenes + ' cena(s) abaixo de 4,5 s; revise o corte antes de gerar.');
  if (longScenes) warnings.push(longScenes + ' cena(s) acima de 14 s; o modelo de video pode limitar a duracao.');
  if (!input.lyricsTiming) warnings.push('Sem letra alinhada: nenhuma cena foi marcada para lip-sync.');
  const coverage = round3(scenes.reduce((total, scene) => total + scene.durationSec, 0));
  if (Math.abs(coverage - durationSec) > 0.05) warnings.push('Cobertura das cenas difere da duracao da musica em ' + round3(Math.abs(coverage - durationSec)) + ' s.');

  const storyboard = {
    schemaVersion: 1,
    id: 'sbd_' + String(input.projectId || 'projeto').slice(-10) + '_r' + revision,
    projectId: input.projectId || null,
    revision,
    fps,
    visualBibleRevision: revision,
    visualBibleId: visualBible.id,
    brief,
    totalDurationSec: durationSec,
    coverageSec: coverage,
    sceneCount: scenes.length,
    planning: {
      targetSceneSec: (input.planning && input.planning.targetSceneSec) || 10,
      minSceneSec: (input.planning && input.planning.minSceneSec) || 4.5,
      cutSource: 'secoes+downbeats',
      artificialCap: false,
      scenesPerMinute: round3((scenes.length / durationSec) * 60)
    },
    scenes,
    approvedAt: null,
    approvedBy: null,
    createdAt: input.now || new Date().toISOString(),
    warnings
  };

  return { storyboard, visualBible, warnings };
}

function validateStoryboard(storyboard) {
  const errors = [];
  const warnings = [];
  if (!isPlainObject(storyboard) || !Array.isArray(storyboard.scenes)) {
    return { ok: false, errors: ['storyboard invalido'], warnings: [] };
  }
  const scenes = storyboard.scenes;
  if (!scenes.length) errors.push('storyboard sem cenas');
  let expectedStart = 0;
  for (const scene of scenes) {
    if (Math.abs(scene.startSec - expectedStart) > 0.01) {
      errors.push('lacuna ou sobreposicao antes da cena ' + scene.id);
    }
    if (!(scene.endSec > scene.startSec)) errors.push('duracao invalida na cena ' + scene.id);
    if (!scene.prompt) errors.push('cena sem prompt: ' + scene.id);
    if (!scene.characters || !scene.characters.length) warnings.push('cena sem personagem: ' + scene.id);
    expectedStart = scene.endSec;
  }
  if (Math.abs(expectedStart - storyboard.totalDurationSec) > 0.05) {
    errors.push('ultima cena termina em ' + expectedStart + ' s, musica tem ' + storyboard.totalDurationSec + ' s');
  }
  const lipSyncScenes = scenes.filter((scene) => scene.lipSync).length;
  if (lipSyncScenes === 0) warnings.push('nenhuma cena marcada para lip-sync');
  return { ok: errors.length === 0, errors, warnings };
}

module.exports = {
  planStoryboard,
  validateStoryboard,
  buildCutPoints,
  normalizeBrief,
  SHOT_CYCLE
};
