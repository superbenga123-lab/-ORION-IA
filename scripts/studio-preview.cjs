#!/usr/bin/env node
'use strict';

// Harness web do Estudio ORION.
//
// Sobe o MESMO Media Core e o MESMO pipeline usados pelo Electron, numa API
// HTTP local com token, e serve o HTML/CSS/JS reais da pasta 01-INTERFACE.
// Nada e simulado: importar, analisar, planejar, anexar cenas e renderizar
// executam o pipeline local (FFmpeg/FFprobe) e gravam artefatos no disco.
//
// Uso:
//   node scripts/studio-preview.cjs --demo
//   node scripts/studio-preview.cjs --port 4310 --data-root /tmp/orion-studio
//
// O harness escuta apenas em 127.0.0.1 por padrao. Toda rota /api exige o
// token impresso no terminal (tambem aceito por ?token= para downloads).

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const ROOT = path.resolve(__dirname, '..');
const INTERFACE = path.join(ROOT, '01-INTERFACE');
const MEDIA = path.join(ROOT, '05-APLICACAO', 'services', 'media');
const MAX_UPLOAD_BYTES = 64 * 1024 * 1024;
const MAX_SCENE_FILES = 300;

const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac']);
const SCENE_EXTENSIONS = new Set(['mp4', 'mov', 'webm', 'mkv', 'm4v', 'png', 'jpg', 'jpeg', 'webp']);

const { JsonStore } = require(path.join(ROOT, '05-APLICACAO', 'services', 'json-store.cjs'));
const { createMediaCore } = require(path.join(MEDIA, 'media-core.cjs'));
const { MediaAssetStore } = require(path.join(MEDIA, 'media-asset-store.cjs'));
const { RenderService } = require(path.join(MEDIA, 'render-service.cjs'));
const { createEngineRegistry } = require(path.join(MEDIA, 'engine-registry.cjs'));
const { createMediaProductionService } = require(path.join(MEDIA, 'production-service.cjs'));
const { createSceneMediaService } = require(path.join(MEDIA, 'scene-media-service.cjs'));
const { detectTools } = require(path.join(MEDIA, 'ffmpeg-tools.cjs'));

function parseArgs(argv) {
  const args = { port: 4310, host: '127.0.0.1', demo: false, render: false };
  for (const token of argv) {
    if (token === '--demo') args.demo = true;
    else if (token === '--render') args.render = true;
    else if (token.startsWith('--port=')) args.port = Number(token.slice(7));
    else if (token.startsWith('--host=')) args.host = token.slice(7);
    else if (token.startsWith('--data-root=')) args.dataRoot = path.resolve(token.slice(12));
  }
  return args;
}

function safeName(name, fallback) {
  const base = path.basename(String(name || '')).replace(/[^\w.\-() ]+/g, '_').trim().slice(0, 120);
  return base || fallback;
}

