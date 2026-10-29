# 권한 화면 개편(역할 정의·역할 지정·Custom) 구현 계획 (T28)

> 상태: 설계 제안(구현 계획) · 갱신: 2026-10-30 · 관련 문서: [설계](../specs/2026-10-30-permission-roles-design.md), [API·권한](../../design/api-and-permissions.md), [데이터 모델](../../design/data-model.md)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 역할(Author·Approver·Manager·기본 사용자)을 DB에 저장하고 사람마다 역할 지정 + Custom(더함/뺌)으로 실제 권한을 계산하며, Manager가 사용자 → 프로젝트 순으로 들어가 권한 표를 보고 고치는 화면(SC-09)으로 바꾼다.

**Architecture:** `apps.authorization`에 `Role`·`RoleGrant`·`RoleAssignment`를 더하고 `PermissionGrant`에 `effect`(ALLOW/DENY)를 둔다. 실제 권한은 `_grants_of()` 한 곳에서 `(역할 전개 ∪ ALLOW) − DENY`로 계산하고 `authorize`·`allowed_scope`·`capabilities`는 그대로다. 기존 `permission-grants`·`permissions/preview` API는 지우고 `/roles`·`/users/{id}/access`(+`/preview`)로 바꾼다. 프론트는 `PermissionsPage`를 사용자 목록·역할 요약·권한 표·역할 편집 창으로 다시 그린다.

**Tech Stack:** Django 5.2 + DRF, pytest(SQLite 기본) / React + Vite + TypeScript, Playwright e2e(workers 1), oxlint, tsc.

**Spec:** [docs/superpowers/specs/2026-10-30-permission-roles-design.md](../specs/2026-10-30-permission-roles-design.md) — 각 작업은 이 문서의 절 번호를 가리킨다. 실행자는 둘 다 읽는다.

## Global Constraints

- 시작 역할 4개(spec §4.1): `AUTHOR`(Author, PROJECT), `APPROVER`(Approver, PROJECT), `MANAGER`(Manager, SYSTEM), `DEFAULT_USER`(기본 사용자, SYSTEM). 권한 줄은 지금 `ROLE_PRESETS`·`BOOTSTRAP_ADMIN`·`DEFAULT_USER` 값 그대로.
- `Role.name`이 PK(문자열). 감사기록 `resource_id`는 UUID라 역할은 `uuid5(NAMESPACE_URL, f"eln:role:{name}")`로 가리킨다. 복원(`restore_backup`은 `obj.save()` 덮어쓰기)이 이름 PK여야 충돌 없이 된다.
- 실제 권한 = `(⋃ RoleGrant 전개 ∪ PermissionGrant[ALLOW]) − PermissionGrant[DENY]`, 비활성 사용자는 빈 집합(spec §5). 규칙 6(매 요청 서버 검사) 유지.
- 겸임 검사: `WRITE_ACTIONS`와 `notes.review`가 같은 프로젝트에 함께 있으면 422(spec §5.1). 역할 수 제한 없음.
- 위임(spec §5.2): 시스템 `permissions.manage`는 전부, 프로젝트 `permissions.manage`만 가진 사람은 그 프로젝트의 프로젝트 역할 지정(역할의 모든 줄을 위임할 수 있을 때만)과 본인이 가진 기능의 Custom만. 역할 정의 편집은 시스템 Manager만(403).
- 문구(그대로 쓴다): 위임 밖 `위임받은 범위 밖의 권한은 바꿀 수 없습니다.` · 사람 단위 겸임 `같은 프로젝트에서 Author(작성)와 Approver(검토) 권한을 함께 줄 수 없습니다.` · 역할 편집 겸임 `이 권한을 넣으면 {표시이름}이(가) {프로젝트 코드}에서 작성과 검토를 함께 갖게 됩니다.`(2건 이상이면 ` (외 N건)` 붙임) · 역할 자체 겸임 `작성 계열과 검토·승인·반려를 한 역할에 함께 넣을 수 없습니다.` · 범위 밖 `이 역할의 범위에서 쓸 수 없는 기능입니다.` · 동시 편집 409 화면 문구는 지금 그대로.
- `POLICY_VERSION = "2026-10-30.2"`. `ROLE_PRESETS`·`DEFAULT_USER`·`BOOTSTRAP_ADMIN`은 `policy.py`에서 지우고 시작 데이터는 `apps/authorization/seed.py`(이관·시험 전용)에만 둔다.
- 구 API `GET/PUT /users/{id}/permission-grants`·`POST /permissions/preview`는 삭제(404). 이중 API 금지.
- 이관 `0004_roles`는 되돌리기 없음(`RunPython.noop`). 역할로 되돌리는 추측 금지(spec §4.4 3).
- 새 npm·pip 의존성 금지. DESIGN.md 토큰만, 강조색 `--reagent` 하나. 표는 `<table>`, 체크박스·3상태 버튼·역할 ✓에 `aria-label`. 흐림 ✓ 대비 3:1 이상.
- 합성 데이터만. 실행하지 않은 시험을 통과했다고 쓰지 않는다. 커밋은 Conventional Commits + `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>`. 브랜치 `claude/permission-roles-f38892`. 푸시는 전 시험 통과 뒤.
- 보안 리뷰 관문: Task 1~3이 끝나면 `security-reviewer` 서브에이전트가 권한 계산·위임·겸임·이관을 리뷰하고, 지적은 Task 4 전에 고친다.

## Review Focus

