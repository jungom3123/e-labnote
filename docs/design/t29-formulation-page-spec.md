# T29 배합 페이지 보강 구현 명세

> 설계 제안 · 갱신: 2026-11-11 · 관련: [기획안 구현 계획 §1 배합·§2·§4 T29·§5·§6 결정-4](../plans/sketch-pages-plan.md), [결정 기록 A-18·A-22·A-26·A-27·A-49·A-52·A-57·A-58·A-61·A-63·A-65~A-69·D-18·D-23·D-26·D-29·D-35](../decisions/decision-log.md), [T35 권한 최소화 명세 §3](t35-minimal-permissions-spec.md), [T28 명세 §0·§5(선례)](t28-measurement-items-spec.md), [데이터 모델 §4](data-model.md), [API·권한 §2·§6](api-and-permissions.md), [추적표](../plans/traceability.md)

백엔드와 프론트엔드가 **병렬로** 작업하기 위한 작업 지시서다. 둘 사이의 계약은 5장(API 계약)이며, 프론트는 5장의 JSON을 Playwright `route`로 스텁해 먼저 만들 수 있다. 확정 결정(A-49 번호 분리·형식 3 신규 선택 금지, A-63 새 배합번호 `약어-일련번호`, A-52·A-57·A-61 권한, A-58 퇴사자 자료)을 코드 단위로 옮긴 것이고, 결정에 포함되지 않은 세부(자릿수·형식 3 프로젝트의 새 행·역할 표기·배합표 이름 수정)는 9장에 임시 기준과 함께 적었다. 이 문서의 구현 모델은 결정 기록에 **D-34(설계 제안)**로 올린다(8장).

## 0. 작업 분담과 파일 범위

| 담당 | 건드리는 범위 | 건드리지 않는 범위 |
|---|---|---|
| 백엔드 | `backend/apps/catalog/models.py`(`Collection` 필드 2개·제약 1개 삭제, `Formulation.save` seq 범위 1줄), `backend/apps/catalog/migrations/0005_formulation_tables.py`(새 파일), `backend/apps/catalog/numbering.py`(형식 `PROJECT_SERIAL`, `issue_format`, 표 단위 발급·복사), `backend/apps/catalog/services.py`(`list_materials` 검색어, `formulation_owner`, `create_formulation_version` 소유자 1줄), `backend/apps/catalog/api.py`(`/materials` 뷰 1개), `backend/apps/imports/table.py`(표 목록·생성, 표 단위 열·단위·행·붙여넣기, 원료 열, `save_row` 소유자 검사), `backend/apps/imports/api.py`(경로), `backend/apps/imports/insert.py`(기본 표 선택 1줄), `backend/apps/projects/services.py`(`validate_format` 호출 2곳), `backend/apps/authorization/policy.py`(`_collection_rule` 1줄·`POLICY_VERSION`), `backend/tests/integration/test_formulation_numbers.py`(보강), `backend/tests/integration/test_formulation_tables.py`(새 파일), `backend/tests/security/test_formulation_permissions.py`(새 파일), `ops/restore/test_upgrade.sh`(확인 1줄) | `apps/catalog/models.py`의 `Material`·`FormulationVersion`·`FormulationComponent` 스키마(변경 없음), `apps/notes/**`·`apps/imports/insert.py`의 삽입 대화상자 계약(기본 표만, T32에서 교체), `Experiment`·`ExecutionRecord`(T30), `Collection` 삭제·`scope` 정리(A-56, T32·T33, D-29) |
| 프론트엔드 | `frontend/src/features/formulation-table/api.ts`, `frontend/src/features/formulation-table/FormulationTablePage.tsx`, **새 파일** `frontend/src/features/formulation-table/MaterialCombobox.tsx`, `frontend/src/features/projects/api.ts`(`FormulationFormat`·라벨), `frontend/src/features/projects/ProjectsPage.tsx`(`FormatSelect` 선택지), **새 파일** `frontend/tests/e2e/formulation-page.spec.ts`, `frontend/tests/e2e/import-wizard.spec.ts`(행 (+) 문구가 바뀌면 한 줄) | `features/daily-notes/**`(배합표에서 불러오기 대화상자는 기본 표 그대로), `features/catalog/**`(원료 등록 폼은 그대로), `features/home/registry.ts`(런처 타일 추가 없음), 끌어다 놓기(T34) |
| 공통(마지막에 한 사람) | 8장 문서 갱신, `CHANGELOG.md` | — |

두 작업이 만나는 지점은 e2e 실행 하나뿐이다.

## 1. 목표·범위·범위 밖

**목표.** 배합표(SC-12)를 기획안의 배합 페이지로 보강한다. ① 열 추가는 **원료 마스터에서 고르고** 열에 `material_id`를 저장해 배합 버전 → 원료 출처 연결(`FormulationComponent.material`)이 실제로 채워지게 한다. ② 마지막 빈 행에 값을 넣으면 **행 생성과 번호 발급이 한 번에** 된다(새 형식 `약어-일련번호`, A-63). ③ 행 **복사**로 같은 값의 새 배합(새 번호·버전 1)을 만든다. ④ 프로젝트에 **배합표 여러 개**(이름 + 역할 예: 상도·하도)를 둔다. ⑤ 형식 3은 새로 고를 수 없다(A-49).

**범위(T29).** 위 ①~⑤, 원료 검색 API, 배합표 목록·생성 API, 표 단위 끝점, 소유자(만든 사람) 검사, 마이그레이션 `catalog/0005`, 시험·문서.

**범위 밖 — 뒤 작업.** 실험 페이지와 실험 ↔ 배합 연결·번호 직접 입력 자동완성(**T30**), 실험 결과 표(**T31**), 보고서 편집 화면과 "배합표에서 불러오기" 대화상자의 다중 표 지원(**T32**), `Collection` 삭제·`scope` 정리·배합표 삭제(**T32·T33**, A-56·D-29), 끌어다 놓기·탭·분할(**T34** — 구현 2026-11-11, [T34 명세](t34-workspace-tabs-spec.md)), 원료 등록 UI 변경(원료는 지금처럼 `실험·원료` 화면에서 등록), ~~배합표 이름·역할 수정·삭제 끝점(9장 O-29)~~ (2026-11-11 A-67: 이름·역할 수정은 범위 안, 삭제는 두지 않음 — 11장), 형식 1·2 프로젝트를 새 형식으로 바꾸는 이관(규칙 1: 기존 번호 유지, 바꾸지 않는다). 미구현 기능의 메뉴·API는 만들지 않는다.

## 2. 데이터 모델·마이그레이션

`Collection`은 A-56으로 삭제 예정이지만 T32·T33 전까지 배합표의 그릇이다. **최소로만 건드린다**: 필드 2개 추가·제약 1개 삭제. 새 테이블·새 FK는 만들지 않는다.

### 2.1 변경

