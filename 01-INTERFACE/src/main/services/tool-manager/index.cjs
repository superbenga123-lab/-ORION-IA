'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const DEFAULT_ROOT = path.resolve(__dirname, '../../../../..');
const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

const SAFE_ACTIONS = Object.freeze({
    node: {
        version: { args: ['--version'], timeoutMs: 10000 }
    },
    python: {
        version: { args: ['--version'], timeoutMs: 10000 }
    },
    clang: {
        version: { args: ['--version'], timeoutMs: 10000 }
    },
    clangxx: {
        version: { args: ['--version'], timeoutMs: 10000 }
    },
    cmake: {
        version: { args: ['--version'], timeoutMs: 10000 }
    },
    ninja: {
        version: { args: ['--version'], timeoutMs: 10000 }
    },
    ffmpeg: {
        version: { args: ['-version'], timeoutMs: 10000 }
    },
    ffprobe: {
        version: { args: ['-version'], timeoutMs: 10000 }
    },
    pdftotext: {
        version: { args: ['-v'], timeoutMs: 10000 }
    },
    sevenzip: {
        version: { args: ['i'], timeoutMs: 10000 }
    },
    git: {
        version: { args: ['--version'], timeoutMs: 10000 }
    },
    rustc: {
        version: {
            args: ['run', 'stable-x86_64-pc-windows-gnullvm', 'rustc', '--version'],
            timeoutMs: 15000
        }
    },
    cargo: {
        version: {
            args: ['run', 'stable-x86_64-pc-windows-gnullvm', 'cargo', '--version'],
            timeoutMs: 15000
        }
    }
});

function assertId(value, label) {
    if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
        throw new Error('Identificador invalido: ' + label);
    }
}

function isWithin(parent, candidate) {
    const relative = path.relative(parent, candidate);

    return relative === '' ||
        (relative !== '..' &&
        !relative.startsWith('..' + path.sep) &&
        !path.isAbsolute(relative));
}

function assertPhysicalDirectory(root, directory) {
    const canonical = fs.realpathSync.native(directory);
    const same = process.platform === 'win32'
        ? canonical.toLowerCase() === path.resolve(directory).toLowerCase()
        : canonical === path.resolve(directory);
    if (!same || !isWithin(root, canonical)) {
        throw new Error('Diretorio interno contem symlink ou junction.');
    }
}

function assertCreatableDirectory(root, directory) {
    let existing = path.resolve(directory);
    while (true) {
        try {
            const stat = fs.lstatSync(existing);
            if (stat.isSymbolicLink()) throw new Error('Diretorio interno contem symlink ou junction.');
            assertPhysicalDirectory(root, existing);
            return;
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            const parent = path.dirname(existing);
            if (parent === existing) throw error;
            existing = parent;
        }
    }
}

function readJson(filePath) {
    const content = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(content);
}

// Rebaseia caminhos absolutos gerados no diretorio de origem para a raiz atual.
// Nao usa realpath: junction/traversal continuam sendo verificados depois.
const LEGACY_ORION_MARKER = /(?:^|[\\/])ORION[ ]IA(?=[\\/]|$)/i;

function normalizeExecutablePath(value, executionRoot, approvedRoots = []) {
    if (typeof value !== 'string' || !value.trim()) return null;
    const raw = value.trim();
    const root = path.resolve(executionRoot);
    if (raw.split(/[\\/]/).filter(Boolean).includes('..')) return null;

    if (!path.isAbsolute(raw)) {
        const relativeTarget = path.resolve(root, raw);
        return isWithin(root, relativeTarget) ? relativeTarget : null;
    }

    const absolute = path.resolve(raw);
    if (approvedRoots.some(item => isWithin(item, absolute))) return absolute;

    const marker = LEGACY_ORION_MARKER.exec(absolute);
    if (!marker) return absolute;
    const suffix = absolute.slice(marker.index + marker[0].length).replace(/^[\\/]/, '');
    const relocated = path.resolve(root, suffix);
    return isWithin(root, relocated) ? relocated : null;
}

function sha256File(filePath) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(filePath);

        stream.on('data', chunk => hash.update(chunk));
        stream.on('error', reject);
        stream.on('end', () => resolve(hash.digest('hex').toUpperCase()));
    });
}

