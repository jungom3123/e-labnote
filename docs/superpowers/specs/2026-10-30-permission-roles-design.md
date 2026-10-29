# 권한 화면 개편: 역할 정의·역할 지정·Custom 설계

> 상태: 설계 제안(사용자 구두 승인 2026-10-30, 결정 기록 반영 전) · 갱신: 2026-10-30 · 관련: [결정 기록](../../decisions/decision-log.md) A-08·A-20·A-28·A-31·A-47·A-48, [API·권한](../../design/api-and-permissions.md), [데이터 모델](../../design/data-model.md), [홈 런처 설계](../../design/home-launcher-spec.md) 4장

## 1. 목표

Manager가 사용자 한 명을 고르면 그 사람의 **프로젝트별 역할**과 **권한 표**를 보고 고친다. 표는 왼쪽에 권한의 한국어 이름·설명, 그다음 **요약**(실제 적용 결과), **Custom**(이 사람에게만 더하거나 뺀 것), 오른쪽에 **역할 열**(회색 고정값)을 둔다. 역할의 기본 권한은 Manager가 화면에서 편집하고, 바꾸면 그 역할을 가진 모두에게 **즉시** 반영된다.

지금 구현(역할 지정 = 그 순간의 권한 복사)은 역할 편집을 반영할 수 없으므로 저장 구조를 바꾼다.

## 2. 사용자 결정(확정)

| 항목 | 결정 |
|---|---|
| 화면 진입 | 사람 → 프로젝트. 사용자를 고르면 프로젝트별 역할 목록이 보이고, 프로젝트를 고르면 그 범위의 권한 표가 열린다 |
| 역할 변경 반영 | 역할 정의를 바꾸면 그 역할을 가진 모두에게 자동 반영. Custom은 사람별로 유지 |
| 역할 정의 편집 | Manager가 화면에서 체크박스로 편집(DB 저장) |
| 겸임 금지 | "한 프로젝트에서 검토(`notes.review`)와 작성(`notes.create`·`notes.edit`·`notes.submit`·`notes.amend`)이 한 사람에게 함께 있으면 안 된다"는 **결과 검사**만 둔다. 한 사람이 가질 수 있는 역할 수는 제한하지 않는다 |
| 프로젝트 생성자 | 관리 권한만 받고 Author는 받지 않는다(A-47). 이 설계에서는 생성자에게 프로젝트 관리 역할이 아니라 Custom ALLOW 3줄을 준다(4.5절) |

## 3. 범위 밖

새 역할 추가·삭제, 역할 이름 바꾸기, 자료 묶음 범위 권한의 구조 변경, 프로젝트 → 사람 순서의 두 번째 화면, 권한 변경 승인 흐름. 필요해지면 별도 결정.

## 4. 저장 구조

### 4.1 표

| 표 | 열 | 설명 |
|---|---|---|
| `Role` | `name`(PK, 문자열) · `label` · `scope_type`(`PROJECT`/`SYSTEM`) · `version`(int, 낙관적 잠금) · `updated_at` | 역할 정의. 시작 데이터 4개: `AUTHOR`(프로젝트), `APPROVER`(프로젝트), `MANAGER`(시스템), `DEFAULT_USER`(시스템, 표시 이름 "기본 사용자") |
| `RoleGrant` | `role`(FK) · `action` · `ownership`(`ANY`/`SELF`) · unique(role, action) | 역할의 권한 줄. 체크박스 하나가 한 줄 |
| `RoleAssignment` | `user`(FK) · `role`(FK) · `scope_id`(UUID, 시스템 역할이면 NULL) · unique(user, role, scope_id) | 역할 지정. "김연구는 CHEM-01에서 Author"가 한 줄 |
| `PermissionGrant`(기존) | 기존 열 + `effect`(`ALLOW`/`DENY`, 기본 `ALLOW`) · unique에 `effect` 포함 | Custom. 같은 (action, scope, ownership)에 ALLOW와 DENY를 동시에 둘 수 없다(정규화에서 거부) |

