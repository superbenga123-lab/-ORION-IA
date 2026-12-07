'use strict';

// Ferramentas externas do pipeline de midia (FFmpeg/FFprobe).
//
// Regras de seguranca (DOC secao 18.3):
//  - nenhum comando passa por shell; argumentos sao sempre um array;
//  - binario resolvido por caminho explicito, variavel de ambiente ou PATH;
//  - execucao com timeout, limite de saida e cancelamento por AbortSignal;
//  - nenhum dado do usuario vira texto de filtro: os filtros sao montados no
//    codigo do RenderService e apenas numeros entram por placeholder.
//
// O modulo nao instala nada. Se o binario nao existir, devolve
// `available: false` com motivo declarado — nunca simula sucesso.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');

const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;

function isExecutable(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function pathCandidates(name, env) {
  const key = name.toUpperCase();
  const candidates = [];
  if (env['ORION_' + key + '_PATH']) candidates.push(env['ORION_' + key + '_PATH']);
  const pathValue = env.PATH || env.Path || '';
  for (const dir of pathValue.split(path.delimiter)) {
    if (!dir) continue;
    candidates.push(path.join(dir, process.platform === 'win32' ? name + '.exe' : name));
  }
  return candidates;
}

function resolveBinary(name, options = {}) {
  const env = options.env || process.env;
  const explicit = name === 'ffmpeg' ? options.ffmpegPath : options.ffprobePath;
  const candidates = [];
  if (explicit) candidates.push(explicit);
  for (const extra of options.searchPaths || []) {
    candidates.push(path.join(extra, process.platform === 'win32' ? name + '.exe' : name));
  }
  candidates.push(...pathCandidates(name, env));
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (isExecutable(candidate)) return path.resolve(candidate);
  }
  return null;
}

function binaryVersion(binaryPath, timeoutMs = 5000) {
  if (!binaryPath) return null;
  const result = spawnSync(binaryPath, ['-version'], {
    shell: false,
    timeout: timeoutMs,
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  if (result.error || result.status !== 0) return null;
  const first = String(result.stdout || '').split(/\r?\n/)[0] || '';
  const match = first.match(/version\s+(\S+)/i);
  return match ? match[1] : null;
}

function detectTools(options = {}) {
  const ffmpegPath = resolveBinary('ffmpeg', options);
  const ffprobePath = resolveBinary('ffprobe', options);
  return {
    ffmpeg: {
      name: 'ffmpeg',
      path: ffmpegPath,
      available: Boolean(ffmpegPath),
      version: binaryVersion(ffmpegPath, options.versionTimeoutMs),
      reason: ffmpegPath ? null : 'Binario ffmpeg nao encontrado (PATH ou ORION_FFMPEG_PATH).'
    },
    ffprobe: {
      name: 'ffprobe',
      path: ffprobePath,
      available: Boolean(ffprobePath),
      version: binaryVersion(ffprobePath, options.versionTimeoutMs),
      reason: ffprobePath ? null : 'Binario ffprobe nao encontrado (PATH ou ORION_FFPROBE_PATH).'
    }
  };
}

function collect(stream, state) {
  if (!stream) return;
  stream.on('data', (chunk) => {
    state.bytes += chunk.length;
    if (state.bytes > state.maxBytes) {
      state.truncated = true;
      return;
    }
    state.chunks.push(chunk);
  });
}

function runProcess(binaryPath, args, options = {}) {
  return new Promise((resolve, reject) => {
    if (typeof binaryPath !== 'string' || !binaryPath) {
      reject(Object.assign(new Error('Binario externo nao informado.'), { code: 'BINARY_MISSING' }));
      return;
    }
    if (!Array.isArray(args) || args.some((arg) => typeof arg !== 'string')) {
      reject(Object.assign(new Error('Argumentos externos invalidos.'), { code: 'INVALID_ARGS' }));
      return;
    }
    const timeoutMs = Number.isSafeInteger(options.timeoutMs) && options.timeoutMs > 0
      ? Math.min(options.timeoutMs, 60 * 60 * 1000)
      : DEFAULT_TIMEOUT_MS;
    const maxBytes = Number.isSafeInteger(options.maxOutputBytes) && options.maxOutputBytes > 0
      ? options.maxOutputBytes
      : MAX_OUTPUT_BYTES;
    const stdoutState = { chunks: [], bytes: 0, maxBytes, truncated: false };
    const stderrState = { chunks: [], bytes: 0, maxBytes, truncated: false };

    let child;
    try {
      child = spawn(binaryPath, args, {
        shell: false,
        windowsHide: true,
        cwd: options.cwd,
        env: options.env,
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (error) {
      reject(Object.assign(error, { code: 'SPAWN_FAILED' }));
      return;
    }

    let settled = false;
    let timedOut = false;
    let aborted = false;

    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (options.signal && typeof options.signal.removeEventListener === 'function') {
        options.signal.removeEventListener('abort', onAbort);
      }
      resolve({
        ...payload,
        stdout: Buffer.concat(stdoutState.chunks).toString('utf8'),
        stderr: Buffer.concat(stderrState.chunks).toString('utf8'),
        stdoutBytes: Buffer.concat(stdoutState.chunks),
        truncated: stdoutState.truncated || stderrState.truncated,
        timedOut,
        aborted
      });
    };

    const terminate = () => {
      try { child.kill('SIGTERM'); } catch { /* processo ja saiu */ }
      const killer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* processo ja saiu */ }
      }, 2000);
      if (typeof killer.unref === 'function') killer.unref();
    };

    const onAbort = () => {
      aborted = true;
      terminate();
    };

    collect(child.stdout, stdoutState);
    collect(child.stderr, stderrState);

    const timer = setTimeout(() => {
      timedOut = true;
      terminate();
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    if (options.signal) {
      if (options.signal.aborted) {
        onAbort();
      } else if (typeof options.signal.addEventListener === 'function') {
        options.signal.addEventListener('abort', onAbort, { once: true });
      }
    }

    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(Object.assign(error, { code: 'SPAWN_FAILED' }));
    });
    child.on('close', (code, signal) => finish({ code: code === null ? -1 : code, signal: signal || null }));
  });
}

function runProcessBuffer(binaryPath, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(binaryPath, args, {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const chunks = [];
    const errors = [];
    let bytes = 0;
    const maxBytes = options.maxOutputBytes || 512 * 1024 * 1024;
    let settled = false;
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ja saiu */ }
    }, options.timeoutMs || DEFAULT_TIMEOUT_MS);
    if (typeof timer.unref === 'function') timer.unref();

    const onAbort = () => {
      try { child.kill('SIGKILL'); } catch { /* ja saiu */ }
    };
    if (options.signal) {
      if (options.signal.aborted) onAbort();
      else if (typeof options.signal.addEventListener === 'function') options.signal.addEventListener('abort', onAbort, { once: true });
    }

    child.stdout.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        onAbort();
        return;
      }
      chunks.push(chunk);
    });
    child.stderr.on('data', (chunk) => {
      if (errors.length < 200) errors.push(chunk);
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(Object.assign(error, { code: 'SPAWN_FAILED' }));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        code: code === null ? -1 : code,
        buffer: Buffer.concat(chunks),
        stderr: Buffer.concat(errors).toString('utf8'),
        truncated: bytes > maxBytes
      });
    });
  });
}

