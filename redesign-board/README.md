# ELN 리디자인 비교판

> 상태: 설계 제안(혼자 보는 로컬 도구) · 갱신일: 2026-11-23 · 관련 문서: [DESIGN.md](../DESIGN.md), [CLAUDE.md](../CLAUDE.md)

실제 ELN 화면을 영역별 카드 34장으로 나눠 **AS-IS(지금) ↔ TO-BE(바꾼 시안)** 를 밀어서 비교하고, 마음에 드는 카드만 골라 Claude에게 보낼 수정 요청 프롬프트를 만드는 사이트다. 앱 코드는 바꾸지 않는다. TO-BE 사진은 실제 화면 위에 시안 CSS·JS를 덧씌워 찍은 것이다.

## 보기

```powershell
node redesign-board/serve.mjs
```

브라우저에서 http://localhost:4600 을 연다(127.0.0.1에서만 열림).

- 카드에 마우스를 올리면 AS-IS가 TO-BE로 바뀐다. 카드를 누르면 상세 창이 열린다.
- 상세 창: 사진 위 손잡이를 좌우로 밀어 비교(또는 나란히·AS-IS·TO-BE 보기). 사진 밖을 좌우로 밀거나 ← → 키로 다음 카드.
- 탭: 문제와 변경 / 차이점 / 레퍼런스 / DESIGN.md(규칙 원문 전·후) / 프롬프트.
- 카드 오른쪽 위 ✓ 또는 상세 창 ‘이 변경 고르기’로 고른다. 고른 것은 브라우저에 저장된다.
- 아래 띠의 ‘프롬프트 보기’ → 복사 → Claude Code 새 대화에 붙여 넣는다.

## 사진 다시 찍기

앱 화면이 바뀌어 사진을 새로 찍을 때만 쓴다. 시험용 합성 계정·합성 데이터만 쓴다.

```powershell
# 1) 시험용 백엔드(빈 e2e DB)와 화면 서버
cd frontend; node tests/e2e/start-backend.mjs   # 8000
cd frontend; npx vite --port 5173 --strictPort   # 다른 창에서
# 2) 합성 데이터 넣기 + 화면 전체 사진(capture/survey, 저장소에 넣지 않음)
node redesign-board/capture/survey.mjs
# 3) 카드별 AS-IS·TO-BE 사진(site/shots). 카드 ID를 주면 그 카드만
node redesign-board/capture/shots.mjs [C01 R03 ...]
# 4) 비교판 동작 확인(serve.mjs가 떠 있어야 함)
node redesign-board/capture/qa.mjs
```

`start-backend.mjs`는 실행할 때마다 e2e DB를 지운다. 그 뒤에는 `capture/survey/seed.json`을 지우고 2)부터 다시 한다.

## 카드 고치기

카드 내용·시안은 모두 [site/data/cards.js](site/data/cards.js) 한 파일에 있다. 사이트와 캡처 스크립트가 같이 읽는다.

| 필드 | 뜻 |
|---|---|
| `problems` / `changes` / `diffs` / `done` | 상세 창 ‘문제와 변경’·‘차이점’ 탭과 프롬프트에 들어간다 |
| `refs` | 레퍼런스 사이트와 무엇을 가져오는지 |
| `design` | DESIGN.md의 바뀌는 문장(전·후). 있으면 ‘DESIGN.md’ 탭이 생긴다 |
| `decision` | 바꿔야 하는 확정 결정(A-번호) |
| `capture` | 찍을 화면 주소·범위, TO-BE 시안 `css`/`js`, 두 상태 공통 준비 `prep` |
| `demo` | 움직임 카드의 살아 있는 시연 이름(`fade`·`stagger`·`pulse`·`shake`) |
