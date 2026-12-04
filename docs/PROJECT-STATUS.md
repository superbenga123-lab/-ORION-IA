# ORION IA — Status do Projeto

Última atualização: 2026-12-03

## Fase atual

Estabilização do núcleo (`plugins/kernel-core`) e implantação do processo permanente de versionamento e publicação no GitHub.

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
