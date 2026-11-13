# T36 A-56 나머지 삭제 정리 구현 명세

> 설계 제안 · 갱신: 2026-11-13 · 관련: [결정 기록 A-56·A-89·A-101~A-105·D-41·A-52·A-65~A-67·D-26·D-29·D-34·D-35·D-08·D-09·A-21·D-20·O-44](../decisions/decision-log.md), [기획안 구현 계획 §4·§8.2](../plans/sketch-pages-plan.md), [T35 명세](t35-minimal-permissions-spec.md), [T29 명세](t29-formulation-page-spec.md), [API·권한](api-and-permissions.md), [데이터 모델](data-model.md), [추적표](../plans/traceability.md), [인수 시험](../testing/acceptance-and-operations.md)

백엔드 개발자와 프론트엔드 개발자가 **병렬로** 작업하기 위한 작업 지시서다. 둘 사이의 계약은 5장(API 계약)이다. 코드 식별자는 영문 그대로 쓴다. 무엇을 지울지는 A-56·A-89로 **확정**돼 있고, 이 문서는 그것을 코드 단위로 옮긴 **설계 제안**(D-41)이다. 책임자 판단이 필요한 것은 10장(O-56~O-60)에 임시 기준과 함께 적었다. 줄 번호는 2026-11-13 `feat/t36-a56-cleanup` 기준이다.

## 0. 작업 분담과 파일 범위 (모듈 경계)

| 담당 | 건드리는 범위 | 건드리지 않는 범위 |
|---|---|---|
| 백엔드 | `backend/apps/reviews/services.py`, `backend/apps/notes/{submission,services,clipboard,api,contracts}.py`, `backend/apps/accounts/{services,api}.py`, `backend/apps/core/errors.py`, `backend/apps/authorization/{policy,mode_policy,models}.py`, `backend/apps/projects/{models,services}.py`, `backend/apps/exports/{models,services,api,packager}.py`, `backend/apps/catalog/{models,services,numbering,experiments,api}.py`, `backend/apps/imports/{table,insert}.py`, `backend/apps/templates/{models,services,api}.py`, `backend/apps/assets/{models,services,contracts,api}.py`, `backend/apps/search/{models,indexing}.py`, `backend/apps/audit/queries.py`, `backend/apps/analytics/comparisons.py`, `backend/apps/operations/backup.py`, `backend/apps/operations/management/commands/seed_synthetic.py`, 3장의 새 마이그레이션 7개, `backend/tests/**`, `ops/restore/{test_upgrade.sh,read_check.py}` | `reviews/models.py`·`notes/models.py`·`accounts/models.py`(서명·체크포인트·재인증 이벤트 테이블은 **그대로**), `ops/restore/fingerprint.py`(지문 정의를 바꾸면 호환 시험의 뜻이 없어진다), `measurements/**`, `comments/**`, `notifications/**`, 이미 적용된 옛 마이그레이션 |
| 프론트엔드 | `frontend/src/features/reviews/{SubmitDialog,ReviewInbox}.tsx`·`api.ts`, `features/history/NoteHistoryPage.tsx`, `features/clipboard/copy.ts`, `features/search/SearchPage.tsx`, `features/projects/{api.ts,ProjectsPage.tsx}`, `features/catalog/CatalogPage.tsx`, `features/templates/TemplatesPage.tsx`, `features/assets/AssetsPanel.tsx`, `features/formulation-table/api.ts`(`Material` 타입의 `collection_id`), `features/exports/ExportPanel.tsx`(`mode`를 보내거나 읽는 줄이 있으면), 실험 첨부 올리기 호출부(7장 ⑧), `frontend/tests/e2e/**` | 배합표·실험·보고서 편집·비교 표·작업 공간 화면의 그 밖의 부분(끝점·ID가 그대로다) |
| 공통(마지막에 한 사람) | 9장 문서 갱신, `CHANGELOG.md` | — |

병렬 작업 중 프론트는 5장의 JSON 모양을 Playwright `route`로 스텁한다. 서버는 없어진 요청 필드(`auth_event_id`·`statement_version`·`collection_id`·`mode`)를 **읽지 않고 무시**하므로(422 아님) 1~4단계는 어느 쪽이 먼저 병합돼도 깨지지 않는다. 5단계(자료 묶음)만 응답 모양이 바뀌어 **두 쪽을 함께** 병합한다.

## 1. 목표·범위·범위 밖

**목표.** A-89가 정한 다섯 가지를 한 작업·한 번의 마이그레이션 묶음으로 없앤다: ① 제출·승인 때 내부 전자서명과 재인증 ② 초안 체크포인트(자동저장은 유지) ③ 이미지·텍스트 복사의 "한 번에 노트 하나" 제한 ④ 프로젝트 `CLOSED` 상태 ⑤ 자료 묶음 `Collection`·`ProjectMembership`·`ExportJob.mode` 스키마. 이미 쌓인 서명·체크포인트 행은 지우지 않고 읽기 전용으로 남긴다(규칙 5·10).

**범위 밖 — 하지 않는 것.**

- `InternalAttestation`·`DraftCheckpoint`·`AuthenticationEvent` 테이블 삭제(기록 보존이 확정 사항이다). → A-105(2026-11-13)로 `InternalAttestation`·`DraftCheckpoint`는 삭제했다(`AuthenticationEvent`는 유지, 13장).
- `MeasurementResult.metric_name`·`unit` 스냅샷 열 삭제. D-37 ⑥이 "T36"을 가리키지만 A-89의 다섯 가지에 없고, 옛 `POST /measurement-results` 경로와 복원 보정(`_upgrade_legacy_measurements`)이 이 열을 읽는다. **남긴다**(D-41 ⑪).
- `NoteWorkingCopy.primary_*` 6열·`NoteCounter`(D-38 ⑧, 옛 노트 읽기용).
- 원료·문서에 `created_by` 추가(D-26의 "그때 재검토"): 재검토 결과 **추가하지 않는다**. 지금도 등록·로트 추가는 로그인 사용자 누구나이고 규칙이 바뀌지 않는다.
- 새 화면·새 런처 타일, 페이징·정렬 같은 새 기능. 묶음 선택이 사라진 자리에 목록 상한과 검색어 하나만 둔다(5.6).

## 2. 인벤토리 (항목 → 파일·심볼 → 처리)

처리 값: **삭제** / **읽기 전용 보존** / **이관**(값·모양을 바꿔 옮김) / **수정**.

### 2.1 전자서명·재인증

> A-105(2026-11-13): 아래 표에서 `InternalAttestation` 테이블의 "읽기 전용 보존"과 "옛 서명 읽기"의 "보존(코드 유지)"은 삭제로 바뀌었다. `AuthenticationEvent`는 유지. 13장 참고.

| 대상 | 파일·심볼 | 처리 |
|---|---|---|
| 제출 때 재인증 검사·작성자 서명 생성 | `notes/submission.py:5`(import), `:131-133`(`statement_version` 검사·`verify_reauth`), `:153-156`(`InternalAttestation.objects.create(kind="AUTHOR_SUBMIT")`), `:167` payload의 `"s"` | 삭제 (O-56 임시 기준. "승인 때만"으로 답이 나오면 이 행은 그대로 둔다) |
| 승인 때 재인증 검사·검토 서명 생성 | `reviews/services.py:4`, `:74`(`verify_reauth`), `:87-90`(`kind="REVIEW_APPROVE"`), `:51-52`의 `statement`·`statement_version` 응답 키 | 삭제. `ReviewDecision` 생성(`:85`)·감사기록 `review.approved`(`:100-101`)·자기 승인 금지(`:63-64`)는 **그대로** |
| 재인증 서비스·끝점 | `accounts/services.py:68-101`(`REAUTH_WINDOW`·`reauthenticate`·`verify_reauth`), `accounts/api.py:75-77,152`, `core/errors.py:28-29`(`ReauthRequiredError`), `authorization/mode_policy.py:16`의 `reauthenticate` 토막 | 삭제 |
| 입력 계약 | `notes/contracts.py`의 `SubmitInput.auth_event_id`·`statement_version`, `reviews/contracts.py`의 `ReviewDecisionInput.auth_event_id` | 삭제(요청에 있어도 읽지 않음). `STATEMENTS` 사전은 **남긴다** — 옛 서명의 문구 해석용 |
| 모델·테이블 `reviews.InternalAttestation`, `accounts.AuthenticationEvent` | `reviews/models.py:31-42`, `accounts/models.py:50-`  | 읽기 전용 보존. 스키마 변경 없음, 새 행 없음. `ImmutableModel`이라 수정·삭제는 이미 막혀 있다 |
| 옛 서명 읽기 | `notes/submission.py:234-238`(`_revision_view.attestations`), `exports/packager.py:34-37,69-71,97-101`, `operations/backup.py:46-51,318-334`(`attestations_bound_to_revision_hash`), `ops/restore/fingerprint.py`, `ops/restore/read_check.py:25,30` | 보존(코드 유지). 새 개정본은 빈 목록. 내보내기 Markdown의 `## 내부 확인 서명` 절은 목록이 있을 때만 쓴다 |
| 새 개정본에서 "누가·언제 승인했나" 표시 | `_revision_view`에 `decisions` 추가(5.1), `packager._markdown`에 `## 검토 결정` 절 | 수정(추가). 출처는 불변 `ReviewDecision` |
| 시드 | `operations/management/commands/seed_synthetic.py:14,63,66` | 수정(재인증 호출 삭제) |
| UI | `SubmitDialog.tsx:4,12,25,29-30,43,53,64,67`, `ReviewInbox.tsx:4,12,33,35,39,75-78`, `reviews/api.ts:64-66,71,74`, `NoteHistoryPage.tsx:26,102-110` | 7장 |

### 2.2 초안 체크포인트

