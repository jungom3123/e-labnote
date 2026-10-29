# 데이터 모델·버전·무결성 명세

> 상태: 설계 제안 v0.1(논리 모델) · 갱신: 2026-10-30 · 기준: [PRD](../product/prd.md) · 동작: [기능 명세](../product/functional-spec.md) · 인터페이스: [API](api-and-permissions.md)

물리 DB 마이그레이션은 아직 작성하지 않았다. 아래 이름은 구현 시 사용할 제안 이름이며, 실제 저장소를 분석한 결과가 아니다.

## 1. 공통 규칙

내부 기본키는 서버가 생성하는 UUID로 하고, 사람이 보는 번호와 분리한다. 노트 ID는 생성 후 바꾸지 않는다. 프로젝트·실험·노트·배합 버전은 서로 다른 객체이다.

시각은 UTC의 시간대 포함 값으로 저장하고 UI는 Asia/Seoul로 표시한다. 업무일은 시각이 없는 DATE이다. 수치는 정확도가 필요한 경우 십진수와 단위를 함께 저장하고, 식별번호는 숫자가 아니라 문자열이다. 0·NULL·빈 문자열·미측정을 구분한다.

변경 가능한 엔터티는 `created_at`, `created_by`, `updated_at`, `updated_by`, `row_version`을 갖는다. 불변 기록은 생성 정보와 지문을 갖고 내용 UPDATE·DELETE를 일반 앱 계정에 허용하지 않는다. 사용자 비활성화 시 참조를 연쇄 삭제하지 않는다.

노트번호 제안은 `NOTE-YYYY-000001`이며 YYYY는 생성 시점의 한국 연도이다. 연도별 번호 할당 행을 트랜잭션으로 갱신하고 유일 제약을 둔다. `MAX+1`로 발급하지 않는다. 결번을 허용하고 번호를 재활용하지 않는다. 실험일을 수정해도 노트번호를 다시 발급하지 않는다.

## 2. 핵심 관계

```text
User ── ProjectMembership ── Project ── Note
                                  ├─ Experiment
                                  └─ Folder는 화면 분류만 담당

Note ── 0..1 NoteWorkingCopy ── 여러 DraftCheckpoint
     ├─ 여러 NoteRevision ── ReviewRequest ── InternalAttestation
     ├─ 여러 Comment ── CommentRevision
     └─ 현재 확정본 ID → NoteRevision

Collection ── Material / MaterialLot / Formulation / SourceDocument / Asset
Formulation ── FormulationVersion ── FormulationComponent
Experiment ── ExecutionRecord ── Sample ── MeasurementResult
MaterialLot ── DocumentLink ── SourceDocumentVersion (예: COA)

NoteRevision ── 고정된 ReferenceManifest 및 첨부 AssetVersion
Asset ── AssetVersion ── ExtractionArtifact
P1 ImportSnapshot ── 원본 버전·선택 범위·선택된 값
노트 본문의 표 블록 ── ImportSnapshot 참조 + 노트 내 수정본
```

노트 하나에 프로젝트는 하나다. 같은 실험을 여러 노트가 참조할 수 있다. 대표 실험·대표 배합 버전은 각각 0..1개이며 추가 관련 실험·배합 버전은 복수 참조로 관리하는 안을 사용한다.

## 3. 사용자·권한·프로젝트