1. 역할에 없는 기능을 DENY로 빼도 저장되고 오류 없음, 나중에 역할이 그 기능을 얻어도 막힘 → Task 3 `test_deny_outlives_role_change`.
2. 같은 (action, scope, ownership)에 ALLOW와 DENY를 한 요청에 넣음 → 422 → Task 3 `test_allow_and_deny_same_key_rejected`.
3. 프로젝트 삭제 뒤 `RoleAssignment`가 남아 유령 권한이 되는 것 → Task 1 `test_delete_removes_role_assignments`.
4. 역할 편집으로 마지막 시스템 관리자의 `permissions.manage`가 빠짐 → 409 → Task 2 `test_role_edit_cannot_drop_last_admin`.
5. 비활성 사용자가 역할을 갖고 있을 때 역할 편집 겸임 검사가 그 사람을 위반으로 세는 것 → 비활성은 빈 집합이므로 세지 않음 → Task 2 `test_role_edit_ignores_inactive_assignees`.

---

## 파일 구조

| 파일 | 책임 |
|---|---|
| `backend/apps/authorization/models.py` | `Role`·`RoleGrant`·`RoleAssignment` 추가, `PermissionGrant.effect` |
| `backend/apps/authorization/seed.py` (신규) | `SEED_ROLES` 리터럴 + `seed_roles(Role, RoleGrant)` — 이관·시험 픽스처만 사용 |
| `backend/apps/authorization/migrations/0004_roles.py` | 스키마 + 데이터 이관(spec §4.4) |
| `backend/apps/authorization/policy.py` | `CATALOG` 5-튜플(설명·그룹), 상수 삭제, 정책 버전 |
| `backend/apps/authorization/services.py` | `_grants_of`·`_active_grants`, 역할 지정 부여, `/access` 계획·교체·미리보기 |
| `backend/apps/authorization/roles.py` (신규) | 역할 정의 조회·교체, 역할 편집 겸임 검사 |
| `backend/apps/authorization/api.py` | `/roles`·`/users/{id}/access` 뷰, 구 경로 삭제 |
| `backend/apps/notes/submission.py` | `list_reviewers`가 실제 권한 기준 |
| `backend/apps/operations/management/commands/seed_synthetic.py` | 역할 지정으로 시드 |
| `backend/tests/conftest.py` | `ensure_roles` autouse 픽스처, `grant_author` → 역할 지정 |
| `backend/tests/security/test_roles.py` (신규) | 권한 계산·역할 편집·겸임·위임·이관 |
| `backend/tests/security/test_permissions.py` | 구 API 시험을 `/access`로 이전 |
| `ops/restore/roles_check.py` (신규), `ops/restore/test_upgrade.sh` | 구버전 데이터 이관 확인 |
| `frontend/src/features/permissions/api.ts` (신규) | 타입·API 호출 |
| `frontend/src/features/permissions/PermissionsPage.tsx` | 사용자 목록·역할 요약·저장 줄·자료 묶음 구역 |
| `frontend/src/features/permissions/AccessTable.tsx` (신규) | 한 범위의 권한 표(요약·Custom·역할 열) |
| `frontend/src/features/permissions/RoleEditDialog.tsx` (신규) | 역할 정의 편집 모달 |
| `frontend/src/styles.css` | `.access-table`, `.tri`, `.role-on/.role-off` |
| `frontend/tests/e2e/helpers.ts` | `grantAuthorToSelf`·`setProjectAccess`를 `/access`로 |
| `frontend/tests/e2e/permissions.spec.ts` | 새 화면 e2e(AT-086~AT-089) |
| 문서 | 결정 기록 A-49·D-26, API §2·§4, 데이터 모델 §3, 기능 명세 SC-09, 추적표, 인수 시험 AT-086~089, 구현 계획 T28, CHANGELOG |

---

### Task 1: 저장 구조·이관·실제 권한 계산 (spec §4, §5, §8)

**Files:**
- Create: `backend/apps/authorization/seed.py`, `backend/apps/authorization/migrations/0004_roles.py`(makemigrations 뒤 RunPython 추가), `backend/tests/security/test_roles.py`
- Modify: `backend/apps/authorization/models.py`, `services.py`, `policy.py`(상수 삭제만), `backend/apps/notes/submission.py:285-295`, `backend/apps/operations/management/commands/seed_synthetic.py:17-50`, `backend/tests/conftest.py`, `backend/tests/integration/test_projects.py:162-168`
- Test(고침): `backend/tests/security/test_catalog_scope.py:45`, `backend/tests/integration/test_notifications.py:112`, 그 밖에 `grant_bootstrap_admin`·`grant_default_user`가 만든 행을 `PermissionGrant...delete()`로 지우던 시험(실행해서 찾는다)

**Interfaces:**
- Produces(models): `Role(name: str PK[32], label[64], scope_type[16], version: int=1, updated_at auto_now)`; `RoleGrant(role FK CASCADE related_name="grants", action[64], ownership[8]="ANY", unique(role, action))`; `RoleAssignment(user FK PROTECT related_name="role_assignments", role FK PROTECT, scope_id UUID null, unique(user, role, scope_id))`; `PermissionGrant.effect: str="ALLOW"`(Check in ALLOW/DENY, unique에 `effect` 포함 → 제약 이름 `uniq_grant` 유지).
- Produces(seed): `SEED_ROLES: dict[name, {"label", "scope_type", "grants": [(action, ownership)]}]`, `seed_roles(Role, RoleGrant) -> None`(get_or_create, 멱등).
- Produces(services): `Key = (action, scope_type, scope_id|None, ownership)`; `_grants_of(user_ids: Iterable[UUID]) -> dict[UUID, set[Key]]`(활성 사용자만 키가 있고 3회 쿼리); `_active_grants(user_id) -> set[Key]`는 이를 호출; `assign_role(user, name: str, scope_id: UUID|None) -> None`(get_or_create); `grant_default_user(user)`·`grant_bootstrap_admin(user)`는 역할 지정으로; `system_grant_holders(action)`·`holds()`·`_assert_admin_remains()`는 실제 권한 기준; `project_holders(action: str, project_id) -> list[UUID]`(활성 사용자 중 그 프로젝트에서 action 보유); `revoke_scope`가 `RoleAssignment`도 지움.
- `_role_ref(name) -> ResourceRef("role", uuid5(NAMESPACE_URL, f"eln:role:{name}"))`.

