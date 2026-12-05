# R02 — Mapa de arquitetura e fluxos de execução

**Baseline:** `main` @ `ddd247387218655ea1014d24bfcf4ef16c2324e7`  
**Status:** CONFIRMADO ESTATICAMENTE onde indicado; nenhum fluxo foi exercitado nesta rodada.

## 1. Mapa de componentes ativos

```mermaid
flowchart TD
  UI["Renderer PRO<br/>pro-shell.js + index.html"]
  PRE["preload.js<br/>contextBridge + allowlist"]
  MAIN["Electron Main<br/>01-INTERFACE/main.js"]
  ROOT["Composition Root CJS<br/>05-APLICACAO/services/nucleo/composition.cjs"]
  CHAT["ChatService"]
  CTX["ContextBroker<br/>somente leitura"]
  AGENT["AgentRegistry"]
  MCPG["McpGateway CJS"]
  BROKER["ToolBroker CJS"]
  POLICY["AccessPolicy"]
  FOLDER["FolderAccessManager<br/>permissões por pasta"]
  WS["WorkspaceSession<br/>raiz por conversa"]
  WRITE["WriteService<br/>backup + expectedHash + audit"]
  MCPH["McpHost<br/>stdio / JSON-RPC"]
  LOCAL["LocalRuntimeController"]
  SUP["LocalServerSupervisor"]
  HTTP["HTTP client<br/>127.0.0.1:8081"]
  LLAMA["llama-server<br/>GGUF / CPU"]
  CLOUD["CloudProviderService<br/>NVIDIA NIM exposto"]
  NIM["NVIDIA NIM<br/>HTTPS remoto"]

  UI --> PRE --> MAIN
  MAIN --> ROOT
  ROOT --> CHAT
  CHAT --> CTX
  CHAT --> AGENT
  CHAT --> MCPG
  MCPG --> BROKER
  BROKER --> POLICY
  BROKER --> FOLDER
  BROKER --> WS
  BROKER --> WRITE
  BROKER --> MCPH
  MAIN --> LOCAL
  LOCAL --> SUP
  SUP --> HTTP
  HTTP --> LLAMA
  MAIN --> CLOUD --> NIM
```

Este fluxo representa as relações confirmadas por imports, instâncias e chamadas dos módulos examinados. Não significa que o servidor ou provedor esteja operacional no equipamento.

## 2. Inicialização Electron

1. O pacote efetivo é `01-INTERFACE/package.json`, entrypoint `main.js`.
2. O Main resolve paths pelo `runtime-context.cjs`, injeta adapters Electron e chama `createCompositionRoot()`.
3. O Composition Root cria as instâncias CJS compartilhadas.
4. Main registra handlers IPC; preload expõe somente os métodos allowlisted via contextBridge.
5. `createWindow()` abre `01-INTERFACE/index.html`, que carrega a shell PRO.
6. O boot executa serviços de arquivos e permissões, inicia ToolBroker/MCP e chama `LocalRuntimeController.startAtLaunch()`.
7. A intenção local-first é explícita: o boot não chama automaticamente `enterCloudMode()`.

**Fontes:** `01-INTERFACE/main.js`; `01-INTERFACE/preload.js`; `01-INTERFACE/index.html`; `05-APLICACAO/services/nucleo/composition.cjs`; `05-APLICACAO/services/local-runtime-controller.cjs`.

## 3. IPC e confiança

- Renderer não recebe `ipcRenderer` bruto nem APIs Node; preload entrega métodos nomeados por contexto.
- Main valida janela, sender, frame principal e URL local em `assertTrustedToolManagerIpc(event)`.
- BrowserWindow tem contextIsolation, sandbox e webSecurity habilitados; navegação externa e novas janelas são bloqueadas.
- A CSP do HTML define `connect-src 'none'`, portanto o renderer não abre rede direta.
- O tráfego HTTP local e HTTPS remoto ocorre no processo Main/serviços.

**Limite:** o fluxo de consentimento remoto é entregue como booleano `consent` pela chamada do renderer. A janela/origem é autenticada, mas o Main não emite um desafio de consentimento one-shot nem exige diálogo nativo em `providerSelect`. O usuário vê confirmação no fluxo normal da shell; uma shell comprometida teria capacidade de chamar a bridge autorizada com `consent:true`. Risco estático P2, sem bypass demonstrado a partir de página externa.

## 4. Arquivos, permissões e escrita

