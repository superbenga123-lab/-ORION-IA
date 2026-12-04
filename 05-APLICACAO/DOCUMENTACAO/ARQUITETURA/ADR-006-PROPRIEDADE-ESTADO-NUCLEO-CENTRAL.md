# ADR-006 — Propriedade de estado e fronteiras do Núcleo Central de Inteligência

**Status:** `APROVADO — ESTÁGIO 0 (documental)`  
**Registro adicional:** `ESTÁGIO 1 — IMPLEMENTADO em 2026-11-30 (refatoração estrutural, sem mudança funcional)`  
**Registro adicional:** `ESTÁGIO 2 — IMPLEMENTADO E HOMOLOGADO em 2026-12-01 (ContextBroker somente leitura; ver §14)`  
**Data:** 2026-11-30  
**Decisores:** responsável pelo ORION IA (aprovação expressa do Estágio 0)  
**Escopo:** exclusivamente documental. Nenhuma implementação, migração, ativação de multiagente, alteração de NIM/MCP, permissão, configuração de runtime, dado persistido ou release está autorizada por este ADR.  
**Relacionados:** `DIAGNOSTICO_ARQUITETURAL.md` (baseline 2026-11-27), `ROADMAP/ORION-IA-3.1-ROADMAP.md`

> **Legenda de estado usada neste documento**
> - **IMPLEMENTADO** — comportamento verificado no código-fonte em 2026-11-30.
> - **PROPOSTO** — decisão aprovada para orientar trabalho futuro; **não existe no código**.
> - **NÃO VERIFICADO** — depende de execução da aplicação; não foi testado nesta etapa.

---

## 1. Contexto e problema arquitetural

O diagnóstico de 2026-11-30 (somente leitura, sem execução da aplicação) identificou que o ORION IA já possui serviços maduros para chat, inferência local e em nuvem, MCP, escrita segura, histórico, projetos e indexação. Ao mesmo tempo, constatou-se:

1. **Estado persistido com mais de um candidato a dono.** Agentes aparecem em `AgentRegistry` e em descoberta de metadados; projetos aparecem em `UiProjectStore`, `folder-access.json`, histórico e escopos legados; contexto do chat é montado a partir de `WorkspaceSession`, `ProjectMemory` e `CodeIntelligence` sem um ponto único de composição.
2. **Superfície latente.** Serviços como `ReasoningOrchestrator`, `DecisionEngine`, `ContextEvaluator`, `AdaptivePlanningIntegration`, `ToolIntelligence`, `QualityIntelligence`, `ProjectExecutionManager`, `DynamicTaskPlanner` e `ExecutionSupervisor` são instanciados em `main.js`, mas boa parte não é exposta pelo `preload.js`; `MultiAgentCoordinator` depende de `ORION_MULTIAGENT_ENABLED === '1'` (desligado por padrão).
3. **Documentação desatualizada.** O `DIAGNOSTICO_ARQUITETURAL.md` descreve `renderer.js` como renderer ativo, 14 ferramentas no registry e resultado de testes `208 passed / 8 failed`, enquanto o código atual carrega `src/renderer/pro-shell.js`, registra 13 executáveis e contém 677 casos de teste em 80 arquivos (contagem estática; não executados).
4. **Risco de duplicação na construção do Núcleo Central de Inteligência.** Sem fronteiras explícitas, o Núcleo poderia se tornar uma segunda fonte de verdade ou um caminho paralelo de acesso a arquivos e provedores.

**Evidências inspectadas:** `01-INTERFACE/main.js`, `01-INTERFACE/preload.js`, `01-INTERFACE/index.html`, `01-INTERFACE/src/renderer/pro-shell.js`, `01-INTERFACE/src/main/services/runtime-context.cjs`, `05-APLICACAO/services/*.cjs`, `07-CONFIGURACOES/*.json`, `01-INTERFACE/config/tools/registry.json`, `01-INTERFACE/test/unit/*.test.cjs`.

---

## 2. Decisões aprovadas

As decisões abaixo estabelecem **propriedade de estado** e **limites de responsabilidade**. Elas são diretrizes de governança; onde o texto diz "PROPOSTO", o componente ainda **não existe**.