| 엔터티 | 주요 필드 | 제약·설명 |
|---|---|---|
| User | id, login_name, display_name, password_hash, is_active, authz_epoch | 로그인명 유일. 암호는 검증된 인증 모듈 처리. 사용자 삭제 대신 비활성화 |
| UserSession | id, user_id, mode, authenticated_at, reauthenticated_at, expires_at, revoked_at | mode=WORKSPACE/REVIEW_ONLY. 사용자와 세션 활성 여부를 요청마다 검사 |
| AuthenticationEvent | id, user_id, kind, occurred_at, session_ref | 서명 재인증 근거. 암호·토큰 본문 저장 금지 |
| Folder | id, name, parent_id, display_order | 순환 금지. 권한 상속 없음 |
| Project | id, code, name, folder_id, status, created_by, formulation_format | code 유일. ACTIVE/CLOSED/ARCHIVED. 파일 저장 경로와 독립. formulation_format: HASH/F/PROJECT_EXP 또는 미정, 첫 배합번호 발급 뒤 변경 불가(T22) |
| ProjectMembership | project_id, user_id, active | 한 사용자·프로젝트 조합 유일. 비활성 이력은 감사기록에 보존 |
| Role | name(PK), label, scope_type, version, updated_at | 역할 정의(D-26). scope_type=PROJECT/SYSTEM. 시작 데이터 4개: `AUTHOR`·`APPROVER`(PROJECT), `MANAGER`·`DEFAULT_USER`(SYSTEM, 표시 이름 "기본 사용자"). version은 낙관적 잠금(`PUT /roles/{name}`의 expected_version). 추가·삭제·이름 변경 없음(A-49) |
| RoleGrant | id, role_id, action, ownership | 역할의 권한 줄. unique(role, action). action은 `CATALOG`의 기능이고 역할의 scope_type을 허용해야 한다. 역할 편집은 줄 전체를 지우고 다시 만든다(이 행을 참조하는 FK 없음). 역할 삭제 시 CASCADE |
| RoleAssignment | id, user_id, role_id, scope_id | 역할 지정. 시스템 역할이면 scope_id NULL, 프로젝트 역할이면 프로젝트 ID(모양이 어긋나면 422). unique(user, role, scope_id) + scope_id IS NULL일 때 unique(user, role) 부분 제약(NULL끼리는 같은 값으로 보지 않으므로). user·role은 PROTECT. 프로젝트 삭제 시 `revoke_scope`가 지운다 |
| PermissionGrant | id, user_id, action, scope_type, scope_id, ownership, effect | Custom 권한(D-26). effect=ALLOW(더함)/DENY(뺌), 기본 ALLOW. unique(user, action, scope_type, scope_id, ownership, effect)(이름 `uniq_grant`). 같은 키에 ALLOW·DENY를 함께 두는 요청은 서비스가 422로 거부한다. 체크 해제는 행 삭제(변경 이력은 감사기록). 상태 불변 규칙은 별도 강제 |
| ResponsibilityTransfer | id, object_type, object_id, from_user_id, to_user_id, reason, at | 작성자 ID를 변경하지 않고 현재 담당자를 인계 |
| HomeLayout | user_id(PK), order, hidden, updated_at | 사용자 1:1(`apps.accounts`, D-25). `order`·`hidden`은 화면 ID 문자열 JSON 목록이며 허용 ID는 서버 레지스트리(`LAUNCHER_IDS`)가 정한다. 레지스트리 검증·정규화는 서비스가 하고 DB 제약은 아니다. 권한·표시 조건과 무관한 UI 설정이라 감사 대상이 아니다. 행이 없으면 기본 배치 |

PermissionGrant의 scope_type은 SYSTEM/PROJECT/COLLECTION으로 제한한다. 소유 범위는 SELF/ANY이다. 잘못된 action·scope 조합은 저장 시 검증한다. 역할은 복사하지 않고 지정으로 저장하며, 요청마다 서버가 실제 권한을 계산한다(D-26):

```
실제 권한 = ( ⋃ 지정된 역할의 RoleGrant를 (action, role.scope_type, assignment.scope_id, ownership)로 펼친 것
             ∪ PermissionGrant[effect=ALLOW] )
           − PermissionGrant[effect=DENY]
```

DENY는 같은 action·scope_type(정확히 일치)·scope_id의 키를 빼고, ownership `ANY`인 DENY는 `SELF` 키도 함께 뺀다. 비활성 사용자는 빈 집합이다(지정·Custom 행은 남긴다, 규칙 10). 역할은 한 단계뿐이며 숨은 다단계 상속을 만들지 않는다. 역할 정의를 바꾸면 그 역할의 지정 대상 전원의 `authz_epoch`가 오른다. 이관 `authorization/0004_roles`는 시작 역할을 만들고 활성 사용자 전원에 `DEFAULT_USER`를 지정하며, 기본 열람 SYSTEM 행(`notes.read`·`catalog.read`)은 지우고(없던 사람은 DENY 행으로 회수 상태 보존) 나머지 행은 ALLOW로 둔다. 되돌리기는 지원하지 않는다.

## 4. 자료 접근 범위와 기본 자료 모델

### 4.1 Collection

자료실의 묶음으로 `PERSONAL`, `PROJECT`, `LAB` 범위를 갖는다. PERSONAL은 owner_user_id 필수, PROJECT는 project_id 필수, LAB 생성은 별도 사용자 grant가 필요하다. 범위는 **누가 고치는지**를 뜻하며 열람을 막지 않는다: 로그인 사용자는 누구나 모든 묶음의 메타데이터(템플릿·원료·로트·배합·문서)를 열람하고(A-48), 수정은 묶음별 `catalog.manage`·`templates.manage` 보유자만 한다. 원본 파일(`assets.*`)은 묶음별 grant가 따로 필요하다(규칙 7).

