# ORION-IA — RELATÓRIO R01
## Verificação do checkout, homologação de segurança e preparação arquitetural

**Rodada:** R01  
**Data de referência:** 04/12/2026 (America/Sao_Paulo)  
**REIA:** Desativada  
**Repositório remoto:** `superbenga123-lab/-ORION-IA`  
**Branch remota:** `main`  
**HEAD remoto consultado:** `5c9f466a7e1cf3983c4fc06d5648c6e707e60ca1`  
**Modalidade:** auditoria estática remota + preparação documental.  
**Implementação:** não autorizada e não realizada.

---

## 0. Parecer executivo

A R01 conseguiu atualizar e aprofundar a auditoria do repositório remoto, inspecionar os 21 casos de teste solicitados, mapear diferenças concretas entre o Composition Root CommonJS e o Kernel TypeScript e elaborar uma especificação de integração para o editor.

**A homologação do checkout local e a execução dos testes permanecem BLOQUEADAS**, pois não há uma sessão de terminal conectada ao Windows onde está o checkout. Não foram executados `git status`, `git branch`, `git rev-parse`, `git remote`, `node --version`, `pnpm --version` ou os dois comandos `node --test` na máquina do usuário. Não se deve confundir a inspeção do repositório GitHub com a inspeção do checkout local.

Também não foi possível executar Electron real, verificar o DPAPI/safeStorage do Windows ou abrir as sessões OpenCode dos agentes. Nenhuma conclusão dessas verificações é declarada como aprovada.

A recomendação arquitetural é **manter o runtime Electron/CommonJS como fonte de verdade no curto prazo e adotar migração incremental por portas e adaptadores**, sem substituir serviços nem introduzir uma segunda rota de escrita. O Kernel TypeScript é uma base de plugin/extension-point, mas o `kernel-core` ainda não demonstra paridade com a proteção de arquivos, credenciais e execução do runtime atual.

### Quadro geral

| Área | Classificação R01 | Conclusão |
|---|---|---|
| `main` remoto | CONFIRMADO | HEAD `5c9f466a...` |
| Checkout local | BLOQUEADO | Sem acesso ao terminal Windows |
| Comparação local/remota | BLOQUEADO | Exige SHA e refs do checkout local |
| Estrutura remota | CONFIRMADO | 532 arquivos rastreados; árvore não truncada |
| Node.js local | DESCONHECIDO | Requisito do projeto é `>=24.2` |
| PNPM local | DESCONHECIDO | Pin do projeto é `12.16.1` |
| 21 testes | IMPLEMENTADO, MAS NÃO TESTADO nesta rodada | 14 + 7 testes encontrados; não executados |
| safeStorage real Windows | BLOQUEADO | Só foram encontrados testes com adaptador falso |
| Persistência/rotação/revogação | IMPLEMENTADO, MAS NÃO TESTADO em runtime real | Coberto por cenários simulados |
| Caminhos/junctions | IMPLEMENTADO, MAS NÃO TESTADO em Windows nesta rodada | Código de proteção encontrado; homologação real pendente |
| Escrita concorrente | PARCIAL | Hash esperado e fila por caminho; teste ativo específico não identificado |
| IPC/Main/Preload | CONFIRMADO estaticamente | Não testado em Electron real |
| Política de consentimento remoto | PARCIAL | Fluxo normal exige confirmação; o Main confia no booleano do renderer |
| Consolidação arquitetural | PARCIAL | Diagnóstico e recomendação apresentados; decisão formal pendente |
| Especificação do editor | CONFIRMADO como entrega documental | Nenhuma implementação iniciada |
| Envio ao agente revisor | BLOQUEADO | Sessões OpenCode não acessíveis nesta conexão |

---

## 1. Estado remoto do repositório

### 1.1 Referência confirmada

A API do GitHub retornou:

| Campo | Valor |
|---|---|
| Repositório | `superbenga123-lab/-ORION-IA` |
| Visibilidade | Privado |
| Branch padrão | `main` |
| HEAD da `main` | `5c9f466a7e1cf3983c4fc06d5648c6e707e60ca1` |
| Data do commit em UTC | `2026-12-05T00:52:24Z` |
| Equivalência em Brasília | `2026-12-04 21:52:24` |
| Árvore Git | 532 arquivos; `truncated=false` |

O commit mais recente é `docs: corrigir exemplo do caminho Installed no Windows`.

### 1.2 PR #3

O PR #3 encontra-se fechado e integrado:

- Merge commit: `a86afc093b0c1d42606475b51578c20be0abef8a`.
- Merge em UTC: `2026-12-05T00:47:15Z`.
- Branch de origem: `security/cloud-credential-lifecycle-20261204`.
- Commit da branch: `9f69d062f26823df46a85e992d273fbf14a4025d`.

A comparação GitHub entre o merge e a `main` atual retornou `ahead_by=2`, `behind_by=0`, `total_commits=2`. Os dois commits posteriores alteram somente `docs/PROJECT-STATUS.md`; não há alteração de implementação posterior ao merge nessa comparação.

### 1.3 Actions e status checks

Para o HEAD atual:

- A consulta de workflow runs por evento `push` retornou lista vazia.
- O status combinado do commit retornou lista vazia.
- A árvore do repositório não contém `.github/workflows/`.
- O objeto branch retornou `protected=false`.
- A consulta detalhada do endpoint de proteção retornou HTTP 403 (`Resource not accessible by integration`); portanto, a configuração interna das regras não pôde ser inspecionada.