| 모델 | 변경 | 규칙 |
|---|---|---|
| `Collection` | `one_formulation_table` UniqueConstraint **삭제** | 프로젝트당 배합표 여러 개 |
| `Collection.table_role` | **추가** Char(50, blank, 기본 `""`) | 역할 표기(상도·하도 등 자유 글자). 번호에는 넣지 않는다(9장 O-28) |
| `Collection.table_position` | **추가** Int(기본 `1`) | 프로젝트 안 표 순서. **기본 표 = `table_position`이 가장 작은 표**(동률이면 `name`). 새 표는 그 프로젝트 최대값 + 1. 기존 단일 표는 기본값 1 |
| `Collection.table_columns[]` | 원소에 **`material_id`**(UUID 문자열 또는 없음) 추가 | JSON이라 스키마 변경 없음. 기존 열은 키가 없고 코드는 `col.get("material_id")`로 읽는다. 원료 열은 `kind="NUMBER"` 고정, `name`은 추가 시점의 원료 이름 스냅샷(9장 O-30) |
| `Formulation.save()` | `seq` 범위를 **프로젝트의 모든 배합표**로 | `collection.project_id`가 있고 `is_formulation_table`이면 `Formulation.objects.filter(collection__project_id=…, collection__is_formulation_table=True)`의 최대 + 1, 아니면 지금처럼 묶음 범위. 프로젝트에 표가 하나뿐이던 기존 데이터는 값이 같다. 표 안 정렬(`order_by("seq")`)은 그대로 단조 증가 |
| 배합번호 유일성 | DB 제약은 묶음 범위 그대로(`uniq_formulation_code`·`uniq_formulation_code_key`). **프로젝트 범위 유일**은 서비스가 `Project` 행 잠금(`select_for_update`) 안에서 검사 | 모든 표 쓰기(발급·복사·붙여넣기)가 이미 프로젝트 잠금 안에서 돌므로 경쟁 없이 검사된다. `register_legacy_code(project_id, code, table)`가 `Formulation.objects.filter(collection__project_id=…, collection__is_formulation_table=True, code_key=code_key(code)).exists()`면 422. 비정규화 `project` 열을 두지 않는 이유: `Collection` 정리(T32·T33) 때 모델이 바뀌므로 그때 DB 제약으로 올린다 |
| `FormulationComponent.material` | 스키마 변경 없음. `_components()`가 열의 `material_id`를 넣는다 | 원료 열 값은 `material` FK가 채워진 구성 행이 되고, 이름만 있는 열은 지금처럼 `material=NULL`·`display_text=열 이름` |
| `Project.formulation_format` | 스키마 변경 없음. 값 `PROJECT_SERIAL` 추가, `PROJECT_EXP`는 **기존 값만** 유효 | `validate_format(fmt, choosing=True)`가 `PROJECT_EXP`를 422로 거부. DB에 이미 있는 `PROJECT_EXP`는 그대로 읽는다(3장) |

### 2.2 마이그레이션 `catalog/0005_formulation_tables.py`

의존 `("catalog", "0004_measurement_item_fk")`. 순서대로 ① `RemoveConstraint("one_formulation_table")` ② `AddField Collection.table_role` ③ `AddField Collection.table_position`. 데이터 이관 없음(기본값으로 충분). 되돌림은 자동(표가 둘 이상인 프로젝트가 있으면 제약 복원이 실패하므로 그 경우는 되돌리지 않는다 — 미출시라 허용).

`ops/restore/test_upgrade.sh` 2A 단계의 측정 결과 확인 다음 줄에 추가:

```
new shell -c "from apps.catalog.models import Collection as C; bad = C.objects.filter(is_formulation_table=True).exclude(table_position=1, table_role='').count(); raise SystemExit(0 if bad == 0 else f'FAIL: 0005 적용 뒤 기존 배합표 기본값이 다르다 {bad}건')"
```

구버전 시드(`seed_synthetic`)에는 배합표가 없어 지금은 공허하게 통과한다. 기존 단일 표·기존 번호가 그대로 읽히는지는 pytest(7장 AT-100)가 F 형식 프로젝트로 검증한다.

### 2.3 구버전 데이터 호환

- 형식 1·2(`# 21`·`F1`) 프로젝트: 형식·기존 번호·다음 번호 규칙 모두 그대로(규칙 1, A-27·D-23). 새 기능(원료 열·빈 행·복사·표 추가)은 형식과 무관하게 쓴다.
- 형식 3(`PAM-T260401-11`) 프로젝트: 기존 번호는 그대로 읽히고 붙여넣기 인식(`parse("PROJECT_EXP", …)`)도 그대로. 새 행 번호는 3장.
- 형식 없음(`NULL`) 프로젝트: 지금은 행 (+)가 422("형식을 먼저 정하세요")인데, 이제 **형식을 고르지 않아도** `약어-일련번호`로 발급한다(3장). 저장하지 않고 발급 시점에 해석한다.
- 기존 단일 배합표: `table_position=1`·`table_role=""`이 되어 기본 표가 된다. `GET /projects/{id}/formulation-table`·노트 삽입은 기본 표를 쓰므로 기존 화면·e2e(`import-wizard.spec.ts`)가 그대로 돈다.

## 3. 번호 발급 규칙

### 3.1 형식 표

| 코드 | 모양 | 선택 | 발급 | 비고 |
|---|---|---|---|---|
| `HASH` | `# 21` | 가능 | 가능 | 형식 1(A-22) |
| `F` | `F1` | 가능 | 가능 | 형식 2(A-22) |
| `PROJECT_SERIAL` | `PAM-011` | 가능(**기본**) | 가능 | **새 형식(A-63)**. `약어` = `Project.code`(공백 제거, D-18), 구분자 `-`, 일련번호 자릿수 기본 **3**(9장 O-27) |
| `PROJECT_EXP` | `PAM-T260401-11` | **불가**(422) | **불가** | 형식 3(A-22·A-26). 읽기·붙여넣기 인식용으로만 남는다(A-49) |

`numbering.py` 변경: `FORMATS["PROJECT_SERIAL"] = "약어-일련번호"`, `DEFAULT_WIDTH["PROJECT_SERIAL"] = 3`. `parse("PROJECT_SERIAL", code, c)`: `re.fullmatch(re.escape(code_key(project_code)) + r"-(\d+)", code_key(c), re.IGNORECASE)` → `("", int, len)`. 형식 3 번호(`PAM-T260401-11`)는 가운데 토막 때문에 이 식에 맞지 않으므로 섞여도 오인식하지 않는다. `render("PROJECT_SERIAL", code, "", 11, 3)` → `PAM-011`.

```python
def validate_format(fmt, choosing=True) -> str:
    """choosing=True는 프로젝트 생성·수정에서 고르는 경우. 형식 3은 새로 고를 수 없다(A-49)."""
    allowed = {"HASH", "F", "PROJECT_SERIAL"} | (set() if choosing else {"PROJECT_EXP"})
    if fmt not in allowed:
        raise ValidationFailedError(fields={"formulation_format": "HASH·F·PROJECT_SERIAL 중 하나를 고르세요(형식 3은 새로 고를 수 없습니다)."})
    return fmt

def issue_format(project) -> str:
    """발급에 쓰는 형식. 형식 없음·형식 3 프로젝트는 새 형식으로 발급한다(A-49·A-63). 저장하지 않는다."""
    return project.formulation_format if project.formulation_format in ("HASH", "F", "PROJECT_SERIAL") else "PROJECT_SERIAL"
```

`projects/services.py`는 생성·수정에서 `validate_format(fmt)`(choosing)만 부른다. 형식 변경 금지(`has_numbers`)는 그대로이며, `has_numbers`는 이미 프로젝트의 모든 배합표를 본다. `GET /projects/{id}`·`GET …/formulation-table*`의 `format`은 **저장값**이 아니라 `issue_format(project)`를 돌려준다(프론트가 "형식 없음" 분기를 지울 수 있게). 프로젝트 상세의 저장값은 `GET /projects/{id}`에 `formulation_format_stored`로 함께 준다(프로젝트 화면이 형식 3 프로젝트를 읽기 전용으로 보여 주기 위해).

### 3.2 발급 범위와 다음 번호