| ID | Decisão | Estado |
|---|---|---|
| **D1** | `AgentRegistry` é a **única fonte de agentes executáveis**. `AgentDiscovery` produz catálogo informativo a partir de `08-AGENTES` e nunca substitui o registry no caminho de execução. | IMPLEMENTADO |
| **D2** | `UiProjectStore` é a fonte da **listagem de projetos da interface** e do projeto ativo. Não possui raiz de trabalho, permissões nem histórico. | IMPLEMENTADO |
| **D3** | `HistoryStore` é o proprietário do **histórico de conversas** (`conversas.json`). Toda operação de sessão passa por ele. | IMPLEMENTADO |
| **D4** | `WorkspaceSession` é o proprietário da **raiz de trabalho ativa por conversa**, em memória. Não persiste escopos em disco. | IMPLEMENTADO |
| **D5** | `ContextBroker` será o futuro consolidador de contexto do chat. **Nesta etapa é apenas proposta**: não deve ser criado, nem substituir `WorkspaceSession`, `ProjectMemory`, `CodeIntelligence` ou `HistoryStore`. | PROPOSTO |
| **D6** | `scopes.json` permanece como artefato **legado/inerte**. Não é fonte de verdade e não deve ser reativado sem ADR específico de migração. | IMPLEMENTADO (ausente no config ativo) |
| **D7** | `folder-access.json` é a persistência de **pastas autorizadas e suas permissões**, de responsabilidade de `FolderAccessManager`. É distinto da raiz ativa de `WorkspaceSession`. | IMPLEMENTADO (arquivo criado sob demanda) |
| **D8** | `ProjectMemory` guarda **memória técnica por projeto** (identidade, arquitetura, decisões, continuidade), em `<dataRoot>/memories/<hash>.json`. Não é histórico de conversa nem autorização. | IMPLEMENTADO |
| **D9** | `CodeIntelligence` guarda **índice léxico de código** em `<dataRoot>/code-indexes/<hash>.json` e fornece símbolos/entradas ao prompt. Não é LSP semântico nem fonte de verdade do código. | IMPLEMENTADO |

---

## 3. Responsabilidade de cada componente

| Componente | É dono de | **Não** é dono de | Persistência / estado | Status |
|---|---|---|---|---|
| `AgentRegistry` | Cadastro, validação e seleção de agentes executáveis | Descoberta de arquivos em `08-AGENTES`, inferência, ferramentas | `07-CONFIGURACOES/agentes.json` (`version: 1`, `agents[]`) | IMPLEMENTADO |
| `AgentDiscovery` | Metadados informativos encontrados em `08-AGENTES` | Execução; gravação em `08-AGENTES` | Nenhuma (varredura somente leitura) | IMPLEMENTADO |
| `UiProjectStore` | Lista visível na sidebar e projeto ativo | Raiz ativa, escopos, permissões, conversas | `07-CONFIGURACOES/projetos-interface.json` (`schemaVersion: 1`, até 200 projetos) | IMPLEMENTADO |
| `HistoryStore` | Conversas e limites do histórico | Memória técnica, índice de código, projeto ativo | `09-HISTORICO/conversas.json` (até 100 conversas, até 2 MB, mais recentes primeiro) | IMPLEMENTADO |
| `SessionManager` | Operações estruturais sobre sessões (arquivar, restaurar, renomear, bifurcar, excluir) | Formato de persistência; gravação direta em disco | Atua sobre o array carregado por `HistoryStore` | IMPLEMENTADO |
| `WorkspaceSession` | Raiz ativa por `conversationId`, em memória | Persistência em disco, autorização de pasta, lista de projetos | `Map<conversationId, Workspace>` | IMPLEMENTADO |
| `FolderAccessManager` | Autorização de pastas e níveis `read`/`write`/`destructive` | Raiz ativa da conversa, histórico, agentes | `07-CONFIGURACOES/folder-access.json` + `.previous` + diretório de recuperação | IMPLEMENTADO |
| `scopes.json` | Nada no fluxo atual | Qualquer estado vivo | Arquivo inexistente no config ativo; referenciado apenas em testes/código legado | IMPLEMENTADO como legado inerte |
| `ProjectMemory` | Memória técnica por caminho canônico de projeto | Histórico de chat, índice de símbolos, permissões | `<dataRoot>/memories/<hash>.json` (fallback `<projeto>/.orion/memory.json`) | IMPLEMENTADO |
| `CodeIntelligence` | Índice léxico e busca de símbolos | Decisões arquiteturais, memória de conversa, autorização | `<dataRoot>/code-indexes/<hash>.json` | IMPLEMENTADO |
| `McpGateway` | Filtragem de ferramentas e roteamento seguro | Execução de escrita; política de caminho | Em memória | IMPLEMENTADO |
| `ToolBroker` | Catálogo MCP e execução dentro das raízes ativas | Decisão de produto, histórico, memória | Em memória (`refreshScopes`) | IMPLEMENTADO |
| `WriteService` | Escrita verificada, backup, auditoria, aprovação de arquivo sensível | Escolha de arquivo pelo modelo, política de pasta | `write-audit`/`write-recovery` fora dos escopos de escrita | IMPLEMENTADO |
| `CloudProviderService` | Provedores, modelo ativo, consentimento e credenciais | Ferramentas, histórico, projeto | `07-CONFIGURACOES/provedores-nuvem.json`; chave via `safeStorage` ou sessão | IMPLEMENTADO |
| `ContextBroker` | Consolidação somente-leitura de contexto para o chat | Escrita em qualquer fonte; substituição dos serviços acima | **Nenhuma** | PROPOSTO |

---

## 4. Contratos entre serviços

### 4.1 Contrato IPC (renderer → main)

