# ORION-IA — R02: Plano de validação Windows

**Estado:** PROCEDIMENTO DOCUMENTAL — NÃO EXECUTADO.  
**Referência:** correção documental criada a partir do merge da PR #5 `409a751c7a802d72ca2e4fd52d7fe52d036c111d`.  
**Objetivo:** preparar coleta rastreável do checkout Windows, sem presumir estado local nem alterar o produto.

## 0. Regras de segurança

- Primeiro, somente leitura de Git, sistema, arquivos, processos, portas e hardware.
- Não executar `git reset`, `git clean`, `git checkout`, `git restore`, `git stash`, `git rebase`, `git pull` nem comandos que substituam/removam arquivos.
- Não instalar/atualizar Node, NPM, PNPM, Electron, dependências, drivers, CUDA, modelos, binários ou toolchains.
- Não iniciar, parar, reiniciar ou matar Electron, llama-server, MCP, Node ou outro processo.
- Não chamar provedores externos, ler tokens/segredos, despejar variáveis de ambiente, linhas de comando completas ou preferências sensíveis.
- Registrar staged, unstaged, untracked e ignored; não editar, mover ou apagar qualquer arquivo preexistente.
- Se a raiz/branch/HEAD/remote não for inequívoca, houver alterações locais não inventariadas, processo estranho ou porta ocupada por owner desconhecido, parar sem testes.
- Esta tarefa não executou a coleta Windows.

## 1. Confirmar raiz, branch, HEAD e remotes

No PowerShell, na pasta que o responsável indicar:

~~~powershell
Get-Location
git rev-parse --is-inside-work-tree
$repoRoot = (git rev-parse --show-toplevel).Trim()
if (-not $repoRoot) { throw "A pasta atual não pertence a um checkout Git." }
Set-Location -LiteralPath $repoRoot
"ROOT=$repoRoot"
"BRANCH=$((git branch --show-current).Trim())"
"HEAD=$((git rev-parse HEAD).Trim())"
git show -s --format="commit=%H%nparents=%P%ndate=%cI%nsubject=%s" HEAD
git remote -v
git ls-remote --heads origin main
~~~

`git ls-remote` é leitura. Não executar fetch/pull neste gate. Registrar se o HEAD local corresponde ao SHA que será validado; caso contrário, parar e explicar a divergência.

## 2. Capturar estado Git completo

Guardar as saídas integrais, inclusive quando vazias:

~~~powershell
git status --porcelain=v2 --branch --untracked-files=all --ignored=matching
git diff --cached --name-status
git diff --name-status
git ls-files --others --exclude-standard
git ls-files --others -i --exclude-standard
git status --short --branch --untracked-files=all --ignored=traditional
~~~

- staged: `git diff --cached`;
- unstaged: `git diff`;
- untracked: `git ls-files --others --exclude-standard`;
- ignored: `git ls-files --others -i --exclude-standard`;
- consolidado: `git status --porcelain=v2`.

Não executar limpeza nem abrir indiscriminadamente conteúdo ignored/untracked. Inventariar nomes/status e mascarar caminhos pessoais ou dados sensíveis ao compartilhar.

## 3. Registrar Windows, PowerShell, Node, NPM e PNPM

~~~powershell
Get-CimInstance Win32_OperatingSystem |
  Select-Object Caption, Version, BuildNumber, OSArchitecture, LastBootUpTime
$PSVersionTable | Format-List *
Get-Command git, node, npm, pnpm -ErrorAction SilentlyContinue |
  Select-Object Name, Source, Version
git --version
node --version
npm --version
pnpm --version
~~~

Registrar stdout, stderr e exit code/erro de cada comando, inclusive ausência. O repositório declara Node `>=24.2`, `.nvmrc` 24.2.0 e PNPM 12.16.1. Não instalar/trocar versões para satisfazer os requisitos.

## 4. Verificar presença de binários, modelos e assets

Paths candidatos de desenvolvimento observados no código/configuração:

