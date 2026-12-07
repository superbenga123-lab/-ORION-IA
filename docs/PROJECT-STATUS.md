# ORION IA — Status consolidado da missão Media Core

**Atualização:** 2026-12-06 UTC  
**Branch principal observada:** main  
**HEAD de main usado como base desta missão:** d85fbf7fdb8d8463f60e559fffe460ed78a13c0d  
**Branch documental:** docs/media-core-reverse-engineering-20261206  
**HEAD da branch na abertura da PR:** 993cb2964a929103be220836d0663c5d56d5a281 (o commit de atualização deste status vem depois e será o topo da mesma branch).  
**Pull Request:** #10 aberta — https://github.com/superbenga123-lab/-ORION-IA/pull/10 — estado OPEN, sem merge.  
**Natureza:** pesquisa pública, engenharia reversa funcional de produto, análise estática do repositório e arquitetura documental.  
**Código de execução:** NÃO ALTERADO. **Dependências/configuração/instalador:** NÃO ALTERADOS. **Merge:** NÃO REALIZADO.

## Estado da missão — documentação concluída em preparação para PR

### Escopo e entregas nesta branch
- docs/engenharia-reversa/BUZZY-ENGENHARIA-REVERSA-FUNCIONAL.md
- docs/engenharia-reversa/MUSICCREATOR-ENGENHARIA-REVERSA-FUNCIONAL.md
- docs/engenharia-reversa/MATRIZ-COMPARATIVA-DE-REFERENCIAS.md
- docs/ARQUITETURA-MEDIA-CORE.md
- docs/ARQUITETURA-GERACAO-MUSICAL.md
- docs/ARQUITETURA-GERACAO-AUDIOVISUAL.md
- docs/PLANO-DE-ADAPTACAO-MIGRACAO-INCREMENTAL.md
- docs/ARQUITETURA-TECNICA-CONSOLIDADA-GERACAO-MUSICAL-AUDIOVISUAL.md (convertido em índice e ponto de entrada; especificação detalhada distribuída nos documentos acima)
- docs/PROJECT-STATUS.md (este registro e histórico abaixo preservado)

### Baseline e arquitetura observados
- Aplicação Electron 0.2.9 / Electron 45.4.1 no manifesto ativo.
- Main/Preload CommonJS, Renderer PRO e Composition Root em 05-APLICACAO/services/nucleo/composition.cjs.
- Serviços atuais reutilizáveis: ChatService, CloudProviderService para modelos de chat, JsonStore, HistoryStore, ProjectMemory, ProjectExecutionManager, controles de acesso e ProjectTrashService.
- A árvore ativa não apresenta serviços especializados de geração musical/audiovisual, fila de jobs de mídia, timeline ou renderização de mídia.
- AttachmentService atual aceita documentos e imagens, não MP3/WAV/MP4/MOV no fluxo de anexos do chat.
- Não foram identificados canais orion:media:* no Main/Preload atuais.
- ProjectTrashService deve ser integrado, não duplicado.
- ProjectExecutionManager não deve ser tratado como fila de jobs assíncronos de provedor.

### REA e Hydra
**REA:** o usuário escolheu SIM para esta missão. A integração MCP/CLI executável da REA não foi exposta no contexto de ferramentas desta sessão do ChatGPT. Estado: REA_INDISPONIVEL. A ferramenta não foi executada e não houve instalação, download, registro ou configuração.
**Hydra:** nenhum plugin/ferramenta Hydra foi exposto na sessão. Estado: HYDRA_NAO_DISPONIVEL. Nenhuma instalação ou configuração tentada.
A pesquisa e análise prosseguiram com repositório GitHub conectado e fontes públicas oficiais.

### Limitações e validação
- Auditoria do repositório: estática, baseada nos arquivos e árvore do GitHub na referência indicada.
- Sites externos: páginas públicas e documentação; nenhuma área autenticada foi acessada.
- APIs pagas: nenhuma chamada de geração realizada; nenhum crédito consumido; nenhuma credencial lida.
- PC/ambiente Windows do usuário: não acessado; presença/versão local de FFmpeg/FFprobe, GPU e dependências permanece DESCONHECIDA.
- Testes de software: NOT RUN. Esta branch é documental; não foram executados testes locais, Electron, build, Playwright ou render.
- Verificação documental final: pendente de re-fetch dos arquivos remotos e comparação do diff antes da criação da PR.

### Próxima etapa
A PR #10 está aberta para revisão humana em main. Nenhum merge foi feito. Após revisão, eventuais comentários devem ser tratados em commits adicionais na mesma branch, com nova conferência do diff e dos arquivos remotos.

---

# Registro de status anterior — preservado
O conteúdo abaixo foi mantido como histórico a partir da versão anterior de docs/PROJECT-STATUS.md. HEADs, status de PRs, prioridade e REIA OFF pertencem à rodada histórica, não substituem o estado da missão Media Core acima.

---

