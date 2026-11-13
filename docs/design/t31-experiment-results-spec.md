# T31 실험 결과 표 구현 명세

> 설계 제안(확정 결정 A-79~A-81 반영, 구현 2026-11-11, 편차는 12장) · 갱신: 2026-11-13 · 관련: [기획안 구현 계획 §1 실험·§3(1·3·4)·§4 T31·§5](../plans/sketch-pages-plan.md), [결정 기록 A-50·A-62·A-64·A-69·A-70·A-72·A-74·A-79~A-81·D-33·D-36](../decisions/decision-log.md), [T30 명세](t30-experiment-page-spec.md), [T28 명세](t28-measurement-items-spec.md), [T35 명세 §3](t35-minimal-permissions-spec.md), [데이터 모델 §4·§5.1](data-model.md), [API·권한](api-and-permissions.md), [추적표](../plans/traceability.md)

백엔드와 프론트엔드가 **병렬로** 작업하기 위한 작업 지시서다. 둘 사이의 계약은 5장(API 계약)이며, 프론트는 5장의 JSON을 Playwright `route`로 스텁해 먼저 만들 수 있다. 확정 결정(A-50 결과 표 한 행 = 차시·열 = 측정 템플릿 항목·빈칸 허용, A-64 항목 종류 TEXT, A-69·A-72 초안 열람·제출 뒤 소유자 수정, A-70 로트 없음)을 코드 단위로 옮긴 것이다. 이 명세 초안의 임시 기준 세 가지는 **2026-11-11 책임자가 A-79(프로젝트 기본 템플릿 없음)·A-80(값 있는 차시의 배합 교체·삭제 허용, 값 유지)·A-81(셀에 값·빈칸·글자·기호 모두 입력)로 확정**했고 11장에 반영 내용을 적었다. 구현 모델은 결정 기록에 **D-37(설계 제안)**으로 올린다(10장).

## 0. 작업 분담과 파일 범위 (모듈 경계)

| 담당 | 건드리는 범위 | 건드리지 않는 범위 |
|---|---|---|
| 백엔드 | `backend/apps/measurements/models.py`(`kind` CHECK에 `TEXT`), `backend/apps/measurements/services.py`(`KINDS`·`_check_unit`·`_check_grades`·오류 문구 1줄), **새 파일** `backend/apps/measurements/migrations/0002_item_kind_text.py`, `backend/apps/catalog/models.py`(`Experiment` 필드 2개, `MeasurementResult.item` NOT NULL·CHECK 교체), **새 파일** `backend/apps/catalog/migrations/0007_result_table.py`, **새 파일** `backend/apps/catalog/results.py`(결과 표 서비스·셀 값 해석 전부), `backend/apps/catalog/experiments.py`(`_view`에 `result_table` 1곳, `_load_into` 1곳, `_set_one`의 409 삭제, `delete_run`이 표용 시료를 함께 지움), `backend/apps/catalog/services.py`(`record_measurement` 가드 1줄), `backend/apps/catalog/api.py`(경로 2개), `backend/apps/analytics/services.py`(숫자 아닌 값 요약 제외 2줄), `backend/apps/operations/backup.py`(옛 세트 `item` NULL 보정 함수 1개), **새 파일** `backend/tests/integration/test_experiment_results.py`, `backend/tests/security/test_experiment_results_permissions.py`, `backend/tests/integration/test_measurement_items.py`(TEXT 사례 추가), `backend/tests/integration/test_experiment_links.py`(A-80 사례, 8장 끝), `ops/restore/test_upgrade.sh`(시드 2줄·확인 1줄) | `backend/apps/authorization/policy.py`(**변경 없음**, 새 action 없음), `apps/measurements/api.py`(끝점 추가 없음), `MeasurementResult.metric_name`·`unit` 열(남긴다), `Sample` 스키마, `ExecutionRecord`·`ExecutionFormulation`, `MaterialLot`·`ExecutionMaterial`(A-70), 노트·검색·내보내기(`MeasurementResult`를 읽지 않는다 — 확인함) |
| 프론트엔드 | **새 파일** `frontend/src/features/experiments/ResultTable.tsx`, `frontend/src/features/experiments/api.ts`(타입·함수 추가), `frontend/src/features/experiments/ExperimentDetailPage.tsx`(첨부 영역 **앞**에 `<ResultTable>` 1줄 + 저장 직렬 큐 공유 + `차시 삭제` 버튼의 `has_results` 비활성 → 확인 문구, 7.3), **새 파일** `frontend/tests/e2e/experiment-results.spec.ts`, `frontend/tests/e2e/analytics.spec.ts`(측정 결과를 `POST /measurement-results` 대신 결과 표로 넣는다면 그 부분만) | `features/measurements/ItemPicker.tsx`(import만 — `taken`·`onPick`·`onCreated` 그대로), `features/measurements/api.ts`(`listTemplates`·`getTemplate`·`useSubmitKey` import만), `features/analytics/**`(T33), `features/catalog/**`, `main.tsx`·`TopBar.tsx`(경로 없음) |
| 공통(마지막에 한 사람) | 10장 문서 갱신, `CHANGELOG.md` | — |

두 작업이 만나는 지점은 e2e 실행 하나뿐이다.

## 1. 목표·범위·범위 밖

**목표.** 실험 상세(SC-15)에 **결과 데이터 표**를 넣는다. 행 = 차시(`ExecutionRecord`, T30), 열 = 실험이 고른 **측정 템플릿 버전의 항목** + 실험에서 **더 넣은 항목**, 셀 = 입력한 글자 그대로(숫자·`<5` 같은 한계 표기·등급·글자·기호, A-81), 빈칸 허용(A-50). 값은 기존 `Sample`·`MeasurementResult`에 저장해 분석(`apps/analytics`)·로트 추적·`GET /samples`가 그대로 동작한다. 측정 항목 종류 **TEXT**를 더하고(A-64) 결과 값 제약을 바꾼다(2.2). `MeasurementResult.item`을 NOT NULL로 만든다.

**범위 밖 — 뒤 작업.** 비교 표·피벗·`analytics` 교체(**T33** — 구현 2026-11-11, 옛 집계 삭제(A-90), [T33 명세](t33-result-comparison-spec.md)), 보고서 발췌(**T32** — 구현 2026-11-11, [T32 명세](t32-report-page-spec.md)), 끌어다 놓기·탭(**T34**), 프로젝트별 기본 측정 템플릿(A-79로 **두지 않음**), 방법·조건·출처 위치(`method`·`conditions`·`source_locator` — 옛 끝점만), 엑셀 붙여넣기·내보내기, `metric_name`·`unit` 열 삭제(T33 뒤 `Collection` 정리 때), 원료 로트(A-70). 미구현 기능의 메뉴·자리 표시는 만들지 않는다.

**결과 표에는 서식·병합을 두지 않는다(A-106, 2026-11-13).** A-100의 기본 표 서식은 대상이 보고서 본문 표로 바뀌어 [T37](t37-result-table-format-spec.md)에서 구현했다. 결과 표·`catalog` 앱은 그대로다.

## 2. 데이터 모델·마이그레이션

### 2.1 왜 `Sample`·`MeasurementResult`를 그대로 쓰나

대안 (가) 차시 × 항목 셀 테이블을 새로 만든다 — 분석·로트 추적·`GET /samples`·`catalog/0004` 이관·T33 계획이 모두 `MeasurementResult`를 보므로 둘을 동기화하거나 전부 고쳐야 한다. 대안 (나) **차시마다 표용 시료 하나**(`Sample`, `execution=차시`, `code="R{run_no}"`)를 두고 셀 하나 = 그 시료의 `MeasurementResult` 하나 — 새 테이블 없음, 분석은 `metric_name`·`value_decimal`을 그대로 읽는다. (나)를 택한다. 표용 시료는 **첫 값을 넣을 때** 만들고 값이 모두 비면 지운다(시료가 있음 = 결과가 있음 → T30 `has_results` 그대로).

