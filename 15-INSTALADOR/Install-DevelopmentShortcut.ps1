param(
  [ValidateSet('Desktop', 'StartMenu')]
  [string]$Location = 'Desktop'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$launcher = Join-Path $root 'ORION IA - Desenvolvimento.vbs'
$icon = Join-Path $root '04-IDENTIDADE-VISUAL\ORION-ATALHO-ICON.ico'
if (-not (Test-Path -LiteralPath $launcher -PathType Leaf)) { throw "Launcher ausente: $launcher" }
if (-not (Test-Path -LiteralPath $icon -PathType Leaf)) { throw "Ícone ausente: $icon" }
$shell = New-Object -ComObject WScript.Shell
$folder = if ($Location -eq 'Desktop') {
  [Environment]::GetFolderPath('Desktop')
} else {
  Join-Path ([Environment]::GetFolderPath('Programs')) 'ORION IA'
}
New-Item -ItemType Directory -Path $folder -Force | Out-Null
$shortcutPath = Join-Path $folder 'ORION IA - Desenvolvimento.lnk'
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $launcher
$shortcut.Arguments = ''
$shortcut.WorkingDirectory = $root
$shortcut.IconLocation = "$icon,0"
$shortcut.WindowStyle = 1
$shortcut.Save()
Write-Output $shortcutPath
