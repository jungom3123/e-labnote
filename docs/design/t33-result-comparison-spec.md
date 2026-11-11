# T33 측정 결과 비교 구현 명세

> 설계 제안(확정 결정 A-90~A-94 반영, 구현 2026-11-11·편차는 12장, 구현 모델 D-39, 남은 결정 필요 없음, 11장) · 갱신: 2026-11-11 · 관련: [기획안 구현 계획 §1 측정 결과·§2·§4 T33·§8.1](../plans/sketch-pages-plan.md), [결정 기록 A-50·A-52·A-55·A-56·A-61·A-62·A-69·A-72·A-74·A-78·A-80~A-82·A-89·A-90~A-94·D-33·D-36·D-37·D-39](../decisions/decision-log.md), [T31 명세](t31-experiment-results-spec.md), [T30 명세](t30-experiment-page-spec.md), [T28 명세](t28-measurement-items-spec.md), [T29 명세](t29-formulation-page-spec.md), [T35 명세 §3](t35-minimal-permissions-spec.md), [PRD FR-032·FR-024](../product/prd.md), [API·권한](api-and-permissions.md), [추적표](../plans/traceability.md)

백엔드와 프론트엔드가 **병렬로** 작업하기 위한 작업 지시서다. 둘 사이의 계약은 5장(API 계약)이며, 프론트는 5장의 JSON을 Playwright `route`로 스텁해 먼저 만들 수 있다. 확정 결정(A-56 "측정 결과 화면 → 배합 × 측정 항목 비교 표", A-62 단위가 다르면 다른 항목, A-69 초안은 작성자만·제출 뒤 로그인 전원, A-81 셀 원문 그대로, A-82 행 전체 이름 `실험번호#번호` + 배합 열)을 코드 단위로 옮긴 것이다. 이 명세 초안의 결정 필요 다섯 가지(O-47~O-51)는 **2026-11-11 책임자가 A-90(요약은 남기고 그래프는 없앤다)·A-91(저장한 표는 전원 열람·만든 사람만 수정)·A-92(살아 있는 보기 + 행 하나씩 빼기)·A-93(직접 입력 행)·A-94(CSV)로 확정**했고 11장에 반영 내용을 적었다. 구현 모델은 **D-39(설계 제안)**이다. 이 명세는 코드를 읽고 썼을 뿐 **아무것도 실행하지 않았다.** 구현(2026-11-11)과 시험 결과는 12장에 적었다.

## 0. 작업 분담과 파일 범위 (모듈 경계)

| 담당 | 건드리는 범위 | 건드리지 않는 범위 |
|---|---|---|
| 백엔드 | **새 파일** `backend/apps/analytics/models.py`(`SavedComparison`), **새 폴더** `backend/apps/analytics/migrations/`(`__init__.py`, `0001_initial.py`), **새 파일** `backend/apps/analytics/comparisons.py`(구성 검사·피벗·요약·CSV·저장 명령 전부), `backend/apps/analytics/api.py`(경로 교체), **삭제** `backend/apps/analytics/services.py`(A-90: 요약은 피벗이 다시 계산한다), **새 파일** `backend/tests/integration/test_comparisons.py`·`backend/tests/security/test_comparison_permissions.py`, **삭제** `backend/tests/integration/test_analytics.py`, 기존 시험 3곳(`test_experiment_results.py`의 `test_analytics_uses_only_decimals…`, `security/test_experiment_results_permissions.py`의 `test_draft_results_stay_out_of_analytics…`, `security/test_experiment_permissions.py`의 `test_draft_does_not_leak_to_samples_analytics…` — 옛 집계 호출을 피벗 호출로 바꾼다) | `backend/apps/authorization/policy.py`·`mode_policy.py`(**변경 없음**, 새 action 없음, 정책 버전 그대로), `apps/catalog/**`·`apps/measurements/**`(읽기만 — `experiments.visible`, `results.interpret`, 모델), `apps/exports/**`(재사용하지 않는다, 4.7), `apps/operations/backup.py`(새 모델은 `apps.get_models()`로 자동 포함 — AT-127에서 확인만), `apps/accounts/home_layout.py`(`LAUNCHER_IDS` 그대로), `MeasurementResult.metric_name`·`unit` 열(남긴다, T36), `ops/restore/test_upgrade.sh`(옛 데이터 변환 없음) |
| 프론트엔드 | **새 파일** `frontend/src/features/analytics/ComparisonPage.tsx`·`frontend/src/features/analytics/api.ts`, **삭제** `frontend/src/features/analytics/AnalyticsPage.tsx`(그래프 포함, A-90), `frontend/src/main.tsx`(import 1줄 + 155행 1줄), `frontend/src/features/measurements/ItemPicker.tsx`(선택 prop `canCreate` 1개, 기본 true), **새 파일** `frontend/tests/e2e/result-comparison.spec.ts`, **삭제** `frontend/tests/e2e/analytics.spec.ts` | `features/home/registry.ts`(타일 ID `analytics`·이름 `측정 결과`·주소 `#/analytics` 그대로), `features/experiments/**`(import만 — `api.ts`의 `searchFormulations`), `features/projects/api.ts`(import만 — `listProjects`), `features/exports/**`, `tests/e2e/home-launcher.spec.ts`·`reflow.spec.ts`(주소·제목이 같아 그대로 통과해야 한다), 탭·분할(T34) |
| 공통(마지막에 한 사람) | 10장 문서 갱신, `CHANGELOG.md`, `CLAUDE.md` 첫 단락 | — |

두 작업이 만나는 지점은 e2e 실행 하나뿐이다.

## 1. 목표·범위·범위 밖

**목표.** `측정 결과` 타일 화면을 **비교 표** 하나로 바꾼다(A-56). ① 사용자가 **배합번호**를 넣으면(자동완성) 그 배합을 쓴 **실험 행(차시)** 이 표의 행이 되고, ② **측정 항목**을 고르면(자동완성, 머리글에 단위) 열이 되며, ③ 셀은 T31 결과 표에 입력한 **원문 그대로**, 값이 없으면 **빈칸**이다. ④ 필요 없는 실험 행은 **하나씩 뺀다**(A-92). ⑤ 실험·배합 페이지에 없는 값(경쟁 제품·레퍼런스 등)은 **행을 추가해 직접 입력**한다(A-93). ⑥ 표 아래에 숫자 열마다 **요약(개수·최소·최대·평균)** 을 보인다(A-90). ⑦ 표의 **구성**(배합·항목·뺀 행·직접 입력 행)을 이름 붙여 **저장**하고 다시 불러온다 — 실험 값은 열 때마다 다시 읽는다(A-92). ⑧ 보이는 표를 **CSV**로 내려받는다(A-94). 여러 프로젝트의 배합을 한 표에 넣을 수 있다.

**범위 밖 — 이 작업에서 하지 않는다.**

| 항목 | 근거·어디서 |
|---|---|
| **그래프**(점·선·막대), 단위·방법·조건 불일치 경고, `origin_key` 중복 제거 | A-90(그래프 삭제). 경고·중복 제거는 옛 시료용 규칙이고 비교 표는 열 = 항목(단위 포함)·(차시, 항목)당 값 하나라 생길 수 없다 |
| "기준 배합" 표시, 기준과의 **차이 계산**(Δ, %), 정렬·필터, 조건부 색 | A-93: 레퍼런스는 예시였고 원한 것은 직접 입력 행이다. 차이 계산 없음 |
| 실험 값을 저장 시점으로 고정(스냅샷) | A-92. 값을 고정하는 수단은 보고서 발췌다(A-71) |
| 옛 시료(`Sample.is_table = False`, 옛 `POST /samples`·`/measurement-results`)의 결과 | 차시·항목당 값이 하나라는 보장이 없다. `GET /samples`로만 본다. 운영 데이터에는 없다(출시 전) |
| `.xlsx` 파일, 기존 `exports`(ZIP 작업) 연동 | A-94, 4.7 |
| 직접 입력 행의 출처 연결(실험·시료·원본 파일), 변경 전 값 보존, 검색·보고서 발췌 대상 | A-93: 측정 기록이 아니라 저장한 표의 일부다(4.5) |
| 저장한 표의 주소(`#/analytics/{id}`), 열·행 순서 바꾸기, 측정 템플릿에서 열 한꺼번에 가져오기 | 요청에 없다. 넣은 순서대로, 저장한 표는 목록에서 고른다 |
| 비교 표에서 실험 값 고치기, 새 측정 항목 만들기 | 값은 실험 화면(T31), 항목은 템플릿 화면(T28)에서만 |
| `metric_name`·`unit` 스냅샷 열 삭제, `Collection` 정리 | T36(A-89) |
| 재고·AI 검색·장비 연동·외부 공유 | CLAUDE.md 범위 밖 |

미구현 기능의 메뉴·자리 표시는 만들지 않는다.

## 2. 데이터 모델·마이그레이션

### 2.1 무엇을 저장하나 (A-92·A-93)

저장하는 것은 **구성**이다: 배합 ID·항목 ID·뺀 차시 ID, 그리고 **직접 입력 행**(이름과 셀 원문). **실험에서 온 행과 값은 저장하지 않고** 열 때마다 **보는 사람의 열람 범위**로 다시 읽는다 — 저장한 표가 누구에게 보여도 남의 초안 값이 새지 않고, 저장 뒤 생긴 실험 결과도 보인다. 직접 입력 행만은 그 표에만 있는 값이므로 표 안에 통째로 둔다(다른 테이블·`MeasurementResult`에 넣지 않는다).

### 2.2 `SavedComparison` (새 모델, `apps.analytics`)

