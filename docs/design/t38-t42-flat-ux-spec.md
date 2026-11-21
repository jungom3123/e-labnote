# T38~T42 플랫 디자인·화면 공통 UX 구현 명세

> 설계 제안(책임자 결정 2026-11-17 반영 — A-107~A-118, 구현 전) · 갱신: 2026-11-21 · 관련: [결정 기록 A-107~A-118·D-43~D-47](../decisions/decision-log.md), [DESIGN.md](../../DESIGN.md)(T38에서 다시 씀), [구현 계획 T38~T42](../plans/implementation-plan.md), [추적표](../plans/traceability.md), [인수 시험](../testing/acceptance-and-operations.md), [T34 작업 공간 명세](t34-workspace-tabs-spec.md), [홈 런처 설계](home-launcher-spec.md), [T37 명세](t37-result-table-format-spec.md)

프론트엔드 개발자가 T38 → T42를 **차례로** 구현하기 위한 작업 지시서다. 책임자가 정한 것은 2장의 A-107~A-118 문장뿐이고, 값·이름·구현 방법은 **설계 제안**(D-43~D-47)이다. 코드 식별자는 영문 그대로 쓴다. 코드 확인은 2026-11-17 `feat/t38-flat-design`(= `main` b928ced) 기준이다. 아직 아무것도 구현·실행하지 않았다.

## 0. 작업 분담과 파일 범위 (모듈 경계)

**백엔드는 다섯 작업 모두 변경 없음.** 새 끝점·모델·마이그레이션·권한·감사 이벤트가 없다. 쓰는 끝점은 전부 이미 있다(`POST /exports`·`GET /exports/{id}`·`GET /exports/{id}/download`, `GET·POST /notes/{id}/comments` — 응답에 `created_at`이 이미 있다, `backend/apps/comments/services.py`). 각 작업의 검증에 `git diff --stat backend/`가 비어 있음을 넣는다.

작업은 병렬이 아니라 **쌓는 브랜치**다(`styles.css`·`main.tsx`·화면 파일을 여러 작업이 고친다). 앞 작업이 병합(또는 검토 통과)된 뒤 다음 작업을 시작한다.

| 작업 | 브랜치(제안) | 건드리는 범위 | 건드리지 않는 범위 |
|---|---|---|---|
| T38 플랫 디자인 바탕 | `feat/t38-flat-design` | `DESIGN.md`(다시 씀), `frontend/src/styles.css`, **새** `frontend/src/features/nav/Hint.tsx`, 버튼 줄·긴 설명 글이 있는 화면 TSX(3.7 표), **새** `frontend/src/design/tokens.test.ts`, **새** `frontend/tests/e2e/flat-design.spec.ts`, 이름이 바뀐 버튼을 쓰는 e2e | `frontend/src/api/**`, `features/workspace/state.ts`, `features/body/tableFormat.ts`와 `styles.css`의 T37 표 칸 색 블록(사용자 콘텐츠), `features/home/icons.tsx`의 기존 아이콘, 화면의 DOM 순서·기능 |
| T39 공통 피드백 | `feat/t39-common-feedback` | **새 폴더** `frontend/src/features/feedback/`(`feedback.ts`·`Feedback.tsx`·`LoadingButton.tsx`·`feedback.test.ts`), `main.tsx`, `features/workspace/Workspace.tsx`(`hasUnsavedInput` 한 함수), `styles.css`, `ApiError`를 잡는 화면 TSX(4.6), **새** `frontend/tests/e2e/feedback.spec.ts`, `getByRole("alert")`을 쓰는 e2e 9개 | `api/client.ts`(변경 없음 — 분류는 `feedback.ts`가 한다), `daily-notes/saveQueue.ts`·`recoveryStore.ts`(자동저장 상태 표시는 그대로), `features/connection/**`, `features/auth/**`의 인증 실패 문구 |
| T40 런처 전환·내보내기·의견 | `feat/t40-export-comments` | `styles.css`, `features/exports/ExportPanel.tsx`(다시 씀), `features/history/NoteHistoryPage.tsx`(`Comments` 떼어 냄), **새** `features/history/CommentThread.tsx`·`relativeTime.ts`·`relativeTime.test.ts`, `features/home/icons.tsx`(내려받기 아이콘 추가), e2e `exports.spec.ts`·`history.spec.ts`·`home-launcher.spec.ts` | `features/nav/AllScreensPopover.tsx`(전환은 CSS만), `backend/apps/exports/**`·`comments/**` |
| T41 진행 순서 사이드바 | `feat/t41-step-sidebar` | **새 폴더** `frontend/src/features/sidebar/`(`PageShell.tsx`·`StepSidebar.tsx`·`steps.ts`·`steps.test.ts`), `main.tsx`(화면을 `PageShell`로 감쌈), `features/nav/TopBar.tsx`(머리줄 높이 변수), `styles.css`, 모든 화면 TSX에 `data-step`/`data-section`/`data-required` 속성(6.5), **새** `frontend/tests/e2e/step-sidebar.spec.ts`, e2e `reflow.spec.ts`·`workspace-tabs.spec.ts`·`home-launcher.spec.ts` 회귀 | `features/workspace/Workspace.tsx`·`state.ts`(감싸기는 `main.tsx`의 `render`에서), 화면의 DOM 순서, 대화상자 안(단계 없음), `features/auth/**` |
| T42 사용 방법 코치마크 | `feat/t42-coach-marks` | **새** `frontend/src/features/coach/CoachMarks.tsx`, `features/sidebar/StepSidebar.tsx`(`사용 방법` 버튼), `styles.css`, 모든 화면 TSX에 `data-coach` 속성, **새** `frontend/tests/e2e/coach-marks.spec.ts` | 그 밖 전부 |
| 공통(각 작업 끝에) | — | 10장 문서 갱신, `CHANGELOG.md` | — |

`package.json`은 다섯 작업 모두 **새 의존성 없음**(`@floating-ui/dom` 1.8.0이 이미 있다). vitest는 DOM 환경(jsdom)이 없으므로 단위 시험은 순수 함수만 다룬다.

## 1. 목표·범위 밖

**목표.** ① 뉴모피즘을 걷어 내고 5색 플랫 디자인으로 바꾼다 ② 버튼의 위계와 간격으로 "무엇이 주 동작인지"가 보이게 한다 ③ 오류·진행 중·완료를 화면마다 같은 방식으로 알린다 ④ 모든 화면 왼쪽에 "어떤 순서로 진행하는지"를 보이는 사이드바를 둔다 ⑤ 모든 화면에 사용 방법 안내(코치마크)를 둔다.

**범위 밖 — 하지 않는 것.**

- 서버 변경, 새 기능·새 화면·새 런처 타일.
- 화면 안 입력칸의 **순서 바꾸기**. 사이드바 단계 순서는 지금의 DOM 순서다.
- 어두운 모드, 사용자별 색 바꾸기, 글자 크기 설정.
- 아이콘 다시 그리기. 기존 선 아이콘(`features/home/icons.tsx`)을 그대로 쓰고 새 아이콘(내려받기·확인·물음표·접기)도 같은 양식으로 그린다.
- `⋯` 메뉴 컴포넌트(3.5 — 보조 버튼 묶음으로 충분하다).
- 범용 `Modal` React 컴포넌트. 내보내기 창은 네이티브 `<dialog>` + CSS 클래스다. 기존 창(`SubmitDialog`·`ExcerptDialog`·`ImportDialog`·`ExtractionDialog`·`ScreenSettingsDialog`)의 구조는 그대로 두고 색·선만 새 토큰을 따른다.
- 코치마크의 "처음 온 사람에게 자동 시작", 진행 기록 저장, 화면 밖(다른 탭) 안내.
- 완료 화면을 실험 제출·프로젝트 생성 등 다른 동작에 붙이기(A-113은 보고서 제출·검토 승인·반려 세 곳).
- 의견의 답글(대댓글)·좋아요·멘션·실시간 갱신.
- 보고서 본문 표 칸 색(T37 `bg`·`bc` 토큰)은 사용자 콘텐츠라 5색에서 제외하고 값을 바꾸지 않는다(A-115).

## 2. 결정 요약

### 2.1 확정 (책임자, 2026-11-17)

| ID | 결정 | 작업 |
|---|---|---|
| A-107 | 뉴모피즘(Porcelain Spot Plate, 확정 2026-10-29)을 **폐기**하고 플랫 디자인으로 바꾼다. `DESIGN.md`를 플랫 기준으로 다시 쓴다(다른 프로젝트 재사용 가능하게) | T38 |
| A-108 | 모든 화면에 **왼쪽 고정 사이드바**. 입력 화면은 진행 단계 목록(포커스한 칸의 단계가 강조, 단계의 필수 글자 입력을 다 채우면 아이콘이 체크 — 순서 무관), 입력 없는 화면은 구역 목차(누르면 이동, 스크롤하면 강조 이동). 오른쪽 위 아이콘 버튼으로 접고 편다. 좁은 칸(분할·휴대폰 767px 이하)에서는 본문 위 띠로 접힌다 | T41 |
| A-109 | 버튼 배치: 화면의 주 동작 하나만 채운 버튼으로 화면 머리 오른쪽 끝, 보조 동작은 테두리 버튼 묶음, 파괴 동작(철회·삭제·폐기)은 떼어 둔다. 버튼 사이 12px, 묶음 사이 24px. 휴대폰에서 버튼 글자가 한 글자씩 꺾이지 않게 한다 | T38 |
| A-110 | 버튼 위계(주요 채움 / 보조 테두리 / 글자 / 위험)를 눈에 보이게 하고, 긴 설명 글은 툴팁으로 옮긴다 | T38 |
| A-111 | 노트 의견을 SNS 댓글처럼(이니셜 원, 이름, 상대 시각, 글, 작은 글자 동작, 아래에 입력칸, 오래된 것 → 새것) | T40 |
| A-112 | 오류는 화면 위 배너 + `새로고침` 버튼으로 알린다 | T39 |
| A-113 | 작성·검토를 마치면 `[보고서 제출]을 완료했어요 !` 식의 완료 화면을 약 3초 보인다. 동작 줄이기 설정에서는 움직임 없이 글자만 | T39 |
| A-114 | 모든 화면에 `사용 방법` 버튼 → 코치마크(대상은 그대로, 주변은 어둡게, 강조는 **원**(A-122로 대상 모양), 화면 오른쪽 아래에 `이전`/`다음`) | T42 |
| A-115 | 색은 이름 붙인 **5색만**: 바탕 #ffffff, 글자 #1d2530, 선·면(연회색), 포인트 #1f5fb0, 위험 #a8322a. 나머지는 이 5색의 불투명도·섞기로만 만든다. 성공 초록 → 포인트, 경고 주황 → 위험 또는 포인트. 본문 표 칸 색(T37)은 제외 | T38 |
| A-116 | 완료 버튼(작성·저장·제출, 의견 남기기, 승인·반려, 내보내기 저장)은 저장이 끝날 때까지 로딩 버튼 | T39 |
| A-117 | `모든 화면` 아이콘을 누르면 팝오버가 확대 전환으로 열린다(동작 줄이기에서는 없음) | T40 |
| A-118 | 내보내기 영역의 글자를 모두 없애고 내려받기 아이콘 버튼 하나로. 누르면 창: 체크박스 `모든 개정본을 함께` 하나, 원본 첨부는 **항상 포함**, 아래에 옅은 선으로 나눈 `취소`·`저장`. 저장 → 로딩 → 만들기 → 끝나면 자동 내려받기 → 스낵바 `저장되었습니다`. 실패는 오류 배너 | T40 |

### 2.2 설계 제안 (이 문서, 틀리면 한 곳만 고치면 된다)

| ID | 무엇 | 장 |
|---|---|---|
| D-43 | T38: 디자인 시스템 이름 `Flat Five`, 선·면 색 값 #e3e7ea, 파생색 4개의 섞는 비율, 그림자 0·둥글기 6px 하나, `.panel`은 상자 대신 위 선, 버튼 치수·클래스, `⋯` 메뉴 없음, `Hint` 툴팁 | 3 |
| D-44 | T39: 오류 분류 규칙과 예외, `feedback.ts` 네 함수, `LoadingButton`, 완료 화면 문구·대상 세 곳, 스낵바 = 기존 토스트 | 4 |
| D-45 | T40: 확대 150ms, 네이티브 `<dialog>`, 내보내기 흐름·`complete=false` 문구, 의견 아바타·상대 시각 규칙, 버튼 이름 `의견 남기기` 유지 | 5 |
| D-46 | T41: `data-step`·`data-section`·`data-required` 규약, 컨테이너 너비 767px 기준, 접힘은 기본·저장 없음(A-119), 로그인·암호 재설정·홈 화면 제외, 화면별 목록 | 6 |
| D-47 | T42: `data-coach` 규약, 원형 강조를 `<dialog>` 배경의 `radial-gradient`로, 버튼 위치·키보드 | 7 |

## 3. T38 플랫 디자인 바탕 (A-107·A-109·A-110·A-115, D-43)

이 장이 새 `DESIGN.md`의 내용이다. T38 구현자는 3.1~3.6을 `DESIGN.md`로 옮겨 쓰고(머리 YAML의 `name`·`colors`·`rounded` 갱신, `shadows` 삭제, "다른 프로젝트에 옮기기"의 `:root` 블록 교체), 옛 문서의 "높이 단계"·"우물"·"돌출 면" 절은 지운다.

### 3.1 색 토큰 — 5색 + 파생 6개

| 이름(한글) | CSS 변수 | 값 | 쓰는 곳 |
|---|---|---|---|
| **바탕색** | `--c-bg` | #ffffff | 페이지·머리줄·사이드바·입력칸·창의 면 |
| **글자색** | `--c-text` | #1d2530 | 본문·제목, 툴팁·스낵바의 면 |
| **선·면색** | `--c-line` | #e3e7ea | 구분선, 표 행 선, 비활성 입력·`code`·막대 트랙·아바타의 면, 보조 버튼 hover |
| **포인트색** | `--c-point` | #1f5fb0 | 주요 버튼 채움, 링크, 포커스 링, 선택·현재 위치, 완료 체크, (옛 성공 초록 자리) |
| **위험색** | `--c-danger` | #a8322a | 위험 버튼, 오류 글자, 오류 배너 경계, 끊김 신호, (옛 경고 주황 자리) |

파생색은 새 색상(hue)을 만들지 않고 위 5색을 `color-mix(in srgb, …)`로 섞는다. hex는 계산해 본 근삿값이고 CSS에는 `color-mix` 식만 쓴다.

| 이름 | CSS 변수 | 식 | 근삿값 | 쓰는 곳 |
|---|---|---|---|---|
| 보조 글자색 | `--c-text-sub` | 글자 75% + 바탕 | #565c64 | 라벨, 캡션, placeholder, 표 머리글, 비활성 글자 |
| 입력 테두리색 | `--c-control` | 글자 60% + 바탕 | #777c83 | 입력·선택·보조 버튼·창·팝오버의 1px 테두리 |
| 포인트 옅은 면 | `--c-point-tint` | 포인트 10% + 바탕 | #e9eff7 | 선택된 항목 면, 정보 띠·배지 |
| 위험 옅은 면 | `--c-danger-tint` | 위험 10% + 바탕 | #f6ebea | 오류 배너·위험 띠·위험 배지·위험 버튼 hover |
| 포인트 누름색 | `--c-point-press` | 포인트 85% + 글자 | — | 주요 버튼 hover·active |
| 가림색 | `--c-shade` | 글자 60% + transparent | — | 창 뒤 배경, 코치마크의 어두운 부분 |

**옛 변수 → 새 변수.** `styles.css`의 `:root`에는 위 11개 색 변수만 남기고 옛 이름(`--porcelain*`·`--ink`·`--graphite`·`--reagent*`·`--iron-oxide`·`--green`·`--color-*`·`--shadow-*`)은 전부 지운다. TSX의 인라인 `var(--color-…)`도 함께 바꾼다.

| 옛 | 새 |
|---|---|
| `porcelain`·`color-canvas` | `--c-bg` |
| `porcelain-well`·`color-surface` | 입력칸은 `--c-bg`, 비활성·`code`·트랙은 `--c-line` |
| `ink`·`color-fg`·`color-grey800` | `--c-text` |
| `graphite`·`color-body`·`color-caption` | `--c-text-sub` |
| `reagent`·`color-primary-strong`·`color-weak-fg` | `--c-point` |
| `reagent-deep`·`color-primary-stronger` | `--c-point-press` |
| `color-weak-bg`, `green50` | `--c-point-tint` |
| `green`·`color-green900` | `--c-point` |
| `iron-oxide`·`color-red800`·`color-red900`, `color-orange500` | `--c-danger` |
| `color-red50`, `color-yellow50`(경고 띠) | `--c-danger-tint` |
| `color-orange50`(배지 `warn` — "미저장 변경 있음") | 면 `--c-line` + 글자 `--c-text` |
| `color-control-border` | `--c-control` |
| `color-border`(divider) | `--c-line` |
| `shadow-*` 7개 | 삭제 |

색이 줄어도 상태는 **글자·모양**으로 구분된다(NFR-006): 배지는 모두 글자가 상태를 말한다. 연결 신호 점은 정상 = 포인트 채운 원, 주의 = 위험색 **빈 원**(테두리만), 끊김 = 위험색 채운 원 + 글자. 운영 화면 막대는 정상 포인트, 경고·위험은 위험색이고 옆에 숫자·글자가 있다.

### 3.2 대비 (WCAG 2.x)

손으로 계산한 값이다(상대 휘도: 바탕 1.000, 선·면 0.794, 글자 0.018, 포인트 0.116, 위험 0.108, 보조 글자 0.104, 입력 테두리 0.200). 12.42·5.08·5.35·6.32는 옛 `DESIGN.md`의 계산과 같은 쌍이다. **AT-149가 같은 계산을 코드로 고정한다** — 구현 때 값이 다르면 13장에 적는다.