**Atualização:** 2026-12-05 UTC  
**HEAD-base R02:** `54c37228edba4da8e78ffaa5fd8b3d1953492cc1`.  
**PR #7:** aberta, não mesclada; HEAD `4ea0a36aa2c3ff722cc9842a5d14ba146f40d9a2`; Codex review concluída sem apontamentos maiores no commit revisado.  
**PR #8:** aberta, não mesclada; branch `work/interface-stabilization-before-windows`; HEAD `732cd447e6a47c006dab939259bd213633920c0c`.  
**REIA:** DESATIVADA.

## Prioridade vigente — interface antes do Windows

A validação Windows é a última etapa. Antes dela, a aplicação Electron deve ser executada no ambiente disponível, a shell ativa deve ser inspecionada tela por tela, os fluxos independentes do ambiente físico devem ser testados, defeitos devem ser corrigidos e revalidados, e uma revisão independente deve aprovar as evidências.

**Runtime estático identificado:** `01-INTERFACE/package.json` → `main.js`; Main em `01-INTERFACE/main.js`; Preload em `01-INTERFACE/preload.js`; HTML em `01-INTERFACE/index.html`; scripts ativos da shell PRO: `src/renderer/plan-preview.js` e `src/renderer/pro-shell.js`. Os arquivos de UI antiga/P0 não são o runtime ativo.

**Estado comprovado nesta publicação:** somente inspeção estática do repositório. Electron launch, Preview, screenshots, interação, Playwright, testes funcionais e correções de código permanecem **NOT RUN**. O ambiente GitHub usado para esta publicação não expõe desktop gráfico nem uma janela Electron; não serão inventadas evidências.

**Próximo passo:** OT-UI-01 — preflight do ambiente executor e verificação de Preview Electron real. Windows, servidor local, instalação, safeStorage/DPAPI, credenciais/provedores e GPU/hardware permanecem bloqueados até o gate de saída pré-Windows.

**Ordem e protocolo:** `docs/validacao-interface/ORDEM-ESTABILIZACAO-ANTES-WINDOWS.md`.

**Proteções:** sem merge/auto-merge/fechamento de PR; sem comandos Git destrutivos; sem exclusão de dados/backups/modelos/credenciais; sem substituição do Electron por web; sem ativar arquitetura alternativa; REIA OFF.

---

## Histórico preservado

O registro abaixo foi mantido literalmente a partir do conteúdo de `docs/PROJECT-STATUS.md` no HEAD-base R02 `54c37228edba4da8e78ffaa5fd8b3d1953492cc1`. Seus HEADs, estados e próximos gates correspondem às rodadas históricas; não devem ser tratados como estado atual.

---

# ORION IA — Status do Projeto