`RoleGrant.action`은 `CATALOG`에 있는 기능 코드여야 하고, `scope_type`이 역할의 `scope_type`을 허용해야 한다(프로젝트 역할에 `users.manage` 불가). `ownership=SELF`는 `CATALOG`가 소유 범위를 쓰는 기능에만.

### 4.2 코드 상수의 운명

`policy.py`의 `ROLE_PRESETS`·`DEFAULT_USER`·`BOOTSTRAP_ADMIN`은 **이관 데이터**로만 쓰고 이관 뒤 삭제한다. `CATALOG`·`SELF_ONLY`·`WRITE_ACTIONS`·`POLICY_VERSION`은 남는다. `POLICY_VERSION`은 구현일 날짜로 올린다.

### 4.3 권한 카탈로그에 설명 추가

`CATALOG` 항목을 `(scopes, owns, label, description, group)`으로 늘린다. `group`은 화면의 행 묶음: `노트` · `검토·의견` · `프로젝트 관리` · `시스템 관리` · `자료 묶음` · `내보내기`. 예:

| action | label | description |
|---|---|---|
| `notes.create` | 노트 작성 | 이 프로젝트에 새 노트를 만든다 |
| `notes.review` | 검토·승인·반려 | 제출된 노트를 검토하고 승인하거나 반려한다 |
| `notes.draft.read` | 초안 열람(본인) | 자기 초안을 본다. 남의 초안은 줄 수 없다 |
| `permissions.manage` | 권한 지정 | 이 범위에서 다른 사람의 역할·권한을 바꾼다 |
| `catalog.read` | 자료 열람 | 자료 묶음의 템플릿·원료·로트·배합을 본다(원본 파일 제외) |

전체 문장은 구현 때 `policy.py`에 쓰고 API·권한 문서 §2 표에 같이 적는다. 이름은 12자 안팎, 설명은 한 문장.

### 4.4 이관(마이그레이션 `authorization/0004_roles`)

1. `Role`·`RoleGrant` 4개 역할을 `ROLE_PRESETS`·`DEFAULT_USER`·`BOOTSTRAP_ADMIN` 값으로 만든다. `DEFAULT_USER` 역할 = `notes.read`·`catalog.read`(A-20·A-48).
2. 활성 사용자 전원에게 `DEFAULT_USER` 역할을 지정하고, 같은 내용의 `PermissionGrant` SYSTEM 행(`notes.read`·`catalog.read`)은 지운다. 이 두 행이 **없던** 활성 사용자(관리자가 회수한 경우)에게는 역할을 지정하되 그 기능에 `DENY` 행을 넣어 회수 상태를 보존한다.
3. 나머지 기존 `PermissionGrant` 행은 모두 `effect=ALLOW`로 남긴다. **역할로 되돌리는 추측은 하지 않는다**(생성자 자동 부여와 의도 지정을 구분할 수 없음, A-47과 같은 이유).
4. 영향받은 사용자 전원의 `authz_epoch`를 올린다.
5. 되돌리기(backward)는 지원하지 않는다(`RunPython.noop`). 구버전 데이터 호환 시험(`ops/restore/test_upgrade.sh`)으로 확인한다.

### 4.5 사용자·프로젝트 생성 시 자동 부여

- 사용자 생성: `DEFAULT_USER` 역할 지정(`grant_default_user` 대체). `createsuperuser`: `MANAGER` 역할 + `DEFAULT_USER` 역할.
- 프로젝트 생성(A-47): 생성자에게 Custom ALLOW 3줄(`projects.manage`·`projects.members.manage`·`permissions.manage`, PROJECT 범위). 역할을 만들지 않는 이유는 범위 밖(§3)이기 때문이며, 화면에서는 Custom 열에 보인다.
- 자료 묶음 생성: 지금처럼 `COLLECTION_CREATOR_PRESET`을 Custom ALLOW로.

## 5. 권한 계산

`_active_grants(user_id)` 한 곳만 바꾼다.

```
실제 권한 = ( ⋃ 지정된 역할의 RoleGrant를 (action, role.scope_type, assignment.scope_id, ownership)로 펼친 것
             ∪ PermissionGrant[effect=ALLOW] )
           − PermissionGrant[effect=DENY]  (같은 action·scope_type·scope_id·ownership 키)
```

