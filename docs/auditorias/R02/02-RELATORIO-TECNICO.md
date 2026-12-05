# ORION-IA — R02: relatório técnico por componente

**Baseline:** `main` @ `ddd247387218655ea1014d24bfcf4ef16c2324e7`  
**Repositório:** `superbenga123-lab/-ORION-IA`  
**Estado:** análise estática do snapshot remoto; nenhum processo local foi observado.  
**Classificação da conclusão:** CONFIRMADO ESTATICAMENTE / PARCIAL / NOT RUN / BLOCKED.

## 1. Método e limites

A árvore Git recursiva da main foi consultada em 2026-12-05; o GitHub retornou 536 blobs, 73 diretórios e `truncated=false`. Foi lida a configuração raiz, o pacote Electron, Main/preload/HTML/shell PRO, Composition Root, serviços de segurança, provedor, MCP e servidor local, configs de ferramenta/workspace, pacotes TS e os testes ativos identificados. O inventário anexo classifica os 536 arquivos individualmente.

Não existe nesta conexão um checkout Windows, PowerShell, Node, pnpm, Electron, GPU, diretório de modelos, MCP node_modules ou processo local do usuário. Não foram executados testes, builds, instaladores ou HTTP requests aos endpoints do produto. Arquivos ignorados pelo Git são inferidos somente pelos padrões de `.gitignore` e pelos caminhos referenciados; a presença física deles no disco do usuário é desconhecida.

## 2. Estrutura do repositório

| Caminho | Arquivos | Observação |
|---|---:|---|
| Raiz | — | PNPM workspace + scripts e arquivos duplicados `main.js`, `preload.js`, `index.html`. |
| `01-INTERFACE` | 45 | Aplicação Electron 0.2.9 ativa. |
| `03-MOTOR-IA` | 3 | Configuração MCP filesystem e manifest; binários/Node portátil não versionados. |
| `04-IDENTIDADE-VISUAL` | 1 | Ícone ICO. |
| `05-APLICACAO` | 393 | 45 serviços CJS, 2 testes ativos, 346 documentos/arquivos históricos de arquitetura. |
| `06-SERVIDOR-LOCAL` | 2 | Supervisor e cliente HTTP do llama-server. |
| `07-CONFIGURACOES` | 3 | agentes, preferências e projetos de interface. |
| `15-INSTALADOR` | 5 | README de instalação e notices/licenças; binários não aparecem na árvore. |
| `90-ARQUIVO-TECNICO` | 15 | Arquivos de protótipos, diagrams e engenharia reversa; material de referência, não runtime. |
| `docs` | 6 | Versionamento, status, índice R00/R01, schema e R01. |
| `e2e` | 10 | setup, spec e 8 imagens de screenshot. |
| `packages` | 13 | Kernel e lista de plugins empacotados. |
| `plugins` | 12 | Kernel Core TypeScript. |
| `scripts` | 5 | Scripts de boundary, React Compiler, plugin graph/schema e test-changed. |
| `tools` | 1 | Coletor PowerShell R01. |

### 2.1 Raízes duplicadas e fronteiras

- O runtime Electron é o pacote `01-INTERFACE/package.json`, com `main: main.js` relativo à pasta do pacote e script `start: electron .`.
- O `package.json` da raiz é `type: module`, nome `orion-ia`, version `0.1.0`, Node `>=24.2` e pnpm `12.16.1`; ele não declara `main` Electron.
- Existem arquivos `main.js`, `preload.js` e `index.html` adicionais na raiz. A árvore mostra-os como arquivos separados dos ativos em `01-INTERFACE`; o pacote Electron declara o subdiretório como entrypoint. Não foram tratados como entrypoint ativo.
- `pnpm-workspace.yaml` lista `apps/*`, `packages/*`, `plugins/*`, `examples/*` e `e2e`. No snapshot não existem diretórios apps/examples, nem `e2e/package.json`.
- Scripts raiz `dev:web`, `dev:desktop`, `make`, `package`, `publish`, `test:web`, `test:desktop`, `test:e2e` e `test:e2e:smoke` apontam para filtros `@orion-ia/web`, `@orion-ia/desktop` e `@orion-ia/e2e`; esses pacotes não aparecem no workspace rastreado. Os scripts raiz baseados em Turbo (`check`, `test`, `lint`) não foram executados e não são declarados integralmente quebrados por esta observação.
- A aplicação desktop tem `package-lock.json` separado e NPM independente. O monorepo PNPM raiz e o Electron efetivo não formam um fluxo único de build demonstrado.

