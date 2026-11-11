# T35 권한 최소화 구현 명세

> 설계 제안 · 갱신: 2026-11-11 · 관련: [결정 기록 A-52~A-61·D-31·D-32·O-19](../decisions/decision-log.md), [기획안 구현 계획 §7·§8.2](../plans/sketch-pages-plan.md), [API·권한](api-and-permissions.md), [아키텍처 §6](architecture.md), [데이터 모델](data-model.md), [홈 런처 설계 §4](home-launcher-spec.md), [추적표](../plans/traceability.md)

백엔드 개발자와 프론트엔드 개발자가 **병렬로** 작업하기 위한 작업 지시서다. 둘 사이의 계약은 5장(API 계약)이며, 프론트는 5장의 JSON 모양을 기준으로 스텁을 두고 먼저 만들 수 있다. 코드 식별자는 영문 그대로 쓴다. 이 문서의 결정은 A-52~A-56에서 이미 확정된 것을 코드 단위로 옮긴 것이며, 코드를 읽다가 생긴 애매한 점만 9장에 임시 기준과 함께 적었다.

> **2026-11-11 변경(A-57~A-60, D-31):** Author가 프로젝트별 역할에서 **시스템 전체 역할**로 바뀌었다. 1~10장의 `author_project_ids`·"프로젝트별 Author"·"그 프로젝트 Author"·"생성자 자동 Author"는 모두 **11장**대로 읽는다. 11장이 앞 장과 다르면 11장이 우선한다.
>
> **2026-11-11 변경(2)(A-61, D-32):** **모든 계정은 Author로 시작**하고 **Author와 Approver는 한 계정이 함께 가질 수 없다**(계정마다 하나, Manager가 토글, Manager는 독립). 1~11장의 "겸임 허용"·"역할 없는 사용자"·"Approver 체크박스 + Author 체크박스"는 모두 **12장**대로 읽는다. 12장이 앞 장과 다르면 12장이 우선한다.

## 0. 작업 분담과 파일 범위

| 담당 | 건드리는 범위 | 건드리지 않는 범위 |
|---|---|---|
| 백엔드 | `backend/apps/authorization/**`(전면), `backend/apps/{accounts,assets,catalog,templates,projects,notes,search,exports,operations}/services.py`·`api.py`의 2·4장 지정 줄, `backend/apps/notes/{submission,clipboard}.py`, `backend/apps/exports/packager.py`, `backend/apps/operations/management/commands/seed_synthetic.py`, `backend/tests/**` | 모델 스키마(`PermissionGrant`·`ProjectMembership`·`Collection` 테이블은 그대로), `mode_policy.py`, `imports/**`(검사 호출은 바뀌지 않음) |
| 프론트엔드 | `frontend/src/main.tsx`, `frontend/src/features/home/registry.ts`, `frontend/src/features/permissions/PermissionsPage.tsx`(전면), `frontend/src/features/projects/ProjectsPage.tsx`, `frontend/src/features/assets/AssetsPanel.tsx`, `frontend/src/features/exports/ExportPanel.tsx`, `frontend/tests/e2e/**` | 그 밖의 화면(서버 검사 결과를 그대로 보여 주는 화면은 변경 없음) |
| 공통(마지막에 한 사람) | 8장 문서 갱신, `CHANGELOG.md` | — |

병렬 작업 중 프론트는 `GET /me/capabilities`·`GET /roles`·`PUT /users/{id}/roles`를 Playwright `route`로 스텁한다. 두 작업이 만나는 지점은 e2e 실행 하나뿐이다.

## 1. 목표·범위·범위 밖

**목표.** 기능 코드 24개 × 범위 3종 × 소유 2종의 grant 체계를 **역할 3개(Manager·Approver·Author) + 소유자 검사**로 바꾼다. 서버는 여전히 모든 요청을 검사하고(규칙 6) 알 수 없는 action은 거부한다. `authorize(actor, action, target, owner_id=None)` 서명과 호출부의 action 어휘는 유지하고 **내부 판정만** 고정 규칙표로 바꾼다. 세션 모드 검사(`enforce_session_mode`, REVIEW_ONLY)는 그대로다.

**범위(T35).** 역할 저장·이관 마이그레이션, 판정 규칙표, 호출부 수정, capabilities·역할 관리 API, 삭제 끝점, 홈 런처 흐림 규칙, 권한 화면·프로젝트 화면·원본/내보내기 안내 문구, 시험·문서.

**범위 밖 — 다음 작업(A-56, T32·T33 등).** `Collection` 개념과 묶음 선택 UI 삭제(원료·템플릿 연구실 공통 하나로 합치기), 승인 때 내부 전자서명·재인증 제거, 초안 체크포인트 제거, 이미지·텍스트 복사 한 노트 제한 해제, 프로젝트 `CLOSED` 상태 제거, `ProjectMembership`·`Collection` 테이블 삭제(스키마 변경), T28~T34. 이 문서는 이것들을 명세하지 않는다. T35는 이들이 남아 있어도 동작해야 한다(예: `CLOSED` 전환은 `projects.archive`로 Manager만).

## 2. 역할 저장과 마이그레이션

### 2.1 저장 (스키마 변경 없음)

`PermissionGrant` 테이블을 그대로 쓰고 세 가지 행만 둔다. `ownership`은 항상 `"ANY"`, COLLECTION 범위는 더 이상 쓰지 않는다.

| 역할 | 행 `(action, scope_type, scope_id, ownership)` |
|---|---|
| Author ~~(프로젝트별)~~ (시스템, A-57 → 11장) | ~~`("role.author", "PROJECT", <project_id>, "ANY")`~~ `("role.author", "SYSTEM", NULL, "ANY")` |
| Approver(시스템) | `("role.approver", "SYSTEM", NULL, "ANY")` |
| Manager(시스템) | `("role.manager", "SYSTEM", NULL, "ANY")` |

- `grant_bootstrap_admin(user)`(`createsuperuser`) → ~~`role.manager` 한 행~~ **`role.manager`·`role.author` 두 행(A-60, 2026-11-11: 첫 관리자는 Manager이면서 Author)**. `grant_default_user`는 **삭제**한다(열람은 로그인만 필요). 호출부 `accounts/services.py:122-125`에서 import·호출을 지운다. **(12장, A-61) 모든 계정은 Author로 시작하므로 `create_user`(`POST /users`)도 `role.author` 한 행을 만든다(`grant_default_user` 자리에 `grant_initial_author(user)` 같은 한 줄).**
- ~~`grant_project_creator(actor, project_id, meta)`는 유지하되 `role.author` 한 행을 만들고 epoch를 올리고 `permission.changed`(after_ref `creator:author:{project_id}`)를 남긴다(A-54).~~ → 11.2 ④: 프로젝트 생성은 역할을 만들지 않는다(`grant_project_creator` 삭제).
- `revoke_scope("PROJECT", pid)`(빈 프로젝트 삭제)는 그대로 — ~~그 프로젝트의 `role.author` 행을 지운다~~ 11장 뒤에는 지울 PROJECT 역할 행이 없어 사실상 아무것도 하지 않는다(호출은 남겨도 무방).
- 역할 조회는 매 요청 DB에서 읽는다(지금과 같음). 비활성 사용자는 역할이 없는 것으로 본다. **(11장) `_roles`는 SYSTEM 범위 행만 읽는다.** **(12장) 활성 사용자는 `role.author`·`role.approver` 중 정확히 하나를 갖는다(불변 조건, 서비스가 지킴).**

### 2.2 마이그레이션 `backend/apps/authorization/migrations/0004_roles.py`

의존: `("authorization", "0003_default_catalog_read")`, `("accounts", "0001_initial")`, `("projects", "0003_formulation_format")`. `RunPython(forward, noop)` 하나. 순서를 지킨다.

1. `PermissionGrant(action="notes.create", scope_type="PROJECT")` 각 행 → 같은 user에 `role.author` / PROJECT / scope_id 행 `get_or_create`.
2. `PermissionGrant(action="notes.review")` 각 행(범위 무관) → 그 user에 `role.approver` / SYSTEM 행 `get_or_create`.
3. `users.manage`(SYSTEM)와 `permissions.manage`(SYSTEM)를 **둘 다** 가진 user → `role.manager` 행. 하나만 가진 사용자(예: 시험의 `clerk`)는 아무 역할도 받지 않는다.
4. `Project.created_by`가 비어 있지 않은 모든 프로젝트 → 그 사용자에 `role.author` / PROJECT / project.id 행(A-54). `is_common` 프로젝트는 `created_by`가 NULL이라 대상이 아니다(9장 참고).
5. `action`이 `role.author`·`role.approver`·`role.manager`가 아닌 모든 `PermissionGrant` 행 삭제.
6. `User.objects.update(authz_epoch=F("authz_epoch") + 1)` — 활성·비활성 모두. 열린 세션은 다음 요청부터 새 규칙을 받는다.
7. 활성 Manager가 0명이면 마이그레이션은 **실패시키지 않고** 그대로 끝낸다. 운영 절차: 적용 후 `role.manager` 행 수를 확인하고 없으면 `manage.py createsuperuser`로 만든다(2.1). `ops/restore/test_upgrade.sh`에 이 확인 한 줄을 넣는다.

**(12장, A-61·D-32) 1·2·4단계는 배타 규칙으로 바뀐다(미출시 마이그레이션이라 제자리 수정):** `notes.review` 행이 하나라도 있는 사용자 → `role.approver`/SYSTEM 한 행, **그 밖의 모든 사용자**(활성·비활성, `notes.create`·`created_by` 여부 무관) → `role.author`/SYSTEM 한 행. `notes.create`와 `notes.review`를 둘 다 가졌던 사용자는 Approver가 된다. 3단계(Manager)·5~7단계는 그대로. 12.2 ③.

**되돌림 불가.** 5단계가 옛 grant를 지우므로 reverse는 `noop`이다. 적용 전 백업이 필수이며, A-47과 같은 판단(출시 전, 기존 묶음 grant는 이관 대상이 아님)이다. 이관되는 것은 Author·Approver·Manager 지정뿐이다. 옛 `assets.*`·`catalog.manage`·`templates.manage`·`projects.*` 행은 새 규칙에서 의미가 없어 버린다.

