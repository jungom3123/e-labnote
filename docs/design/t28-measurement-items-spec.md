# T28 측정 항목 마스터·측정 템플릿 구현 명세

> 설계 제안(구현 2026-11-11, 편차는 11장, 단위 포함 키는 12장) · 갱신: 2026-11-11 · 관련: [기획안 구현 계획 §1·§3(2·3·4)·§4 T28·§5·§9](../plans/sketch-pages-plan.md), [결정 기록 A-50·A-52~A-64·D-26·D-29·D-33·O-21·O-26](../decisions/decision-log.md), [T35 권한 최소화 명세 §3·§11·§12](t35-minimal-permissions-spec.md), [데이터 모델 §4.2·§5.1](data-model.md), [API·권한 §1·§2·§4](api-and-permissions.md), [추적표](../plans/traceability.md)

백엔드와 프론트엔드가 **병렬로** 작업하기 위한 작업 지시서다. 둘 사이의 계약은 5장(API 계약)이며, 프론트는 5장의 JSON을 Playwright `route`로 스텁해 먼저 만들 수 있다. 확정 결정(A-50 "결과 열은 측정 템플릿 항목, 값은 숫자 또는 등급", A-56 "원료·템플릿은 연구실 공통 하나", A-52·A-57·A-61 권한)을 코드 단위로 옮긴 것이고, 코드를 읽다가 생긴 애매한 점만 10장에 임시 기준과 함께 적었다. **2026-11-11 책임자 결정 A-62(단위가 다르면 다른 항목)로 2.1·2.4·2.5·5.1·6.3·7장의 "단위 제외" 서술은 대체됐다 — 12장이 우선한다.**

## 0. 작업 분담과 파일 범위

| 담당 | 건드리는 범위 | 건드리지 않는 범위 |
|---|---|---|
| 백엔드 | **새 앱** `backend/apps/measurements/{__init__,models,services,api}.py`, `backend/apps/measurements/migrations/0001_initial.py`, `backend/apps/catalog/migrations/0004_measurement_item_fk.py`, `backend/apps/catalog/models.py`(`MeasurementResult.item` 한 필드), `backend/apps/catalog/services.py`(`record_measurement`·`list_samples` 각 1~2줄), `backend/apps/core/validation.py`(`norm_key` 추가), `backend/apps/authorization/policy.py`(action 1개·규칙 1개·`POLICY_VERSION`), `backend/config/{settings,urls}.py`(앱·URL 등록 각 1줄), `backend/tests/integration/test_measurement_items.py`·`test_measurement_templates.py`, `backend/tests/security/test_measurements_permissions.py`, `ops/restore/test_upgrade.sh`(확인 1줄) | `apps/templates/**`(노트 템플릿은 그대로), `apps/analytics/**`(T33에서 교체), `MeasurementResult`의 CHECK 제약·`metric_name`(T31), `Collection`(A-56 삭제 예정, 새 모델은 연결하지 않음) |
| 프론트엔드 | **새 폴더** `frontend/src/features/measurements/{api.ts,MeasurementTemplatesPanel.tsx,ItemPicker.tsx}`, `frontend/src/features/templates/TemplatesPage.tsx`(패널 한 줄 삽입), `frontend/tests/e2e/measurement-templates.spec.ts` | `features/home/registry.ts`(런처 타일 추가 없음, 6.1), `features/analytics/**`, `features/catalog/**`(측정 등록 폼은 그대로, 서버가 자동 연결) |
| 공통(마지막에 한 사람) | 8장 문서 갱신, `CHANGELOG.md` | — |

두 작업이 만나는 지점은 e2e 실행 하나뿐이다.

## 1. 목표·범위·범위 밖

**목표.** 측정 항목을 자유 문자열(`MeasurementResult.metric_name`)이 아니라 **연구실 공통 마스터**(`MeasurementItem`)로 관리하고, 그 항목들의 **순서 있는 묶음**을 불변 버전(`MeasurementTemplateVersion`)으로 두어 T31 실험 결과 표와 T33 비교 표가 같은 항목 ID를 쓰게 한다. 비슷한 이름("점도"·"점 도"·"Viscosity")으로 항목이 갈라지지 않게 **정규화 키**로 중복을 막고 자동완성으로 기존 항목을 제안한다.

**범위(T28).** 항목 마스터 CRUD(삭제 없음, 사용 중지), 측정 템플릿·불변 버전, 중복 경고·제안 API, 기존 `metric_name` 이관과 `MeasurementResult.item` FK(nullable), 규칙표 action 1개, 템플릿 화면의 "측정 템플릿" 영역, 항목 자동완성, 시험·문서.

**범위 밖 — 뒤 작업.** 실험 결과 표·셀 저장·등급·글자 값 CHECK 제약 변경·항목 종류 TEXT 추가(A-64)·`item` FK NOT NULL 전환·`metric_name` 열 처분(**T31**), 배합 × 항목 비교 표·`analytics` 교체(**T33**), 프로젝트(유형)별 기본 측정 템플릿 지정(기획안 §5, **T31**에서 `Project.default_measurement_template` 한 필드로), 템플릿 버전 단건 조회 `GET /measurement-template-versions/{id}`(T31이 필요할 때), 노트 템플릿과의 통합(하지 않음, 기획안 §3.2), 측정 등록 폼의 항목 선택 UI(T31의 표가 대신함). 미구현 기능의 메뉴·API는 만들지 않는다. **T31 구현(2026-11-11, [T31 명세](t31-experiment-results-spec.md))**: TEXT·`item` NOT NULL·CHECK 변경·결과 표 완료, 프로젝트 기본 측정 템플릿은 A-79로 두지 않음, `metric_name` 열은 스냅샷으로 남김(처분은 T33 뒤).

## 2. 데이터 모델

새 Django 앱 `apps.measurements`(`INSTALLED_APPS`에 `apps.catalog` 뒤, `urls.py`에 `include("apps.measurements.api")`). 노트 템플릿(`apps.templates`)과 **별개 모델**이다(기획안 §3.2). `Collection`에 묶지 않는다(연구실 공통, A-56).

### 2.1 정규화 키 (`apps/core/validation.py`)

