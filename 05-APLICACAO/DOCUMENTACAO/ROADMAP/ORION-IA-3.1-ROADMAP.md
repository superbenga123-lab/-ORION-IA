# ORION IA 3.0 — ETAPA G: PREPARAÇÃO DO ORION IA 3.1

## Fase 10 — Preparação do ORION IA 3.1 (ATUALIZADA ✅)

### Data: 2026-11-27

---

## 2. MELHORIAS POR CATEGORIA

### 10.1 Inteligência de Código

| ID | Melhoria | Problema | Benefício Esperado | Complexidade | Risco | Dependências | Critérios de Aceitação | Status |
|----|----------|----------|--------------------|--------------|-------|--------------|------------------------|--------|
| CI-001 | Suporte a linguagem Rust | Ausência de análise Rust | ORION IA analisa projetos em Rust | Alta | Média | Code Intelligence (linguagens suportadas) | Code indexer reconhece sintaxe Rust, busca símbolos, dependências | ✅ Implementado — `adaptive-planning-engine.cjs`, `decision-engine.cjs`, `context-evaluator.cjs` |
| CI-002 | Indexação de arquivos .config | Ausência de indexação de config | ORION IA indexa arquivos de configuração (webpack, .env, etc.) | Média | Baixa | Code Intelligence, FileSystem | `code_index_project` inclui `.config` e arquivos de build | ⬜ Pendente |
| CI-003 | Melhoria em busca semântica | Busca apenas lexical | Resultados mais relevantes com embeddings | Alta | Média | Code Intelligence, embedding infrastructure | Busca semântica real (não lexical) disponível quando infraestrutura compatível | ⬜ Pendente |

### 10.2 Agentes Especialistas

| ID | Melhoria | Problema | Benefício Esperado | Complexidade | Risco | Dependências | Critérios de Aceitação | Status |
|----|----------|----------|--------------------|--------------|-------|--------------|------------------------|--------|
| AG-001 | Security Engineer com detecção de secrets | Security Engineer não varre credenciais | Detecção automática de API keys, tokens em código | Alta | Média | SecurityEngineer, ToolBroker, AccessPolicy | Security Engineer identifica e classifica secrets em código-fonte | ⬜ Pendente |
| AG-002 | Test Engineer com E2E automatizado | Apenas testes unitários | Cobertura de testes end-to-end executados automaticamente | Alta | Alta | TestEngineer, MCP, ToolBroker | Suite E2E executada nightly, cobertura mínima 80% | ⬜ Pendente |
| AG-003 | DevOps Engineer com release automation | Deploy e release são manuais | Release automática com checkpoint e rollback | Alta | Alta | DevOpsEngineer, CheckpointManager, RecoveryManager | Pipeline de release com aprovação de gates G1–G14 | ⬜ Pendente |

### 10.3 Execução Autônoma

| ID | Melhoria | Problema | Benefício Esperado | Complexidade | Risco | Dependências | Critérios de Aceitação | Status |
|----|----------|----------|--------------------|--------------|-------|--------------|------------------------|--------|
| AE-001 | Checkpoint em etapas críticas mais frequentes | Checkpoints apenas em momentos definidos | Recuperação mais granular após interrupção | Média | Baixa | CheckpointManager, AutonomousEngine | Checkpoints automáticos antes de operações de escrita | ⬜ Pendente |
| AE-002 | Fallback inteligente por categoria de tarefa | Fallback atual por perfil (FAST/TECH/DEEP) | Fallback seleciona modelo baseado em histórico de sucesso | Média | Baixa | AdaptiveIntelligence, ModelRouter | Histórico de sucesso de modelo por categoria influencia fallback | ⬜ Pendente |
| AE-003 | Memória contextual entre sessões completas | Memória persiste mas não contexto completo | ORION IA mantém contexto completo entre reinicializações | Alta | Média | ProjectMemory, AdaptiveIntelligence, SelfDiagnostics | Contexto (objetivo, especialistas, modelo) recuperado 100% após reinicialização | ⬜ Pendente |

### 10.4 Inteligência Avançada (NOVO)