모델 `PermissionGrant`의 `grant_scope_shape`·`grant_ownership` 제약은 새 행 모양을 그대로 허용하므로 스키마 마이그레이션은 없다. `ProjectMembership` 모델·테이블도 남긴다(끝점·서비스만 삭제, 테이블 삭제는 Collection 삭제와 함께 다음 작업).

`0004_roles`가 만든 PROJECT 범위 `role.author` 행은 11.2 ⑤의 후속 마이그레이션이 SYSTEM 한 행으로 합친다. 합치기 전이라도 `_roles`가 SYSTEM 행만 읽으므로 PROJECT 행은 아무 권한도 주지 않는다(11.2 ①).

## 3. 판정 규칙표

### 3.1 기본 원소

`roles = _roles(user_id)` → `Roles(manager: bool, approver: bool, author_project_ids: set[UUID])`, 비활성 사용자면 `None`(= 모두 거부). `owner = owner_id is not None and owner_id == actor.user_id`. **(11장) `author_project_ids: set[UUID]` → `author: bool`. `_roles`는 `scope_type="SYSTEM"` 행만 읽는다.**

| 기호 | 뜻 |
|---|---|
| LOGIN | 활성 사용자면 허용 |
| OWNER | `owner` 참일 때만 |
| AUTHOR | ~~`target.resource_type == "project"`이고 `target.resource_id ∈ author_project_ids`~~ (11장) `roles.author` — target과 무관 |
| APPROVER / MANAGER | 해당 역할 |
| CREATOR_OR_ANY | `owner_id is None`이면 LOGIN, 있으면 OWNER |

### 3.2 action → 규칙 → 호출부

| action | 규칙 | 호출부(file:line) |
|---|---|---|
| `notes.read` | LOGIN | analytics/services.py:25 · catalog/services.py:39,119,445 · imports/table.py:221 · imports/insert.py:71 · notes/services.py:84 · notes/submission.py:219 · catalog/experiments.py:`readable`(T30, 제출된 실험) |
| `catalog.read` | LOGIN | templates/services.py:121,127,135 · catalog/services.py:163(`_collection`),190,201,259,284,306,325,377,382 · notes/services.py:302 |
| `assets.read` | LOGIN | assets/services.py:142,152 · catalog/services.py:331 · imports/extraction_insert.py:28 · notes/submission.py:33 · notes/copies.py:61 |
| `assets.download` | LOGIN | assets/services.py:142(`fetch_asset` download) |
| `audit.read` | LOGIN (O-19 임시 기준: 변경 이력은 모두 열람) | audit/queries.py:42,45 |
| `projects.create` | LOGIN | projects/services.py:76,215,231,243,268 |
| `exports.create` | LOGIN | exports/services.py:30 |
| `assets.upload` | CREATOR_OR_ANY (`owner_id` = 기존 `Asset.owner_user_id`, 새 Asset이면 None) | assets/services.py:65 |
| `notes.draft.read` | OWNER (호출부가 `responsible_user_id`·`author_user_id`를 넘김, A-29·A-30) | notes/services.py:77,84 · notes/submission.py:221 · catalog/experiments.py:`readable`(T30, 실험 초안·폐기본 owner=`created_by`, 아니면 404) |
| `notes.create` | AUTHOR | notes/services.py:158 · notes/submission.py:290 · notes/copies.py:46 · catalog/services.py:45(`_project_write`) · catalog/numbering.py:118 |
| `notes.edit` · `notes.submit` · `notes.amend` | AUTHOR ∧ OWNER (`owner_id` = `responsible_user_id`) | notes/services.py:88,206,208,428 · notes/submission.py:123,197,208 |
| `notes.review` | APPROVER (target은 무시, A-53) | reviews/services.py:21 · notes/submission.py:110,224 |
| `comments.write` | AUTHOR ∨ APPROVER | comments/services.py:36 |
| `notes.archive` | MANAGER (남의 초안 폐기) | notes/services.py:430 |
| `notes.transfer` **(신설)** | MANAGER (인계 목록·담당 인계) | notes/services.py:445,468 |
| `projects.update` **(신설, `projects.manage` 분리)** | OWNER ∨ MANAGER (`owner_id` = `Project.created_by_id`) | projects/services.py:102,162 · catalog/services.py:65 |
| `projects.archive` **(신설)** | MANAGER (CLOSED·ARCHIVED·ACTIVE 전환 모두) | projects/services.py:130 |
| `permissions.manage` | MANAGER | authorization/services.py(역할 편집) · catalog/services.py:68(LAB 묶음) |
| `users.manage` | MANAGER | accounts/services.py:33,40(`list_users`),182 |
| `operations.view` | MANAGER | operations/services.py:194,213,222,232,279,298 |
| `catalog.manage` · `templates.manage` | target이 `project`(PROJECT 범위 묶음) → AUTHOR ∧ (소유자 없음 ∨ 본인)(T29, 2026-11-11, D-34 ⑥ — 배합 소유자는 `creator_of("formulation.registered")`, 없으면 `formulation.issued`); target이 `collection` → CREATOR_OR_ANY | catalog/services.py:33,172,243,320 · templates/services.py:63,76,94,110 · imports/table.py:`save_row`(T29) · catalog/experiments.py:`writable`(T30, owner=`Experiment.created_by`) |
| **삭제** `projects.manage` `projects.members.manage` `assets.copy_out` `exports.archive_all` | 규칙표에 없음 → 거부 | 호출부도 함께 삭제(4장) |

`mode_policy.REVIEW_ONLY_ACTIONS`는 그대로 둔다(`notes.read`·`notes.draft.read`·`notes.review`·`comments.write`·`catalog.read`·`assets.read`). 검토 전용 세션에서 `assets.download`·`audit.read`·`notes.create` 등은 여전히 `MODE_RESTRICTED`다.

### 3.3 `authorize` 뼈대 (authorization/services.py)

```python
def authorize(actor, action, target, owner_id=None):
    rule = RULES.get(action)
    if rule is None:
        raise PermissionDeniedError()          # 알 수 없는 action은 기본 거부
    enforce_session_mode(actor, action)
    roles = _roles(actor.user_id)              # 비활성이면 None
    if roles is None or not rule(roles, target, owner_id is not None and owner_id == actor.user_id):
        raise PermissionDeniedError()
```

`RULES: dict[str, Callable[[Roles, ResourceRef, bool], bool]]`는 `policy.py`에 둔다. `POLICY_VERSION = "2026-11-10.1"`. `policy.py`에서 `CATALOG`·`BOOTSTRAP_ADMIN`·`DEFAULT_USER`·`SELF_ONLY`·`WRITE_ACTIONS`·`ROLE_PRESETS`를 지운다(`SYSTEM` 상수는 유지).

`services.py`에서 지우는 것: `_covers`, `allowed_scope`·`AllowedScope`, `catalog`, `grant_default_user`, `role_presets`, `_assert_roles_separate`, `holds`, `system_grant_holders`, `_normalize`, `_can_delegate`, `_require_any_manager`, `_plan`, `manageable_grants`, `preview_grants`, `ADMIN_PAIR`, `replace_grants`, `PROJECT_CREATOR_PRESET`, `COLLECTION_CREATOR_PRESET`, `grant_preset`, `visible_project_ids`. 새로 두는 것: `_roles(user_id) -> Roles | None`, `has_role(user_id, role, project_id=None) -> bool`, `role_holders(role) -> list[UUID]`(활성 사용자만; `accounts:170`·`operations:320` 대체), `list_roles(actor)`, `set_roles(actor, user_id, data, expected_epoch, meta)`, `_assert_manager_remains()`(마지막 활성 Manager 보호, 기존 `_assert_admin_remains` 축소).

## 4. 호출부 변경 목록

규칙만 바뀌고 코드가 그대로인 호출부는 **약 44곳**(3.2의 LOGIN·AUTHOR·APPROVER·MANAGER 행 중 아래 표에 없는 것). 아래는 **코드를 고쳐야 하는 곳**(약 46곳)이다.

### authorization/
| 위치 | 전 → 후 |
|---|---|
| policy.py 전체 | 3.3대로 `RULES`·`POLICY_VERSION`만 남김 |
| services.py 전체 | 3.3대로. `authorize` 서명 유지 |
| api.py:23-56 | `permission_grants`·`preview`·그 path 삭제 → 5.2의 `roles`·`user_roles` 추가. `my_capabilities`는 5.1 모양 |

### accounts/
| 위치 | 전 → 후 |
|---|---|
| services.py:36-41 `list_users` | `_active_grants` 검사 → `authorize(actor, "users.manage", SYSTEM)` |
| services.py:122-125 `create_user` | `grant_default_user(user)` import·호출 삭제. **(12장) 대신 `role.author`/SYSTEM 한 행을 만든다(A-61)** |
| services.py:165-172 `request_password_reset` | `set(system_grant_holders("users.manage")) & set(system_grant_holders("permissions.manage"))` → `role_holders("role.manager")` |
| services.py:177-182 `issue_password_reset_link` | `authorize(actor, "permissions.manage", SYSTEM)` 줄 삭제(`_require_user_admin`이 이미 Manager) |
| models.py:19 | 호출 유지(`grant_bootstrap_admin` 내부만 변경) |

### assets/
| 위치 | 전 → 후 |
|---|---|
| services.py:65 `begin_upload` | `authorize(actor, "assets.upload", _coll_ref(collection.id))` → `authorize(actor, "assets.upload", _coll_ref(collection.id), owner_id=asset.owner_user_id if asset else None)` |
| services.py:15, 163-164 | `allowed_scope` import와 `readable_collection_ids` 삭제(호출부 없음) |

