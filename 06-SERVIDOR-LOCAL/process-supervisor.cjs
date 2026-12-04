'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { LocalServerClient } = require('./http-client.cjs');

class LocalServerSupervisor {
  constructor({ root, serverExe, port = 8081, spawnProcess = spawn, fetchImpl = globalThis.fetch,
    logger = () => {}, onStateChange = () => {}, now = Date.now, readyTimeoutMs = 180000,
    platform = process.platform, spawnSystem = spawn, taskkillPath,
    maxRecoveryAttempts = 3, recoveryDelayMs = 1200, metricsProvider = null } = {}) {
    if (typeof root !== 'string' || !path.isAbsolute(root)) throw new TypeError('Raiz do servidor local invalida.');
    if (typeof serverExe !== 'string' || !path.isAbsolute(serverExe)) throw new TypeError('Executavel do servidor local invalido.');
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new TypeError('Porta do servidor local invalida.');
    this.root = path.resolve(root);
    this.serverExe = serverExe;
    this.port = port;
    this.baseUrl = 'http://127.0.0.1:' + port;
    this.spawnProcess = spawnProcess;
    this.spawnSystem = spawnSystem;
    this.platform = platform;
    this.taskkillPath = taskkillPath || path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
    this.fetch = fetchImpl;
    this.logger = logger;
    this.onStateChange = onStateChange;
    this.now = now;
    this.readyTimeoutMs = readyTimeoutMs;
    this.child = null;
    this.token = null;
    this.modelPath = null;
    this.loadedModelPath = null;
    this.startupPromise = null;
    this.startupModelPath = null;
    this.startupChild = null;
    this.shutdownRequested = false;
    this.cloudSuspended = false;
    this.stopPromise = null;
    this.client = new LocalServerClient({ baseUrl: this.baseUrl, getToken: () => this.token, fetchImpl });
    this.maxRecoveryAttempts = Number.isInteger(maxRecoveryAttempts) && maxRecoveryAttempts > 0 ? maxRecoveryAttempts : 3;
    this.recoveryDelayMs = Number.isFinite(recoveryDelayMs) && recoveryDelayMs >= 0 ? recoveryDelayMs : 1200;
    this.metricsProvider = typeof metricsProvider === 'function' ? metricsProvider : null;
    this.state = 'STOPPED';
    this.lastError = null;
    this.lastHealthError = null;
    this.lastStartAt = null;
    this.lastStopAt = null;
    this.lastCheckAt = null;
    this.startedAt = null;
    this.generation = { active: false, kind: null, startedAt: null, finishedAt: null, outcome: null };
    this.recovery = { attempts: 0, lastReason: null, lastAt: null };
    this.recoveryPromise = null;
    this._recoveryInProgress = false;
    this._intentionalStop = false;
    this._lifecycleGeneration = 0;
  }

  _setState(next, reason = null) {
    this.state = next;
    if (reason !== null || next === 'RUNNING') this.lastError = reason ? String(reason).slice(0, 500) : null;
    try {
      this.onStateChange({
        connected: this.state === 'RUNNING',
        serverOwnedByApp: this._isAlive(this.child),
        state: this.state,
        reason: reason ? String(reason).slice(0, 500) : null
      });
    } catch {}
  }

  _safeError(error) {
    let message = String(error && error.message ? error.message : error || 'erro desconhecido');
    if (this.token) message = message.split(this.token).join('[REDACTED]');
    return message.slice(0, 500);
  }

  _beginGeneration(kind) {
    this.generation = {
      active: true,
      kind,
      startedAt: this.now(),
      finishedAt: null,
      outcome: null
    };
  }

  _endGeneration(outcome) {
    if (!this.generation.active) return;
    this.generation.finishedAt = this.now();
    this.generation.outcome = outcome;
    this.generation.active = false;
  }

  _isAlive(child) {
    return Boolean(child) && child.exitCode == null && child.signalCode == null;
  }

