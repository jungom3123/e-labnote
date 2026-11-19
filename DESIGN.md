---
name: Flat Five
description: 다섯 색(바탕·글자·선·면·포인트·위험)만 쓰는 플랫 디자인. 그림자와 돌출 면 없이 선·간격·버튼 위계로 구조를 만든다. 대비·경계·포커스·터치 영역은 WCAG AA 기준을 지킨다.
colors:
  bg: '#ffffff'
  text: '#1d2530'
  line: '#e3e7ea'
  point: '#1f5fb0'
  danger: '#a8322a'
  text-sub: 'color-mix(in srgb, text 75%, bg)'
  control: 'color-mix(in srgb, text 60%, bg)'
  point-tint: 'color-mix(in srgb, point 10%, bg)'
  danger-tint: 'color-mix(in srgb, danger 10%, bg)'
  point-press: 'color-mix(in srgb, point 85%, text)'
  shade: 'color-mix(in srgb, text 60%, transparent)'
typography:
  family: '"Pretendard Variable", "Noto Sans KR", "Noto Sans", "Malgun Gothic", system-ui, sans-serif'
  scale:
    title: { size: 24px, line-height: 36px, weight: 600 }
    section: { size: 20px, line-height: 29px, weight: 600 }
    body: { size: 16px, line-height: 24px, weight: 400 }
    body-strong: { size: 16px, line-height: 24px, weight: 600 }
    small: { size: 14px, line-height: 21px, weight: 400 }
spacing: { xs: 4px, sm: 6px, md: 8px, 12: 12px, lg: 16px, xl: 24px, xxl: 32px }
rounded: { default: 6px, circle: 50% }
shadows: none
---

# Flat Five 디자인 시스템

> 상태: 확정(케미존 ELN 적용, 다른 프로젝트 재사용용) · 갱신: 2026-11-19 · 관련 문서: [frontend/src/styles.css](frontend/src/styles.css), [T38~T42 명세](docs/design/t38-t42-flat-ux-spec.md), [CHANGELOG.md](CHANGELOG.md) · 이전 시스템(Porcelain Spot Plate)은 A-107로 폐기

## 개요

흰 바탕에 글자·선·포인트 한 가지·위험 한 가지만 쓰는 플랫 디자인이다. 그림자도, 돌출 면도, 오목한 입력칸도 없다. 구조는 세 가지로만 만든다.

- **선**: 구역은 위쪽 1px 선으로 나눈다. 상자로 감싸지 않는다.
- **간격**: 버튼 사이 12px, 묶음 사이 24px, 구역 사이 24px.
- **버튼 위계**: 주요(채움) / 보조(테두리) / 글자 / 위험. 지금 무엇을 눌러야 하는지가 한눈에 보인다.

이 문서는 업무용 화면(기록·검토·관리 도구)을 기준으로 썼다. 마케팅 랜딩처럼 시각적 연출이 중심인 화면에는 맞지 않는다.

## 원칙

1. **색은 이름 붙인 5색뿐.** 나머지는 5색을 섞어서(`color-mix`) 만든다. 새 색상(hue)을 만들지 않는다.
2. **그림자 없음.** 겹치는 면(창·팝오버)은 1px `control` 선으로 구분한다.
3. **둥글기는 6px 하나.** 원(아바타·상태 점·단계 아이콘)만 50%. 구역·카드에는 둥글기가 없다.
4. **강조는 포인트 하나.** 링크·주요 버튼·포커스 링·선택 상태·완료 표시는 `point`. 위험·오류·경고는 `danger`.
5. **상태는 글자나 모양으로도 말한다.** 색이 둘로 줄었으므로 성공과 정보, 경고와 오류가 같은 색일 수 있다. 배지·띠에는 늘 글자가 있고, 연결 신호의 주의는 빈 원(테두리만)으로 모양을 달리한다.
6. **움직임은 허용 목록만**(런처 팝오버 확대 150ms, 스낵바, 완료 화면, 로딩 회전). hover는 색만 바뀐다. `prefers-reduced-motion: reduce`에서는 모든 움직임을 끈다.