### catalog/
| 위치 | 전 → 후 |
|---|---|
| services.py:8 | `from apps.authorization.services import authorize` 만 남김 |
| services.py:31-34 `_collection` | 새 헬퍼 `_coll_target(coll) -> ResourceRef`: `coll.scope == "PROJECT"`이면 `ResourceRef("project", coll.project_id)`, 아니면 `ResourceRef("collection", coll.id)`. `_collection(actor, coll_id, action)`은 `authorize(actor, action, _coll_target(coll))` |
| services.py:63-66 `create_collection` PROJECT | `authorize(actor, "projects.manage", …)` → `authorize(actor, "projects.update", ResourceRef("project", project.id), owner_id=project.created_by_id)` |
| services.py:68 LAB | 유지(`permissions.manage` = Manager) |
| services.py:75 | `grant_preset(...)` 줄 삭제 |
| services.py:81-87 `list_collections` | `allowed_scope` 제거 → `Collection.objects.all()` |
| services.py:172 `register_lot` | `ResourceRef("collection", material.collection_id)` → `_coll_target(material.collection)` (새 로트는 owner_id 없음 → LOGIN; 프로젝트 묶음이면 AUTHOR) |
| services.py:202-213 `trace_lot` | `read = allowed_scope(...)`와 `if read.system or …` 필터 삭제(모든 수행 기록 포함) |
| services.py:243 `create_formulation_version` | `authorize(actor, "catalog.manage", _coll_target(f.collection), owner_id=_first_creator(f))` — `_first_creator(f) = f.versions.order_by("version_no").values_list("created_by_id", flat=True).first()` (버전이 없으면 None → LOGIN) |
| services.py:320 `add_document_version` | `authorize(actor, "catalog.manage", _coll_target(doc.collection))` — `SourceDocument`에 생성자 필드가 없어 `owner_id=None`(9장 ③) |

`register_material`·`register_formulation`·`register_document`(:145,:221,:299)는 `_collection(…, "catalog.manage")`를 그대로 쓰므로 헬퍼 변경으로 자동 반영된다. `imports/table.py`의 배합표 쓰기는 모두 `_project_write`(= `notes.create` → AUTHOR)라 변경 없음.

### templates/
| 위치 | 전 → 후 |
|---|---|
| services.py:22-23 `_coll_ref` | `catalog.services._coll_target(t.collection)`을 쓰도록 바꾸고, 새 헬퍼 `_owner(t) = t.versions.order_by("version_no").values_list("created_by_id", flat=True).first()` |
| services.py:63 `create_template` | `authorize(actor, "templates.manage", _coll_target(coll))` (새 템플릿: PROJECT 묶음이면 AUTHOR, 아니면 LOGIN) |
| services.py:76,94,110 | `authorize(actor, "templates.manage", _coll_target(t.collection), owner_id=_owner(t))` |

### projects/
| 위치 | 전 → 후 |
|---|---|
| services.py:7-10 | import에서 `visible_project_ids` 제거 |
| services.py:37-39 `_visible_qs` | `Project.objects.all()` (함수는 남겨 호출부 유지) |
| services.py:101-102 `update_project` | 먼저 `p = Project.objects.filter(id=pid).first()`(없으면 `NotFoundError`) → `authorize(actor, "projects.update", _ref(pid), owner_id=p.created_by_id)` |
| services.py:130 `change_project_state` | `projects.manage` → `projects.archive` |
| services.py:160-162 `delete_project` | `projects.manage` → `projects.update`(owner_id=p.created_by_id) — 9장 ④ |
| services.py:177-207 | `list_members`·`replace_members` 삭제, `ProjectMembership` import 삭제 |
| services.py:212-227 `list_folders` | `try/except` 분기 삭제 → 모든 폴더 반환 |
| api.py:57-66, 94 | `members` 뷰·path 삭제 |

### notes/
| 위치 | 전 → 후 |
|---|---|
| services.py:220-230 `load_daily_notes` | `allowed_scope` 제거. `visible = Q(note__responsible_user_id=actor.user_id) \| Q(note__author_user_id=actor.user_id)` 만 |
| services.py:445 `list_handover` | `projects.manage` → `notes.transfer` |
| services.py:452-454 후보 | `holds(...) and not holds(...)` → `[u for u in … if has_role(u.id, "role.author", project_id)]` ~~(Approver 겸임자도 후보, A-53)~~ **(12장) 겸임이 없으므로 후보는 Author 전원이고 Approver는 자연히 빠진다(A-61)** |
| services.py:468 `transfer_responsibility` | `projects.manage` → `notes.transfer` |
| services.py:472-473 | `if holds(to_user.id, "notes.review", …)` → `if not has_role(to_user.id, "role.author", note.project_id): raise ValidationFailedError(fields={"to_user_id": "이 프로젝트의 Author에게만 인계할 수 있습니다."})` |
| submission.py:208 `start_amendment` | `authorize(actor, "notes.amend", _project_ref(note))` → `if not _can(actor, "notes.amend", note, (note.responsible_user_id,)): raise PermissionDeniedError()` (owner 누락 수정) |
| submission.py:112 | 오류 문구 `"검토 권한(Approver)이 있는 활성 사용자를 지정하세요."` (의미 변경 없음, 선택) |
| submission.py:227-250 `RESTRICTED_NAME`·`redact_snapshot`·`_can_collection` | 삭제. `_revision_view(:266)`는 `rev.snapshot_json` 그대로 |
| submission.py:288-291 `list_reviewers` | `PermissionGrant.filter(action="notes.review", …)` → `role_holders("role.approver")` (프로젝트 무관), 본인 제외 유지 |
| clipboard.py:15,35,39 | `redact_snapshot` import 제거, `rev.snapshot_json` 직접 사용 |

### exports/
| 위치 | 전 → 후 |
|---|---|
| services.py:29-33 `_authorize_scope` | `mode` 인자와 `exports.archive_all` 분기 삭제 |
| services.py:47-48 | `if data.mode not in ("GENERAL", "ARCHIVE")` → `if data.mode != "GENERAL": raise ValidationFailedError(fields={"mode": "GENERAL만 지원합니다."})` (모델 `mode` 열은 남김, 기본 GENERAL) |
| services.py:88 label | `"보존용 전체 내보내기" if ARCHIVE` 분기 삭제 |
| packager.py:19,91,106,108,118 | `redact_snapshot`·`_can_collection`·`RESTRICTED_NAME` 제거. 첨부는 항상 포함(`include_attachments`일 때), `restrictions`는 빈 목록, `complete`는 True. 응답 필드 `restrictions`·`complete`는 **유지**(프론트 호환) |

### operations/
| 위치 | 전 → 후 |
|---|---|
| services.py:313,320 `notify_backup_due` | `system_grant_holders("operations.view")` → `role_holders("role.manager")` |

### 시험·시드 (백엔드)
| 위치 | 전 → 후 |
|---|---|
| tests/conftest.py:89-98 `grant_author` | `ROLE_PRESETS` 루프 → `PermissionGrant.objects.get_or_create(user=user, action="role.author", scope_type="PROJECT", scope_id=project_id, ownership="ANY")`. 독스트링을 "생성자는 자동 Author(A-54); 다른 사용자를 Author로 만들 때 쓴다"로 |
| tests/integration/test_submission.py:26-31 `grant` | action 목록을 역할로 사상: `notes.create/edit/submit/amend` 중 하나라도 있으면 `role.author`, `notes.review` 있으면 `role.approver`, 그 외 무시. **(12장) `notes.review`가 있으면 Approver만(Author 행 없음)** |
| operations/management/commands/seed_synthetic.py:17-18,46-50 | `ROLE_PRESETS` 루프 삭제(생성자는 자동 Author), reviewer에 `role.approver`(SYSTEM), retired에는 행 없음. **(12장) reviewer는 Approver만, 나머지 활성 사용자는 Author(`create_user`가 자동으로 줌)** |

## 5. API 계약

공통 규약·오류 봉투는 [API 문서 §1](api-and-permissions.md)과 같다. 모든 경로는 `/api/v1` 아래. **`author_project_ids`는 11.2로 `author: bool`이 됐다 — 아래 5.1·5.2는 2026-11-10 계약이고 지금 계약은 11.2(+ 12.2의 배타 검사)다.**

### 5.1 `GET /me/capabilities` (로그인 사용자, REVIEW_ONLY 포함)

```json
{"data": {
  "policy_version": "2026-11-10.1",
  "authz_epoch": 7,
  "roles": {"manager": false, "approver": true, "author_project_ids": ["11111111-1111-4111-8111-111111111111"]}
}, "meta": {}}
```

- `author_project_ids`는 문자열 UUID, 정렬. 비활성 사용자는 로그인이 안 되므로 해당 없음. **(11장) → `"author": true`.**
- `grants` 키는 **없어진다**. 프론트 `Caps` 타입을 이 모양으로 바꾼다(6장).

### 5.2 역할 관리 (Manager 전용)

| Method | 경로 | 계약 |
|---|---|---|
| GET | `/roles` | `authorize(actor, "permissions.manage", SYSTEM)`. 응답 `{"policy_version", "users": [{"id","login_name","display_name","is_active","authz_epoch","manager","approver","author_project_ids"}], "projects": [{"id","code","name","status"}]}`. `users`는 `login_name` 순, 비활성 포함. `projects`는 `ACTIVE`·`CLOSED`·`ARCHIVED` 모두, `code` 순. `Cache-Control: private, no-store`. **(11장) `author_project_ids` → `author`, `projects` 키 삭제** |
| PUT | `/users/{user_id}/roles` | `permissions.manage` + CSRF + `Idempotency-Key`. 본문 `{"manager": bool, "approver": bool, "author_project_ids": [uuid…], "expected_authz_epoch": int, "reason": str}`. 세 역할 **전체 교체**(없는 키는 422). 응답 200 `{"resource_id": "<user_id>", "version": <새 authz_epoch>, "replayed": bool}`. **(11장) `author_project_ids` → `author: bool`** |

`PUT` 처리 순서(`set_roles`): ① 권한·세션 모드 ② 본문 검증 ③ 대상 사용자 존재 ④ `run_once(actor, "roles.replace", str(user_id), meta, payload, apply)`; `apply` 안에서 `User.select_for_update()` → `authz_epoch != expected` 면 409 → 행 삭제·추가 → `manager`가 False가 됐으면 `_assert_manager_remains()`(활성 사용자 중 `role.manager` 보유자가 0명이면 409) → `authz_epoch += 1` → `append_event(actor, "permission.changed", ResourceRef("user", user.id), meta, before_ref=f"authz_epoch:{old}", after_ref=f"authz_epoch:{new} manager:{int(m)} approver:{int(a)} author:{len(ids)}")`. `payload`는 정규화한 본문(정렬된 project id 목록 포함)이어야 같은 키·다른 내용이 `IDEMPOTENCY_MISMATCH`가 된다.