### 2.2 변경

| 모델 | 변경 | 규칙 |
|---|---|---|
| `MeasurementItem` CHECK `measurement_item_kind` | `kind IN ('NUMBER','GRADE','TEXT')` | A-64. TEXT는 `unit` 선택(빈 문자열 허용), `grade_options` 비움. `kind`는 여전히 바꿀 수 없다 |
| `Experiment.measurement_template_version` | **추가** FK(`measurements.MeasurementTemplateVersion`, NULL, PROTECT, related `+`) | 결과 표의 기본 열. 버전을 **고정**한다(템플릿에 새 버전이 생겨도 표는 안 바뀌고 `latest_version_no`로 알림, T30 배합 버전과 같은 원칙) |
| `Experiment.extra_item_ids` | **추가** JSON list(기본 `[]`) | 실험에서 더 넣은 항목 ID(순서 보존). `MeasurementTemplateVersion.item_ids`와 같은 모양(D-33). 템플릿 항목과 겹치면 넣지 않는다 |
| `MeasurementResult.item` | **NOT NULL**(`null=False`) | 이관 2.3 ②가 먼저 채운다 |
| `MeasurementResult` CHECK `measurement_value_status` | **교체**: `MEASURED → value_text != ''` **그리고** `NOT_MEASURED·INVALID → value_decimal IS NULL`. `BELOW_LIMIT`·`ABOVE_LIMIT`는 제약 없음(한계값이 있으면 `value_decimal`에 둔다) | "값 없음 상태를 숫자(0 포함)로 대체하지 않는다"는 원래 뜻을 지키고, 글자·기호 값(A-81)과 한계 표기 `<5`를 허용한다. DB는 항목 종류를 못 보므로 종류별 규칙(4.2)은 서비스가 지킨다. **기존 행은 모두 만족**: 옛 CHECK가 MEASURED에 `value_decimal`(과 원문 `value_text`)을, 그 밖 상태에 `value_decimal NULL`을 강제했다 |
| `MeasurementResult.metric_name`·`unit` | 그대로(NOT NULL) | 표가 쓸 때 `item.name`·`item.unit` **스냅샷**을 넣는다(분석 호환·D-33 ⑤). 삭제는 T33 뒤 |
| `Sample` | 변경 없음 | 표용 시료 = `execution_id`가 그 차시이고 `code == f"R{run_no}"`. 옛 시료(다른 코드)는 표에 보이지 않고 `GET /samples`·분석에만 남는다 |

`UNIQUE(sample, item)`은 **두지 않는다**: 옛 끝점·시험(AT-069 "같은 항목 결과를 따로 센다")이 한 시료에 같은 항목을 여러 번 넣는다. 대신 표용 시료에는 결과 표 명령만 쓰게 옛 끝점을 막는다(4.4) — 그러면 (표용 시료, 항목)당 행이 하나뿐임을 서비스가 보장한다.

### 2.3 마이그레이션

| 파일 | 의존 | 내용 |
|---|---|---|
| `measurements/0002_item_kind_text.py` | `("measurements", "0001_initial")` | `RemoveConstraint measurement_item_kind` → `AddConstraint`(TEXT 포함) |
| `catalog/0007_result_table.py` | `("catalog", "0006_experiment_page")`, `("measurements", "0002_item_kind_text")` | ① `AddField` `Experiment.measurement_template_version`·`extra_item_ids` ② `RunPython(backfill, noop)`: `item IS NULL`인 결과를 **`catalog/0004`의 `link_metric_names`를 `importlib.import_module("apps.catalog.migrations.0004_measurement_item_fk")`로 불러 다시 실행**(멱등 — `item__isnull=True`만 갱신, 항목은 `get_or_create`)해 채운다. T28~T31 사이 옛 끝점으로 들어온 "모르는 이름·단위" 결과가 대상이다. 같은 규칙(이름·단위 키, `created_by` NULL, `kind NUMBER`)을 두 번 적지 않는다 ③ `AlterField item null=False` ④ `RemoveConstraint measurement_value_status` → `AddConstraint`(2.2) |

**설계 제안(`item` NULL 처리):** 옛 행을 지우거나 가짜 항목 하나에 몰지 않고, 0004와 같은 규칙으로 (이름, 단위)마다 항목을 만들어 연결한다. 되돌림은 `noop`(항목이 남아도 해가 없다, D-33 ③과 같은 판단). 이관으로 생긴 항목은 `kind NUMBER`라 글자 값이던 옛 결과는 없다(옛 CHECK가 MEASURED에 숫자를 요구했다).

`ops/restore/test_upgrade.sh`: 1단계 옛 시드에 `MeasurementResult`를 **두 건** 심는다(연결될 항목이 없는 이름 `드릴점도`·단위 `cP`, 상태 `MEASURED`·`value_text='1'`·`value_decimal=1`과 `NOT_MEASURED` 한 건, 옛 코드에 `item` 필드가 없어도 되게 `metric_name`·`unit`만). 2A의 기존 확인 줄(`item__isnull` 0건, 46행)이 그대로 0007을 검증하고, 2B(복원) 뒤에 같은 확인 줄을 한 줄 더한다.

### 2.4 구버전 데이터 호환

- **마이그레이션 경로**(2A): 2.3대로. 옛 결과의 `value_text`·`value_decimal`·`unit`·`metric_name`·`value_status`는 바뀌지 않는다.
- **복원 경로**(2B, `operations/backup.py`): 0007 이전 백업 세트의 `catalog.measurementresult` 레코드에 `item`이 없거나 `null`이면 `restore_backup`이 적재 전에 **`_upgrade_legacy_measurements(records)`**로 (이름 키, 단위 키)마다 `measurements.measurementitem` 레코드를 세트에 추가(새 UUID, `created_by null`, `kind NUMBER`; 세트 안에 같은 키 항목이 이미 있으면 그것)하고 `item`을 채운다 — `_upgrade_legacy_experiments`와 같은 자리·같은 방식. 옛 `catalog.experiment` 레코드에 없는 `measurement_template_version`·`extra_item_ids`는 모델 기본값(NULL·`[]`)으로 적재된다.
- 옛 끝점 `POST /samples`·`POST /measurement-results`·`GET /samples`·`POST /executions`는 **계약 유지**(4.4의 가드만 추가). `POST /measurement-results`는 이제 `item`이 필수이므로 이름·단위가 맞는 항목이 없으면 **항목을 만들어 연결**한다(0004 규칙과 같음: `kind NUMBER`, `created_by`=호출자). 숫자만 받는 옛 계약이라 종류는 NUMBER가 맞다.

## 3. 규칙표

**새 action 없음, `policy.py` 변경 없음.** T30의 `readable`/`writable`을 그대로 쓴다.

| 동작 | 판정 | 비고 |
|---|---|---|
| 결과 표 읽기(`GET /experiments/{eid}`의 `result_table`) | `readable`: 제출됨은 LOGIN, 초안은 만든 사람만(아니면 404) | A-69. 표는 실험 보기 안에 있으므로 따로 새는 경로가 없다 |
| 열 바꾸기·셀 저장·값 있는 차시의 배합 교체·삭제 | `writable`: AUTHOR ∧ 만든 사람, 프로젝트 ACTIVE | A-72 제출 뒤에도 만든 사람이 고친다. A-80 |
| 열에 넣을 항목·템플릿 | `catalog.read`(로그인 전원, T28) | 사용 중지 항목·템플릿은 **새로** 넣을 수 없고 이미 든 것은 남는다(값 보존) |
| 분석·로트 추적에서 초안 결과 | T30 4.2 그대로(`visible(actor)`) | 새 필터 없음 |

Approver·다른 Author·REVIEW_ONLY·비로그인의 오류 코드는 T30 5장과 같다.

## 4. 결과 표 규칙

### 4.1 열