- 비활성 사용자는 빈 집합(지금과 같음).
- `authorize`·`allowed_scope`·`visible_project_ids`·`capabilities`·`_can_delegate`는 이 집합을 입력으로 쓰므로 바뀌지 않는다. 규칙 6(매 요청 서버 검사) 그대로.
- `capabilities()` 응답은 실제 권한(요약)만 돌려준다. 홈 흐림 판단(A-46) 변경 없음.

### 5.1 겸임 검사

`_assert_roles_separate(effective)`(기존)를 세 저장 경로에서 **저장 뒤의 실제 권한**으로 돌린다.

| 경로 | 검사 대상 | 위반 시 |
|---|---|---|
| 역할 정의 저장 | 그 역할을 가진 모든 (사용자, scope_id)의 새 실제 권한 | 422 `VALIDATION_FAILED`, `fields.grants` = "이 권한을 넣으면 {표시이름}이(가) {프로젝트 코드}에서 작성과 검토를 함께 갖게 됩니다." 첫 위반 1건 + 위반 수 |
| 역할 지정·Custom 저장(한 사람) | 그 사람의 새 실제 권한 | 422, 메시지는 지금 문구 |
| (참고) 역할 정의 자체 | 작성 계열과 `notes.review`를 한 역할에 함께 넣는 것은 위 검사가 지정된 사람이 없어도 거부한다 | 422 |

### 5.2 위임 범위(`_can_delegate`, 지금 규칙 유지)

- 시스템 `permissions.manage`: 모든 역할 지정·Custom 변경, 역할 정의 편집.
- 프로젝트 `permissions.manage`만: 그 프로젝트의 역할 지정(프로젝트 역할만)과, 본인 실제 권한 안에 있는 기능의 Custom 변경. 역할 정의 편집 불가(403).
- 역할 지정 한 줄은 그 역할의 모든 권한 줄을 위임할 수 있어야 허용한다(프로젝트 관리자가 자기에게 없는 기능이 든 역할을 남에게 지정할 수 없음).

### 5.3 `authz_epoch`·감사기록

| 변경 | epoch 올리는 대상 | 감사 이벤트 |
|---|---|---|
| 역할 정의 | 그 역할의 지정 대상 전원 | `role.changed` (role, before/after 권한 줄, reason) |
| 역할 지정·Custom | 그 사용자 | `permission.changed` (기존) — `after_ref`에 역할 지정 요약 포함 |

## 6. API (모두 `permissions.manage`, REVIEW_ONLY 세션 403 `MODE_RESTRICTED`)

| 메서드 | 경로 | 요청 | 응답 |
|---|---|---|---|
| GET | `/roles` | — | `[{name, label, scope_type, version, grants:[{action, ownership}]}]` + `catalog`(설명·그룹 포함) |
| PUT | `/roles/{name}` | `{grants:[{action, ownership}], expected_version, reason}` + `Idempotency-Key` | 200 `{version}`; 409 `STATE_CONFLICT`(version 불일치); 422 겸임·범위 위반; 403 시스템 Manager 아님 |
| GET | `/users/{id}/access` | — | `{user_id, authz_epoch, policy_version, system:{roles:[name], custom:[grant]}, projects:[{project_id, code, name, roles:[name], custom:[grant]}], effective:[grant], catalog, roles, outside_scope_count}` |
| PUT | `/users/{id}/access` | `{system:{roles, custom}, projects:[{project_id, roles, custom}], expected_authz_epoch, reason}` + `Idempotency-Key` | 200; 409 epoch 불일치; 422 겸임; 403 위임 범위 밖("위임받은 범위 밖의 권한은 바꿀 수 없습니다.") |
| POST | `/users/{id}/access/preview` | PUT과 같은 본문(epoch 없음) | `{added, removed, effective}` — 실제 권한 기준 차이 |