| 글자 / 대상 | 바탕 #ffffff 위 | 선·면 #e3e7ea 위 | 기준 |
|---|---|---|---|
| 글자색 | 15.45:1 | 12.42:1 | 4.5:1 통과 |
| 보조 글자색 | 6.80:1 | 5.47:1 | 4.5:1 통과 |
| 포인트색(링크·포커스 링) | 6.32:1 | 5.08:1 | 4.5:1 통과 |
| 위험색 | 6.65:1 | 5.35:1 | 4.5:1 통과 |
| 입력 테두리색(비텍스트) | 4.19:1 | 3.37:1 | 3:1 통과 |
| 선·면색(장식 선) | 1.24:1 | — | 장식이라 기준 없음 |

- 흰 글자: 포인트 위 6.32:1, 위험 위 6.65:1, 글자색(툴팁·스낵바) 위 15.45:1, 포인트 누름색 위는 6.32:1보다 높다.
- 옅은 면 위: 포인트 글자 / 포인트 옅은 면 5.46:1, 위험 글자 / 위험 옅은 면 5.69:1, 글자색은 둘 다 13:1 이상.
- 선·면색은 경계를 **알려야 하는** 곳(입력칸·창·팝오버 테두리)에 쓰지 않는다. 거기는 입력 테두리색이다.

### 3.3 그 밖의 토큰

| 종류 | 값 | 비고 |
|---|---|---|
| 그림자 | **없음** | `box-shadow`를 쓰지 않는다. 겹치는 면(창·팝오버·스낵바)은 1px 입력 테두리색 선으로 구분 |
| 둥글기 | `--radius: 6px` 하나 | 버튼·입력·창·배지·툴팁·띠. 원(아바타·상태 점·단계 아이콘)은 50%. 구역·카드에는 둥글기 없음 |
| 간격 | 4·6·8·**12**·16·24·32px | 12px 추가(`--space-12`). 버튼 사이 12, 묶음 사이 24, 구역 사이 24, 페이지 여백 24(640px 이하 16) |
| 글자 | 지금 그대로(Pretendard, 14·16·20·24) | 변경 없음 |
| 높이 | 버튼·입력 40px, 작은 버튼 32px, 767px 이하 누르는 대상 44px | |
| 포커스 | 2px 포인트 외곽선, 2px 띄움 | 지금 그대로 |
| 움직임 | 허용 목록만: 런처 확대 150ms(T40), 스낵바 나타남 150ms, 완료 화면 400ms(T39), 로딩 회전(T39). hover는 색만. `prefers-reduced-motion: reduce`에서는 전부 끔 | 버튼 `:active`의 `scale(0.98)`은 지운다 |

### 3.4 컴포넌트 규칙

- **머리줄(`.app-header`)**: 바탕색 + 아래 1px 선·면 선. 그림자 없음. 탭 줄의 선택 탭은 아래 2px 포인트 막대 + 포인트 글자(옛 `pressed` 대신).
- **구역**: 상자를 만들지 않는다. `.panel`은 `border-top: 1px solid var(--c-line); padding-top: 24px; border-radius: 0; background: none`(위 선 = `<hr />`과 같은 모양, TSX 40여 곳의 클래스를 건드리지 않는다). `.panel.quiet`(목록 안에서 펼친 편집 폼)는 왼쪽 2px 선·면 선 + 왼쪽 여백 16px. `.note-card`·`.status-card`도 그림자·둥글기·면을 없애고 같은 규칙(카드 격자 `.status-grid`의 칸은 왼쪽 1px 선).
- **입력**: 바탕색 면, 1px 입력 테두리색, 6px. 비활성·읽기 전용은 선·면색 면 + 보조 글자색. 체크박스는 `accent-color: var(--c-point)`.
- **창(`.dialog`·`dialog.modal`)·팝오버(`.all-screens`)**: 바탕색 면, 1px 입력 테두리색, 6px, 그림자 없음. 창 뒤는 가림색.
- **배지**: 6px, 그림자 없음. `info`·`ok` = 포인트 옅은 면 + 포인트 글자, `danger` = 위험 옅은 면 + 위험 글자, `warn`·기본 = 선·면색 면 + 글자색.
- **띠(`.notice`)**: 옅은 면 + 왼쪽 4px 경계, 글자는 글자색. `info` = 포인트, `warn`·`danger` = 위험.
- **툴팁·스낵바**: 글자색 면 + 흰 글자, 6px.
- **표**: 행 아래 1px 선·면 선, 머리글은 보조 글자색 600. 변경 없음.
- **런처 타일**: 1px 선·면 선, 6px, 그림자 없음. 순서 편집 = 2px 점선 입력 테두리색, 집은 타일 = 포인트 테두리 + 포인트 옅은 면, 끄는 타일 = 2px 포인트 테두리. 흐린 타일(A-46)은 지금 규칙에서 그림자만 뺀다.
- **켜짐 상태(`aria-pressed="true"`)**: 포인트 옅은 면 + 포인트 글자 + 1px 포인트 테두리. 아이콘 버튼의 현재 화면·펼침도 같다.

### 3.5 버튼 위계와 배치 (A-109·A-110)

| 위계 | 클래스 | 모양 | 쓰는 곳 |
|---|---|---|---|
| 주요 | `button.primary` | 포인트 채움 + 흰 글자, hover는 포인트 누름색 | **보이는 화면(또는 창)마다 하나**: 제출·저장·만들기 |
| 보조 | `button`(기본) | 바탕색 면 + 1px 입력 테두리색 + 글자색, hover 면은 선·면색 | 복사·비교·불러오기·취소 |
| 글자 | `button.text` | 테두리·면 없음 + 포인트 글자, hover 밑줄 | 목록 줄 안의 작은 동작(수정·이력), 닫기 |
| 위험 | `button.danger` | 바탕색 면 + 1px 위험 테두리 + 위험 글자, hover 면은 위험 옅은 면 | 폐기·철회·삭제·사용 중지·반려 |
| 위험 확인 | `button.danger.primary` | 위험 채움 + 흰 글자 | 확인 단계의 마지막 파괴 버튼(`폐기 확인`) 하나 |
| 비활성 | `:disabled` | 선·면색 면 + 보조 글자색, 테두리 없음, `cursor: not-allowed` | |

모든 버튼: `white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis`(휴대폰에서 한 글자씩 꺾이는 문제의 수정 — 버튼은 꺾이지 않고 **줄이** 꺾인다). 버튼 글자는 12자 이내로 쓰고 넘치는 설명은 `Hint`로 옮긴다.

**배치 클래스(새로 2개).**

```css
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 24px; }       /* 묶음 사이 24 */
.actions .group { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }    /* 버튼 사이 12 */
```

- 화면 머리 = `.page-head`(이미 있음): 왼쪽 `<h1>`, 오른쪽 끝(`margin-left: auto`) `.actions`. `.actions` 안의 순서는 **위험 묶음 → 보조 묶음 → 주요 버튼(맨 오른쪽)**.
- 성격이 다른 버튼을 한 `.group`에 넣지 않는다(복사 4개는 한 묶음, 폐기는 따로).
- 화면 머리에 주요 버튼을 둔 화면은 본문 아래에 같은 버튼을 다시 두지 않는다.
- `⋯` 메뉴는 만들지 않는다. 지금 한 묶음이 4개를 넘는 화면이 없다. 넘는 화면이 생기면 그때 만든다.

### 3.6 `Hint` — 긴 설명 툴팁 (A-110)

`frontend/src/features/nav/Hint.tsx`. 기존 `IconButton`의 `.tooltip` CSS와 닫기 방식을 그대로 쓴다.

| 항목 | 정의 |
|---|---|
| props | `text: string`(설명 글), `id?: string`(설명이 붙는 컨트롤이 `aria-describedby`로 가리킬 때) |
| DOM | `<button type="button" class="hint" aria-label="설명" aria-describedby={id}>` 물음표 아이콘 + `<span role="tooltip" id={id} class="tooltip">{text}</span>` |
| 상태 | hover·키보드 포커스에서 보임, **Esc**로 닫힘(포커스는 그대로), 포커스가 떠나면 닫힘. 터치는 누르면 포커스를 받아 보인다 |
| 모양 | 24px 원 글자 버튼(767px 이하 44px 누름 영역), 툴팁은 `white-space: normal; width: max-content; max-width: min(280px, 80vw)` |
| 낭독기 | 버튼 이름 "설명" + 설명 글(`aria-describedby`). 설명이 붙는 버튼·체크박스에도 같은 `id`를 `aria-describedby`로 건다 |
| 가장자리 | 320px에서 툴팁이 화면 밖으로 나가면 `@floating-ui/dom`의 `computePosition`+`shift`로 옮긴다(구현 때 확인해 13장에 적는다) |

### 3.7 화면별 손볼 곳 (T38)

`styles.css`를 바꾸면 대부분의 화면은 따라온다. TSX를 고치는 곳은 아래뿐이다. 버튼 이름이 바뀌는 곳은 e2e도 함께 고친다.

| 파일 | 고칠 것 |
|---|---|
| `features/history/NoteHistoryPage.tsx` | 복사 4개(`이 버전 링크 복사`·`현재 노트 링크 복사`·`텍스트 복사`·`이미지 복사`)를 `.actions > .group` 한 묶음으로. `<small>링크를 받아도 권한이 생기지 않습니다.</small>` → 묶음 끝의 `Hint`. `CopyPanel`: `새 실험으로 복제(실험번호 다시 선택)` → `새 실험으로 복제` + `Hint`("실험번호는 다시 고릅니다"), legend `가져올 항목(…가져오지 않음)` → `가져올 항목` + `Hint` |
| `features/daily-notes/NoteCard.tsx` | `<footer>`의 버튼을 카드 머리로 올려 `.actions`: 위험 묶음 `폐기` / 보조 묶음 `저장`·`목록으로` / 주요 `제출`. 충돌 안내의 `서버 최신본 열기(내 입력은 복구 안내로 보관)` → `서버 최신본 열기` + `Hint`. `폐기 확인`은 `danger primary`. `LockedCard`의 동작도 같은 규칙 |
| `features/experiments/ExperimentDetailPage.tsx` | 화면 머리에 `.actions`: 위험 `초안 폐기` / 보조 `이전 실험에서 불러오기` / 주요 `제출`(`제출(모두에게 공개)` → `제출` + `Hint` "제출하면 로그인한 모든 사람이 봅니다"). 폐기 확인의 마지막 버튼은 `danger primary`(지금은 `primary`) |
| `features/reviews/ReviewInbox.tsx` | 결정 줄: 주요 `승인`, 24px 띄우고 `반려 사유` + 위험 `반려` |
| `main.tsx` | 검토 전용 띠의 인라인 `borderRadius: 0` 삭제(띠 규칙으로). 글은 그대로 |
| 그 밖 | `rg "style=\{\{[^}]*gap: 8" src`로 찾은 버튼 줄을 `.actions`/`.group`으로, `rg "<small>" src`로 찾은 **한 문장을 넘는** 설명을 `Hint`로. 찾은 목록과 바꾼 것을 13장에 적는다 |

### 3.8 시험 (T38) — 8장 AT-149~AT-153

## 4. T39 공통 피드백 (A-112·A-113·A-116, D-44)

### 4.1 한 모듈, 네 함수

`frontend/src/features/feedback/feedback.ts`는 React 밖의 작은 저장소(구독 + 현재 값)이고, `Feedback.tsx`가 그것을 그린다. `<Feedback />`는 `main.tsx`의 `App`에 **한 번** 마운트한다(로그인 화면에서도 오류 배너가 뜨게).

```ts
export function isFieldError(e: unknown): boolean;   // ApiError && (status 400 | 422) && fields가 하나 이상
export function showError(e: unknown): string;       // 필드 오류면 화면에 쓸 글을 돌려주고, 아니면 배너에 올리고 "" 반환
export function banner(message: string): void;       // 배너에 직접 올림(화면이 문구를 정할 때)
export function snackbar(message: string): void;     // 4초 스낵바
export function celebrate(message: string): void;    // 3초 완료 화면
```

화면의 `catch`는 한 줄로 바뀐다: `setError(e instanceof ApiError ? … : String(e))` → `setError(showError(e))`.

### 4.2 오류 분류 규칙 (A-112의 정확한 뜻)

| 오류 | 어디에 | 이유 |
|---|---|---|
| `ApiError` 400·422이고 `fields`가 하나 이상 | **그 화면의 입력칸 옆**(지금의 `role="alert"` 자리). 글 = `[message, ...fields 값].join(" ")` | 새로 고치면 쓰던 입력이 사라진다. 고칠 곳이 입력칸이다 |
| 그 밖 전부: 네트워크 실패(`fetch` 거부), 5xx, 401, 403, 404, 409, `fields` 없는 400·422, `ApiError`가 아닌 예외 | **오류 배너** | 다시 읽어야 풀린다 |

배너 글: `ApiError`면 `e.message`(서버 문구, 없으면 `client.ts`의 기본 "요청을 처리할 수 없습니다."), `fetch` 거부(`TypeError`)면 "서버에 연결하지 못했습니다.", 그 밖은 "문제가 생겼습니다.". 화면이 더 정확한 문구를 아는 경우(`ReviewInbox`의 409 "검토 대상이 바뀌었거나 이미 처리됐습니다…")는 `banner(문구)`를 직접 부른다.

**배너로 보내지 않는 것(지금 그대로).**

- 보고서 자동저장의 상태(`NoteCard`의 저장 상태 배지, `충돌 안내`·`복구 안내` 영역). 내 입력을 지키는 전용 길이 이미 있다.
- 로그인·암호 재설정 화면의 인증 실패(틀린 암호 등). 새로 고쳐도 풀리지 않는다.
- 지금도 조용히 넘기는 뒤쪽 읽기(알림 수, 권한 다시 읽기, 연결 신호, 주기 요청).
- "볼 수 없는 보고서입니다" 같은 빈 상태 글은 본문에 그대로 둔다(오류 글 모양이 아니라 보통 문단).

### 4.3 `ErrorBanner`

| 항목 | 정의 |
|---|---|
| 위치 | 화면 맨 위 `position: fixed; top: 0; left: 0; right: 0; z-index: 40`(머리줄 위에 겹친다) |
| 내용 | 오류 글 + 보조 버튼 `새로고침` + 글자 버튼 `닫기` |
| 모양 | 위험 옅은 면, 아래 1px 위험 선, 글자는 글자색 600. 그림자 없음 |
| 상태 | 한 번에 하나. 새 오류가 오면 글을 바꾼다(같은 글이어도 다시 읽히게 `key`를 올린다). 저절로 사라지지 않는다 |
| `새로고침` | `hasUnsavedInput()`이 참이면 `window.confirm("저장하지 않은 입력이 사라질 수 있습니다. 새로 고칠까요?")` 뒤 `location.reload()`. 탭은 `sessionStorage`로 되살아난다(T34), 보고서 초안 입력은 복구 안내로 되살아난다 |
| 접근성 | `role="alert"`. 포커스를 옮기지 않는다. 버튼은 Tab 순서의 맨 앞(문서 맨 앞에 그린다). `닫기`는 `aria-label="오류 알림 닫기"` |

`hasUnsavedInput(): boolean`은 `features/workspace/Workspace.tsx`가 내보낸다 — 이미 있는 `dirtyOf`·`inputSeen`(탭 새로 고침 확인에 쓰는 것)을 그대로 읽는다. 새 추적을 만들지 않는다.

### 4.4 `LoadingButton` (A-116)

| 항목 | 정의 |
|---|---|
| props | `<button>`의 속성 전부 + `busy?: boolean` + `onClick?: (e) => void \| Promise<unknown>` |
| 동작 | `onClick`이 Promise를 돌려주면 끝날 때까지(성공·실패 모두) 바쁨. `busy`를 주면 그 값도 바쁨(이미 `busy` 상태를 가진 화면용) |
| 바쁨 상태 | `disabled` + `aria-busy="true"` + 글자 앞에 16px 회전 표시(`currentColor` 테두리 원). 글자는 그대로 두어 너비가 변하지 않는다 |
| 동작 줄이기 | 회전을 끄고 멈춘 표시만 |
| 키보드·낭독기 | 네이티브 버튼 그대로. 바쁜 동안 다시 누를 수 없어 요청이 한 번만 간다 |

**바꿀 버튼**: 서버에 쓰는 요청을 보내는 `className="primary"` 버튼 전부와 `반려`·`폐기 확인`·의견 `수정 저장`. 구현 때 `rg 'className="primary"' src`로 목록을 확정한다(2026-11-17 기준 20개 파일: `NoteCard`·`SubmitDialog`·`ReviewInbox`·`NoteHistoryPage`·`ExperimentDetailPage`·`ExperimentsPanel`·`FormulationEntry`·`FormulationTablePage`·`ImportDialog`·`ExtractionDialog`·`ExcerptDialog`·`ComparisonPage`·`TemplatesPage`·`MeasurementTemplatesPanel`·`ItemPicker`·`ProjectsPage`·`PermissionsPage`·`OperationsPage`·`LauncherEditor`·`ReportsPage`, 그리고 `LoginPage`·`ResetPasswordPage`). 검색(`SearchPage`의 `검색`)은 읽기라 그대로 둔다.

### 4.5 `CompletionOverlay` (A-113)와 `Snackbar`

**완료 화면.** `celebrate(글)`을 부르는 곳은 세 곳뿐이다.

| 때 | 부르는 곳 | 글 |
|---|---|---|
| 보고서 제출 성공 | `NoteCard`의 `SubmitDialog` `onDone` | `[보고서 제출]을 완료했어요 !` |
| 검토 승인 성공 | `ReviewInbox.submit("APPROVE")` | `[검토 승인]을 완료했어요 !` |
| 검토 반려 성공 | `ReviewInbox.submit("RETURN")` | `[검토 반려]를 완료했어요 !` |