> A-105(2026-11-13): 아래 표의 `notes.DraftCheckpoint` "읽기 전용 보존"은 삭제로 바뀌었다(O-59 해소). 13장 참고.

| 대상 | 파일·심볼 | 처리 |
|---|---|---|
| 저장마다 체크포인트 생성 | `notes/services.py:391-409` `_commit_version`의 `DraftCheckpoint.objects.create(...)`(`:402-406`)·`restored_from` 인자·`note.checkpoint_restored` 분기(`:407`) | 삭제. 비교 후 갱신(`:400-401`)·감사기록 `note.draft_saved`·`index_draft`는 그대로(자동저장·충돌 방지 유지) |
| 목록·복원 | `notes/services.py:416-446`(`list_checkpoints`·`restore_checkpoint`), `notes/api.py:60-67,203-204` | 삭제 |
| `snapshot_of`(`:383-388`), `DraftVersionConflict`(`:412-413`) | 복사(`clipboard.py:14,43`)·제출(`submission.py`)이 쓴다 | 유지(주석의 "체크포인트" 문구만 고침) |
| 모델·테이블 `notes.DraftCheckpoint` | `notes/models.py:130-148`, `notes/migrations/0002` | 읽기 전용 보존. 새 행 없음. 화면·API는 두지 않는다(O-59 임시 기준). 백업 세트에는 계속 들어간다 |
| UI | `frontend/src`에 체크포인트 화면·호출이 **없다**(검색 0건) | 프론트 변경 없음. 계획표의 "체크포인트 버튼 제거"는 대상이 없다 |

### 2.3 복사 한 노트 제한

| 대상 | 파일·심볼 | 처리 |
|---|---|---|
| 서버 제한 | `notes/clipboard.py:52-53`(`len(ids) != 1` → 422), 모듈 독스트링 `:3` | 수정: 1~20개 허용(5.3). 노트마다 독립 처리(규칙 9)·노트마다 감사기록 `note.copied_out`·원본 바이트 미포함·검토 전용 세션 거부(`:47`)는 그대로 |
| 클라이언트 | `clipboard/copy.ts:3,11-20`, `NoteHistoryPage.tsx:95`의 안내 문장, `SearchPage.tsx:106-113` | 7장 |
| 호환 점검 스크립트 | `ops/restore/read_check.py:31-33`(`copied["text"]`) | 수정: `copied["items"][0]["text"]` |

### 2.4 프로젝트 `CLOSED`·`ProjectMembership`·`ExportJob.mode`

| 대상 | 파일·심볼 | 처리 |
|---|---|---|
| 상태 값 | `projects/models.py:20`(`STATUSES`), `:38`(CHECK `project_status`), `projects/services.py:16-20`(`TRANSITIONS`), `:146`의 "종료·보관" 문구 | 수정: `ACTIVE`/`ARCHIVED` 둘. `TRANSITIONS = {"ACTIVE": {"ARCHIVED"}, "ARCHIVED": {"ACTIVE"}}` |
| 기존 `CLOSED` 행 | `projects.Project.status` | 이관(3.3, A-102) |
| `status != "ACTIVE"` 가드들 | `catalog/services.py:79`, `notes/submission.py:182`, `reviews/services.py:72` 등 | 변경 없음(값 둘로도 뜻이 같다) |
| `ProjectMembership` | `projects/models.py:42-50` | 삭제(모델·테이블). 끝점·서비스는 T35에서 이미 없음. 참여자 변경 감사기록은 남는다 |
| `ExportJob.mode` | `exports/models.py:15`, `exports/services.py:45-46,63,81`, `exports/api.py:21`, `exports/packager.py:117`(매니페스트 `mode`), 계약 `ExportInput.mode` | 삭제(열·입력·응답·매니페스트 키) |
| UI | `projects/api.ts:3,27`, `ProjectsPage.tsx:5-9` | 7장 |

### 2.5 자료 묶음 `Collection`

`Collection`은 죽은 모델이 아니다. 지금 여섯 군데가 FK로 가리키고, 그중 배합표(T29)는 `Collection` 행 그 자체다.

| 가리키는 쪽 | 파일 | 처리 |
|---|---|---|
| `Formulation.collection` (배합표의 행) | `catalog/models.py:104,113-114,120-121` | 이관: 필드 이름 `table`, NULL 허용. 배합표가 아닌 묶음에 있던 배합은 `table = NULL`(읽기 전용, O-58) |
| `Material.collection` | `catalog/models.py:75,83` | 삭제. `UNIQUE(collection, code)` → `UNIQUE(code)`(이름 `uniq_material_code` 유지), 겹치는 코드는 O-60 규칙 |
| `SourceDocument.collection` | `catalog/models.py:160` | 삭제 |
| `Template.collection` | `templates/models.py:13,20` | 삭제. `one_default_template`는 연구실에 하나(`UniqueConstraint(fields=["is_default"], condition=Q(is_default=True))`) |
| `Asset.collection`, `UploadSession.collection` | `assets/models.py:19,35` | 삭제. `Asset.for_experiment`(불리언, 기본 False) 추가 — `실험 첨부` 묶음이 하던 "제출 전 숨김" 표시(A-77)를 대신한다 |
| `SearchDocument.collection_id` | `search/models.py:15`, `search/indexing.py:89` | 삭제(색인은 파생 데이터, 다시 만들 수 있다) |
| `Collection` 자체 | `catalog/models.py:15-38` | **이름 바꾸기** `FormulationTable`(4장). `scope`·`owner_user`·`is_formulation_table`·CHECK `collection_scope_shape` 삭제, `project` NOT NULL. `table_columns`·`table_unit`·`table_role`·`table_code`·`table_position`·`name`은 이름 그대로 |

| 코드 | 위치 | 처리 |
|---|---|---|
| 묶음 끝점·서비스 | `catalog/services.py:56-67`(`_collection`·`_plain_collection`), `:90-118`(`create_collection`·`list_collections`), `catalog/api.py:158` | 삭제 |
| 권한 대상 계산 | `catalog/services.py:33-35` `_coll_target`, `assets/services.py:46-47` `_coll_ref`, `templates/services.py:22-25` | 수정: 배합표는 `ResourceRef("project", table.project_id)`, 원료·문서·템플릿·원본은 `SYSTEM`. `ResourceRef("collection", …)`은 더 만들지 않는다 |
| 원료·로트·문서 | `catalog/services.py:124-158,165,183,194,292-349,369-374` | 수정: `collection_id` 입력·필터·응답 키 삭제, `authorize(..., SYSTEM)` |
| 묶음 배합 등록·목록 | `catalog/services.py:214-230`(`register_formulation`·`list_formulations`), `catalog/api.py:176` | 등록 삭제. 목록은 `table IS NULL`인 옛 배합만 돌려준다(5.6, O-58) |
| 배합 버전 추가 | `catalog/services.py:236-252` | 수정: `f.table_id is None`이면 409(읽기 전용). `:251-252`의 "다른 묶음 원료" 검사 삭제 |
| 배합표 | `imports/table.py`(21곳), `imports/insert.py:72,76`, `catalog/numbering.py:59-105`, `catalog/experiments.py:116-129,380-445,574-584`, `analytics/comparisons.py:139,205-206` | 수정(기계적 치환): `Collection` → `FormulationTable`, `collection` → `table`, `is_formulation_table=True` 조건 삭제. `experiments.py:128-129`·`comparisons.py:205-206`은 `table`이 NULL인 옛 배합에서 `table_id`·`table_code`·`table_name`·`project_code`를 `None`/`""`로 |
| `Formulation.save`의 `seq` 범위 | `catalog/models.py:117-124` | 수정: `table`이 있으면 그 프로젝트의 모든 표, 없으면 건드리지 않음(새 행이 생기지 않는다) |
| 배합표 소유자 | `catalog/services.py:45-53` `table_owner`·`formulation_owner` | 유지. 감사기록을 `resource_id`로만 찾으므로 ID가 그대로면 소유자도 그대로다. `formulation_owner`는 `table`이 NULL이면 `None` |
| 실험 첨부 묶음 | `catalog/experiments.py:32,596-597`(`ATTACHMENT_COLLECTION` 찾기·만들기), `assets/services.py:140-148` `hidden_versions` | 수정: 묶음 대신 `Asset.for_experiment=True`. `hidden_versions`는 `asset__for_experiment=True` 조건 |
| 원본 목록·올리기 | `assets/services.py:62-75,101,155,166-179`, `assets/contracts.py:8`, `assets/api.py:25,31` | 수정(5.6) |
| 템플릿 | `templates/services.py:67-77,114-139`, `templates/api.py:14` | 수정(5.6). 기본 지정은 Manager(`permissions.manage`) |
| 감사 조회 | `audit/queries.py:16,28` | 수정: `FormulationTable.objects.filter(project_id=…)` |
| 규칙표 | `authorization/policy.py:7,38-40,56` | 수정: `_collection_rule` → `_catalog_rule`(판정 동일), `POLICY_VERSION = "2026-11-13.1"`. action 목록은 그대로 |
| grant 범위 | `authorization/models.py:13,23-24`(`grant_scope_shape`의 `COLLECTION`) | 수정: `COLLECTION` 범위 삭제(행은 T35 `0004_roles`에서 이미 0건) |
| 시드·시험 설비 | `seed_synthetic.py:18,49`, `backend/tests/conftest.py` | 수정 |
| UI | `CatalogPage.tsx:6,14,65-126`, `TemplatesPage.tsx:6,15,24-26,53,85`, `AssetsPanel.tsx:21-53`, `formulation-table/api.ts:26` | 7장 |

## 3. 마이그레이션 계획

### 3.1 파일과 순서

