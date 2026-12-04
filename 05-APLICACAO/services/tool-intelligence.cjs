'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const TOOL_CATEGORIES = Object.freeze([
    'filesystem_read',
    'filesystem_write',
    'filesystem_list',
    'filesystem_search',
    'filesystem_analysis',
    'code_execution',
    'code_analysis',
    'build',
    'test',
    'version_control',
    'package_management',
    'container',
    'cloud',
    'database',
    'network',
    'security',
    'documentation',
    'utility'
]);

const TOOL_RISK_LEVELS = Object.freeze([
    'none',
    'low',
    'medium',
    'high',
    'critical'
]);

const COMPATIBILITY_STATUS = Object.freeze([
    'compatible',
    'partial',
    'incompatible',
    'unknown'
]);

function generateToolId() {
    return 'tool-' + crypto.randomBytes(6).toString('hex');
}

function nowISO() {
    return new Date().toISOString();
}

class ToolCatalog {
    constructor(options = {}) {
        this.toolManager = options.toolManager || null;
        this.workspaceSession = options.workspaceSession || null;
        this.accessPolicy = options.accessPolicy || null;
        this.tools = new Map();
        this.capabilityIndex = new Map();
        this.categoryIndex = new Map();
        this.lastSync = null;
    }

    async sync(force = false) {
        if (!this.toolManager) return { synced: false, reason: 'ToolManager nao disponivel' };

        const registered = this.toolManager.listTools();
        let updated = 0;
        let added = 0;

        for (const reg of registered) {
            const existing = this.tools.get(reg.id);
            const metadata = await this._enrichMetadata(reg);

            if (existing) {
                if (force || existing.version !== metadata.version || existing.sha256 !== metadata.sha256) {
                    this.tools.set(reg.id, { ...existing, ...metadata, updatedAt: nowISO() });
                    updated++;
                }
            } else {
                this.tools.set(reg.id, { ...metadata, id: reg.id, createdAt: nowISO(), updatedAt: nowISO() });
                added++;
            }

            this._indexTool(reg.id);
        }

        for (const [id, tool] of this.tools) {
            if (!registered.find(r => r.id === id)) {
                tool.deprecated = true;
                tool.deprecatedAt = nowISO();
            }
        }

        this.lastSync = nowISO();
        return { synced: true, total: this.tools.size, added, updated, deprecated: [...this.tools.values()].filter(t => t.deprecated).length };
    }

    async _enrichMetadata(reg) {
        const base = {
            id: reg.id,
            label: reg.label,
            enabled: reg.enabled,
            actions: reg.actions || [],
            version: null,
            sha256: null,
            executable: null,
            category: this._inferCategory(reg.id, reg.label),
            capabilities: this._inferCapabilities(reg.id, reg.actions),
            inputs: this._inferInputs(reg.id, reg.actions),
            outputs: this._inferOutputs(reg.id, reg.actions),
            dependencies: this._inferDependencies(reg.id),
            riskLevel: this._assessRisk(reg.id, reg.actions),
            compatibility: 'unknown',
            lastVerified: null,
            verificationStatus: 'pending',
            usageCount: 0,
            successRate: 1.0,
            avgDurationMs: 0,
            tags: this._generateTags(reg.id, reg.label)
        };

        if (reg.enabled && this.toolManager) {
            try {
                const executable = await this.toolManager.verifyRegisteredExecutable(reg.id);
                base.executable = executable;
                base.sha256 = await this._calculateSHA256(executable);
            } catch {
                base.verificationStatus = 'failed';
            }
        }

        return base;
    }

    _inferCategory(id, label) {
        const categoryMap = {
            node: 'code_execution',
            python: 'code_execution',
            clang: 'build',
            clangxx: 'build',
            cmake: 'build',
            ninja: 'build',
            ffmpeg: 'utility',
            ffprobe: 'utility',
            pdftotext: 'documentation',
            sevenzip: 'utility',
            git: 'version_control',
            rustc: 'code_execution',
            cargo: 'package_management'
        };
        return categoryMap[id] || 'utility';
    }

