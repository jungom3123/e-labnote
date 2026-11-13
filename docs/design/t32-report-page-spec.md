# T32 보고서 페이지 구현 명세

> 설계 제안(확정 결정 A-51·A-56 일부·A-69·A-71·A-83~A-86 반영, 구현 2026-11-11·편차는 12장, 구현 모델 D-38, 결정 필요 O-44~O-46은 11장) · 갱신: 2026-11-13 · 관련: [기획안 구현 계획 §1 보고서·§3(5·5-1·6)·§4 T32·§5·§8.1](../plans/sketch-pages-plan.md), [결정 기록 A-51·A-53·A-56·A-59·A-61·A-69·A-71·A-72·A-78·A-82·D-29·D-36·D-37·O-20](../decisions/decision-log.md), [T30 명세](t30-experiment-page-spec.md), [T31 명세](t31-experiment-results-spec.md), [T35 명세](t35-minimal-permissions-spec.md), [데이터 모델 §6](data-model.md), [API·권한](api-and-permissions.md), [추적표](../plans/traceability.md)

백엔드와 프론트엔드가 **병렬로** 작업하기 위한 작업 지시서다. 둘 사이의 계약은 5장(API 계약)이며, 프론트는 5장의 JSON을 Playwright `route`로 스텁해 먼저 만들 수 있다. 확정 결정(A-51 보고서는 프로젝트에 묶지 않음·포함한 실험 목록·`제목_V{n}`, A-56 하루 작성 화면 → 보고서 편집 화면, A-69 초안은 작성자만, A-71 발췌는 넣은 시점의 사본)을 코드 단위로 옮긴 것이다. 이 명세 초안의 임시 기준 네 가지는 **2026-11-11 책임자가 A-83(발췌 내용은 고칠 수 있는 본문)·A-84(번호 `이니셜-yymmdd-n`)·A-85(제출한 실험만 넣는다)·A-86(목록에 프로젝트 필터 없음)으로 확정**했고 11장에 반영 내용을 적었다. 이 작업이 끝나면 CLAUDE.md "바꾸면 안 되는 규칙" 2·3·4가 코드와 같아진다. 구현 모델은 결정 기록에 **D-38(설계 제안)**으로 올린다(10장). 이 명세는 코드를 읽고 썼을 뿐 **아무것도 실행하지 않았다.**

## 0. 작업 분담과 파일 범위 (모듈 경계)

| 담당 | 건드리는 범위 | 건드리지 않는 범위 |
|---|---|---|
| 백엔드 | `backend/apps/accounts/models.py`(`User.initials`), **새 파일** `backend/apps/accounts/migrations/0005_user_initials.py`, `backend/apps/accounts/services.py`·`api.py`(계정 추가에 `initials`, 이니셜 수정 끝점 1개, 사용자 보기에 `initials`), `backend/apps/notes/models.py`(`Note.project` NULL 허용·`display_number` UNIQUE, `NoteWorkingCopy.no_experiments`, **새 모델** `NoteExperiment`·`ReportCounter`), **새 파일** `backend/apps/notes/migrations/0005_report.py`, **새 파일** `backend/apps/notes/excerpts.py`(발췌 블록 만들기·포함 목록 명령 전부), `backend/apps/notes/services.py`(`create_note`·`_project_ref`·`_require_editable`·`_draft_dict`·`_experiment_view`·`EDITABLE`·`_apply_changes`·`snapshot_of`·`restore_checkpoint`의 옛 키 무시·`load_daily_notes` → `list_reports`·`list_handover`), `backend/apps/notes/submission.py`(`_required_errors`·`_snapshot`·`_revision_view`의 `name`·`list_reviewers`), `backend/apps/notes/copies.py`·`clipboard.py`·`diff.py`(옛 대표 실험·배합 키 → 포함 목록, 스냅샷 `schema 1·2` 둘 다 읽기), `backend/apps/notes/api.py`·경로 등록 파일(끝점 3개 추가, `GET /notes` 쿼리 교체), `backend/apps/reviews/services.py`(프로젝트 없는 노트 3곳 — 21·38·70행), `backend/apps/comments/services.py`(43·44행), `backend/apps/search/indexing.py`(코드 목록), `backend/apps/exports/services.py`(48행), `backend/apps/operations/backup.py`(`_upgrade_legacy_notes` 1개), `backend/apps/operations/management/commands/seed_synthetic.py`(60·61행 + 합성 사용자 이니셜), **새 파일** `backend/tests/integration/test_reports.py`·`backend/tests/security/test_report_permissions.py`, 기존 시험 `test_note_creation.py`·`test_submission.py`·`test_note_copy.py`·`test_export_integrity.py`·`security/test_search_visibility.py`·`test_mobile_mode.py`·`test_experiment_permissions.py`(대표 실험·`project_id` 사용처 37곳) + 시험용 사용자 만드는 공통 도구(이니셜 부여), `ops/restore/test_upgrade.sh`(시드 2줄·확인 2줄) | `backend/apps/authorization/policy.py`(**변경 없음**, 새 action 없음 — 이니셜은 기존 `users.manage`), `apps/catalog/**`(읽기만 — `experiments.readable`·`get_experiment`), `apps/search/services.py`(프로젝트 필터 그대로, 4.4), `apps/reviews/models.py`(`InternalAttestation`·`ReviewRequest`), `DraftCheckpoint`·`verify_reauth`(1장 범위 밖), `NoteWorkingCopy.primary_*` 열 6개와 CHECK 2개(**남긴다**, 쓰지만 않는다), `NoteCounter`(옛 번호용으로 남김), `NoteRevision` 기존 행(불변), `createsuperuser`(4.1) |
| 프론트엔드 | **새 폴더** `frontend/src/features/reports/`(`ReportsPage.tsx` 목록, `ReportEditPage.tsx` 편집 껍데기, `ExcerptDialog.tsx` 발췌 창, `IncludedExperiments.tsx`), `frontend/src/features/daily-notes/NoteCard.tsx`(프로젝트 선택·실험번호/배합번호 칸 삭제, 포함한 실험 영역·발췌 버튼 자리, 머리글 이름), `daily-notes/api.ts`(타입·함수), **삭제** `daily-notes/DailyWorkspace.tsx`(+ `cardStore.ts`가 그 화면 전용이면 함께 — 확인 후), `frontend/src/main.tsx`(경로 2개), `features/home/registry.ts`(타일 이름), `features/history/NoteHistoryPage.tsx`·`features/reviews/ReviewInbox.tsx`·`reviews/api.ts`(이름 `_V{n}`, 프로젝트 없는 경우), `features/search/SearchPage.tsx`(프로젝트 칸이 비는 경우만), `features/projects/ProjectsPage.tsx`(프로젝트 없는 보고서 인계 영역), `features/permissions/PermissionsPage.tsx`(계정 추가·사용자 칸에 `이니셜`), **새 파일** `frontend/tests/e2e/report-page.spec.ts`, `frontend/tests/e2e/helpers.ts`(`newReport(page)` 하나, 시험 계정 이니셜) + `노트 추가`·프로젝트 선택을 쓰는 e2e 15개 파일, `permissions.spec.ts`(이니셜 사례) | `features/experiments/**`(import만 — `ExperimentCombobox`, `api.ts`의 `getExperiment` 타입), `features/body/**`(본문 노드 종류 추가 없음), `daily-notes/saveQueue.ts`·`recoveryStore.ts`, `features/reviews/SubmitDialog.tsx`(재인증·검토자 선택 그대로), `features/analytics/**`(T33), 탭·분할(T34) |
| 공통(마지막에 한 사람) | 10장 문서 갱신, `CHANGELOG.md`, `CLAUDE.md` | — |

두 작업이 만나는 지점은 e2e 실행 하나뿐이다.

## 1. 목표·범위·범위 밖

**목표.** ① 보고서(노트)를 **프로젝트 없이** 만든다(규칙 2·3). 번호는 `이니셜-yymmdd-n`(A-84)이고 계정에 **이니셜**을 둔다. ② 작성자가 **제출된 실험을 골라**(어느 프로젝트든, A-85) 체크박스로 고른 부분을 **본문에 사본으로 넣는다**(A-71, 출처 = 실험번호·`#n`·발췌 시각). 넣은 뒤에는 고칠 수 있는 평범한 본문이다(A-83). ③ 대표 실험·대표 배합 한 칸(`UNSET/LINKED/NONE`)을 **포함한 실험 상태**(미선택 / 실험 있음 / 명시적 없음)로 바꾸고 제출 검사를 바꾼다(규칙 4). ④ 이름을 `제목_V{개정번호}`로 보인다. ⑤ `노트 쓰기`(하루 작성 화면)를 **보고서 목록 + 보고서 편집 화면 하나**로 바꾼다(A-56 대체 항목). 목록은 제목·작성자·날짜·본문 글자로 찾는다(A-86). 승인·개정·불변 규칙(규칙 1·5)과 초안 공개 범위(작성자만, 제출 뒤 로그인 전원)는 **그대로**다.

**범위 밖 — 이 작업에서 하지 않는다.**

| 항목 | 근거·어디서 |
|---|---|
| 승인 때 내부 전자서명·재인증 삭제, 초안 체크포인트 삭제, 복사 한 노트 제한 삭제, 프로젝트 `CLOSED` 삭제, 자료 묶음(`Collection`)·`ProjectMembership`·`ExportJob.mode` 스키마 삭제 | A-56·D-29가 "T32·T33"으로 남겼지만 기획안 계획 §4 T32 행에 없다. 스키마 삭제는 한 번에 한다(D-29). **O-44**(답 없음) — 임시 기준: T33 뒤 정리 작업 하나 |
| 보고서 목록의 프로젝트 필터, 보고서를 프로젝트로 묶어 내보내기 | A-86. 옛 노트(프로젝트 있음)의 검색 필터·프로젝트 범위 내보내기는 지금 코드 그대로(4.4) |
| 본문에 그림·그래프 넣기, 발췌 내용 자동 갱신("실험이 바뀌었습니다" 알림 포함), 발췌 블록 잠금 | A-71(사본 고정)·A-83(고칠 수 있는 본문). 그림은 첨부로만 따라온다 |
| 배합 구성(원료·함량) 표 발췌 | 이미 있는 배합표 삽입(`NoteTableInsert`)으로 넣는다. 발췌의 `배합`은 행별 배합번호·버전만 |
| `primary_*` 열·옛 CHECK·`NoteCounter` 삭제 | 옛 데이터 읽기용으로 남긴다. 위 정리 작업에서 |
| 표시명에서 이니셜 자동 만들기(한글 → 로마자) | Manager가 직접 넣는다(A-84) |
| 검색 결과·알림 문구의 `_V{n}` 표기, 측정 결과 비교(T33), 탭·분할(T34), 보고서 AI 초안 | 뒤 작업·범위 밖 |