> **2026-11-11 대체(A-65):** 코드가 있는 새 배합표는 **범위 = 그 표**, 번호 `{약어}-{표코드}-{NNN}`(11장). 아래 프로젝트 범위 규칙은 코드가 없는 기존 기본 배합표에만 남는다.

~~**범위 = 프로젝트**(표가 아님).~~ 근거(기존 기본 배합표에만 해당): ① 기획안 계획 §5 "배합은 프로젝트 안에서 이어지는 번호" ② T30의 실험 ↔ 배합 연결은 번호 직접 입력(`15, 16`, 자동완성)이므로 같은 프로젝트의 상도 `PAM-011`과 하도 `PAM-011`이 공존하면 번호가 배합을 가리키지 못한다 ③ 노트 본문·보고서에 적힌 배합번호가 프로젝트 안에서 유일해야 출처 추적이 된다. 표는 **보는 단위**이고 번호는 **프로젝트 단위**다.

```python
def project_codes(project) -> list[str]:
    """프로젝트의 모든 배합표 행을 seq 순(= 프로젝트 안 발급 순)으로."""
    return list(Formulation.objects.filter(collection__project=project, collection__is_formulation_table=True)
                .order_by("seq").values_list("code", flat=True))

def next_serial(fmt, project_code, codes, experiment, requested, extra_used=frozenset()) -> tuple:
    # 기존 함수에 extra_used 하나 추가. used |= extra_used, last가 없고 extra_used가 있으면 max(extra_used)+1부터.
```

| 프로젝트 저장 형식 | 새 행 번호 | '이전 일련번호'(A-27·D-23) | 자릿수 |
|---|---|---|---|
| `HASH` / `F` | 같은 형식 | 프로젝트 모든 표를 seq 순으로 봤을 때 **형식에 맞는 마지막 행** + 1, 이미 쓴 값은 건너뜀 | 마지막 행 자릿수, 없으면 1 |
| `PROJECT_SERIAL` / `NULL` | `약어-NNN` | 위와 같음(형식 `PROJECT_SERIAL`로 해석) | 마지막 행 자릿수, 없으면 **3** |
| `PROJECT_EXP`(기존) | `약어-NNN` | `PROJECT_SERIAL`로 해석한 마지막 행 + 1. 그런 행이 아직 없으면 **기존 형식 3 번호의 일련번호 최댓값 + 1**(`extra_used`), 형식 3 일련번호와 겹치는 값은 건너뜀 | `PROJECT_SERIAL` 행 자릿수, 없으면 3 |

예: 형식 3 프로젝트 `PAM`에 `PAM-T260401-11`·`PAM-T260402-01`이 있으면 새 행은 `PAM-012`(11 다음, 두 자리 `01`은 '쓴 값'으로만 작용). 이후 `PAM-013`. 임의 일련번호(`serial`) 입력은 지금처럼 허용하고 이미 쓴 값이면 422(A-27). 동시 발급은 `Project` 행 잠금으로 직렬화(기존 AT-078 방식).

### 3.3 발급과 함께 하는 일(한 트랜잭션)

`issue_formulation(actor, table_id, data, meta)`(표 단위로 바뀜) 안에서, 프로젝트 잠금 → 번호 계산 → 프로젝트 범위 중복 검사 → `Formulation` 생성 → (`cells`가 있으면) 버전 1 생성 → 감사기록. 세 경우를 한 끝점이 처리한다(5.4).

| 요청 | 하는 일 | 감사기록 |
|---|---|---|
| 본문 없음 / `serial`만 | 번호만 있는 행(버전 없음, 지금의 행 (+)) | `formulation.issued`(`after_ref`=번호) |
| `cells`(+`remark`) | 번호 + **버전 1**(`STRUCTURED`, `frozen_metadata.source={"form": True}`) | `formulation.issued` + `formulation.version_created` |
| `copy_from`=같은 표의 배합 ID | 번호 + 버전 1 = 원본 **최신 버전**의 `cells`·`remark`·`unit` 복사, `frozen_metadata.source={"copied_from": <원본 version_id>}`. 원본은 바뀌지 않는다 | `formulation.issued`(`before_ref`=원본 번호, `after_ref`=새 번호) + `formulation.version_created` |

복사 원본이 다른 표면 422(열 ID가 다르다). 원본에 버전이 없으면(번호만) 422 "복사할 값이 없습니다". ~~복사한 행의 소유자는 **복사한 사람**(`formulation.issued` 행위자, 4장·A-58 "Author가 복사하거나 새로 만든다").~~ (2026-11-11 A-66: 소유는 표 단위라 행 복사는 표 소유자만 하고, 남의 배합을 쓰려면 **표를 복사**한다 — 11장)

## 4. 규칙표

기존 action만 쓴다. 새 action은 없다. `authorization/policy.py` 변경은 `_collection_rule`의 project 가지 1줄과 `POLICY_VERSION = "2026-11-11.3"`.

```python
def _collection_rule(r, t, o, u):
    """PROJECT 범위 묶음(target=project)은 Author ∧ (소유자 없음 ∨ 본인). 그 밖은 새로 만들면 누구나·고치면 만든 사람만."""
    return _author_creator_or_new(r, t, o, u) if t.resource_type == "project" else _creator_or_any(r, t, o, u)
```

지금은 project 가지가 `r.author`만 보고 `owner_id`를 무시해 다른 Author가 남의 배합표 행에 새 버전을 넣을 수 있다(A-52 "수정은 만든 사람만" 위반). 호출부 중 `owner_id`를 넘기는 곳만 영향을 받고(`create_formulation_version`, 새 `save_row`), 넘기지 않는 곳(열·단위·표 생성)은 `o is None`이라 Author 판정 그대로다.

| 동작 | action · target · owner_id | 판정 | 호출부 |
|---|---|---|---|
| 표 조회·표 목록·행 최신값 | `notes.read` · project | LOGIN | `get_table`·`list_tables` |
| 원료 검색 `GET /materials?q=` | `catalog.read` · SYSTEM | LOGIN | `list_materials` |
| 배합표 만들기 | `notes.create` · project | AUTHOR(프로젝트 ACTIVE) | `create_table` → `_project_write` |
| 열 추가(원료·이름)·단위 | `notes.create` · project | AUTHOR | `add_column`·`set_unit` |
| 행 발급(번호만·값 포함·복사) | `notes.create` · project | AUTHOR | `issue_formulation` |
| 붙여넣기 미리보기·등록 | `notes.create` · project | AUTHOR | 기존 그대로 |
| 기존 행 저장(새 버전) | `catalog.manage` · project · **`formulation_owner(f)`** | AUTHOR ∧ (소유자 없음 ∨ 본인) | `save_row`(지금은 `_project_write`만) |
| `POST /formulations/{id}/versions` | `catalog.manage` · `_coll_target` · `formulation_owner(f)` | 위와 같음 | `create_formulation_version`(소유자 함수만 교체) |

```python
def formulation_owner(f: Formulation):
    """배합의 소유자 = 등록·발급 감사기록의 행위자(T35 creator_of). 기록이 없는 옛 행은 None(= Author 누구나)."""
    return creator_of("formulation.registered", f.id) or creator_of("formulation.issued", f.id)
```

> **2026-11-11 대체(A-66):** 위 `formulation_owner`(행별 소유자)와 아래 문단은 **배합표 소유자**(표를 만든 사람)로 바뀐다. 행·열·값·붙여넣기 모두 표 소유자만 — 11장·D-35 ③.

