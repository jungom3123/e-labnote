# 홈 런처·화면 계층 구현 계획 (T27)

> 상태: 설계 제안(구현 계획) · 갱신: 2026-10-29 · 관련 문서: [홈 런처 설계](../../design/home-launcher-spec.md), [DESIGN.md](../../../DESIGN.md)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 로그인 직후 1단계 홈(아이콘 런처 + 최근 알림 + 화면 설정)을 두고, 기존 화면을 아이콘 전용 상단 줄을 가진 2단계로 옮긴다.

**Architecture:** 백엔드는 `apps.accounts`에 사용자별 `HomeLayout`과 `GET/PUT /me/home-layout`을 더한다. 프론트는 한 레지스트리(`features/home/registry.ts`)로 홈 그리드·"모든 화면" 팝오버·화면 설정 창을 모두 그리고, `HeaderMenu`를 지운다. 해시 라우터(`main.tsx`)는 그대로 쓰고 `#/` = 홈, `#/daily` = 하루 작성으로 바꾼다.

**Tech Stack:** Django + DRF, pytest(SQLite 기본, `ELN_TEST_PG=1`이면 PostgreSQL) / React + Vite + TypeScript, Playwright e2e, oxlint, tsc.

**Spec:** [docs/design/home-launcher-spec.md](../../design/home-launcher-spec.md) — 각 작업은 이 문서의 장 번호를 가리킨다. 실행자는 둘 다 읽는다.

## Global Constraints

- 런처 ID와 기본 순서(서버·프론트 동일): `daily, search, templates, reviews, notifications, projects, catalog, formulations, analytics, permissions, audit, operations` (spec 4장).
- 라벨: 노트 쓰기, 노트 찾기, 템플릿, 검토하기, 알림, 프로젝트, 실험·원료, 배합표, 측정 결과, 사용자·권한, 변경 이력, 서버·백업.
- 표시 조건은 지금 `HeaderMenu.buildMenu`와 같다. 숨김·표시는 편의이고 권한은 서버가 매 요청 검사한다(규칙 6).
- REVIEW_ONLY: `GET /me/home-layout` 허용, `PUT`은 403 `MODE_RESTRICTED`, `[화면 설정]` 버튼 없음(O-18 확정).
- `HomeLayout` 변경은 감사기록을 남기지 않는다(D-25).
- 새 npm·pip 의존성 금지. 아이콘은 인라인 SVG(`stroke="currentColor"`, `fill="none"`, `aria-hidden="true" focusable="false"`).
- DESIGN.md 토큰만 쓴다. 새 색 금지, 강조색은 `--reagent` 하나. 누름 영역 44px 이상, 포커스 2px `reagent` 링.
- 상단 줄의 이동 버튼은 아이콘 전용 + `aria-label` + 포커스·hover 툴팁(`role="tooltip"`, `aria-describedby`). 로그아웃은 글자 버튼.
- 화면 문구는 spec에 적힌 그대로 쓴다(10장 표, 6장 상태 문구).
- 시험 데이터는 합성 값만. 실행하지 않은 시험을 통과했다고 쓰지 않는다.
- 커밋은 Conventional Commits, 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. 브랜치 `feat/home-launcher`.

## Review Focus

1. 저장된 행에 레지스트리에서 빠진 ID가 남아 있음 → 읽을 때 조용히 버리고 오류 없이 200 (Task 1 `test_removed_registry_id_is_dropped_on_read`).
2. `/me/home-layout` GET 실패(네트워크·500) → 기본 배치로 홈을 그리고, 화면 설정 저장 버튼은 비활성 (Task 4 e2e `layout load failure`).
3. 사용자가 모든 아이콘을 숨김 → 빈 상태 문구 + `[화면 설정]`은 남음, 팝오버도 같은 문구 (Task 4 e2e `all hidden`).
4. 팝오버가 열린 채 브라우저 뒤로 가기·주소 직접 변경 → 팝오버 닫힘 (Task 3 e2e `popover closes on hash change`).
5. 320px 폭에서 홈(`#/`)과 `#/daily`의 가로 넘침 없음 (Task 3에서 `reflow.spec.ts` ROUTES 갱신).

