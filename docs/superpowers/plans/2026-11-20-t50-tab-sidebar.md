# T50 탭 사이드바 구현 계획

> 상태: 설계 제안(구현 계획, 구현 전) · 갱신: 2026-11-20 · 관련 문서: [T50 명세](../../design/t50-tab-sidebar-spec.md), [결정 기록 A-153·D-73·O-91~O-94](../../decisions/decision-log.md), [DESIGN.md](../../../DESIGN.md)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 진행 순서 사이드바를 없애고, 앱 왼쪽 전체 높이에 열린 화면 탭(위)과 계정·사용 방법·설정(아래)을 둔 사이드바를 만든다. 휴대폰에서는 같은 부품을 ☰ 서랍으로 연다.

**Architecture:** `Signed`(`main.tsx`)가 `.app-frame` 격자(왼쪽 `TabSidebar`, 오른쪽 머리줄 + 홈 또는 `Workspace`)를 그린다. 탭 상태·동작은 지금 `useWorkspace`를 그대로 쓰고, `TabBar`의 탭 부분만 세로 `TabSidebar`로 옮긴다. 남는 보기 도구는 `ViewTools`로 머리줄에 둔다. 767px 이하에서는 사이드바 대신 `SidebarDrawer`(네이티브 `<dialog>`)가 같은 `TabSidebar`를 그린다. 백엔드 변경 없음.

**Tech Stack:** React + Vite + TypeScript, Playwright e2e, vitest, oxlint, tsc.

**Spec:** [docs/design/t50-tab-sidebar-spec.md](../../design/t50-tab-sidebar-spec.md). 각 작업은 명세의 장 번호를 가리킨다. 실행자는 둘 다 읽는다.

## 명세와 달라진 곳 (이 계획의 결정)

| 명세 | 이 계획 | 이유 |
|---|---|---|
| 11장 순서: 진행 순서 사이드바 삭제가 1번 | 삭제를 **작업 3**으로 미룬다 | 지금 화면의 `사용 방법` 버튼은 진행 순서 사이드바 안에 있다. 먼저 지우면 작업 2까지 화면에서 사용 방법이 사라지고 e2e가 깨진 채로 커밋된다 |
| 11장 2번·4번이 따로 | 휴대폰 서랍을 **작업 1에 합친다** | 가로 탭 줄을 지우는 순간 휴대폰에서 탭을 고를 곳이 없어진다. 서랍은 같은 `TabSidebar`를 `<dialog>`로 감쌀 뿐이다 |
| 5.7 `pendingLauncherEdit` 모듈 변수, `HomePage` 마운트 때 읽기 | `Signed` 상태 `launcherEdit` + `HomePage` 속성 `editRequested`·`onEditStarted` | 홈에서 설정을 열면 `HomePage`가 이미 마운트돼 있어 마운트 때 읽기로는 편집 모드가 열리지 않는다 |
| 7장 `.shell`의 `container-type`을 `.pane`·`.page.home`으로 | `.tab-host`로 옮기고 홈에는 달지 않는다 | `@container` 규칙 4개(styles.css 228·245·246·611)는 모두 진행 순서 띠·`coach-start` 규칙이라 이번에 함께 지워진다. 남는 역할은 화면 안 `position: fixed` 요소(`.celebrate`, `.hint-tip`)의 기준 상자뿐이고, `.tab-host`가 지금 `.shell`과 같은 자리(배율 `.pane-zoom` 안, 화면 바로 바깥)다 |
| 8장 `TopBar`에 ☰ 버튼 | ☰은 `SidebarDrawer`가 버튼과 서랍을 함께 그리고, 머리줄 두 곳(`TopBar`·홈 머리줄)의 `menu` 자리에 넣는다 | 홈은 `TopBar`를 쓰지 않는다. 휴대폰 홈에서도 ☰이 있어야 계정·설정에 갈 수 있다 |

## Global Constraints