- [ ] **Step 1: 실패하는 시험 작성** — `test_roles.py` (`tests.conftest`의 `actor_for`·`make_user` 사용; `g()`·`give()`는 `test_permissions.py`에서 import)

```python
def test_role_only(make_user):                 # assign_role(u,"AUTHOR",A) → authorize(notes.create, proj(A)) 통과, proj(B) 거부
def test_role_plus_allow(make_user):           # AUTHOR + ALLOW exports.create → 둘 다 통과
def test_role_minus_deny(make_user):           # AUTHOR + DENY (notes.amend, PROJECT, A, ANY) → notes.amend 거부, notes.create 통과
def test_deny_beats_allow(make_user):          # ALLOW+DENY notes.read 같은 키 → 거부
def test_inactive_user_has_no_grants(make_user):  # AUTHOR 지정 뒤 is_active=False → _active_grants == set()
def test_default_user_role_and_revocation(make_user):
    # grant_default_user → (notes.read,SYSTEM,None,ANY)·(catalog.read,...) 보유; DENY notes.read SYSTEM 추가 → allowed_scope(notes.read).system is False
def test_system_grant_holders_uses_roles(make_user):  # make_user(admin=True) → system_grant_holders("users.manage") == [admin.id]
def test_project_holders_and_reviewers(make_user):    # APPROVER 지정 → project_holders("notes.review", A) == [u.id]
def test_migration_0004_from_legacy_grants(make_user):
    # Role 전부 삭제 후, 사용자 3명을 User.objects.create_user로 만들고(기본 역할 없음) 구형 PermissionGrant만 넣는다:
    #  a: notes.read+catalog.read SYSTEM(기본 묶음) + notes.review PROJECT A / b: catalog.read SYSTEM만(notes.read 회수됨) / c: is_active=False
    # importlib.import_module("apps.authorization.migrations.0004_roles").forward(django.apps.apps, None) 실행 →
    #  Role 4개; a·b에 DEFAULT_USER 지정, c는 없음; a·b의 SYSTEM notes.read/catalog.read ALLOW 행 없음;
    #  b에 (notes.read,SYSTEM,None,ANY,DENY) 행 있음; a의 notes.review 행은 effect=="ALLOW"로 남음; a·b authz_epoch == 1, c == 0
```

`test_projects.py:162-168`의 삭제 시험에 `RoleAssignment.objects.create(user=admin, role_id="AUTHOR", scope_id=pid)`를 더하고 삭제 뒤 `RoleAssignment.objects.filter(scope_id=pid).exists()`가 False임을 단언(`test_delete_removes_role_assignments`로 이름 바꿈).

- [ ] **Step 2: 실패 확인**

Run: `cd backend && .venv/Scripts/python -m pytest -q tests/security/test_roles.py`
Expected: `ImportError`(assign_role 없음) 또는 모델 없음으로 전부 FAIL.

- [ ] **Step 3: 구현**
  - `seed.py`: `SEED_ROLES`는 지금 `ROLE_PRESETS` 3개 + `DEFAULT_USER: {"label": "기본 사용자", "scope_type": "SYSTEM", "grants": [("notes.read","ANY"),("catalog.read","ANY")]}`. `policy.py`에서 세 상수를 지운다(`CATALOG`·`SELF_ONLY`·`WRITE_ACTIONS`·`SYSTEM`은 유지).
  - `models.py`: 위 Interfaces대로. `makemigrations authorization -n roles` → 생성된 `0004_roles.py`에 `forward(apps, schema_editor)` RunPython을 **스키마 작업 뒤**에 붙인다: ① `seed.seed_roles(Role, RoleGrant)` ② 활성 사용자마다 `DEFAULT_USER` 지정; `(notes.read|catalog.read, SYSTEM)` ALLOW 행은 삭제하고, 없던 기능은 `effect="DENY"` 행 생성 ③ 나머지 행은 손대지 않음(`effect` 기본값 ALLOW) ④ 영향받은 사용자 `authz_epoch` +1. 되돌리기 `RunPython.noop`. 모듈 문서 문자열에 A-20·A-47·A-48·A-49 언급.
  - `services.py`: `_grants_of`(RoleAssignment `select_related("role")` + `prefetch_related("role__grants")`, PermissionGrant를 effect별로 나눔), `_active_grants`, `assign_role`, `grant_default_user`·`grant_bootstrap_admin`(MANAGER + DEFAULT_USER), `system_grant_holders`·`project_holders`·`_assert_admin_remains`는 `_grants_of(활성 사용자 전원)`으로, `revoke_scope`에 `RoleAssignment.objects.filter(scope_id=scope_id).delete()`(사용자 집합에 합산). `role_presets()` 삭제. 구 `replace_grants`·`preview_grants`·`manageable_grants`는 이 작업에서는 그대로 둔다(Task 3에서 교체).
  - `submission.py` `list_reviewers`: `PermissionGrant` 조회를 `project_holders("notes.review", project_id)`로.
  - `seed_synthetic.py`: `ROLE_PRESETS` 루프 → `assign_role(admin, "AUTHOR", project)`, reviewer → `assign_role(reviewer, "APPROVER", project)`, retired는 지금처럼 ALLOW 행.
  - `conftest.py`: `@pytest.fixture(autouse=True) def ensure_roles(db)` — `Role.objects.exists()`가 False면 `seed_roles(Role, RoleGrant)`(transaction=True 시험의 flush 뒤 복구). `grant_author` → `assign_role(user, "AUTHOR", project_id)`.
  - 깨진 기존 시험: 기본 묶음·관리자 묶음 행을 `delete()`하던 곳은 `PermissionGrant.objects.create(..., effect="DENY")` 또는 `RoleAssignment.objects.filter(user=..., role_id=...).delete()`로 바꾼다. 의미는 바꾸지 않는다.

