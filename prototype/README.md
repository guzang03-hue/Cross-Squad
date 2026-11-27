# 크로스 스쿼드 프로토타입 (임시 AI 대전)

기획서 `../캐주얼 PVP 기획서_교차드래프트.md` v0.4 기준 첫 초안. 상대는 임시 AI.

## 실행
```bash
python -m http.server 5517 --directory prototype
```
브라우저에서 http://localhost:5517 (파일을 더블클릭으로 열면 이미지 확인이 막힐 수 있어 서버로 띄움)

## 구조 — 실시간 멀티플레이 확장을 전제로 나눔
| 파일 | 역할 | 멀티플레이 확장 시 |
|---|---|---|
| `js/rng.js` | 시드 RNG | 서버로 이동 |
| `js/data.js` | 카드 16종, 임시 프로필, 자동 배치·배치 검증 | 공용 |
| `js/battle.js` | 결정론 전투 시뮬레이션 → 이벤트 로그 | Cloud Functions |
| `js/server.js` | 방(Room): 분배·배치·전투·트로피 판정, `getView(uid)`로 허용 정보만 전달 | Cloud Functions |
| `js/transport.js` | `LocalTransport` (지연 60ms 흉내) | `FirebaseTransport`로 교체 (RTDB public/private/commits) |
| `js/bot.js` | 임시 AI — 사람과 같은 transport 로 접속, 공개 정보만 사용 | 사람 플레이어로 대체 |
| `js/client.js` | 화면: 로비·매칭·분배·배치·전투 재생·결과 | 그대로 |

- 클라는 판정하지 않는다: 선택(commit)만 보내고, 서버가 준 view 와 전투 로그만 그린다.
- 상대가 고른 카드·상대 레벨·상대 배치는 전투 시작 전까지 클라로 **전송되지 않는다**.

## 리소스 (Codex 생성)
`assets/units/<카드id>.png`, `assets/skills/<스킬id>.png`, `assets/board/arena.png`.
파일이 없으면 역할 색 원 + 글자로 대체 표시 (`.svg`도 인식).

## 프로토타입에서 기획과 다른 점
- 카드가 16종이라 상위 티어 덱 3개 간 카드 중복을 허용 (기획 [가정]: 중복 불가)
- 모드는 로비에서 수동 선택 (기획: 티어 5, 1,200 트로피 기준 자동)
- 매칭은 연출만 하고 항상 임시 AI와 대전, 트로피는 브라우저에만 저장