## 색

### 역할

| 이름 | CSS 변수 | 값 | 쓰는 곳 |
|---|---|---|---|
| 바탕색 | `--c-bg` | #ffffff | 페이지·머리줄·입력칸·창의 면 |
| 글자색 | `--c-text` | #1d2530 | 본문·제목, 툴팁·스낵바의 면 |
| 선·면색 | `--c-line` | #e3e7ea | 구분선, 표 행 선, 비활성 입력·`code`·막대 트랙의 면, 보조 버튼 hover |
| 포인트색 | `--c-point` | #1f5fb0 | 주요 버튼 채움, 링크, 포커스 링, 선택·현재 위치 |
| 위험색 | `--c-danger` | #a8322a | 위험 버튼, 오류 글자, 끊김 신호 |
| 보조 글자색 | `--c-text-sub` | 글자 75% + 바탕 | 라벨, 캡션, placeholder, 표 머리글, 비활성 글자 |
| 입력 테두리색 | `--c-control` | 글자 60% + 바탕 | 입력·선택·보조 버튼·창·팝오버의 1px 테두리 |
| 포인트 옅은 면 | `--c-point-tint` | 포인트 10% + 바탕 | 선택된 항목 면, 정보 띠·배지 |
| 위험 옅은 면 | `--c-danger-tint` | 위험 10% + 바탕 | 오류 배너·위험 띠·위험 배지·위험 버튼 hover |
| 포인트 누름색 | `--c-point-press` | 포인트 85% + 글자 | 주요 버튼 hover |
| 가림색 | `--c-shade` | 글자 60% + 투명 | 모달 `<dialog>`의 `::backdrop`(내보내기 창) |

선·면색은 **경계를 알려야 하는 곳**(입력칸·창·팝오버 테두리)에 쓰지 않는다. 거기는 `control`이다.

### 대비 (WCAG 2.x)

코드로 고정한다: [frontend/src/design/tokens.test.ts](frontend/src/design/tokens.test.ts).

| 글자 / 대상 | 바탕 #ffffff 위 | 선·면 #e3e7ea 위 | 기준 |
|---|---|---|---|
| 글자색 | 15.45:1 | 12.42:1 | 4.5:1 통과 |
| 보조 글자색 | 6.80:1 | 5.47:1 | 4.5:1 통과 |
| 포인트색 | 6.32:1 | 5.08:1 | 4.5:1 통과 |
| 위험색 | 6.65:1 | 5.35:1 | 4.5:1 통과 |
| 입력 테두리색(비텍스트) | 4.19:1 | 3.37:1 | 3:1 통과 |
| 선·면색(장식 선) | 1.24:1 | — | 장식이라 기준 없음 |

- 흰 글자: 포인트 위 6.32:1, 위험 위 6.65:1, 글자색(툴팁·스낵바) 위 15.45:1, 포인트 누름색 위는 6.32:1보다 높다.
- 옅은 면 위: 포인트 글자 / 포인트 옅은 면 5.46:1, 위험 글자 / 위험 옅은 면 5.69:1.
- 입력칸은 바탕색 위에만 둔다(4.19:1). 선·면색 위에서는 3.37:1로 여유가 작다.

### 5색 밖의 색

사용자가 고르는 콘텐츠의 색(보고서 본문 표의 칸 배경·테두리)은 5색에 넣지 않는다. 별도 표시 주석(`T37-COLORS`) 안에 두고 값을 바꾸지 않는다.

## 글자

- 서체는 Pretendard Variable(OFL-1.1) 하나다. 오프라인 환경에서도 같은 모양이 나오도록 앱이 직접 제공하는 것을 권장한다.
- 크기는 14·16·20·24px 네 단계만 쓰고, CSS에서는 숫자 대신 **토큰**으로 쓴다(A-124): `--font-display`/`--line-display`(24/36), `--font-title`/`--line-title`(20/29), `--font-body`/`--line-body`(16/24), `--font-label`/`--line-label`(14/21). 화면 코드에 `font-size: 15px` 같은 숫자를 새로 쓰지 않는다. 보고서 표 칸 서식(작게·크게·아주 크게 12/18/24, A-106)은 문서 내용이라 `--font-cell-s/l/xl`로 따로 둔다.

