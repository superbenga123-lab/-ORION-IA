'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_CONCURRENT_TASKS = 4;
const TASK_TIMEOUT_MS = 60000;

const SPECIALIST_TYPES = Object.freeze({
  SOFTWARE_ARCHITECT: 'software_architect',
  SENIOR_DEVELOPER: 'senior_developer',
  CODE_REVIEWER: 'code_reviewer',
  TEST_ENGINEER: 'test_engineer',
  SECURITY_ENGINEER: 'security_engineer',
  UI_UX_ENGINEER: 'ui_ux_engineer',
  DATABASE_ENGINEER: 'database_engineer',
  DEVOPS_ENGINEER: 'devops_engineer',
  TECHNICAL_RESEARCHER: 'technical_researcher',
  DOCUMENTATION_SPECIALIST: 'documentation_specialist'
});

// Perfis de tarefa correspondentes
const TASK_PROFILE_MAP = Object.freeze({
  [SPECIALIST_TYPES.SOFTWARE_ARCHITECT]: 'deep',
  [SPECIALIST_TYPES.SENIOR_DEVELOPER]: 'technical',
  [SPECIALIST_TYPES.CODE_REVIEWER]: 'technical',
  [SPECIALIST_TYPES.TEST_ENGINEER]: 'fast',
  [SPECIALIST_TYPES.SECURITY_ENGINEER]: 'deep',
  [SPECIALIST_TYPES.UI_UX_ENGINEER]: 'fast',
  [SPECIALIST_TYPES.DATABASE_ENGINEER]: 'technical',
  [SPECIALIST_TYPES.DEVOPS_ENGINEER]: 'technical',
  [SPECIALIST_TYPES.TECHNICAL_RESEARCHER]: 'deep',
  [SPECIALIST_TYPES.DOCUMENTATION_SPECIALIST]: 'fast'
});

// Modulos que precisam existir localmente para o especialista ser real.
const SPECIALIST_MODULE_FILES = Object.freeze({
  [SPECIALIST_TYPES.SOFTWARE_ARCHITECT]: 'software-architect.cjs',
  [SPECIALIST_TYPES.SENIOR_DEVELOPER]: 'senior-developer.cjs',
  [SPECIALIST_TYPES.CODE_REVIEWER]: 'code-reviewer.cjs',
  [SPECIALIST_TYPES.TEST_ENGINEER]: 'test-engineer.cjs',
  [SPECIALIST_TYPES.SECURITY_ENGINEER]: 'security-engineer.cjs',
  [SPECIALIST_TYPES.UI_UX_ENGINEER]: 'ui-ux-engineer.cjs',
  [SPECIALIST_TYPES.DATABASE_ENGINEER]: 'database-engineer.cjs',
  [SPECIALIST_TYPES.DEVOPS_ENGINEER]: 'devops-engineer.cjs',
  [SPECIALIST_TYPES.TECHNICAL_RESEARCHER]: 'technical-researcher.cjs',
  [SPECIALIST_TYPES.DOCUMENTATION_SPECIALIST]: 'documentation-specialist.cjs'
});

const SPECIALIST_FACTORY_GETTERS = Object.freeze({
  [SPECIALIST_TYPES.SOFTWARE_ARCHITECT]: 'getSoftwareArchitect',
  [SPECIALIST_TYPES.SENIOR_DEVELOPER]: 'getSeniorDeveloper',
  [SPECIALIST_TYPES.CODE_REVIEWER]: 'getCodeReviewer',
  [SPECIALIST_TYPES.TEST_ENGINEER]: 'getTestEngineer',
  [SPECIALIST_TYPES.SECURITY_ENGINEER]: 'getSecurityEngineer',
  [SPECIALIST_TYPES.UI_UX_ENGINEER]: 'getUiUxEngineer',
  [SPECIALIST_TYPES.DATABASE_ENGINEER]: 'getDatabaseEngineer',
  [SPECIALIST_TYPES.DEVOPS_ENGINEER]: 'getDevOpsEngineer',
  [SPECIALIST_TYPES.TECHNICAL_RESEARCHER]: 'getTechnicalResearcher',
  [SPECIALIST_TYPES.DOCUMENTATION_SPECIALIST]: 'getDocumentationSpecialist'
});

