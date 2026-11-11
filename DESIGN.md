---
name: Porcelain Spot Plate
description: 실험실 도자기 반응판(spot plate)에서 가져온 뉴모피즘(soft UI). 바탕 한 색 위에 돌출 면과 오목한 우물로 위계를 만들고, 강조색은 하나만 쓴다. 대비·경계·포커스·터치 영역은 WCAG AA 기준을 지킨다.
colors:
  porcelain: '#e3e7ea'
  porcelain-well: '#d8dde1'
  ink: '#1d2530'
  graphite: '#4a5560'
  reagent: '#1f5fb0'
  reagent-deep: '#1a5199'
  on-reagent: '#ffffff'
  iron-oxide: '#a8322a'
  green: '#1d6b45'
  control-border: '#6e7983'
  divider: '#c3cacf'
  shadow-dark: '#b6bec4'
  shadow-light: '#ffffff'
  info-surface: '#e8f0fa'
  danger-surface: '#f6e6e3'
  ok-surface: '#e4f1ea'
  warn-surface: '#f6ead3'
  warn-band: '#f6efd6'
  warn-mark: '#fe9800'
typography:
  family: '"Pretendard Variable", "Noto Sans KR", "Noto Sans", "Malgun Gothic", system-ui, sans-serif'
  scale:
    title: { size: 24px, line-height: 36px, weight: 600 }
    section: { size: 20px, line-height: 29px, weight: 600 }
    body: { size: 16px, line-height: 24px, weight: 400 }
    body-strong: { size: 16px, line-height: 24px, weight: 600 }
    small: { size: 14px, line-height: 21px, weight: 400 }
spacing: { xs: 4px, sm: 6px, md: 8px, lg: 16px, xl: 24px, xxl: 32px }
rounded: { badge: 6px, button-small: 10px, button: 12px, well: 12px, card: 14px, panel: 16px }
shadows:
  low: '3px 3px 6px #b6bec4, -3px -3px 6px #ffffff'
  mid: '6px 6px 12px #b6bec4, -6px -6px 12px #ffffff'
  high: '8px 8px 16px #b6bec4, -8px -8px 16px #ffffff'
  well: 'inset 3px 3px 6px #b6bec4, inset -2px -2px 5px #ffffff'
  pressed: 'inset 2px 2px 4px #b6bec4, inset -2px -2px 4px #ffffff'
---

# Porcelain Spot Plate 디자인 시스템

> 상태: 확정(케미존 ELN 적용, 다른 프로젝트 재사용용) · 갱신: 2026-10-29 · 관련 문서: [frontend/src/styles.css](frontend/src/styles.css), [CHANGELOG.md](CHANGELOG.md)

## 개요

화학 실험실의 도자기 반응판처럼 보이게 만든 뉴모피즘이다. 화면 전체가 연한 회색 도자기 한 장이고, 그 위에 두 가지 모양만 있다.

- **돌출 면(plate)**: 헤더, 패널, 카드, 버튼. 바탕과 같은 색에 밝은 빛(왼쪽 위)과 그림자(오른쪽 아래)를 함께 준다.
- **우물(well)**: 입력칸, 선택칸, 여러 줄 입력, 본문 편집기, 진행 막대. 판에 오목하게 판 홈처럼 안쪽 그림자를 준다.

화면에서 가장 눈에 띄는 것은 우물이다. 사용자가 무언가를 써넣는 자리가 가장 분명하게 보여야 하기 때문이다. 나머지는 조용히 둔다.

이 문서는 업무용 화면(기록·검토·관리 도구)을 기준으로 썼다. 마케팅 랜딩처럼 시각적 연출이 중심인 화면에는 맞지 않는다.

## 원칙