- [ ] **Step 4: 통과 확인**

Run: `cd backend && .venv/Scripts/python manage.py makemigrations --check --dry-run && .venv/Scripts/python -m pytest -q`
Expected: 마이그레이션 누락 없음, 전체 PASS(기존 333 + 새 시험, skipped 6).

- [ ] **Step 5: 커밋** — `feat: store roles in db and compute effective grants with allow/deny`

---

### Task 2: 권한 카탈로그 설명·역할 정의 API (spec §4.3, §5.1 역할 편집, §5.3, §6 `/roles`)

**Files:**
- Create: `backend/apps/authorization/roles.py`
- Modify: `backend/apps/authorization/policy.py`, `services.py`(`catalog()`), `api.py`
- Test: `backend/tests/security/test_roles.py`(추가)

**Interfaces:**
- Consumes: Task 1의 `_grants_of`, `_assert_roles_separate`, `_bump_epoch`, `_role_ref`, `run_once`.
- Produces(policy): `CATALOG[action] = (scopes, owns, label, description, group)`; 그룹 이름 `노트`·`검토·의견`·`프로젝트 관리`·`시스템 관리`·`자료 묶음`·`내보내기`. 설명은 spec §4.3 예시 5개를 그대로 쓰고 나머지는 한 문장. `POLICY_VERSION="2026-10-30.2"`.
- Produces(services): `catalog() -> list[{action, label, description, group, scope_types, ownership, self_only}]`.
- Produces(roles.py): `list_roles() -> list[{name, label, scope_type, version, grants:[{action, ownership}]}]`; `replace_role(actor, name: str, grants: list, expected_version: int, meta: CommandMeta) -> MutationResult`(`run_once(actor, "roles.replace", name, ...)`, 감사 `role.changed` on `_role_ref(name)`, `before_ref`/`after_ref`에 권한 줄 정렬 문자열, 지정 대상 전원 `_bump_epoch`, `version += 1`).
- HTTP: `GET /roles` → `{roles, catalog}`; `PUT /roles/{name}` 본문 `{grants, expected_version, reason}` + `Idempotency-Key` → `{resource_id: name, version, replayed}`; 404 모르는 이름; 409 `STATE_CONFLICT`; 422 `VALIDATION_FAILED`(`fields.grants`); 403 시스템 Manager 아님.

- [ ] **Step 1: 실패하는 시험 작성** — `test_roles.py`에 추가

```python
def test_catalog_has_description_and_group(): # catalog()의 notes.create 항목 description == "이 프로젝트에 새 노트를 만든다", group == "노트"; 모든 항목 group ∈ 6개
def test_role_edit_applies_immediately(make_user):
    # admin, u=AUTHOR@A; replace_role(admin,"AUTHOR", AUTHOR 줄 + (exports.create,ANY), version=1) →
    # authorize(u, exports.create, proj(A)) 통과; u.authz_epoch +1; AuditEvent(action="role.changed").exists(); Role version == 2
def test_role_edit_version_conflict(make_user):  # expected_version=99 → DomainError code STATE_CONFLICT
def test_role_edit_rejects_out_of_scope_action(make_user):  # AUTHOR에 users.manage → VALIDATION_FAILED, fields["grants"] == 범위 밖 문구
def test_role_edit_rejects_write_and_review_in_one_role(make_user):  # APPROVER에 notes.create → 422 역할 자체 겸임 문구
def test_role_edit_conflict_message_names_user_and_project(make_user):
    # Project(code="CHEM-01") 생성, kim=AUTHOR@p + Custom ALLOW notes.review@p는 겸임이라 못 넣으므로:
    # kim=APPROVER@p, lee=APPROVER@p; replace_role(APPROVER + (notes.create,ANY)) → 422
    # fields["grants"] == "이 권한을 넣으면 합성 사용자이(가) CHEM-01에서 작성과 검토를 함께 갖게 됩니다. (외 1건)"
def test_role_edit_ignores_inactive_assignees(make_user):  # 위와 같되 lee.is_active=False → " (외 1건)" 없음
def test_role_edit_requires_system_manager(make_user):     # PROJECT permissions.manage만 → PermissionDeniedError
def test_role_edit_cannot_drop_last_admin(make_user):      # MANAGER에서 permissions.manage 빼기 → STATE_CONFLICT
def test_roles_api(api, make_user):  # GET /api/v1/roles 200에 roles 4개·catalog; PUT /roles/AUTHOR reason 없음 400; key 없음 400; 모르는 이름 404
```

- [ ] **Step 2: 실패 확인**

Run: `cd backend && .venv/Scripts/python -m pytest -q tests/security/test_roles.py -k "catalog or role_edit or roles_api"`
Expected: FAIL(`roles` 모듈 없음, catalog 키 없음).

