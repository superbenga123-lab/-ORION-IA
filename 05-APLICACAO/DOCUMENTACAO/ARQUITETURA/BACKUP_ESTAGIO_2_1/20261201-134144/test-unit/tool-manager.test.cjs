'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ToolManager } = require('../../src/main/services/tool-manager/index.cjs');

const manager = new ToolManager();

test('catalogo possui ferramentas da ORION', () => {
    const tools = manager.listTools();
    const ids = tools.map(item => item.id);

    assert.ok(ids.includes('node'));
    assert.ok(ids.includes('python'));
    assert.ok(ids.includes('clang'));
});

test('catalogo nao revela caminhos internos dos executaveis', () => {
    const tools = manager.listTools();

    for (const tool of tools) {
        assert.equal(Object.prototype.hasOwnProperty.call(tool, 'executable'), false);
    }
});

test('pasta ORION Desktop esta cadastrada para leitura', () => {
    const workspaces = manager.listWorkspaces();
    const workspace = workspaces.find(item => item.id === 'orion-desktop');

    assert.ok(workspace);
    assert.equal(workspace.permissions.read, true);
    assert.equal(workspace.permissions.write, false);
    assert.equal(workspace.permissions.execute, false);
});

test('pasta de projeto nao permite gravacao', () => {
    assert.throws(
        () => manager.resolveWorkspacePath('orion-desktop', '', 'write'),
        /nao possui permissao/i
    );
});

test('pasta de projeto nao permite execucao', () => {
    assert.throws(
        () => manager.resolveWorkspacePath('orion-desktop', '', 'execute'),
        /nao possui permissao/i
    );
});

test('caminho relativo dentro da pasta autorizada e aceito', () => {
    const resolved = manager.resolveWorkspacePath(
        'orion-desktop',
        'package.json',
        'read'
    );

    assert.ok(resolved.toLowerCase().endsWith('package.json'));
});

test('tentativa de sair da pasta autorizada e bloqueada', () => {
    assert.throws(
        () => manager.resolveWorkspacePath(
            'orion-desktop',
            '..\\..\\..\\..\\Windows',
            'read'
        ),
        /sair da pasta autorizada/i
    );
});

test('workspace desconhecido e bloqueado', () => {
    assert.throws(
        () => manager.resolveWorkspacePath('unregistered', '', 'read'),
        /nao autorizada/i
    );
});

test('ferramenta desconhecida nao pode ser executada', async () => {
    await assert.rejects(
        manager.runAction('powershell', 'version'),
        /nao cadastrada/i
    );
});

test('acao arbitraria nao pode ser executada', async () => {
    await assert.rejects(
        manager.runAction('node', 'execute'),
        /nao permitida/i
    );
});

test('executor nao aceita argumentos livres', async () => {
    await assert.rejects(
        manager.runAction('node', 'version', ['-e', 'codigo']),
        /argumentos livres/i
    );
});