| 필드 | 형 | 규칙 |
|---|---|---|
| `id` | UUID PK | |
| `name` | CharField(100) | strip 뒤 1~100자. 유일 검사 없음(측정 템플릿 이름과 같은 판단, D-33 ⑤) |
| `created_by` | FK user, PROTECT, related `+` | **소유자**. 바꾸지 않는다(인계 없음). 비활성 사용자의 표는 남고 아무도 고치지 않는다(A-58) — 다른 사람은 `다른 이름으로 저장`으로 자기 것을 만든다 |
| `formulation_ids` | JSON list(기본 `[]`) | 배합(`catalog.Formulation`) ID, 넣은 순서, 0~50개, 중복 없음 |
| `item_ids` | JSON list(기본 `[]`) | 측정 항목(`measurements.MeasurementItem`) ID, 넣은 순서, 0~40개, 중복 없음 |
| `excluded_run_ids` | JSON list(기본 `[]`) | 뺀 차시(`catalog.ExecutionRecord`) ID, 0~500개, 중복 없음(A-92). **있는 차시인지는 검사하지 않는다**(차시는 지워질 수 있고, 검사하면 남의 초안 차시의 존재를 알려 주게 된다). 없는 ID는 읽을 때 아무 일도 하지 않는다 |
| `manual_rows` | JSON list(기본 `[]`) | 직접 입력 행, 넣은 순서, 0~20개(A-93). 한 행 = `{"label": "경쟁사 A", "cells": {"<item_id>": "1200"}}`. `label` strip 뒤 1~50자(필수), 셀 원문 strip 뒤 1~50자(T31 셀과 같은 길이), 빈 셀은 키를 두지 않는다. `cells`의 키는 `item_ids`에 든 것만 |
| `row_version` | Integer(기본 0) | 낙관적 잠금(`expected_row_version`) |
| `created_at`·`updated_at` | DateTime(`auto_now_add`·`auto_now`) | |

- ID를 외래키가 아니라 **JSON**으로 두는 것은 `MeasurementTemplateVersion.item_ids`·`Experiment.extra_item_ids`와 같은 선례다(D-33). 배합에는 삭제 끝점이 없고 측정 항목은 `delete()`가 막혀 있어 ID가 사라지지 않는다. 그래도 없는 ID가 있으면 읽을 때 조용히 건너뛴다.
- 직접 입력 셀은 **원문만** 저장한다. 상태·숫자는 읽을 때마다 T31 `results.interpret`로 다시 정한다(저장한 해석이 항목 종류와 어긋날 일이 없다).
- 삭제는 **행 삭제**다. 저장한 표는 보기 설정이지 기록(제출 개정본·원본·서명·감사기록, 규칙 5)이 아니다. 삭제 사실은 감사기록에 남는다.

### 2.3 마이그레이션·구버전 호환

| 파일 | 의존 | 내용 |
|---|---|---|
| `analytics/migrations/0001_initial.py` | `migrations.swappable_dependency(settings.AUTH_USER_MODEL)` | `CreateModel SavedComparison` |

기존 테이블은 바꾸지 않는다. 옛 백업 세트에는 이 모델의 레코드가 없을 뿐이라 복원 보정 함수가 필요 없고 `ops/restore/test_upgrade.sh`도 그대로다. 새 백업에 이 모델이 실리는지는 AT-127에서 확인한다(`backup.py`는 `apps.get_models()`에서 제외 목록만 뺀다 — `analytics`는 제외 목록에 없다).

## 3. 규칙표

**새 action 없음, `policy.py` 변경 없음.**

| 동작 | 판정 | 비고 |
|---|---|---|
| 피벗 조회(`POST /comparisons/pivot`), 저장한 표 목록·하나 읽기 | `catalog.read`: LOGIN(대상 `policy.SYSTEM`) | Approver도 조회하고 화면에서 행을 빼거나 직접 입력해 볼 수 있다(저장만 못 한다). 피벗은 본문을 받는 **POST**라 검토 전용(REVIEW_ONLY) 세션은 미들웨어가 403 `MODE_RESTRICTED`로 막는다 — 이 화면은 원래 PC 세션 전용이다(타일에 `review` 없음) |
| 피벗에 나오는 **실험 행·값** | `experiments.visible(actor)`: 제출된 실험 **또는 내가 만든 초안**. 폐기(`VOID`) 제외 | 기존 규칙 그대로(A-69, T30 `visible`, 옛 집계도 같은 필터였다). **선택: 내 초안 결과는 내게만 보이고 행에 `초안` 표시**를 한다. 남의 초안은 행·값·개수·요약·`available_items`·`excluded`·CSV 어디에도 나오지 않는다 |
| 저장한 표 만들기 | `measurements.manage`(owner 없음): AUTHOR | 기존 규칙 `Author ∧ (소유자 없음 ∨ 본인)`을 그대로 쓴다. **Approver는 저장하지 못한다**(A-91) |
| 저장한 표 고치기·삭제 | `measurements.manage`(owner = `created_by`): AUTHOR ∧ 만든 사람 | A-91. 남의 표는 403 `PERMISSION_DENIED`(존재는 숨기지 않는다 — 목록에 보인다) |
| CSV 내려받기 | `exports.create`: LOGIN | 검토 전용 세션은 403 `MODE_RESTRICTED`(POST이고, `exports.create`도 `REVIEW_ONLY_ACTIONS`에 없다) |

검토 전용 세션의 저장·수정·삭제도 미들웨어가 403 `MODE_RESTRICTED`로 막는다(기존). 비로그인은 403.

## 4. 비교 표 규칙

표는 위에서부터 **실험 행 → 직접 입력 행 → 요약 행** 순이다.

### 4.1 어떤 셀이 표에 들어오나

실험 행의 셀은 **T31 결과 표의 셀만**이다: `MeasurementResult` 중 `sample.is_table = True`이고 `sample.execution`(차시)의 실험이 `visible(actor)`에 든 것. 차시마다 표용 시료가 하나이고 (표용 시료, 항목)당 행이 하나이므로(D-37 ①·⑦) **(차시, 항목)당 값은 하나**다. 옛 시료의 결과는 넣지 않는다(1장).

### 4.2 실험 행 = 차시

- 요청한 배합 중 하나라도 **어느 칸에든** 들어 있는 차시(`ExecutionFormulation.formulation_version.formulation_id ∈ 요청`)가 한 행이다. **같은 배합을 다른 실험에서(또는 같은 실험의 다른 차시에서) 쓰면 행이 나뉜다** — "같은 조건의 다른 날 실험 비교"가 이것이다.
- **행 이름**은 `실험번호#번호`(`PAM-T260401#3`, A-82). 약어를 품지 않은 옛 실험번호만 `PAM · T260401#3`(A-78). 행 번호에는 배합 정보가 없으므로 **배합 열**을 함께 보인다: 그 차시의 **모든 칸**을 칸 순서대로 `PAM-U-001 v2 / PAM-L-003 v1`(빈 칸은 `—`) — 요청하지 않은 배합(하도 등)도 그 행의 조건이라 함께 보인다.
- 한 차시가 요청한 배합 둘에 모두 걸리면(상도·하도를 둘 다 넣은 경우) **한 번만** 나오고, 요청 순서에서 먼저인 배합 묶음에 든다.
- **순서**: 요청한 배합 순서 → 실험일(`work_date`, 없으면 뒤) → 실험번호 → 차시 번호.
- **행 빼기(A-92)**: `excluded_run_ids`에 든 차시는 `rows`에서 빠지고, 그중 **내가 볼 수 있는 것**만 `excluded`(차시 ID·행 이름)로 돌려준다 — 화면이 "뺀 행"으로 보여 주고 되돌릴 수 있게. 뺀 행은 요약·`row_count`·`available_items`·CSV에서도 빠진다. 뺀 뒤 그 차시의 배합이 바뀌어도(A-80) 계속 빠져 있다(차시 ID 기준).
- 요청한 배합인데 보이는 행이 하나도 없으면 `formulations[].row_count = 0`으로 알리고 화면은 그 배합 줄에 "보이는 실험 행이 없습니다."를 보인다(넣은 번호가 조용히 사라지지 않게). 남의 초안에서만 쓴 배합도, 행을 모두 뺀 배합도 똑같이 0이다.
- 차시에 값이 하나도 없어도(선택한 항목 기준) 행은 나온다 — 셀이 모두 빈칸.
- 배합은 **버전이 아니라 번호**로 고른다. 같은 배합의 v1을 쓴 차시와 v2를 쓴 차시가 모두 나오고 배합 열의 `v1`·`v2`로 구분한다.
- A-80으로 차시의 배합이 바뀌면 표는 **지금 연결된 배합**을 따른다(값은 그 차시에 남는다 — 책임자가 감내하기로 한 것, A-82 비고).
- 실험 행은 (뺀 것을 제외하고) 500개까지(`truncated: true`, 코드 주석 `shortcut: 500행 고정, 넘으면 실험일 범위 조건`).

### 4.3 열 = 측정 항목(이름 + 단위)

- 열 하나 = `MeasurementItem` 하나(`MeasurementResult.item_id`로 맞춘다). 머리글은 `점도 (cP)`, 단위가 없으면 `외관 (단위 없음)`(T31과 같은 표기). **이름이 같고 단위가 다른 항목은 다른 열**이다(A-62).
- 실험에서 그 항목이 **템플릿 버전의 열이었는지 추가 항목이었는지는 구분하지 않는다**. 둘 다 같은 `item_id`의 결과다. 한 실험은 템플릿 A로, 다른 실험은 추가 항목으로 같은 `점도 (cP)`를 쟀어도 한 열에 모인다.
- 이름·단위·종류는 **현재 마스터 값**이다(`metric_name`·`unit` 스냅샷은 읽지 않는다 — T31 9장 "T33이 `item` 기준으로 통일").
- 사용 중지 항목도 열로 둘 수 있다(값이 있을 수 있다, 머리글에 ` · 사용 중지`).
- 응답의 `available_items` = 지금 보이는 실험 행들에 **값이 하나라도 있는 항목** 전부(요청한 열과 무관). 화면이 "값이 있는 항목"으로 보여 줘서, 어떤 항목이 있는지 몰라도 열을 고를 수 있다.
- 열은 40개까지(T31과 같은 한도).

