# 데이터 모델·버전·무결성 명세

> 상태: 설계 제안 v0.1(논리 모델) · 갱신: 2026-12-02 · 기준: [PRD](../product/prd.md) · 동작: [기능 명세](../product/functional-spec.md) · 인터페이스: [API](api-and-permissions.md) · 권한 모델 변경: [T35 명세](t35-minimal-permissions-spec.md) · 측정 항목·템플릿: [T28 명세](t28-measurement-items-spec.md) · 보고서: [T32 명세](t32-report-page-spec.md) · 묶음·서명·체크포인트 정리: [T36 명세](t36-a56-cleanup-spec.md) · 보고서 표 서식: [T37 명세](t37-result-table-format-spec.md)

물리 DB 마이그레이션은 아직 작성하지 않았다. 아래 이름은 구현 시 사용할 제안 이름이며, 실제 저장소를 분석한 결과가 아니다.

## 1. 공통 규칙

내부 기본키는 서버가 생성하는 UUID로 하고, 사람이 보는 번호와 분리한다. 노트 ID는 생성 후 바꾸지 않는다. 프로젝트·실험·노트·배합 버전은 서로 다른 객체이다.

시각은 UTC의 시간대 포함 값으로 저장하고 UI는 Asia/Seoul로 표시한다. 업무일은 시각이 없는 DATE이다. 수치는 정확도가 필요한 경우 십진수와 단위를 함께 저장하고, 식별번호는 숫자가 아니라 문자열이다. 0·NULL·빈 문자열·미측정을 구분한다.

변경 가능한 엔터티는 `created_at`, `created_by`, `updated_at`, `updated_by`, `row_version`을 갖는다. 불변 기록은 생성 정보와 지문을 갖고 내용 UPDATE·DELETE를 일반 앱 계정에 허용하지 않는다. 사용자 비활성화 시 참조를 연쇄 삭제하지 않는다.

노트번호 제안은 `NOTE-YYYY-000001`이며 YYYY는 생성 시점의 한국 연도이다. 연도별 번호 할당 행을 트랜잭션으로 갱신하고 유일 제약을 둔다. `MAX+1`로 발급하지 않는다. 결번을 허용하고 번호를 재활용하지 않는다. 실험일을 수정해도 노트번호를 다시 발급하지 않는다.

## 2. 핵심 관계