~~붙여넣기는 행마다 `formulation.registered`를 남기므로 붙여넣은 사람이 소유자다.~~ ~~번호만 발급한 행은 `formulation.issued`의 행위자가 소유자라 **발급한 사람만** 첫 버전을 넣는다(10장 ①, D-26의 "버전 없으면 누구나"를 배합에서는 쓰지 않는다).~~ 소유자가 비활성이면 아무도 못 고치고 복사한다(A-58). Approver는 `r.author`가 false라 모든 쓰기가 403 `PERMISSION_DENIED`(A-61). REVIEW_ONLY 세션은 기존 미들웨어가 403 `MODE_RESTRICTED`.

## 5. API 계약

공통: 응답 `{"data": …, "meta": {}}`. 쓰기는 요청키 헤더(기존 `newRequestKey()`·`command_meta`)를 받고 `run_once`로 멱등 처리한다 — 같은 키·같은 본문은 첫 결과 재생(`replayed`는 `mutation()` 응답에만 있음, 아래 끝점은 첫 응답 본문을 그대로 돌려준다), 같은 키·다른 본문은 409 `IDEMPOTENCY_MISMATCH`. 오류 코드: 401/403 `AUTHENTICATION_REQUIRED`·`PERMISSION_DENIED`·`MODE_RESTRICTED`, 404 `NOT_FOUND`, 409 `STATE_CONFLICT`, 422 `VALIDATION_FAILED`(`fields`).

### 5.1 배합표 목록·생성

```
GET  /projects/{pid}/formulation-tables                     notes.read
→ 200 {"data": [{"id": "uuid", "name": "PAM 배합표", "role": "", "position": 1, "unit": "g"},
                 {"id": "uuid", "name": "하도", "role": "하도", "position": 2, "unit": ""}]}
     position 오름차순. 표가 없으면 [].

POST /projects/{pid}/formulation-tables                     notes.create (Author), 프로젝트 ACTIVE
     {"name": "하도", "role": "하도"}        name 1~200자 필수, role 0~50자 선택(없으면 "")
→ 201 {"data": {"id": "uuid", "name": "하도", "role": "하도", "position": 2, "unit": ""}}
     422 {"name": "배합표 이름(200자 이내)을 입력하세요."} · {"role": "역할은 50자 이내입니다."}
     409 STATE_CONFLICT 프로젝트가 ACTIVE가 아님
     run_once("formulation_table.create", pid, meta, {"n": name, "r": role})
     감사기록 formulation_table.created (resource collection, after_ref=name)
     같은 이름의 표가 이미 있어도 막지 않는다(이름 유일성 없음, T28 템플릿과 같은 판단).
```

생성되는 `Collection`: `scope="PROJECT"`, `project=pid`, `is_formulation_table=True`, `table_columns=[]`, `table_unit=""`, `table_position=max+1`. 첫 표를 이 끝점으로 만들어도 되고, 기본 표가 없는 상태에서 `/projects/{pid}/formulation-table/*` 쓰기를 부르면 지금처럼 `formulation_table(project)`가 `{code} 배합표`(position 1)를 자동으로 만든다.

### 5.2 표 조회

```
GET /formulation-tables/{tid}                               notes.read
GET /projects/{pid}/formulation-table                       (기본 표. 표가 없으면 table_id null·빈 columns·rows)
→ 200 {"data": {
    "table_id": "uuid", "project_id": "uuid", "project_code": "PAM",
    "name": "PAM 배합표", "role": "", "position": 1,
    "format": "PROJECT_SERIAL",                 ← issue_format(project). null이 아니다
    "unit": "g",
    "columns": [{"id": "c1a2b3c4", "name": "아크릴 수지", "kind": "NUMBER", "material_id": "uuid"},
                {"id": "p3", "name": "첨가제 종류", "kind": "TEXT", "material_id": null}],
    "rows": [{"formulation_id": "uuid", "code": "PAM-011", "version_id": "uuid", "version_no": 2,
              "cells": {"c1a2b3c4": "16.449", "p3": "5% HNBR"}, "remark": "", "unit": "g",
              "owner_id": "uuid"}]              ← formulation_owner(f) = creator_of(registered → issued), 없으면 null. 표시용(저장 버튼 안내), 보안은 서버
  }}
     404 tid가 없거나 is_formulation_table=False
```

### 5.3 열 추가·단위

```
POST /formulation-tables/{tid}/columns                      notes.create (Author)
     {"material_id": "uuid"}                            → 원료 열: kind NUMBER, name = 원료 이름(스냅샷)
     {"name": "첨가제 종류", "kind": "TEXT"}            → 이름 열(지금과 같음). kind NUMBER도 허용(원료가 아닌 양, 예: 고형분)
→ 201 {"data": {"id": "c1a2b3c4", "name": "아크릴 수지", "kind": "NUMBER", "material_id": "uuid"}}
     422 {"material_id": "원료 열과 이름 열 중 하나만 보내세요."}        material_id와 name이 함께 옴
     422 {"material_id": "이미 이 배합표에 있는 원료입니다: 아크릴 수지"} 같은 표에 같은 material_id
     422 {"name": "열 이름(100자 이내)과 종류(숫자/글자)를 확인하세요."}  (기존)
     404 material_id 없음
     run_once("formulation_table.column", tid, meta, {"n": name, "k": kind, "m": material_id})
     감사기록 formulation_table.column_added (after_ref = 원료 코드 또는 열 이름)

PUT  /formulation-tables/{tid}/unit   {"unit": "%" | "g"}  → 200 {"data": {"unit": "g"}}   (기존 로직, 표 단위로)
```

`/projects/{pid}/formulation-table/columns`·`/unit`·`/rows`·`/paste-preview`·`/pastes`는 **기본 표**를 골라 같은 서비스로 보내는 얇은 별칭으로 남긴다(기존 e2e·노트 삽입 호환). 프론트의 배합 페이지는 `formulation-tables/{tid}` 경로만 쓴다.

### 5.4 행 발급(번호만 · 값 포함 · 복사)

```
POST /formulation-tables/{tid}/rows                         notes.create (Author), 프로젝트 ACTIVE
     {}                                                 번호만(지금의 행 (+))
     {"serial": 20}                                     임의 일련번호(A-27). 1 이상 정수
     {"cells": {"c1a2b3c4": "16.449", "p3": "5% HNBR"}, "remark": "건조 30분"}
                                                        빈 행에 값 입력. cells 검증은 save_row와 같은 함수(없는 열 422, 숫자 열 숫자 검사, `-`·빈값→"0", TEXT 300자)
     {"copy_from": "uuid"}                              같은 표의 배합 ID. 최신 버전 값을 복사
→ 201 {"data": {"formulation_id": "uuid", "code": "PAM-012", "version_id": "uuid" | null, "version_no": 1 | null}}
     422 {"cells": "배합표에 없는 열입니다."} · {"cells.<id>": "<열>: 숫자를 입력하세요."}
     422 {"unit": "단위(% / g)를 먼저 고르세요."}         숫자 열이 있는데 표 단위가 비어 있고 cells/copy_from이 옴
     422 {"copy_from": "원료 열과 값은 같은 배합표 안에서만 복사합니다."} · {"copy_from": "복사할 값이 없습니다(번호만 있는 배합)."}
     422 {"copy_from": "값 입력과 복사는 함께 보낼 수 없습니다."}
     422 {"serial": "이미 쓰인 일련번호입니다."} · {"code": "이미 있는 배합번호입니다: PAM-012"}(프로젝트 다른 표와 충돌)
     409 STATE_CONFLICT 프로젝트가 ACTIVE가 아님
     run_once("formulations.issue", tid, meta, {"s": serial, "c": cells, "r": remark, "cf": copy_from})
```