```python
def norm_key(value) -> str:
    """측정 항목 이름의 중복 판정 키. NFKC(전각→반각) → 소문자 → 모든 공백 제거. 단위는 넣지 않는다."""
    return "".join(unicodedata.normalize("NFKC", str(value or "")).lower().split())
```

> **대체(2026-11-11, A-62):** 위 docstring의 "단위는 넣지 않는다"는 더 이상 맞지 않다. 항목의 중복 판정 키는 **정규화한 이름 + 정규화한 단위**다(12장). `norm_key` 함수 자체(문자열 정규화)는 그대로 두고 이름·단위 각각에 적용한다.

`norm_code`(NFC·strip만)는 코드 보존용이라 그대로 두고 **별도 함수**로 둔다. `.casefold()`가 아니라 `.lower()`인 이유: 프론트가 `s.normalize("NFKC").toLowerCase().replace(/\s+/g, "")`로 같은 값을 만들어 입력 중 즉시 비교하기 위해서다(서버가 최종 판정, 6.3). 빈 이름은 호출 전에 `text()`로 거른다.

### 2.2 테이블

| 모델 | 필드 | 제약·규칙 |
|---|---|---|
| `MeasurementItem` | `id` UUID PK · `name` Char(200) · `key` Char(200) · `unit` Char(30, blank) · `kind` Char(10) · `grade_options` JSON(list, 기본 `[]`) · `active` Bool(기본 True) · `created_by` FK(User, **null=True**, PROTECT, related `+`) · `created_at` auto | `UNIQUE(key)` `uniq_measurement_item_key` · CHECK `kind IN ('NUMBER','GRADE')` `measurement_item_kind`(T31에서 `TEXT` 추가, A-64) · `save()`에서 `key`를 이름·단위로 계산(~~`key = norm_key(name)`~~ → 12장, A-62) · `delete()`는 `PermissionError`(사용 중지만) · `created_by=NULL`은 **이관으로 생긴 항목**(2.4)이며 "만든 사람"이 없어 Author 누구나 고친다 |
| `MeasurementTemplate` | `id` · `name` Char(200) · `active` Bool(True) · `created_by` FK(User, PROTECT, NOT NULL) · `created_at` | `delete()`는 `PermissionError`. 이름 유일성 없음(10장 ③) |
| `MeasurementTemplateVersion`(`ImmutableModel`) | `id` · `template` FK(PROTECT, related `versions`) · `version_no` Int · `item_ids` JSON(list of UUID str, 순서 보존) · `created_by` FK(User, PROTECT) · `created_at` | `UNIQUE(template, version_no)` `uniq_measurement_template_version` · 불변(수정·삭제 금지) · `item_ids`는 1개 이상·중복 없음·모두 존재하고 `active`인 항목(생성 시 검사) |
| `MeasurementResult.item` **(catalog, 추가)** | FK(`measurements.MeasurementItem`, **null=True**, PROTECT, related `results`) | `metric_name`·`unit`·CHECK 제약은 그대로. T31에서 NOT NULL·등급·글자 값 규칙으로 바꾼다 |

`item_ids`를 중간 테이블이 아니라 JSON 목록으로 두는 이유: 코드베이스 선례(`Collection.table_columns`, `NoteTableInsert.formulation_version_ids`)와 같고, 버전이 불변이라 조인 갱신이 없으며, T31은 `MeasurementItem.objects.filter(id__in=…)` 뒤 목록 순서로 정렬하면 된다. 버전은 **항목 ID**를 가리키므로 항목 이름·단위를 나중에 고치면 모든 버전이 새 이름으로 보인다(스냅샷 아님, 10장 ②). 노트 템플릿처럼 `is_default`는 두지 않는다(프로젝트별 기본값은 T31).

### 2.3 왜 FK를 지금 붙이는가 (T31을 단순하게 두는 최소 단계)

대안 (가) 항목만 만들고 FK는 T31에서 붙이기 — T31이 `metric_name → key → item` 매칭을 다시 구현해야 하고, T28~T31 사이에 기존 `record_measurement`로 들어온 이름은 두 번째 이관이 필요하다. 대안 (나) **nullable FK를 지금 붙이고 데이터 이관을 한 번에 끝낸다** — 매칭 논리가 마이그레이션 한 곳에만 있고, `record_measurement`에 "키가 같은 항목이 있으면 연결" 한 줄만 더하면 그 뒤 들어오는 결과도 끊김 없이 연결된다. T31은 (1) `null=False` 전환 (2) `item_id` 입력 받기 (3) 등급 CHECK만 하면 된다. (나)를 택한다. 되돌림: `RemoveField`는 자동, 데이터 이관 reverse는 `noop`(항목은 남아도 해가 없다).

### 2.4 마이그레이션

| 파일 | 의존 | 내용 |
|---|---|---|
| `measurements/0001_initial.py` | `("accounts", "0001_initial")` | 2.2의 세 테이블·제약 |
| `catalog/0004_measurement_item_fk.py` | `("catalog", "0003_formulation_table_columns")`, `("measurements", "0001_initial")` | ① `AddField MeasurementResult.item`(null) ② `RunPython(forward, noop)`: `MeasurementResult`의 `metric_name`을 `norm_key`(마이그레이션 안에 **같은 식을 한 줄로 복사**하고 "core.validation.norm_key와 같아야 함" 주석)로 묶어 키마다 `MeasurementItem` 하나를 `get_or_create(key=…)`: `name`은 그 키 안에서 **가장 많이 쓰인 원문**(동률이면 사전순 첫째), ~~`unit`은 **가장 많이 쓰인 단위**(동률 사전순)~~ **단위는 묶음 키의 일부**(A-62, 12장: (이름 키, 단위 키)마다 항목 하나, 단위 다수결 없음), `kind="NUMBER"`, `grade_options=[]`, `created_by=None`, `active=True`. 그 뒤 그 묶음의 결과를 `update(item=항목)`. 빈 테이블이면 아무것도 하지 않는다 |

`ops/restore/test_upgrade.sh` 2A 단계 뒤에 한 줄: `new shell -c "from apps.catalog.models import MeasurementResult as M; n = M.objects.filter(item__isnull=True).count(); raise SystemExit(0 if n == 0 else f'FAIL: item 미연결 측정 결과 {n}건')"`. 구버전 시드에는 측정 결과가 없어 지금은 공허하게 통과하므로, 묶기 규칙 자체는 pytest(7장 AT-097)가 검증한다.