| 역할 | 크기/행간/굵기 | 예 |
|---|---|---|
| 화면 제목(h1) | 24/36/600 | 화면 이름, 큰 지표 숫자 |
| 구역 제목(h2) | 20/29/600 | 구역 제목 |
| 본문 굵게(h3·버튼) | 16/24/600 | 카드 제목, 버튼 글자 |
| 본문 | 16/24/400 | 입력값, 설명 |
| 작은 글자 | 14/21/400 | 라벨, 캡션, 표, 배지 |

- 라벨을 대문자로 쓰지 않는다. 제목 위에 작은 머리표(eyebrow)를 붙이지 않는다.
- 숫자 지표는 24px 굵게, 단위와 설명은 14px `text-sub`로 쓴다.

## 배치와 간격

- 간격은 4·6·8·12·16·24·32px 일곱 단계다. 버튼 사이 12px, 버튼 묶음 사이 24px, 구역 사이 24px, 페이지 바깥 여백 24px(640px 이하 16px).
- PC에서도 화면 너비 제한을 두지 않는다.
- 구역은 상자가 아니라 **위쪽 1px 선**(`line`)과 24px 위 여백이다. 목록 안에서 펼친 편집 폼은 왼쪽 2px 선 + 왼쪽 여백 16px. 카드 격자의 칸은 왼쪽 1px 선이다.

## 그림자와 둥글기

| 종류 | 값 |
|---|---|
| 그림자 | **없음**(`box-shadow` 금지) |
| 둥글기 | 6px 하나(버튼·입력·창·배지·툴팁·띠). 원은 50% |
| 높이 | 버튼·입력 40px, 작은 버튼 32px, 767px 이하 누르는 대상 44px |

## 컴포넌트

### 버튼 위계와 배치

| 위계 | 클래스 | 모양 | 쓰는 곳 |
|---|---|---|---|
| 주요 | `button.primary` | 포인트 채움 + 흰 글자, hover는 포인트 누름색 | 보이는 화면(또는 창)마다 하나: 제출·저장·만들기 |
| 보조 | `button`(기본) | 바탕색 면 + 1px `control` 테두리 + 글자색, hover 면은 `line` | 복사·비교·불러오기·취소 |
| 옅은 보조 | `button.tonal` | 포인트 옅은 면 + 포인트 글자, 테두리 없음, hover 글자는 포인트 누름색 | 보고서 편집의 `임시 저장`(A-123) |
| 링크 상자 | `a.button` | 면 없음 + 1px `control` 테두리 + 글자색, hover 면은 `line` | 버튼처럼 보이는 이동 링크: 보고서 편집의 `목록으로`(A-123) |
| 글자 | `button.text` | 테두리·면 없음 + 포인트 글자, hover 밑줄 | 목록 줄 안의 작은 동작, 닫기 |
| 위험 | `button.danger` | 바탕색 면 + 1px 위험 테두리 + 위험 글자, hover 면은 위험 옅은 면 | 폐기·철회·삭제·사용 중지·반려 |
| 위험 확인 | `button.danger.primary` | 위험 채움 + 흰 글자, hover는 불투명도 0.85 | 확인 단계의 마지막 파괴 버튼 하나 |
| 비활성 | `:disabled` | `line` 면 + `text-sub` 글자, 테두리 없음, `cursor: not-allowed` | |
| 켜짐 | `aria-pressed="true"` | 포인트 옅은 면 + 포인트 글자 + 1px 포인트 테두리 | 토글, 현재 화면·펼침 아이콘 버튼 |