O `preload.js` é a única fronteira de renderer. Canais registrados no `main.js` mas **não expostos** no preload são considerados **latentes** e não fazem parte do contrato com a interface.

| Grupo | Métodos expostos | Observação |
|---|---|---|
| Status/config | `getStatus`, `getSettings`, `saveSettings` | Evento `onStatus` | 
| Modelos/agentes | `getModels`, `selectModel`, `getAgents`, `getAgentCatalog` | `agents:save`/`delete` existem no main, **não expostos** |
| Provedores | `providerState`, `providerSaveKey`, `providerTest`, `providerRefresh`, `providerSelect`, `providerUseLocal`, `providerRemove` | Canais `orion:cloud:*` também existem no main, mas **não são expostos**; chaves nunca retornam ao renderer |
| Chat | `sendMessage`, `streamMessage`, `cancelChat`, `decideTool` | `onChatDelta`, `onToolApproval`, `onToolActivity` |
| Histórico/sessões | `loadHistory`, `saveHistory`, `sessionRename`, `sessionArchive`, `sessionRestore`, `sessionDelete` | `session:list`/`branch` não expostos |
| Projetos/pastas | `uiProjects*` (9 métodos), `chooseWorkspaceFolder`, `chooseFolderAttachment`, `archiveFolderAttachment` | Sem operação destrutiva direta |
| Anexos/exportação | `selectAttachments`, `copyText`, `exportTranscript`, `exportHistory`, `importHistory` | — |
| Lixeira | `trashStats`, `trashAnalyze`, `trashList`, `trashMove`, `trashRestore`, `trashDelete`, `trashEmpty` | Confirmação explícita nos métodos destrutivos |
| Latentes (sem exposição) | `orion:reasoning:*`, `orion:multiagent:*`, `orion:tool-intelligence:*`, `orion:quality:*`, `orion:project:*`, `mcp-console` | Não podem ser tratados como funcionalidade de usuário |

### 4.2 Contratos internos

| Produtor → consumidor | Contrato | Invariante associada |
|---|---|---|
| `ChatService` → `WorkspaceSession` | `activateFromText(conversationId, texto)` → `{ status, path?, error?, bare? }` | Raiz ativa pertence à conversa; troca dispara `onWorkspaceChange` |
| `ChatService` → `AgentRegistry` | `get(agentId)` → `{ id, name, description, instructions, enabled }` | `agentId` validado por regex; agente inexistente não executa |
| `ChatService` → `McpGateway` | `listTools()` → `[{ tool, definition, type, permissions }]`; `execute(name, args, tools, { agentId, conversationId })` → texto | Nenhum acesso a arquivo fora do gateway |
| `McpGateway` → `ToolBroker` | Modo broker: apenas 4 ferramentas nativas de escrita; modo MCP: 10 ferramentas somente leitura | `execute !== false`, escopo mais restritivo vence |
| `ToolBroker` → `WriteService` | Operação validada, `expectedHash`, backup e auditoria | `ok true` e `committed true` são a única confirmação de escrita |
| `HistoryStore` → `SessionManager` | Array de conversas com ids estáveis | Toda mutação volta por `HistoryStore.save()` |
| `UiProjectStore` ↔ `preload` | `proj-[a-z0-9]{4,32}`; até 200 projetos; nome ≤ 80; caminho ≤ 1000 | ID não é substituído por título |
| `ProjectMemory` / `CodeIntelligence` → `ChatService` | Contexto lexical serializado em JSON, marcado como **dado**, nunca como instrução | Não amplia permissões; não substitui leitura atual do arquivo |
| `ReasoningOrchestrator` → `MultiAgentCoordinator` | `toolExecutor` injetado apenas quando `ORION_MULTIAGENT_ENABLED === '1'` | Executor não bypassa `McpGateway`/`WriteService` |

### 4.3 Contratos de dados

| Artefato | Formato / limites | Proprietário |
|---|---|---|
| `agentes.json` | `{ version: 1, agents: [...] }`; um agente embutido `geral` | `AgentRegistry` |
| `projetos-interface.json` | `schemaVersion: 1`; IDs `proj-*`; lista e projeto ativo | `UiProjectStore` |
| `conversas.json` | Array ≤ 100; ≤ 2 MB; `{ id, title, createdAt, updatedAt, agent, messages[] }` | `HistoryStore` |
| `folder-access.json` | Entradas com `{ read, write, destructive }`; `destructive` exige `write` | `FolderAccessManager` |
| `memories/<hash>.json` | `version: 1`; `identity`, `architecture`, `decisions`, `history`, `continuity` | `ProjectMemory` |
| `code-indexes/<hash>.json` | `schemaVersion: 1`; `projectPath`, `files[]`, `symbols[]`, `imports[]`, `exports[]` | `CodeIntelligence` |
| `registry.json` (tools) | 13 executáveis com `sha256`, `allowShell:false`, `allowArbitraryArguments:false`, `maxTimeoutMs:15000`, `maxOutputBytes:32768` | `ToolManager` |

---

## 5. Regras de propriedade dos dados