**Risco:** drift entre scaffold monorepo e desktop shipped; construir/testar pela raiz não está demonstrado como caminho suportado. Classificação P1 (reprodutibilidade).

## 3. Interface Electron: caminho efetivo

### 3.1 Inicialização e janela

- `01-INTERFACE/main.js` importa Electron (`app`, `BrowserWindow`, `ipcMain`, `shell`, `dialog`, `safeStorage`, `clipboard`), serviços CommonJS e `createCompositionRoot`.
- `createWindow()` cria uma janela com tamanho inicial 1500×950, mínimo 1120×760, ícone local e preferências restritivas de web contents.
- BrowserWindow declara `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`. O processo bloqueia novas janelas e navegação para origem diferente da página local. Essas são propriedades estáticas do código, não um runtime audit.
- `assertTrustedToolManagerIpc(event)` exige a janela principal, `event.sender === mainWindow.webContents`, frame principal e URL igual ao `file://.../index.html` da aplicação.
- `app.requestSingleInstanceLock()` impede segunda instância; `before-quit` fecha watcher, aprovações pendentes, ToolBroker, WriteService e servidor local pertencente ao aplicativo, com watchdog de 15 s.
- A aplicação inicia monitor de modelos, cria a janela e chama `startRuntimeAtLaunch()`; o controlador entra em modo local. Nenhum fallback para nuvem deve ocorrer automaticamente em boot, conforme serviço e testes históricos.

**Evidências:** `01-INTERFACE/main.js` (BrowserWindow, `assertTrustedToolManagerIpc`, boot, shutdown); `01-INTERFACE/preload.js`; `01-INTERFACE/index.html`.

### 3.2 Renderer e CSP

- A página ativa é `01-INTERFACE/index.html`; o HTML seleciona `src/renderer/plan-preview.js` e `src/renderer/pro-shell.js` como scripts executáveis.
- O HTML inclui uma política CSP com `connect-src 'none'`. O renderer não faz chamadas de rede direta; tráfego de provedor e servidor é executado no Main.
- `renderer.js`, elementos da UI anterior e protótipos antigos permanecem versionados, mas não são o entrypoint selecionado por esta página. Parte do material está em `<template>` ou `type="text/plain"` e não executa como script ativo.
- `pro-shell.js` declara `PROVIDER_IDS = ['local','nvidia']`; a seleção de agente/modelo, projetos, histórico, streaming, cancelamento e preview passam pela API exposta no preload.
- O preview de código chama `project-source`, que lê arquivos por allowlist ou workspace validado; isso é leitura, não um editor de arquivos.

### 3.3 Mapa de funcionalidades