미구현 기능의 메뉴·자리 표시는 만들지 않는다.

## 2. 데이터 모델·마이그레이션

### 2.1 왜 발췌를 "평범한 본문 노드 + 연결 표"로 두나 (A-83)

대안 (가) 본문에 새 노드 종류 `excerpt`(고칠 수 없는 블록)를 더한다 — `notes/body.py` 검증·`lines()`·비교(diff)·검색·내보내기·복사·Tiptap 확장을 모두 고쳐야 한다. 대안 (나) 발췌를 **이미 허용된 노드**(제목·문단·표)로 만들어 본문에 끼워 넣고, 출처는 ① 본문 안 **출처 줄**(글자) ② 연결 표 `NoteExperiment`의 발췌 기록 ③ 감사기록 세 곳에 남긴다 — 본문 처리 코드는 하나도 안 바뀌고, 제출하면 본문이 개정본 스냅샷으로 불변이 된다(기획안 계획 §3.6). **A-83이 (나)를 확정했다**: 넣은 내용은 작성자가 고칠 수 있는 평범한 보고서 본문이고 출처 줄·발췌 기록·감사기록은 남는다.

포함한 실험을 JSON이 아니라 **표**로 두는 이유: 실험 참조를 PROTECT 외래키로 지키고(규칙 10), 제출 때 "포함한 실험이 모두 제출됨" 방어 검사와 검색 색인의 실험번호 수집을 조인 한 번으로 한다. (프로젝트별 조회는 A-86으로 없어졌다.)

### 2.2 변경

| 모델 | 변경 | 규칙 |
|---|---|---|
| `User.initials` | **추가** CharField(5, 기본 `""`) + `UniqueConstraint(fields=["initials"], condition=~Q(initials=""), name="uniq_user_initials")` | A-84. 서비스가 **대문자로 바꿔** 저장하므로 평범한 UNIQUE가 대소문자 무시 유일을 보장한다. 영문 대문자 2~5자(`^[A-Z]{2,5}$`). 비활성 계정의 이니셜도 유일 검사에 든다(O-45). 빈 값 = 아직 없음 |
| `Note.project` | `null=True`(PROTECT 그대로) | 새 보고서는 NULL. 옛 노트는 값을 **그대로 둔다**(읽기용 "옛 프로젝트" 표시, 규칙 10). 옛 노트의 번호(`PAM-0001`)·ID는 안 바뀐다(규칙 1) |
| `Note` 제약 | **추가** `UniqueConstraint(fields=["display_number"], name="uniq_note_display_number")` | A-84 "번호 유일은 UNIQUE로 보장". 옛 번호는 `프로젝트 약어-순번`이라 이미 겹치지 않는다(마이그레이션이 먼저 확인, 2.3 ②) |
| `ReportCounter` | **새 모델**: `initials`(CharField 5), `day`(DateField), `last_seq`(Integer, 기본 0); `UNIQUE(initials, day)` | (이니셜, 날짜)별 번호 발급기. `select_for_update().get_or_create(initials=…, day=…)` 뒤 `last_seq += 1` — `NoteCounter`와 같은 잠금 방식. 키가 사용자가 아니라 **이니셜**이라, 이니셜이 다른 사람에게 넘어가도 같은 날 번호가 이어진다 |
| `Note.seq` | 뜻만: 새 보고서는 그 (이니셜, 날짜)의 `n` | `uniq_note_seq(project, seq)`는 프로젝트 NULL이면 걸리지 않는다(번호 유일은 위 UNIQUE가 맡는다) |
| `NoteWorkingCopy.no_experiments` | **추가** Boolean(기본 False) | "명시적 없음". 사유는 받지 않는다(A-51 "없음 사유 대신") |
| `NoteExperiment` | **새 모델**: `id`(UUID), `note`(FK PROTECT, related `experiment_links`), `experiment`(FK `catalog.Experiment` PROTECT, related `report_links`), `excerpts`(JSON list, 기본 `[]`), `added_by`(FK user PROTECT), `added_at`; `UNIQUE(note, experiment)` | **포함한 실험 목록**(작업 초안의 현재 상태). 제출된 실험만 들어간다(A-85). `excerpts` 한 건 = `{"at": ISO시각, "by": 사용자ID, "parts": [...], "run_nos": [1,3] 또는 null}`(A-71 "발췌한 시각을 함께 기록") |
| `NoteWorkingCopy.primary_*` 6개 열·CHECK 2개 | 그대로 | 새 코드는 쓰지 않는다(기본 `UNSET`이라 CHECK 통과). 옛 값은 남는다 |
| `NoteRevision` | 스키마 변경 없음. 새 스냅샷은 `"schema": 2`(2.4) | 옛 행(`schema 1`)은 손대지 않는다(규칙 5) |

**포함한 실험 상태**는 저장하지 않고 계산한다: 연결 행이 있으면 `INCLUDED`, 없고 `no_experiments`면 `NONE`, 둘 다 아니면 `UNSET`. 서비스가 지키는 불변식: 연결 행이 있으면 `no_experiments = False`(실험을 넣으면 자동으로 끄고, 연결이 있는데 켜려 하면 422).

### 2.3 마이그레이션

| 파일 | 의존 | 내용 |
|---|---|---|
| `accounts/0005_user_initials.py` | `("accounts", "0004_homelayout")` | `AddField User.initials`(기본 `""`) → `AddConstraint uniq_user_initials`. 기존 계정은 빈 값으로 남고 Manager가 채운다(4.1) |
| `notes/0005_report.py` | `("notes", "0004_note_copy_mode")`, `("catalog", "0007_result_table")` | ① `AlterField Note.project null=True` ② `RunPython(check_unique, noop)`: `display_number`가 겹치는 행이 있으면 번호를 적어 **멈춘다**(고쳐 쓰지 않는다 — 규칙 1) → `AddConstraint uniq_note_display_number` ③ `CreateModel ReportCounter`·`NoteExperiment` ④ `AddField NoteWorkingCopy.no_experiments` ⑤ `RunPython(forward, noop)`: 모든 작업 초안에 대해 `primary_experiment_state == "LINKED"`이고 그 실험이 `SUBMITTED` → `NoteExperiment(note, experiment, excerpts=[], added_by=updated_by)` `get_or_create`(멱등); `LINKED`인데 실험이 초안·폐기 → 연결을 만들지 않는다(상태 `UNSET`, A-85 — 옛 열 값은 남는다); `"NONE"` → `no_experiments = True`; `"UNSET"` → 그대로. `primary_formulation_*`은 옮길 곳이 없어 **값만 남긴다**(옛 개정본 스냅샷에는 `primary_formulation`이 그대로 있다) |

되돌림은 `noop`이지만 프로젝트 없는 보고서가 하나라도 생긴 뒤에는 `notes/0005` ①을 되돌릴 수 없다(CHANGELOG에 주의).

### 2.4 개정본 스냅샷 `schema 2`와 구버전 데이터 호환

- **새 스냅샷**(`submission._snapshot`): `schema: 2`, `project`: 옛 노트면 `{id, code, name}` 그대로·새 보고서면 `null`, **추가** `no_experiments`, `experiments: [{id, code, title, project: {id, code, name}, excerpts: [...]}]`, `name`(`제목_V{n}`). `primary_experiment`·`primary_formulation`·`primary_*_state`·`*_none_reason` 키는 **넣지 않는다**.
- **읽는 쪽은 둘 다 읽는다**: `clipboard._ref`·`diff._ref_label`·`search.indexing`·`reviews.services`(38행 `snapshot_json["project"]["code"]`)·`copies._source`·프론트 `NoteHistoryPage`가 `snap.get("experiments")`가 있으면 그것을, 없으면 옛 `primary_experiment`·`primary_formulation`을 보인다. `project`가 `null`이면 빈 문자열.
- **마이그레이션 경로**(2A): 2.3대로. 옛 노트의 번호·제목·본문·개정본·서명·감사기록은 바뀌지 않는다.
- **복원 경로**(2B, `operations/backup.py`): 0005 이전 세트는 `notes.noteworkingcopy` 레코드에 `no_experiments`가 없다. `restore_backup`이 적재 전에 **`_upgrade_legacy_notes(records)`**로 2.3 ⑤와 같은 규칙을 적용한다(`LINKED`이고 세트 안 그 실험의 `status`가 `SUBMITTED` → `notes.noteexperiment` 레코드 추가(새 UUID, `added_at` 지금), `NONE` → `no_experiments true`). `_upgrade_legacy_experiments`(옛 실험을 `SUBMITTED`로 바꾼다) **뒤에** 감싼다. 옛 `accounts.user` 레코드에 없는 `initials`는 모델 기본값 `""`로 적재된다.
- `ops/restore/test_upgrade.sh`: 옛 시드에 대표 실험 `LINKED` 초안 1건·`NONE` 초안 1건을 심고, 2A·2B 뒤 "연결 1건·`no_experiments` 1건·`Note.project` 값과 번호 유지·`display_number` 중복 0건"을 확인한다.
- 옛 체크포인트(`DraftCheckpoint.snapshot_json`에 `primary_*` 키): `restore_checkpoint`가 `_apply_changes`에 넘기기 전에 옛 키 6개와 `no_experiments`를 **뺀다**(포함 목록은 체크포인트로 되돌리지 않는다 — 체크포인트는 A-56 삭제 대상).

## 3. 규칙표

**새 action 없음, `policy.py` 변경 없음.** `notes.*` 규칙은 대상(프로젝트)을 보지 않으므로(T35) `_project_ref(note)`는 프로젝트가 없으면 `policy.SYSTEM`을 돌려준다.