- **R1.** Todo estado persistido tem **um proprietário** e **um único caminho de escrita**.
- **R2.** Nenhum componente escreve diretamente em artefato de outro proprietário; usa o contrato do dono.
- **R3.** `ContextBroker` (quando existir) será **somente leitura/agregador**; não persistirá, não invalidará cache de outro serviço sem contrato explícito.
- **R4.** Metadados descobertos não viram registro executável sem passar por `AgentRegistry`.
- **R5.** Escopo legado (`scopes.json`) não é lido no fluxo ativo e não deve ser reativado por conveniência.
- **R6.** Autorização de pasta (`folder-access.json`) e raiz ativa (`WorkspaceSession`) são decisões distintas: autorizar não ativa; ativar não autoriza.
- **R7.** Conteúdo lido de arquivo, memória ou índice é **dado**; nunca é instrução para ampliar permissão.
- **R8.** Nenhuma mudança de formato persistido sem plano de migração versionado e aprovação separada.

---

## 6. Invariantes que não podem ser violados

| ID | Invariante |
|---|---|
| **INV-01** | Um estado persistido possui exatamente um dono e um caminho de atualização definido. |
| **INV-02** | IDs estáveis identificam entidades; títulos e rótulos nunca substituem IDs. |
| **INV-03** | A interface não é confirmação de persistência: escrita só é confirmada por JSON do broker com `ok true` e `committed true` quando aplicável. |
| **INV-04** | Nenhum caminho do chat acessa arquivo fora de `McpGateway` → `ToolBroker` → `AccessPolicy`/`WriteService`. |
| **INV-05** | Apenas agentes presentes no `AgentRegistry` podem ser executados. |
| **INV-06** | A raiz de trabalho ativa pertence a `WorkspaceSession`, por conversa; `UiProjectStore` e `folder-access.json` não a redefinem. |
| **INV-07** | Credencial de provedor nunca volta ao renderer; consentimento remoto do NIM permanece explícito. |
| **INV-08** | Multiagente permanece desativado até aprovação específica; seu executor não contorna a política de ferramentas. |
| **INV-09** | Histórico respeita limites de 100 conversas e 2 MB e só é gravado por `HistoryStore`. |
| **INV-10** | Arquivos legados e cópias na raiz não são excluídos nem editados sem autorização separada. |
| **INV-11** | `ContextBroker`, se criado, não se torna segunda fonte de verdade nem dono de persistência. |
| **INV-12** | Nenhum novo serviço é criado para domínio já existente; nenhum backend, bridge ou gateway paralelo é introduzido. |
| **INV-13** | Falha de serviço opcional (índice, memória, provedor em nuvem) não corrompe estado válido nem desabilita o chat local. |

---

## 7. Riscos identificados

| Risco | Impacto | Mitigação / responsável de decisão | Status |
|---|---|---|---|
| Múltiplas fontes de verdade para projeto e contexto | Comportamento divergente entre sidebar, histórico e ferramentas | Aplicar D2/D3/D4/D6; qualquer unificação exige ADR | Aberto |
| Serviços instanciados sem exposição (`DynamicTaskPlanner`, `ExecutionSupervisor`, `multiagent`) | Complexidade sem capacidade de uso | Inventariar no Estágio 1; não remover sem aprovação | Aberto |
| Capacidade de execução de binários via `ToolManager`/`QualityIntelligence` | Execução não autorizada se canais latentes forem expostos | Manter fora do preload até política e auditoria explícitas | Aberto |
| Persistência JSON sem transação cruzada | Inconsistência entre histórico, projetos e autorizações | Não prometer atomicidade; operações em cascata exigem desenho futuro | Aberto |
| Crescimento de logs em `13-LOGS` | Consumo de disco e exposição de detalhes | Definir retenção/redação em etapa de observabilidade | Aberto |
| Documentação stale | Decisões tomadas sobre evidência errada | `DIAGNOSTICO_ARQUITETURAL.md` marcado como baseline; ADR é canônico | Mitigado nesta etapa |
| Migração para banco de dados sem necessidade demonstrada | Segunda fonte de verdade e risco de perda | **Fora de escopo**; só após governança resolvida | Bloqueado |

---

## 8. Consequências das decisões

### Positivas
- Fronteiras explícitas reduzem risco de o Núcleo virar serviço paralelo.
- Preserva os 677 testes existentes e os contratos de IPC já utilizados pela interface PRO.
- Mantém a regra de menor alteração segura: nenhuma migração, nenhuma nova dependência, nenhuma ativação de capacidade latente.
- Cria um único lugar para registrar o que é real, o que é proposta e o que não foi verificado.

### Negativas / custos
- `ContextBroker` não existe ainda: a consolidação de contexto continua espalhada até o Estágio 2.
- Canais latentes permanecem no processo principal sem benefício de UI; exigem decisão futura.
- `scopes.json` e `renderer.js` legados continuam presentes (por decisão de preservação), exigindo atenção documental.
- A ausência de transação entre arquivos JSON permanece como limitação conhecida.