| Área | Status estático | Evidência |
|---|---|---|
| Chat, streaming, cancelamento | IMPLEMENTADO | `pro-shell.js` chama `streamMessage`/`sendMessage` e `cancelChat`; Main e servidor local implementam stream e abort. |
| Projetos e workspace | IMPLEMENTADO | `uiProjectStore`, `WorkspaceSession`, picker nativo, AccessPolicy e autorização read-only por padrão. |
| Histórico/sessões | IMPLEMENTADO | HistoryStore/SessionManager; métodos exposed no preload. |
| Anexos | IMPLEMENTADO | File/folder picker e archive no Main. |
| Exportação de conversa | IMPLEMENTADO | Save dialog nativo e writeFile em caminho escolhido; fora do fluxo de escrita no workspace. |
| Lixeira e recuperação | IMPLEMENTADO | ProjectTrashService + handlers confirmados no Main. |
| Pastas autorizadas | IMPLEMENTADO | FolderAccessManager read/write/destructive; diálogo nativo para destructive mode. |
| Provedor NVIDIA | IMPLEMENTADO | Salvar chave, testar, atualizar catálogo, selecionar, usar local, remover. |
| Outros 7 provedores cloud | NÃO EXPOSTOS | Serviço contém registros, mas validação Main e shell PRO só permitem NVIDIA. |
| Catálogo GGUF e diretório | IMPLEMENTADO, depende de assets locais | ModelCatalog e handlers de diretório. |
| Descarregar modelo local | IMPLEMENTADO | Main exige que o processo seja owned-by-app e verifica estado pós-stop. |
| Preview/inspeção de código | IMPLEMENTADO (read-only) | lista de arquivos, leitura e copy-source; secret detection no preview. |
| Editor profissional | NÃO IDENTIFICADO | não existe fluxo de buffers/salvar/rename/LSP no preload ou PRO shell inspecionado. |
| Diff | IMPLEMENTADO como visualizador de texto | diff colado, navegação de hunks, sem aplicar patches a arquivos. |
| Shell PowerShell/CMD | DESABILITADO | HTML explica que shell profiles indisponíveis; ToolManager registra comandos permitidos. |
| Busca web/browser/cookies | DESABILITADO | flags false, CSP connect-src none, controles disabled. |
| Voz/billing/dispositivos remotos/visão | DESABILITADO | `uiFeatures` false e controles sem backend. |
| GPU offload/métricas/hot-swap | DESABILITADO | `uiFeatures` false; `--n-gpu-layers 0`. |

**Risco P2:** o texto do painel de provedores promete serviços que não podem ser selecionados. O código deve ser alinhado com a UI (documentar como indisponíveis ou conectar de forma segura e testada). Não implementar nesta rodada.

## 4. Núcleo CommonJS e propriedade de estado

### 4.1 Composition Root real

`05-APLICACAO/services/nucleo/composition.cjs` instancia e compartilha os serviços CJS: AccessPolicy, WorkspaceSession, FolderAccessManager, UiProjectStore, FolderAttachmentService, ProjectTrashService, WriteService, ToolBroker, MCPConsole, JsonStore, CodeIntelligence, ProjectMemory, DecisionEngine, ContextEvaluator, AdaptivePlanningEngine/Integration, ProjectExecutionManager, DynamicTaskPlanner, ExecutionSupervisor, ModelCatalog, AgentRegistry/Discovery, PreferencesService, HistoryStore, CloudProviderService, ToolManager, AttachmentService, FilesystemTree, ReasoningOrchestrator, ToolIntelligence, QualityIntelligence, LocalServerSupervisor, LocalRuntimeController, MultiAgentCoordinator (opcional), McpGateway e ChatService.

A propriedade de estado registrada em `ADR-006` define:
- AgentRegistry como fonte executável de agentes; AgentDiscovery é apenas catálogo informativo.
- UiProjectStore como lista de projetos da sidebar; WorkspaceSession como raiz ativa por conversa.
- HistoryStore como dono do histórico; SessionManager muta estruturas que HistoryStore persiste.
- FolderAccessManager como dono das autorizações e permissões; distinto de raiz ativa.
- ProjectMemory como memória técnica e CodeIntelligence como índice lexical.
- ContextBroker como agregador somente leitura, sem persistência ou cache durável.
- WriteService como único caminho de escrita confirmada do ToolBroker.

O Composition Root mantém o grafo CJS único no Electron. MultiAgentCoordinator só é criado quando `ORION_MULTIAGENT_ENABLED === '1'`; o default é desligado. A existência de serviços de planejamento/qualidade não prova que estejam expostos ao usuário: várias rotas IPC estão registradas no Main, mas não são métodos do preload.

### 4.2 Acesso e escrita

- AccessPolicy usa validação léxica e física, `lstat`, `realpath`, identidade de objeto, caminhos sensíveis, traversal, UNC/device/ADS e verificação de reparse points no Windows. Resposta parcial da verificação de reparse points falha fechada.
- FolderAccessManager usa permissões separadas read/write/destructive; por padrão, read true, write false, destructive false; destructive exige write e confirmação nativa.
- WorkspaceSession limita uma raiz por conversa; não deve ser confundido com a permissão de pasta.
- MCP Gateway no modo MCP aceita ferramentas somente leitura; as ferramentas nativas de criação/edição/patch passam por ToolBroker→WriteService.
- WriteService exige `expectedHash` nas operações que substituem/alteram arquivos; gera backup e auditoria, usa temporário/rename, verifica identidade/hash e tenta restaurar backup em erro pós-commit.
- O lock de escrita é um Map/FIFO em processo único; não é um lock distribuído entre instâncias/processos. Revalidação/hash esperado mitigam conflito, mas concorrência entre processos exige teste específico.

