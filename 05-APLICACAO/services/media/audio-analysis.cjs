'use strict';

// Analise musical local (Fase 2).
//
// O que este modulo faz de verdade:
//  - decodifica WAV PCM/float sem dependencia externa;
//  - para outros formatos usa FFmpeg (quando instalado) para PCM mono 11.025 kHz;
//  - mede envelope de energia, onsets, BPM provavel, grade de batidas;
//  - segmenta a faixa em secoes por novidade de energia e as rotula por posicao
//    e intensidade (heuristica declarada, com confianca);
//  - estima atividade vocal por razao de energia na banda 300-3400 Hz e
//    planicidade espectral (heuristica fraca, NAO e separacao de fontes).
//
// O que este modulo NAO faz: separar vocal/instrumental, transcrever letra,
// identificar instrumentos ou acordes. Essas capacidades exigem modelos
// dedicados e ficam marcadas como indisponiveis no relatorio.

const fs = require('node:fs');
const fsp = require('node:fs/promises');

const { fail, safeErrorMessage } = require('./validation.cjs');
const { runProcessBuffer } = require('./ffmpeg-tools.cjs');

const DEFAULT_SAMPLE_RATE = 11025;
const MAX_ANALYSIS_SECONDS = 3600;
const MAX_BEATS = 20000;
const MAX_ENERGY_POINTS = 7200;

function decodeWav(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44) fail('WAV invalido ou truncado.', 'INVALID_WAV');
  if (buffer.toString('latin1', 0, 4) !== 'RIFF' || buffer.toString('latin1', 8, 12) !== 'WAVE') {
    fail('Cabecalho RIFF/WAVE ausente.', 'INVALID_WAV');
  }
  let offset = 12;
  let format = null;
  let data = null;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('latin1', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    const available = Math.min(size, buffer.length - body);
    if (id === 'fmt ' && available >= 16) {
      let audioFormat = buffer.readUInt16LE(body);
      let bitsPerSample = buffer.readUInt16LE(body + 14);
      if (audioFormat === 0xfffe && available >= 40) {
        const subFormat = buffer.readUInt16LE(body + 24);
        audioFormat = subFormat === 3 ? 3 : 1;
      }
      format = {
        audioFormat,
        channels: buffer.readUInt16LE(body + 2),
        sampleRate: buffer.readUInt32LE(body + 4),
        byteRate: buffer.readUInt32LE(body + 8),
        blockAlign: buffer.readUInt16LE(body + 12),
        bitsPerSample
      };
    } else if (id === 'data') {
      data = buffer.subarray(body, body + available);
      break;
    }
    offset = body + size + (size % 2);
  }
  if (!format || !data) fail('WAV sem bloco fmt/data.', 'INVALID_WAV');
  if (!format.channels || !format.sampleRate) fail('WAV com formato invalido.', 'INVALID_WAV');
  if (format.audioFormat !== 1 && format.audioFormat !== 3) {
    fail('WAV comprimido nao e suportado; use PCM ou float.', 'UNSUPPORTED_WAV_FORMAT');
  }

  const channels = format.channels;
  const bits = format.bitsPerSample;
  const bytesPerSample = Math.max(1, Math.floor(bits / 8));
  const frameBytes = bytesPerSample * channels;
  const frameCount = Math.floor(data.length / frameBytes);
  const samples = new Float32Array(frameCount);

  for (let frame = 0; frame < frameCount; frame += 1) {
    let sum = 0;
    const base = frame * frameBytes;
    for (let channel = 0; channel < channels; channel += 1) {
      const at = base + channel * bytesPerSample;
      let value = 0;
      if (format.audioFormat === 3) {
        if (bits === 32) value = data.readFloatLE(at);
        else if (bits === 64) value = data.readDoubleLE(at);
        else value = 0;
      } else if (bits === 8) {
        value = (data.readUInt8(at) - 128) / 128;
      } else if (bits === 16) {
        value = data.readInt16LE(at) / 32768;
      } else if (bits === 24) {
        const raw = data.readUInt8(at) | (data.readUInt8(at + 1) << 8) | (data.readUInt8(at + 2) << 16);
        value = ((raw & 0x800000) ? raw - 0x1000000 : raw) / 8388608;
      } else if (bits === 32) {
        value = data.readInt32LE(at) / 2147483648;
      }
      sum += Number.isFinite(value) ? value : 0;
    }
    samples[frame] = sum / channels;
  }

  return {
    sampleRate: format.sampleRate,
    channels,
    bitsPerSample: bits,
    durationSec: samples.length / format.sampleRate,
    samples
  };
}

