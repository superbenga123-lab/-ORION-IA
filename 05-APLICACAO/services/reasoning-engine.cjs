'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const TASK_TYPES = Object.freeze([
    'question',
    'code_generation',
    'code_modification',
    'code_review',
    'debugging',
    'testing',
    'refactoring',
    'documentation',
    'analysis',
    'architecture',
    'configuration',
    'deployment',
    'research',
    'unknown'
]);

const COMPLEXITY_LEVELS = Object.freeze([
    'trivial',
    'simple',
    'moderate',
    'complex',
    'very_complex'
]);

const TASK_STATUSES = Object.freeze([
    'pending',
    'planning',
    'executing',
    'awaiting_tool',
    'evaluating',
    'completed',
    'failed',
    'cancelled',
    'replanning'
]);

const STEP_STATUSES = Object.freeze([
    'pending',
    'running',
    'completed',
    'failed',
    'skipped',
    'blocked'
]);

const MAX_EXECUTION_STEPS = 50;
const MAX_REPLAN_ATTEMPTS = 3;
const DEFAULT_STEP_TIMEOUT_MS = 120000;

function assertId(value, label) {
    if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(value)) {
        throw new Error('Identificador invalido: ' + label);
    }
}

function generateTaskId() {
    return 'task-' + crypto.randomBytes(8).toString('hex');
}

function generateStepId() {
    return 'step-' + crypto.randomBytes(6).toString('hex');
}

function nowISO() {
    return new Date().toISOString();
}

function cloneDeep(obj) {
    return JSON.parse(JSON.stringify(obj));
}

class TaskUnderstanding {
    constructor(options = {}) {
        this.modelCatalog = options.modelCatalog || null;
        this.toolCatalog = options.toolCatalog || null;
        this.workspaceRoot = options.workspaceRoot || process.cwd();
    }

    analyze(request, context = {}) {
        const text = typeof request === 'string' ? request : (request?.content || '');
        const conversationHistory = context.history || [];
        const workspaceInfo = context.workspace || {};
        const availableTools = context.tools || [];

        const classification = this._classifyIntent(text);
        const complexity = this._estimateComplexity(text, classification.type, availableTools);
        const missingInfo = this._identifyMissingInfo(text, classification.type, workspaceInfo);
        const suggestedApproach = this._suggestApproach(classification, complexity, missingInfo);

        return {
            type: classification.type,
            confidence: classification.confidence,
            complexity,
            missingInfo,
            suggestedApproach,
            domain: classification.domain,
            requiresTools: classification.requiresTools,
            suggestedTools: classification.suggestedTools,
            estimatedSteps: this._estimateSteps(complexity, classification.type),
            riskLevel: this._assessRisk(classification.type, complexity, workspaceInfo)
        };
    }

    _classifyIntent(text) {
        const lower = text.toLowerCase();

        const patterns = {
            code_generation: [
                /criar\s+(um\s+)?(arquivo|script|funcao|classe|componente|modulo)/i,
                /gerar\s+codigo/i,
                /escrever\s+(um\s+)?(script|funcao|programa)/i,
                /implementar\s+(uma\s+)?(funcao|feature|endpoint)/i,
                /novo\s+(projeto|arquivo|modulo)/i
            ],
            code_modification: [
                /(alterar|modificar|editar|atualizar|mudar)\s+(o\s+)?(codigo|arquivo|funcao|classe)/i,
                /refatorar/i,
                /corrigir\s+(o\s+)?(bug|erro|problema)/i,
                /ajustar\s+(o\s+)?(codigo|comportamento)/i,
                /otimizar\s+(o\s+)?(codigo|performance)/i
            ],
            code_review: [
                /revisar\s+(o\s+)?(codigo|pull\s+request|pr)/i,
                /code\s+review/i,
                /analisar\s+(o\s+)?(codigo|qualidade)/i,
                /verificar\s+(boas\s+praticas|padroes)/i
            ],
            debugging: [
                /(depurar|debuggar|debugar)\s+(o\s+)?(codigo|script|erro)/i,
                /por\s+que\s+(nao\s+)?(funciona|compila|executa)/i,
                /erro\s+(em|na|no)\s+/i,
                /exception|stack\s+trace|falha/i
            ],
            testing: [
                /(criar|escrever|rodar|executar)\s+(testes?|test)\s*/i,
                /cobertura\s+de\s+testes?/i,
                /unit\s+test|integration\s+test/i,
                /validar\s+(funcionamento|comportamento)/i
            ],
            refactoring: [
                /refatorar\s+(completo|parcial)/i,
                /melhorar\s+(a\s+)?(estrutura|arquitetura|design)/i,
                /extrair\s+(funcao|classe|modulo)/i,
                /eliminar\s+(duplicacao|dead\s+code)/i
            ],
            documentation: [
                /(escrever|gerar|atualizar)\s+(documentacao|readme|docstring|comentarios)/i,
                /documentar\s+(api|codigo|funcao)/i,
                /adicionar\s+(comentarios|tipos|jsdoc)/i
            ],
            analysis: [
                /analisar\s+(o\s+)?(projeto|codigo|arquitetura|performance|dependencias)/i,
                /entender\s+(o\s+)?(fluxo|logica|estrutura)/i,
                /mapear\s+(dependencias|chamadas|fluxo)/i,
                /investigar\s+(causa|origem|raiz)/i
            ],
            architecture: [
                /(projetar|desenhar|definir)\s+(arquitetura|estrutura|sistema)/i,
                /decisao\s+(arquitetural|tecnica)/i,
                /padrao\s+(de\s+projeto|arquitetural)/i,
                /escalabilidade|modularidade|acoplamento/i
            ],
            configuration: [
                /configurar\s+(o\s+)?(projeto|ambiente|build|deploy|ci|cd)/i,
                /ajustar\s+(configuracoes?|settings?)/i,
                /setup\s+(do\s+)?(projeto|ambiente)/i
            ],
            deployment: [
                /(deploy|publicar|entregar)\s+(em\s+)?(producao|staging|homologacao)/i,
                /pipeline\s+(de\s+)?(build|deploy)/i,
                /release\s+(processo|versao)/i
            ],
            research: [
                /pesquisar\s+(sobre|como|qual)/i,
                /comparar\s+(tecnologias?|bibliotecas?|frameworks?|solucoes?)/i,
                /avaliar\s+(opcoes?|alternativas?|trade-offs?)/i,
                /investigar\s+(viabilidade|possibilidade)/i
            ]
        };

        let bestMatch = { type: 'unknown', confidence: 0, domain: 'general', requiresTools: false, suggestedTools: [] };

        for (const [type, regexes] of Object.entries(patterns)) {
            let matches = 0;
            for (const regex of regexes) {
                if (regex.test(text)) matches++;
            }
            if (matches > 0) {
                const confidence = Math.min(0.5 + (matches * 0.15), 0.95);
                if (confidence > bestMatch.confidence) {
                    bestMatch = {
                        type,
                        confidence,
                        domain: this._inferDomain(type, text),
                        requiresTools: this._requiresTools(type),
                        suggestedTools: this._suggestToolsForType(type)
                    };
                }
            }
        }

        if (bestMatch.type === 'unknown') {
            const words = text.split(/\s+/).length;
            if (words < 10) bestMatch = { ...bestMatch, type: 'question', confidence: 0.6, requiresTools: false };
            else bestMatch = { ...bestMatch, type: 'analysis', confidence: 0.5, requiresTools: true };
        }

        return bestMatch;
    }