### 4.3 Agentes e ferramentas

- `07-CONFIGURACOES/agentes.json` contém apenas `geral` (ORION Geral). A pasta `08-AGENTES` não existe na árvore Git observada. O agente registrado é o único que pode ser executado pelo registry do snapshot.
- Tool Registry de desenvolvimento lista 13 ferramentas (node, python, clang/clang++, cmake, ninja, ffmpeg/ffprobe, pdftotext, 7zip, git, rustc/cargo), `allowShell:false`, `allowArbitraryArguments:false`, timeout 15s, output 32 KiB, SHA pinning.
- Paths no registry apontam para `D:\ORION IA\...`; `registry-installed.json` tem os mesmos 13 ids desabilitados/sem paths. `workspaces-installed.json` está vazio; `workspaces.json` de desenvolvimento registra `D:\ORION IA\01-INTERFACE` read=true, write=false, execute=false.
- Isso protege a configuração instalada de herdar ferramentas portáteis de desenvolvimento, mas reforça o acoplamento do perfil de dev ao D:.

## 5. Kernel TypeScript: diferença e integração

### 5.1 Estado de integração

- `packages/kernel`, `plugins/kernel-core` e `packages/bundled-plugins` existem no workspace PNPM.
- `packages/bundled-plugins/index.ts` lista `kernel-core` como bundled plugin e resolve `@orion-ia/plugin-kernel-core`.
- `plugins/kernel-core/src/main/index.ts` declara manifest com permissões `filesystem.read`, `filesystem.write`, `process.spawn`, `network.connect`; registra ferramentas read_file, write_file, list_directory e delete_file e contribui extension points.
- Na cadeia ativa Electron examinada, `01-INTERFACE/main.js` chama `createCompositionRoot()` CJS; não há import do Kernel TS ou inicialização do plugin no boot. Assim, o Kernel é **implementado como plugin independente, não ativo no runtime atual confirmado**.

### 5.2 Divergências de segurança

| Domínio | CommonJS ativo | TypeScript Kernel Core | Consequência |
|---|---|---|---|
| Escrita | ToolBroker→WriteService; expectedHash, backup, audit, recovery | ToolBroker TS usa fs/promises diretamente para write/delete | Sem paridade de auditoria/recuperação; risco latente alto antes de ativar |
| Autorização de pasta | Persistência opcional, sessão, read/write/destructive, auditoria | Map em memória, permissões read/write/delete/execute/list | Regras e persistência divergem |
| MCP | McpHost com `shell:false`, args fixos, --read-only/--confine-roots, env allowlist | MCPGateway aceita command/args/cwd/env e herda `process.env` com overrides | Superfície de execução e exposição de segredos mais ampla |
| Provedores | CloudProviderService com safeStorage, session consent, revogação e HTTPS/DNS vetting | Model Provider usa apiKey opcional em config e registry em memória | Sem contrato equivalente de credenciais/consentimento |
| Permissões do plugin | Main/Preload e serviços CJS efetivamente impõem controles | Manifest declara permissões, mas ativação mostrada não as liga ao WriteService CJS | Manifest não substitui enforcement real |

**Parecer:** não trocar CJS por TS nem ativar `kernel-core` até testes de paridade e integração sob adapters Main-side. R01 já havia recomendado strangler/incremental; R02 confirma que a diferença continua visível no snapshot atual.

## 5.3 Contagem reconciliada de provedores e registros de integração externa

O serviço `05-APLICACAO/services/cloud-provider-service.cjs` contém **oito registros de integração externa**. Para evitar misturar fornecedor com protocolo/adaptador, a contagem é:

