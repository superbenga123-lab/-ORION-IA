'use strict';

const OPERATIONS = Object.freeze({
  'GET /health': true,
  'GET /tools': true,
  'POST /tools': true,
  'GET /v1/models': true,
  'POST /v1/chat/completions': true
});

class LocalServerError extends Error {
  constructor(message, code = 'LOCAL_SERVER_ERROR', status = null) {
    super(message);
    this.name = 'LocalServerError';
    this.code = code;
    this.status = status;
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value));
}

class LocalServerClient {
  constructor({ baseUrl, getToken, fetchImpl = globalThis.fetch, maxRequestBytes = 1024 * 1024,
    maxResponseBytes = 8 * 1024 * 1024 } = {}) {
    if (typeof baseUrl !== 'string' || !baseUrl.startsWith('http://127.0.0.1:')) {
      throw new TypeError('O cliente HTTP local exige uma URL loopback IPv4.');
    }
    if (typeof getToken !== 'function' || typeof fetchImpl !== 'function') {
      throw new TypeError('Dependencias do cliente HTTP local invalidas.');
    }
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.getToken = getToken;
    this.fetch = fetchImpl;
    this.maxRequestBytes = maxRequestBytes;
    this.maxResponseBytes = maxResponseBytes;
  }

  _sanitize(message, token) {
    let output = String(message || 'Falha na comunicacao com o servidor local.');
    if (token) output = output.split(token).join('[REDACTED]');
    return output.slice(0, 1000);
  }

