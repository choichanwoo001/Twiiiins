# Booking HQ와 Google Calendar 연결

## 멤버가 사용하는 방법

1. 본인의 Booking HQ 계정으로 로그인하고 Calendar에서 달력 아래 Google Calendar를 누른다.
2. 내 Google 계정 연결을 선택하고 사용할 Google 계정으로 동의한다. 관리자의 대리 로그인으로는 연결 상태를 보거나 변경할 수 없다.
3. Google Calendar의 내 캘린더에서 TWIIIINS를 켠다. 연결한 멤버마다 전용 캘린더가 하나 생긴다. 다른 멤버가 등록한 확정 공연도 함께 보인다.
4. 공연 수정과 삭제는 Booking HQ에서 한다. 연결을 해제하면 이후 전송이 중단되고 기존 Google 일정은 남는다. 권한 철회 실패 안내가 보이면 [Google 계정 연결 관리](https://myaccount.google.com/connections)에서 직접 삭제한다.

## 운영자 설정

- [Google Cloud 콘솔](https://console.cloud.google.com/)에서 팀 프로젝트를 선택하고 [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com)를 활성화한다.
- Google Auth Platform에서 앱 이름과 지원 이메일, 대상 사용자를 설정한다. 외부 앱을 테스트 모드로 쓰는 동안 각 멤버가 실제로 사용할 Google 이메일을 테스트 사용자로 등록한다. 테스트 모드의 갱신 토큰은 일반적으로 7일 후 만료되므로 장기 운영 전 게시 상태와 Google 검증 요건을 확인한다.
- 데이터 액세스에는 `openid`, `email`, `https://www.googleapis.com/auth/calendar.app.created`를 사용한다. 앱이 생성한 보조 캘린더에만 일정 권한을 요청한다.
- [OAuth 클라이언트](https://console.cloud.google.com/auth/clients)를 웹 애플리케이션 유형으로 만들고 승인된 리디렉션 URI에 `https://twiiiins.com/google-calendar-callback.html`을 등록한다. 로그인한 원본 주소와 콜백 원본 주소가 같아야 브라우저의 Booking HQ 세션을 사용할 수 있다. 운영에서는 https://twiiiins.com 으로 접속한다.
- 아래 세 값을 GitHub Actions 저장소 시크릿에 함께 등록한다. 클라이언트 비밀과 암호화 키를 프런트엔드 환경변수, 소스 코드, 채팅에 넣지 않는다.

| 이름 | 용도 |
| --- | --- |
| `GOOGLE_CALENDAR_CLIENT_ID` | 웹 클라이언트 ID |
| `GOOGLE_CALENDAR_CLIENT_SECRET` | 같은 클라이언트의 비밀 값 |
| `GOOGLE_CALENDAR_KEY` | 별도 생성한 난수 32바이트의 표준 Base64 인코딩. 예를 들어 로컬 보안 터미널에서 `openssl rand -base64 32`로 생성한다. 백업과 분리하여 보관하고 배포 때마다 재생성하지 않는다. |

세 설정이 모두 비어 있으면 OAuth와 작업자가 비활성화된다. 운영 배포는 `scripts/migrate-booking.sql`과 Nginx 콜백 설정을 포함해야 한다. 로컬에서는 별도 테스트 클라이언트를 쓰고 백엔드의 `GOOGLE_CALENDAR_ORIGIN`을 예를 들어 `http://localhost:5173`으로 지정한다. 해당 원본에 `/google-calendar-callback.html`을 붙인 전체 주소도 Google에 등록한다. ZIP 예시 서버는 외부 통신 및 예약 작업을 끈 격리 환경이다. 실제 테스트에는 외부 통신이 가능한 환경과 합성 공연 데이터를 사용한다.

## 동기화 범위와 복구

- 최초 생성 응답이 끊기면 해당 멤버의 동기화만 멈춘다. Google Calendar에서 해당 계정의 내 캘린더를 확인한다. 이미 TWIIIINS가 있으면 중복 방지를 위해 다시 만들지 않는다. 기존 일정이 있거나 어느 달력인지 불확실하면 운영자에게 확인한다. 사용 중인 달력이 없음을 확인한 본인만 새 달력 만들기를 승인한다. 같은 계정으로 재연결해도 이 확인은 유지된다. [ADR 0011](adr/0011-google-calendar-creation-recovery.md)

- 첫 승인일은 유럽 베를린 시간 기준이다. 종료일이 해당 날짜 이상이고 검토가 끝난 공연만 보낸다. 시작일과 종료일은 종일 일정으로 전송하며 Google 종료일은 마지막 공연일의 다음 날이다. 공연명, 도시, 날짜와 중복 방지용 내부 공연 ID만 전송한다. 가용 여부, 메모, 연락처, 섭외 후보, 검토 중인 공연은 제외한다.
- 서버 한 대에서 30초 간격으로 활성 계정별 변경을 검사한다. 변경이 없으면 12시간마다 대조한다. Google에서 직접 바꾼 공연은 다음 대조 때 Booking HQ 값으로 돌아온다. 공연 삭제, 검토 중으로 변경, 전체 복원으로 사라진 공연은 해당 앱이 표시한 Google 일정에서만 제거한다. 캘린더에 직접 추가한 별도 일정은 유지한다.
- 일시 실패는 다음 검사 때 다시 시도한다. 권한이 만료되거나 전용 캘린더가 사라지면 재연결을 안내한다. 같은 Google 계정으로 재연결할 때 기존 전용 캘린더를 재사용하기 위해 연결 해제 시 계정 식별자 해시와 캘린더 ID를 보관한다. 이메일과 암호화된 토큰은 지운다.
- OAuth 요청은 현재 로그인 세션에 묶인 10분짜리 일회용 state와 PKCE를 쓴다. 승인 도중 서버를 재시작하면 다시 연결해야 한다. 갱신 토큰은 사용자 ID를 인증 데이터로 쓴 AES-256-GCM으로 암호화한다. Booking HQ JSON에는 연결 정보가 들어가지 않으며 전체 DB 백업에는 암호문이 포함된다.

## 실제 연결 전 점검

생성 확인이 끝나기 전에 다른 Google 계정으로 바꾸면 이전 계정의 식별자 해시만 별도 보존한다. 해당 계정으로 돌아왔을 때 본인이 새 달력 생성을 확인하면 이 보류 기록을 삭제한다.

테스트 사용자가 각각 동의한 뒤 하루짜리 공연과 이틀짜리 공연을 등록하고 Google에서 날짜와 개수를 확인한다. 이름과 날짜를 바꾸고 삭제한 다음 개인 일정이 유지되는지 확인한다. 한 계정만 해제하고 나머지 계정은 계속 갱신되는지 확인한다. 자동 테스트에서는 Google 요청과 응답을 모의한다.

[공식 OAuth 웹 서버 가이드](https://developers.google.com/identity/protocols/oauth2/web-server) · [Calendar API 권한](https://developers.google.com/workspace/calendar/api/auth) · [Google OAuth 토큰 만료 조건](https://developers.google.com/identity/protocols/oauth2#expiration)
