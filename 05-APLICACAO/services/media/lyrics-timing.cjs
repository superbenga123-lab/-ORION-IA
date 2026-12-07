'use strict';

// Alinhamento de letra e planejamento de lip-sync (D-09/D-21).
//
// O plano e derivado de dados reais disponiveis localmente:
//  - duracao e secoes da analise musical;
//  - janelas de atividade vocal estimadas (heuristica) ou secoes cantadas;
//  - letra fornecida pelo usuario, dividida em palavras, silabas e visemas.
//
// IMPORTANTE: sem um modelo de alinhamento forcado (forced alignment) e sem
// separacao de voz, os instantes por palavra sao ESTIMADOS por distribuicao
// proporcional ao peso silabico dentro das janelas vocais. O relatorio declara
// `alignmentSource: 'estimated'` e confianca baixa. Nao e traducao de audio em
// texto nem medicao de fonemas reais.

const { fail, isPlainObject } = require('./validation.cjs');

const VISEMES = Object.freeze({
  A: { open: 1, label: 'a-aberto' },
  E: { open: 0.72, label: 'e-medio' },
  I: { open: 0.55, label: 'i-fechado' },
  O: { open: 0.9, label: 'o-arredondado' },
  U: { open: 0.6, label: 'u-arredondado' },
  MBP: { open: 0.05, label: 'labios-fechados' },
  FV: { open: 0.15, label: 'labio-dental' },
  L: { open: 0.45, label: 'lingua-alveolar' },
  R: { open: 0.4, label: 'vibrante' },
  S: { open: 0.2, label: 'sibilante' },
  TDN: { open: 0.32, label: 'lingua-dental' },
  KG: { open: 0.38, label: 'velar' },
  WQ: { open: 0.5, label: 'arredondado-rapido' },
  Rest: { open: 0, label: 'repouso' }
});

const SINGABLE_SECTIONS = new Set(['verse', 'pre-chorus', 'chorus', 'bridge']);
const SECTION_EMOTION = {
  intro: 'calm',
  verse: 'intimate',
  'pre-chorus': 'building',
  chorus: 'intense',
  bridge: 'reflective',
  solo: 'instrumental',
  outro: 'calm'
};

const VOWELS = 'aeiouáàâãéêíóôõúüy';
const DIGRAPHS = [
  ['ch', 'S'], ['lh', 'L'], ['nh', 'L'], ['qu', 'KG'], ['gu', 'KG'],
  ['rr', 'R'], ['ss', 'S'], ['sc', 'S'], ['sç', 'S'], ['xc', 'S'],
  ['am', 'A'], ['an', 'A'], ['em', 'E'], ['en', 'E'], ['im', 'I'], ['in', 'I'],
  ['om', 'O'], ['on', 'O'], ['um', 'U'], ['un', 'U']
];