| # | 마이그레이션 | 의존 | 내용 | 되돌림 |
|---|---|---|---|---|
| 1 | `templates/0002_lab_common` | `templates/0001`, `catalog/0007` | ① `one_default_template` 제거 ② 데이터: 기본 템플릿 고르기(3.2 ③) ③ `Template.collection` 삭제 ④ 새 `one_default_template` | 불가(묶음 소속을 버린다) |
| 2 | `assets/0002_drop_collection` | `assets/0001`, `catalog/0007` | ① `Asset.for_experiment` 추가 ② 데이터: `scope="LAB"`·`name="실험 첨부"` 묶음의 Asset → True ③ `Asset.collection`·`UploadSession.collection` 삭제 | 불가 |
| 3 | `search/0002_drop_collection_id` | `search/0001` | `SearchDocument.collection_id` 삭제 | 가능 |
| 4 | `catalog/0008_formulation_table` | 1·2, `catalog/0007` | 3.2 | **불가** |
| 5 | `projects/0004_two_states` | `projects/0003`, `reviews/0001`, `notes/0005`, `audit/0001` | ① 데이터: `CLOSED` 이관(3.3) ② CHECK `project_status` 교체 ③ `DeleteModel("ProjectMembership")` | 불가(`CLOSED` 값·참여자 행을 버린다) |
| 6 | `exports/0003_drop_mode` | `exports/0002` | `ExportJob.mode` 삭제 | 가능(기본값 `GENERAL`로 되살아남) |
| 7 | `authorization/0005_drop_collection_scope` | `authorization/0004` | `scope_type="COLLECTION"` 행 삭제(0건 예상) 후 `grant_scope_shape`에서 `COLLECTION` 제거, `User.authz_epoch` +1(정책 버전 변경) | 불가(실질 영향 없음) |

`reviews`·`notes`·`accounts`에는 **마이그레이션이 없다**(서명·체크포인트·재인증 이벤트 테이블은 그대로).

4·5가 되돌릴 수 없으므로 적용 전 백업이 필수다(T35 `0004_roles`와 같은 판단, 출시 전·합성 데이터). 운영 절차 문서에 한 줄 넣는다(9장).

### 3.2 `catalog/0008_formulation_table` 단계 (순서 고정)

1. **원료 코드 정리(O-60).** `Material`을 `code` 기준으로 묶어 둘 이상이면 `id` 오름차순 첫 행만 두고 나머지의 `code`를 `{code} ({옛 묶음 이름})`으로 바꾼다. 그래도 겹치면 `{code} (2)`, `(3)`…. 100자를 넘으면 앞쪽을 자른다. 바꾼 행마다 `AuditEvent`(행위자 없음, action `material.code_deduplicated`, `before_ref` 옛 코드, `after_ref` 새 코드)를 남기고 건수를 출력한다. 개정본 스냅샷·`FormulationVersion.frozen_metadata`의 코드 글자는 고치지 않는다(불변, 원료는 ID로 따라간다).
2. `Formulation.collection`을 NULL 허용으로 바꾸고, `collection.is_formulation_table = False`인 배합의 `collection`을 NULL로 한다. 배합·버전·구성 행은 지우지 않는다(실험 차시·노트가 `FormulationVersion`을 PROTECT로 가리킨다).
3. `Material.collection`·`SourceDocument.collection` 삭제(`uniq_material_code` 제거 → 열 삭제 → `UNIQUE(code)` 추가).
4. `Collection.objects.filter(is_formulation_table=False).delete()` — 1·2·3과 마이그레이션 1·2 뒤라 가리키는 행이 없다. 남으면 `ProtectedError`로 **실패**시킨다(조용히 넘기지 않는다).
5. CHECK `collection_scope_shape` 제거, `scope`·`owner_user`·`is_formulation_table` 삭제, `project`를 NOT NULL로.
6. `RenameModel("Collection", "FormulationTable")`, `RenameField("Formulation", "collection", "table")`. 행 ID·`Formulation`의 FK 값이 그대로다. `uniq_formulation_code`·`uniq_formulation_code_key`는 필드 이름만 따라 바뀐다.

`RunPython`은 모두 `reverse_code=noop`이 아니라 **되돌림 없음**(reverse 미지정)으로 둔다. SQLite는 표를 다시 만들고 PostgreSQL은 `ALTER`라 두 DB 모두에서 돌려 본다(8장).

### 3.3 `CLOSED` 이관 (A-102)

`CLOSED` 프로젝트마다: 모두 `ARCHIVED`(A-102, 열린 검토가 걸린 프로젝트는 Manager가 복원해야 처리). `row_version` +1, `AuditEvent`(행위자 없음, `project.lifecycle_changed`, `before_ref="CLOSED"`, `after_ref` 새 값, `reason="T36: CLOSED 상태 삭제(A-89)"`). `ACTIVE`로 간 프로젝트 코드를 출력한다(Manager가 검토가 끝난 뒤 보관).

### 3.4 구버전 백업 복원 경로 (`operations/backup.py`)

> **A-105(2026-11-13): 이 절의 복원 변환은 삭제됐다.** 스키마가 다른 백업은 변환하지 않고 거부한다. 13장 참고.

`restore_backup`(`:301`)은 옛 `db.json` 레코드를 지금 모델로 그대로 읽으므로 변환이 하나 더 필요하다. `_upgrade_legacy_collections(records)`를 변환 사슬 **맨 앞**에 넣는다. `catalog.collection` 레코드가 하나라도 있으면 옛 세트로 본다.

| 옛 레코드 | 변환 |
|---|---|
| `catalog.collection` (`is_formulation_table` 참) | `model`을 `catalog.formulationtable`로, `scope`·`owner_user`·`is_formulation_table` 필드 제거. `pk` 유지 |
| `catalog.collection` (그 밖) | 버린다 |
| `catalog.formulation` | `collection` → `table`(배합표가 아니던 묶음이면 `None`) |
| `catalog.material` | `collection` 제거, 3.2 1단계와 **같은 규칙**으로 코드 정리 |
| `catalog.sourcedocument`, `templates.template`, `assets.asset`, `assets.uploadsession`(세트에 있으면) | `collection` 제거. 템플릿은 3.2 ③ 규칙, Asset은 `for_experiment` 채움 |
| `projects.projectmembership` | 버린다 |
| `projects.project` (`status="CLOSED"`) | 3.3과 같은 규칙(세트 안의 `reviews.reviewrequest`·`notes.noterevision`·`notes.note`로 판정) |
| `exports.exportjob` | `mode` 제거 |
| `authorization.permissiongrant` (`scope_type="COLLECTION"`) | 버린다 |
| `reviews.internalattestation`, `accounts.authenticationevent`, `notes.draftcheckpoint` | **그대로** 복원 |

**3.2 ③ 기본 템플릿 규칙(마이그레이션 1과 복원 변환 공통):** `LAB` 묶음에 기본 템플릿이 있으면 그중 `id`가 가장 작은 하나만 기본으로 남기고, 없으면 기본 템플릿이 없는 상태로 둔다. 개인·프로젝트 묶음의 기본 지정은 내린다(Manager가 다시 고른다).

마이그레이션과 복원 변환이 같은 규칙을 두 번 구현한다(T30·T31·T32와 같은 구조). 어긋나면 `test_upgrade.sh`의 2A·2B 단언이 잡는다.

### 3.5 `ops/restore/test_upgrade.sh`에 미치는 영향

> **A-105(2026-11-13): `test_upgrade.sh`·`fingerprint.py`·`read_check.py`·`t36_check.py`는 삭제됐다.** 13장 참고.

- **깨지는 줄:** `:57`(`from apps.catalog.models import Collection as C` — 새 코드에 없음) → `FormulationTable`로, 조건에서 `is_formulation_table=True` 삭제.
- **그대로 통과해야 하는 것:** `:61`·`:73`의 지문 비교(개정본·**서명**·검토 결정), `read_check.py` 전체(서명 해시·내보내기 Markdown의 옛 서명 포함), `:55`(Manager 행), `:56`·`:58`·`:59`·`:69~71`.
- **이미 있는 합성 데이터가 새 경로를 지난다:** `:33-36`의 `drill` 묶음은 배합표가 **아닌** PROJECT 묶음이고 그 배합 버전을 옛 실험 `0077`의 차시가 쓴다 → 3.2 2단계(`table = NULL`)의 실제 사례다.
- **구버전 쪽에 더할 합성 데이터**(`:28-47` 블록, `OLD_REF` 모델에 있는 필드만 쓴다): `CLOSED` 프로젝트 1개, `ProjectMembership` 1행, 서로 다른 묶음에 같은 `code`의 `Material` 2개, 기본 템플릿이 있는 PERSONAL 묶음 1개.
- **더할 단언(2A·2B 둘 다):** ① `Formulation(code="DRILL-F1").table_id is None`이고 `ExecutionFormulation`이 그 버전을 여전히 가리킴 ② 배합표 ID 집합이 구버전의 `is_formulation_table=True` 묶음 ID 집합과 같음(구버전에서 뽑아 파일로 넘긴다) ③ `CLOSED` 프로젝트 0건, 이관 결과가 3.3과 같음 ④ 같은 코드 원료가 둘 다 남고 코드가 서로 다름 ⑤ `InternalAttestation`·`DraftCheckpoint` 행 수가 구버전과 같음 ⑥ `AssetVersion` 수가 같음.
- `OLD_REF`는 바꾸지 않는다.

## 4. 핵심 설계 판단 — `Collection`을 어떻게 없애나 (D-41 ①)