---

## 파일 구조

| 파일 | 책임 |
|---|---|
| `backend/apps/accounts/models.py` | `HomeLayout` 모델 추가 |
| `backend/apps/accounts/migrations/0004_homelayout.py` | 마이그레이션(`makemigrations`로 생성) |
| `backend/apps/accounts/home_layout.py` (신규) | `LAUNCHER_IDS`, `normalize`, `get_layout`, `set_layout` |
| `backend/apps/accounts/api.py` | `me/home-layout` 뷰·경로 |
| `frontend/src/features/home/registry.ts` (신규) | 런처 항목 목록·표시 조건·`visibleItems` |
| `frontend/src/features/home/icons.tsx` (신규) | ID → SVG, 상단 줄용 `home`/`grid` 글리프 |
| `frontend/src/features/home/LauncherGrid.tsx` (신규) | 타일 그리드(홈·팝오버 공용, `compact` 변형) |
| `frontend/src/features/home/layout.ts` (신규) | `useHomeLayout()` — GET/PUT 래퍼 |
| `frontend/src/features/home/HomePage.tsx`, `RecentNotifications.tsx` (신규) | 홈 화면 |
| `frontend/src/features/nav/TopBar.tsx`, `IconButton.tsx`, `AllScreensPopover.tsx` (신규) | 2단계 상단 줄 |
| `frontend/src/features/nav/HeaderMenu.tsx` | 삭제 |
| `frontend/src/features/notifications/NotificationSettings.tsx` (신규) | `NotificationsPage`의 `Settings` 추출 |
| `frontend/src/features/home/ScreenSettingsDialog.tsx` (신규) | 화면 설정 창 |
| `frontend/src/main.tsx` | 라우팅·셸 교체 |
| `frontend/src/styles.css` | `.launcher*`, `.home*`, `.icon-button`, `.tooltip`, `.popover` 추가, `.menu-*` 삭제 |
| `frontend/tests/e2e/helpers.ts` | `openMenu` → `openScreen` |
| `frontend/tests/e2e/home-launcher.spec.ts` (신규) | AT-082~085 |

---

### Task 1: 백엔드 `HomeLayout`과 `/me/home-layout` (spec 7장·8장, AT-083)

**Files:**
- Create: `backend/apps/accounts/home_layout.py`, `backend/tests/integration/test_home_layout.py`
- Modify: `backend/apps/accounts/models.py`, `backend/apps/accounts/api.py` (경로 목록 `path("me", me)` 아래)
- Generate: `backend/apps/accounts/migrations/0004_homelayout.py`
- Test (추가): `backend/tests/security/test_mobile_mode.py`, `backend/tests/security/test_auth.py`

**Interfaces:**
- Produces: `LAUNCHER_IDS: tuple[str, ...]`, `get_layout(actor: ActorContext) -> dict`, `set_layout(actor: ActorContext, data: object, meta: CommandMeta) -> dict` — 둘 다 `{"order": list[str], "hidden": list[str]}`. HTTP: `GET /api/v1/me/home-layout` → `{data: {order, hidden}, meta: {}}`, `PUT` 같은 모양 반환.

- [ ] **Step 1: 실패하는 시험 작성** — `test_home_layout.py`. 기존 `test_notification_preferences.py`처럼 `actor_for`·`meta`와 `make_user`를 쓴다.