`columns` = `measurement_template_version.item_ids` + `extra_item_ids`(중복 제거, 앞선 것 우선) 순. 항목 값(이름·단위·종류·선택지)은 **현재** 마스터 값(D-33 스냅샷 아님). 열은 사용 중지 항목이어도 보인다(값이 있을 수 있다). 열 수 최대 40(템플릿 + 추가 합계, 코드 주석 `shortcut: 40열 고정, 더 필요하면 가로 스크롤·고정 열`).

열을 빼는 모든 경우(추가 항목 제거, 템플릿 버전 교체·해제로 항목이 사라짐)에 **그 항목에 값이 있는 차시가 하나라도 있으면 422** `{"columns": "값이 들어 있는 열은 뺄 수 없습니다: 점도 (cP)"}` — T30 "배합이 들어 있는 칸은 지울 수 없습니다"와 같은 규칙. 값을 먼저 비우면 뺄 수 있다.

### 4.2 셀 값 (A-81: 값·빈칸·글자·기호 모두 입력)

빈칸이 아닌 모든 셀은 **입력 원문을 `value_text`에 그대로**(strip만, 1~50자 — 열 길이) 저장한다. 종류는 `value_status`·`value_decimal`만 정한다. 해석은 순수 함수 `results.interpret(kind, grade_options, raw) -> (status, decimal)`(단위 시험 대상)이며, 비교용으로만 NFKC(전각 `＜`·`１０` → 반각)를 쓰고 저장 원문은 바꾸지 않는다.

| 항목 종류 | 입력(NFKC 뒤) | `value_status` | `value_decimal` | 뜻 |
|---|---|---|---|---|
| NUMBER | `Decimal`로 읽히는 유한 수(`10.7`, `-0.5`, `1e3`) | `MEASURED` | 그 수 | 집계 대상 |
| NUMBER | `<n` `<=n` `≤n`(접두 뒤 공백 허용, n은 유한 수) | `BELOW_LIMIT` | n | 검출 한계 미만 |
| NUMBER | `>n` `>=n` `≥n` | `ABOVE_LIMIT` | n | 한계 초과 |
| NUMBER | 그 밖 모든 글자·기호(`N/D`, `측정불가`, `-`, `10±1`) | `NOT_MEASURED` | NULL | "숫자 값 없음". 분석이 제외한다 |
| GRADE | 아무 글자(선택지는 화면 제안일 뿐, 선택지 밖도 허용) | `MEASURED` | NULL | 등급·글자 |
| TEXT | 아무 글자 | `MEASURED` | NULL | 글자 |
| (모두) `null` 또는 빈 문자열 | — | 행 **삭제**. 차시의 표용 시료에 결과가 남지 않으면 시료도 삭제 | | 빈칸 = 행 없음 |

- 숫자 항목의 비숫자 글자에 **`NOT_MEASURED`**를 쓰는 이유: 기존 상태 중 "숫자 값이 없다"에 가장 가깝고(`INVALID`는 "측정은 했으나 무효"), 분석은 `MEASURED`가 아닌 모든 상태를 `excluded`로 세므로 결과가 같다. 새 상태를 더하면 CHECK·분석·T33을 함께 고쳐야 해서 더하지 않는다.
- 오류는 길이뿐: 422 `{"cells.{i}": "50자 이내로 입력하세요."}`. "숫자를 입력하세요"류 거부는 **없다**(A-81).
- 공통 저장값: `metric_name=item.name`, `unit=item.unit`, `method=""`, `conditions={}`, `source_locator=""`, `origin_key=""`. 같은 (표용 시료, 항목)에 이미 행이 있으면 **그 행을 고친다**(`value_text`·`value_decimal`·`value_status`·`metric_name`·`unit`). 0이나 빈 문자열로 "측정 안 함"을 대신하지 않는 원칙은 그대로(빈칸 = 행 없음, 글자 `N/D`는 `NOT_MEASURED`로 숫자가 아님).
- 값 덮어쓰기는 A-72(실험은 계속 고치는 기록)·A-74(이전 글은 감사기록 요약만)와 같은 선이다. 보고서에 넣은 값은 넣은 시점 사본(A-71)으로 남는다.

### 4.3 차시의 배합 교체·삭제 (A-80: 허용, 값은 유지)

- **배합 교체·비우기**(`POST …/formulation-links` + `run_id`): 값이 있어도 **허용**. T30 `_set_one`의 `Sample` 존재 409를 **지운다**(표용·옛 시료 구분 없이 — 결정이 "값은 그 차시에 남는다"이고 옛 시료도 같은 차시의 결과다). 값은 그대로 그 차시에 남아 새 배합의 결과가 된다. 감사기록은 기존 `experiment.formulation_linked`/`_unlinked` 그대로(`has_results`인 차시면 `after_ref` 끝에 ` (결과 유지)`를 붙여 뒤에 읽는 사람이 알게 한다).
- **차시 삭제**(`DELETE …/runs/{rid}`): 표용 시료가 있어도 **허용**. 그 시료의 결과 행 전부 → 시료 → 칸 연결 → 차시 순으로 지운다(PROTECT 순서). 감사기록 `experiment.run_deleted`의 `before_ref`를 `차시n 이름 (결과 N개)`로. **옛 시료(코드가 `R{n}`이 아닌 것)·로트 기록(`ExecutionMaterial`)이 있으면 409 유지** `"옛 시료나 로트 기록이 있는 차시는 지울 수 없습니다."` — 옛 시료는 옛 끝점·붙여넣기로 들어온 출처 기록이라 표가 대신 지우지 않고(규칙 10), 로트는 A-70대로 손대지 않는다. 운영 데이터에는 둘 다 없다(출시 전).
- `has_results`는 뜻 그대로(차시에 시료가 있음)이고 화면은 이를 **막는 데가 아니라 확인 문구에** 쓴다(7.1 ⑥).

### 4.4 감사기록

`append_event(actor, action, ResourceRef("experiment", e.id), meta, before_ref, after_ref)` — T30 `_ev`·`_clip` 그대로(200자, 넘치면 `…+N`).

| action | before_ref → after_ref |
|---|---|
| `experiment.result_columns_changed` | `템플릿명 v1 +2`(템플릿 없음은 `-`, `+N` = 추가 항목 수) 전 → 후 |
| `experiment.results_changed` | 바뀐 셀마다 `차시n 항목명:전원문` → `차시n 항목명:후원문`(빈칸은 `-`)을 `,`로 이음. 원문이 같으면 세지 않는다. 모두 같으면 기록·버전 증가 없음 |
| `experiment.run_deleted` / `formulation_linked` / `_unlinked` | 4.3의 보강(결과 개수·`(결과 유지)`) |

옛 `measurement.recorded`·`sample.registered`(옛 끝점)는 그대로.

### 4.5 옛 끝점 가드 (2.2의 "표용 시료에는 표만 쓴다")

- `record_measurement`(`POST /measurement-results`): `sample.execution_id`가 있고 `sample.code == f"R{sample.execution.run_no}"`면 422 `{"sample_id": "결과 표 시료에는 결과 표로 입력하세요."}`. 판정 함수 `results.is_table_sample(sample)` 하나를 `delete_run`도 쓴다.
- `register_sample`(`POST /samples`): 가드 없음. 옛 끝점이 `R1`을 먼저 만들어도 표가 `get_or_create`로 그 시료를 쓴다(무해).

### 4.6 분석(`apps/analytics`) 유지

> **T33 구현(2026-11-11):** 아래 옛 집계(`aggregate_measurements`·`/analytics/*`)는 A-90으로 삭제됐다. 비교 표 요약은 T33이 `item` 기준·`MEASURED` 숫자만으로 다시 계산한다([T33 명세](t33-result-comparison-spec.md) 4.6).