| 안 | 내용 | 판단 |
|---|---|---|
| (a) 새 `FormulationTable` 모델을 만들고 행을 복사한 뒤 `Collection` 삭제 | ID를 맞춰 복사하고 `Formulation`의 FK를 옮겨 단다 | 같은 결과를 더 많은 단계로 얻는다. FK 재연결 중 한 번 어긋나면 배합이 표를 잃는다 |
| **(a′) 제자리 이름 바꾸기 — 채택** | 배합표가 아닌 묶음과 묶음 전용 열을 걷어 낸 뒤 `RenameModel` | 배합표 행 ID·`Formulation` FK 값·URL(`/formulation-tables/{tid}`)·감사기록의 `resource_id`·`frozen_metadata.source.copied_from`·노트 삽입 표의 출처가 **손대지 않아도** 그대로다 |
| (b) 테이블은 두고 묶음 종류·열만 삭제 | 모델 이름 `Collection` 유지 | 코드 변경은 가장 적지만 A-89 "자료 묶음 스키마 삭제"를 채우지 못한다. 원료·템플릿·원본의 `collection` FK가 남으면 묶음 선택 UI도 남는다 |
| (c) 이번에는 UI만 지우고 스키마는 다음 작업 | — | D-29가 미뤄 둔 것을 한 번 더 미룬다. 구버전 호환 시험을 두 번 돌리게 된다 |

**(a′)의 근거와 한계.**

- 배합표는 묶음이 아니라 "프로젝트의 표"라는 독립된 개념이고(A-65~A-67, D-35), 지금 `Collection` 열 가운데 살아 있는 것은 전부 `table_*`와 `project`·`name`이다. 이름만 바로잡으면 된다.
- 옛 감사기록은 `resource_type="collection"`으로 남는다(추가 전용, 고치지 않는다). 새 기록은 `"formulation_table"`로 쓴다. 소유자 판정 `creator_of`는 action과 `resource_id`만 보므로 영향이 없다.
- 열 이름 `table_columns` 등은 바꾸지 않는다. 이름을 다듬으면 `imports/table.py`와 저장된 JSON 키 문서까지 번진다.
- **위험이 큰 곳은 배합표가 아니라 나머지 다섯 FK다.** 원료·문서·템플릿·원본을 "연구실 공통 하나"로 합치면 유일 제약(원료 코드, 기본 템플릿)이 충돌할 수 있고, 배합표가 아닌 묶음에 등록된 배합이 갈 곳이 없다. 이 세 가지를 3.2 ①·③과 `table = NULL`로 풀었고, 앞의 둘은 책임자 판단이 필요해 O-58·O-60으로 올렸다.
- 전체 삭제가 **과하게 위험하지는 않다**고 본다: 출시 전이고 합성 데이터뿐이며, 호환 시험에 이미 "배합표 아닌 묶음의 배합" 사례가 들어 있다. 다만 코드 변경량은 다섯 항목 중 가장 크다(백엔드 약 180곳, 시험 파일 약 30개, e2e 5개). 그래서 구현 순서에서 **맨 뒤**에 두고 커밋을 나눈다(6장). 5단계가 호환 시험을 통과하지 못하면 1~4단계만 먼저 내보낼 수 있다 — 그 경우 A-89의 "한 번에"가 깨지므로 책임자에게 묻는다.

## 5. API 계약

공통 규약·오류 봉투는 [API 문서 §1](api-and-permissions.md)과 같다. 모든 경로는 `/api/v1` 아래.

### 5.1 제출·검토 (서명·재인증 없음)

| 끝점 | 바뀌는 점 |
|---|---|
| `POST /auth/reauthenticate` | **삭제**(404). 오류 코드 `REAUTH_REQUIRED`도 없어진다 |
| `POST /notes/{id}/submit` | 본문 `{"expected_draft_version": int, "reviewer_id": uuid}`. `auth_event_id`·`statement_version`은 읽지 않는다. 그 밖의 검사·응답 그대로 |
| `POST /reviews/{id}/decision` | 본문 `{"expected_review_version", "target_revision_id", "decision", "reason"}`. `auth_event_id`는 읽지 않는다. 자기 승인 403·버전 409·보관 프로젝트 409 그대로 |
| `GET /reviews/{id}` | 응답에서 `statement`·`statement_version` 삭제 |
| `GET /notes/{id}/revisions`, `GET /notes/{id}/revisions/{rid}` | `attestations`는 **유지**(옛 개정본은 기존 값, 새 개정본은 `[]`). `decisions` 추가 |

```json
"decisions": [
  {"decision": "APPROVE", "actor_id": "22222222-2222-4222-8222-222222222222",
   "actor_name": "검토자", "at": "2026-11-13T09:12:00+09:00", "reason": ""}
]
```

`decisions`는 그 개정본 검토 요청의 `ReviewDecision`을 `at` 순으로. `actor_name`은 **지금** 표시명이다(`ReviewDecision`에 이름 스냅샷이 없다. 옛 서명의 `actor_name`은 당시 이름 그대로). 제출자·제출 시각은 기존 `submitted_by`·`submitted_at`·`snapshot.submitted_by.display_name`을 쓴다.

내보내기 패키지: 개정본 JSON에 `decisions` 키 추가, `attestations` 키 유지. Markdown은 `## 검토 결정` 절을 쓰고 `## 내부 확인 서명` 절은 서명이 있을 때만 쓴다.

### 5.2 체크포인트

`GET /notes/{id}/checkpoints`, `POST /notes/{id}/restore-checkpoint` **삭제**(404). `PATCH` 초안 저장의 요청·응답·ETag·409는 그대로다.

### 5.3 복사 `POST /notes/clipboard`

요청 `{"note_ids": [uuid, …], "format": "TEXT" | "IMAGE", "revision_id": uuid | null}`.

```json
{"data": {"format": "TEXT",
  "items": [{"note_id": "…", "revision_no": 2, "lines": ["…"], "text": "…", "link": "#/notes/…/revisions/…"}],
  "skipped": ["33333333-3333-4333-8333-333333333333"]}, "meta": {}}
```

| 상황 | 결과 |
|---|---|
| `note_ids`가 목록이 아님·빈 목록·20개 초과·중복 | 422 `VALIDATION_FAILED` `{"note_ids": "한 번에 1~20개까지 복사할 수 있습니다."}` |
| `revision_id`가 있는데 노트가 둘 이상 | 422 `{"revision_id": "개정본 지정은 노트 하나일 때만 됩니다."}` |
| 일부 노트가 없거나 볼 수 없음 | 그 ID는 `skipped`에, 나머지는 `items`에(요청 순서). 감사기록은 `items`의 노트마다 한 건 |
| 볼 수 있는 노트가 하나도 없음 | 404 `RESOURCE_NOT_FOUND`(노트 하나일 때의 지금 동작과 같다) |
| 검토 전용 세션 | 403 `MODE_RESTRICTED`(그대로) |

상한 20은 설계 제안이다(이미지 한 장에 그릴 수 있는 분량·요청 한 번의 감사기록 수). `text`에는 링크 줄이 없고 클라이언트가 붙인다(지금과 같다).

### 5.4 프로젝트

- `status`는 `"ACTIVE" | "ARCHIVED"`.
- `POST /projects/{id}/lifecycle`의 `target_status: "CLOSED"` → 422 `{"target_status": "알 수 없는 상태입니다."}`(기존 문구). 전이는 `ACTIVE ↔ ARCHIVED`뿐, 열린 검토가 있으면 보관 409(그대로).

### 5.5 내보내기

`POST /exports` 본문의 `mode`는 읽지 않는다. `GET /exports/{id}` 응답과 패키지 매니페스트에서 `mode` 키 삭제. `restrictions`·`complete`는 T35 그대로.

### 5.6 자료실 (묶음 없음)

| 끝점 | 바뀌는 점 |
|---|---|
| `GET·POST /collections` | **삭제**(404) |
| `GET /materials` | `collection_id` 쿼리 삭제. `q` 있으면 지금처럼 최대 20건, 없으면 전체(코드 순). 응답 항목에서 `collection_id` 삭제 |
| `POST /materials`, `POST /source-documents` | `collection_id` 읽지 않음. 코드 중복 422 문구 `"이미 있는 원료 코드입니다."` |
| `GET /source-documents` | `collection_id` 쿼리 삭제, 전체 |
| `POST /formulations` | **삭제**(405 — 같은 경로의 GET이 남는다). 배합은 배합표 끝점으로만 만든다 |
| `GET /formulations` | `collection_id` 쿼리 삭제. **표가 없는 옛 배합만** 돌려준다(없으면 `[]`). O-58 |
| `POST /formulations/{id}/versions` | 표가 없는 옛 배합이면 409 `STATE_CONFLICT` `"옛 자료실 배합은 읽기 전용입니다. 배합표에서 새로 만드세요."` |
| `GET /templates` | `collection_id` 쿼리 삭제, 전체(이름 순) |
| `POST /templates` | `collection_id` 읽지 않음. 권한 `templates.manage` 대상 `SYSTEM`(새로 만들기는 로그인 전원 — 지금 LAB·PERSONAL 묶음과 같은 규칙) |
| `POST /templates/{id}/default` | Manager만(`permissions.manage`). 연구실에 기본 템플릿 하나 |
| 기본 템플릿 조회(`templates.services.default_template`을 부르는 끝점) | `collection_id` 인자 삭제 |
| `POST /assets/uploads` | 본문 `{"filename", "byte_size", "asset_id"?, "for_experiment"?: bool}`. `collection_id` 읽지 않음. `for_experiment`는 새 Asset을 만들 때만 뜻이 있고 기존 `asset_id`에 새 버전을 올릴 때는 무시(Asset의 값 유지) |
| `GET /assets` | `collection_id` 쿼리 삭제. `for_experiment=False`인 원본을 이름 순 최대 200건, `q`(이름 부분 일치) 선택. 숨김 규칙(`hidden_versions`)은 그대로 적용 |
| 실험 첨부 연결(`POST /experiments/{eid}/attachments`) | 붙이는 원본이 `for_experiment=True`가 아니면 422 — 지금 "실험 첨부 묶음의 원본만" 검사가 있다면 그 자리를 바꾸고, 없다면 **넣는다**(전원 공개 원본을 초안 실험에 붙여 숨김 규칙을 흐리는 경로 방지) |
| `/formulation-tables/**`, `/experiments/**`, `/comparisons/**` | 경로·ID·응답 모양 **변경 없음**. 표가 없는 옛 배합이 낀 항목만 `table_id`·`table_code`·`table_name`이 `null` |

