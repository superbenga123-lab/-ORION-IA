'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_EXECUTION_STEPS = 50;
const MAX_REPLAN_ATTEMPTS = 3;
const DEFAULT_STEP_TIMEOUT_MS = 120000;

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

const TASK_STATUSES = Object.freeze([
    'created',
    'planning',
    'ready',
    'running',
    'waiting',
    'blocked',
    'failed',
    'cancelled',
    'completed'
]);

const STEP_STATUSES = Object.freeze([
    'pending',
    'running',
    'completed',
    'failed',
    'skipped',
    'blocked'
]);

// ---------------------------------------------------------------------------
// AutonomousEngine — coordena a execução completa de tarefas complexas
// ---------------------------------------------------------------------------

class AutonomousEngine {
  constructor(options = {}) {
    this.root = path.resolve(options.root || process.cwd());
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.reasoningEngine = options.reasoningEngine || null;
    this.stepExecutor = typeof options.stepExecutor === 'function' ? options.stepExecutor : null;
    this.toolIntelligence = options.toolIntelligence || null;
    this.qualityIntelligence = options.qualityIntelligence || null;
    this.codeIntelligence = options.codeIntelligence || null;
    this.projectMemory = options.projectMemory || null;
    this.modelRouter = options.modelRouter || null;
    this.specialistOrchestrator = options.specialistOrchestrator || null;
    this.taskManager = options.taskManager || null;
    this.checkpointManager = options.checkpointManager || null;
    this.recoveryManager = options.recoveryManager || null;
    this.adaptiveIntelligence = options.adaptiveIntelligence || null;
    this.selfDiagnostics = options.selfDiagnostics || null;

    // State tracking
    this.activeTasks = new Map(); // taskId -> taskState
    this.taskCounter = 0;
  }

  // -------------------------------------------------------------------------
  // 1. Receber a solicitação
  // -------------------------------------------------------------------------
  async receiveRequest(request, conversationId, projectPath) {
    try {
      const taskId = `task-${crypto.randomBytes(8).toString('hex')}`;

      // Register task in creation state
      this.activeTasks.set(taskId, {
        id: taskId,
        conversationId,
        projectPath: projectPath || this.root,
        status: 'created',
        request,
        createdAt: new Date().toISOString(),
        steps: [],
        currentStepIndex: -1,
        specialists: [],
        model: null,
        tools: [],
        results: [],
        errors: [],
        checkpoints: [],
        metadata: {}
      });

      this.logger(`Solicitação recebida: taskId=${taskId}, status=created`);
      return { success: true, taskId, status: 'created' };
    } catch (error) {
      this.logger(`Erro ao receber solicitação: ${error.message}`);
      return { success: false, error: error.message };
    }
  }

  // -------------------------------------------------------------------------
  // 2. Interpretar o objetivo
  // -------------------------------------------------------------------------
  interpretObjective(taskId) {
    const task = this.activeTasks.get(taskId);
    if (!task) return { success: false, error: 'Tarefa não encontrada' };

    const { request } = task;
    const text = typeof request === 'string' ? request : (request?.content || request?.goal || '');

    // Basic objective interpretation
    const objective = {
      description: text,
      type: this._classifyTaskType(text),
      complexity: this._estimateObjectiveComplexity(text),
      requiresTools: this._checkToolRequirements(text),
      estimatedDuration: this._estimateDuration(text)
    };

    task.objective = objective;
    this.logger(`Objetivo interpretado para taskId=${taskId}: ${objective.type}`);

    return { success: true, objective };
  }

  // -------------------------------------------------------------------------
  // 2.1. Classificar tipo de tarefa
  // -------------------------------------------------------------------------
  _classifyTaskType(text) {
    const lower = String(text).toLowerCase();

    const typePatterns = {
      question: ['pergunta', 'duvida', 'what', 'how', 'why'],
      code_generation: ['criar funcao', 'escrever codigo', 'implementar', 'desenvolver'],
      code_modification: ['corrigir', 'modificar', 'alterar', 'atualizar'],
      code_review: ['revisar', 'analisar codigo', 'code review'],
      debugging: ['debug', 'erro', 'falha', 'problema'],
      testing: ['teste', 'testar', 'cobertura'],
      refactoring: ['refatorar', 'melhorar codigo', 'clean code'],
      documentation: ['documentar', 'manual', 'readme'],
      architecture: ['arquitetura', 'design', 'estrutura'],
      analysis: ['analisar', 'analise', 'estudo'],
      configuration: ['configurar', 'configuracao'],
      deployment: ['deplo', 'publicar', 'releases'],
      research: ['pesquisar', 'pesquisa', 'investigar']
    };

    for (const [type, patterns] of Object.entries(typePatterns)) {
      if (patterns.some(p => lower.includes(p))) return type;
    }

    return 'question'; // default
  }

