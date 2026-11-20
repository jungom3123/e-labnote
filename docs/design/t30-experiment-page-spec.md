# T30 실험 페이지 구현 명세

> 설계 제안 · 갱신: 2026-11-11 · 관련: [기획안 구현 계획 §1 실험·§2·§3(1·6·7)·§4 T30·§5·§8.1](../plans/sketch-pages-plan.md), [결정 기록 A-29·A-30·A-41·A-44~A-46·A-49·A-50·A-52·A-55·A-57·A-58·A-61·A-63·A-78·A-65·A-66·A-69·A-70·D-28·D-33·D-35](../decisions/decision-log.md), [T35 권한 최소화 명세 §3](t35-minimal-permissions-spec.md), [T29 명세](t29-formulation-page-spec.md), [T28 명세](t28-measurement-items-spec.md), [데이터 모델 §4](data-model.md), [API·권한](api-and-permissions.md), [추적표](../plans/traceability.md)

백엔드와 프론트엔드가 **병렬로** 작업하기 위한 작업 지시서다. 둘 사이의 계약은 6장(API 계약)이며, 프론트는 6장의 JSON을 Playwright `route`로 스텁해 먼저 만들 수 있다. 확정 결정(A-50 실험 페이지·배합 칸·차시, A-63 실험번호, A-65 배합번호, A-69 초안 열람, A-70 로트 없음, A-52·A-57·A-61 권한)을 코드 단위로 옮긴 것이고, 결정에 포함되지 않은 세부는 12장에 임시 기준과 함께 적었다(O-31~O-36). 이 문서의 구현 모델은 결정 기록에 **D-36(설계 제안)**으로 올린다(11장). 7~9장은 착수 때의 **계획**이다. 2026-11-11 구현을 마쳤고, 12장 O-31~O-36은 같은 날 A-72~A-77로 확정됐으며, 계획과 달라진 점은 13장에 적었다.

## 0. 작업 분담과 파일 범위 (모듈 경계)

| 담당 | 건드리는 범위 | 건드리지 않는 범위 |
|---|---|---|
| 백엔드 | `backend/apps/catalog/models.py`(`Experiment` 필드, `ExecutionRecord.run_no`, 새 모델 2개), `backend/apps/catalog/migrations/0006_experiment_page.py`(새 파일), **새 파일** `backend/apps/catalog/experiments.py`(실험 서비스 전부 + 번호 입력 해석), `backend/apps/catalog/services.py`(실험 함수 4개를 `experiments.py`로 옮김, `_experiment_write`·`list_samples`·`record_measurement`·`trace_lot` 가드, `record_execution`이 새 연결 테이블에 씀), `backend/apps/catalog/api.py`(경로), `backend/apps/analytics/services.py`(초안 실험 제외 필터 2곳), `backend/apps/notes/services.py`(`_apply_changes`의 `experiment()` 가시성 1곳), `backend/apps/notes/submission.py`(`_required_errors` 1곳), `backend/apps/core/validation.py`(`today_seoul`을 옮겨 올 때만), **새 파일** `backend/tests/integration/test_experiments.py`·`test_experiment_links.py`, `backend/tests/security/test_experiment_permissions.py`, 기존 시험 중 `POST /experiments`에 `code`를 보내는 곳(`test_catalog.py`·`test_note_creation.py`·`test_submission.py`·`test_note_copy.py`·`test_export_integrity.py`·`tests/security/test_search_visibility.py`), `ops/restore/test_upgrade.sh`(확인 1줄) | `backend/apps/authorization/policy.py`(**변경 없음** — 새 action 없음, `POLICY_VERSION` 그대로), `apps/assets/**`(호출만), `apps/audit/**`(호출만), `apps/imports/**`, `apps/accounts/home_layout.py`(`LAUNCHER_IDS` 그대로), `Sample`·`MeasurementResult` 스키마(T31), `MaterialLot`·`ExecutionMaterial`(A-70, 그대로 둠), 노트의 대표 실험 구조(T32) |
| 프론트엔드 | **새 폴더** `frontend/src/features/experiments/`(`api.ts`, `ExperimentsPanel.tsx`, `ExperimentDetailPage.tsx`, `FormulationEntry.tsx`, `FormulationPicker.tsx`, `ExperimentCombobox.tsx`, `AttachmentsArea.tsx`), `frontend/src/features/catalog/CatalogPage.tsx`(`실험번호` 패널 삭제 → `ExperimentsPanel` 삽입), `frontend/src/main.tsx`(경로 1개·`blocked` 판정 1줄), `frontend/src/features/nav/TopBar.tsx`(`screenTitle` 1줄), **새 파일** `frontend/tests/e2e/experiment-page.spec.ts`, `frontend/tests/e2e/catalog.spec.ts`(끝 3줄), `frontend/tests/e2e/search.spec.ts`·`analytics.spec.ts`(`POST /experiments` 본문·기대 번호) | `features/home/registry.ts`(**변경 없음**, 5.1), `features/formulation-table/**`(`api.ts`의 `listTables`·`getTableById`를 import만 한다), `features/daily-notes/**`(`GET /experiments?project_id=`의 `id`·`code`·`title`은 유지된다), `features/assets/AssetsPanel.tsx`, 끌어다 놓기·탭·분할(T34), 결과 표(T31) |
| 공통(마지막에 한 사람) | 11장 문서 갱신, `CHANGELOG.md` | — |

두 작업이 만나는 지점은 e2e 실행 하나뿐이다.

## 1. 목표·범위·범위 밖

**목표.** 실험을 `code`·`title`뿐인 번호표에서 **한 프로젝트에 속한 독립 기록**으로 키운다(A-50). ① 실험번호 자동 발급(A-63) ② 제목·목적·방법및조건·고찰및결론(모두 빈칸 허용) ③ 실험마다 **배합 칸**(기본 1칸, `+`로 추가, 이름 예: 상도·하도) ④ **차시**마다 칸별 배합 버전 하나, 빈 칸 경고 ⑤ 이전 실험에서 불러오기(목적·방법·칸 구성, 배합은 다시 고름) ⑥ 첨부 ⑦ 배합 넣기: 번호 직접 입력(자동완성) + 키보드·클릭 집어 놓기, 둘 다 **같은 서버 명령** ⑧ 초안은 작성자만, 제출 뒤 로그인 사용자 전원(A-69).

**범위 밖 — 뒤 작업.** 결과 표·측정값 입력·시료 자동 생성(**T31**), 보고서 발췌·포함 실험 목록(**T32** — 구현 2026-11-11, [T32 명세](t32-report-page-spec.md)), 비교 표(**T33**), 끌어다 놓기·탭·분할(**T34** — 구현 2026-11-11, [T34 명세](t34-workspace-tabs-spec.md)), 원료 로트 기록(A-70, 화면·API에 넣지 않는다), 실험 삭제·초안 이관(12장 O-34), 본문 서식(목적 등은 줄바꿈만 있는 글자). 미구현 기능의 메뉴·자리 표시는 만들지 않는다(실험 상세에 "결과 데이터" 빈 영역을 두지 않는다). 결과 표는 **T31 구현(2026-11-11)**, [T31 명세](t31-experiment-results-spec.md).

## 2. 데이터 모델·마이그레이션

새 앱은 만들지 않는다. `apps.catalog`에 둔다(`Experiment`·`ExecutionRecord`가 거기 있다).

### 2.1 변경

| 모델 | 변경 | 규칙 |
|---|---|---|
| `Experiment.registration_status` → **`status`** | 이름 변경(RenameField), 기본값 `"DRAFT"`, CHECK `experiment_status`: `DRAFT`/`SUBMITTED` | 기존 행(`REGISTERED`)은 이관에서 `SUBMITTED`(2.3). 지금까지 모두에게 보이던 기록을 숨기지 않는다 |
| `Experiment.work_date` | **추가** Date, NULL 허용 | 실험일(규칙 8). 번호의 날짜 부분. 만든 뒤 바꾸지 않는다(O-32). 옛 행은 NULL(실험일을 지어내지 않는다) |
| `Experiment.title` | `blank=True` | 빈칸 허용(A-50). 300자 |
| `Experiment.purpose`·`method`·`conclusion` | **추가** Text(blank, 기본 `""`) | 목적 / 방법및조건 / 고찰및결론. 각 20,000자 이내, 줄바꿈 보존 |
| `Experiment.slots` | **추가** JSON, 기본 `[{"id": "s1", "name": ""}]` | 배합 칸 목록(순서 = 배열 순서). `id`는 실험 안에서만 유일(`s1`, 이후 `s` + hex 8자), 이름 0~50자, 1~6칸. `Collection.table_columns` 선례와 같은 JSON |
| `Experiment.row_version` | 그대로 | 필드·칸·차시·제출 **모든 쓰기**가 올린다(첨부만 제외). 낙관적 잠금 하나 |
| `ExecutionRecord.run_no` | **추가** Int(기본 0 → 이관 뒤 1 이상), `UNIQUE(experiment, run_no)` `uniq_run_no` | 차시 번호. 새 차시 = 그 실험 최댓값 + 1, 삭제해도 다시 쓰지 않는다(화면의 "차시 n") |
| `ExecutionRecord.formulation_version` | 열은 **남기고 읽지·쓰지 않는다** | 값은 이관에서 새 테이블로 복사. 열 삭제는 `Collection` 정리(D-29) 때 함께 |
| **`ExecutionFormulation`** (새) | `execution` FK(PROTECT, `related_name="formulations"`), `slot_id` Char(10), `formulation_version` FK(PROTECT), `UNIQUE(execution, slot_id)` `uniq_run_slot` | 차시 × 칸 = 배합 버전 하나. 행이 없으면 빈 칸 |
| **`ExperimentAttachment`** (새) | `id` UUID, `experiment` FK(PROTECT, `related_name="attachments"`), `asset_version` FK(`assets.AssetVersion`, PROTECT), `caption` Char(200, blank), `added_by` FK, `added_at`, `UNIQUE(experiment, asset_version)` | `notes.DraftAttachment`와 같은 모양. 연결을 지워도 원본 바이트는 남는다(규칙 7) |