```python
DEFAULT = ["daily", "search", "templates", "reviews", "notifications", "projects",
           "catalog", "formulations", "analytics", "permissions", "audit", "operations"]

def test_default_layout(make_user):           # get_layout == {"order": DEFAULT, "hidden": []}
def test_put_replaces_and_returns_normalized(make_user):
    # set_layout(order=["audit","daily"], hidden=[]) → order == ["audit","daily"] + 나머지 DEFAULT 순서
def test_unknown_id_rejected(make_user):      # order=["daily","xyz"] → ValidationFailedError, "xyz" in e.fields["order"]
def test_duplicates_rejected(make_user):      # order=["daily","daily"] → fields["order"]; hidden=["search","search"] → fields["hidden"]
def test_non_list_and_extra_keys_rejected(make_user):
    # {"order": "daily", "hidden": []} → fields["order"]; {"order": [], "hidden": [], "foo": 1} → fields["body"]; {} → fields["order"]
def test_hidden_persists_and_is_per_user(make_user):  # a 저장 hidden=["audit"], b의 get_layout hidden == []
def test_new_registry_id_is_appended(make_user, monkeypatch):
    # 저장 후 monkeypatch home_layout.LAUNCHER_IDS = (*DEFAULT, "zzz") → get_layout order[-1] == "zzz"
def test_removed_registry_id_is_dropped_on_read(make_user, monkeypatch):
    # 저장(hidden=["audit"]) 후 LAUNCHER_IDS에서 "audit" 제거 → get_layout에 "audit" 없음, 오류 없음
def test_hidden_does_not_change_capabilities(make_user):  # hidden=["permissions"] 전후 apps.authorization capabilities(actor) 결과 동일
def test_no_audit_event(make_user):           # set_layout 전후 AuditEvent.objects.count() 동일
def test_http_round_trip(api, make_user):     # 로그인 → PUT(key=uuid) 200 → GET data == PUT 응답
```

`test_mobile_mode.py`에 추가: `test_review_only_reads_but_cannot_save_home_layout` — `mobile_login("writer", ua=IPHONE)`로 GET 200, `put(..., key=uuid4().hex)` 403이고 `error.code == "MODE_RESTRICTED"`.
`test_auth.py`에 추가: `test_home_layout_requires_login_and_request_key` — 비로그인 GET/PUT 403 `AUTHENTICATION_REQUIRED`(이 파일의 `error_code` 사용), 로그인 후 `key` 없는 PUT 400 `INVALID_REQUEST`.

- [ ] **Step 2: 실패 확인**

Run: `cd backend && .venv/Scripts/python -m pytest -q tests/integration/test_home_layout.py tests/security/test_mobile_mode.py tests/security/test_auth.py`
Expected: 새 시험이 `ModuleNotFoundError: apps.accounts.home_layout` 또는 404로 FAIL, 기존 시험은 PASS.

- [ ] **Step 3: 구현**
  - `models.py`: spec 7.1의 `HomeLayout` 그대로(`user` OneToOne PK `PROTECT` `related_name="+"`, `order`/`hidden` `JSONField(default=list)`, `updated_at auto_now`). `makemigrations accounts -n homelayout`.
  - `home_layout.py`: `get_layout`은 행이 없으면 기본값, 있으면 `normalize`(레지스트리 밖 ID 버림 + `order`에 빠진 ID를 기본 순서로 뒤에 붙임). `set_layout`은 검증(문구는 spec 7.3 그대로, 키는 `order`/`hidden`/`body`, 알 수 없는·중복 ID는 첫 번째 하나만 문구에 넣음) → `update_or_create` → 정규화 값 반환. `append_event` 호출 없음. `normalize`는 모듈 수준 `LAUNCHER_IDS`를 호출 시점에 읽는다(monkeypatch 시험이 통하도록).
  - `api.py`: `@api_view(["GET","PUT"]) def home_layout(request)` — `notification_preferences` 뷰와 같은 꼴(GET → `get_layout(actor_of(request))`, PUT → `set_layout(actor_of(request), request.data, command_meta(request))`). `path("me/home-layout", home_layout)`.
  - `mode_policy.py`는 바꾸지 않는다(허용 목록에 없으면 미들웨어가 403).

- [ ] **Step 4: 통과 확인**

Run: `cd backend && .venv/Scripts/python -m pytest -q`
Expected: 전체 PASS(기존 317 passed + 새 시험).

- [ ] **Step 5: 커밋** — `feat: per-user home launcher layout api`

---

