'use strict';

// EngineRegistry (D-25) — catalogo de motores com estado honesto.
//
// Estados possiveis:
//   available           -> binario local encontrado e adaptador implementado
//   configured          -> credencial presente, mas adaptador ainda nao escrito
//   needs_credentials   -> adaptador existe (ou existira) e falta chave
//   needs_install       -> binario/modelo local ausente
//   hardware_unknown    -> exige GPU e nao foi possivel medir
//   adapter_pending     -> provedor remoto catalogado, sem implementacao
//
// O registro NUNCA chama a rede, NUNCA le o valor de uma credencial (apenas
// verifica presenca) e NUNCA declara um provedor "funcional" por existir uma
// interface web. Precos sao referencias datadas do documento consolidado.

const fs = require('node:fs');
const path = require('node:path');

const PRICE_REFERENCE_DATE = '2026-12-06';

const CATALOG = Object.freeze([
  {
    id: 'ffmpeg',
    name: 'FFmpeg / FFprobe',
    category: 'render',
    capabilities: ['render.timeline', 'export.video', 'audio.decode', 'media.probe'],
    scope: 'local',
    adapter: 'implemented',
    requiresBinary: true,
    envKeys: [],
    requirements: { gpu: false, notes: 'Binario estatico ou instalado no PATH; empacotar junto do app no Windows.' },
    pricing: null
  },
  {
    id: 'wav-native',
    name: 'Decodificador WAV nativo',
    category: 'audio',
    capabilities: ['audio.analyze', 'audio.decode'],
    scope: 'local',
    adapter: 'implemented',
    requiresBinary: false,
    envKeys: [],
    requirements: { gpu: false, notes: 'PCM 8/16/24/32 e float 32/64, mono/estéreo.' },
    pricing: null
  },
  {
    id: 'spectral-heuristic',
    name: 'Analise espectral heuristica',
    category: 'audio',
    capabilities: ['audio.analyze', 'vocal.activity.estimate'],
    scope: 'local',
    adapter: 'implemented',
    requiresBinary: false,
    envKeys: [],
    requirements: { gpu: false, notes: 'BPM, onsets, secoes e atividade vocal aproximada. Nao separa voz.' },
    pricing: null
  },
  {
    id: 'elevenlabs-music',
    name: 'Eleven Music',
    category: 'music',
    capabilities: ['music.text2music', 'music.lyrics2music', 'music.instrumental'],
    scope: 'remote',
    adapter: 'pending',
    envKeys: ['ELEVENLABS_API_KEY'],
    requirements: { gpu: false, notes: 'API paga por minuto; contrato e limites precisam ser confirmados no painel.' },
    pricing: { model: 'music_v2_5', unit: 'minute', usd: 0.15, verifiedAt: PRICE_REFERENCE_DATE }
  },
  {
    id: 'google-lyria',
    name: 'Google Lyria',
    category: 'music',
    capabilities: ['music.text2music', 'music.instrumental'],
    scope: 'remote',
    adapter: 'pending',
    envKeys: ['GOOGLE_API_KEY', 'GEMINI_API_KEY'],
    requirements: { gpu: false, notes: 'Disponibilidade depende de projeto Google Cloud habilitado.' },
    pricing: { model: 'lyria-3.5', unit: 'song', usd: 0.08, verifiedAt: PRICE_REFERENCE_DATE }
  },
  {
    id: 'musiccreator',
    name: 'MusicCreator AI',
    category: 'music',
    capabilities: ['music.text2music', 'music.extend', 'music.cover', 'music.replace_section'],
    scope: 'remote',
    adapter: 'pending',
    envKeys: ['MUSICCREATOR_API_KEY'],
    requirements: { gpu: false, notes: 'API publica nao documentada; integracao exige confirmacao de termos e contrato.' },
    pricing: { model: 'generate', unit: 'call', usd: 0.10, verifiedAt: PRICE_REFERENCE_DATE }
  },
  {
    id: 'runway',
    name: 'Runway',
    category: 'video',
    capabilities: ['video.text2video', 'video.image2video'],
    scope: 'remote',
    adapter: 'pending',
    envKeys: ['RUNWAY_API_KEY'],
    requirements: { gpu: false, notes: 'Custo por segundo varia por modelo.' },
    pricing: { model: 'gen4_turbo', unit: 'second', usd: 0.05, verifiedAt: PRICE_REFERENCE_DATE }
  },
  {
    id: 'kling',
    name: 'Kling',
    category: 'video',
    capabilities: ['video.text2video', 'video.image2video'],
    scope: 'remote',
    adapter: 'pending',
    envKeys: ['KLING_API_KEY'],
    requirements: { gpu: false, notes: 'Custo por segundo e resolucao.' },
    pricing: { model: 'kling-4.0-720p', unit: 'second', usd: 0.157, verifiedAt: PRICE_REFERENCE_DATE }
  },
  {
    id: 'google-veo',
    name: 'Google Veo',
    category: 'video',
    capabilities: ['video.text2video', 'video.image2video', 'video.with_audio'],
    scope: 'remote',
    adapter: 'pending',
    envKeys: ['GOOGLE_API_KEY', 'GEMINI_API_KEY'],
    requirements: { gpu: false, notes: 'Modelos rapidos e com audio tem custo por segundo distinto.' },
    pricing: { model: 'veo3.1', unit: 'second', usd: 0.40, verifiedAt: PRICE_REFERENCE_DATE }
  },
  {
    id: 'imagen',
    name: 'Google Imagen',
    category: 'image',
    capabilities: ['image.text2image', 'image.edit'],
    scope: 'remote',
    adapter: 'pending',
    envKeys: ['GOOGLE_API_KEY', 'GEMINI_API_KEY'],
    requirements: { gpu: false, notes: 'Imagem por chamada.' },
    pricing: { model: 'imagen-4', unit: 'image', usd: 0.04, verifiedAt: PRICE_REFERENCE_DATE }
  },
  {
    id: 'sync-so',
    name: 'sync.so',
    category: 'lipsync',
    capabilities: ['lipsync.video+audio'],
    scope: 'remote',
    adapter: 'pending',
    envKeys: ['SYNC_SO_API_KEY'],
    requirements: { gpu: false, notes: 'Lip-sync por segundo do video; duas qualidades.' },
    pricing: { model: 'lipsync-2', unit: 'second', usd: 0.045, verifiedAt: PRICE_REFERENCE_DATE }
  },
  {
    id: 'ace-step',
    name: 'ACE-Step',
    category: 'music',
    capabilities: ['music.text2music', 'music.instrumental'],
    scope: 'local',
    adapter: 'pending',
    envKeys: [],
    requiresGpu: true,
    requirements: { gpu: true, minVramGb: 4, notes: 'Licenca MIT; exige Python, pesos e GPU compativel.' },
    pricing: { model: 'ace-step-1.5', unit: 'call', usd: 0, verifiedAt: PRICE_REFERENCE_DATE, note: 'custo zero de API; consome hardware local' }
  },
  {
    id: 'demucs',
    name: 'Demucs (separacao de fontes)',
    category: 'audio',
    capabilities: ['audio.separate_vocals'],
    scope: 'local',
    adapter: 'pending',
    envKeys: [],
    requiresGpu: true,
    requirements: { gpu: true, minVramGb: 4, notes: 'Pesos e licenca precisam ser confirmados antes de empacotar.' },
    pricing: null
  }
]);

