# HOMOLOGAÇÃO OPERACIONAL — ESTÁGIO 2 (CONTEXTBROKER)

**Data:** 2026-12-01  
**Escopo:** implementação e validação do `ContextBroker` conforme ADR-006.  
**Limites preservados:** multiagente desligado; Estágio 3 não iniciado; nenhum canal IPC, `preload.js`, permissão, credencial, configuração NIM/MCP, formato persistido, instalador, inicializador ou identidade visual foi alterado.

---

## 1. Proteção e baseline

| Item | Resultado |
|---|---|
| Backup prévio | `05-APLICACAO\DOCUMENTACAO\ARQUITETURA\BACKUP_ESTAGIO_2\20261130-225654\` |
| Conteúdo | 98 arquivos copiados, incluindo `main.js`, `composition.cjs`, `ChatService`, fontes, testes e documentação; `MANIFESTO.txt` com SHA256 |
| Baseline antes da edição | **677 testes, 676 aprovados, 0 falhas, 1 ignorado** |
| `main.js`, `preload.js`, `package.json` | Idênticos ao backup ao final |
| `HistoryStore`, `WorkspaceSession`, `ProjectMemory`, `CodeIntelligence`, `AccessPolicy` | Idênticos ao backup ao final |

Não existe repositório Git na raiz. O backup permanente foi criado antes da primeira edição, sem sobrescrever arquivos.

---

## 2. Arquitetura implementada

`05-APLICACAO/services/context-broker.cjs` é um agregador somente leitura. O Composition Root cria uma única instância e a injeta em `ChatService`.

- Não grava histórico, memória ou qualquer estado próprio.
- Não cria banco de dados nem duplica os serviços existentes.
- Não possui cache consolidado: cada pacote é reconstruído das fontes proprietárias.
- Recebe `conversationId`, `projectId` opcional, solicitação, mensagens normalizadas, limites, fontes habilitadas e `AbortSignal` opcional.
- Devolve conversa, projeto, workspace, histórico, memória, código, origens, datas, estados, limites, métricas e validade.
- Todo dado de memória/código é marcado como `untrusted-data`; não se torna instrução de sistema nem amplia permissões.
- `getLegacyProjectContext()` preserva a serialização legada do prompt.
- O histórico recuperado não é concatenado de novo à janela de inferência já normalizada.

### Isolamento

O `projectId` vem da conversa persistida, nunca do nome visual. O workspace é lido exclusivamente de `WorkspaceSession.get(conversationId)` e validado por `AccessPolicy`. `UiProjectStore` apenas confirma o ID e a correspondência da raiz. Divergência de projeto/raiz, projeto inexistente ou conversa geral sem projeto bloqueia memória e índice privados. `writeGrantedByBroker` é sempre `false`; escrita continua pertencendo a `ToolBroker`/`WriteService`.

### Limites e TTL

Padrões: 12 mensagens, 5 memórias, 16 referências, 12.000 caracteres/mensagem, 96 KiB por janela de histórico, 24 KiB de memória, 32 KiB de código, 160 KiB consolidados, 3 s/fonte e TTL de 15 s. A poda é registrada e preserva a solicitação atual. Falhas e timeouts são individuais e não eliminam fontes válidas.

---

## 3. Arquivos criados e modificados

| Arquivo | Ação |
|---|---|
| `05-APLICACAO/services/context-broker.cjs` | **Criado** — contrato, agregação, isolamento, limites, TTL, timeout e serialização legada |
| `05-APLICACAO/services/nucleo/composition.cjs` | **Modificado** — criação e compartilhamento da instância única; injeção no `ChatService` |
| `05-APLICACAO/services/chat-service.cjs` | **Modificado** — broker opcional, contexto estruturado, sinal/cancelamento e compatibilidade legada |
| `01-INTERFACE/test/unit/context-broker.test.cjs` | **Criado** — 15 cenários obrigatórios |
| `01-INTERFACE/test/unit/context-broker-chat-integration.test.cjs` | **Criado** — 4 testes de equivalência/integração |
| `ADR-006-PROPRIEDADE-ESTADO-NUCLEO-CENTRAL.md` | Atualizado — Estágio 2, §14 |
| `DIAGNOSTICO_ARQUITETURAL.md` | Atualizado — status real do Estágio 2 |
| `HOMOLOGACAO_OPERACIONAL_ESTAGIO_2.md` | **Criado** — este relatório |

---

## 4. Testes automatizados

| Verificação | Resultado |
|---|---|
| Testes focados do ContextBroker e integração | **19 testes, 19 aprovados, 0 falhas** |
| Suíte completa final (`npm test`) | **696 testes, 695 aprovados, 0 falhas, 1 ignorado** |
| Diferença contra baseline | +19 testes aprovados; nenhum teste anterior removido ou reprovado |
| `node --check` em broker, ChatService e Composition Root | Sintaxe válida |

Os 15 cenários obrigatórios cobrem histórico, memória, código, conversa sem/com projeto, isolamento, projeto/conversa inexistente, memória indisponível, índice vazio, timeout, excesso de contexto, expiração, reinicialização e permissões. Os quatro testes adicionais cobrem:

1. **Equivalência exata do payload inteiro** enviado ao provedor antes/depois.
2. Projeto sem workspace ativo sem contexto/erro novo no prompt.
3. Recebimento do contexto estruturado pelo `ChatService`, streaming e sinal de cancelamento.
4. Ausência de contaminação de memória/código entre projetos no prompt real montado pelo serviço.

Durante o desenvolvimento, duas fixtures novas foram corrigidas: uma esperava `m3` mas armazenava outro texto, e o primeiro limite escolhido já era atendido pela poda por fonte. Nenhuma expectativa de teste antigo foi alterada.

---

## 5. Validação com dados reais — somente leitura

Foi executado um harness temporário com o histórico e os projetos reais. Workspaces ficaram somente em memória e os índices temporários fora da árvore de dados do produto.

| Projeto | Conversa | Histórico | Workspace | Memória | Índice | TTL/cache |
|---|---|---|---|---|---|---|
| VALENTE (`proj-4bdd7ff8b02ccde8`) | `chat-08c26ae2-3f0b-4b06-885d-0d3dc0a5660d` | 4 mensagens, `available` | Raiz real validada; escrita não concedida | `available`, 0 itens persistidos encontrados | `available`, 85 arquivos | 15 s, desabilitado |
| origem-entrega (`proj-cafc54b5ee28ee89`) | `chat-8100145e-6fce-4e69-8025-de748e1e7d4a` | Conversa existente, 0 mensagens anteriores | Raiz real validada; escrita não concedida | `available`, 0 itens persistidos encontrados | `available`, 154 arquivos | 15 s, desabilitado |

- Raízes distintas e nenhum ID de projeto cruzado nos pacotes públicos.
- Hash de `09-HISTORICO\conversas.json` inalterado nesse harness: `21d3d4e5…67ef3ef`.
- Hash de `07-CONFIGURACOES\projetos-interface.json` inalterado: `949a83cb…de39c8f8`.
- Nenhuma memória real foi criada ou alterada.

Evidência: `C:\Users\eric\AppData\Local\Temp\opencode\orion-stage2-real-data.json`.

---

## 6. Homologação no aplicativo real

Electron 45.4.1, modo desenvolvimento, CDP no loopback, NVIDIA NIM ativo, MCP conectado com 14 ferramentas e multiagente não definido/desligado.

| Fluxo | Resultado | Evidência |
|---|---|---|
| Inicialização e interface | **Aprovado** | Janela real, `window.orion`, MCP 14, `chatStream/chatCancel=true` |
| Conversa VALENTE | **Aprovado** | Resposta `CONTEXTO-VALENTE-OK`, 3 deltas SSE reais |
| Conversa origem-entrega | **Aprovado** | Resposta `CONTEXTO-ORIGEM-OK`, 2 deltas SSE reais |
| Contexto completo VALENTE | **Aprovado** | Após ativação normal da raiz pelo caminho no chat: `projectStatus=available`; history/workspace/projectCatalog/memory/code todos `available`; 2 referências |
| Contexto completo origem-entrega | **Aprovado** | Todas as fontes `available`; 1 referência |
| Cancelamento | **Aprovado** | 3 deltas antes do stop, aviso “Geração interrompida pelo usuário.”, erro esperado `code=ABORTED` |
| Recuperação | **Aprovado** | Mensagens e cancelamento recuperados nos dois projetos após reload |
| Restauração | **Aprovado** | Projeto ativo final restaurado para VALENTE |
| Encerramento | **Aprovado** | Processo Electron encerrado de forma controlada |

IDs das conversas de teste criadas nesta etapa:

- VALENTE: `chat-7e64f1cd-3ce3-4b42-a421-71bea75b9662`
- origem-entrega: `chat-910138b2-351c-40b6-b89d-59900c6fb503`

### Verificação do contexto recebido pelo ChatService

O logger do broker, chamado dentro de `ChatService.run()`, registrou somente metadados (sem conteúdo de conversas ou credenciais):

- VALENTE: `conversationId=chat-7e64…`, `projectId=proj-4bdd…`, `projectStatus=available`, fontes `available`, `code=2`.
- origem-entrega: `conversationId=chat-910…`, `projectId=proj-cafc…`, `projectStatus=available`, fontes `available`, `code=1`.

Evidência: `C:\Users\eric\AppData\Local\Temp\opencode\orion-stage2-homologacao\context-broker-log.txt` e relatórios JSON no mesmo diretório.

### Falhas do harness operacional — não defeitos do produto

1. A primeira tentativa usou apenas a seleção do projeto. O log mostrou corretamente `workspace=absent`: a seleção concede leitura via `FolderAccessManager`, mas não ativa `WorkspaceSession`. O teste foi refeito pelo fluxo suportado de envio do caminho absoluto no chat, ativando a raiz antes do broker.
2. Duas tentativas de recuperação clicaram antes de o renderer terminar `reloadProjects()`/`renderHistory()` ou sem selecionar explicitamente o projeto. O harness passou a aguardar os seletores; a recuperação final foi aprovada sem alterar código ou expectativas do produto.

---

## 7. Configuração e efeitos colaterais

- `provedores-nuvem.json`: hash antes/depois **idêntico**.
- `projetos-interface.json`: hash antes/depois **idêntico**; ativo final `proj-4bdd7ff8b02ccde8`.
- `preload.js`: hash antes/depois **idêntico**.
- Nenhuma permissão foi ampliada; a raiz usada pelo broker foi validada e a escrita permanece fora do broker.
- Uso real normal: o histórico passou de 4 para 6 conversas, com as duas conversas de teste acima. Nenhuma conversa anterior foi apagada, arquivada ou renomeada.
- Índices dos projetos foram construídos/atualizados pelo `CodeIntelligence` existente durante o uso real; nenhum formato foi alterado.
- `13-LOGS\orion-server.log` recebeu eventos normais de execução e metadados sanitizados do broker.

---

## 8. Pendências e limitações

- O llama.cpp **dentro do aplicativo** não foi iniciado nesta etapa: o provedor ativo homologado é NVIDIA NIM e alternar o provedor modificaria configuração. O caminho local permanece coberto por testes unitários e equivalência de payload, sem declaração de nova homologação operacional.
- Métodos síncronos das fontes não podem ser interrompidos no meio da execução em JavaScript; estouro nesse caso é medido/marcado após o retorno. Timeout e cancelamento cooperativo funcionam para fontes assíncronas e `AbortSignal`.
- Não havia memória técnica persistida nos dois projetos reais; a recuperação real de memória após reinicialização foi validada com serviços reais em diretório temporário de teste.
- Não houve build de instalador, teste de pacote instalado ou sessão visual humana prolongada.
- O log de cancelamento `CloudProviderError: Geração interrompida / ABORTED` é esperado e representa o cancelamento solicitado, não uma falha oculta.

---

## 9. Critério final

O `ChatService` recebe contexto estruturado, rastreável, limitado e corretamente associado à conversa/projeto. Os testes e a execução real não mostraram contaminação entre projetos. As fontes mantêm suas responsabilidades e não há segunda persistência nem cache consolidado. Streaming, cancelamento, NIM, MCP e recuperação continuaram funcionando.

**Estágio 2 implementado e homologado nos fluxos validados. Estágio 3 não iniciado; aguardando nova aprovação.**