| Recurso | Caminho relativo | Verificação |
|---|---|---|
| llama-server CPU x64 | `03-MOTOR-IA/llama.cpp/llama-b12681-bin-win-cpu-x64/llama-server.exe` | existência, bytes, data e SHA-256; não executar |
| DLLs/licença llama.cpp | pasta do binário acima | listar nomes/tamanhos e LICENSE |
| Modelo GGUF | `02-MODELOS/QWEN3-4B/Qwen3-4B-Q4_K_M.gguf` | existência, bytes e SHA-256; não carregar/baixar |
| MCP filesystem | `03-MOTOR-IA/mcp-filesystem/node_modules/@modelcontextprotocol/server-filesystem/dist/index.js` | existência do entry; não iniciar |
| MCP package | `03-MOTOR-IA/mcp-filesystem/package.json` e lockfile que já exista | versão/metadados; não instalar |
| Electron local | `01-INTERFACE/node_modules/electron/dist/electron.exe` | existência; não abrir |
| NSIS include | `01-INTERFACE/build/installer.nsh` | verificar também se local ignored/untracked; não criar |
| Notices/licenças | `15-INSTALADOR/THIRD-PARTY-NOTICES/` | presença de avisos; não editar |

O código Main resolve no modo de desenvolvimento o llama-server sob `runtimeContext.resourcesRoot/llama.cpp/llama-b12681-bin-win-cpu-x64/llama-server.exe`, e o modelo sob `PROJECT_ROOT/02-MODELOS`. No pacote instalado, `extraResources` prevê `resources/llama.cpp/llama-server.exe` e `resources/02-MODELOS`. Não confundir os paths de desenvolvimento com os da instalação.

~~~powershell
$relative = @(
  '03-MOTOR-IA/llama.cpp/llama-b12681-bin-win-cpu-x64/llama-server.exe',
  '02-MODELOS/QWEN3-4B/Qwen3-4B-Q4_K_M.gguf',
  '03-MOTOR-IA/mcp-filesystem/node_modules/@modelcontextprotocol/server-filesystem/dist/index.js',
  '01-INTERFACE/node_modules/electron/dist/electron.exe',
  '01-INTERFACE/build/installer.nsh',
  '15-INSTALADOR/THIRD-PARTY-NOTICES/Qwen3-4B-LICENSE.txt',
  '15-INSTALADOR/THIRD-PARTY-NOTICES/Qwen3-4B-MODEL-NOTICE.txt',
  '15-INSTALADOR/THIRD-PARTY-NOTICES/llama.cpp-LICENSE.txt'
)
foreach ($item in $relative) {
  $full = Join-Path $repoRoot $item
  if (Test-Path -LiteralPath $full -PathType Leaf) {
    $f = Get-Item -LiteralPath $full
    [pscustomobject]@{ Path=$item; Exists=$true; Bytes=$f.Length; LastWriteTimeUtc=$f.LastWriteTimeUtc }
  } else {
    [pscustomobject]@{ Path=$item; Exists=$false; Bytes=$null; LastWriteTimeUtc=$null }
  }
}
~~~

Para diretórios, usar `Test-Path -PathType Container` e registrar apenas metadados limitados. Não varrer backups nem a unidade inteira. Inspecionar paths da instalação separadamente, se localizados, sem modificar.

## 5. GPU NVIDIA, driver e VRAM

~~~powershell
Get-CimInstance Win32_VideoController |
  Select-Object Name, DriverVersion, VideoModeDescription
nvidia-smi -L
nvidia-smi --query-gpu=name,driver_version,memory.total,memory.free --format=csv,noheader,nounits
~~~

Se `nvidia-smi` estiver ausente/falhar, registrar erro e exit code; não instalar driver/CUDA/cuDNN. WMI `AdapterRAM` pode não representar VRAM total corretamente; não usá-lo sozinho para declarar VRAM. Não executar benchmark/stress test. A conclusão estática continua restrita ao repo: `--n-gpu-layers 0` e NVIDIA NIM remoto.

## 6. Processos e portas

Não iniciar nem encerrar processos. Capturar nome, PID, PID pai, caminho executável e horário de criação. Não registrar CommandLine nem Environment:

~~~powershell
Get-Process -Name 'electron','ORION IA','llama-server','node' -ErrorAction SilentlyContinue |
  Select-Object Name, Id, Path, StartTime
Get-CimInstance Win32_Process |
  Where-Object { $_.Name -match '^(electron|ORION IA|llama-server|node)(\.exe)?$' } |
  Select-Object Name, ProcessId, ParentProcessId, ExecutablePath, CreationDate
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
  Where-Object { $_.LocalPort -in @(8081, 9222) } |
  Select-Object LocalAddress, LocalPort, State, OwningProcess
~~~

Correlacionar PID e caminho do listener 8081 antes de qualquer health check. 9222 apenas observar; não conectar via CDP. MCP neste fluxo usa stdio/JSON-RPC, não presumir porta TCP. Correlacionar filhos Node com o Electron sem revelar argumentos/variáveis. Se owner desconhecido, bind diferente de loopback ou conflito de porta, parar. Não usar `Stop-Process`, `taskkill` ou `net stop`.

