'use strict';

(() => {
  const $ = (id) => document.getElementById(id);
  let token = '';
  let previews = [];

  function message(id, text, error = false) {
    const target = $(id);
    target.textContent = text;
    target.className = error ? 'error' : 'success';
  }

  async function api(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const response = await fetch(url, { ...options, headers, cache: 'no-store' });
    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try { detail = (await response.json()).error?.message || detail; } catch {}
      throw new Error(detail);
    }
    return response;
  }

  async function connect() {
    const candidate = $('token').value.trim();
    if (candidate.length < 32) return message('auth-message', 'Token deve ter pelo menos 32 caracteres.', true);
    $('connect').disabled = true;
    const previous = token;
    token = candidate;
    try {
      await (await api('/api/media/assets')).json();
      $('connection').textContent = 'Conectado';
      message('auth-message', 'Sessão local autenticada.');
      await refreshLibrary();
    } catch (error) {
      token = previous;
      $('connection').textContent = 'Desconectado';
      message('auth-message', error.message, true);
    } finally {
      $('connect').disabled = false;
    }
  }

  async function upload(file, kind) {
    const response = await api('/api/media/upload', {
      method: 'POST',
      headers: {
        'Content-Type': file.type,
        'X-Asset-Kind': kind,
        'X-File-Name': encodeURIComponent(file.name)
      },
      body: file
    });
    return (await response.json()).data;
  }

  function clearPreviews() {
    previews.forEach(URL.revokeObjectURL);
    previews = [];
  }

  async function renderAsset(asset) {
    const response = await api(`/api/media/assets/${encodeURIComponent(asset.assetId)}/content`);
    const url = URL.createObjectURL(await response.blob());
    previews.push(url);
    const holder = document.createElement('div');
    holder.className = 'preview';
    let media;
    if (asset.kind === 'audio') {
      media = document.createElement('audio');
      media.controls = true;
    } else if (asset.kind === 'video') {
      media = document.createElement('video');
      media.controls = true;
    } else if (asset.kind === 'image') {
      media = document.createElement('img');
      media.alt = asset.name;
    }
    if (media) {
      media.src = url;
      holder.append(media);
    }
    return holder;
  }

  function renderJob(job) {
    const card = document.createElement('article');
    card.className = 'job';
    const header = document.createElement('div');
    header.className = 'row spread';
    const title = document.createElement('strong');
    title.textContent = job.request?.music?.mode === 'audio' ? 'Importação de áudio' : 'Workflow multimídia';
    const status = document.createElement('span');
    status.textContent = `${job.status} · ${job.progress}%`;
    header.append(title, status);
    const progress = document.createElement('progress');
    progress.max = 100;
    progress.value = job.progress;
    card.append(header, progress);
    const id = document.createElement('small');
    id.textContent = job.jobId;
    card.append(id);
    if (job.error) {
      const failure = document.createElement('p');
      failure.className = 'error';
      failure.textContent = `${job.error.code}: ${job.error.message}`;
      card.append(failure);
    }
    for (const output of job.outputs || []) {
      const row = document.createElement('p');
      row.className = 'output';
      row.textContent = `${output.kind} · ${output.name}`;
      card.append(row);
    }
    $('library').prepend(card);
    if (job.status === 'completed') {
      (job.outputs || []).filter(item => item.assetId).forEach(async item => {
        try { card.append(await renderAsset(item)); } catch {}
      });
    }
  }

  async function streamJob(jobId) {
    const response = await api(`/api/media/jobs/${encodeURIComponent(jobId)}/events`);
    if (!response.body) throw new Error('Streaming não está disponível neste navegador.');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let pending = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      const records = pending.split('\n\n');
      pending = records.pop() || '';
      for (const record of records) {
        const line = record.split('\n').find(item => item.startsWith('data:'));
        if (!line) continue;
        const job = JSON.parse(line.slice(5).trim());
        if (job.status === 'completed' || job.status === 'failed') return job;
      }
    }
  }

  async function createJob(event) {
    event.preventDefault();
    if (!token) return message('job-message', 'Conecte-se ao núcleo antes de enviar.', true);
    $('submit').disabled = true;
    try {
      const audioFile = $('audio-file').files[0];
      const imageFile = $('image-file').files[0];
      let music;
      if (audioFile) {
        message('job-message', 'Enviando áudio…');
        const asset = await upload(audioFile, 'audio');
        music = { mode: 'audio', audioAssetId: asset.assetId };
      } else {
        music = { mode: $('music-mode').value };
        const prompt = $('music-prompt').value.trim();
        const lyrics = $('lyrics').value.trim();
        if (prompt) music.prompt = prompt;
        if (lyrics) music.lyrics = lyrics;
      }
      let character = { mode: 'none' };
      if (imageFile) {
        message('job-message', 'Enviando imagem do personagem…');
        const asset = await upload(imageFile, 'image');
        character = { mode: 'upload', imageAssetId: asset.assetId };
      } else if ($('character-prompt').value.trim()) {
        character = { mode: 'generate', prompt: $('character-prompt').value.trim() };
      }
      const request = { music, character };
      if ($('video-mode').value) {
        request.video = { mode: $('video-mode').value };
        if ($('video-prompt').value.trim()) request.video.prompt = $('video-prompt').value.trim();
      }
      message('job-message', 'Enviando job…');
      const response = await api('/api/media/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify(request)
      });
      const job = (await response.json()).data;
      renderJob(job);
      message('job-message', `Job ${job.jobId} criado. Acompanhando execução.`);
      const finalJob = await streamJob(job.jobId);
      if (finalJob) message('job-message', finalJob.status === 'completed' ? 'Workflow concluído.' : 'Workflow encerrado com falha.', finalJob.status === 'failed');
      await refreshLibrary();
    } catch (error) {
      message('job-message', error.message, true);
    } finally {
      $('submit').disabled = false;
    }
  }

  async function refreshLibrary() {
    if (!token) return;
    clearPreviews();
    const [jobsResponse, assetsResponse] = await Promise.all([
      api('/api/media/library'),
      api('/api/media/assets')
    ]);
    const [jobs, assets] = await Promise.all([jobsResponse.json(), assetsResponse.json()]);
    const root = $('library');
    root.replaceChildren();
    if (!jobs.data.length && !assets.data.length) {
      const empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = 'Nenhuma produção ou asset encontrado.';
      root.append(empty);
      return;
    }
    for (const job of jobs.data) renderJob(job);
    for (const asset of assets.data) {
      const card = document.createElement('article');
      card.className = 'job';
      const title = document.createElement('strong');
      title.textContent = `${asset.kind} · ${asset.name}`;
      const detail = document.createElement('small');
      detail.textContent = `${Math.ceil(asset.sizeBytes / 1024)} KiB · SHA-256 ${asset.sha256.slice(0, 12)}…`;
      card.append(title, detail);
      try { card.append(await renderAsset(asset)); } catch {}
      root.append(card);
    }
  }

  $('connect').addEventListener('click', connect);
  $('job-form').addEventListener('submit', createJob);
  $('refresh').addEventListener('click', () => refreshLibrary().catch(error => message('auth-message', error.message, true)));
  $('audio-file').addEventListener('change', () => {
    if ($('audio-file').files[0]) $('music-mode').value = 'audio';
  });
  message('auth-message', 'Informe o token configurado no processo da Media API.');
})();