  // -------------------------------------------------------------------------
  // 2.2. Estimar complexidade
  // -------------------------------------------------------------------------
  _estimateObjectiveComplexity(text) {
    const lower = String(text).toLowerCase();

    if (/very complex|extremamente complexo|complexissimo/i.test(lower)) return 'very_complex';
    if (/complex|complexo/i.test(lower)) return 'complex';
    if (/moderate|moderado/i.test(lower)) return 'moderate';
    if (/simple|simples|basico|fásico/i.test(lower)) return 'simple';
    return 'trivial';
  }

  // -------------------------------------------------------------------------
  // 2.2.1. Estimar duração aproximada em segundos (planejamento, não medição)
  // -------------------------------------------------------------------------
  _estimateDuration(text) {
    const complexity = this._estimateObjectiveComplexity(text);
    const estimates = {
      trivial: 30,
      simple: 60,
      moderate: 120,
      complex: 300,
      very_complex: 600
    };
    return estimates[complexity] || 120;
  }

  // -------------------------------------------------------------------------
  // 2.3. Verificar requisitos de ferramentas
  // -------------------------------------------------------------------------
  _checkToolRequirements(text) {
    const lower = String(text).toLowerCase();
    const requires = [];
    const toolKeywords = [
      'arquivo', 'pasta', 'leitura', 'escrita', 'ferramenta', 'MCP',
      'servidor', 'modelo', 'codigo', 'teste', 'debug'
    ];
    toolKeywords.forEach(k => { if (lower.includes(k)) requires.push(k); });
    return requires.length > 0 ? requires : ['analysis'];
  }