## 7. Health check condicionado à autenticação

Somente permitir `GET http://127.0.0.1:8081/health` se:
1. porta 8081 já estiver escutando;
2. PID e caminho forem identificados como llama-server esperado e pertencente à instância autorizada;
3. bind for `127.0.0.1`;
4. token válido estiver disponível por mecanismo local previamente autorizado, sem extrair de logs, imprimir, colar no chat ou gravar no histórico do PowerShell;
5. houver autorização explícita para a consulta autenticada.

Caso contrário, não enviar request e registrar `SKIPPED — serviço/token/autorização não confirmados`. Não testar token vazio, não tentar outros endpoints, não consultar modelos/chat, não fazer brute force. Se autorizado, apenas GET com timeout curto e Bearer autorizado; registrar status HTTP, duração e resultado sanitizado, nunca header/token.

## 8. MCP e subprocessos

- Conferir existência do entry, package.json, lockfile e node_modules, sem instalar.
- Ler apenas campos indispensáveis para localizar o executável; não copiar secrets/env/preferences.
- Correlacionar processo/pai pela seção 6.
- Não iniciar MCP, chamar tools, executar comandos em workspace nem mudar roots/allowlist.
- Se ausente, registrar `MISSING`.

## 9. Testes seguros em diretório temporário

Pré-condições: concluir seções 1–8; status local capturado; alterações existentes inventariadas; identificar os paths temporários usados pelo teste; obter autorização explícita; usar diretório único em `$env:TEMP` fora do repo se o teste necessitar. Não usar dados/segredos/modelos reais.

Classificação documental dos 31 casos estáticos:

| Arquivo | Casos | Segurança observada | Decisão |
|---|---:|---|---|
| `05-APLICACAO/tests/cloud-provider-lifecycle-security.test.cjs` | 14 | fakeSafeStorage, fetch mock e pasta temporária; nenhum request real no teste inspecionado | candidato unitário sem credencial/custo, após preflight e autorização |
| `05-APLICACAO/tests/local-first-session-consent.test.cjs` | 7 | mocks e estado temporário | candidato unitário sem credencial/custo, após preflight e autorização |
| `plugins/kernel-core/src/main/model-provider.test.ts` | 6 | Vitest, fetch mock e API key de teste literal | candidato sem credencial/custo se Vitest/dependências já estiverem instalados |
| `e2e/app.spec.ts` | 4 | CDP externo localhost:9222 e page existente compartilhável | **não executar** no harness atual; precisa harness isolado e autorização adicional |

Total: 31 casos nominais. 27 unitários são candidatos controlados; nenhum foi executado na R02. Quatro E2E permanecem bloqueados pelo harness atual.

Com Node já instalado, após autorização:

~~~powershell
node --test .\05-APLICACAO\tests\cloud-provider-lifecycle-security.test.cjs
node --test .\05-APLICACAO\tests\local-first-session-consent.test.cjs
~~~

Com PNPM/Vitest já instalados, sem instalar dependências:

~~~powershell
pnpm --filter @orion-ia/plugin-kernel-core test
~~~

Se runtime/dependência estiver ausente ou incompatível, marcar SKIPPED. Não executar `npm install`, `pnpm install`, `corepack prepare` ou downloads. Mesmo que os 27 passem, isso não prova DPAPI/safeStorage real, GPU, servidor ou provedor live.

## 10. Operações que exigem autorização separada

- Chamadas reais a NVIDIA NIM, Groq, Gemini, OpenAI ou qualquer provedor externo.
- Acesso, migração, rotação, remoção ou teste de credenciais reais.
- Electron `safeStorage`/DPAPI com perfil real, reboot ou persistência de produção.
- Start/stop de Electron, llama-server, MCP, serviços ou subprocessos.
- Health autenticado sem os gates da seção 7.
- Carregar GGUF, gerar resposta, benchmark ou abrir portas.
- Instalar/atualizar binários, modelos, drivers, CUDA, cuDNN, toolchains, Node, NPM, PNPM ou dependências.
- Build, pacote, instalador, install/uninstall/update, migração, E2E/CDP.
- Teste destrutivo, escrita/exclusão fora de TEMP, concorrência real.
- Alterar configuração, firewall, PATH, environment, registry ou serviços Windows.

Cada ação exige ordem específica, escopo, backup/rollback e critérios de parada próprios.

## 11. Logs, stdout, stderr e exit codes