function extensionOf(name) {
  return path.extname(String(name || '')).slice(1).toLowerCase();
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  res.end(payload);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('Corpo da requisicao acima do limite.'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function tokenMatches(expected, provided) {
  if (!provided || provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(provided));
}

function writeWav(file, seconds) {
  const sampleRate = 44100;
  const channels = 2;
  const frames = Math.floor(seconds * sampleRate);
  const data = Buffer.alloc(frames * channels * 2);
  const notes = [220, 277.18, 329.63, 440];
  for (let i = 0; i < frames; i += 1) {
    const t = i / sampleRate;
    const beatPhase = t % 0.5;
    const kick = beatPhase < 0.09 ? Math.exp(-beatPhase * 42) * 0.55 : 0;
    const chord = notes.reduce((sum, note, index) => sum + Math.sin(2 * Math.PI * note * t + index) * 0.09, 0);
    const hat = (t % 0.25) < 0.02 ? (Math.random() * 2 - 1) * 0.05 : 0;
    const swell = 0.55 + 0.45 * Math.sin(2 * Math.PI * t / 8);
    const value = Math.max(-1, Math.min(1, (chord + kick + hat) * swell));
    const sample = Math.round(value * 32767);
    data.writeInt16LE(sample, i * 4);
    data.writeInt16LE(sample, i * 4 + 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([header, data]));
}

function resultOf(envelope) {
  if (!envelope || envelope.ok !== true) {
    const info = envelope && envelope.error ? envelope.error : null;
    const error = new Error(info ? (info.code || 'MEDIA_ERROR') + ': ' + info.message : 'Operacao de midia falhou sem envelope.');
    error.code = info ? info.code : 'MEDIA_ERROR';
    error.details = info ? info.details : undefined;
    throw error;
  }
  return envelope.data;
}

async function generateSceneClips(folder, scenes, tools) {
  await fsp.mkdir(folder, { recursive: true });
  const palette = ['#20303d', '#2f4a4a', '#3d3048', '#4a3a2c', '#22384a', '#3a2a33', '#2b3d30', '#413642'];
  for (let index = 0; index < scenes.length; index += 1) {
    const scene = scenes[index];
    const duration = Math.max(1.2, Number(scene.durationSec) || 3) + 0.5;
    const color = palette[index % palette.length];
    const target = path.join(folder, String(index + 1).padStart(3, '0') + '-cena.mp4');
    await execFileAsync(tools.ffmpeg.path, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=' + color + ':s=640x360:r=30:d=' + duration.toFixed(3),
      '-vf', 'format=yuv420p',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '30', '-pix_fmt', 'yuv420p',
      target
    ], { timeout: 60000 });
  }
  return folder;
}

async function seedDemo(core, workRoot, tools, options) {
  const project = resultOf(core.dispatch('project.create', { name: 'Demo Estudio — Luz da Cidade' }));
  const wavPath = path.join(workRoot, 'demo-music.wav');
  writeWav(wavPath, 24);
  resultOf(await core.dispatch('assets.import', { projectId: project.id, filePath: wavPath }));
  resultOf(await core.dispatch('analysis.run', { projectId: project.id }));
  const lyrics = [
    'A cidade acende devagar',
    'e a noite aprende o meu nome',
    'cada janela e um sinal',
    'cada esquina me devolve',
    'Luz da cidade, nao me deixe so',
    'Luz da cidade, canta comigo',
    'o asfalto guarda o que eu sonhei',
    'e o ceu repete o que eu calei',
    'Luz da cidade, nao me deixe so',
    'Luz da cidade, eu volto pra voce',
    'amanha o sol vai entender',
    'o que a noite quis dizer'
  ].join('\n');
  resultOf(await core.dispatch('storyboard.plan', {
    projectId: project.id,
    fps: 30,
    lyrics,
    brief: {
      title: 'Luz da Cidade',
      concept: 'Uma cantora atravessa a cidade a noite enquanto cada janela responde a melodia.',
      style: 'cinematic film still, 35mm, anamorphic, shallow depth of field',
      mood: 'melancolico e luminoso',
      characters: [
        { id: 'chr_01', name: 'Lia', description: 'cantora de jaqueta bordô', invariants: ['cabelo curto', 'jaqueta bordô'] },
        { id: 'chr_02', name: 'Beto', description: 'guitarrista de boné', invariants: ['boné escuro'] }
      ]
    }
  }));
  const storyboard = resultOf(await core.dispatch('storyboard.get', { projectId: project.id })).storyboard;
  resultOf(await core.dispatch('timeline.build', { projectId: project.id, fps: 30 }));
  const folder = path.join(workRoot, 'demo-scenes');
  await generateSceneClips(folder, storyboard.scenes, tools);
  resultOf(await core.dispatch('sceneMedia.attach', { projectId: project.id, folderPath: folder }));

  let render = null;
  if (options.render) {
    const job = resultOf(await core.dispatch('render.start', { projectId: project.id, preset: 'preview-720p' }));
    const started = Date.now();
    let current = job;
    while (!['succeeded', 'failed', 'cancelled'].includes(current.state) && Date.now() - started < 240000) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      current = resultOf(core.dispatch('job.get', { projectId: project.id, jobId: job.id }));
    }
    render = { state: current.state, error: current.error || null };
  }
  return { projectId: project.id, scenes: storyboard.scenes.length, render };
}

const STATIC_FILES = Object.freeze({
  '/': 'studio.html',
  '/studio.html': 'studio.html',
  '/studio.css': 'studio.css',
  '/src/renderer/studio-model.js': 'src/renderer/studio-model.js',
  '/src/renderer/media-studio.js': 'src/renderer/media-studio.js',
  '/assets/orion.svg': 'assets/orion.svg'
});

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.mp4': 'video/mp4'
};