| 동작 | 판정 | 비고 |
|---|---|---|
| 보고서 만들기 | `notes.create`: AUTHOR | 프로젝트 불필요. Approver는 403(A-61). 이니셜이 없으면 422(4.1) |
| 초안 읽기·목록의 내 초안 | `notes.draft.read`: 담당자·작성자 본인(아니면 404) | **책임자 결정: 보고서 초안은 작성자만**(A-69). 반려·정정 중인 작업 초안도 같다 |
| 제출본·과거 개정본 읽기, 목록 | `notes.read`: LOGIN | 제출 뒤 로그인 전원 |
| 초안 저장·실험 넣기·발췌·빼기·제출·정정 | `notes.edit`/`submit`/`amend`: AUTHOR ∧ 담당자 | 옛 노트만: 그 프로젝트가 `ACTIVE`가 아니면 409(이전 규칙 유지). 새 보고서는 프로젝트 검사 없음 |
| 넣을 수 있는 실험 | **`SUBMITTED`만**(A-85). `experiments.readable(actor, eid)`로 읽고(남의 초안·폐기·없음 → 404) 상태가 `SUBMITTED`가 아니면(= 내 초안) 422 | 프로젝트가 달라도 된다(A-51). 실험이 속한 프로젝트가 보관돼 있어도 **읽기**이므로 허용. 제출된 실험은 로그인 전원이 보므로 추가 권한 검사 없음 |
| 검토·승인·반려 | `notes.review`: APPROVER, 자기 승인 금지 | 그대로. 옛 노트의 "보관된 프로젝트 409"만 유지 |
| 담당 인계 | `notes.transfer`: MANAGER | 프로젝트 없는 보고서는 4.5 |
| 이니셜 지정·변경 | `users.manage`: MANAGER | 본인 것도 Manager면 고친다(첫 계정) |

REVIEW_ONLY(휴대폰) 세션의 쓰기는 지금처럼 403 `MODE_RESTRICTED`.

## 4. 규칙

### 4.1 번호·이니셜·이름 (A-84)

- **번호** = `{이니셜}-{yymmdd}-{n}` — 예: 홍길동(이니셜 `HGD`)이 2026-11-11에 만든 첫 보고서 `HGD-261111-1`, 같은 사람·같은 날 둘째 `HGD-261111-2`. 다른 사람은 따로 1부터 센다. `n`은 자릿수를 맞추지 않는다.
- **날짜**는 보고서를 **만든 날**(서버 시각, Asia/Seoul — `today_seoul()`)이다. 요청의 `work_date`(업무일)와 무관하며 소급하지 않는다(규칙 8).
- **발급**: `create_note`의 트랜잭션 안에서 `ReportCounter(initials, day)` 행을 잠그고 `last_seq + 1`. 만든 번호가 이미 있으면(옛 노트와 우연히 같은 글자) 빈 번호가 나올 때까지 `n`을 올린다. 최종 보장은 `uniq_note_display_number`.
- **이니셜은 만드는 시점의 값**을 쓴다. Manager가 나중에 이니셜을 바꿔도 **이미 발급한 번호는 바뀌지 않는다**(규칙 1). 바뀐 뒤 만든 보고서부터 새 이니셜이다.
- **이니셜이 없는 계정**은 보고서 만들기 422 `{"initials": "이니셜이 없어 보고서 번호를 만들 수 없습니다. Manager에게 이니셜 지정을 요청하세요."}`. 초안 저장·제출·정정 등 **이미 있는 보고서**의 동작은 이니셜과 무관하다.
- **첫(부트스트랩) 계정**: `createsuperuser`는 바꾸지 않는다. 첫 계정은 Manager + Author(A-60)이므로 **사용자·권한 화면에서 자기 이니셜을 넣는다**. 0005 이전에 만든 기존 계정도 같다(빈 값 → Manager가 채움). 합성 데이터(`seed_synthetic`)와 시험 도구는 이니셜을 넣어 만든다.
- 옛 노트는 번호가 그대로다(`PAM-0001`). 복제(`copies`)로 만든 새 노트는 복제한 사람의 이니셜·그날 번호를 받는다.
- **이름** = **`{제목}_V{개정번호}`**(V1부터 붙인다, A-51). 순수 함수 `report_name(title, revision_no)` 하나를 서버에 두고 응답의 `name`으로 내려 준다(프론트가 다시 만들지 않는다). 작업 초안은 `{제목}_V{마지막 개정번호 + 1}`이고 화면이 뒤에 ` (초안)`을 붙인다. 제목이 비면 `(제목 없음)_V1`. 저장하는 값이 아니라 표시다(규칙 1·5 무관).

### 4.2 발췌 (A-71·A-83·A-85)

명령 하나(5.3)가 한 트랜잭션에서 ① 실험을 읽고(`readable` — 못 보면 404, `SUBMITTED`가 아니면 422) ② 블록을 만들어 본문 `insert_at` 자리에 넣고 ③ `NoteExperiment`를 `get_or_create`해 `excerpts`에 기록을 덧붙이고 `no_experiments`를 끄고 ④ `attachments`를 골랐으면 실험 첨부를 `DraftAttachment`로 `get_or_create`하고 ⑤ `_commit_version`(버전 +1·`note.draft_saved`)과 감사기록 `note.excerpted`를 남긴다. `parts`가 빈 배열이면 ②를 건너뛴다(**실험 선택만**).

블록은 순수 함수 `excerpts.build_blocks(view, parts, run_nos, at, actor_name) -> list`(단위 시험 대상)가 `ExperimentView`(T30 6.1·T31 5.1)에서 만든다. 모두 `body.NODES`에 이미 있는 노드다.

| 순서 | 부분(`parts`) | 만들어지는 노드 |
|---|---|---|
| 1 | (항상) | `heading 3` `{실험 전체 번호} {제목}` — 전체 번호는 약어를 품은 `PAM-T260401`, 약어 없는 옛 번호는 `PAM · T260401`(A-78) |
| 2 | (항상) | `paragraph` `출처: 실험 PAM-T260401 (No.1, No.3) · 발췌 2026-11-11 14:02 · 홍길동` — 행을 고르지 않았으면 괄호 없음. 시각은 서버 시각(Asia/Seoul) |
| 3 | `purpose` | `paragraph` `[목적]` + 글의 줄마다 `paragraph` |
| 4 | `method` | `[방법 및 조건]` + 줄마다 `paragraph` |
| 5 | `formulations` | `[배합]` + `table`: 머리 `No.` · 칸 이름(없으면 `배합`), 행마다 `PAM-T260401#3` · 칸별 `PAM-U-001 v2`(빈 칸 `—`) |
| 6 | `results` | `[결과]` + `table`: 머리 `No.` · 열마다 `점도 (cP)`, 행마다 `PAM-T260401#3` · 셀 **원문**(`value_text`, 빈칸은 빈 셀). 열은 결과 표의 열 전부 |
| 7 | `conclusion` | `[고찰 및 결론]` + 줄마다 `paragraph` |
| — | `attachments` | 본문 노드 없음. 실험 첨부(원본 버전 고정)를 보고서 첨부로 붙인다(캡션 앞에 실험번호) |

- 행 이름은 여러 실험을 모으는 자리이므로 전체 이름 `실험번호#번호`(A-82). `run_ids`는 `formulations`·`results`에만 적용되고 `null`이면 전 행이다.
- 내용이 빈 부분(빈 글, 행 0개, 열 0개)은 **조용히 건너뛴다**(화면이 그 체크박스를 미리 꺼 둔다, 7.4).
- 넣은 뒤 본문 크기가 `MAX_BODY_BYTES`(1,000,000)를 넘으면 422, 아무것도 저장하지 않는다.
- 넣은 뒤에는 **평범한 본문**이다(A-83): 작성자가 자르고 옮기고 고칠 수 있다. 실험을 나중에 고쳐도 보고서는 안 바뀐다(A-71). 최신 값을 원하면 다시 발췌한다(블록이 하나 더 생긴다). 출처 줄도 본문 글자라 지울 수 있지만 `excerpts` 기록과 감사기록은 남는다.
- 넣은 표의 서식·병합(배경색·테두리·글자 크기, 엑셀식 병합)은 **T37**(A-106, 2026-11-13, [T37 명세](t37-result-table-format-spec.md))이다. 발췌는 지금처럼 속성 없는 표를 넣고, 서식은 보고서 사본에만 있다.

### 4.3 포함한 실험 상태와 제출 검사 (규칙 4, A-85)

`_required_errors`를 이렇게 바꾼다. 제목·결과 요약·첨부 안전 검사·정정 사유는 **그대로**.

| 조건 | 오류(422, 필드 키) |
|---|---|
| 상태 `UNSET` | `experiments`: "실험을 하나 이상 넣거나 ‘실험 없음’을 선택하세요." |
| (방어 검사) 포함한 실험 중 `SUBMITTED`가 아닌 것 | `experiments`: "제출되지 않은 실험이 들어 있습니다: PAM-T260401. 목록에서 빼세요." — 넣을 때 제출된 실험만 받고 실험 제출은 한 방향이라(A-72) 정상 경로로는 생기지 않는다. 코드 한 줄로 남긴다 |
| (삭제) 배합번호 `UNSET` 검사 | 대표 배합이 없어졌다 |

실험 빼기(5.4)는 연결 행만 지운다. 본문에 넣은 글·붙인 첨부는 남는다(화면이 알린다). 연결이 0이 되면 상태는 `UNSET`으로 돌아간다(`no_experiments`를 자동으로 켜지 않는다 — "명시적").

### 4.4 보고서 목록·찾기 (A-86)

기획안 계획 §4의 "프로젝트 기준 보고서 목록"은 A-51 이전 표현이고, **A-86으로 목록에 프로젝트 필터를 두지 않는다.** 찾는 조건은 넷뿐이다: **제목·작성자·날짜·본문 글자**.