1. **바탕은 한 색.** 면을 구분할 때 바탕색을 바꾸지 않고 높이(그림자)로 구분한다. 그라데이션은 쓰지 않는다.
2. **높이가 곧 위계.** 모든 요소에 같은 그림자를 깔지 않는다. 중요한 것일수록 높이 띄운다(아래 높이 단계).
3. **안쪽 그림자는 두 곳에만.** 우물과 눌린 버튼. 배지·알림 띠는 우물이 아니다.
4. **강조색은 하나.** `reagent` 파랑만 링크·주요 버튼·포커스 링·선택 상태에 쓴다. 의미 색(위험·성공·경고)은 상태를 알릴 때만 쓴다.
5. **그림자는 경계가 아니다.** 뉴모피즘은 대비가 약해지기 쉽다. 입력칸에는 3:1 이상 테두리를 남기고, 글자 대비는 그림자와 상관없이 따로 맞춘다.
6. **움직임은 누를 때만.** 버튼을 누르는 순간에만 안쪽으로 눌리는 피드백을 준다. hover 전환 효과와 입장 애니메이션은 쓰지 않는다.

## 색

### 역할

| 토큰 | 값 | 쓰는 곳 |
|---|---|---|
| `porcelain` | #e3e7ea | 페이지 바탕, 돌출 면(헤더·패널·카드·보통 버튼) |
| `porcelain-well` | #d8dde1 | 우물 안쪽 면, 비활성 입력, `code` 배경 |
| `ink` | #1d2530 | 본문·제목 글자 |
| `graphite` | #4a5560 | 보조 글자, 라벨, 캡션, placeholder |
| `reagent` | #1f5fb0 | 유일한 강조색: 링크, 주요 버튼 채움, 포커스 링, 선택된 항목 |
| `reagent-deep` | #1a5199 | 주요 버튼 hover |
| `iron-oxide` | #a8322a | 위험 글자, 오류 문구, 끊김 신호 |
| `green` | #1d6b45 | 성공 배지 글자, 연결 신호 |
| `control-border` | #6e7983 | 입력·선택·편집기 테두리 1px, 편집기 표 칸선 |
| `divider` | #c3cacf | 장식용 구분선(표 행, `hr`, 잠긴 카드 테두리) |
| `shadow-dark` / `shadow-light` | #b6bec4 / #ffffff | 모든 그림자의 두 색 |

연한 의미 면은 배지와 알림 띠에만 쓴다. `info-surface` #e8f0fa, `danger-surface` #f6e6e3, `ok-surface` #e4f1ea, `warn-surface` #f6ead3(배지), `warn-band` #f6efd6(알림 띠)이다. 경고 주황 `warn-mark` #fe9800은 점과 띠 왼쪽 경계에만 쓰고 글자에는 쓰지 않는다.

### 대비 (WCAG 2.x, 2026-10-29 계산)

| 글자 / 대상 | `porcelain` 위 | `porcelain-well` 위 | 기준 |
|---|---|---|---|
| `ink` | 12.42:1 | 11.29:1 | 4.5:1 통과 |
| `graphite` | 6.12:1 | 5.56:1 | 4.5:1 통과 |
| `reagent` (링크·포커스 링) | 5.08:1 | 4.62:1 | 4.5:1 통과 |
| `iron-oxide` | 5.35:1 | 4.87:1 | 4.5:1 통과 |
| `green` | 5.21:1 | 4.74:1 | 4.5:1 통과 |
| `control-border` (비텍스트) | 3.57:1 | 3.25:1 | 3:1 통과 |
| `divider` (장식) | 1.33:1 | — | 장식이라 기준 없음 |

- 흰 글자: `reagent` 위 6.32:1, `reagent-deep` 위 7.83:1
- 연한 면 위 글자: `iron-oxide`/`danger-surface` 5.50:1, `green`/`ok-surface` 5.57:1, `reagent`/`info-surface` 5.50:1, `ink`/`warn-surface` 12.97:1, `ink`/`warn-band` 13.41:1

**알려진 약점:** `danger-surface`와 `porcelain`의 대비는 1.03:1이라, 위험 버튼은 면 색으로 구분되지 않는다. 글자색(`iron-oxide`)과 버튼 그림자로 알아보게 한다. 위험 버튼이 많은 화면이라면 `iron-oxide` 테두리 1px를 더한다.

## 글자

- 서체는 Pretendard Variable(OFL-1.1) 하나다. 오프라인 환경에서도 같은 모양이 나오도록 앱이 직접 제공하는 것을 권장한다.
- 크기는 14·16·20·24px 네 단계만 쓴다.