- `custom` 항목: `{action, ownership, effect}`. 범위는 바깥 구조가 정한다(시스템/프로젝트). 자료 묶음 범위는 `collections:[{collection_id, custom}]`로 같은 PUT에 포함한다(구조는 지금과 같음).
- 기존 `GET/PUT /users/{id}/permission-grants`·`POST /permissions/preview`는 **삭제**한다(이중 API 금지). e2e 도우미 `grantAuthorToSelf`는 `/access`로 바꾼다.
- 전체 교체 의미는 지금과 같다: 요청에 없는 역할 지정·Custom은 **위임 범위 안에서만** 제거된다. 위임 범위 밖 행은 건드리지 않고 `outside_scope_count`로만 알린다.

## 7. 화면 (SC-09 사용자·권한 관리 다시 그림)

```
┌ 사용자 ─────────┐ ┌ 김연구 (kim) ──────────────────── [재설정 링크 발급] ┐
│ 김연구 (kim)     │ │ 시스템 역할  [ ] Manager   [x] 기본 사용자           │
│ 이검토 (lee)     │ │ 프로젝트     역할            Custom                 │
│ 박연구 (park) 회색│ │ ▸ 시스템                     +0 −0                  │
│ …               │ │ ▸ CHEM-01    Author          +1 −0   ← 선택됨        │
│                 │ │   CHEM-02    (없음)           +0 −0                  │
└─────────────────┘ │                                                     │
                    │ CHEM-01 권한                                         │
                    │ 권한                        요약  Custom  Author  Approver │
                    │ 노트 ──────────────────────────────────────────────  │
                    │ 노트 작성 · 이 프로젝트에 새 노트를 만든다  ✓   [ ]    ✓(회색)        │
                    │ 초안 열람(본인) · 자기 초안을 본다       ✓   [ ]    ✓                │
                    │ 검토·의견 ─────────────────────────────────────────  │
                    │ 검토·승인·반려 · …                                [ ]           ✓(흐림)│
                    │ 의견 작성 · …                          ✓   [✓중복]  ✓                │
                    │ 프로젝트 관리 ─────────────────────────────────────  │
                    │ 참여자 관리 · …                        ✓   [✓]                       │
                    │                                                     │
                    │ 사유 [________]   [미리보기]  [저장]                   │
                    │ ▸ 자료 묶음 권한 (접힘)                                │
                    └─────────────────────────────────────────────────────┘
```

- **사용자 목록**: 왼쪽 세로 목록. 비활성은 회색이고 고를 수 없다. 암호 재설정 링크 발급은 지금 위치·조건 그대로.
- **역할 요약 표**: 시스템 역할은 체크박스, 프로젝트 역할은 드롭다운(없음/Author/Approver). 행을 누르면 아래 권한 표의 범위가 바뀐다. 시스템 행이 첫 줄.
- **권한 표**
  - 행: `group`별 머리 행 + 그 범위에 허용되는 기능만(`CATALOG` scopes에 해당 범위 포함). 각 행은 `label` + `description`.
  - `요약`: 실제 권한(서버 `effective`) ✓, 읽기 전용.
  - `Custom`: 3상태 버튼. 빈칸 → ✓(ALLOW) → ✕(DENY) → 빈칸. 역할 열에 ✓가 있는 행에서 ALLOW를 켜면 칸에 "중복" 표시(저장은 허용).
  - 역할 열: 이 범위에 **지정 가능한** 역할 전부. 지정된 역할은 진한 회색 ✓, 지정 안 된 역할은 흐림. 열 머리글 = 역할 이름, 시스템 Manager에게만 `[편집]` 아이콘.
  - `SELF` 권한(초안 열람·수정·제출)은 "(본인)"을 이름에 붙이고 한 행으로 보인다.