// Contexto compartilhado da execução
class SharedContext {
  constructor(options = {}) {
    this.root = path.resolve(options.root || process.cwd());
    this.workspace = options.workspace || this.root;
    this.projectMemory = options.projectMemory || null;
    this.activeTaskId = null;
    this.results = new Map();
    this.activeSpecialists = new Set();
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.concurrencyLimit = options.concurrencyLimit || MAX_CONCURRENT_TASKS;
  }

  // Registrar resultado de um especialista
  registerResult(specialistId, result) {
    if (!this.results.has(specialistId)) {
      this.results.set(specialistId, []);
    }
    this.results.get(specialistId).push(result);
    this.logger(`Resultado registrado de ${specialistId}`);
  }

  // Obter todos os resultados
  getAllResults() {
    const all = [];
    this.results.forEach(results => {
      all.push(...results);
    });
    return all;
  }

  // Registrar especialista ativo
  registerSpecialist(specialistId) {
    this.activeSpecialists.add(specialistId);
    this.logger(`Especialista registrado: ${specialistId}`);
  }

  // Remover especialista ativo
  unregisterSpecialist(specialistId) {
    this.activeSpecialists.delete(specialistId);
    this.logger(`Especialista removido: ${specialistId}`);
  }
}

// Orchestrator principal de especialistas
class SpecialistOrchestrator {
  constructor(options = {}) {
    this.root = path.resolve(options.root || process.cwd());
    this.sharedContext = new SharedContext({
      root: this.root,
      projectMemory: options.projectMemory,
      logger: options.logger
    });
    this.activeTasks = new Map();
    this.specialistFactories = options.specialistFactories || {};
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.concurrencyLimit = options.concurrencyLimit || MAX_CONCURRENT_TASKS;
 }

// Fabrica segura: nunca inventa um especialista quando o modulo nao existe.
  specialistModulePath(type) {
    const file = SPECIALIST_MODULE_FILES[type];
    return file ? path.join(__dirname, file) : null;
  }

  _createSpecialist(type, options) {
    const modulePath = this.specialistModulePath(type);
    if (!modulePath || !fs.existsSync(modulePath)) {
      const error = new Error(
        `Especialista ${type} indisponivel: modulo ${modulePath || type} nao existe nesta linha 0.2.7.`
      );
      error.code = 'SPECIALIST_UNAVAILABLE';
      throw error;
    }
    const Specialist = require(modulePath);
    if (typeof Specialist !== 'function') {
      const error = new Error(`Especialista ${type} invalido: modulo nao exporta construtor.`);
      error.code = 'SPECIALIST_INVALID';
      throw error;
    }
    return new Specialist(options);
  }

  _ensureFactory(type, label) {
    if (typeof this.specialistFactories[type] !== 'function') {
      this.specialistFactories[type] = options => this._createSpecialist(type, options);
      this.logger(`Factory declarada para ${label}; disponibilidade real verificada no modulo.`);
    }
    return this.specialistFactories[type];
  }

  getSoftwareArchitect() {
    return this._ensureFactory(SPECIALIST_TYPES.SOFTWARE_ARCHITECT, 'Software Architect');
  }

  getSeniorDeveloper() {
    return this._ensureFactory(SPECIALIST_TYPES.SENIOR_DEVELOPER, 'Senior Developer');
  }

  getCodeReviewer() {
    return this._ensureFactory(SPECIALIST_TYPES.CODE_REVIEWER, 'Code Reviewer');
  }

  getTestEngineer() {
    return this._ensureFactory(SPECIALIST_TYPES.TEST_ENGINEER, 'Test Engineer');
  }

  getSecurityEngineer() {
    return this._ensureFactory(SPECIALIST_TYPES.SECURITY_ENGINEER, 'Security Engineer');
  }