| 역할 | 크기/행간/굵기 | 예 |
|---|---|---|
| 화면 제목(h1) | 24/36/600 | 화면 이름, 큰 지표 숫자 |
| 구역 제목(h2) | 20/29/600 | 패널 제목 |
| 본문 굵게(h3·버튼) | 16/24/600 | 카드 제목, 버튼 글자 |
| 본문 | 16/24/400 | 입력값, 설명 |
| 작은 글자 | 14/21/400 | 라벨, 캡션, 표, 배지 |

- 라벨을 대문자로 쓰지 않는다. 제목 위에 작은 머리표(eyebrow)를 붙이지 않는다.
- 숫자 지표는 24px 굵게, 단위와 설명은 14px `graphite`로 쓴다.

## 배치와 간격

- 간격은 4·6·8·16·24·32px 여섯 단계다. 같은 줄의 요소끼리는 8px, 덩어리 사이는 16px, 페이지 바깥 여백은 24px(휴대폰 16px)로 둔다.
- PC에서도 화면 너비 제한을 두지 않는다. 대신 그림자가 잘리지 않도록 그림자를 가진 요소 바깥에 16px 이상 여백을 둔다.
- 한 화면 안의 구역은 `divider` 가로줄로 나눈다. 구역마다 카드를 새로 만들지 않는다.

## 높이 단계

| 단계 | 토큰 | 값 | 쓰는 곳 |
|---|---|---|---|
| 낮음 | `low` | 3px/6px | 헤더, 패널, 보통 버튼, 도구 막대 버튼 |
| 중간 | `mid` | 6px/12px | 목록의 주 항목 카드(노트 카드), 상태 카드 |
| 높음 | `high` | 8px/16px | 주요 버튼, 대화상자(+ 2px `reagent` 테두리) |
| 우물 | `well` | inset 3px/6px | 입력, 선택, 여러 줄 입력, 본문 편집기 |
| 눌림 | `pressed` | inset 2px/4px | `:active`, `aria-pressed="true"`, 펼친 메뉴 버튼, 진행 막대 트랙 |

- 잠긴 항목이나 조용한 패널처럼 손댈 수 없는 면은 그림자를 빼고 `divider` 테두리만 둔다. "띄우지 않음"이 곧 "누를 수 없음"이다.
- 헤더 아래로 펼쳐지는 메뉴 면은 위쪽 밝은 빛이 헤더 글자를 덮지 않도록 아래 그림자(`0 6px 12px shadow-dark`)만 쓴다.
- 높이 8px 진행 막대처럼 얇은 우물에는 `well` 대신 얕은 `pressed`를 쓴다.

## 둥글기

역할마다 다르게 준다. 전부 같은 값을 쓰지 않는다.

| 대상 | 값 |
|---|---|
| 패널, 대화상자, 펼친 메뉴 아래 모서리 | 16px |
| 카드 | 14px |
| 버튼, 우물, 알림 띠 | 12px |
| 작은 버튼 | 10px |
| 배지, `code`, 막대 | 6px |
| 상태 점 | 50% |

## 컴포넌트

### 버튼

- **보통 버튼**: `porcelain` 면, `ink` 글자 16/600, 높이 38px(작은 버튼 32px), `low` 그림자.
- **주요 버튼**: `reagent` 채움, 흰 글자, `high` 그림자, hover 때 `reagent-deep`. 한 화면에 주요 버튼은 하나만 둔다.
- **위험 버튼**: `danger-surface` 면, `iron-oxide` 글자.
- **글자 버튼**: 투명 면, 그림자 없음.
- **눌림·선택**: `:active`는 `pressed` + `scale(0.98)`이다. 켜짐 상태(`aria-pressed="true"`)는 `reagent` 글자 + `pressed`이고, 서식 도구 막대에서는 `reagent` 채움 + 흰 글자다.
- **비활성**: 그림자를 빼고 `graphite` 글자, `cursor: not-allowed`.

### 입력(우물)

- 면은 `porcelain-well`, 테두리는 1px `control-border`, 그림자는 `well`, 둥글기 12px, 최소 높이 38px다.
- 라벨은 입력칸 위에 14px `graphite`로 쌓는다.
- 비활성일 때는 면을 그대로 두고 글자만 `graphite`로 바꾼다.
- 체크박스는 브라우저 기본 모양을 쓰고 `accent-color: reagent`만 준다. 그림자는 주지 않는다.