`experiment_code`·`work_date` 입력은 **받지 않는다**(형식 3 발급이 없어졌다, A-49). 보내도 무시하지 않고 422 `{"experiment_code": "실험번호는 실험 페이지에서 붙입니다(A-49)."}`로 알려 준다.

### 5.5 행 저장(기존 행에 새 버전) — 경로 유지

```
PUT /formulation-table/rows/{formulation_id}               catalog.manage · project · owner_id=formulation_owner(f)
    {"cells": {...}, "remark": "", "expected_version_no": 2}
→ 200 {"data": {"version_id": "uuid", "version_no": 3}}       (값이 같으면 기존 버전 그대로, 기존 동작)
    403 PERMISSION_DENIED 다른 Author(소유자 아님) · Approver
    409 STATE_CONFLICT expected_version_no 불일치
```

### 5.6 원료 검색

```
GET /materials?q=아크릴                                     catalog.read (LOGIN)
GET /materials?collection_id=uuid                          (기존 호출 유지, 실험·원료 화면)
GET /materials                                             둘 다 없으면 전체(code 순)
→ 200 {"data": [{"id": "uuid", "code": "AC-100", "name": "아크릴 수지", "supplier_name": "…", "grade": "", "aliases": ["acrylic"], "collection_id": "uuid"}]}
```

검색 규칙: `q`를 `norm_key`(T28, NFKC → 소문자 → 공백 제거)로 정규화해 `code`·`name`·`aliases[]`의 정규화 값에 **부분 일치**(`in`)하는 원료를 `name` 순으로 최대 **20건**. 연구실 규모(원료 수백 건)라 전체를 읽어 파이썬에서 거른다 — 코드에 `shortcut: 원료 전체 로드, 수천 건을 넘으면 code·name DB 검색으로 바꾼다` 주석. `collection_id`와 `q`가 함께 오면 둘 다 적용. 빈 `q`는 `q` 없음과 같다. `catalog/api.py`의 `/materials`는 `_list_or_create`(필수 파라미터) 대신 두 파라미터를 선택으로 읽는 전용 뷰로 바꾼다. POST는 그대로.

### 5.7 노트 삽입(최소 변경)

`insert_table`의 표 선택을 `.first()` → `.order_by("table_position", "name").first()`(기본 표)로만 바꾼다. 두 번째 표의 행은 T32 전까지 노트에 못 넣는다(1장 범위 밖, 기획안 §8.1 보고서 편집 화면으로 대체 예정).

## 6. 프론트엔드

### 6.1 `api.ts`

```ts
export type Column = { id: string; name: string; kind: "NUMBER" | "TEXT"; material_id: string | null };
export type Row = { …기존…; owner_id: string | null };
export type Table = { table_id: string | null; project_id; project_code; name; role; position; format: string; unit; columns: Column[]; rows: Row[] };
export type TableSummary = { id: string; name: string; role: string; position: number; unit: string };
export type Material = { id: string; code: string; name: string; supplier_name: string; grade: string; aliases: string[]; collection_id: string };

listTables(projectId) → GET /projects/{pid}/formulation-tables
createTable(projectId, { name, role }, key) → POST /projects/{pid}/formulation-tables
getTableById(tableId) → GET /formulation-tables/{tid}
addColumn(tableId, body: { material_id } | { name; kind }) → POST /formulation-tables/{tid}/columns
setUnit(tableId, unit) → PUT /formulation-tables/{tid}/unit
addRow(tableId, body: { serial? } | { cells; remark } | { copy_from }, key) → POST /formulation-tables/{tid}/rows
saveRow(formulationId, body) → PUT /formulation-table/rows/{fid}   (그대로)
searchMaterials(q) → GET /materials?q=
getTable(projectId)·insertIntoNote(...)                            (노트 대화상자용, 그대로 둔다)
```

`experiment_code`·`work_date`를 보내는 `addRow` 시그니처는 삭제.

### 6.2 화면 구성(`FormulationTablePage.tsx`)

1. **프로젝트 선택** → `listTables`. 표가 없으면 안내 "배합표가 없습니다. 첫 행이나 열을 추가하면 `{code} 배합표`가 만들어집니다." 와 함께 기본 표(`getTable(projectId)`, `table_id: null`)를 보여 준다.
2. **표 전환기**: `<label>배합표 <select aria-label="배합표 선택">`에 `이름 · 역할`(역할 없으면 이름만). 옆에 `배합표 추가` 버튼 → 인라인 폼(`새 배합표 이름` 입력, `역할(선택)` 입력, `만들기`). 만들면 새 표로 전환. 탭(`role="tablist"`)이 아니라 select인 이유: 집 안 패턴(프로젝트 선택과 같음)이라 키보드 접근성이 공짜고 T34에서 화면 구성이 바뀐다.
3. **단위 % / g**: 지금과 같음(표 단위).
4. **열 추가**: `MaterialCombobox`(6.3)로 원료를 고르면 바로 `addColumn(tid, {material_id})`. 기존 "새 열 이름 + 종류" 폼은 **글자 열·원료가 아닌 숫자 열용**으로 남긴다(라벨 `원료가 아닌 열 이름`). 열 머리글은 `{name}{NUMBER면 ` (단위)`}`, 원료 열은 `title`에 원료 코드.
5. **행 머리글**: 배합번호(rowheader). 버전 칸·저장 버튼은 지금과 같음. `owner_id`가 있고 현재 사용자(`/me/capabilities`의 사용자 ID — 이미 홈 런처가 읽는 값)와 다르면 저장 버튼 옆에 `small` "만든 사람만 고칠 수 있습니다"를 보여 주고 버튼은 **그대로 둔다**(서버 403을 `role="alert"`로 표시). UI 숨김은 보안이 아니다(규칙 6).
6. **복사 버튼**: 각 행 끝에 `복사`(aria-label `{code} 복사`). 누르면 `addRow(tid, {copy_from}, key)` → 알림 `PAM-012로 복사했습니다.` → 표 다시 읽기. 번호만 있는 행(버전 없음)은 비활성.
7. **마지막 빈 행**(기획안 ②): 표 맨 아래에 항상 한 줄, rowheader는 `(새 행)`, 입력 aria-label `새 행 {열 이름}`·`새 행 비고`. 셀 하나라도 비어 있지 않은 상태에서 **blur**(행 밖으로 포커스 이동) 또는 **Enter** → `addRow(tid, {cells, remark}, key)`. 전송 중 입력 비활성, 성공하면 빈 행을 비우고 표를 다시 읽어 새 번호 행이 위에 나타나며 포커스는 새 행의 첫 열로. 실패(422)는 `role="alert"`로 보이고 입력값은 남긴다. 요청키는 `features/measurements/api.ts`의 `useSubmitKey`를 import해 **시도 하나당 키 하나**(같은 본문 재시도는 재생, 성공 뒤 `done()`)로 이중 생성을 막는다. 단위가 비어 있으면 빈 행 입력을 비활성하고 "단위(% / g)를 먼저 고르세요" 안내.
8. **행 (+)**(번호만 발급)·`일련번호 직접 입력(선택)`은 남긴다. `실험번호` 입력과 `PROJECT_EXP` 분기(`exp`)는 삭제. `!table.format` 분기 삭제(항상 값이 있음).
9. **붙여넣기 패널**: 표 단위 경로(`/formulation-tables/{tid}/paste-preview`·`/pastes`)로 바꾼다. 나머지 그대로.

### 6.3 `MaterialCombobox.tsx` (키보드 접근 가능한 콤보박스)

WAI-ARIA Combobox(list autocomplete) 패턴. 새 의존성 없음.