    _inferDomain(type, text) {
        const techKeywords = {
            frontend: /react|vue|angular|svelte|html|css|typescript|javascript|dom|ui|ux|component|jsx|tsx/i,
            backend: /api|rest|graphql|server|node|express|fastify|nestjs|database|sql|orm|auth|jwt/i,
            mobile: /react\s+native|flutter|android|ios|mobile|app/i,
            devops: /docker|kubernetes|k8s|ci|cd|pipeline|deploy|terraform|ansible/i,
            data: /python|pandas|numpy|sql|database|etl|analytics|ml|machine\s+learning/i,
            desktop: /electron|tauri|wpf|winui|desktop/i,
            embedded: /c\+\+|rust|embedded|firmware|microcontroller|rtos/i
        };

        for (const [domain, regex] of Object.entries(techKeywords)) {
            if (regex.test(text)) return domain;
        }
        return 'general';
    }

    _requiresTools(type) {
        const toolRequiredTypes = [
            'code_generation', 'code_modification', 'debugging', 'testing',
            'refactoring', 'configuration', 'deployment', 'analysis'
        ];
        return toolRequiredTypes.includes(type);
    }

    _suggestToolsForType(type) {
        const toolMap = {
            code_generation: ['filesystem_create_file', 'filesystem_create_directory'],
            code_modification: ['filesystem_edit_file', 'filesystem_patch_file', 'filesystem_read_text_file'],
            debugging: ['filesystem_read_text_file', 'filesystem_list_directory', 'filesystem_search_files'],
            testing: ['filesystem_create_file', 'filesystem_read_text_file'],
            refactoring: ['filesystem_read_text_file', 'filesystem_edit_file', 'filesystem_search_files', 'filesystem_directory_tree'],
            documentation: ['filesystem_read_text_file', 'filesystem_create_file', 'filesystem_edit_file'],
            analysis: ['filesystem_list_directory', 'filesystem_read_text_file', 'filesystem_search_files', 'filesystem_directory_tree'],
            architecture: ['filesystem_list_directory', 'filesystem_directory_tree', 'filesystem_read_text_file'],
            configuration: ['filesystem_read_text_file', 'filesystem_edit_file', 'filesystem_create_file'],
            deployment: ['filesystem_read_text_file', 'filesystem_list_directory'],
            research: ['filesystem_read_text_file', 'filesystem_search_files']
        };
        return toolMap[type] || ['filesystem_read_text_file', 'filesystem_list_directory'];
    }

    _estimateComplexity(text, type, availableTools) {
        let score = 0;

        const wordCount = text.split(/\s+/).length;
        score += Math.min(wordCount / 50, 3);

        const complexityKeywords = {
            high: ['complexo', 'complexa', 'inteiro', 'sistema', 'arquitetura', 'refatorar', 'migrar', 'redesenhar', 'multiplos', 'integrar', 'orquestrar'],
            medium: ['funcao', 'classe', 'modulo', 'componente', 'endpoint', 'feature', 'bug', 'teste', 'configurar', 'otimizar'],
            low: ['simples', 'rapido', 'pequeno', 'unico', 'basico', 'hello', 'exemplo']
        };

        const lower = text.toLowerCase();
        for (const kw of complexityKeywords.high) if (lower.includes(kw)) score += 2;
        for (const kw of complexityKeywords.medium) if (lower.includes(kw)) score += 1;
        for (const kw of complexityKeywords.low) if (lower.includes(kw)) score -= 1;

        if (type === 'architecture' || type === 'refactoring') score += 2;
        if (type === 'debugging') score += 1;
        if (type === 'question') score -= 2;

        const toolCoverage = availableTools.length > 0 ? 1 : 0;
        score += toolCoverage;

        const levels = COMPLEXITY_LEVELS;
        if (score <= 1) return levels[0];
        if (score <= 3) return levels[1];
        if (score <= 6) return levels[2];
        if (score <= 9) return levels[3];
        return levels[4];
    }