원본 열람·원본 다운로드·다른 프로젝트로 선택 데이터 복사 권한은 분리한다. 원본의 존재·이름 자체가 비공개일 수 있으므로 출처 일반 표시도 별도 허용 여부를 검사한다.

### 4.2 자료 엔터티

| 엔터티 | 주요 필드 | MVP 범위 |
|---|---|---|
| Experiment | id, project_id, code, title, registration_status | 실험 고유 객체. UNIQUE(project_id, code). 여러 노트가 참조 가능 |
| Material | id, collection_id, code, name, supplier_name, grade, aliases | 원료·제품 식별. 수량·위치 필드 없음 |
| MaterialLot | id, material_id, supplier_lot_code, received_date, notes | 원료 로트 추적. 필요 시 내부 로트 코드 별도. 재고 거래 없음 |
| Formulation | id, collection_id, code, code_key, seq, name, active | 배합의 지속적인 ID. 코드 유일성은 collection 범위. code_key(공백 제거)도 유일(D-18). seq는 표 순서. 프로젝트 배합표는 `Collection.is_formulation_table`(프로젝트당 1개) |
| FormulationVersion | id, formulation_id, version_no, registration_status, frozen_metadata | 불변. REFERENCE_ONLY/STRUCTURED로 번호만 등록과 정식 내용 구분 |
| FormulationComponent | id, formulation_version_id, material_id, row_order, amount_decimal, unit, display_text | 기준 배합 표. 원본과 실제 실행값을 혼동하지 않음 |
| TablePaste (T16) | id, project_id, raw_text, raw_sha256, unit, number_column, skipped_rows, created_by, created_at | 불변. 기존 시트 붙여넣기 원문(고정 사본)과 건너뛴 행 |
| NoteTableInsert (T16) | id, note_id, source_project_id, formulation_version_ids, column_ids, columns_snapshot, include_remark, draft_version_after | 불변. 배합표 행·열을 노트 표로 넣은 공개 이력 |
| ExtractionInsert (T17) | id, note_id, asset_version_id, extractor_id, extractor_version, segment_ids, locators, draft_version_after | 불변. 확인 후 본문에 넣은 추출 조각과 원본 위치 |
| Note.copy_mode (T18) | copied_from_id, copy_mode(NEW_EXPERIMENT/FOLLOW_UP) | 복제·후속 기록의 원본 노트 연결. 결과·서명·검토는 옮기지 않음 |
| Collection 배합표 필드 (T16) | is_formulation_table, table_columns[{id,name,kind}], table_unit(%/g) | 프로젝트당 배합표 1개. 행 값은 FormulationVersion.frozen_metadata(cells·remark·unit·source) |
| ExecutionRecord | id, experiment_id, formulation_version_id, executed_date, record_status | 실제 수행 기록. 기준 배합 버전 연결 |
| ExecutionMaterial | execution_id, material_lot_id, actual_value, unit | 실제 기록 출처. 작성만으로 재고를 차감하지 않음 |
| Sample | id, experiment_id, execution_id, code, description | 시료 식별·실험 연결. 보관 위치 없음 |
| MeasurementResult | id, sample_id, metric_name, value_decimal, unit, value_status, method, conditions, source_version_id, source_locator, origin_key | 결과 값·단위·조건·출처. 값 없음 상태를 숫자 0으로 대체하지 않음 |
| SourceDocument | id, collection_id, type, title, material_id, supplier_name | SDS/MSDS/TDS/COA/RAW/OTHER |
| SourceDocumentVersion | id, document_id, revision_code, issued_date, asset_version_id | 문서 개정본 불변. 최신본과 과거 참조본 동시 유지 |
| DocumentLotLink | document_version_id, material_lot_id | COA 등 특정 문서와 로트의 연결 |

문서·배합·자료 레코드가 원본 없이 작성된 경우 출처 종류를 `MANUAL_ENTRY`로 표시한다. 파일이 있다는 사실만으로 검증 완료로 바꾸지 않는다. 구조화 데이터를 만들지 못한 원본은 파일과 식별 메타데이터만으로 우선 보관할 수 있다.

## 5. 템플릿