- [ ] **Step 3: 구현**
  - `policy.py` `CATALOG` 5-튜플. `services.catalog()`·`_normalize`의 튜플 언패킹을 맞춘다.
  - `roles.py` `replace_role`: ① `enforce_session_mode` ② `("permissions.manage","SYSTEM",None,"ANY") in _active_grants(actor)` 아니면 403 ③ 정규화: `CATALOG`에 있고 `role.scope_type ∈ scopes`, ownership 규칙은 `_normalize`와 같음(공통 함수로 뽑아 재사용) ④ 역할 자체 겸임 ⑤ `expected_version` 비교 → 409 ⑥ 지정 대상 `(user_id, scope_id)` 전원의 새 실제 권한을 메모리에서 계산(`_grants_of` 결과에서 이 역할의 옛 전개를 빼고 새 전개를 더함) → 프로젝트별 겸임 위반 목록 → 첫 건 문구 + 건수 ⑦ MANAGER 편집이면 `_assert_admin_remains`(새 집합 기준) ⑧ 저장·epoch·감사.
  - `api.py`: `roles(request)`(GET), `role_detail(request, name)`(PUT) — `permission_grants` 뷰와 같은 입력 검증 꼴. `path("roles", roles)`, `path("roles/<str:name>", role_detail)`.

- [ ] **Step 4: 통과 확인**

Run: `cd backend && .venv/Scripts/python -m pytest -q`
Expected: 전체 PASS.

- [ ] **Step 5: 커밋** — `feat: role definition api with immediate propagation`

---

### Task 3: `/users/{id}/access` API, 구 API 삭제, 기존 시험 이전 (spec §5.1 사람 단위, §5.2, §6, §8)

**Files:**
- Modify: `backend/apps/authorization/services.py`(`_plan`·`replace_grants`·`preview_grants`·`manageable_grants` 교체), `api.py`
- Test: `backend/tests/security/test_permissions.py`(API 경로·`replace_grants` 호출 이전), `test_mobile_mode.py:57`, `test_default_visibility.py:14-18`, `test_roles.py`(추가)

**Interfaces:**
- Consumes: Task 1·2 전부.
- Produces: `AccessSpec`(정규화 결과) = `assignments: set[(role_name, scope_id|None)]`, `custom: set[(action, scope_type, scope_id|None, ownership, effect)]`; `_normalize_access(data) -> AccessSpec`(422 모음); `_can_delegate_role(manager: set, role: Role, scope_id) -> bool`; `user_access(actor, target_user_id) -> dict`; `preview_access(actor, target_user_id, data) -> {added, removed, effective}`; `replace_access(actor, target_user_id, data, expected_epoch, meta) -> MutationResult`(`run_once(actor, "access.replace", ...)`, 감사 `permission.changed` `after_ref="authz_epoch:{n} roles:{AUTHOR@<sid>,...} +{a} -{r}"`).
- GET 응답(spec §6): `{user_id, authz_epoch, policy_version, system:{roles:[name], custom:[{action, ownership, effect}]}, projects:[{project_id, code, name, roles, custom}], collections:[{collection_id, name, custom}], effective:[{action, scope_type, scope_id, ownership}], catalog, roles, outside_scope_count}`. `projects`는 `visible_project_ids(actor)` 범위의 전 프로젝트(코드순), `collections`는 전 묶음(이름순, A-48). 범위 밖 행은 빼고 세기만.
- PUT 본문: `{system:{roles, custom}, projects:[{project_id, roles, custom}], collections:[{collection_id, custom}], expected_authz_epoch, reason}`. 빠진 묶음(프로젝트 항목 없음)은 "그 범위의 지정·Custom 없음"으로 본다(전체 교체). 역할 이름 불명·역할 scope_type과 구조 불일치·ALLOW+DENY 같은 키 → 422. 위임 밖 변경 → 403 문구. 겸임 → 422.
- 삭제: `permission_grants`·`preview` 뷰와 경로, `manageable_grants`·`preview_grants`·`replace_grants`·`_plan`.

- [ ] **Step 1: 실패하는 시험 작성**

`test_roles.py`에 추가:
```python
def test_access_get_shape(api, make_user):  # admin GET /users/{kim}/access 200: system.roles == ["DEFAULT_USER"], projects에 공통 업무 행, effective에 notes.read SYSTEM, catalog·roles 포함
def test_access_put_assigns_role_and_custom(make_user):
    # replace_access(admin, kim, {"system":{"roles":["DEFAULT_USER"],"custom":[]}, "projects":[{"project_id":A,"roles":["AUTHOR"],"custom":[{"action":"exports.create","ownership":"ANY","effect":"ALLOW"}]}]}, epoch) →
    # RoleAssignment(kim, AUTHOR, A) 존재; authorize(exports.create, proj(A)) 통과; epoch +1; permission.changed after_ref에 "AUTHOR@"
def test_access_put_conflict_on_person(make_user):  # AUTHOR + custom ALLOW notes.review → VALIDATION_FAILED fields.grants == 사람 단위 문구
def test_access_put_conflict_two_roles(make_user):  # projects[0].roles == ["AUTHOR","APPROVER"] → 같은 422 문구(역할 지정 경로)
def test_allow_and_deny_same_key_rejected(make_user):  # custom에 notes.read ALLOW·DENY 둘 → VALIDATION_FAILED
def test_deny_outlives_role_change(make_user):
    # kim=APPROVER@A + DENY (exports.create@A) 저장 OK → replace_role(APPROVER + exports.create) → authorize(kim, exports.create, A) 여전히 거부
def test_project_manager_delegation_for_roles(make_user):
    # mgr: ALLOW permissions.manage@A + notes.read@A. mgr가 kim에게 AUTHOR@A 지정 → PermissionDeniedError(notes.create 미보유)
    # mgr를 AUTHOR@A로도 지정 후 다시 → 통과. APPROVER@A 지정 → 403(notes.review 미보유). system.roles=["MANAGER"] → 403
def test_outside_scope_rows_untouched(make_user):
    # kim: AUTHOR@B + custom notes.read@B; mgr(A만) PUT projects=[] → B 행 그대로, GET outside_scope_count == 2
def test_access_epoch_conflict(make_user):  # expected_epoch 불일치 → STATE_CONFLICT
def test_preview_access_diff_is_effective_based(make_user):  # kim=DEFAULT_USER; AUTHOR@A 지정 미리보기 → added에 notes.create@A 포함, 저장 안 됨
def test_old_permission_api_is_gone(api, make_user):  # GET /users/{id}/permission-grants 404, POST /permissions/preview 404
def test_review_only_cannot_put_access(...)  # test_mobile_mode.py:57 줄을 /access로 바꾼다(기존 시험 안)
```