### 4.4 셀 표시

| 저장된 상태 | 보이는 것 |
|---|---|
| 값 없음(결과 행 없음) | **빈칸**(`—`·`0`·`N/A`를 넣지 않는다) |
| `MEASURED` | 원문(`10.7`, `우수`, `Z6`) |
| `BELOW_LIMIT`·`ABOVE_LIMIT` | 원문(`<5`, `≥ 100`) + `title="한계 미만"`/`"한계 초과"` |
| `NOT_MEASURED`(숫자 항목에 넣은 글자·기호), `INVALID` | 원문(`N/D`, `-`) 그대로 |

서버는 셀마다 `{"value": 원문, "status"}`만 준다. 숫자 해석은 서버만 하고 요약(4.6)에만 쓴다.

### 4.5 직접 입력 행 (A-93)

- 사용자가 표에 **행을 추가**하고 이름과 칸마다 값을 **직접 친다**. 실험·배합·시료 어디에도 연결되지 않는다 — 경쟁 제품·레퍼런스·문헌 값처럼 시스템 밖에서 온 값을 나란히 놓는 용도다.
- 위치는 **실험 행 아래, 요약 행 위**, 넣은 순서(행 추가 버튼이 표 아래에 있어 누른 자리에 생긴다 — 가장 단순한 쪽을 택했다).
- **표시**: 배합 열에 글자 **`직접 입력`**(색만으로 알리지 않는다), 실험일 빈칸, 행 이름은 링크가 아니다. CSV에도 `직접 입력`이 그대로 실린다.
- **값 해석은 T31과 같다**: 셀 원문을 그대로 두고, 그 열 항목의 종류로 `results.interpret(kind, grade_options, raw)`를 불러 상태를 정한다 — 숫자 항목이면 수 → `MEASURED`, `<n`·`>n` → `BELOW_LIMIT`·`ABOVE_LIMIT`, 그 밖 글자 → `NOT_MEASURED`; 등급·글자 항목은 `MEASURED`. "숫자를 입력하세요"류 거부는 없다(A-81과 같은 선).
- **한도·검사(422)**: 행 20개까지, 이름 1~50자(필수), 셀 1~50자, 셀의 항목은 표의 열에 든 것만, 절댓값 10^17 이상인 수(`interpret`가 거부) — 문구는 5.1.
- **열을 빼면** 그 열의 직접 입력 값도 함께 사라진다(화면이 확인을 받는다, 7.2 ③).
- **출처 기록이 아니다**: `MeasurementResult`·시료에 넣지 않으므로 실험 화면·보고서 발췌·검색·로트 추적에 나오지 않는다. 변경 이력은 `comparison.created`·`comparison.updated`의 개수 요약뿐이고(4.8) 이전 값은 보존하지 않는다. 저장한 표의 일부라 **표를 볼 수 있는 사람(로그인 전원)이 모두 본다**.
- 저장하지 않은 표의 직접 입력 행은 브라우저에만 있다(저장하기 전에 화면을 떠나면 사라진다 — 화면이 "저장하지 않은 변경"을 알린다).

### 4.6 요약 행 (A-90)

- 표 맨 아래에 네 줄: **개수 · 최소 · 최대 · 평균**. **숫자 항목 열마다**, **지금 표에 보이는 행**(뺀 행 제외, 직접 입력 행 포함, 500행 한도 안)에서 계산한다.
- 계산에 넣는 셀은 **`MEASURED`이고 숫자로 읽힌 것**뿐이다. 빈칸, 한계 표기(`<5`·`>100`), 글자·기호(`N/D`·`-`), `INVALID`는 **넣지 않고 따로 세지도 않는다**(0으로 대신하지 않는다 — 옛 집계의 원칙 그대로). `개수`가 "계산에 들어간 값의 수"다.
- 등급·글자 항목 열, 그리고 계산할 값이 하나도 없는 숫자 열은 요약 칸이 **빈칸**이다(`summary`에 키 없음).
- **서버가 계산한다**(피벗 응답의 `summary`). 숫자 해석(`interpret`)이 서버에만 있어 화면에서 다시 구현하지 않기 위해서다. `Decimal`로 계산하고 글자로 돌려준다: 최소·최대는 값 그대로(뒤 0 제거), 평균은 **유효숫자 6자리**로 반올림(코드 주석 `shortcut: 평균 유효숫자 6자리 고정`).
- 옛 화면의 단위별 요약·단위 선택은 필요 없다(열 하나가 단위 하나다).

### 4.7 내보내기 — 기존 `exports`를 쓰지 않고 CSV 끝점 하나 (A-94)

기존 `apps.exports`는 **노트 개정본을 고정해 ZIP으로 묶는 비동기 작업**(`ExportJob.fixed_revision_ids`, 작업 큐, 7일 만료, 개정본별 열람 재검사)이다. 표 한 장을 내는 데 쓰려면 작업 모델·패키저·화면에 "개정본이 없는 범위"를 새로 넣어야 해서 재사용 이득이 없다. `.xlsx`는 지금 의존성(Django·DRF·pypdf)에 쓰는 라이브러리가 없다. → **피벗과 같은 본문을 받아 CSV로 돌려주는 끝점 하나**를 둔다.

- UTF-8 **BOM** + `text/csv`(엑셀이 한글을 바로 연다), `Content-Disposition: attachment; filename="comparison-{yyyymmdd}.csv"`, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`.
- 머리 행: `배합,행,실험일,점도 (cP),외관 (단위 없음),…`. 실험 행: 배합 열 글자 · 행 이름(내 초안이면 뒤에 ` (초안)`) · 실험일 · 셀 원문(빈칸은 빈 문자열). 직접 입력 행: `직접 입력` · 이름 · 빈칸 · 셀 원문. 마지막 네 줄은 요약: 첫 칸 빈칸 · `개수`/`최소`/`최대`/`평균` · 빈칸 · 열마다 값(없으면 빈 문자열). 행이 없는 배합은 싣지 않는다.
- **수식 주입 방지**: 글자가 `=` `+` `-` `@` 탭 `\r`로 시작하면 앞에 `'`를 붙인다 — 실험 셀·직접 입력 셀·직접 입력 행 이름·배합·행 이름 모두. 예외는 **숫자 항목의 `MEASURED` 값과 요약 값**(`-0.5`)뿐이다. 셀과 이름에 글자·기호를 그대로 받으므로(A-81·A-93) 꼭 넣는다. `csv` 표준 모듈의 기본 인용을 쓴다.
- 감사기록 `comparison.exported`(4.8). 내려받는 사람의 열람 범위로 만든다(남의 초안 없음).

### 4.8 감사기록

`append_event(actor, action, ResourceRef("comparison", id), meta, before_ref, after_ref)`, ref는 200자에서 자른다.

| action | ref |
|---|---|
| `comparison.created` | after `이름 · 배합 3 · 항목 5 · 뺀 행 1 · 직접 입력 2` |
| `comparison.updated` | before → after 같은 꼴. 내용이 같으면 기록·버전 증가 없음. 개수가 같고 직접 입력 값만 바뀐 경우에도 기록은 남는다(ref는 같은 글자) |
| `comparison.deleted` | before 같은 꼴 |
| `comparison.exported` | after `배합 3 · 항목 5 · 행 12 · 직접 입력 2`. 대상 ID 없음 — `ResourceRef`가 ID 없는 대상을 받는지 **확인 필요**(안 받으면 `policy.SYSTEM` 대상) |

직접 입력 값 자체는 감사기록에 싣지 않는다(A-93: 출처 기록이 아니다). 피벗 조회는 감사기록을 남기지 않는다(다른 조회와 같다).

## 5. API 계약

공통 규약은 T31 5장과 같다(`{"data", "meta"}`, 요청키 헤더·`run_once`·`IDEMPOTENCY_MISMATCH`, `expected_row_version` 불일치 409 `STATE_CONFLICT`, 오류 봉투). 옛 `GET /analytics/metrics`·`/analytics/measurements`는 **없앤다**(A-90: 요약은 피벗 응답이 준다).

### 5.1 구성(`Definition`)과 피벗

구성은 피벗·CSV·저장이 같이 쓰는 본문 모양이고 **검사 함수도 하나**다.

```json
{"formulation_ids": ["uuid"], "item_ids": ["uuid"], "excluded_run_ids": ["uuid"],
 "manual_rows": [{"label": "경쟁사 A", "cells": {"<item_id>": "1200", "<item_id>": "<5"}}]}
```

```
POST /comparisons/pivot   Definition(네 키 모두 필수, 빈 목록 허용)
→ 200 (아래)        쓰기가 아니다: 요청키·run_once·감사기록 없음
     422 {"formulation_ids": "배합은 50개까지입니다."} · {"formulation_ids": "존재하지 않는 배합이 있습니다."} · {"formulation_ids": "같은 배합이 두 번 들어 있습니다."}
     422 {"item_ids": "항목은 40개까지입니다."} · {"item_ids": "존재하지 않는 항목이 있습니다."} · {"item_ids": "같은 항목이 두 번 들어 있습니다."}
     422 {"excluded_run_ids": "뺀 행은 500개까지입니다."}
     422 {"manual_rows": "직접 입력 행은 20개까지입니다."} · {"manual_rows.2.label": "이름을 1~50자로 입력하세요."}
     422 {"manual_rows.2.cells": "표에 없는 항목입니다."} · {"manual_rows.2.cells": "50자 이내로 입력하세요."} · {"manual_rows.2.cells": "숫자가 너무 큽니다."}
     422 목록이 아니거나 UUID 형식이 아니면 그 키로 · 필수 키가 없으면 {"키": "필수입니다."}
     403 비로그인 · 403 MODE_RESTRICTED(검토 전용 세션)
```