### 2.5 기존 코드 변경 (catalog)

| 위치 | 전 → 후 |
|---|---|
| `catalog/services.py` `record_measurement` | `fields`에 **이름·단위 키가 모두 같은** 항목을 찾아 `item`으로 넣는 한 줄(없으면 `None`; ~~`key=norm_key(metric_name)`만~~ → 12장). 요청 계약(`metric_name`·`unit` 자유 문자열)은 그대로. 요청키 payload에는 넣지 않는다(같은 본문·다른 결과는 없음) |
| `catalog/services.py` `list_samples` | 측정 항목 dict에 `"item_id": str(m.item_id) if m.item_id else None` 추가 |
| `analytics/services.py` | **변경 없음**(`metric_name` 집계 유지, T33에서 교체) |

## 3. 규칙표 (action → 규칙)

`authorization/policy.py`에 action 하나와 규칙 함수 하나를 더한다. `POLICY_VERSION = "2026-11-11.2"`.

```python
def _author_creator_or_new(r, t, o, u): return r.author and (o is None or o == u)
RULES["measurements.manage"] = _author_creator_or_new
```

| 동작 | action · target · owner_id | 뜻 |
|---|---|---|
| 항목·템플릿·버전 **열람** | `catalog.read` · `SYSTEM` | 로그인 사용자 전원(A-52). `REVIEW_ONLY_ACTIONS`에 이미 있어 휴대폰 검토 세션도 읽는다 |
| 항목 **생성**, 템플릿 **생성** | `measurements.manage` · `SYSTEM` · `owner_id=None` | **Author**(A-57·A-61: Approver는 못 만든다). 소유자 검사 없음 |
| 항목 **수정**(이름·단위·등급 선택지·사용 중지) | `measurements.manage` · `SYSTEM` · `owner_id=item.created_by_id` | Author **이고** 만든 사람. `created_by`가 NULL(이관 항목)이면 Author 누구나 |
| 템플릿 **새 버전**·**사용 중지** | `measurements.manage` · `SYSTEM` · `owner_id=template.created_by_id` | Author 이고 만든 사람. 만든 사람이 비활성이면 아무도 못 고친다(A-58) — 새 템플릿을 만든다 |

- `catalog.manage`(LOGIN으로 새로 만들기 허용)를 쓰지 않는 이유: 기획안 §7.2는 "작성은 Author"이고 측정 항목·템플릿은 자료 묶음이 아니라 결과 표의 구조(작성 행위)다. D-26과 달리 **`created_by`를 모델에 기록**하므로 감사기록 조회(`creator_of`)가 필요 없다.
- `mode_policy.REVIEW_ONLY_ACTIONS`·`REVIEW_ONLY_WRITE_PATHS`는 바꾸지 않는다 → 검토 전용 세션의 쓰기는 403 `MODE_RESTRICTED`.
- 쓰기 끝점은 모두 CSRF + `Idempotency-Key`(`command_meta`) + `run_once`. 감사기록 action: `measurement_item.created`·`measurement_item.updated`(`before_ref`/`after_ref`에 바뀐 필드 `name:점도→점도(25℃)` 식 요약)·`measurement_template.created`·`measurement_template.version_created`·`measurement_template.retired`.

## 4. 모듈 경계·구현 순서

```
measurements/models.py    ← core.models.ImmutableModel, core.validation.norm_key
measurements/services.py  ← authorization.services.authorize, authorization.policy.SYSTEM, audit.append_event, core.idempotency.run_once
measurements/api.py       ← core.http (ok/created/mutation/body), core.auth (actor_of/command_meta)
catalog/services.py       → measurements.models.MeasurementItem (record_measurement 한 줄; 역방향 import 없음)
```

`measurements`는 `catalog`를 import하지 않는다(FK는 `catalog → measurements` 한 방향). 구현 순서(한 커밋 단위 권장, CLAUDE.md 방식): ① `norm_key` + 단위 시험 → ② 모델·`0001` → ③ 항목 서비스·API·AT-095 → ④ 템플릿 서비스·API·AT-096 → ⑤ `catalog/0004` 이관·`record_measurement` 연결·AT-097·`test_upgrade.sh` → ⑥ 규칙표 action·보안 시험 → 프론트는 ③·④의 JSON으로 동시에 시작 → ⑦ e2e AT-098 → ⑧ 문서.

## 5. API 계약

공통 규약·오류 봉투는 [API 문서 §1](api-and-permissions.md)과 같다(`{"data", "meta": {}}`, 오류 `{"error": {code, message, fields, request_id}}`). 모든 경로는 `/api/v1` 아래. UUID는 문자열, 시각은 UTC ISO 8601.

### 5.1 측정 항목

| Method | 경로 | 권한 | 요청 | 응답 |
|---|---|---|---|---|
| GET | `/measurement-items?q=&include_inactive=` | `catalog.read` | `q` 선택(없으면 전체). `include_inactive=1`이면 사용 중지 포함 | 200 `[Item…]`, `name` 순 |
| POST | `/measurement-items` | `measurements.manage`(Author) | `{"name": str, "unit": str, "kind": "NUMBER"\|"GRADE", "grade_options": [str…]}` | 201 `{"id": "<uuid>"}` |
| PATCH | `/measurement-items/{id}` | `measurements.manage` + 만든 사람 | `{"name"?, "unit"?, "grade_options"?, "active"?}` 중 1개 이상 | 200 `{"resource_id", "version": 0, "replayed"}` |

`Item` 모양(모든 응답 공통):

```json
{"id": "…", "name": "점도", "key": "점도", "unit": "cP", "kind": "NUMBER", "grade_options": [],
 "active": true, "created_by": "<uuid 또는 null>", "created_at": "2026-11-11T02:00:00Z"}
```