`executed_date`(NOT NULL)는 새 차시에서 `experiment.work_date`(NULL이면 서울 오늘)로 채운다. T30은 차시별 날짜 입력을 두지 않는다. 차시 이름은 저장하지 않고 조회 때 칸 순서대로 배합번호를 ` / `로 이어 만든다(빈 칸은 `—`).

별도 버전 테이블은 없다(기획안 §3.7). 필드 변경은 감사기록에 남긴다(4.3).

### 2.2 마이그레이션 `catalog/0006_experiment_page.py`

의존 `("catalog", "0005_formulation_tables")`, `("assets", <마지막>)`. 순서: ① `RenameField registration_status → status`, 기본값 `DRAFT` ② `AddField` `work_date`·`purpose`·`method`·`conclusion`·`slots`, `AlterField title` ③ `AddField ExecutionRecord.run_no`(기본 0) ④ `CreateModel` 2개 ⑤ `RunPython(forward, noop)` ⑥ `AddConstraint` `experiment_status`·`uniq_run_no`.

`forward`: (a) 모든 `Experiment` → `status="SUBMITTED"` (b) 실험마다 `ExecutionRecord`를 `(executed_date, id)` 순으로 `run_no = 1..n` (c) `formulation_version`이 있는 `ExecutionRecord`마다 `ExecutionFormulation(slot_id="s1")` 한 행. 되돌림은 `noop`(미출시, 적용 전 백업).

`ops/restore/test_upgrade.sh` 2A 단계 0005 확인 다음 줄에 추가:

```
new shell -c "from apps.catalog.models import Experiment as E, ExecutionRecord as X, ExecutionFormulation as F; bad = E.objects.exclude(status='SUBMITTED').count() + X.objects.filter(run_no=0).count() + X.objects.filter(formulation_version__isnull=False).exclude(id__in=F.objects.values('execution_id')).count(); raise SystemExit(0 if bad == 0 else f'FAIL: 0006 적용 뒤 옛 실험·차시 이관 누락 {bad}건')"
```

### 2.3 구버전 데이터 호환

- 옛 실험번호(`0077`, `E-1`, 형식 3 배합번호에 들어간 `T260401` 등)는 **그대로**다(규칙 1). 다시 매기지 않는다. 옛 행은 `SUBMITTED`·`work_date NULL`·칸 1개(`s1`, 이름 없음)·본문 빈칸이 되고, 만든 사람(`created_by`)이 소유자다.
- 옛 `ExecutionRecord`는 차시가 되고 배합은 `s1` 칸에 들어간다. `ExecutionMaterial`(로트)·`Sample`·`MeasurementResult`는 건드리지 않는다. 로트 추적(`GET /material-lots/{id}/trace`)은 그대로 동작한다.
- 기존 끝점 `POST /executions`·`POST /samples`·`POST /measurement-results`·`GET /samples`는 **계약을 유지**한다(T31이 대체). 바뀌는 것은 가드뿐이다(4.2). `POST /executions`의 `formulation_version_id`는 `ExecutionFormulation(s1)`로 저장한다.
- 노트의 대표 실험 연결(`primary_experiment`, 이전 규칙 2·4)은 T32 전까지 그대로 동작한다(**T32 구현 2026-11-11로 포함한 실험 목록이 대체**, 옛 열은 남김). `GET /experiments?project_id=`가 `id`·`code`·`title`을 계속 준다.

## 3. 번호 규칙 (A-63)

`T` + 실험일 `yymmdd`. 같은 프로젝트·같은 실험일의 두 번째부터 `-2`, `-3`….

```python
def next_experiment_code(project, work_date) -> str:
    """Project 행 잠금 안에서 부른다. `-1`은 발급하지 않는다. 빈 번호를 메우지 않고 최댓값 + 1."""
    base = f"T{work_date:%y%m%d}"
    ns = [int(m[1] or 1) for c in Experiment.objects.filter(project=project).values_list("code", flat=True)
          if (m := re.fullmatch(re.escape(base) + r"(?:-(\d+))?", code_key(c), re.IGNORECASE))]
    return base if not ns else f"{base}-{max(ns) + 1}"
```

| 항목 | 규칙 |
|---|---|
| 날짜 | 요청의 `work_date`, 없으면 서울 오늘(`today_seoul`). 서버 기록시각(`created_at`)과 별개(규칙 8). 과거·미래 날짜 모두 허용(계획한 실험) |
| 모양 | `프로젝트약어-T yymmdd`(`PAM-T260401`, 둘째부터 `PAM-T260401-2`) — A-78(2026-11-11)로 약어를 번호에 넣는다 |
| 범위 | **프로젝트**(기존 `UNIQUE(project, code)` 그대로). 화면은 약어를 품은 번호를 그대로 보이고, 약어 없는 옛 번호만 `프로젝트약어 · 번호`로 보인다(O-32) |
| 옛 번호와 충돌 | 옛 행이 `T260401`(약어 없음) 또는 `PAM-T260401` 꼴이면 '쓴 번호'로 센다 |
| 동시 발급 | `Project` 행 `select_for_update`로 직렬화(T29·AT-078 방식), DB 유일 제약이 마지막 방어 |
| 직접 입력 | 없다. `POST /experiments`에 `code`가 오면 422 `{"code": "실험번호는 자동으로 붙습니다(A-63)."}` |
| 변경 | 번호·실험일·프로젝트는 만든 뒤 바꾸지 않는다. 날짜를 잘못 골랐으면 새 실험을 만들고 불러온다(O-32·O-34) |

## 4. 상태·공개 규칙

### 4.1 상태

```
(없음) --POST /experiments--> DRAFT --POST …/submit--> SUBMITTED
```

| 상태 | 누가 보나 | 누가 고치나 |
|---|---|---|
| `DRAFT` | 만든 사람만. 다른 사람에게는 **404**(존재를 숨김, 노트 초안과 같음 — A-29·A-69) | 만든 사람(Author) |
| `SUBMITTED` | 로그인 사용자 전원(A-69) | **여전히 만든 사람**(Author). 잠그지 않는다 |

**"제출"의 뜻(설계 제안, O-31).** 실험의 제출은 **공개 전환**이다. 검토·승인·잠금이 아니다. A-69는 누가 보느냐만 정했고 기획안 §3.7은 "실험은 계속 고치는 기록, 승인된 상태는 보고서 개정본이 보존"이라 했으므로 둘을 이렇게 맞춘다: 제출은 한 방향(되돌리기 없음 — 이미 본 것을 다시 숨길 수 없다), 제출 뒤에도 만든 사람이 모든 필드·칸·차시·첨부를 고치고 변경마다 감사기록이 남는다. 제출에는 **필수 검사가 없다**(제목 포함 모두 빈칸 허용, A-50). 빈 배합 칸은 막지 않고 경고로 돌려준다.

퇴사(비활성)한 사람의 초안은 아무에게도 보이지 않고 지워지지 않는다(규칙 10). 이관 끝점은 없다(O-34).

### 4.2 초안이 새지 않아야 하는 곳 (백엔드 점검 목록)

다른 사람의 `DRAFT` 실험은 아래 어디에서도 보이지 않아야 한다. "보이는 실험" = `status == "SUBMITTED"` 또는 `created_by == 호출자`.

| 곳 | 처리 |
|---|---|
| `GET /experiments`, `GET /experiments/{id}` | 목록에서 제외 / 404 |
| 모든 `…/experiments/{id}/…` 쓰기 | 404(읽기 가드가 먼저) |
| `POST /experiments`의 `copy_from`, `…/load-from`의 `source_id` | 404 |
| `GET /samples?experiment_id=`, `POST /samples`·`/executions`·`/measurement-results` | 404. 쓰기는 추가로 만든 사람만(지금은 Author 누구나) |
| `analytics/services.py` `list_metrics`·`aggregate_measurements` | 쿼리에 `Q(sample__experiment__status="SUBMITTED") \| Q(sample__experiment__created_by_id=actor.user_id)` |
| `trace_lot`의 `executions[]` | 같은 필터 |
| 노트 초안의 대표 실험 연결(`notes/services.py` `experiment()`) | 보이지 않는 실험이면 기존 422 문구 그대로 |
| 노트 **제출**(`_required_errors`) | 연결한 실험이 `DRAFT`면 422 `{"primary_experiment_state": "제출하지 않은 실험은 연결해 제출할 수 없습니다. 실험을 먼저 제출하세요."}` — 제출본·검색 색인에 초안 실험 번호·제목이 들어가지 않게 |
| 감사기록(`audit.read`는 로그인 전원, O-19) | 본문은 넣지 않는다(4.3). 초안 실험의 번호·행위자·시각은 보인다 — 노트 초안과 같은 수준 |
| 첨부 원본 | 12장 O-36 |

### 4.3 감사기록

