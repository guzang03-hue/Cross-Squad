# Codex 지시서: 픽셀 판타지 레이아웃 재구성

작업 폴더는 이 prototype 폴더다. 먼저 ART_CONCEPT.md 를 읽는다.

## 목표
화면 구성을 새로 짠다. 기존 클래시 로얄식 배치(위 아레나 카드, 가운데 큰 대전 버튼, 아래 상자 4칸, 하단 탭)를 그대로 쓰지 않는다.
세계관은 대륙 엘다리온이고, 로비는 왕국 지도형이다. 모든 그래픽은 assets/px 의 픽셀 이미지만 쓴다.

## 픽셀 규칙 (가장 중요)
- 화면 프레임은 480x1120 이고 도트 하나는 화면 3px 이다. assets/px 의 PNG 는 실제 도트 해상도로 저장돼 있으므로 3배로 표시한다.
- 모든 이미지와 border-image 에 image-rendering: pixelated 를 적용한다(전역 `* { image-rendering: pixelated; }`).
- 9-slice 는 도트 단위 slice 값을 쓰고 border-image-width 는 slice 의 3배로 한다. 예: panel_parchment(32x32) 는 `border-image: url(assets/px/ui/panel_parchment.png) 8 fill / 24px / 0 stretch`.
  실제 모서리 장식 폭은 이미지를 열어 확인해 정한다. 패널 4종은 모서리 장식이 약 7~9도트다. 버튼(약 34x15)은 좌우 6도트, 위 4도트, 아래 5도트 정도다.
- 아이콘(16도트)은 48px, 상자(32도트)는 96px 처럼 3의 배수로만 표시한다. 작게 써야 하면 2배(32px)까지 허용한다.
- 배경 이미지(bg_map, bg_result, bg_battle, 160x373)는 #app 전체(480x1120)를 덮는다.
- 그라데이션, box-shadow 블러, 반투명 글로우, border-radius 둥근 모서리는 쓰지 않는다. 그림자가 필요하면 0 3px 0 #1b2340 처럼 블러 없는 단단한 그림자만 쓴다.
- 기존 assets/ui2 파스텔 리소스와 theme.css 의 border-image 들은 더 이상 쓰지 않는다. 새 스타일은 새 파일 pixel.css 에 작성하고 index.html 에서 style.css, outgame.css 다음에 불러온다. theme.css 는 index.html 에서 빼도 된다(파일은 지우지 말 것).

## 글꼴
assets/fonts/neodgm.woff2 (네오둥근모, OFL) 를 @font-face 로 등록하고 모든 글자에 쓴다.
네오둥근모는 16px 격자 글꼴이므로 글자 크기는 16px 또는 32px(제목), 작은 글씨는 16px 미만으로 줄이지 않는다. 숫자도 같은 글꼴.
-webkit-font-smoothing: none 과 font-smooth: never 를 적용한다. 글자 그림자는 1px 또는 2px 블러 없는 남색만.

## 리소스 목록 (assets/px)
- ui/: panel_parchment, panel_stone, panel_wood, panel_cloth, btn_blue, btn_red, btn_gold, btn_wood, slot_frame, slot_locked, scroll_track, scroll_thumb, bar_frame, ribbon, ring_avatar, tab_wood,
  ic_gold, ic_gem, ic_trophy, ic_sword, ic_heart, ic_shield, ic_timer, ic_lock, ic_star, ic_vs, ic_tab_map, ic_tab_barracks, ic_tab_shop, flag_blue, flag_red,
  chest_common, chest_rare, chest_epic, chest_legend (+ _open), card_back, castle. 크기는 ui/sizes.json.
- board.png (128x256, 4x8 칸, 칸당 32도트, 가운데 강), bg_map.png, bg_result.png, bg_battle.png.
- units/<id>.png (40x40 초상화), units/<id>/<view>_<pose>.png (40x40 스프라이트).
- 이펙트는 이미 assets/fx 에 프레임 스트립으로 들어가 있고 js/client.js 의 playFrames 가 재생한다. 건드리지 않는다.

## js/data.js 경로 교체
CS.ASSETS 의 unit, sprite, board 경로를 assets/px 쪽으로 바꾼다. client.js 의 UI_NAMES 와 uiPath 가 가리키는 아이콘, 상자, 배너도 assets/px/ui 로 바꾼다(없는 이름은 가장 가까운 새 리소스로 매핑: burst는 ic_star, crest_arena는 castle, frame_avatar_blue/violet은 ring_avatar, banner_win/lose/draw는 ribbon).