class ToolManager {
    constructor(options = {}) {
        this.root = path.resolve(options.dataRoot || options.root || process.env.ORION_ROOT || DEFAULT_ROOT);
        this.executionRoot = path.resolve(options.executionRoot || options.root || this.root);
        this.toolsRoots = (options.toolsRoots || [path.join(this.executionRoot, '03-MOTOR-IA'), path.join(this.executionRoot, '12-FERRAMENTAS')]).map(item => path.resolve(item));
        this.runtimeMode = options.runtimeMode || 'DEVELOPMENT';

        this.projectRoot = path.resolve(options.configRoot || path.join(
            this.root,
            '01-INTERFACE'
        ));

        this.registryPath = path.join(
            this.projectRoot,
            'config',
            'tools',
            'registry.json'
        );

        this.workspacesPath = path.join(
            this.projectRoot,
            'config',
            'security',
            'workspaces.json'
        );
        if (options.registryPath) this.registryPath = path.resolve(options.registryPath);
        if (options.workspacesPath) this.workspacesPath = path.resolve(options.workspacesPath);

        this.logDir = path.resolve(options.logDir || path.join(this.root, '13-LOGS', 'TOOL-MANAGER'));

        this.spawnProcess = options.spawnProcess || spawn;
        this.accessPolicy = options.accessPolicy || null;

        this.maxOutputBytes = 32768;
        this.maxTimeoutMs = 15000;

        assertCreatableDirectory(this.root, this.logDir);
        fs.mkdirSync(this.logDir, { recursive: true });
        assertPhysicalDirectory(this.root, this.logDir);
        assertCreatableDirectory(this.root, path.join(this.logDir, 'TEMP'));
        fs.mkdirSync(path.join(this.logDir, 'TEMP'), { recursive: true });
        assertPhysicalDirectory(this.root, path.join(this.logDir, 'TEMP'));
    }

    _normalizeExecutable(value, approvedRoots = this.toolsRoots) {
        return normalizeExecutablePath(value, this.executionRoot, approvedRoots);
    }

    _registry() {
        const registry = readJson(this.registryPath);

        if (registry.schemaVersion !== 1 || !registry.tools) {
            throw new Error('Catalogo de ferramentas invalido.');
        }

        if (this.runtimeMode === 'INSTALLED') {
            const roots = this.toolsRoots.filter(item => fs.existsSync(item)).map(item => path.resolve(item));
            registry.tools = Object.fromEntries(Object.entries(registry.tools).map(([id, tool]) => {
                const executable = this._normalizeExecutable(tool.executable, roots);
                const bundled = !!executable && roots.some(root => isWithin(root, executable));
                return [id, {
                    ...tool,
                    executable: executable || tool.executable,
                    enabled: tool.enabled === true && bundled
                }];
            }));
        }
        return registry;
    }

    _workspaces() {
        const config = readJson(this.workspacesPath);

        if (config.schemaVersion !== 1 || !Array.isArray(config.workspaces)) {
            throw new Error('Cadastro de permissoes invalido.');
        }

        return config.workspaces;
    }

    listTools() {
        const registry = this._registry();

        return Object.entries(registry.tools).map(([id, tool]) => ({
            id,
            label: tool.label,
            enabled: tool.enabled === true,
            actions: Object.keys(SAFE_ACTIONS[id] || {})
        }));
    }

    async verifyRegisteredExecutable(toolId) {
        assertId(toolId, 'toolId');
        const tool = this._registry().tools[toolId];
        return this._resolveExecutable(toolId, tool);
    }

    listWorkspaces() {
        return this._workspaces()
            .filter(item => item.enabled === true)
            .map(item => ({
                id: item.id,
                label: item.label,
                permissions: {
                    read: item.permissions && item.permissions.read === true,
                    write: item.permissions && item.permissions.write === true,
                    execute: item.permissions && item.permissions.execute === true
                }
            }));
    }