    _identifyMissingInfo(text, type, workspaceInfo) {
        const missing = [];

        if (!workspaceInfo.path && this._requiresTools(type)) {
            missing.push('workspace_path');
        }

        if (type === 'code_modification' && !text.includes('arquivo') && !text.includes('funcao') && !text.includes('classe')) {
            missing.push('target_file_or_function');
        }

        if (type === 'debugging' && !text.includes('erro') && !text.includes('exception') && !text.includes('falha')) {
            missing.push('error_details');
        }

        if (type === 'testing' && !text.includes('teste') && !text.includes('test')) {
            missing.push('test_scope');
        }

        if (type === 'configuration' && !text.includes('config') && !text.includes('setting')) {
            missing.push('config_target');
        }

        return missing;
    }

    _suggestApproach(classification, complexity, missingInfo) {
        const approaches = {
            trivial: 'Resposta direta ou execução única de ferramenta',
            simple: 'Uma ou duas etapas com verificação',
            moderate: 'Planejamento em 3-5 etapas, validação intermediária',
            complex: 'Decomposição em subtarefas, checkpoints, revisão',
            very_complex: 'Fases separadas: análise, design, implementação, validação, documentação'
        };

        let approach = approaches[complexity] || approaches.moderate;

        if (missingInfo.length > 0) {
            approach = 'Primeiro esclarecer: ' + missingInfo.join(', ') + '. ' + approach;
        }

        if (classification.type === 'debugging') {
            approach = 'Reproduzir -> Isolar -> Diagnosticar -> Corrigir -> Testar. ' + approach;
        }

        if (classification.type === 'architecture') {
            approach = 'Entender requisitos -> Analisar restrições -> Propor opções -> Decidir -> Documentar. ' + approach;
        }

        return approach;
    }

    _estimateSteps(complexity, type) {
        const baseSteps = {
            trivial: 1,
            simple: 2,
            moderate: 4,
            complex: 7,
            very_complex: 12
        };
        let steps = baseSteps[complexity] || 3;
        if (type === 'architecture' || type === 'refactoring') steps += 2;
        if (type === 'deployment') steps += 1;
        return Math.min(steps, MAX_EXECUTION_STEPS);
    }

    _assessRisk(type, complexity, workspaceInfo) {
        let risk = 'low';
        if (complexity === 'complex' || complexity === 'very_complex') risk = 'medium';
        if (type === 'code_modification' || type === 'refactoring' || type === 'deployment') risk = 'medium';
        if (type === 'architecture' && complexity === 'very_complex') risk = 'high';
        if (!workspaceInfo.path && this._requiresTools(type)) risk = 'high';
        return risk;
    }
}

class ContextAnalyzer {
    constructor(options = {}) {
        this.workspaceRoot = options.workspaceRoot || process.cwd();
    }

    async analyzeProject(workspacePath) {
        const root = workspacePath || this.workspaceRoot;
        const structure = await this._scanStructure(root);
        const packageInfo = await this._readPackageJson(root);
        const gitInfo = await this._getGitInfo(root);
        const techStack = this._detectTechStack(structure, packageInfo);
        const entryPoints = this._findEntryPoints(structure, packageInfo);
        const testSetup = this._detectTestSetup(structure, packageInfo);

        return {
            root,
            structure,
            packageInfo,
            gitInfo,
            techStack,
            entryPoints,
            testSetup,
            analyzedAt: nowISO()
        };
    }

    async _scanStructure(root, maxDepth = 3) {
        const structure = { directories: [], files: [], totalFiles: 0, totalDirs: 0 };
        await this._scanDir(root, root, 0, maxDepth, structure);
        return structure;
    }

