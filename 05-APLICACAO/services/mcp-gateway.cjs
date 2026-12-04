'use strict';

const BROKER_NATIVE_TOOLS = new Set([
  'filesystem_create_directory',
  'filesystem_create_file',
  'filesystem_edit_file',
  'filesystem_patch_file'
]);
const BROKER_WRITE_TOOLS = new Set([
  'filesystem_create_directory',
  'filesystem_create_file',
  'filesystem_edit_file',
  'filesystem_patch_file'
]);

const MCP_ALLOWED_TOOLS = new Set([
  'filesystem_list_allowed_directories',
  'filesystem_list_directory',
  'filesystem_read_text_file',
  'filesystem_read_file',
  'filesystem_read_multiple_files',
  'filesystem_list_directory_with_sizes',
  'filesystem_directory_tree',
  'filesystem_search_files',
  'filesystem_get_file_info',
  'filesystem_read_media_file'
]);

function definitionName(item) {
  return item?.definition?.function?.name || item?.definition?.name;
}

function isAllowedTool(item, brokerMode = false) {
  const definition = item?.definition?.type === 'function' && definitionName(item) === item.tool;
  if (!definition || !item.permissions || item.permissions.execute !== false) return false;
  if (MCP_ALLOWED_TOOLS.has(item?.tool)) {
    return item.type === 'mcp' && item.permissions.write === false;
  }
  if (!brokerMode || !BROKER_NATIVE_TOOLS.has(item?.tool) || item.type !== 'broker') return false;
  return BROKER_WRITE_TOOLS.has(item.tool) && item.permissions.read === true && item.permissions.write === true;
}

class McpGateway {
  constructor(options = {}) {
    const brokerMode = Boolean(options && options.broker);
    if (!options || typeof options !== 'object' || Array.isArray(options) ||
        (brokerMode && (typeof options.broker.listTools !== 'function' ||
          typeof options.broker.execute !== 'function')) ||
        (!brokerMode && (!options.supervisor || typeof options.supervisor.listTools !== 'function' ||
          typeof options.supervisor.callTool !== 'function' || !options.accessPolicy ||
          typeof options.accessPolicy.validateMcpToolCall !== 'function' ||
          typeof options.requestApproval !== 'function')) ||
        typeof options.emitActivity !== 'function') {
      throw new Error('Gateway MCP invalido.');
    }
    this.broker = options.broker || null;
    this.supervisor = options.supervisor || null;
    this.accessPolicy = options.accessPolicy || null;
    this.requestApproval = options.requestApproval || null;
    this.emitActivity = options.emitActivity;
  }

  get lastExecution() {
    return this.broker && typeof this.broker.getExecutions === 'function'
      ? (this.broker.lastExecution ? { ...this.broker.lastExecution } : null)
      : null;
  }

  getExecutions(limit = 20) {
    return this.broker && typeof this.broker.getExecutions === 'function'
      ? this.broker.getExecutions(limit)
      : [];
  }

  async listTools() {
    const data = this.broker
      ? await this.broker.listTools()
      : await this.supervisor.listTools();
    if (!Array.isArray(data)) throw new Error('Resposta inesperada do catalogo de ferramentas MCP.');
    return data.filter(item => isAllowedTool(item, Boolean(this.broker)));
  }

  async execute(toolName, args, tools = null, context = {}) {
    const available = tools || await this.listTools();
    const tool = available.find(item => item.tool === toolName);
    if (!tool || !isAllowedTool(tool, Boolean(this.broker))) {
      throw new Error('Ferramenta não reconhecida ou não autorizada pelo servidor MCP.');
    }

    if (this.broker) {
      return this.broker.execute(toolName, args, context);
    }

    const policyToolName = toolName.startsWith('filesystem_') ? toolName.slice('filesystem_'.length) : '';
    const validatedArgs = await this.accessPolicy.validateMcpToolCall(policyToolName, args);
    const approved = await this.requestApproval(toolName, validatedArgs);
    if (!approved) return 'O usuário não autorizou esta consulta. Não tente executar novamente sem nova solicitação.';

    this.emitActivity({ tool: toolName, state: 'running' });
    const result = await this.supervisor.callTool(toolName, validatedArgs);
    this.emitActivity({ tool: toolName, state: 'done' });
    if (result.error) throw new Error(String(result.error));
    const content = typeof result.plain_text_response === 'string'
      ? result.plain_text_response
      : JSON.stringify(result);
    return content.length > 24000
      ? `${content.slice(0, 24000)}\n[Resultado truncado pelo ORION para preservar o contexto.]`
      : content;
  }
}

module.exports = { McpGateway, MCP_ALLOWED_TOOLS };