- `q` 검색: `key LIKE norm_key(q)%` **또는** `name ICONTAINS q.strip()`. 정규화 키 접두 일치로 "점 도"·"점도"·"ＶＩＳＣ"가 같은 항목을 찾는다. 결과 수 제한 없음(연구실 규모, 10장 ④). A-62 뒤에는 같은 이름·다른 단위 항목이 여럿 나올 수 있으므로 제안 목록은 항상 `{name} ({unit})`로 보인다(12장).
- 생성 검증(422 `VALIDATION_FAILED`, 필드별): `name` 필수·200자(`text`) → `{"name": "값을 확인하세요."}`; `kind` ∉ {NUMBER, GRADE} → `{"kind": "NUMBER 또는 GRADE여야 합니다."}`; `unit`은 NUMBER면 필수(30자), GRADE면 빈 문자열 허용 → `{"unit": "숫자 항목에는 단위가 필요합니다."}`; `grade_options`는 GRADE면 **2개 이상·중복 없음·각 1~50자 문자열** → `{"grade_options": "등급 선택지를 2개 이상 입력하세요."}`, NUMBER면 비어 있어야 함 → `{"grade_options": "숫자 항목에는 등급 선택지를 넣지 않습니다."}`.
- **중복 키**(생성·이름 수정 모두): 422 `{"name": "같은 이름의 항목이 이미 있습니다: {기존 name} ({기존 unit 또는 '단위 없음'})"}`. 사용 중지된 항목과 겹쳐도 같다(키는 영구 유일). 경쟁 조건은 `_unique_create`와 같은 `IntegrityError → 422` 처리. **A-62(12장): 중복은 이름·단위가 모두 같을 때만**이며 단위 수정도 키를 다시 계산한다. 문구는 PR #11 구현을 따른다("같은 이름·단위의 항목…"으로 바뀔 수 있음).
- PATCH: 빈 본문·알 수 없는 키·`kind` 포함 → 422 `{"kind": "종류는 바꿀 수 없습니다."}` / `{"body": "바꿀 필드가 없습니다."}`. `active`는 bool. GRADE 항목의 `grade_options` 교체 허용(10장 ②). NUMBER 항목에 `grade_options`를 보내면 422. 이름(또는 단위, A-62)을 바꾸면 `key`를 다시 계산한다. 사용 중지된 항목도 수정 가능(다시 `active: true`로 되돌리기 위해).
- 요청키: 생성 `run_once(actor, "measurement_items.create", key, meta, {name, unit, kind, grade_options}, apply)`; 수정 `run_once(actor, "measurement_items.update", str(id), meta, 정규화한 patch, apply)`.
- 오류 공통: 비Author 403 `PERMISSION_DENIED`; REVIEW_ONLY 403 `MODE_RESTRICTED`; `Idempotency-Key` 없음 400 `VERSION_PRECONDITION_REQUIRED`; 없는 ID 404 `RESOURCE_NOT_FOUND`; 만든 사람 아님 403 `PERMISSION_DENIED`.

### 5.2 측정 템플릿

| Method | 경로 | 권한 | 요청 | 응답 |
|---|---|---|---|---|
| GET | `/measurement-templates?include_inactive=` | `catalog.read` | — | 200 `[TemplateSummary…]`, `name` 순 |
| POST | `/measurement-templates` | `measurements.manage`(Author) | `{"name": str}` | 201 `{"id"}` |
| GET | `/measurement-templates/{id}` | `catalog.read` | — | 200 `TemplateDetail` |
| POST | `/measurement-templates/{id}/versions` | `measurements.manage` + 만든 사람 | `{"item_ids": ["<uuid>", …]}` | 201 `{"id": "<version uuid>", "version_no": n}` |
| POST | `/measurement-templates/{id}/retire` | `measurements.manage` + 만든 사람 | `{"reason"?: str}` | 200 `{"resource_id", "version": 0, "replayed"}` |

```json
TemplateSummary
{"id": "…", "name": "코팅 기본", "active": true, "created_by": "<uuid>",
 "latest_version_no": 2, "latest_version_id": "<uuid 또는 null>"}

TemplateDetail
{"id": "…", "name": "코팅 기본", "active": true, "created_by": "<uuid>", "created_at": "…",
 "versions": [
   {"id": "…", "version_no": 1, "created_by": "<uuid>", "created_at": "…",
    "items": [Item, Item]}          // item_ids 순서대로, 현재 항목 값(사용 중지 항목도 포함해 보여 줌)
 ]}
```

- `versions`는 `version_no` 오름차순. `items`는 2.2대로 **현재** 항목 필드다.
- 버전 생성 검증(422): `item_ids`가 목록이 아니거나 비어 있음 → `{"item_ids": "항목을 하나 이상 고르세요."}`; 중복 → `{"item_ids": "같은 항목이 두 번 들어 있습니다."}`; UUID 형식 아님·존재하지 않음 → `{"item_ids": "존재하지 않는 항목이 있습니다."}`; 사용 중지 항목 포함 → `{"item_ids": "사용 중지된 항목은 넣을 수 없습니다."}`. 사용 중지 템플릿에 새 버전 → 409 `STATE_CONFLICT` `"사용 중지된 측정 템플릿입니다."`. 버전 번호는 `select_for_update` 뒤 `max+1`(노트 템플릿 `create_template_version`과 같은 뼈대).
- 사용 중지는 멱등(이미 중지면 그대로 200). 되돌리기 끝점은 없다(새로 만든다).
- 요청키: 생성 `("measurement_templates.create", name, {name})`, 버전 `("measurement_templates.version", str(tid), {"items": item_ids})`, 중지 `("measurement_templates.retire", str(tid), {})`.

### 5.3 의미가 바뀌는 기존 끝점

| 경로 | 바뀌는 점 |
|---|---|
| `POST /measurements`(`record_measurement`) | 요청 그대로. 서버가 `metric_name`·`unit`의 정규화 키가 모두 같은 항목이 있으면 `item`을 연결(없으면 NULL, A-62). 응답 불변 |
| `GET /experiments/{id}/samples`(`list_samples`) | 측정 항목에 `item_id`(uuid 또는 null) 추가. 그 밖 불변 |
| `GET /analytics/metrics`·`/analytics/measurements` | 불변 |

## 6. 프론트엔드

### 6.1 위치: 템플릿 화면 안의 "측정 템플릿" 영역 (런처 타일 추가 없음)