Classificação: **CONFIRMADO** quanto à ausência de runs/status retornados e ao campo `protected=false`; **DESCONHECIDO** quanto aos detalhes das regras de proteção, pois a API negou a leitura.

### 1.4 Checkout local — bloqueio explícito

Os seguintes comandos **não foram executados no computador local**:

```powershell
git status --short
git branch --show-current
git rev-parse HEAD
git remote -v
git ls-remote origin refs/heads/main
```

Consequentemente, permanecem desconhecidos:

- Pasta efetiva do checkout usado pelo usuário.
- Branch local e HEAD local.
- Alterações staged, unstaged e arquivos não rastreados.
- Commits locais ainda não enviados.
- Divergência local versus `origin/main`.
- Existência de múltiplos checkouts ou repositórios ORION em discos diferentes.

Não foi feito `fetch`, `pull`, `checkout`, `reset`, `clean`, `stash`, `rebase`, commit, merge ou qualquer sincronização.

**Classificação: BLOQUEADO.**

O arquivo `ORION-IA-R01-checkout-and-tests.ps1` acompanha este relatório. Ele coleta o estado Git, consulta `origin/main` com `git ls-remote`, compara commits somente se o objeto remoto já existir localmente, registra versões e executa as duas suítes apenas quando Node `>=24.2.0` estiver disponível. O script grava seus logs em `%TEMP%` e não executa sincronização nem instalação de dependências.

---

## 2. Ambiente e dependências

### 2.1 Requisitos declarados

O `package.json` da raiz declara:

- `engines.node: >=24.2`.
- `packageManager: pnpm@12.16.1`.

O `pnpm-lock.yaml` confirma o pin `pnpm 12.16.1` no documento de boot e contém o grafo do projeto no documento subsequente.

**Esclarecimento:** o lockfile com dois documentos YAML é formato esperado no PNPM 12: o primeiro documento registra dependências de configuração e versão do gerenciador; o último contém o grafo normal do projeto. Não é evidência de corrupção. Documentação oficial: https://pnpm.io/lockfile-format e https://github.com/pnpm/pnpm/blob/main/pnpm/docs/lockfile.md.

### 2.2 Versões locais

Não foi possível ler as versões efetivas do Node e PNPM no Windows.

| Verificação | Requisito | Resultado local |
|---|---|---|
| `node --version` | >=24.2 | DESCONHECIDO |
| `pnpm --version` | 12.16.1 | DESCONHECIDO |
| `01-INTERFACE` Electron | 45.4.1 declarado | DESCONHECIDO se instalado |
| Electron Builder | 26.18.1 declarado | DESCONHECIDO se instalado |

Nenhuma dependência foi instalada ou atualizada.

### 2.3 Workspace e manifests

Arquivos relevantes confirmados:

- `package.json` na raiz.
- `pnpm-workspace.yaml`.
- `pnpm-lock.yaml`.
- `packages/kernel/package.json`.
- `packages/bundled-plugins/package.json`.
- `plugins/kernel-core/package.json`.
- `01-INTERFACE/package.json`.

A configuração do workspace declara `apps/*`, `packages/*`, `plugins/*`, `examples/*` e `e2e`. Na árvore atual não existem diretórios `apps/` nem `examples/`; `e2e/` existe, mas não possui `package.json` próprio.

A raiz não contém os pacotes `@orion-ia/web`, `@orion-ia/desktop` e `@orion-ia/e2e` referenciados pelos scripts. Portanto, os comandos raiz que dependem desses filtros — como `dev:web`, `dev:desktop`, `make`, `package`, `publish`, `test:web`, `test:desktop` e `test:e2e` — não têm seus pacotes-alvo presentes no snapshot remoto.

Isso não significa que todos os comandos PNPM sejam inválidos: scripts como `check` e `test` usam Turbo e podem ter alvos nos pacotes existentes. Eles não foram executados.

A aplicação desktop efetiva permanece no pacote NPM independente `01-INTERFACE`, com:

- `main: main.js`.
- `start: electron .`.
- `dist: electron-builder --win nsis --publish never && node scripts/copy-model-sidecar.cjs`.
- Electron 45.4.1.
- Electron Builder 26.18.1.

Classificação: **CONFIRMADO** para manifests e diretórios remotos; **DESCONHECIDO** para ferramentas realmente instaladas no checkout local.

---

## 3. Homologação das 21 verificações

### 3.1 Inventário dos testes

Foram encontrados exatamente 21 casos nas duas suítes indicadas.

**Suíte A — `cloud-provider-lifecycle-security.test.cjs` — 14 casos**

1. `saveProvider` criptografa, persiste e permite descriptografia em nova instância.
2. `safeStorage` indisponível mantém a chave somente na sessão e não em disco.
3. Falha de `encryptString` usa session-only e não registra a chave.
4. Rejeição 401 na rotação preserva credencial, autenticação e autorização anteriores.
5. Rejeição 403 na rotação preserva estado autenticado e credencial anterior.
6. Falha de persistência JSON durante rotação não altera chave nem estados em memória.
7. Rotação efetivada troca credencial e remove autorizações antigas do provedor.
8. Sanitizador remove chave em texto puro e erro de descriptografia não registra mensagem bruta.
9. `removeProvider` limpa chave, autenticação, autorização e consentimento histórico.
10. Retorno local bem-sucedido revoga consentimento somente depois do commit local.
11. Falha ao iniciar modo local restaura nuvem usando autorização ainda válida da mesma sessão.
12. Rollback não restaura nuvem se a autorização tiver sido revogada; falha fechada no local.
13. Falha ao persistir remoção preserva credencial e autorização em memória.
14. `dispose` remove autorizações, chaves e estados de autenticação em memória.