```json
{
  "formulations": [{"formulation_id": "uuid", "code": "PAM-U-001", "project_code": "PAM", "table_name": "상도", "row_count": 2}],
  "columns": [{"item_id": "uuid", "name": "점도", "unit": "cP", "kind": "NUMBER", "grade_options": [], "active": true}],
  "rows": [{"run_id": "uuid", "experiment_id": "uuid", "experiment_code": "PAM-T260401", "project_code": "PAM",
            "run_no": 3, "label": "PAM-T260401#3", "work_date": "2026-04-01", "experiment_status": "SUBMITTED",
            "group_formulation_id": "uuid",
            "formulations": [{"slot_name": "상도", "formulation_id": "uuid", "code": "PAM-U-001", "version_no": 2},
                             {"slot_name": "하도", "formulation_id": null, "code": null, "version_no": null}],
            "cells": {"<item_id>": {"value": "<5", "status": "BELOW_LIMIT"}}}],
  "manual_rows": [{"label": "경쟁사 A", "cells": {"<item_id>": {"value": "1200", "status": "MEASURED"}}}],
  "summary": {"<item_id>": {"count": 3, "min": "1200", "max": "1350", "mean": "1266.67"}},
  "excluded": [{"run_id": "uuid", "label": "PAM-T260402#1"}],
  "available_items": [{"item_id": "uuid", "name": "외관", "unit": "", "kind": "GRADE", "grade_options": ["우수", "양호", "불량"], "active": true}],
  "truncated": false
}
```

- `formulations`·`columns`·`manual_rows`는 요청 순서. `rows`는 4.2의 순서이고 뺀 행은 없다. `label`은 4.2의 행 이름(옛 번호면 `PAM · T260401#3`). `experiment_status`는 `SUBMITTED` 또는 `DRAFT`(내 초안). `group_formulation_id` = 이 행이 속한 요청 배합. `rows[].formulations`는 그 실험의 칸 순서 전부, 빈 칸은 `null` 값들.
- `cells`에는 값이 있는 칸만 있다(빈칸은 키 없음), 요청한 `item_ids`의 것만. 직접 입력 셀의 `status`는 4.5의 해석 결과다. 요청의 빈 문자열·공백만 든 셀은 빈칸으로 본다(응답에 키 없음).
- `summary`는 4.6(값이 있는 숫자 열만 키가 있다). `excluded`는 `excluded_run_ids` 중 내가 볼 수 있는 차시만(요청 배합에 걸리지 않게 된 차시는 넣지 않는다).
- `grade_options`는 화면이 직접 입력 칸에 제안(`datalist`)으로 쓴다(T31과 같음).

### 5.2 CSV

```
POST /comparisons/pivot.csv   Definition(5.1과 같은 본문)
→ 200 text/csv (4.7)        422는 5.1과 같음 · 403 비로그인 · 403 MODE_RESTRICTED(검토 전용 세션)
```

조회지만 본문(직접 입력 행)을 받아야 해서 POST다. 요청키·`run_once`는 쓰지 않는다(같은 요청을 다시 보내면 파일이 다시 나오고 감사기록이 한 줄 더 생길 뿐이다).

### 5.3 저장한 표

`ComparisonView`:

```json
{"id": "uuid", "name": "하도 변경 비교", "owner": {"id": "uuid", "display_name": "홍길동"},
 "formulation_ids": ["uuid"], "item_ids": ["uuid"], "excluded_run_ids": ["uuid"],
 "manual_rows": [{"label": "경쟁사 A", "cells": {"<item_id>": "1200"}}],
 "row_version": 2, "created_at": "2026-11-11T14:02:00+09:00", "updated_at": "2026-11-11T15:10:00+09:00"}
```

```
GET /comparisons
→ 200 [{"id", "name", "owner": {"id", "display_name"}, "formulation_count": 3, "item_count": 5, "manual_row_count": 2, "updated_at", "row_version"}]
       모든 사람의 표(A-91), updated_at 내림차순 200건(코드 주석 `shortcut: 200건 고정, 넘으면 페이지 나누기`)

GET /comparisons/{cid}
→ 200 ComparisonView        404 없음

POST /comparisons   {"name": "하도 변경 비교", ...Definition}
→ 201 ComparisonView
       422 {"name": "이름을 1~100자로 입력하세요."} · 5.1의 422 전부(같은 검사 함수)
       403 Author 아님 · MODE_RESTRICTED
       run_once("comparisons.create", "-", meta, {"n", "f", "i", "x", "m"})        같은 요청키 재전송은 같은 표

PUT /comparisons/{cid}   {"expected_row_version": 2, "name", ...Definition}        여섯 키 모두 필수(전체 교체)
→ 200 ComparisonView
       404 없음 · 403 만든 사람 아님 · 422 위와 같음 · 409 STATE_CONFLICT 버전 불일치
       run_once("comparisons.update", cid, meta, {"v", "n", "f", "i", "x", "m"})        내용이 같으면 버전·감사기록 그대로

DELETE /comparisons/{cid}
→ 204        404 없음(두 번째 요청 포함) · 403 만든 사람 아님
```

- 저장할 때 직접 입력 셀은 strip하고 빈 것은 버린다. 저장 본문의 `manual_rows[].cells`는 **원문 글자**(피벗 응답의 `{value, status}`가 아니다).
- 불러오기는 `GET /comparisons/{cid}`로 구성을 받고 그것을 그대로 5.1에 보낸다(서버에 "저장한 표의 피벗" 끝점을 따로 두지 않는다).

### 5.4 그대로 쓰는 기존 끝점

| 경로 | 쓰임 |
|---|---|
| `GET /projects/{pid}/formulations?q=` | 배합번호 자동완성(T30). `latest_version_id`가 없는 배합(번호만 있음)은 차시에 넣을 수 없었으므로 고를 수 없게 한다 |
| `GET /measurement-items?q=` | 측정 항목 자동완성(T28) |
| `GET /projects` | 배합을 찾을 프로젝트 고르기 |

## 6. 모듈 경계·구현 순서

```
analytics/comparisons.py  ← catalog.experiments.visible, catalog.results.interpret,
                            catalog.models (ExecutionFormulation·ExecutionRecord·MeasurementResult·Formulation),
                            measurements.models.MeasurementItem, authorization (authorize·policy.SYSTEM), audit.append_event,
                            core (run_once·validation·errors)
analytics/models.py       ← 사용자 모델만
analytics/api.py          → comparisons
catalog/**·measurements/**  변경 없음. 둘 다 analytics를 import하지 않는다
```

`comparisons.py` 안의 함수는 넷이면 된다: `clean(data) -> Definition`(5.1 검사 전부, 저장·피벗·CSV 공용), `pivot(actor, definition) -> dict`(행·직접 입력 행·요약), `to_csv(pivot) -> bytes`, 저장 명령들. 순수 함수 `_summary(decimals) -> dict | None`와 `_safe(text, numeric) -> str`는 단위 시험 대상이다.

구현 순서(한 커밋 단위, 실패하는 시험 먼저):

| 순서 | 백엔드(backend-dev) | 프론트엔드(frontend-dev) |
|---|---|---|
| 1 | AT-125 실패 → `clean`·`pivot`(실험 행·열·셀·순서·뺀 행·`available_items`·한도) + `POST /comparisons/pivot` | `api.ts` 타입 + 5.1 JSON 스텁, `ComparisonPage` 표(읽기) — 행 묶음·빈칸·`초안` 표시 |
| 2 | AT-131 실패 → 직접 입력 행(검사·`interpret`) → AT-130 실패 → `_summary` 단위 시험 → `summary` | 배합 넣기(프로젝트 select + 자동완성 콤보박스 + 칩·빼기), 항목 넣기(`ItemPicker canCreate={false}` + `값이 있는 항목`), 행 빼기·`뺀 행` 되돌리기 |
| 3 | AT-126 실패 → 공개 범위 시험(남의 초안·`VOID`·내 초안), 옛 집계 시험 3곳을 피벗으로 교체, `services.py`·`test_analytics.py` 삭제 | 직접 입력 행(`행 추가`·이름·셀 입력·빼기), 요약 행(`tfoot`) |
| 4 | AT-127 실패 → `SavedComparison`·`0001_initial`·`makemigrations --check` → 만들기·고치기·삭제·목록·감사기록 | `저장한 표` select·이름·`저장`·`다른 이름으로 저장`·`삭제`, 409·422 표시 |
| 5 | AT-128 실패 → `_safe` 단위 시험 → `POST /comparisons/pivot.csv`·감사기록 → 전체 `pytest -q`, (가능하면) `ELN_TEST_PG=1` | `CSV 내려받기`, `AnalyticsPage.tsx`·`analytics.spec.ts` 삭제, `main.tsx`, 스텁 제거, e2e AT-129, `home-launcher.spec`·`reflow.spec` 확인 |

## 7. 프론트엔드

### 7.1 경로와 타일

- `#/analytics` = `ComparisonPage`(타일 ID `analytics`·이름 `측정 결과` **그대로** — 서버 `LAUNCHER_IDS`·저장된 홈 배치·`home-launcher.spec`을 건드리지 않는다). 흐림 조건 없음(로그인 전원). 검토 전용 세션은 지금처럼 열 수 없다(`review` 표시 없음).
- `main.tsx` 155행: `<ComparisonPage userId={me.id} canWrite={rolesOf(caps).author} />`.

### 7.2 `ComparisonPage.tsx` — `<main className="page">` `h1` `측정 결과 비교`

화면 상태 = `{ formulations: {id, code}[], items: Item[], excludedRunIds: string[], manualRows: {label, cells: Record<itemId, string>}[], loaded: Comparison | null, name }`. 구성이 바뀔 때마다 5.1을 다시 부른다(직접 입력 칸은 **포커스를 잃을 때**). 배합도 직접 입력 행도 없으면 부르지 않고 표 대신 "배합번호를 넣으면 그 배합으로 한 실험 결과가 모입니다." 늦게 온 옛 응답은 버린다(`FormulationEntry`의 `live` 방식). **화면은 숫자를 해석하거나 계산하지 않는다** — 상태·요약은 응답 값만 쓴다.

