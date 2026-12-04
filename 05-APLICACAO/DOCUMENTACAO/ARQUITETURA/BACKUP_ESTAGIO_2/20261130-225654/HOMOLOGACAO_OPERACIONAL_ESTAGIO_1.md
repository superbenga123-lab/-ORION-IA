# HOMOLOGAÇÃO OPERACIONAL — ESTÁGIO 1 (COMPOSITION ROOT)

**Data:** 2026-11-30  
**Escopo:** validação real da aplicação após a extração do Composition Root.  
**Limite:** Estágio 2 **não iniciado**. Nenhuma arquitetura, permissão, credencial, integração ou configuração foi alterada para obter aprovação nos testes.  
**Modo executado:** desenvolvimento (`D:\ORION IA\01-INTERFACE`), Electron 45.4.1 / Chromium 156.0.8078.100, CDP no loopback `127.0.0.1:9222`.

---

## 1. Proteção

| Item | Resultado | Evidência |
|---|---|---|
| Backup original do `main.js` | Disponível e íntegro | `C:\Users\eric\AppData\Local\Temp\opencode\main.js.stage1-before.cjs`, SHA256 `21391AFE2AF8B2A71A9517237811DE750252F7AF67FE9AE165A9CD8CD8F29EE7` |
| Cópia permanente e recuperável | Criada sem sobrescrever arquivo existente | `05-APLICACAO\DOCUMENTACAO\ARQUITETURA\BACKUP_ESTAGIO_1\20261130-224948\` |
| Manifesto com hashes | Criado | `...\20261130-224948\MANIFESTO.txt` |
| `main.js` atual no backup | Idêntico ao arquivo em uso | SHA256 `55785CB80FDE0CAFBAF592B46CE9903D86AFA1D405DB54EC849573C2D32FE60F` |
| Demais arquivos alterados no Estágio 1 | Copiados com hashes | `composition.cjs`, três testes unitários, ADR-006 e diagnóstico — ver manifesto |

Não havia repositório Git na raiz nem em `01-INTERFACE`. Nenhum arquivo existente foi sobrescrito durante a criação do backup.

---

## 2. Testes operacionais executados

Os fluxos foram acionados por cliques e inserção de texto no renderizador real via CDP, não por chamada direta isolada ao Composition Root.

| Teste | Resultado | Evidência observada |
|---|---|---|
| Inicialização real do Electron | **Aprovado** | Processo PID 9340 iniciado; DevTools/CDP ativo; janela com título `ORION IA - Assistente de Inteligência Local` |
| Abertura da interface | **Aprovado** | `window.orion` presente; controles reais localizados: `proNewChat`, `proInput`, `proSend`, `proStop`, `proHistory`, `proProjectList`; captura `01-interface-inicial.png` |
| Estado real do runtime | **Aprovado** | `mcpConnected=true`, `mcpCount=14`, `mode=cloud`, `startState=cloud-stopped`, `features.chatStream=true`, `features.chatCancel=true`, `features.providerNim=true`, `features.nimStreaming=true` |
| Comunicação com NVIDIA NIM | **Aprovado** | `providerTest` com `nvidia/nemotron-3-ultra-550b-a55b`: `httpStatus=200`, mensagem “Modelo respondeu a uma requisição mínima de validação.” Nenhuma credencial foi alterada ou devolvida em claro |
| Criação de nova conversa | **Aprovado** | Clique em `proNewChat`; título `Nova conversa`; histórico passou de 2 para 3 conversas |
| Envio e recebimento de mensagem | **Aprovado** | Prompt `PING-OK-HOMOLOGACAO-ESTAGIO1`; resposta recebida e exibida na tela |
| Streaming de respostas | **Aprovado** | 3 eventos `orion:chat-delta`; texto `PING-OK-HOMOLOGACAO-ESTAGIO1` recebido progressivamente; atividade final: “Resposta concluída com streaming real no NVIDIA NIM.” |
| Cancelamento de execução | **Aprovado** | Botão `proStop` clicado durante streaming; 4 deltas antes do cancelamento; aviso “Geração interrompida pelo usuário.”; log do main com `code: 'ABORTED'` |
| Recuperação do histórico | **Aprovado** | Após `Page.reload`, `loadHistory()` devolveu 4 conversas; os dois chats de teste foram selecionados na interface e suas mensagens tornaram-se visíveis |
| Seleção/alternância de projetos | **Aprovado** | Alternância REAL de `proj-4bdd7ff8b02ccde8` → `proj-cafc54b5ee28ee89` → volta ao original confirmada por `uiProjectsList()` e pelo arquivo `projetos-interface.json` |
| Serviços compartilhados | **Aprovado** | `getStatus`, `getModels`, `getAgentCatalog`, `uiProjectsList` e `loadHistory` responderam na mesma sessão após recarregamento |
| Serviço local llama.cpp (binário) | **Aprovado como disponibilidade** | `llama-server.exe --version` → `version: 1.0.0-dev (build 12681, commit d141011c2)`; 3 arquivos `.gguf` presentes em `02-MODELOS` |
| MCP e descoberta de ferramentas | **Aprovado** | Status real reportou `mcpConnected=true` e 14 ferramentas descobertas; entrada do servidor presente em `03-MOTOR-IA\mcp-filesystem\...\index.js` |
| Encerramento controlado | **Aprovado** | `Browser.close` enviado por CDP; processo 9340 encerrado; porta 9222 fechada |

---

## 3. Falhas encontradas e tratamento

| Falha | Natureza | Tratamento |
|---|---|---|
| 1ª execução: recuperação do histórico procurava um chat com título `CANCEL-...` | **Erro do harness**, não da aplicação: o cancelamento tinha sido enviado dentro da conversa `PING-...`, que já havia virado o título do chat | Reexecutado em conversa nova; conversas recuperadas na interface |
| 2ª execução: clique no item do histórico falhou por `getBoundingClientRect` fora da viewport | **Erro do harness**, não da aplicação: o item existia, mas precisava de `scrollIntoView` | Harness ajustado; clique real com mouse por CDP após rolagem; aprovado |
| Dois registros `CloudProviderError: Geração interrompida` / `code: ABORTED` no log do Electron | **Esperado**: consequência direta do cancelamento solicitado pelo usuário | Nenhuma correção; é a trilha do abort, não uma falha não tratada |
| Avisos de depreciação de `safeStorage.decryptString`/`isEncryptionAvailable` | Preexistentes, não introduzidos pelo Estágio 1 | Registrados; sem alteração nesta etapa |
| `getModels()` retornou 0 itens | O provedor ativo é NVIDIA NIM e o servidor local está `cloud-stopped`; o catálogo local não é exposto nesse modo | Registrado como estado real, não como regressão |

Nenhuma expectativa de teste da aplicação foi enfraquecida. As duas divergências acima estavam no instrumento temporário de homologação e foram corrigidas nele, fora da árvore do projeto.

---

## 4. Não executados e integrações não disponíveis

| Item | Situação | Motivo |
|---|---|---|
| Inicialização do llama.cpp **dentro do aplicativo** | **Não executada** | O provedor ativo é NVIDIA NIM (`startState=cloud-stopped`). Iniciar o servidor local exigiria `providerUseLocal()`/`providerSelect()`, o que alteraria configuração — proibido nesta etapa |
| Multiagente | **Não ativado** | `ORION_MULTIAGENT_ENABLED` não estava definido; nenhum canal ou configuração foi alterado |
| Sessão manual prolongada, foco, teclado e redimensionamento | **Não executados** | Não houve inspeção visual humana automatizada; a validação foi por DOM, CDP e logs. Capturas foram geradas como evidência |
| Reinício completo do processo após gravação do histórico | **Não executado** | Foi feito recarregamento do renderizador (`Page.reload`) e leitura do arquivo `09-HISTORICO\conversas.json`; o app foi encerrado ao final |
| Modelos locais via `getModels()` | Indisponível no modo NIM | Ver item 3 |

---

## 5. Segurança e efeitos colaterais

- Nenhuma permissão, allowlist do `preload.js`, política, credencial, provedor ou integração foi alterada.
- O provedor ativo final continua `nvidia` / `nvidia/nemotron-3-ultra-550b-a55b`, com a mesma máscara `nvapi-••••9ceq`.
- O projeto ativo final continua `proj-4bdd7ff8b02ccde8` (VALENTE), igual ao estado inicial.
- Nenhum arquivo de projeto foi sobrescrito durante a proteção.
- Efeito colateral normal de uso real: o histórico local passou de 2 para 4 conversas, incluindo duas conversas de teste identificadas por `PING-OK-HOMOLOGACAO-ESTAGIO1` e `CANCEL2-HOMOLOGACAO-ESTAGIO1`. Nenhuma conversa foi removida, renomeada ou arquivada.
- Nenhum arquivo de configuração de modelo, servidor local ou MCP foi modificado.

---

## 6. Critério final

A inicialização real e os principais fluxos do aplicativo — abertura da interface, nova conversa, envio/recebimento, streaming, cancelamento, histórico, projetos, serviços compartilhados, NIM e MCP — foram validados na aplicação em execução.

**Homologação dos fluxos principais do Estágio 1: atendida.**  
**Pendência registrada, não aprovada silenciosamente:** inicialização do llama.cpp dentro do aplicativo não foi exercitada porque exigiria trocar o provedor ativo. A disponibilidade do binário e dos modelos foi confirmada fora do aplicativo.

**Estágio 2 não foi iniciado. Aguardando aprovação.**

---

## 7. Evidências

Diretório temporário de evidências (fora da árvore do projeto):

`C:\Users\eric\AppData\Local\Temp\opencode\orion-homologacao\`

- `relatorio-cdp.json` — 9 etapas, 8 aprovadas na primeira execução; detalhes de status, NIM, UI, streaming e cancelamento.
- `relatorio-cancel-recuperacao.json` — cancelamento em conversa nova; recuperação ainda com falha de clique do harness.
- `relatorio-recuperacao.json` — recuperação visual aprovada dos dois chats de teste após `Page.reload`.
- `cdp-homologacao.log`, `cdp-cancel-recuperacao.log`, `cdp-recuperacao.log` — saídas dos roteiros.
- `electron-stdout.log`, `electron-stderr.log` — logs do processo Electron real.
- `01-interface-inicial.png`, `02-interface-final.png`, `03-cancelamento-recuperado.png`, `04-historico-recuperado.png` — capturas da interface real.
- `electron.pid` — PID 9340 do processo iniciado e encerrado de forma controlada.

Backup permanente:

`D:\ORION IA\05-APLICACAO\DOCUMENTACAO\ARQUITETURA\BACKUP_ESTAGIO_1\20261130-224948\MANIFESTO.txt`
