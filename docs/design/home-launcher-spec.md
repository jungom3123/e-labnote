# 홈 런처 화면·화면 계층 설계

> 상태: 확정(사용자 결정 2026-10-29) + 설계 제안(기술 세부) · 갱신: 2026-11-17 · 관련 문서: [DESIGN.md](../../DESIGN.md), [기능 명세](../product/functional-spec.md), [API·권한](api-and-permissions.md), [구현 계획](../plans/implementation-plan.md), [T35 권한 최소화 명세](t35-minimal-permissions-spec.md)

> **T38(A-107, 2026-11-17):** 타일·팝오버의 모양이 플랫으로 바뀌었다 — 그림자(`low`·`high`·`pressed`) 대신 타일은 1px 선·면색 선 + 6px, 집은 타일은 포인트 테두리 + 포인트 옅은 면, 끄는 타일은 2px 포인트 테두리, 팝오버는 1px 입력 테두리색 선. 변수 이름(`porcelain`·`--color-*`)은 `DESIGN.md`의 `--c-*`로 바뀌었고 이 문서의 해당 문장은 이전 모양이다. 구조·키보드 동작은 그대로.
>
> **T40(A-117, 2026-11-17):** "모든 화면" 팝오버는 왼쪽 위 모서리에서 `scale(0.9)` → 1, 150ms(`zoom-in`)로 확대하며 열린다(CSS만). 닫힘은 전환 없이 바로 사라지고 동작 줄이기에서는 열림도 전환이 없다.

표기: 각 항목 앞에 **확정**(사용자 결정) 또는 **설계 제안**(구현용 초기안)을 적는다. 결정 필요 항목은 11장에 모았다. 이 문서는 다른 문서를 고치지 않는다. 필요한 문서 변경은 12장에 적었고 구현(T27)에서 함께 반영했다(2026-10-29, T27). 같은 날 **A-45**(숨김 제거, 순서 변경을 홈 편집 모드로, 4×3 그리드)를 반영했다. A-45로 바뀐 확정 문장은 지우지 않고 ~~취소선~~과 `(A-45로 대체)`로 표시했다. 같은 날 **A-46**(쓸 수 없는 화면 아이콘은 숨기지 않고 흐리게 + 자물쇠, 누르면 4초 안내, 검토 전용도 12개 표시)을 같은 방식(`(A-46으로 대체)`)으로 반영했다. 2026-11-10 **T35**(권한 최소화, A-52)로 4장의 흐림 조건을 기능 코드에서 역할로 바꿨다(`(T35로 대체)`, D-28). 2026-11-11 **A-57**(Author는 시스템 역할, D-31)로 `노트 쓰기` 조건을 `author_project_ids`에서 `roles.author`로 바꿨다. 같은 날 **A-61**(모든 계정은 Author로 시작, Author·Approver는 계정마다 하나)로 4장의 "역할 없는 사용자" 경우를 없앴다.

## 1. 목적·범위

- **확정** 로그인 직후 보이는 1단계 화면을 **홈**(`#/`)으로 두고, 모든 기존 화면을 2단계로 둔다. 분류 탭 메뉴(`HeaderMenu`)는 완전히 없앤다.
- **확정** 홈에는 화면별 아이콘 버튼(런처)과 최근 알림 5건을 보여 준다. ~~사용자가 아이콘 표시·순서와 알림 설정을 한 창(화면 설정)에서 바꾼다.~~ (A-45로 대체) 사용자는 아이콘 순서를 홈 그리드의 편집 모드(3.5)에서 바꾸고, 알림 설정은 화면 설정 창에서 바꾼다. 아이콘 숨김은 없다.
- **확정** 2단계 화면 상단 줄은 홈·모든 화면·알림 아이콘 버튼과 사용자 이름·로그아웃·연결 신호만 둔다.
- 범위 밖: 새 기능 화면 추가, 노트 상세 화면 구조 변경, 즐겨찾기·최근 노트 목록, 아이콘 테마 선택, ~~드래그 정렬(키보드 버튼으로 대체)~~(A-45로 범위 안: 3.5 편집 모드), 아이콘 숨김(A-45로 제거), 검색창을 홈에 두는 것, 알림 실시간 갱신(현재처럼 화면 전환 때 다시 읽음).

## 2. 화면 계층과 라우팅

| 단계 | 주소 | 화면 | 변경 |
|---|---|---|---|
| 1 | `#/` (또는 빈 해시) | **홈**(SC-14, 신규) | WORKSPACE·REVIEW_ONLY 모두 홈. 기존의 `#/` = 하루 작성/검토함 분기 제거 |
| 2 | `#/daily` | 하루 작성(SC-03, `DailyWorkspace`) | **주소 이동** `#/` → `#/daily`. REVIEW_ONLY는 열 수 없음 |
| 2 | `#/search` | 통합 검색 | 그대로 |
| 2 | `#/templates` | 템플릿 관리 | 그대로 |
| 2 | `#/reviews` | 검토함 | 그대로(REVIEW_ONLY의 홈 역할은 끝남) |
| 2 | `#/notifications` | 알림 | 그대로 + 알림 설정 UI를 공용 컴포넌트로 교체(모양 동일) |
| 2 | `#/projects`, `#/catalog`, `#/formulations`, `#/analytics`, `#/permissions`, `#/audit`, `#/operations` | 기존 화면 | 그대로 |
| 2 | `#/notes/{id}`, `#/notes/{id}/revisions/{rid}` | 노트 열람·이력 | 그대로. 상단 줄 제목은 "노트 열람" |
| — | `#/reset-password…` | 재설정 | 그대로(로그인 전, 상단 줄 없음) |

**설계 제안** 알 수 없는 해시는 지금처럼 본문을 비워 둔다(변경 없음). REVIEW_ONLY 세션이 작성·관리 주소를 직접 열면 본문에 `이 화면은 검토 전용 모드에서 열 수 없습니다.` 한 줄만 보여 준다(현재는 빈 본문). 서버 권한 검사는 그대로이며 이 안내는 편의다.

**T34(2026-11-11)** 2단계 화면은 탭으로 열린다([T34 명세](t34-workspace-tabs-spec.md) 3.1). 같은 화면은 탭 하나이고, 홈에서 이미 열린 화면의 타일을 누르면 그 탭으로 간다. 홈은 탭이 아니다(A-96).

## 3. 홈 화면 (SC-14)

### 3.1 배치 (데스크톱, 768px 이상)

```
┌──────────────────────────────────────────────────────────────┐
│ 2026년 10월 29일 (수)  홍길동님        [연결] 로그아웃 [화면 설정] │ ← 홈 머리줄(돌출 면 low)
├──────────────────────────────────┬───────────────────────────┤
│ 런처 그리드 (nav "모든 화면")       │ 최근 알림 (section)        │
│ [노트 쓰기] [노트 찾기] [템플릿]…  │ ● 승인 · PAM-0012 · v2     │
│ 4열 × 3행, 아이콘 48px + 라벨 20/600 │   검토 요청 · TCP-0003 …    │
│                                  │ [모두 보기]                │
└──────────────────────────────────┴───────────────────────────┘
```