| 상황 | HTTP · code · fields |
|---|---|
| Manager 아님 | 403 `PERMISSION_DENIED` |
| REVIEW_ONLY 세션 | 403 `MODE_RESTRICTED` |
| `Idempotency-Key` 없음 | 400 `VERSION_PRECONDITION_REQUIRED`(기존 `command_meta` 동작 그대로) |
| `reason` 비었거나 문자열 아님 | 400 `INVALID_REQUEST` `{"reason": "변경 사유를 입력하세요."}` (기존 `permission_grants`와 같은 처리) |
| `expected_authz_epoch` 정수 아님 | 400 `INVALID_REQUEST` |
| `manager`·`approver`가 bool 아님, `author_project_ids`가 목록 아님·UUID 형식 아님·없는 프로젝트 | 422 `VALIDATION_FAILED` `{"author_project_ids": "존재하지 않는 프로젝트가 있습니다."}` 등 필드별 |
| **(12장)** `author`·`approver`가 둘 다 true 또는 둘 다 false | 422 `VALIDATION_FAILED` `{"author": "Author와 Approver 중 하나만 고르세요."}` (A-61, D-32) |
| 대상 사용자 없음 | 404 `RESOURCE_NOT_FOUND` |
| 대상이 비활성 | 409 `STATE_CONFLICT` `"비활성화된 사용자의 역할은 바꿀 수 없습니다."` |
| epoch 불일치 | 409 `STATE_CONFLICT`(기본 문구) |
| 마지막 활성 Manager 해제 | 409 `STATE_CONFLICT` `"마지막 Manager는 대체 Manager 없이 해제할 수 없습니다."` |

본인 역할도 같은 끝점으로 바꿀 수 있다(마지막 Manager 보호만 적용). ~~Author·Approver 겸임 금지는 **없다**(A-53).~~ **(12장, A-61) Author·Approver 중 정확히 하나만 true여야 하며 아니면 422다.**

### 5.3 그대로 두되 Manager로 묶이는 끝점

`GET /users`(전에는 `users.manage` 또는 `permissions.manage` 보유자), `POST /users`, `POST /users/{id}/deactivate`, `POST /users/{id}/password-reset-link`(전에는 두 기능 모두) → 모두 `users.manage` = MANAGER. 응답 모양 변경 없음. `PASSWORD_RESET_REQUESTED`·`BACKUP_DUE` 알림 수신자 = `role_holders("role.manager")`. **(12장) `POST /users`로 만든 계정은 Author로 시작한다(응답 모양은 그대로).**

### 5.4 의미가 바뀌는 기존 끝점

| 경로 | 바뀌는 점 |
|---|---|
| `GET /projects`, `GET /projects/{id}`, `GET /folders` | 로그인 사용자 전원에게 전체 목록 |
| `POST /projects` | 누구나. ~~생성자에게 `role.author` 자동~~ (11장) 역할 변화 없음 |
| `PATCH /projects/{id}` | 생성자 또는 Manager(`projects.update`) |
| `POST /projects/{id}/lifecycle` | Manager(`projects.archive`) |
| `DELETE /projects/{id}` | 생성자 또는 Manager(9장 ④) |
| `GET /projects/{id}/handover`, `POST /users/{id}/responsibility-transfers` | Manager(`notes.transfer`). 인계 후보·대상 = ~~그 프로젝트~~ `role.author` 보유 활성 사용자(11장: 전원) |
| `GET /projects/{id}/reviewers` | 활성 Approver 전원(본인 제외), 프로젝트 무관 |
| `GET /notes?work_date=` | 본인(작성자 또는 담당자) 초안만 |
| `GET /search`, `GET /search/suggest` | NOTE·ASSET은 전체, DRAFT는 본인 것만 |
| `GET /collections`, `GET /assets?collection_id=`, `GET /material-lots/{id}/trace`(trace_lot) | 전체 |
| `GET /audit-events[?project_id=]` | 로그인 사용자 전원 |
| `POST /exports` | `mode`는 `GENERAL`만(`ARCHIVE`는 422). 응답의 `restrictions`는 항상 `[]`, `complete`는 `true` |
| `GET /notes/{id}/revisions/{rid}`, `POST /notes/clipboard`, 내보내기 패키지 | 첨부 파일명 가림(`접근 제한 원본`) 없음 |
| `POST /collections` | `PERSONAL` 누구나, `PROJECT` 그 프로젝트 생성자 또는 Manager, `LAB` Manager |
| `POST /materials`, `/formulations`, `/source-documents`, `/templates`, `/material-lots` | 대상 묶음이 PROJECT 범위면 ~~그 프로젝트~~ Author, 아니면 누구나 |
| `POST /formulations/{id}/versions`, `/templates/{id}/versions`, `/templates/{id}/retire`, `POST /assets/uploads`(기존 `asset_id`) | 만든 사람만(3.2 `catalog.manage`·`templates.manage`·`assets.upload` 규칙). `POST /source-documents/{id}/versions`는 누구나(9장 ③) |
| `POST /templates/{id}/default` | 묶음 소유자(PERSONAL 주인 / PROJECT Author / LAB Manager) — 10장 |

### 5.5 삭제 끝점 (404)

`GET·PUT /users/{id}/permission-grants`, `POST /permissions/preview`, `GET·PUT /projects/{id}/members`. URL 패턴을 지우므로 DRF 기본 404(`RESOURCE_NOT_FOUND` 봉투는 기존 404 핸들러를 따른다). `assets.copy_out`·`exports.archive_all`은 끝점이 없었고 action만 지운다.

## 6. 프론트엔드 변경

| 파일 | 변경 |
|---|---|
| `src/main.tsx:28-31` | `type Caps = { policy_version: string; authz_epoch: number; roles: { manager: boolean; approver: boolean; author_project_ids: string[] } }`. `canWith(caps)` → `rolesOf(caps): Roles` = `caps?.roles ?? { manager: false, approver: false, author_project_ids: [] }`(못 읽으면 역할 없음, A-46 유지). `block = (i) => blockOf(i, reviewOnly, rolesOf(caps))`. `:119`의 재조회도 같은 함수. **(11장) `author_project_ids: string[]` → `author: boolean`, 기본값 `false`** |
| `src/main.tsx:147` | `<PermissionsPage />` (prop 제거 — 화면 자체가 Manager 전용, 재설정 링크 버튼은 항상 보임) |
| `src/main.tsx:150` | `<ProjectsPage isManager={rolesOf(caps).manager} />` (`canCreate` 제거) |
| `src/features/home/registry.ts` | `needs?: "manager" \| "approver" \| "author"`. `blockOf(item, reviewOnly, roles)`: `needs === "author"`이면 ~~`roles.author_project_ids.length > 0`~~ `roles.author`(11장), 그 외 `roles[needs]`. 항목: `daily` → `needs: "author"`; `templates`·`catalog`·`formulations`·`analytics`·`audit` → `needs` 삭제(항상 열림); `reviews` → `"approver"`; `permissions`·`operations` → `"manager"`. 주석의 "기능 코드" 문구를 "역할"로 |
| `src/features/permissions/PermissionsPage.tsx` | 전면 교체. `GET /roles` 한 번 → 사용자 표(행 = 사용자): Manager 체크박스(`aria-label` `"{표시명} Manager"`), Approver 체크박스, ~~`Author 프로젝트` 펼침(프로젝트별 체크박스, `aria-label` `"{표시명} Author {코드}"`)~~ (11장) Author 체크박스(`aria-label` `"{표시명} Author"`), 비활성 사용자는 읽기 전용 표시. **(12장) Approver 체크박스 + Author 체크박스 → Author/Approver 토글 하나(12.3).** 행 아래 `변경 사유` 입력 + `저장`(사유 없으면 비활성) → `PUT /users/{id}/roles` (`expected_authz_epoch`는 GET의 값, `Idempotency-Key` 새로). 409면 "다른 관리자가 먼저 변경했습니다…" 문구로 다시 읽기(기존 로직 재사용). 기존 `ResetLinkBox`(재설정 링크 발급) 유지. 범위 선택·자료실 ID 입력·묶음 적용·미리보기·`outside_scope_count` 모두 삭제. `h1`은 `사용자·권한 설정하기` 유지. **계정 추가·비활성화 폼은 11.3(A-59, 필수)** |
| `src/features/projects/ProjectsPage.tsx` | `canCreate` prop 삭제 → 폴더·프로젝트 생성 폼 항상 표시. `ProjectDetail`에 `isManager` 전달: 상태 변경(보관·종료·복원) 버튼은 `isManager`일 때만 렌더(서버가 다시 거부). 폴더 이동·형식 저장은 그대로 두고 403이면 기존 `role="alert"`로 표시. `Handover`는 지금처럼 GET 실패 시 숨김(Manager만 200). 주석의 A-47 문구를 ~~A-54~~ A-57로(생성해도 Author가 되지 않음) |
| `src/features/assets/AssetsPanel.tsx:24-29,63` | `denied` 상태와 `"이 묶음의 원본 파일을 볼 권한이 없습니다."` 삭제. 403은 일반 오류로 |
| `src/features/exports/ExportPanel.tsx:59-63` | `제외된 항목` 목록과 `원본 내려받기 권한 없음` 문구 삭제(`restrictions` 타입은 선택 필드로 남겨도 됨) |
| `src/features/catalog/CatalogPage.tsx` | 변경 없음(묶음 UI 삭제는 다음 작업) |
| `tests/e2e/helpers.ts:72-104` | `AUTHOR_GRANTS`·`grantAuthorToSelf`·`grantAuthorByCode` 삭제. `createProject`는 `POST /projects`만. 새 `setRoles(page, login, patch)`: `GET /roles`에서 사용자 찾기 → 현재 역할에 `patch` 병합 → `PUT /users/{id}/roles`. **(11장) `patch`는 `{ manager?, approver?, author? }`** **(12장) `approver: true`를 넣으면 `author: false`를, `author: true`를 넣으면 `approver: false`를 함께 보낸다(배타)** |
| `tests/e2e/e2e-user.ts`, `start-backend.mjs` | 변경 없음(E2E_USER는 `createsuperuser` → Manager; E2E_MEMBER는 ~~역할 없음~~ **(12장) Author로 시작**). **(11장) E2E_USER는 A-60으로 Manager+Author** |