| Classe de registro | Quantidade | Registros | Exposição na UI/Main ativa |
|---|---:|---|---|
| Provedores externos nomeados | 7 | NVIDIA NIM, Groq, Google Gemini, OpenRouter, Cloudflare Workers AI, Mistral e Cohere | NVIDIA NIM exposto; os outros seis não expostos |
| Adaptador genérico | 1 | Endpoint configurável compatível com OpenAI | Não exposto |
| **Total de registros externos** | **8** | Sete provedores nomeados + um adaptador genérico | Um provedor remoto exposto; sete registros não NVIDIA não expostos |

A expressão “seis provedores externos adicionais não expostos” refere-se aos seis **provedores nomeados** além da NVIDIA. A matriz apresenta sete integrações não NVIDIA porque também contabiliza o adaptador genérico OpenAI-compatible. Esse adaptador representa um tipo de integração/protocolo configurável, não um fornecedor comercial distinto nem uma integração direta com a empresa OpenAI.

O modo `local` é uma modalidade de inferência local e não integra a contagem de registros externos. Main e shell PRO expõem apenas `local` e `nvidia`; NVIDIA NIM é o único provedor remoto selecionável no runtime ativo examinado. Estes números são uma contagem estática de registros; nenhum request externo ou credencial real foi utilizado na R02. Nenhum registro foi removido ou adicionado nesta reconciliação.

## 6. Persistência, dados e arquivos externos

- `.gitignore` exclui `02-MODELOS`, `12-FERRAMENTAS`, `03-MOTOR-IA/llama.cpp`, `03-MOTOR-IA/NODE-PORTABLE`, MCP node_modules, dados (.orion, histórico, logs, write audit/recovery), instaladores candidates/releases e `07-CONFIGURACOES/provedores-nuvem.json`.
- Essa divisão pode ser intencional para não versionar modelos e segredos, mas exige mecanismo explícito de provisionamento e validação de SHA/licenças na máquina.
- O diretório `01-INTERFACE/build/installer.nsh` é referenciado por electron-builder em `nsis.include`, mas não aparece como arquivo rastreado. O build depende de asset local ignorado ou ausente.
- O script `copy-model-sidecar.cjs` exige GGUF `02-MODELOS/QWEN3-4B/Qwen3-4B-Q4_K_M.gguf`, instalador já gerado, copia sidecar e cria SHA256SUMS. O arquivo/modelo/binário não está no snapshot Git.
- `15-INSTALADOR/LEIA-ME-INSTALACAO.txt` declara release oficial 0.2.8, candidata 0.2.9 e uma bateria de smoke tests isolados da candidata; a documentação também diz que fluxo visual completo, conversa E2E, atualização, reinstalação e reboot não foram executados. Essas declarações não foram reexecutadas por R02.
- `01-INTERFACE/config/tools/registry.json` e `03-MOTOR-IA/mcp-filesystem.json` contêm caminhos absolutos `D:\ORION IA`; perfil instalado tem registry/workspaces distintos.
- `07-CONFIGURACOES/preferencias.json` é um arquivo tracked com escolhas de desenvolvimento, inclusive modelo local `QWEN3-4B/gemma-3-1b-it-Q4_K_M.gguf` e activeProviderId nvidia. Não contém API key visível; ainda assim, preferências de usuário em arquivo versionado podem causar drift entre ambientes.

**Risco P1:** build não reproduzível apenas a partir do Git; exige inputs externos e passos de provisionamento versionados/documentados e homologados.

## 7. Testes e qualidade

Arquivos de teste ativos encontrados pelo nome:
1. `05-APLICACAO/tests/cloud-provider-lifecycle-security.test.cjs` — 14 casos.
2. `05-APLICACAO/tests/local-first-session-consent.test.cjs` — 7 casos.
3. `plugins/kernel-core/src/main/model-provider.test.ts` — 6 casos `it()`.
4. `e2e/app.spec.ts` — 4 casos.

Total nominal: 31 casos declarados; nenhum executado em R02.

Outros 260 arquivos com nomes de teste estão sob `05-APLICACAO/DOCUMENTACAO/ARQUITETURA/BACKUP_*`; são arquivos históricos, não devem ser agregados à suíte ativa sem descobrir seus package manifests/config e dependências.