function fftInPlace(re, im) {
  const n = re.length;
  let j = 0;
  for (let i = 1; i < n; i += 1) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wReal = Math.cos(angle);
    const wImag = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let curReal = 1;
      let curImag = 0;
      for (let k = 0; k < len / 2; k += 1) {
        const uReal = re[i + k];
        const uImag = im[i + k];
        const vReal = re[i + k + len / 2] * curReal - im[i + k + len / 2] * curImag;
        const vImag = re[i + k + len / 2] * curImag + im[i + k + len / 2] * curReal;
        re[i + k] = uReal + vReal;
        im[i + k] = uImag + vImag;
        re[i + k + len / 2] = uReal - vReal;
        im[i + k + len / 2] = uImag - vImag;
        const nextReal = curReal * wReal - curImag * wImag;
        curImag = curReal * wImag + curImag * wReal;
        curReal = nextReal;
      }
    }
  }
}

function hannWindow(size) {
  const window = new Float32Array(size);
  for (let i = 0; i < size; i += 1) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
  return window;
}

function mean(values) {
  if (!values.length) return 0;
  let total = 0;
  for (const value of values) total += value;
  return total / values.length;
}

function stdDev(values) {
  if (values.length < 2) return 0;
  const average = mean(values);
  let total = 0;
  for (const value of values) total += (value - average) ** 2;
  return Math.sqrt(total / values.length);
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function foldBpm(bpm) {
  let value = bpm;
  while (value < 60 && value > 0) value *= 2;
  while (value > 200) value /= 2;
  return Math.round(value * 10) / 10;
}

function pickPeaks(envelope, hopSec, options = {}) {
  if (envelope.length < 4) return [];
  const average = mean(envelope);
  const deviation = stdDev(envelope);
  const threshold = options.threshold !== undefined ? options.threshold : average + deviation;
  const minSpacing = options.minSpacingSec || 0.12;
  const peaks = [];
  for (let i = 2; i < envelope.length - 2; i += 1) {
    const value = envelope[i];
    if (value < threshold) continue;
    if (value < envelope[i - 1] || value < envelope[i + 1]) continue;
    const time = i * hopSec;
    if (peaks.length && time - peaks[peaks.length - 1].t < minSpacing) {
      if (value > peaks[peaks.length - 1].strength) peaks[peaks.length - 1] = { t: time, strength: value };
      continue;
    }
    peaks.push({ t: time, strength: value });
  }
  return peaks;
}

function estimateTempo(onsets, hopSec, durationSec) {
  if (onsets.length < 3) {
    return { bpm: null, confidence: 0, candidates: [], reason: 'onsets insuficientes' };
  }
  const minLag = Math.max(2, Math.floor((60 / 220) / hopSec));
  const maxLag = Math.min(onsets.length - 2, Math.ceil((60 / 50) / hopSec));
  const average = mean(onsets);
  const centered = Array.from(onsets, (value) => value - average);
  let bestLag = null;
  let bestScore = 0;
  let scoreSum = 0;
  let scoreCount = 0;
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let score = 0;
    for (let i = 0; i + lag < centered.length; i += 1) score += centered[i] * centered[i + lag];
    score /= centered.length - lag;
    scoreSum += score;
    scoreCount += 1;
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }
  const scoreAverage = scoreCount ? scoreSum / scoreCount : 0;
  const autocorrConfidence = bestScore > 0 ? clamp((bestScore / (scoreAverage || bestScore)) / 6, 0, 0.85) : 0;
  let bpm = bestLag ? foldBpm(60 / (bestLag * hopSec)) : null;
  let confidence = autocorrConfidence;

  const peaks = pickPeaks(onsets, hopSec);
  if (peaks.length >= 4) {
    const intervals = [];
    for (let i = 1; i < peaks.length; i += 1) {
      const delta = peaks[i].t - peaks[i - 1].t;
      if (delta >= 0.22 && delta <= 1.4) intervals.push(delta);
    }
    if (intervals.length >= 3) {
      const center = median(intervals);
      const relativeSpread = stdDev(intervals) / (center || 1);
      if (relativeSpread < 0.35) {
        bpm = foldBpm(60 / center);
        confidence = clamp(0.55 + (1 - relativeSpread) * 0.4, 0, 0.97);
      }
    }
  }
  if (!bpm || !Number.isFinite(bpm)) {
    return { bpm: null, confidence: 0, candidates: [], reason: 'tempo ambiguo' };
  }
  const candidates = [...new Set([bpm, foldBpm(bpm / 2), foldBpm(bpm * 2)].filter((item) => item >= 45 && item <= 210))]
    .slice(0, 3);
  return { bpm, confidence: Math.round(confidence * 1000) / 1000, candidates, reason: null, bestLag };
}