### Task 2: 런처 레지스트리·아이콘·타일 그리드 (spec 3.2·4장)

**Files:**
- Create: `frontend/src/features/home/registry.ts`, `icons.tsx`, `LauncherGrid.tsx`, `layout.ts`
- Modify: `frontend/src/styles.css`

**Interfaces:**
- Produces:
  - `type LauncherId = "daily" | "search" | … | "operations"` (12개, Global Constraints 순서)
  - `type LauncherItem = { id: LauncherId; label: string; href: string; show: (reviewOnly: boolean, can: (a: string) => boolean) => boolean; badge?: true }`
  - `const LAUNCHER: readonly LauncherItem[]`
  - `function visibleItems(layout: Layout, reviewOnly: boolean, can: (a: string) => boolean): LauncherItem[]` — `layout.order` 순서, `show()` 참이고 `hidden`에 없는 것만
  - `type Layout = { order: LauncherId[]; hidden: LauncherId[] }`, `const DEFAULT_LAYOUT: Layout`
  - `function LauncherIcon({ id }: { id: LauncherId | "home" | "grid" }): JSX.Element` (24×24 viewBox)
  - `function LauncherGrid(props: { items: LauncherItem[]; current?: string; compact?: boolean; badge: Unread | null }): JSX.Element` — `<nav aria-label="모든 화면"><ul>` + 타일 `<a>`; `current`와 같은 href면 `aria-current="page"`; 빈 배열이면 `<p>표시할 화면이 없습니다. 화면 설정에서 켜세요.</p>`
  - `function useHomeLayout(): { layout: Layout; failed: boolean; save: (l: Layout) => Promise<Layout> }` — `api.get("/me/home-layout")`, 실패하면 `DEFAULT_LAYOUT` + `failed: true`; `save`는 `api.put(..., newRequestKey())`
  - `type Unread = { unread: number; show_badge: boolean }` — `HeaderMenu`의 `UnreadBadge`를 `LauncherGrid.tsx`로 옮겨 export

- [ ] **Step 1: 구현** — 표시 조건은 `HeaderMenu.buildMenu`의 `show` 식을 ID별로 옮긴다. 아이콘 모양은 spec 4장 표 설명대로. CSS는 spec 3.2(타일: `--porcelain`, `--shadow-low`, 둥글기 14px, 최소 높이 112px / compact 88px, 아이콘 32px / compact 24px, 라벨 16/24/600 / compact 14px, `:active` pressed + `scale(0.98)`, hover 라벨 `--reagent-deep`, `[aria-current=page]` pressed). 그리드 `repeat(auto-fill, minmax(140px, 1fr))` 간격 16px.
- [ ] **Step 2: 확인** — Run: `cd frontend && npm run typecheck && npm run lint` / Expected: 오류 0(기존 경고 1건 `tests/e2e/helpers.ts:26`은 그대로).
- [ ] **Step 3: 커밋** — `feat: launcher registry, icons and grid`

(이 작업은 아직 화면에 붙지 않으므로 e2e는 Task 3에서 함께 검증한다.)

---

### Task 3: 홈 화면·라우팅·아이콘 상단 줄·모든 화면 팝오버, `HeaderMenu` 제거 (spec 2·3·5장, AT-082·084·085)

경로 의미가 바뀌는 순간 기존 e2e가 깨지므로 셸 교체와 e2e 이전을 한 작업으로 묶는다.

**Files:**
- Create: `frontend/src/features/home/HomePage.tsx`, `RecentNotifications.tsx`, `frontend/src/features/nav/TopBar.tsx`, `IconButton.tsx`, `AllScreensPopover.tsx`, `frontend/tests/e2e/home-launcher.spec.ts`
- Modify: `frontend/src/main.tsx`, `frontend/src/styles.css`, `frontend/tests/e2e/helpers.ts`, spec 13.2의 e2e 파일들
- Delete: `frontend/src/features/nav/HeaderMenu.tsx`, `frontend/tests/e2e/header-menu.spec.ts`