모두 `append_event(actor, action, ResourceRef("experiment", e.id), meta, before_ref, after_ref)`. `before_ref`·`after_ref`는 200자, **본문 글자는 넣지 않는다**(감사 모델 규칙).

| action | before_ref → after_ref |
|---|---|
| `experiment.created` | (불러온 원본 번호 또는 빈칸) → 새 번호 |
| `experiment.updated` | 바뀐 필드마다 `필드#sha256앞8자/글자수`를 `,`로 이음(전 → 후). 예: `purpose#1f3a9c02/120` → `purpose#77ab01de/134`. 값이 같으면 기록·버전 증가 없음. 이전 본문은 보존하지 않는다(O-33) |
| `experiment.submitted` | `DRAFT` → `SUBMITTED` |
| `experiment.slots_changed` | 칸 이름 목록(` \| ` 구분) 전 → 후 |
| `experiment.formulation_linked` | (교체면 이전 `번호v버전`) → `칸ID:번호v버전,…` (200자를 넘으면 `…+N`) |
| `experiment.formulation_unlinked` | `차시n 칸ID:번호v버전` → 빈칸 |
| `experiment.run_deleted` | `차시n 이름` → 빈칸 |
| `experiment.loaded_from` | 원본 번호 → 대상 번호 |
| `experiment.attachment_added` / `_removed` | → `asset_version:{id}` |

옛 `experiment.registered`·`experiment.updated` 기록은 그대로 둔다.

## 5. 규칙표

**새 action 없음, `policy.py` 변경 없음.** 기존 규칙만 쓴다.

```python
def _readable(actor, eid) -> Experiment:
    e = Experiment.objects.select_related("project").filter(id=uuid_of(eid, "experiment_id")).first()
    if e is None:
        raise NotFoundError()
    if e.status == "DRAFT":
        try:
            authorize(actor, "notes.draft.read", ResourceRef("project", e.project_id), owner_id=e.created_by_id)   # OWNER
        except PermissionDeniedError:
            raise NotFoundError()                      # 존재를 숨긴다
    else:
        authorize(actor, "notes.read", ResourceRef("project", e.project_id))                                       # LOGIN
    return e

def _writable(actor, eid) -> Experiment:
    e = _readable(actor, eid)
    authorize(actor, "catalog.manage", ResourceRef("project", e.project_id), owner_id=e.created_by_id)             # AUTHOR ∧ 본인
    if e.project.status != "ACTIVE":
        raise StateConflictError("진행 중인 프로젝트에서만 수정할 수 있습니다.")
    return e
```

| 동작 | action · target · owner_id | 판정 |
|---|---|---|
| 실험 목록·상세, 배합 자동완성 | `notes.read` · project (초안은 `notes.draft.read` · owner=`created_by`) | LOGIN / 초안은 OWNER(아니면 404) |
| 실험 만들기 | `notes.create` · project (`_project_write`) | AUTHOR, 프로젝트 ACTIVE |
| 필드 수정·제출·칸·배합 연결·차시 삭제·불러오기·첨부 | `catalog.manage` · project · `created_by_id` (`_writable`) | AUTHOR ∧ 본인, 프로젝트 ACTIVE |
| 첨부할 원본 | `assets.upload`(새 Asset) · `assets.read` | 기존 규칙 그대로 |
| 연결할 배합 | 같은 프로젝트의 배합표 행(6.6). 배합은 초안 개념이 없어 모두 열람(A-69) | — |

Approver는 `author`가 아니라 모든 쓰기가 403 `PERMISSION_DENIED`(A-61). 다른 Author가 제출된 남의 실험에 쓰면 403, 남의 초안이면 404. REVIEW_ONLY 세션은 기존 미들웨어가 쓰기를 403 `MODE_RESTRICTED`. 만든 사람이 비활성이면 아무도 못 고치고 다른 Author는 불러오기로 새 실험을 만든다(A-58과 같은 선). 기존 `update_experiment`는 "Author 누구나 제목 수정"이었는데 이제 만든 사람만이다(A-52).

### 5.1 런처: 새 타일을 만들지 않는다 (설계 제안, O-35)

`실험·원료` 타일(`id: "catalog"`, `#/catalog`)을 **그대로 쓰고**, 그 화면 맨 위 `실험번호` 패널 자리에 실험 목록(`ExperimentsPanel`)을 넣는다. 상세는 타일이 없는 2단계 경로 `#/experiments/{id}`(노트 열람 `#/notes/{id}`와 같은 방식).

근거: ① A-45가 데스크톱 홈 그리드를 **4열 × 3행**(타일 12개)으로 확정했다. 13번째 타일은 확정 결정을 바꾸는 일이라 이 명세가 정할 수 없다 ② 기획안 §8.1이 "실험·원료 화면의 실험번호 등록 칸 → 실험 페이지"로 **대체**를 승인했다. 같은 자리를 바꾸는 것이 그 문장 그대로다 ③ `registry.ts`·서버 `LAUNCHER_IDS`·저장된 배치·AT-082~AT-085와 `openScreen(page, "실험·원료")`를 쓰는 e2e 5개가 그대로다(D-33 ⑥과 같은 판단) ④ 흐림 규칙(A-46·D-28)도 그대로다 — 주 API가 `notes.read`라 항상 열리고, 쓰기 버튼은 Author에게만 보인다 ⑤ T34가 화면 구성을 다시 짠다.

## 6. API 계약

공통: 응답 `{"data": …, "meta": {}}`. 쓰기는 요청키 헤더(`newRequestKey()`·`command_meta`)를 받고 `run_once`로 멱등 처리한다 — 같은 키·같은 본문은 첫 결과를 다시 돌려주고(응답은 **현재 상태**로 다시 만든다), 같은 키·다른 본문은 409 `IDEMPOTENCY_MISMATCH`. 오류: 403 `AUTHENTICATION_REQUIRED`·`PERMISSION_DENIED`·`MODE_RESTRICTED`, 404 `NOT_FOUND`, 409 `STATE_CONFLICT`, 422 `VALIDATION_FAILED`(`fields`). `expected_row_version`이 현재 값과 다르면 409 `STATE_CONFLICT`(다른 창에서 먼저 고침). `run_once`의 `target_key`는 실험 ID(생성은 프로젝트 ID).

### 6.1 실험 보기(`ExperimentView`)

```json
{"id": "uuid", "project_id": "uuid", "project_code": "PAM", "code": "PAM-T260401-2", "title": "",
 "status": "DRAFT", "work_date": "2026-04-01", "purpose": "", "method": "", "conclusion": "",
 "slots": [{"id": "s1", "name": "상도"}, {"id": "s3fa91c20", "name": "하도"}],
 "runs": [{"id": "uuid", "run_no": 1, "label": "PAM-U-001 / —", "has_results": false,
           "formulations": {"s1": {"formulation_id": "uuid", "code": "PAM-U-001", "version_id": "uuid", "version_no": 1,
                                   "latest_version_no": 2, "table_id": "uuid", "table_code": "U", "table_name": "상도"},
                            "s3fa91c20": null}}],
 "warnings": [{"code": "EMPTY_SLOT", "run_id": "uuid", "run_no": 1, "slot_id": "s3fa91c20"}],
 "attachments": [{"id": "uuid", "asset_id": "uuid", "asset_version_id": "uuid", "filename": "도막.jpg",
                  "caption": "", "scan_state": "CLEAN", "byte_size": 20480}],
 "owner": {"id": "uuid", "display_name": "김연구"}, "created_at": "2026-04-01T09:12:00+09:00", "row_version": 7}
```

`runs`는 `run_no` 순. `formulations`에는 모든 칸 ID가 키로 있다(빈 칸은 `null`). `has_results` = 그 차시에 `Sample`이 하나라도 있음. `latest_version_no`는 표시용("새 버전 있음"). `work_date`는 옛 행에서 `null`.

### 6.2 목록·만들기·상세

```
GET /experiments?project_id=uuid&q=글자&mine=1          모두 선택. notes.read
→ 200 {"data": [{"id", "project_id", "project_code", "code", "title", "status", "work_date",
                 "owner": {"id", "display_name"}, "run_count": 3, "row_version": 7}]}
   다른 사람의 DRAFT는 항상 빠진다. q는 norm_key로 code·title 부분 일치. mine=1이면 내가 만든 것만.
   정렬 work_date 내림차순(NULL 마지막) → code 내림차순, 최대 200건
   (코드 주석 `shortcut: 200건 고정, 실험이 그보다 많아지면 페이지 나누기`).
   project_id가 없어도 된다(지금은 필수) — 불러오기 검색이 프로젝트를 넘는다.

POST /experiments                                        notes.create (Author), 프로젝트 ACTIVE
     {"project_id": "uuid", "work_date": "2026-04-01", "title": "", "copy_from": "uuid"}
                                                         project_id만 필수
→ 201 {"data": {"id": "uuid", "code": "PAM-T260401-2"}}      status DRAFT, 칸 1개(copy_from이면 6.5 규칙)
     422 {"code": "실험번호는 자동으로 붙습니다(A-63)."} · {"work_date": "YYYY-MM-DD 형식이어야 합니다."} · {"title": …300자}
     404 project_id 없음 · copy_from이 없거나 보이지 않는 실험
     409 STATE_CONFLICT 프로젝트가 ACTIVE가 아님
     run_once("experiments.create", project_id, meta, {"wd", "t", "cf"})

GET /experiments/{eid}                                   → 200 ExperimentView · 404(없음·남의 초안)
```

### 6.3 필드 수정·제출