- 폭: 펼침 240px, 접힘 56px, 서랍 `min(280px, 85vw)`. 줄 높이 44px. 탭 아이콘 20px. 새로 고침·닫기 버튼은 폭 28px, 높이는 줄 높이(44px)(명세 4·5.2).
- 간격·글자 크기·색·반지름은 DESIGN.md 토큰만 쓴다. 폭 값은 지금 `.step-sidebar { width: 220px }`처럼 숫자로 쓴다. 그림자 없음(A-107). 오른쪽 경계 1px `--c-line`, 바탕 `--c-bg`.
- 접힘 저장: `localStorage` 키 `eln:sidebar`, 값 `"folded"` 또는 키 없음. 읽기·쓰기 모두 try/catch. 처음에는 펼친 채(O-92 임시 기준).
- 버튼·글자는 명세 그대로: `열린 화면`, `n/8`, `사이드바 접기`/`사이드바 펴기`, `열린 화면이 없어요`, `{제목} 새로 고침`, `{제목} 탭 닫기`, `{이름}님`, `로그아웃`, `사용 방법`, `설정`(O-94 임시 기준), `메뉴`, `메뉴 닫기`.
- 코치마크 문구: `열어 둔 화면이에요. 누르면 그 화면으로 가요.` / `내 계정이에요. 여기서 로그아웃해요.` / `홈 아이콘 순서와 알림을 바꿔요.`
- 탭 동작(8개 한도, A-98 확인, `closeTab`·`refresh`·해시 이동)은 바꾸지 않는다. 탭 목록 키는 ↑·↓·Home·End·Delete·R이고, ←·→는 받지 않는다(명세 9장).
- 검토 전용(REVIEW_ONLY) 세션에는 `설정`을 그리지 않는다. 사이드바에 보이는지 여부는 권한이 아니다(규칙 6).
- 홈에도 사이드바를 둔다(O-91 임시 기준). 홈에는 선택된 탭이 없다.
- 새 npm 의존성 금지. 시험 데이터는 합성 값만.
- 브랜치 `feat/t50-tab-sidebar`. 작업마다 Conventional Commits 커밋 하나, 끝줄 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- 시험 명령: `cd frontend && npm run typecheck && npm run lint && npm run test:unit && npx playwright test <파일>`. 작업 끝에는 `npm run test:e2e` 전체.

## Review Focus

1. **편집기에서 `[` 입력** → 글자가 들어가고 사이드바는 접히지 않는다. 보고서 본문(contenteditable)과 일반 입력칸 둘 다(작업 1 `[ 키는 입력 중에는 접지 않는다`).
2. **휴대폰 서랍에서 `사용 방법`·`설정`** → 서랍이 먼저 닫힌 뒤 코치마크·설정 창이 열려 모달이 겹치지 않는다. 닫으면 포커스가 ☰로 돌아온다(작업 2 `휴대폰 서랍의 사용 방법은 서랍을 닫고 연다`).
3. **이미 홈에 있을 때 설정 → `홈 아이콘 순서 변경`** → 홈 그리드가 바로 편집 모드가 된다(작업 2 `홈에서도 설정의 순서 변경이 편집 모드를 연다`).
4. **휴대폰 폭에서 로그인·화면 이동을 기다리는 시험** → `로그아웃`이 서랍 안에 숨어도 시험 도우미가 멈추지 않는다. `loginAs`와 `reflow.spec.ts`가 `.app-header`를 기다린다(작업 2).
5. **배율 150%인 칸 안의 축하 화면·필드 도움말** → 지금처럼 칸 안에 그려진다. `container-type`을 `.tab-host`로 옮긴 뒤에도 기존 `tooltip-required`·`field-message`·`report-page` e2e가 그대로 통과한다(작업 3).

---

## 파일 구조

| 파일 | 책임 | 작업 |
|---|---|---|
| `frontend/src/features/workspace/sidebarState.ts` (새) | 접힘 상태 저장소 | 1 |
| `frontend/src/features/workspace/TabSidebar.tsx` (새) | 사이드바 머리·세로 탭 목록·(작업 2) 아래 묶음 | 1, 2 |
| `frontend/src/features/workspace/tabIcon.ts` (새) + `tabIcon.test.ts` | 탭 주소 → 아이콘 id | 1 |
| `frontend/src/features/workspace/TabBar.tsx` → `ViewTools.tsx` (`git mv`) | 분할·배율 도구만 | 1 |
| `frontend/src/features/nav/SidebarDrawer.tsx` (새) | ☰ 버튼 + `<dialog>` 서랍 | 1 |
| `frontend/src/features/home/icons.tsx` | `IconId` 타입 내보내기, `menu` 그림 추가 | 1 |
| `frontend/src/features/nav/TopBar.tsx` | 한 줄 머리줄 | 1, 2 |
| `frontend/src/features/home/HomePage.tsx` | 홈 머리줄 정리, 편집 요청 속성 | 1, 2 |
| `frontend/src/features/coach/CoachMarks.tsx` | `root: HTMLElement[]` | 2 |
| `frontend/src/main.tsx` | `.app-frame`, 설정 창·코치마크 상태, `PageShell` 삭제 | 1, 2, 3 |
| `frontend/src/features/workspace/Workspace.tsx` | `foldSidebar` 삭제 | 3 |
| `frontend/src/features/sidebar/*` | 삭제 | 3 |
| `frontend/src/styles.css` | 사이드바·서랍 규칙 추가, 탭 줄·진행 순서 규칙 삭제 | 1, 2, 3 |
| `frontend/tests/e2e/tab-sidebar.spec.ts` (새) | AT-202~AT-207 | 1, 2, 3 |