`GET /me/capabilities`의 `policy_version`은 `"2026-11-13.1"`.

### 5.7 감사 이벤트

| action | 변화 |
|---|---|
| `auth.reauthenticated`, `note.checkpoint_restored`, `collection.created` | 더 남기지 않는다(옛 기록은 그대로 조회된다) |
| `formulation_table.created`·`updated`·`copied` 등 | `resource_type`이 `"collection"` → `"formulation_table"`(새 기록부터) |
| `material.code_deduplicated` | 신설(마이그레이션·복원 변환만 남김) |
| `project.lifecycle_changed` | 마이그레이션이 행위자 없이 남기는 건이 생긴다(3.3) |

## 6. 구현 순서

각 단계는 "실패하는 시험 → 실패 확인 → 최소 구현 → 회귀 → 커밋" 한 단위다. 백엔드(B)와 프론트(F)는 같은 번호끼리 짝이다.

| 단계 | 백엔드 | 프론트 | 병합 조건 |
|---|---|---|---|
| 1 | B1 서명·재인증 삭제, `decisions` 추가, 시드 수정 | F1 제출 창·검토함의 암호 입력·문구 삭제, 이력 화면의 `검토 결정`·옛 서명 표시, e2e `helpers.ts`의 재인증 호출 삭제 | 독립(서버가 옛 필드를 무시) |
| 2 | B2 체크포인트 생성·끝점 삭제 | 없음 | 독립 |
| 3 | B3 복사 제한 해제, `read_check.py` | F3 `copy.ts`, 검색 화면 복사 버튼, 이력 화면 문장 삭제 | **함께**(응답 모양 변경) |
| 4 | B4 `projects/0004`, `exports/0003`, `TRANSITIONS` | F4 상태 타입·버튼·라벨, `projects.spec.ts` | 독립(프론트가 먼저 가도 `CLOSED` 버튼만 없어진다) |
| 5 | B5 `templates/0002` → `assets/0002` → `search/0002` → `catalog/0008` → `authorization/0005`, 서비스·규칙표 치환 | F5 자료실·템플릿·원본 화면, e2e 5개 | **함께** |
| 6 | B6 `_upgrade_legacy_collections`, `test_upgrade.sh`, `ELN_TEST_PG=1` 전체 회귀 | F6 e2e 전체 회귀 | — |
| 7 | 공통: 9장 문서, `CHANGELOG.md` | | |

4·5의 마이그레이션은 한 PR 안에서 함께 나가므로 운영 DB에는 한 번에 적용된다(A-89 "한 번에").

## 7. 프론트엔드 변경

| # | 파일 | 변경 |
|---|---|---|
| ① | `reviews/SubmitDialog.tsx` | `password` 상태·`암호 재확인` 입력·`reauthenticate` 호출·"내부 확인 서명입니다…" 문단 삭제. 제출 버튼 조건은 `busy || !reviewerId`. 버튼 글자 `제출`. 본문은 `{expected_draft_version, reviewer_id}` |
| ② | `reviews/ReviewInbox.tsx` | `암호 재확인` 입력·`reauthenticate`·`detail.statement` 문단 삭제. `승인` 버튼은 암호 없이 활성. 반려 사유 필수는 그대로 |
| ③ | `reviews/api.ts` | `reauthenticate` 삭제, `Submission`·결정 타입에서 `auth_event_id`·`statement_version` 삭제, `ReviewDetail.statement` 삭제, `Revision`에 `decisions` 추가. `Attestation` 타입은 유지 |
| ④ | `history/NoteHistoryPage.tsx` | `검토 결정` 목록(결정·이름·시각·사유)을 개정본마다 보인다. `내부 확인 서명` 절(`:102-110`)은 `attestations.length > 0`일 때만, 제목 `내부 확인 서명(이전 기록)`. `:95`의 "텍스트·이미지는 한 번에 노트 하나만 복사됩니다." 삭제 |
| ⑤ | `clipboard/copy.ts` | `copyNote(noteId, …)` → `copyNotes(noteIds, format, revisionId?)`. `items`마다 `text + "\n링크: …"`을 만들어 빈 줄로 잇고, IMAGE는 그 줄 전체를 한 장에 그린다. `skipped`가 있으면 개수를 돌려줘 안내에 쓴다 |
| ⑥ | `search/SearchPage.tsx` | 여러 노트 선택 줄(`:106-113`)에 `텍스트 복사`·`이미지 복사` 버튼(21개 이상 고르면 비활성, 검토 전용 세션에서는 숨김). 안내 `노트 {n}개를 복사했습니다(볼 수 없는 {m}개 제외).` |
| ⑦ | `projects/api.ts`, `ProjectsPage.tsx` | `ProjectStatus = "ACTIVE" \| "ARCHIVED"`, `STATUS_LABEL`·`NEXT`에서 `CLOSED`·`종료`·`재개` 삭제 |
| ⑧ | `catalog/CatalogPage.tsx`, `assets/AssetsPanel.tsx`, 실험 첨부 올리기 호출부 | `자료 묶음 선택`·`개인 자료 묶음 만들기` 삭제. 원료·문서·원본 영역을 항상 보인다(`/materials`, `/source-documents`, `/assets`). `배합 등록` 폼 삭제, `GET /formulations`가 비어 있지 않을 때만 읽기 전용 `옛 자료실 배합` 목록. `AssetsPanel`은 `collectionId` prop 없이, 올리기 본문에서 `collection_id` 삭제. 실험 첨부 올리기는 `for_experiment: true`를 보낸다(지금 묶음 ID를 어디서 받는지 호출부를 찾아 그 줄을 바꾼다 — 이 명세 작성 때 확인하지 못했다) |
| ⑨ | `templates/TemplatesPage.tsx` | `자료 묶음`·`자료 묶음 선택` 삭제, `GET /templates`·`POST /templates {name}`. `기본으로 지정` 버튼은 Manager에게만 |
| ⑩ | `formulation-table/api.ts:26` | `Material` 타입에서 `collection_id` 삭제(쓰는 곳이 있으면 함께) |
| ⑪ | `exports/ExportPanel.tsx` | `mode`를 보내거나 보이는 줄이 있으면 삭제(작성 때 확인하지 못했다) |

변경 이력 화면이 `resource_type`을 한글로 바꿔 보인다면 `formulation_table` → `배합표` 한 줄을 더한다.

## 8. 시험 계획 (AT-137 ~ AT-143, 마지막 사용 AT-136)

### 8.1 새 인수 시험

| ID | FR | 내용 | 층 |
|---|---|---|---|
| AT-137 | FR-011 | 암호 재확인 없이 제출·승인·반려가 된다. 새 개정본에 `InternalAttestation`·`AuthenticationEvent` 행이 생기지 않고, `ReviewDecision`·감사기록(`note.submitted`·`review.approved`)에 행위자·시각이 남는다. 자기 승인은 여전히 403. `POST /auth/reauthenticate`는 404 | 백엔드 통합·보안, e2e(`review.spec`·`report-page.spec`·`mobile-review.spec`) |
| AT-138 | FR-011, NFR-008 | T36 이전 개정본의 서명이 이력·내보내기에 그대로 보이고(당시 이름·문구·해시·시각), 수정·삭제가 거부된다. 새 개정본은 `검토 결정`으로 승인자·시각을 보인다 | 백엔드 통합, `test_upgrade.sh` 지문 |
| AT-139 | FR-008 | 초안 저장이 `DraftCheckpoint`를 만들지 않는다. 같은 요청키 재시도에 버전이 한 번만 오르고, ETag 충돌 409는 그대로다. 체크포인트 끝점 둘은 404. 이전에 쌓인 체크포인트 행 수는 변하지 않는다 | 백엔드 통합·동시성 |
| AT-140 | FR-025 | 텍스트·이미지 복사가 노트 여러 개(1~20)를 한 번에 처리한다. 노트마다 감사기록 한 건, 볼 수 없는 노트는 `skipped`, 21개·중복은 422, 원본 바이트 없음, 검토 전용 세션 403 | 백엔드 보안, e2e(검색 화면) |
| AT-141 | FR-002 | 프로젝트 상태는 진행·보관 둘이다. `CLOSED` 요청은 422. 이관: 모든 `CLOSED` → `ARCHIVED`(열린 검토가 있어도), 각각 감사기록. 열린 검토가 있으면 보관 409 | 백엔드 통합·마이그레이션 시험, e2e(`projects.spec`) |
| AT-142 | FR-009, FR-004, FR-029 | 자료 묶음 없이 원료·문서·템플릿·원본을 등록·열람한다. `/collections` 404. 배합표 ID·번호·소유자·열 구성이 이관 전과 같다. 초안 실험의 첨부는 제출 전까지 올린 사람만 본다(A-77 유지). 기본 템플릿은 Manager만 지정한다 | 백엔드 통합·보안, e2e(`catalog`·`templates`·`assets`·`formulation-page`·`extraction-preview`) |
| AT-143 | NFR-008 | 구버전 데이터 호환: 3.5의 단언이 2A(마이그레이션)·2B(백업 복원) 두 경로에서 모두 통과한다. 배합표 아닌 묶음의 배합 버전을 쓰던 옛 실험이 그대로 읽힌다 | `ops/restore/test_upgrade.sh`, `ELN_TEST_PG=1` |