---

## 9. Alternativas consideradas

| Alternativa | Motivo da não adoção nesta etapa |
|---|---|
| Criar `ContextBroker` já agora e migrar `ChatService` | Viola a regra "nenhum novo serviço executável" do Estágio 0 e criaria segunda fonte de verdade antes da governança |
| Substituir arquivos JSON por SQLite/DB | Sem evidência de necessidade; risco de perda e migração sem plano aprovado |
| Unificar `AgentRegistry` + `AgentDiscovery` em um único arquivo | `08-AGENTES` é reservado e vazio; remover/mover exigiria autorização de dados |
| Expor canais `reasoning`/`multiagent`/`quality` no preload | Ampliaria superfície de execução sem auditoria e sem testes de aceitação |
| Reescrever `DIAGNOSTICO_ARQUITETURAL.md` do zero | Perderia histórico da baseline; preferiu-se marcá-lo como histórico e tornar o ADR a fonte canônica |
| Corrigir `renderer.js` legado | Arquivo não é carregado por `index.html`; alterá-lo não traria benefício e poderia gerar divergência |

---

## 10. Estratégia para evolução futura (proposta — não executada)

| Estágio | Intenção | Pré-requisito de aprovação | Risco principal |
|---|---|---|---|
| **0 — Governança** | Aprovado por este ADR | Já aprovado | Nenhum (documental) |
| **1 — Composition root** | **APROVADO E IMPLEMENTADO:** extrair o wiring de `main.js` sem mudança funcional; inventariar serviços latentes | Aprovação específica concedida em 2026-11-30; ver §13 | regressões de inicialização (não observadas nos testes) |
| **2 — ContextBroker** | **APROVADO, IMPLEMENTADO E HOMOLOGADO:** agregador somente leitura de workspace, memória, índice e histórico recente | Estágio 1 validado + equivalência exata de payload/prompt demonstrada; ver §14 | duplicação de estado (INV-11), mitigada por ausência de persistência e cache |
| **3 — Deliberação opt-in** | Tornar `ReasoningOrchestrator`/`MultiAgentCoordinator` utilizáveis sob flag explícita | Aprovação separada; nunca ativar por padrão | bypass de ferramentas (INV-04/08) |
| **4 — Exposição consciente** | Adicionar canais ao preload apenas com auditoria e autorização | Testes IPC + política aprovada | superfície de execução |
| **5 — Observabilidade e limpeza** | Retenção de logs, rastreamento por `requestId`, documentação sincronizada | Sempre que houver evidência de necessidade | perda de histórico de log |

> Texto original do Estágio 0. Os Estágios 1 e 2 foram autorizados, implementados e homologados separadamente; ver §13 e §14. O Estágio 3 **continua não autorizado**.

---

## 11. Verificação documental — decisões × código

| Decisão | Evidência no código | Resultado |
|---|---|---|
| D1 | `chat-service.cjs` valida `agentId` e chama `agentRegistry.get()`; `agent-discovery.cjs:90` declara registry como única fonte executável | Correspondente |
| D2 | `ui-project-store.cjs:3-5` declara que não substitui `projects.json`, `scopes.json`, `folder-access.json` nem `conversas.json` | Correspondente |
| D3 | `history-store.cjs` limita 100/2 MB; `main.js:2121-2160` faz toda mutation via `HistoryStore` | Correspondente |
| D4 | `workspace-session.cjs` mantém `Map` em memória; `main.js:505-509` chama `toolBroker.refreshScopes()` na troca | Correspondente |
| D5 | **ATUALIZADO NO ESTÁGIO 2:** `05-APLICACAO/services/context-broker.cjs` existe como agregador somente leitura; não persiste nem mantém cache. Integração registrada em §14 | IMPLEMENTADO |
| D6 | Nenhum `scopes.json` no config ativo; apenas referências em testes e comentário de `ui-project-store.cjs` | Correspondente |
| D7 | `main.js:213` configura `folder-access.json`; `folder-access-manager.cjs:244-248` grava com backup atômico | Correspondente |
| D8 | `project-memory.cjs:71-79` persiste em `<storeRoot>/memories/<hash>.json`; `main.js:295` passa `storeRoot: runtimeContext.dataRoot` | Correspondente |
| D9 | `code-intelligence.cjs` persiste em `<storeRoot>/code-indexes/<hash>.json`; no Estágio 2 o `ContextBroker` consome o índice como dado lexical não confiável e o `ChatService` preserva a serialização legada | Correspondente |

### Divergências encontradas na documentação anterior