- 모든 버튼은 `white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis`다. 좁으면 **버튼이 아니라 줄이 꺾인다**(휴대폰에서 한 글자씩 꺾이지 않게). 버튼 글자는 12자 이내로 쓰고, 넘치는 설명은 `Hint`로 옮긴다.
- 배치 클래스: `.actions`(묶음 사이 24px, 줄 꺾임)과 `.actions .group`(버튼 사이 12px).
- 화면 머리(`.page-head`)는 왼쪽 `<h1>`, 오른쪽 끝 `.actions`. 순서는 **위험 묶음 → 보조 묶음 → 주요 버튼(맨 오른쪽)**. 예외: 보고서 편집 머리는 `목록으로 → 폐기 → 임시 저장 → 제출`(A-123).
- 성격이 다른 버튼을 한 `.group`에 넣지 않는다. 화면 머리에 주요 버튼을 둔 화면은 본문 아래에 같은 버튼을 다시 두지 않는다.
- `⋯` 더보기 메뉴는 만들지 않는다. 한 묶음이 4개를 넘는 화면이 생기면 그때 만든다.

### 설명 툴팁(`Hint`)

긴 설명 글(한 문장을 넘는 안내)은 물음표 버튼 뒤로 옮긴다.

- hover·키보드 포커스·터치(누르면 포커스)에서 보이고, Esc로 닫힌다(포커스는 그대로). 포커스가 떠나면 닫힌다.
- 모양: 24px 선 아이콘 버튼(767px 이하 44px 누름 영역), 툴팁은 글자색 면 + 흰 글자 + 6px, 최대 너비 `min(280px, 80vw)`. 화면 가장자리에서는 위치를 옮긴다(`@floating-ui/dom`).
- 낭독기: 버튼 이름 "설명" + 설명 글(`aria-describedby`).

### 입력

- 바탕색 면, 1px `control` 테두리, 6px, 최소 높이 40px.
- 라벨은 입력칸 위에 14px `text-sub`로 쌓는다.
- 입력칸과 같은 줄에 버튼·다른 칸을 둘 때는 `.field-row`로 묶는다(A-125): flex·줄 꺾임, **아래쪽 선 정렬**(버튼이 입력칸 오른쪽 위 대각선에 뜨지 않게), 사이 8px, 안내 문단은 줄 전체.
- 비활성·읽기 전용은 `line` 면 + `text-sub` 글자.
- 잘못된 입력은 `aria-invalid="true"` → 위험색 테두리, 칸 아래 14px 위험색 안내(`.field-error`, `aria-describedby`로 연결). 색만으로 알리지 않는다(A-127).
- 체크박스는 브라우저 기본 모양에 `accent-color: point`만 준다.

### 구역·카드·창

- 구역(`.panel`)·노트 카드(`.note-card`): 위 1px `line` 선 + 위 여백 24px. 면·둥글기·그림자 없음. 보고서 카드는 머리줄 아래에도 1px `line` 선을 긋고 내용 구역 사이를 32px 띄운다(A-124).
- 창(`.dialog`)·팝오버: 바탕색 면, 1px `control` 테두리, 6px. 화면 안 인라인 창(`.dialog`)에는 가림이 없고, 모달 `<dialog>`의 뒤는 `shade`다.

- **모달 창**(`dialog.modal`, 네이티브 `<dialog>` + `showModal()`): 폭 `min(360px, 100vw - 32px)`, 바탕색 면, 1px `control` 테두리, 6px, 그림자 없음. 본문(`.modal-body`, 24px 여백)과 아래 줄(`.modal-foot`)을 **1px `line` 선**으로 나누고, 아래 줄은 오른쪽 정렬·12px 간격으로 보조 `취소`(창과 같은 바탕색)와 주요 `저장`을 둔다. 포커스 가두기·Esc·뒤 화면 비활성은 브라우저가 맡고, 닫히면 연 버튼으로 포커스가 돌아온다. 범용 Modal 컴포넌트는 만들지 않는다.
- **단계 마법사**(`Wizard`, `dialog.modal.wizard`, A-124): 고르는 것이 여러 단계인 불러오기(실험·배합표)는 모달 마법사로 한다. 폭 `min(640px, 100vw - 32px)`, 머리에 창 이름 + `n / N · 단계 이름`, 본문은 넘치면 스크롤, 아래 줄은 왼쪽 `취소`·오른쪽 `이전`(보조)·`다음`(주요, 마지막 단계에서는 끝내는 동작 이름). 단계의 조건을 채우기 전에는 `다음`이 비활성, 필요 없는 단계는 건너뛴다.

