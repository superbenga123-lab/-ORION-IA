# DIAGNÓSTICO ARQUITETURAL — ORION IA (Baseline histórica para 3.0)

**Data original:** 2026-11-27  
**Revisão de status:** 2026-11-30  
**Raiz Oficial:** `D:\ORION IA`  
**Entry Point:** `D:\ORION IA\01-INTERFACE\main.js` (package.json → "main": "main.js")  
**Executor:** Modelo/Agente Local  

> **Estado do documento:** baseline histórica, preservada para registro. Foi elaborada antes da auditoria de 2026-11-30 e contém afirmações hoje desatualizadas (renderer ativo, número de ferramentas, resultado de testes e canais de provedor).  
> **Fonte canônica atual:** `ADR-006-PROPRIEDADE-ESTADO-NUCLEO-CENTRAL.md`, aprovado no Estágio 0. Em caso de divergência, prevalece o ADR-006.  
> **Convenção:** trechos marcados como `[ATUALIZADO 2026-11-30]` refletem o código inspecionado; todo o restante permanece como registro da baseline original. Nenhuma funcionalidade descrita como "próximos passos" estava implementada em 2026-11-30.  
> **[ATUALIZADO 2026-11-30 — ESTÁGIO 1]** A composição dos serviços foi extraída de `main.js` para `05-APLICACAO/services/nucleo/composition.cjs`. O `main.js` permanece com Electron, janela, handlers IPC e ciclo de vida; contratos, permissões, NIM, MCP e persistência não foram alterados. A suíte manteve 677 testes, 676 aprovados, 0 falhos e 1 ignorado. Detalhes no ADR-006, §13.  
> **[ATUALIZADO 2026-12-01 — ESTÁGIO 2]** O `ContextBroker` foi implementado em `05-APLICACAO/services/context-broker.cjs` como agregador somente leitura, sem persistência ou cache consolidado. Foi integrado ao `ChatService` pelo Composition Root, com isolamento por IDs, limites, TTL e rastreabilidade. Suíte final: 696 testes, 695 aprovados, 0 falhas e 1 ignorado. Detalhes no ADR-006, §14, e na homologação operacional do Estágio 2.

---

## 1. ARQUITETURA ATUAL — RESUMO EXECUTIVO

O ORION IA é uma aplicação Electron + Node.js com arquitetura de serviços desacoplados, comunicação via IPC, e integração MCP (Model Context Protocol) para filesystem. O chat é a interface principal; o workspace é selecionado enviando caminhos absolutos no chat (sem painéis de escopo).