function hasAnyEnv(env, keys) {
  return keys.some((key) => {
    const value = env[key];
    return typeof value === 'string' && value.trim().length > 0;
  });
}

function detectGpu() {
  const candidates = process.platform === 'win32'
    ? ['nvidia-smi.exe']
    : ['/usr/bin/nvidia-smi', '/usr/local/bin/nvidia-smi'];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    return { detected: true, tool: candidate, vramGb: null, note: 'nvidia-smi presente; VRAM nao consultada por este detector.' };
  }
  return { detected: false, tool: null, vramGb: null, note: 'Nenhuma GPU NVIDIA detectada neste host.' };
}

function entryStatus(entry, context) {
  if (entry.adapter !== 'implemented') {
    if (entry.scope === 'local' && entry.requiresGpu) {
      const gpu = context.gpu;
      return {
        status: gpu.detected ? 'needs_install' : 'hardware_unknown',
        detail: gpu.detected ? 'GPU presente; modelo/pesos nao instalados.' : gpu.note
      };
    }
    if (entry.envKeys.length && hasAnyEnv(context.env, entry.envKeys)) {
      return { status: 'adapter_pending', detail: 'Credencial presente, mas o adaptador HTTP ainda nao foi implementado.' };
    }
    return { status: 'needs_credentials', detail: 'Adaptador planejado; falta credencial e contrato verificado.' };
  }
  if (entry.id === 'ffmpeg') {
    const available = Boolean(context.tools && context.tools.ffmpeg && context.tools.ffmpeg.available &&
      context.tools.ffprobe && context.tools.ffprobe.available);
    return {
      status: available ? 'available' : 'needs_install',
      detail: available
        ? 'FFmpeg ' + (context.tools.ffmpeg.version || '?') + ' e FFprobe encontrados.'
        : 'Binarios nao encontrados; defina ORION_FFMPEG_PATH/ORION_FFPROBE_PATH.'
    };
  }
  return { status: 'available', detail: 'Implementacao local ativa.' };
}

function createEngineRegistry(options = {}) {
  const env = options.env || process.env;
  let tools = options.tools || null;
  const gpu = options.gpu || detectGpu();

  function setTools(next) {
    tools = next || null;
    return tools;
  }

  function list() {
    return CATALOG.map((entry) => {
      const status = entryStatus(entry, { env, tools, gpu });
      return {
        id: entry.id,
        name: entry.name,
        category: entry.category,
        scope: entry.scope,
        capabilities: entry.capabilities,
        adapter: entry.adapter,
        status: status.status,
        detail: status.detail,
        selectable: status.status === 'available',
        credentials: entry.envKeys.map((key) => ({ key, present: hasAnyEnv(env, [key]) })),
        requirements: entry.requirements,
        pricing: entry.pricing
      };
    });
  }

  function status() {
    const entries = list();
    const counts = {};
    for (const entry of entries) counts[entry.status] = (counts[entry.status] || 0) + 1;
    return {
      priceReferenceDate: PRICE_REFERENCE_DATE,
      gpu,
      counts,
      available: entries.filter((entry) => entry.selectable).map((entry) => entry.id),
      entries,
      note: 'Nenhum provedor remoto e declarado funcional sem adaptador implementado e credencial validada. Precos sao referencias datadas, nao cotacoes.'
    };
  }

  function find(id) {
    const entry = list().find((item) => item.id === id);
    if (!entry) {
      const error = new Error('Motor desconhecido: ' + id);
      error.code = 'ENGINE_NOT_FOUND';
      throw error;
    }
    return entry;
  }

  return { list, status, find, setTools };
}

module.exports = { createEngineRegistry, CATALOG, PRICE_REFERENCE_DATE, detectGpu };
