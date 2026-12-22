# 0011. Google 전용 캘린더의 최초 생성 결과가 불확실하면 멤버가 확인한다

생성 요청의 응답을 잃으면 Google에 이미 전용 캘린더가 생겼을 수 있다. 자동으로 찾으려면 모든 구독 캘린더의 목록 정보에 접근해야 하므로 기존 앱 전용 권한을 유지하고, 해당 멤버가 Google에서 확인한 뒤 명시적으로 다시 만들 때까지 생성을 멈춘다. 같은 계정의 재승인이나 서버 재시작으로 확인 절차를 건너뛰지 않는다.

[Google Calendar 목록 조회 권한](https://developers.google.com/workspace/calendar/api/v3/reference/calendarList/list)