---

### Task 1: 세로 탭 사이드바·한 줄 머리줄·휴대폰 서랍 (명세 4, 5.1~5.2, 5.4~5.5, 6)

이 작업에서는 계정·로그아웃이 아직 머리줄에, 사용 방법이 아직 진행 순서 사이드바와 홈 머리줄에 있다(작업 2에서 옮긴다).

**Files:**
- Create: `frontend/src/features/workspace/sidebarState.ts`, `TabSidebar.tsx`, `tabIcon.ts`, `tabIcon.test.ts`, `frontend/src/features/nav/SidebarDrawer.tsx`, `frontend/tests/e2e/tab-sidebar.spec.ts`
- Rename: `frontend/src/features/workspace/TabBar.tsx` → `ViewTools.tsx`
- Modify: `frontend/src/features/home/icons.tsx`, `frontend/src/features/nav/TopBar.tsx`, `frontend/src/features/home/HomePage.tsx`, `frontend/src/main.tsx`, `frontend/src/styles.css`
- Test: `frontend/tests/e2e/workspace-tabs.spec.ts`(키 ←·→ → ↑·↓, 탭 줄 선택자)

**Interfaces:**
- Produces:
  - `icons.tsx`: `export type IconId = LauncherId | "home" | "grid" | … | "open" | "menu"` (지금 `DRAWINGS`·`LauncherIcon`의 인라인 합집합에 `"menu"`를 더해 이름을 붙인다)
  - `tabIcon.ts`: `export function tabIcon(hash: string): IconId`
  - `sidebarState.ts`: `export function useSidebarFolded(): boolean`, `export function toggleSidebar(): void`
  - `TabSidebar.tsx`: `export function TabSidebar(props: { w: WorkspaceApi; onClose?: () => void })` — `onClose`가 있으면 서랍 모드(접기 버튼 자리에 `메뉴 닫기`, 접힘 무시, 탭을 누르면 `onClose()`). 뿌리 요소는 `<aside id="tab-sidebar" className="tab-sidebar" aria-label="사이드바" data-folded>`. 탭 목록 `id="tab-sidebar-list"`.
  - `ViewTools.tsx`: `export function ViewTools({ w }: { w: WorkspaceApi })` — 지금 `TabBar`의 `.view-tools` 부분 그대로, `w.narrow`면 `null`.
  - `SidebarDrawer.tsx`: `export function SidebarDrawer({ children }: { children: (close: () => void) => ReactNode })` — ☰ `IconButton`(`label="메뉴"`, `popup="dialog"`, `expanded`) + `<dialog className="drawer" aria-label="메뉴">`.
  - `TopBar` 속성에 `menu?: ReactNode`(맨 앞), `tools?: ReactNode`(제목 뒤, 알림 앞) 추가. `children`은 `notice` 자리로만 쓴다.
  - `HomePage` 속성에 `menu?: ReactNode`(홈 머리줄 맨 앞) 추가.

- [ ] **Step 1: `tabIcon` 단위 시험 작성** — `tabIcon.test.ts`

```ts
expect(tabIcon("#/formulations")).toBe("formulations");
expect(tabIcon("#/analytics")).toBe("analytics");
expect(tabIcon("#/reports/abc")).toBe("daily");
expect(tabIcon("#/notes/n1/r2")).toBe("search");
expect(tabIcon("#/experiments/e1")).toBe("catalog");
expect(tabIcon("#/없는-주소")).toBe("grid");
```

- [ ] **Step 2: 실패 확인** — `npm run test:unit -- tabIcon` → FAIL(모듈 없음)

- [ ] **Step 3: `tabIcon` 구현** — `LAUNCHER.find((i) => i.href === hash)?.id`, 없으면 접두사 셋(`#/reports/`→`daily`, `#/notes/`→`search`, `#/experiments/`→`catalog`), 그 밖은 `"grid"`. `icons.tsx`에 `IconId`와 `menu` 그림(가로줄 셋, 지금 그림들과 같은 `stroke` 규칙)을 더한다.