1. **저장한 표** `<section aria-label="저장한 표">`: select `저장한 표`(`(새 표)` + `이름 · 작성자`), 입력 `표 이름`(`maxLength=100`), 버튼 `저장`(새 표면 `POST`, 내 표를 불러온 상태면 `PUT`), `다른 이름으로 저장`(불러온 표가 있을 때 — 남의 표 포함, `POST`), `삭제`(내 표일 때, 인라인 확인 `role="group"` "저장한 표와 직접 입력한 행이 지워집니다. 실험 결과는 그대로입니다." → `삭제`/`취소`). 저장 버튼들은 `canWrite`일 때만 보인다(Approver에게는 안 보인다, A-91). 고친 뒤 저장 전이면 `role="status"` `저장하지 않은 변경이 있습니다`. 남의 표를 불러오면 `홍길동님의 표 · 고치려면 ‘다른 이름으로 저장’`. 409는 `role="alert"` "다른 창에서 먼저 고쳤습니다." + `다시 불러오기`, 422는 `role="alert"`에 문구.
2. **행(배합)** `<section aria-label="비교할 배합">`: select `프로젝트`(`listProjects`) + 콤보박스 `배합번호`(`role="combobox"`, 200 ms 디바운스로 `searchFormulations(projectId, q)`, ↑↓·Enter·Esc — `FormulationEntry`의 ARIA 구성을 따르되 **하나씩 넣는다**; 이미 넣은 배합은 `(추가됨)`으로 비활성, 값 없는 배합은 `(값 없음)` 비활성). 고르면 칩 목록 `<ul aria-label="넣은 배합">`에 `PAM-U-001` + 버튼 `PAM-U-001 빼기`. 프로젝트를 바꿔 다른 프로젝트 배합을 더 넣을 수 있다. 51번째는 넣지 않고 `role="alert"` "배합은 50개까지입니다."
3. **열(항목)** `<section aria-label="비교할 항목">`: `ItemPicker`(`taken` = 넣은 항목 ID, `canCreate={false}` — "새 항목 만들기" 줄을 숨긴다) + **값이 있는 항목** `<ul aria-label="값이 있는 항목">`(`available_items` 중 아직 안 넣은 것, 항목마다 버튼 `점도 (cP) 넣기`) + 버튼 `값이 있는 항목 모두 넣기`. 넣은 항목은 칩 `점도 (cP)` + `점도 (cP) 빼기` — 그 열에 직접 입력 값이 있으면 인라인 확인 "직접 입력한 값 2개가 함께 지워집니다." → `빼기`/`취소`. 41번째는 넣지 않고 알림.
4. **표** `<table aria-label="비교 표">`(가로 스크롤 감싸기): 머리 `배합` · `행` · `실험일` · 항목마다 `<th scope="col">` `{name} ({unit 또는 '단위 없음'})`(사용 중지면 ` · 사용 중지`) · 끝에 버튼 열.
   - **실험 행**: 배합 열(`PAM-U-001 v2 / PAM-L-003 v1`, 칸 이름은 `title`) · `<th scope="row">` 행 이름 링크(`#/experiments/{experiment_id}`), 내 초안이면 `(초안)` · 실험일 · 셀(4.4: 원문, 한계 상태는 `title`, 없으면 빈 `<td>`) · 버튼 `{행 이름} 빼기`(A-92, 확인 없이 — 아래에서 되돌린다). `row_count 0`인 배합은 `<td colSpan>` "PAM-U-009 · 보이는 실험 행이 없습니다."
   - **직접 입력 행**(A-93): 배합 열에 글자 `직접 입력` · 이름 입력(`aria-label="직접 입력 행 {n} 이름"`, `maxLength=50`) · 실험일 빈칸 · 열마다 입력(`aria-label="{이름 또는 '직접 입력 행 n'} {항목명}"`, `maxLength=50`, 숫자 항목 `inputMode="decimal"`, 등급 항목은 `datalist` 제안 — T31 `ResultTable` 셀과 같은 구성, 한계 상태는 `title`) · 버튼 `{이름} 행 빼기`(값이 있으면 인라인 확인 "직접 입력한 행이 지워집니다."). **이름이 빈 행은 서버에 보내지 않고** 이름 칸 옆에 "이름을 넣으세요."를 보이며, 그런 행이 있으면 `저장`이 비활성이다. Enter = 같은 열 다음 직접 입력 행으로, 한글 조합 중 Enter는 무시(T31과 같음).
   - **요약 행**(A-90) `<tfoot>`: `<th scope="row">` `개수`·`최소`·`최대`·`평균` 네 줄, 열마다 `summary[item_id]`의 값(없으면 빈 칸). 표에 행이 하나도 없으면 그리지 않는다. 표 아래 `<small>` "요약은 숫자로 읽힌 값만 셉니다. 빈칸·한계 표기(<, >)·글자는 넣지 않습니다."
   - 표 아래: 버튼 **`행 추가(직접 입력)`**(20개면 비활성 + "직접 입력 행은 20개까지입니다."), 항목이 0개면 "항목을 넣으면 값이 보입니다.", `truncated`면 `role="status"` "행이 많아 500개까지만 보입니다."
5. **뺀 행** `<section aria-label="뺀 행">`(`excluded`가 있을 때만): 행마다 `PAM-T260402#1` + 버튼 `PAM-T260402#1 되돌리기`.
6. **내려받기**: 버튼 `CSV 내려받기` → 지금 구성으로 5.2를 `POST`하고 응답을 Blob으로 받아 내려받는다(`URL.createObjectURL` + 임시 `<a download>`). 배합도 직접 입력 행도 없으면 숨긴다. API 클라이언트(`api/client.ts`)가 JSON이 아닌 응답을 그대로 돌려줄 수 있는지는 **확인 필요**(안 되면 그 파일에 원본 응답을 돌려주는 함수 하나).

키보드만으로 배합 넣기·항목 넣기·행 빼기·직접 입력·저장이 된다(콤보박스·버튼·입력뿐, 끌기 없음).

### 7.3 `ItemPicker.tsx`

`canCreate?: boolean`(기본 `true`) 하나. `false`면 `"…" 새 항목 만들기` 줄과 만들기 패널을 그리지 않는다. T28·T31 호출부는 그대로다.

### 7.4 `features/analytics/api.ts`

```ts
export type Definition = { formulation_ids: string[]; item_ids: string[]; excluded_run_ids: string[];
  manual_rows: { label: string; cells: Record<string, string> }[] };
export type PivotCell = { value: string; status: "MEASURED" | "NOT_MEASURED" | "BELOW_LIMIT" | "ABOVE_LIMIT" | "INVALID" };
export type PivotColumn = { item_id: string; name: string; unit: string; kind: "NUMBER" | "GRADE" | "TEXT"; grade_options: string[]; active: boolean };
export type PivotRow = { run_id: string; experiment_id: string; experiment_code: string; project_code: string; run_no: number; label: string;
  work_date: string | null; experiment_status: "SUBMITTED" | "DRAFT"; group_formulation_id: string;
  formulations: { slot_name: string; formulation_id: string | null; code: string | null; version_no: number | null }[];
  cells: Record<string, PivotCell> };
export type Pivot = { formulations: { formulation_id: string; code: string; project_code: string; table_name: string; row_count: number }[];
  columns: PivotColumn[]; rows: PivotRow[]; manual_rows: { label: string; cells: Record<string, PivotCell> }[];
  summary: Record<string, { count: number; min: string; max: string; mean: string }>;
  excluded: { run_id: string; label: string }[]; available_items: PivotColumn[]; truncated: boolean };
export type Comparison = Definition & { id: string; name: string; owner: { id: string; display_name: string };
  row_version: number; created_at: string; updated_at: string };
getPivot(def: Definition) → Pivot               downloadCsv(def: Definition) → Blob
listComparisons() → ComparisonRow[]             getComparison(id) → Comparison
createComparison(name, def, key) → Comparison   updateComparison(id, version, name, def, key) → Comparison   deleteComparison(id, key) → void
```

## 8. 시험 계획 (AT-125 ~ AT-131, 마지막 사용 AT-124)

합성 데이터만 쓴다. **아직 실행하지 않았다.**

