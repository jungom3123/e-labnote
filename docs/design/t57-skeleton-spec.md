# T57 스켈레톤 로딩 화면 명세

> 상태: 확정(책임자 결정 2026-12-02, A-238~A-240) + 설계 제안(D-94~D-98) + 결정 필요(O-112·O-113) · 갱신: 2026-12-02 · 관련: [결정 기록](../decisions/decision-log.md) A-238~A-240·D-94~D-97·O-112·O-113, [구현 계획](../plans/implementation-plan.md) T57, [추적표](../plans/traceability.md), [DESIGN.md](../../DESIGN.md), [T38~T42 명세](t38-t42-flat-ux-spec.md)(로딩 버튼·오류 배너), [T34 명세](t34-workspace-tabs-spec.md)(A-98)

## 1. 목표와 범위

- **목표:** 자료를 읽는 동안 빈 화면·`불러오는 중` 글자·잘못 보이는 빈 상태 문장 대신, 그 화면의 실제 배치를 닮은 회색 틀을 보여 준다. 자료가 와도 화면이 눈에 띄게 밀리지 않는다.
- **범위:** 프론트엔드(`frontend/`)만 바꾼다. **서버·API·권한·데이터 모델은 바꾸지 않는다**(백엔드 작업 없음). 새 npm 패키지를 더하지 않는다.
- **낱말:** 이 문서에서 **스켈레톤**은 읽는 동안 자리를 채우는 회색 틀 전체, **뼈대**는 그 안의 회색 막대 하나다. **첫 읽기**는 화면이나 영역이 그려진 뒤 그 자료의 첫 응답(성공이든 실패든)이 오기 전까지, **다시 읽기**는 이미 내용을 보여 준 뒤의 모든 읽기다.

## 2. 결정

확정(책임자 결정 2026-12-02):

| ID | 내용 |
|---|---|
| A-238 | **움직임:** 뼈대는 천천히 맥박친다(배경색이 `--c-line`↔`--c-paper`, 한 주기 1200ms, D-98). 색은 기존 토큰뿐이다(새 색·새 투명도 값 없음). `prefers-reduced-motion: reduce`에서는 움직이지 않는다. 새 토큰 하나 `--motion-skeleton: 1200ms` |
| A-239 | **지연:** 읽기가 300ms보다 길어질 때만 스켈레톤이 보인다. 그 전에는 그 자리가 비어 있다. 새 토큰 하나 `--motion-skeleton-delay: 300ms` |
| A-240 | **모양:** 화면마다 실제 배치를 따르는 스켈레톤을 공용 부품 몇 개로 만든다. 자료가 와도 배치가 눈에 띄게 밀리지 않는다 |

설계 제안(요구사항에 없어 이 명세가 정한 **가정**이다):

| ID | 내용 |
|---|---|
| D-94 | **지연은 CSS만으로:** 스켈레톤 상자에 300ms짜리 `visibility: hidden` 애니메이션을 건다(3.3). JS 타이머를 쓰지 않는다. 기다리는 동안에도 자리는 차지해서 빈 자리 → 스켈레톤으로 바뀔 때 밀리지 않는다. 이 지연은 움직임이 아니라 나타나는 시점이므로 동작 줄이기에서도 그대로다 |
| D-95 | **접근성:** 스켈레톤 상자에 `aria-busy="true"`, 그 안에 화면에 안 보이는 상태 문장 하나(`role="status"`, `불러오는 중이에요`). 뼈대는 글자 없는 빈 요소다. 되풀이되는 표 행은 `aria-hidden="true"`. 근거: `aria-busy`만으로는 낭독기가 말하지 않고, 뼈대마다 읽히면 시끄럽다. 상자가 `visibility: hidden`인 300ms 동안은 상태 문장도 낭독기에 없으므로 빠른 응답에서는 말하지 않는다 |
| D-96 | **보이는 조건:** 첫 읽기에만 보인다. 실패하면 사라진다. 다시 읽기에는 보이지 않는다. 읽은 결과가 0건이면 스켈레톤이 아니라 기존 빈 상태다. 행 수를 모르는 곳은 표 5행·목록 3줄로 고정한다(4장) |
| D-98 | **맥박은 배경색으로:** 투명도 값(`0.5`)을 새로 만들지 않고 뼈대 `background-color`가 `--c-line`↔`--c-paper`(둘 다 기존 토큰)로 오간다. 동작 줄이기에서는 `--c-line`에 멈춘다 |
| D-97 | **두지 않는 곳:** 로그인 확인 전 빈 화면, 입력하며 찾는 제안 목록, 선택칸의 선택지, 버튼을 눌러 받는 결과(로딩 버튼 규칙 A-116), 그 밖에 5.3의 목록 |

결정 필요:

| ID | 내용 | 임시 기준 | 결정 시점 |
|---|---|---|---|
| O-112 | 승인된 두 토큰 밖의 숫자: 뼈대 폭 단계(전체 `100%`·짧게 `50%`), 뼈대 최소 폭(`--space-xxl` × 2 = 64px), 고정 행 수(표 5·목록 3). 맥박은 투명도 값을 새로 두지 않고 뼈대 배경색을 `--c-line`↔`--c-paper`로 오가게 해 풀었다(D-98, 설계 제안, 오케스트레이터 결정 2026-12-02) | 이 값으로 구현한다 | 구현 뒤 책임자 화면 검토 |
| O-113 | 화면 머리의 제목 뼈대는 종이색(`--c-paper`) 바탕 위라 `--c-line`이 옅게 보인다(대비 약 1.1:1). 기존 회색만 쓴다는 A-238 때문에 더 진한 색을 쓰지 않았다 | `--c-line` 그대로 | 구현 뒤 실제 브라우저 점검에서 잘 안 보이면 |

