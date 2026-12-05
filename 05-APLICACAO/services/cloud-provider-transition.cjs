'use strict';

/**
 * Coordena a transicao entre runtime local e provedor remoto.
 *
 * Uma autorizacao remota e preservada somente durante a tentativa atomica
 * de retorno ao runtime local. Se o retorno local for confirmado, ela e
 * revogada. Em rollback, restoreActiveModel exige uma autorizacao ainda valida
 * da sessao atual; este modulo nunca cria nem reconstrui consentimento.
 */
function createCloudProviderTransition(options = {}) {
  const {
    cloudProviderService,
    localRuntimeController,
    isCloudModeActive,
    sanitizeError
  } = options;

  if (!cloudProviderService ||
      typeof cloudProviderService.getActiveSummary !== 'function' ||
      typeof cloudProviderService.useLocalModel !== 'function' ||
      typeof cloudProviderService.restoreActiveModel !== 'function' ||
      typeof cloudProviderService.revokeRemoteAuthorization !== 'function' ||
      !localRuntimeController ||
      typeof localRuntimeController.enterLocalMode !== 'function' ||
      typeof localRuntimeController.enterCloudMode !== 'function' ||
      typeof isCloudModeActive !== 'function') {
    throw new TypeError('Dependencias invalidas para a transicao local/nuvem.');
  }

  const cleanError = typeof sanitizeError === 'function'
    ? sanitizeError
    : (error) => String(error && error.message || error || 'Falha na transicao.');

  function captureCloudSnapshot() {
    if (!isCloudModeActive()) return null;
    const summary = cloudProviderService.getActiveSummary();
    if (!summary ||
        typeof summary.providerId !== 'string' ||
        typeof summary.modelId !== 'string') return null;
    return { providerId: summary.providerId, modelId: summary.modelId };
  }

  async function restoreCloudSnapshot(snapshot) {
    if (!snapshot) return false;

    // restoreActiveModel valida a concessao que continua presente na sessao.
    // Nao ha caminho de restauracao que ignore ou recrie consentimento.
    cloudProviderService.restoreActiveModel(snapshot);
    try {
      await localRuntimeController.enterCloudMode();
      return true;
    } catch (error) {
      // Se o runtime remoto nao puder ser restaurado, falha fechada no local.
      cloudProviderService.useLocalModel();
      throw error;
    }
  }

  async function enterLocalModeTransactional() {
    const snapshot = captureCloudSnapshot();

    try {
      // Preserva a concessao apenas durante a janela de rollback. O modelo ativo
      // e removido do estado persistido antes de iniciar o runtime local.
      cloudProviderService.useLocalModel({ preserveAuthorization: Boolean(snapshot) });
      const result = await localRuntimeController.enterLocalMode();

      // Commit: o runtime local iniciou; nenhuma autorizacao remota anterior
      // deve sobreviver a esta transicao.
      cloudProviderService.revokeRemoteAuthorization();
      return { result, snapshot, cloudDeactivated: Boolean(snapshot) };
    } catch (error) {
      let suffix = '';
      const activeAfterFailure = captureCloudSnapshot();
      const sameSnapshot = Boolean(snapshot && activeAfterFailure &&
        activeAfterFailure.providerId === snapshot.providerId &&
        activeAfterFailure.modelId === snapshot.modelId);

      if (snapshot && activeAfterFailure && !sameSnapshot) {
        // Uma selecao mais recente nao deve ser substituida pelo snapshot antigo.
        cloudProviderService.revokeRemoteAuthorization(snapshot.providerId, snapshot.modelId);
        suffix = ' O provedor de nuvem ativado por uma solicitacao mais recente foi preservado.';
      } else if (snapshot && sameSnapshot) {
        suffix = ' O provedor de nuvem anterior permaneceu ativo.';
      } else if (snapshot) {
        try {
          await restoreCloudSnapshot(snapshot);
          suffix = ' O provedor de nuvem anterior foi restaurado.';
        } catch (restoreError) {
          cloudProviderService.revokeRemoteAuthorization(snapshot.providerId, snapshot.modelId);
          suffix = ' Nao foi possivel restaurar o provedor de nuvem anterior: ' +
            String(cleanError(restoreError)).slice(0, 300);
        }
      }

      const wrapped = new Error(String(cleanError(error)).slice(0, 300) + suffix);
      if (error && error.code) wrapped.code = error.code;
      throw wrapped;
    }
  }

  return Object.freeze({
    captureCloudSnapshot,
    restoreCloudSnapshot,
    enterLocalModeTransactional
  });
}

module.exports = { createCloudProviderTransition };