~~선택(권장, 작음): `PermissionsPage`에 `POST /users`(로그인명·표시명 → 초기 설정 토큰 표시)와 `POST /users/{id}/deactivate`(사유) 폼. 지금 프론트에는 계정 추가·비활성화 UI가 없다(끝점만 있음). A-52 ⑤의 Manager 업무이므로 넣는 것을 권장하되 T35 완료 조건은 아니다.~~ → **A-59(2026-11-11)로 필수가 됐다. 11.3.**

## 7. 시험 계획

### 7.1 깨지는 기존 시험과 처리

**백엔드 `backend/tests/`**

| 파일 | 처리 |
|---|---|
| `security/test_permissions.py` | 전면 교체 → 7.2의 AT-086~AT-091 단위 시험(규칙표·`set_roles`·마지막 Manager·epoch·감사·404) |
| `security/test_default_visibility.py` | 삭제: `test_admin_can_revoke_default_read`, `test_others_draft_read_cannot_be_granted`, `test_writer_and_reviewer_roles_cannot_overlap_in_a_project`, `test_role_presets_match_roles`. 수정: `test_handover_…`는 heir에 `grant_author`; `test_new_user_reads_every_collection_by_default`는 그대로 통과해야 함. **(12장) 겸임 금지 시험은 프로젝트 단위가 아니라 시스템 단위(`set_roles` 422)로 `test_permissions.py`에 되살린다** |
| `security/test_catalog_scope.py` | 뒤집힘: 남의 PERSONAL 묶음에 원료 등록·원본 목록·템플릿 생성이 **허용**(`test_personal_collection…`, `test_fresh_user_lists_foreign_templates…`); 삭제: `test_revoking_default_catalog_read…`, `test_read_grant_does_not_allow_manage`, `test_execution_cannot_use_lot_from_unreadable_collection`; 수정: `test_project_scoped_experiments`는 열람 허용·등록은 Author만 |
| `security/test_exports.py` | 삭제: `test_restricted_export_omits_source_bytes_and_names`, `test_revision_view_redacts_unreadable_attachment_names`, `test_create_requires_export_grant`; 수정: `…archive_mode_needs_system_grant` → `mode="ARCHIVE"`는 `ValidationFailedError`; `test_revoked_permission_blocks_build_and_download` → 회수 수단을 `deactivate_user`로(비활성 = 거부) |
| `security/test_search_visibility.py` | `world`의 `grant`는 역할로; 뒤집힘: `test_private_project_is_absent…`(reader가 둘 다 봄), `test_unreadable_source_extraction_is_blocked`(reader가 ASSET을 봄); `test_revocation_applies_to_next_search` → 비활성화로; 초안 시험은 그대로(본인만) |
| `security/test_import_visibility.py:82-91` | 다른 프로젝트 배합표 읽기 거부 단언 삭제(이제 허용) |
| `security/test_uploads.py:172-187` | `assets.read` grant 없는 사용자 거부 → 허용으로 뒤집고 grant 생성 줄 삭제 |
| `security/test_auth.py:300-326` | `clerk`에 `users.manage` 행 대신 ~~역할 없음(행 삭제)~~ **(12장) 기본 Author(계정 생성이 줌)**. 결과(403, 알림은 admin만)는 그대로 |
| `security/test_mobile_mode.py`, `security/test_release_guards.py` | `REVIEW_ONLY` 거부는 그대로여야 함. `test_p1_action_codes_are_not_in_catalog`는 `CATALOG` → `RULES` |
| `integration/test_submission.py:26-31,395-402` | `grant` 사상(4장). reviewer 권한 회수 = `role.approver` 행 삭제 **(12장: 삭제가 아니라 Author로 토글 — 역할 없는 상태는 없음)** |
| `integration/test_projects.py` | 뒤집힘: `test_create_requires_grant…`(누구나 생성), `test_creator_receives_management_grants_but_not_author` → `role.author` 한 행만, `test_folder_move_…` outsider가 봄, `test_list_shows_only_projects_with_grants` → 전체; 삭제: `test_members_*`; 수정: `test_common_project…`의 `projects.manage` 행 생성 줄 삭제(admin은 Manager) |
| `integration/test_note_creation.py:148-288`, `test_history.py:159-171`, `test_notifications.py:71-137`, `test_templates.py:105-114`, `test_catalog.py`, `test_extraction_insert.py`, `concurrency/test_draft_conflicts.py`, `performance/test_search.py`, `performance/test_concurrent_load.py` | `PermissionGrant.objects.create(action=…)`를 `grant_author`/`role.approver` 행으로. `audit.read`·`catalog.read` grant 생성 줄은 삭제(이제 불필요) |

**E2E `frontend/tests/e2e/`**

| 파일 | 처리 |
|---|---|
| `permissions.spec.ts` | 전면 교체(AT-091 UI): Manager가 E2E_MEMBER에 Approver + 프로젝트 Author를 켜고 사유 입력 후 저장 → 새로고침 뒤 체크 유지; 비Manager는 타일 흐림 + `GET /roles` 403(기존 두 번째 시험 유지); 마지막 Manager 해제 시 `role="alert"`에 서버 문구. **(12장) "Approver + Author"가 아니라 토글을 Approver로 바꾸고 Manager를 켠다(12.4)** |
| `home-launcher.spec.ts:81,109,131,600` | 스텁 본문 `grants: []` → `roles: { manager: false, approver: false, author_project_ids: [] }`. `:17-18,114-116,125,133-138`의 `측정 결과` 흐림 단언 → 열람 화면은 항상 열리므로 대상 타일을 `서버·백업`(Manager) 또는 `노트 쓰기`(Author 없음)로 교체. **(12장) 스텁은 `author: false, approver: true`(Approver)로 — `author`·`approver` 둘 다 false인 활성 사용자는 없다** |
| `review.spec.ts:11-25`, `notifications.spec.ts:10-13`, `note-copy.spec.ts:13-16`, `projects.spec.ts:70-77` | `permission-grants` PUT → `setRoles(page, E2E_MEMBER.login, { approver: true })` 또는 `{ author_project_ids: [projectId] }` |
| `projects.spec.ts:66-94` | 인계 후보에 E2E_MEMBER가 뜨려면 `author_project_ids`에 프로젝트 추가. 생성 폼이 항상 보이는지 단언 추가 |
| `daily-notes.spec.ts`, `autosave.spec.ts`, `helpers.createProject` 사용처 | `grantAuthor*` 호출 삭제 — 생성자가 바로 Author |
| `assets.spec.ts`, `exports.spec.ts` | "권한 없음" 문구 단언이 있으면 삭제(구현자가 확인) |

### 7.2 새 인수 시험 (AT-086 ~ AT-093, 다음 빈 번호)

| AT | 범위 | 내용 | 위치 |
|---|---|---|---|
| AT-086 | FR-003·FR-010·FR-013 | **전원 열람.** 역할 없는 새 사용자가 남의 제출본·개정본·검색 결과·프로젝트 목록·모든 자료 묶음(원료·배합·템플릿·문서)·원본 목록·원본 다운로드·변경 이력(`/audit-events`, O-19 임시 기준)을 모두 본다. 비로그인은 403 `AUTHENTICATION_REQUIRED` | pytest `security/test_permissions.py`, e2e `search.spec`·`assets.spec` 보강 |
| AT-087 | FR-003·FR-017 | **초안은 본인만.** Manager·Approver·같은 프로젝트의 다른 Author 누구도 남의 초안을 못 보고(404), 검색·하루 작성 목록에도 안 나온다. 담당 인계(A-30) 뒤에는 인계받은 Author가 보고 제출한다 | pytest |
| AT-088 | FR-003·FR-011 | **작성은 Author, 수정은 본인.** Author가 아닌 사용자는 그 프로젝트에 노트·실험·배합표 행을 못 만든다(403). 같은 프로젝트 Author라도 남의 노트는 수정·제출·정정(`start_amendment`)·폐기 못 한다(403). 본인 것은 된다 | pytest, e2e `daily-notes.spec` |
| AT-089 | FR-011 | **Approver는 시스템 전체.** Approver가 어느 프로젝트의 제출본이든 승인·반려한다. 본인이 쓴(또는 제출한) 보고서는 검토자로 지정할 수 없고(422) 결정도 거부된다(403). ~~Approver가 동시에 어떤 프로젝트의 Author가 될 수 있다(409·422 없음).~~ **(12장) Approver는 Author가 아니다 — 둘 다 true는 422(A-61).** 검토자 후보 목록은 프로젝트와 무관하게 모든 활성 Approver(본인 제외) | pytest, e2e `review.spec` |
| AT-090 | FR-002 | **프로젝트는 누구나.** 역할 없는 사용자가 프로젝트를 만들면 `role.author`가 자동으로 생기고 `capabilities.roles.author_project_ids`에 들어가며 바로 노트를 쓴다. 프로젝트 정보(이름·폴더·형식)는 생성자와 Manager만 고치고(403), 보관·종료·복원은 Manager만 | pytest `integration/test_projects.py`, e2e `projects.spec` |
| AT-091 | FR-003 | **Manager 전용·마지막 Manager.** 역할 편집(`GET /roles`, `PUT /users/{id}/roles`)·사용자 목록·계정 추가·비활성화·재설정 링크·인계·운영 화면은 Manager만(403). 역할 변경은 사유 필수(400), epoch 불일치 409, 존재하지 않는 프로젝트 422, 감사기록 `permission.changed`에 사유와 epoch, 대상 사용자의 다음 `/me/capabilities`가 즉시 바뀐다. 마지막 활성 Manager의 Manager 해제는 409. 권한 화면에서 Manager가 Approver·프로젝트 Author를 켜고 저장하면 새로고침 뒤 유지 | pytest, e2e `permissions.spec` |
| AT-092 | NFR-001·FR-017 | **삭제·유지·이관.** `/users/{id}/permission-grants`·`/permissions/preview`·`/projects/{id}/members`는 404. `POST /exports`의 `mode: "ARCHIVE"`는 422. REVIEW_ONLY 세션은 열람·검토·의견만 되고 작성·다운로드·역할 편집은 403 `MODE_RESTRICTED`(Approver여도). 마이그레이션 `0004`가 `notes.create`→Author, `notes.review`→Approver, 관리 쌍→Manager, `created_by`→Author로 옮기고 나머지 행을 지우며 모든 사용자의 epoch를 올린다(`ops/restore/test_upgrade.sh` 통과) | pytest, `test_upgrade.sh` |
| AT-093 | FR-009·FR-027 | **만든 사람만 수정·런처 흐림.** 남의 PERSONAL/LAB 묶음에 원료·배합·문서·템플릿을 **새로** 만들 수는 있지만, 남이 만든 배합의 새 버전·템플릿 버전·사용 중지·기본 지정·기존 원본의 새 버전은 403. PROJECT 범위 묶음(배합표)은 그 프로젝트 Author만. 홈 런처: 역할 없는 사용자는 `노트 쓰기`·`검토하기`·`사용자·권한`·`서버·백업`만 흐리고 템플릿·실험·원료·배합표·측정 결과·변경 이력은 열린다; Approver는 검토하기가 열리고; Manager는 전부 열린다(Author 프로젝트가 없으면 노트 쓰기만 흐림) | pytest `security/test_catalog_scope.py`, e2e `home-launcher.spec` |