Riscos do E2E:
- `playwright.config.ts` usa `fullyParallel: true`, CDP `http://localhost:9222`, sem inicialização do Electron.
- `electron-setup.ts` conecta a um Chromium já existente e pega `pages()[0]`; os casos podem compartilhar a mesma página.
- O teste de interação clica no primeiro botão disponível sem afirmar o efeito funcional.
- O teste de responsividade muda viewport da página conectada, não prova resize real da BrowserWindow Electron.
- O pacote `e2e` não tem `package.json`, embora scripts raiz filtrem `@orion-ia/e2e`.

Não declarar testes aprovados nesta rodada. Os 21 testes CJS usam `fakeSafeStorage()` e fetch mock; não validam DPAPI nem APIs externas reais.

## 8. Problemas classificados (síntese)

- P1: workspace scripts referem apps inexistentes; distribuição depende de binários/modelos/node_modules MCP/build include não rastreados; Kernel TS não pode ser ativado sem paridade de segurança.
- P2: seis provedores nomeados adicionais (Groq, Gemini, OpenRouter, Cloudflare Workers AI, Mistral e Cohere) não estão selecionáveis; há também um adaptador genérico OpenAI-compatible não exposto. E2E/CDP depende de aplicativo externo; processo llama-server herda todo process.env; consentimento IPC é boolean do renderer; configs de dev hard-coded D:; ausência de testes ativos específicos para AccessPolicy/WriteService/ToolBroker/FolderAccess e runtime.
- P3: README root insuficiente; diretórios de backups/documentação histórica dominam 05-APLICACAO; index/status de auditoria foram deixados na referência de HEAD anterior à integração do R01 até esta rodada.

Nenhum P0 foi demonstrado. A lista detalhada e plano de correção estão em `10-PLANO-TECNICO.md` e `09-MATRIZ-TESTES.md`.

## 9. Itens não avaliados diretamente

- Checkout local, alterações staged/unstaged, arquivos untracked/ignored no Windows e commits locais.
- Versões Node/pnpm/NPM do PC, dependências instaladas, PATH, permissões.
- Processos vivos, portas em uso, llama-server/MCP/health, pid, logs e recovery real.
- GPU, driver NVIDIA, VRAM, CUDA/cuDNN, NVENC e existência de binário CPU/GPU.
- GGUF e manifest de hash do pacote de instalação local.
- Windows DPAPI/Electron safeStorage real.
- Smoke test visual da aplicação, navegação, foco, teclado, redimensionamento, crash/restart.
- Build, instalador, desinstalação, atualização, assinatura de binário.
- Provedores externos e credenciais reais; nenhuma chamada foi feita.

**Conclusão:** documento técnico estático para decisão e próxima fase; não é certificação de produção, pentest dinâmico, teste de instalação ou homologação do equipamento Windows.


### 2.2 Script declarado, arquivo ausente

O root package declara `check:plugin-isolation: node scripts/check-plugin-isolation.mjs`, mas a árvore rastreada contém apenas cinco scripts em `scripts/` e não contém `scripts/check-plugin-isolation.mjs`. O comando declarado é, portanto, não reproduzível a partir do snapshot rastreado sem esse arquivo ou outra etapa de provisionamento. Classificação P1 para governança de qualidade do monorepo; não prova quebra do pacote Electron independente.


## 10. Localizadores de evidência por linha

As linhas abaixo referem-se aos arquivos de código na referência `main@ddd247387218655ea1014d24bfcf4ef16c2324e7`, não às linhas dos documentos R02. São pontos de entrada para a revisão; não substituem leitura do bloco completo.