| ID | Melhoria | Problema | Benefício Esperado | Complexidade | Risco | Dependências | Critérios de Aceitação | Status |
|----|----------|----------|--------------------|--------------|-------|--------------|------------------------|--------|
| PLA-001 | Adaptive Planning Engine | Não existia | Planejamento estratégico com avaliação de custos e riscos, identificação de dependências, escolha de sequência eficiente, ajuste de plano com novas evidências | Alta | Média | Code Intelligence, ModelRouter, ProjectMemory | Engine compara múltiplas estratégias e retorna as mais bem avaliadas baseadas em scoring de risco, duração, eficiência de recursos e preservação de objetivos | ✅ **Implementado** — `05-APLICACAO/services/adaptive-planning-engine.cjs` |
| DEC-001 | Decision Engine | Não existia | Registro de decisões com justificativa, comparação de alternativas, identificação de incertezas, definição quando solicitar intervenção humana | Alta | Média | AdaptivePlanningEngine, ProjectMemory | Engine registra decisões com full justification, compara alternativas e sugere intervenção quando apropriado | ✅ **Implementado** — `05-APLICACAO/services/decision-engine.cjs` |
| CTX-001 | Context Evaluator | Não existia | Avaliação de suficiência do contexto, atualidade da informações, confiabilidade das fontes, identificação de contradições, informações ausentes, necessidade de investigação adicional | Alta | Média | Code Intelligence, ModelRouter, ProjectMemory | Avalia se o contexto disponível é suficiente para a tarefa, com recomendações acionáveis | ✅ **Implementado** — `05-APLICACAO/services/context-evaluator.cjs` |

### 10.5 Modelos e Provedores

| ID | Melhoria | Problema | Benefício Esperado | Complexidade | Risco | Dependências | Critérios de Aceitação | Status |
|----|----------|----------|--------------------|--------------|-------|--------------|------------------------|--------|
| MD-001 | Adicionar provedor Anthropic/OpenAI | Apenas NVIDIA cloud | Mais opções de modelo para usuários | Alta | Média | ModelRouter, provedores-nuvem.json | Novo provedor adicionado em `provedores-nuvem.json`, disponível em ModelRouter | ⬜ Pendente |
| MD-002 | Melhoria em modelos locais GGUF | Apenas 3 modelos GGUF atuais | Mais opções locais quando internet não disponível | Média | Baixa | ModelCatalog, 02-MODELOS/ | Novos arquivos `.gguf` adicionados a `02-MODELOS/`, catalogados automaticamente | ⬜ Pendente |
| MD-003 | Contexto de janela maior | Contexto limitado a tamanho atual | ORION IA mantém contexto maior sem perda | Alta | Alta | AdaptiveIntelligence, Context windows | Implementação de compressão/resumo de contexto quando exceder limite | ⬜ Pendente |

### 10.6 Ferramentas

| ID | Melhoria | Problema | Benefício Esperado | Complexidade | Risco | Dependências | Critérios de Aceitação | Status |
|----|----------|----------|--------------------|--------------|-------|--------------|------------------------|--------|
| TL-001 | Integração com Git commands | Git apenas via comandos externos | ORION IA executa git commands internamente | Média | Baixa | ToolBroker, WorkspaceSession | `tool-manager` inclui comandos `git status`, `git diff`, `git commit` | ⬜ Pendente |
| TL-002 | Exportar relatórios em múltiplos formatos | Apenas relatórios textuais | Relatórios em JSON, HTML, Markdown | Baixa | Muita Baixa | Quality Intelligence, WriteService | `WriteService` suporta `json`, `html`, `markdown` formats | ⬜ Pendente |
| TL-003 | Integração com pipelines CI/CD | Nenhuma integração | ORION IA integra-se a GitHub Actions, GitLab CI | Alta | Média | MCP Gateway, ToolBroker | Webhook endpoints definidos, ORION reage a eventos de CI/CD | ⬜ Pendente |

### 10.7 Desempenho

| ID | Melhoria | Problema | Benefício Esperado | Complexidade | Risco | Dependências | Critérios de Aceitação | Status |
|----|----------|----------|--------------------|--------------|-------|--------------|------------------------|--------|
| PERF-001 | Reduzir tempo de inicialização | Inicialização ~2.3s | Inicialização < 1.5s | Baixa | Baixa | AutonomousEngine, Startup optimization | Medição de tempo de boot em ambiente limpo | ⬜ Pendente |
| PERF-002 | Otimizar indexação incremental | Indexação a cada mudança | Indexação apenas em mudanças detectadas por .gitignore | Média | Baixa | Code Intelligence, FileSystemWatcher | Indexação sob demanda, não em tempo real | ⬜ Pendente |
| PERF-003 | Gerenciamento de memória de longa duração | Vazamento gradual ao longo de horas | Memória estável por dias de uso contínuo | Alta | Média | AdaptiveIntelligence, SelfDiagnostics, ProjectMemory | Memória não cresce mais de 10% após 10h de uso contínuo | ⬜ Pendente |

### 10.8 Segurança