## 3. 공용 부품

### 3.1 파일과 이름

새 파일 `frontend/src/features/feedback/Skeleton.tsx` 하나에 아래 여섯 개를 내보낸다. 화면별 스켈레톤은 이 부품을 조합해 **각 화면 파일 안**에 둔다(따로 모으는 파일을 만들지 않는다).

| 이름 | 속성 | 그리는 것 |
|---|---|---|
| `Skeleton` | `className?: string`, `children: ReactNode` | 스켈레톤 상자. `<div className="skeleton {className}" aria-busy="true"><span className="sr-only" role="status">불러오는 중이에요</span>{children}</div>` |
| `Bone` | `kind?: "title" \| "heading" \| "text" \| "label" \| "field" \| "avatar"`(기본 `"text"`), `short?: boolean` | 뼈대 하나. `<span className="bone bone-{kind}" />`, `short`이면 `short` 클래스. 자식·글자 없음 |
| `SkeletonRows` | `cols: number`, `rows?: number`(기본 5) | 실제 `<table>` 안에서 `<tbody>` 자리에 놓는 표 행. `<tbody className="skeleton" aria-busy="true">`, 행마다 `cols`개의 `<td><Bone /></td>`. 첫 행 첫 칸에만 상태 문장(`sr-only` `role="status"`)을 넣고, 첫 행의 나머지 칸과 둘째 행부터는 `aria-hidden="true"` |
| `SkeletonLines` | `rows?: number`(기본 3), `avatar?: boolean` | 목록 줄. `<div className="skeleton-lines" aria-hidden="true">` 안에 줄(`div.skeleton-line`)마다 `Bone` 하나, `avatar`면 앞에 `Bone kind="avatar"` |
| `SkeletonField` | 없음 | 입력 칸 하나. `<div className="skeleton-field"><Bone kind="label" short /><Bone kind="field" /></div>` |
| `SkeletonCard` | `frame: string`, `lines?: 1 \| 2`(기본 2), `icon?: boolean` | 타일·카드 하나. `<div className={frame}>` 안에 (`icon`이면 `Bone kind="avatar"`) + `Bone` + (`lines`가 2면 `Bone kind="label" short`). `frame`은 실제 화면이 쓰는 틀 클래스 이름(`launcher-tile`·`chip`·`project-card`·`status-card`·`board-card`)이라 테두리·둥글기·높이가 실제와 같다 |

- `SkeletonLines`·`SkeletonField`·`SkeletonCard`·`Bone`은 `Skeleton` 안에 넣어 쓴다. `SkeletonRows`만 혼자 쓴다(그 자체가 상자다).
- **영역 하나에 상자 하나**(`Skeleton` 또는 `SkeletonRows`)다. 그래야 상태 문장이 영역마다 하나다.
- 스켈레톤 안에는 누를 수 있는 것(`button`·`a`·`input`)과 `data-coach`를 두지 않는다.

### 3.2 뼈대 종류와 크기(기존 토큰만)

| `kind` | 막대 높이 | 위아래 여백(줄 높이를 채움) | 쓰는 곳 |
|---|---|---|---|
| `title` | `--font-display` | `(--line-display − --font-display) / 2` | `h1` 자리 |
| `heading` | `--font-title` | `(--line-title − --font-title) / 2` | `h2` 자리 |
| `text` | `--font-body` | `(--line-body − --font-body) / 2` | 본문 한 줄 |
| `label` | `--font-label` | `(--line-label − --font-label) / 2` | 라벨·정보 줄·작은 글자 |
| `field` | `--line-body + --space-lg`(= 입력칸 최소 높이 40px) | 없음 | 입력칸·선택칸 |
| `avatar` | `--space-xxl` 정사각형, 둥글기 50% | 없음 | 아바타·타일 아이콘 |

막대 높이 + 위아래 여백 = 실제 글자 한 줄의 높이라서, 자료가 와도 줄 높이가 같다.

### 3.3 CSS(`frontend/src/styles.css`에 한 블록으로 더한다)

```css
/* :root 움직임 토큰 옆에 */
--motion-skeleton: 1200ms; /* 스켈레톤 뼈대 맥박 한 주기(A-238) */
--motion-skeleton-delay: 300ms; /* 이 안에 응답이 오면 스켈레톤이 보이지 않는다(A-239) */

/* 스켈레톤(T57). 300ms 동안 자리만 차지하고 보이지 않는다. 움직임이 아니라 동작 줄이기에서도 같다 */
.skeleton { animation: skeleton-wait var(--motion-skeleton-delay); }
@keyframes skeleton-wait { from, to { visibility: hidden; } }
:where(div.skeleton) { display: grid; gap: var(--space-md); } /* 실제 배치 클래스를 같이 주면 그쪽이 이긴다 */

.bone { display: block; width: 100%; min-width: calc(var(--space-xxl) * 2); max-width: 100%; border-radius: var(--radius); background-color: var(--c-line); }
.bone.short { width: 50%; }
.bone-title { height: var(--font-display); margin-block: calc((var(--line-display) - var(--font-display)) / 2); }
.bone-heading { height: var(--font-title); margin-block: calc((var(--line-title) - var(--font-title)) / 2); }
.bone-text { height: var(--font-body); margin-block: calc((var(--line-body) - var(--font-body)) / 2); }
.bone-label { height: var(--font-label); margin-block: calc((var(--line-label) - var(--font-label)) / 2); }
.bone-field { height: calc(var(--line-body) + var(--space-lg)); }
.bone-avatar { flex: none; width: var(--space-xxl); min-width: 0; height: var(--space-xxl); border-radius: 50%; }
.skeleton-lines { display: grid; }
.skeleton-line { display: flex; align-items: center; gap: var(--space-12); min-height: var(--row-h); }
.skeleton-field { display: grid; }

@media (prefers-reduced-motion: no-preference) { .bone { animation: skeleton-pulse var(--motion-skeleton) ease-in-out infinite; } }
@keyframes skeleton-pulse { 50% { background-color: var(--c-paper); } }
```