| 항목 | 정의 |
|---|---|
| 모양 | 화면 전체(`position: fixed; inset: 0; z-index: 50`), 바탕색 면, 가운데 96px 포인트 원 안의 체크 + 24/36/600 글 |
| 시간 | 3000ms 뒤 저절로 닫힘. 그 전에 아무 곳이나 누르거나 아무 키나 누르면 닫힘(그 누름은 아래 화면에 전달하지 않는다) |
| 움직임 | 원이 0.8 → 1로 커지고 체크 선이 그려짐(400ms). `prefers-reduced-motion: reduce`에서는 움직임 없이 같은 그림과 글을 3초 |
| 접근성 | `role="status"`(`aria-live="polite"`)로 글을 읽는다. 포커스를 옮기지 않고 가두지 않는다. 닫힌 뒤 포커스는 원래 자리 |
| 기존 글 | `ReviewInbox`의 `role="status" aria-label="검토 결과"`("승인했습니다.")는 그대로 둔다(완료 화면이 사라진 뒤에도 결과가 남는다) |

**스낵바.** 새로 만들지 않는다. `main.tsx` `Signed`의 4초 안내(`flash` + `<p role="status" class="toast">`)를 `Feedback.tsx`로 옮기고 `flash`가 `snackbar`를 부르게 한다. 화면 아래 가운데, 글자색 면 + 흰 글자, 4초, 늘 붙어 있는 `role="status" aria-live="polite"` 영역(지금과 같다). 새 글이 오면 바꾸고 시간을 다시 잰다.

### 4.6 화면에서 고칠 곳 (T39)

`rg "instanceof ApiError" src`의 모든 `catch`를 4.1의 한 줄로(4.2의 예외 제외), 4.4의 버튼을 `LoadingButton`으로. 필드별로 따로 보이는 곳(`SubmitDialog`의 `experiments`)은 그 처리를 남기고 나머지만 `showError`로 넘긴다. 처음 읽기 실패(`NoteHistoryPage` "이 기록을 볼 수 없습니다." 등)는 `banner`로 보낸다.

## 5. T40 런처 전환·내보내기·의견 (A-117·A-118·A-111, D-45)

### 5.1 런처 확대 전환 (A-117)

CSS만 바꾼다(`AllScreensPopover.tsx` 변경 없음).

```css
@media (prefers-reduced-motion: no-preference) {
  .all-screens { transform-origin: top left; animation: zoom-in 150ms ease-out; }
}
@keyframes zoom-in { from { transform: scale(0.9); opacity: 0; } }
```

닫힘은 전환 없이 바로 사라진다(지금처럼 DOM에서 뺀다). 640px 이하(전체 너비)에서도 같은 전환이다.

### 5.2 내보내기 (A-118)

`features/exports/ExportPanel.tsx`를 다시 쓴다(파일·내보내는 이름 `ExportPanel`·props `scopeType`·`scopeId`는 그대로 — 부르는 곳은 `NoteHistoryPage` 하나). `NoteHistoryPage`는 이것을 화면 머리 `.actions`의 보조 묶음에 둔다(지금의 `<section className="panel"><h2>내보내기</h2>` 영역은 없어진다). 검토 전용 세션에서는 지금처럼 그리지 않는다.

| 부분 | 정의 |
|---|---|
| 여는 버튼 | `IconButton` `label="내보내기"`(툴팁 겸 이름), 내려받기 아이콘, `aria-haspopup="dialog"` |
| 창 | 네이티브 `<dialog class="modal" aria-label="내보내기">`를 `showModal()`로 연다 — 포커스 가두기·Esc·뒤 화면 비활성은 브라우저가 한다. 뒤는 가림색(`::backdrop`), 배경을 누르면 닫힘 |
| 본문(`.modal-body`) | 체크박스 하나: `<label><input type="checkbox" /> 모든 개정본을 함께</label>`(= `include_history`, 기본 꺼짐). 다른 글 없음 |
| 아래(`.modal-foot`) | 본문과 **1px 선·면 선**으로 나눔. 오른쪽 정렬, 12px 간격: 보조 `취소`(창 면과 같은 바탕색) → 주요 `저장`(`LoadingButton`) |
| 키보드 | 열리면 체크박스에 포커스. Tab: 체크박스 → 취소 → 저장. Esc = 취소. 닫히면 여는 버튼으로 포커스 복귀(브라우저 기본) |

**`저장` 흐름.**

1. `POST /exports` `{scope_type, scope_id, include_attachments: true, include_history}` + 요청키 → `{id}`. 원본 첨부는 **항상** `true`(체크박스 없음).
2. 1초마다 `GET /exports/{id}`(지금의 주기 그대로) — `SUCCEEDED`·`FAILED`까지. 그동안 `저장`은 로딩 버튼, `취소`는 누를 수 있다(누르면 묻기를 멈추고 창을 닫는다 — 서버 작업은 끝까지 간다).
3. `SUCCEEDED` → `<a href="/api/v1/exports/{id}/download" download>`를 만들어 `click()`(같은 출처, 자동 내려받기) → 창 닫기 → `snackbar("저장되었습니다")`. `complete === false`면 글을 `저장되었습니다. 일부 항목은 빠졌습니다.`로(FR-016 "누락·제한 항목 명시" — 빠진 항목의 목록은 패키지 안에 있다).
4. `FAILED` 또는 요청 실패 → 창 닫기 → `banner(…)`(`PERMISSION_REVOKED`는 "권한이 회수되어 만들지 못했습니다.", 그 밖은 "내보내기를 만들지 못했습니다."). 1단계의 422 필드 오류도 창에 고칠 입력이 없으므로 배너로 보낸다.

없어지는 글: `내보내기`(h2), `원본 첨부 포함`, `이력 포함`, `내보내기 만들기`, `… · 준비됨`, `만드는 중…`, `패키지 내려받기`, `패키지 지문 sha256 …`. 패키지 지문은 화면에서 사라진다(감사기록과 패키지 안에는 남는다 — 9장 위험).

### 5.3 `CommentThread` (A-111)

`NoteHistoryPage.tsx`의 `Comments`를 `features/history/CommentThread.tsx`로 옮겨 다시 그린다. 끝점·요청은 그대로다(`GET·POST /notes/{id}/comments`, `POST /comments/{id}/revisions`·`/withdraw`, `GET /comments/{id}/revisions`). `CommentRow` 타입에 `created_at: string`만 더한다(응답에 이미 있다).

| 부분 | 정의 |
|---|---|
| 구역 | `<section aria-label="의견">`, 제목 `의견` + `Hint`("확정 본문과 별도로 남습니다") |
| 목록 | `<ol aria-label="의견 목록">`, **오래된 것 → 새것**(서버 순서 그대로), 항목 사이 16px, 상자·선 없음. 없으면 "아직 의견이 없습니다." |
| 한 항목 | 왼쪽 32px 원 아바타(선·면색 면 + 글자색 14/600, `aria-hidden`) — 글자는 `author_name`의 앞 두 글자. 오른쪽 첫 줄: 이름(600) · 대상(`v2`, 노트 전체면 없음) · `<time dateTime={created_at} title={KST 절대 시각}>` 상대 시각 · `수정됨`(있을 때). 둘째 줄: 글(줄바꿈 유지). 셋째 줄: 작은 글자 버튼 `수정`·`이력`, 12px 띄우고 위험 글자 버튼 `철회`(내 의견이고 철회 전일 때만) |
| 철회된 의견 | 글 자리에 보조 글자색 "철회된 의견". 동작은 `이력`만 |
| 수정 | 그 항목 안에서 글이 입력칸으로 바뀜: `aria-label="의견 수정"` + `수정 저장`(`LoadingButton`) + `취소` |
| 이력 | 그 항목 아래 `<ol aria-label="의견 이력">`(지금 그대로) |
| 입력칸(맨 아래) | 내 아바타 + `<textarea aria-label="새 의견" placeholder="의견을 남겨 보세요" rows={2}>` + 아래 줄에 `대상 버전` 선택(작게)과 오른쪽 끝 주요 `의견 남기기`(`LoadingButton`, 글이 비면 비활성). 보낸 뒤 입력칸을 비우고 목록 끝으로 스크롤 |
| 상대 시각 | `relativeTime(iso, now)`(순수 함수): 1분 미만 "방금", 60분 미만 "N분 전", 24시간 미만 "N시간 전", 7일 미만 "N일 전", 그 뒤는 `YYYY-MM-DD`(Asia/Seoul). 그릴 때 한 번 계산한다(타이머 없음) |
| 키보드·낭독기 | 전부 네이티브 버튼·입력. 아바타는 숨기고 이름이 글로 있다. 시각은 `<time>`의 `title`로 절대 시각 |
| 오류 | 4.2 규칙: 필드 오류는 입력칸 아래, 나머지는 배너 |

버튼 이름 `의견 남기기`와 라벨 `새 의견`은 **그대로 둔다**(이름이 분명하고 `history.spec.ts`의 흐름이 유지된다). 제목 `의견 (확정 본문과 별도)`와 한 줄 글 형식(`이름 · 노트 전체: 글`)은 없어진다.

## 6. T41 진행 순서 사이드바 (A-108, D-46)

> **A-153으로 대체(2026-11-20, T49 구현):** 진행 순서·구역 목차 사이드바(`StepSidebar`·`PageShell`·`steps.ts`·`data-step`·`data-section`)는 삭제됐고 그 자리에 열린 탭을 둔 탭 사이드바가 들어갔다. 이 장은 옛 설계 기록이다. 지금 구조는 [T49 명세](t49-tab-sidebar-spec.md).

### 6.1 구조

```
PageShell  (main.tsx가 홈과 각 탭 화면을 감싼다 — Workspace.tsx는 그대로)
├─ StepSidebar   <nav>  왼쪽 220px, sticky
└─ .shell-body   화면(<main class="page">)
```

- `main.tsx`: `<Workspace w={ws} render={(h) => <PageShell>{screenFor(h)}</PageShell>} />`, 홈에는 사이드바가 없다(A-119, 홈의 `사용 방법`은 머리줄 아이콘). 분할이면 칸마다 사이드바가 따로 있다.
- 로그인·암호 재설정 화면에는 두지 않는다(로그인 전 한 폼 화면).
- `StepSidebar`는 `.shell-body`의 DOM을 읽어 목록을 만든다. **화면은 속성만 단다**(6.2). 화면이 사이드바를 import하지 않는다.

### 6.2 화면이 다는 속성 (규약 전부)

| 속성 | 어디에 | 뜻 |
|---|---|---|
| `data-step="이름"` | 입력 화면의 단계 하나를 감싸는 요소(`<label>`·`<section>`·`<div>`) | 진행 단계. 순서 = DOM 순서. 번호가 붙는다 |
| `data-required` | 단계 안의 `<input>`·`<textarea>`·`<select>` | 그 단계의 필수 입력. 값이 `trim()` 뒤 비어 있지 않으면 채운 것 |
| `data-section="이름"` | 입력 없는 화면의 구역 요소 | 목차 항목. 번호 없음 |

- 한 화면은 `data-step` **또는** `data-section` 한 가지만 쓴다. 둘 다 있으면 `data-step`만 읽는다.
- 조건부로 그리는 단계(예: 첨부가 있을 때만)는 그려졌을 때만 목록에 있다.
- 대화상자 안에는 달지 않는다.
- `data-required`는 표시일 뿐 검사가 아니다. 제출 검사는 지금처럼 서버가 한다(규칙 3). 네이티브 `required`를 쓰지 않는 이유: `<form>` 안에서 브라우저 검사가 켜져 동작이 바뀐다.

### 6.3 `StepSidebar` 동작

| 항목 | 정의 |
|---|---|
| 목록 만들기 | `.shell-body`를 `MutationObserver`(자식 변화, `data-step`·`data-section`·`data-required` 속성)로 보고 다시 읽는다 |
| 현재 강조 | ① 포커스가 어떤 단계 안에 있으면 그 단계(`focusin`) ② 아니면 보이는 영역 위쪽에 걸린 첫 단계·구역(`IntersectionObserver`, `rootMargin: "0px 0px -60% 0px"`, root 없음 — 창 스크롤과 분할 칸 스크롤 모두에서 동작) |
| 완료 체크 | 단계에 `[data-required]`가 하나 이상 있고 **전부** 채워졌으면 완료. 순서와 무관하고, 포커스와도 무관하다. `input`·`change`·`focusin`·`focusout`·목록 다시 읽기 때 다시 계산. 필수 입력이 없는 단계는 번호 그대로 |
| 누르기 | 그 단계·구역으로 `scrollIntoView({ block: "start" })`. 단계면 그 안의 첫 입력에 포커스, 구역이면 구역 요소(`tabindex="-1"`)에 포커스 |
| 접기 | 사이드바 오른쪽 위 아이콘 버튼. 접으면 48px 띠에 아이콘(번호·체크)만. 늘 접힌 채 시작하고 모든 화면 공통 모듈 저장소에만 둔다(저장 없음). 분할이 되면 접는다(A-119) |
| 좁은 칸 | `.shell { container-type: inline-size }`, `@container (max-width: 767px)`에서 본문 **위** 가로 띠로(같은 `<nav>`, 가로 스크롤, 높이 44px, 현재 항목을 `scrollIntoView({ inline: "nearest" })`). 분할 칸과 휴대폰이 같은 규칙으로 접힌다. 띠에서는 접기 버튼을 숨긴다 |
| 붙박이 | `position: sticky; top: var(--header-h, 0px)`, `max-height: calc(100vh - var(--header-h, 0px))`, 넘치면 안에서 스크롤. `--header-h`는 `TopBar`가 `ResizeObserver`로 `<html>`에 적는다(홈은 0). 분할 칸은 칸이 스크롤하므로 `top: 0` |
| 모양 | 바탕색 면 + 오른쪽 1px 선·면 선(띠일 때는 아래 선). 떠 있는 카드가 아니다. 단계 아이콘은 24px 원: 보통 = 1px 입력 테두리색 + 번호, 현재 = 포인트 채움 + 흰 번호, 완료 = 포인트 원 안의 체크. 현재 항목은 글자 600 + 왼쪽 2px 포인트 막대 + 포인트 옅은 면(색만으로 알리지 않는다) |
| 접근성 | `<nav aria-label="진행 순서">` + `<ol>`(단계) / `<nav aria-label="이 화면의 구역">` + `<ul>`(구역). 항목은 `<button type="button">`(해시 주소를 쓰는 앱이라 `<a href="#…">`를 쓰지 않는다). 현재 항목 `aria-current="step"`(구역은 `"true"`), 완료 항목 이름 끝에 숨긴 글 "완료". 접기 버튼 `aria-expanded`·`aria-controls`, 이름 `사이드바 접기`/`사이드바 펴기`. 접힌 띠의 아이콘 버튼은 `aria-label`로 단계 이름을 가진다 |
| 목록이 빈 화면 | `<nav>`는 그리되 목록 없이 `사용 방법` 버튼(T42)만 |

`steps.ts`(순수 함수, vitest): `isDone(values: string[]): boolean`(하나 이상이고 전부 `trim()` 뒤 비어 있지 않음), `currentIndex(focused: number | null, spied: number | null): number | null`(포커스 우선).

`shortcut:` React가 입력 이벤트 없이 값을 바꾼 경우(서버 최신본 다시 열기 등)는 다음 `input`·포커스 이동 때 체크가 맞춰진다. 어긋난다는 말이 나오면 그 화면이 `shell-body`에 `change` 이벤트를 한 번 보낸다.

### 6.4 `TopBar`

머리줄 높이를 `--header-h`로 적는 `ResizeObserver` 하나만 더한다. 다른 변경 없음.

### 6.5 화면별 목록

★ = `data-required`. 순서는 지금의 DOM 순서이고, 구현 때 DOM이 이 표와 다르면 **DOM이 이긴다**(13장에 적는다). 괄호의 조건부 항목은 그려졌을 때만 있다.

**입력 화면 — `data-step`**

| 화면 | 파일 | 단계 |
|---|---|---|
| 보고서 편집 `#/reports/{id}` | `daily-notes/NoteCard.tsx`, `reports/IncludedExperiments.tsx` | 제목(★ 제목) → 포함한 실험 → 결과 요약(★ 결과 요약) → 본문 → (첨부) → 제출(머리의 `.actions`). 잠긴 보고서(`LockedCard`)는 단계 없이 `data-section="보고서"` 하나 |
| 실험 `#/experiments/{id}` | `experiments/ExperimentDetailPage.tsx`, `ResultTable.tsx`, `AttachmentsArea.tsx` | 제목 → 목적 → 방법 및 조건 → 고찰 및 결론 → 배합 → 결과 데이터 → 첨부 → 제출(초안일 때). 필수 없음(FR-030 빈칸 허용) — 체크 표시가 생기지 않는다 |
| 실험·원료 `#/catalog` | `catalog/CatalogPage.tsx`, `experiments/ExperimentsPanel.tsx`, `assets/AssetsPanel.tsx` | 실험 찾기 → 새 실험(★ 프로젝트) → 등록 구역들(`CatalogPage`의 `title`마다 하나) → 원본 파일 |
| 배합표 `#/formulations` | `formulation-table/FormulationTablePage.tsx` | 프로젝트·배합표 고르기 → (새 배합표: ★ 이름 ★ 표 약어) → 배합 구성 → 기존 시트 붙여넣기 |
| 측정 결과 비교 `#/analytics` | `analytics/ComparisonPage.tsx` | 저장한 표(★ 표 이름) → 배합 → 항목 → 비교 표 → (뺀 행) |
| 템플릿 `#/templates` | `templates/TemplatesPage.tsx`, `measurements/MeasurementTemplatesPanel.tsx` | 템플릿 목록 → 새 템플릿(★ 새 템플릿 이름) → (새 버전 편집) → 측정 항목(★ 새 측정 항목 이름) → 측정 템플릿(★ 새 측정 템플릿 이름) |
| 프로젝트 `#/projects` | `projects/ProjectsPage.tsx` | 프로젝트 목록 → 새 프로젝트(★ 프로젝트 코드 ★ 프로젝트 이름) → (프로젝트 상세) → (담당 인계: ★ 인계 사유) |
| 사용자·권한 `#/permissions` | `permissions/PermissionsPage.tsx` | 사용자 목록 → (역할 변경: ★ 사유) → 계정 추가(★ 로그인명 ★ 표시명) |
| 검토하기 `#/reviews` | `reviews/ReviewInbox.tsx` | 검토 요청 목록 → (검토 대상) → (결정). 필수 없음(승인은 사유가 필요 없다) |