  async _readResponse(response, token) {
    const declared = Number(response.headers.get('content-length') || 0);
    if (Number.isFinite(declared) && declared > this.maxResponseBytes) {
      throw new LocalServerError('Resposta do servidor local excede o limite permitido.', 'RESPONSE_TOO_LARGE', response.status);
    }
    if (!response.body) return '';
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > this.maxResponseBytes) {
          await reader.cancel();
          throw new LocalServerError('Resposta do servidor local excede o limite permitido.', 'RESPONSE_TOO_LARGE', response.status);
        }
        chunks.push(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  async _consumeSse(response, { token, onEvent, signal }) {
    if (!response.body || typeof response.body.getReader !== 'function') {
      throw new LocalServerError('O servidor local nao retornou um stream SSE valido.', 'PROTOCOL_ERROR', response.status);
    }
    const declared = Number(response.headers.get('content-length') || 0);
    if (Number.isFinite(declared) && declared > this.maxResponseBytes) {
      throw new LocalServerError('Resposta do servidor local excede o limite permitido.', 'RESPONSE_TOO_LARGE', response.status);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const checkAbort = () => {
      if (signal && signal.aborted) {
        throw new LocalServerError('Streaming cancelado pelo solicitante.', 'CANCELLED');
      }
    };
    const emit = event => {
      checkAbort();
      try { onEvent(event); } catch {}
      checkAbort();
    };
    let buffer = '';
    let total = 0;
    let started = false;
    let sawDone = false;
    let finishReason = null;
    let usage = null;
    let finalMessage = null;
    let collected = '';
    let deltaCount = 0;
    const streamedToolCalls = [];

    const processBlock = block => {
      checkAbort();
      const text = String(block || '').trim();
      if (!text) return;
      const dataLines = text.split('\n')
        .filter(line => line.startsWith('data:'))
        .map(line => line.slice(5).trimStart());
      if (!dataLines.length) return;
      const payloadText = dataLines.join('\n').trim();
      if (!payloadText) return;
      if (payloadText === '[DONE]') {
        sawDone = true;
        return;
      }
      let data;
      try { data = JSON.parse(payloadText); } catch {
        throw new LocalServerError('Evento SSE invalido recebido do servidor local.', 'PROTOCOL_ERROR', response.status);
      }
      if (!data || typeof data !== 'object') {
        throw new LocalServerError('Evento SSE invalido recebido do servidor local.', 'PROTOCOL_ERROR', response.status);
      }
      if (!started) {
        started = true;
        emit({ type: 'start', model: typeof data.model === 'string' ? data.model : null });
      }
      if (data.usage && typeof data.usage === 'object') usage = data.usage;
      const choice = Array.isArray(data.choices) ? data.choices[0] : null;
      if (!choice) return;
      const delta = choice.delta && typeof choice.delta === 'object' ? choice.delta : null;
      const content = delta && typeof delta.content === 'string' ? delta.content : null;
      if (content) {
        deltaCount += 1;
        collected += content;
        emit({ type: 'delta', content, index: deltaCount });
      }
      if (delta && Array.isArray(delta.tool_calls) && delta.tool_calls.length) {
        streamedToolCalls.push(...delta.tool_calls);
      }
      const message = choice.message && typeof choice.message === 'object' ? choice.message : null;
      if (message) {
        finalMessage = message;
        if (Array.isArray(message.tool_calls) && message.tool_calls.length && !streamedToolCalls.length) {
          streamedToolCalls.push(...message.tool_calls);
        }
        if (message.content && deltaCount === 0) {
          deltaCount += 1;
          collected = message.content;
          emit({ type: 'delta', content: message.content, index: deltaCount });
        }
      }
      if (typeof choice.finish_reason === 'string' && choice.finish_reason) {
        finishReason = choice.finish_reason;
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        checkAbort();
        if (done) break;
        total += value ? value.length : 0;
        if (total > this.maxResponseBytes) {
          try { await reader.cancel(); } catch {}
          throw new LocalServerError('Resposta do servidor local excede o limite permitido.', 'RESPONSE_TOO_LARGE', response.status);
        }
        buffer += decoder.decode(value, { stream: true });
        buffer = buffer.replace(/\r\n/g, '\n');
        let separator;
        while ((separator = buffer.indexOf('\n\n')) !== -1) {
          const block = buffer.slice(0, separator);
          buffer = buffer.slice(separator + 2);
          processBlock(block);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) processBlock(buffer);
      if (signal && signal.aborted) {
        throw new LocalServerError('Streaming cancelado pelo solicitante.', 'CANCELLED');
      }
      if (!sawDone) {
        throw new LocalServerError('Stream encerrado sem conclusao explicita.', 'STREAM_INCOMPLETE');
      }
      const result = {
        content: collected,
        finishReason,
        usage,
        message: finalMessage || (streamedToolCalls.length
          ? { role: 'assistant', content: collected, tool_calls: streamedToolCalls }
          : null),
        toolCalls: streamedToolCalls,
        deltaCount,
        completed: true
      };
      emit({ type: 'finish', finishReason, usage, deltaCount });
      emit({ type: 'done' });
      return result;
    } finally {
      try { reader.releaseLock(); } catch {}
    }
  }

  async chatStream(payload, { onEvent = () => {}, timeoutMs = 240000, signal = null } = {}) {
    const pathname = '/v1/chat/completions';
    if (!OPERATIONS['POST ' + pathname] || typeof onEvent !== 'function') {
      throw new LocalServerError('Operacao HTTP local nao autorizada.', 'OPERATION_NOT_ALLOWED');
    }
    const token = this.getToken();
    if (typeof token !== 'string' || token.length < 32) {
      throw new LocalServerError('Autenticacao do servidor local indisponivel.', 'TOKEN_UNAVAILABLE');
    }
    if (!isPlainObject(payload)) {
      throw new LocalServerError('Payload HTTP local invalido.', 'INVALID_PAYLOAD');
    }
    const serialized = JSON.stringify({ ...payload, stream: true });
    if (Buffer.byteLength(serialized) > this.maxRequestBytes) {
      throw new LocalServerError('Payload HTTP local excede o limite permitido.', 'REQUEST_TOO_LARGE');
    }

    const controller = new AbortController();
    const forwardAbort = () => controller.abort();
    if (signal && typeof signal.addEventListener === 'function') {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', forwardAbort, { once: true });
    }
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let normalizedError = null;
    try {
      const response = await this.fetch(this.baseUrl + pathname, {
        method: 'POST',
        headers: {
          Accept: 'text/event-stream',
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token
        },
        body: serialized,
        redirect: 'error',
        signal: controller.signal
      });
      if (!response.ok) {
        const text = await this._readResponse(response, token);
        let data = {};
        try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
        const message = data?.error?.message || data?.error || data?.message || ('HTTP ' + response.status);
        throw new LocalServerError(this._sanitize(message, token), 'HTTP_ERROR', response.status);
      }
      return await this._consumeSse(response, { token, onEvent, signal });
    } catch (error) {
      if (error instanceof LocalServerError) normalizedError = error;
      else if (signal && signal.aborted) normalizedError = new LocalServerError('Streaming cancelado pelo solicitante.', 'CANCELLED');
      else if (error && error.name === 'AbortError') normalizedError = new LocalServerError('Tempo limite no streaming do servidor local.', 'TIMEOUT');
      else normalizedError = new LocalServerError(this._sanitize(error?.message, token), 'NETWORK_ERROR');
      try { onEvent({ type: 'error', code: normalizedError.code, message: normalizedError.message }); } catch {}
      throw normalizedError;
    } finally {
      clearTimeout(timer);
      if (signal && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', forwardAbort);
      }
    }
  }

  async request(pathname, { method = 'GET', body, timeoutMs = 8000 } = {}) {
    if (typeof pathname !== 'string' || !OPERATIONS[method + ' ' + pathname]) {
      throw new LocalServerError('Operacao HTTP local nao autorizada.', 'OPERATION_NOT_ALLOWED');
    }
    const token = this.getToken();
    if (typeof token !== 'string' || token.length < 32) {
      throw new LocalServerError('Autenticacao do servidor local indisponivel.', 'TOKEN_UNAVAILABLE');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let payload;
    try {
      if (body !== undefined) {
        if (!isPlainObject(body)) throw new LocalServerError('Payload HTTP local invalido.', 'INVALID_PAYLOAD');
        payload = JSON.stringify(body);
        if (Buffer.byteLength(payload) > this.maxRequestBytes) {
          throw new LocalServerError('Payload HTTP local excede o limite permitido.', 'REQUEST_TOO_LARGE');
        }
      } else if (method !== 'GET') {
        throw new LocalServerError('Payload HTTP local obrigatorio.', 'INVALID_PAYLOAD');
      }
    } catch (error) {
      clearTimeout(timer);
      throw error;
    }

    try {
      const response = await this.fetch(this.baseUrl + pathname, {
        method,
        headers: {
          Accept: 'application/json',
          ...(payload ? { 'Content-Type': 'application/json' } : {}),
          Authorization: 'Bearer ' + token
        },
        ...(payload ? { body: payload } : {}),
        redirect: 'error',
        signal: controller.signal
      });
      const text = await this._readResponse(response, token);
      let data = {};
      try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
      if (!response.ok) {
        const message = data?.error?.message || data?.error || data?.message || ('HTTP ' + response.status);
        throw new LocalServerError(this._sanitize(message, token), 'HTTP_ERROR', response.status);
      }
      return data;
    } catch (error) {
      if (error instanceof LocalServerError) throw error;
      if (error && error.name === 'AbortError') {
        throw new LocalServerError('Tempo limite na comunicacao com o servidor local.', 'TIMEOUT');
      }
      throw new LocalServerError(this._sanitize(error?.message, token), 'NETWORK_ERROR');
    } finally {
      clearTimeout(timer);
    }
  }

  health() {
    return this.request('/health', { timeoutMs: 2500 });
  }

  listTools() {
    return this.request('/tools', { timeoutMs: 10000 });
  }

  callTool(tool, params) {
    return this.request('/tools', { method: 'POST', body: { tool, params }, timeoutMs: 60000 });
  }

  listModels() {
    return this.request('/v1/models', { timeoutMs: 5000 });
  }

  chat(payload) {
    return this.request('/v1/chat/completions', { method: 'POST', body: payload, timeoutMs: 240000 });
  }
}

module.exports = { LocalServerClient, LocalServerError, OPERATIONS };