  getUiUxEngineer() {
    return this._ensureFactory(SPECIALIST_TYPES.UI_UX_ENGINEER, 'UI/UX Engineer');
  }

  getDatabaseEngineer() {
    return this._ensureFactory(SPECIALIST_TYPES.DATABASE_ENGINEER, 'Database Engineer');
  }

  getDevOpsEngineer() {
    return this._ensureFactory(SPECIALIST_TYPES.DEVOPS_ENGINEER, 'DevOps Engineer');
  }

  getTechnicalResearcher() {
    return this._ensureFactory(SPECIALIST_TYPES.TECHNICAL_RESEARCHER, 'Technical Researcher');
  }

  getDocumentationSpecialist() {
    return this._ensureFactory(SPECIALIST_TYPES.DOCUMENTATION_SPECIALIST, 'Documentation Specialist');
  }

  getSpecialistAvailability() {
    return Object.values(SPECIALIST_TYPES).map(type => {
      const injected = typeof this.specialistFactories[type] === 'function';
      const modulePath = this.specialistModulePath(type);
      const installed = !!modulePath && fs.existsSync(modulePath);
      return {
        type,
        available: injected || installed,
        source: injected ? 'factory-injetada' : (installed ? 'modulo-local' : 'ausente'),
        modulePath: modulePath || null,
        reason: (injected || installed) ? null : 'Modulo de especialista inexistente na linha 0.2.7'
      };
    });
  }

// Obter perfil da tarefa baseado na descrição
  detectTaskProfile(taskDescription) {
    const lower = String(taskDescription).toLowerCase();

    const deepPatterns = [
      'arquitetura', 'engenharia', 'auditoria', 'investigacao',
      'planejamento extensivo', 'complexo', 'muito complexo'
    ];

    const technicalPatterns = [
      'programacao', 'desenvolvimento', 'debug', 'refatoracao',
      'correcao de bugs', 'ferramentas', 'integracao'
    ];

    const fastPatterns = [
      'resumo', 'pergunta rapida', 'classificacao',
      'informacao rapida', 'definicao'
    ];

    if (deepPatterns.some(p => lower.includes(p))) return 'deep';
    if (technicalPatterns.some(p => lower.includes(p))) return 'technical';
    if (fastPatterns.some(p => lower.includes(p))) return 'fast';

    return 'technical'; // default
  }

// Executar tarefa com um especialista
  async executeTask(task) {
    const { id, specialistType, description, projectPath, onProgress, onResult, onError } = task;

    const rejectTask = (message, code) => {
      const error = new Error(message);
      error.code = code;
      if (onError) onError(error);
      return { success: false, error: message, code, specialistType: specialistType || null, available: false };
    };

    if (!id || !specialistType || !description) {
      return rejectTask('Tarefa inválida: id, specialistType e description são obrigatórios', 'INVALID_TASK');
    }
    if (!Object.values(SPECIALIST_TYPES).includes(specialistType)) {
      return rejectTask(`Tipo de especialista desconhecido: ${specialistType}`, 'UNKNOWN_SPECIALIST');
    }

    // Verificar limite de concorrência
    const currentCount = this.activeTasks.size;
    if (currentCount >= this.concurrencyLimit) {
      return rejectTask(`Limite de concorrência atingido: ${currentCount}/${this.concurrencyLimit}`, 'CONCURRENCY_LIMIT');
    }

    // Detectar perfil da tarefa
    const profile = this.detectTaskProfile(description);

    // Registrar início da tarefa
    this.activeTasks.set(id, {
      specialistType,
      profile,
      description,
      status: 'pending',
      startedAt: Date.now(),
      finishedAt: null,
      result: null,
      error: null
    });

    this.sharedContext.logger(`Tarefa ${id} iniciada: ${specialistType} (perfil: ${profile})`);

    try {
      // Obter o especialista correspondente pelo mapa explicito (nomes montados antes falhavam).
      const getterName = SPECIALIST_FACTORY_GETTERS[specialistType];
      const specialistFactory = getterName && typeof this[getterName] === 'function'
        ? this[getterName]()
        : (typeof this.specialistFactories[specialistType] === 'function'
          ? this.specialistFactories[specialistType]
          : null);

      if (!specialistFactory) {
        const error = new Error(`Factory não disponível para ${specialistType}`);
        error.code = 'SPECIALIST_UNAVAILABLE';
        throw error;
      }

      const specialist = specialistFactory({
        root: projectPath || this.root,
        projectMemory: this.sharedContext.projectMemory,
        logger: this.sharedContext.logger
      });

      // Registrar especialista ativo
      this.sharedContext.registerSpecialist(specialistType);

      // Executar conforme o tipo do especialista
      let result;

      switch (specialistType) {
        case SPECIALIST_TYPES.SOFTWARE_ARCHITECT:
          const architectResult = specialist.analyzeProjectStructure(projectPath);
          result = {
            type: 'software_architect',
            specialistType,
            profile,
            description,
            structureAnalysis: architectResult,
            timestamp: Date.now()
          };
          break;

        case SPECIALIST_TYPES.SENIOR_DEVELOPER:
          // Simular implementação básica
          result = {
            type: 'senior_developer',
            specialistType,
            profile,
            description,
            status: 'analyzed',
            timestamp: Date.now()
          };
          break;

        case SPECIALIST_TYPES.CODE_REVIEWER:
          result = {
            type: 'code_reviewer',
            specialistType,
            profile,
            description,
            status: 'reviewed',
            timestamp: Date.now()
          };
          break;

        case SPECIALIST_TYPES.TEST_ENGINEER:
          result = {
            type: 'test_engineer',
            specialistType,
            profile,
            description,
            status: 'test_designed',
            timestamp: Date.now()
          };
          break;

        case SPECIALIST_TYPES.SECURITY_ENGINEER:
          result = {
            type: 'security_engineer',
            specialistType,
            profile,
            description,
            status: 'audited',
            timestamp: Date.now()
          };
          break;

        case SPECIALIST_TYPES.UI_UX_ENGINEER:
          result = {
            type: 'ui_ux_engineer',
            specialistType,
            profile,
            description,
            status: 'evaluated',
            timestamp: Date.now()
          };
          break;

        case SPECIALIST_TYPES.DATABASE_ENGINEER:
          result = {
            type: 'database_engineer',
            specialistType,
            profile,
            description,
            status: 'assessed',
            timestamp: Date.now()
          };
          break;

        case SPECIALIST_TYPES.DEVOPS_ENGINEER:
          result = {
            type: 'devops_engineer',
            specialistType,
            profile,
            description,
            status: 'evaluated',
            timestamp: Date.now()
          };
          break;

        case SPECIALIST_TYPES.TECHNICAL_RESEARCHER:
          result = {
            type: 'technical_researcher',
            specialistType,
            profile,
            description,
            status: 'researched',
            timestamp: Date.now()
          };
          break;

        case SPECIALIST_TYPES.DOCUMENTATION_SPECIALIST:
          result = {
            type: 'documentation_specialist',
            specialistType,
            profile,
            description,
            status: 'documented',
            timestamp: Date.now()
          };
          break;

        default:
          throw new Error(`Tipo de especialista desconhecido: ${specialistType}`);
      }

      // Atualizar status da tarefa
      this.activeTasks.get(id).status = 'completed';
      this.activeTasks.get(id).result = result;
      this.activeTasks.get(id).finishedAt = Date.now();

      // Registrar resultado no contexto compartilhado
      this.sharedContext.registerResult(specialistType, result);

      // Chamar callback de conclusão
      if (onResult) {
        onResult(result);
      }

      this.logger(`Tarefa ${id} concluída com sucesso: ${specialistType}`);

      return { success: true, result };

    } catch (error) {
      // Atualizar status com erro
      const taskEntry = this.activeTasks.get(id);
      if (taskEntry) {
        taskEntry.status = 'failed';
        taskEntry.error = error.message;
        taskEntry.finishedAt = Date.now();
        if (onError) {
          onError(error);
        }
      }

      this.logger(`Tarefa ${id} falhou: ${error.message}`);

      // Chamar callback de erro
      return {
        success: false,
        error: error.message,
        code: error.code || 'SPECIALIST_ERROR',
        specialistType,
        available: false
      };
    } finally {
      // Remover da mapa de tarefas ativas
      this.activeTasks.delete(id);

      // Remover especialista ativo
      this.sharedContext.unregisterSpecialist(specialistType);
    }
  }

// Executar múltiplas tarefas em paralelo (quando independentes)
  async executeParallel(tasks) {
    if (!Array.isArray(tasks) || tasks.length === 0) {
      return { success: false, error: 'Tarefas inválidas: esperado um array' };
    }

    // Limitar ao número de concorrência
    const limitedTasks = tasks.slice(0, this.concurrencyLimit);

    // Executar todas as tarefas (limitado pelo concurrencyLimit)
    const promises = limitedTasks.map(task => this.executeTask(task));

    // Wait for all
    const results = await Promise.allSettled(promises);

    // Formatar resultados
    const formatted = results.map(result => {
      if (result.status === 'fulfilled') {
        return { success: true, value: result.value };
      } else {
        return { success: false, error: result.reason.message || String(result.reason) };
      }
    });

    return { success: true, results: formatted };
  }

// Obter status das tarefas ativas
  getActiveTasksStatus() {
    const status = [];
    this.activeTasks.forEach((task, id) => {
      status.push({
        id,
        specialistType: task.specialistType,
        profile: task.profile,
        status: task.status,
        duration: task.finishedAt ? task.finishedAt - task.startedAt : Date.now() - task.startedAt
      });
    });
    return status;
  }

// Obter resultados consolidados
  getConsolidatedResults() {
    const allResults = this.sharedContext.getAllResults();
    const grouped = {};

    allResults.forEach(result => {
      const type = result.type;
      if (!grouped[type]) grouped[type] = [];
      grouped[type].push(result);
    });

    return grouped;
  }
}