- **저장 줄**: 사유(필수) → `[미리보기]`(더해지는/빠지는 권한 목록, 실제 권한 기준) → `[저장]`. 409면 "다른 관리자가 먼저 변경했습니다…" 문구로 다시 불러오기(지금과 같음).
- **역할 편집 창**: 열 머리글 `[편집]` → 모달. 같은 행 구조에 체크박스 한 열, 사유, `[저장]`. 422 메시지는 서버 문구 그대로. 저장 뒤 사용자 화면의 요약·역할 열을 다시 불러온다.
- **자료 묶음 권한**: 맨 아래 접힌 구역. 묶음 선택 → Custom 체크 목록(지금 구조). 역할 열 없음.
- **접근성**: 체크박스·3상태 버튼에 `aria-label`("노트 작성 Custom: 더함"), 역할 열 회색 ✓에 `aria-label`("Author 역할로 허용"). 표는 `<table>`로 머리글 연결. 대비는 흐림 ✓도 3:1 이상(A-46과 같은 기준).
- 휴대폰(REVIEW_ONLY)은 이 화면을 열 수 없다(지금과 같음, 홈 흐림 A-46).

## 8. 오류·경계

| 상황 | 처리 |
|---|---|
| 역할 편집으로 100명 영향 | 한 트랜잭션. 겸임 위반 검사는 영향 사용자 전원을 한 번에 읽어 메모리에서 계산(사용자 수십 명 규모라 충분) |
| 같은 역할을 두 관리자가 동시에 편집 | `expected_version` 불일치 → 409 |
| DENY가 역할에 없는 기능을 가리킴 | 저장은 허용(미래에 역할이 그 기능을 얻어도 막힘). 화면에는 "역할에 없는 권한을 뺌" 표시 없음(단순 유지) |
| 프로젝트 삭제 | `revoke_scope`가 `RoleAssignment`·`PermissionGrant` 둘 다 지운다 |
| 사용자 비활성화 | 지정·Custom은 남기고 `_active_grants`가 빈 집합(규칙 10) |
| 역할에 범위 밖 기능 | 422 "이 역할의 범위에서 쓸 수 없는 기능입니다." |

## 9. 시험

**서버(pytest)**
- 권한 계산: 역할만 / 역할+ALLOW / 역할−DENY / DENY가 ALLOW도 막음 / 비활성 사용자 빈 집합.
- 역할 편집 즉시 반영: Author에 기능 추가 → 지정된 사용자 `authorize` 통과, `authz_epoch` 증가, `role.changed` 기록.
- 겸임 위반 3경로(역할 편집·역할 지정·Custom) 각각 422와 메시지.
- 위임: 프로젝트 `permissions.manage`만 가진 사람이 역할 편집 403, 자기에게 없는 기능이 든 역할 지정 403, 시스템 Manager는 전부 허용.
- 기본 열람 회수: `DEFAULT_USER` 역할 + `notes.read` DENY → 노트 목록 빈 결과.
- 이관: 구 `PermissionGrant`만 있는 DB에서 0004 적용 → 역할 4개, 전원 `DEFAULT_USER`, 회수 상태 DENY 보존, 나머지 ALLOW 유지, epoch 증가(`test_upgrade.sh`에 구버전 fixture 추가).
- 삭제된 구 API 경로 404.

**e2e(Playwright)**
- Manager: 사용자 고르기 → CHEM-01 Author 지정 → 미리보기에 추가 목록 → 저장 → 그 사용자로 로그인해 홈 `노트 쓰기` 타일이 흐리지 않고 노트 작성 가능.
- Custom DENY: Approver에게 `comments.write` 빼기 → 의견 작성 403.
- 역할 편집: Author 역할에서 `notes.amend` 빼기 → 다른 Author 사용자의 요약 열에서 사라짐.
- 겸임 위반 메시지: Author인 사용자에게 Custom으로 `notes.review` 켜고 저장 → 422 문구 표시.
- 기존 권한 e2e(`permissions.spec.ts` 등)는 새 화면 구조로 옮긴다.

## 10. 문서 갱신(구현 PR에서 함께)

결정 기록 A-49(이 설계의 확정 항목 §2), D-26(저장 구조·계산 §4~5), API·권한 §2(설명 열)·§3(엔드포인트), 데이터 모델(새 표 3개 + `effect`), 기능 명세 SC-09, 추적표(FR-003/FR-006 ↔ T28 ↔ AT-086~), 인수 시험 AT-086~, CHANGELOG. 홈 런처 설계 4장은 변경 없음(실제 권한 기준이라 그대로).