**Suíte B — `local-first-session-consent.test.cjs` — 7 casos**

1. Nova instância com estado remoto histórico inicia exclusivamente no servidor local.
2. Autorização antiga persistida não autoriza a sessão atual; concessão exige confirmação.
3. Concessão autorizada persiste somente a seleção, não autorização permanente.
4. Retorno ao local revoga autorização da sessão e exige nova concessão.
5. Falha do runtime local não gera requisição remota nem fallback para nuvem.
6. Runtime local permanece inalterado quando a falha vem do servidor.
7. Boot não contém ramo automático de nuvem e preferências ignoram estado remoto persistido para ativação.

### 3.2 Dependências examinadas

As suítes usam `node:test`, `node:assert`, `node:fs`, `node:os`, `node:path`, `Response` e módulos locais. Não foi identificada dependência NPM adicional nos dois arquivos de teste. `Response` é fornecido pelo runtime Node moderno.

A execução depende de o checkout conter os serviços referenciados:

- `cloud-provider-service.cjs`.
- `cloud-provider-transition.cjs`.
- `local-runtime-controller.cjs`.
- `chat-service.cjs`.
- `json-store.cjs`.
- `01-INTERFACE/main.js`.
- `01-INTERFACE/src/renderer/pro-shell.js`.

### 3.3 Por que os testes não foram declarados aprovados

As suítes instanciam `fakeSafeStorage()` e `fetchImpl` simulado. Isso testa o fluxo e a lógica de transação, mas não exerce DPAPI/`electron.safeStorage` real no Windows nem chama provedor externo.

Nesta R01, não foi executado:

```powershell
node --test 05-APLICACAO/tests/cloud-provider-lifecycle-security.test.cjs
node --test 05-APLICACAO/tests/local-first-session-consent.test.cjs
```

Não há código de saída, log de execução ou contagem real de aprovados/reprovados desta rodada. Os 21 casos estão **IMPLEMENTADOS, MAS NÃO TESTADOS nesta rodada**.

O histórico `docs/PROJECT-STATUS.md` também marca a validação pós-merge como pendente. Ele registra uma execução anterior 7/7 da suíte local-first, mas deixa claro que não foi reexecução após o merge `a86afc0`.

---

## 4. Verificações adicionais de segurança

### 4.1 `safeStorage` real no Windows

O `CloudProviderService` recebe `safeStorage` por injeção do Electron Main, verifica `isEncryptionAvailable()`, usa `encryptString` e `decryptString`, e mantém fallback session-only quando a criptografia não está disponível.

Os 14 testes de ciclo de credenciais usam adaptador falso. Não há evidência nesta R01 de teste real DPAPI, nem de reabertura do aplicativo instalado com o mesmo perfil Windows.

**Classificação: IMPLEMENTADO, MAS NÃO TESTADO em Windows real.**

Teste futuro recomendado: harness Electron temporário, com perfil `userData` descartável, que grave um blob criptografado aleatório em uma primeira execução, feche o Electron e o leia/descriptografe em uma segunda execução do mesmo usuário Windows. O teste não deve usar chave real de provedor nem gravar no perfil normal do ORION.

### 4.2 Persistência, rotação e recuperação

Os testes simulados cobrem persistência e recuperação em nova instância, rejeição de chave nova, falha de gravação, rotação bem-sucedida e falha de descriptografia.

O código de produção preserva estado anterior até completar a gravação e validação; remoção persiste o novo estado antes de limpar caches em memória.

**Classificação: IMPLEMENTADO, MAS NÃO TESTADO no runtime Electron real.**

### 4.3 Revogação

A suíte cobre revogação de autorização remota ao retornar ao modelo local, ao rotacionar chave, ao remover provedor e no `dispose`. Também cobre autorização vinculada ao identificador de sessão.

Isso não substitui testes de revogação das autorizações de pasta (`FolderAccessManager`) nem de isolamento entre conversas no Windows.

**Classificação: PARCIAL** — revogação de consentimento remoto coberta em testes simulados; revogação de permissões de filesystem ainda precisa de teste de integração ativo.

### 4.4 Rollback

A suíte contém cenários de sucesso da transição para local, falha local com restauração remota e revogação concorrente que impede restauração da nuvem.

O rollback valida consentimento ainda vigente antes de restaurar o modelo remoto.

**Classificação: IMPLEMENTADO, MAS NÃO TESTADO nesta rodada.**

### 4.5 Caminhos, symlinks e junctions

O `AccessPolicy` CommonJS contém validação lexical/física, `lstat`, `realpath` e verificação adicional de reparse points no Windows por meio de PowerShell. A intenção é rejeitar caminhos que escapem da raiz autorizada e componentes físicos inesperados.

O `AccessPolicy` TypeScript possui sua própria validação com `lstatSync` e `realpathSync`, mas não é equivalente comprovado ao serviço CommonJS.

Na pasta ativa `05-APLICACAO/tests`, os únicos dois arquivos são as suítes de segurança remota acima; não foi encontrada suíte ativa atual para `AccessPolicy` e junctions. Existem arquivos de testes antigos em diretórios `BACKUP_*`, que não foram tratados como prova de teste da versão atual.

**Classificação: IMPLEMENTADO, MAS NÃO TESTADO em Windows nesta rodada.**