- **확정** 왼쪽 위: 오늘 날짜 + `{display_name}님`. 오른쪽 위: `[화면 설정]` 버튼.
- **설계 제안** 날짜는 `Intl.DateTimeFormat("ko-KR", { dateStyle: "full", timeZone: "Asia/Seoul" })`로 브라우저에서 만든다(표시용. 업무일·서버 기록시각과 무관, 규칙 8). 오른쪽 위에는 `[화면 설정]` 왼쪽으로 **연결 신호·로그아웃**도 둔다. 홈에는 2단계 상단 줄이 없으므로 로그아웃이 홈에 없으면 로그아웃할 곳이 없다. 로그아웃은 글자 버튼(지금 그대로).
- **확정** 데스크톱 홈 그리드는 **4열 × 3행**이고 알림 패널 앞 영역을 채운다: 너비는 끝까지, 세 행은 머리줄 아래 남은 화면 높이를 나눠 가진다(행 최소 112px). 태블릿 폭은 3열, 휴대폰은 2열(A-45). "모든 화면" 팝오버는 지금 작은 크기 그대로.
- **설계 제안** 본문은 2열 그리드 `minmax(0, 1fr) 360px`, 간격 24px. 왼쪽 런처는 `repeat(4, minmax(0, 1fr))` × `repeat(3, minmax(112px, 1fr))`, 간격 16px(A-45, 이전 `repeat(auto-fill, minmax(140px, 1fr))`). 768px 이상에서 `#root`를 세로 flex로 두어 홈 본문이 남은 높이를 채운다. 1023px 이하 3열(행 수는 내용대로, 알림 패널 280px — 설계 제안, 확정 결정에는 없음), 767px 이하 2열(행은 내용 높이, 최소 112px). 오른쪽 알림 패널은 `panel`(low, 16px 둥글기), 위쪽 정렬.
- **확정** REVIEW_ONLY 세션은 홈 위에 지금의 "검토 전용 모드" 안내 띠를 그대로 보여 주고, ~~런처에는 노트 찾기·검토하기·알림만 남는다.~~ (A-46으로 대체) 런처에는 12개가 모두 보이며 노트 찾기·검토하기·알림 밖의 화면은 흐린 타일(3.2)이다. 검토하기도 Approver가 아니면(T35 전에는 `notes.review`가 없으면) 흐리고 누르면 권한 안내(`접근 권한이 없는 화면입니다.`)가 뜬다.

### 3.2 런처 타일 모양 (DESIGN.md 적용)

- **확정** 참고 디자인의 색 유리 타일을 쓰지 않는다. 바탕과 같은 `porcelain` 돌출 면 위에 **잉크색 선 아이콘(SVG)**, 아래에 라벨.
- **설계 제안** 타일은 `<a href>` 하나 = 보통 버튼 규칙: `porcelain` 면, `low` 그림자, 둥글기 14px(카드), 최소 높이 112px, 안쪽 여백 16px. `:active`는 `pressed` + `scale(0.98)`. 포커스는 2px `reagent` 외곽선, 2px 띄움. hover는 라벨 색만 `reagent-deep`. 아이콘은 48px(A-45, 이전 32px), `stroke: currentColor`(ink) 1.75px, `fill: none`, `aria-hidden="true"`. 라벨은 20/29/600(A-45, 이전 16/24/600) `ink`, 가운데 정렬, 두 줄까지 허용. 태블릿·휴대폰 폭에서도 20px 그대로다. 좁은 칸에서 `사용자·권한`처럼 단어 중간에서 꺾이지 않게 `word-break: keep-all`로 두고 가운뎃점 뒤에 `<wbr>`로 줄바꿈 자리를 준다(이름 읽기에는 영향 없음). 그래도 넘치는 한 단어는 `overflow-wrap: anywhere`로 칸 안에 둔다. 팝오버(`compact`)는 그대로 아이콘 24px·라벨 14px.
- **확정** 알림 타일 오른쪽 위에 안 읽은 수 배지(`badge info`, `aria-label="안 읽은 알림 N건"`). `/notifications/summary`의 `show_badge`가 false거나 0건이면 없음(기존 `UnreadBadge` 규칙).
- **설계 제안** 그리드 컨테이너는 `<nav aria-label="모든 화면">` + `<ul>`. 타일에는 `aria-current`를 붙이지 않는다(홈에서는 어떤 타일도 현재 화면이 아님).
- **확정**(A-46) 이 세션이 쓸 수 없는 화면(세션 모드 또는 권한, 4장)도 숨기지 않고 **흐린 타일**로 보인다: 아이콘·라벨을 옅게 하고 타일 오른쪽 위에 작은 자물쇠를 둔다(색만으로 상태를 알리지 않음). 누르면 이동하지 않고 화면 아래쪽에 안내가 약 4초 뜬다: 권한 때문이면 `접근 권한이 없는 화면입니다.`, 검토 전용 세션에서 모드 때문이면 `검토 전용 모드에서는 열 수 없는 화면입니다.`(둘 다 해당하면 모드 문구). 다시 누르면 안내를 바꾸고 시간을 새로 잰다.
- **설계 제안**(A-46) 흐린 타일 = DESIGN.md 비활성 규칙(그림자 없음 + `graphite`) + 1px `--color-border` 구분선(그림자 없이도 타일 경계가 보이게), 아이콘·라벨 `opacity: 0.75`(바탕 대비 약 3.5:1), hover 색 바뀜·눌림 없음, `cursor: not-allowed`. 자물쇠는 16px 선 그림(`aria-hidden`), 위·오른쪽 8px. 새 색은 쓰지 않는다. 안내는 `porcelain` 면 + `high` 그림자 + 2px `reagent` 테두리(대화상자 규칙)로 화면 아래 가운데(아래 24px)에 띄우고, `prefers-reduced-motion: no-preference`일 때만 150ms 나타나기. 흐린 타일을 누르면 안내를 바로 띄우고, 권한 때문이면 뒤에서 `/me/capabilities`를 다시 읽어 그새 역할이 생겼으면(예: Manager가 Author로 지정함) 안내를 지우고 연다(그 사이 다른 흐린 타일을 눌렀으면 열지 않음). 권한은 화면을 옮길 때마다도 다시 읽고, 겹친 요청은 마지막 요청의 응답만 쓴다.

### 3.3 최근 알림 패널

- **확정** 기존 `GET /notifications` 결과의 앞 5건(서버가 이미 최신순·설정 반영). 안 읽은 항목은 굵게 + `reagent` 점. 누르면 대상 노트로 이동, `BACKUP_DUE`는 `#/operations`. `[모두 보기]` → `#/notifications`. 접근할 수 없는 노트의 알림은 기존 화면처럼 제목·번호 없이 "접근할 수 없는 기록"으로만 표시.
- **설계 제안** 이동 대상: `target_type === "note_revision"`이고 `accessible`이면 `#/notes/{note_id}/revisions/{target_id}`(해당 개정본). `PASSWORD_RESET_REQUESTED`는 링크 발급 UI가 알림 화면에 있으므로 `#/notifications`. `accessible === false`는 링크 없이 글자만. 누른 항목은 이동 전에 `POST /notifications/{id}/read`를 보내고 결과를 기다리지 않는다(실패해도 이동). 이 경로는 REVIEW_ONLY 허용 목록에 이미 있다.
- **설계 제안** 한 줄 구성: `종류 · 노트번호 · v개정번호`(기존 `KIND`·`STATE` 라벨 재사용) + 상대 시각 없이 `MM-DD HH:mm`(Asia/Seoul). 패널 제목 `h2 "최근 알림"`, 목록은 `<ul>`, 각 항목은 `<a>` 또는 `<span>`.

### 3.4 모바일 (767px 이하)

- **확정** 알림 패널은 런처 그리드 **아래**로 내려간다(1열).
- **확정** 런처는 2열(A-45).
- **설계 제안** 머리줄은 두 줄로 감싼다(날짜·이름 / 신호·로그아웃·화면 설정). 타일 최소 크기 44px 이상(실제 112px), 서로 8px 이상. 640px 이하 페이지 여백 16px. 320px 폭·200% 확대에서 가로 넘침 없음(기존 reflow e2e에 `#/` 포함).

### 3.5 순서 편집 모드 (A-45)