- 보이는 행: (제출 개정본이 하나라도 있는 노트 — 로그인 전원) ∪ (내가 담당·작성자인 노트). `VOID` 제외. 남의 노트는 **마지막 제출 개정본**의 제목·개정번호로 보이고, 남의 작업 초안 내용은 어떤 필드에도 싣지 않는다.
- `q`: 번호·제목 부분 일치 **또는** 본문 글자. 본문은 새 색인을 만들지 않고 기존 검색 색인(`SearchDocument`, 초안·개정본을 이미 담는다)에서 `apps.search.services`의 가시성 규칙으로 `note_id`를 얻어 합친다 — 그 서비스의 질의 함수를 그대로 부를 수 있는지는 **확인 필요**(다 읽지 못했다).
- `author_id`: 최초 작성자. `date_from`·`date_to`: **만든 날**(`created_at`, Asia/Seoul — 새 번호에 든 날짜와 같다, **O-46**).
- `in_project` 헬퍼는 **만들지 않는다.** 쓸 곳이 없다: ① `GET /search?project_id=`는 `SearchDocument.project_id`(옛 노트 = 프로젝트, 새 보고서 = NULL)로 지금처럼 거른다 — 새 보고서는 프로젝트로 찾지 않는다는 A-86과 같은 뜻이다. ② 프로젝트 범위 내보내기(`exports.services` 51행 `Note.objects.filter(project_id=…)`)는 그 프로젝트의 **옛 노트**를 지금처럼 담고, 새 보고서는 노트 하나 내보내기로 낸다.

### 4.5 프로젝트 없는 보고서가 지나가는 기존 경로 (백엔드 점검 목록)

| 곳 | 고칠 점 |
|---|---|
| `notes.services._project_ref`·`_require_editable`·`get_note`·`_draft_dict` | 프로젝트 NULL 허용. `project_id`·`project_code`·`project_name`은 `null`. `_experiment_view`의 "비공개 초안 실험" 분기는 쓸 일이 없어진다(연결은 제출된 실험뿐) — 지운다 |
| `reviews.services` 21·38·70행, `comments.services` 43·44행 | `ResourceRef("project", None)` 대신 `_project_ref`, `note.project.status` 앞에 `note.project_id and` |
| `submission.list_reviewers(project_id)` | 인자를 없앤다(후보는 이미 프로젝트 무관). 경로는 5.5 |
| `search.indexing` | `project_id=note.project_id`(NULL 허용 열, 그대로), `codes`에 **포함한 실험 전부**의 번호 |
| `exports.services` 48행 | 노트 하나 내보내기의 `project_id`가 NULL일 수 있다 — `ExportJob.project_id`가 NULL을 받는지 **확인 필요**(안 받으면 `null=True` 마이그레이션 한 줄) |
| `notes.services.list_handover` | 프로젝트 화면의 인계 목록은 `project_id=pid`인 옛 노트만 보인다 → 프로젝트 없는 초안·반려 보고서용 `list_handover(actor, None)`(5.5). 안 하면 퇴사자의 새 보고서 초안을 인계할 길이 없다(AT-051 퇴보) |
| `copies.copy_note` | 새 노트는 항상 프로젝트 없이, 복제한 사람의 번호로 만든다(이니셜 없으면 422). 항목 `formulation` 삭제, 항목 `experiments` 추가(포함 목록만 복사, `excerpts`는 `[]`). `FOLLOW_UP`은 원본에 포함한 실험이 하나 이상일 때만(지금 문구 유지) |
| `imports`의 노트 표 삽입(`NoteTableInsert`)·`ImportDialog`·`ExtractionDialog` | 노트의 프로젝트에 기대는 곳이 있는지 **확인 필요**(읽지 못했다). 기대면 창에서 프로젝트를 고르게 한다 |

### 4.6 감사기록

`append_event(actor, action, ResourceRef(…), meta, before_ref, after_ref)`.

| action | 대상 | ref |
|---|---|---|
| `note.created` | note | after `HGD-261111-1` |
| `note.excerpted` | note | after `PAM-T260401#1,#3 purpose,results`(행을 안 골랐으면 `#` 없이, 200자에서 자름) |
| `note.experiment_removed` | note | after `PAM-T260401` |
| `note.draft_saved`(`no_experiments` 변경 포함)·`note.submitted`·`note.copied` | note | 그대로 |
| `user.initials_changed` | user | before `HGD`(없었으면 `-`) → after `HKD`. 사유는 감사 사유 칸 |

실험 쪽 감사기록은 남기지 않는다(읽기다).

## 5. API 계약

공통 규약은 기존 노트 API와 같다(`{"data", "meta"}`, 요청키 헤더·`run_once`·`IDEMPOTENCY_MISMATCH`, 초안 저장은 `If-Match` + 412 `DRAFT_ETAG_MISMATCH`, 본문에 기대 버전을 싣는 명령은 409 `DRAFT_VERSION_CONFLICT`, 오류 봉투).

### 5.1 초안 보기(`DraftView`)에서 바뀌는 키

```json
{
  "note_id": "uuid", "display_number": "HGD-261111-1", "name": "코팅 점도 정리_V2", "draft_version": 5,
  "project_id": null, "project_code": null, "project_name": null,          // 옛 노트만 값이 있다(읽기 전용)
  "experiments_state": "INCLUDED",                                          // UNSET | INCLUDED | NONE
  "no_experiments": false,
  "experiments": [{"id": "uuid", "code": "PAM-T260401", "title": "코팅 점도", "project_code": "PAM",
                   "excerpts": [{"at": "2026-11-11T14:02:00+09:00", "parts": ["purpose", "results"], "run_nos": [1, 3]}]}],
  "legacy_formulation": {"code": "PAM-U-001", "version_no": 2}              // 옛 초안에 대표 배합이 있었을 때만, 아니면 null
}
```

**없어지는 키**: `primary_experiment_state`·`primary_experiment`·`experiment_none_reason`·`primary_formulation_state`·`primary_formulation`·`formulation_none_reason`. 나머지 키(제목·업무일·목적·결과 요약·본문·첨부·개정 정보)는 그대로.

### 5.2 만들기·저장

```
POST /notes   {"work_date": "2026-11-11"?, "template_version_id": "uuid"?}        project_id는 받지 않는다(보내도 무시)
→ 201 DraftView (+ETag), display_number "HGD-261111-1"
    422 {"initials": "이니셜이 없어 보고서 번호를 만들 수 없습니다. Manager에게 이니셜 지정을 요청하세요."}
    403 Author 아님 · REVIEW_ONLY
    run_once("notes.create", "-", meta, {"date", "template"})        같은 요청키 재전송은 같은 노트·같은 번호

PATCH /notes/{nid}/draft   If-Match   {..., "no_experiments": true}
→ 200 DraftView
    422 {"no_experiments": "포함한 실험을 먼저 빼세요."}                 연결이 있는데 true
    422 {"primary_experiment_state": "수정할 수 없는 항목입니다."}        옛 키 6개는 EDITABLE에서 뺀다
```

초안은 아무것도 안 채워도 저장된다(규칙 3). 번호의 날짜는 `work_date`가 아니라 서버의 오늘이다.

### 5.3 실험 넣기·발췌

```
POST /notes/{nid}/excerpts
     {"expected_draft_version": 5, "experiment_id": "uuid",
      "parts": ["purpose", "method", "formulations", "results", "conclusion", "attachments"],   // 0~6개, 빈 배열 = 선택만
      "run_ids": ["uuid", …] | null, "insert_at": 3 | null}        // 본문 최상위 노드 번호(0~길이), null = 맨 끝
→ 200 DraftView (+ETag)                                             전부 하거나 전부 안 한다
     404 남의 초안 보고서 · 볼 수 없는 실험(남의 초안·폐기·없음)
     422 {"experiment_id": "제출한 실험만 넣을 수 있습니다."}        내 초안 실험(A-85)
     422 {"parts": "모르는 항목입니다."} · {"parts": "같은 항목이 두 번 들어 있습니다."}
     422 {"run_ids": "이 실험의 행이 아닙니다."} · {"insert_at": "본문 범위를 벗어났습니다."}
     422 {"body_json": "본문 형식·크기를 확인하세요."}               넣은 뒤 1,000,000바이트 초과
     422 {"attachments": "안전 검사를 통과하지 않은 첨부는 넣을 수 없습니다."}
     409 DRAFT_VERSION_CONFLICT 버전 불일치 · 409 STATE_CONFLICT 작성 중인 초안이 아님 · 403 담당자 아님
     run_once("notes.excerpt", nid, meta, {"v", "e", "p": 정렬한 parts, "r": 정렬한 run_ids, "i"})
```

같은 실험을 여러 번 발췌할 수 있다(연결 행은 하나, `excerpts`에 기록이 쌓인다). 같은 요청키 재전송은 블록을 두 번 넣지 않는다.

### 5.4 실험 빼기

```
DELETE /notes/{nid}/experiments/{eid}
→ 204        404 연결 없음 · 남의 초안     409 STATE_CONFLICT 작성 중인 초안이 아님     403
```

첨부 빼기(`remove_attachment`)와 같은 모양: 트랜잭션 + 감사기록 + `index_draft`, 초안 버전은 올리지 않는다.

### 5.5 목록과 바뀌는 기존 끝점

```
GET /notes?scope=all|mine&q=글자&author_id=uuid&date_from=2026-11-01&date_to=2026-11-11
→ {"items": [{"note_id", "display_number", "name": "코팅 점도 정리_V2", "title", "workflow_state", "revision_no": 2,
              "has_my_draft": true, "author": {"id", "display_name"}, "created_date": "2026-11-11", "updated_at"}],
   "next_cursor": null}
    422 {"date_from": "날짜 형식을 확인하세요."} · {"author_id": "…"}
```

`scope=mine`은 내가 담당·작성자인 것만. `q`·`author_id`·날짜는 4.4. `updated_at` 내림차순 200건(코드 주석 `shortcut: 200건 고정, 넘으면 페이지 나누기`). **`work_date` 쿼리와 `load_daily_notes`는 없앤다. `project_id` 쿼리는 없다(A-86).**

| 경로 | 바뀌는 점 |
|---|---|
| `POST /notes/{nid}/submissions` | 4.3의 검사. 스냅샷 `schema 2`(2.4). 재인증·서명·검토자 지정은 그대로 |
| `GET /notes/{nid}/revisions`·`/{rid}` | 항목마다 `name` 추가. 스냅샷은 저장된 그대로(옛 것은 `schema 1`) |
| 검토함 목록(`reviews`) | `project_code`는 없으면 `""`, `name` 추가 |
| 검토자 후보(지금 프로젝트 ID를 받는 끝점) | 프로젝트 없이 부를 수 있게 한다 — 경로 모양은 구현자가 기존 등록 파일을 보고 정한다(옛 경로는 남겨도 된다) |
| `GET …/handover`(프로젝트) | 그대로(옛 노트). **추가** `GET /notes/handover` — 프로젝트 없는 초안·반려 보고서의 번호·작성자·담당자와 후보(내용 없음, A-29), `notes.transfer` |
| `POST /notes/{nid}/copies` | 4.5 `copy_note` 행. `items`에 `formulation`이면 422, `experiments` 허용. 이니셜 없으면 422 |
| `GET /search` | 변경 없음(프로젝트 필터는 옛 노트만 걸린다, 4.4) |