기존 시험의 문구가 바뀌는 것(번호는 재사용하지 않는다): **AT-010**("CLOSED 신규 작성 차단" → AT-141로 대체), **AT-019**("노트·체크포인트 중복 없음" → 체크포인트 부분은 AT-139), **AT-030**(재인증 만료 차단 부분은 대체됨, 자기 승인 차단은 유지 → AT-137), **AT-031**(옛 서명에만 해당 → AT-138), **AT-076**(한 노트 제한 → AT-140으로 대체), **AT-009**("종료·보관을 제공" → "보관").

### 8.2 깨지는 기존 시험과 처리

**백엔드 `backend/tests/`** (괄호는 해당 낱말이 나오는 줄 수 — 검색 결과)

| 파일 | 처리 |
|---|---|
| `integration/test_submission.py`(31) | 재인증 준비·`auth_event_id` 인자 삭제. "재인증 없음/만료 → 403" 시험 삭제. 서명 행 단언은 `ReviewDecision`·감사기록 단언으로. AT-137·AT-138 추가(옛 서명은 시험에서 `InternalAttestation`을 직접 만들어 읽기 확인) |
| `concurrency/test_review_races.py`(5), `integration/test_reports.py`(8), `security/test_report_permissions.py`(3), `integration/test_note_creation.py`(3), `integration/test_operations.py`(2) | 재인증 호출·인자 삭제 |
| `concurrency/test_draft_conflicts.py`(19) | 체크포인트 수 단언 → `row_version`·감사기록 수 단언. 복원 시험 삭제. AT-139 |
| `security/test_clipboard.py`(3) | "2개 이상 422" 뒤집음 → AT-140 |
| `security/test_mobile_mode.py`(11) | 재인증 경로 관련 줄 삭제, 복사 거부는 유지 |
| `integration/test_projects.py`(11) | `CLOSED` 전이 시험 → 422, 이관 시험 추가(AT-141) |
| `security/test_exports.py`(1) | `mode="ARCHIVE"` 422 시험 삭제(이제 무시된다), `mode` 응답 키 단언 삭제 |
| `integration/test_catalog.py`(14), `security/test_catalog_scope.py`(19), `integration/test_templates.py`(12), `security/test_uploads.py`(4), `integration/test_asset_jobs.py`(3), `integration/test_extraction_insert.py`(2), `security/test_default_visibility.py`(4), `security/test_search_visibility.py`(2) | 묶음 만들기·`collection_id` 인자 삭제. 묶음 범위별 권한 시험(`test_catalog_scope.py`)은 "원료·템플릿 등록은 로그인 전원, 기본 템플릿은 Manager"로 줄인다 |
| `integration/test_formulation_tables.py`(18), `integration/test_formulation_numbers.py`(4), `security/test_formulation_permissions.py`(6), `integration/test_experiments.py`(1), `security/test_experiment_permissions.py`(6), `security/test_experiment_results_permissions.py`(2), `security/test_comparison_permissions.py`(2), `security/test_measurements_permissions.py`(2) | 모델 이름·필드 이름 치환. 단언은 그대로 통과해야 한다(배합표 동작 불변의 회귀 근거) |
| `security/test_permissions.py`(8), `security/test_release_guards.py`(1), `conftest.py`(1) | 정책 버전·`collection` 대상 문구, 설비의 묶음 생성 |

**E2E `frontend/tests/e2e/`**

| 파일 | 처리 |
|---|---|
| `helpers.ts:35,47` | `/auth/reauthenticate` 호출 삭제, 제출·결정 본문에서 `auth_event_id`·`statement_version` 삭제 |
| `review.spec.ts:25-28,42`, `mobile-review.spec.ts:44`, `report-page.spec.ts:42` | `암호 재확인` 입력 줄 삭제. `review.spec.ts`의 틀린 암호 시도(`:25`)는 시험째 삭제 |
| `history.spec.ts:5` | 제목·단언을 `검토 결정` 기준으로 |
| `projects.spec.ts:5,28-30,57` | `종료` → `보관` |
| `assets.spec.ts:8-10`, `catalog.spec.ts:9-11`, `extraction-preview.spec.ts:9-18`, `formulation-page.spec.ts:11-13`, `templates.spec.ts:8-14` | 묶음 만들기·선택 줄 삭제, `/collections`·`collection_id` API 호출을 `/assets` 등으로 |

실행: `cd backend && .venv/Scripts/python -m pytest -q`, `ELN_TEST_PG=1` 같은 시험, `cd frontend && npm run test:e2e`, `bash ops/restore/test_upgrade.sh`. 실행하지 않은 시험을 통과했다고 적지 않는다.

## 9. 문서 갱신 목록 (구현 뒤 같은 변경에서, 오케스트레이터용)

| 문서 | 고칠 곳 |
|---|---|
| `docs/decisions/decision-log.md` | **D-41** 추가(11장 요약). A-56·A-89 비고에 "T36 구현(날짜)". D-08·D-09·D-20·D-26·D-29·D-34 ③·D-35·D-37 ⑥에 "→ D-41" 표기. O-56~O-60 추가(답이 오면 A번호로). O-44 행은 그대로 |
| `docs/design/api-and-permissions.md` | §1 상태 코드에서 `REAUTH_REQUIRED` 삭제; §2 정책 버전·`collection` 대상 설명; §3 상태 가드의 `CLOSED`; §4 프로젝트 `lifecycle`·템플릿 행; §5 제출·검토 본문과 **§5.3 제출·승인의 버전 조건**의 재인증 문장, 체크포인트 두 행 삭제; §6 `/collections` 삭제·`/materials`·`/formulations`·`/source-documents`·`/assets`·`/exports`; §7 `POST /notes/clipboard`; §9 감사 이벤트(5.7) |
| `docs/design/data-model.md` | §2 핵심 관계 그림의 Collection; §3 `ProjectMembership` 삭제·프로젝트 상태·`PermissionGrant` 범위; **§4·§4.1 Collection → FormulationTable**(열 표 다시 씀); §4.2 `Material`·`Formulation.table`·`SourceDocument`; §5 템플릿(묶음 없음·기본 하나); §6.3 `DraftCheckpoint`(읽기 전용 보존·새 행 없음); §7 `InternalAttestation`(읽기 전용 보존)·`decisions` 출처; §8 `Asset.for_experiment`; §10 `ExportJob.mode`; §11 무결성 표(`uniq_material_code`·`one_default_template`·`collection_scope_shape`·`project_status`); §12 마이그레이션(되돌릴 수 없는 것·복원 변환) |
| `docs/product/functional-spec.md` | 프로젝트 상태·전이(47·116행 부근의 "종료"), 제출·검토 창과 서명 설명(158~164행 부근), 자료 묶음 문단(174·283행 부근), 서명 관련 비기능 문장(287행 부근), 복사 화면의 "한 번에 노트 하나" |
| `docs/product/prd.md` | 28행(프로젝트 관리자 "종료·보관"), 40행(MVP 요약의 "내부 확인 서명"·"기본 자료실"), FR-002(88행), FR-009(95행 — 자료 묶음 문장), FR-011(97행 — "서명 대상 버전"), FR-025(111행). 79행(원칙 10의 "서명")은 옛 기록에 해당하므로 그대로 |
| `docs/plans/traceability.md` | `FR-011 → T36 → AT-137·AT-138`, `FR-008 → T36 → AT-139`, `FR-025 → T36 → AT-140`, `FR-002 → T36 → AT-141`, `FR-009·FR-027 → T36 → AT-142`, `NFR-008 → T36 → AT-143`. 대체된 AT 표기 |
| `docs/testing/acceptance-and-operations.md` | §2 표에 AT-137~AT-143(상태 `미실행`), AT-009·AT-010·AT-019·AT-030·AT-031·AT-076 문구(8.1). 운영 절차에 "T36 마이그레이션 적용 전 백업 필수, 적용 뒤 `ACTIVE`로 옮겨진 옛 종료 프로젝트 확인" |
| `docs/design/architecture.md` | 서명·재인증, 자료 묶음을 권한·모듈 경계로 설명한 문장 |
| `docs/plans/sketch-pages-plan.md`, `docs/plans/implementation-plan.md` | T36 행에 구현 기록·이 문서 링크 |
| `CLAUDE.md` | 첫 단락 현재 단계(T36 구현), 규칙 5의 "서명"에 "(T36 이전 기록)" 한마디 |
| `CHANGELOG.md` | 날짜 항목: 삭제된 다섯 가지, 되돌릴 수 없는 마이그레이션, 사용자 영향(승인에 암호 없음, 묶음 선택 없음, 프로젝트 종료 없음) |

## 10. 결정 필요 (O-56 ~ O-60)

**2026-11-13 책임자 답:** O-56 → A-101(㉮ 둘 다 삭제), O-57 → A-102(**㉮ 전부 보관** — 임시 기준 ㉰가 아님), O-58 → A-103(㉮), O-60 → A-104(㉮). O-59는 답이 없어 임시 기준 ㉮(DB·백업에만 보존)로 구현한다. 같은 날 뒤이어 **O-59는 A-105로 해소**됐다: 실제 데이터가 없어 체크포인트 테이블 자체를 지운다(13장).

O-52~O-55는 쓰이지 않은 번호이며 여기서도 쓰지 않는다. 모두 **결정 필요**이고, 답이 없으면 임시 기준으로 구현한다.