| AT | 우선 | FR | 이름 | 확인 내용 | 어디서 |
|---|---|---|---|---|---|
| AT-125 | P2 | FR-032 | 비교 표 피벗·행 빼기 (T33, A-62·A-81·A-82·A-92) | 배합 `PAM-U-001`을 실험 둘(다른 날)에서 쓰면 행 둘(`PAM-T260401#1`·`PAM-T260402#1`), 한 실험의 차시 둘에서 쓰면 행 둘; 순서 = 요청 배합 순 → 실험일 → 번호 → 차시; 2칸 실험은 배합 열에 두 칸 모두·빈 칸 `null`; 요청 배합 둘에 걸린 차시는 한 번·앞선 배합 묶음; 요청하지 않은 항목의 값은 `cells`에 없고 `available_items`에는 있음; 값 없는 칸은 키 없음(빈칸); 셀 `value`가 원문(`10.7`·`<5`·`N/D`·`우수`·`Z6`)·`status` 5종; **`점도 (cP)`와 `점도 (mPa·s)`가 다른 열**; 한 실험은 템플릿 열·다른 실험은 추가 항목으로 넣은 같은 항목이 한 열; 열 이름·단위는 마스터의 지금 값(항목 이름을 고치면 머리글이 바뀜); 사용 중지 항목 `active false`; 차시가 없는 배합 `row_count 0`; **`excluded_run_ids`의 차시는 `rows`·`row_count`·`available_items`에서 빠지고 `excluded`에 행 이름과 함께 나옴**, 없는 차시 ID는 무시(200), 한 배합의 행을 모두 빼면 `row_count 0`; 차시 배합을 교체하면(A-80) 새 배합 묶음으로 옮겨 가고 값 유지, 차시 삭제하면 행 사라짐; 옛 시료(`is_table False`) 결과는 안 나옴; 약어 없는 옛 번호 `label` `PAM · T260401#1`; 다른 프로젝트 배합 둘을 한 요청에; 배합 0개 200(빈 표)·51개 422, 항목 41개 422, 뺀 행 501개 422, 없는 배합·항목 ID 422, 중복 ID 422, UUID 아님·목록 아님·키 빠짐 422; 501번째 행부터 잘리고 `truncated true` | pytest `test_comparisons.py` |
| AT-126 | P1 | FR-032 | 비교 표 공개 범위 (T33, A-55·A-69·A-72·A-75·A-91) | 남의 초안 실험: 그 차시가 `rows`·`row_count`·`available_items`·`summary`·`excluded`(그 차시 ID를 `excluded_run_ids`에 넣어도)·CSV 어디에도 없음(그 배합만 넣으면 `row_count 0`); **내 초안**은 내게 `experiment_status DRAFT`로 나오고 남에게는 안 나옴; 제출 뒤 다른 Author·Approver에게 나옴; 폐기(`VOID`)는 만든 사람에게도 안 나옴; 저장한 표: 누구나 목록·읽기 200, **남이 저장한 표를 열어도 실험 값은 내 열람 범위**(저장한 사람의 초안 행이 내게 안 보임), 직접 입력 행은 모두에게 보임; **Approver 만들기 403**·피벗 200·CSV 200, 다른 Author 고치기·삭제 403 `PERMISSION_DENIED`, 만든 사람 200; 검토 전용: 피벗·CSV·만들기·고치기·삭제 403 `MODE_RESTRICTED`, 목록 GET 200; 비로그인 전부 403; 옛 `GET /analytics/measurements`·`/analytics/metrics` 404(삭제됨) | pytest `security/test_comparison_permissions.py`, 기존 보안 시험 2곳 교체 |
| AT-127 | P2 | FR-032 | 비교 표 저장·불러오기 (T33, A-91·A-92) | 만들기 201·목록에 `formulation_count`·`item_count`·`manual_row_count`·작성자; `GET` 하나의 ID·직접 입력 행 순서가 넣은 순서; 이름 빈 값·101자 422, 배합·항목 0개 201; 고치기 200·`row_version` +1, 낡은 버전 409·무변화, 내용 같으면 버전·감사기록 그대로; 같은 요청키 재전송 재생·다른 본문 409 `IDEMPOTENCY_MISMATCH`; 삭제 204 → 다시 404·목록에서 빠짐; 감사 `comparison.created`·`updated`·`deleted`의 ref(`… · 뺀 행 1 · 직접 입력 2`); **저장 뒤 실험 값을 고치거나 같은 배합으로 새 실험을 제출하면 불러온 표에 새 값·새 행**(A-92); 뺀 행은 다시 열어도 빠져 있음; 만든 사람을 비활성화해도 목록·읽기 200이고 다른 Author가 같은 내용으로 새로 만들기 201; 백업 → 복원 뒤 저장한 표(직접 입력 행 포함)가 그대로(`backup.py` 자동 포함 확인); `makemigrations --check` 변경 없음 | pytest `test_comparisons.py` |
| AT-128 | P2 | FR-032 | 비교 표 CSV (T33, A-94) | `_safe` 단위 시험: `=1+1`·`+1`·`@x`·탭 시작 → `'` 붙음, 숫자 항목 `MEASURED` `-0.5`는 그대로, 숫자 항목 `NOT_MEASURED` `-`는 `'-`, `<5`·`우수`는 그대로; 응답이 BOM으로 시작·`text/csv`·`attachment`·`no-store`; 머리 행 `배합,행,실험일,점도 (cP),외관 (단위 없음)`; 빈칸은 빈 문자열(0 아님), 쉼표·따옴표·줄바꿈이 든 값이 인용됨; 실험 행 순서가 피벗과 같고 뺀 행은 없음; 내 초안 행에 ` (초안)`; **직접 입력 행이 실험 행 뒤에 `직접 입력,이름,,값…`**, 이름 `=SUM(A1)`은 `'=SUM(A1)`; **마지막 네 줄이 `개수`·`최소`·`최대`·`평균`**이고 피벗 `summary`와 같은 값; 감사 `comparison.exported` | pytest `test_comparisons.py` |
| AT-129 | P2 | FR-032, FR-024, NFR(접근성) | 비교 표 e2e (T33) | API로 프로젝트·배합표(행 3개)·항목 `점도`(cP)·`점도`(mPa·s)·`외관`(등급)·실험 2개(다른 날, 둘 다 `PAM-U-001` 사용, `점도 (cP)` `1200`·`1350`·한 칸 `<5`, 제출)·초안 실험 1개 준비 → 홈 `측정 결과` 타일 → 제목 `측정 결과 비교`, 그래프 없음 → `프로젝트` 선택 → `배합번호`에 `001` → 제안에서 `PAM-U-001` Enter → `비교 표`에 실험 행과 배합 열 → `값이 있는 항목`에서 `점도 (cP) 넣기` → 머리글 `점도 (cP)`, 셀 `1200`·`<5` → `점도 (mPa·s)`도 넣으면 **다른 열** → 값 없는 칸은 빈 셀 → 요약 행 `개수 2`·`평균 1275`(`<5`는 안 셈) → `행 추가(직접 입력)` → 이름 `경쟁사 A`, `점도 (cP)`에 `1500` Tab → 배합 칸 `직접 입력`, 요약 `개수 3`·`최대 1500` → 같은 칸을 `N/D`로 고치면 원문 유지·`개수 2` → 한 실험 행 `빼기` → 행이 사라지고 `뺀 행`에 나타나며 요약이 바뀜 → `되돌리기` → 다시 보임 → 결과 없는 `PAM-U-003` 넣으면 "보이는 실험 행이 없습니다." → `표 이름` 입력·`저장` → 새로 고침 → `저장한 표`에서 고르면 같은 표(직접 입력 행·뺀 행 포함) → 실험 화면에서 값 고치고 돌아와 다시 고르면 새 값 → `CSV 내려받기`로 받은 파일에 `점도 (cP)`·`직접 입력`·`평균` → 다른 Author로 로그인: 저장한 표가 목록에 보이고 `저장` 대신 `다른 이름으로 저장`만, 직접 입력 행은 보이고 첫 사용자의 초안 실험 행은 없음 → 행 이름 링크로 실험 화면 이동 → 키보드만으로 배합 넣기·항목 넣기·직접 입력·저장 | e2e `result-comparison.spec.ts` |
| AT-130 | P1 | FR-024, FR-032 | 비교 표 요약 (T33, A-90 — AT-068·AT-069 대체) | `_summary` 단위 시험: `[1200, 1350]` → 개수 2·최소 `1200`·최대 `1350`·평균 `1275`, `[1, 2, 2]` → 평균 `1.66667`(유효숫자 6자리), 뒤 0 제거(`10.70` → `10.7`), 음수, 빈 목록 → `None`. 피벗: 숫자 열의 `summary`가 **보이는 행의 `MEASURED` 숫자만** 셈 — **값이 같은 다른 차시는 따로 센다**(개수 2), 빈칸·`<5`·`>100`·`N/D`·`-`는 개수·최소·최대·평균에 안 들어감(**미측정을 0으로 세지 않음**), 전각 `１０`은 10으로 셈; 직접 입력 행의 숫자가 요약에 들어가고 글자는 안 들어감; 뺀 행은 요약에서 빠짐; 등급·글자 열과 값이 하나도 없는 숫자 열은 `summary`에 키 없음; 단위가 다른 `점도` 두 열은 따로 요약; 내 초안 값은 내 요약에만 들어감(남의 요약은 그 값 없이 계산) | pytest `test_comparisons.py` |
| AT-131 | P2 | FR-032 | 직접 입력 행 (T33, A-93) | 피벗 요청의 `manual_rows`가 응답에서 요청 순서로·실험 행과 따로 나옴; 숫자 항목 셀 `1200` → `MEASURED`, `<5` → `BELOW_LIMIT`, `>100` → `ABOVE_LIMIT`, `N/D` → `NOT_MEASURED`, 등급·글자 항목 셀은 `MEASURED`(선택지 밖 글자 포함), 원문 그대로(`１０` 유지); 공백만 든 셀은 빈칸(키 없음); 21행 422, 이름 빈 값·공백만·51자 422(`manual_rows.{i}.label`), 셀 51자 422, 표에 없는 항목 키 422, `1e20` 422 `숫자가 너무 큽니다.`, `cells`가 객체가 아니면 422; 저장 → `GET`에 **원문 글자**로 돌아옴(상태 저장 안 함); 항목 종류가 다른 열에 같은 원문을 넣으면 해석이 열 종류를 따름; 직접 입력 값은 `MeasurementResult`·`Sample`을 만들지 않고 `GET /samples`·실험 보기에 안 나옴; 값만 바꿔 `PUT`하면 버전 +1·`comparison.updated` 한 건이고 감사기록에 값 글자는 없음 | pytest `test_comparisons.py` |

**기존 시험에서 바꿀 것(A-90):** `test_analytics.py`(AT-068·AT-069) 삭제, `frontend/tests/e2e/analytics.spec.ts` 삭제, 옛 집계를 부르는 3곳(0장)을 `comparisons.pivot` 호출로 교체(확인 내용은 같다 — "초안 결과가 남에게 안 나옴", "글자 값이 있어도 500이 아님"). **AT-068**(집계 중복·별개 측정)과 **AT-069**(단위·방법·미측정, 그래프 포함 e2e)는 **대체됨**으로 표시하고 번호는 다시 쓰지 않는다 — 남는 확인("값이 같아도 다른 측정은 따로 센다", "미측정을 0으로 세지 않는다", "권한 없는 결과를 세지 않는다")은 AT-130·AT-126이 맡고, 사라지는 확인(같은 `origin_key` 한 번만, 단위·방법·조건 섞임 경고, 그래프)은 대상이 없어졌다(1장). AT-113의 "`GET /analytics/measurements`…" 구절, AT-114·AT-105의 "분석 집계" 구절을 "비교 표(AT-126·AT-130)"로 고친다. `home-launcher.spec.ts`(주소 `#/analytics`·제목 `측정 결과`)·`reflow.spec.ts`는 그대로 통과해야 한다. 검증 명령은 CLAUDE.md 첫 단락과 같다(`pytest -q`, `npm run test:e2e`, `makemigrations --check`).