**입력 없는 화면 — `data-section`**

| 화면 | 파일 | 구역 |
|---|---|---|
| 홈 `#/` | `home/HomePage.tsx`, `RecentNotifications.tsx` | 화면 바로가기 · 최근 알림 |
| 보고서 목록 `#/daily` | `reports/ReportsPage.tsx` | 찾기 · 보고서 목록 |
| 노트 찾기 `#/search` | `search/SearchPage.tsx` | 검색 조건 · (검색 결과) |
| 알림 `#/notifications` | `notifications/NotificationsPage.tsx` | 알림 목록 · 알림 설정 |
| 변경 이력 `#/audit` | `history/AuditPage.tsx` | 감사 범위 · 기록 |
| 서버·백업 `#/operations` | `operations/OperationsPage.tsx` | 상태 · 백업 실행 · 대기·실패 작업 |
| 노트 열람 `#/notes/{id}` | `history/NoteHistoryPage.tsx`, `CommentThread.tsx` | 개정본 목록 · (새 노트 만들기) · (선택한 개정본) · (버전 비교) · 의견 |
| 검토 전용 막힘 화면 등 글 한 줄 화면 | `main.tsx` | 없음(사이드바에는 `사용 방법`만) |

## 7. T42 사용 방법 코치마크 (A-114, D-47)

> **A-153으로 일부 대체(2026-11-20, T49 구현):** `사용 방법` 버튼은 탭 사이드바 아래 묶음으로 옮겼고 돌 대상은 사이드바 + 초점 칸이다(진행 순서 사이드바에 달던 `data-coach`는 없어졌다). 아래 규약 가운데 사이드바에 관한 부분은 옛 설계 기록이다. [T49 명세](t49-tab-sidebar-spec.md) 5.6.

### 7.1 규약

화면은 설명할 요소에 `data-coach="설명 글"`만 단다. 순서 = DOM 순서. 화면마다 3~6개, **작은 요소**(버튼·제목·입력칸 라벨)에 단다(큰 표 전체에 달면 원이 화면을 덮는다). `StepSidebar` 자신도 하나를 가진다(`data-coach="이 화면의 진행 순서입니다. 누르면 그 자리로 갑니다."`) — 그래서 대상이 0개인 화면이 없다.

### 7.2 `사용 방법` 버튼

`StepSidebar`의 맨 아래에 보조 버튼 `사용 방법`(접힌 띠·가로 띠에서는 물음표 아이콘 버튼, `aria-label="사용 방법"`). 사이드바가 모든 화면에 있으므로 버튼도 모든 화면에 있다. 누르면 **그 칸**(`PageShell`) 안의 대상만으로 코치마크를 시작한다.

### 7.3 `CoachMarks`

| 항목 | 정의 |
|---|---|
| props | `root: HTMLElement`(대상을 찾을 범위), `onClose: () => void` |
| 대상 | 시작할 때 `root.querySelectorAll("[data-coach]")` 중 보이는 것(`getClientRects().length > 0`)만. 진행 중 사라진 대상은 건너뛴다 |
| 틀 | 네이티브 `<dialog class="coach" aria-label="사용 방법">`를 `showModal()` — 화면 전체를 덮는 투명한 창이다(`inset: 0; width: 100vw; height: 100vh; max-width: none; max-height: none; border: 0; padding: 0`). 포커스 가두기·Esc·뒤 화면 비활성은 브라우저가 한다 |
| 강조 모양(A-122) | 창 안 전체 화면 SVG: `--c-shade` 사각형에 마스크로 `.coach-hole` 사각형을 뚫는다. 대상 사각형을 사방 8px 키운 구멍(화면 밖은 잘라 냄), 모서리 반지름 = 대상 반지름 + 8px(짧은 변의 절반까지 — 둥근 대상은 원·알약). 반지름은 `borderTopLeftRadius`(px·%)를 칸 배율만큼 맞춰 읽는다. (옛 규칙: `radial-gradient` 원, 대각선 절반 + 8px, 최대 40vmin) 대상 요소 자체는 **건드리지 않는다**(스타일·클래스·z-index 변경 없음) — 구멍으로 그대로 보인다. `::backdrop`은 투명 |
| 위치 맞추기 | 단계가 바뀌면 대상을 `scrollIntoView({ block: "center" })` 한 뒤 좌표를 읽는다. `scroll`·`resize` 때 `requestAnimationFrame`으로 다시 읽는다 |
| 설명 글 | 바탕색 면 + 1px 입력 테두리색 + 6px의 작은 글 상자, `@floating-ui/dom` `computePosition`(`offset`·`flip`·`shift`)으로 대상 옆에 둔다. `aria-live="polite"` |
| 조작 | 화면 **오른쪽 아래**(`position: fixed; right: 24px; bottom: 24px`)에 `.group`: 글자 버튼 `닫기` · `2 / 5` · 보조 `이전`(첫 단계에서 비활성) · 주요 `다음`(마지막 단계에서는 `마침`) |
| 키보드 | 열리면 `다음`에 포커스. `→`/`←` = 다음/이전, **Esc** = 닫기, Tab은 세 버튼 안에서 돈다. 닫히면 `사용 방법` 버튼으로 포커스 복귀 |
| 움직임 | 원이 옮겨 갈 때 전환 없음(바로 옮긴다) — 동작 줄이기 설정과 무관하게 같다 |
| 어두운 부분 누르기 | 아무 일도 하지 않는다(실수로 닫히지 않게) |
| 낭독기 | 창 이름 "사용 방법", 단계가 바뀔 때마다 설명 글과 "2 / 5"를 읽는다 |

화면별 `data-coach` 글은 T42 구현자가 화면을 보며 쓴다(한 글 40자 이내, 무엇을 하는 곳인지 한 문장). 글 목록은 구현 뒤 13장에 표로 남긴다.

## 8. 시험 계획 (AT-149 ~ AT-167, 마지막 사용 AT-148)

합성 데이터만 쓴다. **아직 실행하지 않았다.** 인수 시험 문서에는 상태 `미실행`으로 올린다. 전용 FR이 없어 NFR-006(오류 안내·키보드 이동·상태의 글자 표시·색만으로 표현하지 않음)과 닿는 기능의 FR에 건다.

| AT | 작업 | 요구사항 | 이름 | 확인 내용 | 어디서 |
|---|---|---|---|---|---|
| AT-149 | T38 | NFR-006 | 5색 토큰과 대비 (A-115) | WCAG 대비 계산 함수로: 보조 글자색이 바탕·선·면 위에서 4.5:1 이상, 입력 테두리색이 바탕 위 3:1 이상, 흰 글자가 포인트·위험·글자색 위 4.5:1 이상, 포인트·위험 글자가 각자의 옅은 면 위 4.5:1 이상(3.2 표 값과 ±0.05). `styles.css`를 읽어: `:root`의 색 변수가 3.1의 11개뿐, `box-shadow`·`--shadow`·옛 변수 이름 0건, `#rrggbb` 값은 5색뿐(T37 표 칸 색 블록은 표시 주석 사이로 제외). `src/**/*.tsx`에 hex 색 0건 | vitest `src/design/tokens.test.ts` |
| AT-150 | T38 | NFR-006 | 플랫 화면 (A-107) | 홈·보고서 편집·실험·검토함·운영 화면에서: `body` 배경 `rgb(255, 255, 255)`, 머리줄·버튼·입력·`.panel`·`.note-card`·런처 타일·창의 계산된 `box-shadow`가 `none`, `.panel`의 `border-radius` 0·배경 투명·위 선 있음, 포커스한 버튼에 2px 외곽선 | e2e `flat-design.spec.ts` |
| AT-151 | T38 | NFR-006 | 버튼 위계와 간격 (A-109·A-110) | 보고서 편집: 보이는 `.primary` 버튼이 `제출` 하나이고 화면 머리 `.actions`의 맨 오른쪽, `폐기`는 다른 `.group`, 같은 묶음 버튼 사이 12px·묶음 사이 24px(사각형 좌표로). 노트 열람: 복사 4개가 한 `.group`의 테두리 버튼(배경 흰색·테두리 1px). 실험: 주요 버튼 이름이 `제출`, 폐기 확인의 마지막 버튼이 위험 채움. 위계별 계산된 배경·테두리·글자색이 3.5 표와 같음 | e2e `flat-design.spec.ts`; 이름이 바뀐 버튼을 쓰는 `experiment-page.spec.ts`·`note-copy.spec.ts`·`autosave.spec.ts`·`report-page.spec.ts` 갱신 |
| AT-152 | T38 | NFR-006 | 휴대폰에서 버튼이 꺾이지 않는다 (A-109) | 375px 노트 열람: 복사 버튼 4개가 각각 한 줄 글자(높이 44px 이상 48px 이하, `white-space: nowrap`)이고 줄이 꺾여 화면 안에 있음. 320px·200% 확대에서 가로 스크롤 없음(기존 `reflow.spec.ts` 통과) | e2e `flat-design.spec.ts`, `reflow.spec.ts` |
| AT-153 | T38 | NFR-006 | 설명 툴팁 (A-110) | 노트 열람에서 "링크를 받아도 권한이 생기지 않습니다."가 평소에는 보이지 않음 → `설명` 버튼에 Tab으로 포커스하면 `role="tooltip"`으로 보임 → Esc로 닫히고 포커스는 그대로 → hover로도 보임. 버튼의 접근 가능한 설명이 그 글. 375px에서 툴팁이 화면 안 | e2e `flat-design.spec.ts` |
| AT-154 | T39 | NFR-006 | 오류 분류 (A-112) | `isFieldError`·`showError` 단위: 400·422 + `fields` 있음 → 글을 돌려주고 배너 없음. 422 `fields` 없음, 401, 403, 404, 409, 500, `TypeError`(네트워크), 보통 `Error` → `""`를 돌려주고 배너에 글(네트워크는 "서버에 연결하지 못했습니다.") | vitest `features/feedback/feedback.test.ts` |
| AT-155 | T39 | NFR-006 | 오류 배너와 새로고침 (A-112) | `route`로 의견 저장을 500으로 → 화면 맨 위 `role="alert"`에 글 + `새로고침`·닫기 버튼, 입력칸 옆에는 오류 글 없음 → `새로고침` → 페이지가 다시 읽히고 열려 있던 탭 2개가 그대로. 422 + `fields`(프로젝트 생성의 중복 코드) → 배너 없음, 폼 옆에 글, 입력값 유지. 닫기 → 배너 사라짐. 저장 안 된 입력이 있는 탭에서 `새로고침` → 확인 창, 취소하면 그대로. 로그인 화면의 틀린 암호는 배너가 아니라 폼 옆 | e2e `feedback.spec.ts`; `getByRole("alert")`를 쓰는 9개 파일(`assets`·`catalog`·`experiment-results`·`formulation-drop`·`home-launcher`·`login`·`permissions`·`password-reset`·`report-page`) 회귀·갱신 |
| AT-156 | T39 | NFR-006, NFR-004 | 로딩 버튼 (A-116) | `route`로 응답을 1초 늦춤 → `의견 남기기`를 누르면 버튼이 `disabled`·`aria-busy="true"`·회전 표시, 너비 불변 → 그동안 두 번 더 눌러도 `POST`는 1번 → 응답 뒤 원래대로. 보고서 `제출`·검토 `승인`·`반려`·내보내기 `저장`도 같음. 실패(500)해도 버튼이 풀림 | e2e `feedback.spec.ts` |
| AT-157 | T39 | FR-011, NFR-006 | 완료 화면 (A-113) | 보고서 제출 → `[보고서 제출]을 완료했어요 !`가 `role="status"`로 보임 → 2.5초 뒤에도 보이고 3.5초 뒤에는 없음. 검토 승인 → `[검토 승인]을 완료했어요 !`, 반려 → `[검토 반려]를 완료했어요 !`. 보이는 중 아무 키 → 바로 닫힘. `reducedMotion: "reduce"`에서 계산된 `animation-name`이 `none`이고 글은 보임. 실험 제출에는 뜨지 않음. 기존 `검토 결과` 글("승인했습니다.")은 그대로 | e2e `feedback.spec.ts`, `review.spec.ts`·`mobile-review.spec.ts` 회귀 |
| AT-158 | T40 | FR-027, NFR-006 | 런처 확대 전환 (A-117) | `모든 화면` 버튼 → 팝오버의 계산된 `animation-name`이 `zoom-in`·150ms, 끝난 뒤 `transform`이 없음(`none`). `reducedMotion: "reduce"`에서는 `animation-name: none`. 키보드(Enter·Esc·Tab 순서)와 흐린 타일 안내는 그대로(`home-launcher.spec.ts` 통과) | e2e `home-launcher.spec.ts` |
| AT-159 | T40 | FR-016, NFR-006 | 내보내기 창 (A-118) | 노트 열람에 `내보내기` 글·`원본 첨부 포함`·`이력 포함`·`내보내기 만들기`가 없음, `내보내기` 아이콘 버튼 하나 → 누르면 `dialog` 열림, 포커스가 체크박스 `모든 개정본을 함께`, 아래 줄 위에 1px 선, `취소`(배경 흰색)·`저장`(배경 포인트색) → 체크 → `저장` → 로딩 버튼 → `POST /exports` 본문이 `include_attachments: true, include_history: true` → 내려받기 이벤트 발생(파일 이름 확인) → 창 닫힘 → 스낵바 `저장되었습니다` → 포커스가 아이콘 버튼. 체크하지 않으면 `include_history: false`·`include_attachments: true`. 검토 전용 세션에는 버튼 없음 | e2e `exports.spec.ts`(다시 씀) |
| AT-160 | T40 | FR-016, NFR-006 | 내보내기 실패·취소 (A-118) | `route`로 작업 상태를 `FAILED`(`PERMISSION_REVOKED`)로 → 창 닫힘 + 오류 배너 "권한이 회수되어 만들지 못했습니다.", 내려받기 없음. 만드는 중 `취소` → 창 닫힘, 그 뒤 상태 요청 없음, 내려받기 없음. Esc = 취소. `complete: false`면 스낵바가 `저장되었습니다. 일부 항목은 빠졌습니다.` | e2e `exports.spec.ts` |
| AT-161 | T40 | FR-012, NFR-006 | 의견 스레드 (A-111) | 단위: `relativeTime`의 경계(59초 "방금", 1분, 59분, 1시간, 23시간, 1일, 6일, 7일 → 날짜). e2e: 두 사람이 의견 3개 → `의견 목록`이 오래된 것부터, 항목마다 아바타(이름 앞 두 글자, `aria-hidden`)·이름·`<time>`(상대 시각 + `title`)·글, 대상 버전이 있으면 `v1` → 내 의견에만 `수정`·`철회` → 수정하면 `수정됨` → `이력`에 두 판 → 철회하면 "철회된 의견"이고 `이력`만 → 맨 아래 `새 의견`에 쓰고 `의견 남기기` → 목록 끝에 추가·입력칸 비움. 남의 의견에는 `수정`·`철회` 없음. 검토 전용 세션에서도 의견 남기기 가능(기존 규칙) | vitest `features/history/relativeTime.test.ts`, e2e `history.spec.ts`(갱신), `mobile-review.spec.ts` 회귀 |
| AT-162 | T41 | NFR-006 | 단계 판정 (A-108) | `isDone`: `[]` → 거짓, `["a"]` → 참, `["a", " "]` → 거짓, `["a", "b"]` → 참. `currentIndex`: 포커스가 있으면 포커스, 없으면 스크롤 위치, 둘 다 없으면 `null` | vitest `features/sidebar/steps.test.ts` |
| AT-163 | T41 | NFR-006 | 진행 순서 사이드바 (A-108) | 보고서 편집(1280px): 왼쪽에 `nav` "진행 순서", 단계가 6.5 표 순서 → `결과 요약`에 포커스 → 그 항목만 `aria-current="step"` → 제목은 비운 채 결과 요약을 채움 → `결과 요약` 항목이 완료(이름에 "완료", 체크 아이콘), `제목`은 번호 그대로(순서 무관) → 제목을 채우면 완료, 지우면 다시 번호 → 사이드바의 `본문`을 누르면 본문이 보이는 영역 위로 오고 포커스가 편집기 → 스크롤해도 사이드바는 화면에 붙어 있음 → 처음에는 접힘(폭 48px·아이콘만, `aria-expanded="false"`) → 펴기 → 220px, 다른 화면으로 가도 펼친 채 → 새로 고치면 다시 접힘(A-119). 사이드바 전체를 키보드로 조작. 필수 없는 실험 화면에는 체크가 생기지 않음 | e2e `step-sidebar.spec.ts` |
| AT-164 | T41 | NFR-006 | 구역 목차와 모든 화면 (A-108) | 서버·백업 화면: `nav` "이 화면의 구역"에 6.5의 구역 → `대기·실패 작업`을 누르면 그 구역으로 스크롤·`aria-current` → 맨 위로 스크롤하면 첫 구역이 현재. 홈에는 `nav`가 없음(A-119). 런처의 모든 화면 + 보고서 편집 + 실험 + 노트 열람을 돌며 사이드바 `nav`가 하나씩 있고 6.5 표의 첫 항목이 있음. 로그인 화면에는 없음 | e2e `step-sidebar.spec.ts` |
| AT-165 | T41 | FR-033, NFR-006 | 좁은 칸에서는 띠 (A-108) | 1280px에서 좌우 분할 → 두 칸 모두 사이드바가 본문 **위** 가로 띠(높이 44px, 띠의 아래가 본문의 위보다 위), 접기 버튼 없음 → 분할을 풀면 왼쪽 사이드바로. 375px: 띠, 가로 스크롤은 띠 안에서만(문서 가로 넘침 없음), 포커스한 단계가 띠 안에서 보이게 스크롤됨. 320px `reflow.spec.ts`·`workspace-tabs.spec.ts`·`home-launcher.spec.ts`(홈 격자) 통과 | e2e `step-sidebar.spec.ts` + 회귀 3개 |
| AT-166 | T42 | NFR-006 | 사용 방법 코치마크 (A-114) | 보고서 편집에서 `사용 방법` → `dialog` "사용 방법" 열림, 포커스가 `다음`, 화면 오른쪽 아래에 `닫기`·`1 / n`·`이전`(비활성)·`다음` → 첫 대상의 중심 픽셀은 가려지지 않고(창 배경의 `radial-gradient` 중심·반지름이 대상 사각형과 맞음) 대상의 `class`·`style`이 시작 전과 같음 → `다음`·`→` → 설명 글과 `2 / n`이 바뀌고 화면 밖 대상은 가운데로 스크롤됨 → `←` → 이전 → 마지막 단계에서 버튼이 `마침` → 누르면 닫히고 포커스가 `사용 방법`. 도중 Esc·`닫기`로도 닫힘. 어두운 부분을 눌러도 닫히지 않고 뒤 화면 버튼이 눌리지 않음 | e2e `coach-marks.spec.ts` |
| AT-167 | T42 | NFR-006 | 모든 화면의 사용 방법 (A-114) | 런처의 모든 화면 + 홈 + 보고서 편집 + 실험 + 노트 열람에 `사용 방법` 버튼이 있고, 시작하면 단계가 1개 이상·끝까지 `다음`으로 갈 수 있음(보이지 않는 대상은 건너뜀). 분할 화면에서는 누른 칸의 대상만 돈다. 375px(띠)에서도 버튼이 있고 조작 버튼이 화면 안. `reducedMotion: "reduce"`에서도 같은 동작 | e2e `coach-marks.spec.ts` |