```
PATCH /experiments/{eid}
      {"expected_row_version": 7, "title": "…", "purpose": "…", "method": "…", "conclusion": "…"}
                                                         네 필드 중 보낸 것만 바꾼다. 빈 문자열 허용
→ 200 {"data": {"resource_id": "uuid", "version": 8, "replayed": false}}      (기존 mutation 모양)
      값이 모두 같으면 version 그대로·감사기록 없음
      422 {"work_date" | "code" | "project_id" | "status" | "slots": "수정할 수 없는 항목입니다."}  네 필드 밖의 키
      422 {"purpose": "20000자 이내로 입력하세요."}(method·conclusion 같음) · {"title": …}
      409 STATE_CONFLICT 버전 불일치 · 프로젝트 비활성
      403 만든 사람이 아님(제출된 실험) · 404 남의 초안

POST /experiments/{eid}/submit   {"expected_row_version": 8}
→ 200 ExperimentView (status SUBMITTED, row_version +1, warnings 포함)
      409 STATE_CONFLICT 이미 제출됨(같은 요청키 재전송은 첫 결과) · 버전 불일치
```

### 6.4 배합 칸

```
PUT /experiments/{eid}/slots
    {"expected_row_version": 8, "slots": [{"id": "s1", "name": "상도"}, {"name": "하도"}]}
                                                         전체 교체. id 없는 원소 = 새 칸(서버가 id 발급), 배열 순서 = 칸 순서
→ 200 ExperimentView
    422 {"slots": "배합 칸은 1~6개입니다."} · {"slots": "칸 이름은 50자 이내입니다."} · {"slots": "모르는 칸입니다."}(없는 id·중복 id)
    422 {"slots": "배합이 들어 있는 칸은 지울 수 없습니다: 하도"}      빠진 칸에 연결이 하나라도 있음
```

`+` 버튼·이름 고치기·순서 바꾸기·칸 지우기가 모두 이 끝점이다.

### 6.5 이전 실험에서 불러오기

```
POST /experiments/{eid}/load-from   {"expected_row_version": 8, "source_id": "uuid"}
→ 200 {"data": {"experiment": ExperimentView, "slots_kept": false}}
    404 source가 없거나 보이지 않음 · 422 {"source_id": "같은 실험입니다."}
```

`POST /experiments`의 `copy_from`과 **같은 함수**를 쓴다. 가져오는 것: `purpose`·`method`(대상 값을 덮어씀), 배합 칸 구성(`slots` 그대로 복사). 가져오지 않는 것: 제목·고찰및결론·차시·배합·첨부(배합은 다시 고른다, 기획안 §5). 대상에 차시가 이미 있으면 칸 구성은 건드리지 않고 `slots_kept: true`. 원본은 프로젝트가 달라도 되고(읽을 수 있으면), 원본은 바뀌지 않는다.

### 6.6 배합 연결 — 명령 하나

번호 입력·집어 놓기·끌어다 놓기(T34 구현 2026-11-11, [T34 명세](t34-workspace-tabs-spec.md))가 모두 이 끝점을 부른다. 검사·감사기록이 한 곳이다.

```
POST /experiments/{eid}/formulation-links
     {"expected_row_version": 8, "slot_id": "s1",
      "text": "PAM-U-001, PAM-U-003~005",      ← ① 번호 입력
      "table_id": "uuid",                       ← 숫자만 쓴 항목의 기준 배합표(선택)
      "formulation_ids": ["uuid", …],           ← ② 집어 놓기(text와 함께 못 보냄)
      "run_id": "uuid",                         ← ③ 있으면 그 차시의 그 칸 하나를 바꿈
      "clear": true}                            ← ④ run_id와 함께: 그 칸 비우기(text·formulation_ids 없이)
→ 200 {"data": {"experiment": ExperimentView,
                "unresolved": [{"text": "PAM-U-004", "reason": "NOT_FOUND", "message": "없는 배합번호입니다."}]}}
```

**넣는 규칙(run_id 없음).** 해석된 배합을 입력 순서대로, 그 칸이 비어 있는 차시에 `run_no` 순으로 채우고, 빈 차시가 모자라면 새 차시를 만든다. 예: 2칸 실험에서 상도에 `PAM-U-001~003` → 차시 1~3 생성(하도 빈 칸 경고) → 하도에 `PAM-L-001, PAM-L-001, PAM-L-002` → 차시 1~3의 하도가 채워진다. 같은 배합을 여러 번 써도 된다.

**버전.** 연결 시점의 **최신 버전**을 고정한다(`FormulationVersion` ID). 배합이 나중에 새 버전을 받아도 차시는 바뀌지 않고 `latest_version_no`로 알려 주며, 그 칸에 다시 놓으면(③) 최신으로 바뀐다. 버전 없는 배합(번호만)은 연결하지 않는다.

**대상.** 실험과 **같은 프로젝트**의 배합표 행만(A-51 "실험·배합은 한 프로젝트"). 다른 프로젝트의 번호·ID는 `NOT_FOUND`.

**부분 저장.** 해석된 것은 한 트랜잭션으로 저장하고, 해석 못 한 것은 저장하지 않고 `unresolved`로 돌려준다(기획안 §5 "없는 번호는 저장하지 않고 그 번호만 표시"). 전부 해석 못 하면 200이고 버전·감사기록 변화가 없다.

| 오류 | 조건 |
|---|---|
| 422 `{"slot_id": "모르는 칸입니다."}` | 실험에 없는 칸 |
| 422 `{"entries": "번호 입력과 선택 중 하나만 보내세요."}` | `text`·`formulation_ids`·`clear` 중 정확히 하나가 아님 |
| 422 `{"entries": "한 행의 한 칸에는 배합 하나만 넣습니다."}` | `run_id`가 있는데 해석 결과가 정확히 1개가 아니거나 `unresolved`가 있음(아무것도 저장 안 함) |
| 422 `{"entries": "한 번에 100개까지 넣습니다."}` | 펼친 뒤 100개 초과 |
| 422 `{"table_id": …}` · 404 | 다른 프로젝트의 표 · 없는 `run_id`/`formulation_ids` 원소 |
| 409 `STATE_CONFLICT` "측정 결과가 있는 차시의 배합은 바꿀 수 없습니다." | `has_results`인 차시의 **채워진** 칸을 바꾸거나 비움(빈 칸 채우기는 허용) — **T31 구현(2026-11-11)·A-80으로 해제**: 결과가 있어도 교체·비우기 200, 값은 그 차시에 남는다([T31 명세](t31-experiment-results-spec.md) 4.3) |

#### 번호 입력 문법 (`experiments.parse_entries` — 순수 함수, 단위 시험 대상)

```
입력   = 항목 ( 구분자 항목 )*        구분자 = "," | ";" | 줄바꿈      빈 항목은 버린다
항목   = 범위 | 단일
범위   = 단일 "~" 끝                  예: PAM-U-001~003 · PAM-U-001~PAM-U-003 · 1~3
       | 숫자 "-" 숫자                예: 1-3   (하이픈 범위는 양쪽이 숫자뿐일 때만. 번호 안에 하이픈이 있어서다)
끝     = 숫자 | 번호
단일   = 번호 | 숫자                  예: PAM-U-001 · # 21 · F6 · 15
```

1. **전처리**: NFKC, `〜`(U+301C) → `~`, 항목 안의 모든 공백 제거(`code_key`), 비교는 대소문자 무시. 공백은 구분자가 **아니다**(`# 21` 같은 옛 번호 때문).
2. **단일 — 전체 번호 우선**: 프로젝트의 모든 배합표에서 `code_key`가 같은 행. 대소문자까지 같은 행이 하나면 그것, 없으면 대소문자 무시로 하나면 그것, 둘 이상이면 `AMBIGUOUS`.
3. **단일 — 숫자만**(`^\d+$`이고 2에서 못 찾음): 기준 배합표에서 **일련번호**가 그 수인 행. 일련번호 = 번호 끝의 숫자열을 정수로 읽은 값(`PAM-U-001` → 1, `# 21` → 21, `PAM-T260401-11` → 11). 기준 배합표 = 요청의 `table_id`, 없으면 프로젝트에 배합표가 하나뿐일 때 그 표, 아니면 `NEED_TABLE`. 같은 일련번호가 둘 이상이면 `AMBIGUOUS`.
4. **범위**: 왼쪽을 2·3으로 한 행으로 정한다(못 정하면 항목 전체가 그 사유로 `unresolved`). 표 = 그 행의 표, 시작 = 그 행의 일련번호. 끝이 숫자면 그 수, 번호면 같은 표의 행이어야 하고 그 일련번호. 시작 > 끝, 끝이 다른 표, 개수 50 초과면 항목 전체가 `BAD_RANGE`. 시작~끝의 수마다 그 표에서 3과 같이 찾고, **없는 수만** `unresolved`가 된다(`text`는 왼쪽 번호의 끝 숫자열을 그 수로 바꾼 것 — 자릿수 유지, 예: `PAM-U-004`).
5. 순서와 중복은 입력 그대로 유지한다.

| `reason` | `message` |
|---|---|
| `NOT_FOUND` | 없는 배합번호입니다. |
| `NO_VERSION` | 값이 없는 배합입니다(번호만 있음). |
| `AMBIGUOUS` | 같은 번호가 여러 개입니다. 전체 번호로 입력하세요. |
| `NEED_TABLE` | 숫자만 입력하려면 배합표를 고르세요. |
| `BAD_RANGE` | 범위를 확인하세요(같은 배합표, 작은 번호~큰 번호, 50개 이내). |