- 색은 `--c-line` 하나다(어두운 모드 값이 이미 있다). hex·새 `px` 값을 쓰지 않는다. `50%`·`× 2`는 O-112다.
- 뼈대는 늘 grid·flex·표 칸 안에 둔다(위아래 여백이 겹쳐 줄지 않게). `div.skeleton`의 기본 배치가 grid라 그대로 넣으면 된다.
- `SkeletonRows`는 실제 `table.data` 안에 들어가므로 행 높이가 `--row-h`로 실제 행과 같다. 좁은 열의 뼈대는 최소 폭이 지킨다.
- `.skeleton-field`의 전체 높이는 실제 `label + 입력칸` 한 칸과 같아야 한다. 구현 때 실제 칸을 재서, 사이 간격이 있으면 같은 간격 토큰을 `gap`으로 준다.
- `Skeleton`에 자기 애니메이션이 있는 클래스(`all-screens`·`notification-popover`·`stagger-in` 등)를 `className`으로 주지 않는다(지연 애니메이션을 덮는다). 그런 틀 **안에** 넣는다.

## 4. 규칙

1. **첫 읽기에만.** 조건은 늘 "첫 응답이 아직 안 옴"이다. 성공이든 실패든 첫 응답이 오면 끝난다. 5장 표의 `구동` 칸이 화면마다 쓸 상태다.
   - 이미 `null`로 "아직 없음"을 나타내는 상태는 그대로 쓴다.
   - 표에 **`loaded` 추가**라고 적힌 곳은 지금 상태가 `[]`로 시작해 읽는 중과 0건을 구분하지 못한다. `const [loaded, setLoaded] = useState(false)`를 더하고 첫 요청의 성공·실패 양쪽에서 `true`로 바꾼다. 스켈레톤 조건은 `!loaded`.
   - 표에 **`failed` 추가**라고 적힌 곳은 실패를 배너로만 알리고 상태가 없어 끝을 모른다. 실패 때 `true`가 되는 상태를 더해 스켈레톤을 끝낸다.
2. **빈 상태와 구분한다.** 읽은 결과가 0건이면 지금의 빈 상태(빈 표, `…없어요.` 문장, `td.empty`)를 그대로 보인다. 빈 상태 문장은 첫 응답이 온 뒤에만 그린다. 지금 읽는 중에 빈 상태 문장이 먼저 보이는 화면(검토하기·알림·실험·원료·로트·배합표·배합 선택 창·서버·백업의 작업 구역)은 이 작업에서 함께 고친다.
3. **다시 읽기에는 보이지 않는다.** 저장·삭제 뒤 다시 읽기, 검색어·거르기 칸 바꾸기, 주기 읽기(원본 파일 2초, 서버 상태 30초, 백업 5초), 알림·보고서 바뀜 이벤트, 개정본 고르기, 범위·프로젝트 바꾸기는 **지금 보이는 내용을 그대로 두고** 응답이 오면 바꾼다. 기준은 "보여 줄 옛 내용이 있는가"다. 옛 내용을 지우고 다시 읽는 곳(알림 팝오버를 다시 열 때, 배합표 불러오기 창에서 프로젝트를 바꿀 때)은 보여 줄 것이 없으므로 스켈레톤을 쓴다.
4. **탭 전환(A-98).** 숨은 탭은 그린 채로 남고 돌아와도 다시 읽지 않으므로 스켈레톤이 없다. 탭의 `새로 고침`은 화면을 새로 그리므로 첫 읽기다(스켈레톤이 나올 수 있다).
5. **조건부로 그린다.** 스켈레톤은 읽기가 시작될 때 그리고 끝나면 지운다(`{조건 && <Skeleton>…}`). 숨긴 채로 미리 그려 두지 않는다. 300ms는 요소가 그려진 때부터 재기 때문이다.
6. **틀은 진짜로 그린다.** 읽지 않아도 아는 것(고정 제목의 화면 머리, 구역 제목 `h2`, 거르기 칸, 표 머리 행, 묶음 제목)은 읽는 중에도 실제로 그린다. 뼈대는 자료가 들어갈 자리에만 둔다. 자료가 와야 정해지는 버튼 줄이 표 위에 있으면(보고서 찾기의 복사 버튼 줄) 읽는 중에도 잠긴 채로 그려 표가 밀리지 않게 한다.
7. **실패 표시는 그대로.** 오류 배너(`showError`·`banner`), `role="alert"` 문단, `다시 시도`·`다시 불러오기` 버튼, `찾을 수 없어요.`·`볼 수 없는 보고서예요.` 안내는 바꾸지 않는다. 스켈레톤만 사라진다.
8. **휴대폰 폭(375px).** 스켈레톤은 실제 내용과 같은 클래스 안에 있어 같은 반응형 규칙을 따른다. 표는 실제처럼 `.scroll-x` 안에서만 가로로 넘긴다. 쪽 전체가 가로로 넘치지 않는다.
9. **다른 움직임과 함께.** 목록 첫 등장 순차 페이드(A-213)와 화면 전환 페이드(A-212)는 그대로다. 스켈레톤이 사라진 자리에 실제 행이 순차 페이드로 나온다.

## 5. 화면·영역 목록

`지금` 칸은 현재 코드가 읽는 중에 보이는 것이다. 경로는 모두 `frontend/src/features/` 아래다. 화면은 `frontend/src/main.tsx`의 `screenFor`가 주소로 고른다(주소 19가지, 화면 컴포넌트 18개). 여기에 홈, 로그인·암호 재설정, 검토 전용 안내를 더해 21줄이다.

