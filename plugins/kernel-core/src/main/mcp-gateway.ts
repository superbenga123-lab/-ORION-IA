import { spawn } from 'child_process';
import { z } from 'zod';

export interface MCPServerConfig {
  id: string;
  name: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
  cwd?: string;
}

export interface MCPTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  serverId: string;
}

export interface MCPServerConnection {
  id: string;
  config: MCPServerConfig;
  process: any;
  tools: MCPTool[];
  status: 'connecting' | 'connected' | 'disconnected' | 'error';
  error?: string;
}

export class MCPGateway {
  private servers: Map<string, MCPServerConnection> = new Map();
  private running: boolean = false;

  async start(): Promise<void> {
    this.running = true;
  }

  async stop(): Promise<void> {
    this.running = false;
    for (const [id, server] of this.servers) {
      await this.disconnect(id);
    }
    this.servers.clear();
  }

  async connect(config: MCPServerConfig): Promise<{ success: boolean; serverId: string; tools: any[] }> {
    if (this.servers.has(config.id)) {
      throw new Error(`Server with id ${config.id} already exists`);
    }

    const { spawn } = await import('child_process');
    const serverId = config.id;

    const serverProcess = spawn(config.command, config.args, {
      env: { ...process.env, ...config.env },
      cwd: config.cwd || process.cwd(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const connection: MCPServerConnection = {
      id: serverId,
      config,
      process: serverProcess,
      tools: [],
      status: 'connecting',
    };

    this.servers.set(serverId, connection);

    try {
      const tools = await this.initializeMCPServer(serverProcess);
      connection.tools = tools;
      connection.status = 'connected';
      return { success: true, serverId, tools };
    } catch (error) {
      connection.status = 'error';
      connection.error = error instanceof Error ? error.message : 'Unknown error';
      await this.disconnect(serverId);
      throw error;
    }
  }

  private async initializeMCPServer(process: any): Promise<any[]> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('MCP server initialization timeout'));
      }, 10000);

      let buffer = '';
      process.stdout.on('data', (data: Buffer) => {
        buffer += data.toString();
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (line.trim()) {
            try {
              const message = JSON.parse(line);
              if (message.method === 'tools/list' && message.params) {
                clearTimeout(timeout);
                resolve(message.params.tools || []);
              }
            } catch (e) {
              // ignore parse errors
            }
          }
        }
      });

      process.stderr.on('data', (data: Buffer) => {
        console.error(`MCP Server stderr: ${data.toString()}`);
      });

      process.on('error', (err: Error) => {
        clearTimeout(timeout);
        reject(err);
      });

      process.on('close', (code: number) => {
        clearTimeout(timeout);
        if (code !== 0) {
          reject(new Error(`MCP server exited with code ${code}`));
        }
      });

      const initMessage = {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'orion-ia', version: '0.1.0' },
        },
      };
      process.stdin.write(JSON.stringify(initMessage) + '\n');

      const listMessage = {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: {},
      };
      process.stdin.write(JSON.stringify(listMessage) + '\n');
    });
  }

  async disconnect(serverId: string): Promise<void> {
    const connection = this.servers.get(serverId);
    if (!connection) return;

    if (connection.process) {
      connection.process.kill('SIGTERM');
      await new Promise(resolve => setTimeout(resolve, 1000));
      if (!connection.process.killed) {
        connection.process.kill('SIGKILL');
      }
    }
    this.servers.delete(serverId);
  }

  async listTools(): Promise<MCPTool[]> {
    const allTools: MCPTool[] = [];
    for (const connection of this.servers.values()) {
      if (connection.status === 'connected') {
        allTools.push(...connection.tools);
      }
    }
    return allTools;
  }

  async callTool(serverId: string, toolName: string, args: Record<string, any>): Promise<any> {
    const connection = this.servers.get(serverId);
    if (!connection) {
      throw new Error(`Server ${serverId} not found`);
    }
    if (connection.status !== 'connected') {
      throw new Error(`Server ${serverId} is not connected`);
    }

    const tool = connection.tools.find(t => t.name === toolName);
    if (!tool) {
      throw new Error(`Tool ${toolName} not found on server ${serverId}`);
    }

    return new Promise((resolve, reject) => {
      const id = Date.now();
      const message = {
        jsonrpc: '2.0',
        id,
        method: 'tools/call',
        params: { name: toolName, arguments: args },
      };

      const timeout = setTimeout(() => {
        reject(new Error('Tool call timeout'));
      }, 30000);

      const handler = (data: Buffer) => {
        try {
          const response = JSON.parse(data.toString());
          if (response.id === id) {
            clearTimeout(timeout);
            connection.process.stdout.removeListener('data', handler);
            if (response.error) {
              reject(new Error(response.error.message || 'Tool call failed'));
            } else {
              resolve(response.result);
            }
          }
        } catch (e) {
          // ignore parse errors
        }
      };

      connection.process.stdout.on('data', handler);
      connection.process.stdin.write(JSON.stringify(message) + '\n');
    });
  }

  getServer(serverId: string): MCPServerConnection | undefined {
    return this.servers.get(serverId);
  }

  getAllServers(): MCPServerConnection[] {
    return Array.from(this.servers.values());
  }

  isRunning(): boolean {
    return this.running;
  }
}