### 5.6 계정 이니셜 (A-84)

```
POST /users   {"login_name", "display_name", "initials": "hgd"?}            initials는 선택(나중에 넣을 수 있다). 서버가 대문자로 저장
→ 201 (지금 응답 + "initials": "HGD")
    422 {"initials": "영문 대문자 2~5자로 입력하세요."} · {"initials": "이미 사용 중인 이니셜입니다."}
    run_once payload에 initials 추가

PATCH /users/{uid}   {"initials": "HKD"}        사유(감사 사유 헤더)는 기존 역할 변경과 같은 방식으로 필수
→ 200 사용자 보기
    422 위 두 문구 · {"initials": "이니셜은 비울 수 없습니다."}(한 번 넣은 뒤 빈 값)
    403 Manager 아님 · 404
    run_once("users.initials", uid, meta, {"i"})        값이 같으면 감사기록 없음

GET /users · GET /me        각 사용자에 "initials"(없으면 "")
```

유일 검사는 대소문자 무시(저장이 대문자), 비활성 계정 포함(O-45). 바꿔도 이미 발급한 보고서 번호는 그대로다(4.1). 동시에 같은 이니셜을 넣으면 DB UNIQUE가 막고 422로 바꿔 돌려준다.

## 6. 모듈 경계·구현 순서

```
notes/excerpts.py   ← notes.services (_readable_draft/_require_editable/_commit_version/_view), catalog.experiments (readable/get_experiment),
                      assets.services.readable_version, notes.body.validate
notes/services.py   → notes.models.NoteExperiment·ReportCounter (상태 계산·_draft_dict·번호 발급), accounts.models.User.initials(읽기),
                      authorization.policy.SYSTEM, search.services(목록의 본문 글자 찾기)
notes/submission.py → notes.services (포함 목록 읽기), report_name
accounts/**         notes를 import하지 않는다(이니셜은 값만 준다)
catalog/**          변경 없음. catalog는 여전히 notes를 import하지 않는다(실험 화면에 "이 실험을 담은 보고서"는 만들지 않는다)
```

구현 순서(한 커밋 단위, 실패하는 시험 먼저):

| 순서 | 백엔드 | 프론트엔드 |
|---|---|---|
| 1 | AT-124 실패 → `User.initials`·`accounts/0005`·`POST /users`·`PATCH /users/{uid}`·시험 도구와 `seed_synthetic`에 이니셜 | `PermissionsPage` 이니셜 칸(계정 추가·사용자별 수정), `permissions.spec.ts` |
| 2 | AT-117 실패 → 노트 모델·`notes/0005`·`makemigrations --check` → `_upgrade_legacy_notes`·`test_upgrade.sh` | `api.ts` 타입 + 5.1·5.5 JSON 스텁, `ReportsPage` 목록(읽기) |
| 3 | AT-118 실패 → `create_note`(번호 발급·이니셜 422)·`_project_ref`·`_draft_dict`·`EDITABLE`·`no_experiments` → 깨진 기존 시험(`test_note_creation.py` 등) 갱신 | `새 보고서` → `#/reports/{id}`, `ReportEditPage` + `NoteCard`에서 프로젝트·대표 실험/배합 칸 제거, `DailyWorkspace` 삭제 |
| 4 | AT-119 실패 → `build_blocks` 단위 시험 → `excerpts.add`·`remove`·감사기록 | `IncludedExperiments`·`ExcerptDialog`(체크박스·행 선택·넣기) |
| 5 | AT-120 실패 → `_required_errors`·`_snapshot schema 2`·`report_name`·`_revision_view`·`copies`·`clipboard`·`diff` | 이름 `_V{n}`(목록·편집 머리·이력·검토함), 제출 오류 표시 |
| 6 | AT-121·AT-122 실패 → `list_reports`(찾기 조건)·검색 색인·내보내기·검토·의견·인계(4.5) → 보안 시험, (가능하면) `ELN_TEST_PG=1` | 목록 찾기 칸, 스텁 제거, `helpers.newReport`로 기존 e2e 15개 갱신, e2e AT-123 |

## 7. 프론트엔드

### 7.1 경로와 타일

- `#/daily`(런처 타일 ID `daily` **그대로** — 서버 `LAUNCHER_IDS`·저장된 홈 배치를 안 건드린다) = `ReportsPage`. 타일 이름만 `노트 쓰기` → **`보고서`**(흐림 조건은 그대로 Author, D-28).
- `#/reports/{noteId}` = `ReportEditPage`(타일 없는 2단계 주소, `#/experiments/{id}`와 같은 방식, A-76). REVIEW_ONLY 세션에서는 `main.tsx`의 `blocked` 조건에 `#/reports/`를 더한다.
- `#/notes/{id}`(이력·읽기 화면)는 그대로.

### 7.2 `ReportsPage.tsx` — `<main>` `h1` `보고서`

1. 머리: 버튼 `새 보고서`(Author만; 누르면 `POST /notes` → `#/reports/{id}`; 422 `initials`면 그 문구를 `role="alert"`로) · **찾기 칸**(A-86): `검색`(제목·번호·본문 글자) 입력 · `작성자` select(`(전체)` + 사용자) · `만든 날` 시작~끝 날짜 · `내 것만` 체크박스. **프로젝트 select는 없다.**
2. 표 `aria-label="보고서 목록"`: 번호 · 이름(`제목_V2`) · 상태(작성 중/검토 중/반려/확정, 글자로) · 작성자 · 만든 날 · 고친 날. 행을 누르면 내 초안(`has_my_draft`이고 `DRAFT`)은 `#/reports/{id}`, 그 밖은 `#/notes/{id}`. 내 반려·확정 보고서 행에는 지금 `LockedCard`가 하던 `다시 작성`·`정정` 버튼(기존 끝점)을 둔다.
3. 빈 목록: "보고서가 없습니다. ‘새 보고서’로 시작하세요." 찾기 결과가 없으면 "조건에 맞는 보고서가 없습니다."

### 7.3 `ReportEditPage.tsx` + `NoteCard.tsx`

`ReportEditPage`는 `GET /notes/{id}/draft`로 카드 하나를 만들어 기존 `NoteCard`를 **한 장** 그린다(자동저장 큐·복구·충돌 안내·첨부·제출 창·표 삽입은 `NoteCard` 그대로). 404면 "볼 수 없는 보고서입니다."

`NoteCard`에서 바꾸는 것:
1. "새 노트" 상태(프로젝트 select로 만들기)를 지운다 — 만들기는 목록에서 한다.
2. 머리글: `{display_number}` · `{name} (초안)` · 옛 노트만 `옛 프로젝트 PAM · 이름`.
3. `실험번호`·`배합번호` select와 없음 사유를 지우고 **`<section aria-label="포함한 실험">`**(`IncludedExperiments`)를 둔다: 상태 글자(`실험을 아직 고르지 않았습니다` / `실험 n개` / `실험 없음`), 실험마다 `PAM-T260401 제목` + 발췌 기록(`11-11 14:02 목적·결과 No.1, No.3`) + `{번호} 빼기` 버튼(인라인 확인 "목록에서만 빠집니다. 본문에 넣은 내용과 첨부는 남습니다."), 연결이 0일 때만 체크박스 `이 보고서에는 실험이 없습니다`(`no_experiments`), 버튼 `실험 넣기`.
4. 제출 오류의 `experiments` 키를 이 영역 옆 `role="alert"`에 보인다.
5. 옛 초안에 `legacy_formulation`이 있으면 읽기 전용 한 줄 `이전 대표 배합: PAM-U-001 v2`.

### 7.4 `ExcerptDialog.tsx` — `role="dialog"` `aria-label="실험 내용 발췌"`

1. `ExperimentCombobox`(프로젝트 제한 없이 `GET /experiments?q=`)로 실험을 고른다. **제출된 실험만** 보인다(A-85): 응답의 `status`가 `SUBMITTED`가 아닌 행(내 초안)은 목록에서 뺀다 — 서버도 422로 막는다. 안내 한 줄 "제출한 실험만 넣을 수 있습니다." 고르면 `GET /experiments/{id}`를 읽는다.
2. 체크박스 6개: `목적` · `방법 및 조건` · `배합` · `결과 표` · `고찰 및 결론` · `첨부 n개`. 내용이 없는 것은 `disabled` + `(내용 없음)`. 글 항목은 앞 100자를 미리 보인다. 기본은 모두 꺼짐.
3. `배합`·`결과 표` 중 하나라도 켜면 **행 고르기**: `No.1 PAM-U-001 / PAM-U-014` 체크박스 목록 + `전체 선택`(기본 전체).
4. 버튼 `본문에 넣기`(체크가 0개면 글자가 `목록에만 넣기`) · `취소`. 누르면 **저장 큐를 먼저 비우고**(대기 중 자동저장 완료) 5.3을 부른다. `insert_at` = 편집기 커서가 있는 최상위 블록의 다음 번호, 커서가 없으면 `null`. 응답의 본문으로 편집기 내용을 바꾼다. 넣은 블록은 그 뒤 평범하게 고칠 수 있다(A-83, 잠금 표시 없음).
5. 409는 `role="alert"` "다른 창에서 먼저 고쳤습니다." + `다시 불러오기`. 422는 창 안 `role="alert"`. 포커스는 창 안에 가두고 Esc로 닫는다.

### 7.5 `PermissionsPage.tsx` — 이니셜 (A-84)

- **계정 추가** 영역: `이니셜` 입력(`aria-label="이니셜"`, `maxLength=5`, 입력을 대문자로 보임, 도움말 "영문 2~5자. 보고서 번호 앞에 붙습니다(예: HGD-261111-1)."). 비워 둘 수 있다.
- **사용자별 칸**: 이름 옆에 이니셜(없으면 `이니셜 없음`)을 보이고, 입력 `aria-label="{이름} 이니셜"` + 버튼 `{이름} 이니셜 저장`(기존 `변경 사유` 입력을 같이 쓴다). 422는 그 칸의 `role="alert"`. 안내 "바꿔도 이미 만든 보고서 번호는 그대로입니다."
- 본인(Manager) 칸도 같다 — 첫 계정은 여기서 자기 이니셜을 넣는다.