추적표: `NFR-006 → T38~T42 → AT-149~AT-167`, `FR-011 → T39 → AT-157`, `FR-012 → T40 → AT-161`, `FR-016 → T40 → AT-159·AT-160`, `FR-027 → T40 → AT-158`, `FR-033 → T41 → AT-165`, `NFR-004 → T39 → AT-156`(같은 요청이 한 번만). 실행: `cd frontend && npm run typecheck && npm run lint && npm run test:unit && npm run test:e2e`, 그리고 `git diff --stat backend/`가 비어 있음. 실행하지 않은 시험을 통과했다고 적지 않는다.

## 9. 위험 요소

| 위험 | 대응 |
|---|---|
| **e2e가 넓게 깨진다**(전체 88건이 글자·역할·위치로 화면을 찾는다) | 작업마다 깨지는 범위가 다르다 — T38: 이름이 바뀐 버튼, T39: `getByRole("alert")` 19곳·완료 화면 3초, T40: `exports.spec.ts`·`history.spec.ts`, T41: 폭이 220px 줄어 생기는 배치 단정. 각 작업은 전체 e2e 통과가 끝이다. 이름·라벨은 꼭 필요한 곳만 바꾼다(3.7·5.3) |
| **완료 화면이 3초 동안 누름을 막는다** | 아무 곳이나 누르면 바로 닫힌다. e2e는 다음 동작이 저절로 기다리지만(최대 3초) 느려지면 시험이 화면을 한 번 눌러 닫는다 |
| **`새로고침`이 저장 안 된 입력을 지운다** | 필드 오류는 배너로 보내지 않는다(4.2). 저장 안 된 입력이 있으면 확인 창(4.3). 보고서 초안은 복구 안내로 되살아난다. 그 밖의 폼은 확인 창이 유일한 보호다 |
| **배너가 머리줄을 가린다** | 닫기 버튼. 오류가 없으면 아무것도 없다 |
| **패키지 지문·제한 항목이 화면에서 사라진다**(A-118 "글자를 모두 없앤다") | 지문은 서버 기록과 패키지 안에 남는다. 빠진 항목이 있으면 스낵바가 한 문장으로 알린다(5.2). 화면에서 지문을 봐야 한다는 요구가 나오면 창 본문에 한 줄 |
| **원본 첨부 항상 포함으로 패키지가 커진다** | 책임자 결정(A-118). 만드는 동안 `취소`로 창을 닫을 수 있다. 용량 문제는 운영에서 관찰 |
| **입력 테두리 대비가 선·면 위에서 3.37:1**(여유가 작다) | 입력칸은 바탕색 위에만 둔다(4.19:1). AT-149가 고정 |
| **상태 색이 둘로 줄어 성공·정보, 경고·오류가 같은 색** | 모든 상태에 글자가 있다(NFR-006). 연결 신호의 주의는 빈 원으로 모양을 달리한다(3.1) |
| **사이드바가 본문 폭을 줄인다**(넓은 표: 배합표·비교 표·결과 표) | 늘 접힌 채(48px) 시작(A-119). 표는 지금처럼 가로 스크롤 |
| **`color-mix`·컨테이너 쿼리·`<dialog>`** | 확인한 환경은 Chromium뿐이다(옛 `DESIGN.md`와 같다). 셋 다 현행 Chrome·Edge·Safari·Firefox에 있으나 이 저장소에서 Chromium 밖은 시험하지 않는다 |
| **분할 칸의 `zoom`(칸별 배율)과 컨테이너 너비·코치마크 좌표** | 구현 때 배율 60%·150%에서 띠 전환과 원 위치를 확인해 13장에 적는다. 어긋나면 코치마크는 배율이 100%가 아닌 칸에서 좌표에 배율을 곱한다 |
| **숨은 탭**(문서 밖에 떼어 둔 화면)의 사이드바 관찰자 | 떼어 둔 동안에는 스크롤·포커스 이벤트가 없어 일하지 않는다. 다시 붙을 때 목록을 한 번 다시 읽는다 |
| **이 명세가 확인하지 못한 것** | ① 손으로 한 대비 계산(AT-149로 확인) ② `Hint` 툴팁의 320px 가장자리 ③ `showModal()`한 투명 `<dialog>` 뒤의 대상이 스크롤될 때 좌표 갱신 ④ 프로그램이 만든 `<a download>` 클릭을 Playwright가 내려받기 이벤트로 받는지 ⑤ 6.5의 단계 이름과 실제 DOM 순서(파일을 훑어 적었다). 각 작업 첫 단계에서 확인해 13장에 적는다 |

## 10. 문서 갱신 목록

### 10.1 이 명세와 함께(구현 전) 넣을 것

아래 세 블록은 **그대로 붙여 넣을 문장**이다. (이 명세를 쓴 작업은 파일 전체 덮어쓰기 도구만 있어, 긴 확정 기록 파일을 통째로 다시 쓰다 훼손할 위험을 피하려고 직접 고치지 않았다.) 세 문서의 머리 `갱신:` 날짜도 2026-11-17로 바꾼다.

**(가) `docs/decisions/decision-log.md` §1 확정 결정 표 끝(A-106 다음)**

```markdown
| A-107 | 확정(2026-11-17) | **뉴모피즘(Porcelain Spot Plate, 2026-10-29 확정 디자인 시스템)을 폐기하고 플랫 디자인으로 바꾼다.** `DESIGN.md`를 플랫 기준으로 다시 쓰고(다른 프로젝트 재사용 가능) 프론트엔드 전체에 적용한다 | 이 결정이 Porcelain Spot Plate 디자인 시스템(`DESIGN.md` 2026-10-29판)을 **대체**한다. 그림자·돌출 면·우물 규칙은 모두 없어진다. T38, 구현 모델 D-43, [T38~T42 명세](../design/t38-t42-flat-ux-spec.md) 3장. 화면 구조(A-44 홈 런처, A-96 탭)는 그대로 |
| A-108 | 확정(2026-11-17) | **모든 화면에 왼쪽 고정 사이드바.** 입력 화면은 진행 단계 목록 — 포커스한 입력칸의 단계가 강조되고, 포커스와 무관하게 단계의 필수 글자 입력을 다 채우면 그 단계 아이콘이 체크로 바뀐다(순서대로 하지 않아도 됨). 입력 없는 화면(홈·알림·변경 이력·운영·검색·목록)은 구역 목차 — 누르면 그 구역으로 스크롤, 스크롤하면 강조가 따라간다. 사이드바 오른쪽 위 아이콘 버튼으로 접고 편다. 칸이 좁으면(분할 칸, 휴대폰 767px 이하) 본문 위 단계 띠로 접힌다 | T41, 구현 모델 D-46. 서버 변경 없음. 입력칸의 순서는 바꾸지 않는다(단계 순서 = 지금의 화면 순서) |
| A-109 | 확정(2026-11-17) | **버튼 배치.** 화면의 주 동작(제출·저장) 하나만 채운 버튼으로 화면 머리 오른쪽 끝에 둔다. 보조 동작(노트 화면의 복사 4개 등)은 테두리 버튼 묶음으로, 파괴 동작(철회·삭제·폐기)은 떼어 둔다. 버튼 사이 12px, 묶음 사이 24px. 휴대폰에서 버튼 글자가 한 글자씩 꺾이지 않게 한다(버튼은 한 줄, 줄이 꺾임) | T38, D-43. `⋯` 메뉴는 만들지 않았다(묶음으로 충분) |
| A-110 | 확정(2026-11-17) | **버튼 위계를 눈에 보이게**(주요 채움 / 보조 테두리 / 글자 / 위험) 하고, 설명 글이 길면 **툴팁으로 옮긴다**(예: "링크를 받아도 권한이 생기지 않습니다.") | T38, D-43. 툴팁은 hover·키보드 포커스·터치로 열리고 낭독기에는 설명으로 읽힌다 |
| A-111 | 확정(2026-11-17) | **노트 의견을 SNS 댓글 모양으로**: 이니셜 원, 이름, 상대 시각, 글, 작은 글자 동작, 맨 아래 입력칸, 오래된 것 → 새것 순 | T40, D-45. 의견 끝점·수정 이력·철회 규칙(FR-012)은 그대로. 답글·좋아요는 없다 |
| A-112 | 확정(2026-11-17) | **오류는 화면 위 배너와 `새로고침` 버튼으로 알린다** | T39, D-44(정확한 규칙: 입력칸에 묶인 검증 오류는 입력칸 옆에 그대로 두고, 그 밖의 오류 — 연결 실패·서버 오류·권한·없음·충돌 — 가 배너로 간다). 새로 고쳐도 탭은 `sessionStorage`로 유지(A-98) |
| A-113 | 확정(2026-11-17) | **작성·검토를 마치면 완료 화면을 약 3초 보인다**(`[보고서 제출]을 완료했어요 !`). 동작 줄이기 설정에서는 움직임 없이 글자만 보인다 | T39, D-44. 대상은 보고서 제출·검토 승인·검토 반려 세 곳 |
| A-114 | 확정(2026-11-17) | **모든 화면에 `사용 방법` 버튼** → 코치마크: 안내할 요소는 그대로 두고 주변을 어둡게, 강조 모양은 **원**(A-122로 대상 모양에 8px 여유), 진행 중에는 화면 오른쪽 아래에 `이전`·`다음` 버튼(Esc와 닫기 버튼으로 나감) | T42, D-47. 화면은 요소에 `data-coach` 속성만 단다. 자동 시작·진행 기록 저장은 없다 |
| A-115 | 확정(2026-11-17) | **색에 이름을 붙이고 5색만 쓴다**: 바탕색 #ffffff, 글자색 #1d2530, 선·면색(연회색), 포인트색 #1f5fb0, 위험색 #a8322a. 보조 글자·입력 테두리·옅은 면은 이 5색의 불투명도·섞기로만 만든다(새 색상 없음, WCAG 대비 확인). 성공 초록 → 포인트색, 경고 주황 → 위험색 또는 포인트색. 보고서 본문 표 칸 색(T37, A-106)은 사용자 콘텐츠라 제외 | T38, D-43(선·면색 값 #e3e7ea와 파생색 비율). 상태는 색이 아니라 글자·모양으로 구분한다(NFR-006) |
| A-116 | 확정(2026-11-17) | **완료 버튼**(작성·저장·제출, 의견 남기기, 승인·반려, 내보내기 저장)은 저장이 끝날 때까지 **로딩 버튼**(회전 표시, 누를 수 없음) | T39, D-44. 같은 요청이 두 번 가지 않는다 |
| A-117 | 확정(2026-11-17) | 머리줄의 `모든 화면` 아이콘을 누르면 팝오버가 **확대(scale-up) 전환**으로 열린다. 동작 줄이기 설정에서는 전환 없음 | T40, D-45. A-44의 팝오버 내용·키보드 동작은 그대로 |
| A-118 | 확정(2026-11-17) | **내보내기 영역의 글자를 모두 없애고 내려받기 아이콘 버튼 하나로.** 누르면 창이 열리고 체크박스 `모든 개정본을 함께` 하나만 있다. **원본 첨부는 항상 포함**(선택 없음). 창 아래에 옅은 선으로 나눈 `취소`(창과 같은 바탕색)·`저장`(포인트색 채움). `저장` → 로딩 버튼 → 내보내기 만들기 → 끝나면 자동 내려받기 → 스낵바 `저장되었습니다`. 실패는 오류 배너 | T40, D-45. 서버 끝점·패키지 내용은 그대로(`include_attachments`를 늘 `true`로 보낸다). 화면의 패키지 지문 표시는 없어진다 |
```

**(나) `docs/decisions/decision-log.md` §2 설계 제안 표 끝(D-42 다음)**

```markdown
| D-43 | T38(A-107·A-109·A-110·A-115) 구현 모델(2026-11-17): ① 디자인 시스템 이름 `Flat Five` ② 선·면색 = **#e3e7ea**(옛 바탕색을 구분선·비활성 면으로 재사용) ③ 파생색은 `color-mix(in srgb)`로만: 보조 글자 = 글자 75%(바탕 위 6.80:1, 선·면 위 5.47:1), 입력 테두리 = 글자 60%(바탕 위 4.19:1), 포인트·위험 옅은 면 = 각 10%, 포인트 누름색 = 포인트 85% + 글자, 가림색 = 글자 60% 투명 섞기 — 대비는 손 계산이고 AT-149가 코드로 고정 ④ `box-shadow` 0, 둥글기 6px 하나(원은 50%), 간격에 12px 추가 ⑤ `.panel`·`.note-card`·`.status-card`는 상자 대신 위 1px 선(클래스 이름 유지, TSX 무변경) ⑥ 버튼 5종(`primary`·기본·`text`·`danger`·`danger primary`) + `nowrap`, 배치 클래스 `.actions`·`.group`(12px·24px), 주요 버튼은 보이는 화면마다 하나·화면 머리 오른쪽 끝, `⋯` 메뉴 없음 ⑦ 긴 설명은 `Hint`(기존 `.tooltip` 재사용, `aria-describedby`) ⑧ 연결 신호의 주의는 위험색 빈 원(색이 줄어든 만큼 모양으로 구분) ⑨ 아이콘은 기존 선 아이콘 유지. [명세](../design/t38-t42-flat-ux-spec.md) 3장 |
| D-44 | T39(A-112·A-113·A-116) 구현 모델(2026-11-17): ① `features/feedback/feedback.ts` 한 모듈의 `showError`·`banner`·`snackbar`·`celebrate` + `App`에 한 번 마운트하는 `Feedback` ② 오류 분류: `ApiError` 400·422이고 `fields`가 있으면 입력칸 옆, 그 밖(연결 실패·5xx·401·403·404·409·`fields` 없는 400·422·예외)은 배너. `api/client.ts`는 바꾸지 않고 화면의 `catch`가 `showError(e)` 한 줄 ③ 배너로 보내지 않는 것: 보고서 자동저장 상태·충돌·복구 안내, 로그인·암호 재설정의 인증 실패, 지금도 조용한 뒤쪽 읽기 ④ `새로고침`은 저장 안 된 입력이 있으면 확인 창(`Workspace`의 기존 추적 재사용) ⑤ `LoadingButton`은 `onClick`이 돌려준 Promise가 끝날 때까지 `disabled`·`aria-busy` ⑥ 완료 화면은 3초·아무 입력에나 닫힘·`role="status"`·포커스 이동 없음, 글 세 가지(`[보고서 제출]을`·`[검토 승인]을`·`[검토 반려]를 완료했어요 !`) ⑦ 스낵바는 기존 4초 토스트(`main.tsx`의 `flash`)를 옮긴 것. 명세 4장 |
| D-45 | T40(A-117·A-118·A-111) 구현 모델(2026-11-17): ① 런처 전환은 CSS만(`scale(0.9)` → 1, 150ms, 닫힘은 전환 없음) ② 내보내기 창은 네이티브 `<dialog>` + `.modal` 클래스(범용 Modal 컴포넌트 없음), 창 이름은 `aria-label="내보내기"` ③ 흐름: `POST /exports`(`include_attachments: true`) → 1초 주기 상태 확인 → `<a download>` 클릭으로 자동 내려받기 → 창 닫기 → 스낵바. 만드는 중 `취소`는 확인만 멈춘다. `complete=false`면 스낵바 `저장되었습니다. 일부 항목은 빠졌습니다.` ④ 의견: 아바타 글자 = `author_name` 앞 두 글자(끝점 변경 없음), 상대 시각 = 방금 / N분 전 / N시간 전 / N일 전 / 7일 뒤 날짜(그릴 때 한 번 계산), 대상 버전 선택과 버튼 이름 `의견 남기기`·라벨 `새 의견`은 유지. 명세 5장 |
| D-46 | T41(A-108) 구현 모델(2026-11-17): ① `main.tsx`가 각 탭 화면을 `PageShell`로 감싸고(분할이면 칸마다, 홈은 제외 — A-119), `StepSidebar`가 화면 DOM을 읽는다 — 화면은 `data-step="이름"`·`data-required`·`data-section="이름"` 속성만 단다 ② 현재 단계 = 포커스가 있는 단계, 없으면 스크롤 위치(`IntersectionObserver`) ③ 완료 = 단계의 `[data-required]` 입력이 하나 이상이고 전부 비어 있지 않음(네이티브 `required`는 쓰지 않음 — 표시일 뿐 검사가 아니다) ④ 좁은 칸 판정은 컨테이너 쿼리 767px(분할 칸과 휴대폰이 같은 규칙) ⑤ 접힘 상태는 모듈 저장소에 화면 공통으로, 기본은 접힘·저장 없음·분할하면 접음(A-119) ⑥ 로그인·암호 재설정 화면과 대화상자 안에는 두지 않는다 ⑦ 화면별 단계·구역 목록은 명세 6.5 |
| D-47 | T42(A-114) 구현 모델(2026-11-17): ① 화면은 요소에 `data-coach="설명"`만 달고 순서는 DOM 순서 ② `사용 방법` 버튼은 사이드바 아래(모든 화면에 있다), 누른 칸 안의 대상만 돈다 ③ 틀은 화면 전체를 덮는 투명 네이티브 `<dialog>`, 강조는 창 안 SVG 마스크의 대상 모양 구멍(A-122, 대상 요소는 건드리지 않는다), 설명 글 위치는 이미 있는 `@floating-ui/dom` ④ 조작은 화면 오른쪽 아래 `닫기`·`n / m`·`이전`·`다음`(마지막은 `마침`) — 구멍·설명 글과 겹치면 왼쪽 아래 → 오른쪽 위 → 왼쪽 위로 옮긴다(2026-11-18). `data-coach-last` 대상은 DOM 순서와 상관없이 마지막 단계(내 보고서 FAB), 키보드 ←·→·Esc ⑤ 원이 옮겨 갈 때 전환 없음, 어두운 부분을 눌러도 닫히지 않음. 명세 7장 |
```