기획안 §4 T28 행대로 `TemplatesPage.tsx`의 `</main>` 바로 앞(묶음 선택 조건 **밖**, 연구실 공통이므로 묶음과 무관)에 `<MeasurementTemplatesPanel />` 한 줄을 넣는다. 런처에 새 타일을 두지 않는 이유: A-44·A-46의 12개 타일은 서버 `LAUNCHER_IDS`·저장된 배치(A-45)와 맞물려 있어 타일 추가는 서버 레지스트리·배치 검증·`home-launcher.spec` 전부를 건드리고, T34 탭·분할 뒤 화면 구성이 다시 바뀐다. 측정 템플릿은 "템플릿" 타일의 뜻 안에 들어간다. 타일 독립은 T31·T33 뒤 다시 판단한다.

### 6.2 구성 (`features/measurements/`)

`api.ts`: 5장 타입(`Item`, `TemplateSummary`, `TemplateDetail`)과 호출 함수. 모든 쓰기는 `api.post/patch(path, body, newRequestKey())`.

`MeasurementTemplatesPanel.tsx` — `<section aria-label="측정 템플릿">`, `h2` **측정 템플릿**, 안내 한 줄("측정 템플릿은 항목 목록을 묶은 것이며 고치면 새 버전이 됩니다. 항목은 연구실 공통입니다."). 두 하위 영역:

| 영역 | 요소(접근 가능한 이름은 e2e가 쓰므로 그대로) | 동작 |
|---|---|---|
| 측정 항목 | 목록 `ul[aria-label="측정 항목 목록"]`: `li` 텍스트 `{name} · {unit 또는 '단위 없음'} · {숫자\|등급: 우수/양호/불량}` + 사용 중지면 ` · 사용 중지`; 각 행 `수정` 버튼(→ 인라인 폼: `이름`·`단위`·GRADE면 `등급 선택지`(쉼표 구분)·`사용 중지` 체크박스·`저장`·`취소`) | 생성 폼: `새 측정 항목 이름`(input) · `단위`(input) · `종류`(select `숫자`=NUMBER/`등급`=GRADE) · 등급일 때만 `등급 선택지`(input, 쉼표 구분) · `측정 항목 만들기`(button). 이름 입력 중 **6.3 중복 제안**. 성공 시 목록 다시 읽기, 입력 비우기. 오류는 `p[role="alert"]`에 `fields` 값 또는 `message` |
| 측정 템플릿 | 목록 `ul[aria-label="측정 템플릿 목록"]`: `li` 텍스트 `{name} · 버전 {n}` 또는 `{name} · 버전 없음`, 사용 중지면 ` · 사용 중지`; 활성이면 `새 버전`·`사용 중지` 버튼; `펼치기`로 `GET /measurement-templates/{id}` 읽어 버전별 항목 이름을 `ol[aria-label="버전 {n} 항목"]`에 표시 | 생성: `새 측정 템플릿 이름` + `측정 템플릿 만들기`. `새 버전` → 인라인 `section[aria-label="새 측정 템플릿 버전"]`: 최신 버전 항목을 초기값으로 채운 `ol[aria-label="템플릿 항목"]`(행마다 `위로`·`아래로`·`제거`) + `ItemPicker` + `버전 저장`·`취소`. 저장 성공 시 목록 다시 읽기 |

`ItemPicker.tsx` — `input[aria-label="항목 검색"]` + `ul[role="listbox"][aria-label="항목 제안"]`. 입력 1자 이상이면 200 ms 디바운스로 `GET /measurement-items?q=`. 제안 행(`role="option"`)을 누르면 `onPick(item)`. 결과가 없거나 정확히 같은 키가 없으면 마지막 행 `"{입력}" 새 항목 만들기` → 접힌 소형 생성 폼(단위·종류·등급 선택지) → `POST /measurement-items` 뒤 바로 `onPick`. 이미 템플릿 항목에 들어 있는 항목은 제안에서 `(추가됨)`으로 표시하고 비활성. 사용 중지 항목은 제안하지 않는다(기본 `q` 조회는 `active`만).

### 6.3 중복 경고·제안

항목 생성 폼의 이름 입력에 디바운스로 같은 `GET /measurement-items?q=`를 부르고, 응답 중 `item.key === clientKey(name)`(2.1의 JS 식)인 항목이 있으면 `p[role="status"]`에 `같은 이름의 항목이 이미 있습니다: {name} ({unit})`를 보이고 `측정 항목 만들기`를 비활성화한다. 접두만 같으면(`key.startsWith(clientKey)`) 같은 `status`에 `비슷한 항목: 점도(25℃), 점도 60rpm` 식으로 최대 5개를 나열만 한다(버튼은 활성). 서버가 422를 돌려주면 그 문구를 `alert`에 그대로 보인다(서버가 최종 판정). **A-62(12장): "같은 항목" 판정은 이름과 단위가 모두 같을 때만** — 이름만 같고 단위가 다르면 막지 않고 `비슷한 항목`으로만 나열한다. 프론트가 서버 `key` 문자열과 직접 비교한다면 단위 입력값까지 같은 식으로 합쳐 비교하고, 그렇지 않으면 `clientKey(item.name) === clientKey(name) && clientKey(item.unit) === clientKey(unit)`로 비교한다.

### 6.4 권한 표시

`TemplatesPage`는 역할을 받지 않으므로 지금 노트 템플릿과 같이 **버튼은 항상 보이고** 403이면 `alert`에 서버 문구를 보인다(A-46 "UI 숨김은 보안이 아니다", 기존 화면과 동일). 선택(작음): `main.tsx`에서 `<TemplatesPage canWrite={rolesOf(caps).author} />`를 넘겨 Approver에게 쓰기 폼을 숨기기 — T28 완료 조건은 아니다.

## 7. 시험 계획 (AT-095 ~ AT-098, 다음 빈 번호)