- **확정** 아이콘 숨김은 없다. 순서는 화면 설정 창의 `[홈 아이콘 순서 변경]`으로 들어가는 홈 그리드 **편집 모드**에서만 바꾼다(휴대폰 홈 화면 편집 방식). 버튼을 누르면 창이 닫히고 그리드가 편집 모드가 된다.
- **확정** 그리드 위 띠: `아이콘을 끌어서 옮기세요` + `[기본 순서로]` `[취소]` `[완료]`. 주요 버튼은 `[완료]` 하나. 편집 중 타일은 이동하지 않고 점선 테두리(DESIGN.md 토큰)로 편집 중임을 보인다.
- **확정** 끌기: Pointer Events(마우스·터치, 새 의존성 없음, HTML5 DnD 아님). 끄는 타일은 포인터 아래에 들어 올린 모양으로 따라오고, 다른 타일은 놓을 칸을 비켜 준다. 놓으면 그 칸에 들어간다. 편집 중 타일은 `touch-action: none`. `prefers-reduced-motion: reduce`에서는 비켜서는 움직임이 없다.
- **확정** 끌기 대안(WCAG 2.5.7, 키보드): (가) 타일을 눌러 집고(`aria-pressed="true"`, 눌림) 다른 타일을 누르면 집은 타일이 그 자리로 간다. 집은 타일을 다시 누르면 놓는다. (나) 키보드: 타일에 포커스 → Space로 집기 → ←→↑↓로 그리드 순서대로 옮기기 → Space로 놓기. 들고 있을 때 Esc는 집은 자리로 되돌린다. 옮길 때마다 `role="status"`로 "{라벨}을(를) {n}번째로 옮겼습니다"를 알린다.
- **확정** `[완료]`는 `layout.save({order, hidden: []})`로 저장한다. 성공하면 편집 모드를 끝내고 `role="status"` "홈 아이콘 순서를 저장했습니다."를 보인다. 실패하면 편집 모드에 남아 `role="alert"`에 서버 메시지를 보인다(네트워크 오류는 "저장하지 못했습니다. 다시 시도하세요."). `[취소]`와 Esc(들고 있지 않을 때)는 버리고 끝낸다. `[기본 순서로]`는 초안만 기본 순서로 되돌린다(`[완료]` 전에는 저장하지 않음). 저장 중에는 버튼을 잠근다.
- **확정** 편집 모드는 `[화면 설정]`이 있는 세션에만 있다(REVIEW_ONLY 없음, O-18). 들어가면 첫 타일로, 끝나면 `[화면 설정]`으로 포커스가 간다.
- **설계 제안** 구현은 `frontend/src/features/home/LauncherEditor.tsx`. 편집 중 타일은 `<button aria-pressed>`(링크 아님). 6px 넘게 움직여야 끌기가 시작되고 그 아래는 누르기(집기)다. 칸 자리는 끌기를 시작할 때 `offsetLeft/Top`으로 한 번 재고(칸은 그대로, 내용만 바뀜) 포인터가 들어간 칸으로 초안을 바로 재배치한다. 타일 노드가 재배치되므로 포인터 캡처 대신 `window`에서 `pointermove`·`pointerup`·`pointercancel`·`blur`를 듣는다. 끌기는 한 번에 하나(주 포인터만, 끄는 중 두 번째 손가락은 무시)이고, `pointercancel`·Esc·창 전환(`blur`)·놓기 놓침(`pointermove`의 `buttons`에 왼쪽 버튼 없음)은 모두 한 취소 경로로 가서 끌기 전 순서로 되돌리고 들어 올린 모양을 없앤다. 끄는 중 Esc는 그 끌기만 취소하고 편집 모드와 그 전 초안은 남긴다. 끌기 끝에 따라오는 마우스 click은 집기로 치지 않지만, 키보드·화면 읽기 프로그램의 click(`detail` 0)은 늘 집기로 친다. 저장이 실패하면 포커스를 `[완료]`로 돌린다. 저장 안내 `role="status"`는 비어 있어도 늘 두어(편집 모드 밖) 바뀐 글이 읽힌다. 비켜서는 움직임은 FLIP(`Element.animate`, 150ms). 점선은 2px `--color-control-border`, 집은 타일은 `pressed` + `reagent` 테두리, 끄는 타일은 `high` 그림자. ~~권한 때문에 안 보이는 항목은 `order` 안 제자리를 지킨다.~~ (A-46으로 대체) 모든 항목이 보이며 흐린 타일도 흐린 모양 그대로 다른 타일과 똑같이 옮긴다(편집 중에는 안내를 띄우지 않음). 이 번들이 모르는 ID는 그리지도 저장하지도 않는다. 끌기 대안 안내 문장은 `hidden` 문단을 `aria-describedby`로 연결한다. 편집 중 `[화면 설정]`은 잠근다.
- **설계 제안** 배치를 못 읽었으면(10장) `[홈 아이콘 순서 변경]`을 잠근다(기본값에서 시작한 순서로 저장된 배치를 덮어쓰지 않게).

## 4. 런처 항목 레지스트리

**확정** 항목·주소는 현재 `HeaderMenu`와 같다. 라벨만 짧게 바꾼다. 기본 순서는 아래 표 순서. ~~표시 조건~~ (A-46으로 대체) 12개는 언제나 보이고, 아래 두 조건 중 하나라도 걸리면 흐린 타일(3.2)이다. 필요 권한을 각 화면 주 API의 서버 검사에서 끌어낸다는 원칙은 **확정**(A-46)이고, 아래 표의 구체 대응(필요 역할·근거 열)은 구현자가 서버 코드를 읽고 정한 **설계 제안**이다. T35(2026-11-10, A-52, D-28)로 서버 검사가 기능 코드에서 역할 3개로 바뀌어 표의 두 열을 다시 썼다. 이전(기능 코드) 대응은 ~~취소선~~으로 남긴다. 2026-11-11 A-57(D-31)로 Author가 시스템 역할이 되어 `노트 쓰기` 조건을 `roles.author`로 바꿨다. 같은 날 A-61로 모든 계정이 Author 또는 Approver 중 하나를 가지므로 "역할 없는 사용자" 경우는 없다.

| ID | 라벨 | 주소 | 검토 전용 세션 | 필요 역할(**설계 제안**, T35) | 근거(그 화면 주 API의 서버 검사, T35 규칙표) | 아이콘(24×24 선 그림) |
|---|---|---|---|---|---|---|
| `daily` | 노트 쓰기 | `#/daily` | 흐림 | Author(`roles.author`, A-57) ~~Author 프로젝트가 하나 이상(`author_project_ids` 비어 있지 않음)~~ ~~`notes.create`~~ | 노트 생성 `authorize(notes.create)` = Author(시스템 역할, 어느 프로젝트든) | 펜촉이 놓인 종이 한 장 |
| `search` | 노트 찾기 | `#/search` | 열림 | 없음(로그인 사용자) | `/search`는 거부 없이 거름(제출본·원본 전체, 초안은 본인) | 돋보기 |
| `templates` | 템플릿 | `#/templates` | 흐림 | 없음 ~~`catalog.read`~~ | `/collections`·`/templates` 열람은 로그인만(A-52) | 겹친 종이 두 장(뒤 장은 점선) |
| `reviews` | 검토하기 | `#/reviews` | 열림 | Approver ~~`notes.review`~~ | `/reviews`는 `notes.review` = Approver | 체크 표시가 있는 클립보드 |
| `notifications` | 알림 | `#/notifications` | 열림. 배지 있음 | 없음 | 본인 알림, 항목마다 권한 재검사 | 종(bell) |
| `projects` | 프로젝트 | `#/projects` | 흐림 | 없음 | `/projects`는 전체 목록, 생성도 누구나(A-54). 생성해도 Author가 되지는 않음(A-57) | 서류 폴더 |
| `catalog` | 실험·원료 | `#/catalog` | 흐림 | 없음 ~~`catalog.read` 또는 `notes.read`~~ | 자료·실험 열람은 로그인만. T30(2026-11-11): 화면 맨 위가 실험 목록, 상세는 `#/experiments/{id}`(전용 타일 없음 A-76, 타일·흐림 규칙 변화 없음) | 삼각 플라스크 |
| `formulations` | 배합표 | `#/formulations` | 흐림 | 없음 ~~`notes.read`~~ | `/projects/{id}/formulation-table` 열람은 로그인만 | 3×3 격자 표 |
| `analytics` | 측정 결과 | `#/analytics` | 흐림 | 없음 ~~`notes.read`~~ | ~~`/analytics/*` 열람은 로그인만~~ T33(2026-11-11): 주 API는 `/comparisons/*` — 피벗·저장한 표 열람은 로그인, 저장은 Author(A-91), 피벗·CSV는 POST라 검토 전용 세션 불가. 화면은 비교 표(`ComparisonPage`), 타일 ID·이름·주소 그대로 | 세로 막대 3개 + 밑줄 |
| `permissions` | 사용자·권한 | `#/permissions` | 흐림 | Manager ~~`permissions.manage` 또는 `users.manage`~~ | `GET /users`·`GET /roles`는 Manager가 아니면 403 | 사람 실루엣 + 작은 열쇠 |
| `audit` | 변경 이력 | `#/audit` | 흐림 | 없음 ~~`audit.read`~~ | `/audit-events` `audit.read` = 로그인(O-19 임시 기준) | 시계 바늘 + 되감기 화살표 |
| `operations` | 서버·백업 | `#/operations` | 흐림 | Manager ~~`operations.view`~~ | `/operations/*` `operations.view` = Manager | 서버 상자 2단 + 상태 점 |