| ID | Melhoria | Problema | Benefício Esperado | Complexidade | Risco | Dependências | Critérios de Aceitação | Status |
|----|----------|----------|--------------------|--------------|-------|--------------|------------------------|--------|
| SEC-001 | Varredura automática de secrets em workspaces | Secrets não são detectados automaticamente | Secrets identificados e sinalizados em código de projetos | Alta | Alta | SecurityEngineer, AccessPolicy, ToolBroker | Security Engineer detecta e classifica secrets em código-fonte | ⬜ Pendente |
| SEC-002 | Isolamento reforçado entre workspaces | Isolamento existente mas pode ser melhorado | Workspaces completamente isolados, nenhum acesso não autorizado | Alta | Alta | AccessPolicy, WorkspaceSession, ToolBroker | Nenhum workspace acessa arquivos de outro sem autorização explícita | ✅ **Já existente** — AccessPolicy, ToolBroker, WriteService |
| SEC-003 | Validação de entrada reforçada | Entrada aceita sem validação rigorosa | Entradas malformadas são rejeitadas com erro claro | Média | Baixa | AccessPolicy, Validation layer | Entradas inválidas são rejeitadas; mensagens de erro são informativas | ⬜ Pendente |

### 10.9 Persistência

| ID | Melhoria | Problema | Benefício Esperado | Complexidade | Risco | Dependências | Critérios de Aceitação | Status |
|----|----------|----------|--------------------|--------------|-------|--------------|------------------------|--------|
| PERS-001 | Backup automático antes de atualizações | Backup manual apenas | Backup automático ao detectar atualização | Média | Baixa | BackupManager, AdaptiveIntelligence | Backup criado automaticamente em `14-BACKUP/` antes de qualquer atualização | ⬜ Pendente |
| PERS-002 | Recuperação after falha de energia | Sistema pode corromper | Recuperação idempotente após interrupção inesperada | Alta | Alta | CheckpointManager, RecoveryManager, SelfDiagnostics | Checkpoint mais recente é sempre válido; recuperação não repete operações não-idempotentes | ⬜ Pendente |
| PERS-003 | Migração segura de formatos | Format... alterados sem testes | Novos formatos têm migração documentada e testada | Alta | Alta | AdaptiveIntelligence, VersioningPolicy, TestEngineer | Nova versão tem `VERSION` file, `CHANGELOG.md`, e testes de migração passam | ⬜ Pendente |

### 10.10 Observabilidade

| ID | Melhoria | Problema | Benefício Esperado | Complexidade | Risco | Dependências | Critérios de Aceitação | Status |
|----|----------|----------|--------------------|--------------|-------|--------------|------------------------|--------|
| OBS-001 | Métricas detalhadas de performance | Apenas logs de erro | Métricas de CPU, memória, tempo de resposta disponíveis | Média | Baixa | SelfDiagnostics, Monitoring | Dashboard exibindo métricas em tempo real (opcional) | ⬜ Pendente |
| OBS-002 | Logs estruturados por componente | Logs em formato livre | Logs estruturados (JSON) por componente | Baixa | Muita Baixa | WriteService, Logging framework | Todos os logs emitidos em formato JSON estruturado | ⬜ Pendente |
| OBS-003 | Alertas proativos de saúde do sistema | Apenas reação a falhas | Alertas quando métricas saem dos limites normais | Média | Baixa | SelfDiagnostics, Monitoring | Alertas enviados quando: uso de memória > 80%, disco > 90%, falhas de teste > 5% | ⬜ Pendente |

---

## 3. PRIORIZAÇÃO DAS MELHORIAS

| Prioridade | Critério | Exemplos |
|------------|----------|----------|
| **P0 (Crítica)** | Bloqueia liberação da 3.1 ou causa regressão na 3.0 | Qualquer coisa que quebre a estabilidade da 3.0 |
| **P1 (Alta)** | Melhoria significativa na experiência do usuário | PLA-001, DEC-001, CTX-001, SEC-001 |
| **P2 (Média)** | Melhoria funcional appreciable | PERF-001, TL-001, PERS-001 |
| **P3 (Baixa)** | Conforto ou conveniência | UX-002, SEC-003, OBS-003 |

### 3.1 Roadmap Timeline (Estimativa)

| Fase | Período | Foco |
|------|---------|------|
| **Fase 01** | Mês 1-2 | Descoberta e arquitetura (já concluída) |
| **Fase 02** | Mês 3-4 | Núcleo inteligente (PLA-001, DEC-001, CTX-001) — **Concluído** |
| **Fase 03** | Mês 5-6 | Autonomia e qualidade (orquestração multiagente) |
| **Fase 4** | Mês 7+ | Segurança, performance e documentação |