function buildBeatGrid(onsets, hopSec, bpm, durationSec) {
  if (!bpm) return { offsetSec: 0, intervalSec: null, beats: [] };
  const intervalSec = 60 / bpm;
  const hopLag = Math.max(1, Math.round(intervalSec / hopSec));
  let bestOffset = 0;
  let bestScore = -1;
  for (let offset = 0; offset < hopLag; offset += 1) {
    let score = 0;
    for (let index = offset; index < onsets.length; index += hopLag) score += onsets[index];
    if (score > bestScore) {
      bestScore = score;
      bestOffset = offset;
    }
  }
  let offsetSec = bestOffset * hopSec;
  if (offsetSec > intervalSec) offsetSec %= intervalSec;
  const beats = [];
  for (let time = offsetSec; time < durationSec && beats.length < MAX_BEATS; time += intervalSec) {
    beats.push(Math.round(time * 1000) / 1000);
  }
  return { offsetSec: Math.round(offsetSec * 1000) / 1000, intervalSec: Math.round(intervalSec * 1000) / 1000, beats };
}

function computeEnergyProfile(samples, sampleRate, durationSec) {
  const targetPoints = 7200;
  const stepSec = Math.max(0.25, Math.ceil((durationSec / targetPoints) * 4) / 4);
  const windowSamples = Math.max(1, Math.floor(stepSec * sampleRate));
  const points = [];
  let reference = 0;
  for (let start = 0; start < samples.length; start += windowSamples) {
    let total = 0;
    const end = Math.min(samples.length, start + windowSamples);
    for (let i = start; i < end; i += 1) total += samples[i] * samples[i];
    const rms = Math.sqrt(total / Math.max(1, end - start));
    reference = Math.max(reference, rms);
    points.push({ t: Math.round((start / sampleRate) * 100) / 100, rms });
  }
  const floor = Math.max(1e-6, reference);
  return points.map((point) => {
    const db = 20 * Math.log10(Math.max(point.rms, 1e-9) / floor);
    return { t: point.t, v: Math.round(clamp((db + 48) / 48, 0, 1) * 1000) / 1000 };
  });
}

function zeroCrossingRate(samples, start, end) {
  let crossings = 0;
  let previous = samples[start] || 0;
  for (let i = start + 1; i < end; i += 1) {
    const current = samples[i];
    if ((previous >= 0 && current < 0) || (previous < 0 && current >= 0)) crossings += 1;
    previous = current;
  }
  return crossings / Math.max(1, end - start);
}

function detectVocalFrames(samples, sampleRate) {
  const frameSize = 1024;
  const hop = 1024;
  if (samples.length < frameSize * 2) return [];
  const window = hannWindow(frameSize);
  const frames = [];
  let peakRms = 0;
  for (let start = 0; start + frameSize <= samples.length; start += hop) {
    let total = 0;
    for (let i = 0; i < frameSize; i += 1) {
      const value = samples[start + i];
      total += value * value;
    }
    const rms = Math.sqrt(total / frameSize);
    peakRms = Math.max(peakRms, rms);
    frames.push({ t: start / sampleRate, rms });
  }
  const re = new Float64Array(frameSize);
  const im = new Float64Array(frameSize);
  const frameHz = sampleRate / frameSize;
  const lowBin = Math.max(1, Math.floor(300 / frameHz));
  const highBin = Math.min(frameSize / 2 - 1, Math.ceil(3400 / frameHz));
  const result = [];
  for (let index = 0; index < frames.length; index += 1) {
    const start = index * hop;
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < frameSize; i += 1) re[i] = samples[start + i] * window[i];
    fftInPlace(re, im);
    let totalPower = 0;
    let bandPower = 0;
    let logSum = 0;
    let count = 0;
    for (let bin = 1; bin < frameSize / 2; bin += 1) {
      const power = re[bin] * re[bin] + im[bin] * im[bin] + 1e-12;
      totalPower += power;
      logSum += Math.log(power);
      count += 1;
      if (bin >= lowBin && bin <= highBin) bandPower += power;
    }
    const flatness = Math.exp(logSum / Math.max(1, count)) / (totalPower / Math.max(1, count) + 1e-12);
    const bandRatio = totalPower > 0 ? bandPower / totalPower : 0;
    const zcr = zeroCrossingRate(samples, start, start + frameSize);
    const loud = peakRms > 0 && frames[index].rms / peakRms > 0.02;
    const likely = loud && bandRatio > 0.5 && flatness < 0.45 && zcr < 0.3;
    result.push({ t: frames[index].t, durationSec: hop / sampleRate, likely, bandRatio, flatness, zcr });
  }
  return result;
}