- [ ] **Step 4: 통과 확인** — `npm run test:unit -- tabIcon` → PASS

- [ ] **Step 5: e2e 작성** — `tab-sidebar.spec.ts` (1280×800, `loginAs(page, E2E_USER)`; `side = page.getByRole("complementary", { name: "사이드바" })`, `list = side.getByRole("tablist", { name: "열린 화면" })`)
  - `AT-202 탭은 왼쪽 사이드바에 세로로 한 줄씩 생긴다`: 홈에서 `list.getByRole("tab")` 0개, `side.getByText("열린 화면이 없어요")` 보임, `list.getByRole("tab", { selected: true })` 0개. `#/formulations`·`#/analytics`를 열면 탭 2개, `aria-orientation="vertical"`, 둘째 탭 상자 `y`가 첫째보다 크고 `x`는 같다. `side`에 `배합표 새로 고침`·`배합표 탭 닫기` 버튼이 보이고, `side.getByText("2/8")`가 보인다. `page.locator(".app-header").getByRole("tablist")` 0개. `.app-header` 높이 ≤ 70px(한 줄). 분할을 켜면 두 탭 이름이 `배합표, 왼쪽`·`측정 결과, 오른쪽`.
  - `AT-203 탭 목록은 ↑·↓·Home·End로 옮기고 ←·→는 받지 않는다`: 선택 탭에 포커스 → `ArrowDown` 다음 탭에 포커스, `ArrowUp` 되돌아옴, `End`·`Home`, `ArrowRight` 뒤에도 포커스 그대로, `Enter`로 활성화하면 `.app-header .screen-title`이 바뀐다. `Delete`·`R`은 `workspace-tabs.spec.ts` 키보드 시험이 맡는다.
  - `AT-205 펼친 채 시작하고 접힘을 기억하며 분할해도 접지 않는다`: `side` 폭 240±1. `사이드바 접기`(`aria-expanded="true"`, `aria-controls="tab-sidebar-list"`) 누르면 폭 56±1, 버튼 이름 `사이드바 펴기`, `list.getByRole("tab", { name: "배합표" })`는 여전히 찾힌다, `.tab-title`은 보이지 않는다. `localStorage.getItem("eln:sidebar") === "folded"`. 새로 고침 뒤에도 56. 펴고 분할을 켜도 240. `body`에 포커스를 두고 `[` → 56, 다시 `[` → 240.
  - `[ 키는 입력 중에는 접지 않는다`: `#/search` 검색 입력칸에 `[` 입력 → 값에 `[`, 폭 240. 보고서 작성 본문(contenteditable)에도 같은 검사.
  - `AT-206 375px에서는 ☰ 서랍으로 탭을 고른다`: 375×812에서 `side` 0개. `.app-header`의 `메뉴` 버튼(`aria-haspopup="dialog"`) → `getByRole("dialog", { name: "메뉴" })` 보이고 그 안에 탭 목록. 탭 `배합표`를 누르면 서랍이 닫히고 제목이 `배합표`, `메뉴` 버튼에 포커스. 다시 열고 `Escape` → 닫히고 포커스 복귀. 다시 열고 서랍 바깥(`x: 360, y: 400`)을 누르면 닫힌다. 홈 머리줄에도 `메뉴` 버튼이 있다.

- [ ] **Step 6: 실패 확인** — `npx playwright test tab-sidebar` → FAIL(사이드바 없음)

- [ ] **Step 7: `sidebarState.ts` 구현** — 모듈 변수 + 구독자 집합 + `useSyncExternalStore`(지금 `StepSidebar`의 접힘 저장소와 같은 꼴). 시작값은 `localStorage.getItem("eln:sidebar") === "folded"`, `toggleSidebar`가 값을 바꾸고 `setItem`/`removeItem`. 저장 실패는 메모리 값으로 계속 동작.

- [ ] **Step 8: `TabSidebar` 구현** — 명세 5.1·5.2·5.4 표 그대로. `TabBar`의 `focusTab`·`close`·`onKey`를 옮기고 `onKey`의 키 표를 `{ ArrowDown: +1, ArrowUp: -1, Home, End }`로 바꾼다. 선택 = `t.key === w.activeKey`(홈에서는 `null`이라 없음). roving `tabIndex`는 선택 탭, 없으면 첫 탭. `activeKey`가 바뀌면 선택 탭 `scrollIntoView({ block: "nearest" })`. 접힌 탭은 `title={t.title}`. 서랍 모드가 아닐 때만 문서 `keydown`에서 `[`를 받는다: 수식키가 있거나 `e.target`이 `input, textarea, select, [contenteditable="true"]` 안이거나 열린 `dialog[open]`이 있으면 무시.