| ID | 질문 | 선택지 | 임시 기준(권장) | 답이 달라지면 | 결정 시점 |
|---|---|---|---|---|---|
| O-56 | **제출할 때 작성자의 서명·암호 재확인**도 없애는가. A-56·A-89의 글자는 "승인 때"이고, 지금 코드는 제출과 승인 둘 다에서 암호를 묻고 서명을 남긴다 | ㉮ 둘 다 없앤다 ㉯ 승인 때만 없애고 제출 때는 남긴다 | **㉮** 회의 취지가 "전자서명 등 부가기능은 뺀다"이고, 누가·언제 제출했는지는 개정본(`submitted_by`·`submitted_at`)과 감사기록에 남는다 | ㉯면 2.1 첫 행과 재인증 서비스·끝점·`REAUTH_REQUIRED`·제출 창 암호 입력을 **남긴다**(삭제 범위가 절반으로 준다) | B1 착수 전 |
| O-57 | 이미 **종료(`CLOSED`)된 프로젝트**를 어느 상태로 옮기나 | ㉮ 전부 보관 ㉯ 전부 진행 ㉰ 보관하되 처리 안 된 검토가 있는 것만 진행 | **㉰** 종료의 뜻(새 기록 차단)에 가장 가까운 것이 보관이다. 다만 보관은 검토 처리도 막으므로 열린 검토가 있는 프로젝트는 진행으로 두고 목록을 알린다 | ㉮면 열린 검토가 멈춘다(Manager가 복원해야 처리). ㉯면 끝난 프로젝트에 다시 쓸 수 있게 된다. 어느 쪽이든 3.3의 조건 한 줄 | B4 착수 전 |
| O-58 | 배합표가 아닌 **옛 자료실 묶음에 등록한 배합**(번호만 또는 구성 표)을 어떻게 남기나. 이 배합 버전을 옛 실험 차시·노트가 가리킬 수 있다 | ㉮ 표 없이 읽기 전용으로 남긴다 ㉯ 프로젝트마다 `옛 자료실` 배합표를 만들어 옮긴다 ㉰ 아무도 가리키지 않는 것은 지운다 | **㉮** 기록을 지우지 않고(규칙 10) 번호 충돌·소유자 문제를 만들지 않는다. 새 배합은 배합표에서만 만든다 | ㉯면 개인·연구실 묶음은 프로젝트가 없어 갈 곳을 따로 정해야 하고 표 안 번호 유일 규칙과 부딪힐 수 있다. ㉰는 규칙 10과 어긋나 권하지 않는다 | B5 착수 전 |
| O-59 | 이미 쌓인 **체크포인트**를 화면이나 API로 다시 볼 수 있어야 하나. 지금도 화면은 없다. **→ A-105(2026-11-13)로 해소: 테이블 자체 삭제** | ㉮ DB·백업에만 남긴다 ㉯ 읽기 전용 목록 끝점은 남긴다 ㉰ 화면까지 만든다 | **㉮** 지금까지 화면이 없었고 "승인본 + 최신 작업본이면 충분"(회의)이다. 행은 지우지 않으므로 나중에 열 수 있다 | ㉯면 `list_checkpoints`와 GET 경로만 남긴다(약 10줄). ㉰는 새 화면이라 별도 작업 | B2 착수 전 |
| O-60 | 묶음을 하나로 합칠 때 **코드가 같은 원료**가 둘 이상이면 | ㉮ 둘 다 남기고 뒤의 것 코드에 옛 묶음 이름을 붙인다 ㉯ 하나로 합친다(로트·문서·배합 구성을 한쪽으로 옮김) ㉰ 코드 중복을 허용한다 | **㉮** 서로 다른 원료일 수 있어 자동으로 합치지 않는다. 코드를 바꾼 건은 감사기록에 남고, 과거 스냅샷의 글자는 그대로다 | ㉯는 같은 원료라는 사람의 확인이 필요해 이관에서 할 수 없다(화면에서 병합하는 별도 기능). ㉰면 DB 유일 제약 없이 새 등록만 서비스가 막는다 | B5 착수 전 |

## 11. D-41 요약 (설계 제안, 결정 기록에 옮길 문장)

T36(A-56·A-89) 구현 모델: ① `Collection`은 배합표가 아닌 행·묶음 전용 열을 걷어 낸 뒤 **제자리에서 `FormulationTable`로 이름을 바꾼다**(행 ID·`Formulation` FK 값·URL·감사기록 `resource_id` 불변, `table_*` 열 이름 유지). `Formulation.collection` → `table`(NULL 허용) ② 원료·문서·템플릿·원본의 `collection` FK 삭제 = 연구실 공통 하나. 권한 대상은 `SYSTEM`, 규칙 판정은 그대로(정책 버전 `2026-11-13.1`) ③ 원료 코드 연구실 유일, 겹치면 뒤의 것에 옛 묶음 이름을 붙임(O-60) ④ 기본 템플릿은 연구실에 하나, 지정은 Manager, 이관은 LAB 묶음의 것만 ⑤ `실험 첨부` 묶음 → `Asset.for_experiment` ⑥ 배합표 아닌 묶음의 배합은 `table = NULL` 읽기 전용(O-58), `POST /formulations` 삭제 ⑦ 서명·재인증: 제출·승인 모두 생성·검사 삭제(O-56), `InternalAttestation`·`AuthenticationEvent` 테이블과 읽는 코드는 그대로(→ A-105: `InternalAttestation` 테이블·읽는 코드·응답 `attestations` 삭제, `AuthenticationEvent`는 유지), 개정본 응답에 `decisions` 추가 ⑧ 체크포인트: 생성·목록·복원 삭제, `DraftCheckpoint` 테이블 그대로, 화면·API 없음(O-59)(→ A-105: 테이블 삭제, O-59 해소) ⑨ 복사: 1~20개, 노트별 독립 처리·감사, 응답 `items`·`skipped` ⑩ `CLOSED`: 모두 `ARCHIVED`(A-102), `ProjectMembership`·`ExportJob.mode`·grant 범위 `COLLECTION` 삭제 ⑪ `MeasurementResult.metric_name`·`unit`은 남긴다(D-37 ⑥의 "T36에서 삭제"를 하지 않음) ⑫ 마이그레이션 7개, `catalog/0008`·`projects/0004`·`templates/0002`·`assets/0002`는 되돌릴 수 없음, 구버전 백업 복원은 `_upgrade_legacy_collections`가 같은 규칙으로 변환(→ A-105: 복원 변환 삭제, 스키마가 다른 백업은 거부).

책임자가 정한 것은 A-56·A-89의 문장뿐이고 위는 이 제안의 해석이다. 특히 ①의 방식(이름 바꾸기), ⑤, ⑨의 상한 20, ⑪은 틀리면 각각 한 곳만 바꾸면 된다.

## 12. 위험 요소

| 위험 | 완화 |
|---|---|
| `catalog/0008`이 되돌릴 수 없고 다섯 모델의 FK를 한 번에 건드린다 | 적용 전 백업 필수. 단계 4에서 남은 참조가 있으면 실패시킨다. SQLite·PostgreSQL 둘 다에서 `test_upgrade.sh` 2A(→ A-105: `test_upgrade.sh` 삭제, `test_t36_migrations.py`가 확인) |
| 마이그레이션과 복원 변환이 같은 규칙을 두 번 구현한다 | 3.5의 단언을 2A·2B에 똑같이 건다(→ A-105: 복원 변환 삭제로 해당 없음) |
| `RenameModel`이 PostgreSQL에서 제약·색인 이름을 남긴다(옛 이름 `catalog_collection_…`) | 동작에는 영향이 없다. `ELN_TEST_PG=1`로 전체 회귀를 돌려 확인하고, 이름 정리는 하지 않는다 |
| 서명을 없앤 뒤 "누가 승인했나"의 근거가 약해진다 | `ReviewDecision`(불변)·감사기록·개정본 해시는 그대로다. 이름 스냅샷이 없어 표시명은 지금 값이라는 점을 5.1·데이터 모델에 적는다 |
| 옛 서명·체크포인트가 실수로 지워진다 | 테이블·모델을 건드리지 않고(0장), 지문 비교와 행 수 단언(3.5 ⑤)으로 지킨다(→ A-105: 실제 데이터가 없어 일부러 지웠다) |
| `for_experiment`를 클라이언트가 보낸다 → 전원 공개 원본을 초안 실험에 붙이거나 그 반대 | 연결 끝점이 `for_experiment=True`만 받는다(5.6). 기존 Asset의 값은 올리기로 바뀌지 않는다 |
| 원본 목록이 묶음 없이 한 목록이 된다 | 상한 200·검색어 하나(5.6). 그 이상은 범위 밖 |
| 복사 상한을 풀면 한 번에 많은 내용이 나간다 | 상한 20, 노트마다 감사기록, 원본 바이트 미포함, 휴대폰 거부는 그대로(D-20의 나머지 유지) |
| 5단계가 커서 다른 단계의 출시를 붙잡는다 | 6장의 순서·커밋 분리. 5단계만 미루려면 책임자에게 묻는다(A-89 "한 번에") |
| 이 명세가 확인하지 못한 호출부 | 7장 ⑧(실험 첨부 올리기가 묶음 ID를 받는 경로)·⑪(`ExportPanel`의 `mode`), 5.6의 기본 템플릿 조회 경로·첨부 연결 검사 유무. 구현 첫 단계에서 찾아 13장에 적는다 |

## 13. 구현 편차

(구현 중 이 명세와 달라진 점을 날짜와 함께 적는다.)