- `<input role="combobox" aria-label="원료 검색" aria-autocomplete="list" aria-expanded aria-controls={listId} aria-activedescendant={activeId}>` + `<ul role="listbox" id={listId}>` + `<li role="option" id aria-selected>` (`{name} · {code}` 표시, `supplier_name` 있으면 작은 글씨).
- 입력 200 ms 디바운스 후 `searchMaterials(q)`. 응답 경쟁은 `live` 플래그로 늦게 온 응답을 버린다(`ItemPicker.tsx`와 같은 방식). 빈 입력이면 목록을 닫는다.
- 키: `ArrowDown`/`ArrowUp` 활성 항목 이동(끝에서 순환 없음), `Enter` 활성 항목 선택(활성이 없고 결과가 1건이면 그 항목), `Escape` 목록 닫기, `Tab` 닫고 포커스 이동. 마우스 클릭 선택도 같은 `onPick`.
- 선택하면 `onPick(material)` → 부모가 `addColumn` → 입력 비우기. 이미 표에 있는 원료는 `aria-disabled`와 ` (추가됨)`.
- 결과 0건이면 `<li role="option" aria-disabled>일치하는 원료가 없습니다. 실험·원료 화면에서 등록하세요.</li>`. 콤보박스 안에서 원료를 **만들지 않는다**(1장 범위 밖, 원료 등록은 코드·공급사가 필요).
- 상태 문구는 `role="status"`(`aria-live="polite"`)로 "검색 결과 N건".

### 6.4 프로젝트 화면(`ProjectsPage.tsx`·`projects/api.ts`)

`FormulationFormat = "HASH" | "F" | "PROJECT_SERIAL" | "PROJECT_EXP"`, 라벨에 `PROJECT_SERIAL: "약어-일련번호 (PAM-011)"`. `FormatSelect` 선택지는 `""(기본: 약어-일련번호)`·`HASH`·`F`·`PROJECT_SERIAL`만. 저장값(`formulation_format_stored`)이 `PROJECT_EXP`인 프로젝트는 select 대신 읽기 전용 텍스트 "형식 3(약어-실험번호-배합번호) · 기존 번호 유지, 새 행은 약어-일련번호(A-49)"를 보여 준다. 생성 폼의 기본값은 `""`(서버가 `PROJECT_SERIAL`로 발급).

## 7. 시험 계획

AT 번호는 AT-099부터(마지막 사용 AT-098). 시험 데이터는 합성 데이터만.

| AT | 우선 | FR | 이름 | 확인 내용 | 어디서 |
|---|---|---|---|---|---|
| AT-099 | P2 | FR-026, FR-029 | 새 번호 형식·형식 3 선택 금지 (T29, A-49·A-63) | `parse/render("PROJECT_SERIAL", "PAM", …)`: `PAM-011`↔(11, 3자리), `pam-011`·`PAM - 011` 인식, `PAM-T260401-11`은 None. 형식 없음 프로젝트의 첫 행 → `PAM-001`, 다음 `PAM-002`, `serial=20` 뒤 `PAM-021`. 형식 F 프로젝트는 `F1`·`F2` 그대로(AT-078 회귀). 저장 형식 `PROJECT_EXP`에 `PAM-T260401-11`·`PAM-T260402-01`이 있으면 새 행 `PAM-012`, 그 다음 `PAM-013`; `GET …/formulation-table.format == "PROJECT_SERIAL"`. `POST /projects`·`PATCH /projects/{id}`에 `PROJECT_EXP`는 422, DB의 기존 `PROJECT_EXP`는 `GET /projects/{id}.formulation_format_stored`로 읽힌다. 첫 발급 뒤 형식 변경은 지금처럼 409. 행 발급에 `experiment_code`를 보내면 422 | pytest `test_formulation_numbers.py` |
| AT-100 | P2 | FR-021, FR-029, NFR-008 | 배합표 여러 개·프로젝트 범위 번호·구버전 호환 (T29) | `POST /projects/{id}/formulation-tables`로 `하도`(role 하도) 생성 → `position 2`; 목록이 position 순. 표 1에 `PAM-001`·`PAM-002`, 표 2 첫 행은 `PAM-003`(번호는 프로젝트 안에서 이어진다). 표 2에 `PAM-001`을 붙여넣으면 미리보기 오류 행 "이미 배합표에 있는 배합번호" (프로젝트 범위 중복). 같은 표에 두 Author가 동시 발급해도 번호가 안 겹친다(AT-078 방식). `GET /projects/{id}/formulation-table`·노트 삽입은 position 1 표를 쓴다. 표가 하나뿐이던 F 형식 프로젝트는 0005 적용 뒤 `table_position 1`·`role ""`이고 행·셀·번호·`F6` 다음 발급이 그대로다(`ops/restore/test_upgrade.sh` 확인 줄 통과). 프로젝트가 ACTIVE가 아니면 표 생성 409 | pytest `test_formulation_tables.py`, `test_upgrade.sh` |
| AT-101 | P2 | FR-009, FR-029 | 원료 열·원료 검색 (T29) | `GET /materials?q=아크`·`q=ACRYLIC`·`q=acrylic`(별칭)·`q=아 크 릴`(공백)이 같은 원료를 찾고 20건을 넘지 않는다. `collection_id`만 주는 기존 호출은 그대로. `POST …/columns {material_id}` → 열 `kind NUMBER`·`name`=원료 이름·`material_id`; 같은 원료 두 번째는 422; `material_id`+`name` 함께는 422; 없는 ID 404. 그 열에 값을 넣어 저장하면 `FormulationComponent.material_id`가 그 원료이고 이름 열은 `material NULL`. 원료 이름을 나중에 바꿔도 열 `name`은 스냅샷 그대로(O-30 임시 기준) | pytest `test_formulation_tables.py` |
| AT-102 | P2 | FR-029, FR-009 | 빈 행 저장·행 복사·만든 사람만 (T29, A-52·A-58) | `POST …/rows {cells, remark}` → 201 번호 + `version_no 1`, 표 조회에 셀이 보인다; 숫자 열에 글자는 422이고 행이 만들어지지 않는다(원자성); 단위 없는 표에 cells는 422. `{copy_from}` → 새 번호·버전 1·셀·비고·단위가 원본 최신 버전과 같고 `frozen_metadata.source.copied_from`이 원본 version_id; 원본 버전 수는 그대로; 다른 표의 ID·번호만 있는 배합·`cells`와 함께는 422. 같은 요청키·같은 본문 재전송은 같은 `code`(행 하나), 다른 본문은 409. 권한: 다른 Author가 남의 행 `PUT /formulation-table/rows/{id}`는 403, 본인은 200, 버전 없는 행(번호만)은 발급한 사람만 첫 버전을 넣고 다른 Author는 403(10장 ①); 붙여넣은 행의 소유자는 붙여넣은 사람; 복사한 행의 소유자는 복사한 사람; Approver는 표·열·행·복사 모두 403 `PERMISSION_DENIED`; REVIEW_ONLY는 403 `MODE_RESTRICTED`; 비로그인 403 `AUTHENTICATION_REQUIRED`. `POST /formulations/{id}/versions`도 같은 소유자 규칙. 감사기록 `formulation_table.created`·`formulation.issued`(복사는 `before_ref` 원본 번호)·`formulation.version_created` | pytest `test_formulation_tables.py`, `tests/security/test_formulation_permissions.py` |
| AT-103 | P2 | FR-029 | 배합 페이지 e2e (T29) | 형식을 고르지 않은 프로젝트 `COAT-1` 생성, `실험·원료`에서 원료 `AC-100 아크릴 수지` 등록(별칭 검색은 e2e 밖, 10장 ⑧) → `배합표` 화면 → 프로젝트 선택 → `배합표 추가` 이름 `상도` 역할 `상도` → 선택기에 `상도 · 상도` → 단위 `g` → `원료 검색`에 `아크` 입력 → listbox에 `아크릴 수지 · AC-100` → `ArrowDown`·`Enter` → 열 머리글 `아크릴 수지 (g)` → `(새 행)`의 `새 행 아크릴 수지`에 `16.449` 입력 후 Tab 두 번(비고를 지나 행 밖으로 blur, 10장 ⑦) → rowheader `COAT-1-001` 행이 생기고 값 `16.449` → `COAT-1-001 복사` → `COAT-1-002로 복사했습니다.`·새 행 값 `16.449` → `배합표 추가` `하도` → 선택기로 `하도` 전환하면 빈 표, `행 (+)` → `COAT-1-003`(번호는 프로젝트 안에서 이어진다) → 다시 `상도`로 돌아오면 `COAT-1-001`·`COAT-1-002`만 보인다. 프로젝트 화면 형식 선택지에 `약어-실험번호-배합번호`가 없다. 기존 `import-wizard.spec.ts`(F 형식, 기본 표, 행 (+) → `F6`, 노트 삽입)는 그대로 통과 | e2e `formulation-page.spec.ts`, `import-wizard.spec.ts` 회귀 |