- [ ] **Step 9: `ViewTools`로 이름 바꾸기** — `git mv TabBar.tsx ViewTools.tsx`, 탭 부분과 `.tab-row` 감싸개를 지우고 `.view-tools`만 남긴다.

- [ ] **Step 10: `SidebarDrawer` 구현** — 열 때 `showModal()`, 닫힘(`close` 이벤트)마다 ☰ 버튼에 `focus()`. 바깥 누르기는 `onClick`에서 `e.target === dialog`일 때 `close()`. 서랍 안은 `children(close)`.

- [ ] **Step 11: 틀 연결** — `main.tsx` `Signed`가 `<div className="app-frame">{!ws.narrow && <TabSidebar w={ws} />}<div className="app-main">…머리줄·홈·Workspace…</div></div><Snackbar />`를 그린다. `drawer = ws.narrow && <SidebarDrawer>{(close) => <TabSidebar w={ws} onClose={close} />}</SidebarDrawer>`를 `TopBar menu`와 `HomePage menu`에 넘긴다. `TopBar`에 `tools={<ViewTools w={ws} />}`, `children`에는 `notice`만.

- [ ] **Step 12: CSS** — 명세 4장 표대로 `.app-frame`(`grid-template-columns: auto 1fr; align-items: start`), `.app-main { min-width: 0 }`, `.tab-sidebar`(`position: sticky; top: 0; height: 100dvh; display: flex; flex-direction: column`, 펼침 240px / `[data-folded]` 56px), 머리 44px, 목록 `flex: 1; overflow-y: auto`, 탭 줄 44px·선택 표시(글자 600, 왼쪽 2px `--c-point` 막대, `--c-point-tint` 면), 접힌 글자는 지금 `.step-name` 접힘 규칙과 같은 화면 밖 숨김. `.drawer`(왼쪽 붙임, 폭 `min(280px, 85vw)`, 높이 100dvh, 여백 0). 옛 `.tab-row`·`.tab-list`·`.tab-item` 규칙은 세로형으로 바꾸거나 지운다. `.app-header > .notice` 규칙은 남긴다.

- [ ] **Step 13: 기존 e2e 고치기** — `workspace-tabs.spec.ts`의 `ArrowLeft`/`ArrowRight`(135·142·209·285줄 부근)를 `ArrowUp`/`ArrowDown`으로. 탭 줄을 `.app-header` 안에서 찾던 선택자는 `tablist`(이름 `열린 화면`)로. 좁은 화면 구간은 `메뉴`로 서랍을 연 뒤 찾는다. 그 밖에 `tab-row`를 쓰는 e2e를 `grep -rn "tab-row\|tab-list" frontend/tests`로 찾아 고친다.

- [ ] **Step 14: 통과 확인** — `npm run typecheck && npm run lint && npm run test:unit && npx playwright test tab-sidebar workspace-tabs reflow home-launcher` → 모두 PASS. 이어서 `npm run test:e2e` 전체 PASS.

- [ ] **Step 15: Commit** — `feat: move open tabs into a vertical left sidebar with a phone drawer (T50)`

---

### Task 2: 아래 묶음·설정 이동·코치마크 범위 (명세 5.3, 5.6, 5.7, 6)

**Files:**
- Modify: `frontend/src/features/workspace/TabSidebar.tsx`, `frontend/src/features/coach/CoachMarks.tsx`, `frontend/src/features/nav/TopBar.tsx`, `frontend/src/features/home/HomePage.tsx`, `frontend/src/features/sidebar/StepSidebar.tsx`(사용 방법 버튼만 삭제), `frontend/src/main.tsx`, `frontend/src/styles.css`
- Test: `frontend/tests/e2e/tab-sidebar.spec.ts`, `coach-marks.spec.ts`, `home-launcher.spec.ts`, `helpers.ts`, `reflow.spec.ts`, 그리고 머리줄 `로그아웃`·홈 `화면 설정`·`사용 방법`을 찾는 e2e

**Interfaces:**
- Consumes: 작업 1의 `TabSidebar`, `SidebarDrawer`
- Produces:
  - `TabSidebar` 속성: `{ w: WorkspaceApi; me: Me; reviewOnly: boolean; onHelp: () => void; onSettings: () => void; onLogout: () => void; onClose?: () => void }`. 서랍 모드에서 `onHelp`·`onSettings`는 `onClose()` 뒤에 부른다.
  - `CoachMarks({ root, onClose }: { root: HTMLElement[]; onClose: () => void })`
  - `HomePage` 속성: `onLogout`·사용 방법·설정 상태 삭제, `editRequested: boolean`, `onEditStarted: () => void`, `onEditEnded: () => void` 추가
  - `TopBar` 속성: `userName`·`onLogout` 삭제

