[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [string]$RepoPath = (Get-Location).Path,

    [Parameter(Mandatory = $false)]
    [switch]$RunTests
)

# ORION-IA R01: somente leitura do checkout. Todos os relatórios são gravados em %TEMP%.
# Os testes só são iniciados quando -RunTests é informado explicitamente.

$ErrorActionPreference = 'Stop'
$script:ExitCode = 0
$script:CommandResults = New-Object 'System.Collections.Generic.List[object]'
$script:SuiteResults = New-Object 'System.Collections.Generic.List[object]'
$script:RepoRoot = $null
$script:GitExecutable = $null
$script:TranscriptStarted = $false

if ([string]::IsNullOrWhiteSpace($env:TEMP) -or -not (Test-Path -LiteralPath $env:TEMP -PathType Container)) {
    throw 'A variável TEMP não aponta para um diretório existente. Nenhum arquivo será gravado.'
}
$tempRoot = [System.IO.Path]::GetFullPath($env:TEMP)
if (Test-Path -LiteralPath $RepoPath -PathType Container) {
    $repoCandidateForTempCheck = [System.IO.Path]::GetFullPath((Resolve-Path -LiteralPath $RepoPath).Path)
    $repoPrefixForTempCheck = $repoCandidateForTempCheck.TrimEnd([char[]]@('\', '/')) + [System.IO.Path]::DirectorySeparatorChar
    if ([string]::Equals($tempRoot.TrimEnd([char[]]@('\', '/')), $repoCandidateForTempCheck.TrimEnd([char[]]@('\', '/')), [System.StringComparison]::OrdinalIgnoreCase) -or
        $tempRoot.StartsWith($repoPrefixForTempCheck, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw 'TEMP está dentro de RepoPath. Para impedir escrita no checkout, corrija TEMP antes de executar.'
    }
}
$runId = '{0}-{1}' -f (Get-Date -Format 'yyyyMMdd-HHmmss-fff'), ([guid]::NewGuid().ToString('N').Substring(0, 8))
$logRoot = Join-Path $tempRoot "ORION-IA-R01-$runId"
New-Item -ItemType Directory -Path $logRoot -ErrorAction Stop | Out-Null
$transcriptPath = Join-Path $logRoot 'transcript.log'
$summaryPath = Join-Path $logRoot 'summary.txt'
$commandIndexPath = Join-Path $logRoot 'command-exit-codes.csv'
$testSummaryPath = Join-Path $logRoot 'test-results.txt'

$environmentToRestore = @{
    GIT_OPTIONAL_LOCKS = $env:GIT_OPTIONAL_LOCKS
    GIT_TERMINAL_PROMPT = $env:GIT_TERMINAL_PROMPT
    GCM_INTERACTIVE = $env:GCM_INTERACTIVE
    COREPACK_ENABLE_NETWORK = $env:COREPACK_ENABLE_NETWORK
}

function Write-Section {
    param([string]$Title)
    Write-Host ''
    Write-Host '============================================================' -ForegroundColor Cyan
    Write-Host $Title -ForegroundColor Cyan
    Write-Host '============================================================' -ForegroundColor Cyan
}

function Protect-Text {
    param([AllowNull()][string]$Text)

    if ($null -eq $Text) { return '' }
    $safe = $Text

    # Chaves privadas PEM: mascara o bloco inteiro, inclusive múltiplas linhas.
    $safe = [regex]::Replace(
        $safe,
        '(?is)-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----.*?-----END [A-Z0-9 ]*PRIVATE KEY-----',
        '[PRIVATE_KEY_REDACTED]'
    )

    # Credenciais conhecidas e tokens opacos comuns.
    $safe = [regex]::Replace($safe, '(?i)(https?://)[^/\s@]+@', '$1[REDACTED]@')
    $safe = [regex]::Replace($safe, '(?i)(Bearer\s+)[A-Za-z0-9._~+/-]+=*', '$1[REDACTED]')
    $safe = [regex]::Replace(
        $safe,
        '(?i)\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|nvapi-[A-Za-z0-9._-]{12,}|AIza[A-Za-z0-9_-]{25,}|sk-[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16}|ASIA[A-Z0-9]{16})\b',
        '[TOKEN_REDACTED]'
    )
    $safe = [regex]::Replace(
        $safe,
        '(?i)(api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd|secret|authorization)\s*[:=]\s*["'']?[^"''\s,;}]+',
        '$1=[REDACTED]'
    )
    # JWTs compactos, caso um comando ou teste os imprima.
    $safe = [regex]::Replace(
        $safe,
        '\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b',
        '[JWT_REDACTED]'
    )

    return $safe
}

function Protect-SensitivePathInStatus {
    param([AllowNull()][string]$Text)

    if ($null -eq $Text) { return '' }
    $lines = $Text -split "`r?`n"
    $safeLines = foreach ($line in $lines) {
        if ($line -match '^(?<status>.{2}\s+)(?<path>.+)$') {
            $pathText = $Matches['path']
            $statusPrefix = $Matches['status']
            if ($pathText -match '(?i)(^|[\\/])(?:\.env(?:\.[^\\/]+)?|credentials?(?:\.[^\\/]+)?|secrets?(?:\.[^\\/]+)?|[^\\/]+\.(?:pem|p12|pfx|key))($|[\\/])') {
                '{0}[SENSITIVE_PATH_REDACTED]' -f $statusPrefix
                continue
            }
        }
        elseif ($line -match '(?i)(^|[\\/])(?:\.env(?:\.[^\\/]+)?|credentials?(?:\.[^\\/]+)?|secrets?(?:\.[^\\/]+)?|[^\\/]+\.(?:pem|p12|pfx|key))($|[\\/])') {
            '[SENSITIVE_PATH_REDACTED]'
            continue
        }
        $line
    }
    return ($safeLines -join [Environment]::NewLine)
}

function Write-CommandLog {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][string]$Executable,
        [Parameter(Mandatory = $true)][string[]]$Arguments,
        [Parameter(Mandatory = $true)][string]$WorkingDirectory,
        [switch]$GitStatusOutput
    )

    $safeName = $Name -replace '[^A-Za-z0-9._-]', '_'
    $outputPath = Join-Path $logRoot ($safeName + '.log')
    $exitCode = 9009
    $rawLines = @()
    $pushed = $false

    Write-Host ('=> ' + $Name) -ForegroundColor Yellow
    try {
        Push-Location -LiteralPath $WorkingDirectory
        $pushed = $true
        $rawLines = @(& $Executable @Arguments 2>&1)
        $exitCode = [int]$LASTEXITCODE
    }
    catch {
        $rawLines = @($_.Exception.Message)
        $exitCode = 9009
    }
    finally {
        if ($pushed) { Pop-Location }
    }

    $rawText = (@($rawLines | ForEach-Object { [string]$_ }) -join [Environment]::NewLine)
    $safeText = Protect-Text -Text $rawText
    if ($GitStatusOutput) {
        $safeText = Protect-SensitivePathInStatus -Text $safeText
    }

    if ([string]::IsNullOrEmpty($safeText)) { $safeText = '[no output]' }
    $safeText | Out-File -FilePath $outputPath -Encoding utf8
    Write-Host $safeText
    Write-Host ('ExitCode={0} | Log={1}' -f $exitCode, $outputPath)

    $result = [pscustomobject]@{
        Name = $Name
        Executable = $Executable
        Arguments = ($Arguments -join ' ')
        ExitCode = $exitCode
        Log = $outputPath
        Output = $safeText
    }
    $script:CommandResults.Add($result)
    return $result
}

function Invoke-GitReadOnly {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][string[]]$Arguments,
        [switch]$GitStatusOutput
    )

    $allArguments = @('-C', $script:RepoRoot) + $Arguments
    return Write-CommandLog -Name $Name -Executable $script:GitExecutable `
        -Arguments $allArguments -WorkingDirectory $logRoot -GitStatusOutput:$GitStatusOutput
}

function Normalize-LocalPath {
    param([string]$PathValue)
    $full = [System.IO.Path]::GetFullPath($PathValue)
    $root = [System.IO.Path]::GetPathRoot($full)
    if ($full.Length -gt $root.Length) {
        $full = $full.TrimEnd([char[]]@([System.IO.Path]::DirectorySeparatorChar, [System.IO.Path]::AltDirectorySeparatorChar))
    }
    return $full
}

function Test-ExpectedOriginUrl {
    param([string]$UrlValue)

    if ([string]::IsNullOrWhiteSpace($UrlValue)) { return $false }
    $candidate = $UrlValue.Trim()
    $repositoryPath = $null

    # Formato SCP/SSH do Git: git@github.com:owner/repo.git
    if ($candidate -match '^(?:[^@/]+@)?github\.com:(?<repo>.+)$') {
        $repositoryPath = $Matches['repo']
    }
    else {
        $parsedUri = $null
        if ([System.Uri]::TryCreate($candidate, [System.UriKind]::Absolute, [ref]$parsedUri)) {
            if ($parsedUri.Host -ine 'github.com') { return $false }
            $repositoryPath = $parsedUri.AbsolutePath.Trim('/')
        }
        else {
            return $false
        }
    }

    $repositoryPath = $repositoryPath.Trim('/') -replace '(?i)\.git$', ''
    return ($repositoryPath -ieq 'superbenga123-lab/-ORION-IA')
}

function Get-OutputLines {
    param([AllowNull()][string]$Text)
    if ([string]::IsNullOrWhiteSpace($Text) -or $Text -eq '[no output]') { return @() }
    return @($Text -split "`r?`n" | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
}

function Get-TapSummary {
    param([string]$TapText)

    $tests = $null
    $passed = $null
    $failed = $null
    $skipped = 0
    $todo = 0
    $cancelled = 0

    $match = [regex]::Match($TapText, '(?im)^#\s*tests\s+(\d+)\s*$')
    if ($match.Success) { $tests = [int]$match.Groups[1].Value }
    if ($null -eq $tests) {
        $match = [regex]::Match($TapText, '(?m)^1\.\.(\d+)\s*$')
        if ($match.Success) { $tests = [int]$match.Groups[1].Value }
    }

    $match = [regex]::Match($TapText, '(?im)^#\s*pass\s+(\d+)\s*$')
    if ($match.Success) { $passed = [int]$match.Groups[1].Value }
    $match = [regex]::Match($TapText, '(?im)^#\s*fail\s+(\d+)\s*$')
    if ($match.Success) { $failed = [int]$match.Groups[1].Value }
    $match = [regex]::Match($TapText, '(?im)^#\s*skipped\s+(\d+)\s*$')
    if ($match.Success) { $skipped = [int]$match.Groups[1].Value }
    $match = [regex]::Match($TapText, '(?im)^#\s*todo\s+(\d+)\s*$')
    if ($match.Success) { $todo = [int]$match.Groups[1].Value }
    $match = [regex]::Match($TapText, '(?im)^#\s*cancelled\s+(\d+)\s*$')
    if ($match.Success) { $cancelled = [int]$match.Groups[1].Value }

    $individual = [System.Collections.Generic.List[string]]::new()
    foreach ($line in ($TapText -split "`r?`n")) {
        $entry = [regex]::Match($line, '^\s*(ok|not ok)\s+(\d+)(?:\s+-\s+(.+?))?(?:\s+#.*)?\s*$')
        if ($entry.Success) {
            $status = if ($entry.Groups[1].Value -eq 'ok') { 'PASS' } else { 'FAIL' }
            $testName = $entry.Groups[3].Value
            if ([string]::IsNullOrWhiteSpace($testName)) { $testName = '(nome não informado pelo TAP)' }
            $individual.Add(('{0}. {1} — {2}' -f $entry.Groups[2].Value, $status, $testName))
        }
    }

    if ($null -eq $passed) {
        $passed = ([regex]::Matches($TapText, '(?m)^\s*ok\s+\d+')).Count
    }
    if ($null -eq $failed) {
        $failed = ([regex]::Matches($TapText, '(?m)^\s*not ok\s+\d+')).Count
    }
    if ($null -eq $tests -and ($passed + $failed) -gt 0) {
        $tests = $passed + $failed
    }

    return [pscustomobject]@{
        Tests = $tests
        Passed = $passed
        Failed = $failed
        Skipped = $skipped
        Todo = $todo
        Cancelled = $cancelled
        Individual = $individual
    }
}

try {
    Start-Transcript -Path $transcriptPath -ErrorAction Stop | Out-Null
    $script:TranscriptStarted = $true

    # Evita refresh opcional do índice e prompts interativos do Git.
    $env:GIT_OPTIONAL_LOCKS = '0'
    $env:GIT_TERMINAL_PROMPT = '0'
    $env:GCM_INTERACTIVE = 'Never'

    Write-Section 'ORION-IA R01 — validação obrigatória da raiz'
    if ([System.Environment]::OSVersion.Platform -ne [System.PlatformID]::Win32NT) {
        throw 'Este coletor foi preparado para execução no Windows; sistema operacional divergente.'
    }

    if (-not (Test-Path -LiteralPath $RepoPath -PathType Container)) {
        throw ('RepoPath não existe ou não é diretório: ' + $RepoPath)
    }
    $resolvedRepoPath = (Resolve-Path -LiteralPath $RepoPath -ErrorAction Stop).Path
    $resolvedRepoPath = Normalize-LocalPath -PathValue $resolvedRepoPath
    Write-Host ('RepoPath resolvido: ' + $resolvedRepoPath)

    $gitCommand = Get-Command git -CommandType Application -ErrorAction SilentlyContinue
    if ($null -eq $gitCommand) { throw 'Git não foi encontrado no PATH.' }
    $script:GitExecutable = $gitCommand.Source
    $script:RepoRoot = $resolvedRepoPath

    $rootResult = Invoke-GitReadOnly -Name 'git-rev-parse-show-toplevel' -Arguments @('rev-parse', '--show-toplevel')
    if ($rootResult.ExitCode -ne 0 -or $rootResult.Output -eq '[no output]') {
        throw 'RepoPath não pertence a um checkout Git válido.'
    }
    $reportedGitRoot = Normalize-LocalPath -PathValue $rootResult.Output.Trim()
    if (-not [string]::Equals($reportedGitRoot, $resolvedRepoPath, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw ('RepoPath não é a raiz do checkout. Raiz Git=' + $reportedGitRoot + '; RepoPath=' + $resolvedRepoPath)
    }
    Write-Host 'Raiz Git corresponde exatamente a RepoPath.' -ForegroundColor Green

    Write-Section 'Validação do projeto e do remote origin'
    $fetchUrlResult = Invoke-GitReadOnly -Name 'git-origin-fetch-url' -Arguments @('remote', 'get-url', '--all', 'origin')
    $pushUrlResult = Invoke-GitReadOnly -Name 'git-origin-push-url' -Arguments @('remote', 'get-url', '--push', '--all', 'origin')
    $remoteListResult = Invoke-GitReadOnly -Name 'git-remote-v' -Arguments @('remote', '-v')

    if ($fetchUrlResult.ExitCode -ne 0) {
        throw 'Não foi possível ler o remote origin de fetch. Coleta/testes interrompidos.'
    }
    $fetchUrls = @(Get-OutputLines -Text $fetchUrlResult.Output)
    if ($fetchUrls.Count -eq 0) { throw 'Remote origin não possui URL de fetch.' }

    if ($pushUrlResult.ExitCode -ne 0) {
        throw 'Não foi possível ler o remote origin de push. Coleta/testes interrompidos.'
    }
    $pushUrls = @(Get-OutputLines -Text $pushUrlResult.Output)
    if ($pushUrls.Count -eq 0) { $pushUrls = $fetchUrls }

    $invalidFetch = @($fetchUrls | Where-Object { -not (Test-ExpectedOriginUrl -UrlValue $_) })
    $invalidPush = @($pushUrls | Where-Object { -not (Test-ExpectedOriginUrl -UrlValue $_) })
    if ($invalidFetch.Count -gt 0 -or $invalidPush.Count -gt 0) {
        throw 'O remote origin não corresponde integralmente a superbenga123-lab/-ORION-IA. Coleta/testes interrompidos.'
    }

    Write-Host 'Projeto confirmado: superbenga123-lab/-ORION-IA' -ForegroundColor Green
    Write-Host 'origin fetch URL(s):'
    $fetchUrls | ForEach-Object { Write-Host ('  ' + $_) }
    Write-Host 'origin push URL(s):'
    $pushUrls | ForEach-Object { Write-Host ('  ' + $_) }

    Write-Section 'Estado do checkout local — antes de qualquer teste'
    $statusResult = Invoke-GitReadOnly -Name 'git-status-short-branch' `
        -Arguments @('status', '--short', '--branch', '--untracked-files=all') -GitStatusOutput
    $branchResult = Invoke-GitReadOnly -Name 'git-branch-current' -Arguments @('branch', '--show-current')
    $headResult = Invoke-GitReadOnly -Name 'git-head' -Arguments @('rev-parse', 'HEAD')
    $unstagedResult = Invoke-GitReadOnly -Name 'git-unstaged-files' -Arguments @('diff', '--name-only') -GitStatusOutput
    $stagedResult = Invoke-GitReadOnly -Name 'git-staged-files' -Arguments @('diff', '--cached', '--name-only') -GitStatusOutput
    $untrackedResult = Invoke-GitReadOnly -Name 'git-untracked-files' `
        -Arguments @('ls-files', '--others', '--exclude-standard') -GitStatusOutput
    $historyResult = Invoke-GitReadOnly -Name 'git-local-history-50' -Arguments @('log', '--oneline', '-n', '50', 'HEAD')

    if ($statusResult.ExitCode -ne 0 -or $headResult.ExitCode -ne 0 -or
        $branchResult.ExitCode -ne 0 -or $unstagedResult.ExitCode -ne 0 -or
        $stagedResult.ExitCode -ne 0 -or $untrackedResult.ExitCode -ne 0) {
        throw 'Git status/branch/HEAD ou inventário de alterações falhou. Testes bloqueados por falha na validação local.'
    }

    $branchName = $branchResult.Output.Trim()
    if ([string]::IsNullOrWhiteSpace($branchName) -or $branchName -eq '[no output]') { $branchName = '[DETACHED HEAD]' }
    $headSha = $headResult.Output.Trim()
    if ($headSha -notmatch '^[0-9a-fA-F]{40,64}$') { throw 'HEAD local não retornou um SHA válido.' }

    $unstagedFiles = @(Get-OutputLines -Text $unstagedResult.Output)
    $stagedFiles = @(Get-OutputLines -Text $stagedResult.Output)
    $untrackedFiles = @(Get-OutputLines -Text $untrackedResult.Output)

    Write-Host ('Branch: ' + $branchName) -ForegroundColor Green
    Write-Host ('HEAD:   ' + $headSha) -ForegroundColor Green
    Write-Host ('Arquivos modificados não staged: ' + $unstagedFiles.Count)
    Write-Host ('Arquivos staged: ' + $stagedFiles.Count)
    Write-Host ('Arquivos não rastreados: ' + $untrackedFiles.Count)
    Write-Host 'Nenhuma alteração local será limpa, sobrescrita ou descartada.' -ForegroundColor Green

    Write-Section 'Estado dos arquivos ignorados — sem ler conteúdo'
    $relevantDirectories = @(
        '01-INTERFACE', '05-APLICACAO', 'packages', 'plugins', 'e2e',
        '03-MOTOR-IA', '07-CONFIGURACOES', '08-AGENTES', '12-FERRAMENTAS', '13-LOGS'
    )
    $ignoredPathspecs = [System.Collections.Generic.List[string]]::new()
    foreach ($relativeDirectory in $relevantDirectories) {
        if (Test-Path -LiteralPath (Join-Path $resolvedRepoPath $relativeDirectory) -PathType Container) {
            $ignoredPathspecs.Add($relativeDirectory)
        }
    }
    # Apenas nomes/estados Git; nenhum conteúdo de arquivos ignorados é aberto ou impresso.
    $ignoredPathspecs.Add('.env')
    $ignoredPathspecs.Add('.env.*')
    $ignoredPathspecs.Add('*.local')
    $ignoredArgs = @('status', '--short', '--ignored', '--untracked-files=normal', '--') + @($ignoredPathspecs.ToArray())
    $ignoredResult = Invoke-GitReadOnly -Name 'git-ignored-state-relevant-paths' `
        -Arguments $ignoredArgs -GitStatusOutput
    $ignoredLines = @(Get-OutputLines -Text $ignoredResult.Output)
    $ignoredCount = @($ignoredLines | Where-Object { $_ -match '^!!\s' }).Count
    Write-Host ('Entradas ignoradas identificadas (diretórios podem aparecer agregados): ' + $ignoredCount)
    Write-Host 'O comando registra apenas status e caminhos, nunca o conteúdo dos arquivos.'

    Write-Section 'Comparação com origin/main — sem sincronização'
    $trackingRefResult = Invoke-GitReadOnly -Name 'git-origin-main-local-ref' `
        -Arguments @('rev-parse', '--verify', 'refs/remotes/origin/main^{commit}')
    $trackingSha = $null
    if ($trackingRefResult.ExitCode -eq 0 -and $trackingRefResult.Output -match '^[0-9a-fA-F]{40,64}$') {
        $trackingSha = $trackingRefResult.Output.Trim()
        $trackingCompare = Invoke-GitReadOnly -Name 'git-compare-head-origin-main-local' `
            -Arguments @('rev-list', '--left-right', '--count', ('HEAD...{0}' -f $trackingSha))
        $trackingCommits = Invoke-GitReadOnly -Name 'git-commits-local-not-in-origin-main' `
            -Arguments @('log', '--oneline', ('{0}..HEAD' -f $trackingSha))
        Write-Host ('origin/main local: ' + $trackingSha)
        Write-Host ('Comparação HEAD...origin/main (local): ' + $trackingCompare.Output.Trim())
    }
    else {
        Write-Host 'A referência local origin/main não existe ou não pôde ser resolvida. Nenhum fetch será feito.' -ForegroundColor Yellow
    }

    $remoteMainResult = Invoke-GitReadOnly -Name 'git-ls-remote-origin-main' `
        -Arguments @('ls-remote', '--heads', 'origin', 'refs/heads/main')
    $liveRemoteSha = $null
    if ($remoteMainResult.ExitCode -eq 0) {
        $remoteMatch = [regex]::Match($remoteMainResult.Output, '(?m)^([0-9a-fA-F]{40,64})\s+refs/heads/main\s*$')
        if ($remoteMatch.Success) {
            $liveRemoteSha = $remoteMatch.Groups[1].Value
            Write-Host ('origin/main remoto consultado: ' + $liveRemoteSha)
            if ($trackingSha) {
                if ($trackingSha -ieq $liveRemoteSha) {
                    Write-Host 'A referência local origin/main coincide com o SHA remoto atual.' -ForegroundColor Green
                }
                else {
                    Write-Host ('ATENÇÃO: origin/main local está desatualizado/divergente. Local=' + $trackingSha + '; remoto=' + $liveRemoteSha) -ForegroundColor Yellow
                }
            }
            $catFileResult = Invoke-GitReadOnly -Name 'git-cat-file-live-origin-main' `
                -Arguments @('cat-file', '-e', ($liveRemoteSha + '^{commit}'))
            if ($catFileResult.ExitCode -eq 0) {
                $liveCompare = Invoke-GitReadOnly -Name 'git-compare-head-live-origin-main' `
                    -Arguments @('rev-list', '--left-right', '--count', ('HEAD...{0}' -f $liveRemoteSha))
                $liveCommits = Invoke-GitReadOnly -Name 'git-commits-local-not-in-live-origin-main' `
                    -Arguments @('log', '--oneline', ('{0}..HEAD' -f $liveRemoteSha))
                Write-Host ('Comparação HEAD...SHA remoto atual: ' + $liveCompare.Output.Trim())
            }
            else {
                Write-Host 'git cat-file -e falhou: o commit remoto atual não existe no object database local. Comparação contra o SHA remoto indisponível sem fetch.' -ForegroundColor Yellow
            }
        }
        else {
            Write-Host 'origin não retornou refs/heads/main. Comparação remota indisponível.' -ForegroundColor Yellow
        }
    }
    else {
        Write-Host 'git ls-remote falhou; a comparação remota ao vivo não pôde ser obtida. Nenhuma sincronização foi tentada.' -ForegroundColor Yellow
    }

    Write-Section 'Versões do ambiente'
    $nodeCommand = Get-Command node -CommandType Application -ErrorAction SilentlyContinue
    $nodeVersion = $null
    if ($null -ne $nodeCommand) {
        $nodeVersionResult = Write-CommandLog -Name 'node-version' -Executable $nodeCommand.Source `
            -Arguments @('--version') -WorkingDirectory $logRoot
        if ($nodeVersionResult.ExitCode -eq 0 -and $nodeVersionResult.Output -match 'v?(\d+\.\d+\.\d+)') {
            $nodeVersion = [version]$Matches[1]
        }
    }
    else {
        Write-Host 'Node.js não encontrado no PATH.' -ForegroundColor Yellow
    }

    $pnpmCommand = Get-Command pnpm -CommandType Application -ErrorAction SilentlyContinue
    $pnpmVersion = $null
    if ($null -ne $pnpmCommand) {
        $env:COREPACK_ENABLE_NETWORK = '0'
        $pnpmVersionResult = Write-CommandLog -Name 'pnpm-version-corepack-network-disabled' `
            -Executable $pnpmCommand.Source -Arguments @('--version') -WorkingDirectory $logRoot
        if ($pnpmVersionResult.ExitCode -eq 0) { $pnpmVersion = $pnpmVersionResult.Output.Trim() }
    }
    else {
        Write-Host 'PNPM não encontrado no PATH; nenhuma instalação será feita.' -ForegroundColor Yellow
    }

    Write-Host ('Node: ' + $(if ($null -ne $nodeVersion) { $nodeVersion.ToString() } else { 'AUSENTE/INVÁLIDO' }))
    Write-Host ('PNPM: ' + $(if ($pnpmVersion) { $pnpmVersion } else { 'AUSENTE/INVÁLIDO' }))
    if ($pnpmVersion -and $pnpmVersion -ne '12.16.1') {
        Write-Host 'ATENÇÃO: PNPM difere da versão declarada no projeto (12.16.1). Os testes usam Node diretamente; nenhuma instalação/atualização será feita.' -ForegroundColor Yellow
    }

    Write-Section 'Resumo de preflight — antes de eventual execução dos testes'
    Write-Host ('Projeto: superbenga123-lab/-ORION-IA')
    Write-Host ('Raiz: ' + $resolvedRepoPath)
    Write-Host ('Branch: ' + $branchName)
    Write-Host ('HEAD: ' + $headSha)
    Write-Host ('origin fetch: ' + ($fetchUrls -join '; '))
    Write-Host ('origin push: ' + ($pushUrls -join '; '))
    Write-Host ('Modificados não staged: {0}; staged: {1}; não rastreados: {2}; ignorados listados: {3}' -f `
        $unstagedFiles.Count, $stagedFiles.Count, $untrackedFiles.Count, $ignoredCount)
    Write-Host 'Status local completo: veja git-status-short-branch.log.'
    Write-Host 'Arquivos modificados/staged/não rastreados e histórico: consulte os logs individuais.'

    if (-not $RunTests) {
        Write-Host 'MODO COLETA: -RunTests não foi informado. Nenhuma suíte foi executada.' -ForegroundColor Green
    }
    else {
        Write-Section 'Execução expressamente autorizada por -RunTests'
        if ($null -eq $nodeVersion -or $nodeVersion -lt [version]'24.2.0') {
            throw 'Testes bloqueados: Node.js 24.2.0 ou superior é obrigatório.'
        }
        if ($statusResult.ExitCode -ne 0 -or $headResult.ExitCode -ne 0) {
            throw 'Testes bloqueados: falha na coleta de status/HEAD.'
        }

        $testSuites = @(
            [pscustomobject]@{
                Name = 'cloud-provider-lifecycle-security'
                RelativePath = '05-APLICACAO/tests/cloud-provider-lifecycle-security.test.cjs'
                ExpectedTests = 14
            },
            [pscustomobject]@{
                Name = 'local-first-session-consent'
                RelativePath = '05-APLICACAO/tests/local-first-session-consent.test.cjs'
                ExpectedTests = 7
            }
        )

        $suiteIndex = 0
        foreach ($suite in $testSuites) {
            $suiteIndex++
            $testPath = Join-Path $resolvedRepoPath $suite.RelativePath
            if (-not (Test-Path -LiteralPath $testPath -PathType Leaf)) {
                $script:SuiteResults.Add([pscustomobject]@{
                    Name = $suite.Name; RelativePath = $suite.RelativePath; ExpectedTests = $suite.ExpectedTests
                    Tests = $null; Passed = $null; Failed = $null; Skipped = $null; Todo = $null
                    ExitCode = 9009; Result = 'BLOCKED — arquivo não encontrado'; Log = $null
                })
                Write-Host ('Suíte bloqueada: arquivo ausente: ' + $suite.RelativePath) -ForegroundColor Red
                continue
            }

            $testResult = Write-CommandLog -Name ('test-{0:D2}-{1}-tap' -f $suiteIndex, $suite.Name) `
                -Executable $nodeCommand.Source `
                -Arguments @('--test', '--test-reporter=tap', $suite.RelativePath) `
                -WorkingDirectory $resolvedRepoPath
            $tapSummary = Get-TapSummary -TapText $testResult.Output

            $suiteState = 'PASS'
            if ($testResult.ExitCode -ne 0 -or $null -eq $tapSummary.Tests -or
                $tapSummary.Tests -ne $suite.ExpectedTests -or
                $tapSummary.Passed -ne $suite.ExpectedTests -or $tapSummary.Failed -gt 0 -or
                $tapSummary.Skipped -gt 0 -or $tapSummary.Todo -gt 0 -or $tapSummary.Cancelled -gt 0) {
                $suiteState = 'FAIL/INCONCLUSIVO'
                $script:ExitCode = 1
            }

            $individualPath = Join-Path $logRoot ('test-{0:D2}-{1}-individual-results.txt' -f $suiteIndex, $suite.Name)
            if ($tapSummary.Individual.Count -gt 0) {
                $tapSummary.Individual | Out-File -FilePath $individualPath -Encoding utf8
            }
            else {
                'O TAP não forneceu linhas individuais parseáveis. Consulte o log TAP completo.' |
                    Out-File -FilePath $individualPath -Encoding utf8
            }

            $script:SuiteResults.Add([pscustomobject]@{
                Name = $suite.Name
                RelativePath = $suite.RelativePath
                ExpectedTests = $suite.ExpectedTests
                Tests = $tapSummary.Tests
                Passed = $tapSummary.Passed
                Failed = $tapSummary.Failed
                Skipped = $tapSummary.Skipped
                Todo = $tapSummary.Todo
                ExitCode = $testResult.ExitCode
                Result = $suiteState
                Log = $testResult.Log
                IndividualResults = $individualPath
            })

            Write-Host ('Suíte: {0} | esperados={1} | encontrados={2} | aprovados={3} | reprovados={4} | skipped={5} | exit={6} | {7}' -f `
                $suite.Name, $suite.ExpectedTests, $tapSummary.Tests, $tapSummary.Passed, $tapSummary.Failed,
                $tapSummary.Skipped, $testResult.ExitCode, $suiteState)
            Write-Host ('Resultados individuais: ' + $individualPath)
        }

        if ($script:SuiteResults.Count -ne 2 -or @($script:SuiteResults | Where-Object { $_.Result -ne 'PASS' }).Count -gt 0) {
            $script:ExitCode = 1
        }

        # Confere se os testes deixaram alterações Git-detectáveis no checkout; nada é revertido.
        $statusAfterTests = Invoke-GitReadOnly -Name 'git-status-after-tests' `
            -Arguments @('status', '--short', '--branch', '--untracked-files=all') -GitStatusOutput
        if ($statusAfterTests.ExitCode -eq 0 -and $statusAfterTests.Output -ne $statusResult.Output) {
            Write-Host 'ATENÇÃO: o status Git mudou durante os testes. Nenhuma alteração foi revertida; inspecione os logs e o checkout.' -ForegroundColor Yellow
        }
        elseif ($statusAfterTests.ExitCode -ne 0) {
            Write-Host 'Não foi possível verificar o status após os testes; consulte o log do comando.' -ForegroundColor Yellow
        }
    }
}
catch {
    $safeError = Protect-Text -Text $_.Exception.Message
    Write-Host ('ERRO/BLOQUEIO: ' + $safeError) -ForegroundColor Red
    $safeError | Out-File -FilePath (Join-Path $logRoot 'fatal-error.log') -Encoding utf8
    if ($script:ExitCode -eq 0) { $script:ExitCode = 2 }
}
finally {
    # Sumário de cada chamada, inclusive falhas individuais do Git.
    if ($script:CommandResults.Count -gt 0) {
        $script:CommandResults |
            Select-Object Name, ExitCode, Executable, Arguments, Log |
            Export-Csv -Path $commandIndexPath -NoTypeInformation -Encoding UTF8
    }

    if ($script:SuiteResults.Count -gt 0) {
        $suiteLines = foreach ($suiteResult in $script:SuiteResults) {
            'Suite={0} | Expected={1} | Tests={2} | Passed={3} | Failed={4} | Skipped={5} | Todo={6} | ExitCode={7} | Result={8} | Log={9} | Individual={10}' -f `
                $suiteResult.Name, $suiteResult.ExpectedTests, $suiteResult.Tests, $suiteResult.Passed,
                $suiteResult.Failed, $suiteResult.Skipped, $suiteResult.Todo, $suiteResult.ExitCode,
                $suiteResult.Result, $suiteResult.Log, $suiteResult.IndividualResults
        }
        $suiteLines | Out-File -FilePath $testSummaryPath -Encoding utf8
    }
    else {
        'Testes não executados nesta coleta.' | Out-File -FilePath $testSummaryPath -Encoding utf8
    }

    $summaryLines = @(
        'ORION-IA R01 — resumo da coleta',
        ('RepoPath={0}' -f $RepoPath),
        ('RunTests={0}' -f [bool]$RunTests),
        ('LogRoot={0}' -f $logRoot),
        ('CommandCount={0}' -f $script:CommandResults.Count),
        ('SuiteCount={0}' -f $script:SuiteResults.Count),
        ('ScriptExitCode={0}' -f $script:ExitCode),
        'AVISO: inspecione todos os logs antes de compartilhá-los. O mascaramento é defesa adicional, não garantia de remoção de toda informação sensível.',
        'AVISO: a execução das suítes pode criar arquivos temporários de fixture definidos pelos próprios testes; os testes não devem modificar os arquivos do checkout.'
    )
    $summaryLines | Out-File -FilePath $summaryPath -Encoding utf8

    foreach ($environmentName in $environmentToRestore.Keys) {
        $oldValue = $environmentToRestore[$environmentName]
        switch ($environmentName) {
            'GIT_OPTIONAL_LOCKS' { $env:GIT_OPTIONAL_LOCKS = $oldValue }
            'GIT_TERMINAL_PROMPT' { $env:GIT_TERMINAL_PROMPT = $oldValue }
            'GCM_INTERACTIVE' { $env:GCM_INTERACTIVE = $oldValue }
            'COREPACK_ENABLE_NETWORK' { $env:COREPACK_ENABLE_NETWORK = $oldValue }
        }
    }

    if ($script:TranscriptStarted) {
        Stop-Transcript | Out-Null
    }
}

Write-Host ''
Write-Host ('Coleta encerrada. Código de saída: ' + $script:ExitCode) -ForegroundColor Cyan
Write-Host ('Logs e relatórios: ' + $logRoot)
Write-Host 'Inspecione os logs antes de compartilhá-los.' -ForegroundColor Yellow
exit $script:ExitCode