AT-086·AT-088~AT-094의 현행 문구(시스템 Author, A-61 배타, "역할 없는 사용자" 없음)는 [인수 시험 문서](../testing/acceptance-and-operations.md)가 기준이다(11.4·12.4).

추적표에는 `FR-003 → T35 → AT-086~AT-092`, `FR-002 → T35 → AT-090`, `FR-009 → T35 → AT-093`, `FR-027 → T35 → AT-093`, 기존 `FR-028~FR-032 공통(권한 최소화)` 행을 `AT-086~AT-093`으로 채운다. AT-074·AT-080의 설명은 A-52·A-53로 **대체됨**을 표에 적고 번호는 재사용하지 않는다.

## 8. 문서 갱신 목록 (같은 변경에서)

| 문서 | 고칠 곳 |
|---|---|
| `docs/design/api-and-permissions.md` | §2 표를 3.2 규칙표로 교체(기능 코드 24개 표 삭제), "Author·Approver 함께 부여 금지" 문단 → 자기 승인 금지만; §4 표에서 `permission-grants`·`preview`·`members` 행 삭제, `GET /roles`·`PUT /users/{id}/roles` 추가, `POST /projects` 설명을 A-54로, `/handover`를 `notes.transfer`로; §6에서 `exports.archive_all`·`assets.copy_out` 삭제, `/exports` `mode` 설명; §9 알림 수신자 "operations.view·users.manage 보유자" → "Manager"; 머리말 갱신일 |
| `docs/design/architecture.md` | §6 권한 경계: "기능 권한 ∩ 프로젝트·자료 소속 ∩ 본인/타인" → "역할(Manager·Approver·Author) + 소유자"; "노트에 복사된 표와 원본은 다른 권한 객체 … 접근 제한 원본" 문단(:85) 삭제(A-55) |
| `docs/design/data-model.md` | :52 `PermissionGrant` 행 설명 → 역할 3종 저장; :56 scope_type 문장 → COLLECTION 미사용·`role.*`만; :62 Collection 범위 설명 → "PROJECT 범위는 그 프로젝트 Author가 고치고, 나머지는 만든 사람이 고친다. 원본 파일도 로그인 사용자 전원 열람(A-55)" |
| `docs/design/home-launcher-spec.md` | §4 표의 "필요 권한" 열을 역할(`author`/`approver`/`manager`/없음)로, 하단 설계 제안 문단을 A-52 기준으로 다시 씀 |
| `docs/plans/traceability.md` | 7.2 끝의 연결 추가, 갱신일 |
| `docs/testing/acceptance-and-operations.md` | §2 표에 AT-086~AT-093 행(상태 `미실행`), AT-074·AT-080에 "A-52·A-53으로 대체" 표기 |
| `docs/plans/implementation-plan.md` | §"T28~T35"에 **T35 작업 기록**(시험 수·커밋·이 문서 링크) 추가 |
| `docs/decisions/decision-log.md` | A-52~A-55 비고의 "구현 전" 문구를 "T35 구현(날짜)"로; O-19를 "임시 기준 적용(T35), 결정 시 `audit.read` 규칙만 바꾸면 됨"으로 |
| `CHANGELOG.md` | `## 2026-11-10` 항목: 역할 3개 모델, 삭제 끝점, 마이그레이션 `0004_roles`(되돌림 불가·백업 필수), 사용자 영향(모든 로그인 사용자가 원본·변경 이력을 봄, 권한 화면 바뀜, 프로젝트 생성 누구나) |
| `CLAUDE.md` | :36 주석의 "T32·T35 완료 전까지 이전 규칙" 문장에서 **규칙 7(원본)은 T35로 구현됨**을 적고, 남은 이전 규칙(2·3·4)은 T32 완료 전까지만으로 좁힘; 첫 단락 "구현(T28~T35)은 아직"을 "T35 완료"로 |

## 9. 결정이 더 필요한 점 (코드에서 만난 애매함 · 임시 기준)

| # | 질문 | 임시 기준(T35에 적용) | 언제 |
|---|---|---|---|
| ① | `is_common`(공통 업무) 프로젝트는 `created_by`가 NULL이라 Author가 아무도 없다. A-42는 Author마다 `기타_이름` 프로젝트를 만들게 했는데, 공통 프로젝트에 누가 쓰나? | 특별 취급 없음. Manager가 역할 화면에서 공통 프로젝트 Author를 지정한다. 마이그레이션에서 전원에게 자동 부여하지 않는다 → **확정 2026-11-11: A-57·A-60**(Author는 시스템 전체 역할이라 모든 Author가 공통 프로젝트에 쓴다. 첫 관리자는 Manager+Author, 11장) | 해소 |
| ② | 만든 사람이 퇴사(비활성)하면 그 사람이 만든 배합 버전·템플릿·원본은 아무도 고칠 수 없다(규칙 "만든 사람만"). Manager 대체 수정을 둘지 | 두지 않는다(결정대로 만든 사람만). 필요하면 새 항목을 만든다. 퇴사자 이관(A-52 ③)은 노트 담당 인계만 → **확정 2026-11-11: A-58**(임시 기준 그대로, Author가 복사하거나 새로 만든다. 코드 변경 없음) | 해소 |
| ③ | `SourceDocument`·`Material`·`Formulation`·`Template`·`Collection`에는 생성자 필드가 없다. 배합·템플릿은 첫 버전의 `created_by`로 대신하지만, 문서(`add_document_version`)는 버전에도 생성자가 없다 | 문서 새 버전 추가는 **누구나**(추가 전용·불변이며 감사기록에 행위자가 남음). 스키마 변경(`created_by` 추가)은 하지 않는다. 템플릿·배합은 첫 버전이 없으면 누구나 첫 버전을 넣을 수 있다 | Collection 삭제 작업 때 재검토 |
| ④ | 빈 프로젝트 삭제(`DELETE /projects/{id}`)는 "보관"(Manager)인가 "정보 수정"(생성자)인가 | 생성자 또는 Manager(`projects.update`). 기록이 하나라도 있으면 어차피 409이고, 잘못 만든 프로젝트를 만든 사람이 바로 지우는 쪽이 자연스럽다 | 다음 결정 기록 갱신 때 |
| ⑤ | 홈 런처 `노트 쓰기` 타일: Author 프로젝트가 하나도 없는 사용자에게 흐리게 보일지(A-46 "주 API 서버 검사" 원칙 = `notes.create`) | `needs: "author"`(~~`author_project_ids`가 비어 있으면~~ `roles.author`가 false면 흐림, 11장). ~~프로젝트를 만들면 다시 읽어 열린다(기존 재조회 로직)~~ Manager가 Author로 지정한 뒤 다시 읽어야 열린다 | 없음(설계 제안) |
| ⑥ | 프론트에 계정 추가·비활성화 UI가 없다(끝점만 있음). A-52 ⑤는 Manager 업무 | T35 완료 조건에서 제외, 6장 "선택(권장)"으로 둔다 → **확정 2026-11-11: A-59**(만든다, 11.3) | 해소 |
| ⑦ | `ProjectMembership`·`exports.mode` 열은 쓰이지 않게 되지만 테이블·열은 남긴다 | 스키마 변경 없이 남김. Collection 삭제(A-56) 때 함께 정리 | A-56 구현 때 |

## 10. 구현 중 바꾼 점 (2026-11-10, 보안 검토 반영)

| 항목 | 명세 처음 | 구현 |
|---|---|---|
| 템플릿·배합 소유자 | 첫 버전 `created_by` | 등록 감사기록의 행위자. 첫 버전을 남이 먼저 넣어 소유자를 가로채는 경로를 막는다 |
| 기본 템플릿 지정 | 템플릿을 만든 사람 | 묶음 소유자(PERSONAL 주인 / PROJECT Author / LAB Manager). 기본 지정은 묶음 전체 속성이다 |
| 폴더 변경·삭제 | 로그인 사용자 | Manager. 폴더 생성·변경·삭제에 감사기록 |
| 미제출 노트의 의견 | `notes.read`(로그인) | 초안 소유자만, 그 밖은 404 |
| 담당 인계 | 상태 무관 | DRAFT·RETURNED만(그 밖 409). 담당자도 검토 결정 불가 |
| 마지막 Manager 보호 | `set_roles`만 | `set_roles`·`deactivate_user` 모두, 활성 Manager 행을 잠근 뒤 센다 |

## 11. 2026-11-11 변경: Author를 시스템 역할로 (A-57, A-60, D-31) · 계정 UI (A-59)

프로젝트 책임자 결정(2026-11-11)으로 O-23·O-24·O-25가 해소됐다. 이 장은 1~10장 위에 덮어쓰는 차분이다. 백엔드·프론트가 병렬로 진행하며 둘이 만나는 계약은 11.2의 JSON 세 개뿐이다.

### 11.1 결정 (확정)