**(다) `docs/plans/implementation-plan.md` — T37 작업 기록 다음, `## 8. 개발 순서와 병렬화 경계` 앞**

```markdown
### T38~T42. 플랫 디자인·화면 공통 UX (설계 제안, 2026-11-17)

- **요구사항:** NFR-006 중심(A-107~A-118) · **설계:** [T38~T42 명세](../design/t38-t42-flat-ux-spec.md)(구현 모델 D-43~D-47, 결정 필요 없음)
- **순서:** T38 → T39 → T40 → T41 → T42. 브랜치를 쌓는다(T39는 T38에서, …). **백엔드 변경 없음**(다섯 작업 모두 `git diff --stat backend/`가 비어야 한다)
- 각 T는 실패하는 시험 → 최소 구현 → 회귀(전체 e2e) → 기능 단위 커밋. 새 의존성 없음

#### T38. 플랫 디자인 바탕

- **요구사항:** NFR-006(A-107·A-109·A-110·A-115), AT-149~AT-153 · **선행:** T37 · **설계:** 명세 3장(D-43)
- **경로(프론트):** `DESIGN.md`(다시 씀), `frontend/src/styles.css`, 새 `frontend/src/features/nav/Hint.tsx`, `features/history/NoteHistoryPage.tsx`, `features/daily-notes/NoteCard.tsx`, `features/experiments/ExperimentDetailPage.tsx`, `features/reviews/ReviewInbox.tsx`, `main.tsx`, 그 밖 버튼 줄·긴 설명이 있는 화면
- **인터페이스:** 색 변수 11개(`--c-bg`·`--c-text`·`--c-line`·`--c-point`·`--c-danger` + 파생 6개), 버튼 클래스 `primary`·`text`·`danger`·`danger primary`, 배치 클래스 `.actions`·`.group`, `Hint({ text, id? })`
- **시험 파일:** 새 vitest `frontend/src/design/tokens.test.ts`(AT-149), 새 e2e `frontend/tests/e2e/flat-design.spec.ts`(AT-150~AT-153), `reflow.spec.ts` 회귀, 이름이 바뀐 버튼을 쓰는 e2e 갱신
- [ ] 시험: 5색·대비 계산·그림자 0건; 화면의 계산된 그림자·배경; 버튼 위계·12px/24px 간격·주요 버튼 하나; 휴대폰에서 버튼 한 줄; 설명 툴팁(포커스·Esc·hover)
- [ ] 구현: 토큰 교체·옛 변수 삭제, `.panel` 등 상자 → 위 선, 버튼 5종·`nowrap`, `.actions`·`.group`, `Hint`, 명세 3.7의 화면, `DESIGN.md`
- [ ] 검증: `(cd frontend && npm run typecheck && npm run lint && npm run test:unit && npm run test:e2e) && git diff --stat backend/`
- [ ] 커밋: `feat: flat five-color design system and button hierarchy (T38, A-107)`

#### T39. 공통 피드백(오류 배너·로딩 버튼·완료 화면)

- **요구사항:** NFR-006·FR-011·NFR-004(A-112·A-113·A-116), AT-154~AT-157 · **선행:** T38 · **설계:** 명세 4장(D-44)
- **경로(프론트):** 새 폴더 `frontend/src/features/feedback/`(`feedback.ts`·`Feedback.tsx`·`LoadingButton.tsx`·`feedback.test.ts`), `main.tsx`, `features/workspace/Workspace.tsx`(`hasUnsavedInput`), `styles.css`, `ApiError`를 잡는 화면과 `primary` 버튼이 있는 화면
- **인터페이스:** `isFieldError(e)`, `showError(e): string`, `banner(msg)`, `snackbar(msg)`, `celebrate(msg)`, `LoadingButton({ busy?, onClick → Promise })`, `hasUnsavedInput(): boolean`
- **시험 파일:** vitest `features/feedback/feedback.test.ts`(AT-154), 새 e2e `frontend/tests/e2e/feedback.spec.ts`(AT-155~AT-157), `getByRole("alert")`를 쓰는 e2e 9개·`review.spec.ts`·`mobile-review.spec.ts` 회귀
- [ ] 시험: 오류 분류; 배너·새로고침·탭 유지·확인 창; 로딩 버튼(요청 1번); 완료 화면 3초·동작 줄이기
- [ ] 구현: 피드백 모듈·`Feedback` 마운트, 토스트 이전, 화면의 `catch` 한 줄 교체, 버튼 교체, `celebrate` 세 곳
- [ ] 검증: T38과 같음
- [ ] 커밋: `feat: error banner, loading buttons and completion screen (T39)`

#### T40. 런처 전환·내보내기 창·의견 스레드

- **요구사항:** FR-016·FR-012·FR-027·NFR-006(A-117·A-118·A-111), AT-158~AT-161 · **선행:** T39 · **설계:** 명세 5장(D-45)
- **경로(프론트):** `styles.css`, `features/exports/ExportPanel.tsx`(다시 씀), `features/history/NoteHistoryPage.tsx`, 새 `features/history/CommentThread.tsx`·`relativeTime.ts`·`relativeTime.test.ts`, `features/home/icons.tsx`
- **인터페이스:** `ExportPanel({ scopeType, scopeId })`(그대로), `CommentThread({ noteId, userId, revisions })`, `relativeTime(iso, now): string`. 서버 끝점 변경 없음(`POST /exports`에 `include_attachments: true` 고정)
- **시험 파일:** e2e `exports.spec.ts`(다시 씀, AT-159·AT-160), `history.spec.ts`(AT-161), `home-launcher.spec.ts`(AT-158), vitest `relativeTime.test.ts`
- [ ] 시험: 확대 전환·동작 줄이기; 내보내기 창(포커스·본문·자동 내려받기·스낵바·실패 배너·취소); 의견 순서·아바타·상대 시각·수정·철회·이력
- [ ] 구현: `zoom-in` 키프레임, 내보내기 아이콘 버튼 + `<dialog>`, `CommentThread`
- [ ] 검증: T38과 같음
- [ ] 커밋: `feat: export dialog, comment thread and launcher zoom (T40)`

#### T41. 진행 순서 사이드바

- **요구사항:** NFR-006·FR-033(A-108), AT-162~AT-165 · **선행:** T40 · **설계:** 명세 6장(D-46)
- **경로(프론트):** 새 폴더 `frontend/src/features/sidebar/`(`PageShell.tsx`·`StepSidebar.tsx`·`steps.ts`·`steps.test.ts`), `main.tsx`, `features/nav/TopBar.tsx`(`--header-h`), `styles.css`, 모든 화면 TSX(속성만 — 명세 6.5)
- **인터페이스:** 화면 규약 `data-step="이름"`·`data-required`·`data-section="이름"`, `isDone(values)`, `currentIndex(focused, spied)`, 접힘 모듈 저장소(기본 접힘, `foldSidebar()`, A-119)
- **시험 파일:** vitest `features/sidebar/steps.test.ts`(AT-162), 새 e2e `frontend/tests/e2e/step-sidebar.spec.ts`(AT-163~AT-165), `reflow.spec.ts`·`workspace-tabs.spec.ts`·`home-launcher.spec.ts` 회귀
- [ ] 시험: 단계 판정; 포커스 따라가기·순서 무관 체크·누르면 이동·접기 유지; 구역 목차·스크롤 강조·모든 화면; 분할·휴대폰에서 띠
- [ ] 구현: `PageShell`·`StepSidebar`, 머리줄 높이 변수, 화면별 속성
- [ ] 검증: T38과 같음
- [ ] 커밋: `feat: step sidebar with focus tracking and section contents (T41, A-108)`

#### T42. 사용 방법 코치마크

- **요구사항:** NFR-006(A-114), AT-166·AT-167 · **선행:** T41 · **설계:** 명세 7장(D-47)
- **경로(프론트):** 새 `frontend/src/features/coach/CoachMarks.tsx`, `features/sidebar/StepSidebar.tsx`(버튼), `styles.css`, 모든 화면 TSX(`data-coach` 속성만)
- **인터페이스:** 화면 규약 `data-coach="설명"`, `CoachMarks({ root, onClose })`
- **시험 파일:** 새 e2e `frontend/tests/e2e/coach-marks.spec.ts`(AT-166·AT-167)
- [ ] 시험: 시작·원형 강조·이전/다음·Esc·닫기·포커스 복귀; 모든 화면에 버튼·끝까지 진행; 분할 칸 범위; 휴대폰
- [ ] 구현: `CoachMarks`, `사용 방법` 버튼, 화면별 설명 글
- [ ] 검증: T38과 같음
- [ ] 커밋: `feat: coach marks behind a help button on every screen (T42, A-114)`
```

**(라) `docs/plans/traceability.md`** — 표의 여섯 행을 아래로 바꾸고, 문서 끝에 문단 하나를 더한다.

```markdown
| FR-011 | T09, T21, T35, T32, T36, T37, T39 | AT-028, AT-029, AT-030(재인증 부분은 T36·A-101로 대체 → AT-137), AT-031(T36 이전 서명에만 해당 → AT-138, A-105로 폐지), AT-032, AT-080(A-53으로 대체), AT-088, AT-089, AT-120, AT-137, AT-138(A-105로 폐지), AT-147, AT-157 |
| FR-012 | T10, T40 | AT-033, AT-161 |
| FR-016 | T12, T37, T40 | AT-039, AT-040, AT-041, AT-146, AT-159, AT-160 |
| FR-027 | T27, T35, T40 | AT-082, AT-083, AT-084, AT-085, AT-093, AT-158 |
| FR-033 | T34, T41 | AT-132, AT-133, AT-134, AT-135, AT-165 |
| NFR-004 | T07, T08, T09, T16, T39 | AT-015, AT-018, AT-019, AT-028, AT-029, AT-063, AT-156 |
| NFR-006 | T07, T08, T14, T34, T37, T38, T39, T40, T41, T42 | AT-020, AT-133, AT-136, AT-147, AT-148, AT-149~AT-167 |
```

```markdown
AT-149~AT-167은 T38~T42(플랫 디자인·화면 공통 UX, [T38~T42 명세](../design/t38-t42-flat-ux-spec.md) 8장, A-107~A-118·D-43~D-47, 2026-11-17 설계 — **구현 전, 전부 미실행**)로 추가했다: 전용 FR이 없어 모두 NFR-006(오류 안내·키보드 이동·상태의 글자 표시·색만으로 표현하지 않음)에 걸고, 닿는 기능에도 건다 — T38 → AT-149~AT-153(5색·플랫·버튼 위계·휴대폰 버튼·설명 툴팁), T39 → AT-154~AT-157(오류 분류·배너·로딩 버튼·완료 화면; AT-156은 같은 요청이 한 번만 가므로 NFR-004, AT-157은 제출·검토라 FR-011에도), T40 → AT-158(런처 전환, FR-027)·AT-159·AT-160(내보내기 창, FR-016)·AT-161(의견 스레드, FR-012), T41 → AT-162~AT-165(사이드바; AT-165는 분할 칸이라 FR-033에도), T42 → AT-166·AT-167(코치마크). 서버 변경이 없어 다른 요구사항 행은 그대로다.
```

### 10.2 각 작업 구현 뒤 같은 변경에서

| 문서 | 고칠 곳 | 언제 |
|---|---|---|
| `DESIGN.md` | 3장 전체로 다시 씀(이름 `Flat Five`, 상태 줄, 색·대비·컴포넌트·하지 말 것·옮기기 블록). "미해결"의 어두운 모드는 남긴다 | T38 |
| `docs/testing/acceptance-and-operations.md` | §2 표에 그 작업의 AT(8장 표, 상태 `미실행` → 실행 결과) | 각 T |
| `docs/product/prd.md` | NFR-006 비고에 "T38~T42: 5색 플랫·오류 배너·로딩 버튼·사이드바·코치마크(A-107~A-118)". FR-016 비고에 "T40: 화면은 아이콘 버튼 + 창, 원본 첨부 항상 포함(A-118)". FR-012 비고에 "T40: SNS 모양(A-111)" | T38·T40 |
| `docs/product/functional-spec.md` | 화면 공통 절(사이드바·사용 방법·오류 배너·완료 화면), 노트 열람(내보내기·의견), 버튼 이름이 바뀐 화면 | 각 T |
| `docs/design/architecture.md` | 프론트 모듈 표에 `features/feedback`·`sidebar`·`coach` | T39·T41·T42 |
| `docs/design/home-launcher-spec.md` | 타일·팝오버의 모양(그림자 → 선), 팝오버 확대 전환 | T38·T40 |
| `docs/design/t34-workspace-tabs-spec.md` | 선택 탭 표시(눌림 → 아래 막대), 칸 안의 사이드바 띠 | T38·T41 |
| `docs/plans/implementation-plan.md` | 각 T의 체크·작업 기록(시험 건수) | 각 T |
| `CLAUDE.md` | 첫 단락 현재 단계 | 각 T |
| `CHANGELOG.md` | 날짜 항목 | 각 T |
| 이 문서 13장 | 구현 편차 | 각 T |

## 11. 결정 필요

**없음.** 책임자 결정 12개(A-107~A-118)로 범위가 정해졌고, 나머지는 2.2의 설계 제안이다. 설계 제안 가운데 책임자의 뜻과 다를 수 있어 **구현 전에 한 번 보여 주면 좋은 것**만 적는다(답이 없어도 제안대로 진행한다).

| 제안 | 다르게 정하면 바뀌는 곳 |
|---|---|
| 완료 화면은 세 곳(보고서 제출·검토 승인·반려)만. 실험 제출에는 없다 | `ExperimentDetailPage.doSubmit`에 `celebrate` 한 줄 |
| 로그인·암호 재설정 화면에는 사이드바·사용 방법이 없다("모든 화면"의 예외) | `App`에서 두 화면도 `PageShell`로 감싼다 |
| 아이콘은 기존 선 아이콘 그대로(색 한 가지) | `icons.tsx` 전체를 다시 그리는 별도 작업 |
| 내보내기 창에 제목 글자가 없다(체크박스 하나뿐, 이름은 낭독기용 `aria-label`) | 창 본문 위에 제목 한 줄 |

## 12. D-43~D-47 요약

10.1 (나)의 다섯 행이 결정 기록에 옮길 문장이다. 책임자가 정한 것은 A-107~A-118의 문장뿐이고 D-43~D-47은 이 제안의 해석이다.

## 13. 구현 편차

(구현 중 이 명세와 달라진 점을 날짜와 함께 적는다.)