`test_permissions.py`: `replace_grants(..., grants, ...)` 호출은 `replace_access(..., {"projects":[{"project_id": A, "roles": [], "custom": [...]}]}, ...)`로, `permission-grants` 경로는 `/access`로, `preview_grants`는 `preview_access`로 옮기되 단언 의미는 유지한다(`test_replace_keeps_grants_outside_managers_range`는 PUT `projects:[{"project_id":A,...}]`만 보내도 B 행이 남는 것으로). `test_default_visibility.put_grants`도 같은 꼴로.

- [ ] **Step 2: 실패 확인**

Run: `cd backend && .venv/Scripts/python -m pytest -q tests/security/test_roles.py tests/security/test_permissions.py`
Expected: 새 시험 FAIL(`replace_access` 없음), 옮긴 시험 FAIL(404).

- [ ] **Step 3: 구현** — `services.py`
  - `_normalize_access`: 구조 검증 → `assignments`·`custom`. custom 항목 검증은 Task 2에서 뽑은 공통 함수 + `effect`.
  - `_access_plan(actor, target, data)`: 관리자 집합 → `_require_any_manager` → 현재 `assignments`·`custom` 조회 → 위임 가능한 부분집합끼리 diff → 위임 밖 변경이면 403 → 새 집합으로 실제 권한 계산(`_grants_of`와 같은 전개 함수를 집합 입력으로 재사용: `_expand(assignments, custom) -> set[Key]`) → `_assert_roles_separate` → `(to_add_assign, to_remove_assign, to_add_custom, to_remove_custom, effective_before, effective_after)`.
  - `replace_access`: `select_for_update` 사용자, epoch 비교 → 행 추가·삭제 → ADMIN_PAIR가 빠졌으면 `_assert_admin_remains` → epoch·감사. `preview_access`: `added = after − before`, `removed = before − after`, `effective = after`.
  - `user_access`: GET 조립. `api.py`: `user_access(request, user_id)`(GET/PUT), `user_access_preview(request, user_id)`(POST). 경로 `users/<uuid:user_id>/access`, `users/<uuid:user_id>/access/preview`. 구 경로·뷰·서비스 삭제.

- [ ] **Step 4: 통과 확인**

Run: `cd backend && .venv/Scripts/python -m pytest -q && grep -rn "permission-grants\|permissions/preview\|role_presets\|ROLE_PRESETS" backend --include=*.py`
Expected: 전체 PASS, grep 결과 없음.

- [ ] **Step 5: 커밋** — `feat: user access api with role assignments and custom allow/deny`

- [ ] **Step 6: 보안 리뷰 관문** — `security-reviewer` 서브에이전트에 Task 1~3 diff(`git diff main...HEAD -- backend`)를 넘겨 권한 계산·위임·겸임·이관·마지막 관리자 보호를 리뷰받고, 지적은 여기서 고쳐 `fix:` 커밋한다.

---

### Task 4: e2e 도우미와 기존 e2e를 `/access`로 이전 (spec §6 마지막 줄)

**Files:**
- Modify: `frontend/tests/e2e/helpers.ts:70-100`, `exports.spec.ts`, `history.spec.ts`, `home-launcher.spec.ts`, `mobile-review.spec.ts`, `note-clipboard.spec.ts`, `note-copy.spec.ts`, `notifications.spec.ts`, `projects.spec.ts`, `review.spec.ts`

**Interfaces:**
- Produces(helpers): `setProjectAccess(page, userId: string, projectId: string, roles: string[], custom: {action: string; ownership?: "ANY"|"SELF"; effect?: "ALLOW"|"DENY"}[] = [])` — `GET /users/{id}/access`로 현재 `system`·`projects`·`collections`를 읽어 해당 프로젝트 항목만 바꿔 `PUT`(reason `"e2e 권한 설정"`), `expect(status).toBe(200)`. `grantAuthorToSelf(page, projectId)` = `setProjectAccess(page, me.id, projectId, ["AUTHOR"])`. `AUTHOR_GRANTS` 상수 삭제.
- 각 spec의 `permission-grants` GET+PUT 쌍을 한 줄로: 검토자 부여(`notes.review`+`notes.read`) → `["APPROVER"]`; `exports.create` 더하기 → `custom:[{action:"exports.create"}]`(기존 역할 유지하려면 GET의 roles를 넘긴다: 도우미가 `roles`를 그대로 덮어쓰므로 `projects.spec.ts:72`처럼 Author 일부만 주던 곳은 `["AUTHOR"]`로); 회수(`exports.spec.ts:46`) → `setProjectAccess(writer, m.id, projectId, [])`.

- [ ] **Step 1: 도우미와 spec 수정** — 위 매핑대로. 타입은 `JsonBody`에 맞춘다.

- [ ] **Step 2: 확인**