추적표: `FR-032 → T33 → AT-125~AT-131`, `FR-024 → T33 → AT-129·AT-130`(AT-068·AT-069 대체).

## 9. 위험 요소

| 위험 | 대응 |
|---|---|
| **초안 값이 새는 길이 하나 더 생긴다**(피벗·`available_items`·`row_count`·`summary`·`excluded`·CSV) | 조회의 출발점을 `visible(actor)` 하나로 두고 여섯 곳 모두 같은 행 집합에서 만든다. AT-126·AT-130이 각각 확인. 저장한 표에는 실험 행·값을 넣지 않는다(2.1) |
| **저장한 표에 남의 눈에 안 보이는 차시 ID가 실린다**(`excluded_run_ids`에 만든 사람의 초안 차시) | ID는 뜻 없는 UUID이고 그것으로 읽을 수 있는 끝점이 없다(실험 조회는 404). 서버는 차시의 존재를 검사·응답하지 않는다(2.2) |
| **직접 입력 값이 측정 기록처럼 읽힌다**(출처·이력 없음, A-93) | 화면·CSV에 글자 `직접 입력`, 실험 링크 없음. `MeasurementResult`에 넣지 않아 보고서 발췌·실험 화면·검색에 섞이지 않는다. 요약에는 들어가므로(결정) 화면 안내 글로 알린다 |
| **직접 입력 값이 덮어써지면 이전 값이 없다** | A-93(출처 기록이 아니다). 감사기록에는 변경 사실만. 만든 사람만 고친다 |
| **저장하지 않은 직접 입력 행이 화면을 떠나면 사라진다**(Approver는 저장도 못 한다) | `저장하지 않은 변경이 있습니다` 표시. Approver는 CSV로 내려받는다 |
| **요약이 조용히 값을 뺀다**(`<5`·오타 숫자 `1O.7`) | `개수` 줄과 표 아래 안내 글. 0으로 세는 것보다 낫다(옛 원칙). 한계 표기 셀은 `title`로 구분 |
| **500행에서 잘리면 요약도 잘린 행만 센다** | `truncated` 안내 글. 행을 빼거나 배합을 줄이면 된다 |
| **CSV 수식 주입**(셀·이름에 `=…`를 그대로 받는다) | 4.7의 `'` 붙이기, AT-128. 숫자 항목의 측정값·요약값만 예외 |
| **조회가 POST**라 캐시·새로 고침 동작이 GET과 다르고, 직접 입력 칸을 고칠 때마다 요청이 간다 | 포커스를 잃을 때만 보낸다. 요청키·`run_once`를 쓰지 않으므로 중복 요청은 해가 없다. CSRF·JSON 아닌 응답 처리는 기존 API 클라이언트 방식 **확인 필요**(7.2 ⑥) |
| **차시의 배합이 바뀌어(A-80) 값과 배합이 어긋난 채 비교된다** | 표는 지금 연결을 따른다. 책임자가 감내하기로 함(A-82 비고). 감사기록 `(결과 유지)`로 추적 |
| **같은 차시가 두 배합 묶음 중 한쪽에만 보인다**(상도·하도 둘 다 넣었을 때) | 배합 열에 모든 칸이 보이므로 값은 빠지지 않는다. 중복 행을 만들지 않는 쪽을 택했다 |
| **옛 시료 결과가 화면에서 안 보이게 된다**(옛 집계 화면이 유일한 표시였다) | 운영 데이터 없음(출시 전). `GET /samples`에는 남는다 |
| **저장한 표 이름이 겹친다** | 목록에 작성자를 함께 보인다. 유일 검사 없음 |
| PostgreSQL 미실행 | T30~T32와 같은 제약. SQLite 결과만 적고 PG 미실행을 기록 |

## 10. 문서 갱신 목록 (구현 뒤 같은 변경에서, 오케스트레이터용)

| 문서 | 고칠 곳 |
|---|---|
| `docs/product/prd.md` | FR-032 비고 "T33 구현(날짜), AT-125~AT-131, 명세 링크; 행 빼기(A-92)·직접 입력 행(A-93)·CSV(A-94)". FR-024 "그래프 삭제, 집계는 비교 표 요약 행으로(A-90, T33)" |
| `docs/decisions/decision-log.md` | **A-90~A-94**(11장), 아래 **D-39** 글, O-47~O-51 "A-90~A-94로 확정" 표시. A-56 비고 "측정 결과 화면 대체는 T33", D-37 ⑥ 비고 "T33은 `item` 기준으로 읽음", 범위 변경 기록 한 줄 |
| `docs/plans/traceability.md` | FR-032·FR-024 행(이 명세와 함께 갱신함). 구현 뒤 AT-068·AT-069를 **대체됨**으로 |
| `docs/testing/acceptance-and-operations.md` | §2 표에 AT-125~AT-131(상태 `미실행`), AT-068·AT-069 **대체됨**, AT-105·AT-113·AT-114 문구(8장 끝) |
| `docs/design/data-model.md` | `SavedComparison`(2.2), "실험 값은 저장하지 않음, 직접 입력 행은 표 안에" |
| `docs/design/api-and-permissions.md` | §6의 `/analytics/*` 행 삭제(247행), 5장 끝점 7개, 규칙표 비고(`measurements.manage`를 저장한 표에도 씀, CSV는 `exports.create`, 피벗은 POST라 검토 전용 불가), §9 감사 이벤트 4종. 정책 버전 그대로 |
| `docs/product/functional-spec.md` | SC-13 "대체됨", 새 **SC-18 측정 결과 비교**(7.2) |
| `docs/design/architecture.md` | 모듈 표 `analytics`(비교 표·저장한 표), `features/analytics` |
| `docs/design/home-launcher-spec.md` §4 | `analytics` 행의 주 API를 `/comparisons/*`로 |
| `docs/design/t31-experiment-results-spec.md` | 1장 범위 밖 "비교 표(T33)"·4.6·9장에 "T33 구현(날짜), 옛 집계 삭제(A-90)" |
| `docs/plans/sketch-pages-plan.md` | §2 "측정 결과 비교" 행 "T33 해소", §4 T33 행 "구현(날짜), 명세 링크, AT; ‘레퍼런스 행 표시’는 직접 입력 행(A-93)으로, 내보내기는 `exports` 재사용 대신 CSV 끝점(A-94)", §8.1 "측정 결과 화면" 행 "완료" |
| `docs/plans/implementation-plan.md` | `#### T33. 측정 결과 비교` 절·작업 기록 |
| `CHANGELOG.md`, `CLAUDE.md` 첫 단락 | 날짜·요약·AT 번호 / "T33 구현(날짜), T34·T36은 아직" |

**결정 기록 §2의 D-39 행(설계 제안) — 이 글로 바꾼다:**

> | D-39 | T33(A-56 측정 결과 화면 → 비교 표, FR-032, A-90~A-94) 구현 모델(2026-11-11): ① 실험 행의 셀 = T31 표용 시료(`Sample.is_table`)의 `MeasurementResult`만, 실험은 `experiments.visible(actor)`(제출됨 + 내 초안, 내 초안 행은 `초안` 표시) ② 실험 행 = 차시. 요청한 배합이 어느 칸에든 든 차시가 한 행, 같은 배합의 다른 실험·차시는 행이 나뉨. 이름 `실험번호#번호` + 그 차시의 모든 칸 배합(`번호 v버전`). 두 배합에 걸린 차시는 한 번. 순서는 요청 배합 → 실험일 → 번호 → 차시 ③ 열 = `MeasurementItem`(`item_id` 기준, 이름·단위는 마스터의 지금 값, 템플릿 열·추가 항목 구분 없음), `available_items`로 값이 있는 항목을 알려 줌 ④ 셀 = 원문 + 상태, 없으면 빈칸 ⑤ A-92: `analytics.SavedComparison`은 구성(배합 ID·항목 ID·뺀 차시 ID `excluded_run_ids`·직접 입력 행, 모두 JSON)만 저장하고 실험 행·값은 열 때마다 보는 사람의 열람 범위로 다시 읽음. 뺀 차시 ID는 존재를 검사하지 않고, 응답 `excluded`에는 볼 수 있는 것만 ⑥ A-93: 직접 입력 행 = `manual_rows` `[{label, cells: {item_id: 원문}}]`, 20행·이름 1~50자·셀 1~50자·셀의 항목은 표의 열만, 원문만 저장하고 상태는 읽을 때 T31 `results.interpret`로 정함, 실험 행 아래·요약 행 위에 넣은 순서로, 글자 `직접 입력` 표시, `MeasurementResult`에 넣지 않음(출처·이전 값 보존 없음, 감사는 `comparison.created`·`updated`의 개수 요약뿐). "기준 배합" 표시와 차이 계산은 두지 않음 ⑦ A-90: 요약(개수·최소·최대·평균)은 숫자 항목 열마다 지금 보이는 행(뺀 행 제외·직접 입력 행 포함)의 `MEASURED` 숫자만으로 **서버가** 계산해 피벗 응답 `summary`로 주고 표 아래 네 줄로 보임. 빈칸·한계 표기·글자는 넣지도 따로 세지도 않음, 평균은 유효숫자 6자리. 그래프·단위/방법/조건 경고·`origin_key` 중복 제거는 삭제 ⑧ A-91: 열람은 로그인 전원, 만들기는 Author, 고치기·삭제는 만든 사람(`measurements.manage` 재사용, 새 action 없음·정책 버전 그대로), Approver는 저장 못 함, 삭제는 행 삭제 + 감사기록 ⑨ 조회는 구성을 본문으로 받는 `POST /comparisons/pivot`(쓰기 아님 — 요청키·감사 없음, 검토 전용 세션은 미들웨어가 막음), 한도 배합 50·항목 40·뺀 행 500·실험 행 500 ⑩ A-94: 내보내기는 기존 `exports`를 쓰지 않고 같은 본문의 `POST /comparisons/pivot.csv`(UTF-8 BOM, 직접 입력 행·요약 네 줄 포함, 수식 주입 방지, `exports.create`, 감사 `comparison.exported`) ⑪ 옛 `analytics.services`(항목 하나씩 집계)·`AnalyticsPage`·`/analytics/*` 끝점 삭제, 타일 ID `analytics`·주소 `#/analytics`·이름 `측정 결과` 유지, AT-068·AT-069는 AT-130으로 대체 | 설계 제안(미구현). 책임자가 정한 것은 A-90~A-94의 문장뿐이고 다음은 이 제안의 해석이다: 요약의 계산 범위·제외 규칙·서버 계산(⑦), 직접 입력 행의 위치·한도·해석 방식(⑥), 뺀 차시 ID를 검사하지 않는 것(⑤), 조회를 POST로 둔 것(⑨ — 직접 입력 행을 본문으로 받아야 하고 숫자 해석을 서버 한 곳에 두기 위해). 대안 "저장할 때 실험 값까지 복사"는 실험이 제출 뒤에도 바뀌고(A-72) 초안 값이 사본에 섞일 수 있어 택하지 않았다 — 값을 고정하는 수단은 보고서 발췌(A-71). `exports` 재사용은 그 모듈이 노트 개정본 ZIP 작업이라 이득이 없다. 세부는 [T33 명세](../design/t33-result-comparison-spec.md) |