| 엔터티 | 주요 필드 | 규칙 |
|---|---|---|
| Template | id, name, active, collection_id | 사용 중지 가능 |
| TemplateVersion | id, template_id, version_no, schema_version, field_schema, initial_body, created_by | 불변. UNIQUE(template_id, version_no) |

노트는 사용한 TemplateVersion을 가리키고 생성 당시 기본 내용을 작업 초안에 복사한다. 템플릿 최신 버전을 조회해서 기존 노트 렌더링을 바꾸지 않는다.

## 6. 노트·작업 초안·제출 개정본

### 6.1 Note

주요 필드: `id`, `display_number`, `project_id`, `author_user_id`, `responsible_user_id`, `workflow_state`, `lifecycle_state`, `latest_submitted_revision_id`, `latest_finalized_revision_id`, `copied_from_note_id`, `created_at`.

workflow_state는 DRAFT/SUBMITTED/RETURNED/FINALIZED이고 lifecycle_state는 ACTIVE/ARCHIVED/VOID이다. 화면 상태는 두 필드를 조합한다. project_id는 MVP에서 생성 후 변경하지 않는다. author_user_id는 최초 작성자를 보존한다.

latest_finalized_revision_id는 정정 초안을 만드는 동안에도 기존 확정본을 가리킨다. 여러 최종본을 삭제하며 하나만 유지하는 구조가 아니다.

### 6.2 NoteWorkingCopy

노트당 최대 한 개의 활성 작업 초안이다. 필드: `note_id`, `base_revision_id`, `row_version`, `title`, `work_date`, `purpose`, `result_summary`, `result_status`, `interpretation`, `formulation_description`, `body_json`, `body_schema_version`, `template_version_id`, `primary_experiment_state`, `primary_experiment_id`, `experiment_none_reason`, `primary_formulation_state`, `primary_formulation_version_id`, `formulation_none_reason`, `amendment_reason`.

번호 상태의 제약은 다음과 같다.

```text
UNSET → 참조 ID NULL, 없음 사유 NULL
LINKED → 참조 ID NOT NULL, 없음 사유 NULL
NONE → 참조 ID NULL, 사용자가 선택한 없음 상태 기록
```

초안에서 UNSET·빈 제목·빈 결과를 허용한다. 제출 서비스가 필수 조건을 검사한다. 작업 초안의 대표 실험 project_id는 노트 project_id와 일치해야 한다. 추가 관련 실험도 MVP에서는 동일 프로젝트로 제한하는 제안이다. 다른 자료 collection의 배합은 원본 복사·공개 권한을 검사한다.

### 6.3 DraftCheckpoint

`id`, `note_id`, `working_copy_version`, `snapshot_json`, `snapshot_hash`, `actor_id`, `saved_at`, `request_key`.

서버가 저장 성공을 확인한 실제 변경마다 전체 작업 스냅샷을 추가한다. 동일 내용 저장은 건너뛸 수 있다. 기본 정책은 보존이며 용량 문제로 임의 정리하지 않는다. 체크포인트는 사용자에게 보이는 공식 개정번호가 아니다.

### 6.4 NoteRevision

`id`, `note_id`, `revision_no`, `base_revision_id`, `snapshot_schema_version`, `snapshot_json`, `snapshot_hash`, `submitted_by`, `submitted_at`, `amendment_reason`.

제출할 때 생성되는 불변 전체 스냅샷이다. UNIQUE(note_id, revision_no). v1 반려 후 수정 제출은 v2, 확정본 정정 제출도 다음 번호이다. 같은 노트 ID를 유지한다.

snapshot_json에는 본문·필수 필드·당시 코드와 표시명·템플릿 버전·자료 참조·첨부 버전·지문·선택 표 내용·원본 선택 사본·실제 작성 및 제출자 구분을 포함한다. UI 렌더링의 기준은 스냅샷이고 검색·관계 인덱스는 여기서 파생한다.

참조 레코드의 최신 이름을 매번 조회해서 과거 제출본의 이름·배합·단위를 바꾸지 않는다. 참조 자료는 고유 ID뿐 아니라 당시 사용한 값도 고정한다. 원본 접근권한은 현재 정책으로 별도 검사한다.

### 6.5 RevisionReference / DraftReference

관계 검색용 인덱스이다. `owner_id`, `target_type`, `target_id`, `target_version_id`, `relation_kind`, `display_snapshot`, `visibility_class`를 둔다. 허용된 target_type만 사용하고 실제 대상 존재·프로젝트·버전을 서비스에서 검사한다. 고정 스냅샷과 인덱스를 같은 트랜잭션에서 만든다.