- **설계 제안**(A-46, T35로 대체한 판단, A-57·A-61 반영) 역할로 보면: ~~역할이 없는 사용자는 노트 쓰기·검토하기·사용자·권한·서버·백업 4개가 흐리다.~~ (A-61로 대체) 역할이 없는 사용자는 없다 — 모든 계정은 Author 또는 Approver 중 하나다. Author(Manager 아님)는 검토하기·사용자·권한·서버·백업 3개가, Approver(Manager 아님)는 노트 쓰기·사용자·권한·서버·백업 3개가 흐리다(Approver는 Author가 아니므로 노트 쓰기는 늘 흐림, A-61). Manager는 Author이면 검토하기만, Approver이면 노트 쓰기만 흐리다. ~~프로젝트를 만들면 자동으로 그 프로젝트 Author가 되므로(A-54) 노트 쓰기는 누를 때 권한 다시 읽기로 바로 열린다.~~ (A-57로 대체) 프로젝트를 만들어도 Author가 되지 않으므로 Approver의 노트 쓰기는 Manager가 Author로 토글한 뒤 권한을 다시 읽어야 열린다(누를 때 다시 읽는 로직은 그대로). 열람 화면은 모두 항상 열린다(A-52). 흐림은 편의일 뿐이고 서버 검사는 바꾸지 않는다(규칙 6). ~~기본 묶음으로 보면: Author(프로젝트 범위)는 검토하기·사용자·권한·변경 이력·서버·백업 4개가, Approver는 노트 쓰기·사용자·권한·변경 이력·서버·백업 4개가, Manager(시스템 범위 + 모든 사용자 기본 `notes.read`)는 노트 쓰기·검토하기 2개가 흐리다. 템플릿은 모든 로그인 사용자가 기본으로 받는 `catalog.read`(A-48)로 열린다. 프로젝트를 만든 사람은 그 프로젝트의 `permissions.manage`를 받으므로 사용자·권한이 열린다. 생성자는 Author를 자동으로 받지 않으므로(A-47) 프로젝트를 만들어도 노트 쓰기는 Manager가 자신을 Author로 지정하기 전까지 흐리다. `can()`은 어느 범위든 그 기능 코드가 하나라도 있으면 참이다.~~
- **설계 제안** 프론트는 `frontend/src/features/home/registry.ts`에 `{ id, label, href, review?, needs?, badge? }`(`review`: 검토 전용 세션에서 열림, `needs`: `"author" | "approver" | "manager"` ~~필요 권한 코드 목록~~)와 `blockOf(item, reviewOnly, roles) → "mode" | "permission" | null`(`roles`는 `/me/capabilities`의 `roles` 객체 `{manager, approver, author}`; `"author"`는 `roles.author` ~~`author_project_ids.length > 0`~~), `orderedItems(layout)`를, `frontend/src/features/home/icons.tsx`에 `id → <svg>`(자물쇠 포함)를 둔다. 서버는 `backend/apps/accounts/home_layout.py`에 `LAUNCHER_IDS = ("daily", "search", …)` 튜플(위 순서)을 둔다. 두 목록은 같아야 하며 어긋남은 e2e(AT-083)에서 전체 ID로 PUT해 잡는다. 권한을 못 읽으면 역할이 없는 것으로 본다(A-46; 읽기 실패 때의 임시 표시일 뿐, 서버에는 그런 계정이 없다 — A-61).
- **확정** 2단계 상단 줄의 "모든 화면" 팝오버와 홈 그리드는 같은 레지스트리·같은 ~~표시 조건~~ 흐림 조건(A-46)·같은 사용자 설정(~~숨김·~~순서)을 쓴다. 숨김은 A-45로 없앴다.
- 아이콘 추가 규칙: 새 화면이 생기면 양쪽 레지스트리에 ID를 더한다. 저장된 사용자 순서에 없는 ID는 기본 순서대로 **뒤에** 붙으므로 새 아이콘은 자동으로 보인다(5.3).

## 5. 2단계 화면 상단 줄

### 5.1 구성

```
[⌂ 홈] [⊞ 모든 화면]  측정 결과            [🔔 3]  홍길동님  로그아웃  ● 연결됨
[측정 결과 ⟳ ✕] [배합표 ⟳ ✕]                      [좌우 분할] [− 100% +]
```

- **T34(2026-11-11, A-96)** 둘째 줄 = 탭 목록(`열린 화면`, 탭마다 새로 고침·닫기)·보기 도구(좌우 분할, 칸별 배율). 첫 줄은 그대로이고 홈에는 둘째 줄이 없다. 세부는 [T34 명세](t34-workspace-tabs-spec.md) 3.7·7.2.

- **확정** 왼쪽: 홈 아이콘 버튼(`#/`), "모든 화면" 아이콘 버튼(격자 glyph, 팝오버 트리거), 현재 화면 제목 글자. 오른쪽: 알림 종 아이콘 버튼(안 읽은 수 배지), 사용자 이름 글자, **로그아웃 글자 버튼**(이동이 아니고 잘못 누르면 곤란하므로 일부러 글자), 연결 신호.
- **확정** 이동 버튼은 전부 아이콘만. `aria-label` + 툴팁(마우스 올림·포커스 때 이름 표시), 44px 이상 누름 영역, 2px 포커스 링. 현재 화면의 아이콘은 눌림(`pressed`) 상태.
- **설계 제안** 홈·알림은 `<a href aria-label>`(이동), 모든 화면은 `<button aria-expanded aria-controls>`. 툴팁은 `title` 속성 대신 `aria-describedby`로 연결한 작은 글자 상자(`role="tooltip"`, 포커스·hover에서 표시, Esc로 닫힘)로 만든다. `title`만 쓰면 키보드 사용자에게 안 보인다. 현재 화면 표시: 알림 화면에서는 종 버튼에 `aria-current="page"` + `pressed`; 팝오버가 열리면 모든 화면 버튼이 `aria-expanded="true"` + `pressed`(DESIGN.md "펼친 메뉴 버튼"). 홈 버튼은 2단계에서 현재일 수 없다.
- **설계 제안** 제목 글자는 `<span>`(16/600)이고 레지스트리 라벨을 쓴다(`#/notes/…`는 "노트 열람"). 각 화면의 `<h1>`은 그대로 두어 h1이 둘이 되지 않게 한다. 상단 줄은 기존 `app-header`(low, 상단 고정)를 재사용하고 `menu-button`·`menu-panel` CSS와 `HeaderMenu.tsx`는 삭제한다.
- **설계 제안** 640px 이하: 사용자 이름은 `max-width: 8em` 말줄임, 제목은 한 줄 말줄임, 나머지 버튼은 44px 유지. 글자 버튼 로그아웃은 유지.

### 5.2 "모든 화면" 팝오버

