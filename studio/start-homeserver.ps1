# Local development only. For the isolated deployment use manage-access.ps1.
$ErrorActionPreference = "Stop"
$StudioDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot  = Split-Path -Parent $StudioDir
$EnvFile   = Join-Path $StudioDir ".env"

if (Test-Path $EnvFile) {
  Write-Host "[studio] .env 로드 중: $EnvFile" -ForegroundColor Cyan
  Get-Content $EnvFile | ForEach-Object {
    $line = $_.Trim()
    if (-not $line -or $line.StartsWith("#")) { return }
    $idx = $line.IndexOf("=")
    if ($idx -gt 0) {
      $k = $line.Substring(0, $idx).Trim()
      $v = $line.Substring($idx + 1).Trim()
      [Environment]::SetEnvironmentVariable($k, $v, "Process")
    }
  }
} else {
  Write-Host "[studio] studio/.env가 없습니다. studio/.env.example을 복사해 API 키와 비밀번호를 설정하세요." -ForegroundColor Yellow
}

if ($env:STUDIO_AUTH_MODE -and $env:STUDIO_AUTH_MODE -ne 'local') { throw "Use manage-access.ps1 for deployment." }
$env:STUDIO_AUTH_MODE = 'local'
$localCodex = $env:STUDIO_AI_PROVIDER -ne 'claude'
if ($localCodex) { $env:STUDIO_AI_PROVIDER = 'codex' }
if ($localCodex -and -not $env:STUDIO_CODEX_BIN) {
  $nativeCodex = Get-Command codex.exe -ErrorAction SilentlyContinue
  if ($nativeCodex) {
    $env:STUDIO_CODEX_BIN = $nativeCodex.Source
  } else {
    $app = Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1
    if ($app) { $env:STUDIO_CODEX_BIN = Join-Path $app.InstallLocation 'app\resources\codex.exe' }
  }
  if (-not $env:STUDIO_CODEX_BIN) { throw "Codex CLI 설치 후 STUDIO_CODEX_BIN에 codex.exe 경로를 지정하세요." }
}

if ($localCodex) {
  $port = if ($env:STUDIO_LOCAL_PORT) { [int]$env:STUDIO_LOCAL_PORT } else { 5185 }
  foreach ($p in @($port, ($port + 1))) {
    if (Get-NetTCPConnection -State Listen -LocalPort $p -ErrorAction SilentlyContinue) { throw "Port $p already in use." }
  }
  Write-Host "[studio] Local demo http://127.0.0.1:$port" -ForegroundColor Green
  & node (Join-Path $StudioDir "server/src/local.js")
  exit $LASTEXITCODE
}

Write-Host "[studio] 1/3 studio/server 시작 (http://127.0.0.1:4170)" -ForegroundColor Green
Start-Process -FilePath "node" -ArgumentList "src/index.js" -WorkingDirectory (Join-Path $StudioDir "server") -WindowStyle Hidden

Write-Host "[studio] 2/3 Twiiiins frontend 브릿지 모드 시작 (http://127.0.0.1:5173)" -ForegroundColor Green
Start-Process -FilePath "powershell" -ArgumentList @(
  "-NoProfile", "-Command",
  "`$env:VITE_STUDIO_BRIDGE='true'; `$env:VITE_DUMMY_DATA='true'; npm run dev -- --host 127.0.0.1 --port 5173 --strictPort"
) -WorkingDirectory (Join-Path $RepoRoot "frontend") -WindowStyle Hidden

Write-Host "[studio] 3/3 studio/web 시작 (http://127.0.0.1:5175)" -ForegroundColor Green
Start-Process -FilePath "powershell" -ArgumentList @(
  "-NoProfile", "-Command",
  "npm run dev -- --port 5175 --strictPort"
) -WorkingDirectory (Join-Path $StudioDir "web") -WindowStyle Hidden

Write-Host "[studio] Local development only http://127.0.0.1:5175" -ForegroundColor Cyan