    resolveWorkspacePath(workspaceId, relativePath = '', permission = 'read') {
        if (this.accessPolicy) {
            return this.accessPolicy.resolveWorkspacePath(workspaceId, relativePath, permission);
        }

        assertId(workspaceId, 'workspaceId');

        if (!['read', 'write', 'execute'].includes(permission)) {
            throw new Error('Permissao desconhecida.');
        }

        if (typeof relativePath !== 'string' || relativePath.includes('\0')) {
            throw new Error('Caminho de projeto invalido.');
        }

        if (
            path.isAbsolute(relativePath) ||
            /^[a-z]:/i.test(relativePath) ||
            relativePath.startsWith('\\\\')
        ) {
            throw new Error('Somente caminhos relativos sao permitidos.');
        }

        const workspace = this._workspaces().find(
            item => item.id === workspaceId && item.enabled === true
        );

        if (!workspace) {
            throw new Error('Pasta de projeto nao autorizada.');
        }

        if (!workspace.permissions || workspace.permissions[permission] !== true) {
            throw new Error('A pasta nao possui permissao: ' + permission);
        }

        const rootPath = fs.realpathSync.native(path.resolve(workspace.path));
        const candidate = path.resolve(rootPath, relativePath || '.');

        if (!isWithin(rootPath, candidate)) {
            throw new Error('Tentativa de sair da pasta autorizada.');
        }

        const realPath = fs.realpathSync.native(candidate);

        if (!isWithin(rootPath, realPath)) {
            throw new Error('Caminho real fora da pasta autorizada.');
        }

        return realPath;
    }

    async _resolveExecutable(toolId, tool) {
        if (!tool || tool.enabled !== true) {
            throw new Error('Ferramenta nao cadastrada ou desativada.');
        }

        const candidate = this._normalizeExecutable(tool.executable);
        if (!candidate) {
            throw new Error('Caminho do executavel invalido.');
        }

        const approvedRoots = this.toolsRoots
            .filter(item => fs.existsSync(item) && fs.statSync(item).isDirectory())
            .map(item => fs.realpathSync.native(item));
        if (!approvedRoots.length) throw new Error('Nenhuma pasta de ferramentas foi incluída nesta instalação.');

        let executable;
        if (this.accessPolicy) {
            executable = await this.accessPolicy.authorizeExecutable(candidate, approvedRoots);
        } else {
            executable = fs.realpathSync.native(candidate);
            if (!approvedRoots.some(item => isWithin(item, executable))) {
                throw new Error('Executavel fora dos diretorios aprovados da ORION.');
            }
        }

        const stat = fs.statSync(executable);
        if (!stat.isFile() || path.extname(executable).toLowerCase() !== '.exe') {
            throw new Error('O caminho nao aponta para um executavel Windows.');
        }

        if (!/^[0-9a-f]{64}$/i.test(tool.sha256 || '')) {
            throw new Error('Hash esperado ausente ou invalido.');
        }

        const actualHash = await sha256File(executable);

        if (actualHash !== tool.sha256.toUpperCase()) {
            throw new Error('Integridade do executavel nao confirmada.');
        }

        return executable;
    }

    _appendAudit(entry) {
        const date = new Date().toISOString().slice(0, 10);
        const file = path.join(this.logDir, 'execucoes-' + date + '.jsonl');
        assertPhysicalDirectory(this.root, this.logDir);
        try {
            if (fs.lstatSync(file).isSymbolicLink()) throw new Error('Arquivo de auditoria e um link.');
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }

        fs.appendFileSync(
            file,
            JSON.stringify(entry) + '\n',
            { encoding: 'utf8' }
        );
    }

