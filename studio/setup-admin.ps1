# Run as the dedicated Windows account, in a fresh server clone.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot -Parent
$Runtime = Join-Path $PSScriptRoot 'run'
$Settings = Join-Path $PSScriptRoot '.env.access'
$Demo = Join-Path $Root '.local\studio-demo'
function Assert-StudioExit([string]$Step) {
  if ($LASTEXITCODE -ne 0) { throw "$Step failed ($LASTEXITCODE)" }
}
Push-Location $Root
try {
  foreach ($Tool in 'git.exe','node.exe','npm.cmd','ssh.exe','ssh-keygen.exe') {
    Get-Command $Tool -ErrorAction Stop | Out-Null
  }
  if ([int](& node.exe -p "process.versions.node.split('.')[0]") -lt 24) { throw 'Install Node.js 24 LTS.' }
  $Changes = & git.exe status --porcelain
  Assert-StudioExit 'Git status'
  if ($Changes -or (Test-Path -LiteralPath $Demo)) { throw 'Use a clean, dedicated server clone.' }
  if (Test-Path -LiteralPath $Settings) {
    if (-not (Select-String -LiteralPath $Settings -Pattern '^STUDIO_AUTH_MODE=admin$' -Quiet)) {
      throw 'Another access configuration exists.'
    }
  } else {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot '.env.admin.example') -Destination $Settings
  }
  New-Item -ItemType Directory -Force -Path $Runtime | Out-Null
  $Sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  & icacls.exe $Runtime /inheritance:r /grant:r ("*{0}:(OI)(CI)F" -f $Sid)
  Assert-StudioExit 'Restrict runtime folder'
  foreach ($Dir in 'frontend','studio/server','studio/web') {
    & npm.cmd --prefix $Dir ci
    Assert-StudioExit "npm ci $Dir"
  }
  & node.exe frontend/node_modules/playwright/cli.js install chromium
  Assert-StudioExit 'Chromium'
  & node.exe studio/server/src/supervisor.js build-admin
  Assert-StudioExit 'Build'
  if (-not (Test-Path -LiteralPath (Join-Path $Runtime 'admin.json'))) {
    & node.exe studio/server/src/admin.js
    Assert-StudioExit 'Administrator'
  }
  if (-not (Test-Path -LiteralPath (Join-Path $Runtime 'tunnel_key'))) {
    & node.exe -e "require('node:child_process').execFileSync('ssh-keygen.exe',['-q','-t','ed25519','-C','studio-tunnel','-N','','-f','studio/run/tunnel_key'])"
    Assert-StudioExit 'Tunnel key'
  }
  & node.exe studio/server/src/supervisor.js check
  Assert-StudioExit 'Configuration'
  Write-Host 'Ready for OCI setup. Only transfer the public file studio/run/tunnel_key.pub.'
  Write-Host 'See studio/INSTALL.md for Codex login, SSH verification and startup.'
} finally { Pop-Location }