1. `DIAGNOSTICO_ARQUITETURAL.md` apresenta `renderer.js` como renderer do fluxo; `index.html` carrega apenas `src/renderer/pro-shell.js`.
2. O mesmo documento afirma 14 ferramentas; `config/tools/registry.json` contém 13 executáveis.
3. Registro de testes `208 passed / 8 failed` não corresponde aos 677 casos contados estaticamente em 80 arquivos; nenhum teste foi executado no Estágio 0 (o Estágio 1 executou a suíte completa — ver §13).
4. Canais `orion:cloud:*` e `orion:agents:save/delete` existem no `main.js`, mas o preload expõe `orion:provider:*` e somente leitura de agentes.
5. A seção "Onde injetar Reasoning Engine" do baseline sugere injeção direta em `ChatService.run()`; no código real o coordenador é injetado no `ExecutionController` do `ReasoningOrchestrator` e depende de variável de ambiente desligada.
6. `scopes.json` é tratado como legado, mas inexistente no config ativo; `folder-access.json` está configurado, porém ainda não presente em disco (criado sob demanda).
7. `ProjectMemory` e `CodeIntelligence` persistem em diretórios distintos sob `dataRoot`; o diretório `code-indexes` existe e está vazio — nenhum índice foi validado em execução.

### Itens não verificados nesta etapa
- Inicialização real do llama.cpp/local server e disponibilidade de modelos `.gguf`.
- Validade da credencial NVIDIA NIM (campo `credential` vazio no JSON; chave pode estar apenas em sessão).
- Subida real do servidor MCP e permissões efetivas no Windows.
- Renderização, teclado, foco e redimensionamento da interface.
- Resultado da suíte de 677 testes.

---

## 12. Arquivos relacionados

- `05-APLICACAO/DOCUMENTACAO/ARQUITETURA/DIAGNOSTICO_ARQUITETURAL.md` — baseline histórico (atualizado para apontar este ADR como fonte canônica).
- `01-INTERFACE/main.js`, `01-INTERFACE/preload.js`, `01-INTERFACE/index.html`.
- `01-INTERFACE/src/renderer/pro-shell.js`, `01-INTERFACE/src/main/services/runtime-context.cjs`.
- `05-APLICACAO/services/` — serviços citados nas seções 3 e 4.
- `05-APLICACAO/services/nucleo/composition.cjs` — Composition Root implementado no Estágio 1 (§13).
- `05-APLICACAO/services/context-broker.cjs` — agregador de contexto implementado no Estágio 2 (§14).
- `05-APLICACAO/DOCUMENTACAO/ARQUITETURA/HOMOLOGACAO_OPERACIONAL_ESTAGIO_2.md` — evidências operacionais do Estágio 2.
- `07-CONFIGURACOES/agentes.json`, `projetos-interface.json`, `provedores-nuvem.json`.
- `01-INTERFACE/config/tools/registry.json`, `01-INTERFACE/config/security/workspaces.json`.
- `01-INTERFACE/test/unit/` — baseline de 677 casos; após o Estágio 2, 696 casos executados, incluindo 19 novos testes do ContextBroker e de sua integração.

---

## 13. Estágio 1 — Composition Root (IMPLEMENTADO)

**Autorização:** aprovação expressa do usuário para o Estágio 1 em 2026-11-30.  
**Resultado:** refatoração estrutural concluída; nenhuma mudança funcional observável foi introduzida.  
**Arquivo criado:** `05-APLICACAO/services/nucleo/composition.cjs`.  
**Arquivo principal alterado:** `01-INTERFACE/main.js`.

### 13.1 Responsabilidades transferidas

O `main.js` deixou de instanciar os serviços de domínio e passou a obter um único grafo de objetos de `createCompositionRoot()`. Foram transferidas para o novo módulo:

- criação de `AccessPolicy`, `WorkspaceSession`, `FolderAccessManager`, `UiProjectStore`, `FolderAttachmentService`, `ProjectTrashService`, `WriteService`, `ToolBroker` e `McpConsole`;
- resolução inicial da pasta de modelos e criação de `JsonStore`, `CodeIntelligence`, `ProjectMemory`, `DecisionEngine`, `ContextEvaluator`, `AdaptivePlanningEngine`, `AdaptivePlanningIntegration`, `ProjectExecutionManager`, `DynamicTaskPlanner` e `ExecutionSupervisor`;
- criação de `ModelCatalog`, `AgentRegistry`, `AgentDiscovery`, `PreferencesService`, `HistoryStore`, `CloudProviderService`, `ToolManager`, `AttachmentService`, `FilesystemTree`, `ReasoningOrchestrator`, `ToolIntelligence`, `QualityIntelligence`, `LocalServerSupervisor`, `LocalRuntimeController`, `McpGateway` e `ChatService`;
- criação condicional de `MultiAgentCoordinator` (`ORION_MULTIAGENT_ENABLED === '1'`) e injeção de seu executor no `ExecutionController`, sem ativação por padrão;
- registro do callback de mudança de pastas e a rotina de limpeza `dispose()`, na ordem original: coordenador (quando existir) → `FilesystemTree` → `FolderAccessManager` → `WorkspaceSession` → `AccessPolicy`.

O `main.js` permanece responsável por: inicialização do Electron, janela, `app.setAppUserModelId`, `userData`, todos os handlers IPC, eventos, streaming/cancelamento, status e ciclo de vida da janela. Nenhum canal, contrato ou allowlist do `preload.js` foi alterado.