### 5.1 화면(21줄)

| # | 화면(주소) | 파일 | 지금 | 스켈레톤 | 구동 |
|---|---|---|---|---|---|
| 1 | 홈(`#/`) | `home/HomePage.tsx` | 머리만. 아래 세 영역은 5.2의 1~3 | 5.2의 1~3 | — |
| 2 | 검토하기(`#/reviews`) | `reviews/ReviewInbox.tsx` | `items`가 `[]`로 시작해 `지정된 검토 요청이 없어요.`가 먼저 보임 | 목록 자리에 `SkeletonLines` | `loaded` 추가 |
| 3 | 알림(`#/notifications`) | `notifications/NotificationsPage.tsx` | `items`가 `[]`라 `알림이 없어요.`가 먼저 보임 | `.sections` 자리에 구역 하나(`section.panel` 안 `Bone kind="heading" short` + `SkeletonLines`) | `loaded` 추가(`load()`의 첫 응답) |
| 4 | 보고서 찾기(`#/search`) | `search/SearchPage.tsx` | `list.rows === null`이면 구역 제목만 | 실제 표 머리(6열) + `SkeletonRows cols={6}`. 복사 버튼 줄은 잠긴 채 그림 | `list.rows === null` |
| 5 | 보고서 열람(`#/notes/…`) | `history/NoteHistoryPage.tsx` | `h1` `보고서`만, 실패는 배너만 | 머리: `h1` 자리 `Bone kind="title" short`, 정보 줄 `Bone kind="label"`. 구역 하나: `SkeletonField`(개정본 칸) + `Bone` 3줄. `버전 비교` 구역은 개정본이 둘 이상일 때만 생기므로 없음 | `loaded` 추가(개정본 목록과 고른 개정본을 받았거나 실패하면 `true`) |
| 6 | 티켓(`#/tickets`) | `tickets/TicketsPage.tsx`, `TicketTree.tsx`, `TicketBoard.tsx` | `tickets`가 `[]`라 머리만 있는 표·빈 보드 | `TicketTree`·`TicketBoard`에 `loading` 속성을 더한다. 목록: `tbody` 자리에 `SkeletonRows cols={6 + fields.length}`. 보드: 실제 세 열(`h3`는 숫자 없이) 안에 `SkeletonCard frame="board-card" lines={1}` 2개씩 | `loaded` 추가(첫 `reload()`가 끝나면 `true`) |
| 7 | 티켓 상세(`#/tickets/키`) | `tickets/TicketDetailPage.tsx`(`TicketDetail`) | `<div className="page" aria-busy="true" />`(빈 화면), 실패는 배너만 | 머리 `Bone kind="title" short`(창에서는 `heading`) + 정보 줄 `Bone kind="label"`, `.ticket-detail` 두 구역: 왼쪽 `SkeletonField` + `Bone` 3줄, 오른쪽 `SkeletonField` 6개. 댓글 구역은 티켓을 받은 뒤 | `(!t \|\| !draft) && !failed`, `failed` 추가 |
| 8 | 내 보고서(`#/daily`) | `reports/ReportsPage.tsx` | `rows === null`이면 구역 제목만 | 실제 표 머리(5열, `작업` 열 빼고) + `SkeletonRows cols={5}` | `list.rows === null` |
| 9 | 보고서 편집(`#/reports/…`) | `reports/ReportEditPage.tsx` | 빈 `.page` | `.note-card` 틀: 머리(`Bone kind="label" short` 경로 줄 + `Bone kind="title" short`), 구역 하나에 `SkeletonField` 3개 + `Bone` 3줄 | `draft === null && !failed` |
| 10 | 사용자·권한(`#/permissions`) | `permissions/PermissionsPage.tsx` | 머리만 있는 표 | `SkeletonRows cols={5}` | `view === null && !error` |
| 11 | 변경 이력(`#/audit`) | `history/AuditPage.tsx` | 머리만 있는 표 | `SkeletonRows cols={5}` | `loaded` 추가(범위 바꾸기는 다시 읽기) |
| 12 | 서버·백업(`#/operations`) | `operations/OperationsPage.tsx` | `dash === null`이면 머리도 없는 빈 `.page` | 실제 화면 머리 + 요약 띠 자리 `Bone` 2줄 + `상태` 구역(실제 `h2`, `.status-grid`에 `SkeletonCard frame="status-card"` 4개). 5.2의 13·14 | `dash === null && !error` |
| 13 | 전체 보기(`#/overview`) | `overview/OverviewPage.tsx` | 머리만 | 세 구역의 실제 `h2`(`프로젝트`·`작성자`·`원료`) + 구역마다 `SkeletonLines` | `data === null && !error` |
| 14 | 프로젝트(`#/projects`) | `projects/ProjectsPage.tsx` | 머리만 있는 표 | `SkeletonRows cols={3}` | `loaded` 추가 |
| 15 | 배합표(`#/formulations`, `#/formulations/…`) | `formulation-table/FormulationTablePage.tsx` | 프로젝트 목록 전에는 선택칸만. 프로젝트를 고르면 `배합표가 없어요.`가 먼저 보임 | 5.2의 9·10 | — |
| 16 | 측정 결과(`#/analytics`) | `analytics/ComparisonPage.tsx` | 배합을 넣으면 머리만 있는 비교 표 | 비교 표 `tbody` 자리에 `SkeletonRows cols={columns.length + 4}` | `live && pivot === null && !alert` |
| 17 | 실험·원료(`#/catalog`) | `catalog/CatalogPage.tsx` | 원료: `[]`라 `원료가 없어요.`가 먼저 보임 | 원료 표 `SkeletonRows cols={4}`, 로트 표 `SkeletonRows cols={2}`. 5.2의 11·12 | 파일 안 `useLoad`가 `loaded`도 돌려준다(그 훅의 첫 응답) |
| 18 | 실험(`#/experiments/…`) | `experiments/ExperimentDetailPage.tsx` | `<p role="status">불러오는 중…</p>` | 머리 `Bone kind="title" short` + 정보 줄 `Bone kind="label"`, 구역 1: `SkeletonField` 4개, 구역 2: 실제 `h2` `배합` + `SkeletonLines`. 결과 표·첨부·댓글은 실험을 받은 뒤 | `state === "loading"`(`missing`·`error`는 그대로) |
| 19 | 템플릿(`#/templates`) | `templates/TemplatesPage.tsx` | 빈 목록 | 보고서 템플릿 목록 자리에 `SkeletonLines`. 5.2의 15 | `loaded` 추가 |
| 20 | 로그인, 암호 재설정(`#/reset-password`) | `auth/LoginPage.tsx`, `auth/ResetPasswordPage.tsx` | 자료를 읽지 않음 | 없음 | — |
| 21 | 검토 전용 안내(막힌 주소) | `main.tsx` | 고정 문장 | 없음 | — |

