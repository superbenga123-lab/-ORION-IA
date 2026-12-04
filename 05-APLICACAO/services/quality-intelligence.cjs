'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const QUALITY_DIMENSIONS = Object.freeze([
    'correctness',
    'completeness',
    'consistency',
    'maintainability',
    'performance',
    'security',
    'testability',
    'documentation',
    'style',
    'architecture'
]);

const SEVERITY_LEVELS = Object.freeze([
    'info',
    'warning',
    'error',
    'critical'
]);

const GATE_STATUSES = Object.freeze([
    'passed',
    'failed',
    'blocked',
    'not_run',
    'skipped'
]);

function generateIssueId() {
    return 'issue-' + crypto.randomBytes(6).toString('hex');
}

function generateRunId() {
    return 'run-' + crypto.randomBytes(6).toString('hex');
}

function nowISO() {
    return new Date().toISOString();
}

function runCommand(command, args, options = {}) {
    return new Promise((resolve) => {
        const child = spawn(command, args, {
            cwd: options.cwd || process.cwd(),
            env: { ...process.env, ...options.env },
            shell: options.shell || false,
            windowsHide: true,
            timeout: options.timeout || 120000
        });

        let stdout = '';
        let stderr = '';
        let timedOut = false;

        const timeout = setTimeout(() => {
            timedOut = true;
            child.kill();
        }, options.timeout || 120000);

        child.stdout.on('data', d => stdout += d.toString());
        child.stderr.on('data', d => stderr += d.toString());

        child.on('close', (code) => {
            clearTimeout(timeout);
            resolve({
                success: code === 0 && !timedOut,
                exitCode: code,
                stdout: stdout.trim(),
                stderr: stderr.trim(),
                timedOut
            });
        });

        child.on('error', (err) => {
            clearTimeout(timeout);
            resolve({
                success: false,
                exitCode: -1,
                stdout: '',
                stderr: err.message,
                error: err.message
            });
        });
    });
}

class CodeReviewer {
    constructor(options = {}) {
        this.workspaceRoot = options.workspaceRoot || process.cwd();
        this.rules = options.rules || this._defaultRules();
    }