### Stack Principal
- **Electron** (sandbox, contextIsolation, preload)
- **Node.js 26.13.1** (portátil em `03-MOTOR-IA\NODE-PORTABLE`)
- **MCP Filesystem Server** (stdio, read-only, confinement via `--confine-roots`)
- **llama.cpp server** (porta 8081, modelos GGUF em `02-MODELOS`)
- **Serviços locais** em `05-APLICACAO\services\` (CommonJS `.cjs`)

---

## 2. SERVIÇOS NÚCLEO (05-APLICACAO\services\)

| Serviço | Responsabilidade | Dependências |
|---------|------------------|--------------|
| **AccessPolicy** | Validação de caminhos, boundaries, reparse points, symlinks | fs, path, crypto, child_process (PowerShell) |
| **WorkspaceSession** | Workspace em memória por conversa, detecção de path no chat | AccessPolicy, fs, crypto |
| **ToolBroker** | Gerencia MCP host, executa tools (read via MCP, write via WriteService) | AccessPolicy, WorkspaceSession, WriteService, McpHost |
| **ChatService** | Orquestra chat, ativa workspace, gerencia tool calls, modelos | WorkspaceSession, McpGateway, AgentRegistry, ModelCatalog |
| **McpGateway** | Filtra tools, roteia para broker (local) ou supervisor (cloud) | ToolBroker / Supervisor, AccessPolicy |
| **WriteService** | Escrita atômica, backup, audit, hash SHA-256, concorrência | AccessPolicy, WorkspaceSession/ScopeStore |
| **ModelCatalog** | Scan GGUF, seleção, fallback | fs, path |
| **AgentRegistry** | CRUD agentes, persistência JSON | JsonStore |
| **PreferencesService** | Preferências usuário, modelo, agente, esforço | JsonStore, ModelCatalog, AgentRegistry |
| **HistoryStore** | Histórico conversas | JsonStore |
| **CloudProviderService** | Provedores nuvem (NVIDIA, Groq, Gemini, OpenRouter, etc.) | safeStorage, JsonStore |
| **JsonStore** | Leitura/escrita JSON atômica, backup, validação | fs, path, crypto |
| **ScopeStore** | **LEGADO** - Escopos persistidos (não usado no fluxo novo) | fs, path, crypto |
| **ToolManager** | Registro ferramentas locais, verificação SHA256, execução | AccessPolicy, config/tools/registry.json |
| **LocalRuntimeController** | Transição local↔nuvem, ciclo de vida servidor | ServerSupervisor |
| **ServerSupervisor** | Processo llama.cpp, health check, token auth | child_process |
| **McpHost** | Spawn MCP server, stdout/stdin, tool list/call | child_process |

**[ATUALIZADO 2026-11-30]** Complementos e correções de propriedade (detalhes no ADR-006):

| Serviço / artefato | Responsabilidade real | Status |
|---|---|---|
| `AgentDiscovery` | Catálogo **informativo** lido de `08-AGENTES` (diretório vazio); **não executa agentes** | Implementado |
| `UiProjectStore` | Lista de projetos da sidebar e projeto ativo em `projetos-interface.json`; não é dono de raiz, escopo ou histórico | Implementado |
| `SessionManager` | Arquivar/restaurar/renomear/bifurcar/excluir sessões **sobre o array do `HistoryStore`** | Implementado |
| `ProjectMemory` | Memória técnica em `<dataRoot>/memories/<hash>.json`; não é histórico de conversa | Implementado |
| `CodeIntelligence` | Índice léxico em `<dataRoot>/code-indexes/<hash>.json`; usado como contexto pela `ChatService` | Implementado |
| `scopes.json` | Artefato legado, ausente no config ativo; sem uso no fluxo atual | Legado inerte |
| `folder-access.json` | Pastas autorizadas e permissões (`read`/`write`/`destructive`), de `FolderAccessManager` | Implementado (criado sob demanda) |
| `ContextBroker` | Consolidador futuro de contexto do chat | **PROPOSTO — não existe no código** |

---

## 3. FLUXO DE DADOS PRINCIPAL

### Chat → Workspace → Tools
```
[ATUALIZADO 2026-11-30] O renderer carregado por index.html é src/renderer/pro-shell.js;
renderer.js é código legado, não carregado, e referencia APIs removidas.

User sends message with path
    ↓
pro-shell.js: bridge.streamMessage(messages, agent, effort, conversationId, requestId)
    ↓
preload.js: ipcRenderer.invoke('orion:chat-stream', ...)
    ↓
main.js: AbortController por requestId → deltas via 'orion:chat-delta'
    ↓
main.js: chatService.run(messages, agentId, effortId, conversationId, { onDelta, signal })
    ↓
ChatService.run():
  1. workspaceSession.activateFromText(conversationId, lastUserContent)
  2. Detecta path absoluto → AccessPolicy.validateScopePath()
  3. WorkspaceSession.activate() → entry em Map<conversationId, Workspace>
  4. onWorkspaceChange → sendStatus() → ToolBroker.refreshScopes()
  5. ToolBroker._discoverRoots() → workspaceSession.list() como roots
  6. ToolBroker reinicia MCP host com --allowed-directories [workspace.path]
  7. Monta system prompt com workspaceInstruction
  8. Loop tool calls (max 5 rounds) via McpGateway → ToolBroker.execute()
```

### Tool Execution (Read)
```
Model calls filesystem_list_directory
    ↓
McpGateway.execute() → ToolBroker.execute()
    ↓
ToolBroker: accessPolicy.validateMcpToolCall() → validatedArgs
    ↓
workspaceSession.isInside(workspace, candidate) → boundary check
    ↓
McpHost.callTool() → MCP server → filesystem
    ↓
Result → Model
```

### Tool Execution (Write)
```
Model calls filesystem_create_file
    ↓
McpGateway.execute() → ToolBroker.execute() (broker mode)
    ↓
ToolBroker._executeNative() → WriteService.createFile()
    ↓
WriteService: inspectWriteTarget() + atomic write + backup + audit
    ↓
