'use strict';

// Demonstracao ponta a ponta do pipeline audiovisual local do ORION IA.
//
// Gera (ou importa) uma musica real, analisa, planeja storyboard e lip-sync,
// monta a timeline, renderiza um MP4 com FFmpeg e mede a duracao final.
//
// As imagens de cena usadas aqui sao CARTOES DE COR gerados pelo FFmpeg: elas
// validam montagem, sincronizacao e duracao do pipeline, nao geracao de video
// por IA. O relatorio marca isso explicitamente.
//
// Uso:
//   ORION_FFMPEG_PATH=/caminho/ffmpeg ORION_FFPROBE_PATH=/caminho/ffprobe \
//     node scripts/media-demo.cjs --out ./.media-demo --seconds 30
//   node scripts/media-demo.cjs --audio ./minha-musica.mp3 --out ./.media-demo

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { JsonStore } = require('../05-APLICACAO/services/json-store.cjs');
const { createMediaCore } = require('../05-APLICACAO/services/media/media-core.cjs');
const { MediaAssetStore } = require('../05-APLICACAO/services/media/media-asset-store.cjs');
const { RenderService } = require('../05-APLICACAO/services/media/render-service.cjs');
const { createEngineRegistry } = require('../05-APLICACAO/services/media/engine-registry.cjs');
const { createMediaProductionService } = require('../05-APLICACAO/services/media/production-service.cjs');
const { detectTools, runProcess, probeJson, summarizeProbe } = require('../05-APLICACAO/services/media/ffmpeg-tools.cjs');

const LYRICS = [
  'A cidade acende devagar',
  'e a rua chama o meu nome',
  'Eu canto pro vento levar',
  'cada palavra que consome',
  'Quando a noite cai',
  'a gente canta outra vez',
  'O coração não para',
  'e a música nos traz'
].join('\n');

function parseArgs(argv) {
  const args = { seconds: 30, fps: 30, preset: 'preview-720p' };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === '--out') args.out = argv[++index];
    else if (item === '--audio') args.audio = argv[++index];
    else if (item === '--seconds') args.seconds = Number(argv[++index]);
    else if (item === '--fps') args.fps = Number(argv[++index]);
    else if (item === '--preset') args.preset = argv[++index];
  }
  return args;
}

function writeDemoWav(filePath, durationSec) {
  const sampleRate = 22050;
  const bpm = 120;
  const interval = 60 / bpm;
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
    const section = Math.min(3, Math.floor(time / (durationSec / 4)));
    const padLevel = [0.05, 0.14, 0.24, 0.06][section];
    const phase = time % interval;
    const beat = Math.sin(2 * Math.PI * 95 * phase) * 0.35 * Math.exp(-phase * 35) * (section === 0 || section === 3 ? 0.4 : 1);
    const harmony = Math.sin(2 * Math.PI * 220 * time) * padLevel + Math.sin(2 * Math.PI * 330 * time) * padLevel * 0.5;
    const vocalish = section === 1 || section === 2
      ? Math.sin(2 * Math.PI * 440 * time) * 0.05 * (0.6 + 0.4 * Math.sin(2 * Math.PI * 2.2 * time))
      : 0;
    const value = Math.max(-1, Math.min(1, beat + harmony + vocalish));
    buffer.writeInt16LE(Math.round(value * 32767), 44 + index * 2);
  }
  fs.writeFileSync(filePath, buffer);
  return filePath;
}