| Tema/afirmação | Arquivo e linhas | Uso na análise |
|---|---|---|
| Entry point CommonJS, runtime context, paths de servidor/modelo/MCP | `01-INTERFACE/main.js:1-80` | Imports Electron/CJS, runtime context, porta 8081, caminho llama-server e MCP. |
| Inicialização de serviços ativos | `01-INTERFACE/main.js:402-420` | FolderAccessManager → WriteService → ToolBroker; LocalRuntimeController.startAtLaunch(). |
| Features habilitadas/desabilitadas | `01-INTERFACE/main.js:455-510` | chat stream/cancel, NVIDIA NIM, GPU offload false, voz/web/billing etc. false. |
| Isolamento BrowserWindow e bloqueio de navegação | `01-INTERFACE/main.js:765-800` | contextIsolation, nodeIntegration, sandbox, webSecurity, deny new window e navegação externa. |
| IPC confiável e workspace | `01-INTERFACE/main.js:930-1010` | valida sender/frame/url, valida raiz de workspace e permissões de pasta read-only no picker. |
| Single-instance, boot e shutdown | `01-INTERFACE/main.js:2554-2625` | lock, whenReady, iniciar runtime, before-quit, stop de brokers/servidor e watchdog. |
| Bridge allowlisted da shell PRO | `01-INTERFACE/preload.js:1-180` | contextBridge e métodos nomeados, provider bridge e chat bridge; não expõe ipcRenderer cru. |
| Apenas local/NVIDIA e provider select | `01-INTERFACE/src/renderer/pro-shell.js:35`, `4097-4176` | PROVIDER_IDS e chamadas providerSelect para NVIDIA. |
| Flags/status GPU | `01-INTERFACE/main.js:455-510` e `930-933` | gpuOffload false, gpuLayers 0, metricsAvailable false. |
| Startup/shutdown efetivo de serviços | `05-APLICACAO/services/nucleo/composition.cjs:80-97` e `01-INTERFACE/main.js:402-420` | Composition Root criado e chamado pelos fluxos CJS. |
| MCP child env CJS | `05-APLICACAO/services/mcp-host.cjs:28-42` | buildChildEnv() com filtro/allowlist; comparar com TS. |
| Validação léxica de componentes/caminhos | `05-APLICACAO/services/access-policy.cjs:144-177` | validComponent, sensitiveName, pathKey, samePath e inside; o restante do arquivo contém validações físicas adicionais. |
| Primitivas de hash/identidade/escrita | `05-APLICACAO/services/write-service.cjs:96-167` | parsing de paths, containment, identity/snapshot, SHA-256, expected hash, encoding. Operações de commit/backups/audit/recovery estão no restante do serviço. |
| Kernel TS ToolBroker | `plugins/kernel-core/src/main/tool-broker.ts:1-150` | writeFile usa fs.writeFile direto; delete usa fs.rm/unlink direto, além de read/list. |
| Kernel TS MCP Gateway | `plugins/kernel-core/src/main/mcp-gateway.ts:29-60` | spawn(config.command, config.args) e env herdado de process.env. |
| Kernel TS FolderAccessManager | `plugins/kernel-core/src/main/folder-access-manager.ts:19-55` e `110-120` | autorizações em memória e match de caminhos. |
| llama-server readiness/status | `06-SERVIDOR-LOCAL/process-supervisor.cjs:115-205` | probe de health, healthInfo, readiness loop e métricas null por padrão. |
| llama-server spawn, args e ambiente | `06-SERVIDOR-LOCAL/process-supervisor.cjs:280-335` | loopback, porta, threads, n-gpu-layers 0, token e process.env herdado. |
| HTTP API local permitida e auth | `06-SERVIDOR-LOCAL/http-client.cjs:1-75` e `280-345` | allowlist de operações, base URL loopback, limites, Bearer, reject redirects, timeouts e endpoints. |
| Testes ativos de provider/credencial | `05-APLICACAO/tests/cloud-provider-lifecycle-security.test.cjs:88-379` | 14 cenários; fixtures usam fakeSafeStorage/fetch mock. |
| Testes ativos local-first/consent | `05-APLICACAO/tests/local-first-session-consent.test.cjs:99-241` | 7 cenários; runtime/provider mockado. |
| Testes Kernel TS provider | `plugins/kernel-core/src/main/model-provider.test.ts:16-109` | 6 declarações it(). |
| E2E e CDP | `e2e/app.spec.ts:3-94`, `playwright.config.ts:9-20`, `e2e/electron-setup.ts:1-28` | quatro testes, fullyParallel e conexão CDP a localhost:9222. |

**Cuidado com escopo:** um range identifica a região onde o comportamento foi localizado. Quando a tabela diz “restante do serviço”, “demais operações” ou “restante do arquivo”, a revisão do revisor deve seguir as chamadas/implementações relacionadas em vez de tratar o range curto como prova isolada do pipeline completo.
