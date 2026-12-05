# ORION IA — Status do Projeto

Última atualização: 2026-12-04

## Checkpoint — ciclo de vida de credenciais e rollback local/nuvem

Atualizado em 2026-12-04. Implementação preparada na branch
`security/cloud-credential-lifecycle-20261204`, baseada na `main`
(`f0e0100ee1d98f3d58691b143ff7038d0009f056`). Esta etapa ainda não foi
integrada à `main`.

- `CloudProviderService.saveProvider()` valida a credencial candidata sem
  modificar o estado de autenticação efetivo, persiste antes de atualizar
  `sessionKeys` e revoga autorizações antigas após uma rotação confirmada.
- A remoção do provedor persiste primeiro e só depois limpa credencial em
  memória, autenticação, autorizações e consentimento histórico daquele provedor.
- `revokeRemoteAuthorization()` remove entradas do Map; `dispose()` limpa
  os mapas e chaves em memória.
- `cloud-provider-transition.cjs` coordena retorno local em duas fases:
  preserva a autorização somente durante a janela de rollback e revoga após
  confirmar o runtime local. A restauração remota continua exigindo autorização
  válida da sessão atual.
- Mensagens de erro do serviço e da camada principal mascaram chaves conhecidas
  inclusive quando aparecem sem o prefixo `Bearer`. Falhas de descriptografia
  são registradas sem copiar a mensagem interna do backend.
- Novo teste direcionado:
  `05-APLICACAO/tests/cloud-provider-lifecycle-security.test.cjs`
  (14 cenários com `safeStorage` simulado e diretório temporário).

**Validação desta etapa:** os testes foram adicionados, mas ainda não foram
executados. A sessão de trabalho tem acesso de leitura/escrita ao GitHub, porém
não dispõe de checkout local do repositório; a tentativa de `git ls-remote`
falhou por resolução DNS de `github.com`, e a árvore atual não contém workflow
GitHub Actions para execução remota. O runtime Node local está disponível, mas
os arquivos privados da branch não estão montados no ambiente de execução.

**Pendências:** executar `node --test
05-APLICACAO/tests/cloud-provider-lifecycle-security.test.cjs` e o teste
`05-APLICACAO/tests/local-first-session-consent.test.cjs` em checkout da branch;
validar o pacote instalado no Windows com `safeStorage` real, permissões e
diretório `%LOCALAPPDATA%\ORION IA\Installed`; revisar logs e backups JSON;
integrar por Pull Request após os testes. Nenhuma alteração foi feita em
`json-store.cjs` ou no runtime local.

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