| AT | 범위 | 내용 | 위치 |
|---|---|---|---|
| AT-095 | FR-028 | **측정 항목 마스터.** Author가 NUMBER(단위 필수)·GRADE(선택지 2개 이상) 항목을 만들고, `"점 도"`·`"ＶＩＳＣＯＳＩＴＹ"`처럼 공백·대소문자·전각만 다른 이름(**단위는 같음**)은 422와 기존 항목 이름·단위가 돌아온다. **같은 이름 `점도`에 단위 `cP`·`Gardner`·`초`는 세 항목으로 모두 201**(A-62). `q=점 도`·`q=viscosity` 검색이 정규화 키 접두로 같은 항목을 찾는다. `kind` 변경은 422, 종류에 맞지 않는 `grade_options`는 422. 만든 사람만 PATCH(다른 Author 403), 이관 항목(`created_by` NULL)은 Author 누구나 PATCH. Approver·REVIEW_ONLY는 열람만(403 `PERMISSION_DENIED`/`MODE_RESTRICTED`). 같은 요청키 재전송은 `replayed: true`, 다른 본문은 409 `IDEMPOTENCY_MISMATCH` | pytest `integration/test_measurement_items.py`, `security/test_measurements_permissions.py` |
| AT-096 | FR-028 | **측정 템플릿·불변 버전.** 템플릿 생성 → 버전 1(항목 2개, 순서) → 버전 2(순서 바꿈); 상세의 `versions[].items`가 `item_ids` 순서대로. 빈 목록·중복·없는 ID·사용 중지 항목은 422. 사용 중지 뒤 새 버전은 409이고 중지는 멱등. 다른 Author는 새 버전·중지 403, 만든 사람이 비활성화되면 아무도 못 고친다(A-58). `MeasurementTemplateVersion.save()`·`delete()`는 `PermissionError`. 감사기록 5종이 남는다 | pytest `integration/test_measurement_templates.py` |
| AT-097 | FR-028·NFR(구버전 호환) | **`metric_name` 이관·자동 연결.** `metric_name`이 `점도`·`점 도`(cP 2건·mPa·s 1건)·`경도`인 결과가 있을 때 `catalog/0004` forward가 ~~항목 2개(`점도` cP, `경도`)~~ **항목 3개(`점도` cP, `점도` mPa·s, `경도`)**를 `created_by` NULL로 만들고 모든 결과의 `item`을 (이름, 단위)대로 채운다(A-62; 한 번 더 실행해도 항목이 늘지 않음). 이관 뒤 `record_measurement`로 `"점 도"`·`cP`를 넣으면 기존 `점도` cP 항목에 연결되고, `"점도"`·`Gardner`(없는 단위)나 모르는 이름은 `item` NULL. `list_samples`에 `item_id`. `ops/restore/test_upgrade.sh`가 2A 뒤 "item 미연결 결과 0건"을 확인하고 통과 | pytest(마이그레이션 함수를 `apps` 레지스트리로 직접 호출), `test_upgrade.sh` |
| AT-098 | FR-028 | **화면.** 템플릿 화면의 `측정 템플릿` 영역에서 `점도`(cP, 숫자) 생성 → 이름에 ` 점 도 ` 입력(단위 `cP`) 시 `role="status"`에 "같은 이름의 항목이 이미 있습니다: 점도 (cP)"가 보이고 만들기 버튼이 비활성 → `외관`(등급, `우수, 양호, 불량`) 생성 → 측정 템플릿 `코팅 기본` 생성(`버전 없음`) → `새 버전`에서 `항목 검색`에 `점`을 치면 제안 목록에 `점도`가 뜨고 선택, `외관` 선택, `버전 저장` → `코팅 기본 · 버전 1` → 다시 `새 버전`에서 `아래로`로 순서를 바꾸고 저장 → `버전 2`, 펼치면 `버전 2 항목` 순서가 외관·점도 → `사용 중지` → ` · 사용 중지`, `새 버전` 버튼 없음 | e2e `measurement-templates.spec.ts`(E2E_USER = Manager+Author) |

기존 시험 영향: `tests/integration/test_catalog.py`·`test_analytics.py`는 `metric_name` 자유 문자열을 그대로 쓰므로 **통과해야 한다**(연결만 추가). `security/test_release_guards.py::test_p1_action_codes_are_not_in_catalog`류가 `RULES` 키 목록을 고정하고 있으면 `measurements.manage`를 허용 목록에 더한다. `makemigrations --check` 변경 없음. 검증 명령: `(cd backend && .venv/Scripts/python -m pytest -q) && bash ops/restore/test_upgrade.sh && (cd frontend && npm run typecheck && npm run lint && npm run test:e2e)`. 가능하면 `ELN_TEST_PG=1`도(JSON 필드·UNIQUE 동작 확인).

추적표: `FR-028 → T28 → AT-095, AT-096, AT-097, AT-098`.

## 8. 문서 갱신 목록 (구현 뒤 같은 변경에서, 오케스트레이터 — 2026-11-11 적용)

| 문서 | 고칠 곳 |
|---|---|
| `docs/design/data-model.md` | §4.2 `MeasurementResult` 행에 `item_id`(nullable, T31에서 NOT NULL) 추가; 새 **§5.1 측정 항목·측정 템플릿**(2.2 표 요약, `Collection`에 묶지 않음, `created_by` NULL = 이관 항목); §11 색인에 `uniq_measurement_item_key` |
| `docs/design/api-and-permissions.md` | §2 규칙표에 `measurements.manage` 행(Author ∧ (새 항목 ∨ 만든 사람)); §4 끝점 표에 5.1·5.2 추가, `list_samples`의 `item_id`; 정책 버전 `2026-11-11.2` |
| `docs/design/architecture.md` | 모듈 표에 `measurements` 앱(catalog → measurements 단방향 FK) |
| `docs/decisions/decision-log.md` | 새 **D-33**(설계 제안): FK를 T28에서 nullable로 붙이고 이관을 한 번에 끝냄(2.3), 정규화 키는 NFKC·소문자·공백 제거이며 ~~단위 제외~~(A-62로 단위 포함), 이관 항목 `created_by` NULL은 Author 누구나 수정, 버전은 항목 ID 참조(스냅샷 아님). 새 **O-26**(10장 ①, → A-62로 확정). A-50 비고에 "T28 구현(날짜)" |
| `docs/plans/sketch-pages-plan.md` | §4 T28 행에 "구현(날짜), [T28 명세]" 링크; §2 표의 "측정 항목 이름 통일" 빠진 것 → 해소 |
| `docs/plans/implementation-plan.md` | §"T28~T35" 아래 **T28 작업 기록**(시험 수·커밋·이 문서 링크), "T35 외에는 아직 구현하지 않았다" 문장 수정 |
| `docs/plans/traceability.md` | FR-028 행 `착수 때 추가` → `AT-095~AT-098` |
| `docs/testing/acceptance-and-operations.md` | §2 표에 AT-095~AT-098 행(상태 `미실행`) |
| `docs/product/prd.md` | FR-028 비고에 T28 구현·이 문서 링크 |
| `CHANGELOG.md` | 날짜 항목: 측정 항목 마스터·측정 템플릿, `catalog/0004` 데이터 이관(되돌림 시 항목은 남음), `POST /measurements` 자동 연결, 템플릿 화면의 새 영역 |
| `CLAUDE.md` | 첫 단락 "T28~T34는 아직" → "T28 완료(날짜), T29~T34는 아직" |