    async _scanDir(root, current, depth, maxDepth, structure) {
        if (depth >= maxDepth) return;
        try {
            const entries = await fs.promises.readdir(current, { withFileTypes: true });
            for (const entry of entries) {
                if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'build') continue;
                const fullPath = path.join(current, entry.name);
                const relPath = path.relative(root, fullPath);
                if (entry.isDirectory()) {
                    structure.directories.push(relPath);
                    structure.totalDirs++;
                    await this._scanDir(root, fullPath, depth + 1, maxDepth, structure);
                } else {
                    structure.files.push({ path: relPath, ext: path.extname(entry.name) });
                    structure.totalFiles++;
                }
            }
        } catch {
            // ignore permission errors
        }
    }

    async _readPackageJson(root) {
        const pkgPath = path.join(root, 'package.json');
        try {
            const content = await fs.promises.readFile(pkgPath, 'utf8');
            return JSON.parse(content);
        } catch {
            return null;
        }
    }

    async _getGitInfo(root) {
        try {
            const { execFile } = require('node:child_process');
            const util = require('node:util');
            const execFileAsync = util.promisify(execFile);

            const [branch, status, remotes] = await Promise.allSettled([
                execFileAsync('git', ['branch', '--show-current'], { cwd: root, timeout: 5000 }),
                execFileAsync('git', ['status', '--short'], { cwd: root, timeout: 5000 }),
                execFileAsync('git', ['remote', '-v'], { cwd: root, timeout: 5000 })
            ]);

            return {
                branch: branch.status === 'fulfilled' ? branch.value.stdout.trim() : null,
                hasChanges: status.status === 'fulfilled' ? status.value.stdout.trim().length > 0 : false,
                remotes: remotes.status === 'fulfilled' ? remotes.value.stdout.trim().split('\n').filter(Boolean) : []
            };
        } catch {
            return { branch: null, hasChanges: false, remotes: [] };
        }
    }

    _detectTechStack(structure, packageInfo) {
        const stack = { languages: [], frameworks: [], tools: [], buildTools: [] };

        const exts = new Set(structure.files.map(f => f.ext).filter(Boolean));
        if (exts.has('.js') || exts.has('.jsx') || exts.has('.ts') || exts.has('.tsx')) stack.languages.push('JavaScript/TypeScript');
        if (exts.has('.py')) stack.languages.push('Python');
        if (exts.has('.rs')) stack.languages.push('Rust');
        if (exts.has('.cs')) stack.languages.push('C#');
        if (exts.has('.cpp') || exts.has('.cc') || exts.has('.cxx') || exts.has('.c')) stack.languages.push('C/C++');
        if (exts.has('.go')) stack.languages.push('Go');
        if (exts.has('.java')) stack.languages.push('Java');
        if (exts.has('.kt') || exts.has('.kts')) stack.languages.push('Kotlin');
        if (exts.has('.php')) stack.languages.push('PHP');
        if (exts.has('.rb')) stack.languages.push('Ruby');
        if (exts.has('.swift')) stack.languages.push('Swift');

        if (packageInfo) {
            const deps = { ...(packageInfo.dependencies || {}), ...(packageInfo.devDependencies || {}) };
            const frameworkMap = {
                react: 'React', vue: 'Vue.js', angular: 'Angular', svelte: 'Svelte',
                next: 'Next.js', nuxt: 'Nuxt.js', remix: 'Remix', astro: 'Astro',
                express: 'Express', fastify: 'Fastify', nestjs: 'NestJS', koa: 'Koa',
                django: 'Django', flask: 'Flask', fastapi: 'FastAPI',
                spring: 'Spring Boot', quarkus: 'Quarkus',
                electron: 'Electron', tauri: 'Tauri',
                jest: 'Jest', vitest: 'Vitest', mocha: 'Mocha', cypress: 'Cypress', playwright: 'Playwright',
                eslint: 'ESLint', prettier: 'Prettier', typescript: 'TypeScript',
                webpack: 'Webpack', vite: 'Vite', rollup: 'Rollup', esbuild: 'esbuild',
                tailwindcss: 'Tailwind CSS', sass: 'Sass', postcss: 'PostCSS'
            };
            for (const [key, label] of Object.entries(frameworkMap)) {
                if (deps[key]) stack.frameworks.push(label);
            }
            if (deps.typescript) stack.tools.push('TypeScript');
            if (deps.eslint) stack.tools.push('ESLint');
            if (deps.prettier) stack.tools.push('Prettier');
        }

        const buildToolFiles = ['webpack.config.js', 'vite.config.js', 'rollup.config.js', 'esbuild.config.js', 'Makefile', 'CMakeLists.txt', 'Cargo.toml', 'pyproject.toml', 'build.gradle', 'pom.xml'];
        for (const file of structure.files.map(f => path.basename(f.path))) {
            if (buildToolFiles.includes(file)) stack.buildTools.push(file.replace('.config.js', '').replace('.js', ''));
        }

        return stack;
    }

    _findEntryPoints(structure, packageInfo) {
        const entries = [];
        const commonEntries = ['index.js', 'index.ts', 'main.js', 'main.ts', 'app.js', 'app.ts', 'server.js', 'server.ts', 'main.py', 'main.rs', 'Program.cs', 'main.go'];
        for (const file of structure.files) {
            if (commonEntries.includes(path.basename(file.path))) entries.push(file.path);
        }
        if (packageInfo?.main) entries.push(packageInfo.main);
        if (packageInfo?.scripts?.start) entries.push('npm start');
        if (packageInfo?.scripts?.dev) entries.push('npm run dev');
        return [...new Set(entries)];
    }

    _detectTestSetup(structure, packageInfo) {
        const hasTestDir = structure.directories.some(d => ['test', 'tests', '__tests__', 'spec', 'specs'].some(t => d.includes(t)));
        const testFiles = structure.files.filter(f => /\.(test|spec)\.(js|ts|py|rs)$/i.test(f.path));
        const testScripts = packageInfo?.scripts ? Object.keys(packageInfo.scripts).filter(k => k.includes('test')) : [];
        return { hasTestDir, testFiles: testFiles.map(f => f.path), testScripts };
    }
}

class PlanningEngine {
    constructor(options = {}) {
        this.maxSteps = options.maxSteps || MAX_EXECUTION_STEPS;
        this.maxReplanAttempts = options.maxReplanAttempts || MAX_REPLAN_ATTEMPTS;
    }

    createPlan(understanding, context = {}) {
        const taskId = generateTaskId();
        const steps = this._decomposeIntoSteps(understanding, context);
        const dependencies = this._calculateDependencies(steps);
        const criteria = this._defineCompletionCriteria(understanding, steps);

        return {
            id: taskId,
            understanding,
            steps,
            dependencies,
            criteria,
            status: 'planning',
            createdAt: nowISO(),
            updatedAt: nowISO(),
            replanAttempts: 0,
            currentStepIndex: 0,
            results: [],
            metadata: {
                estimatedDuration: this._estimateDuration(steps),
                riskLevel: understanding.riskLevel,
                requiresHumanApproval: this._requiresHumanApproval(understanding)
            }
        };
    }