### 4.6 Escrita concorrente e WriteService

O `WriteService` CommonJS contém:

- `expectedHash` para edições e patches.
- fila/lock em memória por caminho (`_withLock`).
- revalidação do alvo e do escopo.
- arquivo temporário e renomeação.
- backup e verificação pós-gravação.
- auditoria de sucesso/falha.
- detecção de alteração concorrente.

A fila serializa operações dentro da instância do processo. Não prova exclusão mútua entre processos ORION separados. O hash esperado e a revalidação devem continuar sendo a barreira contra sobrescritas silenciosas.

Não foi encontrada suíte ativa atual que exercite corrida real entre dois escritores do `WriteService`; testes de escrita encontrados em `BACKUP_*` são históricos.

**Classificação: PARCIAL** — controles implementados; concorrência real e falhas de IO ainda sem homologação ativa desta rodada.

### 4.7 Main, Preload e Renderer

A janela Electron atual usa `contextIsolation:true`, `nodeIntegration:false`, `sandbox:true` e `webSecurity:true`. O preload expõe métodos específicos e usa `ipcRenderer.invoke`, sem expor diretamente o objeto `ipcRenderer`. O Main valida a janela/frame/origem em handlers sensíveis.

Isso foi confirmado por leitura estática. Não foi realizado teste dinâmico de IPC com Electron real, tentativa de frame não confiável ou teste de renderer comprometido.

**Classificação: IMPLEMENTADO, MAS NÃO TESTADO dinamicamente.**

### 4.8 Consentimento remoto

O fluxo normal PRO verifica autorização vinculada a provedor/modelo/sessão, apresenta aviso de privacidade e envia `consent:true` após confirmação. O Main valida a estrutura da seleção e o `CloudProviderService` só cria autorização quando recebe `consent === true`.

O handler legado `orion:cloud:select` passa `consent:false`, portanto não constitui bypass direto: ele falha fechado sem autorização já válida. Esse caminho não aparece no preload atual.

Ressalva: o handler moderno do Main aceita o booleano `consent` fornecido pelo renderer. Assim, o fluxo de apresentação exige confirmação, mas a prova da confirmação não é independente da camada renderer. Em caso de comprometimento do renderer, a interface pode invocar `providerSelect` com `consent:true`. Recomenda-se avaliar confirmação vinculada no Main — por exemplo, desafio de consentimento de uso único e escopo específico — antes da ampliação dos provedores.

A troca direta de modelo remoto já selecionado ainda tem uma jornada incompleta: quando a autorização da sessão não cobre o novo modelo, a interface bloqueia a ação e pede confirmação, mas o usuário precisa retornar ao local e reativar a nuvem para ver o fluxo de consentimento.

**Classificação: PARCIAL** — fluxo confiável na jornada normal; imposição independente no Main e UX de troca de modelo precisam de fortalecimento.

### 4.9 Credenciais externas

Não foram utilizados tokens reais e não foram realizadas chamadas a APIs externas. Os testes usam respostas HTTP simuladas.

**Classificação: NÃO EXECUTADO por restrição de segurança e ausência de autorização/configuração explícitas.**

---

## 5. Proposta de consolidação arquitetural

### 5.1 Estado encontrado

A aplicação Electron principal está em `01-INTERFACE` e seu `main.js` instancia `createCompositionRoot()` de `05-APLICACAO/services/nucleo/composition.cjs`.

Esse Composition Root instancia os serviços CommonJS de AccessPolicy, WorkspaceSession, FolderAccessManager, WriteService, ToolBroker, MCP Gateway, ModelCatalog, AgentRegistry, CloudProviderService, LocalRuntimeController, ChatService, ContextBroker, CodeIntelligence, ProjectMemory e orquestração.

O workspace TypeScript é separado:

- `packages/kernel` — registries de extension points, comandos, objetos e SDK.
- `plugins/kernel-core` — implementações TypeScript de filesystem, MCP, access policy e providers.
- `packages/bundled-plugins` — lista estática dos plugins que seriam empacotados.

Não foi encontrada integração desse Kernel TypeScript no fluxo de inicialização do Electron principal. Os scripts da raiz apontam para aplicativos `@orion-ia/web`, `@orion-ia/desktop` e `@orion-ia/e2e`, cujos pacotes não existem na árvore atual.

### 5.2 Alternativas comparadas

| Alternativa | Vantagens | Riscos/custos | Avaliação |
|---|---|---|---|
| A. Manter CommonJS e abandonar Kernel TS | Menor risco imediato; mantém runtime conhecido | Perde investimento do Kernel e perpetua dívida | Não recomendada como destino final |
| B. Substituir imediatamente CommonJS pelo Kernel TS | Uma arquitetura TypeScript; extensibilidade | Sem paridade de segurança; altera composição, IPC, agentes, providers e persistência em bloco | Não recomendada |
| C. Migração incremental por portas/adaptadores | Mantém runtime estável; permite paridade comprovável por domínio; rollback por serviço | Exige contratos, adapters e testes de conformidade | **Recomendada** |

### 5.3 Por que a substituição integral é prematura

Há diferenças concretas no `kernel-core` TypeScript:

1. `ToolBroker.writeFile()` chama `fs.writeFile()` diretamente e `deleteFile()` executa exclusão direta. Não delega ao WriteService CommonJS e não reproduz seus controles de hash esperado, backup, auditoria, recuperação e lock por arquivo.
2. `FolderAccessManager` TypeScript guarda autorizações em `Map` de memória; não reproduz a persistência e a trilha de auditoria do serviço CommonJS.
3. `AccessPolicy` TypeScript possui verificações de caminho próprias, mas sua paridade com o verificador CommonJS de reparse points Windows não está comprovada.
4. `MCPGateway` TypeScript cria processos a partir de `config.command`/`args` e mistura `process.env` com `config.env`; não se observa a mesma fronteira de executável/ambiente do MCP Host CommonJS.
5. `ModelProviderRegistry` TypeScript é um registro em memória com tipos permissivos (`any`) e estado ativo próprio. Os clientes OpenAI/Anthropic recebem `apiKey` por configuração e fazem chamadas diretamente. Não foi encontrada integração com o vault/safeStorage e o consentimento por sessão do serviço Electron.
6. O Kernel declara `permissions` em manifest, mas a classe Kernel examinada não demonstra enforcement de tais permissões. A presença do campo no manifesto não prova isolamento de capacidades.

Essas diferenças não demonstram, isoladamente, uma exploração de segurança; demonstram que os componentes não são intercambiáveis sem trabalho e testes de equivalência.

### 5.4 Modelo recomendado: strangler/adapters

1. Manter `01-INTERFACE/main.js` e o Composition Root CommonJS como composition root de produção até decisão formal contrária.
2. Definir contratos tipados (ports) no Kernel, sem duplicar a implementação de filesystem, credenciais ou runtime.
3. Criar adapters do Kernel para chamar os serviços CommonJS já existentes.
4. Garantir que cada domínio tenha uma única implementação efetiva e um único caminho de escrita/estado.
5. Migrar um domínio por vez somente após testes de contrato e integração equivalentes.
6. Manter feature flag e rollback durante cada migração.
7. Remover implementações legadas só quando não houver consumidor e a paridade tiver sido aprovada.

### 5.5 Fonte de verdade por domínio

| Domínio | Fonte de verdade recomendada agora | Papel dos demais componentes |
|---|---|---|
| Ciclo de vida Electron | `01-INTERFACE/main.js` | Não duplicar em Kernel |
| Composição de serviços | `createCompositionRoot()` CommonJS | Kernel recebe adapters/ports |
| IPC | Handlers no Main + allowlist no Preload | Renderer não é autoridade |
| Grants de pasta | `FolderAccessManager` CommonJS | Gerencia concessões do usuário |
| Validação física/lexical | `AccessPolicy` CommonJS | Única política usada por todos os caminhos de arquivo |
| Workspace por conversa | `WorkspaceSession` CommonJS | Resolve raiz/contexto ativo |
| Leitura de ferramentas | `ToolBroker` CommonJS + MCP Host | Não duplicar caminho MCP |
| Escrita de arquivos | `WriteService` CommonJS | Único executor de gravação do produto |
| Exposição/roteamento de ferramentas | `McpGateway` CommonJS | Mantém allowlist e encaminha ao Broker |
| Servidor MCP filesystem | `McpHost`/broker CommonJS | Processo filho isolado |
| Agentes executáveis | `AgentRegistry` CommonJS | `AgentDiscovery` só informa descobertas |
| Modelos GGUF locais | `ModelCatalog` CommonJS | `LocalRuntimeController` aplica seleção/execução |
| Runtime local | `LocalRuntimeController` + `LocalServerSupervisor` | Único estado de vida do llama-server |
| Provedor remoto e credenciais | `CloudProviderService` CommonJS | Fonte de verdade atual para NVIDIA NIM, consentimento e credenciais |
| Roteamento legado | Nenhum papel autoritativo | `ModelRouter` fica inativo até refatoração/injeção de dependências |
| Registry futuro de provedores | `ModelProviderRegistry` somente após adapter | Catálogo de implementações, não vault nem runtime transacional |
| Plugins | Kernel TypeScript | Proprietário de manifests/extension points; não de permissões OS |
| Memória/contexto | `ProjectMemory` + `ContextBroker` CommonJS | Kernel não deve duplicar os dados |

### 5.6 ModelRouter

`05-APLICACAO/services/model-router.cjs` contém caminhos absolutos `D:\ORION IA` para provedores, preferências e modelos. Não aparece entre os imports do Composition Root atual.

A seleção local efetiva é feita pelo ModelCatalog e a seleção remota pelo CloudProviderService/Main. Portanto, o ModelRouter não deve ser designado autoridade enquanto continuar dependente de caminhos fixos e sem integração com o runtime atual.

Destino recomendado: manter fora do caminho de produção e, em fase própria, convertê-lo em decisão pura baseada em catálogos/portas injetados, sem ler credenciais nem caminhos absolutos diretamente.

---

## 6. Especificação técnica de integração do editor profissional

### 6.1 Princípio inviolável

**Renderer não grava arquivos diretamente.** Toda gravação passa por Main → validação de autorização → WriteService. Agentes e plugins usam o mesmo caminho. Não haverá `fs.writeFile()` no renderer, no Kernel plugin ou em ferramentas paralelas para editar o workspace.

### 6.2 Componentes propostos

