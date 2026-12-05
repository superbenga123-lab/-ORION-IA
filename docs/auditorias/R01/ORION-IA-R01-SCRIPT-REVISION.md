# ORION-IA — Relatório de revisão do coletor R01

**REIA: DESATIVADA.**  
**Implementação do produto: NÃO AUTORIZADA.**  
**Estado: artefato preparado para inspeção; coleta local ainda não executada.**

## Artefato revisado

- Arquivo: `ORION-IA-R01-checkout-and-tests.ps1`
- Tamanho: 31.673 bytes no artefato materializado do chat; 31.509 caracteres/659 linhas na leitura textual usada na publicação.
- SHA-256 do artefato original materializado: `a11b53c30e45faed99fcaed67d94a4d02f8a9022b7a75d58fb214c4fbd4e7819`.
- Blob GitHub da versão publicada: `cefa0459c6d7ebbda95ffe2873aee5b54867d31b`.
- Versão anterior inspecionada: 11.605 bytes / 253 linhas.

## Alterações incorporadas

### 1. Validação da raiz e da identidade do projeto

- Confirma que `RepoPath` existe e é diretório.
- Exige Windows.
- Confirma `git rev-parse --show-toplevel` com sucesso.
- Exige que a raiz retornada pelo Git corresponda exatamente ao `RepoPath` resolvido; subdiretórios dentro do checkout não são aceitos como raiz.
- Valida todas as URLs de fetch e push de `origin` contra `github.com/superbenga123-lab/-ORION-IA`, aceitando formatos HTTPS e SSH usuais.
- Se raiz, projeto ou `origin` divergirem, interrompe a coleta e não executa as suítes.
- Cria logs em uma pasta única sob `%TEMP%` e interrompe se `%TEMP%` estiver dentro de `RepoPath`.

### 2. Separação entre coleta e execução

- Sem `-RunTests`, realiza apenas a coleta de informações e registra que as suítes não foram executadas.
- Com `-RunTests`, primeiro apresenta branch, HEAD, URLs de `origin`, status e contagens de arquivos locais.
- As suítes só são iniciadas após validação da raiz, do repositório, do `origin`, do status/HEAD e de Node.js `>=24.2.0`.
- A execução usa `node --test --test-reporter=tap` nos dois arquivos de teste originais, sem editar os testes.

### 3. Evidências adicionais

- Registra `git cat-file -e` para o SHA remoto atual e seu código de saída.
- Registra a comparação com a referência local `origin/main` e, quando o objeto remoto existe localmente, também compara com o SHA retornado por `git ls-remote`.
- Não faz `fetch` para preencher objetos ausentes; informa a comparação indisponível quando `cat-file` falha.
- Registra status, branch, HEAD, remotes, alterações staged/unstaged, arquivos não rastreados e histórico local.
- Registra estado Git de ignorados em diretórios relevantes, sem abrir o conteúdo desses arquivos.
- Mantém log separado e código de saída para cada comando.
- Gera um índice CSV de comandos e códigos de saída.
- Para as suítes, registra quantidade observada, aprovados, reprovados, skipped/todo, código de saída, TAP completo e resultados individuais parseados.
- Confere o status Git após os testes e alerta sobre alterações detectáveis; nunca tenta revertê-las.

### 4. Mascaramento e avisos

- Mascara userinfo em URLs, padrões comuns de tokens, bearer tokens, atribuições de segredo/token/senha, JWTs e blocos PEM de chave privada.
- Mascara nomes de caminhos sensíveis nos relatórios de status Git.
- Não lê nem imprime conteúdo de arquivos ignorados.
- Inclui aviso explícito: inspecionar todos os logs antes de compartilhar. O mascaramento é defesa adicional, não garantia de remoção de toda informação sensível.

## Verificação estática das proibições

A inspeção do script não encontrou chamadas de sincronização ou alteração Git. As chamadas Git implementadas são consultas: `rev-parse`, `remote get-url`, `remote -v`, `status`, `branch --show-current`, `diff --name-only`, `ls-files`, `log`, `rev-list`, `ls-remote` e `cat-file`.

A única finalidade dos comandos de escrita do próprio script é criar a pasta de log e gravar transcript, logs de comando, CSV e sumários sob `%TEMP%`. Não há chamadas de `fetch`, `pull`, `checkout`, `reset`, `clean`, `stash`, `rebase`, `install`, `build`, `commit`, `push` ou `merge`. Não há comandos para excluir, substituir ou descartar arquivos do repositório.

As únicas chamadas de ferramentas de execução são `node --version`, `pnpm --version` (com Corepack sem rede) e, somente com `-RunTests`, `node --test --test-reporter=tap` para as duas suítes. A execução dos próprios testes pode criar fixtures temporárias definidas pelo código de teste; o coletor não faz limpeza nem reversão de alterações no checkout.

## Utilização

**Coleta sem testes (comportamento padrão):**

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\Downloads\ORION-IA-R01-checkout-and-tests.ps1" -RepoPath "D:\ORION IA"
```

**Execução expressamente solicitada das duas suítes:**

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\Downloads\ORION-IA-R01-checkout-and-tests.ps1" -RepoPath "D:\ORION IA" -RunTests
```

O segundo comando deve ser utilizado somente depois da inspeção do script pelo Diretor Técnico. Os caminhos e o nome da pasta do repositório podem ser ajustados para o checkout real, mas a identidade do `origin` precisa continuar sendo o projeto esperado.

Os logs são criados em `%TEMP%\ORION-IA-R01-<identificador>`. Antes de compartilhar a pasta, inspecione todos os arquivos nela contidos.

## Limitações de validação desta entrega

- O ambiente de criação é Linux e não contém `powershell.exe` nem `pwsh`. O script foi publicado a partir do artefato original materializado nesta conversa; a leitura textual pelo serviço Files reportou 31.509 caracteres/659 linhas.
- Portanto, foi feita inspeção estática do texto e dos comandos; não houve parsing pelo motor PowerShell, execução do script ou teste no Windows.
- O script não foi executado contra o checkout local e nenhuma suíte foi executada nesta entrega.
- O conteúdo desta revisão e os demais artefatos foram publicados nesta branch do GitHub; o checkout Windows e as sessões OpenCode locais não foram acessados.

**Conclusão:** o artefato revisado está preparado para inspeção do Diretor Técnico. A R01 permanece aberta até validação no Windows, execução real das 21 verificações e revisão independente.