async function makeColorCard(tools, directory, name, color) {
  const target = path.join(directory, name);
  const result = await runProcess(tools.ffmpeg.path, [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=' + color + ':s=960x540',
    '-frames:v', '1', target
  ], { timeoutMs: 30000 });
  if (result.code !== 0) throw new Error('falha ao gerar cartao de cor: ' + result.stderr);
  return target;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const tools = detectTools();
  if (!tools.ffmpeg.available || !tools.ffprobe.available) {
    console.log(JSON.stringify({
      ok: false,
      code: 'FFMPEG_UNAVAILABLE',
      message: 'FFmpeg/FFprobe nao encontrados. Defina ORION_FFMPEG_PATH e ORION_FFPROBE_PATH.',
      detected: { ffmpeg: tools.ffmpeg.path, ffprobe: tools.ffprobe.path }
    }, null, 2));
    process.exitCode = 2;
    return;
  }

  const outDir = path.resolve(args.out || path.join(os.tmpdir(), 'orion-media-demo-' + Date.now()));
  await fsp.mkdir(outDir, { recursive: true });
  const workRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'orion-demo-work-'));
  const store = new JsonStore({ root: workRoot });
  const core = createMediaCore({ store, dataRoot: workRoot, logger: () => {} });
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
  core.attachPipeline(pipeline);

  const timings = {};
  const stage = async (name, operation) => {
    const started = Date.now();
    const value = await operation();
    timings[name] = Date.now() - started;
    return value;
  };

  const project = core.dispatch('project.create', { name: 'Demo ORION' }).data;
  const audioPath = args.audio
    ? path.resolve(args.audio)
    : writeDemoWav(path.join(workRoot, 'demo-music.wav'), Number.isFinite(args.seconds) ? args.seconds : 30);
  if (!fs.existsSync(audioPath)) throw new Error('Audio nao encontrado: ' + audioPath);

  const asset = await stage('ingest', () => pipeline.ingest(project.id, { filePath: audioPath }));
  const analysis = await stage('analysis', () => pipeline.analyze(project.id, {}));
  const planned = await stage('storyboard', () => pipeline.planStoryboard(project.id, {
    brief: {
      title: 'Noite de Verão',
      concept: 'Uma cantora atravessa a cidade enquanto a noite se acende',
      treatment: 'Narrativa noturna com performance e luzes praticas',
      style: 'cinematic film still, 35mm, shallow depth of field',
      mood: 'melancolico e luminoso',
      palette: ['#0b1020', '#e2b04a', '#f2f2f2'],
      characters: [
        { name: 'Lia', description: 'cantora de jaqueta de couro', invariants: ['cabelo curto preto', 'jaqueta de couro bordo'] }
      ],
      locations: [
        { name: 'Rooftop noturno', invariants: ['antena vermelha ao fundo'] },
        { name: 'Avenida molhada' }
      ]
    },
    lyrics: LYRICS,
    fps: Number.isFinite(args.fps) ? args.fps : 30
  }));
  const built = await stage('timeline', () => pipeline.buildTimeline(project.id, { fps: Number.isFinite(args.fps) ? args.fps : 30 }));
  const lipsync = pipeline.getLipsync(project.id).plan;

  const cards = [
    await makeColorCard(tools, outDir, 'cena-01.png', 'navy'),
    await makeColorCard(tools, outDir, 'cena-02.png', 'maroon'),
    await makeColorCard(tools, outDir, 'cena-03.png', 'darkgreen')
  ];
  const sceneSources = {};
  planned.storyboard.scenes.forEach((scene, index) => {
    sceneSources[scene.id] = { path: cards[index % cards.length], kind: 'image' };
  });

  const render = await stage('render', () => pipeline.render(project.id, {
    sceneSources,
    preset: args.preset,
    renderId: 'demo',
    maxSegmentSec: 8
  }));
  const finalPath = path.join(core.root, render.outputPath);
  const copied = path.join(outDir, 'orion-demo.mp4');
  await fsp.copyFile(finalPath, copied);
  const raw = await probeJson(tools.ffprobe.path, copied);
  const summary = summarizeProbe(raw);
  const videoStream = raw.streams.find((stream) => stream.codec_type === 'video');
  const audioStream = raw.streams.find((stream) => stream.codec_type === 'audio');

  const evidence = {
    ok: render.qa.ok === true,
    generatedAt: new Date().toISOString(),
    ffmpeg: { path: tools.ffmpeg.path, version: tools.ffmpeg.version, ffprobe: tools.ffprobe.version },
    environment: { platform: process.platform, node: process.version },
    project: { id: project.id, name: project.name },
    music: {
      source: args.audio ? 'arquivo importado pelo usuario' : 'tom sintetico de demonstracao (WAV PCM gerado pelo script)',
      assetId: asset.assetId,
      sha256: asset.sha256,
      durationSec: analysis.durationSec,
      bpm: analysis.bpm,
      sections: analysis.sections.map((section) => ({ label: section.label, startSec: section.startSec, endSec: section.endSec, energy: section.energy })),
      vocalActivity: { source: analysis.vocalActivity.source, segments: analysis.vocalActivity.segments.length }
    },
    storyboard: {
      sceneCount: planned.storyboard.sceneCount,
      totalDurationSec: planned.storyboard.totalDurationSec,
      coverageSec: planned.storyboard.coverageSec,
      lipSyncScenes: planned.storyboard.scenes.filter((scene) => scene.lipSync).length,
      planning: planned.storyboard.planning,
      warnings: planned.storyboard.warnings
    },
    lipsync: {
      alignmentSource: lipsync.alignmentSource,
      confidence: lipsync.confidence,
      words: lipsync.words.length,
      tracks: lipsync.mouthTracks.length,
      cues: lipsync.mouthTracks.reduce((total, track) => total + track.cueCount, 0),
      voiceSegments: lipsync.voiceSegments.length,
      note: 'Alinhamento estimado por silabas e janelas vocais; nao e forced alignment nem medicao de fonemas reais.'
    },
    timeline: {
      fps: built.timeline.fps,
      totalFrames: built.timeline.totalFrames,
      clips: built.timeline.tracks.find((track) => track.id === 'video.main').clips.length,
      sync: built.timeline.sync
    },
    render: {
      preset: render.preset,
      segments: render.segments,
      segmentsReused: render.segmentsReused,
      durationSec: render.durationSec,
      targetDurationSec: render.targetDurationSec,
      sha256: render.sha256,
      qa: render.qa,
      output: copied
    },
    probe: {
      formatDurationSec: summary.durationSec,
      video: { codec: summary.video && summary.video.codec, width: summary.video && summary.video.width, height: summary.video && summary.video.height, fps: summary.video && summary.video.fps, durationSec: videoStream ? Number(videoStream.duration) : null },
      audio: { codec: summary.audio && summary.audio.codec, sampleRate: summary.audio && summary.audio.sampleRate, durationSec: audioStream ? Number(audioStream.duration) : null }
    },
    sceneMedia: 'cartoes de cor gerados pelo FFmpeg (fixture de montagem; NAO e video gerado por IA)',
    timingsMs: timings,
    limitations: [
      'Nenhum provedor de musica/imagem/video por IA foi chamado: adaptadores remotos estao pendentes e jobs pagos bloqueados.',
      'Nao ha separacao vocal nem alinhamento forcado; o plano de lip-sync e estimado.',
      'A UI Electron nao foi executada neste ambiente (sem display/Windows); IPC e preload foram testados por unidade.'
    ]
  };

  const evidencePath = path.join(outDir, 'demo-evidence.json');
  await fsp.writeFile(evidencePath, JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({
    ok: evidence.ok,
    output: copied,
    evidence: evidencePath,
    durationSec: render.durationSec,
    videoDurationSec: evidence.probe.video.durationSec,
    audioDurationSec: evidence.probe.audio.durationSec,
    scenes: planned.storyboard.sceneCount,
    segments: render.segments,
    sha256: render.sha256,
    timingsMs: timings
  }, null, 2));
  await fsp.rm(workRoot, { recursive: true, force: true }).catch(() => {});
}

main().catch((error) => {
  console.error(JSON.stringify({ ok: false, code: error.code || 'DEMO_FAILED', message: String(error.message || error) }, null, 2));
  process.exitCode = 1;
});