**Interfaces:**
- Consumes: Task 2 전부.
- Produces:
  - `HomePage(props: { me: Me; reviewOnly: boolean; can: (a: string) => boolean; badge: Unread | null; onLogout: () => void; layout: ReturnType<typeof useHomeLayout> })` — 머리줄(날짜 `Intl.DateTimeFormat("ko-KR",{dateStyle:"full",timeZone:"Asia/Seoul"})`, `{display_name}님`, `ConnectionSignal`, 로그아웃, REVIEW_ONLY 아니면 `[화면 설정]`), 그리드, `RecentNotifications`. `[화면 설정]`은 Task 4가 연결할 `onOpenSettings?: () => void` prop으로 둔다.
  - `RecentNotifications()` — `GET /notifications` 앞 5건, spec 3.3·10장 규칙. 클릭 시 `api.post(`/notifications/${id}/read`, {}, newRequestKey())`를 기다리지 않고 이동.
  - `IconButton(props: { label: string; icon: JSX.Element; href?: string; current?: boolean; expanded?: boolean; controls?: string; onClick?: () => void; children?: ReactNode })` — `href`면 `<a>`, 아니면 `<button type="button">`; 툴팁 span `role="tooltip"` id 연결.
  - `TopBar(props: { title: string; hash: string; items: LauncherItem[]; badge: Unread | null; userName: string; onLogout: () => void })`
  - `export async function openScreen(page: Page, label: string | RegExp)` (helpers.ts) — `button "모든 화면"`이 보이면 누르고, `navigation "모든 화면"` 안의 링크를 누른다.
  - 화면 제목 맵: 레지스트리 라벨, `#/notes/…` → "노트 열람".

- [ ] **Step 1: 실패하는 e2e 작성** — `home-launcher.spec.ts`에 spec 13.3의 1·2·3·4번 시나리오(설정 저장 5번은 Task 4). 추가로 `popover closes on hash change`: 팝오버 연 뒤 `page.goBack()` → `navigation "모든 화면"` 0개. `helpers.ts`의 `openMenu`를 `openScreen`으로 바꾸고 13.2 목록대로 호출처·특별 처리를 고친다(`reflow.spec.ts` ROUTES에 `"#/daily"` 추가 포함).
- [ ] **Step 2: 실패 확인** — Run: `cd frontend && npx playwright test home-launcher` / Expected: FAIL(홈 그리드 없음).
- [ ] **Step 3: 구현** — `main.tsx`: `home` 분기를 `<HomePage>`로, `#/daily` → `DailyWorkspace`(REVIEW_ONLY 아님), REVIEW_ONLY가 작성·관리 주소를 열면 `<main className="page"><p>이 화면은 검토 전용 모드에서 열 수 없습니다.</p></main>`. 홈이 아닐 때만 `<TopBar>`(기존 `app-header` 클래스 재사용). 검토 전용 안내 띠는 그대로 둔다. 팝오버의 열림·Esc·바깥 클릭·focusout·hash 변경 닫기는 `HeaderMenu`의 `useEffect` 두 개를 옮긴다. 홈 2열(`minmax(0,1fr) 360px`, 간격 24px), 767px 이하 1열. `.menu-button`·`.menu-panel` CSS 삭제.
- [ ] **Step 4: 통과 확인** — Run: `cd frontend && npm run typecheck && npm run lint && npm run test:e2e` / Expected: 전부 PASS(기존 45개에서 `header-menu` 빠지고 새 spec 더해짐).
- [ ] **Step 5: 커밋** — `feat: home launcher and icon-only top bar`

---

### Task 4: 화면 설정 창 (spec 6장, AT-083)

**Files:**
- Create: `frontend/src/features/notifications/NotificationSettings.tsx`, `frontend/src/features/home/ScreenSettingsDialog.tsx`
- Modify: `frontend/src/features/notifications/NotificationsPage.tsx`, `frontend/src/features/home/HomePage.tsx`, `frontend/src/styles.css`, `frontend/tests/e2e/home-launcher.spec.ts`