| 날짜 | 작업 | 영역 | 편차 |
|---|---|---|---|
| 2026-11-17 | T38 | 대비 | 코드 계산(`tokens.test.ts`)이 3.2 표 값과 같다(보조 글자 6.80, 포인트 6.32, 위험 6.65, 글자 / 선·면 12.42, 입력 테두리 ≥ 3). 값 편차 없음 |
| 2026-11-17 | T38 | 표시 주석 | AT-149가 "T37 표 칸 색 블록"을 가르도록 `styles.css`에 `/* T37-COLORS:BEGIN */`·`/* T37-COLORS:END */` 주석을 더했다. 그 안의 hex·`border-width`는 그대로 |
| 2026-11-17 | T38 | `Hint` | 설명 상자는 늘 DOM에 두고 `hidden`만 바꾼다(닫혀 있어도 `aria-describedby`로 읽힘). 위치는 `computePosition`(`fixed`, `offset(6)`·`flip`·`shift(8)`)을 열릴 때 한 번 계산. 375px에서 화면 안임을 AT-153이 확인, **320px은 따로 확인하지 않았다**. 마우스가 나가면 포커스가 남아 있어도 닫힌다(포커스를 다시 받으면 열림) |
| 2026-11-17 | T38 | 버튼 배치 | 보고서 편집(`NoteCard`)은 명세대로 주요 `제출`이 `.actions`의 직계 자식이다. 실험 화면은 `Hint`와 함께 쓰려고 주요 `제출`이 `.group` 안에 있다(`.page-head .actions .primary`). 실험의 `이전 실험에서 불러오기`는 버튼이 아니라 입력칸(콤보박스)이라 보조 `.group`에 넣었고, 화면 머리로 올라가며 이 입력칸이 제목 입력칸보다 앞(DOM 순서)이 되었다 |
| 2026-11-17 | T38 | `LockedCard` | 제출·반려·확정 카드는 머리줄을 바꾸지 않고 `다시 작성`·`정정 시작`에 `primary`만 붙였다(원래 동작이 하나뿐이라 묶음이 필요 없다) |
| 2026-11-17 | T38 | 휴대폰 보호 규칙 | `nowrap` 버튼 줄이 320px에서 열을 밀어 `reflow.spec.ts`(`#/permissions`)가 깨졌다. 권한 화면의 저장·재설정 링크 발급·비활성화 줄을 `.actions`로 바꾸고(위험 `비활성화` 분리, `저장` 맨 오른쪽), 같은 종류의 재발을 막으려고 `.page > * { min-width: 0 }` 한 줄을 더했다. 아직 `.actions`로 바꾸지 않은 `display: flex; gap: 8` 줄은 이 규칙 때문에 넘치는 대신 버튼 글자가 줄임표로 잘릴 수 있다 |
| 2026-11-17 | T38 | `rg` 목록 | `rg "style=\{\{[^}]*gap: 8" src` 38곳(입력칸이 섞인 줄 대부분). **바꾼 곳**: `NoteHistoryPage`(복사 묶음·후속 기록 줄), `NoteCard`(머리줄), `ExperimentDetailPage`(머리), `ReviewInbox`, `PermissionsPage`(저장·재설정·비활성화). 나머지는 입력·라벨 줄이거나 버튼 한두 개라 그대로 둔다 → T39 이후 화면을 고칠 때 함께 정리. `rg "<small>"` 중 두 문장 이상이거나 한 줄을 넘는 안내 4곳(`ComparisonPage` 요약 설명, `FormulationTablePage` 끌어놓기 안내, `PermissionsPage` 역할 설명, `ProjectsPage` 인계 설명)과 `NoteHistoryPage` 2곳(링크 권한, 복제의 실험번호·가져올 항목)을 `Hint`로 옮겼다. 상태·건수 같은 짧은 `<small>`은 그대로 |
| 2026-11-17 | T38 | 인라인 색 | `var(--color-…, #…)` 같은 인라인 색을 `--c-*`로 바꿨다(`ComparisonPage`·`ExperimentCombobox`·`FormulationEntry`·`FormulationPicker`·`MaterialCombobox`·`charts.tsx`·`formulationDrag.ts`). 목록 상자(listbox) 테두리는 선·면색이 아니라 입력 테두리색. `HomePage`의 인라인 `borderRadius: 0`도 `main.tsx`와 함께 지웠다(명세는 `main.tsx`만 적음). `features/clipboard/copy.ts`의 캔버스 색(`#ffffff`·`#191f28`)은 복사하는 이미지의 색이라 화면 토큰이 아니어서 그대로 둔다(AT-149는 `.tsx`만 검사) |
| 2026-11-17 | T38 | e2e 갱신 | 이름이 바뀐 버튼 때문에 고친 e2e는 4개(`note-copy`·`experiment-page`·`experiment-results`·`formulation-drop`). 명세가 적은 `autosave`·`report-page`는 정규식·`제출` 이름이 그대로 맞아 바꾸지 않았다 |
| 2026-11-17 | T38 | 시험 격리 | 새 `flat-design.spec.ts`가 노트 열람용 제출 노트를 만들려고 `e2e-member`를 Approver로 올렸다가, 같은 DB를 쓰는 뒤 시험(`formulation-page`)이 깨졌다. 제출 직후 Author로 되돌린다 |
| 2026-11-17 | T38 | 시험 범위 | AT-150의 `.dialog`는 보고서 제출 창 하나로 확인(`dialog.modal`은 T40에서 생김). Chromium 밖과 320px `Hint`는 시험하지 않았다 |
| 2026-11-17 | T38 | 검토 반영 | `Hint`: 버튼+설명을 한 덮개(`hint-wrap`)로 묶어 포인터가 설명 위로 옮겨 가도 열려 있고(틈 8px 보강), 열려 있는 동안 문서 Esc로 닫히며(WCAG 1.4.13), `autoUpdate`로 스크롤을 따라간다. 설명이 붙는 컨트롤(실험 `제출`, `서버 최신본 열기`, `새 실험으로 복제`, 링크 복사 2개, 가져올 항목, 비교 `요약 보기`)에 `aria-describedby`. 편집 모드 런처 타일은 `white-space: normal`, 목록 선택 버튼은 `.pick`, `검색` 복사 줄·첨부 줄은 `.actions`, 비활성 눌림 버튼은 포인트 테두리 유지. `--c-shade`는 T40 모달부터 쓰므로 DESIGN.md에 "아직 쓰는 화면 없음"으로 적었다. `FormulationTablePage`·`PermissionsPage`·`ProjectsPage`의 `Hint`는 특정 컨트롤이 없어 `aria-describedby`를 걸지 않았다 |
| 2026-11-17 | T39 | 파일 이름 | 완료 화면·배너를 그리는 컴포넌트 파일은 `Feedback.tsx`가 아니라 `FeedbackHost.tsx`다(내보내는 이름은 `Feedback`). Windows처럼 대소문자를 구별하지 않는 파일 시스템에서 `feedback.ts`와 `Feedback.tsx`가 같은 이름으로 충돌해(TS1149) 바꿨다 |
| 2026-11-17 | T39 | `feedback.ts` 인터페이스 | 명세의 네 함수에 `dismiss(kind)`·`getState`·`subscribe`(저장소 읽기·구독)를 더했다. `isFieldError`는 타입 서술(`e is ApiError`)이다. `unknown`을 받는 두 함수에 `oxlint-disable-next-line anti-slop/no-unknown-parameters`를 붙였다(catch 변수가 `unknown`이고 이 함수가 `instanceof`로 좁히는 경계) |
| 2026-11-17 | T39 | 입력 오류 문구 | 입력 오류 글은 모든 화면에서 `[message, ...fields 값]`으로 통일했다(옛 일부 화면은 fields만 보였다). 고친 `catch`는 `rg "instanceof ApiError"`가 찾은 화면의 입력·읽기·쓰기 실패 처리(`features` 아래 20여 개 파일, 공통 도우미 `errorText`·`errText`·`msgOf`·`message`는 `showError`로 바꿈). 그대로 둔 곳: 인증 화면(`LoginPage`·`ResetPasswordPage`·`session.ts`), `saveQueue`(자동저장 상태), 화면이 상태로 처리하는 404·409(`ExperimentDetailPage`의 missing·충돌, `ComparisonPage` 충돌·삭제됨, `ExcerptDialog` 충돌, `PermissionsPage` epoch 충돌), `ReportsPage`의 `create.done()` 분기. 그 화면의 충돌 안내(다시 불러오기 버튼이 붙은 인라인 글)는 4.2의 "409 → 배너"의 예외로 남겼다. `ReviewInbox`의 409만 `banner(문구)` |
| 2026-11-17 | T39 | 실패 뒤 입력 유지 | `NoteHistoryPage`의 의견(`run`)·`ProjectsPage`·`TemplatesPage`가 실패해도 입력칸을 지우던 것을(`.then(() => setText(""))`) 성공했을 때만 지우도록 `run`이 성공 여부를 돌려주게 했다. AT-155의 "입력값 유지"를 위해 필요했다 |
| 2026-11-17 | T39 | 로딩 버튼 범위 | `LoadingButton`으로 바꾼 것: `NoteCard`(저장·제출·폐기 확인·다시 작성·정정 시작)·`SubmitDialog`·`ReviewInbox`(승인·반려)·의견(남기기·수정 저장)·실험(제출·폐기·불러오기·삭제·만들기)·보고서 목록·템플릿·측정 항목·배합표·불러오기·추출·발췌 창·권한·운영 백업·비교 저장·로그인·재설정. **바꾸지 않은 것**: `ExportPanel`(T40이 다시 쓴다), `LauncherEditor`의 `완료`(`ref`로 포커스를 줘야 해 `LoadingButton`이 ref를 전달하지 않는다), `ProjectsPage`의 `프로젝트 생성`(양식 제출 단추, 요청 중 상태 없음), `NotificationSettings`의 `설정 저장`, `SearchPage`의 `검색`(읽기). `busy` 상태가 이미 있는 화면은 `busy` prop으로 넘겨 두 번 누르기를 막는 기존 동작을 그대로 쓴다 |
| 2026-11-17 | T39 | 완료 화면 | 늘 DOM에 두고 `hidden`만 바꾼다(`role="status"`가 비어 있다가 채워지는 것이 아니라 보였다 사라진다). 아무 곳 누름·아무 키는 캡처 단계에서 `stopPropagation`·`preventDefault`로 막아 아래 화면에 전달하지 않는다. 포커스를 옮기지도 가두지도 않는다 |
| 2026-11-17 | T39 | `새로고침` 확인 | `hasUnsavedInput()`은 열려 있던 탭 가운데 한 번이라도 보인 탭 전체의 `dirtyOf`·`inputSeen`을 읽는다(지금 탭만이 아니다). 화면이 `setDirty(false)`를 알렸으면 그 탭은 입력이 있어도 저장된 것으로 본다 |
| 2026-11-17 | T39 | 시험 범위 | AT-155~AT-157은 e2e 4개로 확인한다. AT-156의 `승인`·`반려` 단추 자체의 `aria-busy`와 내보내기 `저장`(T40)은 확인하지 않았고, 보고서 `제출`·의견 `남기기`만 검사한다. AT-157의 "실험 제출에는 완료 화면이 뜨지 않음"과 `mobile-review.spec.ts` 회귀(휴대폰 크기의 완료 화면)는 따로 시험을 만들지 않았다(전체 e2e 회귀에 포함). 320px에서 배너 줄바꿈은 확인하지 않았다 |
| 2026-11-17 | T39 | 스낵바 위치·기존 시험 | 스낵바 `<p role="status">`는 `Feedback`이 아니라 따로 내보낸 `Snackbar`이고 로그인한 뒤 화면(`Signed`)에만 둔다. `Feedback`(배너·완료 화면)은 명세대로 `App`에 한 번이다. 로그인·암호 재설정 화면에 늘 있는 `status`가 생기면 그 화면의 이름 없는 `getByRole("status")`(`login`·`password-reset`·`notifications` 시험)가 둘로 잡혀 깨지기 때문이다. 입력칸 옆 `alert`를 기대하던 시험 둘은 배너로 바꿨다(`assets` 허용되지 않는 파일 형식, `home-launcher` 네트워크 실패). 첫 전체 실행에서 `notifications.spec.ts`의 설정 저장 시험이 한 번 실패했으나(원인 확인 못 함) 수정 뒤 재실행에서 통과했다 |
| 2026-11-17 | T39 | 검토 반영 | `TemplatesPage`의 `VersionEditor.save()`가 `onSave`의 Promise를 기다리도록(async) 하고 타입을 `Promise<boolean>`으로 바꿔 `LoadingButton`이 바쁨 상태가 되게 했다(더블클릭 → 새 버전 둘 문제). `templates.spec.ts`가 더블클릭으로 POST 1번을 확인한다 |
| 2026-11-17 | T39 | 검토 반영 | `LauncherEditor`의 포커스 복귀를 `error`가 아니라 실패 횟수(`failures`)에 걸어 배너로 가는 실패에도 `완료`로 돌아오게 했고 `완료`에 `aria-busy`를 달았다. `home-launcher.spec.ts` 네트워크 실패 경로가 포커스를 확인한다 |
| 2026-11-17 | T39 | 검토 반영 | `ReportsPage`는 목록을 못 읽었으면(`failed`) "보고서가 없습니다"를 보이지 않는다. `ProjectsPage`·`ReviewInbox.open`·`NoteHistoryPage`(내부 조회·개정본 버튼)의 처리 안 된 실패를 `showError`로 보낸다 |
| 2026-11-17 | T39 | 검토 반영 | `TemplatesPage`·`ProjectsPage`의 `run`은 `fn()`이 성공하면 성공으로 치고, 목록 다시 읽기 실패는 따로 `showError`로 알린다(입력을 남겨 새 키로 또 보내는 중복 방지). `ProjectsPage`의 프로젝트 생성·폴더 추가와 `NotificationSettings` 설정 저장을 `LoadingButton`으로 바꿨다(A-116) |
| 2026-11-17 | T39 | 검토 반영 | 완료 화면 글은 늘 있는 `sr-only` `<p role="status">`가 읽고 덮개 자체는 `aria-hidden`이다. 그래서 로그인 화면에는 `role="status"`가 둘이 되어 `login`·`password-reset` e2e의 `getByRole("status")`를 글로 좁혔다. 로그아웃 때 오류 배너를 닫는다(`main.tsx`). 바쁜 버튼 회전 표시를 12px로 줄여 첫 글자를 가리지 않게 했다 |
| 2026-11-17 | T39 | 알려진 한계 | 오류 분류가 `TypeError`면 모두 "서버에 연결하지 못했습니다."로 보인다(네트워크 실패가 아닌 코드 버그의 `TypeError`도 같은 문구). 지금은 그대로 두고 출시 전 재검토한다 |
| 2026-11-17 | T40 | 의견 입력칸 | `CommentThread`에 `userName`(= `me.display_name`)을 받아 입력칸 옆 "내 아바타"를 그린다(`NoteHistoryPage`·`main.tsx`가 한 줄씩 늘었다). 의견 목록의 `수정`·`철회` 확인은 기존 규칙 그대로(내 의견이고 철회 전). 수정 입력은 `<input>`이 아니라 `<textarea aria-label="의견 수정">`, 수정 상태에서 `취소`(글자 버튼)를 더했다 |
| 2026-11-17 | T40 | 내보내기 위치 | `NoteHistoryPage`의 머리(`.page-head`)에 `<h1>` 옆 `.actions > .group`으로 둔다(머리가 `<h1>` 하나뿐이어서 보조 묶음을 새로 만들었다). `IconButton`에 `popup?: "dialog"` 속성을 더해 `aria-haspopup`을 건다 |
| 2026-11-17 | T40 | 내보내기 동작 | 창을 열 때마다 `모든 개정본을 함께`를 꺼짐으로 되돌린다. 취소는 닫힘 이벤트마다 올라가는 실행 번호로 구현한다(`close` → 묵은 확인 반복이 다음 한 번 뒤 멈춘다 — 이미 보낸 요청은 끝까지 간다). 패키지 지문·`label` 표시를 없애며 `ExportJob` 타입에서 뺐다. 자동 내려받기는 `<a download>`를 만들어 `click()`한다 |
| 2026-11-17 | T40 | 상대 시각 | `relativeTime(iso, now: Date)`의 7일 이후 날짜는 `sv-SE` 형식(`YYYY-MM-DD`)과 `Asia/Seoul`로 만든다. `<time title>`은 `YYYY-MM-DD HH:mm:ss (KST)`. 시험을 먼저 쓰지 않고 함수와 함께 썼다(순수 함수라 처음부터 통과) |
| 2026-11-17 | T40 | 시험 범위 | AT-158의 "키보드(Enter·Esc·Tab)·흐린 타일 안내는 그대로"는 기존 `home-launcher.spec.ts` 통과로 갈음한다. AT-161의 "검토 전용 세션에서도 의견 남기기"는 기존 `mobile-review.spec.ts` 회귀로 확인한다(새 시험 없음). 아바타 글자는 `시험`(두 사용자 모두 같은 앞 두 글자)으로만 확인했고 `<time>`의 상대 값은 `방금`만 확인했다. 휴대폰 폭의 모달·스레드는 따로 확인하지 않았다 |
| 2026-11-17 | T40 | 검토 반영 | `ExportPanel`은 화면을 떠날 때(언마운트)도 실행 번호를 올려 창이 열린 채 뒤로 가기를 해도 확인이 멈추고, 만들기 요청이 끝난 뒤 취소됐으면 첫 상태 요청을 보내지 않는다(AT-160 e2e가 만들기 중 취소를 확인). 바깥(backdrop) 눌러 닫기는 누름과 뗌이 모두 창 바깥일 때만 닫는다 |
| 2026-11-17 | T40 | 알려진 한계 | 자동 내려받기(`<a download>`)는 내려받기 주소의 403·404를 화면에서 볼 수 없어 그 경우에도 스낵바는 `저장되었습니다`로 뜬다(소유자 결정: 문구 유지, A-118). 직전에 작업이 `SUCCEEDED`로 확인됐으므로 틈은 권한 회수·만료 경쟁뿐이고 실패는 브라우저 내려받기 표시줄에 보인다. `fetch`+blob은 원본 첨부가 항상 포함돼 패키지가 클 수 있어 쓰지 않았다 |
| 2026-11-17 | T40 | 검토 반영 | `CommentThread`: 의견을 남긴 뒤 맨 끝으로 스크롤은 목록이 갱신된 다음(effect)에 새 마지막 항목으로 한다. `이력` 단추 실패는 `showError`로 알리고, 목록을 처음 읽는 동안·읽기 실패 때는 `아직 의견이 없습니다.`를 보이지 않으며 실패는 `showError`로 알린다 |
| 2026-11-17 | 알림 | 기존 버그 | 알림이 0건인 사용자가 `시간순`을 고르면 빈 묶음의 `head`가 undefined라 화면 전체가 사라졌다(설정이 서버에 남아 되풀이, `notifications.spec.ts` 간헐 실패의 원인). 빈 목록은 묶음을 만들지 않게 고쳤고 e2e가 0건·시간순을 확인한다 |
| 2026-11-17 | T41 | 칸 배율과 컨테이너 쿼리 | 명세대로 컨테이너 쿼리(`.shell { container-type: inline-size }`, 767px)를 쓴다. 칸 배율을 줄이면 칸 안쪽 폭이 늘어(배율 60%의 50% 칸 ≈ 1060px) 띠 대신 왼쪽 사이드바가 되고 100%로 되돌리면 다시 띠다(AT-165가 확인). `position: fixed` 자식(`Hint` 툴팁)은 AT-153이 그대로 통과 |
| 2026-11-17 | T41 | `제출` 단계 | 6.5의 보고서 편집·실험 `제출` 단계는 달지 않았다. 제출 버튼은 머리의 `.actions`라 DOM 순서로는 첫 단계가 되어 목록이 `제출 → 제목 → …`로 읽힌다(머리 버튼은 늘 보이므로 단계로 따로 알릴 필요도 작다). 보고서: 제목 → 결과 상태 → 포함한 실험 → 결과 요약 → 본문 → (첨부), 실험: 제목 → 목적 → 방법 및 조건 → 고찰 및 결론 → 배합 → 결과 데이터 → 첨부 |
| 2026-11-17 | T41 | 홈 | `PageShell`은 `main.tsx`가 아니라 `HomePage`가 `<main>`만 감싼다(머리줄이 사이드바 위로 전체 폭을 쓰도록 다른 화면과 같은 모양). 사이드바가 220px을 쓰므로 태블릿 폭(1023px 이하) 홈은 알림 패널이 격자 오른쪽이 아니라 **아래**로 간다(옛 3열 + 280px 패널은 라벨이 낱말 중간에서 꺾였다, `home-launcher.spec.ts`). 데스크톱 4열·휴대폰 2열은 그대로 |
| 2026-11-17 | T41 | 6.5 화면별 목록(DOM이 이긴 곳) | 보고서 편집 `제출`(위) 외: **알림** 알림 설정 → 알림 목록(설정이 DOM에서 앞이고, 목록은 묶음이 여럿이라 `<div data-section style="display:grid">` 하나로 감쌌다). **실험·원료** 실험 찾기 → 새 실험(★ 프로젝트) → 원본 파일 → 원료 → 로트 → 옛 자료실 배합. **배합표** 프로젝트·배합표 고르기 → (새 배합표 ★ 이름 ★ 표 약어, 입력 셋을 `<div data-step>`로 감쌌다) → 배합 구성 → 기존 시트 붙여넣기. **템플릿** 템플릿 목록 → (새 버전 편집, 목록 안에 중첩) → 새 템플릿 → 측정 항목 → 측정 템플릿. **프로젝트** 프로젝트 목록 → 새 프로젝트 → 프로젝트 없는 보고서 담당 인계 → (프로젝트 상세 → 담당 인계). **사용자·권한** 계정 추가 → 사용자마다 `{이름} 역할`(★ 변경 사유) — `사용자 목록` 단계는 없다. **측정 결과 비교** 저장한 표 → 배합 → 항목 → 비교 표 → 뺀 행. **검색**은 입력이 있어도 6.5대로 구역(`검색 조건`·`검색 결과`). 속성만 달기로 한 규칙을 어긴 곳은 위 두 곳의 감싸는 `<div>`뿐이다 |
| 2026-11-17 | T41 | 스크롤 추적 | 관찰자가 알려 주는 "보이는 항목 집합" 대신, 관찰자(`rootMargin: 0 0 -60% 0`)를 선이 넘나드는 신호로만 쓰고 보이는 영역 위 40% 선을 **지난 마지막 항목**(없으면 첫 항목)을 현재로 잡는다(짧은 화면에서 아무것도 선에 안 닿아도 첫 항목이 서도록). 화면 끝이라 선에 못 닿는 구역을 누르면 그 구역을 누름 고정해 두고, 그 구역이 4px 넘게 움직이면(스크롤) 푼다. 구역 목차에서는 포커스를 현재 판정에 쓰지 않는다(누른 구역에 포커스를 주므로). 값·DOM 변화는 다음 프레임에 한 번 읽는다 |
| 2026-11-17 | T41 | 띠 스크롤 | 처음에는 `scrollIntoView({ inline: "nearest" })`로 현재 항목을 띠 안에 보이게 했으나 `block`도 함께 움직여 내려 둔 화면(분할 칸 포함)을 맨 위로 끌어올렸다(`formulation-drop.spec.ts`가 잡았다). 지금은 띠의 `scrollLeft`만 직접 민다(칸 배율을 나눠 보정). 회귀 시험을 더했다 |
| 2026-11-17 | T41 | 시험 시간 | `report-page.spec.ts`의 보고서 제출·승인·정정 시험은 T41 이전에도 27.6초(기본 30초 제한)가 걸렸고 전체 실행에서 `미저장 변경 있음` 대기·`새 보고서` 누르기(완료 화면 3초가 가림)로 두 번 시간 초과했다. 원인은 시간 예산이라 `test.setTimeout(60_000)`을 달았다(T39 이후 간헐 실패의 원인으로 보인다) |
| 2026-11-17 | T41 | e2e 갱신 | 사이드바 항목이 같은 이름의 버튼·글에 겹쳐 엄격 일치에서 깨진 곳을 고쳤다: `검색`(`flat-design`·`note-clipboard`·`search`)·`비교`(`history`)는 `exact: true`, `알림 설정`(`notifications`·`home-launcher`)은 `summary` 위치로. 앞으로 단계 이름(`제목`·`검색 조건`·`본문` 등)과 겹치는 이름을 찾는 시험은 `exact`·범위가 필요하다 |
| 2026-11-17 | T41 | 접근성·표시 | 접힘은 `localStorage` `eln:sidebar-collapsed`를 모듈 저장소로 읽어 열려 있는 모든 칸·숨은 탭이 같이 따라간다. 접힌 항목의 글자는 `sr-only`처럼 줄여 낭독기에 이름이 남는다. 구역 목차의 현재 항목은 `aria-current="true"`, 단계는 `"step"`, 완료 항목에는 숨긴 글 `완료`. 분할의 두 칸이 같은 이름의 `nav`를 하나씩 가진다. T42의 `사용 방법` 버튼 자리는 `StepSidebar` 맨 아래 주석으로만 남겼다 |
| 2026-11-17 | T41 | 검토 반영 | ① 접어 둔 채 좁은 칸이 되면 띠가 48px로 줄고 접기 버튼도 숨어 펼 수 없던 것을 고쳤다(`@container` 안에서 접힘 폭·항목 여백을 되돌림). 띠는 `min-height: 44px`(항목 44px + 아래 선 1px = 45px). ② 칸 배율(`zoom`)이 100%가 아니면 붙박이 `top`·`max-height`·`scroll-margin-top`이 배율만큼 곱해져 머리줄과 어긋났다 — `Workspace`가 `--pane-zoom`을 달고 CSS가 `--header-h`를 그 값으로 나눈다(분할 칸은 `top: 0`, `scroll-margin-top`은 16px). ③ 홈 머리줄도 `useHeaderHeight`(TopBar에서 떼어 낸 훅)로 `--header-h`를 알려 사이드바 접기 버튼을 가리지 않는다. ④ 누르면 구역 목차는 구역 요소 자체에, 단계는 첫 입력(닫힌 `<details>`는 `summary`, 포커스가 안 받아지면 단계 요소)에 포커스한다. ⑤ `value` 속성 변경·`reset`도 완료 판정에 반영하고 입력이 아닌 `[data-required]`는 `textContent`로 읽는다. ⑥ 띠 스크롤은 현재 항목·접힘·띠 크기가 바뀔 때 맞추고, 숨은 탭(`isConnected` 아님)에서는 누름 고정 해제를 건너뛴다. ⑦ 구역·단계의 키보드 포커스(`:focus-visible`)에는 1px 포인트 외곽선을 보인다. ⑧ 보고서 제출 시험은 완료 화면을 아무 키로 닫아 22초로 줄였으나 기본 30초는 빠듯해 45초 제한을 둔다 |
| 2026-11-18 | T41·T42 후속(A-119) | 동작 변경 | 사이드바는 늘 접힌 채 시작하고 `localStorage` 키를 쓰지 않는다(새로 고치면 다시 접힘). `Workspace`가 분할이 될 때 `foldSidebar()`로 접는다. 홈은 `PageShell`을 쓰지 않고 머리줄 `사용 방법` 아이콘이 홈 `<main>` 범위로 코치마크를 연다. 사이드바는 `max-height` 대신 `height`로 머리줄 아래를 채워 `사용 방법`이 왼쪽 맨 아래로 가고 본문 왼쪽 선이 짧은 화면에서도 끝까지 간다(분할 칸은 칸 위 2px 선만큼 뺀다). 탭 줄: `좌우 분할`은 `IconButton`(`aria-pressed`), 배율은 1px `control` 테두리 상자 하나 안의 `−`·`100%`·`+`(이름은 `축소`·`확대` 그대로) |
| 2026-11-18 | T43(A-120~A-122) | 동작·문구 변경 | 화면 문구의 ‘노트’를 ‘보고서’로(런처 `내 보고서`·`보고서 찾기`, 머리줄 `보고서 열람`, 서버 오류 문구 포함; 앱 이름·코드·주소는 그대로). 내 보고서의 `새 보고서`는 오른쪽 아래 FAB — `.shell`의 `container-type`이 `position: fixed`의 기준을 칸으로 바꾸므로 `.page.reports`를 칸 높이만큼 늘리고 끝의 `.fab-dock`을 `position: sticky; bottom: 24px`로 둔다(분할이면 그 칸 안, 그림자 없음). 코치마크는 `radial-gradient` 원 대신 창 안 SVG 마스크의 `.coach-hole`(대상 + 사방 8px, 모서리 = 대상 반지름 + 8px, 화면 밖은 잘라 냄) |
| 2026-11-17 | T41 | 확인하지 못한 것 | ① 스크롤바를 끌어 내려가는 경우의 누름 고정 해제는 시험하지 않았다(스크롤 이벤트로 해제) ② 낭독기·Chromium 밖 ③ 320px에서 사이드바 띠와 `reflow.spec.ts`는 통과했으나 눈으로 보지는 않았다 ④ `value` 속성 변경·`reset`·입력 아닌 `data-required` 처리는 단위·e2e로 확인하지 못했다 ⑤ T42의 `사용 방법` 버튼 자리는 `StepSidebar` 맨 아래 주석으로만 남겼다 |
| 2026-11-17 | T42 | 구조 | 명세대로 `<dialog class="coach">` + 배경 radial-gradient. 한 가지 더한 점: `CoachMarks`는 `StepSidebar`가 `document.body` **포털**로 그린다. 칸 배율(`zoom`)이 걸린 칸 안에서 그리면 창이 배율의 영향을 받아 원 좌표가 어긋나므로 칸 밖으로 뺐다. `getBoundingClientRect`는 이미 화면 px이라 보정 없이 쓰며, 배율 60% 칸에서도 원이 대상과 맞는다(AT-167이 확인) |
| 2026-11-17 | T42 | 숨은 탭·분할 | 시작은 누른 칸의 `.shell`(`nav.closest`)만 범위로 하고, 진행 중 그 칸이 문서에서 떨어지면(`root.isConnected` 거짓) 코치마크를 닫는다. 숨은 탭의 포털은 버튼을 누를 수 없어 따로 막을 것이 없다 |
| 2026-11-17 | T42 | 버튼 | 항목 이름 `.step-name`과 섞이지 않게 글자는 `.coach-label`이다. 펼친 사이드바는 글자+아이콘, 접힌 띠(48px)와 가로 띠(≤767px)는 아이콘만(이름은 `sr-only`). 가로 띠에서는 `position: sticky; right: 0`으로 단계 목록이 길어도 늘 오른쪽 끝에 보인다. 아이콘 `help`(물음표)를 `icons.tsx`에 더했다 |
| 2026-11-17 | T42 | 원 크기 | 명세대로 반지름 = 대각선 절반 + 8px, 최대 40vmin. 높이가 낮은 창(420px)에서는 큰 대상(사이드바)이 40vmin에서 잘려 대상 전체를 감싸지 못한다 — AT-166은 이 경우 `min(대각선/2, 40vmin)`로 확인한다. `h1[data-coach]`는 `width: fit-content`로 두어 줄 전체 폭이 원을 키우지 않게 했다 |
| 2026-11-17 | T42 | 사이드바의 `data-coach` | 단계 화면은 "이 화면의 진행 순서입니다…", 구역 화면은 "이 화면의 구역 목차입니다…"로 나눠 달았다(명세는 앞의 글 하나) |
| 2026-11-17 | T42 | 단계 수 | 건너뛰기: 진행 중 사라진 대상은 `이전`·`다음`·방향키가 넘어가고, 앞으로 갈 대상이 없으면 닫는다. `n`(전체 수)은 시작 때 고정이라 건너뛰면 `3 / 5` 다음이 `5 / 5`가 될 수 있다. 시작 때 보이지 않는 대상은 처음부터 뺀다 |
| 2026-11-17 | T42 | 시험 | e2e 2개(`coach-marks.spec.ts`)와 vitest 4개(`coach.test.ts`: 원 좌표·반지름 한도·배경 문자열·`n / m`). e2e를 구현보다 먼저 썼으나 첫 실행이 구현 입력과 겹쳐 "처음부터 빨강"은 vitest(모듈 없음)로만 확인했다. 첫 e2e는 `사용 방법` 버튼이 없어 실패했다 |
| 2026-11-17 | T42 | `data-coach` 글 | 화면별 글(40자 이내): 홈 "화면 이름을 누르면 그 화면으로 갑니다."·"안 읽은 알림이 여기에 모입니다."; 노트 찾기 "노트를 찾는 화면입니다."·"찾을 말을 쓰고 Enter를 누르세요."; 검토하기 "검토를 요청받은 보고서입니다."·"이 개정본을 승인합니다."; 알림 "받은 알림을 모아 봅니다."·"안 읽은 알림을 한 번에 읽음으로 바꿉니다."; 프로젝트 "프로젝트와 담당자를 관리합니다."; 배합표 "프로젝트별 배합표를 정리합니다."; 비교 "배합별 측정 결과를 나란히 비교합니다."; 실험·원료 "실험과 원료·로트를 등록합니다."; 템플릿 "보고서 틀을 만들고 고칩니다."; 권한 "계정과 역할을 설정합니다."; 변경 이력 "누가 무엇을 바꿨는지 봅니다."·"볼 범위를 고릅니다."; 서버·백업 "서버 상태와 백업을 관리합니다."; 보고서 목록 "보고서 목록입니다."·"새 보고서를 시작합니다."·"제목·번호·본문으로 찾습니다."; 보고서 편집 "보고서 제목을 씁니다."·"결과를 한두 줄로 요약합니다."·"지금까지 쓴 내용을 저장합니다."·"다 썼으면 검토자에게 제출합니다."; 실험 "이 실험의 번호입니다."·"실험 제목을 씁니다."·"다 썼으면 제출합니다."; 노트 기록 "이 노트의 개정본 기록입니다."·"개정본을 누르면 그 내용을 봅니다.". 화면마다 2~4개이며 명세의 3~6개보다 적다(작은 요소만 골랐다) |
| 2026-11-17 | T42 | 확인하지 못한 것 | ① 화면을 눈으로 보지 않았다(원·설명 글 겹침·조작 상자와 설명 글이 겹치는 경우, 어두운 정도) ② 낭독기·Chromium 밖 ③ `reducedMotion: reduce`는 같은 시험을 한 번 더 돌렸을 뿐 전환이 없는 구조라 차이를 따로 검증하지 않았다 ④ 설명 글이 조작 상자와 겹치는지 ⑤ 320px ⑥ 숨은 탭에서 도중에 화면이 바뀌어 닫히는 경로 |
| 2026-11-17 | T42 | 검토 반영 | ① 방향키는 창이 아니라 `document` `keydown`에서 받는다(비활성이 된 `이전`에서 포커스가 빠져 body에 있어도 동작). 단계가 바뀔 때 포커스가 창 밖이거나 비활성 단추면 `다음`으로 옮긴다. ② 설명 글 상자에 id를 주고 창에 `aria-describedby`를 달아 열릴 때 첫 설명이 읽힌다(`aria-live`만으로는 변화만 읽는다). ③ 화면이 바뀌는 `hashchange`는 닫지 않고 다시 확인한다(분할에서 칸을 누르면 주소가 바뀌어 곧바로 닫혔다): 사라진 대상은 건너뛰고 남은 게 없으면 닫는다. ④ 대상·칸의 크기가 스크롤·창 크기 없이 바뀌는 경우(`ResizeObserver`)에도 원을 다시 맞춘다. ⑤ 위치는 `useLayoutEffect`에서 잡고 자리를 잡기 전에는 설명 글을 숨겨(`visibility`) 첫 프레임에 (0,0)에 보이지 않는다. ⑥ 대상이 이미 다 보이면 스크롤하지 않는다. 시작하면 `html:has(dialog.coach[open]) [data-coach] { scroll-margin: 0 }`로 붙박이 머리줄 여백을 빼 대상이 정확히 가운데로 온다 ⑦ 닫을 때 시작 버튼이 문서에서 떨어져 있으면 보이는 칸의 `.coach-start`로 포커스한다 ⑧ 가로 띠의 현재 항목 맞춤(`fit`)은 오른쪽 끝 붙박이 `사용 방법` 버튼 폭만큼 안쪽을 기준으로 해 현재 단계가 버튼 밑에 가려지지 않는다 |
| 2026-11-17 | T42 | 검토 반영 시험 | `coach-marks.spec.ts`에 ①`다음` → `이전` → `→` 키 ② 열릴 때 창의 접근 가능한 설명 ③ 시작 전 화면 밖이던 마지막 대상이 가운데(±6px)로 온다 ④ 도중에 숨긴 대상 건너뛰기와 주소 이동 시 닫힘·포커스 복귀 ⑤ 375px 띠에서 현재 단계가 `사용 방법` 버튼 왼쪽에 온전히 보임을 더했다(전에는 가운데 확인이 항상 참이었다) |
