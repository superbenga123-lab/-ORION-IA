'use strict';

// Etapa 4 — leitura somente leitura da politica real de ferramentas.
// Nenhuma chave, caminho de segredo ou comando arbitrario volta ao renderer.

const fs = require('node:fs');

function safeInteger(value, fallback) {
  return Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}

function readAgentPolicy(filePath, settings = {}) {
  try {
    if (typeof filePath !== 'string' || !filePath) throw new Error('invalid path');
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data) || data.schemaVersion !== 1) {
      throw new Error('invalid registry');
    }
    const policy = data.policy;
    if (!policy || typeof policy !== 'object' || Array.isArray(policy)) throw new Error('invalid policy');
    const tools = data.tools && typeof data.tools === 'object' && !Array.isArray(data.tools)
      ? Object.keys(data.tools) : [];
    return Object.freeze({
      available: true,
      confirmReadTools: settings.confirmReadTools === true,
      allowShell: policy.allowShell === true,
      allowArbitraryArguments: policy.allowArbitraryArguments === true,
      maxTimeoutMs: safeInteger(policy.maxTimeoutMs, 0),
      maxOutputBytes: safeInteger(policy.maxOutputBytes, 0),
      toolCount: tools.length
    });
  } catch {
    return Object.freeze({
      available: false,
      confirmReadTools: true,
      allowShell: false,
      allowArbitraryArguments: false,
      maxTimeoutMs: 0,
      maxOutputBytes: 0,
      toolCount: 0
    });
  }
}

module.exports = { readAgentPolicy };