    _defaultRules() {
        return {
            javascript: [
                { id: 'js-no-console', pattern: /console\.(log|warn|error|debug)\s*\(/g, severity: 'warning', message: 'Console.log em codigo de producao', dimension: 'style' },
                { id: 'js-no-debugger', pattern: /debugger\s*;/g, severity: 'warning', message: 'Debugger statement em producao', dimension: 'correctness' },
                { id: 'js-no-var', pattern: /\bvar\s+/g, severity: 'info', message: 'Preferir const/let sobre var', dimension: 'style' },
                { id: 'js-no-eval', pattern: /\beval\s*\(/g, severity: 'critical', message: 'Uso de eval() perigoso', dimension: 'security' },
                { id: 'js-no-innerhtml', pattern: /\.innerHTML\s*=/g, severity: 'warning', message: 'Possivel XSS via innerHTML', dimension: 'security' },
                { id: 'js-missing-await', pattern: /\b(fetch|axios|promise)\s*\(/g, severity: 'warning', message: 'Possivel promise nao aguardada', dimension: 'correctness' },
                { id: 'js-hardcoded-secret', pattern: /(api[_-]?key|secret|password|token)\s*[:=]\s*['"][^'"]+['"]/gi, severity: 'critical', message: 'Possivel segredo hardcoded', dimension: 'security' },
                { id: 'js-todo-comment', pattern: /\/\/\s*(TODO|FIXME|HACK|XXX)\b/gi, severity: 'info', message: 'Comentario TODO/FIXME encontrado', dimension: 'maintainability' }
            ],
            typescript: [
                { id: 'ts-no-any', pattern: /:\s*any\b/g, severity: 'warning', message: 'Uso de any tipo inseguro', dimension: 'correctness' },
                { id: 'ts-no-non-null', pattern: /!\s*[?.]/g, severity: 'warning', message: 'Non-null assertion perigoso', dimension: 'correctness' },
                { id: 'ts-missing-return-type', pattern: /function\s+\w+\s*\([^)]*\)\s*\{/g, severity: 'info', message: 'Funcao sem tipo de retorno explicito', dimension: 'style' }
            ],
            python: [
                { id: 'py-bare-except', pattern: /except\s*:/g, severity: 'warning', message: 'Except vazio captura tudo', dimension: 'correctness' },
                { id: 'py-print-statement', pattern: /^print\s*\(/gm, severity: 'info', message: 'Print statement em codigo', dimension: 'style' },
                { id: 'py-hardcoded-secret', pattern: /(api[_-]?key|secret|password|token)\s*[:=]\s*['"][^'"]+['"]/gi, severity: 'critical', message: 'Possivel segredo hardcoded', dimension: 'security' },
                { id: 'py-sql-injection', pattern: /execute\s*\(\s*f["']|%s|%d|format\s*\(/g, severity: 'critical', message: 'Possivel SQL injection', dimension: 'security' }
            ],
            rust: [
                { id: 'rs-unwrap', pattern: /\.(unwrap|expect)\s*\(/g, severity: 'warning', message: 'Unwrap/expect pode panicar', dimension: 'correctness' },
                { id: 'rs-todo', pattern: /\/\/\s*(TODO|FIXME)\b/gi, severity: 'info', message: 'TODO/FIXME encontrado', dimension: 'maintainability' }
            ],
            csharp: [
                { id: 'cs-hardcoded-secret', pattern: /(api[_-]?key|secret|password|token)\s*[:=]\s*["'][^"']+["']/gi, severity: 'critical', message: 'Possivel segredo hardcoded', dimension: 'security' },
                { id: 'cs-throw-exception', pattern: /throw\s+new\s+Exception\s*\(/g, severity: 'warning', message: 'Lancar Exception base', dimension: 'correctness' }
            ],
            general: [
                { id: 'long-function', pattern: /(function|def|fn|func)\s+\w+\s*\([^)]*\)\s*\{[\s\S]{500,}\}/gm, severity: 'warning', message: 'Funcao muito longa (>500 chars)', dimension: 'maintainability' },
                { id: 'deep-nesting', pattern: /(if|for|while|switch)\s*\([^)]*\)\s*\{[\s\S]*?(if|for|while|switch)\s*\([^)]*\)\s*\{[\s\S]*?(if|for|while|switch)/gm, severity: 'warning', message: 'Aninhamento profundo detectado', dimension: 'maintainability' },
                { id: 'magic-number', pattern: /\b(?!0|1|2|10|100|1000)\d{3,}\b/g, severity: 'info', message: 'Numero magico detectado', dimension: 'maintainability' }
            ]
        };
    }

    async reviewFile(filePath, content) {
        const ext = path.extname(filePath).toLowerCase();
        const language = this._getLanguage(ext);
        const rules = [...(this.rules[language] || []), ...this.rules.general];
        const issues = [];

        for (const rule of rules) {
            const matches = [...content.matchAll(rule.pattern)];
            for (const match of matches) {
                const lineNumber = this._getLineNumber(content, match.index);
                issues.push({
                    id: generateIssueId(),
                    file: filePath,
                    line: lineNumber,
                    column: match.index - content.lastIndexOf('\n', match.index),
                    ruleId: rule.id,
                    severity: rule.severity,
                    message: rule.message,
                    dimension: rule.dimension,
                    snippet: this._getSnippet(content, match.index, 80),
                    suggestion: this._getSuggestion(rule.id)
                });
            }
        }

        return issues;
    }

    async reviewProject(projectPath, options = {}) {
        const { maxFiles = 100, extensions = ['.js', '.ts', '.tsx', '.jsx', '.py', '.rs', '.cs', '.java', '.go', '.cpp', '.c', '.h', '.hpp'] } = options;
        const allIssues = [];
        let filesScanned = 0;

        const files = await this._collectFiles(projectPath, extensions, maxFiles);

        for (const file of files) {
            try {
                const content = await fs.promises.readFile(file, 'utf8');
                const issues = await this.reviewFile(file, content);
                allIssues.push(...issues);
                filesScanned++;
            } catch (e) {
                console.warn('Erro ao revisar', file, e.message);
            }
        }

        const summary = this._summarizeIssues(allIssues);
        return { issues: allIssues, summary, filesScanned, scannedAt: nowISO() };
    }

    async _collectFiles(root, extensions, maxFiles) {
        const files = [];
        await this._scanDir(root, files, extensions, maxFiles);
        return files;
    }

    async _scanDir(current, files, extensions, maxFiles) {
        if (files.length >= maxFiles) return;
        try {
            const entries = await fs.promises.readdir(current, { withFileTypes: true });
            for (const entry of entries) {
                if (files.length >= maxFiles) break;
                if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'build' || entry.name === 'target' || entry.name === 'bin' || entry.name === 'obj') continue;
                const fullPath = path.join(current, entry.name);
                if (entry.isDirectory()) {
                    await this._scanDir(fullPath, files, extensions, maxFiles);
                } else if (extensions.includes(path.extname(entry.name).toLowerCase())) {
                    files.push(fullPath);
                }
            }
        } catch { }
    }

    _getLanguage(ext) {
        const map = {
            '.js': 'javascript', '.jsx': 'javascript', '.mjs': 'javascript',
            '.ts': 'typescript', '.tsx': 'typescript',
            '.py': 'python',
            '.rs': 'rust',
            '.cs': 'csharp',
            '.java': 'java',
            '.go': 'go',
            '.cpp': 'cpp', '.cc': 'cpp', '.cxx': 'cpp', '.c': 'c', '.h': 'c', '.hpp': 'cpp'
        };
        return map[ext] || 'general';
    }

    _getLineNumber(content, index) {
        return content.substring(0, index).split('\n').length;
    }

    _getSnippet(content, index, radius = 60) {
        const start = Math.max(0, index - radius);
        const end = Math.min(content.length, index + radius);
        return content.substring(start, end).replace(/\n/g, ' ');
    }

    _getSuggestion(ruleId) {
        const suggestions = {
            'js-no-console': 'Remover ou substituir por logger estruturado',
            'js-no-debugger': 'Remover debugger antes de commit',
            'js-no-var': 'Usar const para valores imutaveis, let para mutaveis',
            'js-no-eval': 'Evitar eval; usar JSON.parse ou alternativas seguras',
            'js-no-innerhtml': 'Usar textContent ou sanitizar HTML',
            'js-missing-await': 'Adicionar await antes da promise',
            'js-hardcoded-secret': 'Mover segredos para variaveis de ambiente',
            'js-todo-comment': 'Criar issue/ticket para rastrear',
            'ts-no-any': 'Definir tipo especifico ou usar unknown',
            'ts-no-non-null': 'Verificar null/undefined antes de acessar',
            'ts-missing-return-type': 'Adicionar annotation de tipo de retorno',
            'py-bare-except': 'Capturar excecao especifica (except Exception:)',
            'py-print-statement': 'Usar logging module',
            'py-hardcoded-secret': 'Usar python-dotenv ou variaveis de ambiente',
            'py-sql-injection': 'Usar parametros preparados (cursor.execute(sql, params))',
            'rs-unwrap': 'Tratar Result/Option com match ou ?',
            'rs-todo': 'Criar issue para rastrear',
            'cs-hardcoded-secret': 'Usar User Secrets ou Azure Key Vault',
            'cs-throw-exception': 'Lancar excecao especifica derivada de Exception',
            'long-function': 'Extrair logica em funcoes menores',
            'deep-nesting': 'Inverter condicoes (guard clauses) ou extrair funcoes',
            'magic-number': 'Definir constante nomeada'
        };
        return suggestions[ruleId] || 'Revisar codigo';
    }

    _summarizeIssues(issues) {
        const bySeverity = { critical: 0, error: 0, warning: 0, info: 0 };
        const byDimension = {};
        const byFile = {};

        for (const issue of issues) {
            bySeverity[issue.severity]++;
            byDimension[issue.dimension] = (byDimension[issue.dimension] || 0) + 1;
            byFile[issue.file] = (byFile[issue.file] || 0) + 1;
        }

        return { bySeverity, byDimension, byFile, total: issues.length };
    }
}

class TestRunner {
    constructor(options = {}) {
        this.workspaceRoot = options.workspaceRoot || process.cwd();
    }

    async detectTestFramework(projectPath) {
        const pkgPath = path.join(projectPath, 'package.json');
        try {
            const pkg = JSON.parse(await fs.promises.readFile(pkgPath, 'utf8'));
            const deps = { ...pkg.dependencies, ...pkg.devDependencies };
            const scripts = pkg.scripts || {};

            if (deps.jest || deps['@jest/core']) return { framework: 'jest', command: scripts.test || 'jest', config: pkg.jest };
            if (deps.vitest) return { framework: 'vitest', command: scripts.test || 'vitest', config: pkg.vitest };
            if (deps.mocha) return { framework: 'mocha', command: scripts.test || 'mocha', config: pkg.mocha };
            if (deps.cypress) return { framework: 'cypress', command: scripts.test || 'cypress run' };
            if (deps.playwright) return { framework: 'playwright', command: scripts.test || 'playwright test' };
            if (deps.pytest) return { framework: 'pytest', command: 'pytest' };
            if (deps.cargo) return { framework: 'cargo', command: 'cargo test' };
            if (deps.dotnet) return { framework: 'dotnet', command: 'dotnet test' };
            if (scripts.test) return { framework: 'npm', command: 'npm test' };
        } catch { }

        return { framework: 'unknown', command: null };
    }

    async runTests(projectPath, options = {}) {
        const { framework, command, config } = await this.detectTestFramework(projectPath);
        if (!command) return { success: false, error: 'Nenhum framework de teste detectado', framework: 'none' };

        const { coverage = false, filter = '', timeout = 180000, env = {} } = options;

        let fullCommand = command;
        const envVars = { ...process.env, ...env };

        if (framework === 'jest' && coverage) fullCommand += ' --coverage';
        if (framework === 'vitest' && coverage) fullCommand += ' --coverage';
        if (framework === 'pytest' && coverage) fullCommand += ' --cov';
        if (framework === 'cargo') fullCommand += ' --all-features';
        if (filter) {
            if (framework === 'jest') fullCommand += ` --testNamePattern="${filter}"`;
            if (framework === 'vitest') fullCommand += ` -t "${filter}"`;
            if (framework === 'mocha') fullCommand += ` --grep "${filter}"`;
            if (framework === 'pytest') fullCommand += ` -k "${filter}"`;
        }

        const parts = fullCommand.split(' ');
        const cmd = parts[0];
        const args = parts.slice(1);

        const startTime = Date.now();
        const result = await runCommand(cmd, args, { cwd: projectPath, timeout, env: envVars });
        const durationMs = Date.now() - startTime;

        return {
            success: result.success,
            framework,
            command: fullCommand,
            exitCode: result.exitCode,
            stdout: result.stdout,
            stderr: result.stderr,
            durationMs,
            timedOut: result.timedOut,
            coverage: coverage ? await this._extractCoverage(result.stdout, framework) : null
        };
    }

    async _extractCoverage(output, framework) {
        try {
            if (framework === 'jest' || framework === 'vitest') {
                const lines = output.split('\n');
                for (const line of lines.reverse()) {
                    if (line.includes('All files') || line.includes('Statements')) {
                        const match = line.match(/(\d+\.?\d*)%/g);
                        if (match) return { statements: match[0], branches: match[1], functions: match[2], lines: match[3] };
                    }
                }
            }
            if (framework === 'pytest') {
                const match = output.match(/(\d+)% coverage/);
                if (match) return { total: match[1] + '%' };
            }
            if (framework === 'cargo') {
                const match = output.match(/(\d+\.?\d*)%/);
                if (match) return { coverage: match[1] + '%' };
            }
        } catch { }
        return null;
    }

    async runTestFile(projectPath, testFile, options = {}) {
        const { framework, command } = await this.detectTestFramework(projectPath);
        if (!command) return { success: false, error: 'Framework nao detectado' };

        const relativePath = path.relative(projectPath, testFile);
        let fullCommand = command;

        const frameworkCommands = {
            jest: `${command} "${relativePath}"`,
            vitest: `${command} "${relativePath}"`,
            mocha: `${command} "${relativePath}"`,
            pytest: `pytest "${relativePath}"`,
            cargo: `cargo test --test ${path.basename(testFile, path.extname(testFile))}`,
            dotnet: `dotnet test --filter "FullyQualifiedName~${path.basename(testFile, path.extname(testFile))}"`
        };

        if (frameworkCommands[framework]) fullCommand = frameworkCommands[framework];

        const parts = fullCommand.split(' ');
        return runCommand(parts[0], parts.slice(1), { cwd: projectPath, timeout: options.timeout || 120000 });
    }
}

class BuildValidator {
    constructor(options = {}) {
        this.workspaceRoot = options.workspaceRoot || process.cwd();
    }

    async detectBuildSystem(projectPath) {
        const systems = [];

        if (await this._fileExists(path.join(projectPath, 'package.json'))) {
            const pkg = JSON.parse(await fs.promises.readFile(path.join(projectPath, 'package.json'), 'utf8'));
            const scripts = pkg.scripts || {};
            if (scripts.build) systems.push({ type: 'npm', command: 'npm run build', script: 'build' });
            if (scripts.compile) systems.push({ type: 'npm', command: 'npm run compile', script: 'compile' });
        }

        if (await this._fileExists(path.join(projectPath, 'Cargo.toml'))) {
            systems.push({ type: 'cargo', command: 'cargo build --release' });
        }

        if (await this._fileExists(path.join(projectPath, 'CMakeLists.txt'))) {
            systems.push({ type: 'cmake', command: 'cmake -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build --config Release' });
        }

        if (await this._fileExists(path.join(projectPath, 'Makefile'))) {
            systems.push({ type: 'make', command: 'make' });
        }

        if (await this._fileExists(path.join(projectPath, 'build.gradle')) || await this._fileExists(path.join(projectPath, 'pom.xml'))) {
            if (await this._fileExists(path.join(projectPath, 'pom.xml'))) {
                systems.push({ type: 'maven', command: 'mvn package' });
            } else {
                systems.push({ type: 'gradle', command: './gradlew build' });
            }
        }

        if (await this._fileExists(path.join(projectPath, 'pyproject.toml')) || await this._fileExists(path.join(projectPath, 'setup.py'))) {
            systems.push({ type: 'python', command: 'pip install -e .' });
        }

        if (await this._fileExists(path.join(projectPath, 'go.mod'))) {
            systems.push({ type: 'go', command: 'go build ./...' });
        }

        if (await this._fileExists(path.join(projectPath, '*.csproj')) || await this._fileExists(path.join(projectPath, '*.sln'))) {
            systems.push({ type: 'dotnet', command: 'dotnet build --configuration Release' });
        }

        return systems;
    }

    async _fileExists(filePath) {
        try {
            await fs.promises.access(filePath);
            return true;
        } catch {
            return false;
        }
    }

    async validateBuild(projectPath, options = {}) {
        const systems = await this.detectBuildSystem(projectPath);
        if (systems.length === 0) return { success: false, error: 'Nenhum sistema de build detectado', systems: [] };

        const results = [];
        const { timeout = 300000, env = {} } = options;

        for (const sys of systems) {
            const parts = sys.command.split(' ');
            const startTime = Date.now();
            const result = await runCommand(parts[0], parts.slice(1), { cwd: projectPath, timeout, env: { ...process.env, ...options.env } });
            const durationMs = Date.now() - startTime;

            results.push({
                system: sys.type,
                command: sys.command,
                success: result.success,
                exitCode: result.exitCode,
                stdout: result.stdout,
                stderr: result.stderr,
                durationMs,
                artifacts: await this._findArtifacts(projectPath, sys.type)
            });
        }

        const overallSuccess = results.every(r => r.success);
        return { success: overallSuccess, results, systems: results.map(r => r.system) };
    }

    async _findArtifacts(projectPath, buildType) {
        const artifactPatterns = {
            npm: ['dist/**', 'build/**', 'lib/**', 'es/**'],
            cargo: ['target/release/*.so', 'target/release/*.dll', 'target/release/*.dylib', 'target/release/*'],
            cmake: ['build/**/*.exe', 'build/**/*.so', 'build/**/*.dll', 'build/**/*.dylib'],
            make: ['*.exe', '*.so', '*.a'],
            maven: ['target/*.jar', 'target/*.war'],
            gradle: ['build/libs/*.jar', 'build/libs/*.war'],
            python: ['dist/*.whl', 'dist/*.tar.gz', 'build/lib/**'],
            go: ['*.exe', '*'],
            dotnet: ['bin/Release/**/*.dll', 'bin/Release/**/*.exe'],
            cargo: ['target/release/*']
        };

        const patterns = artifactPatterns[buildType] || [];
        const artifacts = [];

        for (const pattern of patterns) {
            // Simplified - would need glob in real implementation
        }

        return artifacts;
    }
}

class RegressionDetector {
    constructor(options = {}) {
        this.workspaceRoot = options.workspaceRoot || process.cwd();
        this.baselines = new Map();
    }

    setBaseline(key, metrics) {
        this.baselines.set(key, { metrics, timestamp: nowISO() });
    }

    getBaseline(key) {
        return this.baselines.get(key) || null;
    }

    async compareWithBaseline(key, currentMetrics, thresholds = {}) {
        const baseline = this.baselines.get(key);
        if (!baseline) return { hasBaseline: false, message: 'Nenhum baseline definido' };

        const comparison = {};
        let hasRegression = false;

        for (const [metric, current] of Object.entries(currentMetrics)) {
            const previous = baseline.metrics[metric];
            if (previous === undefined) continue;

            const change = typeof current === 'number' && typeof previous === 'number'
                ? ((current - previous) / previous) * 100
                : null;

            const threshold = thresholds[metric] || 5; // 5% default
            const regressed = change !== null && change > threshold;

            comparison[metric] = {
                current,
                previous,
                changePercent: change,
                regressed,
                threshold
            };

            if (regressed) hasRegression = true;
        }

        return { hasRegression, comparison, baselineTimestamp: baseline.timestamp };
    }

    async runRegressionSuite(projectPath, testCommand, baselineKey) {
        const result = await runCommand(testCommand.split(' ')[0], testCommand.split(' ').slice(1), { cwd: projectPath, timeout: 180000 });
        const currentMetrics = this._extractMetrics(result.stdout, result.stderr);

        if (baselineKey) {
            this.setBaseline(baselineKey, currentMetrics);
            return { baselineSet: true, metrics: currentMetrics };
        }

        return { baselineSet: false, metrics: currentMetrics };
    }

    _extractMetrics(stdout, stderr) {
        const metrics = {};
        const patterns = {
            testCount: /(\d+)\s+(tests?|passed|failed)/gi,
            duration: /(\d+\.?\d*)\s*(ms|s|seconds?)/gi,
            coverage: /(\d+\.?\d*)%\s*coverage/gi,
            memory: /(\d+\.?\d*)\s*(MB|GB)/gi
        };

        const text = stdout + '\n' + stderr;
        for (const [key, regex] of Object.entries(patterns)) {
            const matches = [...text.matchAll(regex)];
            if (matches.length > 0) {
                const values = matches.map(m => parseFloat(m[1])).filter(v => !isNaN(v));
                if (values.length > 0) metrics[key] = values[values.length - 1];
            }
        }
        return metrics;
    }
}

class QualityGate {
    constructor(options = {}) {
        this.gates = new Map();
        this.history = [];
    }

    defineGate(name, criteria) {
        this.gates.set(name, {
            name,
            criteria: criteria || [],
            createdAt: nowISO()
        });
    }

    async evaluate(gateName, context = {}) {
        const gate = this.gates.get(gateName);
        if (!gate) throw new Error('Quality gate nao encontrado: ' + gateName);

        const results = [];

        for (const criterion of gate.criteria) {
            const result = await this._evaluateCriterion(criterion, context);
            results.push(result);
        }

        const passed = results.every(r => r.passed);
        const blocked = results.some(r => r.status === 'blocked');

        const evaluation = {
            gate: gateName,
            passed: passed && !blocked,
            blocked,
            results,
            evaluatedAt: nowISO(),
            context: { projectPath: context.projectPath }
        };

        this.history.push(evaluation);
        if (this.history.length > 100) this.history.shift();

        return evaluation;
    }

    async _evaluateCriterion(criterion, context) {
        const { type, threshold, metric, condition = 'gte', command, script } = criterion;

        try {
            let value;

            if (command) {
                const parts = command.split(' ');
                const result = await runCommand(parts[0], parts.slice(1), { cwd: context.projectPath });
                value = this._extractMetric(result.stdout, metric);
            } else if (script) {
                // Custom script evaluation would go here
                value = await script(context);
            } else {
                value = context.metrics?.[metric];
            }

            if (value === undefined || value === null) {
                return { criterion, passed: false, status: 'not_run', reason: 'Metrica nao disponivel', value: null };
            }

            const passed = this._checkCondition(value, threshold, condition);
            return {
                criterion,
                passed,
                status: passed ? 'passed' : 'failed',
                value,
                threshold,
                condition,
                message: passed ? 'Criterio atendido' : `Valor ${value} nao atende ${condition} ${threshold}`
            };
        } catch (error) {
            return { criterion, passed: false, status: 'error', reason: error.message, value: null };
        }
    }

    _extractMetric(output, metric) {
        if (!output) return null;
        const patterns = {
            coverage: /(\d+\.?\d*)%\s*(?:coverage|covered)/i,
            testCount: /(\d+)\s+(tests?|passed)/i,
            duration: /(\d+\.?\d*)\s*(ms|s)/i,
            memory: /(\d+\.?\d*)\s*(MB|GB)/i,
            lines: /(\d+)\s+lines?/i
        };
        const pattern = patterns[metric];
        if (!pattern) return null;
        const match = output.match(pattern);
        return match ? parseFloat(match[1]) : null;
    }

    _checkCondition(value, threshold, condition) {
        if (typeof value !== 'number' || typeof threshold !== 'number') return false;
        switch (condition) {
            case 'gte': return value >= threshold;
            case 'lte': return value <= threshold;
            case 'gt': return value > threshold;
            case 'lt': return value < threshold;
            case 'eq': return value === threshold;
            case 'neq': return value !== threshold;
            default: return false;
        }
    }

    getHistory(gateName, limit = 20) {
        if (gateName) return this.history.filter(h => h.gate === gateName).slice(-limit);
        return this.history.slice(-limit);
    }
}

class QualityIntelligence {
    constructor(options = {}) {
        this.workspaceRoot = options.workspaceRoot || process.cwd();
        this.codeReviewer = new CodeReviewer({ workspaceRoot: this.workspaceRoot });
        this.testRunner = new TestRunner({ workspaceRoot: this.workspaceRoot });
        this.buildValidator = new BuildValidator({ workspaceRoot: this.workspaceRoot });
        this.regressionDetector = new RegressionDetector({ workspaceRoot: this.workspaceRoot });
        this.qualityGate = new QualityGate();
    }

    async reviewCode(projectPath, options = {}) {
        return this.codeReviewer.reviewProject(projectPath, options);
    }

    async reviewFile(filePath, content) {
        return this.codeReviewer.reviewFile(filePath, content);
    }

    async runTests(projectPath, options = {}) {
        return this.testRunner.runTests(projectPath, options);
    }

    async runTestFile(projectPath, testFile, options = {}) {
        return this.testRunner.runTestFile(projectPath, testFile, options);
    }

    async detectTestFramework(projectPath) {
        return this.testRunner.detectTestFramework(projectPath);
    }

    async validateBuild(projectPath, options = {}) {
        return this.buildValidator.validateBuild(projectPath, options);
    }

    async detectBuildSystem(projectPath) {
        return this.buildValidator.detectBuildSystem(projectPath);
    }

    async compareWithBaseline(key, metrics, thresholds) {
        return this.regressionDetector.compareWithBaseline(key, metrics, thresholds);
    }

    async setBaseline(key, metrics) {
        this.regressionDetector.setBaseline(key, metrics);
        return { baselineSet: true, key, metrics };
    }

    async runRegressionSuite(projectPath, testCommand, baselineKey) {
        return this.regressionDetector.runRegressionSuite(projectPath, testCommand, baselineKey);
    }

    defineQualityGate(name, criteria) {
        this.qualityGate.defineGate(name, criteria);
    }

    async evaluateQualityGate(gateName, context = {}) {
        return this.qualityGate.evaluate(gateName, context);
    }

    getQualityGateHistory(gateName, limit) {
        return this.qualityGate.getHistory(gateName, limit);
    }

    async fullQualityCheck(projectPath, options = {}) {
        const [review, tests, build] = await Promise.all([
            this.reviewCode(projectPath, options.review),
            this.runTests(projectPath, options.tests),
            this.validateBuild(projectPath, options.build)
        ]);

        return {
            review,
            tests,
            build,
            overall: review.summary.total === 0 && tests.success && build.success ? 'passed' :
                     review.summary.bySeverity.critical > 0 || review.summary.bySeverity.error > 0 || !tests.success || !build.success ? 'failed' : 'warning',
            checkedAt: nowISO()
        };
    }
}

module.exports = {
    QualityIntelligence,
    CodeReviewer,
    TestRunner,
    BuildValidator,
    RegressionDetector,
    QualityGate,
    QUALITY_DIMENSIONS,
    SEVERITY_LEVELS,
    GATE_STATUSES,
    generateIssueId,
    generateRunId,
    nowISO,
    runCommand
};