| ID | 내용 | 이 문서에서 바뀌는 곳 |
|---|---|---|
| A-57 | Author·Approver·Manager는 **시스템 전체 역할**. Author는 공통 업무 프로젝트를 포함한 모든 프로젝트에 쓴다. 프로젝트별 Author 지정은 없다 | 2.1 Author 행, 3.1 `Roles`·AUTHOR, 5.1·5.2 계약, 5.4 `POST /projects`·인계, 6장 `Caps`·`registry`·`PermissionsPage`, 9장 ①·⑤ |
| A-58 | 퇴사자(비활성)가 만든 템플릿·배합은 아무도 고치지 않는다. Author가 복사하거나 새로 만든다 | 9장 ② 임시 기준 그대로 확정. **코드 변경 없음** |
| A-59 | 사용자·권한 화면에 Manager용 **계정 추가·비활성화** UI | 6장 끝 "선택(권장)" → 필수(11.3). AT-094 |
| A-60 | `createsuperuser`로 만드는 **첫 관리자는 Manager이면서 Author** | 2.1 `grant_bootstrap_admin` → `role.manager`·`role.author` 두 행. 새 설치에서 관리자가 역할 화면을 거치지 않고 바로 노트를 쓴다. E2E_USER도 Manager+Author |

### 11.2 구현 (설계 제안, D-31)

책임자가 말한 것은 "역할은 시스템 전체, Author는 공통 프로젝트에도 쓴다"(A-57)와 "첫 관리자는 Manager+Author"(A-60)뿐이다. 아래는 그 귀결로 둔 설계 제안이며, 특히 ④(생성자 자동 Author 삭제)는 프로젝트별 지정이 사라진 데서 따라온 것이다.

**① 저장과 조회.** Author 행은 `("role.author", "SYSTEM", NULL, "ANY")` 하나. PROJECT 범위 `role.author`는 더 이상 만들지 않는다. `_roles(user_id)`는 **`scope_type="SYSTEM"` 행만** 읽는다. 따라서 미출시 `0004_roles`가 남긴 PROJECT 범위 `role.author` 잔존 행은 (⑤로 합치기 전이라도) 아무 권한도 주지 않는다. `grant_bootstrap_admin(user)`은 `role.manager`·`role.author` 두 행을 만든다(A-60).

**② 판정.** `Roles(manager: bool, approver: bool, author: bool)`. AUTHOR 규칙은 `roles.author`이며 target을 보지 않는다. 3.2 표에서 AUTHOR가 들어간 행(`notes.create`, `notes.edit/submit/amend`, `comments.write`, `catalog.manage`/`templates.manage`의 PROJECT 묶음)은 **줄이 그대로**이고 뜻만 "어느 프로젝트든 Author"로 바뀐다. `has_role(user_id, role)`에서 `project_id` 인자를 뺀다.

**③ API 계약 (프론트·백엔드 공통 기준).**

```json
GET /me/capabilities
{"data": {"policy_version": "2026-11-11.1", "authz_epoch": 7,
          "roles": {"manager": false, "approver": true, "author": true}}, "meta": {}}

GET /roles   (Manager)
{"data": {"policy_version": "2026-11-11.1",
          "users": [{"id": "…", "login_name": "kim", "display_name": "김연구", "is_active": true,
                     "authz_epoch": 3, "manager": false, "approver": false, "author": true}]},
 "meta": {}}
```

- `GET /roles`에는 **`projects` 키가 없다**. `users`는 `login_name` 순, 비활성 포함(그대로).
- `PUT /users/{user_id}/roles` 본문: `{"manager": bool, "approver": bool, "author": bool, "expected_authz_epoch": int, "reason": str}`. 세 역할 전체 교체. 세 키 중 하나라도 없거나 bool이 아니면 422 `VALIDATION_FAILED`(필드별, 예 `{"author": "참/거짓이어야 합니다."}`). `author_project_ids` 등 알 수 없는 키는 422. 응답·나머지 오류 표(403·400·404·409)는 5.2 그대로. 감사 `after_ref`는 `authz_epoch:{new} manager:{int(m)} approver:{int(a)} author:{int(au)}`. **(12장) `author`·`approver` 중 정확히 하나만 true, 아니면 422 `{"author": "Author와 Approver 중 하나만 고르세요."}`. 위 예시 JSON의 `"approver": true, "author": true`는 12장 뒤에는 나올 수 없는 조합이다.**
- `POLICY_VERSION = "2026-11-11.1"`.

**④ 프로젝트 생성은 역할을 만들지 않는다.** `grant_project_creator` 삭제, `projects/services.py`의 호출 삭제. `POST /projects` 뒤 `permission.changed` 감사기록이 생기지 않는다. 생성자는 `projects.update`(정보 수정·빈 프로젝트 삭제)만 갖는다(A-54 나머지 유지). 작성하려면 Manager가 Author로 지정해야 한다(첫 관리자는 A-60으로 이미 Author).

**⑤ 이관 마이그레이션(되돌림 불가).** `backend/apps/authorization/migrations/`에 다음 빈 번호로, 의존 `0004_roles`. `RunPython(forward, noop)`: (1) `role.author` 행이 하나라도 있는 user 집합 → 각 user에 `("role.author","SYSTEM",NULL,"ANY")` `get_or_create` (2) `role.author`이면서 `scope_type="PROJECT"`인 행 전부 삭제 (3) `User.objects.update(authz_epoch=F("authz_epoch")+1)`. 적용 전 백업 필수(2.2와 같은 이유). `ops/restore/test_upgrade.sh`는 이관 후 `role.author`/PROJECT 행이 0이고 Author 수가 보존됐는지 확인하는 한 줄을 더한다. **(12장) 같은 마이그레이션에서 배타 정리도 한다: (1-1) `role.approver` 행이 있는 user의 `role.author` 행 삭제(둘 다 → Approver), (1-2) 둘 다 없는 활성·비활성 user에 `role.author`/SYSTEM 추가(역할 없는 사용자 → Author).**

**⑥ 인계.** `list_handover` 후보·`transfer_responsibility` 대상 = `role_holders("role.author")`(활성 Author 전원, 프로젝트 무관). 검증 문구 `"Author에게만 인계할 수 있습니다."`.

**⑦ 홈 런처.** `registry.ts` `blockOf`의 `"author"`는 `roles.author`. 프로젝트를 만들어도 `노트 쓰기`는 열리지 않는다(흐린 타일을 눌렀을 때 다시 읽는 로직은 그대로 두어 Manager가 지정하면 열린다). 홈 런처 설계 §4 갱신.

**⑧ 시험·시드 사상.** `tests/conftest.py` `grant_author(user)`는 SYSTEM 한 행(`project_id` 인자 삭제). `seed_synthetic`의 writer는 `role.author` SYSTEM. e2e `setRoles(page, login, { author: true })`; `home-launcher.spec` 스텁 `roles: { manager: false, approver: false, author: false }`; `projects.spec`의 "생성 → 바로 노트 쓰기" 단언은 "생성 뒤 `capabilities.roles.author`는 그대로 false"로 뒤집고, 노트를 쓰는 시험은 먼저 `setRoles(..., { author: true })`(E2E_USER는 `createsuperuser`라 A-60으로 이미 Author). **(12장) 스텁은 `{ manager: false, approver: true, author: false }`; `projects.spec`의 생성자는 Approver로 먼저 토글한 뒤 "생성해도 `author`는 false 그대로"를 단언한다(새 계정은 Author로 시작하므로).**

**파일 범위(병렬).** 백엔드: `backend/apps/authorization/{policy,services,api}.py`, 새 마이그레이션 1개, `backend/apps/projects/services.py`(`grant_project_creator` 호출 삭제), `backend/apps/notes/services.py`(인계 후보·문구), `backend/apps/operations/management/commands/seed_synthetic.py`, `backend/tests/**`, `ops/restore/test_upgrade.sh`. 프론트: `frontend/src/main.tsx`(`Caps`), `frontend/src/features/home/registry.ts`, `frontend/src/features/permissions/PermissionsPage.tsx`, `frontend/src/features/projects/ProjectsPage.tsx`(주석·안내 문구), `frontend/tests/e2e/{helpers.ts,permissions.spec.ts,home-launcher.spec.ts,projects.spec.ts,daily-notes.spec.ts,autosave.spec.ts}`. 프론트는 위 JSON을 Playwright `route`로 스텁해 먼저 간다.

### 11.3 계정 추가·비활성화 UI (A-59, 프론트)

`PermissionsPage.tsx` 안, 역할 표 위에 **계정 추가** 폼, 각 사용자 행 끝에 **비활성화** 버튼. 끝점은 기존 그대로(`POST /users`, `POST /users/{id}/deactivate`, 둘 다 Manager·CSRF·`Idempotency-Key`). 백엔드 변경 없음.

| 요소 | 동작 |
|---|---|
| 계정 추가 폼 | 입력 `로그인명`·`표시명`(둘 다 필수, 비면 버튼 비활성) → `POST /users` → 성공하면 응답의 초기 설정 토큰(기존 계약 그대로)을 폼 아래에 **한 번만** 보이고 `복사` 버튼을 둔다(`no-store`, 새로고침하면 사라진다는 안내 한 줄). 목록(`GET /roles`)을 다시 읽어 새 행이 ~~역할 없음으로~~ **Author로(12장, A-61)** 나타난다. 중복 로그인명 등 4xx는 `role="alert"`에 서버 `message`·`fields` |
| 비활성화 | 활성 사용자 행의 `비활성화` → 같은 행 아래 `사유` 입력(필수) + `확인`·`취소` → `POST /users/{id}/deactivate` → 행이 읽기 전용(비활성) 표시로 바뀌고 역할 체크박스가 잠긴다. 본인 행에도 버튼은 있으나 서버 응답을 그대로 따른다. 마지막 활성 Manager 비활성화 409·그 밖 오류는 `role="alert"`에 서버 문구 |
| 접근성 | 입력에 `label`, 버튼 `aria-label` `"{표시명} 비활성화"`, 결과는 `role="status"`/`role="alert"`. 44px 누름 영역(DESIGN.md) |
| 범위 밖 | 재활성화(끝점 없음), 비밀번호 직접 설정, 표시명 수정 |
| 이니셜 (A-84, T32 2026-11-11) | 계정 추가 폼에 `이니셜`(선택, 영문 2~5자, 대문자로 보임), 사용자 행에 이니셜 표시와 수정(`PATCH /users/{id}`, `변경 사유` 함께). 첫 Manager도 여기서 자기 이니셜을 넣는다. [T32 명세 7.5](t32-report-page-spec.md) |

### 11.4 시험