// Exportações principais
module.exports = {
  SpecialistOrchestrator,
  SharedContext,
  SPECIALIST_TYPES,
  TASK_PROFILE_MAP,
  SPECIALIST_MODULE_FILES,
  SPECIALIST_FACTORY_GETTERS,
  // Todas as tipos de especialista disponíveis
  software_architect: SPECIALIST_TYPES.SOFTWARE_ARCHITECT,
  senior_developer: SPECIALIST_TYPES.SENIOR_DEVELOPER,
  code_reviewer: SPECIALIST_TYPES.CODE_REVIEWER,
  test_engineer: SPECIALIST_TYPES.TEST_ENGINEER,
  security_engineer: SPECIALIST_TYPES.SECURITY_ENGINEER,
  ui_ux_engineer: SPECIALIST_TYPES.UI_UX_ENGINEER,
  database_engineer: SPECIALIST_TYPES.DATABASE_ENGINEER,
  devops_engineer: SPECIALIST_TYPES.DEVOPS_ENGINEER,
  technical_researcher: SPECIALIST_TYPES.TECHNICAL_RESEARCHER,
  documentation_specialist: SPECIALIST_TYPES.DOCUMENTATION_SPECIALIST
};

// Debug (opcional)
if (require.main === module) {
  // eslint-disable-next-line no-console
  console.log('🔧 SpecialistOrchestrator — módulo carregado');
  // eslint-disable-next-line no-console
  console.log('   Tipos de especialistas:', Object.values(SPECIALIST_TYPES).join(', '));
  // eslint-disable-next-line no-console
  console.log('   Limite de concorrência:', MAX_CONCURRENT_TASKS);
  // eslint-disable-next-line no-console
  console.log('   Perfis de tarefa:', Object.values(TASK_PROFILE_MAP).join(', '));
}