function mergeVocalFrames(frames, durationSec) {
  if (!frames.length) return [];
  const segments = [];
  let current = null;
  for (const frame of frames) {
    if (frame.likely) {
      if (!current) current = { startSec: frame.t, endSec: frame.t + frame.durationSec, ratioSum: frame.bandRatio, count: 1 };
      else {
        current.endSec = frame.t + frame.durationSec;
        current.ratioSum += frame.bandRatio;
        current.count += 1;
      }
    } else if (current) {
      segments.push(current);
      current = null;
    }
  }
  if (current) segments.push(current);

  const closed = [];
  for (const segment of segments) {
    const previous = closed[closed.length - 1];
    if (previous && segment.startSec - previous.endSec <= 0.35) {
      previous.endSec = segment.endSec;
      previous.ratioSum += segment.ratioSum;
      previous.count += segment.count;
    } else {
      closed.push({ ...segment });
    }
  }
  return closed
    .filter((segment) => segment.endSec - segment.startSec >= 0.7)
    .map((segment) => ({
      startSec: Math.round(segment.startSec * 100) / 100,
      endSec: Math.round(Math.min(durationSec, segment.endSec) * 100) / 100,
      confidence: Math.round(clamp(segment.ratioSum / Math.max(1, segment.count), 0, 1) * 100) / 100
    }));
}

function labelSections(sections) {
  if (!sections.length) return sections;
  const energies = sections.map((section) => section.energy);
  const maxEnergy = Math.max(...energies);
  const minEnergy = Math.min(...energies);
  const span = Math.max(1e-6, maxEnergy - minEnergy);
  const normalized = energies.map((value) => (value - minEnergy) / span);
  let chorusIndex = -1;
  for (let index = 1; index < sections.length - 1; index += 1) {
    if (chorusIndex === -1 || normalized[index] > normalized[chorusIndex]) chorusIndex = index;
  }
  if (chorusIndex === -1) chorusIndex = sections.length > 1 ? 1 : 0;

  return sections.map((section, index) => {
    let label = 'verse';
    if (index === 0) label = 'intro';
    else if (index === sections.length - 1) label = 'outro';
    else if (index === chorusIndex) label = 'chorus';
    else if (index === chorusIndex - 1 && normalized[index] >= normalized[chorusIndex] - 0.25) label = 'pre-chorus';
    else if (normalized[index] <= 0.2) label = 'verse';
    else if (index % 2 === 1) label = 'bridge';
    else label = 'verse';
    return {
      ...section,
      label,
      energy: Math.round(section.energy * 1000) / 1000,
      confidence: Math.round(clamp(0.4 + normalized[index] * 0.4, 0, 0.85) * 100) / 100
    };
  });
}