`formulation_ids`로 온 것도 같은 검사(같은 프로젝트·버전 있음)를 거치며, 걸리면 `unresolved`의 `text`는 그 배합번호다.

### 6.7 차시 삭제

```
DELETE /experiments/{eid}/runs/{rid}?expected_row_version=9
→ 200 ExperimentView
    409 STATE_CONFLICT "측정 결과나 로트 기록이 있는 차시는 지울 수 없습니다."   Sample·ExecutionMaterial이 있음
    (T31 구현(2026-11-11)·A-80: 표용 시료와 그 결과는 함께 지우고 200. 409는 옛 시료·로트 기록일 때만이고 문구는 "옛 시료나 로트 기록이 있는 차시는 지울 수 없습니다.")
```

빈 차시를 따로 만드는 끝점은 없다(차시는 배합을 넣을 때 생긴다). 칸을 모두 비운 차시는 경고와 함께 남고 이 끝점으로 지운다.

### 6.8 배합 자동완성

```
GET /projects/{pid}/formulations?q=PAM-U&table_id=uuid          notes.read. q·table_id 선택
→ 200 {"data": [{"formulation_id": "uuid", "code": "PAM-U-001", "table_id": "uuid", "table_code": "U",
                 "table_name": "상도", "table_role": "상도", "latest_version_id": "uuid", "latest_version_no": 2}]}
```

프로젝트의 배합표 행 중 `code_key`(대소문자 무시)에 `q`가 **부분 일치**하는 것을 표 순서(`table_position`) → `seq` 순으로 최대 20건. `table_id`가 있으면 그 표만. 버전 없는 행도 주되 `latest_version_id: null`(프론트가 "값 없음"으로 비활성). 빈 `q`는 앞 20건. 코드 주석 `shortcut: 프로젝트 배합 전체 로드 후 파이썬 필터, 수천 건을 넘으면 DB 검색으로 바꾼다`.

### 6.9 첨부

```
POST /experiments/{eid}/attachment-uploads   {"filename": "도막.jpg", "byte_size": 20480}
→ 201 {"data": {"id": "<upload id>"}}        이후는 기존 PUT /assets/uploads/{id}/content → POST /assets/uploads/{id}/complete
     415 UNSUPPORTED_MEDIA_TYPE · 413 PAYLOAD_TOO_LARGE(50 MiB, A-41) — assets.begin_upload 그대로

POST /experiments/{eid}/attachments   {"asset_version_id": "uuid", "caption": ""}
→ 200 ExperimentView                          같은 원본을 두 번 붙여도 한 줄(get_or_create)
DELETE /experiments/{eid}/attachments/{aid}   → 200 ExperimentView (연결만 지움, 원본 보존)
```

`attachment-uploads`는 만든 사람인지 **먼저** 검사한 뒤(바이트 전송 전에 거부) 연구실 범위 자료 묶음 `실험 첨부`(`scope="LAB"`, 없으면 만든다 — 이름으로 찾아 가장 먼저 만든 것 하나)를 골라 `assets.begin_upload`를 부른다. 프론트는 묶음 ID를 몰라도 된다. 검사 대기·실패 원본도 붙일 수 있고 `scan_state`로 보인다(통과 전에는 기존 규칙대로 열 수 없다). 제출은 첨부 검사 상태를 막지 않는다(제출 뒤에도 계속 붙이는 기록이라 의미가 없다). 첨부는 `row_version`을 올리지 않는다.

## 7. 프론트엔드

### 7.1 경로와 껍데기

- `main.tsx`: `hash.startsWith("#/experiments/")` → `<ExperimentDetailPage key={hash} experimentId={…} userId={me.id} canWrite={rolesOf(caps).author} />`(`!reviewOnly` 묶음 안). `blocked` 판정은 `#/experiments/`로 시작하는 주소도 검토 전용에서 안내가 뜨게 한 줄 넓힌다.
- `TopBar.tsx` `screenTitle`: `#/experiments/`로 시작하면 `"실험"`.
- `CatalogPage.tsx`: `실험번호` 패널과 그 상태(`projects`·`projectId`·`experiments`)를 지우고 `<h1>` 바로 아래에 `<ExperimentsPanel userId canWrite />`. 나머지(자료 묶음·원료·로트·배합·원본)는 그대로. `registry.ts`는 바꾸지 않는다(5.1).

### 7.2 `ExperimentsPanel.tsx` (목록 + 새 실험)

`<section aria-label="실험">`. 필터: `프로젝트`(전체/선택), ~~`내 실험만` 체크박스~~(A-152로 삭제, 2026-11-20), `실험 검색` 입력. 표: 번호(`PAM · T260401`, 상세 링크) · 제목 · 실험일 · 작성자 · 상태(`초안` / `제출됨`) · 차시 수. `새 실험` 폼(Author에게만 보임, 서버가 다시 검사): `프로젝트`(필수) · `실험일`(date, 기본 오늘) · `제목(선택)` · `이전 실험에서 불러오기(선택)`(`ExperimentCombobox`) · `만들기` → 201이면 `#/experiments/{id}`로 이동. 요청키는 `features/measurements/api.ts`의 `useSubmitKey`(시도 하나당 키 하나).

`ExperimentCombobox.tsx`: `MaterialCombobox`와 같은 WAI-ARIA 콤보박스(200 ms 디바운스, 늦은 응답 버림, ↑↓·Enter·Esc), 데이터는 `GET /experiments?q=`, 항목 표시 `PAM · T260401 · 제목`.

### 7.3 `ExperimentDetailPage.tsx`

쓰기 가능 = `canWrite && experiment.owner.id === userId`. 아니면 같은 화면을 읽기 전용으로(입력 `readOnly`, 쓰기 버튼 없음). 숨김은 편의일 뿐이고 서버가 검사한다(규칙 6).

1. **머리**: `[T260401]`(번호, 고칠 수 없음) + `제목` 입력, `PAM · 실험일 2026-04-01 · 작성자`, 상태 표시 `초안 · 나만 볼 수 있습니다` / `제출됨 · 모두 볼 수 있습니다`, 버튼 `제출(모두에게 공개)`(초안일 때만, 누르면 인라인 확인 "제출하면 로그인한 모든 사람이 봅니다. 되돌릴 수 없습니다. 제출 뒤에도 계속 고칠 수 있습니다." → `제출` / `취소`), `이전 실험에서 불러오기`(콤보박스 → "목적·방법이 덮어써집니다" 확인 → `load-from`, `slots_kept`면 "차시가 있어 배합 칸은 그대로 두었습니다").
2. **글 필드**: `목적` · `방법 및 조건` · `고찰 및 결론` `<textarea>`. **포커스를 잃을 때** 값이 바뀌었으면 그 필드만 `PATCH`(키 입력마다 저장하지 않는다 — 감사기록이 변경마다 남기 때문). 상태 `role="status"`: `저장 중…` / `저장됨`. 409면 `role="alert"` "다른 창에서 먼저 고쳤습니다." + `다시 불러오기` 버튼, 입력값은 남긴다. 응답의 `version`을 다음 요청의 `expected_row_version`으로 쓴다(저장은 직렬로, 앞 요청이 끝난 뒤 다음).
3. **배합**: 칸 머리글에 이름 입력(빈 이름은 `배합`으로 표시) + `배합 칸 추가`(+) + 칸 지우기 → `PUT …/slots`. 차시 표: 행 = `차시 n`(rowheader) + `label`, 열 = 칸. 칸 셀: `PAM-U-001 v1`(`latest_version_no`가 더 크면 `· 새 버전 v2 있음`), `비우기` 버튼. 빈 셀: 글자 `배합 없음`(색만으로 알리지 않는다). 행 끝 `차시 삭제`(T31 구현(2026-11-11)·A-80: 결과가 있어도 비활성으로 두지 않고, 결과 셀이 1개 이상이면 인라인 확인 "이 차시의 결과 N개가 함께 지워집니다."). 표 위 `role="status"`: `배합이 빈 칸이 N개 있습니다. 결과 입력 전에 채우세요.`(`warnings` 기준).
4. **번호 입력**(`FormulationEntry.tsx`): `넣을 칸` select(칸이 하나면 숨김) · `배합표(숫자만 입력할 때)` select(`listTables`, 기본 = 첫 표) · 입력 `배합번호 입력`(`role="combobox"`, placeholder `PAM-U-001, PAM-U-003~005`) · `넣기` 버튼. 자동완성은 **마지막 구분자 뒤 토막**을 `q`로 6.8을 부르고, 선택하면 그 토막을 번호 + `, `로 바꾼다. Enter: 목록에 활성 항목이 있으면 선택, 없으면 `넣기`. 응답의 `unresolved`가 있으면 입력값을 그 `text`들(`, ` 구분)로 **바꿔 남기고**, 입력 아래 `role="alert"` 목록에 항목마다 빨간 테두리 칩 `PAM-U-004 — 없는 배합번호입니다.`로 보인다(색 + 글자). 전부 들어갔으면 입력을 비우고 `role="status"` `3개를 상도 칸에 넣었습니다.`
5. **집어 놓기**(`FormulationPicker.tsx`, WCAG 2.5.7의 끌기 대안이자 T34 끌어다 놓기의 놓는 자리): `배합 고르기` 영역에 `배합표 선택` select + `<ul role="listbox" aria-multiselectable="true" aria-label="배합 목록">`(행 = `getTableById`의 `rows`, 버전 없는 행은 `aria-disabled`). 키보드: ↑↓ 이동, **Space 집기/내려놓기**(`aria-selected`), Esc 모두 내려놓기. 마우스: 행을 눌러 집기. 집은 뒤: 칸 머리글의 `{칸 이름} 칸에 놓기` 버튼(1개 이상 집었을 때 활성) → `formulation_ids`로 6.6 ②. 하나만 집었을 때는 차시 셀마다 `차시 n {칸 이름}에 놓기` 버튼이 나타난다 → `run_id`로 ③. 버튼이므로 Enter·Space·클릭이 모두 "놓기"다. 놓으면 집은 것을 비우고 `role="status"`로 결과를 읽어 준다. `unresolved`는 4와 같은 칩으로.
6. **첨부**(`AttachmentsArea.tsx`): 목록(파일명 · 검사 상태 · 통과면 `원본 내려받기` 링크 `/api/v1/assets/{asset_id}/versions/{asset_version_id}/download` · `첨부 지우기`) + `파일 올리기` input(`accept`는 `AssetsPanel`과 같음, "PDF·DOCX·XLSX·CSV·TXT·PNG·JPEG, 50 MiB 이하") + 같은 영역에 파일을 **끌어다 놓아도** 올라간다(`onDrop`, 기획안 §5 사진 드래그 첨부 — 파일 input이 키보드 대안). 흐름: `attachment-uploads` → `PUT content` → `complete` → `attachments`. 검사 대기 항목이 있으면 2초마다 다시 읽는다(`AssetsPanel` 방식).