- **확정** 홈과 같은 런처 그리드를 작은 팝오버로 연다(~~숨김·~~순서 설정 반영, 숨김은 A-45로 없앰). Esc·바깥 클릭·이동으로 닫히고 포커스는 트리거로 돌아간다.
- **설계 제안** `<nav id="all-screens" aria-label="모든 화면">`를 트리거 바로 뒤(DOM 순서)에 두어 Tab이 버튼 → 첫 항목으로 간다. 열림·닫힘·Esc·바깥 클릭·focusout 처리는 지금 `HeaderMenu`의 `useEffect` 코드를 옮겨 쓴다. 위치는 트리거 아래 왼쪽 정렬, 폭 `min(100vw - 32px, 560px)`, 타일은 홈과 같은 컴포넌트에 `compact` 변형(최소 높이 88px, 아이콘 24px, 라벨 14px). 면은 헤더 아래 메뉴 규칙대로 **아래 그림자만**(`0 6px 12px shadow-dark`), 아래 모서리 16px. 현재 화면 항목은 `aria-current="page"` + `pressed`. 640px 이하에서는 전체 너비로 붙는다(DESIGN.md 기존 메뉴 규칙과 동일). DESIGN.md의 "떠 있는 카드로 만들지 않는다"는 문장은 이 팝오버를 예외로 한 줄 보완한다(12장).
- **확정**(A-46) 팝오버도 홈과 똑같이 쓸 수 없는 화면을 흐린 타일로 보이고, 누르면 같은 안내를 띄운다. 흐린 타일을 눌렀을 때는 팝오버를 닫지 않는다(다른 화면을 바로 고를 수 있게).
- **설계 제안**(A-46) 홈 그리드와 팝오버는 배치(`/me/home-layout`)와 권한(`/me/capabilities`)을 **둘 다** 읽은 뒤에 그린다(열림 → 흐림으로 깜빡이지 않게). 권한을 못 읽으면 아무 권한도 없는 것으로 보고 흐리게 그린다(그리드를 숨기지 않음).

## 6. 화면 설정 창

- **확정** 홈의 `[화면 설정]`으로 연다. 두 구역: **홈 아이콘**(~~아이콘별 표시/숨김 토글 + 위/아래 순서 버튼, 키보드로 모두 가능, 드래그 전용 없음~~ (A-45로 대체) `[홈 아이콘 순서 변경]` 버튼 하나. 누르면 창을 닫고 홈 그리드 편집 모드(3.5)로 간다), **알림**(기존 알림 설정 UI 그대로: 받을 알림 종류, 처리된 요청 자동 읽음, 읽은 알림 숨김 기간, 노트별/시간순, 메뉴 배지 표시). 알림 설정은 공용 컴포넌트로 빼서 알림 화면에도 그대로 남긴다.
- **설계 제안** 기존 `SubmitDialog` 방식(`div role="dialog" aria-modal="true" className="dialog"`, `high` 그림자 + 2px `reagent` 테두리)을 따른다. 열릴 때 첫 구역 제목으로 포커스, Esc·`[닫기]`로 닫고 포커스는 `[화면 설정]` 버튼으로 돌아간다. 저장하지 않은 변경이 있으면 닫을 때 그냥 버린다(확인창 없음, 설정은 되돌리기 쉬움).
- **설계 제안** 홈 아이콘 구역: 제목 `h2 "홈 아이콘"`(열릴 때 포커스) + 보통 버튼 `[홈 아이콘 순서 변경]`. 배치를 못 읽었으면 이 버튼은 `disabled`(10장). A-45로 아이콘별 줄 목록(체크박스 `{라벨} 표시`, ▲▼ `{라벨} 위로/아래로`, "권한 없음" 캡션, `[기본값으로]`, `[홈 아이콘 저장]`, 저장 문구 "홈 아이콘 설정을 저장했습니다.")은 없앴다. 이 창에는 주요 버튼이 없다.
- **설계 제안** 알림 구역: `features/notifications/NotificationSettings.tsx`로 지금 `Settings` 함수를 그대로 옮기고 `<details>` 껍데기만 뺀다(알림 화면에서는 `<details className="panel">`로 감싸 지금 모양 유지). 저장 버튼은 알림 구역 안에 그대로(`[설정 저장]`, `primary` 클래스는 홈 아이콘 저장과 겹치므로 알림 구역 버튼은 보통 버튼으로 바꾼다 — 알림 화면에서는 지금처럼 주요 버튼. A-45 뒤에도 창 안에서는 보통 버튼 그대로). 두 구역은 서로 독립 저장이다.

## 7. 데이터 모델·API

### 7.1 모델 — `apps.accounts.HomeLayout` (설계 제안)

소속 앱: **`apps.accounts`**. 이유: 주소가 `/me/…`이고 `/me`가 accounts에 있다. 사용자 1:1 개인 설정이며 알림과 무관하므로 notifications에 넣지 않고, 필드 둘짜리 모델 때문에 새 앱을 만들지 않는다. 마이그레이션 `accounts/0004_homelayout.py`.

```python
class HomeLayout(models.Model):
    """홈 런처 아이콘 순서·숨김(사용자별 UI 설정). 권한·표시 조건과 무관하다."""
    user = models.OneToOneField(settings.AUTH_USER_MODEL, primary_key=True, on_delete=models.PROTECT, related_name="+")
    order = models.JSONField(default=list)   # 레지스트리 ID 문자열 목록
    hidden = models.JSONField(default=list)  # 레지스트리 ID 문자열 목록
    updated_at = models.DateTimeField(auto_now=True)
```

`NotificationPreference`와 같은 꼴(`user` PK, `PROTECT`, 행이 없으면 기본값 객체). 사용자 비활성화·삭제 보호 규칙은 기존 사용자 모델을 따른다(규칙 10과 무관한 UI 설정).

### 7.2 레지스트리·정규화 (설계 제안)

`backend/apps/accounts/home_layout.py`:

- `LAUNCHER_IDS`: 4장 표 순서의 튜플 12개.
- `normalize(order, hidden) -> (order, hidden)`: 두 목록에서 레지스트리에 **없는** ID를 버리고(나중에 레지스트리에서 ID를 뺐을 때 저장된 행을 읽는 경우. PUT 입력은 이미 검증을 통과했으므로 버릴 것이 없다), `order`에 빠진 ID를 기본 순서대로 뒤에 붙인다. `hidden`은 입력 순서 그대로(중복 없음).
- `get_layout(actor) -> {"order": [...], "hidden": [...]}`: 저장 행이 없으면 `{"order": list(LAUNCHER_IDS), "hidden": []}`. 저장 행이 있으면 읽을 때도 `normalize`를 거쳐 나중에 추가된 ID가 붙어 나온다(저장은 하지 않음).
- `set_layout(actor, data, meta) -> dict`: 검증 → `normalize` → `update_or_create` → 정규화된 값을 돌려준다.

### 7.3 API

| Method | 경로 | 계약 |
|---|---|---|
| GET | `/me/home-layout` | 로그인 필요. `{data: {order: [...], hidden: [...]}, meta: {}}`. 항상 레지스트리 전체 ID가 `order`에 있음. `Cache-Control: private, no-store` |
| PUT | `/me/home-layout` | 로그인 + CSRF + `Idempotency-Key` 헤더(기존 `command_meta`, 없으면 400 `INVALID_REQUEST`). 본문 `{order: string[], hidden: string[]}` 둘 다 필수. 전체 교체. 응답은 정규화된 값(GET과 같은 모양) |

- **설계 제안** 요청키는 `/notifications/preferences` PUT과 같은 방식이다: 헤더는 요구하지만 `IdempotencyRecord`는 남기지 않는다(전체 교체 PUT은 재시도해도 같은 결과). 프론트는 `api.put("/me/home-layout", body, newRequestKey())`.
- **설계 제안** 검증(422 `VALIDATION_FAILED`, `fields`에 필드별 한국어 문구):
  - `order`·`hidden`이 없거나 배열이 아님 → `"order": "화면 ID 목록이어야 합니다."`
  - 원소가 문자열이 아니거나 레지스트리에 없음 → `"order": "알 수 없는 화면 ID: xyz"` (첫 문제 ID 하나만)
  - 같은 배열 안 중복 → `"order": "같은 화면이 두 번 있습니다: daily"`
  - 길이 상한: `order`·`hidden` 각각 레지스트리 크기 이하(중복 검사로 자연히 보장되므로 별도 문구 없음). 본문 그 밖의 키는 무시하지 않고 `"body": "알 수 없는 항목: foo"` 422 (알림 설정과 같은 엄격성).
  - `hidden`이 `order`의 부분집합일 필요는 없다(어차피 둘 다 레지스트리 검사). 전부 숨겨도 허용(서버 검증은 그대로). A-45 뒤 프론트는 `hidden`을 읽을 때 무시하고 항상 `[]`로 저장하므로 빈 상태 안내는 없앴다.