    _inferCapabilities(id, actions) {
        const capMap = {
            node: ['execute_js', 'run_npm', 'execute_typescript'],
            python: ['execute_python', 'run_pip', 'create_venv'],
            clang: ['compile_c', 'compile_cpp', 'link'],
            clangxx: ['compile_cpp', 'link'],
            cmake: ['configure_build', 'generate_build_files'],
            ninja: ['build', 'fast_incremental_build'],
            ffmpeg: ['video_encode', 'video_decode', 'audio_process', 'format_convert'],
            ffprobe: ['media_inspect', 'metadata_extract'],
            pdftotext: ['pdf_text_extract', 'pdf_info'],
            sevenzip: ['compress', 'extract', 'archive_test'],
            git: ['version_control', 'repo_init', 'commit', 'push', 'pull', 'branch', 'merge'],
            rustc: ['compile_rust', 'check_syntax'],
            cargo: ['build_rust', 'test_rust', 'manage_dependencies', 'publish_crate']
        };
        return capMap[id] || [];
    }

    _inferInputs(id, actions) {
        const inputMap = {
            node: [{ name: 'script', type: 'file', required: true }, { name: 'args', type: 'array', required: false }],
            python: [{ name: 'script', type: 'file', required: true }, { name: 'args', type: 'array', required: false }],
            clang: [{ name: 'source_file', type: 'file', required: true }, { name: 'output', type: 'string', required: false }, { name: 'flags', type: 'array', required: false }],
            cmake: [{ name: 'source_dir', type: 'directory', required: true }, { name: 'build_dir', type: 'directory', required: false }, { name: 'generator', type: 'string', required: false }],
            ninja: [{ name: 'build_dir', type: 'directory', required: true }, { name: 'targets', type: 'array', required: false }],
            ffmpeg: [{ name: 'input', type: 'file', required: true }, { name: 'output', type: 'file', required: true }, { name: 'codec', type: 'string', required: false }],
            git: [{ name: 'command', type: 'string', required: true }, { name: 'args', type: 'array', required: false }, { name: 'repo_path', type: 'directory', required: false }],
            cargo: [{ name: 'command', type: 'string', required: true }, { name: 'project_path', type: 'directory', required: false }]
        };
        return inputMap[id] || [{ name: 'args', type: 'array', required: false }];
    }

    _inferOutputs(id, actions) {
        const outputMap = {
            node: [{ name: 'stdout', type: 'text' }, { name: 'stderr', type: 'text' }, { name: 'exit_code', type: 'integer' }],
            python: [{ name: 'stdout', type: 'text' }, { name: 'stderr', type: 'text' }, { name: 'exit_code', type: 'integer' }],
            clang: [{ name: 'binary', type: 'file' }, { name: 'stdout', type: 'text' }, { name: 'stderr', type: 'text' }],
            cmake: [{ name: 'build_files', type: 'directory' }, { name: 'stdout', type: 'text' }],
            ffmpeg: [{ name: 'output_file', type: 'file' }, { name: 'stdout', type: 'text' }],
            git: [{ name: 'stdout', type: 'text' }, { name: 'stderr', type: 'text' }, { name: 'repo_state', type: 'object' }],
            cargo: [{ name: 'artifacts', type: 'directory' }, { name: 'stdout', type: 'text' }]
        };
        return outputMap[id] || [{ name: 'stdout', type: 'text' }, { name: 'stderr', type: 'text' }, { name: 'exit_code', type: 'integer' }];
    }

    _inferDependencies(id) {
        const depMap = {
            clang: ['cmake', 'ninja'],
            clangxx: ['cmake', 'ninja'],
            cmake: ['ninja'],
            cargo: ['rustc'],
            rustc: ['clang'], // linker
            python: [],
            node: [],
            git: [],
            ffmpeg: [],
            pdftotext: [],
            sevenzip: []
        };
        return depMap[id] || [];
    }