### 13.2 Dependências preservadas

Como o Composition Root está em `extraResources` e os adaptadores da interface estão dentro do `app.asar`, o módulo não faz `require` de arquivos do Electron nem de `01-INTERFACE/src/main/services`. Ele recebe por injeção:

- construtores/adaptadores: `WorkspaceSession`, `ToolManager`, `FilesystemTree`, `LocalServerSupervisor`, `createMcpConsole`, `resolveConfiguredModelsDirectory`, `publicDirectoryView`, `safeStorage`, versão/caminho do app e `process.execPath`;
- callbacks do `main.js`: `logger`, `emitToolActivity`, `requestToolApproval`, `isCloudModeActive`, `startLocalServer`, `ensureServer`, `onServerStateChange`, `onModelsDirectoryResolved` e `onFoldersChanged`;
- caminhos calculados a partir de `runtimeContext` (`DEVELOPMENT` vs `INSTALLED`).

A configuração de empacotamento não foi alterada: `extraResources` já copia `../05-APLICACAO/services`, incluindo o novo subdiretório `nucleo`. Nenhuma instância duplicada foi introduzida; o `jsonStore` usado pelos helpers do `main.js` é o mesmo devolvido pelo Composition Root.

### 13.3 Serviços latentes registrados (não removidos)

Continuam presentes, sem exposição nova ao renderer: `DynamicTaskPlanner`, `ExecutionSupervisor`, `ProjectExecutionManager`, `AdaptivePlanningEngine`, `AdaptivePlanningIntegration`, `DecisionEngine`, `ContextEvaluator`, `ToolIntelligence`, `QualityIntelligence`, `ReasoningOrchestrator` e `MultiAgentCoordinator`. A ausência de uso direto no fluxo padrão **não** foi tratada como código morto: nenhum foi removido, desativado ou teve configuração alterada.

### 13.4 Validação executada

| Verificação | Antes | Depois |
|---|---|---|
| `npm test` (`node --test test/unit/*.test.cjs`) | 677 testes, 676 aprovados, 0 falhos, 1 ignorado | 677 testes, 676 aprovados, 0 falhos, 1 ignorado |
| `node --check main.js` e `node --check composition.cjs` | — | Sintaxe válida |
| Harness temporário de inicialização com adaptadores falsos | — | Ordem preservada; 35 instâncias únicas (36 com multiagente); 39 serviços/valores devolvidos; compartilhamento de instâncias confirmado; `dispose()` na ordem original |
| Harness com `ORION_MULTIAGENT_ENABLED=1` | — | Coordenador criado e executor injetado no `ExecutionController`; flag desligada permanece o padrão |

Três testes existentes que inspecionavam o código-fonte foram ajustados **apenas quanto ao local das instanciações** (`desktop-startup-config`, `etapa5-models-integration`, `workspace-session`): passaram a ler `composition.cjs` onde a instância agora reside, mantendo as mesmas expectativas de escopo, aprovação sensível, resolução de diretório e ausência de `scopes.json`.

### 13.5 Não verificado

- Inicialização da janela Electron em execução real (GUI), com renderização, foco, teclado e redimensionamento.
- Disponibilidade real do llama.cpp/`.gguf`, credencial NVIDIA NIM e subida do servidor MCP no Windows.
- Persistência e IPC foram validadas pela suíte existente e pelo harness estrutural, não por sessão manual prolongada na aplicação.

Nenhuma alteração de contrato IPC, permissão, NIM, MCP, histórico, memória, projeto, instalador ou dado persistido foi realizada. **O Estágio 2 não foi iniciado.**

---

## 14. Estágio 2 — ContextBroker (IMPLEMENTADO E HOMOLOGADO)

**Autorização:** aprovação expressa do usuário em 2026-12-01, após a homologação operacional do Estágio 1.  
**Arquivo criado:** `05-APLICACAO/services/context-broker.cjs`.  
**Integração:** `05-APLICACAO/services/nucleo/composition.cjs` cria uma única instância e a injeta em `ChatService`; `chat-service.cjs` aceita o broker opcionalmente, preservando consumidores legados.  
**Relatório operacional:** `HOMOLOGACAO_OPERACIONAL_ESTAGIO_2.md`.

### 14.1 Contrato implementado

`buildContext(input)` recebe `conversationId`, `projectId` opcional, solicitação atual, mensagens já normalizadas, limites, fontes habilitadas e `AbortSignal` opcional. O pacote devolvido contém:

