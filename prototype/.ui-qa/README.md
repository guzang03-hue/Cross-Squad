# UI 패널 검증 (2026-11-19)

변경: theme.css, js/client.js(결과 스코어에 클래스 1개 추가).
기존 assets/ui2 PNG만 재사용했으며 이미지와 게임 로직 파일은 수정하지 않았다.

## Pillow 측정
명세와 manifest에는 크기와 투명 여부는 있지만 숫자 9-slice 여백은 없다.
measurements.json에 12개 PNG의 크기, alpha>=128 경계, 중앙 RGBA, 중앙 수평/수직 구간을 기록했다.
- panel_white: 256×256, 불투명 bbox (4,4,252,252), 직선 외곽선 약 4px. 모서리 보석은 30px 안쪽. 32 fill / 16px 적용.
- panel_sky: 256×256, 같은 bbox와 약 4px 외곽선. 둥근 모서리와 하이라이트 보존을 위해 40 fill / 20px 적용.
- frame_slot: 192×192, bbox (4,4,188,188), 약 5px 외곽선, 곡선은 약 37px까지. 40 fill / 12px 적용.
- bar_header: 1024×160, 중앙 수직 여백 16px, 잉크 8~9px, 좌우 장식 끝 약 116px. 40 120 fill / 10px 30px 적용.
- frame_card_*: 256×352, 중앙 alpha=0, 프레임 안쪽 경계 21~29px. 기존 48 / 16px는 모서리 보존에 적절해 유지하고 흰 배경을 테두리 아래까지 채웠다.
- 버튼: 512×144, 여백 4px, 외곽선 약 5~6px. 기존 가로 분할 0 90 fill / 0 30px는 캡과 중앙을 정상 표시하여 유지했다.
기존 64 fill / 18px 자체는 유효한 CSS지만 약 4px 외곽선을 1.1px까지 줄였다. 실제 패널 소실 원인은 뒤쪽 border-image:none 덮어쓰기와 누락된 컨테이너였다.

## 실행 검증
Python http.server(127.0.0.1:8765) + Playwright/설치된 Chrome headless.
실제 UI로 로비 → 카드/상세 → 매칭 → 분배 → 배치 → 전투 → 결과 → 상자 상세/열기/골드/요약을 진행.
스크린샷 13개는 screenshots 폴더에 있다. 콘솔 pageerror 없음. node --check js/client.js 통과.
360×780에서는 실제 computed style의 PNG source, fill, 이미지 테두리 폭, 패널의 가로 화면 범위를 검사했고 모두 통과했다(computed-styles.json).
결과 캡처는 단판 패배 상태다. 승리/무승부/3판 스코어/보상 가득 참 등 모든 분기까지 실행한 것은 아니다.
상점은 원래 비활성 버튼만 있고 화면 템플릿이 없어 별도 화면을 구현하지 않았다.

## 재실행
Python에 pillow와 playwright를 설치하고 프로젝트 루트에서 measure.py, check.py, mobile.py를 실행한다.
먼저 python -m http.server 8765 --bind 127.0.0.1을 실행한다.
검증 스크립트의 Chrome 실행 경로는 이 PC 설치 경로를 사용한다.

## 캐릭터 팔레트 적용 (2026-11-19)
theme.css, style.css, outgame.css의 배색을 변경했다. 나는 로열 블루 #2f5bea, 상대는 크림슨 #e0413b, 보상은 금색 #f5b324, 회복과 준비는 에메랄드 #1fa463을 사용한다. 패널은 크림색, 외곽선과 본문은 남색 #1b2340이다. 등급은 회청색, 로열 블루, 보라색, 금색 순서다.
UI 그라데이션과 글로우를 없애고 단색 면과 단단한 그림자로 정리했다. 유닛 바닥 타원 그림자만 기존 그라데이션을 유지한다. 금색 버튼과 진행바의 글자는 남색이다.
assets/ui2 전체 원본은 _pastel_backup에 보관했다. recolor.py는 백업에서 HSV 계열을 판별하여 PNG 45개를 재채색하고 _preview.png를 다시 만든다. 주요 원본색을 기준으로 경계색을 보간하여 색상 경계의 얼룩을 줄였다. 모든 PNG의 크기와 알파 일치를 검사한 결과는 recolor-report.json에 기록한다. 게임 로직, 캐릭터 스프라이트, 레이아웃과 9-slice 수치는 변경하지 않았다.
run_checks.py는 로컬 HTTP 서버를 시작하고 기존 check.py와 mobile.py를 실행한 뒤 서버를 종료한다. 이 PC에서는 C:/Program Files/Comfy Desktop/resources/bootstrap-python/python.exe를 사용한다. 검증 결과는 check-results.json과 각 스크립트의 log 파일에 남긴다. screenshots의 전체 흐름 12장과 모바일 1장을 갱신하며 pageerror가 있으면 실패 처리한다.
최종 실행에서 두 스크립트 모두 통과했고 pageerror는 0건이었다. 승리 결과와 상자 보상 화면을 확인했으며 360x780의 패널 범위와 이미지 테두리 검사도 통과했다. 검증 서버는 종료했다. review.png는 전체 화면을 모아 검토한 이미지다.

팔레트 후속 보정: 백업 원본에서 PNG 45개를 재생성하고 배경 채도, 베이지 포장석, 남색 외곽선과 경계 픽셀을 보정했다. 크기와 알파를 유지하고 screenshots/compare_bg.png에 원본 비교를 저장했다.
최종 run_checks.py 실행으로 전체 흐름과 모바일 스크린샷을 갱신했으며 두 검사 모두 통과했다. pageerror 0건을 확인하고 검증 서버를 종료했다.