    _assessRisk(id, actions) {
        const riskMap = {
            git: 'medium',
            cargo: 'low',
            rustc: 'low',
            clang: 'low',
            clangxx: 'low',
            cmake: 'low',
            ninja: 'low',
            ffmpeg: 'low',
            pdftotext: 'none',
            sevenzip: 'low',
            node: 'low',
            python: 'low'
        };
        return riskMap[id] || 'low';
    }

    _generateTags(id, label) {
        const tags = [id];
        if (label) tags.push(label.toLowerCase().replace(/\s+/g, '-'));
        const category = this._inferCategory(id, label);
        tags.push(category);
        return tags;
    }

    async _calculateSHA256(filePath) {
        return new Promise((resolve, reject) => {
            const hash = crypto.createHash('sha256');
            const stream = fs.createReadStream(filePath);
            stream.on('data', chunk => hash.update(chunk));
            stream.on('end', () => resolve(hash.digest('hex').toUpperCase()));
            stream.on('error', reject);
        });
    }

    _indexTool(id) {
        const tool = this.tools.get(id);
        if (!tool) return;

        const cat = tool.category;
        if (!this.categoryIndex.has(cat)) this.categoryIndex.set(cat, new Set());
        this.categoryIndex.get(cat).add(id);

        for (const cap of tool.capabilities) {
            if (!this.capabilityIndex.has(cap)) this.capabilityIndex.set(cap, new Set());
            this.capabilityIndex.get(cap).add(id);
        }
    }

    getTool(id) {
        return this.tools.get(id) || null;
    }

    getToolsByCategory(category) {
        const ids = this.categoryIndex.get(category) || new Set();
        return [...ids].map(id => this.tools.get(id)).filter(Boolean);
    }

    getToolsByCapability(capability) {
        const ids = this.capabilityIndex.get(capability) || new Set();
        return [...ids].map(id => this.tools.get(id)).filter(Boolean);
    }

    getToolsByRiskLevel(maxRisk) {
        const levels = TOOL_RISK_LEVELS;
        const maxIndex = levels.indexOf(maxRisk);
        if (maxIndex === -1) return [...this.tools.values()];
        return [...this.tools.values()].filter(t => levels.indexOf(t.riskLevel) <= maxIndex);
    }

    listAll() {
        return [...this.tools.values()];
    }

    listEnabled() {
        return [...this.tools.values()].filter(t => t.enabled);
    }

    getStats() {
        const tools = [...this.tools.values()];
        return {
            total: tools.length,
            enabled: tools.filter(t => t.enabled).length,
            deprecated: tools.filter(t => t.deprecated).length,
            byCategory: Object.fromEntries(
                [...this.categoryIndex.entries()].map(([cat, ids]) => [cat, ids.size])
            ),
            byRisk: Object.fromEntries(
                TOOL_RISK_LEVELS.map(r => [r, tools.filter(t => t.riskLevel === r).length])
            ),
            lastSync: this.lastSync
        };
    }
}

class ToolSelector {
    constructor(options = {}) {
        this.catalog = options.catalog || null;
        this.contextAnalyzer = options.contextAnalyzer || null;
    }

    selectForGoal(goal, context = {}) {
        if (!this.catalog) return { tools: [], reasoning: 'Catalogo nao disponivel' };

        const understanding = this._analyzeGoal(goal);
        const candidates = this._findCandidates(understanding, context);
        const ranked = this._rankCandidates(candidates, understanding, context);
        const selected = this._selectOptimal(ranked, understanding, context);

        const chain = this._buildExecutionChain(selected, understanding);

        return {
            selected: selected.map(t => t.tool.id),
            tools: selected,
            reasoning: this._generateReasoning(selected, understanding, context),
            alternatives: ranked.slice(selected.length, selected.length + 3).map(t => t.tool.id),
            understanding,
            chain
        };
    }