  _log(message) {
    try {
      let text = String(message);
      if (this.token) text = text.split(this.token).join('[REDACTED]');
      this.logger(text);
    } catch {}
  }

  _assertStartAllowed() {
    if (this.shutdownRequested || this.cloudSuspended || this.stopPromise || this.state === 'STOPPING') {
      throw new Error(this.cloudSuspended
        ? 'Servidor local suspenso porque um modelo na nuvem esta ativo.'
        : 'Servidor local em encerramento.');
    }
  }

  _delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async _probeExistingServer() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const response = await this.fetch(this.baseUrl + '/health', {
        redirect: 'error',
        signal: controller.signal
      });
      return { present: true, status: response.status };
    } catch (error) {
      if (error && error.name === 'AbortError') return { present: true, status: null };
      return { present: false, status: null };
    } finally {
      clearTimeout(timer);
    }
  }

  async healthCheck() {
    if (!this.token) return false;
    try {
      const data = await this.client.health();
      return data?.status === 'ok' || data?.status === 'no_slot';
    } catch {
      return false;
    }
  }

  async healthInfo() {
    const checkedAt = this.now();
    this.lastCheckAt = checkedAt;
    const processActive = this._isAlive(this.child);
    let httpAvailable = false;
    if (this.token) {
      try {
        await this.client.health();
        httpAvailable = true;
        this.lastHealthError = null;
      } catch (error) {
        this.lastHealthError = this._safeError(error);
      }
    }
    let metrics = null;
    if (this.metricsProvider) {
      try { metrics = await this.metricsProvider(this.child); } catch (error) {
        metrics = { error: this._safeError(error) };
      }
    }
    const modelLoaded = Boolean(this.loadedModelPath) && processActive && httpAvailable;
    return {
      state: this.state,
      processActive,
      pid: processActive ? this.child.pid : null,
      port: this.port,
      bindAddress: '127.0.0.1',
      uptimeMs: processActive && this.startedAt ? Math.max(0, checkedAt - this.startedAt) : 0,
      httpAvailable,
      modelPath: this.modelPath,
      loadedModelPath: this.loadedModelPath,
      modelLoaded,
      inferenceReady: modelLoaded && this.state === 'RUNNING',
      generation: { ...this.generation },
      lastError: this.lastError,
      lastHealthError: this.lastHealthError,
      lastStartAt: this.lastStartAt,
      lastStopAt: this.lastStopAt,
      lastCheckAt: this.lastCheckAt,
      recovery: { ...this.recovery },
      metrics: metrics || {
        memoryMb: null,
        cpuPercent: null,
        gpu: null,
        reason: 'Metrica nao exposta pelo supervisor; nenhum valor e inventado.'
      }
    };
  }

  async _waitForReady(validateReady, child = this.child) {
    const started = this.now();
    while (this.now() - started < this.readyTimeoutMs) {
      this._assertStartAllowed();
      if (this.child !== child || !this._isAlive(child)) {
        throw new Error('O llama-server encerrou durante a inicializacao.');
      }
      if (await this.healthCheck()) {
        this._assertStartAllowed();
        const ready = typeof validateReady !== 'function' || await validateReady();
        this._assertStartAllowed();
        if (this.child !== child || !this._isAlive(child)) {
          throw new Error('O llama-server encerrou durante a inicializacao.');
        }
        if (ready) return;
      }
      await this._delay(1200);
    }
    throw new Error('Tempo limite ao iniciar o servidor local.');
  }

  _attachChildEvents(child) {
    child.stdout.on('data', chunk => this._log('[stdout] ' + chunk.toString()));
    child.stderr.on('data', chunk => this._log('[stderr] ' + chunk.toString()));
    child.once('error', error => {
      this._log('Erro ao iniciar llama-server: ' + error.message);
    });
    child.once('exit', (code, signal) => {
      this._log('llama-server encerrado. code=' + code + ', signal=' + signal);
      if (this.child !== child) return;
      const intentional = this._intentionalStop || this.shutdownRequested || this.cloudSuspended ||
        this.state === 'RECOVERING' || this.state === 'STOPPING';
      this.child = null;
      this.token = null;
      this.modelPath = null;
      this.loadedModelPath = null;
      this.startedAt = null;
      this.lastStopAt = this.now();
      this._endGeneration('interrupted');
      this._setState(intentional ? 'STOPPED' : 'FAILED',
        intentional ? null : 'O llama-server encerrou inesperadamente.');
    });
  }

  async connect(modelPath, { validateReady } = {}) {
    this._assertStartAllowed();
    if (this.startupPromise) {
      if (this.startupModelPath && this.startupModelPath !== modelPath) {
        throw new Error('Ja existe uma inicializacao de outro modelo em andamento. Aguarde a conclusao antes de trocar de modelo.');
      }
      return this.startupPromise;
    }
    if (!this._recoveryInProgress && (this.state === 'STARTING' || this.state === 'RECOVERING')) {
      throw new Error('Ja existe inicializacao ou recuperacao em andamento neste supervisor.');
    }

    this.lastError = null;
    this._setState('STARTING');
    this.startupModelPath = modelPath;
    this.startupChild = null;
    this.startupPromise = (async () => {
      if (typeof modelPath !== 'string' || !path.isAbsolute(modelPath) || !fs.existsSync(modelPath)) {
        throw new Error('Modelo do servidor local invalido ou indisponivel.');
      }

      if (this._isAlive(this.child)) {
        const activeChild = this.child;
        const activePath = this.loadedModelPath || this.modelPath;
        if (activePath && activePath !== modelPath) {
          throw new Error('O servidor local ja esta executando outro modelo. Encerre-o antes de iniciar ' + path.basename(modelPath) + '.');
        }
        this.modelPath = modelPath;
        this.startupChild = activeChild;
        await this._waitForReady(validateReady, activeChild);
        this._assertStartAllowed();
        if (this.child !== activeChild || !this._isAlive(activeChild)) {
          throw new Error('O llama-server encerrou durante a inicializacao.');
        }
        this.loadedModelPath = modelPath;
        if (!this.startedAt) this.startedAt = this.now();
        this.lastStartAt = this.startedAt;
        this._setState('RUNNING');
        return { connected: true, attached: true, modelPath };
      }

      this.modelPath = modelPath;
      const existing = await this._probeExistingServer();
      this._assertStartAllowed();
      if (existing.present) {
        throw new Error('Ja existe um servidor na porta ' + this.port + ' sem autenticacao ORION conhecida. Por seguranca, ele nao sera utilizado nem encerrado.');
      }

      this._assertStartAllowed();
      this.token = crypto.randomBytes(32).toString('hex');
      const args = [
        '-m', modelPath,
        '--host', '127.0.0.1',
        '--port', String(this.port),
        '--ctx-size', '8192',
        '--parallel', '1',
        '--threads', '8',
        '--n-gpu-layers', '0',
        '--jinja'
      ];
      this._log('Iniciando llama-server: ' + this.serverExe);
      const child = this.spawnProcess(this.serverExe, args, {
        cwd: path.dirname(this.serverExe),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          LLAMA_API_KEY: this.token
        }
      });
      this.child = child;
      this.startupChild = child;
      this._attachChildEvents(child);
      await this._waitForReady(validateReady, child);
      this._assertStartAllowed();
      if (this.child !== child || !this._isAlive(child)) {
        throw new Error('O llama-server encerrou durante a inicializacao.');
      }
      this.loadedModelPath = modelPath;
      this.startedAt = this.now();
      this.lastStartAt = this.startedAt;
      this._setState('RUNNING');
      return { connected: true, attached: false, modelPath };
    })();

    try {
      return await this.startupPromise;
    } catch (error) {
      const startupChild = this.startupChild;
      if (startupChild && this.child === startupChild && this._isAlive(startupChild)) {
        await this.stopOwned();
      }
      this.token = null;
      this.modelPath = null;
      this.loadedModelPath = null;
      const reason = this._safeError(error);
      if (!this._intentionalStop && !/suspenso|encerramento/i.test(reason)) {
        this._setState('FAILED', reason);
      }
      throw error;
    } finally {
      this.startupPromise = null;
      this.startupModelPath = null;
      this.startupChild = null;
    }
  }

  async waitForStartup() {
    if (!this.startupPromise) return;
    try {
      await this.startupPromise;
    } catch {}
  }

  async status() {
    const health = await this.healthInfo();
    return {
      connected: health.httpAvailable,
      serverOwnedByApp: health.processActive,
      modelPath: health.modelPath,
      loadedModelPath: health.loadedModelPath,
      startingModelPath: this.startupModelPath,
      port: this.port,
      state: health.state,
      health
    };
  }

  listTools() {
    return this.client.listTools();
  }

  callTool(tool, params) {
    return this.client.callTool(tool, params);
  }

  listModels() {
    return this.client.listModels();
  }

  chat(payload) {
    this._beginGeneration('chat');
    return this.client.chat(payload).then(result => {
      this._endGeneration('completed');
      return result;
    }, error => {
      this._endGeneration('error');
      throw error;
    });
  }

  chatStream(payload, options = {}) {
    this._beginGeneration('stream');
    const userOnEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};
    const wrappedOnEvent = event => {
      if (event && event.type === 'finish') this._endGeneration('completed');
      if (event && event.type === 'error') this._endGeneration('error');
      try { userOnEvent(event); } catch {}
    };
    return this.client.chatStream(payload, { ...options, onEvent: wrappedOnEvent })
      .then(result => {
        this._endGeneration('completed');
        return result;
      })
      .catch(error => {
        this._endGeneration('error');
        throw error;
      });
  }

  async recover(modelPath, { validateInference = null, validateReady } = {}) {
    this._assertStartAllowed();
    if (this.recoveryPromise) return this.recoveryPromise;
    if (typeof modelPath !== 'string' || !path.isAbsolute(modelPath) || !fs.existsSync(modelPath)) {
      throw new Error('Modelo do servidor local invalido ou indisponivel.');
    }

    this._recoveryInProgress = true;
    this.recoveryPromise = (async () => {
      this._setState('RECOVERING');
      let lastError = null;
      let generation = this._lifecycleGeneration;
      const assertRecoveryActive = () => {
        this._assertStartAllowed();
        if (generation !== this._lifecycleGeneration) {
          throw new Error('Recuperacao interrompida por encerramento do servidor local.');
        }
      };
      for (let attempt = 1; attempt <= this.maxRecoveryAttempts; attempt += 1) {
        this.recovery.attempts = attempt;
        this.recovery.lastAt = this.now();
        try {
          assertRecoveryActive();
          if (this._isAlive(this.child)) {
            await this.stopOwned();
            generation = this._lifecycleGeneration;
          }
          assertRecoveryActive();
          const connected = await this.connect(modelPath, { validateReady });
          assertRecoveryActive();
          const catalog = await this.client.listModels();
          if (!catalog || typeof catalog !== 'object') {
            throw new Error('O servidor recuperado nao respondeu ao catalogo de modelos.');
          }
          let inference = null;
          if (typeof validateInference === 'function') {
            inference = await validateInference(this);
          }
          assertRecoveryActive();
          this.lastError = null;
          this.recovery.lastReason = null;
          this._setState('RUNNING');
          return {
            recovered: true,
            attempts: attempt,
            modelPath,
            connected,
            catalogResponded: true,
            inferenceValidated: Boolean(inference),
            inference
          };
        } catch (error) {
          lastError = error;
          this.recovery.lastReason = this._safeError(error);
          if (generation !== this._lifecycleGeneration || this.shutdownRequested || this.cloudSuspended) {
            throw error;
          }
          this._setState('FAILED', this.recovery.lastReason);
          if (attempt < this.maxRecoveryAttempts) {
            await this._delay(this.recoveryDelayMs * attempt);
          }
        }
      }
      throw new Error('Falha na recuperacao apos ' + this.maxRecoveryAttempts +
        ' tentativas: ' + this._safeError(lastError));
    })().finally(() => {
      this._recoveryInProgress = false;
      this.recoveryPromise = null;
    });
    return this.recoveryPromise;
  }

  async _waitForExit(child, timeoutMs) {
    if (!this._isAlive(child)) return true;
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

  async _killProcessTree(child) {
    if (this.platform !== 'win32' || !Number.isSafeInteger(child.pid) || !fs.existsSync(this.taskkillPath)) {
      return false;
    }
    return new Promise(resolve => {
      let settled = false;
      let timer = null;
      const finish = value => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(value);
      };
      let killer;
      try {
        killer = this.spawnSystem(this.taskkillPath, ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore'
        });
      } catch {
        finish(false);
        return;
      }
      killer.once('error', () => finish(false));
      killer.once('close', code => finish(code === 0));
      timer = setTimeout(() => {
        try { killer.kill(); } catch {}
        finish(false);
      }, 5000);
    });
  }

  async _stopOwnedInternal() {
    const child = this.child;
    if (!this._isAlive(child)) {
      if (this.child === child) {
        this.child = null;
        this.token = null;
        this.modelPath = null;
        this.loadedModelPath = null;
      }
      if (this.startupChild === child) this.startupChild = null;
      return false;
    }

    let stopped = false;
    if (this.platform === 'win32') {
      await this._killProcessTree(child);
      stopped = await this._waitForExit(child, 5000);
      if (!stopped) {
        try { child.kill(); } catch {}
        stopped = await this._waitForExit(child, 2000);
      }
    } else {
      try { child.kill('SIGTERM'); } catch {}
      stopped = await this._waitForExit(child, 5000);
      if (!stopped) {
        try { child.kill('SIGKILL'); } catch {}
        stopped = await this._waitForExit(child, 2000);
      }
    }

    if (stopped || !this._isAlive(child)) {
      if (this.child === child) {
        this.child = null;
        this.token = null;
        this.modelPath = null;
        this.loadedModelPath = null;
      }
      if (this.startupChild === child) this.startupChild = null;
      return true;
    }
    // Nao descartar a referencia: o chamador precisa ver o processo ainda vivo e falhar fechado.
    return false;
  }

  stopOwned() {
    if (this.stopPromise) return this.stopPromise;
    this._lifecycleGeneration += 1;
    this._intentionalStop = true;
    if (this.state !== 'RECOVERING') this._setState('STOPPING');
    this.stopPromise = this._stopOwnedInternal().finally(() => {
      this.stopPromise = null;
      this._intentionalStop = false;
      if (this.state === 'STOPPING') this._setState('STOPPED');
    });
    return this.stopPromise;
  }

  async suspendForCloud() {
    this.cloudSuspended = true;
    const stopped = await this.stopOwned();
    if (this._isAlive(this.child)) {
      await this.stopOwned();
      if (this._isAlive(this.child)) {
        this.cloudSuspended = false;
        throw new Error('Nao foi possivel encerrar a arvore do llama-server para liberar a RAM.');
      }
    }
    if (this.startupPromise) {
      await Promise.race([
        this.startupPromise.then(() => {}, () => {}),
        this._delay(8000)
      ]);
    }
    if (this._isAlive(this.child)) {
      this.cloudSuspended = false;
      throw new Error('O llama-server voltou a iniciar durante a suspensao para a nuvem.');
    }
    return true;
  }

  resumeLocal() {
    if (this.shutdownRequested) return false;
    this.cloudSuspended = false;
    return true;
  }

  async shutdown() {
    this.shutdownRequested = true;
    return this.stopOwned();
  }
}

module.exports = { LocalServerSupervisor };