분석의 집계 대상 = **`MEASURED`이고 `value_decimal`이 있는 행**. `aggregate_measurements`는 이미 `MEASURED`가 아닌 행을 `excluded`로 세므로 `BELOW_LIMIT`·`NOT_MEASURED`(글자)는 자동 제외된다. GRADE·TEXT의 `MEASURED`(`decimal None`)가 `summary`의 `min()`을 깨뜨리므로 **두 줄 변경**: `values = [pt["decimal"] for pt in points if pt["unit"] == unit and pt["decimal"] is not None]`, 비면 그 단위 요약을 건너뛴다. `points[].value`(원문)는 그대로 돌려준다. `list_metrics`는 `metric_name` 집합이라 표가 스냅샷을 넣으므로 그대로 동작한다. T33이 `item` 기준으로 교체할 때까지의 최소 변경이다.

## 5. API 계약

공통 규약은 T30 6장과 같다(`{"data", "meta"}`, 요청키 헤더·`run_once`·`IDEMPOTENCY_MISMATCH`, `expected_row_version` 불일치 409 `STATE_CONFLICT`, 오류 봉투). `run_once`의 `target_key`는 실험 ID.

### 5.1 `ExperimentView`에 더하는 `result_table`

```json
"result_table": {
  "template": {"template_id": "uuid", "name": "코팅 기본", "version_id": "uuid", "version_no": 1, "latest_version_no": 2,
               "active": true},                                    // 없으면 null
  "columns": [{"item_id": "uuid", "name": "점도", "unit": "cP", "kind": "NUMBER", "grade_options": [], "active": true, "source": "TEMPLATE"},
              {"item_id": "uuid", "name": "외관", "unit": "", "kind": "GRADE", "grade_options": ["우수","양호","불량"], "active": true, "source": "TEMPLATE"},
              {"item_id": "uuid", "name": "Gardner", "unit": "", "kind": "TEXT", "grade_options": [], "active": true, "source": "EXTRA"}],
  "cells": {"<run_id>": {"<item_id>": {"value": "<5", "status": "BELOW_LIMIT"}}}
}
```

`cells`에는 값이 있는 셀만 있다(빈칸은 키 없음). `value`는 입력 **원문**(`value_text`), `status`는 4.2의 해석 결과(표는 `value_decimal`을 돌려주지 않는다 — 화면은 원문만 보인다). 옛 끝점으로 표용 시료에 넣었던 행(`value_text ''`인 `NOT_MEASURED` 등)은 `value ""`로 보이고 입력하면 덮어쓴다. 템플릿 버전의 항목 중 마스터에 없는 ID는 `{"name": "(삭제된 항목)"}`로 보인다(T28 9장과 같음, 숨기지 않는다). `runs[].has_results`는 T30 그대로(시료 존재).

### 5.2 열 바꾸기

```
PUT /experiments/{eid}/result-columns
    {"expected_row_version": 7, "template_version_id": "uuid" | null, "extra_item_ids": ["uuid", …]}
                                                         두 키 모두 필수(전체 교체). extra는 템플릿 항목과 겹치면 서버가 뺀다
→ 200 ExperimentView
    404 template_version_id가 없음 · 남의 초안
    422 {"template_version_id": "사용 중지된 측정 템플릿입니다."}      새로 고르는 템플릿이 비활성(이미 고른 것 유지는 허용)
    422 {"extra_item_ids": "존재하지 않는 항목이 있습니다."} · {"extra_item_ids": "같은 항목이 두 번 들어 있습니다."}
    422 {"extra_item_ids": "사용 중지된 항목은 넣을 수 없습니다."}      새로 넣는 항목만 검사(이미 든 것은 유지)
    422 {"columns": "결과 열은 40개까지입니다."}
    422 {"columns": "값이 들어 있는 열은 뺄 수 없습니다: 점도 (cP)"}
    409 STATE_CONFLICT 버전 불일치 · 프로젝트 비활성
    run_once("experiments.result_columns", eid, meta, {"v", "t", "x"})
```

템플릿 고르기·`최신 버전으로 바꾸기`·열 추가·열 빼기가 모두 이 끝점이다. 값이 같으면 버전 그대로·감사기록 없음.

### 5.3 셀 저장

```
POST /experiments/{eid}/results
     {"expected_row_version": 8, "cells": [{"run_id": "uuid", "item_id": "uuid", "value": "<5"},
                                          {"run_id": "uuid", "item_id": "uuid", "value": null}]}
                                                         1~200개. 같은 (run_id, item_id)가 두 번이면 422
→ 200 ExperimentView                                      전부 저장하거나 전부 안 한다(한 트랜잭션)
     404 run_id가 이 실험의 차시가 아님 · 남의 초안
     422 {"cells": "1~200개를 보내세요."} · {"cells.3": "이 실험의 결과 열이 아닙니다."}(item_id가 columns에 없음)
     422 {"cells.3": "50자 이내로 입력하세요."} · {"cells": "같은 칸이 두 번 들어 있습니다."}
     409 STATE_CONFLICT 버전 불일치 · 프로젝트 비활성
     run_once("experiments.results", eid, meta, {"v", "c": [[run_id, item_id, strip한 원문 또는 null], …]})
```

셀 하나 저장(blur)도 이 끝점에 `cells` 1개로 보낸다. 배열을 받는 이유는 붙여넣기(뒤 작업)가 같은 끝점을 쓰게 하려는 것뿐이고 지금 화면은 1개씩 보낸다. 빈 배합 칸(`warnings` EMPTY_SLOT)이 있는 차시에도 값을 넣을 수 있다(A-50 "경고", 막지 않음).

### 5.4 바뀌는 기존 끝점

| 경로 | 바뀌는 점 |
|---|---|
| `POST /measurement-items`·`PATCH` | `kind`에 `TEXT` 허용. 오류 문구 `NUMBER, GRADE 또는 TEXT여야 합니다.`(AT-095 기대 문구 갱신). TEXT: `unit` 빈 값 허용, `grade_options`는 비어야 함(`글자 항목에는 등급 선택지를 넣지 않습니다.`) |
| `POST /measurement-results` | 4.5 가드. 항목이 없으면 만들어 연결(2.4). 응답 불변 |
| `GET /experiments/{eid}` | `result_table` 추가(5.1). 나머지 불변 |
| `POST /experiments/{eid}/formulation-links`(`run_id`) | 값 있는 차시의 교체·비우기 **200**(A-80). 409 "측정 결과가 있는 차시의 배합은 바꿀 수 없습니다." 삭제 |
| `DELETE /experiments/{eid}/runs/{rid}` | 표용 시료가 있어도 **200**, 값이 함께 지워진다(A-80). 409 문구는 옛 시료·로트 기록일 때만(4.3) |
| `POST /experiments/{eid}/load-from`·`POST /experiments {copy_from}` | 대상에 표용 시료가 없으면 `measurement_template_version`·`extra_item_ids`도 복사(칸 구성과 같은 조건 — `_load_into`가 열은 표용 시료 유무로 판단; 칸은 기존 규칙 그대로). 응답에 `columns_kept: true|false` 추가 |
| `GET /samples?experiment_id=` | 불변(표용 시료 `R1`…이 함께 보인다) |

## 6. 모듈 경계·구현 순서

```
catalog/results.py       ← catalog.experiments (readable/writable/_lock/_bump/_ev/_clip/get_experiment), measurements.models, core.validation
catalog/experiments.py   → catalog.results (_view의 result_table, delete_run의 is_table_sample·결과 삭제; 순환 import는 함수 안 import로 피한다)
catalog/services.py      → catalog.results.is_table_sample (record_measurement 가드)
analytics/services.py    변경 2줄, import 없음
```

`measurements`는 여전히 `catalog`를 import하지 않는다. 구현 순서(한 커밋 단위, 실패하는 시험 먼저):