    _analyzeGoal(goal) {
        const text = typeof goal === 'string' ? goal : (goal?.description || '');
        const lower = text.toLowerCase();

        const intentMap = {
            read_file: { weight: 10, keywords: ['ler', 'ler arquivo', 'abrir', 'mostrar conteudo', 'ver codigo', 'read file'] },
            write_file: { weight: 10, keywords: ['criar arquivo', 'escrever arquivo', 'salvar', 'create file', 'write file'] },
            edit_file: { weight: 10, keywords: ['editar', 'modificar', 'alterar', 'mudar codigo', 'edit file', 'patch'] },
            list_dir: { weight: 8, keywords: ['listar', 'listar pasta', 'ver estrutura', 'list directory', 'tree'] },
            search: { weight: 8, keywords: ['buscar', 'procurar', 'encontrar', 'search', 'find', 'grep'] },
            analyze_code: { weight: 7, keywords: ['analisar codigo', 'revisar', 'review', 'quality', 'bugs'] },
            run_tests: { weight: 9, keywords: ['testar', 'rodar testes', 'executar testes', 'run test'] },
            build: { weight: 8, keywords: ['compilar', 'build', 'compilar projeto', 'make', 'cmake'] },
            git_ops: { weight: 7, keywords: ['git', 'commit', 'push', 'pull', 'branch', 'merge'] },
            compress: { weight: 6, keywords: ['compactar', 'zip', '7zip', 'compress'] },
            extract: { weight: 6, keywords: ['extrair', 'descompactar', 'unzip', 'extract'] },
            pdf_extract: { weight: 7, keywords: ['pdf', 'extrair texto pdf', 'pdftotext'] },
            video_process: { weight: 6, keywords: ['video', 'ffmpeg', 'converter video'] },
            dependency_mgmt: { weight: 6, keywords: ['dependencias', 'instalar pacote', 'add package', 'cargo', 'npm install'] }
        };

        const scores = {};
        for (const [intent, { weight, keywords }] of Object.entries(intentMap)) {
            let score = 0;
            for (const kw of keywords) {
                if (lower.includes(kw)) score += weight;
            }
            if (score > 0) scores[intent] = score;
        }

        const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
        return { primary: sorted[0]?.[0], all: scores, text };
    }

    _findCandidates(understanding, context) {
        const candidates = [];
        const availableTools = this.catalog.listEnabled();

        for (const tool of availableTools) {
            const relevance = this._calculateRelevance(tool, understanding, context);
            if (relevance > 0) {
                candidates.push({ tool, relevance, understanding });
            }
        }

        return candidates.sort((a, b) => b.relevance - a.relevance);
    }

    _calculateRelevance(tool, understanding, context) {
        let score = 0;

        for (const [intent, intentScore] of Object.entries(understanding.all)) {
            const toolIntents = this._getToolIntents(tool.id);
            for (const toolIntent of toolIntents) {
                if (toolIntent === intent) score += intentScore * 2;
                if (this._intentsRelated(toolIntent, intent)) score += intentScore * 0.5;
            }
        }

        if (context.workspacePath && tool.category === 'filesystem_write') {
            const hasWorkspace = !!context.workspacePath;
            if (!hasWorkspace) score -= 50;
        }

        if (tool.deprecated) score -= 100;
        if (tool.verificationStatus === 'failed') score -= 80;
        if (tool.verificationStatus === 'verified') score += 10;

        const riskPenalty = { none: 0, low: 0, medium: -5, high: -20, critical: -50 };
        score += riskPenalty[tool.riskLevel] || 0;

        score += Math.min(tool.usageCount * 0.1, 5);
        score += tool.successRate * 10;

        return Math.max(0, score);
    }

    _getToolIntents(id) {
        const intentMap = {
            node: ['execute_js', 'run_npm'],
            python: ['execute_python', 'run_pip'],
            clang: ['build', 'compile_c', 'compile_cpp'],
            clangxx: ['build', 'compile_cpp'],
            cmake: ['build', 'configure'],
            ninja: ['build'],
            ffmpeg: ['video_process'],
            ffprobe: ['video_process'],
            pdftotext: ['pdf_extract'],
            sevenzip: ['compress', 'extract'],
            git: ['git_ops'],
            rustc: ['build'],
            cargo: ['build', 'dependency_mgmt', 'run_tests']
        };
        return intentMap[id] || [];
    }