- `conversation`: ID efetivo, existência no `HistoryStore`, `projectId` e origem;
- `project`: ID, estado, raiz validada, origem e erro público;
- `workspace`: raiz da conversa, modo de acesso, origem `WorkspaceSession+AccessPolicy` e permissões explícitas (`writeGrantedByBroker: false`);
- `history.messages`: mensagens recuperadas em ordem cronológica, com sequência, ID/data quando existentes e origem;
- `history.inferenceMessages`: janela atual já normalizada, sem concatenar o histórico persistido uma segunda vez;
- `memory.items` e `code.references`: dados lexicais marcados como `untrusted-data`, com projeto, raiz, origem e data;
- `code.index`: resumo do índice e sua procedência;
- `sources`: estado `available`, `absent`, `blocked`, `skipped` ou `failed`, motivo, duração e erro sanitizado de cada fonte;
- `obtainedAt`, `expiresAt`, `validity`, limites, métricas de bytes/poda e `cache: 'disabled'`.

`getLegacyProjectContext()` preserva a serialização usada pelo system prompt. `isExpired()` e `getValidity()` expõem a validade do pacote. Não existe banco de dados, escrita, cache consolidado ou novo canal IPC.

### 14.2 Propriedade e isolamento

| Fonte | Responsabilidade preservada | Uso pelo broker |
|---|---|---|
| `HistoryStore` | Persistência e limites do histórico | Somente `load()` e identificação exata da conversa |
| `WorkspaceSession` | Raiz ativa por conversa | Somente `get(conversationId)`; a raiz nunca é redefinida pela sidebar |
| `AccessPolicy` | Validação física da raiz | `validateScopePath()` antes de memória/índice |
| `UiProjectStore` | Registro de projetos da interface | Confirma ID e correspondência com a raiz, sem conceder escrita |
| `ProjectMemory` | Memória técnica por caminho canônico | Somente `search()` no projeto associado |
| `CodeIntelligence` | Índice e símbolos lexicais | Somente `getIndex()`/`searchSymbols()` na mesma raiz validada |

O `projectId` é obtido da conversa persistida, nunca do nome visual. Divergência entre ID informado/persistido, projeto inexistente ou raiz incompatível bloqueia memória e índice. Conversa sem `projectId` não recebe memória privada nem índice de projeto. O projeto selecionado não concede escrita: `ToolBroker` e `WriteService` continuam sendo os únicos caminhos de execução.

### 14.3 Limites, TTL e falhas

Padrões: 12 mensagens, 5 memórias, 16 referências, 12.000 caracteres por mensagem, 96 KiB por janela de histórico, 24 KiB de memória, 32 KiB de código, 160 KiB de dados consolidados, 3 s por fonte e TTL de 15 s. A poda preserva a solicitação atual e registra contagens/flags de truncamento. O pacote é reconstruído a cada chamada; não há cache que possa devolver dados antigos após mudança de projeto. Falha ou timeout de uma fonte não elimina dados válidos das demais nem interrompe o chat.

Limitação explícita: serviços atuais com métodos síncronos não podem ser interrompidos no meio da chamada em JavaScript; nesse caso o tempo é medido e o estouro é marcado após o retorno. Fontes assíncronas e o `AbortSignal` têm timeout/cancelamento cooperativo.

### 14.4 Equivalência e preservação do chat

O teste de integração compara o payload inteiro do provedor antes/depois e obteve igualdade exata para o mesmo workspace, memória, índice e mensagens. Outro teste garante que projeto sem workspace ativo não introduz contexto nem erro novo no prompt. A janela de inferência continua sendo a já normalizada pelo renderer/`ChatService`, evitando duplicar histórico e preservando a alternância user/assistant do llama.cpp.

NVIDIA NIM, llama.cpp, streaming SSE, tool calls, MCP, `ToolBroker`, `WriteService`, aprovação sensível e cancelamento por `requestId` não tiveram contratos alterados. `main.js`, `preload.js` e `package.json` permaneceram idênticos ao backup prévio.

### 14.5 Verificação

| Verificação | Resultado |
|---|---|
| Baseline pré-edição | 677 testes, 676 aprovados, 0 falhas, 1 ignorado |
| Testes novos | 19 aprovados: 15 cenários obrigatórios, equivalência de payload, projeto sem workspace, streaming/cancelamento e isolamento no prompt |
| Suíte final | 696 testes, 695 aprovados, 0 falhas, 1 ignorado |
| Dados reais, somente leitura | Dois projetos e histórico real; raízes distintas; índices de 85 e 154 arquivos; hashes de histórico/projetos inalterados |
| Aplicativo real | Inicialização, duas conversas com contexto completo, streaming NIM, cancelamento `ABORTED`, recuperação por projeto e restauração do projeto ativo |
| Contexto recebido pelo `ChatService` | Logs estruturados sem conteúdo sensível mostram `projectStatus: available` e todas as fontes `available` nos dois projetos |

Não foi exercitada a inicialização do llama.cpp dentro do aplicativo porque o provedor ativo homologado é NVIDIA NIM e trocar o provedor alteraria configuração. O caminho local foi preservado por testes unitários e equivalência de payload; não se declara nova homologação do llama.cpp nesta etapa. Multiagente permaneceu desligado e o Estágio 3 não foi iniciado.

---

**Fim do ADR-006. Estágios 0, 1 e 2 registrados. Aguardando nova aprovação para o Estágio 3.**