| 순서 | 백엔드 | 프론트엔드 |
|---|---|---|
| 1 | AT-111 실패 → `measurements/0002`·`KINDS`·검증 → `catalog/0007`(필드·backfill·NOT NULL·CHECK) → `makemigrations --check` | `api.ts` 타입 + 5.1 JSON 스텁, `ResultTable` 읽기 전용 표 |
| 2 | AT-112 실패 → `results.py` `put_columns` + `_view` `result_table` + `_load_into` | 템플릿 select·`열 추가`(ItemPicker)·`열 빼기` |
| 3 | AT-113 실패 → `interpret` 단위 시험 → `save_cells`·감사기록·`record_measurement` 가드·분석 2줄 | 셀 입력(blur 저장·직렬 큐·409) |
| 4 | AT-116 실패 → `_set_one` 409 삭제·`delete_run` 표용 시료 삭제·AT-107 문구 | `차시 삭제` 확인 문구 |
| 5 | AT-114 보안 시험, `backup.py` 보정, `test_upgrade.sh` 시드·확인, (가능하면) `ELN_TEST_PG=1` | 스텁 제거, e2e AT-115, `analytics.spec`·`experiment-page.spec` 확인 |

## 7. 프론트엔드

### 7.1 `ResultTable.tsx` — `<section aria-label="결과 데이터">`

`ExperimentDetailPage`의 첨부 영역 앞. 쓰기 가능 = `canWrite && exp.owner.id === userId`(T30 7.3). 읽기 전용이면 입력 대신 글자만.

1. **머리**: `측정 템플릿` select(`listTemplates()` 중 `active`이고 버전이 있는 것 + `(없음)`; 현재 값은 `result_table.template`; 고르면 그 템플릿의 **최신 버전**으로 5.2) · 템플릿에 더 새 버전이 있으면 `role="status"` `새 버전 v2 있음` + 버튼 `최신 버전으로 바꾸기` · `열 추가` 버튼 → 접힌 `ItemPicker`(`taken` = 현재 열 ID; `onPick`으로 `extra_item_ids`에 더해 5.2; 사용 중지 항목은 ItemPicker가 안 보여 준다).
2. **표** `<table aria-label="결과 표">`: 머리 행 `차시` · 열마다 `<th scope="col">` `{name} ({unit 또는 '단위 없음'})`(사용 중지면 ` · 사용 중지`), EXTRA 열에 `{name} 열 빼기` 버튼. 행 = `runs`(`run_no` 순): `<th scope="row">` `차시 n` + `label`(배합번호). 차시가 없으면 표 대신 `p` "배합을 넣으면 차시가 생깁니다." 열이 없으면 "측정 템플릿을 고르거나 열을 추가하세요."
3. **셀**(`aria-label="차시 {n} {항목명}"`): 모든 종류가 **`<input maxLength=50>`**(원문 그대로, A-81). NUMBER는 `inputMode="decimal"`, GRADE는 `list` 속성으로 `<datalist>`에 `grade_options`를 제안(선택지 밖 입력도 됨), TEXT는 평범한 입력. 값이 있는 셀은 `status`에 따라 `data-status` + 보조 글자: `BELOW_LIMIT`/`ABOVE_LIMIT` → `title="한계 미만/초과(집계 제외)"`, NUMBER 항목의 `NOT_MEASURED` → 셀 뒤 `<small>`(`aria-hidden` 아님) `집계 제외`. 색만으로 알리지 않는다.
4. **저장**: 포커스를 잃을 때 원문이 달라졌으면 그 셀 하나로 5.3. T30의 직렬 저장 큐·`저장 중…`/`저장됨` `role="status"`·409 `role="alert"` "다른 창에서 먼저 고쳤습니다." + `다시 불러오기`(입력값은 남긴다)를 그대로 쓴다(큐는 `ExperimentDetailPage`에서 prop으로 내려 **하나**다 — 글 필드 저장과 셀 저장이 `row_version`을 함께 쓴다). 422(길이)는 그 셀 옆 `role="alert"`에 문구를 보이고 값을 되돌리지 않는다.
5. **키보드**: Tab/Shift+Tab은 그대로(셀 순서 = 행 → 열). **Enter** = 저장하고 같은 열 다음 행으로(마지막 행이면 머묾), **Esc** = 서버 값으로 되돌림. 방향키 이동은 두지 않는다(입력 안 커서 이동과 충돌).
6. **차시 삭제·배합 교체**(T30 차시 표, `ExperimentDetailPage`): `차시 삭제` 버튼의 `disabled={… || r.has_results}`를 **없애고**, `has_results`면 인라인 확인 `role="group"` "이 차시의 결과 N개가 함께 지워집니다." → `삭제`/`취소`(N = `cells[run_id]` 키 수). 배합 `비우기`·`…에 놓기`는 확인 없이 그대로(값은 남는다). 빈 칸 경고는 T30 문구 그대로.

### 7.2 `api.ts`

```ts
export type Column = { item_id: string; name: string; unit: string; kind: "NUMBER" | "GRADE" | "TEXT"; grade_options: string[]; active: boolean; source: "TEMPLATE" | "EXTRA" };
export type Cell = { value: string; status: "MEASURED" | "NOT_MEASURED" | "BELOW_LIMIT" | "ABOVE_LIMIT" | "INVALID" };
export type ResultTable = { template: { template_id: string; name: string; version_id: string; version_no: number; latest_version_no: number; active: boolean } | null; columns: Column[]; cells: Record<string, Record<string, Cell>> };
// Experiment에 result_table: ResultTable 추가
putResultColumns(id, version, { template_version_id, extra_item_ids }, key) → Experiment
saveCells(id, version, cells: { run_id; item_id; value: string | null }[], key) → Experiment
```

## 8. 시험 계획 (AT-111 ~ AT-116, 마지막 사용 AT-110)

합성 데이터만 쓴다. **아직 실행하지 않았다.**