### 5.2 화면 안 영역·창(18줄, 마지막 줄이 창 네 가지라 21곳)

| # | 영역 | 파일 | 지금 | 스켈레톤 | 구동 |
|---|---|---|---|---|---|
| 1 | 홈 오늘 할 일 칩 | `home/HomePage.tsx`, `home/counts.ts` | 숫자가 올 때까지 칩이 없다가 생겨 아래를 민다 | `Skeleton className="today-chips launcher-wide"` 안에 `SkeletonCard frame="chip" lines={1}` 3개(검토 전용 세션은 2개) | `useTodayCounts`가 `loading`(두 요청이 모두 끝나면 `false`)을 더 돌려준다 |
| 2 | 홈 런처 | `home/LauncherGrid.tsx`(새 `LauncherSkeleton`), `home/HomePage.tsx` | `ready`가 될 때까지 아무것도 없음 | 묶음 제목 실제 `h2`(`기록`·`실험`·`관리`) + 묶음마다 그 묶음의 화면 수만큼 `SkeletonCard frame="launcher-tile" lines={1} icon`을 `div.launcher.launcher-wide`에. 화면 수는 `registry.ts`의 `LAUNCHER`로 이미 안다(숨김이 없다, A-45) | `!ready`(편집 모드가 아닐 때) |
| 3 | 홈 최근 알림 | `home/RecentNotifications.tsx` | `items === null`이면 제목만 | `SkeletonLines` | `items === null && !failed` |
| 4 | 알림 팝오버 | `nav/NotificationBell.tsx` | 아래 줄만 있는 빈 팝오버 | `SkeletonLines` | `items === null` |
| 5 | `모든 화면` 팝오버 | `nav/AllScreensPopover.tsx` | `items`가 `null`이면 눌러도 안 열림 | 열리고, `div.launcher.launcher-compact`에 `SkeletonCard frame="launcher-tile" lines={1}`을 `LAUNCHER` 수만큼 | `open && items === null` |
| 6 | 사이드바 `바로 가기` | `workspace/TabSidebar.tsx` | `shortcuts`가 `null`이면 구역이 없음 | 구역 틀(실제 제목) + `SkeletonLines rows={5}`. 접힌 띠에서는 그리지 않음 | `shortcuts === null` |
| 7 | 화면 설정 창의 `알림` 구역 | `home/ScreenSettingsDialog.tsx` | 제목만 | `SkeletonLines` | `loaded` 추가(`prefs`는 실패해도 `null`이라 구분이 안 됨) |
| 8 | 의견·댓글(보고서 열람·실험·티켓 상세) | `history/CommentThread.tsx` | 빈 목록, 실패는 배너만 | 목록 자리에 `SkeletonLines rows={2} avatar`. 입력칸은 그대로 그림 | `items === null && !failed`, `failed` 추가 |
| 9 | 배합표 프로젝트 카드 | `formulation-table/FormulationTablePage.tsx` | 프로젝트가 올 때까지 없음 | `Skeleton className="project-cards"` 안에 `SkeletonCard frame="project-card"` 3개. 주소에 배합이 있으면(`focus`) 카드 대신 10번 | 새 상태 `projectsLoaded`, `!projectId && !focus` |
| 10 | 배합표 구역 | 같은 파일 | `table === null` 동안 `배합표가 없어요.` | `section.panel` 안 `Bone kind="heading" short` + `SkeletonLines rows={5}`(열이 자료에 달려 표 머리를 그릴 수 없다). `배합표가 없어요.`는 응답 뒤에만 | 새 상태 `settled`(마지막으로 응답이 끝난 프로젝트 ID). `(projectId \|\| focus) && !table && settled !== projectId`. 다른 프로젝트로 바꿀 때는 옛 표가 남으므로 없음 |
| 11 | 실험·원료의 `실험` 구역 | `experiments/ExperimentsPanel.tsx` | `실험이 없어요.`가 먼저 보임 | `SkeletonRows cols={6}` | `loaded` 추가(검색·프로젝트 바꾸기는 다시 읽기) |
| 12 | 실험·원료의 `원본 파일` 구역 | `assets/AssetsPanel.tsx` | 머리만 있는 표 | `SkeletonRows cols={5}` | `loaded` 추가(2초 주기 읽기는 다시 읽기) |
| 13 | 서버·백업의 `백업 실행` 구역 | `operations/OperationsPage.tsx` | `backups`가 올 때까지 구역이 없음 | 구역 틀(실제 `h2`) + `SkeletonField` + `SkeletonLines` | `dash && backups === null && !error` |
| 14 | 서버·백업의 `대기·실패 작업` 구역 | 같은 파일 | `jobs`가 `[]`라 `없어요.`가 먼저 보임 | `SkeletonLines` | 새 상태 `jobsLoaded` |
| 15 | 측정 항목·측정 템플릿 목록, 측정 템플릿 새 버전 편집 | `measurements/MeasurementTemplatesPanel.tsx` | 빈 목록 둘, 편집은 `<p role="status">불러오는 중</p>` | 목록마다 `SkeletonLines`, 편집 자리 `SkeletonLines` | 목록: `loaded` 추가(둘이 같이 옴). 편집: `rows === null` |
| 16 | 검토하기의 `검토 대상` 구역 | `reviews/ReviewInbox.tsx` | 목록을 눌러도 응답 전에는 아무것도 없음 | 처음 열 때만 구역(`Bone kind="heading" short` + `Bone` 3줄). 다른 것을 다시 열 때는 옛 내용이 남는다 | 새 상태 `opening`(요청 중 `true`), `opening && !detail` |
| 17 | 티켓 창(목록·보드에서, 알림·멘션 링크에서) | `tickets/TicketDetailPage.tsx`(`TicketDialog`·`TicketLinkDialog`) | 빈 창 | 5.1의 7과 같은 `TicketDetail` 스켈레톤(`inDialog`) | 5.1의 7과 같음 |
| 18 | 창 네 가지: 배합 선택, 배합표 불러오기 1단계, 추출 결과 확인, 초안 인계 | `experiments/FormulationSelectDialog.tsx`, `formulation-table/ImportDialog.tsx`, `extraction-preview/ExtractionDialog.tsx`, `permissions/HandoverDialog.tsx` | 배합 선택은 `배합이 없어요.`(배합표 목록이 늦으면 `배합표가 없어요.`)가 먼저 보임. 나머지는 제목·선택칸만 | 창 본문에 `SkeletonLines`(불러오기 1단계는 `rows={1}`, 초안 인계는 `rows={2}`) | 배합 선택: `loaded` 추가 + `ExperimentDetailPage`가 `tables`를 `TableSummary[] \| null`로 넘기고 `null`이면 스켈레톤. 불러오기: `projectId && table === null && !error`. 추출: `data === null && !error`. 인계: `view === null && !error` |