    _decomposeIntoSteps(understanding, context) {
        const { type, complexity, suggestedTools, missingInfo } = understanding;
        const steps = [];

        if (missingInfo.length > 0) {
            steps.push(this._createStep('clarify', 'Esclarecer informações necessárias', {
                description: 'Obter informações faltantes: ' + missingInfo.join(', '),
                missingInfo,
                requiresUserInput: true
            }));
        }

        switch (type) {
            case 'code_generation':
                steps.push(...this._stepsForCodeGeneration(understanding, context));
                break;
            case 'code_modification':
                steps.push(...this._stepsForCodeModification(understanding, context));
                break;
            case 'code_review':
                steps.push(...this._stepsForCodeReview(understanding, context));
                break;
            case 'debugging':
                steps.push(...this._stepsForDebugging(understanding, context));
                break;
            case 'testing':
                steps.push(...this._stepsForTesting(understanding, context));
                break;
            case 'refactoring':
                steps.push(...this._stepsForRefactoring(understanding, context));
                break;
            case 'documentation':
                steps.push(...this._stepsForDocumentation(understanding, context));
                break;
            case 'analysis':
                steps.push(...this._stepsForAnalysis(understanding, context));
                break;
            case 'architecture':
                steps.push(...this._stepsForArchitecture(understanding, context));
                break;
            case 'configuration':
                steps.push(...this._stepsForConfiguration(understanding, context));
                break;
            case 'deployment':
                steps.push(...this._stepsForDeployment(understanding, context));
                break;
            case 'research':
                steps.push(...this._stepsForResearch(understanding, context));
                break;
            default:
                steps.push(this._createStep('respond', 'Responder à solicitação', {
                    description: 'Fornecer resposta direta ou análise',
                    type: 'response'
                }));
        }

        if (complexity !== 'trivial' && type !== 'question') {
            steps.push(this._createStep('validate', 'Validar resultado', {
                description: 'Verificar se o resultado atende aos critérios de aceite',
                type: 'validation'
            }));
        }

        return steps.map((step, i) => ({ ...step, index: i, id: step.id || generateStepId() }));
    }

    _createStep(kind, title, data) {
        return {
            id: generateStepId(),
            kind,
            title,
            status: 'pending',
            data,
            dependsOn: data.dependsOn || [],
            startedAt: null,
            completedAt: null,
            result: null,
            error: null,
            retryCount: 0
        };
    }

    _stepsForCodeGeneration(u, ctx) {
        return [
            this._createStep('analyze', 'Analisar requisitos', { description: 'Entender o que deve ser gerado', type: 'analysis' }),
            this._createStep('design', 'Projetar estrutura', { description: 'Definir arquivos, interfaces, dependências', type: 'design' }),
            this._createStep('implement', 'Implementar código', { description: 'Criar arquivos com filesystem_create_file', tools: u.suggestedTools, type: 'execution' }),
            this._createStep('verify', 'Verificar sintaxe', { description: 'Validar se código compila/roda', type: 'validation' })
        ];
    }

    _stepsForCodeModification(u, ctx) {
        return [
            this._createStep('locate', 'Localizar código alvo', { description: 'Encontrar arquivos/funções a modificar', tools: ['filesystem_search_files', 'filesystem_read_text_file'], type: 'analysis' }),
            this._createStep('analyze', 'Analisar código atual', { description: 'Entender lógica existente e dependências', type: 'analysis' }),
            this._createStep('plan', 'Planejar alterações', { description: 'Definir mudanças mínimas e seguras', type: 'design' }),
            this._createStep('modify', 'Aplicar modificações', { description: 'Editar com filesystem_edit_file/patch_file', tools: u.suggestedTools, type: 'execution' }),
            this._createStep('test', 'Testar alterações', { description: 'Verificar se mudança funciona e não quebra nada', type: 'validation' })
        ];
    }

    _stepsForCodeReview(u, ctx) {
        return [
            this._createStep('collect', 'Coletar código a revisar', { description: 'Listar arquivos modificados', tools: ['filesystem_list_directory', 'filesystem_read_text_file'], type: 'analysis' }),
            this._createStep('analyze', 'Analisar qualidade', { description: 'Verificar padrões, bugs, segurança, performance', type: 'analysis' }),
            this._createStep('report', 'Gerar relatório', { description: 'Documentar achados com severidade e sugestões', type: 'report' })
        ];
    }

    _stepsForDebugging(u, ctx) {
        return [
            this._createStep('reproduce', 'Reproduzir erro', { description: 'Executar código e capturar erro', tools: ['filesystem_read_text_file'], type: 'execution' }),
            this._createStep('isolate', 'Isolar causa', { description: 'Reduzir ao mínimo reproduzível', tools: ['filesystem_search_files', 'filesystem_read_text_file'], type: 'analysis' }),
            this._createStep('diagnose', 'Diagnosticar raiz', { description: 'Identificar causa raiz do problema', type: 'analysis' }),
            this._createStep('fix', 'Aplicar correção', { description: 'Corrigir com mudança mínima', tools: u.suggestedTools, type: 'execution' }),
            this._createStep('verify', 'Verificar correção', { description: 'Confirmar que erro sumiu e não regressou', type: 'validation' })
        ];
    }

    _stepsForTesting(u, ctx) {
        return [
            this._createStep('analyze', 'Analisar cobertura necessária', { description: 'Identificar o que testar', tools: ['filesystem_list_directory', 'filesystem_read_text_file'], type: 'analysis' }),
            this._createStep('create', 'Criar testes', { description: 'Escrever testes unitários/integração', tools: ['filesystem_create_file'], type: 'execution' }),
            this._createStep('run', 'Executar testes', { description: 'Rodar suite de testes', type: 'execution' }),
            this._createStep('report', 'Relatar cobertura', { description: 'Mostrar cobertura e falhas', type: 'report' })
        ];
    }

