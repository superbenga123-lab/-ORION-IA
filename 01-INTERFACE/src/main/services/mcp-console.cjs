'use strict';

// Etapa 4 — console MCP aditiva. O runtime continua com um unico servidor
// filesystem gerenciado pelo ToolBroker. Este modulo nao cria servidores:
// apenas gera um modelo valido e valida configuracoes manuais com a mesma
// AccessPolicy usada pelo restante do aplicativo.

function fail(message) {
  const error = new Error(message);
  error.code = 'INVALID_MCP_CONFIG';
  throw error;
}

function createMcpConsole(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options) ||
      typeof options.validateConfiguration !== 'function' ||
      typeof options.nodeExecutable !== 'string' || !options.nodeExecutable ||
      typeof options.mcpEntry !== 'string' || !options.mcpEntry ||
      typeof options.root !== 'string' || !options.root) {
    fail('Console MCP invalida.');
  }
  const roots = Array.isArray(options.roots) && options.roots.length
    ? options.roots.filter((item) => typeof item === 'string' && item).slice(0, 32)
    : [options.root];
  if (!roots.length) roots.push(options.root);
  const validationOptions = Object.freeze({
    nodeExecutable: options.nodeExecutable,
    mcpEntry: options.mcpEntry,
    root: options.root,
    roots: Object.freeze(roots.slice())
  });

  function template() {
    return Object.freeze({
      mcpServers: Object.freeze({
        filesystem: Object.freeze({
          command: validationOptions.nodeExecutable,
          args: Object.freeze([
            validationOptions.mcpEntry,
            '--read-only',
            '--confine-roots',
            ...validationOptions.roots
          ]),
          cwd: Object.freeze(pathDirname(validationOptions.mcpEntry)),
          timeout_ms: 30000
        })
      })
    });
  }

  async function validate(config) {
    if (!config || typeof config !== 'object' || Array.isArray(config)) fail('Configuracao MCP invalida.');
    const validated = await options.validateConfiguration(config, validationOptions);
    if (!validated || typeof validated !== 'object' || !validated.mcpServers?.filesystem) {
      fail('Configuracao MCP invalida.');
    }
    const filesystem = validated.mcpServers.filesystem;
    if (!Array.isArray(filesystem.args)) fail('Configuracao MCP invalida.');
    return Object.freeze({
      valid: true,
      config: Object.freeze({
        mcpServers: Object.freeze({
          filesystem: Object.freeze({
            command: String(filesystem.command),
            args: Object.freeze(filesystem.args.map((item) => String(item)).slice(0, 64)),
            cwd: String(filesystem.cwd),
            timeout_ms: filesystem.timeout_ms
          })
        })
      })
    });
  }

  return Object.freeze({ template, validate, roots: validationOptions.roots });
}

function pathDirname(value) {
  const normalized = String(value).replace(/[\\/]+$/g, '');
  const index = Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/'));
  if (index < 0) return normalized;
  const parent = normalized.slice(0, index);
  const second = Math.max(parent.lastIndexOf('\\'), parent.lastIndexOf('/'));
  return second < 0 ? parent : parent.slice(0, second);
}

module.exports = { createMcpConsole };
