'use strict';

const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');

const MAX_JSON_BYTES = 1024 * 1024;
const MAX_UPLOAD_BYTES = 32 * 1024 * 1024;
const ALLOWED_UPLOAD_MIME = new Set(['audio/mpeg', 'audio/wav', 'audio/x-wav', 'image/png', 'image/jpeg', 'image/webp']);
const STUDIO_FILES = Object.freeze({
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/studio': ['index.html', 'text/html; charset=utf-8'],
  '/studio/': ['index.html', 'text/html; charset=utf-8'],
  '/studio/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/studio/styles.css': ['styles.css', 'text/css; charset=utf-8']
});
const STUDIO_ROOT = path.join(__dirname, 'studio-web');

class MediaApiError extends Error {
  constructor(message, code, status = 400) {
    super(message);
    this.name = 'MediaApiError';
    this.code = code;
    this.status = status;
  }
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left), 'utf8');
  const b = Buffer.from(String(right), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function createStaticTokenAuthenticator(token) {
  if (typeof token !== 'string' || token.length < 32) {
    throw new TypeError('MEDIA_API_TOKEN deve conter ao menos 32 caracteres.');
  }
  return async (request) => {
    const header = request.headers.authorization;
    const match = typeof header === 'string' ? /^Bearer\s+([^\s]+)$/i.exec(header) : null;
    if (!match || !safeEqual(match[1], token)) {
      throw new MediaApiError('Autenticação necessária.', 'UNAUTHENTICATED', 401);
    }
    return { ownerId: 'local-operator', tenantId: 'local' };
  };
}

function isLoopback(host) {
  return host === '127.0.0.1' || host === '::1' || host === 'localhost';
}

function json(response, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  });
  response.end(body);
}