### 카드·패널·대화상자

- 패널: `low`, 16px, 안쪽 여백 16px.
- 카드: `mid`, 14px. 머리줄에는 번호(16/700), 소속(14 `graphite`), 상태 배지(오른쪽 끝)를 둔다.
- 대화상자: `high` + 2px `reagent` 테두리. 그림자만으로는 바탕과 구분되지 않을 수 있어서 테두리를 남긴다.

### 배지·알림 띠·오류

- 배지: 14/600, 6px 둥글기, 연한 의미 면 + 진한 의미 글자. 그림자는 주지 않는다.
- 알림 띠: 연한 의미 면, 왼쪽 4px 의미 색 경계, 글자는 항상 `ink`.
- 오류 문구: `iron-oxide` 16/600. 색과 함께 무엇이 잘못됐는지 문구로 말한다.
- 쓸 수 없는 런처 타일(흐린 타일): 비활성 규칙(그림자 없음 + `graphite`)에 1px 구분선을 두고 아이콘·라벨을 75% 불투명도(바탕 대비 약 3.5:1)로 낮추며, 오른쪽 위 16px 자물쇠로 색 말고도 알린다. 누를 때 뜨는 잠깐 안내(토스트)는 대화상자 규칙(`porcelain` 면, `high`, 2px `reagent` 테두리)으로 화면 아래 가운데에 4초 띄운다.

### 헤더·메뉴

- 헤더는 `low` 그림자를 주고 위에 고정한다. 메뉴 버튼은 투명하고, 현재 위치는 `reagent` 글자, 펼친 상태는 `pressed`다.
- 펼친 메뉴는 헤더 바로 아래 전체 너비로 붙는다. 떠 있는 카드로 만들지 않는다. 예외는 ‘모든 화면’ 팝오버 하나로, 트리거 아래 작은 면(폭 `min(100vw - 32px, 560px)`, 아래 그림자만, 아래 모서리 16px)으로 열고 640px 이하에서는 전체 너비로 붙는다.
- 런처 타일(홈·팝오버): `porcelain` 면 + `low` 그림자, 둥글기 14px, 최소 높이 112px(팝오버 88px), 잉크색 선 아이콘(48px, 팝오버 24px, `stroke: currentColor` 1.75px, `fill: none`)과 20/600 라벨(팝오버 14/600)이다. 데스크톱 홈은 4열 × 3행이 알림 패널 앞 영역을 채운다. 순서 편집 모드의 타일은 2px 점선 `control-border` 테두리, 집은 타일은 `pressed` + `reagent` 테두리, 끄는 타일은 `high`다. 색을 채운 아이콘 타일·그라데이션은 쓰지 않는다. `:active`는 `pressed`, hover는 라벨 색만 `reagent-deep`이다.
- 2단계 상단 줄 둘째 줄(T34) = 탭 목록(높이 44 px, 선택 탭은 `pressed`, 탭마다 새로 고침·닫기 아이콘 버튼, 넘치면 가로 스크롤)과 보기 도구(좌우 분할·칸별 배율). 홈에는 없다.
- 끌어다 놓기 강조: 놓을 자리에 2 px `reagent` 점선(색만이 아니라 선 모양으로 구분).

### 표·지표

- 표 글자는 14/21, 행 구분은 `divider`, 머리글은 `graphite` 600이다. 넓은 표는 가로 스크롤한다.
- 진행 막대와 세로 막대 트랙은 `porcelain-well` + `pressed`로 만든 우물이고, 채움색은 의미 색이다.

## 상태

| 상태 | 표현 |
|---|---|
| 포커스 | 2px `reagent` 외곽선, 2px 띄움(본문 편집기는 1px). 그림자 변화로 대신하지 않는다. |
| hover | 색만 바뀐다(주요 버튼 면, 메뉴 글자). 그림자는 바뀌지 않는다. |
| 눌림 | `pressed` + `scale(0.98)`. `prefers-reduced-motion: reduce`에서는 크기 변화를 끈다. |
| 비활성 | 그림자 없음 + `graphite` 글자 |
| 잠김·읽기 전용 | 그림자 없음 + `divider` 테두리 |

