# Política Permanente de Versionamento e Publicação GitHub

Repositório oficial: <https://github.com/superbenga123-lab/-ORION-IA.git>
Branch principal: `main`

Esta política vale para todo desenvolvimento do ORION IA a partir da sua adoção.

## 1. Versionamento contínuo

Não esperar o término de todas as fases para publicar. Criar commits sempre que houver uma entrega coerente e verificável, por exemplo:

- correção de segurança;
- implementação de módulo;
- integração de provedor;
- evolução de agentes;
- melhoria de persistência;
- correção de interface;
- testes e documentação.

## 2. Proteção da branch principal

- Não fazer push diretamente em `main` durante o desenvolvimento.
- Criar branches específicas com os prefixos:
  - `feature/`
  - `fix/`
  - `security/`
  - `refactor/`
  - `test/`
  - `docs/`
- Integrar alterações à `main` por Pull Request.
- Não fazer merge automático.
- Não executar force push.
- Não reescrever o histórico.

## 3. Gates antes de cada publicação

Antes de criar um commit:

1. Revisar o diff.
2. Identificar arquivos alterados.
3. Verificar credenciais e segredos.
4. Verificar arquivos temporários.
5. Executar os testes pertinentes.
6. Executar type-check e lint quando aplicáveis.
7. Registrar os resultados.
8. Documentar limitações e testes não executados.

Não publicar alterações com segredos, backups privados, dados pessoais ou arquivos desnecessários.

## 4. Commits profissionais

Usar mensagens claras e descritivas, por exemplo:

```text
feat(kernel): strengthen extension contracts
fix(security): enforce fail-closed path validation
test(access): add Windows junction regression tests
refactor(provider): normalize model provider interfaces
docs(architecture): update ORION architecture decisions
```

Cada commit deve representar uma alteração coerente.

## 5. Publicação periódica

Ao concluir uma etapa:

- criar commit;
- fazer push para a branch de trabalho;
- abrir Pull Request;
- descrever alterações;
- informar testes executados;
- informar riscos restantes;
- referenciar a fase correspondente.

Se os testes falharem, não classificar a entrega como aprovada.

## 6. Documentação de continuidade

Manter atualizado `docs/PROJECT-STATUS.md` com:

- fase atual;
- funcionalidades concluídas;
- alterações publicadas;
- commit atual;
- branch;
- testes;
- pendências;
- próximos passos.

Nunca afirmar que algo foi publicado sem confirmar o SHA remoto.

## 7. Preservação do projeto

O GitHub é o repositório oficial de código-fonte do ORION IA. Não publicar:

- backups privados;
- manifestos contendo dados sensíveis;
- credenciais;
- arquivos `.env` secretos;
- dados pessoais;
- informações privadas da máquina.

O backup integral permanece separado do GitHub.

## 8. Autonomia e segurança

É autorizado criar branches, commits e publicar Pull Requests de desenvolvimento depois dos gates.

Merge na `main` exige autorização expressa do responsável.

Não executar publicação quando houver:

- conflito com alterações locais;
- perda potencial de dados;
- falha crítica de segurança.

## 9. Relatório de publicação

Depois de cada publicação, informar:

- branch;
- commit SHA;
- Pull Request;
- arquivos modificados;
- testes aprovados;
- testes reprovados ou não executados;
- riscos existentes.