**Interfaces:**
- Consumes: `useHomeLayout`, `LAUNCHER`, `LauncherIcon`, `Layout`.
- Produces:
  - `NotificationSettings(props: { prefs: Prefs; onSaved: (p: Prefs) => void; primary?: boolean })` — 지금 `Settings` 본문, `<details>` 껍데기 없음. `Prefs` 타입도 이 파일에서 export.
  - `ScreenSettingsDialog(props: { layout: Layout; failed: boolean; can: (a: string) => boolean; onSave: (l: Layout) => Promise<Layout>; onClose: () => void })`

- [ ] **Step 1: 실패하는 e2e 작성** — spec 13.3의 5번 시나리오 + Review Focus 2·3:
  - `layout load failure`: `page.route("**/api/v1/me/home-layout", r => r.abort())` 뒤 홈 → 안내 띠 `화면 설정을 불러오지 못해 기본 배치로 보여 줍니다.`, 창의 `[홈 아이콘 저장]` disabled.
  - `all hidden`: API로 12개 전부 hidden 저장 → 홈에 `표시할 화면이 없습니다. 화면 설정에서 켜세요.`, `[화면 설정]` 보임. 끝에 기본값으로 되돌린다.
- [ ] **Step 2: 실패 확인** — Run: `cd frontend && npx playwright test home-launcher` / Expected: 새 시나리오 FAIL.
- [ ] **Step 3: 구현** — `NotificationsPage`는 `<details className="panel"><summary>…</summary><NotificationSettings primary …/></details>`로 지금 모양 유지. 창은 `SubmitDialog`의 `role="dialog" aria-modal="true" className="dialog"` 방식, `aria-label="화면 설정"`. 홈 아이콘 줄: 체크박스 `"{라벨} 표시"`, `▲` `aria-label="{라벨} 위로"`, `▼` `"{라벨} 아래로"`, 끝 줄 disabled, 이동 후 `role="status"` `"{라벨}을(를) {n}번째로 옮겼습니다"`; 권한으로 안 보이는 항목은 `권한 없음` 캡션. 버튼 `[기본값으로]`, `[홈 아이콘 저장]`(primary, `failed`면 disabled). 성공 `홈 아이콘 설정을 저장했습니다.`, 422·403·네트워크는 `role="alert"`에 서버 `message`(+ `fields`). 열 때 첫 구역 제목에 포커스, Esc·`[닫기]`로 닫고 `[화면 설정]`으로 포커스 복귀.
- [ ] **Step 4: 통과 확인** — Run: `cd frontend && npm run typecheck && npm run lint && npm run test:e2e` / Expected: 전부 PASS.
- [ ] **Step 5: 커밋** — `feat: screen settings dialog for home icons and notifications`

---

### Task 5: 문서·결정 기록 반영 (spec 12장)

**Files:** spec 12장 표의 문서 전부 + `CHANGELOG.md`(2026-10-29 항목에 추가).

- [ ] **Step 1: 반영** — FR-027, A-44(O-18 확정 포함), D-25, O-18 해소 표기, SC-14·SC-03 주소, API 표, 데이터 모델, 아키텍처 단락, T27, 추적표, AT-082~085, DESIGN.md 예외 두 줄. 각 문서 상단 갱신일을 2026-10-29로.
- [ ] **Step 2: 확인** — Run: `grep -rn "HeaderMenu\|분류 메뉴\|기록·검토·자료·관리" docs DESIGN.md` / Expected: spec 문서와 결정 기록의 변경 이력 말고는 결과 없음.
- [ ] **Step 3: 커밋** — `docs: record home launcher decisions (A-44, FR-027, T27)`

---

### 마무리 (작업 아님)

- code-reviewer로 브랜치 전체 검토: 숨김이 권한을 우회하지 않는지, 아이콘 버튼 접근 이름·44px·툴팁, DESIGN.md 토큰만 썼는지.
- 백엔드 pytest, 프론트 typecheck·lint·e2e 전부 다시 실행 후 결과를 그대로 보고. 통과해야만 push·PR.