### 5.3 스켈레톤을 두지 않는 곳(D-97)

- 로그인 확인 전(`main.tsx` `Gate`의 `me === undefined`): 로그인 화면이 될지 앱이 될지 몰라 빈 화면 그대로 둔다. `main.tsx`는 이 작업에서 고치지 않는다.
- 실험 내용 발췌 창(`reports/ExcerptDialog.tsx`): 실험을 받은 뒤에야 창을 그린다(첫 칸으로 포커스가 가야 하는 기존 규칙). 그대로 둔다.
- 입력하며 찾는 제안 목록(`ExperimentCombobox`·`MaterialCombobox`·`ItemPicker`·측정 결과의 배합 넣기), 선택칸의 선택지(프로젝트·담당자·검토자·저장한 표·측정 템플릿).
- 버튼을 눌러 받는 결과: 버전 비교, 의견 이력, 측정 템플릿 펼치기, 내보내기 진행(로딩 버튼·자체 진행 표시).
- 멘션 칩 이름, 프로필 사진(첫 글자가 이미 자리 표시다), 연결 신호.
- 있을 때만 생기는 구역: 실험·원료의 `옛 자료실 배합`, 보고서 열람의 `버전 비교`.
- 실험 화면의 결과 표·첨부(실험과 한 응답으로 온다).

## 6. 인수 시험

전용 FR이 없어 NFR-006에 건다. e2e는 `page.route`로 `GET /api/v1/**` 응답을 **직접 풀어 주는 문(Promise)** 으로 붙잡아 읽는 중 상태를 만든다(시간에 기대지 않는다).