### 의견 스레드

- 한 항목은 32px 원 아바타(`line` 면 + 14/600 글자색 이니셜, `aria-hidden`)와 오른쪽 본문: 첫 줄 이름(600)·대상 버전·상대 시각(`<time>`, `title`에 절대 시각)·`수정됨`, 둘째 줄 글, 셋째 줄 작은 글자 버튼(`수정`·`이력`, 12px 띄우고 위험 글자 `철회`). 상자·선이 없고 항목 사이 16px, 오래된 것이 위, 입력칸이 맨 아래다. 글자 버튼의 위험 모양은 `button.text.danger`(위험 글자, 테두리·면 없음).

### 배지·알림 띠·오류

- 배지: 14/600, 6px. 정보·완료 = 포인트 옅은 면 + 포인트 글자, 위험 = 위험 옅은 면 + 위험 글자, 그 밖 = `line` 면 + 글자색. 늘 글자가 상태를 말한다.
- 알림 띠: 옅은 면 + 왼쪽 4px 경계, 글자는 항상 글자색. 정보 = 포인트, 경고·위험 = 위험.
- 오류 문구: `danger` 16/600. 무엇이 잘못됐는지 문구로 말한다.
- 연결 신호: 정상 = 포인트 채운 원, 주의 = 위험색 빈 원(테두리만), 끊김 = 위험색 채운 원 + 글자.
- 툴팁·스낵바: 글자색 면 + 흰 글자, 6px.

### 오류 배너·로딩 버튼·완료 화면·스낵바

- **오류 배너**(`.error-banner`): 화면 맨 위에 고정(머리줄 위, `z-index` 40). 위험 옅은 면 + 아래 1px 위험 선, 글자는 글자색 14/600, `role="alert"`. 보조 버튼 `새로고침`과 글자 버튼 `닫기`. 저절로 사라지지 않고 한 번에 하나다. 입력칸에 묶인 검증 오류(400·422 + 필드)는 배너가 아니라 입력칸 옆 오류 문구로 둔다.
- **로딩 버튼**: 누른 뒤 응답이 올 때까지 비활성 + `aria-busy="true"`, 왼쪽 여백에 16px 회전 표시(`currentColor`). 글자는 그대로라 너비가 변하지 않는다. 여백이 좁은 `small`·`text` 버튼은 글자를 가리고 가운데에 둔다. 동작 줄이기에서는 회전 없이 멈춘 표시만.
- **완료 화면**(`.celebrate`): 화면 전체, 바탕색 면, 가운데 96px 포인트 원 + 체크, 24/36/600 글. 3초 뒤 닫히고 아무 곳이나 누르거나 아무 키나 누르면 바로 닫힌다. 400ms 확대·체크 그리기는 동작 줄이기에서 없다. `role="status"`.
- **스낵바**(`.toast`): 화면 아래 가운데, 글자색 면 + 흰 글자, 4초. 늘 있는 `role="status"` 영역이다.

### 머리줄·메뉴·탭