function bridgeScript(token) {
  return `'use strict';
(function () {
  var TOKEN = ${JSON.stringify(token)};
  var params = new URLSearchParams(location.search);
  if (params.get('token')) sessionStorage.setItem('orion.studio.token', params.get('token'));
  var token = sessionStorage.getItem('orion.studio.token') || TOKEN;

  function base64(buffer) {
    var bytes = new Uint8Array(buffer);
    var binary = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  async function dispatch(channel, payload) {
    var response = await fetch('/api/dispatch', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-studio-token': token },
      body: JSON.stringify({ channel: channel, payload: payload || {} })
    });
    try {
      return await response.json();
    } catch (error) {
      return { ok: false, error: { code: 'BAD_RESPONSE', message: 'Resposta invalida do harness (HTTP ' + response.status + ').' } };
    }
  }

  function pickFiles(options) {
    return new Promise(function (resolve) {
      var input = document.createElement('input');
      input.type = 'file';
      input.style.display = 'none';
      if (options.accept) input.accept = options.accept;
      if (options.multiple) input.multiple = true;
      if (options.directory) input.webkitdirectory = true;
      document.body.append(input);
      input.addEventListener('change', function () {
        var files = Array.prototype.slice.call(input.files || []);
        input.remove();
        resolve(files);
      });
      input.addEventListener('cancel', function () {
        input.remove();
        resolve([]);
      });
      input.click();
    });
  }

  async function readFile(file) {
    if (file.size > ${MAX_UPLOAD_BYTES}) {
      throw Object.assign(new Error('Arquivo acima de 64 MB.'), { code: 'UPLOAD_TOO_LARGE' });
    }
    return base64(await file.arrayBuffer());
  }

  async function postJson(url, body) {
    var response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-studio-token': token },
      body: JSON.stringify(body)
    });
    return response.json();
  }

  var bridge = {
    listProjects: function () { return dispatch('project.list', {}); },
    createProject: function (name) { return dispatch('project.create', { name: name }); },
    getStatus: function (projectId) { return dispatch('production.status', { projectId: projectId }); },
    listAssets: function (projectId) { return dispatch('assets.list', { projectId: projectId }); },
    getAnalysis: function (projectId) { return dispatch('analysis.get', { projectId: projectId }); },
    runAnalysis: function (projectId) { return dispatch('analysis.run', { projectId: projectId }); },
    getStoryboard: function (projectId) { return dispatch('storyboard.get', { projectId: projectId }); },
    planStoryboard: function (input) { return dispatch('storyboard.plan', input); },
    getLipsync: function (projectId) { return dispatch('lipsync.get', { projectId: projectId }); },
    planLipsync: function (projectId, fps) { return dispatch('lipsync.plan', { projectId: projectId, fps: fps }); },
    getTimeline: function (projectId) { return dispatch('timeline.get', { projectId: projectId }); },
    buildTimeline: function (projectId, fps) { return dispatch('timeline.build', { projectId: projectId, fps: fps }); },
    getSrt: function (projectId) { return dispatch('timeline.srt', { projectId: projectId }); },
    getRender: function (projectId) { return dispatch('render.result', { projectId: projectId }); },
    startRender: function (projectId, preset) { return dispatch('render.start', { projectId: projectId, preset: preset }); },
    getJob: function (projectId, jobId) { return dispatch('job.get', { projectId: projectId, jobId: jobId }); },
    getSceneMedia: function (projectId) { return dispatch('sceneMedia.get', { projectId: projectId }); },
    engines: function () { return dispatch('engines.status', {}); },
    openRenderOutput: function (projectId) {
      window.open('/api/render-file?projectId=' + encodeURIComponent(projectId) + '&token=' + encodeURIComponent(token), '_blank', 'noopener');
      return Promise.resolve({ ok: true, data: { opened: true } });
    },
    importAudioDialog: async function (projectId) {
      try {
        var files = await pickFiles({ accept: '.mp3,.wav,.flac,.ogg,.m4a,.aac,audio/*', multiple: false });
        if (!files.length) return { ok: false, error: { code: 'CANCELLED', message: 'Selecao cancelada.' } };
        var data = await readFile(files[0]);
        return await postJson('/api/upload/audio', { projectId: projectId, name: files[0].name, data: data });
      } catch (error) {
        return { ok: false, error: { code: error.code || 'UPLOAD_FAILED', message: error.message } };
      }
    },
    attachSceneFolderDialog: async function (projectId) {
      try {
        var files = await pickFiles({ multiple: true, directory: true });
        if (!files.length) return { ok: false, error: { code: 'CANCELLED', message: 'Selecao cancelada.' } };
        var payloadFiles = [];
        for (var index = 0; index < files.length; index += 1) {
          payloadFiles.push({ name: files[index].webkitRelativePath || files[index].name, data: await readFile(files[index]) });
        }
        return await postJson('/api/upload/scenes', { projectId: projectId, files: payloadFiles });
      } catch (error) {
        return { ok: false, error: { code: error.code || 'UPLOAD_FAILED', message: error.message } };
      }
    },
    onEvent: function (handler) {
      if (typeof EventSource !== 'function') return function () {};
      var source = new EventSource('/api/events?token=' + encodeURIComponent(token));
      source.addEventListener('media', function (message) {
        try { handler(JSON.parse(message.data)); } catch (error) { /* evento malformado nao derruba a UI */ }
      });
      return function () { source.close(); };
    }
  };
  window.__STUDIO_BRIDGE__ = bridge;
})();`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dataRoot = args.dataRoot || await fsp.mkdtemp(path.join(os.tmpdir(), 'orion-studio-'));
  const mediaRoot = path.join(dataRoot, 'media');
  const uploadRoot = path.join(dataRoot, 'uploads');
  await fsp.mkdir(uploadRoot, { recursive: true });

  const tools = detectTools();
  const store = new JsonStore({ root: dataRoot });
  const core = createMediaCore({ store, dataRoot, logger: (message) => console.log('[core] ' + message) });
  const assets = new MediaAssetStore({ store, root: core.root, projects: core.projects, tools });
  const renderService = new RenderService({ store, root: core.root, tools });
  const engines = createEngineRegistry({ tools });
  const pipeline = createMediaProductionService({
    store,
    root: core.root,
    projects: core.projects,
    assets,
    jobs: core.jobs,
    events: core.events,
    renderService,
    engines,
    tools
  });
  pipeline.sceneMedia = createSceneMediaService({
    store,
    root: core.root,
    projects: core.projects,
    assets,
    getStoryboard: (projectId) => pipeline.getStoryboard(projectId),
    logger: (message) => console.log('[scenes] ' + message)
  });
  core.attachPipeline(pipeline);
  core.initialize();

  const token = crypto.randomBytes(24).toString('hex');
  const sseClients = new Set();
  core.events.subscribe((event) => {
    const payload = 'event: media\ndata: ' + JSON.stringify(event) + '\n\n';
    for (const client of sseClients) {
      try { client.write(payload); } catch (error) { sseClients.delete(client); }
    }
  });

  let demo = null;
  if (args.demo) {
    console.log('Preparando demo real (audio, analise, storyboard, cenas' + (args.render ? ', render' : '') + ')…');
    demo = await seedDemo(core, dataRoot, tools, { render: args.render });
    console.log('Demo pronta: projeto ' + demo.projectId + ' com ' + demo.scenes + ' cenas.');
  }

  function authorize(url, req) {
    const header = req.headers['x-studio-token'];
    const query = url.searchParams.get('token');
    return tokenMatches(token, typeof header === 'string' ? header : '') || tokenMatches(token, query || '');
  }

  async function handleUploadAudio(req, res, url) {
    const body = JSON.parse((await readBody(req, MAX_UPLOAD_BYTES * 2)).toString('utf8'));
    if (!body || typeof body.projectId !== 'string' || typeof body.data !== 'string') {
      sendJson(res, 400, { ok: false, error: { code: 'INVALID_PAYLOAD', message: 'Envie projectId, name e data.' } });
      return;
    }
    const name = safeName(body.name, 'musica.wav');
    if (!AUDIO_EXTENSIONS.has(extensionOf(name))) {
      sendJson(res, 400, { ok: false, error: { code: 'UNSUPPORTED_AUDIO', message: 'Formato de audio nao suportado: ' + extensionOf(name) } });
      return;
    }
    const buffer = Buffer.from(body.data, 'base64');
    if (!buffer.length || buffer.length > MAX_UPLOAD_BYTES) {
      sendJson(res, 400, { ok: false, error: { code: 'UPLOAD_TOO_LARGE', message: 'Arquivo vazio ou acima de 64 MB.' } });
      return;
    }
    const folder = path.join(uploadRoot, 'audio-' + crypto.randomUUID());
    await fsp.mkdir(folder, { recursive: true });
    const target = path.join(folder, name);
    await fsp.writeFile(target, buffer, { flag: 'wx' });
    const result = await Promise.resolve(core.dispatch('assets.import', { projectId: body.projectId, filePath: target }));
    sendJson(res, 200, result);
  }

  async function handleUploadScenes(req, res) {
    const body = JSON.parse((await readBody(req, MAX_UPLOAD_BYTES * 12)).toString('utf8'));
    if (!body || typeof body.projectId !== 'string' || !Array.isArray(body.files) || !body.files.length) {
      sendJson(res, 400, { ok: false, error: { code: 'INVALID_PAYLOAD', message: 'Envie projectId e arquivos.' } });
      return;
    }
    if (body.files.length > MAX_SCENE_FILES) {
      sendJson(res, 400, { ok: false, error: { code: 'TOO_MANY_FILES', message: 'Maximo de ' + MAX_SCENE_FILES + ' arquivos por pasta.' } });
      return;
    }
    const folder = path.join(uploadRoot, 'scenes-' + crypto.randomUUID());
    await fsp.mkdir(folder, { recursive: true });
    for (let index = 0; index < body.files.length; index += 1) {
      const file = body.files[index];
      const name = safeName(file && file.name, 'cena-' + index);
      if (!SCENE_EXTENSIONS.has(extensionOf(name))) continue;
      const buffer = Buffer.from(String(file.data || ''), 'base64');
      if (!buffer.length || buffer.length > MAX_UPLOAD_BYTES) continue;
      await fsp.writeFile(path.join(folder, String(index + 1).padStart(3, '0') + '-' + name), buffer, { flag: 'wx' });
    }
    const result = await Promise.resolve(core.dispatch('sceneMedia.attach', { projectId: body.projectId, folderPath: folder }));
    sendJson(res, 200, result);
  }

  async function serveRenderFile(res, url) {
    const projectId = url.searchParams.get('projectId');
    const envelope = await Promise.resolve(core.dispatch('render.result', { projectId }));
    if (!envelope.ok) {
      sendJson(res, 404, envelope);
      return;
    }
    const artifact = envelope.data;
    const filePath = path.resolve(core.root, artifact.outputPath);
    if (!filePath.startsWith(core.root + path.sep) || !fs.existsSync(filePath)) {
      sendJson(res, 404, { ok: false, error: { code: 'RENDER_FILE_MISSING', message: 'Arquivo de render nao encontrado.' } });
      return;
    }
    const stat = await fsp.stat(filePath);
    const range = /^bytes=(\d*)-(\d*)$/.exec(url.searchParams.get('range') || '');
    const headers = {
      'content-type': 'video/mp4',
      'accept-ranges': 'bytes',
      'cache-control': 'no-store',
      'content-disposition': 'inline; filename="' + path.basename(filePath) + '"'
    };
    if (range) {
      const start = range[1] ? Number(range[1]) : 0;
      const end = range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
      res.writeHead(206, { ...headers, 'content-range': 'bytes ' + start + '-' + end + '/' + stat.size, 'content-length': end - start + 1 });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, { ...headers, 'content-length': stat.size });
    fs.createReadStream(filePath).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://' + (req.headers.host || '127.0.0.1'));
    try {
      if (req.method === 'GET' && url.pathname === '/studio-bridge.js') {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        res.end(bridgeScript(token));
        return;
      }
      if (req.method === 'GET' && (url.pathname === '/studio.html' || url.pathname === '/')) {
        const html = await fsp.readFile(path.join(INTERFACE, 'studio.html'), 'utf8');
        const injected = html.replace(
          '<script src="src/renderer/studio-model.js"></script>',
          '<script src="/studio-bridge.js"></script>\n  <script src="src/renderer/studio-model.js"></script>'
        );
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        res.end(injected);
        return;
      }
      if (req.method === 'GET' && STATIC_FILES[url.pathname]) {
        const filePath = path.join(INTERFACE, STATIC_FILES[url.pathname]);
        const content = await fsp.readFile(filePath);
        res.writeHead(200, {
          'content-type': CONTENT_TYPES[path.extname(filePath)] || 'application/octet-stream',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff'
        });
        res.end(content);
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/events') {
        if (!authorize(url, req)) { sendJson(res, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Token invalido.' } }); return; }
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-store',
          connection: 'keep-alive',
          'x-accel-buffering': 'no'
        });
        res.write('retry: 3000\n\n');
        sseClients.add(res);
        const heartbeat = setInterval(() => { try { res.write(': ping\n\n'); } catch (error) { /* conexao fechada */ } }, 15000);
        req.on('close', () => { clearInterval(heartbeat); sseClients.delete(res); });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/render-file') {
        if (!authorize(url, req)) { sendJson(res, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Token invalido.' } }); return; }
        await serveRenderFile(res, url);
        return;
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
        if (!authorize(url, req)) { sendJson(res, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Token invalido.' } }); return; }
        if (url.pathname === '/api/upload/audio') { await handleUploadAudio(req, res, url); return; }
        if (url.pathname === '/api/upload/scenes') { await handleUploadScenes(req, res); return; }
        if (url.pathname === '/api/dispatch') {
          const body = JSON.parse((await readBody(req, 4 * 1024 * 1024)).toString('utf8'));
          if (!body || typeof body.channel !== 'string') {
            sendJson(res, 400, { ok: false, error: { code: 'INVALID_PAYLOAD', message: 'Informe channel e payload.' } });
            return;
          }
          const result = await Promise.resolve(core.dispatch(body.channel, body.payload || {}));
          sendJson(res, 200, result);
          return;
        }
      }
      sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'Rota nao encontrada.' } });
    } catch (error) {
      if (!res.headersSent) {
        sendJson(res, error.statusCode || 500, { ok: false, error: { code: error.code || 'HARNESS_ERROR', message: error.message } });
      } else {
        res.end();
      }
    }
  });

  server.on('error', (error) => {
    console.error('Falha ao subir o harness:', error.message);
    process.exitCode = 1;
  });

  server.listen(args.port, args.host, async () => {
    const address = server.address();
    const origin = 'http://' + args.host + ':' + address.port;
    const manifest = {
      origin,
      url: origin + '/?token=' + token,
      token,
      dataRoot,
      projectId: demo ? demo.projectId : null,
      demo,
      startedAt: new Date().toISOString()
    };
    await fsp.writeFile(path.join(dataRoot, 'studio-preview.json'), JSON.stringify(manifest, null, 2));
    console.log('');
    console.log('ORION IA — Estudio (previa web)');
    console.log('  ' + manifest.url);
    console.log('  dados: ' + dataRoot);
    console.log('  FFmpeg: ' + (tools.ffmpeg.available ? tools.ffmpeg.path : 'AUSENTE'));
    if (demo) console.log('  demo: projeto ' + demo.projectId + ', ' + demo.scenes + ' cenas' + (demo.render ? ', render ' + demo.render.state : ''));
    console.log('');
    console.log('Pare com Ctrl+C.');
  });

  const shutdown = () => {
    for (const client of sseClients) {
      try { client.end(); } catch (error) { /* ja fechado */ }
    }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error('Harness falhou:', error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