function segmentSections(energyProfile, beatGrid, durationSec) {
  if (!energyProfile.length || !durationSec) return [];
  const barSec = beatGrid.intervalSec ? beatGrid.intervalSec * 4 : 2;
  const barCount = Math.max(1, Math.floor(durationSec / barSec));
  const bars = [];
  for (let index = 0; index < barCount; index += 1) {
    const start = index * barSec;
    const end = Math.min(durationSec, start + barSec);
    let total = 0;
    let count = 0;
    for (const point of energyProfile) {
      if (point.t >= start && point.t < end) { total += point.v; count += 1; }
    }
    bars.push({ startSec: start, endSec: end, energy: count ? total / count : 0 });
  }
  if (!bars.length) return [];

  const boundaries = [0];
  const minSectionSec = Math.max(6, barSec * 2);
  for (let index = 1; index < bars.length - 1; index += 1) {
    const novelty = Math.abs(bars[index].energy - bars[index - 1].energy);
    const previousNovelty = index > 1 ? Math.abs(bars[index - 1].energy - bars[index - 2].energy) : 0;
    const nextNovelty = index + 1 < bars.length ? Math.abs(bars[index + 1].energy - bars[index].energy) : 0;
    const isLocalMax = novelty >= previousNovelty && novelty >= nextNovelty;
    const time = bars[index].startSec;
    if (novelty >= 0.14 && isLocalMax && time - boundaries[boundaries.length - 1] >= minSectionSec && durationSec - time >= minSectionSec) {
      boundaries.push(time);
    }
  }
  boundaries.push(durationSec);
  if (boundaries.length === 2 && durationSec >= 16) {
    // Faixa sem mudanca de energia: divide em blocos musicais para nao gerar
    // uma unica "secao" gigante que impede o planejamento de cenas.
    const parts = Math.min(8, Math.max(2, Math.round(durationSec / 30)));
    boundaries.splice(1, boundaries.length - 2);
    for (let part = 1; part < parts; part += 1) boundaries.splice(boundaries.length - 1, 0, (durationSec * part) / parts);
  }

  const sections = [];
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const startSec = boundaries[index];
    const endSec = boundaries[index + 1];
    let total = 0;
    let count = 0;
    for (const point of energyProfile) {
      if (point.t >= startSec && point.t < endSec) { total += point.v; count += 1; }
    }
    sections.push({
      index,
      label: 'verse',
      startSec: Math.round(startSec * 1000) / 1000,
      endSec: Math.round(endSec * 1000) / 1000,
      durationSec: Math.round((endSec - startSec) * 1000) / 1000,
      energy: count ? total / count : 0,
      confidence: 0.4
    });
  }
  return labelSections(sections);
}

function analyzeWaveform(samples, sampleRate, options = {}) {
  if (!(samples instanceof Float32Array) || !samples.length) fail('Amostras de audio vazias.', 'EMPTY_AUDIO');
  if (!Number.isFinite(sampleRate) || sampleRate < 4000) fail('Taxa de amostragem invalida.', 'INVALID_SAMPLE_RATE');
  const durationSec = samples.length / sampleRate;
  if (durationSec > (options.maxDurationSec || MAX_ANALYSIS_SECONDS)) {
    fail('Faixa acima do limite de analise de ' + (options.maxDurationSec || MAX_ANALYSIS_SECONDS) + ' s.', 'AUDIO_TOO_LONG');
  }

  const hop = 512;
  const hopSec = hop / sampleRate;
  const frameCount = Math.max(1, Math.floor(samples.length / hop));
  const rms = new Float64Array(frameCount);
  for (let frame = 0; frame < frameCount; frame += 1) {
    let total = 0;
    const start = frame * hop;
    const end = Math.min(samples.length, start + hop);
    for (let i = start; i < end; i += 1) total += samples[i] * samples[i];
    rms[frame] = Math.sqrt(total / Math.max(1, end - start));
  }
  const onsets = new Float64Array(frameCount);
  for (let frame = 1; frame < frameCount; frame += 1) {
    const delta = rms[frame] - rms[frame - 1];
    onsets[frame] = delta > 0 ? Math.sqrt(delta) : 0;
  }
  const smoothed = new Float64Array(frameCount);
  for (let frame = 1; frame < frameCount - 1; frame += 1) {
    smoothed[frame] = onsets[frame - 1] * 0.25 + onsets[frame] * 0.5 + onsets[frame + 1] * 0.25;
  }

  const tempo = estimateTempo(Array.from(smoothed), hopSec, durationSec);
  const beatGrid = buildBeatGrid(smoothed, hopSec, tempo.bpm, durationSec);
  const energyProfile = computeEnergyProfile(samples, sampleRate, durationSec);
  const sections = segmentSections(energyProfile, beatGrid, durationSec);
  const vocalFrames = detectVocalFrames(samples, sampleRate);
  const vocalSegments = mergeVocalFrames(vocalFrames, durationSec);
  const peakList = pickPeaks(Array.from(smoothed), hopSec).sort((a, b) => b.strength - a.strength);

  const warnings = [];
  if (!tempo.bpm) warnings.push('BPM nao pode ser estimado com confianca nesta faixa.');
  else if (tempo.confidence < 0.5) warnings.push('BPM estimado com confianca baixa; a grade de batidas e aproximada.');
  if (!vocalSegments.length) warnings.push('Nenhuma atividade vocal foi detectada pela heuristica espectral.');
  warnings.push('Separacao vocal/instrumental e transcricao de letra exigem modelo dedicado e nao foram executadas.');

  return {
    schemaVersion: 1,
    durationSec: Math.round(durationSec * 1000) / 1000,
    sampleRate,
    channels: options.channels || 1,
    analyzedSamples: samples.length,
    bpm: {
      value: tempo.bpm,
      confidence: tempo.confidence,
      candidates: tempo.candidates,
      source: 'onset-autocorrelation+peak-interval',
      reason: tempo.reason || null
    },
    beatGrid: {
      offsetSec: beatGrid.offsetSec,
      intervalSec: beatGrid.intervalSec,
      count: beatGrid.beats.length,
      beats: beatGrid.beats
    },
    energyProfile,
    energyStats: {
      mean: Math.round(mean(Array.from(energyProfile, (point) => point.v)) * 1000) / 1000,
      max: Math.round(Math.max(...energyProfile.map((point) => point.v)) * 1000) / 1000
    },
    sections,
    onsets: {
      count: peakList.length,
      strongest: peakList.slice(0, 200).map((peak) => ({
        t: Math.round(peak.t * 1000) / 1000,
        strength: Math.round(peak.strength * 1000) / 1000
      }))
    },
    vocalActivity: {
      available: vocalFrames.length > 0,
      source: 'spectral-heuristic',
      confidence: 'low',
      basis: 'razao de energia 300-3400 Hz + planicidade espectral',
      segments: vocalSegments
    },
    capabilities: {
      vocalSeparation: false,
      transcription: false,
      instrumentDetection: false,
      chordDetection: false
    },
    warnings
  };
}