- **설계 제안** 감사기록 **없음**. 이유: 권한·데이터 공개·알림 수신에 영향이 없는 순수 화면 배치다. 알림 설정은 "승인·반려 알림을 끈 사실"이 검토 흐름 해명에 필요할 수 있어 기록하지만, 아이콘 순서는 해명 대상이 아니다. 대신 `updated_at`만 남긴다.
- **설계 제안** REVIEW_ONLY 세션: GET 허용(홈이 REVIEW_ONLY에도 보이므로 저장된 순서를 적용해야 함, 숨김은 A-45로 무시), PUT은 `REVIEW_ONLY_WRITE_PATHS`에 넣지 않아 미들웨어에서 403 `MODE_RESTRICTED`. A-33의 "알림 설정은 PC 세션에서만 변경"과 같은 선이다. 홈의 `[화면 설정]` 버튼은 REVIEW_ONLY에서 숨긴다(두 구역 모두 저장 불가). **확정**(2026-10-29, O-18 해소).
- `GET /me`는 바꾸지 않는다. `/me/capabilities`는 T35에서 `roles` 객체로 바뀌었다(4장, API 문서 §4). 홈은 로그인 뒤 `/me/home-layout`·`/notifications`·`/notifications/summary`를 각각 읽는다(합치지 않음 — 알림 실패가 런처를 막지 않게).

## 8. 권한·보안

- 순서는 **권한을 주지도 빼지도 않는다**. 런처에 없는 화면의 주소를 직접 열면 지금과 똑같이 서버가 권한을 검사한다. ~~표시 조건(4장)은 프론트 편의이며, 보이는 집합 = `show(reviewOnly, can)`이다(A-45 전에는 `&& !hidden.includes(id)`, 이제 `hidden`은 무시).~~ (A-46으로 대체) 12개는 언제나 보이고 흐림(4장 `blockOf`)은 프론트 편의다. 흐린 타일의 `href`는 그대로라 주소를 직접 열 수 있지만 서버가 매 요청 권한·세션 모드를 검사한다(규칙 6).
- 서버는 레지스트리 밖 ID를 저장하지 않는다(임의 문자열 저장 방지). 저장 값은 사용자 본인만 읽고 쓴다(`actor.user_id`로만 조회, 다른 사용자 ID를 받는 경로 없음).
- 알림 패널은 서버가 권한을 다시 검사한 결과(`accessible`)만 쓴다. 접근 불가 항목은 제목·번호·링크를 만들지 않는다(규칙 6·7). 클라이언트에 알림 내용을 저장하지 않는다(A-40).
- 변경 요청은 세션 CSRF 검사·`Idempotency-Key` 헤더 요구를 그대로 따른다.

## 9. 접근성

- 모든 아이콘 전용 버튼: `aria-label`(= 레지스트리 라벨 또는 "홈"/"모든 화면"/"알림"), 44×44px 이상, 2px `reagent` 포커스 링(2px 띄움), 툴팁은 포커스에서도 보임. 아이콘 SVG는 `aria-hidden="true" focusable="false"`.
- 런처 타일은 링크(`<a>`)라 Enter로 이동, 라벨은 보이는 글자이므로 `aria-label` 중복 금지.
- 흐린 타일(A-46): 링크 그대로 두어 Tab으로 닿고 이름(보이는 라벨)이 그대로 읽힌다. `aria-disabled="true"`로 쓸 수 없음을 알리고, 자물쇠(`aria-hidden`)와 옅은 모양으로 색 말고도 구분한다. 누르거나 Enter를 누르면 이동 대신 안내를 띄운다. 안내 영역은 늘 DOM에 있는 `role="status"`(`aria-live="polite"`)라 바뀐 글이 읽히고, 비어 있을 때는 면이 없다. 같은 글을 다시 띄우면 다시 읽히지 않을 수 있다(시간만 새로 잼).
- 편집 모드(3.5, A-45): 타일은 `<button aria-pressed>`이고 이동하지 않는다. 끌기에는 누르기 두 번(집기 → 놓을 자리)과 키보드(Space·화살표·Space, Esc 되돌리기) 대안이 있다(WCAG 2.5.7). 대안 안내는 `aria-describedby`로 읽힌다. 옮길 때마다 `role="status"`, 저장 실패는 `role="alert"`. 들어갈 때 첫 타일, 끝날 때 `[화면 설정]`으로 포커스. 누름 영역은 타일 전체(112px 이상).
- 팝오버: 트리거 `aria-expanded`/`aria-controls`, Esc 닫기 + 포커스 복귀, focusout으로 닫기, 바깥 클릭 닫기(기존 HeaderMenu 코드 재사용).
- 화면 설정 창: `role="dialog" aria-modal="true" aria-label="화면 설정"`, 열림 포커스 이동·Esc 닫기·포커스 복귀. ~~순서 버튼은 `disabled`를 끝 줄에만 주고 결과를 `role="status"`로 알린다.~~ (A-45로 대체: 창에 순서 버튼 없음, 편집 모드에서 알림) 체크박스는 라벨 전체(44px)가 누름 영역(DESIGN.md).
- 배지 글자 대비·면 색은 DESIGN.md 배지 규칙 그대로. 안 읽은 알림 강조는 굵기 + 점(색만으로 구분하지 않음).
- `prefers-reduced-motion: reduce`에서 `scale(0.98)` 제거(기존 전역 규칙). 편집 모드의 비켜서는 움직임(FLIP)도 끈다.

## 10. 오류·빈 상태

| 상황 | 표시 |
|---|---|
| 알림 0건 | 패널에 `알림이 없습니다.`(기존 문구) + `[모두 보기]`는 유지 |
| `GET /notifications` 실패 | 패널에 `role="alert"` `알림을 불러오지 못했습니다.` + `[다시 시도]` 보통 버튼. 런처는 정상 표시 |
| `GET /notifications/summary` 실패 | 배지 없음(기존 동작) |
| `GET /me/home-layout` 실패 | 기본 순서·숨김 없음으로 표시하고 홈 머리줄 아래 알림 띠(info) `화면 설정을 불러오지 못해 기본 배치로 보여 줍니다.` 화면 설정 창의 `[홈 아이콘 순서 변경]`은 비활성(덮어쓰기 방지, A-45 전에는 저장 버튼) |
| ~~전부 숨김(보이는 타일 0개)~~ | (A-45로 대체) 숨김이 없어 이 상태는 생기지 않는다(노트 찾기·검토하기·알림은 항상 보임). 빈 상태 문구는 삭제 |
| PUT 422 | 편집 모드 그리드 아래 `role="alert"`에 `message` + `fields` 값 연결(알림 설정과 같은 방식). 편집 모드와 초안 순서 유지(A-45) |
| PUT 403 `MODE_RESTRICTED`/`CSRF_FAILED`, 네트워크 오류 | 같은 자리에 서버 `message` 표시, 네트워크 오류는 `저장하지 못했습니다. 다시 시도하세요.` 편집 모드와 초안 유지 |
| REVIEW_ONLY에서 작성·관리 주소 직접 열기 | 본문 `이 화면은 검토 전용 모드에서 열 수 없습니다.` |
| 흐린 타일 누르기(A-46) | 이동하지 않고 화면 아래 안내 약 4초: `접근 권한이 없는 화면입니다.` 또는 검토 전용 세션이면 `검토 전용 모드에서는 열 수 없는 화면입니다.` |
| `GET /me/capabilities` 실패(A-46) | 역할이 없는 것으로 보고 역할이 필요한 타일을 흐리게 그린다(그리드는 그대로). 나중에 다시 읽기가 실패하면 마지막으로 읽은 값을 둔다 |