## 9. 위험 요소

| 위험 | 대응 |
|---|---|
| 정규화 키가 너무 느슨/엄격해 다른 항목이 합쳐지거나(예: `pH`·`PH`) 같은 항목이 갈라짐 | 키는 공백·대소문자·전각만 흡수한다(기호·괄호는 보존). 이관 결과는 pytest로 합성 데이터에서 확인하고, 실제 데이터 이관 전 Manager가 `GET /measurement-items`로 목록을 검토한다. 잘못 합쳐진 항목은 이름을 바꾸거나 사용 중지 후 새로 만든다. A-62 뒤에는 단위 표기 차이(`cP`·`cp`·`mPa·s`·`mPa.s`)도 항목을 가르므로 이관 뒤 단위 정리가 추가로 필요할 수 있다(12장) |
| 항목 이름 수정이 과거 버전·결과 표시를 바꿈(스냅샷 아님) | 감사기록 `measurement_item.updated`에 전·후 이름을 남긴다. T31에서 결과 스냅샷이 필요하면 `MeasurementResult.metric_name`을 그 용도로 남길 수 있다(10장 ②) |
| GRADE 항목은 만들 수 있지만 T31 전까지 등급 값을 `MEASURED`로 저장할 수 없다(CHECK `measurement_value_status`). Gardner `Z6`·`G~H` 같은 **글자 값**도 지금은 넣을 수 없다 | 이번 작업에서는 결과 입력 계약을 바꾸지 않으므로 충돌 없음. T31이 항목 종류 **TEXT**를 더하고(A-64, 2026-11-11 확정) CHECK를 "NUMBER면 `value_decimal`, GRADE·TEXT면 `value_text`"로 바꾼다(기획안 §3.4). 이 문서는 적기만 한다. **T31 구현(2026-11-11)**: 등급·글자 값 저장 가능, CHECK는 A-81에 맞춰 "MEASURED → `value_text` 있음, NOT_MEASURED·INVALID → decimal 없음"(T31 명세 2.2) |
| `created_by` 보유자가 퇴사하면 그 템플릿은 고정된다(A-58) | 결정대로. 화면에는 "만든 사람: {표시명}"을 보여 새로 만들 판단을 돕는다(선택) |
| JSON `item_ids`는 DB 수준 참조 무결성이 없다 | 항목은 삭제가 금지(`delete()` 예외, FK PROTECT 없음에 유의)되어 ID가 사라지지 않는다. 상세 조회에서 없는 ID를 만나면 건너뛰지 않고 `{"id":…, "name": "(삭제된 항목)"}`로 표시해 숨기지 않는다 |
| 시험용 `pgserver`를 이 PC에서 못 돌리면 PostgreSQL에서 JSON·UNIQUE 동작이 미검증 | T35와 같은 제약. 작업 기록에 SQLite 결과만 적고 PG 미실행을 명시한다 |

## 10. 결정이 더 필요한 점 (임시 기준)

| # | 질문 | 임시 기준(T28에 적용) | 언제 |
|---|---|---|---|
| ① | 정규화 키의 유일성에 **단위를 포함**할지(같은 "점도"를 cP·mPa·s 두 항목으로 둘 수 있게) | ~~포함하지 않는다. 항목 하나에 단위 하나이며, 단위가 다른 같은 성질은 `점도(mPa·s)`처럼 이름으로 구분한다. 이관에서 단위가 섞이면 다수 단위를 택한다(2.4). 비교 표(T33)에서 단위 혼재 경고가 필요 없어진다~~ → **O-26 → 확정 A-62(2026-11-11): 포함한다.** 단위가 다르면 다른 항목. 12장 | 확정됨 |
| ② | 항목 **이름·등급 선택지 수정**을 어디까지 허용할지(과거 버전·결과의 표시가 바뀜, 선택지를 지우면 과거 값과 어긋남) | 이름·단위·선택지 교체 모두 허용하되 감사기록에 전·후를 남긴다. 선택지에서 빠진 값을 가진 과거 결과는 그대로 둔다(T31은 새 값만 검사). 금지가 필요하면 PATCH 검증 한 줄만 추가한다 → D-33 ⑤ | T31 착수 전 |
| ③ | 템플릿 **이름 유일성**과 **복사**(A-58 "복사하거나 새로 만든다") | 유일성 없음, 복사 끝점 없음. 새 템플릿을 만들고 `ItemPicker`에서 같은 항목을 고른다(항목이 공통이므로 비용이 작다). 복사가 자주 필요하면 `POST /measurement-templates/{id}/copy`를 T31에서 → D-33 ⑤ | 운영 뒤 |
| ④ | 항목 목록 **페이징** | 없음(연구실 규모 수십~수백 개 가정). 1,000개를 넘기면 `q` 필수 + 50건 제한으로 바꾼다 → D-33 ⑤ | 측정 뒤 |

## 11. 구현 편차 (2026-11-11, 명세와 다르게 구현한 점)