### 7.6 `api.ts`

```ts
export type IncludedExperiment = { id: string; code: string; title: string; project_code: string;
  excerpts: { at: string; parts: ExcerptPart[]; run_nos: number[] | null }[] };
export type ExcerptPart = "purpose" | "method" | "formulations" | "results" | "conclusion" | "attachments";
// Draft: project_* 는 string | null, name, experiments_state, no_experiments, experiments, legacy_formulation 추가; primary_* 6개 삭제
createNote(workDate, key, templateVersionId?) → Draft                 // projectId 인자 삭제
listReports({ scope, q, authorId, dateFrom, dateTo }) → ReportRow[]
excerpt(noteId, version, { experiment_id, parts, run_ids, insert_at }, key) → Draft
removeExperiment(noteId, experimentId, key) → void
// permissions: 사용자 타입에 initials: string, setInitials(userId, initials, reason, key)
```

## 8. 시험 계획 (AT-117 ~ AT-124, 마지막 사용 AT-116)

합성 데이터만 쓴다. 이 표는 착수 때 계획이며 실행 결과는 12장에 적었다(인수 시험 문서의 상태는 `미실행` 그대로).

| AT | 우선 | FR | 이름 | 확인 내용 | 어디서 |
|---|---|---|---|---|---|
| AT-117 | P1 | FR-031, NFR(구버전 호환) | 옛 노트 이관 (T32, A-51·A-85) | `notes/0005` `forward`: 제출된 실험에 `LINKED`인 초안 → 연결 1건(`excerpts []`), 초안 실험에 `LINKED` → 연결 없음·상태 `UNSET`·옛 열 값 유지, `NONE` → `no_experiments true`, `UNSET` 그대로, 두 번 실행해도 행 수 불변; `Note.project`·`display_number`·옛 개정본 스냅샷(`schema 1`)·해시 불변; `check_unique`가 중복 번호에서 멈춤; 같은 `display_number` 두 번째 저장은 `IntegrityError`; 옛 확정 노트의 이력·비교·복사 내용이 200이고 대표 실험·배합을 그대로 보임; 옛 체크포인트 복원이 옛 키를 무시하고 200; `test_upgrade.sh` 2A·2B 모두 "연결 1건·없음 1건·프로젝트 값과 번호 유지"; 옛 세트 복원 뒤 `GET /notes/{id}/draft`의 `experiments_state`가 `INCLUDED`/`NONE`, 사용자 `initials ""` | pytest `test_reports.py`(마이그레이션 함수 직접 호출), `test_upgrade.sh` |
| AT-118 | P1 | FR-031, FR-005 | 프로젝트 없는 보고서 만들기·번호 (T32, 규칙 2·3·8, A-84) | 이니셜 `HGD` 사용자가 `POST /notes` 본문 `{}` 201·`project_id null`·번호 `HGD-{오늘 yymmdd}-1`, 다음 `-2`; 다른 사용자(`KCS`)는 같은 날 `-1`부터; `work_date`를 과거로 보내도 번호 날짜는 오늘(서버 시계를 고정해 확인), 날짜가 바뀌면 다시 `-1`; 같은 요청키 재전송은 같은 노트·같은 번호; 같은 사용자의 동시 생성 2건이 `-1`·`-2`를 나눠 가짐; 그 번호가 이미 있으면 다음 `n`으로 건너뜀; **이니셜 없는 Author는 422** `initials` 문구이고 노트·카운터가 안 생김; 이니셜을 `HKD`로 바꾼 뒤 옛 보고서 번호는 `HGD-…` 그대로·새 보고서는 `HKD-…-1`; `HGD`를 넘겨받은 다른 계정이 같은 날 만들면 번호가 이어짐(겹치지 않음); 빈 초안 `PATCH` 200; `no_experiments true` 저장·`experiments_state NONE`; 옛 키 `primary_experiment_state` 422; Approver·REVIEW_ONLY 생성 403; 옛 노트(보관된 프로젝트)의 초안 저장은 409 그대로; 이니셜이 없어도 이미 있는 내 초안의 저장·제출은 200 | pytest `test_reports.py`, `test_note_creation.py` |
| AT-119 | P1 | FR-031 | 실험 넣기·발췌 (T32, A-71·A-82·A-83·A-85) | `build_blocks` 단위 시험: 제목 줄·출처 줄(실험번호·`No.1, No.3`·시각·이름), 부분 순서, 배합 표 `PAM-T260401#3`·`PAM-U-001 v2`·빈 칸 `—`, 결과 표 머리 `점도 (cP)`·셀 원문 `<5`·빈칸, 빈 부분 건너뜀, 약어 없는 옛 번호 `PAM · T260401`, 결과가 `body.validate`를 통과; 다른 프로젝트의 제출된 실험 2개를 한 보고서에 넣기 200; **내 초안 실험 422** `제출한 실험만 넣을 수 있습니다.`·무변화, 남의 초안 실험·`VOID`·없는 ID 404; `parts []`는 본문 불변·연결만; `insert_at 0`·`null`·범위 밖 422; 넣은 뒤 실험의 목적·셀을 고쳐도 `GET draft` 본문 불변; **넣은 블록의 글을 `PATCH`로 고쳐 저장 200**(A-83)이고 `excerpts` 기록은 그대로; 같은 실험 두 번 → 연결 1건·`excerpts` 2건; `attachments` → 보고서 첨부에 생김(두 번 넣어도 한 건); 남의 실험 행 `run_ids` 422; 크기 초과 422·무변화; 낡은 버전 409·무변화; 같은 요청키 재전송 재생·다른 본문 409; 연결이 생기면 `no_experiments false`; 연결 있는데 `no_experiments true` 422; 빼기 204·본문 그대로·상태 `UNSET`; 감사 `note.excerpted`·`note.experiment_removed` | pytest `test_reports.py` |
| AT-120 | P1 | FR-031, FR-011 | 제출 검사·스냅샷·이름 (T32, 규칙 4·5) | `UNSET` 제출 422 `experiments`; `no_experiments` 제출 201; 실험 1개 포함 제출 201; 배합번호 없이 제출 201; 방어 검사: 연결 행을 직접 만들어 초안 실험을 붙인 뒤 제출 422; 스냅샷 `schema 2`·`experiments[].project.code`·`excerpts`·`project null`·`name "제목_V1"`; 제출 뒤 실험을 고쳐도 개정본 해시·본문 불변; 정정 → 재제출 `revision_no 2`·같은 노트 ID·같은 번호·`name "제목_V2"`·V1 그대로; `report_name` 단위 시험(빈 제목); 복사(`copies`)가 새 ID·복사한 사람의 새 번호·`experiments` 항목만 포함 목록 복사·`formulation` 항목 422; 비교(diff)·복사 내용(clipboard)이 `schema 1`·`2` 모두 200 | pytest `test_reports.py`, `test_submission.py`, `test_note_copy.py` |
| AT-121 | P1 | FR-031, FR-032 | 보고서 공개 범위 (T32, A-69) | 남의 초안: `GET draft`·`excerpts`·`experiments` 삭제 404, 목록에 없고 `q`(본문 글자)로도 안 나옴; 제출 뒤 다른 Author·Approver가 목록·개정본 200, 쓰기 403; 남의 정정 중 초안은 404이고 목록 행은 마지막 제출본 제목(정정 중 본문 글자로 찾아지지 않음); REVIEW_ONLY 쓰기 403 `MODE_RESTRICTED`; 비로그인 403; Approver가 프로젝트 없는 보고서를 승인 200·자기 보고서 승인 거부; 프로젝트 없는 보고서에 의견 200 | pytest `security/test_report_permissions.py` |
| AT-122 | P2 | FR-031, FR-013 | 목록·찾기·인계 (T32, A-86) | `GET /notes`: 내 초안 + 모든 제출 보고서, `scope=mine`; `q`로 제목·번호·**본문 글자**(발췌해 넣은 글 포함)가 걸림; `author_id`; `date_from`·`date_to`(만든 날, 경계 포함); 잘못된 날짜 422; `project_id`를 보내도 걸러지지 않음(무시); `VOID` 제외; 행에 `created_date`; `GET /search`에서 포함한 실험번호로 보고서가 걸리고 `project_id` 필터는 옛 노트만; 프로젝트 범위 내보내기는 옛 노트만·노트 하나 내보내기는 프로젝트 없는 보고서도 200; `GET /notes/handover`에 프로젝트 없는 초안이 번호·담당자만 나오고 Manager 아니면 403, 인계 뒤 새 담당자가 저장 200 | pytest `test_reports.py`, `test_export_integrity.py`, `security/test_search_visibility.py` |
| AT-123 | P2 | FR-031, NFR(접근성) | 보고서 e2e (T32) | API로 프로젝트 2개·제출한 실험 2개(목적·배합 2행·결과 값)·초안 실험 1개 준비(작성자 이니셜 `HGD`) → 홈 `보고서` 타일 → `새 보고서` → 주소 `#/reports/…`, 머리 `HGD-{yymmdd}-1`·`(제목 없음)_V1 (초안)` → 제목 입력 → `저장됨` → `실험 넣기` → `실험 내용 발췌` 창에서 실험 검색(초안 실험은 목록에 없음)·선택 → `목적`·`결과 표` 체크, 행 `No.1`만 → `본문에 넣기` → 본문에 `출처: 실험 PAM-T260401 (No.1)`·표 셀 `10.7` → 넣은 문단에 글자를 더 쳐도 `저장됨`(A-83) → `포함한 실험`에 `실험 1개` → 다른 프로젝트 실험을 `목록에만 넣기` → `실험 2개` → 실험 화면에서 목적을 고치고 돌아와도 본문 그대로 → `PAM-T260401 빼기` → 확인 문구 → 하나 남음 → 결과 요약 없이 제출 → 오류 → 채우고 제출 → 목록에 `제목_V1`·`검토 중`, `검색`에 본문 글자를 넣어 찾아짐·`작성자`로 걸러짐·프로젝트 select 없음 → Approver 승인 → 작성자 `정정` → 제출 → `제목_V2`, 이력에 V1·V2 → 둘째 `새 보고서`는 `HGD-{yymmdd}-2` → 다른 Author에게 남의 초안은 목록에 없음 → 키보드만으로 발췌 창 열기·체크·넣기·Esc | e2e `report-page.spec.ts` |
| AT-124 | P1 | FR-031, FR-005 | 계정 이니셜 (T32, A-84) | `POST /users`에 `initials "hgd"` → `HGD` 저장, 생략 201·`""`; `PATCH /users/{uid}` 200·감사 `user.initials_changed`(전·후); `H`·`HGDKCS`·`H1D`·`홍길동` 422; 다른 계정의 `hgd`(대소문자 다름) 422, **비활성 계정의 이니셜도** 422; 넣은 뒤 빈 값 422; 같은 값 다시 저장은 감사기록 없음; Manager 아님 403; Manager 본인 것 200; `GET /users`·`/me`에 `initials`; 빈 이니셜 계정 여러 개가 UNIQUE에 안 걸림; 같은 요청키 재전송 재생. e2e: Manager가 계정 추가에 이니셜을 넣고, 기존 사용자 칸에서 이니셜을 넣어 저장 → 그 사용자가 `새 보고서`를 만들 수 있음; 이니셜 없는 Author는 `새 보고서`에서 안내 문구 | pytest `test_reports.py`(또는 계정 시험 파일), e2e `permissions.spec.ts` |