function probeJson(ffprobePath, filePath, options = {}) {
  return runProcess(ffprobePath, [
    '-v', 'error',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    filePath
  ], { timeoutMs: options.timeoutMs || 60000, signal: options.signal }).then((result) => {
    if (result.code !== 0) {
      const error = new Error('FFprobe falhou ao ler a midia.');
      error.code = 'PROBE_FAILED';
      error.stderr = result.stderr;
      throw error;
    }
    try {
      return JSON.parse(result.stdout);
    } catch {
      const error = new Error('FFprobe devolveu JSON invalido.');
      error.code = 'PROBE_INVALID_JSON';
      throw error;
    }
  });
}

function summarizeProbe(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const streams = Array.isArray(raw.streams) ? raw.streams : [];
  const video = streams.find((stream) => stream.codec_type === 'video') || null;
  const audio = streams.find((stream) => stream.codec_type === 'audio') || null;
  const format = raw.format && typeof raw.format === 'object' ? raw.format : {};
  const durationSec = Number(format.duration);
  return {
    durationSec: Number.isFinite(durationSec) && durationSec > 0 ? Math.round(durationSec * 1000) / 1000 : null,
    formatName: typeof format.format_name === 'string' ? format.format_name.slice(0, 120) : null,
    sizeBytes: Number.isFinite(Number(format.size)) ? Number(format.size) : null,
    bitRate: Number.isFinite(Number(format.bit_rate)) ? Number(format.bit_rate) : null,
    video: video ? {
      codec: String(video.codec_name || ''),
      width: Number(video.width) || null,
      height: Number(video.height) || null,
      fps: parseFps(video.avg_frame_rate || video.r_frame_rate),
      frames: Number.isFinite(Number(video.nb_frames)) ? Number(video.nb_frames) : null,
      pixelFormat: String(video.pix_fmt || '')
    } : null,
    audio: audio ? {
      codec: String(audio.codec_name || ''),
      sampleRate: Number(audio.sample_rate) || null,
      channels: Number(audio.channels) || null,
      bitRate: Number.isFinite(Number(audio.bit_rate)) ? Number(audio.bit_rate) : null
    } : null
  };
}

function parseFps(value) {
  if (typeof value !== 'string' || !value.includes('/')) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? Math.round(number * 1000) / 1000 : null;
  }
  const [num, den] = value.split('/').map(Number);
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return null;
  return Math.round((num / den) * 1000) / 1000;
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function sha256Text(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

module.exports = {
  DEFAULT_TIMEOUT_MS,
  MAX_OUTPUT_BYTES,
  detectTools,
  resolveBinary,
  binaryVersion,
  runProcess,
  runProcessBuffer,
  probeJson,
  summarizeProbe,
  parseFps,
  sha256File,
  sha256Text
};
