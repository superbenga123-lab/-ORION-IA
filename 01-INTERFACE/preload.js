'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Allowlist exclusiva da shell PRO. A prévia de plano é somente leitura; não
// expõe canais de execução nem de operação destrutiva de pasta. O provedor
// NVIDIA NIM tem canais próprios e não recebe credencial de volta: o renderer
// envia a chave apenas no ato de salvar/validar e recebe somente estado público.
contextBridge.exposeInMainWorld('orion', {
  getStatus: () => ipcRenderer.invoke('orion:get-status'),
  getSettings: () => ipcRenderer.invoke('orion:get-settings'),
  saveSettings: (settings) => ipcRenderer.invoke('orion:save-settings', settings),

  getModels: () => ipcRenderer.invoke('orion:models:list'),
  selectModel: (modelId) => ipcRenderer.invoke('orion:models:select', modelId),
  getAgents: () => ipcRenderer.invoke('orion:agents:list'),
  getAgentCatalog: () => ipcRenderer.invoke('orion:agents:catalog'),

  providerState: () => ipcRenderer.invoke('orion:provider:state'),
  providerSaveKey: (input) => ipcRenderer.invoke('orion:provider:save-key', input),
  providerTest: (input) => ipcRenderer.invoke('orion:provider:test', input),
  providerRefresh: (providerId) => ipcRenderer.invoke('orion:provider:refresh', providerId),
  providerSelect: (selection) => ipcRenderer.invoke('orion:provider:select', selection),
  providerUseLocal: () => ipcRenderer.invoke('orion:provider:use-local'),
  providerRemove: (providerId) => ipcRenderer.invoke('orion:provider:remove', providerId),

  sendMessage: (messages, agent, effort, conversationId) =>
    ipcRenderer.invoke('orion:send-message', messages, agent, effort, conversationId),
  streamMessage: (messages, agent, effort, conversationId, requestId) =>
    ipcRenderer.invoke('orion:chat-stream', messages, agent, effort, conversationId, requestId),
  cancelChat: (requestId) => ipcRenderer.invoke('orion:chat-cancel', requestId),
  decideTool: (id, approved) => ipcRenderer.invoke('orion:tool-decision', { id, approved }),
  previewTaskPlan: (task, context) => ipcRenderer.invoke('orion:reasoning:plan', task, context),

  loadHistory: () => ipcRenderer.invoke('orion:load-history'),
  saveHistory: (history) => ipcRenderer.invoke('orion:save-history', history),
  sessionRename: (sessionId, title) => ipcRenderer.invoke('orion:session:rename', sessionId, title),
  sessionArchive: (sessionId) => ipcRenderer.invoke('orion:session:archive', sessionId),
  sessionRestore: (sessionId) => ipcRenderer.invoke('orion:session:restore', sessionId),
  sessionDelete: (sessionId) => ipcRenderer.invoke('orion:session:delete', sessionId),

  selectAttachments: () => ipcRenderer.invoke('orion:attachments:select'),

  // Projetos e anexo de pasta: allowlist explícita, sem operações destrutivas.
  uiProjectsList: () => ipcRenderer.invoke('orion:ui-project:list'),
  uiProjectsCreate: (input) => ipcRenderer.invoke('orion:ui-project:create', input),
  uiProjectsSelect: (input) => ipcRenderer.invoke('orion:ui-project:select', input),
  uiProjectsAddFromFolder: (conversationId) => ipcRenderer.invoke('orion:ui-project:add-from-folder', conversationId),
  uiProjectsArchive: (projectId) => ipcRenderer.invoke('orion:ui-project:archive', projectId),
  uiProjectsRestore: (projectId) => ipcRenderer.invoke('orion:ui-project:restore', projectId),
  uiProjectsRemove: (projectId) => ipcRenderer.invoke('orion:ui-project:remove', projectId),
  uiProjectsListArchived: () => ipcRenderer.invoke('orion:ui-project:list-archived'),
  chooseWorkspaceFolder: () => ipcRenderer.invoke('orion:ui-project:choose-workspace'),
  chooseFolderAttachment: (input) => ipcRenderer.invoke('orion:folder-attachment:choose', input),
  archiveFolderAttachment: (input) => ipcRenderer.invoke('orion:folder-attachment:archive', input),

  copyText: (text) => ipcRenderer.invoke('orion:copy-text', text),
  exportTranscript: (payload) => ipcRenderer.invoke('orion:export-transcript', payload),
  exportHistory: () => ipcRenderer.invoke('orion:history:export'),
  importHistory: () => ipcRenderer.invoke('orion:history:import'),

  trashStats: () => ipcRenderer.invoke('orion:trash:stats'),
  trashAnalyze: (options) => ipcRenderer.invoke('orion:trash:analyze', options),
  trashList: (options) => ipcRenderer.invoke('orion:trash:list', options),
  trashMove: (input) => ipcRenderer.invoke('orion:trash:move', input),
  trashRestore: (input) => ipcRenderer.invoke('orion:trash:restore', input),
  trashDelete: (input) => ipcRenderer.invoke('orion:trash:delete', input),
  trashEmpty: (input) => ipcRenderer.invoke('orion:trash:empty', input),

  // Media Core (Fase 0): envelope { ok, data } / { ok, error }. Nenhuma
  // credencial, caminho absoluto ou servico interno atravessa esta ponte.
  mediaStatus: () => ipcRenderer.invoke('orion:media:core:status'),
  mediaProjectCreate: (input) => ipcRenderer.invoke('orion:media:project:create', input),
  mediaProjectList: (input) => ipcRenderer.invoke('orion:media:project:list', input),
  mediaProjectGet: (input) => ipcRenderer.invoke('orion:media:project:get', input),
  mediaProjectUpdate: (input) => ipcRenderer.invoke('orion:media:project:update', input),
  mediaProjectArchive: (input) => ipcRenderer.invoke('orion:media:project:archive', input),
  mediaJobCreate: (input) => ipcRenderer.invoke('orion:media:job:create', input),
  mediaJobList: (input) => ipcRenderer.invoke('orion:media:job:list', input),
  mediaJobGet: (input) => ipcRenderer.invoke('orion:media:job:get', input),
  mediaJobCancel: (input) => ipcRenderer.invoke('orion:media:job:cancel', input),
  mediaJobRetry: (input) => ipcRenderer.invoke('orion:media:job:retry', input),
  mediaJobStats: (input) => ipcRenderer.invoke('orion:media:job:stats', input),

  // Pipeline de producao local: biblioteca, analise, storyboard, timeline,
  // lip-sync, render e registro de motores. O renderer nunca recebe caminho
  // absoluto de asset nem credencial.
  mediaAssetImport: (input) => ipcRenderer.invoke('orion:media:assets:import', input),
  mediaAssetList: (input) => ipcRenderer.invoke('orion:media:assets:list', input),
  mediaAssetGet: (input) => ipcRenderer.invoke('orion:media:assets:get', input),
  mediaAssetVerify: (input) => ipcRenderer.invoke('orion:media:assets:verify', input),
  mediaAssetTrash: (input) => ipcRenderer.invoke('orion:media:assets:trash', input),
  mediaAssetRestore: (input) => ipcRenderer.invoke('orion:media:assets:restore', input),
  mediaAssetStats: (input) => ipcRenderer.invoke('orion:media:assets:stats', input),
  mediaAnalysisRun: (input) => ipcRenderer.invoke('orion:media:analysis:run', input),
  mediaAnalysisGet: (input) => ipcRenderer.invoke('orion:media:analysis:get', input),
  mediaStoryboardPlan: (input) => ipcRenderer.invoke('orion:media:storyboard:plan', input),
  mediaStoryboardGet: (input) => ipcRenderer.invoke('orion:media:storyboard:get', input),
  mediaLipsyncPlan: (input) => ipcRenderer.invoke('orion:media:lipsync:plan', input),
  mediaLipsyncGet: (input) => ipcRenderer.invoke('orion:media:lipsync:get', input),
  mediaTimelineBuild: (input) => ipcRenderer.invoke('orion:media:timeline:build', input),
  mediaTimelineGet: (input) => ipcRenderer.invoke('orion:media:timeline:get', input),
  mediaTimelineSrt: (input) => ipcRenderer.invoke('orion:media:timeline:srt', input),
  mediaRenderStart: (input) => ipcRenderer.invoke('orion:media:render:start', input),
  mediaRenderResult: (input) => ipcRenderer.invoke('orion:media:render:result', input),
  mediaProductionRun: (input) => ipcRenderer.invoke('orion:media:production:run', input),
  mediaProductionStatus: (input) => ipcRenderer.invoke('orion:media:production:status', input),
  mediaEnginesStatus: (input) => ipcRenderer.invoke('orion:media:engines:status', input),
  mediaSceneMediaGet: (input) => ipcRenderer.invoke('orion:media:sceneMedia:get', input),

  // Acoes de produto do estudio: selecao de arquivos/pasta e abertura do
  // resultado acontecem no processo main; o renderer nunca recebe caminho
  // absoluto nem toca no disco.
  mediaStudioOpen: () => ipcRenderer.invoke('orion:studio:open'),
  mediaImportAudioDialog: (input) => ipcRenderer.invoke('orion:media:assets:import-dialog', input),
  mediaAttachSceneFolderDialog: (input) => ipcRenderer.invoke('orion:media:scenes:attach-dialog', input),
  mediaOpenRenderOutput: (input) => ipcRenderer.invoke('orion:media:render:open-output', input),
  onMediaEvent: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('orion:media:event', listener);
    return () => ipcRenderer.removeListener('orion:media:event', listener);
  },

  onStatus: (callback) => ipcRenderer.on('orion:status', (_event, data) => callback(data)),
  onModelsChanged: (callback) => ipcRenderer.on('orion:models-changed', (_event, data) => callback(data)),
  onChatDelta: (callback) => ipcRenderer.on('orion:chat-delta', (_event, data) => callback(data)),
  onToolApproval: (callback) => ipcRenderer.on('orion:tool-approval', (_event, data) => callback(data)),
  onToolActivity: (callback) => ipcRenderer.on('orion:tool-activity', (_event, data) => callback(data)),

  projectSource: (fileName) => ipcRenderer.invoke('orion:project-source', fileName)
});