**기존 시험에서 바꿀 것:** 시험용 사용자를 만드는 공통 도구가 이니셜을 넣게 한다(안 넣으면 노트를 만드는 모든 시험이 422). `POST /notes`에 `project_id`를 보내는 곳(응답 번호 `PAM-0001` 단정 포함), `GET /notes?work_date=`, 대표 실험·배합 `LINKED/NONE` 저장·제출 단정(백엔드 7개 파일 37곳), AT-066·AT-067(복제·후속) 문구, e2e 15개 파일의 `노트 추가` → 프로젝트 선택 흐름(`helpers.newReport`), `daily-notes.spec.ts`(FR-007 하루 여러 카드)는 **목록 화면 시험으로 대체**하고 "카드별 저장 격리"는 `autosave.spec.ts`가 한 장 기준으로 유지한다. 검증 명령은 T30 9장과 같다.

추적표: `FR-031 → T32 → AT-117~AT-124`, `FR-005 → AT-118·AT-124`, `FR-011 → AT-120`, `FR-032 → AT-121`, `FR-013 → AT-122`. FR-007(날짜별 다중 노트)은 A-56으로 대체됐음을 PRD에 적는다.

## 9. 위험 요소

| 위험 | 대응 |
|---|---|
| **기존 시험이 넓게 깨진다**(노트 만들기가 모든 흐름의 첫 단계: 백엔드 37곳, e2e 15개 파일 + 이니셜 없는 시험 사용자) | 순서 1에서 시험 도구에 이니셜을 먼저 넣고, 순서 3에서 백엔드 시험을 고치고, e2e는 `helpers.newReport` 하나로 모은다. T32에서 가장 큰 비용이다 |
| **배포 직후 아무도 보고서를 못 만든다**(기존 계정의 이니셜이 비어 있음) | 배포 절차에 "Manager가 사용자·권한 화면에서 전원의 이니셜을 넣는다"를 넣는다(CHANGELOG·운영 문서). 422 문구가 할 일을 알려 준다. 이미 있는 초안의 저장·제출은 막지 않는다 |
| **이니셜을 바꾸거나 넘겨 번호가 헷갈림**(같은 `HGD-…`가 두 사람 것) | 번호는 유일하고 작성자는 노트에 따로 있다(`author_user`). 이니셜은 계정 전체에서 유일(비활성 포함, O-45)이라 넘겨받으려면 Manager가 먼저 앞 사람 것을 바꿔야 한다. 변경은 감사기록 |
| **`display_number` UNIQUE 추가가 옛 데이터에서 실패** | 옛 번호는 `약어-순번`으로 유일하게 만들어졌다. `check_unique`가 먼저 확인해 겹치면 번호를 적고 멈춘다. 적용 전 백업 |
| **프로젝트 NULL을 모르는 코드**가 500(`note.project.code`, `snapshot["project"]["code"]`) | 4.5 점검 목록 + AT-121·AT-122가 프로젝트 없는 보고서로 검토·의견·검색·내보내기·이력·비교·복사를 한 번씩 지난다. `ExportJob.project_id`·노트 표 삽입은 **읽지 못해 확인 필요** |
| **발췌한 글을 본문에서 고쳐 실험과 달라짐** | A-83(책임자 결정). 출처 줄·`excerpts` 기록·감사기록으로 무엇을 언제 넣었는지 남고, 검토자가 실험 화면과 대조한다 |
| **실험을 뺐는데 본문에 발췌 글이 남음** → 출처 줄은 있으나 포함 목록에 없음 | 화면 확인 문구. 감사기록에 `excerpted`·`experiment_removed`가 모두 남는다 |
| **목록의 본문 글자 찾기가 남의 초안을 드러냄** | 새 질의를 쓰지 않고 `search.services`의 가시성 규칙을 그대로 지난다. AT-121이 남의 초안·정정 중 초안의 글자로 확인. 그 서비스를 재사용할 수 있는지는 **확인 필요** |
| **프로젝트로 보고서를 못 찾음**(A-86) | 책임자 결정. 포함한 실험번호는 검색 색인에 들어가므로 `노트 찾기`에서 실험번호로는 찾아진다 |
| **체크포인트 복원이 포함 목록을 되돌리지 않음** | 2.4. 체크포인트는 A-56 삭제 대상. 본문은 복원된다 |
| **큰 결과 표 발췌로 본문 한도 초과** | 422 + 행 고르기. 한도는 기존 값 |
| **`notes/0005`를 되돌릴 수 없음**(프로젝트 없는 보고서가 생긴 뒤) | 적용 전 백업, CHANGELOG 주의 |
| **O-20(Approver 본인 보고서 승인) 미결** — 결정 시점이 "T32 착수 전" | A-61로 Approver는 새 보고서를 못 쓰므로 과거에 쓴 것만 해당. 임시 기준(다른 Approver 없으면 Manager) 그대로, 이 작업은 건드리지 않는다 |
| PostgreSQL 미실행 | T30과 같은 제약. SQLite 결과만 적고 PG 미실행을 기록 |

## 10. 문서 갱신 목록 (구현 뒤 같은 변경에서, 오케스트레이터용)

| 문서 | 고칠 곳 |
|---|---|
| `docs/product/prd.md` | FR-031 비고 "T32 구현(날짜), AT-117~AT-124, 명세 링크; 목록은 제목·작성자·날짜·본문으로 찾음(A-86)". FR-007 "A-56으로 대체(보고서 목록 + 편집 화면)". FR-005 비고(새 번호 `이니셜-yymmdd-n`, A-84)·FR-023 비고(복제 항목) |
| `docs/decisions/decision-log.md` | **A-83·A-84·A-85·A-86**(2026-11-11 확정, 내용은 11장; 마지막 A는 A-82임을 2026-11-11 확인) · 새 **D-38**(T32 구현 모델: ① `Note.project` NULL 허용, 옛 값 유지 ② 번호 = `ReportCounter(이니셜, 날짜)` 잠금 + `display_number` UNIQUE, 날짜는 만든 날(서버·서울), 이니셜은 만드는 시점 값 ③ `User.initials`(대문자 저장·빈 값 아닌 것끼리 UNIQUE·Manager가 추가/수정·바꿔도 옛 번호 불변·첫 계정은 화면에서 직접) ④ 포함한 실험 = `NoteExperiment` 연결 표 + `no_experiments`, 상태는 계산 ⑤ 발췌 = 기존 본문 노드 + 출처 줄 + `excerpts` 기록 + 감사기록, 새 노드 종류 없음 ⑥ 넣는 실험은 `SUBMITTED`만, 제출 검사는 `UNSET` 거부 + 방어 검사 ⑦ 스냅샷 `schema 2`, 읽기는 1·2 둘 다 ⑧ `primary_*` 열 유지·미사용 ⑨ 이름 `report_name` 표시값 ⑩ 목록 찾기 = 제목·번호·작성자·만든 날 + 본문은 기존 검색 색인, 프로젝트 헬퍼 없음 ⑪ 타일 ID `daily` 유지·이름 `보고서`, 편집은 `#/reports/{id}` ⑫ 새 action 없음) · 새 **O-44·O-45·O-46**(11장) · 임시 번호 O-40~O-43은 이 명세 초안에만 있었으므로 결정 기록에 **올리지 않는다**(번호는 다시 쓰지 않는다) · A-51 비고 "T32 구현(날짜), D-38; 번호 A-84, 목록 A-86" · A-56 비고 "T32에서 하루 작성 화면·대표 실험/배합 대체 완료, 나머지는 O-44" · A-71 비고 "T32 구현, AT-119; 넣은 뒤 고칠 수 있음(A-83)" · A-69 비고 "보고서 초안 AT-121" · A-59 비고 "계정 화면에 이니셜(A-84)" · D-06·D-07 "A-51·T32로 대체" · O-20 결정 시점 갱신 |
| `docs/plans/traceability.md` | 8장 끝의 추적 줄 |
| `docs/testing/acceptance-and-operations.md` | §2 표에 AT-117~AT-124(상태 `미실행`), 대표 실험·배합·하루 작성 화면을 쓰는 기존 AT 문구(AT-051·AT-066·AT-067 등), 구버전 호환 절에 `notes/0005`·`accounts/0005`·복원 보정 확인 줄, **배포 절차에 "전원 이니셜 지정"** |
| `docs/design/data-model.md` §6·계정 절 | `User.initials`, `Note.project` NULL·`display_number` UNIQUE, `ReportCounter`, `NoteExperiment`, `no_experiments`, 스냅샷 `schema 2`, `primary_*` "미사용(옛 데이터)" |
| `docs/design/api-and-permissions.md` | 5.2~5.6 끝점, `DraftView` 키 변경, `GET /notes` 쿼리, 규칙표 비고(대상 SYSTEM, 이니셜은 `users.manage`). 정책 버전 그대로 |
| `docs/product/functional-spec.md` | 하루 작성 화면 절을 보고서 목록·편집 화면으로 교체(화면 ID는 새로 붙이고 옛 ID는 "대체됨"으로 남김), 제출 필수 검사 표, 사용자·권한 화면의 이니셜 칸, 번호 규칙 |
| `docs/design/architecture.md` | 모듈 표에 `notes/excerpts.py`, `features/reports` |
| `docs/design/t30-experiment-page-spec.md`·`t31-experiment-results-spec.md` | "보고서 발췌(T32)" 범위 밖 줄에 "T32 구현(날짜)" |
| `docs/design/t35-minimal-permissions-spec.md` | 계정 추가·역할 화면 절에 "이니셜(A-84, T32)" 한 줄 |
| `docs/plans/sketch-pages-plan.md` | §2 "보고서 생성…" 행 "T32 해소", §4 T32 행 "구현(날짜), 명세 링크, AT; ‘프로젝트 기준 목록’은 A-86으로 두지 않음", §5 `_V{n}` 행, §8.1 두 행 "완료" |
| `docs/plans/implementation-plan.md` | `#### T32. 보고서 페이지` 절·작업 기록 |
| `CHANGELOG.md`, `CLAUDE.md` | 날짜·요약·AT 번호·`notes/0005` 되돌림 주의·배포 뒤 이니셜 지정 / 첫 단락 "T32 구현(날짜), T33·T34는 아직", **규칙 2·3·4 아래 인용문의 "T32 완료 전까지 이전 규칙" 문장 삭제**, 규칙 1에 번호 모양을 적을지는 오케스트레이터 판단 |