| Componente | Processo | Responsabilidade |
|---|---|---|
| `EditorWorkspaceController` | Renderer | Tabs, foco, comandos e ciclo de vida dos documentos |
| `DocumentBufferStore` | Renderer | Conteúdo em memória, dirty state, undo/redo e revisões |
| `EditorDocumentService` | Main | Abrir/ler/validar documento e executar save via WriteService |
| `EditorSearchService` | Main | Busca textual limitada ao workspace autorizado |
| `LanguageServerHost` | Main | Iniciar LSP por executável permitido e perfil de processo |
| `EditorDiagnosticsService` | Main/Renderer | Converter diagnósticos LSP em markers no editor |
| `EditorFormatService` | Main/Renderer | Aplicar text edits em buffer, não gravar diretamente |
| `EditorGitService` | Main | Operações Git permitidas com argumentos validados, `shell:false` |
| `EditorDiffController` | Renderer | Diff buffer/base e diff Git, com revisão antes de aplicar |
| `AgentPatchService` | Main | Converter propostas de agentes em operações auditáveis no WriteService |

O renderer atual é JavaScript convencional, não React. O editor deve inicialmente integrar-se à shell PRO sem reescrever a interface inteira. Monaco é uma opção adequada para experiência IDE; CodeMirror 6 deve ser comparado em ADR por tamanho, acessibilidade, extensões e custo LSP. Nenhum dos dois está declarado como dependência da aplicação Electron atual.

### 6.3 Modelo de documento/buffer

Cada caminho canônico aberto corresponde a um único buffer de documento, mesmo que apareça em mais de uma aba/visualização.

Contrato conceitual:

```ts
interface EditorDocument {
  documentId: string;
  projectId: string;
  conversationId: string;
  relativePath: string;
  languageId: string;
  encoding: string;
  lineEnding: 'LF' | 'CRLF';
  baseHash: string;
  baseContent: string;
  currentContent: string;
  revision: number;
  dirty: boolean;
}
```

O buffer conserva `baseHash` e `baseContent` da última leitura/salvamento confirmado. O conteúdo do buffer é fonte de verdade apenas para a edição ainda não salva; o disco continua sendo autoridade do conteúdo persistido.

### 6.4 Abas e ciclo de vida

- Abrir arquivo por árvore ou busca.
- Reutilizar buffer já aberto para o mesmo caminho canônico.
- Suportar múltiplas abas e grupos de editor.
- Indicador `dirty` por documento.
- Prompt ao fechar aba, trocar projeto ou encerrar com alterações não salvas.
- Restaurar lista de abas apenas se projeto e permissões continuarem válidos.
- Nunca restaurar uma permissão de escrita apenas porque uma aba foi reaberta.

### 6.5 Undo/redo

Undo/redo é local ao buffer e baseado em transações do editor. Não escreve no disco. Um save confirmado move o baseline persistido; o histórico de edição pode ser mantido para undo local, respeitando limite de memória.

### 6.6 Abertura segura

1. Renderer envia `projectId`, `conversationId` e caminho relativo.
2. Main valida origem IPC, projeto e correspondência de WorkspaceSession.
3. AccessPolicy resolve/canonicaliza caminho e valida confinamento físico.
4. Main rejeita conteúdo binário, excessivamente grande ou classificado como sensível.
5. Main lê conteúdo e calcula SHA-256, tamanho, encoding e line endings.
6. Preload devolve ao renderer somente os dados do documento.

### 6.7 Salvamento seguro

Contrato conceptual:

```ts
interface SaveDocumentRequest {
  documentId: string;
  projectId: string;
  conversationId: string;
  relativePath: string;
  content: string;
  expectedHash: string;
}
```

Fluxo obrigatório:

1. Renderer solicita save e desabilita ações duplicadas no documento.
2. Main valida janela/frame, projeto, conversa, caminho e autorização `write`.
3. Main resolve caminho físico por AccessPolicy/WorkspaceSession.
4. Para documento existente, Main chama `WriteService.editFile()` com `expectedHash`.
5. Para arquivo novo, Main chama `WriteService.createFile()`; arquivo que já existe resulta em conflito, nunca em sobrescrita silenciosa.
6. WriteService realiza backup, escrita temporária/atômica dentro dos seus contratos, verificação e auditoria.
7. Main retorna novo hash, `auditId`, resultado e status de commit.
8. Renderer só limpa `dirty` quando recebe confirmação real de `ok:true` e commit confirmado.

Não haverá autosave direto no disco. Autosave futuro, caso aprovado, continuará usando esse mesmo protocolo e não poderá elevar permissões.

### 6.8 Conflitos e concorrência

- `expectedHash` sempre é o hash do último baseline salvo/lido.
- `CONCURRENT_CHANGE` não deve virar retry automático com hash atualizado.
- Main relê a versão atual e devolve conteúdo externo e hash novo ao renderer.
- UI oferece diff de três vias: base, buffer do usuário/agente e disco atual.
- O usuário decide aceitar a versão externa, manter alterações locais, ou resolver manualmente.
- Depois de resolver, o buffer adota o hash da versão externa como novo baseline e tenta novo save.
- Não existe last-write-wins.
- O lock atual do WriteService serializa no processo; concorrência entre processos exige validação adicional e teste específico.

### 6.9 Busca e substituição

- Busca em arquivos dentro do workspace ativo, respeitando limites de tamanho e filtros de segredos.
- Busca primeiro é somente leitura.
- Substituição gera prévia por arquivo, contagem de ocorrências e diff.
- Aplicação requer confirmação do usuário.
- Cada arquivo é gravado individualmente pelo WriteService com seu `expectedHash`.
- Falha parcial deve listar arquivos gravados e não gravados; nunca declarar sucesso global quando apenas parte foi aplicada.

### 6.10 Símbolos, diagnósticos e formatação