Somente após autorização, criar diretório exclusivo novo no TEMP, com GUID; nunca reutilizar ou sobrescrever. Para cada comando registrar comando/argumentos sem segredo, cwd, timestamp UTC, duração, stdout, stderr, exit code, caminho/versão do binário e status PASS/FAIL/SKIPPED/NOT RUN.

Exemplo para comando de coleta/teste que termina (não serviço do produto):

~~~powershell
$runDir = Join-Path $env:TEMP ("ORION-R02-WINDOWS-" + [guid]::NewGuid().ToString('N'))
if (Test-Path -LiteralPath $runDir) { throw "Diretório já existe; não sobrescrever." }
New-Item -ItemType Directory -Path $runDir | Out-Null
$stdout = Join-Path $runDir 'comando.stdout.txt'
$stderr = Join-Path $runDir 'comando.stderr.txt'
$proc = Start-Process -FilePath $exePath -ArgumentList $arguments -WorkingDirectory $repoRoot -NoNewWindow -Wait -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
$exitCode = $proc.ExitCode
Set-Content -LiteralPath (Join-Path $runDir 'comando.exitcode.txt') -Value $exitCode
~~~

Não usar `Start-Process` para produto/serviços nesta etapa. Para cmdlets PS, capturar saída/erro separadamente e guardar `$?`/exceção e `$LASTEXITCODE` quando aplicável. Preservar logs; criar cópia redigida para compartilhamento e revisar tokens, user paths, dados pessoais e URLs privadas. Nunca apagar evidências/logs preexistentes.

## 12. Conferir SHA-256 sem normalizar bytes

O manifesto mede bytes dos blobs Git. Para evitar conversão de CRLF/LF, BOM ou normalização PowerShell, recuperar o objeto Git diretamente para arquivo temporário binário:

~~~powershell
$head = (git rev-parse HEAD).Trim()
$relativePath = 'docs/auditorias/R02/00-RESUMO-EXECUTIVO.md'
$blob = (git rev-parse "$($head):$relativePath").Trim()
$verifyDir = Join-Path $env:TEMP ("ORION-R02-HASH-" + [guid]::NewGuid().ToString('N'))
if (Test-Path -LiteralPath $verifyDir) { throw "Diretório já existe; não sobrescrever." }
New-Item -ItemType Directory -Path $verifyDir | Out-Null
$rawFile = Join-Path $verifyDir 'artifact.bin'
$rawCommand = 'git cat-file blob ' + $blob + ' > "' + $rawFile + '"'
& $env:ComSpec /d /s /c $rawCommand
if ($LASTEXITCODE -ne 0) { throw "git cat-file falhou: $LASTEXITCODE" }
$byteCount = (Get-Item -LiteralPath $rawFile).Length
$sha256 = (Get-FileHash -LiteralPath $rawFile -Algorithm SHA256).Hash.ToLowerInvariant()
[pscustomobject]@{ Commit=$head; Path=$relativePath; GitBlob=$blob; Bytes=$byteCount; SHA256=$sha256 }
~~~

Repetir por cada linha da tabela de hashes. Confirmar que `HEAD` é o commit desejado; se objeto não existir localmente, não fazer fetch sem autorização. O redirecionamento binário via `cmd.exe` grava bytes sem conversão de texto. Git blob SHA é só o identificador para buscar o objeto, não substitui SHA-256.

Comparar arquivo do working tree à parte usando `Get-FileHash` e `Length`. Diferenças de `core.autocrlf`, atributos text/eol ou BOM devem ser registradas, não corrigidas. Não mudar configuração de Git para fazer os hashes coincidirem.

O manifesto `11-INTEGRIDADE-SHA256.md` é a única exceção à tabela para evitar autorreferência; seu SHA-256 não é presumido nem substituído pelo Git blob SHA.

## 13. Critérios de parada e entrega

Parar sem testes quando raiz/branch/HEAD/remote não estiverem confirmados; existirem alterações não inventariadas; Node/PNPM incompatível; dependência ausente; processo/porta sem proprietário; token/autorização ausente; binário/modelo/MCP fora do path esperado; licença ausente; comando sugerir instalação, escrita fora do TEMP, acesso externo ou ação destrutiva.

O relatório Windows deve registrar observações, comandos, data/hora, stdout/stderr, exit codes, tamanho/SHA-256, status por gate e limitações. Nunca converter NOT RUN/SKIPPED em PASS.

**Este plano é documental: não executa coleta, não autoriza implementação e não inicia R03. REIA permanece DESATIVADA.**