## 화면별 구성
1. 로비, 왕국 지도
   - 배경 bg_map 이 화면 전체. 아레나 1~5 지역 위치(화면 % 좌표): 1 초원 변경 (28.5%, 77.5%), 2 안개 숲 (51%, 65%), 3 붉은 협곡 (44%, 47%), 4 서리 고원 (51%, 34%), 5 왕도 성채 (72.5%, 19.5%).
   - 현재 아레나 지역에 flag_blue 를 꽂고 지역 이름을 panel_cloth 위 흰 글씨 이름표로 띄운다. 잠긴 지역은 ic_lock 을 작게 표시한다. 다음 아레나까지 트로피 진행도는 bar_frame 안에 금색 칸 채우기(도트 단위 계단식)로 표시한다.
   - 위쪽: panel_wood 현판 한 줄에 아바타(ring_avatar 안 초상화), 이름, 트로피, 골드, 보석.
   - 대전 시작: 현재 지역 깃발 아래에 btn_red 큰 버튼 "출정" 과 그 옆 모드 전환(단판/3판 2선승)을 btn_wood 두 개로.
   - 상자 4칸: 화면 아래쪽 panel_wood 선반 위에 slot_frame 4개(잠금 중이면 slot_locked). 타이머는 ic_timer 와 숫자.
   - 하단 탭 3개: 지도, 병영, 상점. tab_wood 위에 아이콘(ic_tab_map, ic_tab_barracks, ic_tab_shop)과 16px 글씨. 선택된 탭은 3px 위로 올라오고 금색 테두리.
2. 병영(카드 탭): 덱 8장은 panel_stone 위 무기 거치대처럼 4x2 칸, 카드 모음은 panel_parchment 위 명부 목록(행마다 초상화, 이름, 레벨, 진행도). 스크롤 영역에는 scroll_track/scroll_thumb 로 만든 픽셀 스크롤바를 쓴다(::-webkit-scrollbar 로 track 과 thumb 에 이미지 적용, 폭 27px).
3. 매칭: bg_map 위에 내 깃발(flag_blue)과 상대 깃발(flag_red)이 지도 양쪽에서 가운데로 다가오는 연출, 가운데 ic_vs. 안내 문구는 panel_parchment.
4. 분배(계약): panel_parchment 계약서 위에 후보 카드 2장. 카드 프레임은 slot_frame 9-slice, 초상화는 40도트를 3배(120px)로.
5. 배치와 전투: bg_battle 위에 board.png 를 4:8 비율로 표시(가능하면 정확히 3배 = 384x768 또는 화면에 맞는 정수 배율). 칸 크기는 board 의 32도트 격자와 정확히 맞아야 한다. 유닛 스프라이트는 기존 위치 계산을 유지하되 image-rendering pixelated, 숨쉬기 애니메이션은 scale 대신 1도트(3px) 위아래 steps 애니메이션으로 바꾼다. HUD 는 panel_wood 가로 바.
6. 결과: bg_result. 승리면 양쪽 탑 깃대 꼭대기(화면 좌표 약 (72px, 135px), (408px, 135px))에 flag_blue, 패배면 flag_red 를 꽂는다. "승리"/"패배" 글자는 ribbon 9-slice 위 32px 흰 글씨. 트로피 변화와 보상 상자는 panel_parchment.
7. 상자 열기 모달: panel_cloth 위, chest_*_open 이미지 3배.

## 하지 말 것
- js/server.js, battle.js, bot.js, rng.js 게임 로직 변경 금지. client.js 는 마크업, 클래스, 에셋 경로 위주로만 바꾼다.
- 새 이미지 생성 금지. assets/px 리소스만 쓴다.
- 문서나 주석에 화살표 문자와 가운데점을 쓰지 않는다.

## 검증
- node --check js/*.js.
- .ui-qa 의 Playwright 스크립트(run_checks.py 등)를 새 화면 구조에 맞게 고쳐 로비, 병영, 매칭, 분배, 배치, 전투, 결과, 상자 열기를 모두 찍고 .ui-qa/screenshots 에 저장. pageerror 0.
- 스크린샷에서 흐릿한(보간된) 이미지가 없는지, 글자가 네오둥근모인지 확인.
- 끝나면 바꾼 파일과 화면별 요약을 출력하고 .ui-qa/README.md 에 한국어로 짧게 기록.
