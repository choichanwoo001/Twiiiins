# Twiiiins Studio (`studio.twiiiins.com`)

본 사이트(`twiiiins.com`)와 격리되어 집 홈서버에서 실행되는 자동 수정 스튜디오 앱입니다 ([docs/studio-v2-spec.md](../docs/studio-v2-spec.md), [ADR-0006](../docs/adr/0006-isolate-site-editor-studio-app.md)).

- **디자인 테마:** Obsidian Studio (`#111113` / `#17171A` 다크 크롬 + `#C4A484` 웜 브론즈 포인트 + `#FFFFFF` 밝은 프리뷰 캔버스)
- **구조:**
  - `studio/server`: Node.js Express 백엔드 (독립 HttpOnly 세션 인증, `EDITOR`/`DEVELOPER` RBAC, 전역 작업 잠금 + 24h 만료 + 재시작 복구, `GLOSSARY.md` 자동 주입 Claude API 클라이언트, 파괴적 작업 이중 방어, Telegram 4등급 알림, append-only 감사 로그)
  - `studio/web`: Vue 3 + Vite Split View 프론트엔드

## 로컬 실행

```bash
# 1. 백엔드 (http://127.0.0.1:4170)
cd studio/server
npm install
npm run dev

# 2. 프론트엔드 (http://127.0.0.1:5175)
cd studio/web
npm install
npm run dev
```

로컬 기본 계정:
- 편집자: `editor` / `editor-dev-password`
- 개발자: `dev` / `dev-password`

## Windows 홈서버 원클릭 실행 (Docker 없이 경량 실행 + Cloudflare Tunnel)

```powershell
# 1) 최초 1회: cloudflared 설치 및 .env 준비
winget install --id Cloudflare.cloudflared
Copy-Item studio\.env.example studio\.env
# studio\.env에 ANTHROPIC_API_KEY, STUDIO_SESSION_SECRET, STUDIO_USERS_JSON 입력
# (도메인 연결 시 CLOUDFLARE_TUNNEL_TOKEN 입력 / 비워두면 무료 *.trycloudflare.com 임시 터널 실행)

# 2) 원클릭 실행
powershell -ExecutionPolicy Bypass -File .\studio\start-homeserver.ps1
```

## 홈서버 Docker 배포

```bash
cd studio
cp .env.example .env
# .env에 ANTHROPIC_API_KEY, STUDIO_SESSION_SECRET, STUDIO_USERS_JSON 등을 채운 뒤 실행

# 1) 초기 Cloudflare Tunnel 포함 실행
docker compose --profile tunnel up -d --build

# 2) 추후 자체 역프록시(Nginx/Caddy + DDNS)로 전환 시 (127.0.0.1:4180만 노출)
docker compose up -d --build
```