- [ ] **Step 1: e2e 작성** — `tab-sidebar.spec.ts`
  - `AT-204 사이드바 아래는 계정·사용 방법·설정 순서이고 설정은 화면 설정 창을 연다`: `side`에서 `{이름}님` 글자, `로그아웃`, `사용 방법`(`aria-haspopup="dialog"`), `설정`(`aria-haspopup="dialog"`) 순으로 `y`가 커진다. 홈·`#/formulations` 두 곳에서 같다. `.app-header`에 `로그아웃`·`사용 방법`·`화면 설정` 버튼 0개. `설정` → `getByRole("dialog", { name: "화면 설정" })` 보임 → `닫기` 뒤 `설정`에 포커스.
  - `설정의 순서 변경은 다른 화면에서도 홈 편집 모드를 연다`: `#/formulations`에서 `설정` → `홈 아이콘 순서 변경` → `location.hash`가 `#/`, `getByRole("region", { name: "홈 아이콘 순서 변경" })` 보임. 편집을 마치면 사이드바 `설정`에 포커스.
  - `홈에서도 설정의 순서 변경이 편집 모드를 연다`: 홈에서 같은 순서 → 같은 region 보임.
  - `검토 전용 세션에는 설정이 없다`: `home-launcher.spec.ts` 27줄 부근의 휴대폰(검토 전용) 세션을 만드는 방법을 그대로 쓰고, `메뉴`로 서랍을 열어 `로그아웃`·`사용 방법`은 있고 `설정`은 0개.
  - `휴대폰 서랍의 사용 방법은 서랍을 닫고 연다`: 375px에서 `메뉴` → `사용 방법` → `dialog "메뉴"` 숨김, `dialog "사용 방법"` 보임. 코치마크를 닫으면 `메뉴` 버튼에 포커스. `설정`도 같은 순서로 `화면 설정` 창이 열린다.