Result → Model
```

---

## 4. CATÁLOGO DE FERRAMENTAS (config/tools/registry.json)

**[ATUALIZADO 2026-11-30]** 13 ferramentas registradas com SHA256 (a baseline dizia 14):

| Tool | Label | Executable | Actions |
|------|-------|------------|---------|
| node | Node.js Portátil | `03-MOTOR-IA\NODE-PORTABLE\node-v26.13.1-win-x64\node.exe` | version |
| python | Python Portátil | `12-FERRAMENTAS\09-DESENVOLVIMENTO\03-PYTHON\Python-3.14.10\tools\python.exe` | version |
| clang | LLVM-MinGW Clang | `12-FERRAMENTAS\09-DESENVOLVIMENTO\06-LLVM-MINGW\...\bin\clang.exe` | version |
| clangxx | LLVM-MinGW Clang++ | `...\bin\clang++.exe` | version |
| cmake | CMake | `12-FERRAMENTAS\09-DESENVOLVIMENTO\07-CMAKE\cmake-4.5.1-windows-x86_64\bin\cmake.exe` | version |
| ninja | Ninja | `12-FERRAMENTAS\09-DESENVOLVIMENTO\08-NINJA\ninja-1.13.2\ninja.exe` | version |
| ffmpeg | FFmpeg | `12-FERRAMENTAS\04-VIDEO\FFmpeg-9.1\bin\ffmpeg.exe` | version |
| ffprobe | FFprobe | `12-FERRAMENTAS\04-VIDEO\FFmpeg-9.1\bin\ffprobe.exe` | version |
| pdftotext | Poppler PDF to Text | `12-FERRAMENTAS\01-DOCUMENTOS\PDF\Poppler-26.09.0\bin\pdftotext.exe` | version |
| sevenzip | 7-Zip | `12-FERRAMENTAS\05-ARQUIVOS\COMPACTACAO\7-Zip\7z.exe` | version |
| git | Git Portátil | `12-FERRAMENTAS\09-DESENVOLVIMENTO\01-GIT\PortableGit-2.56.1\cmd\git.exe` | version |
| rustc | Rust Compiler | `12-FERRAMENTAS\09-DESENVOLVIMENTO\04-RUST\CARGO_HOME\bin\rustup.exe` | version (via rustup run) |
| cargo | Rust Cargo | `...\rustup.exe` | version (via rustup run) |

**Verificação:** `ToolManager.healthCheck()` executa `version` de cada tool habilitada.

---

## 5. IPC EXPOSTO (preload.js → main.js)

| Canal | Direção | Descrição |
|-------|---------|-----------|
| `orion:get-status` | Main→Renderer | Status servidor, broker, modelos, ferramentas |
| `orion:send-message` | Renderer→Main | Envia mensagens, recebe reply + toolActions |
| `orion:load-history` / `save-history` | Bidirecional | Histórico conversas |
| `orion:get-settings` / `save-settings` | Bidirecional | Preferências |
| `orion:models:list` / `select` | Bidirecional | Catálogo modelos locais |
| `orion:cloud:*` | Bidirecional | Provedores nuvem |
| `orion:agents:list` / `save` / `delete` | Bidirecional | Gestão agentes |
| `orion:attachments:select` / `drop` | Renderer→Main | Anexos chat |
| `orion:open-project-folder` | Renderer→Main | Abre pasta no Explorer |
| `orion:tool-decision` | Renderer→Main | Aprovação tool approval |
| `orion:status` / `orion:models-changed` / `orion:tool-approval` / `orion:tool-activity` | Main→Renderer | Eventos assíncronos |

**[ATUALIZADO 2026-11-30]** Correções em relação à tabela acima:

- O renderer usa `orion:chat-stream` / `orion:chat-cancel` com `requestId` e recebe `orion:chat-delta`; `orion:send-message` permanece como canal legado.
- Canais expostos ao renderer são `orion:provider:*` (state, save-key, test, refresh, select, use-local, remove). Canais `orion:cloud:*` existem no `main.js`, mas **não são expostos** pelo preload.
- `orion:agents:save` e `orion:agents:delete` existem no `main.js`, mas **não são expostos**; o renderer só consulta `list` e `catalog`.
- `orion:open-project-folder` não é exposto; o preload usa `orion:ui-project:*`, `orion:folder-attachment:*`, `orion:trash:*`, `orion:session:*`, `orion:history:*` e eventos `onChatDelta`/`onToolApproval`/`onToolActivity`/`onStatus`/`onModelsChanged`.
- Canais `orion:reasoning:*`, `orion:multiagent:*`, `orion:tool-intelligence:*` e `orion:quality:*` são registrados no `main.js`, mas **latentes** (fora do preload); multiagente depende de `ORION_MULTIAGENT_ENABLED === '1'`, desligado por padrão.

---

## 6. TESTES — BASELINE

**Comando:** `npm test` (node --test test/unit/*.test.cjs)

**Resultado (baseline 2026-11-27):** 208 passed, 8 failed, 1 skipped.

**[ATUALIZADO 2026-11-30 — não executado]** A auditoria de 2026-11-30 foi somente leitura e **não rodou a suíte**. Contagem estática: **677 casos `test(` em 80 arquivos** (`01-INTERFACE/test/unit/*.test.cjs`). O resultado `208 passed / 8 failed` pertence à baseline antiga e **não descreve o estado atual**. A afirmação de que as 8 falhas eram IPCs antigos também não foi revalidada.

**Comando verificado no manifest:** `npm test` → `node --test test/unit/*.test.cjs`.

**Cobertura principal validada:**
- AccessPolicy (boundaries, symlinks, reparse points, traversal)
- WorkspaceSession (ativação, detecção, troca, proteção)
- ToolBroker (MCP, broker write, workspace isolation)
- ChatService (workspace activation, tool calls, cloud/local)
- WriteService (atomic, backup, audit, concorrência)
- ScopeStore (persistência, backup, migração)
- ToolManager (SHA256, execução, verificação)
- McpGateway (filtragem, roteamento)
- Cloud/Local runtime (transição, snapshot/restore)

---

## 7. PONTOS DE INTEGRAÇÃO PARA ORION 3.0

> **[ATUALIZADO 2026-11-30] PROPOSTA, NÃO IMPLEMENTAÇÃO.** As sugestões abaixo permanecem como intenção histórica. `ReasoningEngine`, `ToolIntelligence`, `QualityIntelligence`, `CodeIntelligence` e `ProjectMemory` já existem como serviços, mas **não estão injetados no fluxo do `ChatService.run()` da forma descrita aqui**. O `MultiAgentCoordinator` é injetado apenas no `ExecutionController` do `ReasoningOrchestrator`, depende de `ORION_MULTIAGENT_ENABLED === '1'` (desligado) e seus canais IPC não são expostos ao renderer. Qualquer injeção futura deve seguir o ADR-006 (INV-04, INV-08, INV-11, INV-12).

### Onde injetar Reasoning Engine
- **ChatService.run()** - Antes de montar prompt, classificar request, planejar
- **McpGateway.execute()** - Seleção inteligente de tool
- **ToolBroker.execute()** - Quality check pós-execução

### Onde injetar Tool Intelligence
- **ToolManager.listTools()** → Enriquecer com metadados semânticos
- **McpGateway.listTools()** → Filtrar por capacidade, não apenas nome
- **ChatService** → Passar tool metadata para model

### Onde injetar Quality Intelligence
- **ToolBroker.execute()** → Pós-execução: validar resultado vs expectativa
- **ChatService.run()** → Pós-tool-call: avaliar se tool resolveu
- **WriteService** → Já tem audit; estender para quality metrics

### Onde injetar Code Intelligence
- **WorkspaceSession** → Adicionar indexação de símbolos (LSP)
- **ChatService** → Passar contexto de código para model
- **ToolManager** → Ferramentas de análise (grep, AST, etc.)

### Onde injetar Project Memory
- **HistoryStore** → Estender para memória técnica por projeto
- **WorkspaceSession** → Associar memória ao workspace path
- **ChatService** → Recuperar memória relevante no prompt

---

## 8. ARQUIVOS DUPLICADOS / CONFLITOS

| Arquivo | Raiz (`D:\ORION IA`) | 01-INTERFACE | Status |
|---------|---------------------|--------------|--------|
| main.js | ✅ (modificado) | ✅ (em uso - entry point) | **01-INTERFACE é o real** |
| renderer.js | ✅ | ✅ | **01-INTERFACE é o real** |
| preload.js | ✅ | ✅ | **01-INTERFACE é o real** |
| index.html | ✅ | ✅ | **01-INTERFACE é o real** |
| package.json | ✅ (sem scripts) | ✅ (com scripts, deps) | **01-INTERFACE é o real** |

**Conclusão:** A aplicação roda a partir de `D:\ORION IA\01-INTERFACE`. Os arquivos na raiz `D:\ORION IA` são cópias/backups. **Todas as modificações devem ser feitas em `01-INTERFACE` e sincronizadas se necessário.**

---

## 9. RISCOS E LIMITAÇÕES ATUAIS

| Risco | Impacto | Mitigação |
|-------|---------|-----------|
| ScopeStore legado não removido | Confusão, código morto | Não instanciar no ToolBroker (já feito) |
| Testes IPC filesystem falham | CI ruidoso | Atualizar/remover testes obsoletos |
| ToolManager separado do ToolBroker | Duplicação de registry | Unificar catálogo único |
| Sem indexação de código | Code Intelligence limitado | Integrar LSP ou grep/AST tools |
| Memória só de conversa | Perda de contexto técnico | Project Memory por workspace |
| Seleção de tool = "auto" | Modelo pode escolher errado | Tool Intelligence + hints no prompt |
| Sem quality gate pós-tool | Falhas silenciosas | Quality Intelligence obrigatório |

**[ATUALIZADO 2026-11-30]** Riscos adicionais reconhecidos no ADR-006:

| Risco | Impacto | Mitigação registrada |
|---|---|---|
| Serviços instanciados sem exposição (`DynamicTaskPlanner`, `ExecutionSupervisor`, canais `reasoning`/`quality`/`multiagent`) | Complexidade sem capacidade de uso | Inventariados no Estágio 1 (ADR-006 §13.3); não removidos nem desativados |
| Capacidade de execução de binários via `ToolManager` | Execução não autorizada se canais latentes forem expostos | Manter fora do preload até auditoria e aprovação |
| Persistência JSON sem transação cruzada | Inconsistência entre histórico, projetos e autorizações | Não prometer atomicidade; plano futuro separado |
| Crescimento de logs em `13-LOGS` | Consumo de disco e exposição de detalhes | Definir retenção/redação em etapa de observabilidade |
| Migração para banco de dados sem necessidade demonstrada | Segunda fonte de verdade e risco de perda | Fora de escopo até governança resolvida |

---

## 10. PRÓXIMOS PASSOS — ETAPA B (NÚCLEO INTELIGENTE)

> **[ATUALIZADO 2026-12-01] PROPOSTA.** Estes módulos existem no código, mas a sequência de deliberação/exposição descrita aqui não foi autorizada nem implementada. A estratégia vigente é a do ADR-006, §10/§13/§14: Estágio 0 (concluído) → Estágio 1 (implementado) → Estágio 2 (`ContextBroker`, implementado e homologado) → Estágio 3 (deliberação opt-in, não autorizado) → Estágio 4 (exposição) → Estágio 5 (observabilidade).

### B.1 — Reasoning Engine (`05-APLICACAO\services\reasoning-engine.cjs`)
- TaskUnderstanding: classificar request (tipo, complexidade, domínio)
- ContextAnalyzer: extrair contexto do projeto (workspace, arquivos, histórico)
- PlanningEngine: decompor em etapas, dependências, critérios de conclusão
- ExecutionController: executar etapas, monitorar, timeout, cancelamento
- ResultEvaluator: verificar se etapa cumpriu objetivo
- RecoveryManager: replanear em falha, rollback, alternativas

### B.2 — Tool Intelligence (`05-APLICACAO\services\tool-intelligence.cjs`)
- ToolCatalog: metadados semânticos (capacidade, entrada, saída, riscos, dependências)
- ToolSelector: dado objetivo + contexto → melhor tool(s)
- ToolChainer: encadear tools para objetivos compostos
- ToolValidator: pós-execução → resultado atende expectativa?

### B.3 — Quality Intelligence (`05-APLICACAO\services\quality-intelligence.cjs`)
- CodeReviewer: análise estática, padrões, bugs potenciais
- TestRunner: executar testes, coletar cobertura, relatar
- BuildValidator: compilar, linkar, verificar artifacts
- RegressionDetector: comparar comportamento antes/depois
- QualityGate: PASS/FAIL/BLOCKED/NOT RUN/NA por critério

---

## 11. CHECKLIST DE PRESERVAÇÃO (Regra Absoluta)

- [x] Chat principal funcional
- [x] Conversas e histórico preservados
- [x] Workspace pelo chat funcional
- [x] Workspace independente por conversa
- [x] Troca de diretório funcional
- [x] Integração MCP funcional
- [x] ToolBroker funcional
- [x] WriteService funcional
- [x] WorkspaceSession funcional
- [x] AccessPolicy funcional
- [x] Catálogo de ferramentas funcional
- [x] Sistema de modelos/provedores funcional
- [x] Configurações preservadas
- [x] Identidade visual preservada
- [x] Infraestrutura `.orion-tools` preservada
- [x] Sistema de workspace sem `scopes.json`
- [x] Limites de acesso filesystem preservados

---

**Baseline registrada e preservada.** Em 2026-11-30 foi marcada como histórica; a fonte canônica de propriedade de estado é o `ADR-006-PROPRIEDADE-ESTADO-NUCLEO-CENTRAL.md`. Os Estágios 1 e 2 foram implementados e homologados (ADR-006 §13/§14); **aguardando aprovação específica para o Estágio 3**.