- LSP é a fonte primária para definições, referências, hover, rename e diagnostics semânticos.
- CodeIntelligence atual pode ser fallback lexical, não substituto silencioso de um LSP.
- Servidores LSP são executáveis permitidos no ToolManager/registro, sem shell arbitrário.
- Cada LSP recebe apenas workspace e ambiente mínimos necessários.
- Diagnósticos são associados a URI/caminho dentro do workspace validado.
- Formatação retorna text edits para o buffer; o usuário salva pelo fluxo normal.
- A interface deve distinguir diagnostics desatualizados de diagnostics da revisão atual do buffer.

### 6.11 Diff e Git

Separar três noções:

1. Diff `baseContent` versus buffer ainda não salvo.
2. Diff buffer salvo versus conteúdo atual no disco.
3. Diff de working tree/index/commit via Git.

Git deve ser serviço do Main, com executável validado, `shell:false`, argumentos por operação e `cwd` na raiz autorizada. Status e diff podem começar read-only. `add`, `commit`, branch switching e operações destrutivas exigem fluxo explícito, preview e confirmação. O painel Git não deve executar uma linha de comando arbitrária digitada no renderer.

### 6.12 Integração com agentes

- Agente lê pelo ToolBroker/AccessPolicy.
- Agente propõe patch/diff com arquivo, hash base e conteúdo/edições.
- Main valida a proposta e o escopo.
- Renderer apresenta diff e autoria do agente.
- Usuário aprova a operação de escrita conforme política.
- WriteService executa e audita.
- Resultado, hashes e audit ID retornam ao contexto do agente.

O agente nunca recebe uma API de escrita direta fora do ToolBroker/WriteService.

### 6.13 Critérios técnicos de aceitação do editor

- Abrir e visualizar arquivo dentro do workspace autorizado.
- Recusar caminho fora da raiz, symlink/junction não permitido, arquivo binário e conteúdo sensível.
- Duas abas para o mesmo caminho não criam buffers divergentes.
- Dirty state correto após digitação, undo/redo e save.
- Fechar aba dirty exige decisão explícita.
- Save com permissão somente leitura é negado no Main.
- Save sem `expectedHash` válido é negado.
- Save concorrente resulta em conflito, sem sobrescrever alterações externas.
- Backup e audit ID são confirmados para save bem-sucedido.
- Falha de auditoria nunca é mostrada como save confirmado.
- Busca e replace permanecem dentro do workspace autorizado.
- Formatação e LSP modificam buffers, não o disco.
- Patch de agente passa pela mesma autorização e WriteService.
- Nenhuma API de `fs`/IPC bruto fica exposta ao renderer.
- E2E testa Electron real com diretório temporário e perfil isolado.

---

## 7. Dependências e riscos para a próxima fase

| Item | Dependência/risco | Mitigação proposta |
|---|---|---|
| Checkout local | HEAD e alterações desconhecidos | Captura read-only antes de sincronizar |
| Node/PNPM | Versões efetivas desconhecidas | Conferir `node --version` e `pnpm --version` |
| safeStorage | Testes atuais usam mock | Harness Electron com perfil temporário e duas execuções |
| Acesso filesystem | Junction/reparse e TOCTOU | Testes reais Windows e fixtures temporárias |
| WriteService | Lock somente em processo | Testes de concorrência e revalidação no commit |
| Kernel TS ToolBroker | Escrita/deleção direta | Não integrar como autoridade de escrita |
| Kernel TS FolderAccessManager | Estado em memória | Persistência/auditoria antes de considerar migração |
| Kernel TS MCP | spawn e ambiente sem mesma allowlist atual | Adapter via host seguro ou hardening testado |
| ModelProviderRegistry | Estado/provider config em memória | Adapter para vault, consentimento e runtime transaction |
| ModelRouter | Caminhos absolutos D: | Manter fora do runtime até injeção de dependências |
| Editor | Nenhum editor direto existente | ADR do editor + desenho de IPC/buffer/save |
| Linguagens | LSPs externos e versões | Tool registry, checksums, instalação/provisionamento documentado |
| Git | Git portátil no registro, sem painel | GitService com operações allowlisted |
| Agentes | Vários mecanismos de orquestração | AgentRegistry único; orquestração plugável por adapter |
| CI | Sem workflow ativo encontrado | CI após definição do ambiente suportado |

---

## 8. Sequência recomendada

### R01-A — Evidência local e homologação (pré-condição)

1. Rodar script de coleta no checkout alvo.
2. Conferir branch, HEAD, status, remotes e divergência sem fetch.
3. Confirmar Node `>=24.2` e PNPM `12.16.1`.
4. Executar as duas suítes exatamente como solicitadas.
5. Preservar os logs completos e exit codes.
6. Executar smoke test Electron/safeStorage real com perfil temporário.
7. Testar revogação de FolderAccessManager, junctions, WriteService e IPC no Windows.

### R02 — ADR de consolidação arquitetural

1. Aprovar a alternativa de strangler/adapters.
2. Formalizar as fontes de verdade da seção 5.5.
3. Definir contratos tipados e suites de conformidade.
4. Definir limites de permissão do Plugin SDK e lifecycle.
5. Definir estratégia de feature flags e rollback por domínio.
6. Resolver os scripts PNPM para pacotes que de fato existem ou documentar o Electron NPM independente.

### R03 — Shell do editor e buffers (sem escrita inicial)

1. Escolher engine por ADR.
2. Construir abas, buffers, dirty state, undo/redo.
3. Integrar árvore e abertura segura em modo leitura.
4. Testar estado documental, recuperação de UI e fechamento de abas.