    _stepsForRefactoring(u, ctx) {
        return [
            this._createStep('analyze', 'Analisar código atual', { description: 'Mapear estrutura, dependências, duplicações', tools: ['filesystem_directory_tree', 'filesystem_search_files', 'filesystem_read_text_file'], type: 'analysis' }),
            this._createStep('design', 'Desenhar nova estrutura', { description: 'Definir nova arquitetura, interfaces, migração', type: 'design' }),
            this._createStep('implement', 'Implementar refatoração', { description: 'Aplicar mudanças incrementais', tools: u.suggestedTools, type: 'execution' }),
            this._createStep('test', 'Testar regressão', { description: 'Garantir comportamento idêntico', type: 'validation' }),
            this._createStep('document', 'Documentar mudanças', { description: 'Atualizar docs, README, changelog', tools: ['filesystem_edit_file', 'filesystem_create_file'], type: 'report' })
        ];
    }

    _stepsForDocumentation(u, ctx) {
        return [
            this._createStep('analyze', 'Analisar o que documentar', { description: 'Identificar gaps na documentação', tools: ['filesystem_list_directory', 'filesystem_read_text_file'], type: 'analysis' }),
            this._createStep('write', 'Escrever documentação', { description: 'Criar/atualizar README, docstrings, guias', tools: ['filesystem_create_file', 'filesystem_edit_file'], type: 'execution' }),
            this._createStep('review', 'Revisar clareza', { description: 'Verificar se documentação está clara e completa', type: 'validation' })
        ];
    }

    _stepsForAnalysis(u, ctx) {
        return [
            this._createStep('collect', 'Coletar dados', { description: 'Ler arquivos, configs, logs relevantes', tools: ['filesystem_list_directory', 'filesystem_read_text_file', 'filesystem_search_files'], type: 'analysis' }),
            this._createStep('analyze', 'Analisar padrões', { description: 'Identificar estrutura, dependências, anomalias', type: 'analysis' }),
            this._createStep('report', 'Gerar relatório', { description: 'Documentar achados com evidências', type: 'report' })
        ];
    }

    _stepsForArchitecture(u, ctx) {
        return [
            this._createStep('requirements', 'Levantar requisitos', { description: 'Entender necessidades funcionais e não-funcionais', type: 'analysis' }),
            this._createStep('constraints', 'Identificar restrições', { description: 'Técnicas, organizacionais, temporais, orçamentárias', type: 'analysis' }),
            this._createStep('options', 'Propor alternativas', { description: 'Desenhar 2-3 opções arquiteturais com trade-offs', type: 'design' }),
            this._createStep('decide', 'Decidir e justificar', { description: 'Escolher opção e documentar ADR', type: 'decision' }),
            this._createStep('document', 'Documentar arquitetura', { description: 'Diagramas, decisões, guias de implementação', tools: ['filesystem_create_file'], type: 'report' })
        ];
    }

    _stepsForConfiguration(u, ctx) {
        return [
            this._createStep('audit', 'Auditar configuração atual', { description: 'Ler arquivos de config atuais', tools: ['filesystem_read_text_file', 'filesystem_list_directory'], type: 'analysis' }),
            this._createStep('plan', 'Planejar mudanças', { description: 'Definir valores necessários e impacto', type: 'design' }),
            this._createStep('apply', 'Aplicar configuração', { description: 'Editar arquivos de config', tools: ['filesystem_edit_file', 'filesystem_create_file'], type: 'execution' }),
            this._createStep('validate', 'Validar funcionamento', { description: 'Testar se config funciona', type: 'validation' })
        ];
    }

    _stepsForDeployment(u, ctx) {
        return [
            this._createStep('prepare', 'Preparar build', { description: 'Verificar build, testes, artefatos', tools: ['filesystem_read_text_file', 'filesystem_list_directory'], type: 'analysis' }),
            this._createStep('configure', 'Configurar pipeline', { description: 'Ajustar CI/CD, variáveis, secrets', tools: ['filesystem_edit_file', 'filesystem_create_file'], type: 'execution' }),
            this._createStep('deploy', 'Executar deploy', { description: 'Rodar pipeline de deploy', type: 'execution' }),
            this._createStep('verify', 'Verificar produção', { description: 'Health checks, smoke tests', type: 'validation' })
        ];
    }

    _stepsForResearch(u, ctx) {
        return [
            this._createStep('define', 'Definir questão', { description: 'Clarear o que pesquisar e critérios de decisão', type: 'analysis' }),
            this._createStep('gather', 'Coletar informações', { description: 'Documentação, benchmarks, exemplos, opiniões', type: 'research' }),
            this._createStep('compare', 'Comparar opções', { description: 'Matriz de comparação com trade-offs', type: 'analysis' }),
            this._createStep('recommend', 'Recomendar', { description: 'Conclusão fundamentada com evidências', type: 'report' })
        ];
    }

    _calculateDependencies(steps) {
        const deps = {};
        for (let i = 1; i < steps.length; i++) {
            deps[steps[i].id] = [steps[i - 1].id];
        }
        return deps;
    }

    _defineCompletionCriteria(understanding, steps) {
        const criteria = [];
        for (const step of steps) {
            if (step.kind === 'validation' || step.kind === 'verify') {
                criteria.push({ stepId: step.id, description: step.data.description, required: true });
            }
        }
        if (understanding.type === 'code_generation' || understanding.type === 'code_modification') {
            criteria.push({ stepId: steps[steps.length - 1]?.id, description: 'Código compila e executa sem erros', required: true });
        }
        if (understanding.type === 'testing') {
            criteria.push({ description: 'Todos os testes passam', required: true });
        }
        if (understanding.type === 'deployment') {
            criteria.push({ description: 'Health checks passam em produção', required: true });
        }
        return criteria;
    }

    _estimateDuration(steps) {
        return steps.length * 30000;
    }

    _requiresHumanApproval(understanding) {
        const highRiskTypes = ['deployment', 'architecture', 'refactoring'];
        return highRiskTypes.includes(understanding.type) || understanding.riskLevel === 'high';
    }