```text
User ── PermissionGrant(role.*) ── Project ── Note
                                      ├─ Experiment
                                      └─ Folder는 화면 분류만 담당

Note ── 0..1 NoteWorkingCopy
     ├─ 여러 NoteRevision ── ReviewRequest ── ReviewDecision
     ├─ 여러 Comment ── CommentRevision
     └─ 현재 확정본 ID → NoteRevision

Project ── FormulationTable(T36: 옛 Collection) ── Formulation (옛 자료실 배합은 table NULL)
Material / MaterialLot / SourceDocument / Template / Asset — 연구실 공통 하나(T36, 묶음 없음)
Formulation ── FormulationVersion ── FormulationComponent
Experiment ── ExecutionRecord ── Sample ── MeasurementResult ── 0..1 MeasurementItem (T28)
Experiment ── ExecutionRecord(차시, run_no) ── ExecutionFormulation(칸별) ── FormulationVersion (T30)
Experiment ── ExperimentAttachment ── AssetVersion (T30)
MeasurementTemplate ── MeasurementTemplateVersion(item_ids → MeasurementItem, 연구실 공통)
SavedComparison(formulation_ids·item_ids·excluded_run_ids·manual_rows, 모두 JSON) — 구성만, 실험 값 없음 (T33)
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
| User | id, login_name, display_name, password_hash, is_active, authz_epoch, initials, avatar | 로그인명 유일. `avatar`(T56, D-93): 프로필 사진 data URL, 기본 `""`(첫 글자), 32KB 이하 그림만(서비스 검증), 감사 대상 아님. 암호는 검증된 인증 모듈 처리. 사용자 삭제 대신 비활성화. `initials`(T32, A-84): 영문 대문자 2~5자, 기본 `""`(아직 없음), 빈 값이 아닌 것끼리 UNIQUE(`uniq_user_initials`, 서비스가 대문자로 저장해 대소문자 무시, 비활성 계정 포함 O-45). Manager가 추가·수정(`users.manage`), 바꿔도 이미 발급한 보고서 번호는 그대로 |
| UserSession | id, user_id, mode, authenticated_at, reauthenticated_at, expires_at, revoked_at | mode=WORKSPACE/REVIEW_ONLY. 사용자와 세션 활성 여부를 요청마다 검사 |
| AuthenticationEvent | id, user_id, kind, occurred_at, session_ref | 서명 재인증 근거. 암호·토큰 본문 저장 금지. **T36(A-101): 읽기 전용 보존** — 재인증이 없어져 새 행이 생기지 않고 스키마도 그대로다 |
| Folder | id, name, parent_id, display_order | 순환 금지. 권한 상속 없음 |
| Project | id, code, name, folder_id, status, created_by, formulation_format | code 유일. ACTIVE/~~CLOSED/~~ARCHIVED — T36(`projects/0004`, A-102): CHECK `project_status`는 `ACTIVE`·`ARCHIVED` 둘, 옛 `CLOSED` 행은 모두 `ARCHIVED`(`row_version` +1, 행위자 없는 감사기록 `project.lifecycle_changed`). 파일 저장 경로와 독립. formulation_format: HASH/F/PROJECT_SERIAL 또는 미정(T29: `PROJECT_EXP`는 기존 값만 유효, 새로 고르면 422 — A-49; 미정·`PROJECT_EXP`는 발급 때 `PROJECT_SERIAL`로 해석하고 저장하지 않음, D-34), 첫 배합번호 발급 뒤 변경 불가(T22). `created_by`는 프로젝트 정보 수정 권한의 기준(A-54). 생성자가 Author가 되지는 않는다(A-57) |
| ~~ProjectMembership~~ | ~~project_id, user_id, active~~ | T35(A-56)로 참여자 관리 끝점·서비스를 없앴고, **T36(`projects/0004`)에서 모델·테이블을 삭제했다**(D-29 → D-41 ⑩). 참여자 변경 감사기록은 남는다 |
| PermissionGrant | id, user_id, action, scope_type, scope_id, ownership_scope | T35(A-52)부터 **역할 3종만** 저장한다: `role.author`/SYSTEM, `role.approver`/SYSTEM, `role.manager`/SYSTEM (ownership은 항상 ANY, scope_id는 NULL). `role.author`는 처음 PROJECT/project_id 행이었으나 A-57(D-31, 2026-11-11)로 SYSTEM 한 행이 됐다(후속 마이그레이션이 합침, 되돌림 불가). 기능 코드별 행·COLLECTION 범위는 마이그레이션 `0004_roles`가 지웠다. T36(`authorization/0005`)은 `grant_scope_shape`에서 `COLLECTION`을 뺐다. 판정은 이 행 + 소유자(`created_by`·`responsible_user` 등) 검사. **역할 불변 조건(A-61, D-32)**: 모든 사용자는 `role.author`·`role.approver` 중 **정확히 하나**를 갖는다(계정 생성 시 Author, Manager가 `PUT /users/{id}/roles`로 토글). `role.manager`는 독립(0 또는 1행). DB 제약이 아니라 서비스(`set_roles`·계정 생성)와 마이그레이션(`0004_roles`·후속 이관)이 지키며, 둘 다 있는 잔존 데이터는 Approver로 본다 |
| ResponsibilityTransfer | id, object_type, object_id, from_user_id, to_user_id, reason, at | 작성자 ID를 변경하지 않고 현재 담당자를 인계 |
| HomeLayout | user_id(PK), order, hidden, shortcuts, updated_at | 사용자 1:1(`apps.accounts`, D-25). `shortcuts`(T56, A-235): 사이드바 바로 가기 화면 ID 0~5개 JSON 목록, NULL = 홈 앞 5개(이관 `accounts 0006`; `avatar`는 `0007`). `order`·`hidden`은 화면 ID 문자열 JSON 목록이며 허용 ID는 서버 레지스트리(`LAUNCHER_IDS`)가 정한다. 레지스트리 검증·정규화는 서비스가 하고 DB 제약은 아니다. 권한·표시 조건과 무관한 UI 설정이라 감사 대상이 아니다. 행이 없으면 기본 배치 |

PermissionGrant의 DB 제약(`grant_scope_shape`·`grant_ownership`)은 SYSTEM/PROJECT·SELF/ANY를 허용하지만(T36에서 `COLLECTION` 삭제), 서비스는 `role.*` 세 행(모두 SYSTEM)만 만든다. 역할은 Manager가 `PUT /users/{id}/roles`로 전체 교체하며 Author·Approver 중 하나만 고를 수 있다(둘 다 또는 둘 다 아님은 422, A-61). 역할 없는 사용자 상태는 없다. 프로젝트 생성은 역할을 바꾸지 않는다(A-57·D-31). 숨은 다단계 상속은 없다.

## 4. 자료 접근 범위와 기본 자료 모델

### 4.1 FormulationTable (T36까지 Collection)

**T36(2026-11-13, `catalog/0008`, D-41 ①):** 자료 묶음은 없어졌다. 배합표였던 `Collection` 행만 남기고 **제자리에서 `FormulationTable`로 이름을 바꿨다** — 행 ID·`Formulation` FK 값·URL(`/formulation-tables/{tid}`)·감사기록 `resource_id`가 그대로다. 남은 열은 `id`, `name`, `project`(NOT NULL), `table_columns`, `table_unit`, `table_role`, `table_code`, `table_position`이고 열 이름은 바꾸지 않았다. `scope`·`owner_user`·`is_formulation_table`·CHECK `collection_scope_shape`는 지웠다. 배합표가 아닌 묶음 행은 지웠다(가리키는 행이 남으면 마이그레이션이 실패한다). 원료·문서·템플릿·원본은 연구실 공통 하나이고 권한 대상은 `SYSTEM`이다(D-41 ②). 옛 감사기록은 `resource_type="collection"`으로 남고 새 기록은 `"formulation_table"`이다. PostgreSQL의 제약·색인 이름은 옛 이름(`catalog_collection_…`)이 남을 수 있고 동작에는 영향이 없다.

아래는 T36 이전 설명이다(옛 데이터·감사기록을 읽을 때 참고).

~~자료실의 묶음으로 `PERSONAL`, `PROJECT`, `LAB` 범위를 갖는다. PERSONAL은 owner_user_id 필수, PROJECT는 project_id 필수, LAB 생성은 Manager만 한다. 범위는 **누가 고치는지**를 뜻하며 열람을 막지 않는다: 로그인 사용자는 누구나 모든 묶음의 메타데이터(템플릿·원료·로트·배합·문서)와 **원본 파일**을 열람·다운로드한다(A-52·A-55). 수정은 PROJECT 범위 묶음(배합표)이면 Author(시스템 역할, A-57), 그 밖의 묶음이면 **만든 사람**만 한다(새 항목 등록은 누구나, 기존 항목의 새 버전·사용 중지는 만든 사람; 생성자 필드가 없는 문서 개정본은 누구나, D-26). 만든 사람이 비활성화되면 그 템플릿·배합은 아무도 고치지 않고 Author가 복사하거나 새로 만든다(A-58). 묶음 개념 자체는 A-56으로 삭제 예정이다.~~ 열람 규칙(로그인 전원 열람·원본 다운로드, A-52·A-55)과 수정 규칙(배합표는 Author ∧ 표 소유자, 그 밖은 새로 만들기 누구나·고치기 만든 사람)은 T36 뒤에도 같다.

원본 열람과 다운로드는 더 이상 별도 권한이 아니다(A-55). 원본의 존재·이름은 로그인 사용자에게 보인다. 원본 **바이트**는 덮어쓰지 않는다(규칙 7).

### 4.2 자료 엔터티

| 엔터티 | 주요 필드 | MVP 범위 |
|---|---|---|
| Experiment | id, project_id, code, title, ~~registration_status~~ status(T30), work_date, purpose, method, conclusion, slots, run_seq, measurement_template_version_id(T31), extra_item_ids(T31), row_version, created_by | 실험 고유 객체. UNIQUE(project_id, code). 여러 노트가 참조 가능. **T30(`catalog/0006`):** `status` `DRAFT`/`SUBMITTED`/`VOID`(CHECK `experiment_status`, 기본 `DRAFT`, 옛 `REGISTERED` 행은 `SUBMITTED`). 실험번호는 서버 발급 `T`+`work_date` `yymmdd`, 같은 프로젝트·같은 날 둘째부터 `-2`…(A-63, `Project` 행 잠금, 유일 범위 프로젝트·번호·실험일 불변 A-73). `work_date`는 실험일(규칙 8, 옛 행 NULL). `title`(300자)·`purpose`·`method`·`conclusion`(각 20,000자) 빈칸 허용. `slots` = 배합 칸 JSON `[{id, name}]` 1~6개(기본 `s1`). `run_seq` = 마지막 발급 차시 번호(재사용 없음). `row_version`은 첨부를 뺀 모든 쓰기가 올린다. 별도 버전 테이블 없음, 변경은 감사기록에 필드·해시·길이만(A-74). 수정·제출·폐기는 만든 사람만(A-52·A-72·A-75). **T31(`catalog/0007`):** `measurement_template_version_id` = 결과 표 기본 열(`MeasurementTemplateVersion` NULL·PROTECT, 버전 고정), `extra_item_ids` = 실험에서 더 넣은 항목 ID JSON list(기본 `[]`, 순서 보존, 템플릿 항목과 겹치지 않음). 열은 합쳐 40개까지. 프로젝트 기본 템플릿 없음(A-79) |
| Material | id, ~~collection_id,~~ code, name, supplier_name, grade, aliases | 원료·제품 식별. 수량·위치 필드 없음. T36: `collection` 삭제, `uniq_material_code`는 `UNIQUE(code)`(연구실 유일). 이관 때 겹친 코드는 `id`가 가장 작은 행만 두고 나머지에 `{code} ({옛 묶음 이름})`(그래도 겹치면 `(2)`…, 100자를 넘으면 앞부분을 줄여 접미사 보존)을 붙이고 행마다 감사기록 `material.code_deduplicated`(A-104). 과거 스냅샷의 코드 글자는 그대로 |
| MaterialLot | id, material_id, supplier_lot_code, received_date, notes | 원료 로트 추적. 필요 시 내부 로트 코드 별도. 재고 거래 없음 |
| Formulation | id, ~~collection_id~~ table_id(T36), code, code_key, seq, name, active | **T36:** `collection` → `table`(`FormulationTable`, NULL 허용). 배합표가 아닌 묶음에 있던 옛 배합은 `table` NULL로 **읽기 전용**(새 버전 409, A-103) — 새 행이 생기지 않으므로 표가 없는 행끼리의 코드 중복은 DB가 막지 않는다. `uniq_formulation_code`·`uniq_formulation_code_key`는 `(table, code)`·`(table, code_key)`. `seq`는 `table`이 있으면 그 프로젝트의 모든 표 기준. 배합의 지속적인 ID. 코드 유일성은 collection 범위. code_key(공백 제거)도 유일(D-18). seq는 표 순서(T29: 배합표 행은 **프로젝트의 모든 배합표** 기준 최대 + 1). 배합표 행의 배합번호는 **프로젝트 범위 유일**이며 `Project` 행 잠금 안에서 서비스가 검사한다(DB 제약은 collection 범위 그대로, D-34 ①). 프로젝트 배합표는 `Collection.is_formulation_table`(T29부터 프로젝트당 여러 개). 새 버전 권한: T29부터 소유자 = 감사기록 행위자 `creator_of`(`formulation.registered`, 없으면 `formulation.issued`)이고 Author ∧ (소유자 없음 ∨ 본인)(D-34 ⑤) |
| FormulationVersion | id, formulation_id, version_no, registration_status, frozen_metadata, created_by | 불변. REFERENCE_ONLY/STRUCTURED로 번호만 등록과 정식 내용 구분 |
| FormulationComponent | id, formulation_version_id, material_id, row_order, amount_decimal, unit, display_text | 기준 배합 표. 원본과 실제 실행값을 혼동하지 않음. T29: 배합표의 원료 열(`table_columns[].material_id`) 값은 `material_id`가 채워진 구성 행이 되고, 이름만 있는 열은 `material_id` NULL·`display_text`=열 이름 |
| TablePaste (T16) | id, project_id, raw_text, raw_sha256, unit, number_column, skipped_rows, created_by, created_at | 불변. 기존 시트 붙여넣기 원문(고정 사본)과 건너뛴 행 |
| NoteTableInsert (T16) | id, note_id, source_project_id, formulation_version_ids, column_ids, columns_snapshot, include_remark, draft_version_after | 불변. 배합표 행·열을 노트 표로 넣은 공개 이력 |
| ExtractionInsert (T17) | id, note_id, asset_version_id, extractor_id, extractor_version, segment_ids, locators, draft_version_after | 불변. 확인 후 본문에 넣은 추출 조각과 원본 위치 |
| Note.copy_mode (T18) | copied_from_id, copy_mode(NEW_EXPERIMENT/FOLLOW_UP) | 복제·후속 기록의 원본 노트 연결. 결과·서명·검토는 옮기지 않음 |
| Collection 배합표 필드 (T16·T29) → T36부터 `FormulationTable`의 열(§4.1) | ~~is_formulation_table~~(T36 삭제), table_columns[{id,name,kind,material_id?}], table_unit(%/g), table_role(T29), table_position(T29) | T29(`catalog/0005`)에서 `one_formulation_table` 제약을 지워 **프로젝트당 배합표 여러 개**. `table_role`은 역할 표기(상도·하도 등 자유 글자, 50자, 기본 `""`, 번호에 넣지 않음 — ~~O-28~~ A-65, 소유자가 고치거나 비움 — A-67), **`table_code`(2026-11-11, A-65·D-35, 설계 제안)**는 표 약어(영문자·숫자 1~10자, 프로젝트 안 대소문자 무시 유일, 생성 때 필수·불변, 기존 기본 표는 `NULL`). 코드가 있는 표의 번호는 `{project_abbr}-{table_code}-{NNN}`이고 **일련번호 범위 = 그 표**(코드 없는 기존 표만 프로젝트 범위, D-34 ①). 표 소유자 = 표 생성 감사기록 행위자 → `Project.created_by` → 없으면 Author 누구나(A-66). 표는 삭제하지 않는다(A-67). `table_position`은 프로젝트 안 순서(기본 1, 새 표는 최대 + 1). **기본 표 = `table_position` 최솟값**(동률이면 `name`). 열의 `material_id`는 원료 열(NUMBER 고정)이고 `name`은 추가 시점 원료 이름 스냅샷(O-30 → 확정 A-68), 기존 열은 키 없음. 행 값은 FormulationVersion.frozen_metadata(cells·remark·unit·source, 복사는 `source.copied_from`) |
| ExecutionRecord | id, experiment_id, formulation_version_id, executed_date, record_status, run_no(T30), created_by | 실제 수행 기록 = 실험의 **차시**(T30). `run_no`는 `UNIQUE(experiment, run_no)` `uniq_run_no`, 지운 번호를 다시 쓰지 않는다. `formulation_version_id`는 T30부터 읽지·쓰지 않는다(값은 `ExecutionFormulation(s1)`로 이관, 열 삭제는 D-29 정리 때) |
| ExecutionFormulation (T30) | id, execution_id, slot_id, formulation_version_id | 차시 × 배합 칸 = 배합 버전 하나(`UNIQUE(execution, slot_id)` `uniq_run_slot`, 둘 다 PROTECT). 행이 없으면 빈 칸. 연결 시점 최신 버전 고정, 같은 프로젝트 배합만 |
| ExperimentAttachment (T30) | id, experiment_id, asset_version_id, caption, added_by, added_at | `UNIQUE(experiment, asset_version)`. 원본은 ~~LAB 묶음 `실험 첨부`에~~ `Asset.for_experiment=True`로 올린다(T36, §8). 붙이는 원본이 `for_experiment`가 아니면 422. 연결을 지워도 원본 바이트는 남는다(규칙 7). 제출 전 실험의 첨부 원본과 붙이지 않은 원본은 올린 사람만 본다(A-77) |
| ExecutionMaterial | execution_id, material_lot_id, actual_value, unit | 실제 기록 출처. 작성만으로 재고를 차감하지 않음 |
| Sample | id, experiment_id, execution_id, code, description, is_table(T31) | 시료 식별·실험 연결. 보관 위치 없음. **T31 표용 시료**: `is_table` true(`catalog/0007`에서 추가, 옛 행 False)이고 `execution_id`가 그 차시. 차시마다 하나, 결과 표에 첫 값을 넣을 때 생기고 값이 모두 비면 지운다. 코드는 `R{run_no}`, 이미 쓰였으면 `R{n}-T`, `R{n}-T2`… 중 첫 빈 코드. 옛 `POST /samples`는 `^R\d+(-T\d*)?$` 코드를 거부한다. 옛 시료(`is_table` false)는 표에 보이지 않는다 |
| MeasurementResult | id, sample_id, metric_name, **item_id (T28 nullable → T31 NOT NULL)**, value_text, value_decimal, unit, value_status, method, conditions, source_version_id, source_locator, origin_key | 결과 값·단위·조건·출처. 값 없음 상태를 숫자 0으로 대체하지 않음. `item_id`는 `measurements.MeasurementItem` PROTECT FK. **T31(`catalog/0007`)**: `item_id` NOT NULL(적용 전 0004 규칙으로 미연결 행을 채움). CHECK `measurement_value_status` = MEASURED → `value_text` 있음, NOT_MEASURED·INVALID → `value_decimal` NULL, BELOW_LIMIT·ABOVE_LIMIT는 한계값을 `value_decimal`에 둘 수 있음. 결과 표 셀 = 표용 시료의 결과 한 행, `value_text`는 입력 원문(1~50자, A-81). 상태: NUMBER 수 → MEASURED + 수(소수 10자리 반올림), `<n`·`>n`(≤ ≥ ≦ ≧ 포함) → BELOW/ABOVE_LIMIT + n, 그 밖 글자 → NOT_MEASURED; GRADE·TEXT → MEASURED + `value_decimal` NULL. 분석 집계는 MEASURED ∧ `value_decimal` 있음. `metric_name`·`unit`은 저장 시점 항목 이름·단위 스냅샷. 옛 `POST /measurement-results`는 이름·단위 키가 같은 항목에 연결하고 없으면 422 |
| SourceDocument | id, ~~collection_id,~~ type, title, material_id, supplier_name | SDS/MSDS/TDS/COA/RAW/OTHER. 생성자 필드 없음 → 새 개정본 추가는 로그인 사용자 누구나(D-26). T36: `collection` 삭제, `created_by`는 추가하지 않았다(D-26 재검토 결과) |
| SourceDocumentVersion | id, document_id, revision_code, issued_date, asset_version_id | 문서 개정본 불변. 최신본과 과거 참조본 동시 유지 |
| DocumentLotLink | document_version_id, material_lot_id | COA 등 특정 문서와 로트의 연결 |

문서·배합·자료 레코드가 원본 없이 작성된 경우 출처 종류를 `MANUAL_ENTRY`로 표시한다. 파일이 있다는 사실만으로 검증 완료로 바꾸지 않는다. 구조화 데이터를 만들지 못한 원본은 파일과 식별 메타데이터만으로 우선 보관할 수 있다.

## 5. 템플릿

| 엔터티 | 주요 필드 | 규칙 |
|---|---|---|
| Template | id, name, active, ~~collection_id~~, is_default | 사용 중지 가능. ~~생성자 필드가 없어 새 버전·사용 중지·기본 지정 권한은 첫 버전의 `created_by`로 판단(버전이 없으면 누구나, PROJECT 묶음이면 Author, D-26).~~ 새 버전·사용 중지는 만든 사람(감사기록 `template.created` 행위자). 만든 사람이 비활성화되면 아무도 고치지 않는다(A-58). **T36(`templates/0002`):** `collection` 삭제, 연구실 공통 하나. `one_default_template` = `UNIQUE(is_default) WHERE is_default` — 연구실에 기본 템플릿 하나, 지정은 Manager. 이관: LAB 묶음의 기본 템플릿 중 `id`가 가장 작은 것만 기본으로 남기고 개인·프로젝트 묶음의 기본 지정은 내렸다(D-41 ④) |
| TemplateVersion | id, template_id, version_no, schema_version, field_schema, initial_body, created_by | 불변. UNIQUE(template_id, version_no) |

노트는 사용한 TemplateVersion을 가리키고 생성 당시 기본 내용을 작업 초안에 복사한다. 템플릿 최신 버전을 조회해서 기존 노트 렌더링을 바꾸지 않는다.

### 5.1 측정 항목·측정 템플릿 (T28, 2026-11-11, `apps.measurements`)

노트 템플릿과 **별개 모델**이다(기획안 §3.2). `Collection`에 묶지 않는다 — 연구실 공통 하나(A-56). 세부·근거는 [T28 명세 2장](t28-measurement-items-spec.md), 설계 판단은 D-33.

| 엔터티 | 주요 필드 | 규칙 |
|---|---|---|
| MeasurementItem | id, name(200), key(320), unit(30, blank), kind(NUMBER/GRADE/TEXT — TEXT는 T31 `measurements/0002`, A-64. TEXT는 단위 선택·`grade_options` 비움), grade_options(JSON list), active, created_by(**nullable**, PROTECT), created_at | `UNIQUE(key)` `uniq_measurement_item_key`, CHECK `measurement_item_kind`. `key` = 정규화한 이름 + `` + 정규화한 단위(각각 NFKC → 소문자 → 모든 공백 제거). 단위가 다르면 다른 항목(A-62). 삭제 금지(`delete()` 예외), 사용 중지만. 이름·단위를 바꾸면 key 재계산. **`created_by` NULL = `metric_name` 이관으로 생긴 항목**이며 "만든 사람"이 없어 Author 누구나 고친다(D-26의 "첫 버전 작성자" 판정과 다른 점) |
| MeasurementTemplate | id, name(200), active, created_by(NOT NULL, PROTECT), created_at | 삭제 금지, 사용 중지만. 이름 유일성 없음. `is_default` 없음(프로젝트별 기본 템플릿은 T31) |
| MeasurementTemplateVersion | id, template_id, version_no, item_ids(JSON list of UUID str, 순서 보존), created_by, created_at | 불변(`ImmutableModel`). `UNIQUE(template_id, version_no)` `uniq_measurement_template_version`. 생성 시 `item_ids`는 1개 이상·중복 없음·모두 존재하고 `active`인 항목. 항목 **ID**를 가리키므로 스냅샷이 아니다 — 항목 이름·단위를 고치면 모든 버전이 새 값으로 보인다(감사기록 `measurement_item.updated`에 전·후 요약) |

`item_ids`를 중간 테이블이 아니라 JSON으로 두는 이유는 `Collection.table_columns`·`NoteTableInsert.formulation_version_ids` 선례와 같고 버전이 불변이라 조인 갱신이 없기 때문이다. DB 수준 참조 무결성은 없지만 항목 삭제가 금지되어 ID가 사라지지 않는다. 마이그레이션 `catalog/0004_measurement_item_fk`는 `MeasurementResult.metric_name`을 정규화 키로 묶어 항목을 만들고(이름·단위는 다수결, 동률 사전순) 모든 결과의 `item`을 채운다. 되돌림은 FK만 지우고 항목은 남긴다(해 없음).

### 5.2 저장한 비교 표 (T33, 2026-11-11, `apps.analytics`)

측정 결과 비교 표(A-56·FR-032)의 **구성**만 저장한다(A-92). 실험에서 온 행과 값은 **저장하지 않고** 열 때마다 보는 사람의 열람 범위(`experiments.visible`)로 다시 읽는다. 직접 입력 행(A-93)만은 그 표에만 있는 값이라 **표 안에** JSON으로 둔다 — `MeasurementResult`·`Sample`에 넣지 않으므로 출처·이전 값 보존이 없다. 세부는 [T33 명세 2장](t33-result-comparison-spec.md), 설계 판단은 D-39.

| 엔터티 | 주요 필드 | 규칙 |
|---|---|---|
| SavedComparison | id, name(100), created_by(FK user, PROTECT — 소유자, 인계 없음), formulation_ids(JSON, 0~50, 넣은 순서), item_ids(JSON, 0~40), excluded_run_ids(JSON, 0~500 — 있는 차시인지 검사하지 않음), manual_rows(JSON, 0~20 `[{label, cells: {item_id: 원문}}]`, 이름·셀 1~50자, 셀 키는 `item_ids`에 든 것만, 원문만 저장하고 상태는 읽을 때 `results.interpret`), row_version, created_at, updated_at | 이름 유일성 없음. 삭제는 **행 삭제**(보기 설정이지 기록이 아님, 규칙 5 대상 아님) + 감사기록. 없는 배합·항목·차시 ID는 읽을 때 건너뛴다 |

마이그레이션 `analytics/0001_initial`(새 테이블만, 기존 테이블 변경 없음). 옛 백업에는 이 레코드가 없을 뿐이라 복원 보정이 필요 없고, 새 백업은 `apps.get_models()`로 자동 포함한다.

## 6. 노트·작업 초안·제출 개정본

### 6.1 Note

주요 필드: `id`, `display_number`, `project_id`, `author_user_id`, `responsible_user_id`, `workflow_state`, `lifecycle_state`, `latest_submitted_revision_id`, `latest_finalized_revision_id`, `copied_from_note_id`, `created_at`.

workflow_state는 DRAFT/SUBMITTED/RETURNED/FINALIZED이고 lifecycle_state는 ACTIVE/ARCHIVED/VOID이다. 화면 상태는 두 필드를 조합한다. project_id는 MVP에서 생성 후 변경하지 않는다. author_user_id는 최초 작성자를 보존한다. `responsible_user_id`가 수정·제출·정정의 소유자 기준이다(T35).

**T32(2026-11-11, A-51·A-84, D-38):** `project_id`는 NULL 허용이다. 새 보고서는 NULL이고 옛 노트는 값을 그대로 둔다(읽기용 "옛 프로젝트", 규칙 10). `display_number`에 `UNIQUE`(`uniq_note_display_number`). 새 보고서 번호는 `{이니셜}-{yymmdd}-{n}`이며 `ReportCounter(initials, day, last_seq)`(`UNIQUE(initials, day)`)를 `select_for_update`로 잠가 발급한다 — 날짜는 만든 날(서버·Asia/Seoul), 이니셜은 만드는 시점 값, 키가 이니셜이라 이니셜이 다른 계정으로 넘어가도 같은 날 번호가 이어진다. `Note.seq`는 새 보고서에서 그 (이니셜, 날짜)의 `n`이다. 옛 번호용 `NoteCounter`는 남긴다.

latest_finalized_revision_id는 정정 초안을 만드는 동안에도 기존 확정본을 가리킨다. 여러 최종본을 삭제하며 하나만 유지하는 구조가 아니다.

### 6.2 NoteWorkingCopy

노트당 최대 한 개의 활성 작업 초안이다. 필드: `note_id`, `base_revision_id`, `row_version`, `title`, `work_date`, `purpose`, `result_summary`, `interpretation`, `formulation_description`, `body_json`, `body_schema_version`, `template_version_id`, `primary_experiment_state`, `primary_experiment_id`, `experiment_none_reason`, `primary_formulation_state`, `primary_formulation_version_id`, `formulation_none_reason`, `amendment_reason`, `no_experiments`(T32). 결과 상태(`result_status`)는 A-123(2026-11-19)으로 지웠다(옛 개정본 스냅샷에는 남아 있다).

**T32(2026-11-11, A-51·A-85, D-38):** 대표 실험·배합 열 6개(`primary_*`·`*_none_reason`)와 CHECK 2개는 **옛 데이터용으로 남기고 새 코드는 쓰지 않는다**(기본 `UNSET`). 대신 **포함한 실험 목록** `NoteExperiment`(`id`, `note`(PROTECT, related `experiment_links`), `experiment`(PROTECT, related `report_links`), `excerpts` JSON 목록 — 한 건 `{at, by, parts, run_nos}`, `added_by`, `added_at`; `UNIQUE(note, experiment)`)와 `no_experiments`(명시적 없음, 사유 없음)를 둔다. 상태는 저장하지 않고 계산한다: 연결이 있으면 `INCLUDED`, 없고 `no_experiments`면 `NONE`, 둘 다 아니면 `UNSET`. 연결이 있으면 `no_experiments`는 false(서비스 불변식). 들어가는 실험은 `SUBMITTED`만(A-85). 아래 번호 상태 표와 동일 프로젝트 제한은 옛 노트(T32 이전) 설명이다. 이관(`notes/0005`): 제출된 실험에 `LINKED`인 옛 초안 → 연결 1건, `NONE` → `no_experiments`, 초안 실험에 걸린 `LINKED`는 옮기지 않음.

**T37(2026-11-13, A-106, D-42): 본문 표 칸 서식.** 모델·테이블·마이그레이션 변경 없음, `body_schema_version`은 2 그대로(v2에 선택 속성만 더함, 옛 본문 변환 없음). 서식은 `body_json`(초안·개정본 스냅샷) 안 `tableCell`·`tableHeader` 노드의 `attrs`에 산다. 값은 이름표(토큰)뿐이고 CSS 글자는 저장하지 않는다. 실험 결과 표(`catalog`)에는 서식·병합 자리가 없다.

| 속성 | 뜻 | 허용 값(`null`·없음 = 기본) |
|---|---|---|
| `bg` | 배경색 | `yellow` `green` `blue` `red` `purple` `gray` |
| `size` | 글자 크기(칸 전체) | `S` `L` `XL` |
| `bw` | 테두리 굵기(px, 네 변) | 정수 `2` `3` |
| `bc` | 테두리 색(네 변) | `black` `red` `blue` `green` `gray` |
| `colspan`·`rowspan` | 병합(덮인 칸은 노드 없음) | 정수 1~100 |
| `colwidth` | 열 너비 | `null` 또는 정수 0~10000의 목록(100개 이하) |
| `align` | 정렬 | `null` `left` `center` `right` |

구조 제약: `table`의 자식은 `tableRow`만, `tableRow`의 자식은 `tableCell`·`tableHeader`만. 표 한 줄 너비(병합·위에서 내려온 `rowspan` 포함) 100칸 이하, 본문 전체 표 칸 수(줄 수 × 너비 합) 25,000 이하. `orderedList.start`는 `null` 또는 정수 0~1,000,000. 검사·API 오류는 [API 5.2 본문 형식 검사](api-and-permissions.md#52-초안-수정과-etag) 참고.

번호 상태의 제약은 다음과 같다.

```text
UNSET → 참조 ID NULL, 없음 사유 NULL
LINKED → 참조 ID NOT NULL, 없음 사유 NULL
NONE → 참조 ID NULL, 사용자가 선택한 없음 상태 기록
```

초안에서 UNSET·빈 제목·빈 결과를 허용한다. 제출 서비스가 필수 조건을 검사한다. 작업 초안의 대표 실험 project_id는 노트 project_id와 일치해야 한다. 추가 관련 실험도 MVP에서는 동일 프로젝트로 제한하는 제안이다. 다른 자료 collection의 배합 연결은 열람(로그인)만 필요하다(A-52).

### 6.3 ~~DraftCheckpoint~~ (A-105로 삭제)

**A-105(2026-11-13): 테이블 삭제.** 실제 옛 데이터가 없어 `DraftCheckpoint` 모델·테이블을 지웠다(마이그레이션 `notes/0006_delete_draftcheckpoint`, O-59 해소). 아래는 이전 기록이다.

`id`, `note_id`, `working_copy_version`, `snapshot_json`, `snapshot_hash`, `actor_id`, `saved_at`, `request_key`.

~~서버가 저장 성공을 확인한 실제 변경마다 전체 작업 스냅샷을 추가한다. 동일 내용 저장은 건너뛸 수 있다.~~ 기본 정책은 보존이며 용량 문제로 임의 정리하지 않는다. 체크포인트는 사용자에게 보이는 공식 개정번호가 아니다.

**T36(2026-11-13, A-89·D-41 ⑧): 읽기 전용 보존.** 초안 저장은 체크포인트를 만들지 않는다(자동저장·비교 후 갱신·감사기록 `note.draft_saved`는 그대로). 목록·복원 끝점은 없어졌고 화면·API도 두지 않는다(O-59 임시 기준). 이미 쌓인 행·테이블·스키마는 그대로이며 백업 세트에 계속 들어간다.

### 6.4 NoteRevision

`id`, `note_id`, `revision_no`, `base_revision_id`, `snapshot_schema_version`, `snapshot_json`, `snapshot_hash`, `submitted_by`, `submitted_at`, `amendment_reason`.

제출할 때 생성되는 불변 전체 스냅샷이다. UNIQUE(note_id, revision_no). v1 반려 후 수정 제출은 v2, 확정본 정정 제출도 다음 번호이다. 같은 노트 ID를 유지한다.

snapshot_json에는 본문·필수 필드·당시 코드와 표시명·템플릿 버전·자료 참조·첨부 버전·지문·선택 표 내용·원본 선택 사본·실제 작성 및 제출자 구분을 포함한다. UI 렌더링의 기준은 스냅샷이고 검색·관계 인덱스는 여기서 파생한다.

**T32(2026-11-11):** 새 스냅샷은 `"schema": 2` — `project`는 옛 노트면 `{id, code, name}`·새 보고서면 `null`, `no_experiments`, `experiments: [{id, code, title, project, excerpts}]`, `name`(`제목_V{n}`)을 담고 `primary_*` 키는 넣지 않는다. 옛 행(`schema 1`)은 그대로이며 이력·비교·복사·검색·검토 화면은 둘 다 읽는다.

참조 레코드의 최신 이름을 매번 조회해서 과거 제출본의 이름·배합·단위를 바꾸지 않는다. 참조 자료는 고유 ID뿐 아니라 당시 사용한 값도 고정한다. 첨부 파일명 가림(‘접근 제한 원본’)은 A-55로 없앴다.

### 6.5 RevisionReference / DraftReference

관계 검색용 인덱스이다. `owner_id`, `target_type`, `target_id`, `target_version_id`, `relation_kind`, `display_snapshot`, `visibility_class`를 둔다. 허용된 target_type만 사용하고 실제 대상 존재·프로젝트·버전을 서비스에서 검사한다. 고정 스냅샷과 인덱스를 같은 트랜잭션에서 만든다.

## 7. 검토·서명·댓글

| 엔터티 | 주요 필드 | 제약 |
|---|---|---|
| ReviewRequest | id, note_revision_id, reviewer_id, status, row_version, requested_at, decided_at | OPEN/APPROVED/RETURNED. 하나의 개정본에 지정 검토자 1인 제안. 중복 결정 방지. 검토자는 시스템 Approver(A-53) |
| ReviewDecision | id, review_request_id, decision, reason, actor_id, at | 불변. 반려는 사유 필수 |
| ~~InternalAttestation~~ | ~~id, note_revision_id, content_hash, actor_id, actor_name_snapshot, kind, statement_version, auth_event_id, occurred_at~~ | **A-105(2026-11-13)로 삭제**(마이그레이션 `reviews/0002_delete_internalattestation`). 실제 옛 데이터가 없어 테이블과 읽는 코드(개정본 `attestations`, 내보내기 옛 서명 블록, 이력 화면 옛 서명)를 지웠다. ~~AUTHOR_SUBMIT/REVIEW_APPROVE. 사용자·해시·시각·의사표시 연결. 외부 인증 토큰 없음. **T36(A-101): 읽기 전용 보존** — 새 행이 생기지 않고(제출·승인 모두 서명 없음), 옛 행은 이력·내보내기·백업 지문에서 그대로 읽힌다(`ImmutableModel`, 수정·삭제 거부)~~ |
| Comment | id, note_id, target_revision_id, author_id, latest_comment_revision_id, withdrawn_at | 특정 개정본에 대한 의견인지 전체 노트 후속 의견인지 표시 |
| CommentRevision | id, comment_id, version_no, text, actor_id, at | 원문 수정·철회 전 내용을 보존 |
| Notification | id, recipient_id, kind, target_type, target_id, dedup_key, read_at, cleared_at, created_at | OPEN 검토 요청 등과 연결. 목록 반환 전 대상 권한 검사 |

**T36 이후 "누가·언제 승인했나"의 출처**는 불변 `ReviewDecision`이다. 개정본 응답·내보내기의 `decisions`는 그 개정본 검토 요청의 `ReviewDecision`을 `at` 순으로 보이며, `ReviewDecision`에는 이름 스냅샷이 없어 `actor_name`은 **지금** 표시명이다~~(옛 서명의 `actor_name_snapshot`은 당시 이름)~~(A-105: 옛 서명 테이블 삭제). 제출자·제출 시각은 `NoteRevision.submitted_by`·`submitted_at`·스냅샷의 표시명이다.

서명 레코드로 암호학적 제3자 증명이나 외부 시점인증이 존재한다고 주장하지 않는다. 권한 있는 운영자가 앱 외부에서 데이터를 바꿀 수 있는 위협은 별도 보존·감사 경계로 관리한다.

## 8. 원본·추출본

| 엔터티 | 주요 필드 | 규칙 |
|---|---|---|
| Asset | id, ~~collection_id,~~ owner_user_id, display_name, current_version_id, for_experiment(T36) | 논리 파일. 열람·다운로드는 로그인 사용자 전원(A-55), 새 버전 업로드는 `owner_user`만. **T36(`assets/0002`):** `collection` 삭제, `for_experiment`(불리언, 기본 False) 추가 — 옛 `실험 첨부` 묶음(LAB)의 원본은 True로 이관. True인 원본은 제출된 실험에 붙기 전까지 올린 사람만 보고(A-77) 원본 목록에 나오지 않는다. `UploadSession`도 `collection` 대신 `for_experiment`를 들고 있다가 새 Asset에 옮긴다(기존 원본의 새 버전이면 원본의 값 유지) |
| AssetVersion | id, asset_id, version_no, original_filename, storage_key, byte_size, sha256, declared_type, detected_type, uploaded_by, uploaded_at, scan_state | 파일 바이트 불변. 검사 전 접근 금지 |
| ExtractionArtifact | id, asset_version_id, extractor_id, extractor_version, status, text_object_key, table_object_key, locator_manifest, error_code | 원본과 분리. 동일 원본·추출기 조합 중복 제어 |
| NoteAssetLink | note_id 또는 revision_id, asset_version_id, caption, purpose, visibility_mode | 원본 버전 고정 |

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
| AuditEvent | id, actor_id, action, resource_type, resource_id, before_ref, after_ref, at, request_id, reason | 추가 전용. 본문 전체를 일반 로그에 복제하지 않음 |
| IdempotencyRecord | actor_id, action, target_key, request_key, payload_hash, outcome_ref, created_at | 고유 조합으로 1회 처리. 결과 재사용 전 현재 권한 확인 |
| BackgroundJob | id, type, input_ref, dedup_key, state, attempt_count, lease_until, next_attempt_at, output_ref, error_code | 재시도·중단 회복 |
| SearchDocument | id, owner_type, owner_id, version_id, text, source_locator, indexed_at | 현재 권한으로 필터(제출본·원본은 전원, 초안은 본인만). T36(`search/0002`): `collection_id` 열 삭제(색인은 다시 만들 수 있는 파생 데이터) |
| ExportJob | id, requester_id, scope_manifest, fixed_revision_ids, status, package_key, package_hash, expires_at, restriction_manifest | 대상 고정. 생성·다운로드 각각 권한 검사. ~~`mode`는 GENERAL만(ARCHIVE는 A-56으로 삭제, 열은 남김).~~ T36(`exports/0003`): `mode` 열·입력·응답·매니페스트 키 삭제. `project_id`는 NULL 허용(T32, `exports/0002`): 노트 하나 내보내기는 프로젝트 없는 보고서도 되고, 프로젝트 범위는 그 프로젝트의 옛 노트만 담는다 |
| BackupRun | id, started_at, finished_at, backup_set_id, manifest_ref, result | DB·파일·설정의 일관된 백업 세트 |
| RestoreDrill | id, backup_set_id, environment_ref, checks, started_at, finished_at, result, evidence_ref | 실제 복구 점검 결과. 미실시와 성공 구분 |
| HealthObservation | id, component, status, observed_at, safe_detail | 제한된 운영 정보 |

IdempotencyRecord의 최소 처리 영수증은 해당 업무 기록 보존기간 동안 유지하는 제안이다. 민감한 요청 본문이나 장기간 유효한 다운로드 URL을 응답 캐시로 저장하지 않는다. 자동저장 요청키는 ~~체크포인트와 연결해~~ `IdempotencyRecord`로 장기 중복을 판별한다(T36부터 체크포인트 없음).

## 11. 주요 무결성·색인

| 규칙 | 시행 위치 |
|---|---|
| 노트 display_number 유일, ID 불변 | DB 유일 제약(`uniq_note_display_number`, T32)·서비스 |
| 보고서 번호 발급은 (이니셜, 날짜)별로 직렬 | `ReportCounter` `UNIQUE(initials, day)` + 행 잠금(T32) |
| 계정 이니셜 유일(빈 값 제외, 대소문자 무시) | `uniq_user_initials`(조건부 UNIQUE) + 대문자 저장, `IntegrityError → 422`(T32) |
| 한 보고서에 같은 실험은 한 번 | `NoteExperiment` `UNIQUE(note, experiment)`(T32) |
| 실험 code는 프로젝트 안에서 유일 | DB 유일 제약 |
| 같은 실험 참조 노트 여러 개 허용 | Note의 experiment 참조에 유일 제약을 두지 않음 |
| 노트당 활성 작업 초안 최대 1개 | NoteWorkingCopy.note_id 유일 |
| 노트 개정번호 유일 | UNIQUE(note_id, revision_no) |
| 상태 전이는 잠금·버전 검사 후 수행 | 업무 서비스 + 트랜잭션 |
| 과거 제출·서명·원본 내용 덮어쓰기 금지 | 제한 DB 권한·업무 서비스·보존 사본 |
| 원료 로트와 COA 연결 유지 | FK 보호·삭제 제한 |
| 제출 스냅샷의 첨부 바이트 존재·CLEAN | 제출 서비스 |
| 남의 초안이 검색 개수에 포함되지 않음 | 정책이 적용된 DB 검색 |
| 복사·집계가 재고 동작을 유발하지 않음 | 재고 모델·이벤트 자체를 만들지 않음 |
| 사용자마다 `role.author`·`role.approver` 중 정확히 하나(A-61) | 권한 서비스(`set_roles`·계정 생성)·마이그레이션. DB 제약 아님 |
| 측정 항목 정규화 키 유일(T28, `uniq_measurement_item_key`), 템플릿 버전 번호 유일(`uniq_measurement_template_version`) | DB 유일 제약 + 서비스의 사전 검사(422)·`IntegrityError → 422`. 항목·템플릿은 삭제 금지(모델 `delete()` 예외), 버전은 불변 |
| 원료 코드 연구실 유일(T36, `uniq_material_code` = `UNIQUE(code)`) | DB 유일 제약 + 서비스 422 `이미 있는 원료 코드입니다.` |
| 기본 템플릿 연구실에 하나(T36, `one_default_template` = `UNIQUE(is_default) WHERE is_default`) | DB 조건부 유일 제약 + Manager만 지정 |
| 프로젝트 상태 둘(T36, CHECK `project_status` = `ACTIVE`·`ARCHIVED`) | DB CHECK + 서비스 `TRANSITIONS` |
| ~~묶음 범위 모양(CHECK `collection_scope_shape`)~~ | T36에서 열과 함께 삭제 |

B-tree 후보: 프로젝트·상태·업무일·작성자·코드·원본 버전 참조. 텍스트 GIN 후보: SearchDocument.text의 pg_trgm. 실제 실행계획·성능 시험 후 적용한다. 외부 자료 근거는 [S03](../references/sources.md#s03)을 참고한다.

## 12. 마이그레이션과 내보내기

새 필드 도입은 기본값·기존 데이터 변환·이전 코드 호환·롤백 또는 복구 가능성을 정의한다. 제출 스냅샷 JSON의 schema_version별 읽기 경로를 보존하고 새 스키마로 과거 원본을 덮어쓰지 않는다. 데이터만 바꾸는 마이그레이션도 되돌릴 수 없으면 그렇게 적는다(예: `authorization/0004_roles`는 옛 grant를 지우므로 적용 전 백업 필수. A-57의 `role.author` PROJECT→SYSTEM 이관과 A-61의 Author·Approver 배타 정리(둘 다 → Approver, 둘 다 아님 → Author)도 같다, D-31·D-32). `catalog/0004_measurement_item_fk`(T28)의 데이터 이관은 되돌려도 만든 측정 항목이 남는다(FK만 제거, 해 없음). `notes/0005_report`(T32)는 되돌림이 `noop`이지만 프로젝트 없는 보고서가 하나라도 생긴 뒤에는 `Note.project` NULL 허용을 되돌릴 수 없다(적용 전 백업). 옛 백업 복원은 `operations/backup.py`의 `_upgrade_legacy_notes`가 같은 이관 규칙을 적용한다.

**T36(2026-11-13, D-41 ⑫)** 마이그레이션 7개: `templates/0002_lab_common`, `assets/0002_drop_collection`, `search/0002_drop_collection_id`, `catalog/0008_formulation_table`, `projects/0004_two_states`, `exports/0003_drop_mode`, `authorization/0005_drop_collection_scope`. 이 중 **`catalog/0008`·`projects/0004`·`templates/0002`·`assets/0002`는 되돌릴 수 없다**(묶음 소속·`CLOSED` 값·참여자 행을 버림, 원료 코드 변경) — 적용 전 백업 필수. `authorization/0005`도 되돌림이 없으나 실질 영향이 없다(0건 예상). `search/0002`·`exports/0003`은 되돌릴 수 있다(`mode`는 기본값 `GENERAL`로 되살아남). ~~`reviews`·`notes`·`accounts`에는 마이그레이션이 없다(서명·체크포인트·재인증 이벤트 테이블 그대로).~~ ~~구버전 백업 복원은 변환 사슬의 `_upgrade_legacy_projects`(`CLOSED` → `ARCHIVED`, `projectmembership`·`ExportJob.mode` 버림)와 `_upgrade_legacy_collections`(배합표 묶음 → `catalog.formulationtable`, 그 밖의 묶음 버림, `Formulation.table`, 원료 코드 정리, 템플릿 기본 지정, `Asset.for_experiment`, grant 범위 `COLLECTION` 버림)가 마이그레이션과 같은 규칙으로 변환하고, 서명·인증 이벤트·체크포인트 레코드는 그대로 복원한다. 두 경로의 일치는 `ops/restore/test_upgrade.sh`(2A·2B, `ops/restore/t36_check.py`)와 `tests/integration/test_t36_migrations.py`가 확인한다.~~ **→ A-105(2026-11-13):** 구버전 백업 복원 변환(`_upgrade_legacy_*` 5개)과 `test_upgrade.sh`·`t36_check.py`를 지웠다 — 스키마가 다른 백업은 변환하지 않고 거부한다. T36 마이그레이션은 그대로 두고(빈 DB에서 실행, 실제 옛 데이터가 없어 적용 전 백업 경고는 해당 없음) `tests/integration/test_t36_migrations.py`가 확인한다. 이어 `reviews/0002_delete_internalattestation`·`notes/0006_delete_draftcheckpoint`로 서명·체크포인트 테이블을 지웠다(`AuthenticationEvent`는 유지).

구조화 내보내기는 UUID·표시 번호·원본 버전·날짜·단위·스키마 버전을 포함한다. CSV 등 표시 파일은 부가 자료이며 JSON과 원본이 없는 상태를 전체 데이터 이전 완료라고 부르지 않는다. 내보내기 패키지에는 요청자가 볼 수 있는 모든 첨부 원본이 들어가며(A-55), `restrictions`는 빈 목록이다.