| AT | 우선 | FR | 이름 | 확인 내용 | 어디서 |
|---|---|---|---|---|---|
| AT-111 | P1 | FR-028, NFR(구버전 호환) | 항목 종류 TEXT·값 제약·`item` NOT NULL (T31, A-64) | TEXT 항목 생성 201(단위 빈 값 허용, `grade_options` 있으면 422), `kind` 변경 422 그대로, `NUMBER, GRADE 또는 TEXT` 문구; `item` NULL 결과(이름 `점 도`·`cP`, 상태 MEASURED)와 모르는 이름 결과가 있을 때 0007 backfill이 기존 `점도` cP 항목에 연결하고 모르는 이름은 항목을 만들어 연결(두 번 실행해도 항목 수 불변); 적용 뒤 `item` NULL 저장은 `IntegrityError`; 새 CHECK: MEASURED + `value_text ''` 거부, NOT_MEASURED·INVALID + `value_decimal` 거부, MEASURED + `value_decimal NULL` 허용(GRADE·TEXT), BELOW_LIMIT + `value_decimal 5` 허용, NOT_MEASURED + `value_text 'N/D'` 허용; 옛 행 5종(MEASURED·NOT_MEASURED·BELOW_LIMIT·ABOVE_LIMIT·INVALID, 옛 CHECK 모양)이 새 CHECK를 통과; `test_upgrade.sh` 2A·2B 모두 "item 미연결 0건"; 옛 세트 복원 뒤 옛 결과의 값·단위·상태 불변 | pytest `test_measurement_items.py`·`test_experiment_results.py`(마이그레이션 함수 직접 호출), `test_upgrade.sh` |
| AT-112 | P2 | FR-030, FR-028 | 결과 열 (T31, A-50·A-79) | 템플릿 버전 1(점도 cP·외관 등급) 고르기 → `columns` 2개 `TEMPLATE`; `extra_item_ids`에 Gardner(TEXT) → 3열, 템플릿과 겹치는 항목은 빠짐; 템플릿에 버전 2가 생겨도 `version_no 1`·`latest_version_no 2`, 버전 2로 교체 200; 없는 항목·중복·사용 중지 항목(새로)·비활성 템플릿(새로) 422; 41열 422; 값이 있는 열 빼기(추가 항목 제거·항목이 빠진 버전으로 교체·템플릿 해제) 422 문구에 `점도 (cP)`, 값을 비운 뒤 200; 같은 내용 PUT은 버전·감사기록 그대로; `copy_from`·`load-from`이 열을 복사하고(프로젝트 기본 템플릿은 없다, A-79) 대상에 값이 있으면 `columns_kept true`; 삭제된 항목 ID는 `(삭제된 항목)`; 감사기록 `experiment.result_columns_changed` | pytest `test_experiment_results.py` |
| AT-113 | P1 | FR-030, FR-024 | 셀 저장·해석·분석 호환 (T31, A-64·A-81) | `interpret` 단위 시험: NUMBER `10.7`·`-0.5`·`1e3`·전각 `１０` → MEASURED·decimal(원문은 `１０` 유지), `<5`·`< 5`·`<=5`·`≤5`·`＜5` → BELOW_LIMIT·5, `>5`·`≥ 5` → ABOVE_LIMIT·5, `N/D`·`측정불가`·`-`·`10±1`·`<abc`·`NaN` → NOT_MEASURED·NULL(422 아님); GRADE `우수`·`보통`(선택지 밖)·`A+` 모두 MEASURED; TEXT `Z6`·`G~H` MEASURED; 51자 422 `cells.0`, 공백만은 빈칸(행 삭제). 첫 값에 표용 시료 `R1`(`execution`=차시)이 생기고 `has_results true`, 같은 셀 다시 저장은 같은 행 갱신(행 수 불변, `value_status`도 바뀜 — `10`→`<5`→`N/D`), `null`로 비우면 행 삭제·모두 비면 시료 삭제·`has_results false`; `cells[].value`가 원문; 열이 아닌 항목·남의 차시 422/404; 200개 OK·201개 422; 같은 칸 두 번 422·아무것도 저장 안 됨(원자성); 원문 같으면 버전 그대로; 낡은 버전 409·무변화; 같은 요청키 재전송 재생·다른 본문 409; `experiment.results_changed`에 `차시1 점도:-→<5`; 표용 시료에 옛 `POST /measurement-results` 422, 다른 시료에는 200이고 항목 자동 생성; `GET /analytics/measurements`가 `10.7`만 집계하고 `<5`·`N/D`는 `excluded`(BELOW_LIMIT·NOT_MEASURED)에, GRADE·TEXT 항목은 `points`에 원문·`summary` 비어 있고 500이 아님; `GET /samples`에 `R1`과 `item_id` | pytest `test_experiment_results.py`, `test_analytics.py`(사례 1개 추가) |
| AT-114 | P1 | FR-030, FR-032 | 결과 표 공개 범위 (T31, A-69·A-72) | 남의 초안: `GET` 404(`result_table` 포함), `result-columns`·`results` 404; 제출 뒤 다른 Author·Approver `GET` 200에 `cells` 보임, 쓰기 403 `PERMISSION_DENIED`; 만든 사람은 제출 뒤에도 셀 저장 200; REVIEW_ONLY 쓰기 403 `MODE_RESTRICTED`; 비로그인 403; 프로젝트 ARCHIVED 409; 초안 실험의 결과가 분석 집계·로트 추적에 남에게 안 나오고 제출 뒤 나옴 | pytest `security/test_experiment_results_permissions.py` |
| AT-115 | P2 | FR-030, NFR(접근성) | 결과 표 e2e (T31, A-80·A-81) | API로 프로젝트·배합표(행 2개)·항목 `점도`(cP, 숫자)·`외관`(등급 우수/양호/불량)·템플릿 `코팅 기본` v1 준비 → 실험 만들고 배합 `1-2` 넣어 차시 2개 → `결과 데이터`에서 `측정 템플릿` `코팅 기본` 선택 → 머리글 `점도 (cP)`·`외관 (단위 없음)` → `열 추가`에서 `항목 검색`에 `Gard` → 없어서 `"Gard" 새 항목 만들기`로 TEXT `Gardner` 생성 → 3열 → `차시 1 점도`에 `10.7` Tab → `저장됨` → `차시 1 외관`에 `우`를 치면 datalist 제안에 `우수`, `우수` 입력 → `차시 1 Gardner` `Z6` Enter → 포커스가 `차시 2 Gardner` → `차시 2 점도`에 `<5` Tab → 저장되고 `title`에 `한계 미만` → `N/D`로 고쳐 Tab → 원문 `N/D` 유지·`집계 제외` 표시 → 새로 고침해도 값 그대로 → `Gardner 열 빼기` → alert `값이 들어 있는 열은 뺄 수 없습니다: Gardner (단위 없음)` → `Z6` 지우고 Tab → 열 빼기 200 → `차시 2 외관`에 `보통`(선택지 밖) 저장됨 → `차시 1 상도 비우기`를 눌러도 `차시 1 점도` `10.7` 그대로 → `차시 2 삭제` → 확인 문구 "결과 2개가 함께 지워집니다." → `삭제` → 행 사라짐 → 다른 사용자로 열면(제출 뒤) 값이 글자로 보이고 입력 없음 | e2e `experiment-results.spec.ts` |
| AT-116 | P2 | FR-030 | 값 있는 차시의 배합 교체·삭제 (T31, A-80) | 차시 1에 값 2개 → `run_id`로 배합 교체 200·`formulations[s1]` 바뀜·`cells[run1]` 그대로·감사 `formulation_linked`의 `after_ref` 끝 `(결과 유지)` → `clear` 200·값 그대로 → 차시 삭제 200·`MeasurementResult`·`Sample(R1)`·`ExecutionFormulation` 모두 사라짐·`run_seq` 그대로(번호 재사용 없음)·감사 `run_deleted` `before_ref`에 `(결과 2개)` → 옛 `POST /samples`(코드 `S-1`)로 시료를 붙인 차시 삭제는 409 `옛 시료나 로트 기록이 있는 차시는 지울 수 없습니다.`, 그 차시의 배합 교체는 200 | pytest `test_experiment_links.py`(기존 AT-107 사례 옆) |

**T30 시험·문서에서 바꿀 것(A-80):** AT-107 문구 "시료가 있는 차시의 채워진 칸 교체·비우기·차시 삭제 409, 빈 칸 채우기 200" → "교체·비우기 200(값 유지), 표용 시료만 있는 차시 삭제 200, 옛 시료·로트가 있는 차시 삭제 409"; `backend/tests/integration/test_experiment_links.py`에 409 단정이 있으면 AT-116대로 고친다(2026-11-11 확인: `samples`·`STATE_CONFLICT` 단정 없음 → 추가만); `frontend/tests/e2e/experiment-page.spec.ts`에 `차시 삭제` 비활성 단정이 있으면 지운다(확인: `has_results` 단정 없음); T30 명세 6.6 오류 표의 409 행·6.7·7.3 ③·10장 "T31 맞물림" 행에 "A-80으로 해제(T31)" 주석. 기존 시험 영향(그 밖): `test_measurement_items.py`(AT-095)의 `kind` 오류 문구, `test_catalog.py`·`test_analytics.py`의 `POST /measurement-results`(항목이 없으면 이제 만들어 연결 — 응답은 같으니 통과해야 하고, `MeasurementItem` 수를 세는 시험이 있으면 갱신). 검증 명령은 T30 9장과 같다.

추적표: `FR-030 → T31 → AT-112~AT-116`, `FR-028 → T31 → AT-111`, `FR-024 → AT-113`, `FR-032 → AT-114`.

## 9. 위험 요소