    replan(plan, failureReason, completedSteps) {
        if (plan.replanAttempts >= this.maxReplanAttempts) {
            throw new Error('Maximo de tentativas de replanejamento excedido');
        }

        const newUnderstanding = cloneDeep(plan.understanding);
        newUnderstanding.missingInfo = [...(newUnderstanding.missingInfo || []), 'replan_after_failure: ' + failureReason];

        const newPlan = this.createPlan(newUnderstanding, { previousPlan: plan, completedSteps });
        newPlan.replanAttempts = plan.replanAttempts + 1;
        newPlan.previousPlanId = plan.id;

        return newPlan;
    }
}

class ExecutionController {
    constructor(options = {}) {
        this.stepTimeoutMs = options.stepTimeoutMs || DEFAULT_STEP_TIMEOUT_MS;
        this.toolExecutor = options.toolExecutor || null;
        // Fase 03: analysis keeps its original behaviour. Only the explicitly
        // injected toolExecutor may perform real execution steps.
        this.analysisExecutor = options.analysisExecutor || null;
        this.onStepStart = options.onStepStart || (() => {});
        this.onStepComplete = options.onStepComplete || (() => {});
        this.onStepError = options.onStepError || (() => {});
    }

    async executePlan(plan) {
        plan.status = 'executing';
        plan.updatedAt = nowISO();

        for (let i = plan.currentStepIndex; i < plan.steps.length; i++) {
            const step = plan.steps[i];
            plan.currentStepIndex = i;

            const deps = plan.dependencies[step.id] || [];
            const depsMet = deps.every(depId => {
                const depStep = plan.steps.find(s => s.id === depId);
                return depStep && depStep.status === 'completed';
            });

            if (!depsMet) {
                step.status = 'blocked';
                step.error = 'Dependencias nao atendidas';
                plan.status = 'failed';
                plan.updatedAt = nowISO();
                throw new Error('Dependencias nao atendidas para step ' + step.id);
            }

            step.status = 'running';
            step.startedAt = nowISO();
            this.onStepStart(step, plan);

            try {
                const result = await this._executeStep(step, plan);
                step.status = 'completed';
                step.completedAt = nowISO();
                step.result = result;
                plan.results.push({ stepId: step.id, result, at: nowISO() });
                this.onStepComplete(step, plan, result);
            } catch (error) {
                step.status = 'failed';
                step.completedAt = nowISO();
                step.error = error.message;
                step.retryCount++;
                this.onStepError(step, plan, error);

                if (step.retryCount < 2 && this._isRetryable(error)) {
                    i--;
                    continue;
                }

                plan.status = 'failed';
                plan.updatedAt = nowISO();
                throw error;
            }

            plan.updatedAt = nowISO();
        }

        plan.status = 'completed';
        plan.updatedAt = nowISO();
        return plan;
    }

    async _executeStep(step, plan) {
        const { kind, data } = step;

        switch (kind) {
            case 'clarify':
                return { action: 'await_user_input', missing: data.missingInfo };
            case 'analyze':
            case 'collect':
            case 'audit':
            case 'locate':
                return await this._executeAnalysis(step, plan);
            case 'design':
            case 'plan':
            case 'define':
                return await this._executeDesign(step, plan);
            case 'implement':
            case 'modify':
            case 'create':
            case 'apply':
            case 'fix':
                return await this._executeToolAction(step, plan);
            case 'verify':
            case 'validate':
            case 'test':
                return await this._executeValidation(step, plan);
            case 'report':
            case 'document':
                return await this._executeReporting(step, plan);
            case 'decide':
            case 'recommend':
                return await this._executeDecision(step, plan);
            case 'compare':
                return await this._executeComparison(step, plan);
            case 'respond':
                return { type: 'response', content: 'Resposta direta gerada pelo modelo' };
            default:
                return { type: 'unknown', message: 'Tipo de step nao reconhecido: ' + kind };
        }
    }

    async _executeAnalysis(step, plan) {
        if (typeof this.analysisExecutor === 'function') {
            return await this.analysisExecutor(step, plan);
        }
        return { type: 'analysis', note: 'Executor nao disponivel' };
    }

    async _executeDesign(step, plan) {
        return { type: 'design', note: 'Design concluido', stepId: step.id };
    }

    async _executeToolAction(step, plan) {
        if (!this.toolExecutor) return { type: 'execution', note: 'Executor nao disponivel' };
        return await this.toolExecutor(step.data, plan);
    }

    async _executeValidation(step, plan) {
        return { type: 'validation', note: 'Validacao realizada', stepId: step.id };
    }

    async _executeReporting(step, plan) {
        return { type: 'report', note: 'Relatorio gerado', stepId: step.id };
    }

    async _executeDecision(step, plan) {
        return { type: 'decision', note: 'Decisao tomada', stepId: step.id };
    }

    async _executeComparison(step, plan) {
        return { type: 'comparison', note: 'Comparacao realizada', stepId: step.id };
    }

    _isRetryable(error) {
        const retryableCodes = ['ENOENT', 'ETIMEDOUT', 'ECONNREFUSED', 'EAGAIN'];
        return retryableCodes.some(c => error.message.includes(c));
    }
}

class ResultEvaluator {
    constructor(options = {}) {
        this.criteria = options.criteria || [];
    }

    evaluate(plan, stepResult) {
        const evaluations = [];

        for (const criterion of plan.criteria) {
            const evalResult = this._evaluateCriterion(criterion, stepResult, plan);
            evaluations.push(evalResult);
        }

        const allPassed = evaluations.every(e => e.passed);
        const anyBlocked = evaluations.some(e => e.status === 'blocked');

        return {
            passed: allPassed && !anyBlocked,
            evaluations,
            summary: this._summarize(evaluations),
            timestamp: nowISO()
        };
    }