async function readBody(request, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new MediaApiError('Corpo da requisição excede o limite.', 'PAYLOAD_TOO_LARGE', 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function readJson(request) {
  const contentType = String(request.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') throw new MediaApiError('Content-Type deve ser application/json.', 'UNSUPPORTED_MEDIA_TYPE', 415);
  const body = await readBody(request, MAX_JSON_BYTES);
  try {
    const value = JSON.parse(body.toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('JSON root must be an object');
    return value;
  } catch {
    throw new MediaApiError('JSON inválido.', 'INVALID_JSON', 400);
  }
}

function publicAsset(asset) {
  if (!asset) return null;
  const { filePath, ownerId, ...result } = asset;
  return result;
}

async function serveStudioFile(response, pathname) {
  const entry = STUDIO_FILES[pathname];
  if (!entry) return false;
  const [filename, contentType] = entry;
  const file = path.join(STUDIO_ROOT, filename);
  const body = await fs.readFile(file);
  response.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
  });
  response.end(body);
  return true;
}

function createMediaApiServer(options = {}) {
  if (!options.orchestrator || !['submit', 'getJob', 'listJobs', 'subscribe'].every(method => typeof options.orchestrator[method] === 'function')) {
    throw new TypeError('Media API exige um orquestrador compatível.');
  }
  if (!options.assetStore || typeof options.assetStore.saveBuffer !== 'function') {
    throw new TypeError('Media API exige um armazenamento de assets compatível.');
  }
  const token = options.token || process.env.MEDIA_API_TOKEN;
  const authenticate = options.authenticate || createStaticTokenAuthenticator(token);
  const host = options.host || process.env.MEDIA_API_HOST || '127.0.0.1';
  const port = options.port === undefined ? Number(process.env.MEDIA_API_PORT || 8787) : Number(options.port);
  const allowedOrigins = new Set(options.allowedOrigins || []);
  const allowRemote = options.allowRemote === true;
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new TypeError('Porta da Media API inválida.');
  if (!isLoopback(host) && (!allowRemote || typeof options.authenticate !== 'function')) {
    throw new TypeError('Bind remoto exige allowRemote explícito e autenticação de produção injetada; TLS deve terminar em proxy confiável.');
  }
  if ([...allowedOrigins].some(origin => origin === '*' || typeof origin !== 'string' || !/^https?:\/\//.test(origin))) {
    throw new TypeError('MEDIA_ALLOWED_ORIGINS deve conter origens HTTP(S) explícitas; wildcard não é permitido.');
  }
  const logger = typeof options.logger === 'function' ? options.logger : () => {};

  const server = http.createServer(async (request, response) => {
    const requestId = crypto.randomUUID();
    const origin = request.headers.origin;
    if (origin) {
      // Requisições same-origin do próprio estúdio local são permitidas sem
      // exigir que o usuário descubra a porta (inclusive quando ela é 0/teste).
      // Origens externas continuam sujeitas à allowlist exata.
      const sameOriginLoopback = isLoopback(host) && origin === `http://${request.headers.host}`;
      if (!allowedOrigins.has(origin) && !sameOriginLoopback) {
        json(response, 403, { error: { code: 'ORIGIN_NOT_ALLOWED', message: 'Origem não autorizada.', requestId } });
        return;
      }
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Vary', 'Origin');
      response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Idempotency-Key, X-Asset-Kind, X-File-Name');
      response.setHeader('Access-Control-Max-Age', '600');
    }
    if (request.method === 'OPTIONS') {
      response.writeHead(204, { 'Cache-Control': 'no-store' });
      response.end();
      return;
    }

    let url;
    try { url = new URL(request.url, 'http://localhost'); }
    catch { json(response, 400, { error: { code: 'INVALID_URL', message: 'URL inválida.', requestId } }); return; }

    try {
      if (request.method === 'GET' && await serveStudioFile(response, url.pathname)) return;

      if (request.method === 'GET' && url.pathname === '/api/health') {
        json(response, 200, { status: 'ok', service: 'orion-media-api', apiVersion: 1, timestamp: new Date().toISOString() });
        return;
      }

      const principal = await authenticate(request);
      if (!principal || typeof principal.ownerId !== 'string' || !principal.ownerId.trim()) {
        throw new MediaApiError('Autenticação necessária.', 'UNAUTHENTICATED', 401);
      }

      if (request.method === 'POST' && url.pathname === '/api/media/jobs') {
        const payload = await readJson(request);
        const job = await options.orchestrator.submit({
          ownerId: principal.ownerId,
          request: payload,
          idempotencyKey: request.headers['idempotency-key']
        });
        json(response, 202, { data: job, requestId });
        return;
      }

      const jobMatch = /^\/api\/media\/jobs\/([a-zA-Z0-9._-]{8,128})(?:\/(events))?$/.exec(url.pathname);
      if (request.method === 'GET' && jobMatch && jobMatch[2] !== 'events') {
        const job = await options.orchestrator.getJob(jobMatch[1], principal.ownerId);
        if (!job) throw new MediaApiError('Job não encontrado.', 'JOB_NOT_FOUND', 404);
        json(response, 200, { data: job, requestId });
        return;
      }

      if (request.method === 'GET' && jobMatch && jobMatch[2] === 'events') {
        const job = await options.orchestrator.getJob(jobMatch[1], principal.ownerId);
        if (!job) throw new MediaApiError('Job não encontrado.', 'JOB_NOT_FOUND', 404);
        response.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-store',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no',
          'X-Content-Type-Options': 'nosniff'
        });
        let closed = false;
        const finish = () => {
          if (closed) return;
          closed = true;
          clearInterval(heartbeat);
          unsubscribe();
          if (!response.writableEnded) response.end();
        };
        const send = (value) => {
          if (closed || response.writableEnded) return;
          response.write(`event: job\ndata: ${JSON.stringify(value)}\n\n`);
          if (value.status === 'completed' || value.status === 'failed') finish();
        };
        const unsubscribe = options.orchestrator.subscribe(job.jobId, principal.ownerId, send);
        const heartbeat = setInterval(() => {
          if (!closed && !response.writableEnded) response.write(': heartbeat\n\n');
        }, 15000);
        heartbeat.unref?.();
        response.on('close', finish);
        send(job);
        return;
      }

      if (request.method === 'GET' && url.pathname === '/api/media/library') {
        const jobs = await options.orchestrator.listJobs(principal.ownerId, { status: 'completed', limit: 100 });
        json(response, 200, { data: jobs, requestId });
        return;
      }

      if (request.method === 'GET' && url.pathname === '/api/media/assets') {
        const assets = typeof options.assetStore.list === 'function'
          ? await options.assetStore.list(principal.ownerId, 100) : [];
        json(response, 200, { data: assets.map(publicAsset), requestId });
        return;
      }

      const assetContentMatch = /^\/api\/media\/assets\/([a-f0-9-]{36})\/content$/i.exec(url.pathname);
      if (request.method === 'GET' && assetContentMatch) {
        if (typeof options.assetStore.readBuffer !== 'function') {
          throw new MediaApiError('Leitura de mídia indisponível.', 'MEDIA_ASSET_READ_UNAVAILABLE', 503);
        }
        const found = await options.assetStore.readBuffer(assetContentMatch[1], principal.ownerId);
        if (!found) throw new MediaApiError('Asset não encontrado.', 'ASSET_NOT_FOUND', 404);
        const responseBody = found.buffer;
        response.writeHead(200, {
          'Content-Type': found.asset.mimeType,
          'Content-Length': responseBody.length,
          'Content-Disposition': 'inline',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
          'Cross-Origin-Resource-Policy': 'same-origin'
        });
        response.end(responseBody);
        return;
      }

      if (request.method === 'POST' && url.pathname === '/api/media/upload') {
        const kind = request.headers['x-asset-kind'];
        let filename = request.headers['x-file-name'];
        try { filename = typeof filename === 'string' ? decodeURIComponent(filename) : filename; }
        catch { throw new MediaApiError('Nome de arquivo inválido.', 'INVALID_FILENAME', 400); }
        const mimeType = String(request.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        if (!['audio', 'image'].includes(kind) || !ALLOWED_UPLOAD_MIME.has(mimeType)) {
          throw new MediaApiError('Categoria ou MIME type de upload não permitido.', 'UNSUPPORTED_MEDIA_TYPE', 415);
        }
        const buffer = await readBody(request, MAX_UPLOAD_BYTES);
        const asset = await options.assetStore.saveBuffer({ ownerId: principal.ownerId, kind, filename, mimeType, buffer });
        json(response, 201, { data: publicAsset(asset), requestId });
        return;
      }

      throw new MediaApiError('Rota não encontrada.', 'ROUTE_NOT_FOUND', 404);
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : 500;
      const code = typeof error?.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'INTERNAL_ERROR';
      const message = status >= 500 ? 'Falha interna ao processar a solicitação.' : String(error.message || 'Solicitação inválida.').slice(0, 300);
      if (status >= 500) logger({ event: 'media_api_error', requestId, code });
      if (!response.headersSent) json(response, status, { error: { code, message, requestId } });
      else response.end();
    }
  });

  return {
    server,
    listen() {
      return new Promise((resolve, reject) => {
        const onError = error => { server.off('listening', onListening); reject(error); };
        const onListening = () => { server.off('error', onError); resolve(server.address()); };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, host);
      });
    },
    close() {
      return new Promise((resolve, reject) => {
        if (!server.listening) return resolve();
        server.close(error => error ? reject(error) : resolve());
      });
    }
  };
}

module.exports = {
  MediaApiError,
  createStaticTokenAuthenticator,
  createMediaApiServer,
  MAX_JSON_BYTES,
  MAX_UPLOAD_BYTES,
  STUDIO_FILES
};