    _intentsRelated(a, b) {
        const groups = [
            ['read_file', 'write_file', 'edit_file', 'list_dir', 'search', 'analyze_code'],
            ['build', 'run_tests', 'compile_c', 'compile_cpp'],
            ['git_ops', 'version_control'],
            ['compress', 'extract'],
            ['video_process'],
            ['pdf_extract']
        ];
        return groups.some(g => g.includes(a) && g.includes(b));
    }

    _rankCandidates(candidates, understanding, context) {
        return candidates.map(c => ({
            ...c,
            finalScore: c.relevance + (c.tool.successRate * 5) - (c.tool.avgDurationMs / 10000)
        })).sort((a, b) => b.finalScore - a.finalScore);
    }

    _selectOptimal(ranked, understanding, context) {
        if (ranked.length === 0) return [];

        const primary = ranked[0];
        const selected = [primary];

        if (understanding.primary && understanding.primary !== 'question') {
            const complementary = ranked.slice(1).filter(c =>
                this._toolsComplementary(primary.tool.id, c.tool.id)
            );
            selected.push(...complementary.slice(0, 2));
        }

        return selected;
    }

    _toolsComplementary(a, b) {
        const pairs = [
            ['filesystem_read_text_file', 'filesystem_write_file'],
            ['filesystem_list_directory', 'filesystem_read_text_file'],
            ['filesystem_search_files', 'filesystem_read_text_file'],
            ['git', 'filesystem_read_text_file'],
            ['cargo', 'rustc'],
            ['cmake', 'ninja'],
            ['clang', 'ninja']
        ];
        return pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
    }

    _generateReasoning(selected, understanding, context) {
        if (selected.length === 0) return 'Nenhuma ferramenta adequada encontrada';

        const primary = selected[0];
        let reasoning = `Ferramenta principal: ${primary.tool.label} (${primary.tool.id}) - `;
        reasoning += `Relevancia: ${primary.relevance.toFixed(1)}, `;
        reasoning += `Risco: ${primary.tool.riskLevel}, `;
        reasoning += `Verificacao: ${primary.tool.verificationStatus}`;

        if (selected.length > 1) {
            reasoning += '. Complementares: ' + selected.slice(1).map(s => s.tool.label).join(', ');
        }

        if (understanding.missingInfo?.length) {
            reasoning += '. ATENCAO: Informacoes faltantes: ' + understanding.missingInfo.join(', ');
        }

        return reasoning;
    }

    selectToolChain(goal, context = {}) {
        return this.selectForGoal(goal, context);
    }

    _buildExecutionChain(tools, understanding) {
        const chain = [];
        let remaining = [...tools];

        while (remaining.length > 0) {
            const next = remaining.find(candidate => {
                const deps = this._getToolDependencies(candidate.tool.id);
                return deps.every(d => chain.some(c => c.toolId === d) ||
                    remaining.some(r => r.tool.id === d));
            }) || remaining[0];
            const toolId = next.tool.id;

            chain.push({
                order: chain.length + 1,
                id: toolId,
                toolId,
                label: next.tool.label || toolId,
                input: next.input && typeof next.input === 'object' ? { ...next.input } : {},
                required: true
            });
            remaining = remaining.filter(candidate => candidate.tool.id !== toolId);
        }

        return chain;
    }

    _getToolDependencies(id) {
        const tool = this.catalog.getTool(id);
        return tool?.dependencies || [];
    }
}

class ToolChainer {
    constructor(options = {}) {
        this.catalog = options.catalog || null;
        this.selector = options.selector || null;
        this.executor = options.executor || null;
    }