    async runAction(toolId, actionId) {
        if (arguments.length !== 2) {
            throw new Error('O executor nao aceita argumentos livres.');
        }

        assertId(toolId, 'toolId');
        assertId(actionId, 'actionId');

        const registry = this._registry();
        const tool = registry.tools[toolId];

        if (!tool || tool.enabled !== true) {
            throw new Error('Ferramenta nao cadastrada ou desativada.');
        }

        const actionGroup = SAFE_ACTIONS[toolId];
        const action = actionGroup && actionGroup[actionId];

        if (!action) {
            throw new Error('Acao nao permitida para esta ferramenta.');
        }

        const args = action.args;

        if (
            !Array.isArray(args) ||
            args.length > 16 ||
            args.some(item => typeof item !== 'string')
        ) {
            throw new Error('Argumentos internos invalidos.');
        }

        const executable = await this._resolveExecutable(toolId, tool);
        const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
        const tempDir = path.join(this.logDir, 'TEMP');

        const env = {
            SystemRoot: systemRoot,
            WINDIR: systemRoot,
            TEMP: tempDir,
            TMP: tempDir,
            PATH: [
                path.dirname(executable),
                path.join(systemRoot, 'System32'),
                systemRoot
            ].join(path.delimiter),
            RUSTUP_HOME: path.join(
                this.root,
                '12-FERRAMENTAS',
                '09-DESENVOLVIMENTO',
                '04-RUST',
                'RUSTUP_HOME'
            ),
            CARGO_HOME: path.join(
                this.root,
                '12-FERRAMENTAS',
                '09-DESENVOLVIMENTO',
                '04-RUST',
                'CARGO_HOME'
            )
        };

        const timeoutMs = Math.min(
            action.timeoutMs || 10000,
            this.maxTimeoutMs
        );

        const startedAt = Date.now();

        return new Promise(resolve => {
            let child = null;
            let timer = null;
            let settled = false;
            let timeoutHit = false;
            let outputLimitHit = false;

            let stdout = '';
            let stderr = '';
            let stdoutBytes = 0;
            let stderrBytes = 0;

            const finish = (status, exitCode, error = null) => {
                if (settled) return;
                settled = true;

                if (timer) clearTimeout(timer);

                const durationMs = Date.now() - startedAt;

                const result = {
                    ok: status === 'ok',
                    toolId,
                    actionId,
                    status,
                    exitCode,
                    durationMs,
                    stdout,
                    stderr,
                    error
                };

                try {
                    this._appendAudit({
                        timestamp: new Date().toISOString(),
                        toolId,
                        actionId,
                        status,
                        exitCode,
                        durationMs
                    });
                } catch (auditError) {
                    result.ok = false;
                    result.status = 'audit_failure';
                    result.error = 'Falha ao registrar auditoria: ' + auditError.message;
                }

                resolve(result);
            };

            const collect = (name, chunk) => {
                const isOut = name === 'stdout';
                const used = isOut ? stdoutBytes : stderrBytes;
                const available = Math.max(0, this.maxOutputBytes - used);
                const kept = chunk.subarray(0, available).toString('utf8');

                if (isOut) {
                    stdout += kept;
                    stdoutBytes += Math.min(chunk.length, available);
                } else {
                    stderr += kept;
                    stderrBytes += Math.min(chunk.length, available);
                }

                if (chunk.length > available && !outputLimitHit) {
                    outputLimitHit = true;

                    if (child) child.kill();

                    finish(
                        'output_limit',
                        null,
                        'Limite de saida atingido.'
                    );
                }
            };

            try {
                child = this.spawnProcess(
                    executable,
                    args.slice(),
                    {
                        cwd: this.root,
                        env,
                        shell: false,
                        windowsHide: true,
                        stdio: ['ignore', 'pipe', 'pipe']
                    }
                );

                child.stdout.on('data', chunk => collect('stdout', chunk));
                child.stderr.on('data', chunk => collect('stderr', chunk));

                child.once('error', error => {
                    finish('spawn_error', null, error.message);
                });

                child.once('close', code => {
                    if (settled) return;

                    if (timeoutHit) {
                        finish('timeout', code, 'Tempo limite excedido.');
                        return;
                    }

                    if (outputLimitHit) {
                        finish('output_limit', code, 'Limite de saida atingido.');
                        return;
                    }

                    finish(
                        code === 0 ? 'ok' : 'failed',
                        code,
                        code === 0 ? null : 'Processo retornou codigo diferente de zero.'
                    );
                });

                timer = setTimeout(() => {
                    timeoutHit = true;

                    if (child) child.kill();

                    finish('timeout', null, 'Tempo limite excedido.');
                }, timeoutMs);

            } catch (error) {
                finish('spawn_error', null, error.message);
            }
        });
    }