- [ ] **Step 2: `coach-marks.spec.ts` 고치기** — 사용 방법 시작 버튼을 `side.getByRole("button", { name: "사용 방법" })`로. 화면에서 첫 단계 설명이 `열어 둔 화면이에요. 누르면 그 화면으로 가요.`, 이어서 `내 계정이에요. 여기서 로그아웃해요.`, `홈 아이콘 순서와 알림을 바꿔요.`, 그다음 단계 대상은 `#pane-0` 안. `#/daily`의 마지막 단계는 지금처럼 FAB. 분할(오른쪽이 초점 칸)에서는 칸 단계가 `#pane-1` 안의 것만. 홈 머리줄 `.app-header`의 사용 방법을 찾던 238~243줄은 사이드바 버튼으로 바꾸고, 닫으면 그 버튼에 포커스. 칸마다 있던 버튼(`right.getByRole(...사용 방법)`, 258~270줄)은 사이드바 버튼 하나로 바꾼다. 375px 띠 시험(318줄~)은 서랍 경로로 바꾼다.
- [ ] **Step 3: 실패 확인** — `npx playwright test tab-sidebar coach-marks` → 새 시험 FAIL
- [ ] **Step 4: `CoachMarks` 넓히기** — `list`는 `root` 배열 순서대로 각 요소의 `[data-coach]`를 모아 `alive` 필터 뒤 `coachLastOrder`. `root.isConnected` 검사는 `root.every(…)`, `ResizeObserver`는 배열 각각을 관찰. 그 밖은 그대로. `coach.test.ts`는 바뀌지 않는다.
- [ ] **Step 5: 아래 묶음 구현** — `TabSidebar` 목록 아래 1px 선 뒤 세 줄(명세 5.3). 계정 줄 `data-coach="내 계정이에요. 여기서 로그아웃해요."`, 이니셜 원 24px(`me.display_name`의 첫 글자, `aria-hidden`), `로그아웃`은 글자 버튼. `사용 방법`은 `LauncherIcon id="help"` + 글자. `설정`은 `LauncherIcon id="settings"` + 글자, `data-coach="홈 아이콘 순서와 알림을 바꿔요."`, `reviewOnly`면 그리지 않는다. 탭 목록에 `data-coach="열어 둔 화면이에요. 누르면 그 화면으로 가요."`. 접히면 아이콘만(글자는 화면 밖 숨김).
- [ ] **Step 6: 상태를 `Signed`로 올리기** — `main.tsx`에 `settings`, `tour`, `launcherEdit` 상태. `onHelp`: `root = [document.getElementById("tab-sidebar"), 홈이면 document.querySelector("main.page.home") 아니면 document.getElementById(\`pane-${ws.split ? ws.ws.focus : 0}\`)]`에서 `null`을 뺀 배열로 `CoachMarks`를 `document.body` 포털에 연다. 닫으면 넓은 화면은 사이드바 `사용 방법`, 좁은 화면은 `메뉴`에 포커스. `ScreenSettingsDialog`도 `Signed`가 그린다: `failed={layout.failed}`, `onReorder`는 창을 닫고 `setLauncherEdit(true)`, 홈이 아니면 `location.hash = "#/"`. 창 닫기·편집 끝(`onEditEnded`) 뒤 포커스는 사이드바 `설정`(좁은 화면은 `메뉴`).
- [ ] **Step 7: `HomePage`·`TopBar` 정리** — 홈 머리줄은 `menu` · 날짜 · 연결 신호만(이름·`사용 방법`·`로그아웃`·`화면 설정`과 그 상태·`CoachMarks` 삭제). `editRequested`가 참이면(마운트 때와 바뀔 때) `setEditing(true)` 후 `onEditStarted()`. 편집이 끝나면 `onEditEnded()`. `TopBar`에서 `{userName}님`·`로그아웃` 삭제. `StepSidebar`의 `coach-start` 버튼과 그 `CoachMarks`를 지운다(진행 순서 목록은 작업 3에서 지운다).
- [ ] **Step 8: 시험 도우미 고치기** — `helpers.ts` `loginAs`의 마지막 줄을 `await page.locator(".app-header").waitFor();`로. `reflow.spec.ts` 18줄도 같게. `grep -rn 'name: "로그아웃"\|"화면 설정"' frontend/tests/e2e`로 나머지(`login`·`autosave`·`home-launcher`·`notifications`·`permissions`·`feedback`·`operations` 등)를 사이드바(좁은 화면은 서랍) 경로로 고친다. `화면 설정` 버튼을 누르던 곳은 `설정`으로, 창 이름 `화면 설정`은 그대로.
- [ ] **Step 9: 통과 확인** — `npm run typecheck && npm run lint && npm run test:unit && npm run test:e2e` → 모두 PASS
- [ ] **Step 10: Commit** — `feat: put account, help and settings at the bottom of the tab sidebar (T50)`

---

### Task 3: 진행 순서 사이드바 삭제 (명세 7)

**Files:**
- Delete: `frontend/src/features/sidebar/StepSidebar.tsx`, `PageShell.tsx`, `steps.ts`, `steps.test.ts`, `frontend/tests/e2e/step-sidebar.spec.ts`
- Modify: `frontend/src/main.tsx`, `frontend/src/features/workspace/Workspace.tsx`, `frontend/src/styles.css`, `data-step`·`data-section`을 단 화면 23개, `frontend/tests/e2e/screen-consistency.spec.ts`
- Test: `frontend/tests/e2e/tab-sidebar.spec.ts`

**Interfaces:**
- Consumes: 작업 2까지의 틀(사용 방법은 이미 사이드바에 있다)
- Produces: 없음(삭제만)