- **AT-088·AT-090·AT-091** 문구를 [인수 시험 문서](../testing/acceptance-and-operations.md)에서 시스템 Author 기준으로 고쳤다(Author는 어느 프로젝트에도 작성, 프로젝트 생성은 역할을 만들지 않음, 역할 편집은 Author bool, 첫 관리자는 Manager+Author).
- **AT-094(신설)** 계정 추가·비활성화 화면: 11.3 동작. pytest는 기존 `POST /users`·`deactivate` 시험으로 충분하고, e2e `permissions.spec.ts`에 Manager가 계정을 추가 → 목록에 나타남 → 사유와 함께 비활성화 → 행이 비활성, 그 로그인으로 로그인 실패를 더한다.
- pytest `security/test_permissions.py`에 추가: Author가 자기가 만들지 않은(그리고 공통) 프로젝트에 노트 생성 200; 프로젝트 생성 뒤 `_roles(user).author`가 False; PROJECT 범위 `role.author` 행만 있는 사용자는 `_roles(...).author`가 False(SYSTEM만 읽음); `createsuperuser` 뒤 `_roles(admin)`이 `manager=True, author=True`; 이관 마이그레이션이 PROJECT 행 n개를 SYSTEM 행 1개로 합치고 epoch를 올림.
- 추적표: FR-001·FR-003 → T35 → AT-094 추가.

## 12. 2026-11-11 변경(2): 모든 계정은 Author로 시작, Author·Approver 배타 (A-61, D-32)

프로젝트 책임자 결정(2026-11-11, 같은 날 두 번째). 이 장은 1~11장 위에 덮어쓰는 차분이며 11장과 함께 구현한다. 백엔드·프론트가 만나는 계약 변경은 12.2 ①(422 한 줄)뿐이고, JSON 모양은 11.2 그대로다.

### 12.1 결정 (확정, A-61)

| 내용 | 이 문서에서 바뀌는 곳 |
|---|---|
| **모든 계정은 Author로 시작한다.** `createsuperuser`로 만드는 첫 계정도 Author로 시작하고 Manager를 함께 갖는다(A-60과 같은 결과, 뜻이 더 분명해짐) | 2.1 `create_user`, 4장 accounts, 5.3 `POST /users`, 11.3 "새 행이 Author로" |
| **Author와 Approver는 한 계정이 함께 가질 수 없다.** 계정마다 둘 중 정확히 하나이며 Manager가 계정별로 토글한다 | 5.2 오류표·"겸임 금지 없음" 문장, 4장 인계 후보, 7.2 AT-089, 6장 `PermissionsPage` |
| **Manager는 Author/Approver와 독립이다**(Manager+Author, Manager+Approver 모두 가능) | 변경 없음(이미 그렇다) |
| 따라서 **"역할 없는 사용자" 상태는 없다**(Author가 아니면 Approver) | 2.2 마이그레이션, 6장 `main.tsx` 기본값은 읽기 실패 때만, 7.1 시험의 "역할 없음" 설정, 홈 런처 설계 §4 |

A-53의 "Approver가 Author를 겸할 수 있다"는 이 결정으로 대체됐다. 자기 승인 금지(A-53)는 그대로다 — Approver로 바뀌기 전 Author였을 때 쓴 보고서가 있을 수 있다.

### 12.2 구현 (설계 제안, D-32)

책임자가 말한 것은 12.1의 네 줄뿐이다. 아래는 그 귀결이다.

**① `set_roles` 배타 검사(백엔드, 계약 변경).** 본문 검증(5.2 ②) 단계에서 `data["author"] == data["approver"]`이면 422 `VALIDATION_FAILED` `{"author": "Author와 Approver 중 하나만 고르세요."}`. bool 검사 다음, 대상 사용자 조회 전에 한다(존재하지 않는 사용자라도 본문이 틀리면 422가 먼저). `manager`는 검사하지 않는다. 본인 역할 변경에도 같은 검사. 감사 `after_ref`는 11.2 그대로.

**② 계정 생성은 Author.** `accounts/services.py` `create_user`: 사용자 저장 직후 `PermissionGrant.objects.get_or_create(user=user, action="role.author", scope_type="SYSTEM", scope_id=None, ownership="ANY")` 한 줄(11.2 ①과 같은 모양). `grant_bootstrap_admin`은 그대로 `role.manager`·`role.author` 두 행(A-60). `authorization/services.py`에 `grant_initial_author(user)` 헬퍼를 두고 두 곳이 같이 쓴다. `permission.changed` 감사기록은 남기지 않는다(기본값이지 변경이 아님; `user.invited`에 포함).

**③ 마이그레이션.** 두 군데:
- `0004_roles`(미출시, 제자리 수정 — 2.2의 12장 문단): `notes.review` 행이 있는 사용자 → `role.approver`/SYSTEM, 그 밖의 **모든** 사용자 → `role.author`/SYSTEM. 둘 다 가졌던 사용자는 Approver.
- 11.2 ⑤ 이관 마이그레이션(다음 빈 번호): PROJECT→SYSTEM 합치기에 더해 (1-1) Approver이면서 Author인 사용자의 `role.author` 삭제, (1-2) 둘 다 없는 사용자에 `role.author` 추가. 결과 불변 조건: **모든 사용자(비활성 포함)는 `role.author`·`role.approver` 중 정확히 하나**. `ops/restore/test_upgrade.sh`에 "둘 다 또는 둘 다 아님인 사용자 수 = 0" 확인 한 줄.

"둘 다 → Approver"를 고른 이유: Approver는 1명뿐인 운영(A-36)이라 이관에서 검토자를 잃으면 승인이 막힌다. Author는 Manager가 토글 한 번으로 되돌릴 수 있다. 이 판단이 틀리면 ③의 우선순위 한 줄만 바꾼다.

**④ 판정·조회.** `Roles`·`_roles`·`RULES`는 11.2 그대로. 불변 조건은 DB 제약이 아니라 ①·②·③의 서비스·마이그레이션이 지킨다(새 CHECK 제약을 두면 `PermissionGrant` 행 단위라 표현할 수 없고 스키마 변경이 된다). `_roles`에서 둘 다 true인 잔존 데이터를 만나면 **Approver로 본다**(③과 같은 우선순위, 방어 코드 한 줄). 인계 후보(11.2 ⑥)·검토자 후보(5.4)는 자연히 서로 겹치지 않는다.

**⑤ "역할 없음" 삭제.** 프론트 `PermissionsPage`의 "역할 없음" 캡션·분기, 홈 런처 설계 §4의 "역할이 없는 사용자" 경우, 시험의 "역할 없는 사용자" 설정을 모두 Author 또는 Approver로 바꾼다. `main.tsx`의 `rolesOf(caps)` 기본값 `{manager:false, approver:false, author:false}`는 **읽기 실패 때의 임시 상태**(A-46)로만 남는다.

### 12.3 프론트: 사용자·권한 화면

사용자 행의 역할 칸을 다음으로 바꾼다(11.3의 계정 추가·비활성화는 그대로).

| 요소 | 동작 |
|---|---|
| Author/Approver 토글 | 행마다 라디오 두 개(`fieldset` + `legend` `"{표시명} 역할"`, 라디오 `Author`·`Approver`, `name`은 사용자 ID별) 또는 같은 뜻의 세그먼트 버튼. 하나는 항상 선택돼 있다(역할 없음 없음). 값은 `GET /roles`의 `author`/`approver`에서 읽는다 |
| Manager 체크박스 | 그대로(`aria-label` `"{표시명} Manager"`). 토글과 독립 |
| 저장 | `PUT /users/{id}/roles` 본문 `{manager, approver: !author, author, expected_authz_epoch, reason}` — 프론트가 둘을 항상 반대로 보내므로 정상 흐름에서 422가 나지 않는다. 422가 오면(스텁·구버전 서버) `role="alert"`에 서버 `fields.author` 문구 |
| 비활성 사용자 | 토글·체크박스 모두 잠금(읽기 전용) |
| 삭제 | "역할 없음" 캡션, Approver 체크박스, Author 체크박스 |

### 12.4 시험

- **AT-089** 문구를 "Approver가 동시에 Author가 될 수 있다"에서 "둘 다 true(또는 둘 다 false)는 422"로 고쳤다. **AT-086·AT-090·AT-093·AT-094**의 "역할 없는 사용자"를 Author(기본) 또는 Approver로, **AT-091**에 배타 422와 첫 관리자 `approver: false`를, **AT-092**에 `0004_roles`·후속 이관의 배타 규칙을 더했다. 현행 문구는 [인수 시험 문서](../testing/acceptance-and-operations.md). 새 AT 번호는 없다.
- pytest `security/test_permissions.py`에 추가: `set_roles`에 `author=True, approver=True` → `ValidationFailedError` `fields["author"]`; `author=False, approver=False`도 같음; `create_user` 뒤 `_roles(u)`가 `author=True, approver=False, manager=False`; `createsuperuser` 뒤 `manager=True, author=True, approver=False`; `0004_roles`(또는 이관)에서 `notes.create`+`notes.review` 사용자가 Approver만, 아무 grant도 없던 사용자가 Author가 됨; 둘 다 true 잔존 행이 있으면 `_roles`가 Approver로 봄.
- e2e `permissions.spec.ts`: 새 계정이 Author로 보임 → Manager가 토글을 Approver로 바꾸고 Manager를 켜고 사유 입력 후 저장 → 새로고침 뒤 유지 → 다시 Author로 되돌림. `home-launcher.spec` 스텁은 Approver(`author: false, approver: true`)로 노트 쓰기 흐림을, Author(`author: true, approver: false`)로 검토하기 흐림을 본다.

**파일 범위(병렬, 11.2에 더해).** 백엔드: `backend/apps/authorization/services.py`(`set_roles` 검사, `grant_initial_author`, `_roles` 방어), `backend/apps/accounts/services.py`(`create_user` 한 줄), `backend/apps/authorization/migrations/0004_roles.py`(제자리 수정)와 11.2 ⑤ 마이그레이션, `backend/apps/operations/management/commands/seed_synthetic.py`, `backend/tests/**`, `ops/restore/test_upgrade.sh`. 프론트: `frontend/src/features/permissions/PermissionsPage.tsx`(토글), `frontend/tests/e2e/{helpers.ts,permissions.spec.ts,home-launcher.spec.ts,projects.spec.ts}`. 다른 화면·`main.tsx`·`registry.ts`는 12장으로 바뀌지 않는다.