## 11. 결정 반영 (2026-11-11 확정, 이 명세 초안의 O-47~O-51 → A-90~A-94)

| 결정 | 내용 | 이 명세에 반영된 곳 |
|---|---|---|
| **A-90** (O-47) | 옛 측정 결과 화면의 **요약(개수·최소·최대·평균)은 남기고 그래프(점·선·막대)는 없앤다** | 1장, 4.6, 5.1 `summary`, 7.2 ④ 요약 행, AT-129·AT-130(AT-068·AT-069 대체), 0장(옛 `services.py`·`AnalyticsPage`·`/analytics/*` 삭제). 임시 기준(요약도 삭제)과 **다름**. 설계 제안으로 더한 것(D-39 ⑦): 숫자 열마다·지금 보이는 행(직접 입력 행 포함)·`MEASURED` 숫자만·그 밖은 넣지도 따로 세지도 않음·서버 계산·평균 유효숫자 6자리 |
| **A-91** (O-48) | 저장한 비교 표는 **로그인 전원이 보고, 만든 사람(Author)만 고치고 지운다. Approver는 저장하지 못한다** | 2.2, 3장, 5.3, 7.2 ①, AT-126·AT-127. 임시 기준 그대로 확정 |
| **A-92** (O-49) | 저장한 표는 **살아 있는 보기**(구성만 저장, 값은 열 때마다 다시 읽음)이고, **실험 행을 하나씩 뺄 수 있다** | 2.1, 2.2 `excluded_run_ids`, 4.2 행 빼기, 5.1 `excluded`, 7.2 ④·⑤, AT-125·AT-127·AT-129. 임시 기준에 **행 빼기가 더해짐**. 설계 제안으로 더한 것(D-39 ⑤): 뺀 차시 ID는 존재를 검사하지 않음, 500개 한도, 되돌리기 목록 |
| **A-93** (O-50) | 레퍼런스는 예시였다. 사용자가 비교 표에 **행을 추가해 값을 직접 입력**한다(실험·배합 페이지에서 불러오지 않는 값 — 경쟁 제품·레퍼런스 등). 직접 입력 행은 저장한 표의 일부다 | 1장, 2.2 `manual_rows`, 4.5, 5.1·5.3, 7.2 ④, AT-128·AT-129·AT-130·AT-131, 9장. 임시 기준("기준 배합" 표시)과 **다름** — 기준 표시(`reference_ids`)는 **없앴다**. 설계 제안으로 더한 것(D-39 ⑥): 위치(실험 행 아래), 한도(20행·이름 50자·셀 50자), 해석은 T31 `interpret`, 원문만 저장, 출처·이력 없음 |
| **A-94** (O-51) | 내보내기는 **CSV(UTF-8 BOM)** | 4.7, 5.2, 7.2 ⑥, AT-128. 임시 기준 그대로 확정 |

남은 결정 필요 항목은 없다. 새로 생긴 "확인 필요"(코드 확인이면 풀리는 것, 책임자 결정 아님)는 둘이다: `ResourceRef`가 ID 없는 대상을 받는지(4.8), API 클라이언트가 JSON 아닌 응답을 돌려주는지(7.2 ⑥).

## 12. 구현 편차 (2026-11-11)

구현하면서 위 장들과 다르게 하거나 위 장에서 "확인 필요"로 남긴 것을 정한 점이다. 모두 **설계 제안**(D-39의 세부)이다.

| # | 곳 | 구현 |
|---|---|---|
| 1 | 5.1·5.2 요청키 | `POST /comparisons/pivot`·`/comparisons/pivot.csv`는 요청키(`Idempotency-Key`)를 받지 않는다(조회). `POST`·`PUT`·`DELETE /comparisons…`는 요청키가 **필수**다. `POST /comparisons`는 201과 `ComparisonView` 전체를 돌려주고, `DELETE`는 204다 |
| 2 | 4.8 `comparison.exported` 대상 | "확인 필요" 해소: `ResourceRef`는 UUID를 요구한다. 내보내기는 대상 ID가 없으므로 `ResourceRef("comparison", UUID(int=0))`(모두 0인 UUID)를 쓴다 |
| 3 | 3장·5장 검사 순서 | 권한 검사가 본문 검사(422)보다 먼저다 — 피벗은 `catalog.read`, CSV는 `exports.create`, 만들기는 `measurements.manage`를 본문을 읽기 전에 판정한다. `PUT`은 표 조회(404)와 만든 사람 검사(403)를 `expected_row_version` 형식 검사(400)보다 먼저 한다. 버전 불일치는 그대로 409 |
| 4 | 5.1 직접 입력 셀 키 | 셀 키는 UUID로 정규화한다(대문자·하이픈 없는 꼴도 받아 표준 소문자 꼴로 저장). UUID가 아닌 키는 "표에 없는 항목입니다."와 같은 422 |
| 5 | 4.2 실험 행 | 차시를 찾는 조회와 칸 연결을 읽는 조회 사이에 배합 연결이 바뀌어 요청 배합에 더는 걸리지 않는 차시는 건너뛴다(오류 없이) |
| 6 | 4.2·5.1 `row_count` | `formulations[].row_count`는 뺀 행을 제외하고 **500행 자르기 전**에 센다(잘려도 그 배합의 실제 행 수를 알린다) |
| 7 | 8장 기존 시험 교체 | `security/test_experiment_permissions.py`의 초안 누출 시험은 옛 집계 대신 피벗을 부르려 했으나, 그 시험의 실험(`cast`)에 배합이 없어 피벗에 걸리지 않는다. 그래서 시료·로트 추적 확인만 남기고 이름을 `test_draft_does_not_leak_to_samples_trace_and_notes`로 바꿨다. 피벗에서 초안이 새지 않음은 `security/test_comparison_permissions.py`(AT-126)가 확인한다 |
| 8 | 7.2 ⑥ CSV 받기 | "확인 필요" 해소: 기존 API 클라이언트는 JSON만 돌려주므로 `frontend/src/api/client.ts`에 원본 응답을 Blob으로 돌려주는 `api.postBlob`을 더했다(CSRF 처리는 기존 `post`와 같다) |
| 9 | 7.2 ④ 직접 입력 칸 이름 | 셀 입력의 `aria-label`에 단위를 넣는다: `{행 이름} {항목명 (단위)}`(머리글과 같은 표기 — 이름이 같고 단위가 다른 두 열을 구분하기 위해) |
| 10 | 7.2 피벗 호출 조건 | 배합·항목·직접 입력 행 중 **하나라도** 있으면 피벗을 부른다(명세는 "배합도 직접 입력 행도 없으면 부르지 않음") — 항목만 넣은 상태에서도 열 머리글이 응답대로 보이게 |
| 11 | 7.2 ① 삭제 | 삭제 요청이 404면(다른 창에서 이미 지움) 오류로 보이지 않고 지워진 것으로 처리한다 |
| 12 | 4.6·5.2·7.2 ④ 요약 켜고 끄기 (A-95) | `요약 보기` 확인란(기본 켜짐, 보는 사람마다 `localStorage`에 기억, 저장한 표에는 넣지 않음). 끄면 `tfoot` 요약 줄을 숨기고 CSV를 `POST /comparisons/pivot.csv?summary=0`으로 받아 요약 네 줄을 뺀다. 피벗 응답의 `summary`는 그대로 |

**확인 필요 둘 해소:** 4.8의 `ResourceRef`(2행), 7.2 ⑥의 JSON 아닌 응답(8행).

**시험 결과(2026-11-11):**

- 백엔드(SQLite): `pytest -q` 493 passed, 9 skipped.
- `ELN_TEST_PG=1`(내장 PostgreSQL): 비교 표 시험 파일 2개(`test_comparisons.py`·`security/test_comparison_permissions.py`)만 돌려 23 passed — PG 전체는 미실행.
- `manage.py makemigrations --check`: 변경 없음.
- `bash ops/restore/test_upgrade.sh`: 실행 결과 기록 없음(옛 데이터 변환이 없어 대상 아님, 2.3).
- e2e: `npx playwright test` 전체 73 passed(SQLite). `ops/restore/test_upgrade.sh` 통과, secret scan 0건.