## 7. 검토·서명·댓글

| 엔터티 | 주요 필드 | 제약 |
|---|---|---|
| ReviewRequest | id, note_revision_id, reviewer_id, status, row_version, requested_at, decided_at | OPEN/APPROVED/RETURNED. 하나의 개정본에 지정 검토자 1인 제안. 중복 결정 방지 |
| ReviewDecision | id, review_request_id, decision, reason, actor_id, at | 불변. 반려는 사유 필수 |
| InternalAttestation | id, note_revision_id, content_hash, actor_id, actor_name_snapshot, kind, statement_version, auth_event_id, occurred_at | AUTHOR_SUBMIT/REVIEW_APPROVE. 사용자·해시·시각·의사표시 연결. 외부 인증 토큰 없음 |
| Comment | id, note_id, target_revision_id, author_id, latest_comment_revision_id, withdrawn_at | 특정 개정본에 대한 의견인지 전체 노트 후속 의견인지 표시 |
| CommentRevision | id, comment_id, version_no, text, actor_id, at | 원문 수정·철회 전 내용을 보존 |
| Notification | id, recipient_id, kind, target_type, target_id, dedup_key, read_at, created_at | OPEN 검토 요청 등과 연결. 목록 반환 전 대상 권한 검사 |

서명 레코드로 암호학적 제3자 증명이나 외부 시점인증이 존재한다고 주장하지 않는다. 권한 있는 운영자가 앱 외부에서 데이터를 바꿀 수 있는 위협은 별도 보존·감사 경계로 관리한다.

## 8. 원본·추출본

| 엔터티 | 주요 필드 | 규칙 |
|---|---|---|
| Asset | id, collection_id, owner_user_id, display_name, current_version_id | 논리 파일. 원본 다운로드 ACL의 대상 |
| AssetVersion | id, asset_id, version_no, original_filename, storage_key, byte_size, sha256, declared_type, detected_type, uploaded_by, uploaded_at, scan_state | 파일 바이트 불변. 검사 전 접근 금지 |
| ExtractionArtifact | id, asset_version_id, extractor_id, extractor_version, status, text_object_key, table_object_key, locator_manifest, error_code | 원본과 분리. 동일 원본·추출기 조합 중복 제어 |
| NoteAssetLink | note_id 또는 revision_id, asset_version_id, caption, purpose, visibility_mode | 원본 버전 고정. 직접 공개 첨부인지 제한된 참조인지 구분 |

scan_state는 PENDING/CLEAN/QUARANTINED/FAILED이다. extraction status는 NOT_REQUESTED/QUEUED/RUNNING/SUCCEEDED/FAILED/UNSUPPORTED로 별도 관리한다. CLEAN 원본의 추출이 FAILED여도 원본 보관은 유지한다. QUARANTINED 파일은 노트 제출 첨부로 사용할 수 없다.

## 9. P1 불러오기 데이터

| 엔터티 | 주요 필드 | 규칙 |
|---|---|---|
| ImportSession | id, actor_id, target_note_id, source_kind, source_version_id, expected_draft_version, selection_json, selection_hash, expires_at | 마법사 임시 상태. 승인된 원본·선택만 서버에서 해석 |
| ImportSnapshot | id, source_kind, source_version_id, source_hash, source_locator, selected_row_ids, selected_column_ids, original_selected_table_json, imported_by, imported_at, extractor_version, acknowledged_warnings | 삽입 시 확정한 원래 선택 데이터. 불변 |
| DataPublicationEvent | id, import_snapshot_id, source_scope, target_project_id, actor_id, at, permission_evidence | 어느 자료를 어느 프로젝트에 공개했는지 기록 |
| MeasurementOriginLink | import_snapshot_id, original_measurement_id 또는 stable_source_row_key | 그래프·집계에서 동일 원본 결과 중복 제거 근거 |

노트의 표 블록은 `block_id`, `import_snapshot_id`, `current_table_json`을 갖는다. 사용자 편집은 current_table_json에 반영하고 원래 선택 사본은 바꾸지 않는다. 원본 저장소 전체 내용을 노트 스냅샷에 복사하지 않는다.

미리보기 중 원본 DB가 변경되어도 source_version_id는 고정한다. 접근권한 회수 시 commit은 실패한다. 이미 공개된 선택 사본은 원본 권한 회수만으로 지우지 않는다.