## 11. 결정 필요

| ID | 결정할 사항 | 임시 기준 | 결정 시점 |
|---|---|---|---|
| O-18 | REVIEW_ONLY(휴대폰) 세션이 홈 아이콘 설정을 **저장**할 수 있는가 | 읽기만 허용, 저장은 403 `MODE_RESTRICTED`, `[화면 설정]` 버튼 숨김(A-33과 같은 선). 허용으로 바꾸면 `REVIEW_ONLY_WRITE_PATHS`에 `me/home-layout` 한 줄 추가와 버튼 표시만 바뀐다 → **확정 2026-10-29: 임시 기준대로 읽기만**(A-44에 함께 기록) | 해소 |

## 12. 문서 변경 목록 (T27에서 같은 변경으로 반영)

| 문서 | 변경 |
|---|---|
| `docs/product/prd.md` | **FR-027** (P1): 홈 런처 화면·화면 계층·사용자별 아이콘 배치·상단 줄. 6장 표에 한 줄 추가 |
| `docs/decisions/decision-log.md` | **A-44**(확정 2026-10-29): 1단계 홈 + 2단계 화면, 분류 메뉴 제거, 아이콘 런처·최근 알림·화면 설정(아이콘 + 알림 설정), 아이콘 전용 상단 줄(로그아웃은 글자). **D-25**: `HomeLayout`을 accounts에 두고 감사기록 없음·요청키 헤더만·PUT 전체 교체. **O-18** 위 표. 4장 범위 변경 기록에 한 줄 |
| `docs/product/functional-spec.md` | **SC-14 홈** 추가(1장 표, P1). SC-03 하루 작성 주소 `#/daily`. "모바일에는 SC-02/04/05/08…" 문장에 SC-14 추가. 분류 메뉴(기록·검토·자료·관리)를 언급한 문장을 "홈 런처·모든 화면 팝오버"로 바꿈 |
| `docs/design/api-and-permissions.md` | 4장 표에 `GET/PUT /me/home-layout` 행. 3장 모드 가드 표에 "개인 화면 설정 저장: REVIEW_ONLY 불가" 행 |
| `docs/design/data-model.md` | `HomeLayout` 표·제약(사용자 1:1, JSON 목록, 레지스트리 검증은 서비스) |
| `docs/design/architecture.md` | 프론트 화면 계층(홈 → 2단계) 한 단락, `HeaderMenu` 제거 |
| `docs/plans/implementation-plan.md` | **T27** 홈 런처·화면 계층(아래 13장 단계) |
| `docs/plans/traceability.md` | `FR-027 | T27 | AT-082, AT-083, AT-084, AT-085`. FR-020 행에 AT-085 추가 |
| `docs/testing/acceptance-and-operations.md` | **AT-082** 홈 계층·런처 표시 조건, **AT-083** 아이콘 설정 저장·검증·격리, **AT-084** 상단 줄·팝오버 접근성, **AT-085** 홈 최근 알림 패널 |
| `DESIGN.md` | 헤더·메뉴 절에 "모든 화면 팝오버는 트리거 아래 작은 면(아래 그림자만)으로 둔다"는 예외 한 줄, 런처 타일 규칙 한 줄 |
| `CLAUDE.md` | 현재 단계 문단에 T27 언급(선택) |
| `CHANGELOG.md` | 날짜별 요약 |

## 13. 시험

### 13.1 백엔드 pytest — `backend/tests/integration/test_home_layout.py` (설계 제안)

`tests/conftest.py`의 `actor_for`·`meta`와 `test_notification_preferences.py` 꼴을 따른다.

1. `test_default_layout`: 저장 전 GET = 기본 순서 전체, `hidden == []`.
2. `test_put_replaces_and_returns_normalized`: 일부 순서만 보내면 나머지가 기본 순서로 뒤에 붙는다.
3. `test_unknown_id_rejected`: `order=["daily","xyz"]` → `ValidationFailedError`, `fields["order"]`에 `xyz`.
4. `test_duplicates_rejected`: `order=["daily","daily"]`, `hidden=["search","search"]` 각각 422.
5. `test_non_list_and_extra_keys_rejected`: `order="daily"`, `{"foo": 1}` 422.
6. `test_hidden_persists_and_is_per_user`: writer가 `hidden=["audit"]` 저장, reviewer GET은 `hidden == []`.
7. `test_new_registry_id_is_appended`(monkeypatch `LAUNCHER_IDS`에 `"zzz"` 추가): 저장된 행을 다시 읽으면 `zzz`가 맨 뒤.
8. `test_hidden_does_not_change_capabilities`: `hidden=["permissions"]` 뒤 `GET /me/capabilities` 결과가 같다.
9. `test_no_audit_event`: 저장 후 `AuditEvent`에 `home_layout` 관련 행이 없다.
10. `tests/security/test_mobile_mode.py`에 추가: REVIEW_ONLY GET 200, PUT 403 `MODE_RESTRICTED`.
11. `tests/security/test_auth.py`에 추가: 비로그인 GET/PUT 403 `AUTHENTICATION_REQUIRED`; PUT에 `Idempotency-Key` 없으면 400.

### 13.2 E2E 영향 (기존 시험 이동)

- `frontend/tests/e2e/helpers.ts`: `openMenu(page, category, item)` 삭제 → `openScreen(page, label)`: 2단계면 `button "모든 화면"`을 눌러 `navigation "모든 화면"`의 링크를, 홈이면 바로 홈 그리드(`navigation "모든 화면"`)의 링크를 누른다(버튼 존재 여부로 분기). `loginAs`는 `button "로그아웃"` 대기 그대로(홈에도 있음).
- 호출처 라벨을 새 라벨로 바꾼다(총 21개 spec, 59곳): `catalog`, `daily-notes`, `assets`, `autosave`, `analytics`, `extraction-preview`, `import-wizard`, `history`, `note-clipboard`, `mobile-review`, `notifications`, `operations`, `password-reset`, `permissions`, `projects`, `review`, `templates`, `search`, `note-copy`, `reflow`, `header-menu`.
- 특별 처리:
  - `header-menu.spec.ts` **삭제**, 내용은 `home-launcher.spec.ts`로 대체(배지 시험 포함).
  - `note-copy.spec.ts:36` `goto("/#/")`로 하루 작성을 기대 → `/#/daily`.
  - `reflow.spec.ts:6` `ROUTES`에 `"#/daily"` 추가(`"#/"`는 홈으로 남김).
  - `mobile-review.spec.ts:29-33`, `permissions.spec.ts:36`, `operations.spec.ts:28`: "분류 버튼 없음" 단언 → 홈 그리드에 해당 링크(`노트 쓰기`·`사용자·권한`·`서버·백업`) `toHaveCount(0)`. (A-46으로 대체) 링크는 있고 `aria-disabled="true"`, 누르면 안내·주소 그대로. 흐린 타일은 Playwright가 사용 불가로 보아 기다리므로 `click({ force: true })`로 누르고, `openScreen`도 방금 받은 권한으로 아직 흐린 타일을 누를 수 있게 `force`로 누른다.
  - `templates.spec.ts:13,16`·`operations.spec.ts:8`은 화면 안 h1·버튼이라 그대로.
  - `notifications.spec.ts:38` "다른 화면으로 가면 배지를 다시 읽는다" → 종 배지로 확인.
  - (T35) `home-launcher.spec.ts`의 `/me/capabilities` 스텁 본문은 `roles: { manager, approver, author }` 모양으로(A-57 전에는 `author_project_ids`), 흐림 단언 대상은 열람 화면(측정 결과 등)이 아니라 역할이 필요한 타일(서버·백업·노트 쓰기)로 바꾼다. 스텁의 역할은 Author 또는 Approver 중 하나(A-61, 둘 다 false인 활성 사용자는 없음). 세부는 [T35 명세](t35-minimal-permissions-spec.md) 7.1·11.2·12.4.

### 13.3 새 E2E — `frontend/tests/e2e/home-launcher.spec.ts` (설계 제안)