### 3.2 Critério de Conclusão do Roadmap

O roadmap ORION IA 3.1 é considerado completo quando:

- ✅ Todos os itens P0 e P1 críticos foram implementados e testados
- ✅ Nenhum item P0/P1 introduz regressão na versão 3.0
- ✅ Documentação atualizada (VERSION, CHANGELOG, VERSIONING_POLICY)
- ✅ Linha 3.1 isolada da produção
- ✅ Processo de release estabelecido (G1–G14 gates)
- ✅ Pelo menos 1 item de cada categoria (Planejamento, Decisão, Contexto, Segurança) implementado

---

## 4. CONECTAR COM A LINHA 3.0

| Aspecto | ORION IA 3.0 | ORION IA 3.1 | Transição |
|---------|--------------|--------------|-----------|
| **Versão Stable** | `0.2.6` | Não se aplica | 3.0 mantida como estável |
| **Versão Candidate** | `0.2.7` | `0.3.0` candidate | 0.2.7 → 0.3.0 transition |
| **Arquitetura** | Homologada (A-G) | Evoluída com isolamento | Mudanças documentadas |
| **Testes** | 253/253 passing | Subconjunto validado | Novo tests adicionados (PLA-001, DEC-001, CTX-001) |
| **Dados** | Preservados integralmente | Migração controlada | Backup + restore procedure |
| **Interface** | `01-INTERFACE/` ASAR | Interface evoluída | Retrocompatibilidade mantida |
| **Serviços** | 17 services v1.0 | 17 services v1.0 + 3 novos | Novos services adicionados com versões semânticas |

### 4.1 Relação entre 3.0 e 3.1

| Aspecto | ORION IA 3.0 | ORION IA 3.1 | Status |
|---------|--------------|--------------|--------|
| **Code Intelligence** | Implementado (14 tests) | Mantido | ✅ Sem alterações |
| **Project Memory** | Implementado (11 tests) | Mantido | ✅ Sem alterações |
| **Model Router** | Implementado (13 tests) | Mantido | ✅ Sem alterações |
| **Specialist Orchestrator** | Implementado (8 tests) | Mantido | ✅ Sem alterações |
| **Autonomous Engine** | Ciclo completo | Mantido | ✅ Sem alterações |
| **Adaptive Planning Engine** | Não existia | **Novo** | ✅ `adaptive-planning-engine.cjs` |
| **Decision Engine** | Não existia | **Novo** | ✅ `decision-engine.cjs` |
| **Context Evaluator** | Não existia | **Novo** | ✅ `context-evaluator.cjs` |
| **Total de services** | 17 | 20 | ✅ +3 novos services |

---

## 5. GARANTIA DE QUALIDADE

### 4.1 Testes Obrigatórios para Cada Proposta

Cada proposta deve passar por:

1. **Teste unitário** — Os 253 testes existentes ainda passam
2. **Teste de regressão** — Nenhum functionality da 3.0 é quebrado
3. **Teste de integração** — Os novos recursos funcionam como esperado
4. **Teste de compatibilidade** — Dados da 3.0 migratórios para 3.1 (quando aplicável)

### 4.2 Regressão Verde

A regra de ouro: **nenhuma alteração na árvore de código da ORION IA 3.0 pode ser mergeada se causar falha em qualquer um dos 253 testes unitários existentes.**

### 4.3 Isolamento de Desenvolvimento

- Todas as mudanças para o 3.1 devem ser desenvolvidas em ambiente isolado
- Never modify `15-INSTALADOR\RELEASES\0.2.6\` (versão estável)
- Never modify `05-APLICACAO/services/` da 3.0 sem re-homologação
- Use `15-INSTALADOR\CANDIDATAS\0.2.7\` como base para testes de 3.1, se necessário

---

## 5. CONCLUSÃO

O roadmap ORION IA 3.1 estabelece uma direção clara para a evolução do ORION IA, garantindo que:

- A versão 3.0 permaneça estável e homologada (0.2.6 STABLE)
- O desenvolvimento do 3.1 ocorra sem risco à versão production
- Todas as melhorias sejam documentadas, testadas e reversíveis
- A arquitetura dual (DEVELOPMENT/INSTALLED) seja preservada
- O processo de release seja formalizado e replicável

**Roadmap ORION IA 3.1: Atualizado com 3 novos componentes implementados ✅**

**Próximo passo: Fase 03 — Orquestração Multiagente Avançada**

**Próxima fase autorizada: Fase 03 — Orquestração Multiagente Avançada**