| 위험 | 대응 |
|---|---|
| **`item` NOT NULL 전환이 운영 DB에서 실패**(0004 뒤 옛 끝점으로 들어온 결과) | 0007 ②가 같은 규칙으로 먼저 채운다. `test_upgrade.sh`가 미연결 결과를 심어 2A·2B에서 확인. 적용 전 백업 |
| **CHECK 교체로 옛 행이 걸림** | 새 CHECK는 옛 CHECK보다 느슨하다(MEASURED에 `value_text`만, NOT_MEASURED·INVALID에 `decimal NULL`만 요구). AT-111이 옛 행 5종으로 확인 |
| **글자·기호 입력 허용(A-81)으로 오타 숫자(`1O.7`)가 조용히 집계에서 빠짐** | 셀에 `집계 제외` 보조 글자(7.1 ③)와 `data-status`로 바로 보인다. 분석 `excluded`에 개수가 잡힌다. 거부는 결정에 반한다 |
| **분석 화면 500**: 글자 값 `MEASURED`가 `summary` 계산을 깨뜨림 | 4.6의 2줄, AT-113. T33이 교체할 때까지. **T33 구현(2026-11-11), 옛 집계 삭제(A-90)** |
| **값 있는 차시의 배합 교체(A-80)로 값과 배합이 어긋남** | 책임자 결정. 감사기록 `(결과 유지)`로 뒤에 추적 가능. 보고서 사본(A-71)은 넣은 시점 값·배합을 보존 |
| **차시 삭제로 값이 사라짐(A-80)** | 화면 확인 문구(개수), 감사기록에 개수·차시 이름. 옛 시료·로트가 있으면 여전히 409(규칙 10) |
| **표용 시료에 옛 끝점이 중복 행을 넣음** → 셀이 둘 | 4.5 가드 422. 가드 전 데이터는 없다(표용 시료는 T31이 처음 만든다) |
| **값 덮어쓰기로 이전 값 소실** | 감사기록 `results_changed`에 전·후 원문(200자, 넘치면 `…+N`). A-74와 같은 수준 |
| **항목 이름·단위를 나중에 고치면** 열 머리글은 바뀌고 저장된 `metric_name`·`unit` 스냅샷은 옛 값 | 표는 마스터 값(열), 분석은 스냅샷(`metric_name`)을 쓰므로 둘이 달라 보일 수 있다. T33이 `item` 기준으로 통일. 지금은 D-33 ⑤ 그대로. **T33 구현(2026-11-11): 비교 표는 `item` 기준(마스터 값), 옛 집계 삭제(A-90)** |
| **셀마다 `row_version` 증가** → 두 창이면 409 잦음 | 쓰는 사람은 만든 사람 하나(T30 10장과 같은 수용). 직렬 큐·다시 불러오기 |
| **`ExperimentView`가 커짐**(셀 전부 포함) | 차시 수십 × 열 40 이하. 코드 주석 `shortcut: 보기 하나에 셀 전부, 차시 100개를 넘으면 결과 표를 따로 조회` |
| PostgreSQL 미실행 | T30과 같은 제약. SQLite 결과만 적고 PG 미실행을 기록 |

## 10. 문서 갱신 목록 (구현 뒤 같은 변경에서, 오케스트레이터용)

| 문서 | 고칠 곳 |
|---|---|
| `docs/product/prd.md` FR-030 | 비고에 "T31 구현(날짜): 결과 표(행 = 차시, 열 = 템플릿 버전 + 추가 항목, 셀은 원문 그대로 — 숫자·한계 표기·등급·글자·기호, 빈칸), AT-112~AT-116, 명세 링크". FR-028 비고에 "TEXT 종류·`item` NOT NULL·값 CHECK는 T31(AT-111)" |
| `docs/decisions/decision-log.md` | **A-79·A-80·A-81**(2026-11-11 확정, 비고에 "T31 명세 11장, 구현 D-37") · 새 **D-37**(T31 구현 모델: ① 새 테이블 없이 차시마다 표용 시료 `R{run_no}` + `MeasurementResult` 한 행 = 셀, 시료는 첫 값에 생기고 다 비면 지움 ② `Experiment.measurement_template_version`(버전 고정) + `extra_item_ids` JSON ③ 셀 원문은 `value_text`, 해석(`interpret`)이 `value_status`·`value_decimal`을 정함 — NUMBER: 수 → MEASURED, `<n`/`>n`(≤ ≥ 포함) → BELOW/ABOVE_LIMIT + n, 그 밖 글자 → NOT_MEASURED; GRADE·TEXT → MEASURED, 선택지는 제안만 ④ DB CHECK는 "MEASURED → 원문 있음, NOT_MEASURED·INVALID → decimal NULL"만, 분석 집계는 MEASURED ∧ decimal 있음 ⑤ `item` NULL 보정은 0004 `link_metric_names` 재실행, 복원 경로도 같은 규칙 ⑥ `metric_name`·`unit`은 스냅샷으로 유지 ⑦ 값 덮어쓰기 + 감사기록 전·후 원문, 값 있는 열 빼기 422, 표용 시료에 옛 끝점 422 ⑧ A-80: `_set_one` 409 삭제, `delete_run`은 표용 시료·결과를 함께 지우고 옛 시료·로트는 409 유지 ⑨ 새 action 없음) · 임시 번호 O-37~O-39는 이 명세 초안에만 있었으므로 결정 기록에 **올리지 않는다**(이미 올렸다면 "A-79~A-81로 확정" 표시) · A-64 비고 "T31 구현(날짜), AT-111" · A-50 비고 "결과 표 T31 구현(날짜), D-37, AT-112~AT-116; 값은 A-81로 글자·기호까지" · A-70 비고 "결과 표에도 로트 없음" · A-72 비고 "값 있는 차시 교체·삭제도 허용(A-80)" · D-33 ③·⑤ 비고 "T31에서 NOT NULL·스냅샷 유지" · D-36 ⑤ 비고 "결과 있는 차시 409는 A-80으로 해제" |
| `docs/plans/traceability.md` | FR-030 행 AT-112~AT-116, FR-028 행 AT-111, FR-024 행 AT-113, FR-032 행 AT-114 |
| `docs/testing/acceptance-and-operations.md` | §2 표에 AT-111~AT-116(상태 `미실행`), AT-107 문구 갱신(8장 끝), 구버전 호환 절에 0007·복원 보정 확인 줄, AT-068·AT-069 비고 "글자 값은 summary 제외" |
| `docs/design/data-model.md` §4·§5.1 | `Experiment` 두 필드, `MeasurementResult.item` NOT NULL·새 CHECK·상태별 뜻(4.2)·표용 시료 규칙, `MeasurementItem.kind` TEXT |
| `docs/design/api-and-permissions.md` | §4에 5.2·5.3 끝점, `GET /experiments/{id}`의 `result_table`, `formulation-links`·`runs` 삭제의 바뀐 409 조건, `POST /measurement-results`·`/measurement-items`의 바뀐 점. 정책 버전 그대로 |
| `docs/design/t28-measurement-items-spec.md` | 1장 "범위 밖" T31 항목과 9장 GRADE 위험에 "T31 구현(날짜)" 한 줄 |
| `docs/design/t30-experiment-page-spec.md` | 1장 범위 밖·6.6 409 행·6.7·7.3 ③·"결과 데이터 영역은 그리지 않는다"·10장 "T31 맞물림" 행에 "T31 구현(날짜)·A-80" |
| `docs/product/functional-spec.md` SC-15 | 결과 데이터 영역(템플릿 선택·열 추가·셀 입력 원문·상태 표시·키보드·차시 삭제 확인) |
| `docs/design/architecture.md` | 모듈 표에 `catalog/results.py` 한 줄 |
| `docs/plans/sketch-pages-plan.md` | §2 "결과 데이터 표" 행 "T31 해소", §4 T31 행 "구현(날짜), 명세 링크, AT", §5 "측정 항목 기본값" 행(A-79: 프로젝트 필드 없음, 불러오기로 대신) |
| `docs/plans/implementation-plan.md` | `#### T31. 실험 결과 표` 절·작업 기록 |
| `CHANGELOG.md`, `CLAUDE.md` 첫 단락 | 날짜·요약·AT 번호 / "T31 구현(날짜), T32~T34는 아직" |

## 11. 결정 반영 (2026-11-11 확정, 이 명세 초안의 임시 기준 → A-79~A-81)