| ID | 확인할 것 | 방법 |
|---|---|---|
| AT-277 | `screenFor`의 주소 19가지와 홈에서 응답을 붙잡으면 300ms 뒤 스켈레톤이 보이고, 풀어 주면 스켈레톤이 없어지고 실제 내용이나 빈 상태가 보인다 | e2e(주소 표를 돌며 확인) |
| AT-278 | 빠른 응답: 스켈레톤이 그려진 직후에는 숨겨져 있고(`toBeHidden`, 계산된 `animation-name: skeleton-wait`·`animation-duration: 0.3s`), 그때 응답을 풀면 한 번도 보이지 않고 사라진다 | e2e |
| AT-279 | 맥박: 뼈대의 계산된 `animation-name`이 `skeleton-pulse`, 주기 `1.2s`, 배경이 `--c-line`(맥박은 `--c-paper`까지). `reducedMotion: "reduce"`에서는 뼈대 `animation-name`이 `none`이고 스켈레톤은 여전히 300ms 뒤에 보인다 | e2e |
| AT-280 | 배치 유지: 내 보고서·실험·티켓(목록)·홈에서 스켈레톤일 때와 자료가 온 뒤의 `h1`, 첫 구역 제목, 표 머리 행, 첫 행 위쪽·행 높이(홈은 첫 런처 타일·`최근 알림` 제목)의 위치·크기 차이가 1px 이하 | e2e(`getBoundingClientRect`) |
| AT-281 | 빈 상태와 구분: 0건 응답을 붙잡은 동안 `지정된 검토 요청이 없어요.`·`알림이 없어요.`·`실험이 없어요.`·`원료가 없어요.`·`배합표가 없어요.`·`배합이 없어요.`가 보이지 않고, 풀어 준 뒤에 보인다(스켈레톤은 없음) | e2e |
| AT-282 | 다시 읽기: 내 보고서에서 검색어를 넣고 응답을 붙잡아도 옛 행이 남고 스켈레톤이 없다. 다른 탭에 갔다 돌아오면 요청도 스켈레톤도 없다(A-98). 원본 파일 주기 읽기에도 없다. 탭 `새로 고침`은 스켈레톤이 나올 수 있다 | e2e |
| AT-283 | 실패: 첫 응답이 500·끊김이면 스켈레톤이 없어지고 기존 표시가 그대로다 — 홈 최근 알림(`알림을 불러오지 못했어요.`·`다시 시도`), 실험(`실험을 불러오지 못했어요.`·`다시 불러오기`), 티켓 상세(오류 배너), 전체 보기(`role="alert"`) | e2e |
| AT-284 | 창·팝오버: 알림 팝오버, 티켓 창, 배합 선택 창, 화면 설정 창의 알림 구역이 붙잡힌 동안 스켈레톤, 풀면 내용. 창의 포커스·Esc 동작은 그대로 | e2e |
| AT-285 | 휴대폰 375px: 홈·내 보고서·티켓 상세가 스켈레톤 상태일 때 쪽이 가로로 넘치지 않는다(`scrollWidth <= innerWidth`) | e2e |
| AT-286 | 접근성: 스켈레톤 상자는 `aria-busy="true"`이고 상태 문장 `불러오는 중이에요`(`role="status"`)가 영역마다 하나다. 숨겨진 300ms 동안은 `getByRole("status").filter({ hasText: "불러오는 중이에요" })`가 0개다(`status` 역할은 내용으로 이름을 얻지 않아 `name` 조건은 쓰지 않는다). 스켈레톤 안에 `button`·`a`·`input`이 없다 | e2e |
| AT-287 | 정적 검사: ① `styles.css` `:root`에 `--motion-skeleton: 1200ms`·`--motion-skeleton-delay: 300ms`가 있고 `.bone`·`.skeleton` 규칙에 hex 색·새 `px` 값이 없다 ② `main.tsx` `screenFor`가 돌려주는 화면 컴포넌트 18개의 파일마다 `feedback/Skeleton`을 불러오거나 자식에 `loading={`을 넘긴다 ③ `frontend/src`에 `불러오는 중…`과 `불러오는 중</p>`이 남아 있지 않다(문장은 `Skeleton.tsx` 한 곳) | vitest `frontend/src/design/skeleton.test.ts` |

- e2e는 포트가 고정이고(`5173`·`8000`, `reuseExistingServer: false`, `workers: 1`) 서버를 직접 띄운다. **Playwright 프로세스는 한 번에 하나만** 돌린다. 묶음을 나란히 구현해도 e2e 실행은 차례로 한다. 묶음 안 확인은 `npx tsc --noEmit`·`npx vitest run`으로 먼저 한다.
- 주소에 ID가 필요한 화면(보고서 열람·편집, 실험, 티켓 상세, 배합 주소)은 `tests/e2e/helpers.ts`의 기존 준비 함수(`newReport`·`createTicket`·`apiCall` 등)로 합성 자료를 만든다.

## 7. 구현 묶음(파일이 겹치지 않는다)

묶음 0을 먼저 끝낸 뒤 1~4를 나란히 할 수 있다. 묶음 5는 마지막에 혼자 한다. **`styles.css`·`Skeleton.tsx`·`DESIGN.md`는 묶음 0만 고친다.** 1~4에서 공용 부품이나 CSS가 모자라면 고치지 말고 묶음 0 담당에게 알린다.

| 묶음 | 내용 | 고치는 파일 |
|---|---|---|
| 0 공용 | 토큰 2개, 3장의 부품·CSS, DESIGN.md 규칙, 정적 검사 ①, e2e 도우미(응답을 붙잡는 문) | `frontend/src/features/feedback/Skeleton.tsx`(새), `frontend/src/styles.css`, `frontend/src/design/skeleton.test.ts`(새), `frontend/tests/e2e/skeleton-helpers.ts`(새), `DESIGN.md` |
| 1 홈·머리줄·사이드바 | 5.2의 1~7 | `features/home/HomePage.tsx`·`counts.ts`·`LauncherGrid.tsx`·`RecentNotifications.tsx`·`ScreenSettingsDialog.tsx`, `features/nav/NotificationBell.tsx`·`AllScreensPopover.tsx`, `features/workspace/TabSidebar.tsx`, `tests/e2e/skeleton-home.spec.ts`(새) |
| 2 보고서·검토·알림 | 5.1의 2·3·4·5·8·9, 5.2의 8·16, 추출 결과 확인 창 | `features/reports/ReportsPage.tsx`·`ReportEditPage.tsx`, `features/search/SearchPage.tsx`, `features/history/NoteHistoryPage.tsx`·`CommentThread.tsx`, `features/reviews/ReviewInbox.tsx`, `features/notifications/NotificationsPage.tsx`, `features/extraction-preview/ExtractionDialog.tsx`, `tests/e2e/skeleton-reports.spec.ts`(새) |
| 3 실험·배합·측정 | 5.1의 15·16·17·18·19, 5.2의 9~12·15, 배합 선택 창, 배합표 불러오기 창 | `features/experiments/ExperimentDetailPage.tsx`·`ExperimentsPanel.tsx`·`FormulationSelectDialog.tsx`, `features/catalog/CatalogPage.tsx`, `features/assets/AssetsPanel.tsx`, `features/formulation-table/FormulationTablePage.tsx`·`ImportDialog.tsx`, `features/analytics/ComparisonPage.tsx`, `features/templates/TemplatesPage.tsx`, `features/measurements/MeasurementTemplatesPanel.tsx`, `tests/e2e/skeleton-experiments.spec.ts`(새) |
| 4 티켓·관리 | 5.1의 6·7·10·11·12·13·14, 5.2의 13·14·17, 초안 인계 창 | `features/tickets/TicketsPage.tsx`·`TicketTree.tsx`·`TicketBoard.tsx`·`TicketDetailPage.tsx`, `features/projects/ProjectsPage.tsx`, `features/permissions/PermissionsPage.tsx`·`HandoverDialog.tsx`, `features/history/AuditPage.tsx`, `features/operations/OperationsPage.tsx`, `features/overview/OverviewPage.tsx`, `tests/e2e/skeleton-admin.spec.ts`(새) |
| 5 마무리 | 정적 검사 ②·③ 켜기, 이 변경으로 깨진 기존 e2e 고치기, 전체 회귀(vitest → e2e 한 번에 하나), 8장의 문서 | `frontend/src/design/skeleton.test.ts`, `frontend/tests/e2e/`의 기존 파일, 8장의 문서들 |

