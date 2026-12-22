<#
.SYNOPSIS
  Windows 홈서버 원클릭 실행 스크립트 (Twiiiins Studio + Twiiiins Live Bridge + Cloudflare Tunnel)
.DESCRIPTION
  1. studio/.env 로드 (없으면 기본 로컬 설정으로 동작)
  2. studio/server (4170), frontend 브릿지 모드 (5173), studio/web (5175) 백그라운드 실행
  3. cloudflared 설치 시:
     - CLOUDFLARE_TUNNEL_TOKEN이 설정되어 있으면 정식 도메인 터널 실행
     - 토큰이 비어 있으면 도메인 없이 무료 임시 Quick Tunnel (*.trycloudflare.com) 실행
#>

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

Write-Host "[studio] 1/3 studio/server 시작 (http://127.0.0.1:4170)" -ForegroundColor Green
Start-Process -FilePath "node" -ArgumentList "src/index.js" -WorkingDirectory (Join-Path $StudioDir "server") -WindowStyle Minimized

Write-Host "[studio] 2/3 Twiiiins frontend 브릿지 모드 시작 (http://127.0.0.1:5173)" -ForegroundColor Green
Start-Process -FilePath "powershell" -ArgumentList @(
  "-NoProfile", "-Command",
  "`$env:VITE_STUDIO_BRIDGE='true'; `$env:VITE_DUMMY_DATA='true'; npm run dev -- --port 5173"
) -WorkingDirectory (Join-Path $RepoRoot "frontend") -WindowStyle Minimized

Write-Host "[studio] 3/3 studio/web 시작 (http://127.0.0.1:5175)" -ForegroundColor Green
Start-Process -FilePath "powershell" -ArgumentList @(
  "-NoProfile", "-Command",
  "npm run dev -- --port 5175"
) -WorkingDirectory (Join-Path $StudioDir "web") -WindowStyle Minimized

$cloudflared = Get-Command cloudflared -ErrorAction SilentlyContinue
if (-not $cloudflared) {
  Write-Host ""
  Write-Host "[tunnel] cloudflared가 아직 설치되어 있지 않습니다." -ForegroundColor Yellow
  Write-Host "         설치 명령: winget install --id Cloudflare.cloudflared" -ForegroundColor Gray
  Write-Host "         로컬 접속: http://localhost:5175" -ForegroundColor Cyan
  exit 0
}

$token = $env:CLOUDFLARE_TUNNEL_TOKEN
if ($token) {
  Write-Host "[tunnel] 정식 Cloudflare Tunnel 연결 중 (CLOUDFLARE_TUNNEL_TOKEN 사용)..." -ForegroundColor Cyan
  & cloudflared tunnel --no-autoupdate run --token $token
} else {
  Write-Host "[tunnel] CLOUDFLARE_TUNNEL_TOKEN이 비어 있어 무료 임시 Quick Tunnel을 시작합니다 (*.trycloudflare.com)..." -ForegroundColor Cyan
  & cloudflared tunnel --no-autoupdate --url http://127.0.0.1:5175
}