## 10. 운영·감사·내보내기

| 엔터티 | 주요 필드 | 용도 |
|---|---|---|
| AuditEvent | id, actor_id, action, resource_type, resource_id, before_ref, after_ref, at, request_id, reason | 추가 전용. 본문 전체를 일반 로그에 복제하지 않음. before_ref·after_ref는 길이 제한 없는 텍스트(이관 `audit/0002_widen_refs`, 역할 줄 전체를 자르지 않고 남기기 위함). `role.changed`의 resource_id는 `uuid5(NAMESPACE_URL, "eln:role:{name}")` |
| IdempotencyRecord | actor_id, action, target_key, request_key, payload_hash, outcome_ref, created_at | 고유 조합으로 1회 처리. 결과 재사용 전 현재 권한 확인 |
| BackgroundJob | id, type, input_ref, dedup_key, state, attempt_count, lease_until, next_attempt_at, output_ref, error_code | 재시도·중단 회복 |
| SearchDocument | id, owner_type, owner_id, version_id, text, source_locator, indexed_at | 현재 권한으로 필터. 원본/노트 접근 범위 분리 |
| ExportJob | id, requester_id, scope_manifest, fixed_revision_ids, status, package_key, package_hash, expires_at, restriction_manifest | 대상 고정. 생성·다운로드 각각 권한 검사 |
| BackupRun | id, started_at, finished_at, backup_set_id, manifest_ref, result | DB·파일·설정의 일관된 백업 세트 |
| RestoreDrill | id, backup_set_id, environment_ref, checks, started_at, finished_at, result, evidence_ref | 실제 복구 점검 결과. 미실시와 성공 구분 |
| HealthObservation | id, component, status, observed_at, safe_detail | 제한된 운영 정보 |

IdempotencyRecord의 최소 처리 영수증은 해당 업무 기록 보존기간 동안 유지하는 제안이다. 민감한 요청 본문이나 장기간 유효한 다운로드 URL을 응답 캐시로 저장하지 않는다. 자동저장 요청키는 체크포인트와 연결해 장기 중복을 판별한다.

## 11. 주요 무결성·색인

| 규칙 | 시행 위치 |
|---|---|
| 노트 display_number 유일, ID 불변 | DB 유일 제약·서비스 |
| 실험 code는 프로젝트 안에서 유일 | DB 유일 제약 |
| 같은 실험 참조 노트 여러 개 허용 | Note의 experiment 참조에 유일 제약을 두지 않음 |
| 노트당 활성 작업 초안 최대 1개 | NoteWorkingCopy.note_id 유일 |
| 노트 개정번호 유일 | UNIQUE(note_id, revision_no) |
| 상태 전이는 잠금·버전 검사 후 수행 | 업무 서비스 + 트랜잭션 |
| 과거 제출·서명·원본 내용 덮어쓰기 금지 | 제한 DB 권한·업무 서비스·보존 사본 |
| 원료 로트와 COA 연결 유지 | FK 보호·삭제 제한 |
| 제출 스냅샷의 첨부 바이트 존재·CLEAN | 제출 서비스 |
| 조회 범위 밖 자료가 검색 개수에 포함되지 않음 | 정책이 적용된 DB 검색 |
| 복사·집계가 재고 동작을 유발하지 않음 | 재고 모델·이벤트 자체를 만들지 않음 |

B-tree 후보: 프로젝트·상태·업무일·작성자·코드·원본 버전 참조. 텍스트 GIN 후보: SearchDocument.text의 pg_trgm. 실제 실행계획·성능 시험 후 적용한다. 외부 자료 근거는 [S03](../references/sources.md#s03)을 참고한다.

## 12. 마이그레이션과 내보내기

새 필드 도입은 기본값·기존 데이터 변환·이전 코드 호환·롤백 또는 복구 가능성을 정의한다. 제출 스냅샷 JSON의 schema_version별 읽기 경로를 보존하고 새 스키마로 과거 원본을 덮어쓰지 않는다.

구조화 내보내기는 UUID·표시 번호·원본 버전·날짜·단위·스키마 버전·접근 제한 명세를 포함한다. CSV 등 표시 파일은 부가 자료이며 JSON과 원본이 없는 상태를 전체 데이터 이전 완료라고 부르지 않는다. 일반 내보내기에서 비공개 원본·다른 프로젝트 이름이 누출되지 않도록 출처의 표시 정보도 검사한다.