```mermaid
flowchart TD
  REQ["Chat / agente solicita ferramenta"]
  GATE["McpGateway CJS<br/>filtra ferramentas"]
  TB["ToolBroker CJS"]
  MCP["McpHost<br/>filesystem MCP read-only"]
  NATIVE["Ferramenta nativa de escrita"]
  WSP["WorkspaceSession<br/>escopo da conversa"]
  FAM["FolderAccessManager<br/>read/write/destructive"]
  AP["AccessPolicy<br/>lexical + physical path"]
  WS["WriteService"]
  BACK["Backup / recovery"]
  AUD["write-audit JSONL"]
  FS["Arquivo no workspace"]

  REQ --> GATE --> TB
  TB --> MCP
  TB --> NATIVE --> WSP
  NATIVE --> FAM
  NATIVE --> AP --> WS
  WS --> BACK
  WS --> AUD
  WS --> FS
```

- Ferramentas MCP externas estão limitadas a operações read-only.
- Ferramentas nativas de criação/edição/patch precisam passar no WriteService e em permissões do workspace.
- Para operações de mutação sobre arquivo existente, expectedHash compara estado esperado com conteúdo atual e evita overwrite silencioso.
- O WriteService cria backup, grava temporário, substitui com rename, verifica resultado e audita.
- Lock atual é por processo/path; não é lock de sistema de arquivos compartilhado entre processos.

**Proprietários de estado (ADR-006):** AgentRegistry, UiProjectStore, HistoryStore, WorkspaceSession, FolderAccessManager, ProjectMemory, CodeIntelligence, WriteService e CloudProviderService mantêm domínios separados. ContextBroker agrega contexto somente leitura e não persiste.

## 5. Provedor remoto e runtime local

- `LocalRuntimeController` governa transição local/nuvem e rollback.
- `CloudProviderService` armazena estado e credenciais; safeStorage criptografa quando disponível; sem isso, a chave fica session-only.
- Autorização remota é volátil e vinculada à sessão + provedor/modelo; retorno local revoga quando commit local ocorre.
- O Main ativo permite somente `nvidia` como remoto; o renderer só tem `local` e `nvidia`.
- Serviço CJS mantém registros internos de 8 providers, porém sete não passam pela whitelist Main/UI atual.
- Runtime local usa llama-server em loopback, porta 8081, API HTTP com token e endpoints allowlisted.

## 6. Kernel TypeScript e plugins

```mermaid
flowchart TD
  BUNDLE["packages/bundled-plugins/index.ts"]
  KERNEL["packages/kernel"]
  PLUGIN["plugins/kernel-core"]
  ACT["manifest + activate(sdk)"]
  CJS["01-INTERFACE/main.js<br/>Composition Root CJS"]
  BUNDLE --> PLUGIN
  PLUGIN --> KERNEL
  CJS -. "não foi encontrada chamada de integração no boot ativo" .-> KERNEL
```

O plugin aparece como bundled no catálogo declarativo, mas o pacote Electron ativo importa o Composition Root CJS e não carrega o Kernel. A ativação TS expõe ferramentas próprias de leitura/escrita/delete e MCP gateway próprio; não usa o WriteService CJS. Não ativar este caminho antes de alinhar contratos e enforcement.

## 7. Divergências estruturais e ownership

| Domínio | Autoridade atual | Caminho alternativo/latente | Estado |
|---|---|---|---|
| Startup desktop | `01-INTERFACE/main.js` | `/main.js` na raiz | A aplicação package aponta ao subdiretório. |
| Composition | `composition.cjs` | Kernel TS | TS não integrado no boot verificado. |
| Permissão | CJS AccessPolicy + FolderAccessManager | TS AccessPolicy/FolderAccessManager | Sem equivalência comprovada. |
| Escrita | WriteService | TS ToolBroker direto em fs | Não deve ser ativado como caminho alternativo. |
| MCP | McpHost + Gateway CJS | MCPGateway TS | Ambiente e protocolo/config divergentes. |
| Provedores | CloudProviderService CJS | ModelProvider + Registry TS | Credenciais/consentimento não têm paridade comprovada. |
| Plugins | bundled plugin metadata | runtime activation via Kernel | Não há chamada de ativação identificada no Electron active path. |
| Modelo | ModelCatalog + LocalRuntimeController | ModelRouter CJS separado | ModelRouter não aparece no import do Composition Root. |

## 8. Decisão arquitetural sugerida para a próxima fase (não autorizada)

Manter CJS como única fonte de verdade operacional, até uma decisão formal de migração. Introduzir adapters TS que deleguem a AccessPolicy, FolderAccessManager, WriteService, CloudProviderService e McpHost CJS; remover implementação duplicada de I/O; adicionar testes de contrato e E2E antes de habilitar plugin. Nenhuma mudança foi feita ou está autorizada por este documento.