- `features/history/`는 묶음 2(`NoteHistoryPage.tsx`·`CommentThread.tsx`)와 묶음 4(`AuditPage.tsx`)가 파일로 나눠 가진다. `CommentThread.tsx`는 묶음 2만 고치고, 그것을 쓰는 실험·티켓 화면은 고칠 필요가 없다.
- AT-277~AT-286은 묶음 1~4의 새 e2e 파일에 자기 화면 몫을 나눠 쓴다. 기존 e2e 파일은 묶음 5만 고친다.
- 작업 방식은 프로젝트 규칙대로다: 실패하는 시험 → 실패 확인 → 최소 구현 → 회귀 → 묶음마다 커밋.

## 8. 함께 고칠 문서(묶음 5, `DESIGN.md`만 묶음 0)

| 문서 | 고칠 것 |
|---|---|
| `docs/decisions/decision-log.md` | 확정 표에 A-238~A-240, 설계 제안 표에 D-94~D-97, 결정 필요 표에 O-112·O-113, 맨 아래 변경 요약 표에 T57 한 줄 |
| `docs/plans/traceability.md` | NFR-006 행에 T57·AT-277~AT-287, T57 설명 문단(전용 FR 없음, 서버 변경 없음) |
| `docs/plans/implementation-plan.md` | T56 아래 `#### T57. 스켈레톤 로딩 화면`(요구사항·선행 T56·설계 링크·경로·시험 파일·체크 항목은 7장의 묶음) |
| `docs/testing/acceptance-and-operations.md` | AT-277~AT-287 행. 실행하기 전에는 통과로 쓰지 않는다 |
| `DESIGN.md` | 원칙 6의 움직임 허용 목록에 "스켈레톤 뼈대 맥박(`--motion-skeleton` 1200ms, 투명도만)"과 "스켈레톤은 300ms 뒤에 보인다(`--motion-skeleton-delay`, 움직임이 아님)". 컴포넌트에 `### 스켈레톤` 소절(4장의 규칙 요약: 첫 읽기에만, 빈 상태와 구분, 틀은 진짜로, `--c-line`, 실제 줄 높이). 갱신일 |
| `CHANGELOG.md` | 구현한 날짜 아래 `추가(T57): …` 한 줄 |
| `CLAUDE.md`(프로젝트) | `현재 단계` 문단에 T57과 이 명세 링크 |
| `docs/design/t44-screen-consistency-spec.md` 213줄 근처, `docs/product/functional-spec.md` 43줄 | 읽는 중 상태를 "문단만"이라고 적은 곳이 있으면 스켈레톤으로 고친다(43줄은 내용을 확인하지 않았다) |

## 9. 위험 요소

- **`visibility` 지연 애니메이션은 이 명세에서 실행해 보지 않았다.** 묶음 0에서 Chromium으로 AT-278·AT-279를 먼저 통과시킨다. 표의 `tbody`에서 기대대로 숨겨지지 않으면 D-94를 다시 정한다(JS 타이머로 바꾸기 전에 알린다).
- **낭독기 실제 동작은 확인하지 않았다.** 숨겨졌다가 보이게 된 `role="status"`를 낭독기가 읽는지는 브라우저·낭독기마다 다를 수 있다. 시험은 접근성 트리만 본다(AT-286). 한 화면에 느린 영역이 여럿이면 같은 문장이 영역 수만큼 읽힐 수 있다(실험·원료는 최대 3번).
- **행 수가 실제와 다르면 표 아래쪽은 밀린다.** 고정하는 것은 머리·제목·표 머리 행·첫 행의 위치와 행 높이다(AT-280). 표 열 폭은 자료 길이에 따라 조금 달라진다.
- **상태를 더하는 곳이 많다**(`loaded`·`failed`와 그 밖의 새 상태를 합쳐 20곳쯤). 실패 쪽에서 끝내는 것을 빠뜨리면 오류 배너 아래에서 스켈레톤이 계속 돈다. AT-283이 네 화면만 확인하므로 나머지는 코드 검토에서 본다.
- **내 보고서·보고서 찾기·실험 구역은 첫 요청도 200ms 늦게 나간다**(기존 입력 지연). 300ms는 화면이 그려진 때부터 재므로 이 세 곳은 응답이 100ms만 넘어도 스켈레톤이 보인다. 이 작업에서는 고치지 않는다.
- **빈 상태 문장이 늦게 나오게 바뀐다**(4장 2번). 문장을 기다리던 기존 e2e는 그대로 통과해야 하지만, 깨지면 묶음 5에서 고친다.
- **틀 클래스 안 배치**(`launcher-tile`·`chip` 등)는 실제 클래스가 정한다. 뼈대가 접히거나 넘치면 화면 코드가 아니라 묶음 0의 CSS에서 토큰만으로 고친다.
- **종이색 위 뼈대가 옅다**(O-113).
