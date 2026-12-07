'use strict';

const path = require('node:path');
const { MediaJobStore } = require('../05-APLICACAO/services/media-job-store.cjs');
const { MediaAssetStore } = require('../05-APLICACAO/services/media-asset-store.cjs');
const { createMediaProvidersAdapter } = require('../05-APLICACAO/services/media-providers-adapter.cjs');
const { MediaPipelineOrchestrator } = require('../05-APLICACAO/services/media-pipeline-orchestrator.cjs');
const { createMediaApiServer } = require('./media-api-server.cjs');

function listFromEnv(value) {
  return String(value || '').split(',').map((item) => item.trim()).filter(Boolean);
}

function createMediaRuntime(options = {}) {
  const dataDir = path.resolve(options.dataDir || process.env.MEDIA_DATA_DIR || path.join(process.cwd(), '.orion', 'media'));
  const jobStore = options.jobStore || new MediaJobStore({ file: path.join(dataDir, 'jobs.json') });
  const assetStore = options.assetStore || new MediaAssetStore({ root: path.join(dataDir, 'assets') });
  const providers = options.providers || createMediaProvidersAdapter({ providers: {} });
  const orchestrator = options.orchestrator || new MediaPipelineOrchestrator({ jobStore, assetStore, providers });
  const api = createMediaApiServer({
    orchestrator,
    assetStore,
    token: options.token || process.env.MEDIA_API_TOKEN,
    host: options.host || process.env.MEDIA_API_HOST || '127.0.0.1',
    port: options.port === undefined ? Number(process.env.MEDIA_API_PORT || 8787) : options.port,
    allowedOrigins: options.allowedOrigins || listFromEnv(process.env.MEDIA_ALLOWED_ORIGINS),
    allowRemote: options.allowRemote === true || process.env.MEDIA_API_ALLOW_REMOTE === 'true',
    logger: options.logger
  });
  return { dataDir, jobStore, assetStore, providers, orchestrator, api };
}

async function startMediaRuntime(options = {}) {
  const runtime = createMediaRuntime(options);
  const recovery = await runtime.orchestrator.recover();
  const address = await runtime.api.listen();
  return { ...runtime, address, recovery };
}

if (require.main === module) {
  startMediaRuntime().then((runtime) => {
    process.stdout.write(`ORION Media API ativa em ${runtime.address.address}:${runtime.address.port}\n`);
    process.stdout.write(`Recuperação: ${runtime.recovery.queued} jobs retomados; ${runtime.recovery.interrupted} jobs interrompidos foram marcados para nova tentativa.\n`);
    const shutdown = async () => {
      try {
        await runtime.api.close();
        process.exitCode = 0;
      } catch {
        process.exitCode = 1;
      }
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  }).catch((error) => {
    process.stderr.write(`Falha ao iniciar ORION Media API: ${String(error.message || error)}\n`);
    process.exitCode = 1;
  });
}

module.exports = { createMediaRuntime, startMediaRuntime };