### R04 — Salvamento seguro

1. Adicionar contratos IPC específicos no Main/Preload.
2. Expor concessão explícita de `write` por pasta, com confirmação nativa no Main.
3. Integrar exclusivamente ao WriteService.
4. Validar hashes, backups, auditoria e conflitos.
5. Integrar patch de agentes sob preview/aprovação.

### R05 — Inteligência de editor

1. LSP Host restrito.
2. Símbolos, referências e diagnostics.
3. Formatação e rename como text edits no buffer.
4. Busca/substituição por workspace com preview.

### R06 — Diff e Git

1. Diff buffer/base e disco.
2. Git status/diff read-only.
3. Stage/commit/branch sob política e confirmação.
4. Testes E2E de conflitos e recuperação.

Nenhuma dessas fases foi iniciada na R01.

---

## 9. Critérios objetivos para aceitar a próxima fase

A fase de consolidação/implementação só deve ser liberada quando:

1. O checkout local estiver identificado e sua divergência da `main` estiver documentada.
2. Alterações locais e não rastreadas tiverem sido preservadas e listadas.
3. Node e PNPM efetivos estiverem registrados.
4. As duas suítes forem executadas no checkout correto, com 21 casos identificados, logs integrais e exit codes.
5. Nenhum teste for declarado aprovado sem resultado real.
6. safeStorage real passar por criptografia/descriptografia persistente entre duas execuções Electron com perfil temporário.
7. Rotação, falha de persistência, revogação, rollback e encerramento forem validados no runtime real, sem credenciais de provedor externo.
8. Caminhos traversal, symlink, junction/reparse e workspace cruzado forem testados no Windows.
9. WriteService demonstrar conflito concorrente, backup, hash, auditoria e recuperação em IO real.
10. A fonte de verdade por domínio e o plano de adapters forem aprovados pelo Diretor Técnico.
11. O Kernel TypeScript não executar escrita, deleção ou provider runtime paralelo até atingir paridade formal.
12. A especificação do editor e seu contrato de salvamento estiverem aprovados.
13. A auditoria independente do agente revisor estiver recebida e divergências respondidas.

---

## 10. Comunicação entre agentes e encerramento

O ambiente desta conversa não disponibiliza acesso às sessões locais OpenCode nem ao plugin de comunicação entre sessões. Portanto:

- O relatório não foi enviado automaticamente ao agente revisor.
- Não foi recebida revisão independente.
- Não foram conciliadas divergências entre agentes.
- A rodada não pode ser declarada encerrada segundo a condição 8 da ordem.

Foi preparado um pedido de revisão copiável para a sessão do revisor. O relatório e o script de coleta devem ser entregues ao revisor junto com a saída real do script e os logs das duas suítes.

### Status final R01

**RELATÓRIO DOCUMENTAL ENTREGUE; HOMOLOGAÇÃO LOCAL E REVISÃO INDEPENDENTE PENDENTES.**

Nenhum código, configuração ou arquivo do repositório foi alterado por esta auditoria. Não houve instalação de dependências, build, commit, push, merge, exclusão ou descarte de alterações.

A próxima atividade autorizável é somente a coleta do checkout local e a homologação prescrita. A implementação do editor e a consolidação efetiva permanecem aguardando aprovação posterior.

---

## 11. Referências principais

- Repositório: https://github.com/superbenga123-lab/-ORION-IA
- HEAD atual: https://github.com/superbenga123-lab/-ORION-IA/commit/5c9f466a7e1cf3983c4fc06d5648c6e707e60ca1
- PR #3: https://github.com/superbenga123-lab/-ORION-IA/pull/3
- Status do projeto: https://github.com/superbenga123-lab/-ORION-IA/blob/main/docs/PROJECT-STATUS.md
- Composition Root: https://github.com/superbenga123-lab/-ORION-IA/blob/main/05-APLICACAO/services/nucleo/composition.cjs
- AccessPolicy CommonJS: https://github.com/superbenga123-lab/-ORION-IA/blob/main/05-APLICACAO/services/access-policy.cjs
- FolderAccessManager CommonJS: https://github.com/superbenga123-lab/-ORION-IA/blob/main/05-APLICACAO/services/folder-access-manager.cjs
- WorkspaceSession: https://github.com/superbenga123-lab/-ORION-IA/blob/main/05-APLICACAO/services/workspace-session.cjs
- WriteService: https://github.com/superbenga123-lab/-ORION-IA/blob/main/05-APLICACAO/services/write-service.cjs
- ToolBroker CommonJS: https://github.com/superbenga123-lab/-ORION-IA/blob/main/05-APLICACAO/services/tool-broker.cjs
- CloudProviderService: https://github.com/superbenga123-lab/-ORION-IA/blob/main/05-APLICACAO/services/cloud-provider-service.cjs
- Kernel TS: https://github.com/superbenga123-lab/-ORION-IA/blob/main/packages/kernel/src/main/kernel.ts
- Kernel Core ToolBroker TS: https://github.com/superbenga123-lab/-ORION-IA/blob/main/plugins/kernel-core/src/main/tool-broker.ts
- Kernel Core AccessPolicy TS: https://github.com/superbenga123-lab/-ORION-IA/blob/main/plugins/kernel-core/src/main/access-policy.ts
- Kernel Core MCP Gateway TS: https://github.com/superbenga123-lab/-ORION-IA/blob/main/plugins/kernel-core/src/main/mcp-gateway.ts
- pnpm lockfile format: https://pnpm.io/lockfile-format