| 항목 | 명세(5장·3장) | 실제 구현 | 영향·이유 |
|---|---|---|---|
| 항목 생성의 **중복 키 검사 위치** | 5.1: 중복 키는 422(요청키 처리와 별개로 읽힘) | 중복 검사를 `run_once(actor, "measurement_items.create", …)`의 `apply` **안에서** 수행한다. 그래서 **같은 요청키·같은 본문을 다시 보내면** 두 번째 요청은 중복 검사에 걸리지 않고 첫 결과를 재생(`replayed: true`, 201과 같은 `{id}`)한다. 다른 사람이 그 사이 같은 키의 항목을 만들었어도 재생 결과가 우선한다. 다른 본문은 409 `IDEMPOTENCY_MISMATCH`, 새 요청키로 같은 이름을 보내면 422 | 응답 유실 뒤 재시도가 422로 보이지 않게 하려는 선택(T08 `run_once` 원칙 "같은 키·같은 내용이면 저장된 결과 재사용"과 일치). AT-095의 "같은 요청키 재전송은 `replayed: true`"가 이 동작이다. API 문서 §4에 반영 |
| 감사기록 `measurement_item.updated`의 **전·후 요약 저장 위치** | 3장: `before_ref`/`after_ref`에 바뀐 필드 요약 | 바뀐 필드의 `필드:전→후` 요약(예: `name:점도→점도(25℃)`, 여러 필드는 구분자로 이어 붙임)을 **`before_ref` 한 칸**에 저장한다. `after_ref`는 항목 ID 참조 등 기존 `append_event` 관례대로 | `AuditEvent` 스키마(`before_ref`·`after_ref` 문자열 참조 칸)를 바꾸지 않고 전·후를 한 번에 읽히게 한 것. 변경 이력 화면은 `before_ref` 문자열을 그대로 보이면 된다. API 문서 §9에 반영 |

그 밖(모델·끝점·검증 문구·권한 규칙·마이그레이션·프론트 접근 가능한 이름)은 명세대로다. 시험 결과·커밋은 [구현 계획](../plans/implementation-plan.md)의 T28 작업 기록.

## 12. 결정 반영 (2026-11-11, A-62 "단위가 다르면 다른 항목") — PR #11에서 구현 중

프로젝트 책임자가 O-26을 임시 기준과 **반대로** 확정했다: 점도를 Gardner·cP·잔컵(초)으로 재면 세 항목이다. 출시 전이고 `measurements/0001`·`catalog/0004`가 아직 운영 DB에 적용되지 않았으므로 PR #11(T28 브랜치) 안에서 제자리 수정한다(새 마이그레이션을 더하지 않는다). 아래가 2.1·2.4·2.5·5.1·6.3·7장보다 우선한다.

| 항목 | 2.1~7장(단위 제외) | 이번 결정 뒤 |
|---|---|---|
| 중복 판정 키 | `key = norm_key(name)` | **`key` = 정규화한 이름 + 정규화한 단위**(둘 다 `norm_key` 식: NFKC → 소문자 → 공백 제거). 구분자·저장 모양(한 열에 합치기 또는 `UNIQUE(key, unit_key)`)은 구현이 정한다 — 계약은 "이름·단위가 모두 같을 때만 중복" 하나다. 빈 단위(GRADE)는 빈 문자열로 정규화해 "단위 없음"끼리 비교 |
| 생성·수정 검증 | 이름 변경 시 키 재계산, 중복 422 | 이름 **또는 단위** 변경 시 키 재계산. 같은 이름·다른 단위는 201/200(별개 항목). 422 문구는 기존 항목의 이름·단위를 함께 보인다(문구는 구현을 따름) |
| `catalog/0004` 이관 | 이름 키로 묶고 단위는 다수결 | **(이름 키, 단위 키)로 묶어** 묶음마다 항목 하나. 항목 `name`은 묶음 안 최다 원문(동률 사전순), `unit`은 묶음 안 최다 원문 표기(같은 단위 키 안에서 `cP`/`cp` 중 하나). 단위 다수결·탈락은 없다 |
| `record_measurement` 자동 연결 | 이름 키가 같은 항목 | **이름·단위 키가 모두 같은** 항목. 이름만 같고 단위가 다르면 `item` NULL(T31이 `item_id` 입력을 받으면 이 자동 매칭은 보조 수단이 된다) |
| `GET /measurement-items?q=` | 이름 키 접두·이름 포함 | 그대로(이름으로 찾는다). 같은 이름의 항목이 단위별로 여럿 나오므로 제안·목록은 항상 `{name} ({unit 또는 '단위 없음'})`로 구분해 보인다 |
| 프론트 6.3 중복 경고 | `item.key === clientKey(name)` | 이름·단위가 모두 같은 항목만 "같은 이름의 항목" 경고 + 버튼 비활성. 이름만 같으면 `비슷한 항목`으로 나열만 한다. 단위 입력이 바뀌어도 다시 비교한다 |
| 시험 | AT-095·AT-097(7장 원문) | 7장 표의 취소선·굵은 글씨대로: 같은 이름·세 단위 = 항목 3개 201, 이관 예제는 항목 3개(`점도` cP·`점도` mPa·s·`경도`), 자동 연결은 단위까지 맞아야 함. `norm_key` 단위 시험은 그대로 |
| T33 비교 표 | 단위 혼재 경고 필요 없음(항목당 단위 하나) | 결론 같음(항목이 단위별로 갈라져 있으므로 열마다 단위가 하나). 열 머리글에 단위를 함께 보여야 `점도 (cP)`와 `점도 (Gardner)`를 구분한다 |

**추가 위험.** 단위 표기가 흔들리면(`cP`/`cp`/`mPa·s`/`mPa.s`) 소문자·공백 정규화로 못 합치는 쌍(`mPa·s`와 `mPa.s`)은 다른 항목이 된다. 이관 뒤 Manager가 목록에서 단위를 정리(PATCH `unit`, 키 재계산)하거나 사용 중지 후 결과를 T31에서 다시 연결한다. 단위 동의어 사전은 두지 않는다(범위 밖, 필요하면 T33 뒤 판단).

**같은 날 결정 A-64(측정 항목 종류 TEXT).** Gardner `Z6`·`G~H`처럼 고정 선택지가 아닌 글자 값을 위해 항목 종류 **TEXT**를 더한다. **T31에서** `measurement_item_kind` CHECK에 `TEXT`를 추가하고 결과 CHECK를 "NUMBER → `value_decimal`, GRADE·TEXT → `value_text`"로 바꾼다. TEXT 항목은 `unit` 선택(빈 문자열 허용), `grade_options` 비움. T28 코드·이 PR에서는 바꾸지 않는다. 기획안 계획 §3 4번·§4 T31 행에 반영.
