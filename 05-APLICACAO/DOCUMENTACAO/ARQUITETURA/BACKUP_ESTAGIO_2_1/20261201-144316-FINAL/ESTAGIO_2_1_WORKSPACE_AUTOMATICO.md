# ESTÁGIO 2.1 — WORKSPACE AUTOMÁTICO E VINCULAÇÃO INTELIGENTE DE PROJETOS

**Data:** 2026-12-01  
**Escopo:** somente a vinculação automática entre projetos, conversas, workspace e contexto. Estágio 3 não iniciado; multiagente permaneceu desligado.  
**Backup prévio:** `05-APLICACAO\DOCUMENTACAO\ARQUITETURA\BACKUP_ESTAGIO_2_1\20261201-134144\` (100 arquivos).

---

## 1. Arquitetura implementada

Fluxo final:

```text
Clique no projeto
  → UiProjectStore.get(projectId)
  → validação da pasta/canonicalização
  → consulta às permissões existentes
      ├─ existente: FolderAccessManager.activate(conversationId)
      └─ ausente: confirmação nativa explícita de leitura
  → WorkspaceSession pronto para conversationId
  → UiProjectStore.select(projectId) somente após sucesso
  → ChatService/ContextBroker usando a mesma raiz
```

Ao abrir uma conversa anterior, o renderer chama a mesma preparação usando o `projectId` persistido nela. Ao criar uma conversa, o workspace é preparado antes de `persistHistory()`.

Não foram criados novos serviços, bancos, formatos de persistência ou canais IPC. `orion:ui-project:select` passou a devolver `ok` e `workspace`, preservando `activeProjectId` e `projects`.

## 2. Arquivos alterados

| Arquivo | Alteração |
|---|---|
| `01-INTERFACE/main.js` | `prepareUiProjectWorkspace` e seleção transacional por projeto/conversa |
| `01-INTERFACE/src/renderer/pro-shell.js` | Preparação automática ao selecionar/criar/abrir, rollback de seleção, estados visíveis e isolamento |
| `01-INTERFACE/test/unit/ipc-security.test.cjs` | Seis testes do processo principal com diretórios reais temporários |
| `01-INTERFACE/test/unit/stage21-renderer-workspace.test.cjs` | **Criado** — oito testes do renderer |

`ContextBroker`, `ChatService`, `WorkspaceSession`, `FolderAccessManager`, `UiProjectStore`, `AccessPolicy`, `preload.js`, NIM, MCP, histórico, memória e instaladores não foram alterados. A contagem de handlers IPC permaneceu **100**.

## 3. Preparação automática e recuperação

### Seleção

1. Valida `projectId` e `conversationId`.
2. Recupera o projeto persistido.
3. Rejeita projeto ausente ou pasta indisponível.
4. Canonicaliza e valida a raiz pela `AccessPolicy`.
5. Consulta as concessões existentes.
6. Se houver permissão de leitura, ativa essa mesma concessão; se houver escrita existente, preserva seu modo.
7. Se não houver concessão, abre confirmação nativa: **“Autorizar leitura”** ou **“Cancelar”**.
8. Só depois de `WorkspaceSession` pronto persiste o projeto ativo.

### Nova conversa

- Recebe um ID exclusivo e o `projectId` correto.
- Prepara a raiz para esse novo ID antes de gravar o histórico.
- Se a preparação falhar, a conversa não é adicionada ao histórico.

### Conversa anterior

- Recupera o `projectId` da própria conversa e prepara sua raiz.
- Não reutiliza o workspace de outra conversa.
- Projeto removido/pasta ausente produz aviso e não assume outra raiz.

### Conversa geral

- Sem `projectId`, não chama autorização nem herda projeto anterior.
- O chip identifica `conversa geral`.

## 4. Permissões

- **Leitura existente:** ativada sem criar nova concessão.
- **Sem concessão:** somente após confirmação explícita do usuário, com `persist:false`, `origin:user-picker`, `write:false`, `destructive:false`.
- **Escrita existente:** preservada; nenhuma permissão nova é criada.
- **Destructive:** permanece separado e não foi alterado nem testado por escrita real.
- A seleção não concede escrita nem exclusão automaticamente.

O ContextBroker continua recebendo histórico, workspace, memória e índice da mesma raiz. Não há segunda camada de memória ou permissões.

## 5. Estados da interface

O chip do projeto apresenta somente estado confirmado:

- `preparando…`
- `leitura`
- `escrita autorizada`
- `permissão necessária`
- `pasta indisponível`
- `projeto não encontrado`
- `conversa geral`

O título inclui o caminho completo. Não mostra workspace pronto antes da confirmação.

## 6. Testes automatizados

| Resultado | Testes | Aprovados | Falhas | Ignorados |
|---|---:|---:|---:|---:|
| Baseline | 725 | 724 | 0 | 1 |
| **Suíte final** | **739** | **738** | **0** | **1** |

Foram adicionados 14 testes: 6 de backend e 8 de renderer. Cobrem permissão existente, confirmação explícita, cancelamento, projeto removido, pasta inexistente, modo write existente, isolamento, nova conversa, conversa anterior, conversa geral e estados visuais.

Nenhuma expectativa antiga foi alterada para produzir aprovação artificial.

## 7. Homologação real no Electron

### Seleção e novas conversas

| Fluxo | Resultado |
|---|---|
| Selecionar origem-entrega e autorizar leitura | `ready-read` |
| Selecionar VALENTE e autorizar leitura | `ready-read` |
| Nova conversa VALENTE sem caminho | `chat-867e667c-8b76-4c1e-9b0c-8697f7a3798d`, `projectId=proj-4bdd7ff8b02ccde8` |
| Nova conversa origem-entrega sem caminho | `chat-3ce45080-da5f-48ca-a101-6fc34dce7d10`, `projectId=proj-cafc54b5ee28ee89` |
| ContextBroker nas duas perguntas | `projectStatus=available`; history/workspace/projectCatalog/memory/code todos `available` |
| Abrir conversa anterior VALENTE | 52 arquivos reais autorizados |
| Abrir conversa anterior origem-entrega | 84 arquivos reais autorizados |

### Cancelamento de autorização

Após reinício, `Cancelar` foi acionado pela UI Automation:

- `workspaceStatus=permission-required`.
- O projeto ativo anterior foi preservado.
- Nenhuma nova permissão foi criada.

### Recuperação após reinício

- VALENTE e origem-entrega foram autorizados novamente pela confirmação nativa.
- As duas conversas anteriores foram abertas e recuperaram `ready-read`.
- A leitura real de `valente_model.py` confirmou `class Valente`.
- VALENTE foi restaurado como projeto ativo.

### Permissões e isolamento

- Nenhum arquivo foi criado, editado ou excluído.
- Nenhuma operação destrutiva foi executada.
- A leitura não concedeu escrita.
- Não houve reutilização de arquivos entre projetos.

## 8. Problemas e limitações

- **NVIDIA NIM:** as perguntas sem caminho foram enviadas, mas o provedor falhou com `ECONNRESET`. Portanto, não se declara resposta de inferência bem-sucedida. A ativação, o ContextBroker e a leitura real foram validados independentemente.
- **Automação nativa:** `SendKeys` não foi confiável para a confirmação. A homologação final usou Windows UI Automation com `Invoke` nos botões `Autorizar leitura`/`Cancelar`.
- **Harness:** duas leituras iniciais foram feitas antes do renderer terminar o carregamento ou antes da confirmação assíncrona. Foram corrigidas aguardando seletores e `ready-read`; não foram tratadas como defeitos do produto.
- **Escrita/destructive:** não foram exercitados por segurança. Os testes automatizados confirmam que seus contratos permanecem inalterados.
- **Projeto removido/pasta inexistente/conversa geral:** validados por testes automatizados; não foram removidos projetos ou pastas reais para a homologação.
- As duas novas conversas de teste foram persistidas no histórico normal; nenhuma conversa anterior foi removida ou renomeada.

## 9. Evidências

`C:\Users\eric\AppData\Local\Temp\opencode\orion-stage21-homologacao\`

- `relatorio-stage21-main.json` — quatro fluxos iniciais aprovados.
- `relatorio-stage21-recuperacao.json` — três recuperações aprovadas após reinício.
- `select-*.json` — estados de seleção/autorização.
- `stage21-valente-ready.png`.
- Logs reais do `ContextBroker` em `13-LOGS/orion-server.log`.

Suíte final: `C:\Users\eric\AppData\Local\Temp\opencode\orion-stage21-final-full.txt`.

## 10. Critério final

Selecionar VALENTE ou origem-entrega prepara automaticamente o workspace autorizado, sem digitar caminho. Novas conversas recebem o ID correto, conversas anteriores recuperam sua própria raiz após reinício, e o ContextBroker usa a raiz correspondente. Permissões de escrita/destructive não foram ampliadas e o isolamento foi preservado.