검증 명령: `(cd backend && .venv/Scripts/python -m pytest -q && .venv/Scripts/python manage.py makemigrations --check) && bash ops/restore/test_upgrade.sh && (cd frontend && npm run typecheck && npm run lint && npm run test:e2e)`. `ELN_TEST_PG=1`은 돌릴 수 있으면 돌리고, 못 돌리면 T35·T28처럼 기록에 적는다. 기존 `test_formulation_numbers.py`의 형식 3 발급 시험(`PROJECT_EXP` 선택 후 `experiment_code`로 발급)은 **A-49에 따라 바뀐 기대값**(선택 422, 기존 값은 읽기만)으로 고친다 — 삭제가 아니라 `parse`/`render` 인식 시험은 유지.

## 8. 문서 갱신 목록 (오케스트레이터용, 구현 완료 뒤 같은 변경에서)

| 문서 | 갱신 |
|---|---|
| `docs/product/prd.md` FR-029 | 비고에 "T29 구현(날짜), AT-099~AT-103, 명세 링크" |
| `docs/decisions/decision-log.md` | **D-34**(T29 구현 모델: 번호 범위 = 프로젝트, 형식 없음·형식 3 프로젝트는 `PROJECT_SERIAL`로 발급(저장 안 함), 배합표 = `Collection` 필드 2개·제약 삭제(최소 변경, A-56 전까지), 한 끝점이 번호만/값/복사, 소유자 = `creator_of`(10장 ①), `_collection_rule` project 가지에 소유자 검사) · **O-27~O-30**(9장) · A-49·A-63 비고에 "T29 구현(날짜)" · A-18 비고 "행 (+) → 빈 행 입력" · A-27 비고 "범위 = 프로젝트의 모든 배합표" · D-23 비고 "PROJECT_SERIAL 기본 3자리, 형식 3 프로젝트는 3.2 표" · D-26 비고 "T29부터 `save_row`도 같은 판정" |
| `docs/plans/traceability.md` | FR-029 행 → `T29`, `AT-099, AT-100, AT-101, AT-102, AT-103`; FR-026 행에 AT-099; FR-021 행에 AT-100; FR-009 행에 AT-101·AT-102 |
| `docs/testing/acceptance-and-operations.md` | AT-099~AT-103 행 추가(7장 표), AT-072·AT-077·AT-078 문구에 "(T29 뒤: 형식 3 신규 선택 불가, 빈 행 입력)" 주석, 구버전 호환 절에 0005 확인 줄 |
| `docs/design/api-and-permissions.md` | §2 `catalog.manage` 행(PROJECT 범위 묶음: Author ∧ 소유자 없음/본인), §6 표의 배합표 행을 5장 끝점으로 교체(`/projects/{id}/formulation-tables`, `/formulation-tables/{tid}/*`, `/materials?q=`), 정책 버전 `2026-11-11.3` |
| `docs/design/data-model.md` | §4 `Collection` 배합표 필드(`table_role`·`table_position`·열 `material_id`), "프로젝트당 1개" 삭제, `Formulation.seq` 범위, 프로젝트 범위 번호 유일(서비스 검사), `FormulationComponent.material`이 원료 열에서 채워짐, `Project.formulation_format` 값 목록(`PROJECT_SERIAL`, `PROJECT_EXP`는 기존 값만) |
| `docs/design/t35-minimal-permissions-spec.md` §3 | `catalog.manage` 행의 project 판정을 "AUTHOR ∧ (소유자 없음 ∨ 본인)"으로, 호출부에 `imports/table.py:save_row` |
| `docs/product/functional-spec.md` SC-12 | 표 전환기·원료 콤보박스·마지막 빈 행·복사 버튼·형식 선택지 |
| `docs/plans/sketch-pages-plan.md` | §2 배합 세 행을 "T29 해소", §4 T29 행에 "구현(날짜), 명세 링크, AT", §6 결정-4의 "역할 표기는 넣지 않음" → O-28 참조 |
| `docs/plans/implementation-plan.md` | §T28 뒤에 `#### T29. 배합 페이지 보강` 절(요구사항·경로·인터페이스·시험·구현·검증·커밋 체크리스트, 작업 기록) |
| `docs/design/architecture.md` | 모듈 경계 표의 `imports/table.py` 설명에 "배합표 여러 개·표 단위 끝점" 한 줄 |
| `CHANGELOG.md` | 날짜·요약·AT 번호 |
| `CLAUDE.md` 첫 단락 | "T28~T34는 아직" → "T28·T29 구현, T30~T34는 아직" |

## 9. 결정이 더 필요한 점 (임시 기준 포함)

| ID | 질문 | 임시 기준(이 명세대로 구현) | 언제까지 |
|---|---|---|---|
| O-27 | 새 배합번호의 일련번호 **자릿수**. A-63 예시 `PAM-011`은 세 자리지만 결정에 자릿수는 포함되지 않았다 | 기본 **3자리**(`PAM-001`), 그 뒤는 마지막 행 자릿수를 따른다(D-23 원칙). 바꾸려면 `DEFAULT_WIDTH["PROJECT_SERIAL"]` 한 값 | 첫 실제 프로젝트가 번호를 발급하기 전 |
| O-28 | 상도·하도 **역할을 번호에** 넣을지(`PAM-상-011`) — A-63 비고가 T29 설계 제안으로 남겼다 | ~~**넣지 않는다**. 역할은 표의 속성(`table_role`)이고 번호는 프로젝트 안에서 하나로 이어진다. 넣으면 T30 번호 직접 입력·자동완성이 복잡해지고 규칙 1(번호 영구)과 역할 변경이 충돌한다~~ → **확정 2026-11-11 A-65**: 역할 대신 불변 표 코드를 넣는다(`PAM-U-001`), 11장 | 해소 |
| O-29 | 배합표 **이름·역할 수정·삭제** 끝점을 둘지 | ~~**두지 않는다**(요청 범위 밖). 잘못 만든 표는 그대로 두고 새로 만든다.~~ → **확정 2026-11-11 A-67**: 이름·역할 수정·비우기는 표 소유자, 삭제 없음, 11장 | 해소 |
| O-30 | 원료 열 이름을 **스냅샷**으로 둘지, 현재 원료 이름을 조인해 보여 줄지 | **스냅샷**(`table_columns[].name`). 노트에 삽입된 열 이름(`NoteTableInsert.columns_snapshot`)과 표 머리글이 같은 값이라 과거 기록과 어긋나지 않는다. 원료 코드는 `material_id`로 언제든 따라간다. 바꾸려면 `get_table`에서 `name`을 조인값으로 덮어쓰는 한 줄 → **확정 2026-11-11 A-68**(그대로) | 해소 |
| (참고) | 형식 3 프로젝트의 새 행 번호 | 3.2 표: `약어-NNN`, 기존 형식 3 일련번호 최댓값 다음부터. 출시 전이라 실제 형식 3 데이터는 없을 가능성이 높다. 책임자가 "형식 3 프로젝트는 새 행 금지"를 원하면 `issue_format`에서 `PROJECT_EXP`를 409로 바꾸는 한 줄 | 첫 형식 3 프로젝트가 생기면 |