async function analyzeFile(filePath, options = {}) {
  if (typeof filePath !== 'string' || !filePath) fail('Caminho de audio ausente.', 'INVALID_PATH');
  const extension = (filePath.split('.').pop() || '').toLowerCase();
  if (extension === 'wav') {
    const buffer = await fsp.readFile(filePath);
    const decoded = decodeWav(buffer);
    return { ...analyzeWaveform(decoded.samples, decoded.sampleRate, { channels: decoded.channels, ...options }), decoder: 'wav-native' };
  }
  const tools = options.tools;
  if (!tools || !tools.ffmpeg || !tools.ffmpeg.available) {
    fail('Decodificacao de ' + extension + ' exige FFmpeg instalado (detector: ausente).', 'DECODER_UNAVAILABLE');
  }
  const result = await runProcessBuffer(tools.ffmpeg.path, [
    '-v', 'error',
    '-i', filePath,
    '-vn',
    '-ac', '1',
    '-ar', String(options.sampleRate || DEFAULT_SAMPLE_RATE),
    '-f', 'f32le',
    '-'
  ], {
    maxOutputBytes: 256 * 1024 * 1024,
    timeoutMs: options.timeoutMs || 5 * 60 * 1000,
    signal: options.signal
  });
  if (result.code !== 0 || !result.buffer.length) {
    fail('FFmpeg nao conseguiu decodificar o audio: ' + safeErrorMessage(result.stderr || 'sem saida'), 'AUDIO_DECODE_FAILED');
  }
  const usable = result.buffer.length - (result.buffer.length % 4);
  const samples = new Float32Array(usable / 4);
  for (let index = 0; index < samples.length; index += 1) samples[index] = result.buffer.readFloatLE(index * 4);
  const sampleRate = options.sampleRate || DEFAULT_SAMPLE_RATE;
  return { ...analyzeWaveform(samples, sampleRate, options), decoder: 'ffmpeg-pcm-f32le' };
}

module.exports = {
  decodeWav,
  analyzeWaveform,
  analyzeFile,
  estimateTempo,
  pickPeaks,
  foldBpm,
  DEFAULT_SAMPLE_RATE,
  MAX_ANALYSIS_SECONDS
};