- 머리줄은 바탕색 + 아래 1px `line` 선, 위에 고정한다. 아이콘 버튼의 현재 화면·펼침은 켜짐 모양이다.
- ‘모든 화면’ 팝오버: 트리거 아래 작은 면(폭 `min(100vw - 32px, 560px)`, 1px `control` 테두리, 아래 모서리 6px). 640px 이하에서는 전체 너비. 열 때 왼쪽 위 모서리에서 `scale(0.9)` → 1로 150ms 확대(`zoom-in`)하고, 닫힘은 전환 없이 바로 사라진다. 동작 줄이기에서는 전환이 없다.
- 런처 타일(홈·팝오버): 1px `line` 선, 6px, 최소 높이 112px(팝오버 88px), 선 아이콘(48px, 팝오버 24px, `stroke: currentColor` 1.75px, `fill: none`)과 20/600 라벨. 색을 채운 아이콘 타일·그라데이션은 쓰지 않는다. 쓸 수 없는 타일은 `text-sub` + 아이콘·라벨 75% 불투명도 + 오른쪽 위 자물쇠. 순서 편집 모드는 2px 점선 `control`, 집은 타일은 포인트 테두리 + 옅은 면, 끄는 타일은 2px 포인트 테두리.
- 탭 줄: 선택 탭은 아래 2px 포인트 막대 + 포인트 글자.
- 끌어다 놓기 강조: 놓을 자리에 2px 포인트 점선(색만이 아니라 선 모양으로 구분).

### 진행 순서 사이드바

- 모든 화면(로그인·암호 재설정·홈 제외)의 왼쪽 가장자리에 붙는다. 바탕색 면, 본문과의 사이에 1px `line` 선(떠 있는 카드가 아니다), 폭 220px, 머리줄 바로 아래에 붙박이(`position: sticky`)이고 남은 화면 높이를 다 채운다(짧은 화면에서도 선이 끝까지). 늘 48px 띠로 접힌 채 시작하고 오른쪽 위 아이콘 버튼(44px)으로 편다(`aria-expanded`, 모든 화면 공통, 저장하지 않음, 좌우 분할을 하면 다시 접힘).
- 항목은 44px 높이의 글자 버튼이고, 앞에 24px 원(보통 = 1px `control` 테두리 + 번호, 현재 = 포인트 채움 + 흰 번호, 완료 = 포인트 채움 + 체크). 현재 항목은 글자 600 + 왼쪽 2px 포인트 막대 + 포인트 옅은 면이라 색만으로 알리지 않는다. 구역 목차는 번호 대신 작은 점이다.
- 칸 폭 767px 이하(분할 칸·휴대폰)에서는 본문 위 높이 44px 가로 띠가 되고 가로로 스크롤한다. 접기 버튼은 없다.
- 띠 전환은 컨테이너 쿼리(`.shell`의 안쪽 폭)라 칸 배율이 100%가 아니어도 칸 안쪽 px로 판단한다(60%에서는 더 넓게 본다).

### 사용 방법(코치마크)

- 사이드바 왼쪽 맨 아래 보조 버튼 `사용 방법`(홈은 머리줄 물음표 아이콘)(접힌 띠·가로 띠에서는 물음표 아이콘만, 가로 띠에서는 오른쪽 끝에 붙박이). 누르면 화면 전체를 덮는 투명한 창이 열리고, 창 안의 전체 화면 SVG가 `shade`로 어둡게 하고 마스크로 대상 사각형을 사방 8px 키운 구멍(화면 밖은 잘라 냄), 모서리 반지름 = 대상 반지름 + 8px(짧은 변의 절반까지 — 둥근 대상은 원·알약)만 뚫는다(A-122). 대상 요소는 스타일을 바꾸지 않는다.
- 설명 글은 바탕색 면 + 1px `control` 테두리 + 6px 상자로 원 옆에, `닫기`(글자) · `n / m` · `이전`(보조) · `다음`(주요, 마지막은 `마침`)은 화면 오른쪽 아래(24px)에 둔다. 원이 옮겨 갈 때 전환은 없다.

### 표·지표

- 표 글자는 14/21, 행 구분은 `line`, 머리글은 `text-sub` 600. 넓은 표는 가로 스크롤한다.
- 진행 막대와 세로 막대 트랙은 `line` 면이고, 채움색은 정상 = 포인트, 경고·위험 = 위험색(옆에 숫자·글자).

## 상태