  // -------------------------------------------------------------------------
  // 3. Consultar o Reasoning Engine
  // -------------------------------------------------------------------------
  async consultReasoningEngine(taskId, objective) {
    const engine = this.reasoningEngine;
    if (!engine) return { success: true, advice: 'No reasoning engine configured' };

    try {
      const { analyze } = engine;
      if (typeof analyze === 'function') {
        const result = await analyze(
          taskId,
          { objective, projectPath: this.activeTasks.get(taskId)?.projectPath || this.root },
          { conversationId: this.activeTasks.get(taskId)?.conversationId }
        );
        return { success: true, reasoning: result };
      }
      return { success: true, advice: 'Reasoning engine analyze not available' };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  // -------------------------------------------------------------------------
  // 4. Recuperar contexto do Project Memory
  // -------------------------------------------------------------------------
  async recoverProjectContext(taskId) {
    const projectMemory = this.projectMemory;
    if (!projectMemory) return { success: true, context: {} };

    try {
      const { getProject } = projectMemory;
      const projectPath = this.activeTasks.get(taskId)?.projectPath;
      if (projectPath) {
        const context = await getProject(projectPath);
        return { success: true, context };
      }
      return { success: true, context: {} };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  // -------------------------------------------------------------------------
  // 5. Elaborar plano executável
  // -------------------------------------------------------------------------
  async createExecutionPlan(taskId) {
    const task = this.activeTasks.get(taskId);
    if (!task) return { success: false, error: 'Tarefa não encontrada' };

    // Planning must never rely on a side effect of interpretObjective having
    // been called by the caller; derive it from the stored request when absent.
    if (!task.objective) {
      const interpreted = this.interpretObjective(taskId);
      if (!interpreted.success) return interpreted;
    }

    const { objective } = task;

    // Use Reasoning Engine to help plan
    const reasoningResult = await this.consultReasoningEngine(taskId, objective || task.objective);

    // Build steps based on task type
    const steps = this._buildSteps(task, objective || task.objective, reasoningResult);

    task.steps = steps;
    task.status = 'planning';
    task.currentStepIndex = -1;
    task.planningCompletedAt = new Date().toISOString();

    this.logger(`Plano executável criado para taskId=${taskId}: ${steps.length} etapas`);

    return {
      success: true,
      taskId,
      steps,
      totalSteps: steps.length,
      estimatedTotalSteps: MAX_EXECUTION_STEPS
    };
  }

  // -------------------------------------------------------------------------
  // 5.1. Construir etapas baseadas no tipo da tarefa
  // -------------------------------------------------------------------------
  _buildSteps(task, objective, reasoningResult) {
    const type = objective?.type || this._classifyTaskType(objective?.description || '');
    const steps = [];

    // Base steps common to most tasks
    steps.push({
      id: this._generateStepId(),
      status: 'pending',
      type: 'interpretation',
      name: 'Interpretar objetivo',
      description: 'Analisar e compreender completamente o objetivo da tarefa',
      dependentOn: [],
      assignedSpecialist: 'software_architect',
      model: this.modelRouter ? this.modelRouter.selectModel({ taskDescription: objective.description })?.model : null,
      timeoutMs: DEFAULT_STEP_TIMEOUT_MS
    });

    // Type-specific steps
    const typeSpecificSteps = this._getTypeSpecificSteps(type, objective, reasoningResult);
    steps.push(...typeSpecificSteps);

    // Finalization step
    steps.push({
      id: this._generateStepId(),
      status: 'pending',
      type: 'finalization',
      name: 'Finalizar e validar',
      description: 'Validar resultados e preparar entrega',
      dependentOn: steps.map(s => s.id).slice(0, -1),
      assignedSpecialist: 'code_reviewer',
      model: this.modelRouter ? this.modelRouter.selectModel({ taskDescription: objective.description })?.model : null,
      timeoutMs: DEFAULT_STEP_TIMEOUT_MS
    });

    return steps;
  }

  // -------------------------------------------------------------------------
  // 5.2. Etapas específicas por tipo
  // -------------------------------------------------------------------------
  _getTypeSpecificSteps(type, objective, reasoningResult) {
    const steps = [];

    switch (type) {
      case 'code_generation':
        steps.push({
          id: this._generateStepId(),
          status: 'pending',
          type: 'code-generation',
          name: 'Gerar código',
          description: 'Implementar a funcionalidade solicitada',
          dependentOn: [],
          assignedSpecialist: 'senior_developer',
          model: this.modelRouter?.selectModel({ taskDescription: objective.description })?.model || null,
          timeoutMs: DEFAULT_STEP_TIMEOUT_MS
        });
        steps.push({
          id: this._generateStepId(),
          status: 'pending',
          type: 'code-review',
          name: 'Revisar código',
          description: 'Revisão de qualidade e identificação de riscos',
          dependentOn: [steps[steps.length - 1].id],
          assignedSpecialist: 'code_reviewer',
          model: null,
          timeoutMs: DEFAULT_STEP_TIMEOUT_MS
        });
        break;

      case 'debugging':
        steps.push({
          id: this._generateStepId(),
          status: 'pending',
          type: 'debug-analysis',
          name: 'Analisar erro',
          description: 'Identificar e diagnosticar o problema',
          dependentOn: [],
          assignedSpecialist: 'senior_developer',
          model: null,
          timeoutMs: DEFAULT_STEP_TIMEOUT_MS
        });
        steps.push({
          id: this._generateStepId(),
          status: 'pending',
          type: 'fix-application',
          name: 'Aplicar correção',
          description: 'Implementar a correção identificada',
          dependentOn: ['debug-analysis-step'],
          assignedSpecialist: 'senior_developer',
          model: null,
          timeoutMs: DEFAULT_STEP_TIMEOUT_MS
        });
        steps.push({
          id: this._generateStepId(),
          status: 'pending',
          type: 'test-fix',
          name: 'Testar correção',
          description: 'Verificar se a correção resolve o problema',
          dependentOn: [steps[steps.length - 1].id],
          assignedSpecialist: 'test_engineer',
          model: null,
          timeoutMs: DEFAULT_STEP_TIMEOUT_MS
        });
        break;

      case 'analysis':
        steps.push({
          id: this._generateStepId(),
          status: 'pending',
          type: 'data-analysis',
          name: 'Analisar dados/informações',
          description: 'Processar e analisar as informações fornecidas',
          dependentOn: [],
          assignedSpecialist: 'software_architect',
          model: null,
          timeoutMs: DEFAULT_STEP_TIMEOUT_MS
        });
        steps.push({
          id: this._generateStepId(),
          status: 'pending',
          type: 'recommendations',
          name: 'Gerar recomendações',
          description: 'Prover recomendações baseadas na análise',
          dependentOn: [steps[steps.length - 1].id],
          assignedSpecialist: 'technical_researcher',
          model: null,
          timeoutMs: DEFAULT_STEP_TIMEOUT_MS
        });
        break;

      case 'architecture':
        steps.push({
          id: this._generateStepId(),
          status: 'pending',
          type: 'architecture-analysis',
          name: 'Analisar arquitetura',
          description: 'Examinar a estrutura do sistema',
          dependentOn: [],
          assignedSpecialist: 'software_architect',
          model: null,
          timeoutMs: DEFAULT_STEP_TIMEOUT_MS
        });
        steps.push({
          id: this._generateStepId(),
          status: 'pending',
          type: 'decision-documentation',
          name: 'Documentar decisões',
          description: 'Registrar decisões arquiteturais confirmadas',
          dependentOn: [steps[steps.length - 1].id],
          assignedSpecialist: 'software_architect',
          model: null,
          timeoutMs: DEFAULT_STEP_TIMEOUT_MS
        });
        break;

      case 'configuration':
        steps.push({
          id: this._generateStepId(),
          status: 'pending',
          type: 'configuration-analysis',
          name: 'Analisar configuração',
          description: 'Examinar configurações atuais',
          dependentOn: [],
          assignedSpecialist: 'software_architect',
          model: null,
          timeoutMs: DEFAULT_STEP_TIMEOUT_MS
        });
        steps.push({
          id: this._generateStepId(),
          status: 'pending',
          type: 'configuration-update',
          name: 'Atualizar configuração',
          description: 'Aplicar as alterações de configuração necessárias',
          dependentOn: [steps[steps.length - 1].id],
          assignedSpecialist: 'senior_developer',
          model: null,
          timeoutMs: DEFAULT_STEP_TIMEOUT_MS
        });
        break;

      case 'research':
        steps.push({
          id: this._generateStepId(),
          status: 'pending',
          type: 'research',
          name: 'Pesquisa técnica',
          description: 'Pesquisar e reunir informações técnicas',
          dependentOn: [],
          assignedSpecialist: 'technical_researcher',
          model: null,
          timeoutMs: DEFAULT_STEP_TIMEOUT_MS
        });
        steps.push({
          id: this._generateStepId(),
          status: 'pending',
          type: 'synthesis',
          name: 'Síntese de resultados',
          description: 'Síntetizar os resultados da pesquisa',
          dependentOn: [steps[steps.length - 1].id],
          assignedSpecialist: 'documentation_specialist',
          model: null,
          timeoutMs: DEFAULT_STEP_TIMEOUT_MS
        });
        break;

      default:
        // Generic steps for unknown types
        steps.push({
          id: this._generateStepId(),
          status: 'pending',
          type: 'analysis',
          name: 'Análise geral',
          description: 'Realizar análise geral da tarefa',
          dependentOn: [],
          assignedSpecialist: 'software_architect',
          model: null,
          timeoutMs: DEFAULT_STEP_TIMEOUT_MS
        });
        break;
    }

    return steps;
  }

  // -------------------------------------------------------------------------
  // 6. Criar etapas dependentes
  // -------------------------------------------------------------------------
  async createDependentSteps(taskId, stepId, newStepDef) {
    const task = this.activeTasks.get(taskId);
    if (!task) return { success: false, error: 'Tarefa não encontrada' };

    const step = task.steps.find(s => s.id === stepId);
    if (!step) return { success: false, error: 'Etapa não encontrada' };

    newStepDef.dependentOn = [step.id];

    // Verificar se todas as dependências estão completas
    const allDepsCompleted = step.dependentOn.every(depId => {
      const depStep = task.steps.find(s => s.id === depId);
      return depStep && depStep.status === 'completed';
    });

    if (!allDepsCompleted) {
      return { success: false, error: 'Dependências não satisfeitas' };
    }

    const newStep = {
      id: this._generateStepId(),
      status: 'pending',
      ...newStepDef
    };

    // Add after the current step in the array
    const currentIndex = task.steps.findIndex(s => s.id === stepId);
    if (currentIndex >= 0 && currentIndex < task.steps.length - 1) {
      task.steps.splice(currentIndex + 1, 0, newStep);
    } else {
      task.steps.push(newStep);
    }

    this.logger(`Etapa dependente criada: ${newStep.id} após ${step.id} na taskId=${taskId}`);

    return { success: true, newStep };
  }

  // -------------------------------------------------------------------------
  // 7. Distribuir responsabilidades
  // -------------------------------------------------------------------------
  async distributeResponsibilities(taskId) {
    const task = this.activeTasks.get(taskId);
    if (!task) return { success: false, error: 'Tarefa não encontrada' };

    // Update status to running
    task.status = 'running';
    task.startedAt = new Date().toISOString();

    // Assign specialists based on steps
    task.specialists = task.steps.map(step => step.assignedSpecialist).filter(
      (specialist, index, array) => array.indexOf(specialist) === index // unique
    );

    this.logger(`Responsabilidades distribuídas para taskId=${taskId}: ${task.specialists.join(', ')}`);

    return {
      success: true,
      taskId,
      specialists: task.specialists,
      assignedSteps: task.steps.length
    };
  }

  // -------------------------------------------------------------------------
  // 8. Acompanhar execução
  // -------------------------------------------------------------------------
  async trackExecution(taskId, stepId, output) {
    const task = this.activeTasks.get(taskId);
    if (!task) return { success: false, error: 'Tarefa não encontrada' };

    const step = task.steps.find(s => s.id === stepId);
    if (!step) return { success: false, error: 'Etapa não encontrada' };

    step.status = 'running';
    step.updatedAt = new Date().toISOString();
    step.output = output || {};

    this.logger(`Etapa em execução: taskId=${taskId}, stepId=${stepId}`);

    return { success: true, step };
  }

  // -------------------------------------------------------------------------
  // 9. Verificar resultados
  // -------------------------------------------------------------------------
  async verifyResults(taskId) {
    const task = this.activeTasks.get(taskId);
    if (!task) return { success: false, error: 'Tarefa não encontrada' };

    // Collect results from all completed steps. Any step that is not completed
    // or explicitly skipped is evidence of an unfinished execution — it must
    // never be reported as a successful completion.
    const completedSteps = task.steps.filter(s => s.status === 'completed');
    const failedSteps = task.steps.filter(s => s.status === 'failed');
    const unfinishedSteps = task.steps.filter(
      s => s.status !== 'completed' && s.status !== 'skipped'
    );

    let overallStatus = unfinishedSteps.length === 0 ? 'completed' : 'failed';
    let allResults = [];

    // Verify each completed step has valid results
    for (const step of completedSteps) {
      if (!step.result) {
        // Mark as failed if no result
        step.status = 'failed';
        step.error = 'Nenhum resultado registrado';
        overallStatus = 'failed';
      } else {
        allResults.push({
          stepId: step.id,
          stepName: step.name,
          result: step.result
        });
      }
    }

    // If any step failed or remained unfinished, overall status is failed.
    if (overallStatus === 'failed') {
      const problemSteps = [...failedSteps, ...unfinishedSteps.filter(s => s.status !== 'failed')];
      task.status = 'failed';
      task.error = problemSteps
        .map(s => `${s.name}: ${s.error || 'etapa não concluída'}`)
        .join('; ');
    } else {
      task.status = 'completed';
      task.completedAt = new Date().toISOString();
    }

    // Register in project memory if available
    if (this.projectMemory) {
      try {
        await this._registerResultsInMemory(taskId, overallStatus, allResults);
      } catch (e) {
        this.logger(`Erro ao registrar resultados: ${e.message}`);
      }
    }

    this.logger(`Resultados verificados para taskId=${taskId}: status=${overallStatus}, ${completedSteps.length} concluídas, ${failedSteps.length} falhas`);

    return {
      success: true,
      taskId,
      status: overallStatus,
      completedSteps: completedSteps.length,
      failedSteps: failedSteps.length,
      unfinishedSteps: unfinishedSteps.length,
      allResults
    };
  }

  // -------------------------------------------------------------------------
  // 9.1. Registrar resultados na Project Memory
  // -------------------------------------------------------------------------
  async _registerResultsInMemory(taskId, status, results) {
    const projectMemory = this.projectMemory;
    if (!projectMemory) return;

    const task = this.activeTasks.get(taskId);
    if (!task || !task.projectPath) return;

    try {
      const { getProject } = projectMemory;
      const projectContext = await getProject(task.projectPath);

      // Register execution results
      if (!projectContext.executionHistory) projectContext.executionHistory = [];
      projectContext.executionHistory.push({
        taskId,
        status,
        completedAt: new Date().toISOString(),
        stepsCompleted: results.length,
        summary: results.map(r => ({ stepId: r.stepId, name: r.stepName })).filter(Boolean)
      });

      this.logger(`Resultados registrados na memoria para taskId=${taskId}`);
    } catch (error) {
      this.logger(`Erro ao registrar na memoria: ${error.message}`);
    }
  }

  // -------------------------------------------------------------------------
  // 10. Atualizar estado da tarefa
  // -------------------------------------------------------------------------
  async updateTaskState(taskId, newStatus, options = {}) {
    const task = this.activeTasks.get(taskId);
    if (!task) return { success: false, error: 'Tarefa não encontrada' };

    const validTransitions = {
      created: ['planning', 'cancelled'],
      planning: ['ready', 'cancelled'],
      ready: ['running', 'blocked', 'cancelled'],
      running: ['running', 'waiting', 'blocked', 'failed', 'completed', 'cancelled'],
      waiting: ['running', 'blocked', 'cancelled'],
      blocked: ['running', 'waiting', 'cancelled', 'completed'],
      failed: ['replanning', 'cancelled'],
      cancelled: [],
      completed: []
    };

    const currentStatus = task.status;
    const allowedNextStatuses = validTransitions[currentStatus] || [];

    if (!allowedNextStatuses.includes(newStatus)) {
      return {
        success: false,
        error: `Transição inválida: ${currentStatus} -> ${newStatus}. Permitidas: ${allowedNextStatuses.join(', ')}`
      };
    }

    task.status = newStatus;

    // Update timestamps
    if (newStatus === 'running' && !task.startedAt) {
      task.startedAt = new Date().toISOString();
    }
    if (newStatus === 'completed') {
      task.completedAt = new Date().toISOString();
    }
    if (newStatus === 'failed') {
      task.error = options.error || task.error;
      task.failedAt = new Date().toISOString();
    }

    this.logger(`Estado da taskId=${taskId} atualizado: ${currentStatus} -> ${newStatus}`);

    return { success: true, taskId, newStatus };
  }

  // -------------------------------------------------------------------------
  // 11. Finalizar com evidências
  // -------------------------------------------------------------------------
  async finalizeTask(taskId, options = {}) {
    const task = this.activeTasks.get(taskId);
    if (!task) return { success: false, error: 'Tarefa não encontrada' };

    // Verify results first
    const verification = await this.verifyResults(taskId);

    if (verification.status !== 'completed') {
      return {
        success: false,
        error: 'Não é possível finalizar: resultados incompletos ou com falhas',
        verificationStatus: verification.status
      };
    }

    // verifyResults already sets the canonical terminal status. Avoid an
    // invalid completed -> completed transition when it ran first.
    if (task.status !== 'completed') {
      await this.updateTaskState(taskId, 'completed');
    }

    // Generate final evidence summary
    const evidence = this._generateEvidence(taskId);

    this.logger(`Tarefa finalizada com evidências: taskId=${taskId}`);

    return {
      success: true,
      taskId,
      status: 'completed',
      evidence,
      verificationStatus: verification.status
    };
  }

  // -------------------------------------------------------------------------
  // 11.1. Gerar resumo de evidências
  // -------------------------------------------------------------------------
  _generateEvidence(taskId) {
    const task = this.activeTasks.get(taskId);
    if (!task) return {};

    const completedSteps = task.steps.filter(s => s.status === 'completed');
    const allResults = completedSteps.map(s => ({
      stepId: s.id,
      stepName: s.name,
      model: s.model,
      specialist: s.assignedSpecialist,
      result: s.result,
      output: s.output,
      timestamp: s.updatedAt
    }));

    return {
      taskId,
      originalRequest: task.request,
      objective: task.objective?.description,
      status: task.status,
      totalSteps: task.steps.length,
      completedSteps: completedSteps.length,
      failedSteps: task.steps.filter(s => s.status === 'failed').length,
      totalExecutionTime: task.completedAt
        ? new Date(task.completedAt).getTime() - new Date(task.createdAt).getTime()
        : null,
      steps: allResults,
      summary: completedSteps.length > 0
        ? `Tarefa concluída com ${completedSteps.length} de ${task.steps.length} etapas`
        : 'Tarefa não concluída',
      completedAt: task.completedAt,
      createdAt: task.createdAt
    };
  }

  // -------------------------------------------------------------------------
  // Utilitários
  // -------------------------------------------------------------------------
  _generateStepId() {
    return `step-${crypto.randomBytes(6).toString('hex')}`;
  }

  // Helper to get active task
  _getActiveTask(taskId) {
    return this.activeTasks.get(taskId);
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  // Iniciar tarefa completa
  async startTask(request, conversationId, projectPath, options = {}) {
    // 1. Receber solicitação
    const receiveResult = await this.receiveRequest(request, conversationId, projectPath);
    if (!receiveResult.success) return receiveResult;
    const taskId = receiveResult.taskId;
    const task = this.activeTasks.get(taskId);

    // 2. Interpretar objetivo
    const interpretResult = await this.interpretObjective(taskId);
    if (!interpretResult.success) return interpretResult;

    // 3. Consultar Reasoning Engine
    const reasoningResult = await this.consultReasoningEngine(taskId, interpretResult.objective);
    if (!reasoningResult.success) {
      this.logger(`Aviso: Reasoning Engine falhou: ${reasoningResult.error}`);
    }

    // 4. Recuperar contexto do Project Memory
    const contextResult = await this.recoverProjectContext(taskId);
    if (!contextResult.success) {
      this.logger(`Aviso: Project Memory falhou: ${contextResult.error}`);
    }

    // 5. Elaborar plano executável
    const planResult = await this.createExecutionPlan(taskId);
    if (!planResult.success) return planResult;

    // 6. Distribuir responsabilidades
    const distributeResult = await this.distributeResponsibilities(taskId);
    if (!distributeResult.success) return distributeResult;

    // 7. Iniciar primeira etapa
    await this._startNextStep(taskId);

    return {
      success: true,
      taskId,
      status: 'running',
      objective: task.objective,
      steps: task.steps.length,
      message: 'Tarefa iniciada com plano executável'
    };
  }

  // Próxima etapa automática
  async _startNextStep(taskId) {
    const task = this.activeTasks.get(taskId);
    if (!task) return { success: false, error: 'Tarefa não encontrada' };

    // Find next pending step with all dependencies completed
    const nextStep = task.steps.find(
      s => s.status === 'pending' && s.dependentOn.every(depId => {
        const dep = task.steps.find(s2 => s2.id === depId);
        return !dep || dep.status === 'completed';
      })
    );

    if (!nextStep) {
      // All steps processed
      this.logger(`Todas as etapas processadas para taskId=${taskId}`);
      return this.verifyResults(taskId);
    }

    task.currentStepIndex = task.steps.indexOf(nextStep);

    // A step is only executed through an explicitly injected real executor.
    // Without one the engine blocks honestly instead of fabricating results.
    if (typeof this.stepExecutor !== 'function') {
      nextStep.status = 'blocked';
      nextStep.error = 'EXECUTOR_UNAVAILABLE';
      nextStep.blockedAt = new Date().toISOString();
      task.status = 'blocked';
      this.logger(`Etapa bloqueada sem executor real: taskId=${taskId}, stepId=${nextStep.id}`);
      return { success: false, error: 'EXECUTOR_UNAVAILABLE', stepId: nextStep.id };
    }

    nextStep.status = 'running';
    nextStep.startedAt = new Date().toISOString();
    this.logger(`Iniciando etapa: ${nextStep.id} (${nextStep.name}) para taskId=${taskId}`);

    try {
      const result = await this.stepExecutor({
        taskId,
        step: nextStep,
        objective: task.objective,
        conversationId: task.conversationId,
        projectPath: task.projectPath
      });
      nextStep.status = 'completed';
      nextStep.result = result;
      nextStep.completedAt = new Date().toISOString();
      return this._startNextStep(taskId);
    } catch (error) {
      nextStep.status = 'failed';
      nextStep.error = error.message;
      nextStep.failedAt = new Date().toISOString();
      task.status = 'failed';
      this.logger(`Etapa falhou: taskId=${taskId}, stepId=${nextStep.id}, erro=${error.message}`);
      return { success: false, error: error.message, stepId: nextStep.id };
    }
  }

  // -------------------------------------------------------------------------
  // Status e consultas
  // -------------------------------------------------------------------------
  getTaskStatus(taskId) {
    const task = this.activeTasks.get(taskId);
    if (!task) return { success: false, error: 'Tarefa não encontrada' };

    return {
      success: true,
      taskId,
      status: task.status,
      steps: task.steps.map(s => ({
        id: s.id,
        name: s.name,
        status: s.status
      })),
      createdAt: task.createdAt,
      startedAt: task.startedAt,
      completedAt: task.completedAt
    };
  }

  getAllTasksStatus() {
    const statuses = [];
    this.activeTasks.forEach((_task, id) => {
      statuses.push(this.getTaskStatus(id));
    });
    return { success: true, tasks: statuses };
  }

  // -------------------------------------------------------------------------
  // Checkpoint integration (delegated)
  // -------------------------------------------------------------------------
  createCheckpoint(taskId, options = {}) {
    return this.checkpointManager
      ? this.checkpointManager.createCheckpoint(taskId, options)
      : this._createInternalCheckpoint(taskId, options);
  }

  _createInternalCheckpoint(taskId, options = {}) {
    const task = this.activeTasks.get(taskId);
    if (!task) return { success: false, error: 'Tarefa não encontrada' };

    const checkpoint = {
      id: `checkpoint-${crypto.randomBytes(6).toString('hex')}`,
      taskId,
      projectPath: task.projectPath,
      conversationId: task.conversationId,
      status: task.status,
      stepsCompleted: task.steps.filter(s => s.status === 'completed').length,
      stepsTotal: task.steps.length,
      filesModified: task.filesModified || [],
      resultsSummary: task.results.length,
      createdAt: new Date().toISOString(),
      ...options
    };

    // Store in task
    if (!task.checkpoints) task.checkpoints = [];
    task.checkpoints.push(checkpoint);

    this.logger(`Checkpoint criado: ${checkpoint.id} para taskId=${taskId}`);

    return { success: true, checkpoint };
  }

  // -------------------------------------------------------------------------
  // Recovery integration (delegated)
  // -------------------------------------------------------------------------
  async recoverTask(taskId, options = {}) {
    return this.recoveryManager
      ? this.recoveryManager.recoverTask(taskId, options)
      : this._attemptRecovery(taskId, options);
  }

  _attemptRecovery(taskId, options = {}) {
    const task = this.activeTasks.get(taskId);
    if (!task) return { success: false, error: 'Tarefa não encontrada' };

    // Check for existing checkpoints
    const checkpoints = task.checkpoints || [];

    // Find the most recent valid checkpoint
    const validCheckpoints = checkpoints.filter(c => c.status !== 'failed');

    if (validCheckpoints.length === 0) {
      return { success: false, error: 'Nenhum checkpoint válido encontrado' };
    }

    const latestCheckpoint = validCheckpoints[validCheckpoints.length - 1];

    // Restore task state from checkpoint
    task.status = latestCheckpoint.status;
    task.currentStepIndex = null;
    task.steps = task.steps.map(step => ({
      ...step,
      status: 'pending'
    }));

    // Reset steps that were completed before the checkpoint
    // (simplified: mark all as pending and re-execute from checkpoint)
    this.logger(`Tarefa ${taskId} recuperada do checkpoint ${latestCheckpoint.id}`);

    return {
      success: true,
      taskId,
      restoredFrom: latestCheckpoint.id,
      status: latestCheckpoint.status
    };
  }

  // -------------------------------------------------------------------------
  // Adaptive Intelligence integration
  // -------------------------------------------------------------------------
  recordAdaptiveLearning(learningData) {
    const adaptiveIntelligence = this.adaptiveIntelligence;
    if (!adaptiveIntelligence) return { success: true, skipped: true };

    try {
      return adaptiveIntelligence.recordObservation(learningData);
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  // -------------------------------------------------------------------------
  // Self-Diagnostics integration
  // -------------------------------------------------------------------------
  generateDiagnostics() {
    const diagnostics = {
      timestamp: new Date().toISOString(),
      components: {}
    };

    // Check each integrated component
    const components = {
      reasoningEngine: this.reasoningEngine,
      modelRouter: this.modelRouter,
      specialistOrchestrator: this.specialistOrchestrator,
      taskManager: this.taskManager,
      checkpointManager: this.checkpointManager,
      recoveryManager: this.recoveryManager,
      adaptiveIntelligence: this.adaptiveIntelligence,
      selfDiagnostics: this.selfDiagnostics
    };

    for (const [name, component] of Object.entries(components)) {
      diagnostics.components[name] = this._diagnoseComponent(name, component);
    }

    return diagnostics;
  }

  _diagnoseComponent(name, component) {
    if (!component) {
      return {
        state: 'unavailable',
        severity: 'high',
        causeProbable: 'Componente não configurado',
        evidence: 'N/A',
        recommendedAction: 'Configurar componente no AutonomousEngine'
      };
    }

    // Basic diagnosis - in production would be more detailed
    return {
      state: 'ok',
      severity: 'low',
      causeProbable: 'Verificado',
      evidence: 'Componente configurado e acessível',
      recommendedAction: 'Manter configuração atual'
    };
  }

  // -------------------------------------------------------------------------
  // Run complete execution cycle
  // -------------------------------------------------------------------------
  async executeFullCycle(request, conversationId, projectPath, options = {}) {
    // 1. Receive request
    const receiveResult = await this.receiveRequest(request, conversationId, projectPath);
    if (!receiveResult.success) return receiveResult;
    const taskId = receiveResult.taskId;
    const task = this.activeTasks.get(taskId);

    // 2. Interpret objective
    const interpretResult = await this.interpretObjective(taskId);
    if (!interpretResult.success) return interpretResult;

    // 3. Create execution plan
    const planResult = await this.createExecutionPlan(taskId);
    if (!planResult.success) return planResult;

    // 4. Distribute responsibilities
    const distributeResult = await this.distributeResponsibilities(taskId);
    if (!distributeResult.success) return distributeResult;

    // 5. Execute steps (automated simulation)
    await this._startNextStep(taskId);

    // 6. Verify results
    const verification = await this.verifyResults(taskId);

    // 7. Finalize if completed
    if (verification.status === 'completed') {
      const finalizeResult = await this.finalizeTask(taskId);
      if (!finalizeResult.success) return finalizeResult;
    }

    // 8. Generate diagnostics
    const diagnostics = this.generateDiagnostics();

    return {
      success: verification.status === 'completed',
      taskId,
      initialStatus: 'created',
      finalStatus: verification.status,
      totalSteps: task.steps.length,
      completedSteps: verification.completedSteps,
      failedSteps: verification.failedSteps,
      unfinishedSteps: verification.unfinishedSteps,
      diagnostics,
      evidence: verification.status === 'completed' ? this._generateEvidence(taskId) : null
    };
  }
}

// ---------------------------------------------------------------------------
// Exportações
// ---------------------------------------------------------------------------

module.exports = {
  AutonomousEngine,
  TASK_TYPES,
  TASK_STATUSES,
  STEP_STATUSES,
  MAX_EXECUTION_STEPS,
  MAX_REPLAN_ATTEMPTS,
  DEFAULT_STEP_TIMEOUT_MS
};

// ---------------------------------------------------------------------------
// Debug (opcional)
 // ---------------------------------------------------------------------------

if (require.main === module) {
  // eslint-disable-next-line no-console
  console.log('🔧 AutonomousEngine — módulo carregado');
  // eslint-disable-next-line no-console
  console.log('   Tipos de tarefa:', TASK_TYPES.length);
  // eslint-disable-next-line no-console
  console.log('   Estados de tarefa:', TASK_STATUSES.length);
  // eslint-disable-next-line no-console
  console.log('   Estados de etapa:', STEP_STATUSES.length);
  // eslint-disable-next-line no-console
  console.log('   Limites: MAX_EXECUTION_STEPS=', MAX_EXECUTION_STEPS, ', MAX_REPLAN_ATTEMPTS=', MAX_REPLAN_ATTEMPTS);
}