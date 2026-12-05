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