Run: `cd frontend && npx tsc --noEmit && npm run lint && npx playwright test exports history home-launcher mobile-review note-clipboard note-copy notifications projects review`
Expected: 형 검사·lint 오류 0(helpers.ts:26 기존 경고 1건), 지정한 9개 파일 전부 PASS. (`permissions.spec.ts`는 Task 5에서 다시 쓴다.)

- [ ] **Step 3: 커밋** — `test: move e2e permission helpers to the access api`

---

### Task 5: 화면 SC-09 다시 그리기 + 권한 e2e (spec §7, §9 e2e)

**Files:**
- Create: `frontend/src/features/permissions/api.ts`, `AccessTable.tsx`, `RoleEditDialog.tsx`
- Rewrite: `frontend/src/features/permissions/PermissionsPage.tsx`, `frontend/tests/e2e/permissions.spec.ts`
- Modify: `frontend/src/styles.css`

**Interfaces:**
- Consumes: Task 3 GET/PUT/preview 모양, Task 2 `/roles`. `main.tsx`의 `<PermissionsPage canIssueReset=…/>` 서명은 그대로.
- Produces(api.ts): `type Effect = "ALLOW"|"DENY"`, `type Custom = {action; ownership; effect}`, `type ScopeAccess = {roles: string[]; custom: Custom[]}`, `type Access`(GET 모양), `type RoleDef = {name; label; scope_type; version; grants}`, `getAccess(id)`, `putAccess(id, body, key)`, `previewAccess(id, body)`, `getRoles()`, `putRole(name, body, key)`.
- Produces(AccessTable props): `{scopeType, scopeId: string|null, catalog, effective: Set<string>, custom: Custom[], roles: RoleDef[], assigned: string[], onCustom(action, next: Custom|null), canEditRoles: boolean, onEditRole(role)}`. 행 키 `${action}|${ownership}`.
- 화면 구조·문구는 spec §7 그림대로: 왼쪽 `<nav aria-label="사용자">` 버튼 목록(비활성 `disabled` + `· 비활성`), 머리 `h2 "{표시명} ({로그인명})"` + 재설정 링크(지금 조건·컴포넌트), 역할 요약 `<table aria-label="역할 요약">`(첫 줄 `시스템`: 시스템 역할 체크박스 `aria-label="{label} 역할"`, 프로젝트 줄: `<select aria-label="{code} 역할">` 옵션 `없음`/프로젝트 역할 label; 행 클릭 → `aria-selected`), 권한 표 `<table aria-label="{범위} 권한">`(그룹 머리 행, 행 = `label` + `description`, 요약 ✓ `aria-label="{label} 요약: 허용"`, Custom 3상태 `<button aria-label="{label} Custom: 없음|더함|뺌">`, 역할 열 ✓ `aria-label="{label} 역할로 허용"` + 지정 안 된 역할은 `.role-off`), 역할 열 머리에 시스템 Manager만 `<button aria-label="{label} 역할 편집">`, 저장 줄(`변경 사유` → `미리보기` → `저장`), `<details>` `자료 묶음 권한`(묶음 `<select>` + 체크박스 목록, ALLOW만).
- Custom 소유 범위: `self_only`면 SELF, `ownership && !self_only`면 ALLOW일 때 옆에 `<select aria-label="{label} 범위">`(다른 사람 포함/본인), 아니면 ANY. 역할 열에 ✓인 행에서 ALLOW를 켜면 셀에 `중복` 글자.
- 역할 편집 창: `<dialog>` 또는 `role="dialog" aria-label="{label} 역할 편집"`, 같은 행 구조 + 체크박스 한 열(`aria-label="{label}"`), 사유, 저장. 422는 `role="alert"`에 서버 `fields.grants` 그대로. 저장 뒤 `getRoles()`·`getAccess()` 다시.
- 오류: 409 → 지금 문구로 다시 불러오기. 그 외 `errorText`.

- [ ] **Step 1: e2e 작성(실패)** — `permissions.spec.ts`를 다시 쓴다. 기존 2번째 시험(권한 없는 사용자 흐림+403)은 그대로 둔다.

```ts
test("Manager가 사용자에게 프로젝트 Author를 지정하면 그 사용자가 노트를 쓸 수 있다 (AT-086)")
  // E2E_USER 로그인 → createProject(PR-1) → 사용자·권한 화면 → nav "사용자"에서 "시험구성원 (e2e-member)" 클릭
  // → "PR-1 역할" select를 "Author" → "미리보기" → region "적용 결과"에 "노트 작성" 포함 → 사유 → 저장 → status "저장했습니다."
  // → 새 컨텍스트로 E2E_MEMBER 로그인 → 홈 link "노트 쓰기"가 aria-disabled 아님 → #/daily에서 노트 추가·PR-1 선택 → article /PR-1-0001/ 보임
test("Custom으로 Approver의 의견 작성을 빼면 API가 거부한다 (AT-087)")
  // createProject(PR-2) → member를 "PR-2 역할" Approver → 저장 → PR-2 행 클릭 → "의견 작성 Custom: 없음" 버튼 두 번 → aria-label "…: 뺌"
  // → 저장 → writer가 노트 만들어 API로 submitVia → member apiCall POST /notes/{id}/comments {body:"x"} → 403
test("Author 역할에서 정정 작성을 빼면 다른 Author의 요약에서 사라진다 (AT-088)")
  // createProject(PR-3) → member를 Author로 → 표 머리 "Author 역할 편집" → dialog에서 checkbox "새 정정 초안 작성" uncheck → 사유 → 저장
  // → 권한 표 행 "새 정정 초안 작성"의 요약 ✓ 없음(aria-label "… 요약: 없음") → 끝에 다시 체크해 되돌린다(다른 시험이 같은 DB를 쓴다)
test("Author인 사용자에게 Custom으로 검토를 더하면 서버 문구가 보인다 (AT-089)")
  // createProject(PR-4) → member Author → 저장 → "검토·승인·반려 Custom: 없음" 한 번 → 저장 → alert에 "함께 줄 수 없습니다"
```