function normalizeLetter(letter) {
  return letter.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function graphemeToViseme(letter) {
  const value = normalizeLetter(letter);
  if (!value) return 'Rest';
  if ('aáàâã'.includes(letter.toLowerCase())) return 'A';
  if ('eéê'.includes(letter.toLowerCase())) return 'E';
  if ('ií'.includes(letter.toLowerCase())) return 'I';
  if ('oóôõ'.includes(letter.toLowerCase())) return 'O';
  if ('uúü'.includes(letter.toLowerCase())) return 'U';
  if ('mbp'.includes(value)) return 'MBP';
  if ('fv'.includes(value)) return 'FV';
  if ('l'.includes(value)) return 'L';
  if ('r'.includes(value)) return 'R';
  if ('szcxç'.includes(value)) return 'S';
  if ('tdn'.includes(value)) return 'TDN';
  if ('kgq'.includes(value)) return 'KG';
  if ('w'.includes(value)) return 'WQ';
  if ('h'.includes(value)) return 'Rest';
  return 'E';
}

function countSyllables(word) {
  const letters = String(word || '').toLowerCase();
  let groups = 0;
  let previousVowel = false;
  for (const letter of letters) {
    const isVowel = VOWELS.includes(letter);
    if (isVowel && !previousVowel) groups += 1;
    previousVowel = isVowel;
  }
  return Math.max(1, groups);
}

function wordVisemes(word) {
  const lower = String(word || '').toLowerCase();
  const visemes = [];
  let index = 0;
  while (index < lower.length) {
    const pair = lower.slice(index, index + 2);
    const digraph = DIGRAPHS.find(([pattern]) => pattern === pair);
    if (digraph) {
      visemes.push(digraph[1]);
      index += 2;
      continue;
    }
    const letter = lower[index];
    if (/[a-záàâãéêíóôõúüç]/.test(letter)) {
      const viseme = graphemeToViseme(letter);
      if (viseme !== 'Rest' || visemes.length === 0) visemes.push(viseme);
    }
    index += 1;
  }
  if (!visemes.length) visemes.push('E');
  return visemes;
}

function tokenizeLyrics(text, options = {}) {
  if (typeof text !== 'string' || !text.trim()) fail('Letra vazia.', 'EMPTY_LYRICS');
  if (text.length > 20000) fail('Letra acima de 20.000 caracteres.', 'LYRICS_TOO_LONG');
  const lines = text.split(/\r?\n/);
  const parsed = [];
  let wordIndex = 0;
  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line) continue;
    let characterName = null;
    const speaker = line.match(/^\[([^\]]{1,60})\]\s*:?\s*/);
    if (speaker) {
      characterName = speaker[1].trim();
      line = line.slice(speaker[0].length).trim();
      if (!line) continue;
    }
    const words = [];
    for (const rawWord of line.split(/\s+/)) {
      const cleaned = rawWord.replace(/^[("'“”‘]+|[)"'“”‘]+$/g, '');
      if (!cleaned) continue;
      const syllables = countSyllables(cleaned);
      const punctuation = /[,;:.!?…]$/.test(rawWord) ? rawWord.slice(-1) : null;
      words.push({
        index: wordIndex,
        text: cleaned.slice(0, 60),
        raw: rawWord.slice(0, 60),
        syllables,
        punctuation,
        lineIndex: parsed.length,
        characterName
      });
      wordIndex += 1;
    }
    if (words.length) parsed.push({ index: parsed.length, characterName, words });
  }
  if (!wordIndex) fail('Letra sem palavras utilizaveis.', 'EMPTY_LYRICS');
  return { lines: parsed, wordCount: wordIndex };
}

function sectionAt(sections, time) {
  if (!Array.isArray(sections) || !sections.length) return null;
  for (const section of sections) {
    if (time >= section.startSec && time < section.endSec) return section;
  }
  return sections[sections.length - 1] || null;
}

function buildSingingWindows(analysis, options = {}) {
  const duration = analysis.durationSec;
  const sections = Array.isArray(analysis.sections) ? analysis.sections : [];
  const vocal = analysis.vocalActivity && Array.isArray(analysis.vocalActivity.segments)
    ? analysis.vocalActivity.segments
    : [];
  const vocalTotal = vocal.reduce((total, segment) => total + Math.max(0, segment.endSec - segment.startSec), 0);
  let windows = [];

  if (vocalTotal >= Math.max(3, duration * 0.15)) {
    windows = vocal.map((segment) => ({ startSec: segment.startSec, endSec: segment.endSec, source: 'spectral-heuristic' }));
  }
  if (!windows.length && sections.length) {
    windows = sections
      .filter((section) => SINGABLE_SECTIONS.has(section.label))
      .map((section) => ({ startSec: section.startSec, endSec: section.endSec, source: 'section-label' }));
  }
  if (!windows.length) {
    windows = [{ startSec: 0, endSec: duration, source: 'whole-track' }];
  }

  // Remove vazios e junta janelas com pausa curta.
  const cleaned = windows
    .filter((window) => window.endSec - window.startSec >= 0.4)
    .sort((left, right) => left.startSec - right.startSec);
  const merged = [];
  for (const window of cleaned) {
    const previous = merged[merged.length - 1];
    if (previous && window.startSec - previous.endSec <= 0.9) {
      previous.endSec = window.endSec;
      previous.source = previous.source === window.source ? previous.source : 'merged';
    } else {
      merged.push({ ...window });
    }
  }
  if (!merged.length) merged.push({ startSec: 0, endSec: duration, source: 'fallback' });
  return merged.map((window) => ({
    startSec: Math.round(Math.max(0, window.startSec) * 1000) / 1000,
    endSec: Math.round(Math.min(duration, window.endSec) * 1000) / 1000,
    source: window.source
  })).filter((window) => window.endSec > window.startSec);
}

function resolveCharacters(characters) {
  if (!Array.isArray(characters) || !characters.length) {
    return [{ id: 'chr_01', name: 'Protagonista', voice: 'lead' }];
  }
  return characters.slice(0, 12).map((character, index) => ({
    id: typeof character.id === 'string' && character.id ? character.id.slice(0, 60) : 'chr_' + String(index + 1).padStart(2, '0'),
    name: typeof character.name === 'string' && character.name ? character.name.slice(0, 80) : 'Personagem ' + (index + 1),
    voice: typeof character.voice === 'string' ? character.voice.slice(0, 40) : (index === 0 ? 'lead' : 'support')
  }));
}

function planLyricsTiming(input) {
  const analysis = input.analysis;
  if (!isPlainObject(analysis) || !Number.isFinite(analysis.durationSec) || analysis.durationSec <= 0) {
    fail('Plano de letra exige analise musical com duracao.', 'INVALID_ANALYSIS');
  }
  const fps = Number.isSafeInteger(input.fps) && input.fps >= 1 && input.fps <= 120 ? input.fps : 30;
  const parsed = tokenizeLyrics(input.lyrics, {});
  const characters = resolveCharacters(input.characters);
  const windows = buildSingingWindows(analysis, {});
  const duration = analysis.durationSec;
  const totalFrames = Math.max(1, Math.round(duration * fps));

  const totalWindowSec = windows.reduce((total, window) => total + (window.endSec - window.startSec), 0);
  const words = [];
  let globalIndex = 0;
  for (const line of parsed.lines) {
    for (const word of line.words) {
      const pauseWeight = word.punctuation ? 2.2 : (word === line.words[line.words.length - 1] ? 1.1 : 0);
      words.push({
        ...word,
        globalIndex,
        weight: Math.max(1, word.syllables) + pauseWeight,
        characterId: null,
        startSec: null,
        endSec: null
      });
      globalIndex += 1;
    }
  }
  const totalWeight = words.reduce((total, word) => total + word.weight, 0);
  const secondsPerWeight = totalWindowSec / totalWeight;

  let windowIndex = 0;
  let cursor = windows[0].startSec;
  for (const word of words) {
    let desired = Math.min(2.6, Math.max(0.14, word.weight * secondsPerWeight));
    while (windowIndex < windows.length && cursor >= windows[windowIndex].endSec - 0.01) {
      windowIndex += 1;
      if (windowIndex < windows.length) cursor = windows[windowIndex].startSec;
    }
    if (windowIndex >= windows.length) {
      // A letra nao cabe nas janelas: comprime no fim da ultima janela.
      const last = windows[windows.length - 1];
      word.startSec = Math.max(last.startSec, last.endSec - 0.08);
      word.endSec = last.endSec;
      continue;
    }
    const remaining = windows[windowIndex].endSec - cursor;
    if (remaining <= 0.05) {
      windowIndex += 1;
      if (windowIndex >= windows.length) {
        const last = windows[windows.length - 1];
        word.startSec = Math.max(last.startSec, last.endSec - 0.08);
        word.endSec = last.endSec;
        continue;
      }
      cursor = windows[windowIndex].startSec;
    }
    if (desired > remaining) {
      if (windowIndex + 1 < windows.length) {
        windowIndex += 1;
        cursor = windows[windowIndex].startSec;
        desired = Math.min(desired, windows[windowIndex].endSec - cursor);
      } else {
        desired = remaining;
      }
    }
    desired = Math.max(0.08, Math.min(desired, windows[windowIndex].endSec - cursor));
    word.startSec = Math.round(cursor * 1000) / 1000;
    word.endSec = Math.round((cursor + desired) * 1000) / 1000;
    cursor += desired;
    const speakerName = word.characterName;
    if (speakerName) {
      const match = characters.find((character) => character.name.toLowerCase() === speakerName.toLowerCase());
      word.characterId = match ? match.id : characters[0].id;
    } else {
      word.characterId = characters[0].id;
    }
  }

  const wordsWithVisemes = words.map((word) => {
    const startFrame = Math.max(0, Math.min(totalFrames - 1, Math.floor(word.startSec * fps)));
    const endFrame = Math.max(startFrame + 1, Math.min(totalFrames, Math.ceil(word.endSec * fps)));
    const palette = wordVisemes(word.text);
    const span = endFrame - startFrame;
    const weightTotal = palette.reduce((total, viseme) => total + (VISEMES[viseme].open > 0.4 ? 1.2 : 0.8), 0);
    let frame = startFrame;
    const visemes = palette.map((viseme, index) => {
      const weight = VISEMES[viseme].open > 0.4 ? 1.2 : 0.8;
      const portion = Math.max(1, Math.round((span * weight) / weightTotal));
      const start = Math.min(endFrame - 1, frame);
      const end = index === palette.length - 1 ? endFrame : Math.min(endFrame, start + portion);
      frame = end;
      return {
        viseme,
        startFrame: start,
        endFrame: Math.max(start + 1, end),
        open: VISEMES[viseme].open
      };
    });
    return {
      index: word.index,
      text: word.text,
      syllables: word.syllables,
      startSec: word.startSec,
      endSec: word.endSec,
      startFrame,
      endFrame,
      characterId: word.characterId,
      sectionLabel: (sectionAt(analysis.sections, word.startSec) || {}).label || 'verse',
      visemes
    };
  });

  const tracks = new Map();
  for (const character of characters) {
    tracks.set(character.id, { characterId: character.id, name: character.name, cues: [] });
  }
  for (const word of wordsWithVisemes) {
    const track = tracks.get(word.characterId) || tracks.get(characters[0].id);
    for (const viseme of word.visemes) track.cues.push(viseme);
  }

  const mouthTracks = [];
  for (const track of tracks.values()) {
    track.cues.sort((left, right) => left.startFrame - right.startFrame || left.endFrame - right.endFrame);
    const merged = [];
    for (const cue of track.cues) {
      const last = merged[merged.length - 1];
      if (last && last.viseme === cue.viseme && cue.startFrame <= last.endFrame + 1) {
        last.endFrame = Math.max(last.endFrame, cue.endFrame);
      } else {
        merged.push({ ...cue });
      }
    }
    const continuous = [];
    let frame = 0;
    for (const cue of merged) {
      if (cue.startFrame > frame) {
        continuous.push({ startFrame: frame, endFrame: cue.startFrame, viseme: 'Rest', open: 0 });
      }
      const start = Math.max(frame, cue.startFrame);
      if (cue.endFrame > start) {
        continuous.push({ startFrame: start, endFrame: cue.endFrame, viseme: cue.viseme, open: cue.open });
        frame = cue.endFrame;
      }
    }
    if (frame < totalFrames) continuous.push({ startFrame: frame, endFrame: totalFrames, viseme: 'Rest', open: 0 });

    // Expressao por secao, repetida no cue para o animador nao precisar cruzar dados.
    for (const cue of continuous) {
      const time = cue.startFrame / fps;
      const section = sectionAt(analysis.sections, time);
      cue.emotion = section ? (SECTION_EMOTION[section.label] || 'intimate') : 'intimate';
      cue.sectionLabel = section ? section.label : null;
    }
    mouthTracks.push({
      characterId: track.characterId,
      name: track.name,
      cueCount: continuous.length,
      sungFrames: continuous.filter((cue) => cue.viseme !== 'Rest').reduce((total, cue) => total + (cue.endFrame - cue.startFrame), 0),
      cues: continuous
    });
  }

  const seed = Math.max(1, Math.floor(duration * 1000) % 2147483647);
  let random = seed;
  const next = () => {
    random = (random * 48271) % 2147483647;
    return random / 2147483647;
  };
  const blinks = [];
  for (let time = 1.2; time < duration; time += 2.8 + next() * 2.6) {
    blinks.push({ frame: Math.floor(time * fps), durationFrames: Math.max(2, Math.round(0.14 * fps)) });
  }

  const gestures = parsed.lines.map((line) => {
    const start = wordsWithVisemes.find((word) => word.index === line.words[0].index);
    const lastWord = line.words[line.words.length - 1];
    const endWord = wordsWithVisemes.find((word) => word.index === lastWord.index);
    const startSec = start ? start.startSec : 0;
    const endSec = endWord ? endWord.endSec : startSec;
    const section = sectionAt(analysis.sections, startSec);
    const energy = section ? section.energy : 0.5;
    return {
      startSec,
      endSec,
      startFrame: Math.round(startSec * fps),
      endFrame: Math.round(endSec * fps),
      type: energy > 0.66 ? 'energetic' : energy > 0.33 ? 'expressive' : 'subtle',
      characterId: characters[0].id
    };
  });

  const expressions = (analysis.sections || []).map((section) => ({
    startSec: section.startSec,
    endSec: section.endSec,
    startFrame: Math.round(section.startSec * fps),
    endFrame: Math.round(section.endSec * fps),
    label: section.label,
    emotion: SECTION_EMOTION[section.label] || 'intimate'
  }));

  const voiceSegments = mouthTracks.flatMap((track) => {
    const segments = [];
    let current = null;
    for (const cue of track.cues) {
      if (cue.viseme !== 'Rest') {
        if (!current) current = { characterId: track.characterId, startSec: cue.startFrame / fps, endSec: cue.endFrame / fps };
        else current.endSec = cue.endFrame / fps;
      } else if (current) {
        segments.push(current);
        current = null;
      }
    }
    if (current) segments.push(current);
    return segments;
  }).sort((left, right) => left.startSec - right.startSec);

  return {
    schemaVersion: 1,
    fps,
    durationSec: duration,
    totalFrames,
    alignmentSource: 'estimated',
    alignmentBasis: 'distribuicao silabica em janelas vocais ' + windows.map((window) => window.source).filter((value, index, all) => all.indexOf(value) === index).join('+'),
    confidence: 'low',
    singableWindows: windows,
    characters: characters.map((character) => ({ ...character, mouthTrack: character.id })),
    words: wordsWithVisemes,
    mouthTracks,
    voiceSegments,
    expressions,
    blinks,
    gestures,
    warnings: [
      'Alinhamento por palavra e estimado, nao medido; uma referencia vocal separada e um alinhador forcado melhoram a precisao.',
      'A letra e distribuida apenas nas janelas vocais estimadas; pausas instrumentais ficam com boca em repouso.'
    ]
  };
}

module.exports = {
  VISEMES,
  tokenizeLyrics,
  planLyricsTiming,
  buildSingingWindows,
  countSyllables,
  wordVisemes,
  graphemeToViseme,
  SECTION_EMOTION
};