| 결정 | 내용 | 이 명세에 반영된 곳 |
|---|---|---|
| **A-79** (초안 O-37) | 프로젝트(유형)별 기본 측정 템플릿 `Project.default_measurement_template`을 **두지 않는다**. 실험이 템플릿 버전을 직접 고르고 `copy_from`·`load-from`이 열 구성을 가져온다 | 1장 범위 밖, 2.2, 5.4 `load-from`, AT-112. 임시 기준 그대로 확정 |
| **A-80** (초안 O-39) | 값이 있는 차시의 **배합 교체·비우기를 허용**하고 값은 그 차시에 남는다(새 배합의 결과가 됨, 감사기록은 기존대로). **차시 삭제도 허용**하고 표의 값이 차시와 함께 지워진다(감사기록에 남김) | 4.3(T30 `_set_one` 409 삭제, `delete_run`이 표용 시료 삭제, 옛 시료·로트만 409 유지), 4.4 감사, 5.4, 7.1 ⑥ 확인 문구, AT-115·AT-116, AT-107 문구 변경, 9장 위험 2행. 임시 기준(409 유지)과 **반대** |
| **A-81** (초안 O-38) | 셀에 **값·빈칸·글자·기호를 모두 입력**할 수 있다 | 4.2 해석표(원문 보존, NUMBER의 `<n`/`>n` → 한계 상태 + 한계값, 그 밖 글자 → `NOT_MEASURED`; GRADE 선택지는 제안만), 2.2 CHECK(NOT_MEASURED·INVALID만 `decimal NULL`), 4.6 분석(MEASURED ∧ decimal), 5.1 `cells.value` 원문, 5.3 오류는 길이뿐, 7.1 ③ 입력·`집계 제외` 표시, AT-111·AT-113·AT-115. 임시 기준(값 또는 빈칸만, 숫자 거부)과 **반대** |

남은 결정 필요 항목은 없다.

## 12. 구현 편차 (2026-11-11)

구현하면서 이 명세와 달라진 점이다. 아래가 앞 장보다 우선하며, 결정 기록 D-37은 이 내용으로 적었다.

| # | 명세 | 구현 | 이유 |
|---|---|---|---|
| 1 | 표용 시료 = `code == f"R{run_no}"`(2.1·2.2·4.5), `Sample` 변경 없음 | 표용 시료는 코드가 아니라 **`Sample.is_table`**(불리언, `catalog/0007`에서 추가, 옛 행 False)로 식별한다. 코드는 `R{n}`, 이미 쓰였으면 `R{n}-T`, `R{n}-T2`… 중 첫 빈 코드. 옛 `POST /samples`는 `^R\d+(-T\d*)?$` 코드를 422로 거부한다. `delete_run`은 `is_table` 시료만 결과와 함께 지우고 옛 시료·로트가 있으면 409 | 옛 끝점이 먼저 만든 `R1`을 표가 넘겨받거나(4.5 "무해"), 옛 시료를 표용으로 오인해 지우는 일을 막는다 |
| 2 | 옛 `POST /measurement-results`는 맞는 항목이 없으면 **항목을 만들어 연결**(2.4·5.4) | 항목을 만들지 않고 422 `{"metric_name": "측정 항목에 없는 이름·단위입니다. 측정 템플릿 화면에서 항목을 먼저 만드세요."}` | 보안 리뷰: 권한(`measurements.manage`)·감사기록 없이 연구실 공통 마스터가 생기고, 초안 실험에서 쓴 이름이 공통 목록으로 새어 나간다 |
| 3 | 숫자 해석은 `Decimal`로 읽히는 유한 수, 한계 기호 `<` `<=` `≤` `>` `>=` `≥`(4.2) | 절댓값 10^17 이상은 422 `숫자가 너무 큽니다.`; 소수는 10자리로 반올림해 `value_decimal`에 두고 원문은 그대로; 밑줄(`1_000`)·천 단위 쉼표(`1,000`) 숫자는 `NOT_MEASURED`(글자); `≦` `≧`도 한계 기호로 인정 | 열 자릿수 한도 안에서 저장 실패를 422로 미리 알리고, `Decimal`이 받아 주는 밑줄 표기가 숫자로 집계되지 않게 한다 |
| 4 | `PUT result-columns` 열 40개 검사(5.2) | `extra_item_ids` 40개 초과는 항목 조회 **전에** 422 | 큰 목록으로 DB 조회를 일으키지 않는다 |
| 5 | `load-from`·`copy_from`이 열을 그대로 복사(5.4) | 사용 중지된 템플릿 버전·추가 항목은 빼고 복사. `load-from` 응답에 `columns_dropped: [이름]`(템플릿은 "이름 v번호"), 화면에 "사용 중지된 열은 빼고 가져왔습니다: …" | 사용 중지 항목은 새로 넣을 수 없다는 3장 규칙을 복사 경로에도 적용 |
| 6 | 0007 ② backfill, 복원 보정은 "0004와 같은 방식"(2.3·2.4) | 0007 backfill 끝에서 PostgreSQL만 `SET CONSTRAINTS ALL IMMEDIATE`(지연 FK 검사를 `AlterField` 전에 끝낸다). 복원 보정 `_upgrade_legacy_measurements`는 0004와 같은 키 `norm_key(이름)[:200] + "\x1f" + norm_key(단위)[:100]`와 대표 이름(최빈값, 동률은 사전순)을 쓴다 | PostgreSQL에서 데이터를 바꾼 같은 마이그레이션 안의 `ALTER TABLE`이 남은 지연 트리거("pending trigger events")로 실패하지 않게 하고, 마이그레이션 경로와 복원 경로가 같은 항목을 만들게 한다 |
| 7 | 되돌림은 `noop`(2.3) | `catalog/0007`·`measurements/0002`는 T31 데이터(글자·기호 값, TEXT 항목)가 생긴 뒤에는 **되돌릴 수 없다**(옛 CHECK 위반). CHANGELOG에 주의로 적었다 | 새 CHECK가 옛 CHECK보다 느슨하므로 되돌리면 새 행이 걸린다 |
| 8 | 화면 저장·키보드·확인(7.1 ④~⑥) | 셀 저장 실패(409·네트워크·500)는 입력값을 남기고 `저장 안 됨` 표시 뒤 다음 blur/Enter에 다시 보낸다; 한글 조합 중 Enter는 무시; 열 변경은 직렬 큐 차례가 왔을 때 최신 상태로 본문을 만든다; 차시 삭제 확인은 결과 셀이 1개 이상일 때만; GRADE 제안 `<datalist>`는 셀마다 | 입력 유실 방지, IME 조합 중 Enter로 잘린 글자가 저장되는 것 방지, 앞 요청 결과를 덮어쓰지 않기 |
| 9 | 마스터에 없는 항목 ID는 `{"name": "(삭제된 항목)"}`(5.1) | 그 열은 `name "(삭제된 항목)"`, `kind TEXT`, `active false`로 돌려준다 | 화면이 종류를 몰라도 글자 입력으로 보이고, 새 값 입력 대상이 아님을 알린다 |

**시험 결과(SQLite, 2026-11-11):** 백엔드 `pytest -q` 434 passed·9 skipped, `makemigrations --check` 변경 없음, `ops/restore/test_upgrade.sh` 통과. `ELN_TEST_PG=1`은 관련 시험 파일 8개만 돌려 72 passed(전체는 미실행). e2e: experiment-results.spec.ts 통과(단독 실행), 전체 e2e 70 passed. 인수 시험 문서의 AT-111~AT-116 상태는 `미실행`으로 둔다(인수 시험 절차로 확인하지 않았다).

> **표기(A-82, 2026-11-11):** 이 명세의 "차시"는 화면에서 `No.`(예: `No.3`)로 보이고, 여러 실험을 모아 볼 때 전체 이름은 `실험번호#번호`(`PAM-T260401#3`)다. 감사기록 `before_ref`·`after_ref`도 `PAM-T260401#3 점도:…` 꼴이다.