결과 데이터 영역은 그리지 않는다(T31). → **T31 구현(2026-11-11)**: 첨부 영역 앞에 `ResultTable`(T31 명세 7장).

### 7.4 `api.ts`

```ts
export type Slot = { id: string; name: string };
export type RunFormulation = { formulation_id: string; code: string; version_id: string; version_no: number; latest_version_no: number; table_id: string; table_code: string | null; table_name: string };
export type Run = { id: string; run_no: number; label: string; has_results: boolean; formulations: Record<string, RunFormulation | null> };
export type Experiment = { id; project_id; project_code; code; title; status: "DRAFT" | "SUBMITTED"; work_date: string | null; purpose; method; conclusion; slots: Slot[]; runs: Run[]; warnings: { code: "EMPTY_SLOT"; run_id: string; run_no: number; slot_id: string }[]; attachments: Attachment[]; owner: { id: string; display_name: string }; created_at: string; row_version: number };
export type Unresolved = { text: string; reason: "NOT_FOUND" | "NO_VERSION" | "AMBIGUOUS" | "NEED_TABLE" | "BAD_RANGE"; message: string };

listExperiments({ projectId?, q?, mine? }) · createExperiment(body, key) · getExperiment(id)
patchExperiment(id, { expected_row_version, ...fields }, key) → { version }
submitExperiment(id, version, key) · putSlots(id, version, slots, key) · loadFrom(id, version, sourceId, key)
linkFormulations(id, body, key) → { experiment, unresolved } · deleteRun(id, runId, version, key)
searchFormulations(projectId, q, tableId?) · beginAttachmentUpload(id, file) · addAttachment(id, assetVersionId, key) · removeAttachment(id, attachmentId, key)
```

## 8. 구현 순서

| 순서 | 백엔드 | 프론트엔드 |
|---|---|---|
| 1 | 실패하는 시험 AT-104·AT-105(번호·초안 404) → 모델·`0006`·`experiments.py`의 생성·조회·`_readable`/`_writable` | `api.ts` 타입 + 6장 JSON 스텁, `ExperimentsPanel`·`CatalogPage` 교체, 경로 |
| 2 | 4.2 점검 목록의 가드(시료·분석·로트 추적·노트 연결·노트 제출) + 기존 시험의 `POST /experiments` 본문 고치기 | `ExperimentDetailPage` 머리·글 필드(blur 저장·409)·제출 |
| 3 | AT-106: PATCH·제출·칸·불러오기·감사기록 | 칸 편집·차시 표·경고 |
| 4 | AT-107: `parse_entries` 단위 시험 → 연결 명령·차시 삭제·자동완성 | `FormulationEntry` → `FormulationPicker` |
| 5 | AT-108: 첨부 3끝점 | `AttachmentsArea` |
| 6 | `makemigrations --check`, `test_upgrade.sh`, (가능하면) `ELN_TEST_PG=1` | 스텁 제거, e2e AT-109·AT-110, `catalog`·`search`·`analytics` spec 고치기 |

## 9. 시험 계획

AT 번호는 AT-104부터(마지막 사용 AT-103). 합성 데이터만 쓴다. **아직 실행하지 않았다.**

| AT | 우선 | FR | 이름 | 확인 내용 | 어디서 |
|---|---|---|---|---|---|
| AT-104 | P2 | FR-030 | 실험번호 자동 발급 (T30, A-63) | `work_date 2026-04-01` 첫 실험 `P-1-T260401`, 둘째 `P-1-T260401-2`, 셋째 `P-1-T260401-3`(A-78); 다른 날은 다시 접미사 없이; 다른 프로젝트는 따로 `P-2-T260401`; `work_date` 없으면 서울 오늘; 옛 행 코드가 `T260501`이면 새 실험은 `P-2-T260501-2`; `code`를 보내면 422; 같은 요청키·같은 본문 재전송은 같은 `id`·`code`(실험 하나), 다른 본문은 409; 두 Author 동시 생성에도 번호가 안 겹친다; `PATCH`에 `work_date`·`code`는 422; 프로젝트가 ACTIVE가 아니면 409; 옛 번호(`0077`)는 0006 뒤에도 그대로 읽힌다 | pytest `test_experiments.py` |
| AT-105 | P1 | FR-030, FR-032 | 실험 초안은 작성자만·제출 뒤 전원 (T30, A-69) | 다른 Author·Approver·Manager가 남의 초안에 `GET /experiments/{id}` 404, 목록·`q` 검색에 없음, 모든 쓰기 404, `copy_from`·`load-from` 원본으로 404, `GET /samples` 404, 분석 집계·로트 추적에 안 나옴, 노트 대표 실험 연결 422; 본인은 모두 보임. 본인 초안을 연결한 노트 제출은 422, 실험 제출 뒤 통과. 제출 뒤 다른 사람 `GET` 200·쓰기 403 `PERMISSION_DENIED`; 만든 사람은 제출 뒤에도 PATCH·칸·연결 200이고 `experiment.updated` 감사기록; 두 번째 제출 409; Approver(만든 사람이 역할이 바뀐 경우 포함) 쓰기 403; REVIEW_ONLY 쓰기 403 `MODE_RESTRICTED`; 비로그인 403 `AUTHENTICATION_REQUIRED`; 비활성 작성자의 초안은 아무에게도 404이고 행은 남아 있다; 0006 적용 뒤 옛 실험은 모두 `SUBMITTED` | pytest `tests/security/test_experiment_permissions.py`, `test_upgrade.sh` |
| AT-106 | P2 | FR-030 | 실험 필드·배합 칸·불러오기 (T30, A-50) | 제목·목적·방법·고찰을 모두 비운 채 저장·제출 가능; 20,001자 422; 낡은 `expected_row_version` 409이고 값이 안 바뀜; 같은 값 PATCH는 버전·감사기록 그대로; `experiment.updated`의 ref에 본문 글자가 없고 `필드#해시/길이` 꼴. 새 실험은 칸 1개; `PUT slots`로 추가·이름·순서; 0개·7개·51자·모르는 id 422; 배합이 든 칸 삭제 422, 빈 칸 삭제 200. `copy_from`: 목적·방법·칸 구성이 같고 제목·고찰·차시·첨부는 비어 있음, 원본 불변; `load-from`: 차시가 있으면 `slots_kept true`이고 칸 그대로, 자기 자신 422; 다른 프로젝트의 제출된 실험에서 불러오기 200 | pytest `test_experiments.py` |
| AT-107 | P2 | FR-030, FR-029 | 배합 연결 명령·번호 입력 문법 (T30, A-50·A-65) | `parse_entries`: `PAM-U-001, PAM-U-003` · `PAM-U-001~003` · `PAM-U-001~PAM-U-003` · `1-3`·`1~3`·`2`(기준 표) · `pam-u-001`·`PAM - U - 001`·전각 `，`가 아닌 `;`·줄바꿈 구분 · `# 21`·`F6`; 표가 둘인데 `table_id` 없이 `1-3` → `NEED_TABLE`; `PAM-U-003~001`·51개 범위 → `BAD_RANGE`; `PAM-U-001~005`에서 004가 없으면 004만 `unresolved`(`text` `PAM-U-004`)이고 나머지 4개 저장; 없는 번호만 보내면 200·버전 그대로·감사기록 없음; 번호만 있는 배합 `NO_VERSION`; 다른 프로젝트 번호 `NOT_FOUND`. 넣기: 1칸 실험에 3개 → 차시 1~3, 2칸에서 둘째 칸 3개 → 같은 차시에 채워짐, 넷째는 새 차시; `warnings`에 빈 칸. 고정 버전: 연결 뒤 배합에 새 버전을 넣어도 차시는 `version_no 1`·`latest_version_no 2`, 같은 칸에 다시 놓으면 2. `run_id` + 2개 → 422·무변화; `clear` → 빈 칸; `text`+`formulation_ids` 422; 101개 422; 시료가 있는 차시의 채워진 칸 교체·비우기·차시 삭제 409, 빈 칸 채우기 200; 차시 삭제 뒤 `run_no`를 다시 쓰지 않음; 같은 요청키 재전송에 차시가 늘지 않음. `GET /projects/{id}/formulations?q=`: 부분 일치·20건·`table_id`. 감사기록 `experiment.formulation_linked`·`_unlinked`·`run_deleted`. 이관: 옛 `ExecutionRecord`의 배합이 `s1` 칸으로 보이고 `POST /executions`의 `formulation_version_id`도 같은 자리에 저장 | pytest `test_experiment_links.py`, `test_upgrade.sh` |
| AT-108 | P2 | FR-030, FR-010 | 실험 첨부 (T30, A-41·A-55) | `attachment-uploads` → 전송 → 완료 → `attachments`로 붙이면 보기에 파일명·`scan_state`; 같은 원본 두 번 = 한 줄; 허용 밖 형식 415, 50 MiB 초과 413; 만든 사람이 아니면 업로드 시작부터 403(남의 초안이면 404); `DELETE` 뒤 목록에서 빠지지만 `AssetVersion`은 남고 내려받기 200; 첨부는 `row_version`을 안 올림; 감사기록 `experiment.attachment_added`·`_removed` | pytest `test_experiments.py` |
| AT-109 | P2 | FR-030 | 실험 페이지 e2e (T30) | 프로젝트 `COAT-1`, 배합표 `상도`(코드 `U`) 3행·`하도`(코드 `L`) 2행을 API로 준비 → `실험·원료` → `새 실험`(프로젝트·실험일 `2026-04-01`) → 주소 `#/experiments/…`, 머리 `[COAT-1-T260401]`, `초안 · 나만 볼 수 있습니다` → 목적 입력 후 Tab → `저장됨` → `배합 칸 추가`, 이름 `상도`·`하도` → `배합번호 입력`에 `COAT-1-U-0` 입력 → listbox에 `COAT-1-U-001` → 입력을 `COAT-1-U-001~003, COAT-1-U-009`로 바꿔 `넣기` → 차시 1~3이 생기고 칩 `COAT-1-U-009 — 없는 배합번호입니다.`, 상태 `배합이 빈 칸이 3개 있습니다…` → `넣을 칸` `하도`, 배합표 `하도`, `1-2` `넣기` → 차시 1·2 이름 `COAT-1-U-001 / COAT-1-L-001` 꼴 → png 한 장 첨부 → 목록에 파일명 → 새로 고침해도 그대로 → 목록으로 돌아가 `새 실험`(같은 날, `이전 실험에서 불러오기`로 방금 실험) → `[COAT-1-T260401-2]`, 목적이 채워져 있고 칸 `상도`·`하도`, 차시 없음. `catalog.spec.ts`(원료·로트)는 실험번호 3줄만 빼고 그대로 통과 | e2e `experiment-page.spec.ts` |
| AT-110 | P2 | FR-030, FR-032, NFR(접근성) | 실험 공개 범위·키보드 집어 놓기 e2e (T30, A-69·WCAG 2.5.7) | 사용자 A의 초안을 사용자 B가 목록에서 못 보고 주소를 직접 열면 "찾을 수 없습니다" → A가 `제출(모두에게 공개)` → 확인 → `제출됨 · 모두 볼 수 있습니다` → B가 열면 읽기 전용(입력 `readOnly`, `넣기`·`제출` 버튼 없음) → A는 제출 뒤에도 고찰을 고쳐 `저장됨`. 키보드만으로: `배합 목록`에 포커스 → ↓·Space로 두 행 집기 → Tab으로 `상도 칸에 놓기` → Enter → 차시 두 개와 상태 `2개를 상도 칸에 넣었습니다.`; 한 행만 집고 `차시 1 상도에 놓기` → Enter → 그 칸만 바뀜. 마우스 끌기는 쓰지 않는다 | e2e `experiment-page.spec.ts` |