| 상태 | 표현 |
|---|---|
| 포커스 | 2px `point` 외곽선, 2px 띄움(본문 편집기는 1px) |
| hover | 색만 바뀐다(버튼 면, 메뉴 글자) |
| 눌림 | 별도 표현 없음(크기·그림자 변화 없음) |
| 비활성 | `line` 면 + `text-sub` 글자 |
| 잠김·읽기 전용 | `line` 면 또는 위 선만 있는 면 |

## 반응형·접근성

- 767px 이하에서는 누를 수 있는 모든 대상을 44px 이상으로 하고, 서로 8px 이상 띄운다. 체크박스는 라벨 전체(44px)를 누르는 영역으로 쓴다.
- 640px 이하에서는 페이지 여백을 16px로 줄이고, 입력칸은 줄 너비에 맞춰 줄어들게 한다(`width: 100%`, `min-width: 0`).
- 320px 폭과 200% 확대에서 가로로 넘치지 않아야 한다.

## 하지 말 것

- `box-shadow`를 쓰지 않는다. 겹침은 1px 선으로 보인다.
- 5색과 그 섞기 밖의 색을 만들지 않는다(사용자 콘텐츠 색 제외). 성공 초록·경고 주황을 따로 두지 않는다.
- 구역마다 상자(테두리+둥근 모서리+면)를 만들지 않는다. 위 선으로 나눈다.
- 한 화면에 주요 버튼을 둘 이상 두지 않는다.
- 색만으로 상태를 구분하지 않는다. 글자나 모양을 함께 쓴다.
- hover·누름에 크기·그림자 전환을 넣지 않는다.
- 어두운 바탕에 이 시스템을 그대로 뒤집어 쓰지 않는다. 어두운 모드는 따로 설계해야 한다(아직 정하지 않음).

## 다른 프로젝트에 옮기기

아래 `:root` 블록을 그대로 복사한 뒤, 위 컴포넌트 규칙을 각 프로젝트의 클래스에 맞춰 적용한다. 실제 전체 적용 예는 [frontend/src/styles.css](frontend/src/styles.css)에 있다.

```css
:root {
  --c-bg: #ffffff;
  --c-text: #1d2530;
  --c-line: #e3e7ea;
  --c-point: #1f5fb0;
  --c-danger: #a8322a;
  --c-text-sub: color-mix(in srgb, var(--c-text) 75%, var(--c-bg));
  --c-control: color-mix(in srgb, var(--c-text) 60%, var(--c-bg));
  --c-point-tint: color-mix(in srgb, var(--c-point) 10%, var(--c-bg));
  --c-danger-tint: color-mix(in srgb, var(--c-danger) 10%, var(--c-bg));
  --c-point-press: color-mix(in srgb, var(--c-point) 85%, var(--c-text));
  --c-shade: color-mix(in srgb, var(--c-text) 60%, transparent);

  --space-12: 12px;
  --radius: 6px;

  --font-sans: "Pretendard Variable", "Noto Sans KR", "Noto Sans", "Malgun Gothic", system-ui, sans-serif;
}

body { background: var(--c-bg); color: var(--c-text); font: 400 16px/24px var(--font-sans); }
input, select, textarea { background: var(--c-bg); border: 1px solid var(--c-control); border-radius: var(--radius); }
button { background: var(--c-bg); border: 1px solid var(--c-control); border-radius: var(--radius); white-space: nowrap; }
button.primary { background: var(--c-point); border-color: var(--c-point); color: var(--c-bg); }
button.danger { border-color: var(--c-danger); color: var(--c-danger); }
.panel { border-top: 1px solid var(--c-line); padding-top: 24px; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 24px; }
.actions .group { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
:focus-visible { outline: 2px solid var(--c-point); outline-offset: 2px; }
```

## 미해결

- 어두운 모드: 정하지 않았다.
- 화면으로 직접 확인한 환경은 Chromium(PC 1280px, 휴대폰 375px)뿐이다. `color-mix`는 현행 Chrome·Edge·Safari·Firefox에 있으나 Chromium 밖에서는 시험하지 않았다.
