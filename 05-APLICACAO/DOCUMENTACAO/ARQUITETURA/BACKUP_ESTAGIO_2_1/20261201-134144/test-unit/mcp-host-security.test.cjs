'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { McpHost, buildChildEnv } = require('../../../05-APLICACAO/services/mcp-host.cjs');

function options(overrides = {}) {
  return {
    entry: process.execPath,
    cwd: __dirname,
    roots: [__dirname],
    ...overrides
  };
}

class FakeChild extends EventEmitter {
  constructor() {
    super();
    this.pid = 4242;
    this.exitCode = null;
    this.signalCode = null;
    this.killCount = 0;
    this.stdout = new EventEmitter();
    this.stderr = new EventEmitter();
    this.stdin = {
      writable: true,
      destroyed: false,
      end: () => {},
      write: () => {}
    };
  }

  kill() {
    this.killCount += 1;
    this.signalCode = 'SIGKILL';
    this.emit('exit', null, 'SIGKILL');
    return true;
  }
}

test('buildChildEnv não herda segredos nem variáveis internas do ORION', () => {
  const env = buildChildEnv({
    PATH: 'C:\\bin',
    SystemRoot: 'C:\\Windows',
    LLAMA_API_KEY: 'token-do-servidor-local',
    ORION_ROOT: 'D:\\ORION IA',
    ORION_E2_CONTROL_TOKEN: 'controle',
    GH_TOKEN: 'github',
    AWS_SECRET_ACCESS_KEY: 'aws',
    NODE_OPTIONS: '--require invasor.js',
    MY_API_KEY: 'chave'
  }, {
    CUSTOM_FLAG: '1',
    ORION_MULTIAGENT_ENABLED: '1',
    OUTRA_TOKEN: 'nao-deve-passar'
  });

  assert.equal(env.PATH, 'C:\\bin');
  assert.equal(env.SystemRoot, 'C:\\Windows');
  assert.equal(env.ELECTRON_RUN_AS_NODE, '1');
  assert.equal(env.CUSTOM_FLAG, '1');
  for (const key of [
    'LLAMA_API_KEY', 'ORION_ROOT', 'ORION_E2_CONTROL_TOKEN', 'GH_TOKEN',
    'AWS_SECRET_ACCESS_KEY', 'NODE_OPTIONS', 'MY_API_KEY',
    'ORION_MULTIAGENT_ENABLED', 'OUTRA_TOKEN'
  ]) {
    assert.equal(env[key], undefined, key);
  }
});

test('processo MCP real recebe somente o ambiente filtrado no spawn', async () => {
  let captured = null;
  const child = new FakeChild();
  child.stdin.write = (line) => {
    const message = JSON.parse(String(line));
    if (message.method !== 'initialize' && message.method !== 'tools/list') return;
    const result = message.method === 'initialize' ? {} : { tools: [] };
    child.stdout.emit('data', Buffer.from(JSON.stringify({
      jsonrpc: '2.0', id: message.id, result
    }) + '\n'));
  };
  process.env.LLAMA_API_KEY = 'vazamento-teste';
  try {
    const host = new McpHost(options({
      spawnProcess: (_command, _args, spawnOptions) => {
        captured = spawnOptions;
        return child;
      }
    }));
    await host.start();
  } finally {
    delete process.env.LLAMA_API_KEY;
  }

  assert.ok(captured);
  assert.equal(captured.env.ELECTRON_RUN_AS_NODE, '1');
  assert.equal(captured.env.LLAMA_API_KEY, undefined);
  assert.equal(captured.env.ORION_ROOT, undefined);
  assert.equal(captured.shell, false);
  assert.equal(captured.windowsHide, true);
});

test('_killTree exige código zero, falha em erro e nunca pendura', async () => {
  const child = { pid: 555 };
  const killerZero = new EventEmitter();
  killerZero.kill = () => {};
  const hostZero = new McpHost(options({
    platform: 'win32', taskkillPath: process.execPath, spawnSystem: () => killerZero
  }));
  const zero = hostZero._killTree(child, 50);
  killerZero.emit('close', 0);
  assert.equal(await zero, true);

  const killerFail = new EventEmitter();
  killerFail.kill = () => {};
  const hostFail = new McpHost(options({
    platform: 'win32', taskkillPath: process.execPath, spawnSystem: () => killerFail
  }));
  const fail = hostFail._killTree(child, 50);
  killerFail.emit('close', 1);
  assert.equal(await fail, false);

  const killerStuck = new EventEmitter();
  killerStuck.kill = () => {};
  const hostStuck = new McpHost(options({
    platform: 'win32', taskkillPath: process.execPath, spawnSystem: () => killerStuck
  }));
  assert.equal(await hostStuck._killTree(child, 20), false);
});

test('close confirma saída após taskkill e compartilha promessa concorrente', async () => {
  const child = new FakeChild();
  let killerEmitted = false;
  let waits = 0;
  const host = new McpHost(options({
    platform: 'win32',
    taskkillPath: process.execPath,
    spawnSystem: () => {
      const killer = new EventEmitter();
      killer.kill = () => {};
      setImmediate(() => {
        killerEmitted = true;
        killer.emit('close', 0);
      });
      return killer;
    }
  }));
  host.child = child;
  host.connected = true;
  host._waitForExit = async () => {
    waits += 1;
    return waits >= 2;
  };

  const first = host.close();
  const second = host.close();
  assert.equal(first, second);
  assert.equal(await first, true);
  assert.equal(killerEmitted, true);
  assert.equal(waits, 2);
  assert.equal(child.killCount, 0, 'nao deve enviar sinal redundante apos saida confirmada');
  assert.equal(host.lastExitConfirmed, true);
  assert.equal(host.status().exited, true);
  assert.equal(host.status().pid, null);
});