검증 명령: `(cd backend && .venv/Scripts/python -m pytest -q && .venv/Scripts/python manage.py makemigrations --check) && bash ops/restore/test_upgrade.sh && (cd frontend && npm run typecheck && npm run lint && npm run test:e2e)`. `ELN_TEST_PG=1`은 돌릴 수 있으면 돌리고(번호 동시 발급·`run_no` 유일 제약이 걸린다), 못 돌리면 기록에 적는다. 기존 시험의 "앞자리 0 실험번호 보존"은 API 등록 대신 **옛 행을 직접 만들어 읽기**로 바꾼다(삭제가 아니라 기대값 변경 — A-63).

## 10. 위험 요소

| 위험 | 대응 |
|---|---|
| **초안 누출**: 실험을 읽는 경로가 여러 곳(시료·분석·로트 추적·노트 연결·검색 색인)이라 한 곳만 빠져도 A-69가 깨진다 | 4.2 점검 목록을 AT-105가 경로마다 확인. 새 조회는 `experiments.visible(actor)` 쿼리셋 하나만 쓰게 한다 |
| **이관 되돌림 불가**: 0006이 옛 `REGISTERED`를 `SUBMITTED`로, 옛 차시 배합을 새 테이블로 옮긴다 | 적용 전 백업(운영 절차 그대로), `test_upgrade.sh` 확인 줄, 옛 열 `formulation_version`은 지우지 않아 값이 남는다 |
| **기존 시험·화면 깨짐**: `POST /experiments`가 `code`를 거부하고 쓰기가 만든 사람만으로 좁아진다 | 0장에 고칠 시험 파일을 명시. `GET /experiments?project_id=`의 `id`·`code`·`title`은 유지해 `NoteCard`는 그대로 |
| **부분 저장 + 멱등 재생**: 재전송 응답의 `unresolved`는 다시 해석한 값이라 그 사이 배합이 생겼으면 첫 응답과 다를 수 있다 | 저장 결과(차시)는 한 번만 적용되므로 데이터는 안전. 프론트는 응답의 `experiment`를 그대로 믿는다 |
| **숫자만 입력의 오인식**: 옛 붙여넣기 번호·형식 3 번호는 끝 숫자가 겹칠 수 있다 | 전체 번호 일치 우선, 겹치면 `AMBIGUOUS`로 저장하지 않음(틀린 배합을 조용히 넣지 않는다) |
| **감사기록 양**: 필드 저장마다 한 줄 | blur 때만 저장, 같은 값은 기록 없음 |
| **`row_version` 하나로 모든 쓰기 직렬화**: 같은 사람이 두 창에서 고치면 409가 잦다 | 쓰는 사람이 만든 사람 하나뿐이라 수용. 409 안내 + 다시 불러오기 |
| **T31 맞물림**: 결과가 붙은 차시의 배합 변경을 T30은 409로 막는다 | T31이 "배합을 바꾸면 결과는?"을 정할 때 이 한 줄을 푼다. **T31 구현(2026-11-11)·A-80으로 해제**(값 유지, 차시 삭제 허용) |
| **`실험·원료` 화면이 길어짐** | ~~T34에서 화면 구성을 다시 짠다(O-35)~~ T34에서도 하지 않는다(A-99). T34 구현(2026-11-11, [T34 명세](t34-workspace-tabs-spec.md))으로 실험 상세가 따로 탭으로 열리고 배합표와 나란히 놓인다 |

## 11. 문서 갱신 목록 (오케스트레이터용, 구현 완료 뒤 같은 변경에서)

| 문서 | 갱신 |
|---|---|
| `docs/product/prd.md` FR-030 | 비고에 "T30 구현(날짜): 실험 기록·번호·배합 칸·차시·불러오기·첨부·번호 입력·집어 놓기, AT-104~AT-110, 명세 링크. 결과 표는 T31, 드롭은 T34" |
| `docs/decisions/decision-log.md` | **D-36**(T30 구현 모델: `Experiment`에 필드 추가·`status` DRAFT/SUBMITTED·옛 행은 SUBMITTED, 칸은 JSON `slots`, 차시 = `ExecutionRecord` + `run_no`, `ExecutionFormulation`, 버전 테이블 없이 감사기록, 새 action 없이 `notes.draft.read`/`notes.read`/`catalog.manage`(owner=`created_by`), 연결 명령 하나·부분 저장·최신 버전 고정·같은 프로젝트만, 번호 입력 문법(6.6), 런처 타일 재사용, 첨부는 LAB 묶음 `실험 첨부`) · **O-31~O-36**(12장) · A-63 비고 "실험번호 T30 구현(날짜), AT-104, 범위 O-32" · A-69 비고 "T30 구현(날짜), 제출의 뜻 O-31, AT-105" · A-50 비고 "T30 구현(날짜)" · A-49 비고 "실험번호는 T30" 갱신 · A-70 비고 "T30 화면에 로트 없음, 옛 `POST /executions`는 유지" · A-52 비고 "실험 수정은 만든 사람만(T30)" |
| `docs/plans/traceability.md` | FR-030 행 → `T30, T31, T34` / `AT-104~AT-110 (T31·T34는 착수 때 추가)`; FR-029 행에 AT-107; FR-010 행에 AT-108; FR-032 공통 행에 AT-105 |
| `docs/testing/acceptance-and-operations.md` | AT-104~AT-110 행 추가(9장 표), 구버전 호환 절에 0006 확인 줄, 실험번호 직접 등록을 쓰던 AT(AT-017 등) 문구에 "(T30 뒤: 번호 자동, 옛 번호는 읽기)" 주석 |
| `docs/design/api-and-permissions.md` | 실험 끝점을 6장으로 교체(`/experiments*`, `/projects/{id}/formulations`), §2 규칙표에 "실험: 초안은 OWNER(404), 쓰기는 AUTHOR ∧ 본인" 호출부, `POST /samples`·`/executions`·`/measurement-results` 가드 변경. 정책 버전은 그대로(`2026-11-11.3`) |
| `docs/design/data-model.md` §4 | `Experiment` 새 필드·`status`·CHECK, `ExecutionRecord.run_no`·`formulation_version`(읽지 않음), `ExecutionFormulation`, `ExperimentAttachment`, 실험번호 규칙 |
| `docs/design/t35-minimal-permissions-spec.md` §3.2 | `notes.draft.read`·`notes.read`·`catalog.manage` 행의 호출부에 `catalog/experiments.py` |
| `docs/design/architecture.md` | 모듈 경계 표에 `catalog/experiments.py`(실험 기록·차시·배합 연결) 한 줄, 초안 가시성 원칙(A-69)이 실험에도 적용됨 |
| `docs/product/functional-spec.md` | 새 화면 **SC-15 실험 상세**(상태 전이 DRAFT → SUBMITTED, 필드, 배합 칸·차시, 번호 입력, 집어 놓기, 첨부), `실험·원료` 화면 절에서 `실험번호` 패널 → 실험 목록 |
| `docs/design/home-launcher-spec.md` §4 | `실험·원료` 타일이 실험 목록을 여는 화면이 됐다는 한 줄(타일·흐림 규칙 변화 없음) |
| `docs/plans/sketch-pages-plan.md` | §2 실험 페이지 행 "T30 해소", §4 T30 행에 "구현(날짜), 명세 링크, AT", §5의 T30 행들, §8.1 실험번호 등록 칸 행 |
| `docs/plans/implementation-plan.md` | `#### T30. 실험 페이지` 절(요구사항·경로·인터페이스·시험·구현·검증·커밋 체크리스트, 작업 기록) |
| `CHANGELOG.md` | 날짜·요약·AT 번호 |
| `CLAUDE.md` 첫 단락 | "T28~T34는 아직" 부분을 구현 상태에 맞게(T28·T29·T30 구현, T31~T34는 아직) |