| 날짜 | 영역 | 편차 |
|---|---|---|
| 2026-11-13 | 프론트 ⑧ | 실험 첨부 올리기(`experiments/api.ts uploadAttachment`)는 `/assets/uploads`가 아니라 `POST /experiments/{id}/attachment-uploads {filename, byte_size}`를 쓰고 묶음 ID를 받지 않는다. 프론트는 바꾸지 않았다. 백엔드가 이 끝점 안에서 `Asset.for_experiment=True`를 지정해야 한다 |
| 2026-11-13 | 프론트 ⑪ | `ExportPanel`에는 `mode`를 보내거나 보이는 줄이 없다. 변경 없음 |
| 2026-11-13 | 프론트 ⑧ | 원료 목록은 검색어 입력 없이 `GET /materials` 전체를 보인다(5.6의 "검색어 하나"는 만들지 않음). 옛 자료실 배합 목록은 `버전 추가` 버튼도 없는 순수 읽기 전용 |
| 2026-11-13 | 프론트 ⑥ | `SearchPage`가 검토 전용 여부를 알아야 해서 `reviewOnly` prop을 추가하고 `main.tsx`에서 넘긴다 |
| 2026-11-13 | 프론트 ⑨ | `TemplatesPage`에 `isManager` prop을 추가(`rolesOf(caps).manager`)해 `기본으로 지정` 버튼을 Manager에게만 보인다 |
| 2026-11-13 | 백엔드 5.6·assets | `UploadSession.for_experiment`(불리언)를 `assets/0002`에 더했다. 명세는 `Asset.for_experiment`만 적었지만 업로드가 끝나 Asset이 만들어질 때까지 표시를 들고 있어야 한다. 기존 `asset_id`에 새 버전을 올리면 요청의 `for_experiment`는 무시하고 Asset의 값을 쓴다 |
| 2026-11-13 | 백엔드 5.6 | `POST /experiments/{id}/attachments`가 `for_experiment=True`가 아닌 원본이면 422(`asset_version_id`)를 낸다. 구현 전에는 이 검사가 없어서 명세대로 새로 넣었다. 실험 첨부 업로드(`attachment-uploads`)는 서비스 안에서 `for_experiment=True`로 `begin_upload`를 부른다 |
| 2026-11-13 | 백엔드 5.1·경로 | 실제 경로는 `POST /notes/{id}/submissions`·`POST /reviews/{id}/decisions`(명세 표의 `/submit`·`/decision`은 줄임말)였고 그대로 뒀다. 코어의 `ActorContext.auth_event_id`와 `core/auth.py`의 해당 인자도 쓰는 곳이 없어 함께 지웠다(명세에는 없음) |
| 2026-11-13 | 백엔드 2.2 | `notes/services.py`의 `LEGACY_KEYS` 상수도 옛 체크포인트 복원에서만 쓰였으므로 지웠다. `restore-checkpoint`를 부르는 모바일 차단 시험 줄은 끝점이 없어져 뺐다(`test_mobile_mode.py`) |
| 2026-11-13 | 백엔드 5.3 | `note_ids`에 UUID 형식이 아닌 값이 있으면 `skipped`가 아니라 기존 `get_or_404`와 같은 422다(없거나 볼 수 없는 노트(NotFound)만 `skipped`) |
| 2026-11-13 | 백엔드 3.3·3.1 | A-102에 따라 모든 `CLOSED`가 `ARCHIVED`이므로 3.3의 "`ACTIVE`로 간 프로젝트 코드 출력"은 없고, 마이그레이션은 보관으로 옮긴 프로젝트 코드를 출력한다. 구버전 백업 복원의 `CLOSED` 변환과 `projectmembership`·`ExportJob.mode` 버림은 4단계(B4)에서 `_upgrade_legacy_projects`로 먼저 넣었다(묶음 변환 `_upgrade_legacy_collections`는 B6). 둘 다 변환 사슬에 들어 있다 |
| 2026-11-13 | 백엔드 3.4 | 복구 검증(`restore_verify`)의 건수 비교가 변환이 더한 감사기록(`request_id`가 `migration:`으로 시작)을 세지 않도록 `_counts`를 고치고, 구버전 세트의 `COLLECTION` 범위 grant(복원 변환이 버림)는 기대 건수에서 뺀다. 이것이 없으면 2B가 `counts_match_manifest`에서 실패한다 |
| 2026-11-13 | 백엔드 3.2 | `catalog/0008`은 `RenameField` 앞뒤로 `uniq_formulation_code`·`uniq_formulation_code_key`를 지웠다 다시 만든다(`RenameField`가 제약의 열 이름을 따라가지 않는다). 원료 코드가 100자를 넘으면 "앞쪽을 자른다"는 문장은 코드 앞부분을 줄여 접미사를 보존하는 것으로 해석했다. 표가 없는 옛 배합은 `table`이 NULL이라 DB 유일 제약이 서로 겹치는 코드를 막지 못하지만 새 행이 생기지 않으므로 그대로 둔다 |
| 2026-11-13 | 백엔드 3.5·8 | `OLD_REF`(MVP 증빙 커밋)의 `Collection`에는 `is_formulation_table`·`table_*` 열이 없어 구버전 쪽에 배합표를 만들 수 없다. 그래서 `test_upgrade.sh`의 ② 단언은 "배합표 아닌 묶음이 `FormulationTable`로 남지 않음"으로 줄였고, 배합표 ID·열·소속 보존과 나머지 규칙(CLOSED·원료 코드·기본 템플릿·for_experiment)은 `tests/integration/test_t36_migrations.py`가 구버전 모양 데이터를 직접 만들어 마이그레이션으로 검증한다(SQLite·PostgreSQL 모두). 단언 스크립트는 `ops/restore/t36_check.py`(2A·2B 공통)에 두었다. 시험이 실패하면 `restore_verify` 증거 파일을 출력한다 |
| 2026-11-13 | 백엔드 5.6 | `GET /materials`는 `q`가 없으면 50건 상한 없이 전체(코드 순)를 돌려준다(명세 문장 그대로). `list_materials(actor, q=None)`로 인자가 줄었다. `default_template`을 부르는 끝점은 원래 없어 인자만 지웠다 |
| 2026-11-13 | 백엔드 시험 | `tests/integration/test_reports.py::test_list_reports_filters`는 T36과 무관하게 실패한다(시험이 `DAY = 2026-11-11` 고정값을 "오늘"과 비교해 날짜가 바뀐 뒤 깨짐, SQLite·PostgreSQL 동일). 이 작업에서 고치지 않았다 |
| 2026-11-13 | 백엔드 3.2·O-60 | "뒤의 것"은 id 순서가 아니라(UUIDv4라 무작위) 원료 등록 감사기록(`material.registered`)의 시각 순으로 정한다. 기록이 없는 원료는 뒤, 같으면 id 순이고 가장 앞의 원료가 코드를 지킨다. 접미사의 옛 묶음 이름은 40자까지만 써서 결과가 항상 100자 안에 든다. 마이그레이션과 복원 변환이 같은 규칙이다 |
| 2026-11-13 | 백엔드 3.1·3.2 | 3.2가 "RunPython은 되돌림 없음(reverse 미지정)"이라 했지만 구현은 `RunPython.noop`을 reverse로 둔다. 되돌리면 스키마(열·제약·`ProjectMembership` 표)만 옛 모양으로 돌아가고 데이터는 돌아오지 않는다: `CLOSED`였던 프로젝트는 `ARCHIVED`로, 정리된 원료 코드와 지워진 묶음·참여자 행은 그대로다. 되돌릴 수 없는 마이그레이션이라는 판단은 같고(백업으로 복구), 이 reverse는 시험 DB를 옛 상태로 만들기 위한 것이다(`test_t36_migrations.py`). `projects/0004`의 쓰지 않는 `reviews`·`notes` 의존은 뺐다 |
| 2026-11-13 | 백엔드 3.4 | 복구 검증이 건수 비교에서 빼는 감사기록은 `actor`가 없고 `request_id`가 정확히 `migration:t36`이며 action이 `material.code_deduplicated`·`project.lifecycle_changed`인 것뿐이다(`request_id`는 클라이언트 헤더 값이라 접두사로는 거르지 않는다) |
| 2026-11-13 | 백엔드 5.3·5.6 | 복사는 감사기록을 쓰기 전에 모든 `note_ids`를 UUID로 검사·정규화하고(중복도 정규화한 값으로 판정) 형식이 잘못되면 어떤 노트도 감사하지 않고 422다. 기본 템플릿 지정은 대상 행을 잠그고 `active`를 잠금 안에서 확인하며, 동시 지정으로 유일 제약이 걸리면 409다. 개정본 목록의 `decisions`는 한 번의 조회로 모은다 |
| 2026-11-13 | A-105(PR #18) | 책임자 답("구버전 데이터는 내가 입력한 게 없어. 지워도 돼")으로 **구버전 데이터 호환을 지원하지 않는다.** ① `operations/backup.py`의 옛 형식 변환 `_upgrade_legacy_*` 5개 삭제 — 스키마가 다른 백업은 변환하지 않고 거부한다(3.4 무효, 3.4의 `restore_verify` 건수 보정 편차도 해당 없음) ② `ops/restore/test_upgrade.sh`·`fingerprint.py`·`read_check.py`·`t36_check.py`와 CI 단계, `tests/integration/test_backup_legacy.py` 삭제(3.5 무효, AT-143 폐지) ③ `reviews.InternalAttestation`·`notes.DraftCheckpoint` 모델·테이블 삭제(마이그레이션 `reviews/0002_delete_internalattestation`·`notes/0006_delete_draftcheckpoint`)와 읽는 코드 삭제 — 개정본 응답 `attestations`, 내보내기 옛 서명 블록·`## 내부 확인 서명` 절, 이력 화면 `내부 확인 서명(이전 기록)`. 1장 범위 밖·2.1·2.2·5.1·5.5·7장 ④의 "보존"은 무효, O-59 해소, AT-031·AT-138 폐지. `ReviewDecision`·`AuthenticationEvent`는 유지 ④ T36 마이그레이션 7개는 그대로 둔다(빈 DB에서 실행). 되돌릴 수 없는 마이그레이션 경고·옛 `CLOSED` 프로젝트 복원 안내는 실제 데이터가 없어 해당 없음 ⑤ 범위 밖: T32 이전 옛 노트 읽기 경로(프로젝트에 묶인 옛 노트, `legacy_formulation`, `PAM-0001` 번호)는 남긴다 — 별도 판단 |