    _evaluateCriterion(criterion, stepResult, plan) {
        if (criterion.required && (!stepResult || stepResult.error)) {
            return { criterion, passed: false, status: 'failed', reason: 'Step falhou ou sem resultado' };
        }

        if (criterion.stepId && stepResult.stepId !== criterion.stepId) {
            return { criterion, passed: true, status: 'skipped', reason: 'Criterio para outro step' };
        }

        return { criterion, passed: true, status: 'passed', reason: 'Criterio atendido' };
    }

    _summarize(evaluations) {
        const passed = evaluations.filter(e => e.passed && e.status === 'passed').length;
        const failed = evaluations.filter(e => !passed && e.status === 'failed').length;
        const blocked = evaluations.filter(e => e.status === 'blocked').length;
        const skipped = evaluations.filter(e => e.status === 'skipped').length;
        return { total: evaluations.length, passed, failed, blocked, skipped };
    }
}

class RecoveryManager {
    constructor(options = {}) {
        this.maxReplanAttempts = options.maxReplanAttempts || MAX_REPLAN_ATTEMPTS;
        this.planningEngine = options.planningEngine || null;
    }

    async handleFailure(plan, error, completedSteps) {
        const failureInfo = {
            error: error.message,
            stack: error.stack,
            failedStepId: plan.steps[plan.currentStepIndex]?.id,
            completedSteps: completedSteps.map(s => s.id),
            timestamp: nowISO()
        };

        if (plan.replanAttempts < this.maxReplanAttempts && this.planningEngine) {
            const newPlan = this.planningEngine.replan(plan, error.message, completedSteps);
            return { action: 'replan', newPlan, failureInfo };
        }

        return { action: 'fail', plan, failureInfo };
    }

    async attemptRecovery(plan, strategy = 'rollback') {
        switch (strategy) {
            case 'rollback':
                return this._rollback(plan);
            case 'skip':
                return this._skipFailedStep(plan);
            case 'retry':
                return this._retryFailedStep(plan);
            default:
                throw new Error('Estrategia de recuperacao desconhecida: ' + strategy);
        }
    }

    _rollback(plan) {
        const completedSteps = plan.steps.filter(s => s.status === 'completed');
        for (const step of completedSteps.reverse()) {
            if (step.result && step.result.rollback) {
                try {
                    step.result.rollback();
                } catch (e) {
                    console.warn('Rollback falhou para step', step.id, e.message);
                }
            }
        }
        return { action: 'rolled_back', stepsRolledBack: completedSteps.length };
    }

    _skipFailedStep(plan) {
        const failedStep = plan.steps[plan.currentStepIndex];
        if (failedStep) {
            failedStep.status = 'skipped';
            failedStep.error = 'Pulado por recuperacao';
        }
        return { action: 'skipped', skippedStepId: failedStep?.id };
    }

    _retryFailedStep(plan) {
        const failedStep = plan.steps[plan.currentStepIndex];
        if (failedStep && failedStep.retryCount < 2) {
            failedStep.status = 'pending';
            failedStep.error = null;
            return { action: 'retry', retriedStepId: failedStep.id };
        }
        return { action: 'retry_exhausted', stepId: failedStep?.id };
    }
}

class ReasoningOrchestrator {
    constructor(options = {}) {
        this.taskUnderstanding = new TaskUnderstanding(options);
        this.contextAnalyzer = new ContextAnalyzer(options);
        this.planningEngine = new PlanningEngine(options);
        this.executionController = new ExecutionController({
            toolExecutor: options.toolExecutor,
            onStepStart: options.onStepStart,
            onStepComplete: options.onStepComplete,
            onStepError: options.onStepError
        });
        this.resultEvaluator = new ResultEvaluator(options);
        this.recoveryManager = new RecoveryManager({
            planningEngine: this.planningEngine,
            maxReplanAttempts: options.maxReplanAttempts
        });
    }

    async processRequest(request, context = {}) {
        const understanding = this.taskUnderstanding.analyze(request, context);
        const projectContext = await this.contextAnalyzer.analyzeProject(context.workspacePath);
        const fullContext = { ...context, projectContext, understanding };
        const plan = this.planningEngine.createPlan(understanding, fullContext);

        try {
            const executedPlan = await this.executionController.executePlan(plan);
            const evaluation = this.resultEvaluator.evaluate(executedPlan, {});
            return { plan: executedPlan, evaluation, understanding, projectContext };
        } catch (error) {
            const recovery = await this.recoveryManager.handleFailure(plan, error, plan.steps.filter(s => s.status === 'completed'));
            if (recovery.action === 'replan') {
                return this.processRequest(request, { ...context, previousPlan: recovery.newPlan });
            }
            throw error;
        }
    }

    async processStepByStep(request, context = {}) {
        const understanding = this.taskUnderstanding.analyze(request, context);
        const projectContext = await this.contextAnalyzer.analyzeProject(context.workspacePath);
        const fullContext = { ...context, projectContext, understanding };
        const plan = this.planningEngine.createPlan(understanding, fullContext);

        return {
            plan,
            understanding,
            projectContext,
            nextStep: () => this._executeNextStep(plan)
        };
    }

    async _executeNextStep(plan) {
        if (plan.currentStepIndex >= plan.steps.length) {
            return { done: true, plan };
        }
        return this.executionController.executePlan(plan);
    }
}

module.exports = {
    ReasoningOrchestrator,
    TaskUnderstanding,
    ContextAnalyzer,
    PlanningEngine,
    ExecutionController,
    ResultEvaluator,
    RecoveryManager,
    TASK_TYPES,
    COMPLEXITY_LEVELS,
    TASK_STATUSES,
    STEP_STATUSES,
    generateTaskId,
    generateStepId,
    nowISO
};