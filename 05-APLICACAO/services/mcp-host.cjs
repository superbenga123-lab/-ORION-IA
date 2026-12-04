'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');

const PROTOCOL_VERSION = '2025-06-18';
const MAX_LINE_BYTES = 16 * 1024 * 1024;

function redactText(value) {
  let text = String(value === undefined || value === null ? '' : value);
  text = text.replace(/(Bearer\s+)[^\s"']+/gi, '$1[REDACTED]');
  text = text.replace(/\b(nvapi-[A-Za-z0-9._-]+|gsk_[A-Za-z0-9]+|AIza[A-Za-z0-9_-]+)\b/g, '[REDACTED]');
  text = text.replace(/\b(api[_-]?key|token|secret|password|authorization)\s*[:=]\s*([^\s"',;]+)/gi, '$1=[REDACTED]');
  return text.slice(0, 1500);
}

// Etapa 6 — o servidor MCP recebe apenas o minimo necessario do ambiente do
// pai. Nada de ORION_*, LLAMA_API_KEY, tokens ou credenciais e herdado.
const CHILD_ENV_ALLOWLIST = new Set([
  'PATH', 'PATHEXT', 'SystemRoot', 'SystemDrive', 'WINDIR', 'COMSPEC',
  'TEMP', 'TMP', 'TMPDIR', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
  'APPDATA', 'LOCALAPPDATA', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS'
]);
const CHILD_ENV_DENY = /^(?:ORION_|.*(?:API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|ACCESS_KEY|PRIVATE_KEY|AUTH|COOKIE|SESSION))/i;

function buildChildEnv(parentEnv = process.env, extra = {}) {
  const child = {};
  for (const [key, value] of Object.entries(parentEnv || {})) {
    if (value === undefined || value === null) continue;
    if (!CHILD_ENV_ALLOWLIST.has(key) || CHILD_ENV_DENY.test(key)) continue;
    child[key] = value;
  }
  child.ELECTRON_RUN_AS_NODE = '1';
  for (const [key, value] of Object.entries(extra || {})) {
    if (value === undefined || value === null || CHILD_ENV_DENY.test(key)) continue;
    child[key] = value;
  }
  return child;
}

class McpHostError extends Error {
  constructor(message, code = 'MCP_HOST_ERROR') {
    super(message);
    this.name = 'McpHostError';
    this.code = code;
  }
}

class McpHost {
  constructor(options = {}) {
    const {
      entry,
      cwd,
      roots,
      command = process.execPath,
      env = {},
      spawnProcess = spawn,
      spawnSystem = spawn,
      taskkillPath,
      logger = () => {},
      requestTimeoutMs = 30000,
      callTimeoutMs = 120000,
      platform = process.platform,
      onToolsChanged = () => {}
    } = options;

    if (typeof entry !== 'string' || !path.isAbsolute(entry) || !fs.existsSync(entry)) {
      throw new TypeError('Entrada do servidor MCP invalida.');
    }
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd) || !fs.existsSync(cwd)) {
      throw new TypeError('Diretorio de trabalho do servidor MCP invalido.');
    }
    if (!Array.isArray(roots) || roots.length === 0 ||
        roots.some(root => typeof root !== 'string' || !path.isAbsolute(root) || /^[\\/]{2}/.test(root))) {
      throw new TypeError('Escopos do servidor MCP invalidos.');
    }
    if (!Number.isInteger(requestTimeoutMs) || requestTimeoutMs < 1000 ||
        !Number.isInteger(callTimeoutMs) || callTimeoutMs < 1000) {
      throw new TypeError('Tempo limite do servidor MCP invalido.');
    }

    this.entry = entry;
    this.cwd = cwd;
    this.roots = Object.freeze([...roots]);
    this.command = command;
    this.env = env;
    this.spawnProcess = spawnProcess;
    this.spawnSystem = spawnSystem;
    this.taskkillPath = taskkillPath || path.join(
      process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'
    );
    this.logger = logger;
    this.requestTimeoutMs = requestTimeoutMs;
    this.callTimeoutMs = callTimeoutMs;
    this.platform = platform;
    this.onToolsChanged = onToolsChanged;
    this.child = null;
    this.decoder = new StringDecoder('utf8');
    this.buffer = '';
    this.pending = new Map();
    this.nextId = 1;
    this.connected = false;
    this.closing = false;
    this.closePromise = null;
    this.lastExitConfirmed = false;
    this.tools = [];
    this.startPromise = null;
  }

  _log(message) {
    try { this.logger(redactText(message)); } catch {}
  }

  _send(message) {
    const child = this.child;
    if (!child || !child.stdin || child.stdin.destroyed || !child.stdin.writable) {
      throw new McpHostError('Servidor MCP indisponivel para escrita.', 'BROKER_UNAVAILABLE');
    }
    child.stdin.write(JSON.stringify(message) + '\n');
  }

  _rejectPending(error) {
    for (const waiter of this.pending.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    this.pending.clear();
  }

  _request(method, params, timeoutMs = this.requestTimeoutMs) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new McpHostError('Tempo limite ao comunicar com o servidor MCP.', 'BROKER_TIMEOUT'));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this._send({ jsonrpc: '2.0', id, method, params });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  _handleLine(line) {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      this._log('Mensagem JSON invalida recebida do servidor MCP.');
      return;
    }
    if (message && typeof message.id !== 'undefined' && this.pending.has(message.id)) {
      const waiter = this.pending.get(message.id);
      this.pending.delete(message.id);
      clearTimeout(waiter.timer);
      if (message.error) {
        const detail = typeof message.error.message === 'string' ? message.error.message : 'erro desconhecido';
        waiter.reject(new McpHostError('Falha do servidor MCP: ' + redactText(detail), 'MCP_ERROR'));
      } else {
        waiter.resolve(message.result);
      }
      return;
    }
    if (message?.method === 'notifications/tools/list_changed') {
      try { this.onToolsChanged(); } catch {}
    }
  }

  _attach(child) {
    child.stdout.on('data', chunk => {
      this.buffer += this.decoder.write(chunk);
      if (this.buffer.length > MAX_LINE_BYTES) {
        this._failProtocol('Resposta do servidor MCP excedeu o limite permitido.');
        return;
      }
      let index;
      while ((index = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, index).replace(/\r$/, '');
        this.buffer = this.buffer.slice(index + 1);
        this._handleLine(line);
      }
    });
    child.stderr.on('data', chunk => {
      const text = String(chunk).trim();
      if (text) this._log('[mcp] ' + text.slice(0, 2000));
    });
    child.once('error', error => {
      this._log('Erro no processo MCP: ' + error.message);
      this.connected = false;
      this._rejectPending(new McpHostError('Servidor MCP indisponivel.', 'BROKER_UNAVAILABLE'));
    });
    child.once('exit', (code, signal) => {
      this._log('Servidor MCP encerrado. code=' + code + ', signal=' + signal);
      this.connected = false;
      if (this.child === child) this.child = null;
      this._rejectPending(new McpHostError('Servidor MCP encerrou inesperadamente.', 'BROKER_UNAVAILABLE'));
    });
  }

  _failProtocol(message) {
    this._rejectPending(new McpHostError(message, 'MCP_ERROR'));
    const child = this.child;
    if (child && child.exitCode == null && child.signalCode == null) {
      try { child.kill(); } catch {}
    }
  }

  async start() {
    if (this.connected) return this;
    if (this.startPromise) return this.startPromise;
    this.startPromise = this._startInternal();
    try {
      return await this.startPromise;
    } finally {
      this.startPromise = null;
    }
  }

  async _startInternal() {
    if (this.child && this.child.exitCode == null && this.child.signalCode == null) {
      throw new McpHostError('Servidor MCP ja esta em inicializacao.', 'BROKER_UNAVAILABLE');
    }
    this.closing = false;
    this.buffer = '';
    this.decoder = new StringDecoder('utf8');
    const child = this.spawnProcess(this.command, [
      this.entry,
      '--read-only',
      '--confine-roots',
      ...this.roots
    ], {
      cwd: this.cwd,
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: buildChildEnv(process.env, this.env)
    });
    this.child = child;
    this._attach(child);

    try {
      await this._request('initialize', {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'orion-tool-broker', version: '0.2.6' }
      });
      this._send({ jsonrpc: '2.0', method: 'notifications/initialized' });
      const result = await this._request('tools/list', {});
      if (!result || !Array.isArray(result.tools)) {
        throw new McpHostError('Servidor MCP retornou catalogo invalido.', 'MCP_ERROR');
      }
      this.tools = result.tools;
      this.connected = true;
      return this;
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  async listTools() {
    if (!this.connected) throw new McpHostError('Servidor MCP nao esta conectado.', 'BROKER_UNAVAILABLE');
    return this.tools.map(tool => ({ ...tool, inputSchema: tool.inputSchema }));
  }

  async callTool(name, args) {
    if (!this.connected) throw new McpHostError('Servidor MCP nao esta conectado.', 'BROKER_UNAVAILABLE');
    if (typeof name !== 'string' || !name) throw new McpHostError('Ferramenta MCP invalida.', 'MCP_ERROR');
    const result = await this._request('tools/call', {
      name,
      arguments: args && typeof args === 'object' ? args : {}
    }, this.callTimeoutMs);
    const content = Array.isArray(result?.content) ? result.content : [];
    const text = content
      .filter(part => part && part.type === 'text' && typeof part.text === 'string')
      .map(part => part.text)
      .join('\n');
    const fallback = text || (result?.structuredContent !== undefined
      ? JSON.stringify(result.structuredContent)
      : content.length ? JSON.stringify(content) : '');
    if (result?.isError) {
      throw new McpHostError(fallback || 'A ferramenta MCP recusou a consulta.', 'TOOL_ERROR');
    }
    return fallback;
  }

  async _waitForExit(child, timeoutMs) {
    if (!child || child.exitCode != null || child.signalCode != null) return true;
    return new Promise(resolve => {
      let settled = false;
      const finish = value => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        child.off('exit', onExit);
        resolve(value);
      };
      const onExit = () => finish(true);
      const timer = setTimeout(() => finish(false), timeoutMs);
      child.once('exit', onExit);
    });
  }

  async _killTree(child, timeoutMs = 5000) {
    if (this.platform !== 'win32' || !Number.isSafeInteger(child?.pid) || !fs.existsSync(this.taskkillPath)) {
      return false;
    }
    return new Promise(resolve => {
      let settled = false;
      let killer = null;
      let timer = null;
      const onError = () => finish(false);
      const onClose = (code) => finish(code === 0);
      const finish = value => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (killer && typeof killer.off === 'function') {
          killer.off('error', onError);
          killer.off('close', onClose);
        }
        resolve(value);
      };
      try {
        killer = this.spawnSystem(this.taskkillPath, ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore'
        });
      } catch {
        finish(false);
        return;
      }
      killer.once('error', onError);
      killer.once('close', onClose);
      timer = setTimeout(() => {
        try { killer.kill(); } catch {}
        finish(false);
      }, timeoutMs);
    });
  }

  close() {
    if (this.closePromise) return this.closePromise;
    this.closePromise = this._closeInternal();
    const promise = this.closePromise;
    promise.finally(() => { if (this.closePromise === promise) this.closePromise = null; }).catch(() => {});
    return promise;
  }

  async _closeInternal() {
    this.closing = true;
    this.connected = false;
    this._rejectPending(new McpHostError('Servidor MCP encerrado.', 'BROKER_UNAVAILABLE'));
    const child = this.child;
    if (!child || child.exitCode != null || child.signalCode != null) {
      this.lastExitConfirmed = true;
      if (this.child === child) this.child = null;
      this.closing = false;
      return true;
    }
    try { child.stdin.end(); } catch {}
    let exited = await this._waitForExit(child, 1500);
    if (!exited) {
      if (this.platform === 'win32') {
        const killed = await this._killTree(child);
        exited = killed && await this._waitForExit(child, 1500);
      }
      if (!exited) {
        try { child.kill(); } catch {}
        exited = await this._waitForExit(child, 1500);
      }
    }
    if (!exited) {
      try { child.kill('SIGKILL'); } catch {}
      exited = await this._waitForExit(child, 1000);
    }
    const confirmed = exited === true || child.exitCode != null || child.signalCode != null;
    this.lastExitConfirmed = confirmed;
    if (this.child === child) this.child = null;
    this.closing = false;
    return confirmed;
  }

  status() {
    return {
      connected: this.connected,
      roots: [...this.roots],
      toolCount: this.tools.length,
      pid: this.child?.pid || null,
      exited: this.lastExitConfirmed
    };
  }
}

module.exports = { McpHost, McpHostError, PROTOCOL_VERSION, buildChildEnv };