**Atualização documental:** 2026-12-05 UTC  
**HEAD atual de main verificado nesta correção:** `409a751c7a802d72ca2e4fd52d7fe52d036c111d` (merge da PR #5).  
**HEAD-base da auditoria estática R02:** `ddd247387218655ea1014d24bfcf4ef16c2324e7` (histórico).  
**Branch/HEAD que originou a PR #5:** `docs/audit-r02-full-project` / `d966897b2578c8c6ac26a294d24dd598505a4e3a`.  
**REIA:** DESATIVADA. **Implementação do produto:** NÃO AUTORIZADA.

## 1. Histórico R00

A ordem técnica R00 foi recuperada do texto enviado na conversa. Ela é uma ordem de trabalho, não um relatório final. Não foi localizado um relatório R00 autônomo integral; nenhum relatório foi reconstruído como se fosse original.

## 2. Histórico R01

- Relatório técnico R01, revisão do script e coletor Windows foram recuperados/documentados.
- A PR #4 foi integrada à `main` pelo commit `ddd247387218655ea1014d24bfcf4ef16c2324e7` em 2026-12-05T01:57:48Z.
- As 21 execuções reais e a homologação Windows/DPAPI/safeStorage permaneceram pendentes; resultados anteriores citados no histórico não são reexecuções R02.

## 3. Estado atual R02

**Situação:** auditoria estática documental com parecer preliminar **APROVADO COM RESSALVAS — DOCUMENTAÇÃO**, informado pelo responsável. Isso não equivale a homologação funcional, segurança dinâmica ou aprovação operacional.

### Referências Git sem ambiguidade

- `main` no momento desta correção: `409a751c7a802d72ca2e4fd52d7fe52d036c111d`.
- PR #5 foi mesclada em 2026-12-05T02:29:55Z; o commit de merge é `409a751c7a802d72ca2e4fd52d7fe52d036c111d`; o PR está `closed / merged`.
- HEAD-base examinado pela auditoria R02: `ddd247387218655ea1014d24bfcf4ef16c2324e7` (não é o HEAD atual).
- HEAD final da branch original R02: `d966897b2578c8c6ac26a294d24dd598505a4e3a`.
- A correção documental atual está em branch própria `docs/r02-integrity-windows-plan-20261205`, criada a partir de `409a751c7a802d72ca2e4fd52d7fe52d036c111d`. A PR #5 não foi revertida nem alterada por esta correção.

### Conclusões estáticas preservadas

- O runtime Electron ativo examinado é CommonJS (Main/Preload/Composition Root CJS).
- O Kernel TypeScript continua como arquitetura de plugin; integração no boot ativo não foi confirmada.
- O caminho TS tem diferenças de segurança em relação ao CJS; não ativar sem paridade comprovada.
- Não foi identificado editor profissional com buffer editável/save/LSP/refactor; preview/diff não equivalem a editor.
- llama-server está configurado em CPU-only nesta configuração, com `--n-gpu-layers 0`.
- NVIDIA NIM é integração remota, não evidência de GPU local.
- Existem provedores registrados adicionais que não são expostos na UI/Main examinada.
- 31 casos foram identificados estaticamente em quatro arquivos; nenhum foi executado na R02.

### Artefatos R02

- `docs/auditorias/R02/00-RESUMO-EXECUTIVO.md`
- `docs/auditorias/R02/01-ESCOPO-METODO-LIMITACOES.md`
- `docs/auditorias/R02/02-INVENTARIO-ARQUIVOS.tsv`
- `docs/auditorias/R02/02-RELATORIO-TECNICO.md`
- `docs/auditorias/R02/03-MAPA-ARQUITETURA-E-FLUXOS.md`
- `docs/auditorias/R02/04-MAPA-INTERFACE-E-FUNCIONALIDADES.md`
- `docs/auditorias/R02/05-DIAGNOSTICO-SERVIDOR-LOCAL.md`
- `docs/auditorias/R02/06-MATRIZ-PROVEDORES-E-INTEGRACOES.md`
- `docs/auditorias/R02/07-DIAGNOSTICO-NVIDIA-GPU-NVIDIAMIN.md`
- `docs/auditorias/R02/08-MATRIZ-SEGURANCA-E-RISCOS.md`
- `docs/auditorias/R02/09-MATRIZ-TESTES-E-LIMITACOES.md`
- `docs/auditorias/R02/10-PLANO-TECNICO.md`
- `docs/auditorias/R02/11-INTEGRIDADE-SHA256.md`
- `docs/auditorias/R02/12-PLANO-VALIDACAO-WINDOWS.md`

## 4. Pendências que continuam abertas

1. Checkout Windows não acessado: branch, HEAD, status completo, remotes, alterações locais, ignored, versões, binários, modelo e configuração efetiva são desconhecidos.
2. Nenhum dos 31 casos da R02 foi executado; não há logs nem exit codes R02.
3. Health/PID/bind/porta, subprocessos MCP, instalação e estado real do llama-server não foram verificados.
4. GPU NVIDIA, driver, CUDA, VRAM e compatibilidade de hardware permanecem desconhecidos.
5. Provedores externos, safeStorage/DPAPI real, instalação e E2E não foram homologados.
6. A revisão independente da nova correção documental permanece pendente.

## 5. Próximos gates autorizados

1. Revisar de forma independente os documentos desta correção na PR própria.
2. Somente após autorização explícita, executar a coleta Windows de leitura definida em `12-PLANO-VALIDACAO-WINDOWS.md`; não iniciar serviços nem enviar requests sem as condições de autenticação previstas.
3. Somente após analisar a coleta e receber autorização própria, executar os 21 testes CJS e os 6 testes TS que usam mocks, sem instalar dependências. Os quatro E2E não são liberados pelo plano atual.
4. Operações com provedores pagos/credenciais, safeStorage/DPAPI real, GPU, instalação, build, start/stop de processos, modelo real e E2E exigem autorização específica.
5. Não alterar código do produto, dependências, drivers, CUDA, modelos, binários, credenciais ou instalador. Não fazer merge automático. Não iniciar R03. Não ativar REIA.

## Arquivo histórico preservado

O registro anterior de `docs/PROJECT-STATUS.md` foi preservado integralmente abaixo como histórico. Referências de branch, commit, testes e fases nele registradas correspondem às datas/estados originais e não devem ser interpretadas como o HEAD ou estado operacional atual.

---

# ORION IA — Status do Projeto

Última atualização: 2026-12-04

## Estado atual — ciclo de vida de credenciais e rollback local/nuvem

Verificado em 2026-12-04. O PR [#3](https://github.com/superbenga123-lab/-ORION-IA/pull/3), originado da branch `security/cloud-credential-lifecycle-20261204`, foi integrado à `main` pelo commit de merge `a86afc093b0c1d42606475b51578c20be0abef8a`. A branch de trabalho contém o commit `9f69d062f26823df46a85e992d273fbf14a4025d`.

- `CloudProviderService.saveProvider()` valida a credencial candidata sem modificar o estado de autenticação efetivo, persiste antes de atualizar `sessionKeys` e revoga autorizações antigas após uma rotação confirmada.
- A remoção do provedor persiste primeiro e só depois limpa credencial em memória, autenticação, autorizações e consentimento histórico daquele provedor.
- `revokeRemoteAuthorization()` remove entradas do Map; `dispose()` limpa os mapas e chaves em memória.
- `cloud-provider-transition.cjs` coordena retorno local em duas fases: preserva a autorização somente durante a janela de rollback e revoga após confirmar o runtime local. A restauração remota continua exigindo autorização válida da sessão atual.
- Mensagens de erro do serviço e da camada principal mascaram chaves conhecidas inclusive quando aparecem sem o prefixo `Bearer`. Falhas de descriptografia são registradas sem copiar a mensagem interna do backend.
- A suíte `05-APLICACAO/tests/cloud-provider-lifecycle-security.test.cjs` contém 14 cenários direcionados.
- A regressão `05-APLICACAO/tests/local-first-session-consent.test.cjs` contém 7 cenários da etapa F1.

**Validação automatizada pós-merge: PENDENTE.**

- Nesta verificação, não foi possível executar nenhum dos 21 testes: o ambiente disponível não tem checkout Git do repositório e oferece somente Node `v22.16.0`.
- O `package.json` da `main` declara `"engines": { "node": ">=24.2" }`; portanto, Node 22 não atende ao requisito do projeto.
- Nenhum arquivo `cloud-provider-security-test.log` ou `local-first-session-consent-test.log` foi produzido nesta sessão. Não há códigos de saída de execução para registrar.
- As consultas ao GitHub Actions e aos status checks não retornaram execuções ou verificações para o commit de merge `a86afc0`.
- O histórico da etapa F1 abaixo registra uma execução anterior de 7/7 testes. Esse registro é histórico; não representa uma reexecução no commit de merge `a86afc0` nem substitui os logs solicitados para esta validação pós-merge.

**Pendências para validação no Windows:**

1. Em checkout da `main`, confirmar `git rev-parse HEAD` e verificar que o commit contém o merge `a86afc0`.
2. Usar Node `>=24.2` e executar as duas suítes com `node --test`, preservando as saídas em `cloud-provider-security-test.log` e `local-first-session-consent-test.log`, junto dos respectivos exit codes.
3. Se houver falhas, registrar o nome do teste, stack trace e diagnóstico antes de qualquer alteração.
4. Fazer smoke test da aplicação instalada no Windows com Electron e `safeStorage` real, verificando persistência, recuperação, fallback session-only, limpeza e rollback.
5. Verificar permissões e comportamento de arquivos em `%LOCALAPPDATA%\ORION IA\Installed`, sem expor credenciais reais nos logs.

Nenhuma alteração foi feita em `json-store.cjs` ou no comportamento do runtime local nesta etapa de documentação.

## Fase atual

Estabilização do núcleo (`plugins/kernel-core`) e implantação do processo permanente de versionamento e publicação no GitHub. Etapa F1 concluída: boot local-first e autorização remota por sessão.

## Funcionalidades concluídas

- Importação inicial do código-fonte e da documentação para o repositório oficial.
- Política de acesso a caminhos do `kernel-core` reforçada:
  - perfis de permissão;
  - bloqueio de caminhos UNC, device namespaces e alternate data streams;
  - verificação de reparse points/junctions;
  - validação deny-safe.
- Correção de erros de sintaxe no `mcp-gateway`.
- Correção dos erros de compilação do `kernel-core`:
  - exportação do tipo `PluginSDK` pelo pacote kernel;
  - tipagem do Node no `tsconfig`;
  - adequação ao contrato real de `defineCommand`;
  - correção de métodos/propriedades inexistentes e de shadowing no `tool-broker`.
- Encapsulamento de falhas de conexão do `OllamaClient`.
- Etapa F1 — boot local-first e autorização remota por sessão:
  - `LocalRuntimeController.startAtLaunch()` inicia exclusivamente o servidor local, nunca chama `enterCloudMode()` no boot.
  - `CloudProviderService` mantém autorização remota em memória, vinculada ao par provedor/modelo + sessão (ID, instante, validade), sem gravar concessão permanente em disco.
  - `selectProviderModel` recusa com `REMOTE_CONSENT_REQUIRED` quando não há autorização válida da sessão atual; `authorizeRemoteModel` concede apenas com `consent: true`.
  - `useLocalModel`, `removeProvider` e `dispose()` revogam a autorização remota.
  - `getActiveSummary`, `getActiveRuntime`, `getPanelState` e `getPublicState` diferenciam seleção persistida (`savedSelection`) da autorização operacional atual.
  - `orion:cloud:select` passa `consent: false` (exigindo confirmação explícita na sessão); o renderer PRO força `activeProviderId: 'local'` nas preferências iniciais e valida a autorização da sessão antes de ativar NVIDIA.
  - Sem fallback remoto automático em falhas do servidor local (`ChatService` permanece no runtime local).

## Alterações publicadas

Referência na `main`: `bf66b4d` (`Merge pull request #1 from superbenga123-lab/docs/versioning-policy`).

Commits recentes:

| Commit    | Descrição                                              |
| --------- | ------------------------------------------------------ |
| `bf66b4d` | Merge pull request #1 from superbenga123-lab/docs/versioning-policy |
| `391aa3f` | Encapsula falha de conexao do OllamaClient             |
| `c2b92d2` | Corrige erros de compilacao do plugin kernel-core      |
| `4514638` | Corrige fechamento de blocos em mcp-gateway            |
| `5364268` | Reforca a politica de acesso a caminhos no kernel-core |
| `5a549ca` | Importa codigo-fonte e documentacao do ORION IA        |

## Commit atual e branch

- Commit de referência na `main`: `bf66b4d`.
- Branch deste checkpoint: `security/local-first-session-consent` (não mergida na `main`).
- O SHA remoto deve ser confirmado com `git ls-remote origin` antes de qualquer afirmação de publicação.
- Alterações locais ainda não commitadas: `01-INTERFACE/main.js`, `01-INTERFACE/src/renderer/pro-shell.js`, `05-APLICACAO/services/cloud-provider-service.cjs`, `05-APLICACAO/services/local-runtime-controller.cjs`, `05-APLICACAO/services/nucleo/composition.cjs` e novo teste `05-APLICACAO/tests/local-first-session-consent.test.cjs`.

## Testes

Executados com sucesso na etapa de estabilização do `kernel-core`:

- `pnpm --filter @orion-ia/plugin-kernel-core exec tsc --noEmit`: 0 erros.
- `pnpm --filter @orion-ia/plugin-kernel-core exec tsc -b`: build concluído.
- `pnpm --filter @orion-ia/kernel exec tsc --noEmit`: 0 erros.
- `pnpm --filter @orion-ia/plugin-kernel-core test`: 6/6 testes passaram.
- Teste funcional isolado de `access-policy`: 15 casos passaram (leitura, escrita, exclusão, traversal, caminho relativo, ADS, device, UNC, `.ssh`, `.env`, nome reservado).

Testes executados na etapa F1 (foco `node --test`, sem APIs reais e sem envio de dados a empresas):

- `05-APLICACAO/tests/local-first-session-consent.test.cjs`: 7/7 passaram:
  1. estado remoto histórico não ativa nuvem no boot (inicia local);
  2. autorização antiga persistida não autoriza sessão atual;
  3. concessão autorizada persiste apenas a seleção, não autorização permanente;
  4. retorno ao local revoga autorização da sessão e exige nova concessão;
  5. falha do servidor local não chama provedor remoto (sem fallback);
  6. falha local permanece no runtime local;
  7. boot não contém ramo automático de nuvem e ignora preferência persistida.

Não executados / não aplicáveis:

- Suíte de testes do pacote `kernel`: não há arquivos de teste.
- Validação completa da aplicação em runtime (smoke test Electron) — depende de ambiente com Electron instalado; revisar após F1.

## Pendências

- `oxlint` ainda reporta erros pré-existentes de `no-explicit-any` e variável não utilizada em `model-provider.ts` e `model-provider-registry.ts`.
- Adicionar testes automatizados dedicados à política de acesso (incluindo junctions no Windows).
- Validar o fluxo de ativação de plugins e os comandos do `kernel-core` em runtime.
- Confirmar o processo de Pull Request no GitHub (o ambiente atual não possui `gh` nem token de API).
- Realizar o commit, push da branch `security/local-first-session-consent` e abertura de PR para `main` da etapa F1 (aguardando autorização de merge).
- Executar smoke test do Electron sem ativar provedores externos, quando o ambiente permitir.

## Próximos passos

1. Commit da etapa F1 na branch `security/local-first-session-consent`.
2. Push da branch e abertura de Pull Request para a `main`, sem fazer merge; aguardar revisão arquitetural.
3. Adicionar testes de regressão para `access-policy` e `tool-broker`.
4. Reduzir dívida de lint nos provedores de modelo.
5. Validar a aplicação real após as correções do kernel.
6. Não iniciar F2 automaticamente; aguardar revisão arquitetural da F1.

## Funcionalidades concluídas

- Importação inicial do código-fonte e da documentação para o repositório oficial.
- Política de acesso a caminhos do `kernel-core` reforçada:
  - perfis de permissão;
  - bloqueio de caminhos UNC, device namespaces e alternate data streams;
  - verificação de reparse points/junctions;
  - validação deny-safe.
- Correção de erros de sintaxe no `mcp-gateway`.
- Correção dos erros de compilação do `kernel-core`:
  - exportação do tipo `PluginSDK` pelo pacote kernel;
  - tipagem do Node no `tsconfig`;
  - adequação ao contrato real de `defineCommand`;
  - correção de métodos/propriedades inexistentes e de shadowing no `tool-broker`.
- Encapsulamento de falhas de conexão do `OllamaClient`.

## Alterações publicadas

Referência na `main`: `391aa3f` (`Encapsula falha de conexao do OllamaClient`).

Commits recentes:

| Commit    | Descrição                                              |
| --------- | ------------------------------------------------------ |
| `391aa3f` | Encapsula falha de conexao do OllamaClient             |
| `c2b92d2` | Corrige erros de compilacao do plugin kernel-core      |
| `4514638` | Corrige fechamento de blocos em mcp-gateway            |
| `5364268` | Reforca a politica de acesso a caminhos no kernel-core |
| `5a549ca` | Importa codigo-fonte e documentacao do ORION IA        |

## Commit atual e branch

- Commit de referência na `main`: `391aa3f`.
- Branch deste checkpoint: `docs/versioning-policy`.
- O SHA remoto deve ser confirmado com `git ls-remote origin` antes de qualquer afirmação de publicação.

## Testes

Executados com sucesso na etapa de estabilização do `kernel-core`:

- `pnpm --filter @orion-ia/plugin-kernel-core exec tsc --noEmit`: 0 erros.
- `pnpm --filter @orion-ia/plugin-kernel-core exec tsc -b`: build concluído.
- `pnpm --filter @orion-ia/kernel exec tsc --noEmit`: 0 erros.
- `pnpm --filter @orion-ia/plugin-kernel-core test`: 6/6 testes passaram.
- Teste funcional isolado de `access-policy`: 15 casos passaram (leitura, escrita, exclusão, traversal, caminho relativo, ADS, device, UNC, `.ssh`, `.env`, nome reservado).

Não executados / não aplicáveis:

- Suíte de testes do pacote `kernel`: não há arquivos de teste.
- Validação completa da aplicação em runtime.

## Pendências

- `oxlint` ainda reporta erros pré-existentes de `no-explicit-any` e variável não utilizada em `model-provider.ts` e `model-provider-registry.ts`.
- Adicionar testes automatizados dedicados à política de acesso (incluindo junctions no Windows).
- Validar o fluxo de ativação de plugins e os comandos do `kernel-core` em runtime.
- Confirmar o processo de Pull Request no GitHub (o ambiente atual não possui `gh` nem token de API).

## Próximos passos

1. Abrir Pull Request da branch `docs/versioning-policy` para a `main` e aguardar autorização de merge.
2. Criar testes de regressão para `access-policy` e `tool-broker`.
3. Reduzir dívida de lint nos provedores de modelo.
4. Validar a aplicação real após as correções do kernel.


---

## Registro de recuperação documental R00/R01 — 2026-12-05

Esta seção foi acrescentada para registrar a recuperação documental do trabalho anterior. O histórico anterior deste arquivo foi preservado integralmente.

### Referências e estado verificado nesta recuperação

- Repositório remoto: `superbenga123-lab/-ORION-IA`.
- Branch padrão consultada: `main`.
- HEAD remoto consultado em 2026-12-05: `5c9f466a7e1cf3983c4fc06d5648c6e707e60ca1`.
- O checkout Windows local não foi acessado; branch, HEAD, status, alterações locais e commits locais permanecem desconhecidos.
- Não houve execução local dos 21 testes nesta recuperação.
- Não houve homologação de Electron `safeStorage`/DPAPI real nesta recuperação.
- Não houve revisão independente recebida do agente revisor.
- Não houve acesso às sessões OpenCode locais.

### Inventário dos materiais recuperados

| Material | Origem e estado |
|---|---|
| Ordem técnica R00 — consolidação e auditoria integral | Recuperada do texto colado no histórico desta conversa. É uma ordem, não um relatório de auditoria R00. |
| Relatório técnico R01 | Recuperado do artefato gerado na conversa. Contém estado remoto, inventário de 21 testes, análise de segurança, arquitetura proposta e especificação do editor. |
| Script R01 | Recuperado do artefato gerado na conversa. É a versão revisada com `-RunTests`, validação de repositório e logs detalhados; não foi executada nem validada sintaticamente no Windows. |
| Relatório de revisão do script R01 | Recuperado do artefato gerado na conversa. Registra alterações e limitações da revisão estática. |
| Complementação R01 separada | Não foi localizado um artefato original separado com esse nome; o conteúdo de complementação está incorporado ao relatório R01 e ao relatório de revisão do script. |
| Relatório consolidado R00 | Não foi recuperado um relatório R00 completo no histórico de arquivos desta conversa nem na árvore remota consultada. Não foi recriado como se fosse original. |
| Análise de autenticação separada | Não foi recuperado arquivo autônomo; as conclusões de autenticação/consentimento constam das seções 3 e 4 do relatório R01. |
| Especificação do editor separada | Não foi recuperado arquivo autônomo; a especificação está na seção 6 do relatório R01. |
| Decisão arquitetural separada para R01 | Não foi recuperado arquivo autônomo; a proposta está na seção 5 do relatório R01. O ADR-006 existente no projeto continua sendo uma decisão relacionada de propriedade de estado, não deve ser confundido com a proposta R01. |

### Estado das rodadas

- **R00:** ordem técnica recuperada; relatório final R00 não localizado. Estado de execução da auditoria R00 não comprovado por artefato autônomo recuperado nesta conversa.
- **R01:** relatório e script documental recuperados; auditoria estática remota documentada. Checkout local, 21 resultados reais, safeStorage Windows real e revisão independente permanecem pendentes.
- **Próxima etapa autorizada:** publicação documental em branch e revisão dos artefatos pelo Diretor Técnico. A coleta Windows permanece pendente de execução explícita do script revisado no checkout local.



---

## R02 — Auditoria ampla estática do repositório (2026-12-05)

**Estado:** PARCIAL / REVIEW REQUIRED. Implementação não autorizada. REIA desativada.

### Referência examinada

- Repositório remoto: `superbenga123-lab/-ORION-IA`.
- Branch base: `main`.
- HEAD examinado: `ddd247387218655ea1014d24bfcf4ef16c2324e7`.
- A PR #4 da R01 foi integrada à main nesse SHA em 2026-12-05T01:57:48Z.
- Árvore Git: 536 arquivos e 73 diretórios; a resposta recursiva não foi truncada.

### Artefatos R02

- `docs/auditorias/R02/00-RESUMO-EXECUTIVO.md`
- `docs/auditorias/R02/01-ESCOPO-METODO-LIMITACOES.md`
- `docs/auditorias/R02/02-INVENTARIO-ARQUIVOS.tsv`
- `docs/auditorias/R02/02-RELATORIO-TECNICO.md`
- `docs/auditorias/R02/03-MAPA-ARQUITETURA-E-FLUXOS.md`
- `docs/auditorias/R02/04-MAPA-INTERFACE-E-FUNCIONALIDADES.md`
- `docs/auditorias/R02/05-DIAGNOSTICO-SERVIDOR-LOCAL.md`
- `docs/auditorias/R02/06-MATRIZ-PROVEDORES-E-INTEGRACOES.md`
- `docs/auditorias/R02/07-DIAGNOSTICO-NVIDIA-GPU-NVIDIAMIN.md`
- `docs/auditorias/R02/08-MATRIZ-SEGURANCA-E-RISCOS.md`
- `docs/auditorias/R02/09-MATRIZ-TESTES-E-LIMITACOES.md`
- `docs/auditorias/R02/10-PLANO-TECNICO.md`
- `docs/auditorias/R02/11-INTEGRIDADE-SHA256.md`

### Profundidade de inventário

- 536 blobs inventariados com path, size e Git blob SHA.
- 74 arquivos tiveram conteúdo ou trechos selecionados inspecionados.
- 103 ficaram em metadata-only.
- 21 binários/visuais ficaram em binary-metadata-only.
- 338 arquivos históricos/backup ficaram em archive-metadata-only.
- Esta cobertura é um inventário completo da árvore Git remota por metadados e auditoria seletiva dos caminhos críticos; não é leitura semântica de todo o código.

### Principais achados

- Electron ativo continua em CommonJS, com Main/Preload/Composition Root CJS.
- Kernel Core TypeScript permanece arquitetura de plugin independente; não foi encontrada integração no boot Electron ativo.
- O caminho TS tem diferenças de segurança: escrita/exclusão direta, FolderAccessManager em memória e MCP spawn com ambiente herdado. Não ativar sem paridade.
- Scripts PNPM raiz referenciam workspaces/apps inexistentes; Electron real usa pacote NPM separado em 01-INTERFACE.
- Build offline depende de recursos externos ignorados/não rastreados: llama-server, GGUF, node_modules MCP, toolchains e build/installer.nsh.
- Main/UI expõem apenas NVIDIA NIM como provedor remoto, apesar de o CloudProviderService registrar oito provedores.
- llama-server configurado em 127.0.0.1:8081 com token, mas usa --n-gpu-layers 0; GPU offload/metrics ficam desabilitados.
- LocalServerSupervisor herda process.env para llama-server; classificado como P2.
- E2E conecta a CDP localhost:9222, não inicia Electron isolado e usa fullyParallel true com página existente.
- Consentimento remoto chega ao Main como boolean consent do renderer, embora sender/frame/origem sejam verificados; recomendado desafio one-shot Main-side.
- 31 casos de teste foram identificados em quatro arquivos ativos (14+7 CJS, 6 TS, 4 E2E); R02 não executou nenhum.
- Nenhum P0 foi comprovado pela auditoria estática.

### Testes e homologações

**Executados nesta rodada:** nenhum.  
**Build/instalador:** NOT RUN.  
**Electron safeStorage/DPAPI Windows real:** NOT RUN / BLOCKED.  
**Servidor local/MCP:** implementação/configuração identificadas; processo/health/PID não verificados.  
**GPU/driver/VRAM:** NOT RUN.  
**Provedores externos:** NOT RUN.  
**Checkout Windows (branch, HEAD, git status, remotes, dirty files):** não acessado; valores desconhecidos.

Os resultados históricos documentados neste arquivo e no ADR-006 permanecem históricos; não foram reexecutados no HEAD R02.

### Próxima etapa autorizada

1. Revisão independente dos documentos R02 diretamente na PR.
2. Coleta do checkout local no Windows com status, branch, HEAD, remotes, dirty/untracked e versões.
3. Execução das suítes seguras após inspeção do revisor e coleta de logs/exit codes.
4. Smoke test Electron isolado com safeStorage real, servidor local, MCP e instalação/candidata offline.
5. Decisão formal sobre fluxo de build e integração CommonJS/Kernel TS.

Não iniciar implementação, refatoração, alteração de dependências, modelo, GPU, credenciais ou instalador nesta rodada. Não iniciar R03 antes do parecer e da autorização explícita.



## Fase 0 do Media Core — primeira implementação (2026-12-06)

**Branch:** feature/media-core-fase-0 (base: main @ df9511c)  
**Natureza:** implementação da Fase 0 aprovada na arquitetura consolidada. Sem provedor, sem credencial, sem GPU, sem gasto.

### Entregue
- `05-APLICACAO/services/media/validation.cjs` — validação, ids, limites, tipos de erro e redaction de mensagem.
- `05-APLICACAO/services/media/media-project-service.cjs` — projeto audiovisual com persistência atômica e índice derivado.
- `05-APLICACAO/services/media/media-job-service.cjs` — fila persistente com máquina de estados, retomada no boot, retry com backoff, cancelamento e idempotência.
- `05-APLICACAO/services/media/media-event-bus.cjs` — eventos publicados somente após persistência.
- `05-APLICACAO/services/media/media-core.cjs` — fachada com canais validados e envelope `{ ok, data }` / `{ ok, error }`.
- `01-INTERFACE/src/main/services/media-ipc.cjs` — registro IPC testável por injeção de `ipcMain` e verificador de janela.
- Integração no composition root, em `main.js` (registro `orion:media:*`) e no `preload.js` (allowlist explícita).
- `05-APLICACAO/tests/media-core.test.cjs` — 13 testes novos.

### Bloqueio deliberado
Jobs pagos (`music.generate`, `image.keyframe`, `video.scene.generate`, `lipsync.apply`) são recusados com `MEDIA_APPROVAL_REQUIRED` porque o `UserApprovalService` ainda não existe. Nenhuma chamada de rede é possível nesta fase.

### Testes executados
`node --test "05-APLICACAO/tests/*.test.cjs"` → 34/34 nesta base (21 preexistentes + 13 novos). Smoke do Media Core: projeto criado, `paidOperationsEnabled: false`, zero handlers registrados.

### Não executado
Electron/UI, Windows, GPU, provedores externos, FFmpeg, importação de mídia (Fase 1). A UI de mídia permanece na Fase 9.

## 2026-12-07 — Pipeline audiovisual local (Fases 1, 2, 4, 7 e 8)

- Branch: `feature/media-production-pipeline` (base `feature/media-core-fase-0` @ `8c63991`). A `main` e os 32 arquivos staged do pacote 1.1.0 não foram tocados.
- Implementado: importação com magic bytes/SHA-256/dedupe/lixeira reversível; análise WAV nativa (BPM, onsets, batidas, seções, energia, vocal heurístico); letra → sílabas → visemas com pista labial contínua; storyboard com cobertura exata da música (42 s, 120 s e 1.800 s testados, sem teto artificial); timeline quantizada em quadros com SRT e desvio de corte; render FFmpeg segmentado com cache, mux da música integral e QA de duração/integridade; registro de motores com status honesto; canais IPC/preload de produção.
- Testes: `node --test "05-APLICACAO/tests/*.test.cjs"` → **49/49 aprovados**, 0 falhas (21 preexistentes + 13 Fase 0 + 15 novos). Render real 1280×720 com vídeo e áudio de 24 s; demonstração de 30 s com vídeo e áudio de 30 s, 4 cenas/4 segmentos, SHA-256 `44c3f87…`.
- Limitações declaradas: nenhum provedor de IA implementado/chamado (adaptadores `adapter_pending`, jobs pagos bloqueados); sem separação vocal nem alinhamento forçado (lip-sync estimado); sem geração de cenas; UI Electron não executada; FFmpeg não empacotado.
- Relatório: `docs/MEDIA-STUDIO-PIPELINE.md`. Demonstração: `node scripts/media-demo.cjs`.

## 2026-12-07 — Estúdio de produção operacional (interface)

- Branch: `feature/media-studio-ui` (base `feature/media-production-pipeline` @ `3183f05`). `main` e o pacote staged 1.1.0 permanecem intocados.
- Entregue: janela própria `studio.html` (1480×960, sandbox, CSP estrito) aberta pela sidebar do ORION PRO; 7 abas (Visão geral, Música, Storyboard, Lip-sync, Timeline, Render, Motores); criação de projeto, importação por diálogo nativo, análise, direção com letra/personagens, lip-sync, timeline com SRT, anexo de uma mídia por cena, render com progresso/eventos e QA, abertura do MP4.
- Serviço `scene-media-service.cjs`: pasta → ordenação natural → import com hash → mapa `sceneId` → resolução no render; recusa contagem insuficiente, ignora extras com aviso e permite reanexar.
- Harness `scripts/studio-preview.cjs` (`pnpm studio:preview` ou `node scripts/studio-preview.cjs --demo`): mesma API do Media Core por HTTP local com token, SSE de jobs, uploads, MP4 com `Range` e seed de demo real. Serve a interface real, não uma maquete.
- Testes: `node --test "05-APLICACAO/tests/*.test.cjs"` → **65/65 aprovados**, 0 falhas (49 anteriores + 5 de mídia por cena + 11 do modelo da UI). Render real com cenas anexadas em 8 s; render pela interface em 24 s, 1280×720, 720 quadros, áudio AAC 48 kHz, QA aprovado.
- Evidências: `artifacts/studio-*.png`; relatório `docs/STUDIO-INTERFACE.md`.
- Limitações: a janela Electron não foi aberta nesta máquina (sem display/Windows/GPU); a UI foi exercitada no harness web, com o mesmo HTML/CSS/JS e o mesmo Media Core. Provedores de IA continuam bloqueados e não chamados; lip-sync permanece estimado; alinhamento forçado e separação vocal não implementados.