    async executeChain(chain, initialInput, context = {}) {
        const results = [];
        let currentInput = initialInput;

        for (const step of chain) {
            const requestedId = step.toolId || step.id;
            const tool = requestedId ? this.catalog.getTool(requestedId) : null;
            if (!tool) {
                results.push({ step: step.order, tool: requestedId || null, error: 'Ferramenta nao encontrada', success: false });
                break;
            }

            const input = this._prepareInput(step, currentInput, results);
            const result = await this._executeTool(tool, input, context);

            results.push({
                step: step.order,
                tool: tool.id,
                input,
                output: result,
                success: result.success !== false,
                durationMs: result.durationMs
            });

            if (result.success === false && step.required !== false) {
                break;
            }

            currentInput = this._extractOutput(result);
        }

        return { results, finalOutput: currentInput, completed: results.every(r => r.success !== false) };
    }

    _prepareInput(step, previousOutput, allResults) {
        const input = { ...step.input };
        if (previousOutput) input.previousOutput = previousOutput;
        if (allResults.length > 0) input.previousResults = allResults;
        return input;
    }

    async _executeTool(tool, input, context) {
        if (!this.executor) {
            return { success: false, error: 'Executor nao configurado', tool: tool.id };
        }
        return await this.executor(tool.id, input, context);
    }

    _extractOutput(result) {
        if (result.output) return result.output;
        if (result.stdout) return result.stdout;
        return result;
    }

    buildChainFromGoal(goal, context = {}) {
        if (!this.selector) throw new Error('Selector nao configurado');
        const selection = this.selector.selectToolChain(goal, context);
        if (Array.isArray(selection.chain) && selection.chain.length > 0) return selection.chain;
        return selection.selected
            .filter(id => typeof id === 'string' && id.length > 0)
            .map((id, i) => ({ id, toolId: id, order: i + 1, input: {}, required: true }));
    }
}

class ToolIntelligence {
    constructor(options = {}) {
        this.catalog = new ToolCatalog(options);
        this.selector = new ToolSelector({ catalog: this.catalog, contextAnalyzer: options.contextAnalyzer });
        this.chainer = new ToolChainer({ catalog: this.catalog, selector: this.selector, executor: options.executor });
    }

    async initialize(options = {}) {
        if (options.forceSync) {
            await this.catalog.sync(true);
        } else if (!this.catalog.lastSync) {
            await this.catalog.sync(false);
        }
        return this.catalog.getStats();
    }

    getCatalog() {
        return this.catalog;
    }

    getSelector() {
        return this.selector;
    }

    getChainer() {
        return this.chainer;
    }

    async selectForGoal(goal, context = {}) {
        return this.selector.selectForGoal(goal, context);
    }

    async executeChain(chain, input, context = {}) {
        return this.chainer.executeChain(chain, input, context);
    }

    async executeGoal(goal, input, context = {}) {
        const selection = await this.selectForGoal(goal, context);
        if (!selection.selected || selection.selected.length === 0) {
            return {
                results: [], finalOutput: input, completed: false,
                error: 'Nenhuma ferramenta selecionada para o objetivo'
            };
        }

        const chain = Array.isArray(selection.chain) && selection.chain.length > 0
            ? selection.chain
            : this.chainer.buildChainFromGoal(goal, context);
        const selectedIds = new Set(selection.selected);
        const divergent = chain.find(step => !selectedIds.has(step.toolId || step.id));
        if (divergent) {
            return {
                results: [{
                    step: divergent.order || 1,
                    tool: divergent.toolId || divergent.id || null,
                    error: 'Cadeia divergente da selecao',
                    success: false
                }],
                finalOutput: input,
                completed: false,
                error: 'Cadeia divergente da selecao'
            };
        }

        return this.chainer.executeChain(chain, input, context);
    }

    getTool(id) {
        return this.catalog.getTool(id);
    }

    getStats() {
        return this.catalog.getStats();
    }
}

module.exports = {
    ToolIntelligence,
    ToolCatalog,
    ToolSelector,
    ToolChainer,
    TOOL_CATEGORIES,
    TOOL_RISK_LEVELS,
    COMPATIBILITY_STATUS,
    generateToolId,
    nowISO
};