## 10. 구현 편차 (2026-11-11)

구현하면서 위 명세와 달라진 점이다. 위 4·5.2·7장의 해당 문장은 이 기준으로 고쳤다.

1. ~~**배합 소유자 = `creator_of`.**~~ (2026-11-11 A-66으로 표 단위 소유자로 대체 — 11장) `formulation_owner(f)`는 첫 버전 `created_by`(D-26)가 아니라 감사기록 행위자 `creator_of("formulation.registered")`, 없으면 `creator_of("formulation.issued")`다. 번호만 있는 행도 **발급한 사람만** 고친다(첫 버전 포함). 기록이 없는 옛 행만 Author 누구나. 결정 기록 D-34 ⑤, D-26 비고.
2. **붙여넣기는 행마다 `formulation.registered`** 감사기록을 남긴다. ~~그래서 붙여넣은 사람이 그 행의 소유자다.~~ (A-66: 붙여넣기는 표 소유자만 하므로 소유 판정에 쓰지 않는다. 감사기록은 그대로 남긴다)
3. **`issue_formulation`은 `imports/table.py`로 옮겼다**(0장 표의 `catalog/services.py`가 아님). `catalog/api.py`의 기존 경로는 그 함수를 부른다.
4. **쓰기 끝점은 표 ID 또는 프로젝트 ID**를 받는다. 프로젝트 ID면 기본 표 별칭(5.3 끝)으로 처리한다.
5. **행 발급 응답**은 5.4의 필드에 더해 이전 호환용 `id`(= `formulation_id`)도 돌려준다.
6. **프로젝트 응답**(`GET /projects`·`GET /projects/{id}`)에 저장값 `formulation_format_stored`를 더한다(3.1).
7. **마지막 빈 행**은 행 밖으로 포커스가 나가는 blur 또는 Enter에서 저장한다. 열이 하나뿐인 표에서는 셀 다음에 `새 행 비고`가 있으므로 AT-103은 Tab을 두 번 눌러 행을 벗어난다.
8. **별칭 검색(`acrylic`)은 e2e에 없다.** 원료 등록 폼에 별칭 입력이 없어서다(1장 범위 밖). 별칭 검색은 pytest(AT-101)로만 확인한다.

## 11. 책임자 결정 반영 (2026-11-11, A-65~A-69, 구현 D-35)

프로젝트 책임자가 2026-11-11에 정했다. 위 3.2·3.3·4·9·10장의 대체된 문장은 취소선으로 표시했다. 이 장의 **결정**은 확정, **구현 방식**은 설계 제안(D-35)이다.

**결정(확정).**

1. **표 코드·표별 일련번호(A-65).** 배합표마다 약어(코드)를 두고 번호를 표마다 따로 매긴다: 상도 `PAM-U-001`, 하도 `PAM-L-001`. 표마다 001부터. 코드는 표를 만들 때 넣고 바꿀 수 없다. 기존 기본 배합표는 옛 번호를 그대로 쓴다. O-28 해소.
2. **표 단위 소유(A-66).** 표를 만든 사람만 그 표에 쓴다(행·열·값·붙여넣기). 다른 사람은 표를 복사(새 코드, 본인 표)하거나 새로 만든다. 10장 1·2의 행별 소유자를 대체.
3. **이름·역할 수정, 삭제 없음(A-67).** 표 소유자가 이름·역할을 고치거나 비운다. 표는 삭제하지 않는다. O-29 해소.
4. **열 이름 스냅샷(A-68).** O-30 임시 기준 그대로 확정.
5. **열람 원칙(A-69).** 초안(제출 전) 실험·보고서는 작성자만, 제출 뒤 모든 페이지 내용은 로그인 사용자 전원. 배합표는 초안 개념이 없으므로 지금처럼 로그인 사용자 전원이 본다(A-48·A-52).

**구현 방식(설계 제안, D-35).**

| 항목 | 내용 |
|---|---|
| 표 코드 | `code` 영문자·숫자 1~10자(`^[A-Za-z0-9]{1,10}$`), 프로젝트 안 대소문자 무시 유일. `POST /projects/{pid}/formulation-tables`에서 필수, 없거나 형식이 틀리면 422 `{"code": …}`, 중복이면 422. 이후 불변 |
| 번호 | `{project_abbr}-{code}-{NNN}`, 일련번호 범위 = 표, 기본 3자리(O-27 원칙), 마지막 행 자릿수를 따른다. 동시 발급은 지금처럼 `Project` 행 잠금. 코드가 없는 기존 기본 배합표는 3.2(프로젝트 범위) 그대로 |
| 소유자 | 표 소유자 = `formulation_table.created` 감사기록 행위자, 없으면 `Project.created_by`, 그것도 `NULL`이면 Author 누구나. 4장 규칙표의 `owner_id`를 표 소유자로 바꾼다(열 추가·단위·행 발급·붙여넣기·행 저장·`POST /formulations/{id}/versions` 모두). 판정 Author ∧ (소유자 없음 ∨ 본인), 아니면 403 `PERMISSION_DENIED` |
| 이름·역할 수정 | `PATCH /formulation-tables/{tid}` `{"name"?, "role"?}` — 빈 값 허용(비우기), `code`가 들어오면 422. 표 소유자만. 감사기록 `formulation_table.updated`(before/after) |
| 표 복사 | `POST /formulation-tables/{tid}/copy` `{"code", "name"?, "role"?}` — 로그인한 Author 누구나(원본 열람 가능하면). 새 표 소유자 = 호출자, 열 구성 복사, 행은 원본 행의 최신 버전 값을 새 번호 `{약어}-{새코드}-001`부터 버전 1로 복사(`frozen_metadata.source.copied_from` = 원본 version_id). 원본은 바뀌지 않는다. 감사기록 `formulation_table.copied` |
| 삭제 | DELETE 끝점 없음 |
| 행 복사 | 3.3의 `copy_from`은 표 소유자가 같은 표 안에서만 쓴다 |

**표 복사의 빈 행(구현 확정).** 번호만 있는(버전 없는) 원본 행도 건너뛰지 않고, 새 표에서 같은 순서로 번호만 받는다(값 없음). 그래서 복사한 표의 번호 순서는 원본 행 순서와 같다. 기본 표 별칭 경로가 표를 자동으로 만들면 `formulation_table.created` 이벤트를 남겨 호출자가 소유자가 되고, 복사로 만든 표의 소유 기록은 `formulation_table.copied` 이벤트다. AT-099~AT-103 문구는 이 장 기준으로 고쳤다(미실행).