## 12. 결정이 더 필요한 점 (임시 기준 포함)

> **2026-11-11 모두 확정:** O-31 → A-72, O-32 → A-73, O-33 → A-74(이상 임시 기준 그대로), O-34 → A-75(초안 폐기는 **둔다**, 이관은 두지 않음), O-35 → A-76(그대로), O-36 → A-77(임시 기준보다 **엄격** — 제출 전에는 원본도 올린 사람만). 아래 표는 착수 때의 기록이다. 구현은 13장.

| ID | 질문 | 임시 기준(이 명세대로 구현) | 언제까지 |
|---|---|---|---|
| O-31 | 실험 **제출 뒤 잠그는가**, 제출을 되돌릴 수 있는가. A-69는 열람만 정했고 기획안 §3.7은 "실험은 계속 고친다"고 했다 | 제출 = **공개 전환**(한 방향, 되돌리기 없음). 잠그지 않고 만든 사람이 계속 고치며 변경마다 감사기록. 검토·승인은 없다(승인 상태는 보고서 개정본, T32). 잠금으로 바꾸려면 `_writable`에 상태 검사 한 줄 | T32 착수 전(발췌가 "제출된 실험만"인지와 함께) |
| O-32 | 실험번호의 **유일 범위**(프로젝트 안 / 연구실 전체)와 **실험일 정정**. A-63은 "같은 날 두 번째"의 범위를 말하지 않았다 | **프로젝트 범위**(기존 제약 그대로, 화면은 `약어 · 번호`). 실험일·번호는 만든 뒤 고정, 잘못 골랐으면 새 실험. 연구실 전체로 바꾸려면 `next_experiment_code`의 필터와 유일 제약 하나(옛 번호 중복 점검 필요) | 첫 실제 실험을 만들기 전 |
| O-33 | 실험 필드 변경 이력에 **이전 글 내용**을 남길지. 감사기록은 200자 ref뿐이고 본문을 넣지 않는 규칙이라, 지금 설계로는 "누가·언제·어느 필드"와 해시·길이만 남고 **이전 내용은 사라진다** | 해시·길이만(기획안 §3.7 "별도 버전 테이블 없음, 승인본 + 최신 작업본이면 충분"). 내용이 필요하면 `ExperimentChange(experiment, field, old_text, at, actor)` 추가 전용 테이블 하나 | 출시 승인 전(데이터 신뢰 요구 수준 확인) |
| O-34 | 초안 실험의 **폐기**와 **퇴사자 초안 이관**. 노트에는 폐기(`notes.archive`)·담당 인계(A-30)가 있다 | 둘 다 **두지 않는다**. 잘못 만든 초안은 본인에게만 보이는 채 남고 번호는 다시 쓰지 않는다. 비활성 사용자의 초안은 아무에게도 보이지 않는다(행은 보존). 필요해지면 Manager용 이관 끝점 하나 | 실제 사례가 생길 때 |
| O-35 | 실험 페이지에 **전용 런처 타일**(13번째)을 둘지. A-45가 홈 그리드를 4열 × 3행으로 확정했다 | **두지 않는다**. `실험·원료` 타일의 화면 맨 위가 실험 목록이다(5.1). 전용 타일로 바꾸려면 `registry.ts`·`LAUNCHER_IDS`에 한 줄씩 + 그리드 행 수 결정 | T34 착수 전(화면 구성을 다시 짤 때) → T34에서도 하지 않음(A-99) |
| O-36 | **초안 실험에 붙인 원본 파일**의 공개 범위. A-55는 원본을 로그인 전원이 열람·다운로드한다고 했고 A-69는 초안을 작성자만 본다고 했다. 원본은 자료 묶음에 올라가 묶음 목록(`GET /assets?collection_id=`)에 파일명이 보인다 | **노트 초안과 같은 수준**: 실험 ↔ 원본 **연결**은 초안과 함께 숨기고, 원본 자체는 `실험 첨부` 묶음에서 로그인 전원이 볼 수 있다(파일명·내려받기). 막으려면 초안에만 붙은 원본을 `assets` 조회에서 거르는 검사가 필요(노트 초안 첨부도 함께) | 출시 승인 전 |

## 13. 구현 편차와 확정 반영 (2026-11-11)

> 설계 제안(구현 기록) · 갱신: 2026-11-11 · 관련: [결정 기록 A-72~A-77·D-36](../decisions/decision-log.md), [구현 계획 T30](../plans/implementation-plan.md)

이 명세와 달리 구현했거나, 12장 확정으로 더해진 점이다. 나머지는 1~10장대로다.

| 항목 | 명세(계획) | 구현 |
|---|---|---|
| 차시 번호 재사용 방지 | 새 차시 = 그 실험 `run_no` 최댓값 + 1 | **`Experiment.run_seq`** 추가(마지막으로 발급한 차시 번호). 마지막 차시를 지운 뒤에도 그 번호를 다시 쓰지 않는다 |
| 상태 CHECK | `experiment_status`: `DRAFT`/`SUBMITTED` | `DRAFT`/`SUBMITTED`/**`VOID`**(A-75 폐기) |
| 초안 폐기(A-75, O-34 확정) | 없음 | **`POST /api/v1/experiments/{eid}/discard`** 본문 `{"reason": "…"}`(필수, 500자 이내) + `Idempotency-Key` → 200 `{"data": {"id", "status": "VOID", "row_version"}}`. 남의 초안 404, 남의 제출 실험 403, `DRAFT`가 아니면 409 `STATE_CONFLICT`. 감사기록 `experiment.discarded`(`DRAFT` → `VOID`, 사유는 감사 사유 칸). `VOID`는 만든 사람에게도 목록·조회·검색·분석·시료에서 보이지 않는다(`visible()`·`readable()`), 행과 번호는 남는다(규칙 5·10). 같은 요청키 재전송은 첫 결과 |
| 초안 첨부 숨김(A-77, O-36 확정) | 연결만 숨기고 원본은 `실험 첨부` 묶음에서 전원 열람 | **`assets/services.py` `hidden_versions(user_id)`** 한 곳에서 원본 **버전마다** 거른다: `실험 첨부` 묶음(LAB)의 버전 중 남이 올렸고 제출된 실험에 붙지 않은 것. 목록·열람·미리보기·내려받기·추출·검색·다른 기록에 연결·감사 조회·내보내기가 이 쿼리를 지난다. 업로드했지만 실험에 붙이지 않은 원본도 다른 사람에게 숨는다 |
| 백업 복원 호환 | 언급 없음 | `operations/backup.py`가 옛 백업의 `registration_status`를 `status`로 바꿔 복원한다(옛 `REGISTERED` → `SUBMITTED`) |
| 옛 `POST /executions` | 배합을 `ExecutionFormulation(s1)`로 저장 | 실험의 **첫 칸(`slots[0]`)**에 저장(칸 순서를 바꾼 실험도 첫 칸) |
| 번호 입력 구분자 | `,` `;` 줄바꿈(AT-107 문구는 "전각 `，`가 아닌") | 같은 구분자를 **NFKC 뒤에** 나누므로 전각 쉼표 `，`도 구분자로 동작한다 |
| `ops/restore/test_upgrade.sh` | 0005 다음에 확인 1줄 | 옛 실험 하나와 차시 2개를 심은 뒤 0006 이관을 확인한다 |
| PostgreSQL 시험 | 돌릴 수 있으면 | 새 시험을 `ELN_TEST_PG=1`로 돌려 통과(번호 동시 발급·`run_no` 유일 제약 포함) |
