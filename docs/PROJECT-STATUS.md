# ORION IA — Status do Projeto

Última atualização: 2026-12-04

## Fase atual

Estabilização do núcleo (`plugins/kernel-core`) e implantação do processo permanente de versionamento e publicação no GitHub. Etapa F1.1 (correção de estado operacional e fechamento da revisão F1) concluída.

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
- Correção F1.1 — `orion:get-settings`:
  - `activeProviderId` retornado pelo IPC é determinado exclusivamente pelo estado operacional (`runtimeCloud ? 'nvidia' : 'local'`).
  - A preferência histórica `activeProviderId` não tem mais autoridade operacional; a preferência em disco é preservada, apenas ignorada para este cálculo.

## Commit atual e branch

- Commit F1.1 na branch `security/local-first-session-consent`: commit `bcaa3ba` (F1), seguido do commit de correção F1.1 (mesma branch).
- Commit F1 no remoto: `bcaa3bad972b7c539958788028293a4b2b60842f` (push concluído).
- Branch: `security/local-first-session-consent` (não mergida na `main`).
- Pull Request: ainda não aberto.
- Merge na `main`: não realizado.
- Revisão arquitetural: pendente de conclusão após F1.1.
- O SHA remoto deve ser confirmado com `git ls-remote origin` antes de qualquer afirmação de publicação.

## Testes

Executados com sucesso na etapa de estabilização do `kernel-core`:

- `pnpm --filter @orion-ia/plugin-kernel-core exec tsc --noEmit`: 0 erros.
- `pnpm --filter @orion-ia/plugin-kernel-core exec tsc -b`: build concluído.
- `pnpm --filter @orion-ia/kernel exec tsc --noEmit`: 0 erros.
- `pnpm --filter @orion-ia/plugin-kernel-core test`: 6/6 testes passaram.
- Teste funcional isolado de `access-policy`: 15 casos passaram (leitura, escrita, exclusão, traversal, caminho relativo, ADS, device, UNC, `.ssh`, `.env`, nome reservado).

Testes executados na etapa F1/F1.1 (foco `node --test`, sem APIs reais e sem envio de dados a empresas):

- `05-APLICACAO/tests/local-first-session-consent.test.cjs`: 8/8 passaram:
  1. estado remoto histórico não ativa nuvem no boot (inicia local);
  2. autorização antiga persistida não autoriza sessão atual;
  3. concessão autorizada persiste apenas a seleção, não autorização permanente;
  4. retorno ao local revoga autorização da sessão e exige nova concessão;
  5. falha do servidor local não chama provedor remoto (sem fallback);
  6. falha ao iniciar servidor local no boot mantém modo local sem nuvem (sem `suspendForCloud`);
  7. `dispose()` revoga autorização, invalida `getActiveRuntime()`, não reaproveita concessão anterior e preserva credenciais;
  8. boot não contém ramo automático de nuvem; `orion:get-settings` ignora preferência persistida `activeProviderId` e reporta `local` quando o runtime operacional é local.

Não executados / não aplicáveis:

- Suíte de testes do pacote `kernel`: não há arquivos de teste.
- Smoke test da aplicação Electron: pendente (depende de ambiente com Electron instalado; não executado neste ambiente).

## Lint

- `oxlint` executado via CLI (`node_modules/.bin/oxlint.cmd`) nos arquivos JavaScript/CJS alterados.
- Arquivos-fonte (`01-INTERFACE/main.js`, `01-INTERFACE/src/renderer/pro-shell.js`, `05-APLICACAO/services/*`) estão cobertos pelos `ignorePatterns` do `.oxlintrc.json` e não reportaram erros.
- Arquivo de teste `05-APLICACAO/tests/local-first-session-consent.test.cjs`: erros `no-unused-vars` corrigidos. Restam avisos `typescript/no-require-imports` decorrentes do uso de CommonJS `require` em arquivos `.cjs`, consistente com o padrão dos demais testes `.cjs` do projeto.

## Pendências

- Adicionar testes automatizados dedicados à política de acesso (incluindo junctions no Windows).
- Validar o fluxo de ativação de plugins e os comandos do `kernel-core` em runtime.
- Confirmar o processo de Pull Request no GitHub (o ambiente atual não possui `gh` nem token de API).
- Abrir Pull Request da branch `security/local-first-session-consent` para a `main` (sem fazer merge).
- Executar smoke test do Electron sem ativar provedores externos, quando o ambiente permitir.
- Aguardar revisão arquitetural antes de qualquer trabalho da F2.

## Próximos passos

1. Abrir Pull Request da branch `security/local-first-session-consent` para a `main`, sem fazer merge; aguardar revisão arquitetural.
2. Adicionar testes de regressão para `access-policy` e `tool-broker`.
3. Reduzir dívida de lint nos provedores de modelo.
4. Validar a aplicação real após as correções do kernel.
5. Não iniciar F2 automaticamente; aguardar revisão arquitetural da F1.1.