## 11. 결정 반영과 남은 결정 필요

### 11.1 결정 반영 (2026-11-11 확정, 이 명세 초안의 임시 기준 → A-83~A-86)

| 결정 | 내용 | 이 명세에 반영된 곳 |
|---|---|---|
| **A-83** (초안 O-41) | 발췌해 넣은 내용은 **고칠 수 있는 평범한 보고서 본문**이다. 출처 줄·발췌 기록·감사기록은 남긴다 | 2.1, 4.2 끝, 7.4 ④, AT-119·AT-123, 9장. 임시 기준 그대로 확정 |
| **A-84** (초안 O-42) | 새 보고서 번호 = **`{이니셜}-{yymmdd}-{n}`**(홍길동 → `HGD-261111-1`, 같은 사람·같은 날 둘째 `-2`, 다른 사람은 따로 1부터). 날짜는 만든 날(서버·서울, 소급 없음). 이니셜은 계정마다 Manager가 넣는 값(영문 대문자 2~5자, 계정 전체에서 유일·대소문자 무시). 이니셜 없는 계정은 만들기 422. 옛 노트 번호는 그대로 | 2.2(`User.initials`·`ReportCounter(이니셜, 날짜)`·`display_number` UNIQUE), 2.3, 4.1, 5.2·5.6, 7.2 ①·7.5, AT-118·AT-124, 9장 3행. 임시 기준(`R-0001`)과 **다름**. 설계 제안으로 더한 것: 이니셜은 Manager가 바꿀 수 있고 이미 발급한 번호는 불변·발급은 만드는 시점 값, 첫 계정은 화면에서 직접 넣음(`createsuperuser` 불변) |
| **A-85** (초안 O-40) | **제출한 실험만** 넣고 발췌한다(초안 실험 불가). 제출 검사는 "상태가 미선택이 아님"으로 줄고 방어 검사만 남긴다 | 3장, 4.2 ①, 4.3, 5.3(422), 2.3 ⑤(초안 실험에 걸린 옛 연결은 옮기지 않음), 7.4 ①, AT-117·AT-119·AT-120·AT-123. 임시 기준(본인 초안 허용)과 **반대** |
| **A-86** (초안 O-43) | 보고서 목록에 **프로젝트 필터를 두지 않는다.** 제목·작성자·날짜·본문 글자로만 찾는다 | 1장, 4.4(`in_project` 헬퍼 삭제와 그 이유), 5.5, 7.2, AT-122·AT-123, 9장. 임시 기준(포함 실험의 프로젝트로 거르기)과 **반대** |

### 11.2 남은 결정 필요 (임시 기준 포함)

구현은 임시 기준으로 진행할 수 있다.

| ID | 질문 | 임시 기준(이 명세가 따른 것) | 답이 달라지면 | 언제까지 |
|---|---|---|---|---|
| O-44 | A-56의 나머지 삭제(전자서명·재인증, 체크포인트, 복사 한 노트 제한, `CLOSED`, 자료 묶음 스키마)를 T32에 넣는가 (2026-11-11 답 없음) | 넣지 않는다. T33 뒤 **정리 작업 하나**로(D-29 "스키마 삭제는 한 번에") | T32에 넣으면 제출 창·`reviews`·`accounts` 재인증·e2e가 더 바뀐다 | T33 착수 전 |
| O-45 | **비활성(퇴사) 계정의 이니셜**을 새 계정이 다시 쓸 수 있는가 | 못 쓴다(유일 검사에 비활성 계정 포함). 꼭 필요하면 Manager가 퇴사자 이니셜을 다른 값으로 바꾼 뒤 준다 — 옛 번호는 그대로 | "쓸 수 있다"면 UNIQUE 조건에 `is_active` 추가 한 줄(같은 날 번호는 카운터가 이니셜 기준이라 그래도 안 겹친다) | 첫 퇴사자가 생길 때 |
| O-46 | 목록에서 찾는 **"날짜"**는 어느 날짜인가 | **만든 날**(번호에 든 날짜). 업무일·제출일·승인일로는 찾지 않는다 | 업무일이면 `work_date`(초안)·스냅샷 `work_date`(제출본)로 거르는 조건 하나를 바꾸거나 더한다 | 순서 6 전 |

## 12. 구현 편차 (2026-11-11)

구현하면서 위 장들과 다르게 하거나 위 장에서 "확인 필요"로 남긴 것을 정한 점이다. 모두 **설계 제안**(D-38의 세부)이다.

| # | 곳 | 구현 |
|---|---|---|
| 1 | 5.6 `PATCH /users/{uid}` | 사유는 본문 `reason`(기존 역할 변경 `PUT /users/{id}/roles`와 같은 방식)이다. 없으면 422 |
| 2 | 5.5 검토자 후보 | 새 경로 `GET /reviewers`를 더했다(프로젝트 없음). 옛 `GET /projects/{pid}/reviewers`는 남겼다 |
| 3 | 5.5 `has_my_draft` | 내가 **현재 담당자**일 때만 true다. 인계 뒤 원래 작성자는 false(목록에서 편집 화면 대신 열람 화면으로 간다) |
| 4 | 5.5 목록 정렬·적재 | 정렬은 내 노트면 작업 초안 `updated_at`, 남의 노트면 마지막 제출 시각(내림차순, 200건). 목록은 큰 열(`body_json`·스냅샷 전체)을 읽지 않는다 |
| 5 | 3장·4.5 프로젝트 상태 검사 | 프로젝트 없는 보고서는 프로젝트 상태(`ACTIVE`/`ARCHIVED`) 검사를 건너뛴다. 옛 노트는 기존 규칙(보관된 프로젝트 409) |
| 6 | 4.5 내보내기 | `ExportJob.project_id`를 NULL 허용으로 바꿨다(`exports/0002_export_project_null`). scope `NOTE`는 프로젝트 없는 보고서도 되고, scope `PROJECT`는 그 프로젝트의 옛 노트만 담는다 |
| 7 | 감사 조회(한계) | 프로젝트별 감사 조회(`GET /audit-events?project_id=`)에는 프로젝트 없는 보고서의 이벤트가 나오지 않는다. 전체 조회에는 나온다 |
| 8 | 감사 조회(보안 리뷰) | 한 번도 제출하지 않은 보고서의 `note.*` 이벤트는 작성자·담당자 외에는 숨긴다(초안 규칙 A-69) |
| 9 | 5.3 발췌 | `insert_at`이 본문 길이를 넘으면 끝에 붙인다(편집기가 끝에 빈 문단을 두기 때문 — 5.3의 "범위 밖 422"를 바꿈). 음수는 422. `parts`가 빈 배열이면 무시(연결만). 발췌·빼기는 노트 행을 잠그고 `DRAFT`인지 다시 확인한다. 같은 요청키 재전송은 저장된 결과를 돌려준다 |
| 10 | 5.5·5.6 입력 한도 | 목록 `q`가 200자를 넘으면 422, 극단 날짜(파싱은 되지만 범위 밖)도 422. 계정 추가에서 같은 이니셜을 동시에 넣으면 DB UNIQUE가 막고 422 |
| 11 | 2.4 개정본 비교 | 비교(diff)는 `schema 1`·`2`를 같은 형식(실험 번호 목록 / 없음 / 미선택)으로 맞춘 뒤 비교한다. 대표 배합은 비교하지 않는다 |
| 12 | 4.1 첫 계정 이니셜 | `createsuperuser`는 그대로다. Manager가 사용자·권한 화면에서 자기 이니셜을 넣는다. e2e 시작 스크립트(`start-backend.mjs`)는 시험 계정에 이니셜(`RSC`, `MBR`)을 넣는다 |
| 13 | 7장 화면 | 타일 `daily`의 이름은 `보고서`, 목록은 `#/daily`, 편집은 `#/reports/{id}`(기존 `NoteCard`를 한 장 재사용). `DailyWorkspace.tsx`·`cardStore.ts`는 삭제했다. 프로젝트 없는 보고서의 배합표 불러오기(4.5 마지막 행 "확인 필요")는 불러오기 창 안에서 프로젝트를 고른다. 프로젝트 화면에 "프로젝트 없는 보고서 담당 인계" 영역(`GET /notes/handover`)을 두었다 |

**4.4 "확인 필요" 해소:** 목록의 본문 글자 찾기는 새 색인 없이 기존 검색 색인(`SearchDocument`)과 그 가시성 규칙을 쓴다(AT-121·AT-122에서 남의 초안·정정 중 초안 글자가 걸리지 않음을 확인하는 시험을 두었다).

**시험 결과(2026-11-11):**

- 백엔드(SQLite): `pytest -q` 475 passed, 9 skipped.
- `ELN_TEST_PG=1`(내장 PostgreSQL): 구현 1차(리뷰 수정 전) 전체 478 passed. 리뷰 수정 뒤에는 관련 시험 파일 4개만 돌려 67 passed — 수정 뒤 PG 전체는 미실행.
- `manage.py makemigrations --check`: 변경 없음.
- `bash ops/restore/test_upgrade.sh`: 통과.
- e2e: 73 passed(전체)
