'use strict';

// Registro IPC do Media Core.
//
// O registrador recebe `ipcMain` e o verificador de confianca por injecao para
// poder ser testado sem Electron. Nenhum canal devolve credencial, caminho
// absoluto do sistema ou objeto interno de servico: apenas o envelope
// { ok, data } ou { ok, error: { code, message } }.

const CHANNEL_PREFIX = 'orion:media:';

const CORE_CHANNELS = Object.freeze([
  'core.status',
  'project.create',
  'project.list',
  'project.get',
  'project.update',
  'project.archive',
  'job.create',
  'job.list',
  'job.get',
  'job.cancel',
  'job.retry',
  'job.stats'
]);

// Pipeline de producao local (assets, analise, storyboard, timeline, render).
const PIPELINE_CHANNELS = Object.freeze([
  'assets.import',
  'assets.list',
  'assets.get',
  'assets.verify',
  'assets.trash',
  'assets.restore',
  'assets.stats',
  'analysis.run',
  'analysis.get',
  'storyboard.plan',
  'storyboard.get',
  'lipsync.plan',
  'lipsync.get',
  'timeline.build',
  'timeline.get',
  'timeline.srt',
  'render.start',
  'render.result',
  'sceneMedia.attach',
  'sceneMedia.get',
  'production.run',
  'production.status',
  'engines.status'
]);

const ALLOWED_CHANNELS = Object.freeze([...CORE_CHANNELS, ...PIPELINE_CHANNELS]);

function createIpcRegistrar(options = {}) {
  const ipcMain = options.ipcMain;
  const mediaCore = options.mediaCore;
  if (!ipcMain || typeof ipcMain.handle !== 'function') {
    throw new TypeError('media-ipc: ipcMain.handle e obrigatorio');
  }
  if (!mediaCore || typeof mediaCore.dispatch !== 'function') {
    throw new TypeError('media-ipc: mediaCore.dispatch e obrigatorio');
  }
  const assertTrusted = typeof options.assertTrusted === 'function'
    ? options.assertTrusted
    : () => true;
  const logger = typeof options.logger === 'function' ? options.logger : () => {};
  const registered = [];

  for (const name of ALLOWED_CHANNELS) {
    const channel = CHANNEL_PREFIX + name.replace(/\./g, ':');
    ipcMain.handle(channel, async (event, payload) => {
      assertTrusted(event);
      // Canais de producao devolvem promessa; canais de projeto sao sincronos.
      const result = await mediaCore.dispatch(name, payload);
      if (!result || typeof result.ok !== 'boolean') {
        logger('media-ipc: resposta invalida em ' + channel);
        return { ok: false, error: { code: 'MEDIA_ERROR', message: 'Falha interna do subsistema de midia.' } };
      }
      return result;
    });
    registered.push(channel);
  }

  return Object.freeze({
    channels: registered,
    publish(event) {
      // Eventos sao entregues pelo main por webContents.send, fora deste modulo.
      return event;
    }
  });
}

module.exports = { createIpcRegistrar, ALLOWED_CHANNELS, CORE_CHANNELS, PIPELINE_CHANNELS, CHANNEL_PREFIX };