## 반응형·접근성

- 767px 이하에서는 누를 수 있는 모든 대상을 44px 이상으로 하고, 서로 8px 이상 띄운다. 체크박스는 라벨 전체(44px)를 누르는 영역으로 쓴다.
- 640px 이하에서는 페이지 여백을 16px로 줄이고, 메뉴를 한 열로 쌓는다. 입력칸은 줄 너비에 맞춰 줄어들게 한다(`width: 100%`, `min-width: 0`).
- 320px 폭과 200% 확대에서 가로로 넘치지 않아야 한다.

## 하지 말 것

- 바탕과 다른 색의 카드를 만들어 면을 구분하지 않는다.
- 모든 요소에 같은 그림자를 주지 않는다.
- 그림자만으로 입력칸 경계를 만들지 않는다.
- 두 번째 강조색이나 그라데이션을 넣지 않는다.
- 배지나 알림 띠에 안쪽 그림자를 주지 않는다.
- hover 그림자 전환, 카드 입장 애니메이션을 넣지 않는다.
- 어두운 바탕에 이 시스템을 그대로 뒤집어 쓰지 않는다. 어두운 모드는 따로 설계해야 한다(아직 정하지 않음).

## 다른 프로젝트에 옮기기

아래 `:root` 블록을 그대로 복사한 뒤, 위 컴포넌트 규칙을 각 프로젝트의 클래스에 맞춰 적용한다. 실제 전체 적용 예는 [frontend/src/styles.css](frontend/src/styles.css)에 있다.

```css
:root {
  --porcelain: #e3e7ea;
  --porcelain-well: #d8dde1;
  --ink: #1d2530;
  --graphite: #4a5560;
  --reagent: #1f5fb0;
  --reagent-deep: #1a5199;
  --iron-oxide: #a8322a;
  --green: #1d6b45;
  --control-border: #6e7983;
  --divider: #c3cacf;

  --radius-badge: 6px;
  --radius-button-small: 10px;
  --radius-button: 12px;
  --radius-well: 12px;
  --radius-card: 14px;
  --radius-panel: 16px;

  --shadow-dark: #b6bec4;
  --shadow-light: #ffffff;
  --shadow-low: 3px 3px 6px var(--shadow-dark), -3px -3px 6px var(--shadow-light);
  --shadow-mid: 6px 6px 12px var(--shadow-dark), -6px -6px 12px var(--shadow-light);
  --shadow-high: 8px 8px 16px var(--shadow-dark), -8px -8px 16px var(--shadow-light);
  --shadow-well: inset 3px 3px 6px var(--shadow-dark), inset -2px -2px 5px var(--shadow-light);
  --shadow-pressed: inset 2px 2px 4px var(--shadow-dark), inset -2px -2px 4px var(--shadow-light);

  --font-sans: "Pretendard Variable", "Noto Sans KR", "Noto Sans", "Malgun Gothic", system-ui, sans-serif;
}

body { background: var(--porcelain); color: var(--ink); font: 400 16px/24px var(--font-sans); }
input, select, textarea {
  background: var(--porcelain-well); border: 1px solid var(--control-border);
  border-radius: var(--radius-well); box-shadow: var(--shadow-well);
}
button { background: var(--porcelain); border: 0; border-radius: var(--radius-button); box-shadow: var(--shadow-low); }
button:active:not(:disabled) { transform: scale(0.98); box-shadow: var(--shadow-pressed); }
button.primary { background: var(--reagent); color: #fff; box-shadow: var(--shadow-high); }
:focus-visible { outline: 2px solid var(--reagent); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { button:active:not(:disabled) { transform: none; } }
```

## 미해결

- 어두운 모드: 정하지 않았다.
- 위험 버튼 면 대비(1.03:1): 지금은 글자색으로만 구분한다. 테두리를 추가할지 정하지 않았다.
- 화면으로 직접 확인한 환경은 Chromium(PC 1280px, 휴대폰 375px)뿐이다. Safari·Firefox의 그림자 렌더링은 확인하지 않았다.
