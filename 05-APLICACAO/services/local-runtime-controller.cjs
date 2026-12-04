'use strict';

class LocalRuntimeController {
  constructor({ supervisor, isCloudActive, startLocalServer, logger = () => {}, onChange = () => {} } = {}) {
    if (!supervisor || typeof supervisor.suspendForCloud !== 'function' ||
        typeof supervisor.resumeLocal !== 'function' || typeof supervisor.status !== 'function') {
      throw new TypeError('Supervisor do servidor local invalido.');
    }
    if (typeof isCloudActive !== 'function') throw new TypeError('Verificador de nuvem ativa invalido.');
    if (typeof startLocalServer !== 'function') throw new TypeError('Inicializador do servidor local invalido.');
    this.supervisor = supervisor;
    this.isCloudActive = isCloudActive;
    this.startLocalServer = startLocalServer;
    this.logger = logger;
    this.onChange = onChange;
    this.mode = 'local';
    this.stoppedForCloud = false;
    this.cloudStopping = false;
    this.cloudTransition = null;
    this.lifecycleQueue = Promise.resolve();
    this.shutdownRequested = false;
  }

  getMode() {
    return this.mode;
  }

  isCloudMode() {
    return this.mode === 'cloud';
  }

  isStoppedForCloud() {
    return this.stoppedForCloud;
  }

  isCloudStopping() {
    return this.cloudStopping;
  }

  _emitChange() {
    try { this.onChange(); } catch {}
  }

  _assertRunning() {
    if (this.shutdownRequested) throw new Error('Ciclo de vida em encerramento.');
  }

  requestShutdown() {
    this.shutdownRequested = true;
  }

  runExclusive(operation) {
    if (typeof operation !== 'function') {
      return Promise.reject(new TypeError('Operacao de ciclo de vida invalida.'));
    }
    if (this.shutdownRequested) {
      return Promise.reject(new Error('Ciclo de vida em encerramento.'));
    }
    const run = this.lifecycleQueue.then(() => {
      this._assertRunning();
      return operation();
    });
    this.lifecycleQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  async startAtLaunch() {
    return this.runExclusive(() => {
      // O boot e deliberadamente local-first: mesmo com um estado remoto
      // historico carregado, a inicializacao nunca entra em nuvem automaticamente.
      return this.enterLocalMode({ start: true, fromLaunch: true });
    });
  }

  async enterCloudMode() {
    this._assertRunning();
    if (this.cloudTransition) return this.cloudTransition;
    this.mode = 'cloud';
    this.stoppedForCloud = false;
    this.cloudStopping = true;
    this._emitChange();

    const operation = (async () => {
      const stopped = await this.supervisor.suspendForCloud();
      if (stopped === false) {
        throw new Error('Nao foi possivel confirmar o encerramento do servidor local.');
      }
      this._assertRunning();
      if (!this.isCloudActive()) {
        this.mode = 'local';
        this.stoppedForCloud = false;
        this.cloudStopping = false;
        this.supervisor.resumeLocal();
        const error = new Error('A nuvem foi desativada durante a transicao para nuvem.');
        error.code = 'CLOUD_DEACTIVATED';
        throw error;
      }
      const state = await this.supervisor.status();
      if (state.serverOwnedByApp) {
        throw new Error('O processo do servidor local continua ativo apos a suspensao.');
      }
      if (state.connected && !state.serverOwnedByApp) {
        this.logger('Servidor externo na porta 8081 segue ativo; o ORION nao o encerra por seguranca.');
      }
      this.stoppedForCloud = true;
      this.cloudStopping = false;
      return stopped;
    })();

    this.cloudTransition = operation.catch((error) => {
      this.stoppedForCloud = false;
      this.cloudStopping = false;
      this.mode = this.isCloudActive() ? 'cloud' : 'local';
      if (!this.shutdownRequested) {
        try { this.supervisor.resumeLocal(); } catch {}
      }
      throw error;
    }).finally(() => {
      this.cloudTransition = null;
      this._emitChange();
    });
    return this.cloudTransition;
  }

  async enterLocalMode({ start = true, fromLaunch = false } = {}) {
    this._assertRunning();
    if (this.cloudTransition) {
      try { await this.cloudTransition; } catch {}
    }
    this._assertRunning();
    if (this.isCloudActive() && !fromLaunch) {
      this.mode = 'cloud';
      this.cloudStopping = false;
      this._emitChange();
      const error = new Error('A nuvem foi reativada durante o retorno ao modo local.');
      error.code = 'CLOUD_REACTIVATED';
      throw error;
    }
    this.mode = 'local';
    this.stoppedForCloud = false;
    this.cloudStopping = false;
    this.supervisor.resumeLocal();
    this._emitChange();
    if (!start) return null;
    this._assertRunning();
    return this.startLocalServer();
  }

  async syncWithCloudState() {
    return this.runExclusive(() => {
      if (this.isCloudActive()) {
        if (this.mode === 'cloud' && this.stoppedForCloud) return null;
        return this.enterCloudMode();
      }
      if (this.mode === 'cloud' || this.stoppedForCloud) {
        return this.enterLocalMode({ start: true });
      }
      return null;
    });
  }
}

module.exports = { LocalRuntimeController };