- [ ] **Step 1: e2e 작성** — `tab-sidebar.spec.ts`의 `AT-207 진행 순서·구역 목차가 어느 화면에도 없고 필수 표시는 남는다`: `reflow.spec.ts`의 `ROUTES` 13개와 보고서 작성 화면 하나를 돌며 `getByRole("navigation", { name: /진행 순서|이 화면의 구역/ })` 0개, `[data-step], [data-section]` 0개. 보고서 작성 화면의 필수 라벨에 `*`가 보인다(`tooltip-required.spec.ts`가 쓰는 선택자 그대로).
- [ ] **Step 2: 실패 확인** — `npx playwright test tab-sidebar -g AT-207` → FAIL
- [ ] **Step 3: 코드 삭제** — 위 파일 삭제. `main.tsx`의 `screenShell`·`PageShell` import를 지우고 `render={(h) => screenFor(h)}`. `Workspace.tsx`의 `foldSidebar` import, `clearWorkspace` 안 호출, `wantSplit` 효과를 지운다. `grep -rlE 'data-(step|section)=' frontend/src`의 23개 파일에서 두 속성만 지운다(`data-required`는 남긴다).
- [ ] **Step 4: CSS 삭제** — `.shell`·`.shell-grid`·`.shell-body`·`.step-*`·`.coach-start`·`.coach-label` 규칙, `[data-step], [data-section]` 포커스·`scroll-margin-top` 규칙, `@container (max-width: 767px)` 네 덩어리(228·245·246·611줄 부근)를 지운다. `.sidebar-toggle`은 남긴다. `.tab-host { container-type: inline-size; }`를 더하고 한 줄 주석으로 이유(화면 안 `position: fixed` 요소의 기준 상자를 지금 `.shell`과 같게)를 적는다. `.page.reports` FAB 주석의 `.shell`을 `.tab-host`로 바꾼다.
- [ ] **Step 5: 기존 e2e 고치기** — `screen-consistency.spec.ts`의 "사이드바 표시 24px 원 + 숫자" 검사(D-54)만 지운다. `grep -rn "step-sidebar\|진행 순서\|구역 목차\|shell-body" frontend/tests`가 0줄이 되게 한다.
- [ ] **Step 6: 통과 확인** — `npm run typecheck && npm run lint && npm run test:unit && npm run test:e2e` → 모두 PASS. `grep -rn "StepSidebar\|PageShell\|foldSidebar\|data-step\|data-section" frontend/src` → 0줄.
- [ ] **Step 7: Commit** — `refactor: remove the step sidebar replaced by the tab sidebar (T50, A-153)`

---

### Task 4: 브라우저 점검과 문서 (명세 10~12)

**Files:**
- Modify: `docs/testing/acceptance-and-operations.md`(AT-202~AT-207 행), `docs/product/functional-spec.md`(SC-19), `DESIGN.md`(사이드바 구역을 "탭 사이드바"로), `docs/design/t34-workspace-tabs-spec.md`·`docs/design/t38-t42-flat-ux-spec.md` 6·7장(“A-153으로 대체” 표시), `docs/decisions/decision-log.md`(D-73 줄에 구현 커밋), `docs/plans/traceability.md`(“구현 전” 지우기), `docs/design/t50-tab-sidebar-spec.md`(상태 줄, “명세와 달라진 곳” 다섯 줄 반영), `CLAUDE.md`(현재 단계에 T50), `CHANGELOG.md`

- [ ] **Step 1: Aside 브라우저 점검(A-135)** — 로컬 서버를 띄우고 1280px·1024px·375px에서 홈, `#/formulations`, 분할 두 칸, 서랍 열림, 접힘 상태를 본다. 확인할 것: 사이드바가 창 높이를 다 채우고 스크롤해도 붙어 있음, 1024px 분할에서 칸 내용이 가로로 넘치지 않음, 홈 4×3 그리드가 깨지지 않음, 서랍 폭. 화면 사진을 남긴다.
- [ ] **Step 2: 인수 시험 행 추가** — AT-202~AT-207을 명세 10장 문장으로 넣고, 결과 칸에는 실제로 돌린 e2e 파일과 날짜만 적는다.
- [ ] **Step 3: 나머지 문서 갱신** — 위 파일 목록. D-73·O-91~O-94의 상태 칸은 책임자가 정하기 전까지 바꾸지 않는다(설계 제안·결정 필요 그대로, 구현했다는 사실만 적는다).
- [ ] **Step 4: 마지막 확인** — `npm run build && npm run test:e2e` → PASS. `cd backend && .venv/Scripts/python -m pytest -q` → PASS(백엔드 변경 없음 확인용).
- [ ] **Step 5: Commit** — `docs: record T50 tab sidebar implementation (A-153, D-73, AT-202~AT-207)`

---

## 자체 점검 결과

- **명세 범위**: 4장 → 작업 1, 5.1·5.2·5.4·5.5 → 작업 1, 5.3·5.6·5.7 → 작업 2, 6장 → 작업 1·2, 7장 → 작업 3, 8장 파일 목록 → 파일 구조 표, 10장 AT-202~AT-207 → 작업 1(202·203·205·206)·2(204)·3(207), 12장 → 작업 4. 1장 범위 밖 항목은 어느 작업에도 없다.
- **이름 맞춤**: `TabSidebar`·`ViewTools`·`SidebarDrawer`·`useSidebarFolded`·`toggleSidebar`·`tabIcon`·`IconId`가 작업 사이에서 같은 이름이다. `TabSidebar` 속성은 작업 2에서 늘어나고, 작업 1의 서랍 연결(`onClose`)은 그대로다.