1. **홈 그리드·계층**(AT-082): 로그인 → `#/`에 날짜·`…님`·`[화면 설정]`·12개 링크(E2E_USER는 관리자). 타일 클릭 → `#/analytics`, 상단 줄 제목 "측정 결과", 홈 버튼 → `#/`. 휴대폰 컨텍스트(REVIEW_ONLY)는 ~~링크 3개만~~ (A-46으로 대체) 링크 12개, 노트 쓰기는 `aria-disabled`이고 누르면 모드 안내, `[화면 설정]` 없음. 권한 없는 사용자의 흐린 타일(홈·팝오버, 안내 4초 뒤 사라짐), 권한 읽기 실패, 누를 때 권한 다시 읽기 시험 추가.
2. **최근 알림 패널**(AT-085): 검토 요청 1건 만든 뒤 수신자 홈에 굵은 항목 1개, 클릭 → `#/notes/…/revisions/…`, 돌아오면 굵기 해제. `[모두 보기]` → `#/notifications`. `/notifications`를 `route`로 500 응답시키면 alert + 다시 시도.
3. **모든 화면 팝오버**(AT-084): 2단계에서 버튼 → `aria-expanded=true`, Tab이 첫 타일로, Esc → 닫히고 버튼 포커스, 바깥 클릭 닫힘, 타일 클릭 이동 후 닫힘, 현재 화면 타일 `aria-current="page"`.
4. **아이콘 전용 상단 줄 접근성**(AT-084): `getByRole("link", {name: "홈"})`, `("button", {name: "모든 화면"})`, `("link", {name: "알림"})` 존재, 각 bounding box 44px 이상, 포커스 때 `role="tooltip"` 보임, `#/notifications`에서 종에 `aria-current="page"`.
5. **화면 설정 저장**(AT-083): `[화면 설정]` → `변경 이력 표시` 체크 해제, `측정 결과 위로` 2번 → 저장 → 리로드 → 홈에 변경 이력 없음·측정 결과 순서 반영, 팝오버도 같은 순서. `[기본값으로]` → 저장 → 원복. 전체 레지스트리 ID로 `apiCall PUT`이 200(프론트·서버 레지스트리 일치 확인). 알림 구역에서 `메뉴에 안 읽은 알림 수 표시` 끄고 저장 → 종 배지 사라짐, 알림 화면의 설정도 같은 값. (A-45로 대체: 4열 그리드·끌기·누르기·키보드·취소·Esc·숨김 무시 시험으로 바꿈)

실행 결과는 구현 작업 기록에 적는다. 이 문서는 어떤 시험도 통과했다고 주장하지 않는다.

## 14. 구현 순서 (T27, 작게 나눈 단계)

프론트·백엔드가 병렬로 갈 수 있도록 파일 범위를 나눴다. 1단계(계약) 뒤에는 서로 기다릴 필요가 없다.

| 단계 | 담당 | 내용 | 건드리는 파일 |
|---|---|---|---|
| 1 | 아키텍트 | 레지스트리 ID 12개·API 모양을 이 문서로 고정(완료) | 이 문서 |
| 2 | backend | RED: `test_home_layout.py` 9건 + 모드·인증 2건 → 실패 확인 | `backend/tests/integration/test_home_layout.py`, `backend/tests/security/test_mobile_mode.py`, `backend/tests/security/test_auth.py` |
| 3 | backend | 모델·마이그레이션·레지스트리·서비스·엔드포인트 → GREEN. 커밋 `feat: per-user home launcher layout api` | `backend/apps/accounts/models.py`, `backend/apps/accounts/migrations/0004_homelayout.py`, `backend/apps/accounts/home_layout.py`(신규), `backend/apps/accounts/api.py`(`me/home-layout` 경로) |
| 4 | frontend | 레지스트리·아이콘·런처 타일 컴포넌트(홈·팝오버 공용) | `frontend/src/features/home/registry.ts`, `icons.tsx`, `LauncherGrid.tsx`(신규), `frontend/src/styles.css`(`.launcher*`, `.home*`, `.icon-button`, `.tooltip` 추가, `.menu-*` 삭제) |
| 5 | frontend | 홈 화면(머리줄·그리드·최근 알림 패널) + 라우팅(`#/`→홈, `#/daily`) + REVIEW_ONLY 안내 | `frontend/src/features/home/HomePage.tsx`, `RecentNotifications.tsx`(신규), `frontend/src/main.tsx` |
| 6 | frontend | 2단계 상단 줄(아이콘 버튼·툴팁·팝오버) + `HeaderMenu` 삭제 | `frontend/src/features/nav/TopBar.tsx`, `AllScreensPopover.tsx`, `IconButton.tsx`(신규), `frontend/src/features/nav/HeaderMenu.tsx`(삭제), `frontend/src/main.tsx` |
| 7 | frontend | 알림 설정 공용 컴포넌트 추출 + 화면 설정 창(홈 아이콘 구역 + 알림 구역) | `frontend/src/features/notifications/NotificationSettings.tsx`(신규), `NotificationsPage.tsx`(Settings 제거·import), `frontend/src/features/home/ScreenSettingsDialog.tsx`(신규) |
| 8 | frontend | E2E 이동(13.2) + 새 spec(13.3). 커밋 `feat: home launcher and page hierarchy` | `frontend/tests/e2e/helpers.ts`, `home-launcher.spec.ts`(신규), `header-menu.spec.ts`(삭제), 13.2의 spec 20개 |
| 9 | 양쪽 | 문서 변경(12장), CHANGELOG. 커밋 `docs: record home launcher decisions (A-44, FR-027, T27)` | 12장 목록 |
| 10 | code-reviewer | 권한 우회 없음(숨김≠권한), 접근성 체크, DESIGN.md 준수 확인 | — |

단계 4~7은 프론트 한 사람이 순서대로 하되, 2~3(백엔드)과 동시에 진행한다. 5단계는 `/me/home-layout`이 없어도 기본 배치로 동작하므로(10장 실패 처리) 백엔드 완료를 기다리지 않는다. 백엔드는 `frontend/` 아래를, 프론트는 `backend/` 아래를 건드리지 않는다.

## 15. 위험

| 위험 | 대응 |
|---|---|
| `#/`의 의미가 바뀌어 기존 북마크·e2e·`loginAs` 뒤 흐름이 깨짐 | 13.2에 영향 파일 전부 열거. 하루 작성은 `#/daily`로만 접근. 릴리스 노트에 주소 변경 명시 |
| 프론트·서버 레지스트리 어긋남(한쪽에만 ID 추가) | AT-083에서 전체 ID로 PUT 200 확인. 새 화면 추가 절차를 4장에 명시 |
| 아이콘만 있는 상단 줄은 이름을 모르면 쓰기 어렵다 | 툴팁은 포커스에도 보임, 팝오버 타일은 라벨 표시, 홈 그리드는 라벨 상시 표시 |
| 팝오버가 DESIGN.md "떠 있는 카드 금지"와 충돌 | 아래 그림자만·아래 모서리 16px·640px 이하 전체 너비로 기존 메뉴 모양을 유지하고 DESIGN.md에 예외 한 줄(12장) |
| 홈에서 알림 API 실패가 런처까지 가림 | 요청 3개를 분리하고 실패는 패널 안에서만 표시(10장) |
| ~~전부 숨겨 홈이 비어 보임~~ | A-45로 숨김을 없애 해소 |
| ~~REVIEW_ONLY 사용자가 PC에서 숨긴 설정 때문에 휴대폰에서 화면을 못 찾음~~ | A-45로 숨김을 없애 해소(예전에 저장된 `hidden`도 무시) |
| 끌기만으로는 손 떨림·보조기기 사용자가 순서를 못 바꿈 | 누르기 두 번·키보드 대안(3.5, WCAG 2.5.7) |
| 감사기록을 남기지 않는 결정이 알림 설정(기록함)과 비대칭 | D-25에 이유 기록. 나중에 필요하면 `append_event` 한 줄 추가로 끝남 |