- [ ] **Step 2: 실패 확인**

Run: `cd frontend && npx playwright test permissions`
Expected: 새 시험 4개 FAIL(요소 없음), 기존 흐림 시험 PASS.

- [ ] **Step 3: 구현** — 위 Interfaces대로. 스타일: `.access-table th:first-child`에 설명을 작은 글씨 두 줄로, `.tri`는 44px 사각 버튼(빈칸/✓/✕), `.role-on` `--color-body`, `.role-off`는 `--color-muted`(대비 3:1 확인), `.access-layout`은 `grid-template-columns: 220px 1fr`(휴대폰 폭 1열). 역할 편집 모달은 `.settings-dialog` 클래스 재사용.

- [ ] **Step 4: 통과 확인**

Run: `cd frontend && npx tsc --noEmit && npm run lint && npm run test:e2e`
Expected: 오류 0(기존 경고 1건), e2e 전부 PASS(65 − 3 + 4 = 66 이상).

- [ ] **Step 5: 커밋** — `feat: permission page with role summary, custom allow/deny and role editing`

---

### Task 6: 문서·이관 확인 스크립트·CHANGELOG (spec §10, §9 이관)

**Files:**
- Create: `ops/restore/roles_check.py`
- Modify: `ops/restore/test_upgrade.sh`, `docs/decisions/decision-log.md`, `docs/design/api-and-permissions.md`, `docs/design/data-model.md`, `docs/product/functional-spec.md`, `docs/plans/implementation-plan.md`, `docs/plans/traceability.md`, `docs/testing/acceptance-and-operations.md`, `docs/superpowers/specs/2026-10-30-permission-roles-design.md`(상태 줄), `CHANGELOG.md`, `CLAUDE.md`(현재 단계 문단에 T28 한 줄)

- [ ] **Step 1: `roles_check.py`** — `read_check.py` 꼴. 단언: `Role.objects.count() == 4`; 활성 사용자 전원에 `RoleAssignment(role_id="DEFAULT_USER", scope_id=None)`; `PermissionGrant(action__in=[notes.read, catalog.read], scope_type="SYSTEM", effect="ALLOW")` 0건; `drill-reviewer`에 `notes.review` PROJECT ALLOW 행 유지; `drill-retired`(비활성)는 지정 없음. `test_upgrade.sh` 2A의 `read_check.py` 바로 뒤에 `new shell -c "$(cat "$HERE/roles_check.py")"` 한 줄(2B는 구 백업에 역할 행이 없어 `DEFAULT_USER` 지정이 없으므로 돌리지 않고, 그 이유를 주석 한 줄로).

Run: `bash ops/restore/test_upgrade.sh`
Expected: `구버전 데이터 호환 시험 통과`.

- [ ] **Step 2: 문서 반영** — 새 ID 미사용 확인(`grep -rn "A-49\|D-26\|T28\|AT-086" docs`가 spec 문서 외 0건).
  - 결정 기록: **A-49**(확정 2026-10-30, spec §2 네 줄 + 설계 문서 링크), **D-26**(spec §4~§5 저장 구조·계산·겸임·위임·epoch), D-24 비고에 "역할은 D-26으로 DB 저장" 한 줄, §4 범위 변경 기록 한 줄.
  - API·권한 §2 표에 `설명` 열(`CATALOG` 문장 그대로), §4 표의 `permission-grants`·`permissions/preview` 두 줄 → `/roles`·`/roles/{name}`·`/users/{id}/access`·`/users/{id}/access/preview` 네 줄(spec §6 표 내용).
  - 데이터 모델 §3: `Role`·`RoleGrant`·`RoleAssignment` 행 추가, `PermissionGrant`에 `effect`, "역할 프리셋을 적용하면 … 복사" 문장을 D-26 계산식으로.
  - 기능 명세 SC-09 행: `사용자 → 프로젝트 순, 권한 표(요약·Custom·역할 열), 역할 정의 편집(Manager)`.
  - 구현 계획: **T28** 항목(요구사항 FR-003·FR-006, A-49·D-26, AT-086~AT-089 · 선행 T02·T27; 시험·구현·커밋 체크 + 작업 기록 블록에 실제 수치). 추적표: FR-003·FR-006 행에 T28, AT-086~089. 인수 시험: **AT-086**(역할 지정 → 즉시 작성 가능), **AT-087**(Custom DENY), **AT-088**(역할 편집 즉시 반영), **AT-089**(겸임 위반 문구), 상태 `미실행`은 실행 결과대로.
  - 설계 문서 상태 줄을 `확정(A-49, D-26, 2026-10-30)`으로. CHANGELOG `## 2026-10-30`에 **변경** 항목(사용자 영향: 역할 편집이 전원에 즉시 반영, 구 API 삭제, 이관 0004). 각 문서 상단 갱신일 2026-10-30.

- [ ] **Step 3: 전체 확인**

Run: `cd backend && .venv/Scripts/python -m pytest -q` · `cd frontend && npx tsc --noEmit && npm run lint && npm run test:e2e` · `bash ops/restore/test_upgrade.sh`
Expected: 전부 PASS. 수치를 T28 작업 기록에 적는다.

- [ ] **Step 4: 커밋·푸시** — `docs: record permission roles decisions (A-49, D-26, T28)` → `git push -u origin claude/permission-roles-f38892`. PR은 사용자가 열라고 할 때만.