    _extractPdfFromStaging(executable, stagingPath) {
        const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
        const tempDir = path.join(this.logDir, 'TEMP');
        const env = {
            SystemRoot: systemRoot,
            WINDIR: systemRoot,
            TEMP: tempDir,
            TMP: tempDir,
            PATH: [path.dirname(executable), path.join(systemRoot, 'System32'), systemRoot].join(path.delimiter)
        };

        return new Promise(resolve => {
            let child = null;
            let timer = null;
            let settled = false;
            let stdoutBytes = 0;
            let stderrBytes = 0;
            const stdout = [];
            const stderr = [];
            const finish = result => {
                if (settled) return;
                settled = true;
                if (timer) clearTimeout(timer);
                resolve(result);
            };
            try {
                child = this.spawnProcess(executable, ['-layout', stagingPath, '-'], {
                    cwd: this.root,
                    env,
                    shell: false,
                    windowsHide: true,
                    stdio: ['ignore', 'pipe', 'pipe']
                });
                child.stdout.on('data', chunk => {
                    stdoutBytes += chunk.length;
                    if (stdoutBytes > 5 * 1024 * 1024) {
                        if (child) child.kill();
                        finish({ ok: false, exitCode: null, text: '', error: 'Limite de saida da extracao PDF atingido.' });
                        return;
                    }
                    stdout.push(chunk);
                });
                child.stderr.on('data', chunk => {
                    const available = Math.max(0, 8192 - stderrBytes);
                    stderr.push(chunk.subarray(0, available));
                    stderrBytes += Math.min(chunk.length, available);
                });
                child.once('error', error => finish({ ok: false, exitCode: null, text: '', error: 'Falha ao iniciar pdftotext: ' + error.message }));
                child.once('close', code => {
                    if (settled) return;
                    const errorText = Buffer.concat(stderr).toString('utf8').split(stagingPath).join('[PDF]').slice(0, 1000);
                    finish({
                        ok: code === 0,
                        exitCode: code,
                        text: code === 0 ? Buffer.concat(stdout).toString('utf8') : '',
                        error: code === 0 ? null : 'pdftotext nao conseguiu extrair o PDF: ' + errorText
                    });
                });
                timer = setTimeout(() => {
                    if (child) child.kill();
                    finish({ ok: false, exitCode: null, text: '', error: 'Tempo limite ao extrair o PDF.' });
                }, 30000);
            } catch (error) {
                finish({ ok: false, exitCode: null, text: '', error: 'Falha ao iniciar pdftotext: ' + error.message });
            }
        });
    }

    async extractPdf(buffer) {
        if (arguments.length !== 1) {
            throw new Error('A extracao PDF nao aceita argumentos livres.');
        }
        let phase = 'rejected';
        let stagingPath = null;
        const audit = (status, extra = {}) => this._appendAudit({
            timestamp: new Date().toISOString(),
            toolId: 'pdftotext',
            actionId: 'extractPdf',
            status,
            ...extra
        });
        try {
            if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > 15 * 1024 * 1024) {
                throw new Error('Conteudo PDF invalido ou fora do limite de 15 MB.');
            }
            if (!buffer.subarray(0, 1024).toString('latin1').includes('%PDF-')) {
                throw new Error('O arquivo nao possui assinatura PDF valida.');
            }
            const tool = this._registry().tools.pdftotext;
            const executable = await this._resolveExecutable('pdftotext', tool);
            phase = 'authorized';
            audit('authorized', { sizeBytes: buffer.length });
            const tempDir = path.join(this.logDir, 'TEMP');
            assertCreatableDirectory(this.root, tempDir);
            fs.mkdirSync(tempDir, { recursive: true });
            assertPhysicalDirectory(this.root, tempDir);
            stagingPath = path.join(tempDir, 'pdf-' + crypto.randomUUID() + '.pdf');
            fs.writeFileSync(stagingPath, buffer, { flag: 'wx', mode: 0o600 });
            phase = 'running';
            const result = await this._extractPdfFromStaging(executable, stagingPath);
            audit(result.ok ? 'ok' : 'failed', {
                exitCode: result.exitCode,
                outputBytes: Buffer.byteLength(result.text)
            });
            if (!result.ok) throw new Error(result.error);
            return result.text;
        } catch (error) {
            try { audit(phase, { error: String(error.message).slice(0, 500) }); } catch {}
            throw new Error(String(error.message).slice(0, 1000));
        } finally {
            if (stagingPath) {
                try { fs.unlinkSync(stagingPath); } catch {}
            }
        }
    }

    async healthCheck() {
        const checks = [];

        for (const tool of this.listTools()) {
            if (!tool.enabled) continue;

            if (!tool.actions.includes('version')) {
                checks.push({
                    toolId: tool.id,
                    ok: false,
                    status: 'action_missing'
                });
                continue;
            }

            checks.push(await this.runAction(tool.id, 'version'));
        }

        return checks;
    }
}

module.exports = { ToolManager };
