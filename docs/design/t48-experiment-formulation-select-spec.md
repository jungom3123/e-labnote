# T48 배합 선택 창·탭 이름·설명글 정리·표 디자인·실험·원료 목록 구현 명세

> 설계 제안 · 작성 2026-11-21(T48, 책임자 결정 반영, 미구현) · 갱신: 2026-11-21(14장 추가: T48-l·T48-m·T48-n) · 관련: [DESIGN.md](../../DESIGN.md), [T47 명세](t47-formulation-notifications-tone-spec.md), [T34 명세](t34-workspace-tabs-spec.md), [T30 명세](t30-experiment-page-spec.md), [T31 명세](t31-experiment-results-spec.md), [T29 명세](t29-formulation-page-spec.md), [기능 명세](../product/functional-spec.md), [결정 기록](../decisions/decision-log.md), [인수 시험](../testing/acceptance-and-operations.md), [API·권한](api-and-permissions.md)

**번호 재배정(2026-11-22, 책임자 요청):** main에 먼저 들어온 탭 사이드바 명세(당시 T48, 지금 [T50 명세](t50-tab-sidebar-spec.md))가 A-153·D-73·O-91~O-94·AT-202~AT-207을 써서, 이 문서의 번호를 겹치지 않게 옮겼다 — A-153~A-163 → **A-172~A-182**, D-73~D-84 → **D-74~D-85**, O-91~O-102 → **O-95~O-106**, AT-202~AT-218 → **AT-223~AT-239**. 코드·시험의 주석도 같이 바꿨다.

프론트엔드 개발자와 백엔드 개발자가 이 문서만 보고 구현하기 위한 작업 지시서다. 책임자가 2026-11-21에 정한 것은 10장의 **A-172~A-179** 초안에, 구현 방법은 **설계 제안 D-74~D-82**에, 책임자 판단이 필요한 것은 **결정 필요 O-95~O-101**(임시 기준 포함)에 적었다. 이 번호들은 결정 기록에 아직 없다(마무리 단위에서 옮긴다). 같은 날 더해진 요청 셋(서버·백업 문구, 전체 보기 화면, 파일 놓는 자리)은 14장에 따로 적었다 — **A-180~A-182**, **D-83~D-85**, **O-102~O-106**, **AT-236~AT-239**. 요구사항에 없어 이 문서가 정한 것은 **(가정)** 으로 표시했다. 줄 번호는 `feat/report-edit-ux`의 918e147 기준이며 조금 어긋날 수 있다(컴포넌트·글자로 찾는다). 아직 아무것도 구현·실행하지 않았다.

이 문서에서 쓰는 말:

- **실험 화면**: `#/experiments/{id}`, `frontend/src/features/experiments/ExperimentDetailPage.tsx`.
- **배합표**: 프로젝트에 속한 배합 목록 하나(예: `상도`, `하도`). **배합표 화면**: `#/formulations`, `features/formulation-table/FormulationTablePage.tsx`.
- **배합**: 배합표의 한 행(배합번호 하나). 서버 id는 `formulation_id`.
- **실험의 배합 표**: 실험 화면 `배합` 구역의 표(`table[aria-label="시험 행"]`).
- **행(No.)**: 실험의 배합 표와 결과 표의 한 행(실험 차시). 서버 id는 `run_id`, 번호는 `run_no`.
- **배합 칸**: 실험의 배합 표의 열 하나(서버의 `slots` 항목, 1~6개). 한 행의 한 배합 칸에는 배합이 하나 들어간다.
- **칸과 배합표의 연결**: 배합 칸이 "어느 배합표의 배합을 담는 칸인지"를 적어 둔 값(`slots[].table_id`).
- **연결 없는 칸**: 이 연결 값이 없는 배합 칸(T48 이전에 만든 실험의 칸 전부, 새 실험의 첫 칸).
- **배합 선택 창**: `배합 선택` 버튼이 여는 모달.
- **배합 선택 반영 명령**: 배합 선택 창의 `저장`과 끌어다 놓기가 부르는 서버 명령 하나(6.2).
- **들어 있는 배합**: 실험의 어느 행·어느 배합 칸에든 지금 들어 있는 배합.
- **설명글**: 화면에 늘 보이는, 값이 아닌 안내 문장. **사용 방법**(어떻게 쓰는지), **덧붙인 정보**(사실·결과), **문제**(잘못된 입력·실패), **당연한 말**(없어도 뜻이 통하는 말) 넷으로 나눈다.
- **안내 자리**: 입력칸 아래에 늘 비워 두는 한 줄(`.field-msg`, T47).
- **자료 표**: 자료를 행과 열로 보여 주는 표(4.9의 목록). 보고서 본문 안의 표는 자료 표가 아니다.
- **도구 줄**: 배합표 화면에서 표 바로 위의 한 줄(왼쪽 `단위`, 오른쪽 `열 추가`·`행 추가`·`저장`).
- **구역**: 위 1px 선이 있는 `.panel` + `h2`. **구역 머리**: `h2`와 그 오른쪽 끝 버튼이 있는 줄(`.panel-head`). **화면 머리**: `h1`이 있는 줄(`.page-head`).
- **작업 단위**: 이 작업을 나눈 조각(T48-a ~ T48-n. T48-l·T48-m·T48-n은 14장).
- **Aside 점검**: Aside 브라우저로 실제 화면을 열어 DOM 좌표·계산된 스타일을 재는 일(A-135).

## 1. 목표와 끝난 모습

1. 보고서 목록(`#/daily`)의 `찾기`에 `내 것만` 체크박스가 없고, 라벨이 `검색어`·`작성자`·`from`·`to`다.
2. 탭 이름: 작성 중인 실험은 `실험 작성`, 제출된 실험은 `실험`, 보고서 편집(`#/reports/{id}`)은 `보고서 작성`, 보고서 열람(`#/notes/{id}`)은 `보고서`. 같은 이름의 탭이 여럿 생길 수 있다.
3. 실험 화면 `h1` 아래 줄은 `실험일 {날짜} · {작성자 이름}`이고, 제출된 실험에만 뒤에 ` · 제출됨`이 붙는다.
4. 실험의 배합은 `배합` 구역 머리 오른쪽의 `배합 선택` 버튼 하나로 넣고 뺀다. 배합 선택 창에서 배합표를 고르고 배합을 체크해 `저장`하면, 서버가 배합표마다 배합 칸을 찾아(없으면 만들어) 넣는다. 체크를 풀면 그 배합이 빠진다. 배합번호 글자 입력, 키보드 집어 놓기 목록, `배합 칸 추가` 버튼은 없다. 배합 칸 이름 고치기는 남는다.
5. 배합표 화면에서 끈 배합을 실험의 배합 표 **어디에 놓아도** 그 배합의 배합표에 맞는 배합 칸에 들어간다.
6. 실험 화면의 설명글이 규칙대로 자리를 옮겼다: 사용 방법은 `?`, 덧붙인 정보는 `i`, 문제는 안내 자리, 당연한 말은 없음. 구역은 `배합`(오른쪽 `배합 선택`) · `결과 데이터`(오른쪽 측정 템플릿 선택칸 + `열 추가`) · `첨부`.
7. 모든 화면의 설명글이 같은 규칙으로 정리되고, 설명글이 입력칸 아래에 다시 생기면 실패하는 자동 검사가 있다.
8. 사용자·권한 화면의 `계정 추가` 옆에 `?` 툴팁이 있다.
9. 자료 표가 같은 규칙을 따른다: 숫자는 오른쪽 정렬·같은 폭 숫자, 단위는 머리에만, 칸은 세로 가운데, 행 높이 44px, 행 동작은 맨 오른쪽 칸의 아이콘 버튼, 표는 페이지 폭을 채우고 `비고`가 남는 폭을 가진다, 빈 표는 표 안의 한 행으로 알린다. 배합표 화면은 표 바로 위 도구 줄 하나에 `단위`·`열 추가`·`행 추가`·`저장`이 있다.
10. 실험·원료 화면(`#/catalog`)은 목록 표만 남는다: 머리글을 눌러 정렬하고, 긴 표는 머리 행이 고정되며, `새 실험`·`원료 등록`은 버튼 → 모달이다.

**바꾸지 않는 것**: 권한 규칙(실험 쓰기는 Author이면서 만든 사람, 초안은 만든 사람만 본다 — A-69·A-72), 화면 주소, 실험번호·배합번호 형식, 행(No.) 번호를 다시 쓰지 않는 규칙, 넣을 때 그 시점의 최신 버전을 고정하는 규칙, 결과 값이 있는 행의 배합을 바꿔도 값은 그 행에 남는 규칙(A-80), 서버의 `POST /experiments/{id}/formulation-links`(번호 글자 입력 `text`·행 지정·`clear` 방식 모두 남긴다 — 화면만 쓰지 않는다), 서버의 보고서 목록 `scope=mine`, 계정 만들기 권한(Manager만, A-52 ⑤·A-59 — 스스로 가입 없음), 배합표 화면의 새 행 저장·잠금·붙여넣기 동작(A-145·A-146), 감사기록 코드. 백엔드 변경은 6장·8장에 적은 것뿐이다.

## 2. 지금 상태

### 2.1 보고서 목록 — `features/reports/ReportsPage.tsx`

| 책임자 결정 | 지금(줄) |
|---|---|
| `내 것만` 삭제(화면만) | 19줄 상태 `mine`, 38줄 `listReports({ mine, … })`, 76줄 `filtered`에 `mine`, 99~101줄 체크박스 |
| `만든 날 시작` → `from`, `만든 날 끝` → `to` | 97·98줄 |
| `검색` → `검색어` | 89줄(`placeholder="제목·번호·본문"`, `data-coach`) |

`frontend/tests/e2e/`에 `내 것만`·`만든 날 시작`·`만든 날 끝`을 글자로 찾는 시험은 없다(확인함). `검색어` 라벨은 `#/search` 화면에서 이미 쓴다(`search.spec.ts`·`flat-design.spec.ts`·`note-clipboard.spec.ts`) — 다른 화면이라 겹치지 않는다.

### 2.2 탭 이름 — `features/workspace/*`, `features/nav/TopBar.tsx`

- 탭의 처음 이름은 `main.tsx` 94줄 `useWorkspace(me.id, hash, screenTitle, flash)`가 넘기는 `screenTitle`(`TopBar.tsx` 17~19줄)이 정한다: `#/notes/…` → `보고서 열람`, `#/reports/…` → `보고서 작성`, `#/experiments/…` → `실험`. 같은 함수가 상단 줄의 화면 제목(`.screen-title`)에도 쓰인다(`main.tsx` 201줄).
- 화면이 불러온 뒤 이름을 바꾸는 곳은 둘이다: `ExperimentDetailPage.tsx` 107줄 `tab?.setTitle(exp.code)`(실험번호), `history/NoteHistoryPage.tsx` 109줄 `tab?.setTitle(snap.display_number)`(보고서 번호). 보고서 편집 화면은 이름을 바꾸지 않는다(지금도 `보고서 작성`).
- 이름을 저장하는 곳: `workspace/state.ts`의 `open()`(48~54줄, 탭을 만들 때 `titleOf(hash)`)과 `setTitle()`(125줄). 탭 이름은 `sessionStorage`에 함께 저장된다.

### 2.3 실험 화면 — `features/experiments/ExperimentDetailPage.tsx`

| 책임자 결정 | 지금(줄) |
|---|---|
| 머리 아래 줄 | 309줄: `{프로젝트 코드} · 실험일 {날짜} · {작성자} · 초안 · 나만 볼 수 있어요` 또는 `… · 제출됨 · 모두 볼 수 있어요` |
| 배합번호 글자 입력 삭제 | 394~395줄 `FormulationEntry`(파일 `FormulationEntry.tsx`: `넣을 칸`·`배합표(숫자만 입력할 때)`·`배합번호 입력`·`넣기`·`넣지 못한 번호`) |
| 키보드 집어 놓기 삭제 | 396줄 `FormulationPicker`(파일 `FormulationPicker.tsx`: `배합 고르기`·`배합 목록`), 343줄 `{칸} 칸에 놓기`, 369~371줄 `No.{n} {칸}에 놓기`, 43줄 상태 `picked` |
| `배합 칸 추가` 삭제 | 393줄 |
| 배합 칸 이름 고치기 유지 | 335~340줄(`칸 {n} 이름`, 포커스를 잃으면 `putSlots`) |
| 끌어다 놓기는 표 어디든 | 110~141줄: `[data-formulation-drop]`이 머리 칸(334줄, `data-slot-id`)과 행의 칸(363줄, `data-slot-id`·`data-run-id`)에만 있다. 머리 칸에 놓으면 그 배합 칸에 넣고, 행의 칸에 놓으면 그 칸 하나를 바꾼다 |
| 설명글 | 388줄 `행이 없어요. 배합번호를 넣으면 행(No.)이 생겨요.`, 358줄 행 머리의 `small`(배합번호를 ` / `로 이은 글 — 같은 행의 칸에 같은 글이 있다) |

- 그 밖의 줄 안 동작: 344~347줄 `칸 지우기`(배합 칸이 둘 이상일 때), 366~367줄 칸마다 `비우기`, 377~383줄 `행 삭제`(결과 값이 있으면 400~403줄 확인 창).
- `slotName`(배합 칸 이름이 비면 `배합`)은 `FormulationEntry.tsx` 15줄에 있고 `ExperimentDetailPage.tsx`가 가져다 쓴다.
- `experiments/ResultTable.tsx`: 40줄 `h2`, 42~62줄 한 줄 양식(측정 템플릿 선택칸·새 버전 안내·`열 추가`), 68줄 `배합을 넣으면 행(No.)이 생겨요.` / `측정 템플릿을 고르거나 열을 추가하세요.`(표 대신 문단), 88줄 행 머리 `small`(배합번호), 99줄 `small` `집계 제외`, 175줄 `small` `저장 안 됨`.
- `experiments/AttachmentsArea.tsx`: 59줄 라벨 `파일 올리기 (PDF·DOCX·XLSX·CSV·TXT·PNG·JPEG, 50 MiB 이하)`, 63줄 `여기로 파일을 끌어다 놓아도 돼요.` + 초안일 때 ` 제출하면 모두에게 공개돼요.`.
- `screen-consistency.spec.ts`의 화면 목록에 실험 화면은 **이미 있다**(71~78줄, 이름 `실험`). 다만 행도 첨부도 없는 빈 실험으로만 잰다.

### 2.4 서버 — `backend/apps/catalog/experiments.py`, `models.py`, `api.py`

- 배합 칸은 `Experiment.slots`(JSON, `models.py` 44줄)의 `[{ "id", "name" }]`이고 기본값은 `[{ "id": "s1", "name": "" }]`(28~29줄). 칸과 배합표의 연결은 없다.
- `put_slots`(307~340줄)는 요청의 `{id, name}`으로 칸 목록을 **통째로 다시 만든다**(331줄). 칸에 다른 값을 더하면 이름을 고칠 때 사라진다.
- `_load_into`(178~190줄, 새 실험의 `copy_from`과 `load-from`이 같이 쓴다)는 행이 없을 때 원본 실험의 칸 목록을 그대로 복사한다(186줄). 원본은 다른 프로젝트의 실험일 수 있다.
- `link_formulations`(477~517줄)는 배합 칸 하나(`slot_id`)에 넣는 명령이다. 넣는 순서는 그 칸이 빈 행부터(run_no 순), 모자라면 새 행(502~513줄). 여러 배합표의 배합을 한 번에, 또는 넣기와 빼기를 한 번에 하는 명령은 없다.
- `delete_run`(545~568줄)은 결과 값·표용 시료·배합 연결·행을 지운다. 옛 시료나 로트 기록이 있는 행은 409다(554~555줄).
- 실험 보기의 `runs[].has_results`는 "그 행에 시료가 있다"이고, 표용 시료는 값이 모두 비면 지워진다(`results.py` 216~219줄). 따라서 `has_results`가 참이면 그 행에 결과 값이 하나 이상 있다.
- **번호 글자 입력(`text`)을 쓰는 곳(조사 결과)**: 제품 코드에서는 `FormulationEntry.tsx` 한 곳뿐이다. 이전 실험에서 불러오기(`load_from`)와 붙여넣기 이관(`apps/imports`)은 쓰지 않는다. 시험은 쓴다 — e2e의 자료 준비 셋(`result-comparison.spec.ts` 31·34줄, `report-table-format.spec.ts` 23줄, `report-page.spec.ts` 23줄), pytest(`test_experiment_links.py`, `test_comparisons.py` 59·116·144줄, `security/test_experiment_permissions.py` 38·67줄). 그래서 서버의 `text` 방식은 그대로 둔다.
- `GET /projects/{id}/formulations`(배합 자동완성)는 측정 결과 화면(`analytics/ComparisonPage.tsx` 458줄)도 쓴다. 그대로 둔다.

### 2.5 배합표 화면과 표 CSS

- `FormulationTablePage.tsx`: 구역 머리 377~380줄(`h2` + `저장`), `단위` 381~394줄, 표 400~453줄(머리 마지막 칸 408줄에 `열 추가`), 표 아래 454~458줄 `행 추가`. 저장된 행의 동작 494~508줄(작은 글자 버튼 `수정`, 아이콘 버튼 `복사`). 칸 입력 폭은 인라인 숫자다(427·439·443·489·492줄: 88·128·160px). 397줄 툴팁 글에 `‘배합 고르기’`가 있다.
- `styles.css`: 145줄 `table { display: block; overflow-x: auto; … }`, 146줄 `th, td { padding: var(--space-sm) var(--space-md); vertical-align: top; }`, 628줄 `.scroll-x { overflow-x: auto; }`, 647~648줄 `.panel-head`(오른쪽으로 미는 것은 직계 `button`뿐), 687줄 `tr.locked input`, 689줄 `.row-actions`.
- 지금 표는 `display: block`이라 **페이지 폭을 채우지 않는다**. 입력칸(40px)과 칸 위아래 여백(6px)으로 입력이 있는 행은 53px이다. 44px을 가리키는 이름 붙은 토큰은 없다.
- `features/home/icons.tsx`에 `copy`·`up`·`down`은 있고 **`수정`·`삭제`에 쓸 아이콘은 없다**.

### 2.6 실험·원료 화면 — `features/catalog/CatalogPage.tsx`

| 구역 | 지금 | 줄 |
|---|---|---|
| 화면 머리 아래 | 문단 `원료·로트·배합·문서의 출처 관계만 관리해요. 재고 수량·보관 위치는 다루지 않아요.` | 72 |
| `실험` | `experiments/ExperimentsPanel.tsx`: 찾기 칸(56~64줄) + 표 `실험 목록`(66~78줄) + `h3` `새 실험` 인라인 양식(79~96줄: 프로젝트·실험일·제목·이전 실험에서 불러오기·주요 버튼 `만들기`) | 74 |
| `원본 파일` | `assets/AssetsPanel.tsx`: 라벨 `파일 올리기 (PDF·…, 50 MiB 이하)` + 파일 입력(68~71줄) + `ul` 목록(72~81줄) | 76 |
| `원료` | `ul`(원료마다 고르는 버튼) + 인라인 양식 `원료 등록`(원료 코드·원료명·공급사) | 77~88 |
| `로트` | 원료를 골랐을 때만: `ul` + 인라인 양식 `로트 등록`(공급사 로트) | 89~95 |
| `옛 자료실 배합` | 있을 때만: 문단 + `ul`(읽기 전용) | 96~103 |

문서(`/source-documents`)·시료(`/samples`)를 입력하는 묶음은 이 화면에 **없다**(서버 끝점만 있다). 손댈 것이 없다.

### 2.7 사용자·권한 화면 — `features/permissions/PermissionsPage.tsx`

196줄 `h2` `계정 추가`, 197~202줄 한 줄 양식, 203~208줄 만든 뒤의 링크 상자와 그 위 `small` `초기 암호 설정 링크예요. 본인에게 직접 전달하세요.`.

## 3. 공통 부품

새 공통 부품은 넷이다. 모달·확인 창·툴팁은 있는 것을 쓴다(`features/feedback/Wizard.tsx`, `features/feedback/ConfirmDialog.tsx`, `features/nav/Hint.tsx` — 셋 다 고치지 않는다).

### 3.1 자료 표의 CSS(D-80) — `styles.css` 맨 끝, T48-i가 넣는다

`styles.css`는 **T48-i만 고친다.** 다른 작업 단위는 아래 클래스 이름을 그대로 쓴다(이름은 이 문서로 고정한다).

```css
/* 자료 표(A-178): 페이지 폭을 채우고, 넘치면 감싼 .scroll-x가 가로로 넘긴다. 행 높이·세로 가운데·숫자 오른쪽 */
:root { --row-h: 44px; --table-max-h: 70dvh; } /* O-98: 새 토큰 둘 */
table.data { display: table; width: 100%; border-collapse: separate; border-spacing: 0; }
table.data :is(th, td) { height: var(--row-h); padding-block: 0; vertical-align: middle; }
table.data :is(th, td):not(.fill) { white-space: nowrap; }
table.data :is(th, td).num, table.data td.num input { text-align: right; font-variant-numeric: tabular-nums; }
table.data :is(th, td).fill { width: 100%; }
table.data td.fill input { width: 100%; }
table.data :is(th, td).row-act { text-align: right; }
table.data tr.editing > * { background: var(--c-line); }
table.data td.empty { color: var(--c-text-sub); }
/* 정렬 머리글: 머리 칸 전체가 버튼. 글자 모양은 머리글 그대로 */
table.data th button.sort { display: inline-flex; align-items: center; gap: var(--space-xs); min-height: var(--row-h); padding: 0; border: 0; background: none; color: inherit; font: inherit; }
/* 머리 행 고정: 표를 감싼 상자가 세로로 스크롤한다 */
.scroll-x.sticky-head { max-height: calc(var(--table-max-h) / var(--pane-zoom, 1)); overflow-y: auto; }
.scroll-x.sticky-head thead th { position: sticky; top: 0; z-index: 1; background: var(--c-bg); }
/* 구역 머리 오른쪽: 버튼뿐 아니라 묶음도 오른쪽 끝으로 */
.panel-head > :is(.field-row, .actions) { margin-left: auto; }
/* 한 줄 양식 오른쪽 끝의 버튼 묶음(배합표 화면의 도구 줄) */
.field-row > .actions { margin-left: auto; }
```

| 클래스 | 붙이는 곳 | 뜻 |
|---|---|---|
| `table.data` | 자료 표의 `<table>`. 반드시 `<div className="scroll-x">` 안에 둔다 | 4.9의 규칙이 걸린다 |
| `num` | 숫자 열의 `th`와 `td` | 오른쪽 정렬·같은 폭 숫자 |
| `fill` | 남는 폭을 가질 열 하나의 `th`와 `td`(`비고`가 있으면 `비고`) | 남는 폭 |
| `row-act` | 맨 오른쪽 행 동작 칸의 `th`와 `td` | 오른쪽 정렬 |
| `editing` | 새 행과 고치는 중인 행의 `tr` | 면색(`--c-line`) **(가정: 책임자가 말한 "면색"을 선·면색 `--c-line`으로 읽었다 — O-98)** |
| `empty` | 빈 표의 한 행에 든 `td`(`colSpan` = 열 수) | 보조 글자색 |
| `sticky-head` | 머리 행을 고정할 표를 감싼 `.scroll-x` | 상자 높이 한도 + 머리 행 고정 |

- 입력칸은 지금처럼 바탕색 면이다. `editing` 행에서는 면색 위에 놓인다(입력 테두리 대비 3.37:1 — DESIGN.md의 기준 3:1은 넘지만 여유가 작다. 12장).
- 행 높이는 **최소 높이**다. `fill` 열의 긴 글이 PC에서 줄바꿈되면 그 행은 더 높아진다. 767px 이하에서는 입력칸이 44px이라 입력이 있는 행은 선까지 45px이다.
- 머리 행 고정에 그림자를 쓰지 않는다(금지). `border-collapse: separate`라 머리 칸의 아래 선이 머리 칸과 함께 붙어 있다.
- 행 동작 아이콘 둘을 `features/home/icons.tsx`에 더한다(24px 듀오톤, 주선 `currentColor` + 보조 면 35% — `copy`와 같은 문법) **(가정: 그림은 프론트엔드 개발자가 그리고 Aside 점검에서 24px로 뜻이 읽히는지 본다)**: `edit`(연필), `trash`(휴지통).

### 3.2 정렬 머리글(D-81) — 새 파일 `features/table/sort.tsx`, T48-j가 만든다

```tsx
export type SortState<K extends string> = { key: K; dir: "asc" | "desc" } | null; // null = 서버가 준 순서

/** 화면에 받은 행만 정렬한다(서버에 다시 묻지 않는다). */
export function useSort<T, K extends string>(rows: T[], value: (row: T, key: K) => string | number | null): { sorted: T[]; sort: SortState<K>; toggle: (key: K) => void };

/** 정렬 머리 칸: <th scope="col" aria-sort> 안의 버튼 하나. */
export function SortTh<K extends string>(props: { k: K; sort: SortState<K>; onToggle: (key: K) => void; className?: string; children: ReactNode }): JSX.Element;
```

- `toggle(key)`: 다른 열 → 그 열 오름차순, 같은 열 오름차순 → 내림차순, 같은 열 내림차순 → `null`(서버 순서) **(가정)**. 정렬 상태는 저장하지 않는다(화면을 다시 열면 서버 순서) **(가정)**.
- 비교: 숫자는 크기, 글자는 `a.localeCompare(b, "ko", { numeric: true })`. `null`과 빈 글자는 어느 방향이든 맨 뒤.
- `SortTh`가 그리는 것: `<th scope="col" aria-sort="ascending" | "descending" | "none" className={className}><button type="button" className="sort">{children}<span aria-hidden="true">{▲ | ▼ | 빈 글자}</span></button></th>`. 방향은 `aria-sort`와 글자(▲·▼)로 말한다(색만으로 알리지 않는다).

### 3.3 배합 선택 창(D-76) — 새 파일 `features/experiments/FormulationSelectDialog.tsx`, T48-e가 만든다

4.5에 적는다. `Wizard`를 단계 하나로 쓴다(T47의 표 창·열 추가 창과 같은 방식).

### 3.4 설명글 자동 검사(D-79) — T48-g가 만든다

5.3에 적는다. 정적 시험 하나(`frontend/src/design/captions.test.ts`)와 화면 시험의 검사 항목 하나(`screen-consistency.spec.ts`).

## 4. 작업 단위별 바꿀 내용

### 4.1 T48-a 보고서 목록 찾기 칸(A-172) — `features/reports/ReportsPage.tsx`

1. 19줄 상태 `mine`과 99~101줄 체크박스(`label.check-label`)를 지운다. 38줄은 `listReports({ mine: false, q: q.trim(), authorId, dateFrom, dateTo })`, 50줄 의존 목록과 76줄 `filtered`에서 `mine`을 뺀다. `features/daily-notes/api.ts`(`ReportQuery.mine`, `scope=mine`)와 서버는 **고치지 않는다**(A-152가 `내 실험만`에 한 것과 같다).
2. 라벨 글자만 바꾼다: 89줄 `검색` → `검색어`, 97줄 `만든 날 시작` → `from`, 98줄 `만든 날 끝` → `to`. 툴팁은 달지 않는다. `placeholder`·`data-coach`·입력 종류(`type="date"`)는 그대로다.
3. 칸 순서는 그대로다: `검색어` · `작성자` · `from` · `to`.

**알고 받아들인 것(책임자)**: `내 것만`은 넘겨받은 초안도 보여 줬다. `작성자` 선택칸은 최초 작성자만 거르므로, 넘겨받은 보고서만 따로 모아 보는 길은 화면에서 없어진다.

### 4.2 T48-b 탭 이름(A-173, D-78)

| 탭의 화면 | 이름 |
|---|---|
| 실험 화면, 실험이 초안(`status === "DRAFT"`) | `실험 작성` |
| 실험 화면, 실험이 제출됨(`SUBMITTED`, 내 것이든 남의 것이든) | `실험` |
| 보고서 편집 `#/reports/{id}` | `보고서 작성` |
| 보고서 열람 `#/notes/{id}` | `보고서` |

1. `features/nav/TopBar.tsx`에 더한다. `screenTitle`은 고치지 않는다(상단 줄의 화면 제목 `보고서 열람`은 그대로다 **(가정: 책임자 결정은 탭 이름만이다)**).

   ```ts
   /** 탭 이름(A-173). 상단 줄의 화면 제목과 달리 보고서 열람 탭은 `보고서`다. */
   export const tabTitle = (hash: string) => (hash.startsWith("#/notes/") ? "보고서" : screenTitle(hash));
   ```

2. `main.tsx` 94줄: `useWorkspace(me.id, hash, tabTitle, flash)`.
3. `history/NoteHistoryPage.tsx` 109줄을 `useEffect(() => { tab?.setTitle("보고서"); }, []);`로 바꾼다(이전에 저장된 탭 이름 — 보고서 번호 — 이 남지 않게).
4. `ExperimentDetailPage.tsx` 107줄을 `useEffect(() => { if (exp) tab?.setTitle(exp.status === "DRAFT" ? "실험 작성" : "실험"); }, [exp?.status]);`로 바꾼다. **이 한 줄은 같은 파일을 고치는 T48-c가 함께 넣는다**(9.2).
5. 실험을 제출하면 그 자리에서 탭 이름이 `실험 작성` → `실험`으로 바뀐다(4번의 의존 값이 `status`다).
6. 보고서 편집 탭은 주소만으로 `보고서 작성`이다. 반려된 보고서를 다시 쓰거나 확정본을 정정하는 중이어도 같다 **(가정)**.
7. `workspace/state.ts`·`Workspace.tsx`·`TabBar.tsx`는 고치지 않는다. 같은 이름의 탭이 여럿이면 탭의 `닫기`·`새로 고침` 버튼 이름(`{이름} 탭 닫기`)과 탭 한도 안내(`‘{이름}’ 탭을 닫았어요.`)도 같아진다(책임자가 받아들임, 12장).

### 4.3 T48-c 실험 머리 줄(A-174) — `ExperimentDetailPage.tsx` 309줄

```tsx
<p>실험일 {exp.work_date ?? "—"} · {exp.owner.display_name}{!draft && " · 제출됨"}</p>
```

- 자리는 지금 그대로(`PageHead` 바로 아래). 프로젝트 코드(`PAM`)와 `초안 · 나만 볼 수 있어요`·`모두 볼 수 있어요`는 없다. 초안에는 상태 글자가 붙지 않는다.
- `제출` 버튼 옆 `i` 툴팁(`제출하면 로그인한 모든 사람이 봐요.`, 305줄)과 제출 확인 창의 글은 그대로다.

### 4.4 T48-d 서버: 칸과 배합표의 연결, 배합 선택 반영 명령(D-74·D-75)

계약은 6장, 구현 메모는 8장.

### 4.5 T48-e 배합 선택 창과 끌어다 놓기(A-175, D-76·D-77)

**지우는 것**

- 파일 `experiments/FormulationEntry.tsx`, `experiments/FormulationPicker.tsx`. `slotName`은 `experiments/api.ts`로 옮긴다(글자 그대로).
- `ExperimentDetailPage.tsx`: 상태 `picked`·`unresolved`, `placeRef`, `link`·`place`(229~251줄), 343줄 `{칸} 칸에 놓기`, 369~371줄 `No.{n} {칸}에 놓기`, 393줄 `배합 칸 추가`, 394~396줄, 366~367줄 칸마다의 `비우기` **(가정 — O-97: 체크를 푸는 것으로 대신한다)**.
- `experiments/api.ts`: 쓰는 곳이 없어지는 `linkFormulations`·`LinkBody`·`Unresolved`. `searchFormulations`·`FormulationHit`(측정 결과 화면이 쓴다)·`deleteRun`·`putSlots`는 남긴다.

**남기는 것**: 배합 칸 이름 입력칸(`칸 {n} 이름`, 335~340줄), `칸 지우기`(344~347줄, 지금 조건 그대로 — O-96), `행 삭제`(모양은 4.6), 빈 칸 경고 문단, 결과 안내 문단(`p[role="status"][aria-label="배합 넣기 결과"]`).

**`experiments/api.ts`에 더하는 것**

```ts
export type Slot = { id: string; name: string; table_id: string | null };
export const slotName = (s: Slot) => s.name || "배합";
/** 배합 선택 반영 명령(6.2). ids = 저장한 뒤 실험에 들어 있어야 하는 배합 전부. */
export const selectFormulations = (id: string, version: number, formulationIds: string[], key: string) =>
  api.put<Experiment>(`${e(id)}/formulations`, { expected_row_version: version, formulation_ids: formulationIds }, key);
```

**화면이 계산하는 값**(`ExperimentDetailPage.tsx`의 작은 함수 둘)

- `included(exp)`: 들어 있는 배합의 `formulation_id` 전부(중복 없이). `exp.runs[].formulations[배합 칸 id]`가 `null`이 아닌 것에서 모은다. 배합표가 없는 옛 배합(`table_id`가 `null`)도 포함한다 — 빼먹으면 저장할 때 그 배합이 빠진다.
- `doomed(exp, ids)`: `ids`로 저장하면 지워질 행 = 들어 있는 배합 가운데 **하나라도** `ids`에 없는 행(O-95 답: 행을 통째로 지운다). 서버의 규칙(6.2의 2단계)과 같아야 한다.

**구역 머리**

```tsx
<div className="panel-head">
  <h2>배합{writable && <> <Hint kind="help" text={…4.6의 글…} /></>}</h2>
  {writable && <button type="button" disabled={working} onClick={() => setSelecting(true)}>배합 선택</button>}
</div>
```

`배합 선택`은 보조 버튼이다(이 화면의 주요 버튼은 화면 머리의 `제출`). 쓸 수 없는 사람에게는 그리지 않는다.

**배합 선택 창** — `FormulationSelectDialog.tsx`

```tsx
export function FormulationSelectDialog(props: {
  exp: Experiment;
  tables: TableSummary[];                         // 실험의 프로젝트에 속한 배합표(지금 화면이 읽는 `listTables(exp.project_id)`)
  onSave: (ids: string[]) => Promise<string | null>; // null = 성공 또는 창 밖에서 알린 실패(창을 닫는다), 글 = 창 안에 보일 입력 오류(창을 연 채)
  onClose: () => void;
})
```

1. `Wizard` 단계 하나: `title` = 단계 `name` = `배합 선택`, `finishLabel="저장"`. 아래 줄은 `Wizard`가 그리는 `취소`와 주요 `저장`이다.
2. 본문(위에서부터):
   - `<label>배합표 <select>`: 선택지는 `props.tables`(글자 `[code, name, role].filter(Boolean).join(" · ")` — 배합표 화면의 선택칸과 같다). 처음 값은 첫 배합표 **(가정)**.
   - 고른 배합표의 배합 목록: `getTableById(배합표 id)`의 `rows`를 받은 순서대로. `<ul className="check-list" aria-label="배합 목록">`, 줄마다 `<li><label className="check-label"><input type="checkbox" /> {배합번호}</label><span>{비고}</span></li>`. 체크박스의 이름은 배합번호다.
   - 값이 없는 배합(`version_id`가 `null`)은 `disabled`이고 배합번호 뒤에 ` (값 없음)`을 붙인다. 이미 체크돼 있는 것은 풀 수 있어야 하므로 막지 않는다.
   - 배합표가 하나도 없으면 선택칸·목록 대신 `<p role="status">배합표가 없어요.</p>` **(가정)**. 고른 배합표에 배합이 없으면 목록 대신 `<p role="status">배합이 없어요.</p>`.
   - 목록을 읽지 못하면 `showError(e)`로 알리고 목록은 비운다.
3. 체크 상태는 **창 전체의 배합 id 집합 하나**다. 처음 값은 `included(props.exp)`(이미 들어 있는 배합은 체크된 채 열린다). 배합표를 바꿔도 집합은 그대로라 다른 배합표에서 한 체크가 남는다. 배합표를 빨리 바꿀 때 늦게 온 응답은 버린다.
4. 단계의 `ready`: 집합이 처음 값과 다르다(바뀐 것이 없으면 `저장` 비활성) **(가정)**.
5. `저장`을 누르면:
   - `doomed(props.exp, ids)` 가운데 `has_results`가 참인 행이 있으면 **서버에 보내기 전에** `ConfirmDialog`를 띄운다: `title="{No.2, No.5} 행을 삭제할까요?"`, `detail="{No.2, No.5}의 결과값도 함께 지워져요."`, `confirmLabel="삭제"`(행 번호는 `No.{run_no}`를 `, `로 잇는다). `취소`면 배합 선택 창으로 돌아가고 체크는 그대로다. `삭제`면 `props.onSave(ids)`.
   - 결과 값이 없는 행만 지워지면 묻지 않고 `props.onSave(ids)`.
   - `onSave`가 글을 돌려주면 창을 연 채 `Wizard`의 `footNote`에 `<p role="alert">{글}</p>`. `null`이면 `props.onClose()`.
6. `Wizard`의 `busy`는 보내는 동안 참이다. `ConfirmDialog`는 배합 선택 창이 열린 채 그 위에 뜬다(둘 다 네이티브 `<dialog>`의 `showModal()`이라 나중에 연 것이 위에 온다). `ConfirmDialog`는 `ul`·`p`·`tr` 안에 두지 않는다.

**화면 쪽 저장 함수**(`ExperimentDetailPage.tsx`, 배합 선택 창과 끌어다 놓기가 같이 쓴다)

```ts
/** 배합 선택 반영 명령을 보내고 화면을 맞춘다. 반환: null = 성공 또는 맨 위에 알린 실패, 글 = 입력 오류(422 + fields) 문장 */
async function saveSelection(ids: string[]): Promise<string | null>
```

- 지금의 `write()`(쓰기를 하나씩 줄 세우고 `expected_row_version`을 붙인다)로 `selectFormulations`를 부른다. 요청키는 `newRequestKey()`.
- 성공: `apply(응답)`, 결과 안내 문단에 글을 쓴다. 글은 보내기 전 화면 값으로 만든다 — 넣은 수 `a` = `ids` 중 들어 있지 않던 것, 뺀 수 `r` = 들어 있던 것 중 `ids`에 없는 것, 지워진 행 = `doomed`. `a > 0`이면 `{a}개를 넣었어요.`, `r > 0`이면 `{r}개를 뺐어요.`, 지워진 행이 있으면 `{No.2, No.5} 행을 지웠어요.`를 빈칸 하나로 잇는다.
- 422이고 `fields`가 있으면(`isFieldError`) `Object.values(fields).join(" ")`를 돌려준다. 그 밖의 오류(409·403·404·연결 끊김)는 지금의 `fail()`이 맨 위에 알리고(409는 `다시 불러오기` 버튼), `null`을 돌려준다.

**끌어다 놓기**(T34의 약속 `workspace/formulationDrag.ts`는 고치지 않는다)

1. `data-formulation-drop`을 머리 칸·행의 칸에서 떼고, **실험의 배합 표를 감싼 `div.scroll-x` 하나**에만 붙인다(쓸 수 있는 사람일 때만). `data-slot-id`·`data-run-id`는 없앤다. 놓을 자리 강조(2px 포인트 점선)는 표 전체에 걸린다. 행이 없는 표(머리 행 + 빈 행)에도 놓을 수 있다. `배합` 제목이나 표 밖에 놓으면 지금처럼 아무 일도 없다.
2. 110~141줄의 듣는 함수는 다음으로 줄인다: 실험이 없거나 `busy`면 `done(false)` → `projectId !== exp.project_id`면 결과 안내 문단에 `다른 프로젝트의 배합은 놓을 수 없어요.`(지금 그대로)와 `done(false)` → 끈 배합 중 들어 있지 않은 것 `add`를 고른다 → `add`가 비면 결과 안내 문단에 `이미 들어 있는 배합이에요.`와 `done(false)` **(가정)** → `saveSelection([...included(exp), ...add])`가 `null`을 돌려주고 오류가 없었으면 `done(true)`, 입력 오류 글을 돌려주면 그 글을 결과 안내 문단에 쓰고 `done(false)`.
3. 끌어다 놓기는 넣기만 한다(빼지 않으므로 확인 창이 없다). 특정 행의 칸 하나를 골라 바꾸는 길은 화면에서 없어진다(O-97).
4. **키보드 대안(WCAG 2.5.7)**: 배합 선택 창의 체크박스가 끌기의 키보드 대안이다(Tab으로 옮기고 Space로 체크). 지운 집어 놓기 목록을 대신한다.

### 4.6 T48-f 실험 화면 설명글·배치(A-176)

끝난 모습:

```
main.page
├─ PageHead  title=`[{실험번호}]`  meta=저장 상태  오른쪽: 초안 폐기 · 이전 실험에서 불러오기 · 제출 + i
├─ p   `실험일 {날짜} · {작성자}`[` · 제출됨`]                                   ← 4.3
├─ p[role="alert"](오류) · p[role="status"](불러오기 결과)
├─ section.panel.form-groups   제목 · 목적 · 방법 및 조건 · 고찰 및 결론        ← 그대로
├─ section.panel[aria-label="배합"][data-step="배합"]
│   ├─ div.panel-head   h2 `배합` + ?        |  `배합 선택`
│   ├─ p[role="status"][aria-label="빈 칸 경고"]
│   ├─ div.scroll-x[data-formulation-drop] > table.data[aria-label="시험 행"]
│   └─ p[role="status"][aria-label="배합 넣기 결과"]
├─ section.panel[aria-label="결과 데이터"][data-step="결과 데이터"]
│   ├─ div.panel-head   h2 `결과 데이터` + ?  |  div.field-row: select(이름 `측정 템플릿`) · `열 추가`
│   ├─ p[role="status"]   `새 버전 v{n} 있음` + `최신 버전으로 바꾸기`           ← 있을 때만
│   ├─ ItemPicker                                                             ← `열 추가`를 눌렀을 때(지금 그대로)
│   └─ div.scroll-x > table.data[aria-label="결과 표"]
└─ section.panel[aria-label="첨부"][data-step="첨부"]
    ├─ h2 `첨부` + ?
    ├─ div.field   span.label-row( label `파일 올리기` + i )  +  input[type="file"]
    └─ ul(첨부 목록)
```

| # | 지금(파일:줄) | 바꾼 뒤 |
|---|---|---|
| 1 | `ExperimentDetailPage.tsx:388` `행이 없어요. 배합번호를 넣으면 행(No.)이 생겨요.` | 표 안의 빈 행은 `행이 없어요.`만(`td.empty`). 방법은 `배합` `h2` 옆 `?`(쓸 수 있는 사람에게만): `‘배합 선택’에서 배합표를 고르고 넣을 배합을 체크하세요. 배합을 넣으면 행(No.)이 생겨요. 체크를 풀면 그 배합이 빠져요.\n배합표 화면과 좌우로 나눠 놓고 번호 칸을 끌어다 놓아도 돼요.` |
| 2 | `ExperimentDetailPage.tsx:358` 행 머리의 `small`(배합번호 이음) | 삭제(같은 행의 칸에 같은 글이 있다) **(가정)**. 결과 표의 행 머리 `small`(`ResultTable.tsx:88`)은 남긴다(그 표에는 배합 칸이 없다) |
| 3 | `ResultTable.tsx:68` `배합을 넣으면 행(No.)이 생겨요.` / `측정 템플릿을 고르거나 열을 추가하세요.` | 표를 늘 그린다. 행이 없으면 표 안의 한 행 `행이 없어요.`, 행은 있는데 열이 없으면 표 안의 한 행 `열이 없어요.` **(가정: 글)**. 방법은 `결과 데이터` `h2` 옆 `?`(쓸 수 있는 사람에게만): `배합을 넣으면 행(No.)이 생겨요. 측정 템플릿을 고르거나 ‘열 추가’로 열을 만든 뒤 값을 넣으세요.` |
| 4 | `ResultTable.tsx:42~62` 한 줄 양식 | 구역 머리 오른쪽으로 옮긴다. 선택칸은 보이는 라벨 없이 `aria-label="측정 템플릿"`, 빈 값 선택지의 글은 `(없음)` → `측정 템플릿 없음` **(가정: 라벨이 없어도 읽히게)**. `열 추가`는 그 오른쪽. 새 버전 안내와 `최신 버전으로 바꾸기`는 구역 머리 아래 한 줄(`p[role="status"]`) **(가정)** |
| 5 | `ResultTable.tsx:63` 읽기만 하는 사람의 `측정 템플릿 {이름} v{n}` | 그대로(자료 값) |
| 6 | `ResultTable.tsx:99` `small` `집계 제외` | 그대로(값마다 달라지는 상태 표시). 5.3의 허용 목록에 넣는다 |
| 7 | `ResultTable.tsx:175` `small` `저장 안 됨` | 문제이므로 `<span role="status" className="field-error"> 저장 안 됨</span>`(표 칸 안의 오류 모양) |
| 8 | `AttachmentsArea.tsx:59` `파일 올리기 (PDF·DOCX·XLSX·CSV·TXT·PNG·JPEG, 50 MiB 이하)` | 라벨 `파일 올리기` + 라벨 옆 `i`: `PDF·DOCX·XLSX·CSV·TXT·PNG·JPEG, 50 MiB 이하`. `Hint`가 버튼이라 `.field` + `.label-row`로 라벨과 입력칸을 나눈다(사용자·권한 화면의 `이니셜`과 같은 방식, `aria-describedby`로 잇는다) |
| 9 | `AttachmentsArea.tsx:63` `여기로 파일을 끌어다 놓아도 돼요.` | `첨부` `h2` 옆 `?`(쓸 수 있는 사람에게만): `파일을 고르거나 이 구역으로 끌어다 놓으세요.` |
| 10 | `AttachmentsArea.tsx:63` ` 제출하면 모두에게 공개돼요.` | 삭제(`제출` 버튼 옆 `i`가 이미 말한다) |
| 11 | `ExperimentDetailPage.tsx:425` 불러오기 창의 `목적·방법이 덮어써져요. 배합은 다시 골라야 해요.` | 그대로(동작 앞의 경고 띠) |

**자료 표 규칙을 실험 화면의 두 표에 적용**(클래스는 3.1)

- 둘 다 `<div className="scroll-x">` 안의 `table.data`.
- 실험의 배합 표: 열은 `No.` · 배합 칸들 · 행 동작. 마지막 머리 칸은 `<th className="row-act"><span className="sr-only">동작</span></th>`(지금의 `관리` 글자 대신) **(가정)**. 행의 `행 삭제` 글자 버튼은 `<IconButton label={`No.${n} 삭제`} icon={<LauncherIcon id="trash" />} … />`로 바꾼다(이름은 지금의 `aria-label` 그대로, 결과 값이 있으면 확인 창을 띄우는 동작도 그대로). 칸의 글은 `{배합번호} v{버전}`(+ ` · 새 버전 v{n} 있음`), 빈 칸은 `배합 없음` — 지금 그대로.
- 결과 표: 종류가 숫자(`NUMBER`)인 열의 `th`·`td`에 `num`. 단위는 지금처럼 머리에만 있다(`{이름} ({단위})`). 머리 칸의 `열 빼기`는 그대로 둔다 **(가정: 열에 딸린 동작이라 행 동작 규칙의 대상이 아니다)**.
- 칸 입력 폭의 인라인 값(`ResultTable.tsx:154`의 96px)은 손대지 않는다(O-98).

**간격**: 구역 사이는 `.panel`의 규칙(`--gap-section`), 구역 제목과 그 아래 내용은 8px, 구역 안에 `h3` 묶음은 없다(`--gap-group`이 걸릴 곳 없음). 화면 코드에 간격 숫자·인라인 `margin`을 쓰지 않는다. `screen-consistency.spec.ts`의 구역 간격 검사가 그대로 통과해야 한다.

### 4.7 T48-g 모든 화면 설명글 정리와 자동 검사(A-176, D-79)

5장의 분류표대로 옮기고 5.3의 검사 둘을 넣는다. 분류표의 줄마다 **맡는 작업 단위**가 적혀 있다 — 다른 작업 단위가 고치는 파일의 줄은 그 작업 단위가 고친다(파일이 겹치지 않게).

### 4.8 T48-h 사용자·권한 툴팁(A-177) — T48-g에 합친다

한 줄짜리 변경이고 T48-g가 같은 파일(`PermissionsPage.tsx` 205줄)을 고치므로 **T48-g에 합쳤다.**

- 196줄: `<h2>계정 추가 <Hint kind="help" text="Manager가 계정을 만들고 암호 설정 링크를 전해요. 받은 사람이 링크에서 암호를 정해요." /></h2>` **(가정: `계정 추가`가 구역 제목과 버튼 두 곳에 있는데, 툴팁은 구역 제목 옆에 둔다 — T47의 `기존 시트 붙여넣기`와 같은 자리)**.
- 205줄의 `small`은 지운다(툴팁과 바로 아래 링크 상자가 같은 말을 한다).
- 계정 만들기는 지금처럼 Manager만 한다. 스스로 가입하는 화면·끝점은 만들지 않는다.

### 4.9 T48-i 표 디자인 기본 정리와 배합표 도구 줄(A-178, D-80)

**규칙이 걸리는 자료 표**

| 표 | 파일 | T48에서 | 맡는 작업 단위 |
|---|---|---|---|
| `배합표` | `FormulationTablePage.tsx:400` | 적용 | T48-i |
| 붙여넣기 미리보기 | `FormulationTablePage.tsx:559` | 적용(읽기 전용: `num`은 숫자 열, `fill`은 `비고`) | T48-i |
| `시험 행`(실험의 배합 표) | `ExperimentDetailPage.tsx:329` | 적용 | T48-f |
| `결과 표` | `ResultTable.tsx:70` | 적용 | T48-f |
| `실험 목록` | `ExperimentsPanel.tsx:66` | 적용 | T48-j |
| 원료 · 로트 · 원본 파일 · 옛 자료실 배합(지금은 `ul`) | `CatalogPage.tsx`, `AssetsPanel.tsx` | 표로 바꾸며 적용 | T48-j |
| `보고서`(목록) · `감사 이벤트` · `비교 표` · 보고서 열람 화면의 표 | `ReportsPage.tsx:109`, `history/AuditPage.tsx:43`, `analytics/ComparisonPage.tsx:312`, `history/NoteHistoryPage.tsx:196` | 규칙의 대상이지만 **T48에서는 손대지 않는다 (가정 — O-101)** | — |

**규칙에서 빼는 표**: 보고서 본문 안의 표(`body/BodyView.tsx:56`, 본문 편집기의 표 — `.rich-body`·`.note-body` 안), 내보내기 파일 안의 표. 사용자가 서식을 정하는 문서 내용이다(A-106).

**규칙**(자료 표마다 같다)

1. 숫자 열은 오른쪽 정렬·같은 폭 숫자(`num`). 입력칸 안의 숫자도 같다. 단위는 머리에만 쓴다(칸에 단위를 붙이지 않는다).
2. 모든 칸은 세로 가운데, 행 높이는 `--row-h`(44px).
3. 행 동작은 맨 오른쪽 칸(`row-act`)에 모으고 툴팁 달린 아이콘 버튼(`IconButton`)으로 한다. 그 머리 칸은 `<span className="sr-only">동작</span>`.
4. 표는 감싼 상자의 폭을 채운다. `비고` 열이 있으면 `비고`가, 없으면 제목·이름 열이 남는 폭을 가진다(`fill`) **(가정: `비고`가 없는 표의 `fill` 열)**. `fill`이 없는 표(실험의 배합 표·결과 표)는 열들이 폭을 나눠 가진다.
5. 행이 없는 표는 머리 행 아래에 표 안의 한 행(`<tr><td className="empty" colSpan={열 수}>…없어요.</td></tr>`)으로 알린다. 표 밖 문단으로 알리지 않는다.
6. 새 행과 고치는 중인 행은 면색(`tr.editing`).

**배합표 화면** — `FormulationTablePage.tsx`의 `TableSection`

```
section.panel[aria-label="배합 구성"][data-step="배합 구성"]
├─ h2 `배합 구성`                                                    ← 구역 머리의 `저장`은 도구 줄로 간다
├─ p (소유자가 아닌 Author에게: `이 배합표는 {이름}만 작성할 수 있어요. 복사해서 쓰세요.`)
├─ p (좌우 분할일 때: 끌기 안내 `?` + `선택 {n}개`)
├─ div.field-row                                                    ← 도구 줄. 이 줄과 표 사이에 다른 것을 두지 않는다
│   ├─ div.field   label `단위` select  +  p.field-msg
│   └─ div.actions                                                  ← 쓸 수 있는 사람에게만
│        ├─ div.group   `열 추가` · `행 추가`
│        └─ 주요 `저장`
├─ div.scroll-x > table.data[aria-label="배합표"]
│     thead: (선택) · 배합번호 · 열들 · 비고(fill) · 버전 · th.row-act(sr-only `동작`)
│     tbody: 저장된 행들 → 새 행들 → (둘 다 없으면) td.empty `행이 없어요.`
└─ 열 추가 창
```

- `열 추가`(지금 머리 마지막 칸의 작은 버튼)와 `행 추가`(지금 표 아래)는 보통 크기의 보조 버튼으로 도구 줄에 온다. 켜지고 꺼지는 조건은 지금 그대로다(`off || noUnit`, `저장`은 새 행이 있을 때만).
- 숫자 열(`kind === "NUMBER"`)의 `th`·`td`에 `num`. `비고`의 `th`·`td`에 `fill`. `비고` 입력칸의 인라인 `width: 160`은 `minWidth: 160`으로 바꾼다(폭은 CSS가 100%로 채운다). 다른 인라인 폭(88·128)은 손대지 않는다(O-98).
- 저장된 행의 마지막 칸(`td.row-act`): 잠겨 있을 때 `IconButton` 둘 — `{배합번호} 수정`(아이콘 `edit`)과 지금의 `{배합번호} 복사`. 고치는 중에는 지금처럼 작은 글자 버튼 `저장`·`취소`와 비활성 `복사` **(가정: 저장·취소는 결정 동작이라 글자 버튼 — DESIGN.md의 아이콘 버튼 규칙)**. 버튼 이름(`aria-label`)은 지금과 같다.
- 새 행의 마지막 칸: 지금의 작은 글자 버튼 `취소`와 오류 글 그대로 **(가정)**.
- `tr`의 클래스: 저장된 행은 잠겨 있으면 `locked`, 고치는 중이면 `editing`. 새 행은 `editing`.
- 397줄 툴팁 글을 바꾼다: `번호 칸을 끌어 실험의 배합 표에 놓으세요. 여러 행은 먼저 선택하세요. 키보드로는 실험 화면의 ‘배합 선택’을 써요.`
- 132줄: `<p role="status">배합표가 없어요.</p>`로 줄이고, 방법은 `h2` `프로젝트·배합표 고르기` 옆 `?`: `[배합표 추가]에서 표 약어를 정해 배합표를 만드세요.`(5장 37번)

### 4.10 T48-j 실험·원료 목록 다루기(A-179, D-81·D-82)

끝난 모습 — 화면에는 찾기 칸과 목록 표만 남는다:

```
main.page
├─ PageHead  title="실험·원료 등록하기"  meta=i(지금 72줄의 문단 글)
├─ section.panel[aria-label="실험"]
│   ├─ div.panel-head   h2 `실험`  |  `새 실험`                      ← Author에게만
│   ├─ div.field-row[data-step="실험 찾기"]   프로젝트 필터 · 실험 검색    ← 그대로(목록을 거르는 칸)
│   └─ div.scroll-x.sticky-head > table.data[aria-label="실험 목록"]
├─ section.panel[aria-label="원본 파일"][data-step="원본 파일"]
│   ├─ h2 `원본 파일`
│   ├─ div.field   span.label-row( label `파일 올리기` + i )  +  input[type="file"]     ← O-100
│   └─ div.scroll-x.sticky-head > table.data[aria-label="원본 파일"]
├─ section.panel[aria-label="원료"][data-step="원료"]
│   ├─ div.panel-head   h2 `원료`  |  `원료 등록`
│   └─ div.scroll-x.sticky-head > table.data[aria-label="원료"]
├─ section.panel[aria-label="로트"][data-step="로트"]                  ← 원료를 골랐을 때만(지금 그대로)
│   ├─ div.panel-head   h2 `로트`  |  `로트 등록`                      ← O-100
│   └─ div.scroll-x.sticky-head > table.data[aria-label="로트"]
└─ section.panel[aria-label="옛 자료실 배합"]                         ← 있을 때만(지금 그대로)
    ├─ h2 `옛 자료실 배합` + i
    └─ div.scroll-x.sticky-head > table.data[aria-label="옛 자료실 배합"]
```

| 표 | 열(정렬 머리글은 ↕) | `fill` | 빈 표의 글 |
|---|---|---|---|
| `실험 목록` | 번호↕ · 제목↕ · 실험일↕ · 작성자↕ · 상태↕ · 시험 수↕(`num`, A-186) | 제목 | `실험이 없어요.`(지금 글) |
| `원본 파일` | 파일 이름↕ · 버전 · 검사 · 추출 · `row-act`(검사 통과일 때 지금의 `원본 내려받기` 링크) | 파일 이름 | `원본 파일이 없어요.` |
| `원료` | 고르기(라디오, 이름 `{원료 코드} 로트 보기`) · 원료 코드↕ · 원료명↕ · 공급사↕ | 원료명 | `원료가 없어요.` |
| `로트` | 공급사 로트↕ · 입고일↕ | 공급사 로트 | `로트가 없어요.` |
| `옛 자료실 배합` | 배합번호↕ · 이름↕ · 버전 | 이름 | (구역째 그리지 않는다) |

- 정렬은 3.2의 `useSort`·`SortTh`. 화면에 받은 행만 정렬한다(실험 목록은 서버가 최대 200건을 준다 — 그 안에서만 정렬된다. 12장).
- 머리 행 고정은 3.1의 `.scroll-x.sticky-head`. 다섯 표 모두에 붙인다(짧은 표에서는 아무 일도 없다) **(가정)**.
- 원료 고르기: 지금의 고르는 버튼(`button.pick`) 대신 첫 열의 라디오 단추(DESIGN.md A-141 — 목록에서 하나를 골라 아래에 보여 줄 때는 라디오) **(가정)**. 고르면 지금처럼 그 아래 `로트` 구역이 나타난다.
- **`새 실험`**: 구역 머리의 보조 버튼 `새 실험` → `Wizard` 단계 하나(`title` = 단계 `name` = `새 실험`, `finishLabel="만들기"`). 본문(`.stack`)은 지금 양식의 칸 그대로: `프로젝트`(`required`, 진행 중인 프로젝트만), `실험일`(`type="date"`, `required`, 처음 값 오늘), `제목`, `ExperimentCombobox`(라벨 `이전 실험에서 불러오기`). `ready` = 프로젝트와 실험일이 있다. `만들기`는 지금의 `createExperiment` 호출 그대로(요청키 `useSubmitKey`), 성공하면 창을 닫고 `#/experiments/{id}`로 간다. 422이고 `fields`가 있으면 창을 연 채 `footNote`에 `<p role="alert">`로, 그 밖의 오류는 창을 닫고 `showError(e)`. 지금의 `h3` `새 실험`·인라인 양식·`data-step="새 실험"`은 지운다.
- **`원료 등록`**: 구역 머리의 보조 버튼 → `Wizard` 단계 하나(`title` = `원료 등록`, `finishLabel="등록"`). 칸: `원료 코드`(`required`), `원료명`(`required`), `공급사`. 호출은 지금 그대로(6.5). 오류 처리는 `새 실험`과 같다.
- **`로트 등록`** **(가정 — O-100)**: 같은 방식(`title` = `로트 등록`, 칸 `공급사 로트`(`required`), `finishLabel="등록"`).
- **`원본 파일`의 파일 올리기** **(가정 — O-100)**: 칸이 하나뿐이라 모달로 옮기지 않는다. 실험 화면의 첨부와 같은 모양(라벨 `파일 올리기` + `i` `PDF·DOCX·XLSX·CSV·TXT·PNG·JPEG, 50 MiB 이하`)으로 구역 제목 아래에 둔다. 올리는 동작과 2초마다 다시 읽기는 그대로다.
- 구역 머리 버튼은 모두 보조 버튼이다(모달 안의 끝내기 버튼이 그 창의 주요 버튼). `CatalogPage.tsx`의 `AddForm`은 같은 `fields` 모양을 받는 모달로 바꾼다(`AddForm`은 지운다).
- 화면 머리 아래 문단(72줄)과 `옛 자료실 배합`의 문단(98줄)은 5장 33·34번대로 `i`가 된다.

### 4.11 T48-k 마무리 문서

9.2의 T48-k 줄과 10.5.

### 4.12 T48-l · T48-m · T48-n

14장에 적는다(2026-11-21에 더해진 요청).

## 5. 설명글 분류표(T48-g)

### 5.1 `small`·`.caption` 31곳(19개 파일)

찾는 법: `frontend/src`에서 `className="caption"|<small`. **가는 곳**: `?` = `Hint kind="help"`, `i` = `Hint kind="info"`, 오류 = `.field-msg` 또는 표 칸 안의 `.field-error`, 삭제, 유지(이유).

| # | 파일:줄 | 지금 글 | 가는 곳 | 맡는 작업 단위 |
|---|---|---|---|---|
| 1 | `analytics/ComparisonPage.tsx:347` | ` 이름을 넣으세요.` | 오류: 표 칸이라 `<span className="field-error" id=…>`, 입력칸에 `aria-invalid="true"`·`aria-describedby` | T48-g |
| 2 | `experiments/ResultTable.tsx:88` | `{배합번호 이음}`(행 머리) | 유지(자료 값) | — |
| 3 | `experiments/ResultTable.tsx:99` | ` 집계 제외` | 유지(값마다 달라지는 상태) | — |
| 4 | `experiments/ResultTable.tsx:175` | ` 저장 안 됨` | 오류: `.field-error`(4.6의 7번) | T48-f |
| 5 | `experiments/FormulationPicker.tsx:51` | `↑↓로 이동, Space로 집기/내려놓기 …` | 삭제(파일째) | T48-e |
| 6 | `auth/ResetLinkBox.tsx:31` | `이 링크는 지금 한 번만 표시돼요. 본인에게 직접 전달하세요. 24시간 뒤 또는 한 번 쓰면 무효가 돼요.` | **O-99** — 임시 기준: 유지(지금 한 번만 보이는 값에 붙은 경고) | — |
| 7 | `experiments/ExperimentDetailPage.tsx:358` | `{배합번호 이음}`(행 머리) | 삭제(4.6의 2번) | T48-f |
| 8 | `experiments/AttachmentsArea.tsx:63` | `여기로 파일을 끌어다 놓아도 돼요.` + ` 제출하면 모두에게 공개돼요.` | `?` + 삭제(4.6의 9·10번) | T48-f |
| 9 | `workspace/TabBar.tsx:73` | `왼쪽`·`오른쪽` | 유지(탭이 어느 칸에 보이는지 — 상태) | — |
| 10 | `operations/OperationsPage.tsx:98` | `검사 엔진 {이름}` | 유지(자료 값) | — |
| 11 | `operations/OperationsPage.tsx:115` | `소요 {n}초 · 파일 {n}개` | 유지(자료 값) | — |
| 12 | `operations/OperationsPage.tsx:116` | `소요 {n}초` | 유지(자료 값) | — |
| 13 | `operations/OperationsPage.tsx:127` | `{n}회 중앙값` | 유지(지표의 단위·설명 — DESIGN.md `글자`) | — |
| 14 | `operations/OperationsPage.tsx:131` | `이 화면을 연 뒤의 기록` | 유지(추세 그림의 범위 — 지표의 설명) | — |
| 15 | `operations/OperationsPage.tsx:149` | `기다리는 작업 없음` / `가장 오래 기다린 작업 {n}분` | 유지(상태) | — |
| 16 | `operations/OperationsPage.tsx:150` | `처리기 응답 기록 없음` / `처리기 마지막 응답 {n}초 전` | 유지(상태) | — |
| 17 | `operations/OperationsPage.tsx:166` | `{폴더 경로}` | 유지(자료 값) | — |
| 18 | `operations/OperationsPage.tsx:320` | 카드마다의 설명 8개(`HELP`, 57~66줄 — 예: `디스크가 얼마나 찼는지. 85%를 넘으면 백업·업로드가 실패할 수 있어요.`) | **O-99** — 임시 기준: 카드 제목(`h3`) 옆 `i` | T48-g |
| 19 | `operations/OperationsPage.tsx:321` | `점검 {날짜·시각}` | 유지(자료 값) | — |
| 20 | `notifications/NotificationSettings.tsx:53` | `숨긴 알림도 기록은 지우지 않아요. 이메일·메신저로는 보내지 않아요.` | `i`: `읽은 알림 숨기기` 라벨 옆(`.field` + `.label-row`) | T48-g |
| 21 | `reviews/ReviewInbox.tsx:86` | `스냅샷 지문 {16자}…` | 유지(자료 값) | — |
| 22 | `formulation-table/MaterialCombobox.tsx:54` | ` {공급사}`(제안 목록의 항목) | 유지(자료 값) | — |
| 23 | `home/LauncherEditor.tsx:242` | `{옮긴 결과}`(`role="status"`) | 유지(상태 알림 영역) | — |
| 24 | `home/RecentNotifications.tsx:70` | `{시각}` | 유지(자료 값) | — |
| 25 | `reports/IncludedExperiments.tsx:58` | `발췌 {기록}` | 유지(자료 값) | — |
| 26 | `reports/IncludedExperiments.tsx:61` | `이전 대표 배합: {배합번호} v{n}` | 유지(옛 자료 값) | — |
| 27 | `reports/ExcerptDialog.tsx:115` | `{내용 미리보기}…` | 유지(자료 값) | — |
| 28 | `feedback/ConfirmDialog.tsx:45` | 확인 창의 둘째 줄(`detail`) | 유지(되돌릴 수 없는 동작 앞에서 반드시 보여야 하는 결과 안내. 입력칸 아래가 아니다) | — |
| 29 | `permissions/PermissionsPage.tsx:205` | `초기 암호 설정 링크예요. 본인에게 직접 전달하세요.` | 삭제(4.8) | T48-g |
| 30 | `projects/ProjectsPage.tsx:146` | `첫 배합번호를 발급한 뒤에는 바꿀 수 없어요.` | `i`: 배합번호 형식 선택칸의 라벨 옆(`FormatSelect`를 `.field` + `.label-row`로) | T48-g |
| 31 | `extraction-preview/ExtractionDialog.tsx:74` | `{추출 위치}` | 유지(자료 값) | — |

### 5.2 `<p>` 설명글

| # | 파일:줄 | 지금 글 | 가는 곳 | 맡는 작업 단위 |
|---|---|---|---|---|
| 32 | `experiments/ExperimentDetailPage.tsx:388`, `ResultTable.tsx:68` | (4.6의 1·3번) | 빈 행 + `?` | T48-f |
| 33 | `catalog/CatalogPage.tsx:72` | `원료·로트·배합·문서의 출처 관계만 관리해요. 재고 수량·보관 위치는 다루지 않아요.` | `i`: 화면 머리 제목 옆(`PageHead`의 `meta` — 사용자·권한 화면과 같은 자리) | T48-j |
| 34 | `catalog/CatalogPage.tsx:98` | `배합표로 옮겨지지 않은 이전 기록이에요. 읽기 전용이며, 새 배합은 프로젝트의 배합표에서 만드세요.` | `i`: `옛 자료실 배합` `h2` 옆 | T48-j |
| 35 | `measurements/MeasurementTemplatesPanel.tsx:43` | `실험 결과 표의 열 하나예요(이름·단위·종류). 연구실 공통으로 써요.` | `i`: 그 구역 제목 옆 | T48-g |
| 36 | `measurements/MeasurementTemplatesPanel.tsx:142` | `측정 항목을 순서대로 묶은 세트예요. 실험 결과 표의 열 구성이 되고, 고치면 새 버전이 돼요.` | `i`: 그 구역 제목 옆 | T48-g |
| 37 | `formulation-table/FormulationTablePage.tsx:132` | `배합표가 없어요. 먼저 [배합표 추가]에서 표 약어를 정해 배합표를 만드세요.` | 빈 상태 `배합표가 없어요.`(`role="status"`) + `?`(4.9) | T48-i |
| 38 | `templates/TemplatesPage.tsx:31` | `새 보고서에 미리 채울 본문과 입력 칸이에요. 고치면 새 버전이 되고, 이미 쓴 보고서는 그대로예요.` | `i`: 그 구역 제목 옆 | T48-g |
| 39 | `operations/OperationsPage.tsx:344` | `외장 하드를 연결하고 저장 위치를 고른 뒤 ‘백업’을 누르세요. 끝나면 하드를 분리해 보관하세요.` | `?`: 그 구역 제목 옆 | T48-g |
| 40 | `analytics/ComparisonPage.tsx:308` | `배합번호를 넣으면 그 배합으로 한 실험 결과가 모여요.` | **O-99** — 임시 기준: 유지(빈 상태), `role="status"`를 단다 | T48-g |
| 41 | `analytics/ComparisonPage.tsx:396` | `항목을 넣으면 값이 보여요.` | **O-99** — 임시 기준: 유지(빈 상태), `role="status"`를 단다 | T48-g |
| 42 | `home/LauncherEditor.tsx:222` | `아이콘을 끌어서 옮기세요` | **O-99** — 임시 기준: 유지(순서 편집 모드에서만 보이는 그 모드의 안내) | — |
| 43 | `projects/ProjectsPage.tsx:140` | `형식 3(약어-실험번호-배합번호) · 기존 번호 유지, 새 행은 약어-일련번호(A-49)` | **O-99** — 임시 기준: 유지(바꿀 수 없는 값의 표시), `data-keep-caption`을 단다 | — |
| 44 | `formulation-table/FormulationTablePage.tsx:395` | `이 배합표는 {이름}만 작성할 수 있어요. 복사해서 쓰세요.` | 유지(사람에 따라 달라지는 상태), `role="status"`를 단다 | T48-i |
| 45 | `reviews/ReviewInbox.tsx:78~81`, `history/NoteHistoryPage.tsx:140·142`, `ResultTable.tsx:63` | 업무일·작성자·결과 요약·측정 템플릿 이름 | 유지(자료 값) | — |

옮긴 글의 말투는 지금 글 그대로다(이미 부드러운 말투, A-150). 툴팁 버튼은 구역 제목 옆이면 `<h2>제목 <Hint … /></h2>`, 라벨 옆이면 `.field` + `.label-row`(DESIGN.md A-131) 모양으로 둔다.

### 5.3 자동 검사 둘(D-79)

**① 정적 시험** — 새 파일 `frontend/src/design/captions.test.ts`(vitest, `tone.test.ts`와 같은 방식)

- 대상: `frontend/src/**/*.tsx`(시험 파일 제외).
- 찾는 것: `<small`로 시작하는 태그, `className`에 낱말 `caption` 또는 `help`가 든 요소.
- 찾은 것마다 **허용 목록**에 있어야 한다. 허용 목록은 시험 파일 안의 배열이고 항목은 `[파일 경로, 그 줄에 들어 있는 글자 조각, 이유]`다(줄 번호를 쓰지 않는다 — 줄이 밀려도 깨지지 않게). 처음 값은 5.1에서 **유지**인 곳 전부다(2·3·6·9~17·19·21~28·31번).
- 허용 목록에 없는 것이 하나라도 있으면 실패하고, 글은 `설명글은 Hint(?·i)나 안내 자리(.field-msg)로 옮기세요. 자료 값·상태 표시면 허용 목록에 이유를 적어 더하세요: {파일}:{줄}`.
- 허용 목록의 항목이 소스에 더는 없으면 그것도 실패한다(목록이 썩지 않게).

**② 화면 시험** — `frontend/tests/e2e/screen-consistency.spec.ts`의 `measure()`에 항목 `fieldCaptions`를 더한다(화면 목록 15개에 모두 돈다)

- 본다: `main.page` 안에서, 글자가 있고 화면에 보이는 `small`·`p`·`span.caption`·`.caption`·`.help` 가운데 다음 자리에 있는 것 — (가) `label` 안, (나) `.field`·`.field-row`·`.combo`의 직계 자식, (다) `label`·`.field`·`.field-row`의 바로 다음 형제.
- **허용**(이것이면 센 것에서 뺀다): `.field-msg`, `.field-error`, `[role="status"]`, `[role="alert"]`, `[aria-live]`, `.notice`, `[role="tooltip"]`, `.label-row`와 그 안, `.check-text`, `.sr-only`, `[data-keep-caption]`(분류표에서 "유지"로 정한 글에 단다 — 5.1의 6번 `.reset-link` 안, 5.2의 43번 등).
- 기대: 빈 배열. 실패 글: `입력칸 아래 설명글`.
- 이 정의에서 **빈 상태**와 **값·사람에 따라 달라지는 상태**는 `role="status"`를 달아야 허용된다(입력칸 줄 바로 아래에 오는 경우). 그래서 5.2의 37·40·41·44번에 `role="status"`를 단다. `Hint`는 버튼이라 처음부터 세지 않는다. 표 안의 빈 행(`td.empty`)은 `td`라 세지 않는다.
- 같은 파일의 화면 목록도 고친다: `실험·원료`의 `gap16`을 `true`로(머리 아래 문단이 없어진다), `실험`의 자료 준비에 배합표 하나·배합 둘·실험에 넣은 배합 둘을 더한다(행이 있는 표를 잰다 — 넣는 것은 6.2의 명령을 `apiCall`로).

## 6. 데이터 모델과 API 계약

**데이터 모델**: 테이블·열·마이그레이션은 없다. `Experiment.slots`(JSON)의 항목에 선택 키 `table_id` 하나가 더해진다.

| 키 | 타입 | 뜻 |
|---|---|---|
| `id` | string(10자 이내) | 배합 칸 id. 그대로 |
| `name` | string(50자 이내, 빈 글자 가능) | 배합 칸 이름. 그대로 |
| `table_id` | string(UUID). 연결 없는 칸은 키가 없다 | 이 칸이 담는 배합표. **새 키** |

- 이미 저장된 실험의 칸에는 `table_id`가 없다(연결 없는 칸). 자료를 미리 바꾸지 않는다 — 배합 선택 반영 명령이 넣을 때 6.2의 3단계 규칙으로 잇는다.
- 한 실험에서 같은 배합표를 가리키는 칸은 하나다(명령이 그렇게 만든다. DB 제약은 없다).

**공통**: 경로 앞은 `/api/v1`, 성공 본문은 `{ "data": …, "meta": {} }`, 오류 본문은 `{ "error": { "code": string, "message": string, "fields": object, "request_id": string } }`. 변경 요청에는 `X-CSRFToken` 헤더가 필요하다(없거나 틀리면 403 `CSRF_FAILED`). 로그인하지 않았으면 403 `AUTHENTICATION_REQUIRED`. 변경 요청의 `Idempotency-Key: {UUID}` — 같은 키·같은 본문을 다시 보내면 처음 결과를 돌려주고, 같은 키에 다른 본문이면 409 `IDEMPOTENCY_MISMATCH`.

**이 장에서 바뀌는 것은 6.1의 필드 하나, 6.2의 새 명령, 6.3·6.4의 연결 보존뿐이다.** 나머지는 지금 계약을 옮겨 적은 것이다.

### 6.1 실험 보기 — `GET /experiments/{experiment_id}`와 실험 명령들의 응답

200, `data`:

| 필드 | 타입 | 뜻 |
|---|---|---|
| `id`, `project_id` | string(UUID) | |
| `project_code`, `code`, `title` | string | `code`는 실험번호 |
| `status` | `"DRAFT"` \| `"SUBMITTED"` | |
| `work_date` | string(`YYYY-MM-DD`) 또는 null | 실험일 |
| `purpose`, `method`, `conclusion` | string | |
| `slots` | `{ id: string, name: string, table_id: string \| null }[]` | **`table_id`가 새 필드.** 연결 없는 칸은 `null`. 늘 1~6개 |
| `runs` | `{ id: string, run_no: number, has_results: boolean, label: string, formulations: { [배합 칸 id]: 칸 값 \| null } }[]` | `run_no` 순. `has_results`가 참이면 그 행에 결과 값이 하나 이상 있다 |
| 칸 값 | `{ formulation_id: string, code: string, version_id: string, version_no: number, latest_version_no: number, table_id: string \| null, table_code: string \| null, table_name: string \| null }` | `table_id`가 `null`이면 배합표가 없는 옛 배합 |
| `warnings` | `{ code: "EMPTY_SLOT", run_id: string, run_no: number, slot_id: string }[]` | |
| `result_table` | `{ template, columns, cells }` | T31 그대로 |
| `attachments` | `{ id, asset_id, asset_version_id, filename, caption, scan_state, byte_size }[]` | |
| `owner` | `{ id: string, display_name: string }` | 만든 사람 |
| `created_at` | string(ISO 8601) | |
| `row_version` | number | 쓰기 명령의 `expected_row_version`에 넣는 값 |

오류: 404 `RESOURCE_NOT_FOUND`(없는 실험, 폐기된 실험, 남의 초안 — 있는지도 숨긴다), 403 `PERMISSION_DENIED`.

### 6.2 `PUT /experiments/{experiment_id}/formulations` — 배합 선택 반영 명령(새로 만든다)

| 항목 | 내용 |
|---|---|
| 권한 | 다른 실험 쓰기 명령과 같다: Author이면서 그 실험을 만든 사람. 프로젝트가 진행 중(`ACTIVE`)이어야 한다 |
| 헤더 | `Idempotency-Key: {UUID}` |
| 요청 본문 | `{ "expected_row_version": number, "formulation_ids": string[] }` |
| `formulation_ids`의 뜻 | 명령이 끝난 뒤 이 실험에 **들어 있어야 하는 배합 전부**(여러 배합표의 것이 섞여도 된다). 빈 배열이면 모두 뺀다. 같은 id가 두 번 있으면 하나로 본다. 순서는 뜻이 없다 |
| 성공 | 200, `data` = 6.1의 실험 보기(명령이 끝난 뒤의 모습) |

**서버가 하는 일**(한 트랜잭션. 하나라도 실패하면 아무것도 바뀌지 않는다)

- `지금` = 명령 전에 들어 있는 배합의 집합, `원하는` = `formulation_ids`.
- `뺄` = `지금` − `원하는`, `넣을` = `원하는` − `지금`. 둘 다 비면 아무것도 하지 않는다(버전도 감사기록도 그대로, 200).

1. **빼기**: `뺄`에 든 배합이 들어 있는 칸을 모두 비운다(그 배합이 여러 행에 있으면 전부).
2. **행 지우기**: 1에서 배합이 **하나라도 빠진 행**을 통째로 지운다. 다른 배합 칸에 배합이 남아 있어도 지우고, 그 행의 결과 값도 함께 지운다(지금의 행 삭제와 같은 일). 명령 전부터 모든 칸이 비어 있던 행은 건드리지 않는다 **(가정)**. (O-95 책임자 답 2026-11-21: 행을 통째로 지운다. 결과 값이 다른 배합 조합에 붙는 일을 막는다.)
3. **넣기**: `넣을`을 배합표 순서(프로젝트 안 배합표 순서 → 배합표 안 배합 순서)로 늘어놓고 **(가정: 요청의 순서가 아니라 배합표의 순서)**, 배합표마다:
   - **배합 칸 찾기** — 차례로: ① `table_id`가 그 배합표인 칸 → ② 연결 없는 칸 가운데 이름(앞뒤 빈칸을 뗀 글자)이 그 배합표의 이름과 **글자 그대로 같은** 칸 **(가정: 대소문자 구분)** → ③ 연결 없는 칸 가운데 이름이 비어 있고 어느 행에도 배합이 없는 칸 → ④ 없으면 맨 끝에 새 칸을 만든다. ②·③은 그 칸에 `table_id`를 적어 잇는다. ③과 ④의 칸 이름은 배합표 이름(50자를 넘으면 앞 50자) **(가정: ③에서 빈 이름을 배합표 이름으로 채운다)**. ④로 칸이 6개를 넘게 되면 422(아래).
   - **채우기** — 지금 동작 그대로: 그 칸이 비어 있는 행에 `run_no` 순으로 먼저 넣고(2에서 칸만 비워진 행도 여기에 든다), 모자라면 새 행을 만든다. 새 행의 번호는 지금까지 쓴 번호 다음이다(지운 번호를 다시 쓰지 않는다). 넣는 버전은 그 배합의 지금 최신 버전이다.
4. 무엇이든 바뀌었으면 `row_version`을 **한 번** 올린다.

**감사기록**(새 코드 없음, 지금 쓰는 것과 같은 모양)

| 일 | 이벤트 | 내용 |
|---|---|---|
| 남는 행의 칸 하나를 비움 | `experiment.formulation_unlinked`(칸마다 하나) | 앞 `{실험번호}#{No} {칸 id}:{배합번호}v{버전}`, 뒤 — 그 행에 결과 값이 있으면 `(결과 유지)` |
| 행을 지움 | `experiment.run_deleted`(행마다 하나) | 앞 `{실험번호}#{No} {칸 순서대로 배합번호를 " / "로 이은 글 — 지우기 전의 값}` + 결과 값이 있었으면 ` (결과 {n}개)` |
| 칸을 잇거나 만들거나 이름을 채움 | `experiment.slots_changed`(한 번) | 앞·뒤 = 칸 이름을 ` \| `로 이은 글 |
| 배합을 넣음 | `experiment.formulation_linked`(배합 칸마다 하나) | 뒤 `{칸 id}:{배합번호}v{버전}`을 `,`로 이은 글(200자를 넘으면 지금처럼 줄인다) |

**오류**(검사 순서: 권한 → 본문 모양 → 버전 → 나머지)

| 상황 | 응답 |
|---|---|
| 없는 실험, 폐기된 실험, 남의 초안 | 404 `RESOURCE_NOT_FOUND` |
| 제출된 남의 실험, Author가 아님 | 403 `PERMISSION_DENIED` |
| 프로젝트가 진행 중이 아님 | 409 `STATE_CONFLICT`: `진행 중인 프로젝트에서만 수정할 수 있어요.` |
| `expected_row_version`이 없거나 정수가 아님 | 지금의 다른 실험 명령과 같은 응답(`core/http.py`의 `version()`) |
| `formulation_ids`가 배열이 아니거나 UUID가 아닌 값이 있음 | 422 `VALIDATION_FAILED`, `fields.formulation_ids`: `배합을 다시 고르세요.` |
| `expected_row_version`이 지금 버전과 다름 | 409 `STATE_CONFLICT` |
| `넣을`에 서버에 없는 배합 id | 404 `RESOURCE_NOT_FOUND` |
| `넣을`에 이 실험의 프로젝트 배합표에 속하지 않은 배합 | 422, `fields.formulation_ids`: `이 프로젝트 배합표의 배합만 넣을 수 있어요.` |
| `넣을`에 값이 없는 배합(번호만 있고 버전 없음) | 422, `fields.formulation_ids`: `값이 없는 배합이에요(번호만 있음): {배합번호를 ", "로 이은 글}` |
| `넣을`이 100개를 넘음 | 422, `fields.formulation_ids`: `한 번에 100개까지 넣어요.` |
| 배합 칸이 6개를 넘게 됨 | 422, `fields.slots`: `배합 칸은 6개까지예요. 안 쓰는 칸을 지운 뒤 다시 고르세요.` |
| 지워질 행에 옛 시료나 로트 기록이 있음 | 409 `STATE_CONFLICT`: `옛 시료나 로트 기록이 있는 행은 지울 수 없어요.`(지금의 행 삭제와 같은 글) |
| 같은 요청키에 다른 본문 | 409 `IDEMPOTENCY_MISMATCH` |

- `지금`에도 `원하는`에도 있는 배합은 검사하지 않고 그대로 둔다(배합표가 없는 옛 배합, 다른 배합표 이름의 칸에 들어 있는 배합 포함).
- 같은 배합을 한 실험에 두 번 넣는 길은 이 명령에 없다(집합이다). 이미 두 행에 들어 있는 배합은 `원하는`에 있으면 둘 다 남고, 없으면 둘 다 빠진다.

### 6.3 `PUT /experiments/{experiment_id}/slots` — 배합 칸 목록(연결 보존만 바뀐다)

요청 `{ "expected_row_version": number, "slots": [{ "id"?: string, "name": string }] }`(1~6개) + `Idempotency-Key`. 성공 200, `data` = 실험 보기.

- **바뀌는 것**: `id`가 있는 항목은 그 칸의 `table_id`를 **그대로 지닌다**(이름만 바뀐다). `id`가 없는 새 칸은 연결 없는 칸이다. 요청에 `table_id`를 보내도 무시한다 **(가정: 연결은 배합 선택 반영 명령만 만든다)**.
- 그대로: 422 `fields.slots`(`배합 칸은 1~6개예요.` · `칸 이름은 50자 이내예요.` · `모르는 칸이에요.` · `배합이 들어 있는 칸은 지울 수 없어요: {칸 이름들}`), 409, 403, 404. 바뀐 것이 없으면 버전을 올리지 않는다.

### 6.4 칸 구성을 복사하는 두 명령(연결 보존만 바뀐다)

`POST /experiments`의 `copy_from`과 `POST /experiments/{experiment_id}/load-from`은 행이 없을 때 원본 실험의 배합 칸 구성을 복사한다(지금 그대로).

- **바뀌는 것**: 원본과 대상이 **같은 프로젝트**면 `table_id`도 복사한다. **다른 프로젝트**면 `table_id`를 떼고 이름만 복사한다(다른 프로젝트의 배합표를 가리키지 않게) **(가정)**.
- 요청·응답 모양은 그대로다(`load-from`: `{ expected_row_version, source_id }` → 200 `{ experiment, slots_kept, columns_kept, columns_dropped }`).

### 6.5 그대로 쓰는 계약

| 호출 | 요청 | 응답 | 쓰는 곳 |
|---|---|---|---|
| `GET /projects/{project_id}/formulation-tables` | — | 200, `{ id, name, role, code, position, unit, owner }[]` | 배합 선택 창의 배합표 선택칸 |
| `GET /formulation-tables/{table_id}` | — | 200, `{ …, rows: { formulation_id, code, version_id \| null, version_no \| null, cells, remark, unit }[] }` | 배합 선택 창의 배합 목록(`code` = 배합번호, `remark` = 비고) |
| `DELETE /experiments/{experiment_id}/runs/{run_id}?expected_row_version={n}` | `Idempotency-Key` | 200, 실험 보기. 409(옛 시료·로트) | 행 삭제 |
| `POST /experiments/{experiment_id}/formulation-links` | `{ expected_row_version, slot_id, text \| formulation_ids \| clear, run_id?, table_id? }` | 200, `{ experiment, unresolved }` | **화면은 더 쓰지 않는다.** 서버·시험은 그대로 |
| `GET /projects/{project_id}/formulations?q=` | — | 200, 최대 20건 | 측정 결과 화면(실험 화면은 더 쓰지 않는다) |
| `GET /experiments?project_id=&q=` | — | 200, `{ id, project_id, project_code, code, title, status, work_date, owner, run_count, row_version }[]`(최대 200건) | 실험 목록 |
| `POST /experiments` | `{ project_id, work_date, title, copy_from? }` + `Idempotency-Key` | 201, `{ id, code }`. 422 `fields` | `새 실험` 창 |
| `GET /materials` · `POST /materials` | `{ code, name, supplier_name }` + `Idempotency-Key` | 목록 `{ id, code, name, supplier_name, … }[]` | 원료 표·`원료 등록` 창 |
| `GET /material-lots?material_id=` · `POST /material-lots` | `{ material_id, supplier_lot_code }` + `Idempotency-Key` | 목록 `{ id, supplier_lot_code, received_date }[]` | 로트 표·`로트 등록` 창 |
| `GET /formulations` | — | `{ id, code, name, latest_version }[]` | 옛 자료실 배합 표 |
| `GET /assets` | — | `{ id, display_name, version_id, version_no, scan_state, extraction_status }[]` | 원본 파일 표 |
| 보고서 목록(`features/daily-notes/api.ts`의 `listReports`) | `scope=all`로만 부른다 | 그대로 | 보고서 목록. 서버의 `scope=mine`은 남는다 |

## 7. 화면 확인

### 7.1 고쳐야 하는 기존 e2e(`frontend/tests/e2e/`)

| 파일 | 고칠 것 | 맡는 작업 단위 |
|---|---|---|
| `experiment-page.spec.ts` 36·109·112줄 | `초안 · 나만 볼 수 있어요` → 머리 줄 글 `실험일 2026-04-01 · {이름}`(초안에 `제출됨` 없음), `제출됨 · 모두 볼 수 있어요` → `/실험일 .+ · 제출됨$/` | T48-c |
| `experiment-results.spec.ts` 119줄, `formulation-drop.spec.ts` 186·193줄 | 같은 글 → `제출됨`이 든 머리 줄 | T48-c |
| `experiment-page.spec.ts` 42~67줄 | `배합 칸 추가`·`배합번호 입력`·`배합 제안`·`넣기`·`넣지 못한 번호`·`넣을 칸`·`배합표(숫자만 입력할 때)`를 쓰는 흐름 전부를 배합 선택 창으로: `배합 선택` → 창 `배합 선택` → 배합표 `상도`에서 셋 체크 → 배합표를 `하도`로 바꿔 둘 체크(상도의 체크가 남았는지 확인) → `저장` → 배합 칸 이름 `칸 1 이름`·`칸 2 이름`의 값이 `상도`·`하도`, 행 셋, 빈 칸 경고 `배합이 빈 칸이 1개 있어요`. 66·67줄(행 머리의 배합번호 이음)은 행의 칸 글자로 확인. 새 확인은 AT-228 | T48-e |
| `experiment-page.spec.ts` 114줄 | 남에게 `넣기` 0개 → `배합 선택` 0개 | T48-e |
| `experiment-page.spec.ts` 121~140줄 | 키보드 집어 놓기(`배합 목록`·`상도 칸에 놓기`·`No.1 상도에 놓기`) → 키보드만으로 배합 선택 창: `배합 선택`에 포커스 → Enter → Tab으로 체크박스 → Space 둘 → `저장`까지 Tab → Enter | T48-e |
| `experiment-results.spec.ts` 40~41줄 | `배합번호 입력` + `넣기` → 6.2의 명령을 `apiCall`로(자료 준비) | T48-e |
| `experiment-results.spec.ts` 103~104줄 | `No.1 … 비우기` 버튼 → 없어진다. "값 있는 행의 배합을 비워도 값이 남는다"(A-80)는 서버 시험(AT-116, pytest)에 이미 있으므로 이 단계는 지운다. 대신 AT-228의 확인 창 시나리오가 값 있는 행을 다룬다 | T48-e |
| `formulation-drop.spec.ts` 57~62·84~173줄 | 놓을 자리가 머리 칸·행의 칸에서 표 전체로: `head()`·`cell()` 대신 `table[aria-label="시험 행"]`의 아무 곳. 요청은 `PUT …/formulations`(본문 키 `expected_row_version`·`formulation_ids`). 121~133줄(집어 놓기와 같은 요청 모양)·135~150줄(행의 칸에 놓기, 두 배합을 한 칸에 놓으면 422)은 지운다. 109줄(`배합` 제목에 놓으면 요청 없음)·152~158줄(다른 프로젝트)·160~173줄(배율)은 남긴다. 183·194줄 `th[data-formulation-drop]` 2개 → `[data-formulation-drop]` 1개 / 0개. 새 확인은 AT-229 | T48-e |
| `field-message.spec.ts` 57줄~ | 배합번호 콤보박스(실험 화면) 부분을 지운다. 실험 검색·측정 결과 화면 부분은 남긴다 | T48-e |
| `experiment-page.spec.ts` 89줄 | `행이 없어요` — 그대로 통과해야 한다(표 안의 빈 행) | T48-f |
| `experiment-page.spec.ts` 69줄, `assets.spec.ts` 10줄, `extraction-preview.spec.ts` 10줄 | `getByLabel(/파일 올리기/)` — 그대로 통과해야 한다(라벨 글이 `파일 올리기`로 줄어도 맞는다) | T48-f·T48-j |
| `experiment-page.spec.ts` 29~32·78~83줄, `field-message.spec.ts` 61~64줄 | `getByRole("form", { name: "새 실험" })` → 먼저 `새 실험` 버튼을 누르고 `getByRole("dialog", { name: "새 실험" })` | T48-j |
| `catalog.spec.ts` 13~25줄, `formulation-page.spec.ts` 43~46줄 | `원료 등록`·`로트 등록`은 버튼을 눌러 연 창 안에서. 원료 고르기는 라디오 `{원료 코드} 로트 보기` | T48-j |
| `formulation-page.spec.ts`, `import-wizard.spec.ts` | AT-192의 "`저장`은 구역 머리의 오른쪽 끝"과 AT-194의 "`열 추가`는 `버전` 머리 칸의 오른쪽 칸 안" 단언을 도구 줄 기준으로 바꾼다(AT-234). `{번호} 수정`·`{번호} 복사`는 이름이 같아 그대로 찾아진다 | T48-i |
| `tooltip-required.spec.ts`, `permissions.spec.ts` | 사용자·권한 화면의 `설명` 버튼이 하나 늘어난다(`계정 추가` 옆). 이름으로 하나만 찾던 곳은 구역으로 좁힌다 | T48-g |
| `workspace-tabs.spec.ts` 112줄 | 이름이 정확히 `보고서`인 탭 0개 단언 — 지금은 늘 참이다. 새 탭 이름 `보고서`와 뜻이 겹치므로 그 시험에서 보고서 열람 탭을 여는지 확인하고 단언을 고친다 | T48-b |
| `screen-consistency.spec.ts` | 5.3의 ② | T48-g |
| 고치지 않아도 통과해야 하는 파일 | `report-edit-ux.spec.ts` 10줄(탭 `보고서 작성`), `home-launcher.spec.ts` 172줄(상단 줄 제목 `보고서 열람`), `step-sidebar.spec.ts` 115줄(`#/catalog`의 첫 단계 `실험 찾기`), `coach-marks`, `reflow`, `field-button-align`, `flat-design`, 자료 준비에 `text` 방식을 쓰는 셋(`result-comparison`·`report-table-format`·`report-page`) | — |

### 7.2 고쳐야 하는 기존 pytest(`backend/tests/`)

- `integration/test_experiments.py` 99·160줄: `slots`를 통째로 비교한다 → `[{"id": "s1", "name": "", "table_id": None}]`, `[{"id": "s1", "name": "내것", "table_id": None}]`.
- 그 밖에 `slots`를 통째로 비교하는 단언이 더 있으면 같은 식으로 고친다(`slots"] ==`로 찾는다).
- `test_experiment_links.py`·`test_comparisons.py`·`security/test_experiment_permissions.py`의 `text` 방식 시험은 **고치지 않고 그대로 통과**해야 한다.

### 7.3 Aside 점검(화면 단위의 완료 조건, A-135)

새 빌드인지 먼저 확인한 뒤(실험 화면 `배합` 구역 머리에 `배합 선택`이 있으면 새 빌드다) 1440×900과 375px에서 잰다.

| 작업 단위 | 재는 것 |
|---|---|
| T48-a | `찾기`의 칸 넷이 한 줄에서 아래쪽 선이 같은지, `from`·`to` 라벨이 14px 보조 글자색인지 |
| T48-b | 탭 줄의 글자가 넷(`실험 작성`·`실험`·`보고서 작성`·`보고서`)으로 보이는지, 제출 직후 바뀌는지 |
| T48-c | 머리 줄이 `h1` 바로 아래·첫 구역 선 위에 있는지 |
| T48-e | `배합 선택`이 구역 머리 오른쪽 끝인지, 창의 폭(640px 이하)·아래 줄 버튼 자리, 확인 창이 배합 선택 창 위에 뜨는지, 끌 때 점선이 표 전체에 걸리는지, 375px에서 체크박스 줄이 44px인지 |
| T48-f | 세 구역의 간격(구역 사이 16px + 선 + 24px, 제목과 내용 8px), `결과 데이터` 구역 머리의 선택칸·`열 추가`가 제목과 같은 줄 오른쪽인지, `?`·`i`가 제목·라벨 바로 옆인지 |
| T48-g | 옮긴 툴팁 버튼이 제목·라벨 옆에 붙는지(화면마다 한 곳씩), 서버·백업 카드의 `i` |
| T48-i | 행 높이 44px(입력이 있는 행·없는 행), 숫자 칸 오른쪽 끝이 한 줄로 맞는지, 표의 폭 = 구역의 폭, `비고` 열이 남는 폭을 가지는지, 도구 줄의 왼쪽 `단위`·오른쪽 버튼 셋, 고치는 중인 행의 면색, `edit`·`trash` 아이콘이 24px에서 읽히는지(사람이 본다) |
| T48-j | 머리글을 누르면 ▲·▼가 보이고 순서가 바뀌는지, 긴 실험 목록에서 머리 행이 상자 위에 붙는지, 좌우 분할·배율 60%에서 상자 높이, 모달 셋의 폭과 버튼 자리 |

## 8. 백엔드 작업 — T48-d

파일은 `backend/apps/catalog/experiments.py`와 `backend/apps/catalog/api.py` 둘뿐이다. 모델·마이그레이션은 건드리지 않는다.

1. **실험 보기**(`_view`, 141줄): `"slots": [{"id": s["id"], "name": s["name"], "table_id": s.get("table_id")} for s in e.slots]`.
2. **`put_slots`**(331줄): 새 칸 목록을 만들 때 `id`가 있는 항목은 옛 칸의 `table_id`를 지닌다. 키가 없던 칸에는 키를 더하지 않는다(바뀐 것이 없을 때의 비교 `new == old`가 지금처럼 맞게).
3. **`_load_into`**(186줄): `target.project_id != src.project_id`면 복사한 칸에서 `table_id`를 뗀다.
4. **행 삭제를 함수로 뽑는다**: `delete_run`의 `apply` 안(553~564줄 — 옛 시료·로트 검사, 결과 값·표용 시료·배합 연결·행 삭제, `experiment.run_deleted` 기록)을 뽑아 `delete_run`과 새 명령이 같이 쓴다. 버전은 부른 쪽이 올린다. `delete_run`의 동작·응답은 달라지지 않는다.

   ```python
   def _delete_run(actor, locked: Experiment, run: ExecutionRecord, meta) -> None:
       """행 하나와 그 결과 값·표용 시료·배합 연결을 지우고 감사기록을 남긴다. 옛 시료·로트 기록이 있으면 StateConflictError."""
   ```

5. **새 명령**(6.2):

   ```python
   def select_formulations(actor: ActorContext, experiment_id, data: dict, expected: int, meta: CommandMeta) -> dict:
       """배합 선택 반영 명령. 반환은 get_experiment()."""
   ```

   - `writable()` → 본문 모양 검사 → `run_once(actor, "experiments.select_formulations", str(e.id), meta, {"v": expected, "f": sorted(ids)}, apply)` → `get_experiment()`.
   - `apply` 안: `_lock(e, expected)` → 6.2의 검사와 1~4단계. `run_once`가 `transaction.atomic()` 안에서 `apply`를 부르므로 중간에 예외를 던지면 전부 되돌려진다.
   - 2단계에서 지울 행은 **배합 연결을 지우기 전에** `_delete_run`에 넘긴다(감사기록에 지우기 전의 배합번호가 남게). 남는 행의 칸은 `experiment.formulation_unlinked`를 남기고 연결을 지운다.
   - 3단계의 넣기는 `link_formulations`의 502~513줄과 같은 방식이다(`_new_run`, `ExecutionFormulation.objects.create`).
   - 칸 목록을 고쳤으면 `locked.slots`를 저장한다(`_bump`는 `row_version`·`run_seq`만 저장한다).
   - 넣을 배합의 최신 버전을 고르는 것은 `_resolve`의 461~469줄과 같다. 배합표 순서는 `order_by("table__table_position", "seq")`.
6. **`api.py`**: 뷰 하나와 경로 하나.

   ```python
   @api_view(["PUT"])
   def experiment_formulations(request, eid):
       return ok(x.select_formulations(actor_of(request), eid, body(request), _expected(request), command_meta(request)))
   # urlpatterns: path("experiments/<uuid:eid>/formulations", experiment_formulations),
   ```

7. `link_formulations`·`parse_entries`·`_Resolver`·`list_project_formulations`는 고치지 않는다.
8. 새 문장은 부드러운 말투로 쓴다(정적 시험 `test_tone.py`가 본다).
9. 시험: 새 파일 `backend/tests/integration/test_experiment_selection.py`(AT-226, 자료 준비는 `test_experiment_links.py`의 방식), `backend/tests/security/test_experiment_permissions.py`에 새 명령 줄 추가(AT-227), 7.2.

## 9. 모듈 경계, 작업 나누기와 순서

### 9.1 모듈 경계

- **어느 배합 칸에 넣을지는 서버만 정한다.** 화면은 "들어 있어야 하는 배합 전부"만 보낸다. 화면이 배합 칸을 고르거나 만들지 않는다(이름 고치기와 `칸 지우기`만 `PUT …/slots`).
- **지워질 행의 계산은 화면과 서버가 같은 규칙을 쓴다**(4.5의 `doomed`, 6.2의 2단계). 화면의 계산은 확인 창을 띄우기 위한 것이고, `expected_row_version`이 맞을 때만 서버가 실행하므로 둘이 본 실험은 같다.
- **끌어다 놓기와 배합 선택 창은 같은 저장 함수 하나**(`saveSelection`)를 쓴다. 끌기의 약속(`workspace/formulationDrag.ts`: `[data-formulation-drop]`에 `DROP_EVENT`)은 그대로다.
- **모달은 `Wizard`, 확인은 `ConfirmDialog`, 툴팁은 `Hint`.** 새 모달 부품을 만들지 않는다. 셋 다 고치지 않는다.
- **표의 모양은 `styles.css`의 `table.data`와 역할 클래스**가 정한다. 화면 코드에 새 숫자를 쓰지 않는다. `styles.css`는 T48-i만 고친다.
- **정렬은 `features/table/sort.tsx` 한 곳**. 서버에 정렬을 묻지 않는다.
- **탭 이름**은 `tabTitle`(처음 이름)과 화면의 `tab.setTitle`(상태로 정해지는 이름) 둘뿐이다. 화면이 작업 공간 상태를 직접 만지지 않는다.
- **설명글의 자리**는 `Hint`(`?`·`i`)와 안내 자리뿐이다. 예외는 `captions.test.ts`의 허용 목록에 이유와 함께 적는다.

### 9.2 작업 단위와 파일 범위

경로는 `backend/`, `frontend/src/`, `frontend/tests/e2e/` 아래다. **백엔드 개발자는 `backend/**`만, 프론트엔드 개발자는 `frontend/**`만 고친다.** 적지 않은 파일은 건드리지 않는다.

| 작업 단위 | 담당 | 먼저 끝나야 하는 것 | 고치는 파일 | 완료 조건 |
|---|---|---|---|---|
| **T48-a 보고서 목록 찾기 칸** | 프론트엔드 | 없음 | `features/reports/ReportsPage.tsx` · 시험: `report-page.spec.ts`(추가) | AT-223 통과 |
| **T48-b 탭 이름** | 프론트엔드 | 없음 | `features/nav/TopBar.tsx`, `main.tsx`(94줄), `features/history/NoteHistoryPage.tsx`(109줄) · 시험: `workspace-tabs.spec.ts` | AT-224 통과(실험 탭 부분은 T48-c 뒤) |
| **T48-c 실험 머리 줄** | 프론트엔드 | 없음 | `features/experiments/ExperimentDetailPage.tsx`(107·309줄) · 시험: `experiment-page.spec.ts`(36·109·112줄), `experiment-results.spec.ts`(119줄), `formulation-drop.spec.ts`(186·193줄) | AT-225 통과 |
| **T48-d 서버** | 백엔드 | 없음 | `apps/catalog/experiments.py`, `apps/catalog/api.py` · 시험: `tests/integration/test_experiment_selection.py`(새 파일), `tests/security/test_experiment_permissions.py`, `tests/integration/test_experiments.py`(99·160줄) | AT-226·AT-227 통과, `pytest -q` 전체 통과 |
| **T48-e 배합 선택 창·끌어다 놓기** | 프론트엔드 | T48-c(같은 파일), T48-d(e2e를 돌릴 때) | `features/experiments/ExperimentDetailPage.tsx`, `features/experiments/FormulationSelectDialog.tsx`(새 파일), `features/experiments/api.ts`, 삭제 `FormulationEntry.tsx`·`FormulationPicker.tsx` · 시험: `experiment-page.spec.ts`, `experiment-results.spec.ts`, `formulation-drop.spec.ts`, `field-message.spec.ts` | AT-228·AT-229 통과 |
| **T48-f 실험 화면 설명글·배치** | 프론트엔드 | T48-e(같은 파일). 눈으로 확인은 T48-i 뒤 | `features/experiments/ExperimentDetailPage.tsx`, `ResultTable.tsx`, `AttachmentsArea.tsx` · 시험: `experiment-page.spec.ts`, `experiment-results.spec.ts` | AT-230 통과 |
| **T48-g 설명글 정리·자동 검사(+ T48-h)** | 프론트엔드 | T48-a·c·e·f·i·j 전부(허용 목록이 마지막 모습을 본다) | `analytics/ComparisonPage.tsx`, `operations/OperationsPage.tsx`, `notifications/NotificationSettings.tsx`, `permissions/PermissionsPage.tsx`, `projects/ProjectsPage.tsx`, `measurements/MeasurementTemplatesPanel.tsx`, `templates/TemplatesPage.tsx`, `auth/ResetLinkBox.tsx`(표시 속성만), `src/design/captions.test.ts`(새 파일) · 시험: `screen-consistency.spec.ts`, `permissions.spec.ts`, `tooltip-required.spec.ts` | AT-231·AT-232 통과 |
| **T48-i 표 디자인·도구 줄** | 프론트엔드 | 없음 | `styles.css`(맨 끝 블록), `features/formulation-table/FormulationTablePage.tsx`, `features/home/icons.tsx` · 시험: `data-table.spec.ts`(새 파일), `formulation-page.spec.ts`, `import-wizard.spec.ts` | AT-233·AT-234 통과 |
| **T48-j 실험·원료 목록** | 프론트엔드 | 없음. 눈으로 확인은 T48-i 뒤 | `features/catalog/CatalogPage.tsx`, `features/experiments/ExperimentsPanel.tsx`, `features/assets/AssetsPanel.tsx`, `features/table/sort.tsx`(새 파일) · 시험: `catalog.spec.ts`, `assets.spec.ts`, `extraction-preview.spec.ts`, `experiment-page.spec.ts`(29~32·78~83줄), `field-message.spec.ts`(61~64줄), `formulation-page.spec.ts`(43~46줄) | AT-235 통과 |
| **T48-k 마무리**(한 사람) | — | 전부 | 전체 `npm run typecheck && npm run lint && npm run test:unit && npm run test:e2e`, `pytest -q`, Aside 점검 기록 · 문서(이 명세 밖의 파일은 책임 세션이 고친다): 10.5 | 전체 통과, 문서 갱신 |

**동시에 할 수 있는 것**(소스 파일이 겹치지 않는다)

- T48-d(백엔드)는 프론트엔드의 모든 작업 단위와 동시에 한다.
- 프론트엔드의 다섯 줄기는 서로 소스 파일이 겹치지 않는다: ① T48-c → T48-e → T48-f(실험 화면, 이 순서로만) ② T48-a ③ T48-b ④ T48-i ⑤ T48-j. 다섯으로 나눠 맡으면 동시에 할 수 있다.
- **시험 파일은 겹친다**: `experiment-page.spec.ts`(①과 ⑤ — 줄 범위가 다르다), `field-message.spec.ts`(①과 ⑤), `formulation-page.spec.ts`(④와 ⑤ — 줄 범위가 다르다). 줄기 ①·④를 먼저 병합하고 ⑤가 그 위에 맞춘다.
- T48-f와 T48-j는 T48-i가 정한 클래스 이름(3.1)만 쓰므로 T48-i를 기다리지 않고 만들 수 있다. 눈에 보이는 모양(행 높이·폭·정렬)은 T48-i가 병합된 뒤에 맞는다.
- T48-g는 프론트엔드의 다른 작업 단위가 모두 끝난 뒤에 한다. T48-k는 맨 마지막이다.

## 10. 결정 기록·인수 시험에 붙일 행(초안)

### 10.1 확정 결정 — `| ID | 상태 | 결정 | 영향 |`

| ID | 상태 | 결정 | 영향 |
|---|---|---|---|
| A-172 | 확정(2026-11-21) | **보고서 목록의 `찾기`에서 `내 것만` 체크박스를 지운다(화면만).** 라벨은 `만든 날 시작` → `from`, `만든 날 끝` → `to`(툴팁 없음), `검색` → `검색어` | 책임자 결정. 라벨 부분(`from`·`to`)은 A-183(2026-11-22)이 대체했다(라벨 없이 `~`). 서버의 `scope=mine`은 지우지 않는다(A-152와 같은 방식). 넘겨받은 초안만 모아 보는 길이 화면에서 없어진다(`작성자`는 최초 작성자만 거른다) — 받아들임. 반영: T48-a, AT-223 |
| A-173 | 확정(2026-11-21) | **탭 이름은 넷이다.** 작성 중인 실험 `실험 작성`, 제출된 실험(내 것·남의 것) `실험`, 보고서 편집 `보고서 작성`, 보고서 열람 `보고서`. 같은 이름의 탭이 여럿이어도 된다 | 책임자 결정. 탭에 실험번호·보고서 번호를 쓰던 것(T34)을 대체한다. 번호는 화면의 `h1`에 있다. 구현은 D-78. 반영: T48-b·T48-c, AT-224 |
| A-174 | 확정(2026-11-21) | **실험 화면의 `h1` 아래 줄은 `실험일 {날짜} · {작성자 이름}`이고, 제출된 실험에만 ` · 제출됨`을 붙인다.** 자리는 그대로. 프로젝트 코드와 `초안 · 나만 볼 수 있어요`·`모두 볼 수 있어요`는 지운다 | 책임자 결정. 프로젝트 코드는 실험번호(`h1`)에 이미 있다. 반영: T48-c, AT-225 |
| A-175 | 확정(2026-11-21) | **실험의 배합은 `배합 선택` 버튼 하나와 그 모달로 넣고 뺀다.** ① 버튼은 `배합` 구역 머리의 오른쪽 끝 ② 모달에서 실험 프로젝트의 배합표를 고르고 그 배합표의 배합(배합번호·비고)을 체크한다. 이미 들어 있는 배합은 체크된 채 열리고, 배합표를 바꿔도 체크가 남는다. 아래 줄은 `취소`와 주요 `저장` ③ 서버가 배합표마다 배합 칸을 정한다(없으면 배합표 이름으로 만든다, 6개까지). 배합 칸 이름 고치기는 남긴다 ④ 체크를 풀면 그 배합이 빠지고, 배합이 하나도 남지 않은 행은 결과 값과 함께 지운다. 결과 값이 있는 행이 지워지면 저장 전에 행 번호를 말하는 확인 창을 띄우고, 빈 행은 묻지 않고 지운다 ⑤ 배합번호 글자 입력, 키보드 집어 놓기 목록, `배합 칸 추가` 버튼을 지운다 ⑥ 배합표 화면에서 끈 배합은 실험의 배합 표 어디에 놓아도 그 배합표의 배합 칸에 들어간다 ⑦ 모달의 체크박스가 끌기의 키보드 대안이다(WCAG 2.5.7) | 책임자 결정. A-50의 "`+`로 칸 추가", T30의 번호 입력(D-36)·집어 놓기, T34의 "칸 머리·행의 칸에 놓기"를 대체한다. 서버의 번호 글자 입력 방식은 남긴다(시험이 쓴다). 구현은 D-74~D-77, 남은 판단은 O-95~O-97. 반영: T48-d·T48-e, AT-226~AT-229 |
| A-176 | 확정(2026-11-21) | **설명글의 자리 규칙.** 사용 방법은 `?` 툴팁, 덧붙인 정보는 `i` 툴팁, 문제는 안내 자리(오류), 당연한 말은 지운다. 모든 화면에 적용하고, 입력칸 아래에 설명글이 다시 생기면 실패하는 자동 검사를 둔다. 실험 화면의 구역은 `배합`(오른쪽 `배합 선택`) · `결과 데이터`(오른쪽 측정 템플릿 선택칸 + `열 추가`) · `첨부`이고, 간격은 제목 단계에 따라 토큰으로 준다(A-132) | 책임자 결정. A-131(입력칸 밑 안내 글 금지)·A-149(툴팁 둘)를 모든 설명글로 넓힌다. DESIGN.md의 "머리 아래 한 줄 설명"을 바꾼다. 분류와 검사는 D-79, 판단이 갈리는 곳은 O-99. 반영: T48-f·T48-g, AT-230~AT-232 |
| A-177 | 확정(2026-11-21) | **사용자·권한 화면의 `계정 추가` 옆에 `?` 툴팁을 둔다**: `Manager가 계정을 만들고 암호 설정 링크를 전해요. 받은 사람이 링크에서 암호를 정해요.` 계정은 지금처럼 Manager만 만든다(스스로 가입 없음) | 책임자 결정. A-52 ⑤·A-59 그대로. 반영: T48-g(T48-h를 합침), AT-232 |
| A-178 | 확정(2026-11-21) | **자료 표의 기본 규칙.** 숫자는 오른쪽 정렬·같은 폭 숫자, 단위는 머리에만. 모든 칸은 세로 가운데, 행 높이 44px. 행 동작(수정·복사)은 맨 오른쪽 칸의 툴팁 아이콘 버튼. 표는 페이지 폭을 채우고 `비고`가 남는 폭을 가진다. 빈 표는 표 안의 한 행으로 알린다. 배합표 화면은 표 바로 위 도구 줄 하나(왼쪽 `단위`, 오른쪽 `열 추가` · `행 추가` · `저장`), 새 행과 고치는 중인 행은 면색 | 책임자 결정. A-145의 "표 오른쪽 위 `저장`"과 A-146 ②의 "`열 추가`는 `버전` 오른쪽"을 도구 줄로 바꾼다. 보고서 본문의 표는 대상이 아니다. 구현은 D-80, 새 토큰과 남은 표는 O-98·O-101. 반영: T48-i(실험 화면의 표는 T48-f, 실험·원료 화면의 표는 T48-j), AT-233·AT-234, DESIGN.md |
| A-179 | 확정(2026-11-21) | **실험·원료 화면은 목록 표만 남긴다.** 머리글을 눌러 정렬하고, 긴 표는 머리 행을 고정한다. `새 실험`과 `원료 등록` 입력 묶음은 버튼 → 모달로 옮긴다 | 책임자 결정. A-76의 "`실험·원료` 화면 맨 위가 실험 목록"은 그대로, 인라인 양식만 없어진다. 구현은 D-81·D-82, 나머지 입력 묶음은 O-100. 반영: T48-j, AT-235 |

### 10.2 설계 제안 — `| ID | 제안 | 이유·조정 범위 |`

| ID | 제안 | 이유·조정 범위 |
|---|---|---|
| D-74 | 칸과 배합표의 연결(A-175 ③): 배합 칸 JSON에 선택 키 `table_id`를 더한다. 테이블·마이그레이션 없음. 실험 보기는 늘 `table_id`(없으면 `null`)를 돌려준다. `PUT …/slots`는 `id`가 같은 칸의 연결을 지니고(이름을 고쳐도 남는다), 칸 구성을 복사하는 두 명령은 같은 프로젝트일 때만 연결을 복사한다 | 배합 칸이 이미 JSON이라 키 하나로 끝난다. 이름으로 잇지 않으므로 칸 이름을 자유롭게 고칠 수 있다. 다른 프로젝트의 배합표를 가리키는 칸이 생기지 않는다 |
| D-75 | 배합 선택 반영 명령(A-175 ②~④): `PUT /experiments/{id}/formulations`, 본문은 "들어 있어야 하는 배합 전부". 서버가 지금과의 차이로 빼기 → 빈 행 지우기 → 넣기를 한 트랜잭션에 하고 버전을 한 번 올린다. 연결 없는 칸은 이름이 배합표 이름과 같은 칸 → 이름 없는 빈 칸 → 새 칸 순으로 잇는다. 넣는 순서는 배합표의 순서, 채우는 방식은 지금 그대로(그 칸이 빈 행부터, 모자라면 새 행). 감사기록은 지금 코드 넷을 그대로 쓴다. 번호 글자 입력 명령은 손대지 않는다 | 넣기와 빼기, 여러 배합표를 한 번에 해야 창의 `저장`이 원자적이다(규칙 9). 전체 집합을 받으면 창과 끌기가 같은 명령을 쓰고, 버전 확인이 "화면이 본 실험"과 같음을 보장한다. 지우기를 넣기보다 먼저 해야, 뺀 배합의 행에 새 배합이 들어가 결과 값을 물려받는 일이 없다(배합이 하나라도 빠진 행은 통째로 지운다 — O-95 답). 조정: O-96 |
| D-76 | 배합 선택 창(A-175 ①②④): 새 컴포넌트 하나가 기존 `Wizard`를 단계 하나로 쓴다. 배합 목록은 기존 `GET /formulation-tables/{id}`의 `rows`(배합번호·비고·값 유무)로 그린다 — 새 조회 끝점 없음. 체크 상태는 창 전체의 배합 id 집합 하나. 결과 값이 있는 행이 지워질 때만 기존 `ConfirmDialog`를 창 위에 띄운다. 값이 없는 배합은 체크할 수 없다 | DESIGN.md가 범용 모달을 새로 만들지 않게 한다. 지워질 행은 화면이 가진 실험 보기(`has_results`)로 미리 알 수 있어 서버에 두 번 묻지 않는다. 조정: 배합이 많아 찾기 칸이 필요하면 그때 더한다 |
| D-77 | 끌어다 놓기(A-175 ⑥): 놓을 자리 표시(`data-formulation-drop`)를 실험의 배합 표를 감싼 상자 하나로 옮기고, 놓으면 "들어 있는 배합 + 끈 배합"으로 같은 명령을 부른다. 끌기의 약속(`formulationDrag.ts`)은 그대로. 이미 들어 있는 배합만 끌면 요청 없이 알린다 | 놓는 자리를 가릴 필요가 없어졌다(서버가 배합 칸을 정한다). 특정 행의 칸 하나를 바꾸는 길은 없어진다(O-97) |
| D-78 | 탭 이름(A-173): 탭의 처음 이름을 정하는 `tabTitle`을 상단 줄 제목(`screenTitle`)과 나눈다(보고서 열람만 다르다). 실험 화면은 불러온 뒤 상태로 `실험 작성`/`실험`을 정하고, 보고서 열람 화면은 `보고서`로 고정한다(이전에 저장된 번호 이름을 덮는다). 탭 줄·작업 공간 상태는 고치지 않는다 | 상단 줄의 화면 제목까지 바꾸라는 결정은 없다. 실험의 상태는 불러와야 안다 |
| D-79 | 설명글 자동 검사(A-176): ① 정적 시험 — `small`·`.caption`·`.help`는 이유를 적은 허용 목록에 있는 것만 ② 화면 시험 — `screen-consistency`의 모든 화면에서 입력칸 안·바로 아래의 글은 안내 자리·오류·`role="status"`·`role="alert"`·경고 띠만. 입력칸 줄 바로 아래의 빈 상태·상태 문단에는 `role="status"`를 단다 | 정적 시험은 새 `small`을 막고, 화면 시험은 `<p>`로 쓴 설명글을 막는다. 둘 다 "무엇이 허용인지"를 코드로 적는다. 조정: 허용 목록 항목은 O-99의 답에 따라 바뀐다 |
| D-80 | 자료 표(A-178): 클래스 `table.data` + 역할 클래스(`num`·`fill`·`row-act`·`editing`·`empty`)와 감싸는 `.scroll-x`. 표는 `display: table; width: 100%`, 칸은 `height: var(--row-h)`·위아래 여백 0·세로 가운데. 새 아이콘 `edit`·`trash`. 저장·취소는 글자 버튼으로 남긴다. T48에서 적용하는 곳은 책임자가 든 세 화면(배합표·실험·실험·원료) | 지금 표는 `display: block`이라 폭을 채우지 못한다. 클래스를 붙인 표만 바뀌므로 보고서 본문의 표와 아직 옮기지 않은 표가 흔들리지 않는다. 조정: O-98·O-101 |
| D-81 | 정렬과 머리 행 고정(A-179): 정렬은 화면에 받은 행을 화면에서 한다(공용 `useSort`·`SortTh`, 오름 → 내림 → 서버 순서). 머리 행 고정은 표를 감싼 상자에 높이 한도를 주고 그 안에서 세로로 스크롤한다(`position: sticky; top: 0`) | 목록이 한 번에 다 온다(실험 최대 200건). 표가 가로 스크롤 상자 안에 있으면 페이지 스크롤에 붙는 고정은 되지 않는다(스크롤 상자가 기준이 된다) — 상자 안 스크롤이 좌우 분할·배율에서도 같은 식으로 동작한다. 조정: 높이 한도 값 O-98, 200건을 넘는 목록의 정렬은 서버 정렬이 필요하다 |
| D-82 | 실험·원료 화면(A-179): `새 실험`·`원료 등록`·`로트 등록`은 구역 머리의 보조 버튼 → `Wizard` 단계 하나. 목록(`ul`)은 자료 표로 바꾸고, 원료 고르기는 첫 열의 라디오 단추. 원본 파일의 파일 올리기는 칸 하나라 구역에 남긴다(라벨 + `i`). 찾기 칸은 목록을 거르는 칸이라 남긴다 | DESIGN.md: 구역 전체에 걸리는 버튼은 구역 머리, 부가 작업은 버튼 → 모달, 하나를 골라 아래에 보일 때는 라디오. 조정: O-100 |

### 10.3 결정 필요 — `| ID | 결정할 사항 | 지금 사용하는 임시 기준 | 결정 시점 | 책임 역할 |`

| ID | 결정할 사항 | 지금 사용하는 임시 기준 | 결정 시점 | 책임 역할 |
|---|---|---|---|---|
| O-95 | 체크를 푼 배합이 든 행에 **다른 배합 칸의 배합이 남아 있을 때** 무엇을 할지: 그 칸만 비운다 / 행을 통째로 지운다 | **책임자 답(2026-11-21): 행을 통째로 지운다**(결과 값이 있으면 확인 창). 마무리 단위에서 확정 결정으로 옮긴다 | 해소 | 프로젝트 책임자 |
| O-96 | 체크를 모두 풀어 **배합이 하나도 없게 된 배합 칸**을 저절로 지울지 | 임시 기준(T48에 적용): 지우지 않는다. 빈 배합 칸은 남고(빈 칸 경고가 뜬다) 머리 칸의 `칸 지우기`로 지운다 | 책임자가 화면을 본 뒤 | 프로젝트 책임자 |
| O-97 | 실험의 배합 표에 남길 줄 안 동작. 지금은 칸마다 `비우기`, 행마다 `행 삭제`, 머리 칸의 `칸 지우기`, 특정 행의 칸에 놓기(끌기·집어 놓기)가 있다 | 임시 기준(T48에 적용): `비우기`와 특정 행의 칸에 놓기는 화면에서 없앤다(체크 해제와 배합 선택으로 대신). `행 삭제`는 맨 오른쪽 칸의 아이콘 버튼으로, `칸 지우기`는 그대로 남긴다. 그 결과 같은 배합을 두 행에 넣거나 한 칸의 배합만 다른 배합으로 바꾸는 길은 화면에 없다(서버 명령은 남아 있다) | T48-e 시작 전 | 프로젝트 책임자 |
| O-98 | 표 규칙에 필요한 **새 값**: ① 행 높이 토큰 `--row-h`(44px — 값은 "767px 이하 누르는 대상 44px"로 이미 쓰지만 이름이 없다) ② 머리 행 고정 상자의 높이 한도 `--table-max-h`(70dvh) ③ 책임자가 말한 "면색"을 선·면색 `--c-line`으로 읽은 것(포인트 옅은 면 `--c-point-tint`일 수도 있다) ④ 표 칸 입력 폭의 인라인 숫자(88·96·128·160px)를 토큰으로 옮길지 | 임시 기준(T48에 적용): ①·②는 그 이름과 값으로 `:root`에 더한다. ③은 `--c-line`. ④는 손대지 않는다(이미 있는 값이고 새 숫자를 더하지 않는다) | T48-i 시작 전(DESIGN.md의 "새 값은 먼저 묻는다") | 프로젝트 책임자 |
| O-99 | 설명글 분류에서 판단이 갈리는 곳(5장): ① 재설정 링크 상자의 `이 링크는 지금 한 번만 표시돼요…`(6번) ② 서버·백업 카드의 설명 8개(18번) ③ 측정 결과 화면의 빈 상태 겸 방법 두 문장(40·41번) ④ 홈 순서 편집의 `아이콘을 끌어서 옮기세요`(42번) ⑤ 프로젝트의 `형식 3 …`(43번) | 임시 기준(T48에 적용): ① 그대로 보인다(경고) ② 카드 제목 옆 `i` ③ 그대로(빈 상태) ④ 그대로 ⑤ 그대로(값 표시) | T48-g 시작 전 | 프로젝트 책임자 |
| O-100 | 실험·원료 화면의 나머지 입력과 버튼 자리: ① `로트 등록`(지금 인라인 양식) ② 원본 파일의 `파일 올리기` ③ `새 실험`·`원료 등록` 버튼을 구역 머리에 둘지 화면 머리에 둘지 | 임시 기준(T48에 적용): ① 구역 머리 버튼 → 모달(원료 등록과 같은 방식) ② 칸 하나라 구역에 남긴다(라벨 `파일 올리기` + `i`) ③ 구역 머리(그 구역의 목록에 더하는 동작이다) | T48-j 시작 전 | 프로젝트 책임자 |
| O-101 | 자료 표 규칙을 나머지 네 표(보고서 목록, 감사 이벤트, 측정 결과의 비교 표, 보고서 열람 화면의 표)에 언제 적용할지 | 임시 기준(T48에 적용): T48에서는 하지 않는다(책임자가 든 세 화면만). 규칙과 클래스는 그대로 쓸 수 있게 둔다 | T48 뒤 | 프로젝트 책임자 |

### 10.4 인수 시험 — `| 시험 ID | 단계 | 요구사항 | 시나리오 | 합격 기준 | 상태 |`

요구사항 번호는 초안이다(마무리 단위가 추적표와 맞춘다).

| 시험 ID | 단계 | 요구사항 | 시나리오 | 합격 기준 | 상태 |
|---|---|---|---|---|---|
| AT-223 | P2 | FR-031, NFR-006 | 보고서 목록 찾기 칸 (A-172, 날짜 라벨은 A-183이 대체) (T48) | `#/daily`의 `찾기` 구역: 글자 `내 것만`인 체크박스 0개; 라벨이 정확히 `검색어`·`작성자`·`from`·`to`인 칸이 하나씩이고 `만든 날 시작`·`만든 날 끝` 라벨 0개; `from`·`to`는 `type="date"`; 목록 요청의 `scope`가 늘 `all`; `from`에 날짜를 넣으면 요청에 그 날짜가 실림; 다른 사람이 쓴 보고서가 목록에 보임 | 미실행 · e2e `report-page.spec.ts` |
| AT-224 | P2 | FR-033, NFR-006 | 탭 이름 넷 (A-173) (T48) | 초안 실험을 열면 선택된 탭의 글 `실험 작성`; 제출하면 주소를 옮기지 않고 `실험`으로 바뀜; 다른 사용자가 그 실험을 열면 `실험`; 새 보고서를 만들면 `보고서 작성`; 제출된 보고서를 `#/notes/{id}`로 열면 `보고서`(상단 줄 제목은 `보고서 열람` 그대로); 실험 둘을 열면 같은 글의 탭 둘; 탭 글에 실험번호·보고서 번호 없음 | 미실행 · e2e `workspace-tabs.spec.ts` |
| AT-225 | P2 | FR-030, NFR-006 | 실험 머리 줄 (A-174) (T48) | 초안 실험: `h1` 아래 문단의 글이 정확히 `실험일 2026-04-01 · {작성자 이름}`(프로젝트 코드·`초안`·`나만 볼 수 있어요` 없음); 제출 뒤 `실험일 2026-04-01 · {작성자 이름} · 제출됨`(`모두 볼 수 있어요` 없음); 그 문단의 y가 `h1`보다 아래·첫 구역보다 위 | 미실행 · e2e `experiment-page.spec.ts` |
| AT-226 | P1 | FR-030, FR-029, NFR-008 | 칸과 배합표의 연결·배합 선택 반영 명령 (A-175) (T48) | 배합표 `상도`(배합 셋)·`하도`(배합 둘)인 프로젝트의 새 실험: ① 상도 둘을 보내면 첫 칸의 이름 `상도`·`table_id` = 상도, 행 2개, 버전 +1 ② 이어서 상도 둘 + 하도 하나 → 칸 2개(둘째 `하도`), 하도는 No.1의 하도 칸, 행 2개 ③ 칸 이름을 `상`으로 고친 뒤 상도 하나를 더 넣어도 칸 수 그대로 2개이고 그 칸에 들어감(`table_id` 유지) ④ 연결 없는 칸의 이름이 `하도`인 옛 실험에 하도 배합을 넣으면 그 칸을 잇고 새 칸을 만들지 않음 ⑤ 하도 하나를 뺀 집합 → 상도가 남아 있어도 그 행과 결과 값이 지워지고 `run_deleted` 기록(O-95 답) ⑥ 한 행의 배합을 모두 뺀 집합 → 그 행과 결과 값이 지워지고 `run_deleted` 기록에 지우기 전 배합번호·`(결과 n개)`, 다음 새 행의 번호는 지운 번호를 다시 쓰지 않음 ⑦ 빼기와 넣기를 한 요청에: 버전은 한 번만 +1 ⑧ 칸이 6개인 실험에 일곱째 배합표의 배합 → 422 `fields.slots`이고 아무것도 바뀌지 않음(같은 요청의 빼기도 되돌려짐) ⑨ 값 없는 배합·다른 프로젝트의 배합 → 422 `fields.formulation_ids`, 없는 id → 404 ⑩ 옛 시료가 있는 행이 지워질 집합 → 409이고 아무것도 바뀌지 않음 ⑪ 지금과 같은 집합 → 200, 버전·감사기록 그대로 ⑫ 넣은 버전은 그때의 최신 버전이고 넣는 순서는 배합표의 순서 ⑬ 같은 프로젝트에서 불러오기는 `table_id`를 복사하고 다른 프로젝트에서는 `null` ⑭ `text` 방식의 기존 시험이 그대로 통과 | 미실행 · pytest `test_experiment_selection.py`, `test_experiments.py`, `test_experiment_links.py` |
| AT-227 | P0 | FR-030, FR-032, NFR-008 | 배합 선택 반영 명령의 권한·동시성 (A-175, 규칙 6·9) (T48) | 남의 초안 → 404; 제출된 남의 실험 → 403; Author가 아닌 만든 사람 → 403; 진행 중이 아닌 프로젝트 → 409; 틀린 `expected_row_version` → 409이고 바뀐 것 없음; 같은 요청키·같은 본문 재전송 → 처음 결과(행이 두 번 생기지 않음); 같은 요청키·다른 본문 → 409 `IDEMPOTENCY_MISMATCH` | 미실행 · pytest `security/test_experiment_permissions.py`, `test_experiment_selection.py` |
| AT-228 | P1 | FR-030, FR-029, NFR-006 | 배합 선택 창 (A-175) (T48) | `배합` 구역 머리의 오른쪽 끝에 `button` `배합 선택` 하나(`h2`와 같은 줄); `배합 칸 추가`·`넣기`·`비우기` 버튼, `배합번호 입력` 콤보박스, `배합 목록` 리스트박스 0개; 누르면 `dialog` `배합 선택`; 배합표 선택칸의 선택지가 이 실험 프로젝트의 배합표뿐; 체크박스의 이름이 배합번호이고 옆에 비고; 값 없는 배합은 비활성 + `(값 없음)`; 바꾼 것이 없으면 `저장` 비활성; 상도 둘 체크 → 배합표를 하도로 → 하나 체크 → 상도로 돌아오면 둘이 체크된 채 → `저장` → 요청은 `PUT …/formulations` 한 번(`formulation_ids` 3개), 창이 닫히고 행 2개·`칸 1 이름` `상도`·`칸 2 이름` `하도`, 결과 안내 `3개를 넣었어요.`; 다시 열면 그 셋이 체크돼 있음; 결과 값을 넣은 No.2의 배합을 모두 풀고 `저장` → 요청 전에 확인 창(글에 `No.2`와 `결과값도 함께 지워져요`), `취소`면 요청 0번·체크 그대로, `삭제`면 No.2 행이 없어짐; 결과 값이 없는 행만 지워질 때는 확인 창 없이 저장; 422를 가로채 돌려주면 창이 열린 채 그 글이 `alert`로 보임; 키보드만으로(Tab·Space·Enter) 넣기까지 됨; 배합 칸 이름을 고치고 다시 넣어도 그 칸에 들어감; 남에게는 `배합 선택` 0개 | 미실행 · e2e `experiment-page.spec.ts`, `experiment-results.spec.ts` |
| AT-229 | P2 | FR-030, FR-029, NFR-006 | 표 어디에나 끌어다 놓기 (A-175 ⑥) (T48) | 좌우 분할에서 배합표의 행을 실험의 배합 표의 **머리 칸·행의 칸·빈 행 어디에** 놓아도 요청 `PUT …/formulations` 한 번이고 그 배합표의 배합 칸에 들어감; 끄는 동안 `[data-drop-over]`가 표를 감싼 상자 하나에 붙음; `배합` 제목·표 밖에 놓으면 요청 0번; 선택한 두 행을 끌면 둘 다 들어가고 선택이 풀림; 이미 들어 있는 배합만 끌면 요청 0번·`이미 들어 있는 배합이에요.`; 다른 프로젝트의 배합은 요청 0번·`다른 프로젝트의 배합은 놓을 수 없어요.`; 하도 배합표의 행을 놓으면 `하도` 배합 칸이 생김; 왼쪽 60%·오른쪽 80% 배율에서도 됨; 작성자가 아니면 `[data-formulation-drop]` 0개 | 미실행 · e2e `formulation-drop.spec.ts` |
| AT-230 | P2 | FR-030, NFR-006 | 실험 화면 설명글·배치 (A-176) (T48) | 구역 `h2`가 차례로 `배합`·`결과 데이터`·`첨부`; `결과 데이터` 구역 머리에 이름 `측정 템플릿`인 선택칸과 `열 추가`가 `h2`와 같은 줄 오른쪽; 세 `h2` 옆에 `설명` 버튼(`data-kind="help"`)이 있고 글이 4.6의 글; `파일 올리기` 라벨 옆 `정보` 버튼의 글이 `PDF·DOCX·XLSX·CSV·TXT·PNG·JPEG, 50 MiB 이하`이고 라벨 글은 정확히 `파일 올리기`; 화면에 `배합번호를 넣으면`·`측정 템플릿을 고르거나`·`끌어다 놓아도 돼요`·`제출하면 모두에게 공개돼요` 글자가 툴팁 밖에 0곳; 행이 없으면 두 표 모두 표 안의 한 행 `행이 없어요.`(표 밖 문단 0개), 행은 있고 열이 없으면 결과 표에 `열이 없어요.`; 읽기만 하는 사람에게는 `설명` 버튼 0개; 구역 간격 검사(`screen-consistency`의 `실험`) 통과 | 미실행 · e2e `experiment-page.spec.ts`, `screen-consistency.spec.ts` |
| AT-231 | P2 | NFR-006 | 설명글 정적 검사 (A-176) (T48) | `frontend/src/**/*.tsx`의 `<small`·`caption`·`help` 클래스가 모두 허용 목록에 있음; 허용 목록에 없는 `<small>`을 하나 더하면 실패하고 글에 그 파일·줄이 나옴; 허용 목록의 항목이 소스에 없으면 실패 | 미실행 · vitest `src/design/captions.test.ts` |
| AT-232 | P2 | FR-001, NFR-006 | 입력칸 아래 설명글 없음·계정 추가 툴팁 (A-176·A-177) (T48) | `screen-consistency`의 화면 15개 모두에서 `fieldCaptions`가 빈 배열; 사용자·권한 화면의 `h2` `계정 추가` 옆 `설명` 버튼의 글이 A-177의 두 문장이고 `초기 암호 설정 링크예요` 글자 0곳; 실험·원료 화면 머리 제목 옆 `정보` 버튼의 글이 `원료·로트·배합·문서의 출처 관계만 관리해요. 재고 수량·보관 위치는 다루지 않아요.`이고 머리 아래 문단 0개(첫 구역이 머리 아래 16px); 프로젝트·알림 설정·템플릿·측정 항목·서버·백업 화면에서 5장의 글이 툴팁 안에만 있음 | 미실행 · e2e `screen-consistency.spec.ts`, `permissions.spec.ts`, `tooltip-required.spec.ts` |
| AT-233 | P2 | NFR-006 | 자료 표 규칙 (A-178) (T48) | 배합표·실험의 배합 표·결과 표·실험 목록에서: 표의 폭 = 감싼 상자의 안쪽 폭(±1px, 넘치지 않을 때); 숫자 열의 `th`·`td`·입력칸의 `text-align`이 `right`이고 `font-variant-numeric`에 `tabular-nums`; 숫자 칸의 글에 단위 글자 없음(머리에만); 모든 칸의 `vertical-align`이 `middle`; 1280px에서 입력이 있는 행·없는 행의 높이가 44px(±1px, 선 포함 45px까지), 375px에서 44px 이상; 행 동작 버튼이 모두 그 행의 마지막 칸 안에 있고 글자 없는 버튼이며 이름 = 툴팁; `비고`(없으면 4.9·4.10의 `fill` 열)의 폭이 다른 열보다 넓고 표의 남는 폭을 가짐; 행이 없으면 `tbody`의 행이 하나이고 그 칸의 `colSpan` = 열 수; 고치는 중인 행·새 행의 칸 배경 = `--c-line`의 계산 값, 잠긴 행은 투명; 보고서 본문 안의 표는 `data` 클래스가 없음 | 미실행 · e2e `data-table.spec.ts` |
| AT-234 | P2 | FR-021, NFR-006 | 배합표 화면의 도구 줄 (A-178) (T48) | `단위` 선택칸과 `열 추가`·`행 추가`·`저장`이 한 줄(아래쪽 선 ±1px)이고 그 줄이 표 바로 위(둘 사이에 다른 요소의 상자 없음 — 안내 자리 제외); `단위`가 왼쪽 끝, 버튼 순서가 왼쪽부터 `열 추가`·`행 추가`·`저장`이고 `저장`의 오른쪽 끝 = 구역의 오른쪽 끝(±1px); 구역 머리에 버튼 0개, 표의 머리 칸에 `열 추가` 0개, 표 아래에 `행 추가` 0개; `저장`만 주요 버튼; 저장된 행의 `{번호} 수정`·`{번호} 복사`가 글자 없는 아이콘 버튼; AT-192~AT-194의 나머지 단언(새 행·잠금·표 창·열 추가 창)이 그대로 통과 | 미실행 · e2e `formulation-page.spec.ts`, `import-wizard.spec.ts` |
| AT-235 | P2 | FR-030, NFR-006 | 실험·원료 목록 (A-179) (T48) | `main` 안에 인라인 양식(`form`) 0개, `h3` `새 실험` 0개; `실험` 구역 머리의 `새 실험` → `dialog` `새 실험`(칸 `프로젝트`·`실험일`·`제목`·`이전 실험에서 불러오기`, 프로젝트가 비면 `만들기` 비활성), 만들면 실험 화면으로 감; `원료` 구역 머리의 `원료 등록` → `dialog`, 등록하면 원료 표에 행이 늘어남; 원료 표의 라디오를 고르면 `로트` 구역이 나타나고 `로트 등록`도 `dialog`; 실험 목록의 `실험일` 머리글을 누르면 그 `th`의 `aria-sort`가 `ascending`이고 행이 날짜 오름차순, 다시 누르면 `descending`, 또 누르면 `none`이고 처음 순서; `No. 수`는 숫자 크기로 정렬됨; 머리글 버튼은 키보드(Enter)로도 됨; 행이 많은 실험 목록에서 감싼 상자를 아래로 스크롤해도 머리 행의 y가 상자의 위쪽과 같음(±1px); 원료·원본 파일·옛 자료실 배합이 `table`이고 `ul` 목록 0개; Author가 아니면 `새 실험` 0개 | 미실행 · e2e `catalog.spec.ts`, `experiment-page.spec.ts`, `assets.spec.ts` |

### 10.5 마무리 단위가 고칠 문서와 이전 결정에서 없어지는 것

| 문서 | 고칠 것 |
|---|---|
| `docs/decisions/decision-log.md` | 10.1~10.3의 행. 아래 "없어지는 것"을 해당 행의 영향 칸에 덧붙인다 |
| `docs/testing/acceptance-and-operations.md` | 10.4의 행. 기존 행의 글: AT-107(번호 입력 문법 — 서버 시험은 남고 화면 길이 없어짐), AT-109·AT-110(실험 화면 e2e — 번호 입력·키보드 집어 놓기가 배합 선택 창으로), AT-116(값 있는 행의 배합 교체 — 화면에서 칸 하나를 바꾸는 길이 없어짐, 서버 시험은 남음), AT-136(끌어다 놓기 — 놓을 자리가 표 전체로, AT-229이 대체), AT-192·AT-194(`저장`·`열 추가`의 자리 — AT-234), AT-195(배합번호 콤보박스가 실험 화면에서 없어짐) |
| `docs/plans/traceability.md` | FR-030·FR-029·FR-031·FR-033·FR-021·FR-001 → T48 → AT-223~AT-235 |
| `docs/product/functional-spec.md` | 실험 화면의 배합 넣기(`번호 직접 입력`·`배합번호 입력`·`숫자만`·`집어 놓기`가 나오는 25·53·91·264·282줄 근처)를 배합 선택 창으로. 보고서 목록의 찾기 칸, 탭 이름, 실험·원료 화면의 모달 |
| `docs/design/api-and-permissions.md` | 6.1의 `slots[].table_id`, 6.2의 새 명령, 6.3·6.4의 연결 보존 |
| `docs/design/data-model.md` | `Experiment.slots` 항목의 `table_id` |
| `docs/design/t30-experiment-page-spec.md` | 6.4(배합 칸 — `table_id`), 6.6(배합 연결 명령 — 화면은 쓰지 않음, 6.2가 대신), 6.8(배합 자동완성 — 실험 화면은 쓰지 않음), 7.2(`새 실험` 인라인 양식 → 모달), 7.3(번호 입력·집어 놓기·`배합 칸 추가`·머리 줄)에 "T48로 바뀜" |
| `docs/design/t34-workspace-tabs-spec.md` | 3.1(탭 이름 — 번호 대신 네 이름), 5.2·7.4(놓을 자리 — 머리 칸·행의 칸 대신 표 전체, `data-slot-id`·`data-run-id` 없음, 집어 놓기와 같은 요청 → 배합 선택 반영 명령) |
| `docs/design/t29-formulation-page-spec.md`, T47 명세 | 배합표 화면의 뼈대(T47 4.1: `저장`은 구역 머리, `열 추가`는 머리 칸, `행 추가`는 표 아래 → 도구 줄), D-64(`수정` 작은 글자 버튼 → 아이콘 버튼), T47 3.1의 11번 툴팁 글, D-67(콤보박스 넷 → 셋) |
| `DESIGN.md` | 11장 |
| `CHANGELOG.md`, `CLAUDE.md` 현재 단계 | T48 한 줄 |

**이전 결정에서 없어지는 것**

| 이전 결정·명세 | 없어지는 것 |
|---|---|
| A-50, T30 명세(D-36) | 배합 칸을 `+`(`배합 칸 추가`)로 더하는 것, 배합번호를 글자로 넣는 것(범위 `001~003`·숫자만 입력 포함)과 그 자동완성·`넣지 못한 번호` 안내, `넣을 칸`을 사람이 고르는 것 |
| T30 명세(AT-110) | 키보드 집어 놓기 목록(`배합 고르기`)과 `{칸} 칸에 놓기`·`No.{n} {칸}에 놓기` 버튼 → 배합 선택 창의 체크박스 |
| A-80, T31 명세 | 칸마다의 `비우기` 버튼, 한 칸의 배합만 다른 배합으로 바꾸는 화면 길(서버 명령은 남음) — O-97 |
| T34 명세 5.2·7.4(AT-136) | 놓을 자리를 머리 칸·행의 칸으로 가리는 것, 행의 칸에 놓아 그 칸을 바꾸는 것, "한 행의 한 칸에는 배합 하나만 넣어요" 안내가 화면에 뜨는 길 |
| T34 명세 3.1, A-123 | 탭 이름에 실험번호·보고서 번호를 쓰는 것 |
| T30 명세 7.3 | 실험 머리 줄의 프로젝트 코드와 `초안 · 나만 볼 수 있어요`·`모두 볼 수 있어요` |
| A-86·T32 명세(보고서 목록) | `내 것만` 체크박스(넘겨받은 초안까지 모아 보는 길) |
| A-145·A-146 ②, D-64 | `저장`이 구역 머리 오른쪽 끝, `열 추가`가 `버전` 머리 칸 오른쪽, `행 추가`가 표 아래, 행의 `수정`이 작은 글자 버튼인 것 |
| A-76, T30 명세 7.2 | 실험 목록 아래의 `새 실험` 인라인 양식 |
| DESIGN.md `화면 공통 배치` | "화면 설명이 필요하면 머리 아래 한 줄" |

## 11. DESIGN.md에 넣을 문장(초안, 마무리 단위가 옮긴다)

- **`표·지표`의 첫 항목을 바꾸고 항목을 더한다**:
  - "표 글자는 14/21, 행 구분은 `line`, 머리글은 `text-sub` 600. **자료 표**(`table.data`, A-178)는 감싼 상자(`.scroll-x`)의 폭을 채우고, 넘치면 그 상자가 가로로 스크롤한다."
  - "자료 표의 행 높이는 `--row-h`(44px)이고 모든 칸은 세로 가운데다. 칸의 위아래 여백은 없다(입력칸 40px이 그 안에 든다)."
  - "숫자 열은 오른쪽 정렬·같은 폭 숫자(`num`: `text-align: right; font-variant-numeric: tabular-nums`)이고 단위는 머리글에만 쓴다. 칸에 단위를 되풀이하지 않는다."
  - "남는 폭은 열 하나가 가진다(`fill`): `비고`가 있으면 `비고`, 없으면 제목·이름 열."
  - "행 동작은 맨 오른쪽 칸(`row-act`)에 모으고 툴팁 달린 아이콘 버튼으로 한다(수정 `edit`, 복사 `copy`, 삭제 `trash`). 저장·취소 같은 결정 동작은 글자 버튼이다."
  - "행이 없는 표는 표 안의 한 행(`td.empty`, 보조 글자색)으로 알린다. 표 밖 문단으로 알리지 않는다."
  - "새 행과 고치는 중인 행은 선·면색 면(`tr.editing`)이다. 잠긴 행은 면이 없다(A-145)."
  - "표에 딸린 도구(단위 선택, 열 추가·행 추가·저장)는 표 바로 위 한 줄에 둔다: 왼쪽에 선택칸, 오른쪽 끝에 버튼 묶음과 주요 버튼."
  - "목록 표의 머리글은 눌러 정렬한다(A-179): 머리 칸 전체가 버튼이고 방향은 `aria-sort`와 ▲·▼로 말한다. 긴 표는 감싼 상자의 높이를 `--table-max-h`로 묶고 머리 행을 상자 위에 붙인다(`.scroll-x.sticky-head`). 그림자를 쓰지 않는다."
  - "이 규칙은 보고서 본문 안의 표에 걸지 않는다(문서 내용)."
- **`배치와 간격`에 더한다**: "표 토큰은 둘이다: 행 높이 `--row-h`(44px), 머리 행을 고정하는 상자의 높이 한도 `--table-max-h`(70dvh). 화면 코드에 표의 높이·폭 숫자를 새로 쓰지 않는다."(O-98가 정해진 뒤)
- **`설명 툴팁(Hint)`에 더한다**: "설명글의 자리는 넷뿐이다(A-176): 사용 방법은 `?`, 덧붙인 정보는 `i`, 문제는 안내 자리, 당연한 말은 쓰지 않는다. 구역의 설명은 구역 제목 옆, 칸의 설명은 라벨 옆, 화면의 설명은 화면 제목 옆 툴팁이다. `small`·`.caption`은 자료 값과 상태 표시에만 쓰고 `captions.test.ts`의 허용 목록에 이유를 적는다."
- **`화면 공통 배치`의 화면 머리 항목을 바꾼다**: "화면 설명이 필요하면 머리 아래 한 줄(본문 16px)만 둔다" → "화면 설명은 화면 제목 옆 `i` 툴팁으로 둔다. 머리 아래 한 줄은 그 화면의 자료(실험일·작성자)나 상태에만 쓴다."
- **`입력`에 더한다**: "입력칸 줄 바로 아래의 빈 상태·상태 문단에는 `role="status"`를 단다(설명글과 구분된다 — `screen-consistency`의 `입력칸 아래 설명글` 검사)."
- **`머리줄·메뉴·탭`의 탭 항목에 더한다**: "실험·보고서 탭의 이름은 넷이다(A-173): `실험 작성`·`실험`·`보고서 작성`·`보고서`. 번호는 탭이 아니라 화면 제목에 있다."
- **`구역·카드·창`의 구역 항목에 더한다**: "목록에 새 항목을 더하는 양식(새 실험, 원료 등록)은 구역 머리의 보조 버튼 → 모달 창이다(A-179). 화면에는 목록 표만 남긴다."
- **끌어다 놓기 강조 항목을 바꾼다**: "끌어다 놓기 강조: 놓을 자리(실험의 배합 표 전체)에 2px 포인트 점선."

## 12. 위험 요소와 범위 밖

| 위험 | 대비 |
|---|---|
| 배합 하나를 빼면 다른 칸의 배합까지 그 행이 통째로 지워진다(O-95 답) | 결과 값이 있으면 확인 창이 행 번호를 말한다. 다른 칸의 배합은 창에서 다시 넣으면 새 행이 된다 |
| 화면이 "들어 있는 배합 전부"를 잘못 모으면(배합표 없는 옛 배합을 빼먹는 등) 저장할 때 그 배합이 빠진다 | `included()`는 배합 선택 창의 목록이 아니라 실험 보기의 모든 행·칸에서 모은다(4.5). AT-228·AT-226가 본다. 버전 확인이 다른 창의 변경을 막는다 |
| 지워질 행의 계산이 화면과 서버에서 어긋나면 확인 없이 결과 값이 지워진다 | 규칙이 한 문장이다(배합이 있던 행에서 배합이 모두 빠지면 지운다). AT-228이 "결과 값이 있는 행이 지워질 때 요청 전에 확인 창"을, AT-226가 서버 쪽을 본다 |
| 같은 배합을 두 행에 넣는 길, 한 칸의 배합만 바꾸는 길이 화면에서 없어진다(반복 시험을 같은 배합으로 두 번 기록하는 경우) | O-97. 서버 명령(`formulation-links`)은 남아 있어 화면만 되살리면 된다 |
| 배합 칸이 6개인 실험에 새 배합표의 배합을 넣으면 저장이 통째로 실패한다 | 창 안에 글로 알린다(`배합 칸은 6개까지예요…`). `칸 지우기`로 빈 칸을 지우고 다시 한다 |
| 연결 없는 칸을 이름으로 잇는 규칙은 이름이 조금만 달라도(빈칸·대소문자) 새 칸을 만든다 | 옛 실험에서 한 번만 일어난다. 만들어진 칸은 이름을 고치거나, 빈 칸은 `칸 지우기`로 지운다 |
| 배합이 수백 개인 배합표는 배합 선택 창의 목록이 길다 | 창의 본문이 스크롤한다. 찾기 칸은 범위 밖(요청 없음) |
| 탭 이름이 같아져 탭의 `닫기`·`새로 고침` 버튼 이름과 탭 한도 안내도 구분되지 않는다. 이름으로 탭 하나를 찾는 시험은 둘 이상을 만날 수 있다 | 책임자가 받아들였다. 번호는 화면의 `h1`에 있다. 시험은 선택된 탭(`selected: true`)이나 순서로 찾는다 |
| 고치는 중인 행의 면색(`--c-line`) 위에서 입력 테두리 대비가 3.37:1로 여유가 작다(DESIGN.md) | 기준 3:1은 넘는다. Aside 점검에서 본다. 책임자가 포인트 옅은 면을 고르면 클래스 한 줄만 바꾼다(O-98) |
| 머리 행 고정을 위해 표가 상자 안에서 따로 스크롤한다(페이지 스크롤과 이중). 짧은 화면·배율이 큰 칸에서는 상자가 낮다 | 높이 한도를 칸 배율로 나눈다(3.1). Aside 점검에서 좌우 분할·60%·150%를 잰다. 값은 O-98 |
| 정렬은 화면에 받은 행만 한다 — 실험이 200건을 넘으면 서버가 준 200건 안에서만 정렬된다 | 지금도 목록은 200건까지만 보인다(코드의 알려진 한계). 넘으면 서버 정렬·페이지 나누기를 따로 설계한다 |
| `table.data`로 바꾸면 표의 폭·행 높이가 달라져 좌표를 재는 기존 e2e(`field-button-align`·`reflow`·`screen-consistency`의 375px 넘침)가 흔들릴 수 있다 | 클래스를 붙인 표만 바뀐다. 작업 단위마다 회귀로 돌린다(13장) |
| 설명글을 툴팁 뒤로 옮기면 처음 쓰는 사람이 방법을 놓칠 수 있다(특히 서버·백업 카드의 기준 값) | 책임자 결정(A-176). 판단이 갈리는 곳은 O-99로 남겨 임시 기준을 적었다. 사용 방법(코치마크)은 그대로 있다 |
| 정적 검사의 허용 목록이 "허용 한 줄 더하기"로 흐려질 수 있다 | 항목마다 이유 글자를 요구하고, 화면 시험(②)이 입력칸 아래 자리를 따로 막는다 |
| 세 사람 이상이 같은 e2e 파일을 고친다(`experiment-page.spec.ts` 등) | 9.2의 병합 순서. e2e는 고정 포트라 한 번에 한 사람만 돌린다 |
| `ConfirmDialog`를 `Wizard` 위에 겹쳐 띄우는 것은 이 코드에서 처음이다(네이티브 `<dialog>` 둘) | 표준 동작(나중에 `showModal()`한 창이 위)이다. AT-228과 Aside 점검에서 포커스가 확인 창 → 배합 선택 창 → `배합 선택` 버튼으로 돌아오는지 본다. 확인한 환경은 Chromium뿐이다 |

**범위 밖**(요청에 없어 하지 않는 것)

- 배합 선택 창의 찾기·전체 선택·배합표를 가로지르는 목록, 넣는 순서를 사람이 정하는 것, 행(No.)의 순서 바꾸기.
- 같은 배합을 두 행에 넣는 화면, 한 칸의 배합만 바꾸는 화면, 이미 넣은 배합의 버전을 최신으로 올리는 화면.
- 배합 칸의 순서 바꾸기, 배합 칸과 배합표의 연결을 사람이 고치는 화면, 옛 실험의 칸을 미리 잇는 일괄 변환.
- 서버의 번호 글자 입력 방식(`text`)·`mine` 조건 지우기.
- 탭에 번호를 툴팁으로 보이기, 탭 이름을 사람이 고치기.
- 서버 정렬·페이지 나누기, 정렬 상태 저장, 열 숨기기·열 폭 조절.
- 자료 표 규칙을 보고서 목록·감사 이벤트·비교 표·보고서 열람 화면에 적용(O-101), 표 칸 입력 폭의 토큰화(O-98 ④).
- 실험 화면 첨부 목록·원본 파일 목록의 줄 안 링크를 아이콘으로 바꾸기, 문서·시료 입력 화면 만들기.
- 스스로 가입, 계정 만들기 권한 바꾸기.
- 어두운 모드, Chromium 밖 브라우저 확인.

## 13. 구현 순서와 검증

1. **먼저 정할 것**: O-99(T48-g 전). 답이 없으면 임시 기준으로 만든다. 책임자 답(2026-11-21): O-95 행을 통째로 지운다, O-97·O-98(②의 "면색"은 지금 쓰는 회색 면)·O-100은 임시 기준 그대로 확정.
2. **동시에 시작**: 백엔드 개발자는 T48-d. 프론트엔드 개발자는 줄기 다섯(9.2) — 한 사람이면 T48-i → T48-a → T48-b → T48-c → T48-e → T48-f → T48-j → T48-g 순서를 권한다(공통 CSS가 먼저, 자동 검사가 마지막).
3. T48-e는 6.2의 계약만 보고 만든다. AT-228·AT-229은 T48-d가 병합된 서버에서 돌린다. 그 전에는 요청을 가로채(`page.route`) 화면 쪽만 확인할 수 있다.
4. e2e는 고정 포트(8000·5173)를 써서 한 번에 한 사람만 돌린다. 개발 서버는 이미 떠 있다(띄우거나 내리지 않는다).
5. **작업 단위마다의 완료 조건**: ① 자기 인수 시험을 먼저 넣어 실패를 확인한 뒤 통과 ② 7.1·7.2에서 자기 몫의 확인 통과 ③ 회귀 통과 — 프론트엔드는 `screen-consistency`·`field-button-align`·`flat-design`·`step-sidebar`·`coach-marks`·`reflow`·`tooltip-required`와 `npm run typecheck && npm run lint && npm run test:unit`, 백엔드는 `cd backend && .venv/Scripts/python -m pytest -q` ④ 화면 단위는 7.3의 Aside 점검 값 기록.
6. **마무리(T48-k)**: 둘을 합친 뒤 `cd frontend && npm run typecheck && npm run lint && npm run test:unit && npm run test:e2e`, `pytest -q`, 6.2의 문장 대조(서버의 422 글 = 화면에 보이는 글), Aside 점검, 문서 갱신(10.5). 실행하지 않은 시험을 통과했다고 쓰지 않는다.

## 14. 추가 작업 단위: 서버·백업 문구 · 전체 보기 화면 · 파일 놓는 자리 (T48-l · T48-m · T48-n)

책임자가 2026-11-21에 더한 요청 셋이다(확정: A-180~A-182). 앞 장들과 같은 규칙으로 적었다 — 구현 방법은 설계 제안 D-83~D-85, 책임자 판단이 필요한 것은 결정 필요 O-102~O-106, 이 문서가 정한 것은 **(가정)**. 줄 번호는 2026-11-21 작업 폴더 기준이다. 아직 아무것도 구현·실행하지 않았다.

이 장에서 쓰는 말:

- **전체 보기 화면**: 새 화면 `#/overview`. 화면 이름과 런처 타일 이름은 `전체 보기` **(가정: 이름과 주소)**.
- **트리**: 전체 보기 화면의 구역 하나에 든 계층 목록 하나(`role="tree"`).
- **항목**: 트리의 한 줄(`role="treeitem"`). **묶음**: 자식을 가진 항목. 자료가 아니라 이름만 있는 묶음(`실험`, `배합표`)도 있다.
- **파일 놓는 자리**: 파일을 끌어다 놓거나 `찾아보기`로 고르는 큰 영역(컴포넌트 `Dropzone`, CSS `.dropzone`).
- **전체 보기 끝점**: `GET /api/v1/overview`.

### 14.1 지금 상태

- **서버·백업 화면** — `features/operations/OperationsPage.tsx`: 397~399줄에 `main.page`의 직계 문단 `백업은 이 화면 또는 <code>ops/backup/backup.sh</code>, 복구 시험은 <code>ops/restore/test_restore.sh</code>와 절차서(<code>ops/runbooks/backup-restore.md</code>)로 수행해요.`가 있다. 5장의 분류표에는 이 문단이 없었다(고침으로 5.2의 46번에 더했다). 이 글자를 찾는 e2e는 없다(확인함). 화면 머리는 309줄 `<PageHead title="서버·백업 관리하기" coach="서버 상태와 백업을 관리해요." />`이고 오른쪽 버튼이 없다. 구역은 `data-section`으로 표시한다(311·332·383줄).
- **트리 부품**: 코드에 `role="tree"`·`treeitem`이 없다(확인함). 프로젝트 화면(`ProjectsPage.tsx` 64~83줄)의 폴더 묶음은 `nav` + `role="group"` + `h3` + 고르는 버튼(`button.pick`)이라 펼침·화살표 이동이 없다. 트리는 새로 만든다.
- **런처**: `features/home/registry.ts`의 `LAUNCHER` 12개. 순서는 서버의 `LAUNCHER_IDS`(`backend/apps/accounts/home_layout.py` 7~8줄)와 같아야 한다. 서버는 저장된 순서에 없는 ID를 맨 끝에 붙여 돌려주고(14줄), 모르는 ID를 저장하려 하면 거절한다(27줄). 타일 그림은 `features/home/icons.tsx`의 `DRAWINGS`(`Record<LauncherId | …>` — ID를 더하면 그림이 없을 때 타입 검사가 실패한다). 탭 이름과 상단 줄 제목은 `screenTitle`이 런처의 `label`에서 가져온다(`TopBar.tsx` 18줄).
- **화면 경로**: `main.tsx` 153~187줄이 주소 글자를 정확히 견줘 화면을 고른다. `#/projects`·`#/formulations`·`#/catalog`는 뒤에 붙는 값이 없다 — 프로젝트·배합표·원료 하나를 고른 채로 여는 주소는 없다(배합표 화면의 고른 프로젝트·배합표는 컴포넌트 상태다, `FormulationTablePage.tsx` 37~39줄).
- **열람 규칙이 걸리는 곳(서버)**:
  - 실험: `apps/catalog/experiments.py` 36~38줄 `visible(actor)` — 제출됨 또는 내가 만든 초안, 폐기는 뺀다. `list_experiments(actor)`(156~174줄)가 이것을 쓰고 실험일 최근 순 200건을 준다.
  - 보고서: `apps/notes/services.py` 237~294줄 `list_reports(actor, params)` — 폐기를 빼고, 제출 개정본이 있는 보고서(모두) + 내가 담당·작성한 보고서. 남의 작업 초안은 제목도 싣지 않는다. 최근 200건(`MAX_REPORTS`).
  - 프로젝트: `apps/projects/services.py` 57줄 `list_projects(actor)` — 전부(보관 포함), 공용 프로젝트 먼저·코드 순.
  - 배합표: `apps/imports/table.py` 314~319줄 `list_tables` — 프로젝트의 배합표 전부. 배합에는 초안이 없다(A-69).
  - 원료: `apps/catalog/services.py` 94~105줄 `list_materials(actor)` — 전부, 코드 순.
- **파일 입력 두 곳**(`frontend/src`에서 `type="file"`은 이 둘뿐이다):
  - `features/experiments/AttachmentsArea.tsx`(T48-f가 고치는 중인 모습): 구역(`section`)에 `onDragOver`·`onDrop`이 있어 구역 어디에 놓아도 올라간다(54~55줄). `첨부` 제목 옆 `?`(58줄), `.field` 안에 라벨 `파일 올리기` + `i` + `input#attach-file`(61~65줄). 올리는 함수는 `upload(files: FileList | null)`(24~39줄)이고 첫 파일만 올린다.
  - `features/assets/AssetsPanel.tsx`: 라벨 안의 파일 입력(68~71줄, T48-j가 `.field` + 라벨 + `i` 모양으로 바꾼다). 올리는 함수는 `upload(e: ChangeEvent)`(45~63줄)이고 첫 파일만 올린다. 끌어다 놓기는 없다.
  - 두 곳의 `accept`는 같다: `.pdf,.docx,.xlsx,.csv,.txt,.png,.jpg,.jpeg`. 형식·크기는 서버가 검사하고 화면은 서버의 오류를 보인다.
  - 기존 e2e 셋이 `getByLabel(/파일 올리기/).setInputFiles(…)`로 올린다(`assets.spec.ts` 10줄, `experiment-page.spec.ts` 85줄, `extraction-preview.spec.ts` 10줄).

### 14.2 T48-l 서버·백업 문구(A-180)

`OperationsPage.tsx` 397~399줄의 `<p>…</p>`를 통째로 지운다. 그 자리에 다른 것을 두지 않는다(툴팁도 없다).

- T48-g와의 관계: T48-g는 이 파일에서 18번(카드 설명 → `i`)과 39번(`백업 실행`의 방법 → `?`)을 고친다. 이 문단은 T48-g의 몫이 아니고(5.2의 46번), 옮기지 않고 지운다. 같은 파일이므로 T48-g가 병합된 뒤에 한다(T48-g를 맡은 사람이 이어서 해도 된다).
- 지우지 않는 것: `ops/backup/backup.sh`·`ops/restore/test_restore.sh`·`ops/runbooks/backup-restore.md` 파일, `백업 실행` 구역, 오류 문단(400줄).
- 시험: `frontend/tests/e2e/operations.spec.ts`에 AT-236의 단언을 더한다(먼저 넣어 실패를 확인한다).
- 완료 조건: AT-236 통과, `screen-consistency`의 `서버·백업`과 `step-sidebar`·`coach-marks`가 그대로 통과.

### 14.3 T48-m 전체 보기 화면(A-181, D-83·D-84)

#### 14.3.1 끝난 모습

```
main.page
├─ PageHead  title="전체 보기"  coach="프로젝트·작성자·원료별로 기록을 한눈에 봐요."
├─ p[role="alert"](읽기 실패)
├─ section.panel[aria-label="프로젝트"][data-section="프로젝트"]
│   ├─ h2#overview-projects `프로젝트`
│   ├─ p[role="status"]  `실험은 최근 200건만 보여요.` · `배합은 5000건까지만 보여요.`      ← truncated일 때만
│   └─ ul.tree[role="tree"][aria-labelledby="overview-projects"]      ← 없으면 대신 p[role="status"] `프로젝트가 없어요.`
├─ section.panel[aria-label="작성자"][data-section="작성자"]
│   ├─ h2#overview-authors `작성자`
│   ├─ p[role="status"]  `보고서는 최근 200건만 보여요.`                                  ← truncated일 때만
│   └─ ul.tree[role="tree"][aria-labelledby="overview-authors"]       ← 없으면 `보고서가 없어요.`
└─ section.panel[aria-label="원료"][data-section="원료"]
    ├─ h2#overview-materials `원료`
    └─ ul.tree[role="tree"][aria-labelledby="overview-materials"]     ← 없으면 `원료가 없어요.`
```

- 책임자가 말한 맨 위 묶음 셋(프로젝트·작성자·원료)을 **화면의 구역 셋**으로 그린다 **(가정: 트리 하나의 맨 위 항목 셋이 아니라 구역 셋 + 구역마다 트리 하나 — 모든 화면의 공통 배치(구역 + `h2`)를 따르고, 진행 순서 사이드바의 구역 목차로 건너갈 수 있다)**. 구역은 접지 않는다(DESIGN.md `접기 금지`).
- 구역 표시는 `data-section`(서버·백업 화면과 같은 구역 목차 방식) **(가정)**.
- 읽는 동안에는 화면 머리만 그린다(구역 셋은 응답이 온 뒤에) **(가정)**.

**트리에 그리는 것**

| 트리 | 단계 | 항목의 글 | 뒤에 붙는 보조 글 | 누르면 가는 곳 |
|---|---|---|---|---|
| 프로젝트 | 1 | `{프로젝트 코드} · {프로젝트 이름}` | 보관이면 `보관` | `#/projects` (O-103) |
| 프로젝트 | 2 | 묶음 `실험` | 자식 수 | — (펼치고 접기만) |
| 프로젝트 | 3 | `{실험번호} {제목}`(제목이 비면 실험번호만) | `{실험일}`, 초안이면 ` · 작성 중` **(가정: 글)** | `#/experiments/{id}` |
| 프로젝트 | 2 | 묶음 `배합표` | 자식 수 | — |
| 프로젝트 | 3 | `[표 코드, 이름, 역할]` 중 있는 것을 ` · `로 이은 글(배합표 화면의 선택칸과 같다) | 자식 수 | `#/formulations` (O-103) |
| 프로젝트 | 4 | `{배합번호}` | — | `#/formulations` (O-103) |
| 작성자 | 1 | `{이름}` | 자식 수 | — |
| 작성자 | 2 | `{보고서 번호} {보고서 이름}` | 상태 글(보고서 목록과 같은 글 — `ReportsPage.tsx`의 `STATE`) | 내가 고칠 수 있는 초안(`has_my_draft && workflow_state === "DRAFT"`)이면 `#/reports/{note_id}`, 아니면 `#/notes/{note_id}`(보고서 목록 113줄과 같은 규칙) |
| 원료 | 1 | `{원료 코드} · {원료명}` | — | `#/catalog` (O-103) |

- 프로젝트 아래의 `실험`·`배합표` 두 묶음은 자식이 없어도 늘 그린다(보조 글 `0`, 화살표 없음) **(가정)**. 작성자는 보이는 보고서가 하나 이상인 사람만 온다(서버가 그렇게 준다).
- 원료 아래에 로트를 두지 않는다 **(가정 — O-104)**. 재고 수량·입출고·보관 위치는 싣지 않는다(범위 밖).
- 프로젝트를 폴더로 묶지 않는다(요청에 없다) **(가정)**. 배합표가 없는 옛 배합(`옛 자료실 배합`)은 트리에 없다 **(가정)**.
- 처음에는 모든 묶음이 접혀 있다 **(가정)**. 펼친 상태는 컴포넌트 상태다 — 탭을 오가도 남고(A-98), 탭의 `새로 고침`과 브라우저 새로 고침에서는 처음으로 돌아간다. 저장하지 않는다 **(가정)**.

**자료 읽기**: 화면이 그려질 때 `getOverview()`를 **한 번** 부른다(`useEffect(…, [])`). 주기 요청·탭이 다시 보일 때의 다시 읽기·화면 안의 다시 읽기 버튼은 없다. 탭의 `새로 고침`은 작업 공간이 화면을 다시 그리므로(`Workspace.tsx`의 `refresh`) 그때 다시 읽힌다. 실패하면 `showError(e)`와 `p[role="alert"]`(다른 화면과 같다).

**들어가는 길 둘**

1. 런처 타일: `registry.ts`의 `LauncherId`에 `"overview"`를 더하고 `LAUNCHER` 맨 끝에 `{ id: "overview", label: "전체 보기", href: "#/overview" }`를 더한다(`needs` 없음 — 로그인한 사람 모두. `review` 없음 — 검토 전용(휴대폰) 세션에서는 프로젝트·실험·원료 화면처럼 흐리게 보이고 열리지 않는다 **(가정)**). 자리는 맨 끝이다 **(가정: 이미 순서를 저장한 사람에게도 서버가 맨 끝에 붙여 주므로 모두에게 같은 자리)**. `icons.tsx`의 `DRAWINGS`에 그림 `overview`를 더한다(다른 타일과 같은 선 그림: 가지가 갈라지는 계층 모양) **(가정: 그림은 프론트엔드 개발자가 그리고 Aside 점검에서 48px·24px로 뜻이 읽히는지 본다)**.
2. 서버·백업 화면: `PageHead`의 오른쪽 자리(다른 화면이 머리 버튼을 넣는 방식 그대로 `.actions`)에 링크 상자 `<a className="button" href="#/overview">전체 보기</a>`를 둔다(DESIGN.md의 "버튼처럼 보이는 이동 링크"). 이 화면에 주요 버튼(`백업`)이 이미 있으므로 주요 모양으로 하지 않는다.

`main.tsx`: `if (h === "#/overview") return <OverviewPage />;` 한 줄(다른 화면 줄 옆). 탭 이름·상단 줄 제목은 런처의 `label`에서 저절로 `전체 보기`가 된다.

#### 14.3.2 API 계약 — `GET /overview` (새로 만든다)

공통 규칙은 6장의 **공통**과 같다(경로 앞 `/api/v1`, 성공 본문 `{ "data": …, "meta": {} }`, 오류 본문 `{ "error": { "code", "message", "fields", "request_id" } }`).

| 항목 | 내용 |
|---|---|
| 권한 | 로그인한 사람 모두. 서버는 기존 목록 서비스가 하는 검사(`notes.read`, `catalog.read`)를 그대로 거친다. 역할(Manager·Approver·Author)에 따라 내용이 달라지지 않는다. 사람에 따라 달라지는 것은 자기 초안뿐이다 |
| 요청 | 매개변수·본문 없음. 읽기 전용이라 `X-CSRFToken`·`Idempotency-Key`가 필요 없다 |
| 성공 | 200, `data` = 아래 표 |
| 감사기록 | 남기지 않는다(다른 목록 조회와 같다) |

`data`:

| 필드 | 타입 | 뜻 |
|---|---|---|
| `projects` | 프로젝트[] | 프로젝트 목록과 같은 순서(공용 프로젝트 먼저, 코드 순). 보관 프로젝트도 온다 |
| `projects[].id` | string(UUID) | |
| `projects[].code`, `projects[].name` | string | |
| `projects[].status` | `"ACTIVE"` \| `"ARCHIVED"` | |
| `projects[].experiments` | `{ id: string, code: string, title: string, status: "DRAFT" \| "SUBMITTED", work_date: string(YYYY-MM-DD) \| null, owner: { id: string, display_name: string } }[]` | 그 프로젝트의 실험. 실험 목록과 같은 순서(실험일 최근 순). `DRAFT`는 요청한 사람이 만든 것만 온다. 폐기한 실험은 없다. `code`는 실험번호 |
| `projects[].tables` | `{ id: string, code: string \| null, name: string, role: string, formulations: { id: string, code: string }[] }[]` | 그 프로젝트의 배합표(배합표 순서)와 배합표마다의 배합(표에 들어온 순서). `formulations[].code`는 배합번호. 값이 없는 배합(번호만 있음)도 온다 |
| `authors` | `{ id: string, display_name: string, reports: 보고서[] }[]` | 보고서의 최초 작성자별 묶음. 이름 순 **(가정)**. 요청한 사람에게 보이는 보고서가 하나도 없는 사람은 없다 |
| 보고서 | `{ note_id: string, display_number: string, name: string, workflow_state: string, has_my_draft: boolean }` | 보고서 목록(`list_reports`)의 같은 이름 필드와 값·뜻이 같다. 순서도 보고서 목록과 같다(최근 순) |
| `materials` | `{ id: string, code: string, name: string }[]` | 원료 전부, 원료 코드 순 |
| `truncated` | `{ experiments: boolean, reports: boolean, formulations: boolean }` | 한도에 걸려 일부만 실렸으면 참 |

**무엇이 실리는가**(새 규칙 없음 — 기존 서비스의 결과 그대로)

- 실험 = `list_experiments(actor)`가 주는 것(제출됨 + 내가 만든 초안, 최근 200건).
- 보고서 = `list_reports(actor, {"scope": "all"})`가 주는 것(제출 개정본이 있는 보고서 + 내가 담당·작성한 보고서, 최근 200건). 내가 넘겨받은 보고서는 최초 작성자 아래에 실리고 `has_my_draft`가 참이다.
- 프로젝트 = `list_projects(actor)`, 원료 = `list_materials(actor)`.
- 배합표·배합 = 전부(배합에는 초안이 없다). 배합표가 없는 옛 배합은 싣지 않는다.

**한도** **(가정 — O-102)**

| 종류 | 한도 | 넘으면 |
|---|---|---|
| 실험 | 최근 200건(전체에서) | 받은 것이 200건이면 `truncated.experiments` = 참(딱 200건인 경우도 참이 된다) |
| 보고서 | 최근 200건(전체에서) | 같은 방식으로 `truncated.reports` |
| 배합 | 5,000건(프로젝트 순서 → 배합표 순서 → 표에 들어온 순서로 채운다) | 5,001번째부터 싣지 않고 `truncated.formulations` = 참 |
| 프로젝트·배합표·원료 | 없음(전부) | — |

**오류**

| 상황 | 응답 |
|---|---|
| 로그인하지 않음 | 403 `AUTHENTICATION_REQUIRED` |
| `notes.read` 또는 `catalog.read`가 없음(지금 권한 표에서는 로그인한 사람 모두에게 있다) | 403 `PERMISSION_DENIED` |
| `GET`이 아닌 메서드 | 405(프레임워크 기본) |

없는 것을 가리키는 값이 요청에 없으므로 404·422는 없다.

#### 14.3.3 백엔드 작업 — T48-m의 서버 몫

1. 새 파일 `backend/apps/search/overview.py` **(가정: 여러 앱의 자료를 읽어 모으는 조회라 `apps/search`에 둔다. 이 앱은 이미 다른 앱을 함수 안에서 가져다 쓴다. 아키텍처 문서의 의존 규칙과 맞지 않으면 맞는 앱으로 옮긴다 — 경로와 응답은 그대로)**:

   ```python
   FORMULATION_CAP = 5000
   LIST_CAP = 200  # list_experiments·list_reports가 자르는 건수와 같아야 한다(truncated 판정용)

   def overview(actor: ActorContext) -> dict:
       """전체 보기 트리(A-181). 기존 목록 서비스의 결과를 프로젝트별·작성자별로 묶는다. 가시성 규칙을 새로 쓰지 않는다."""
   ```

   - 다른 앱은 함수 안에서 가져온다(이 앱의 방식): `apps.projects.services.list_projects`, `apps.catalog.experiments.list_experiments`, `apps.notes.services.list_reports`, `apps.catalog.services.list_materials`, `apps.catalog.models.FormulationTable`·`Formulation`.
   - 실험은 `project_id`로, 보고서는 `author.id`로 묶는다. 묶은 뒤에는 14.3.2의 필드만 남긴다(목록 서비스가 주는 나머지 키 — `row_version`, `run_count`, `title`, `updated_at` 등 — 는 싣지 않는다).
   - 배합표: 한 번의 쿼리로 전부 읽는다. 조건과 순서는 `apps/imports/table.py`의 `_tables()`가 프로젝트 하나에 쓰는 것과 같게 한다(프로젝트별로 `list_tables`를 되풀이해 부르지 않는다).
   - 배합: 한 번의 쿼리로 `table`이 있는 것만, `id`·`code`·`table_id`만, 프로젝트 → `table_position` → `seq` 순으로 `FORMULATION_CAP + 1`건까지 읽어 넘쳤는지 본다.
   - 쿼리 수는 프로젝트·배합표·작성자 수와 무관해야 한다(AT-237 ⑩).
2. `backend/apps/search/api.py`: 뷰 하나와 경로 하나.

   ```python
   @api_view(["GET"])
   def overview_view(request):
       return ok(overview(actor_of(request)))
   # urlpatterns: path("overview", overview_view),
   ```

3. `backend/apps/accounts/home_layout.py` 7~8줄: `LAUNCHER_IDS`의 맨 끝에 `"overview"`.
4. 시험(먼저 넣어 실패를 확인한다): 새 파일 `backend/tests/integration/test_overview.py`(AT-237 ①~⑪ — 사용자 둘과 실험·보고서 자료 준비는 기존 실험·보고서 통합 시험의 방식), `backend/tests/integration/test_home_layout.py`의 `DEFAULT`(12줄)에 `"overview"`를 더하고 AT-237 ⑫.
5. 모델·마이그레이션·권한 코드·감사 코드는 건드리지 않는다. 새 문장은 없다(오류는 공통 응답).

#### 14.3.4 프론트엔드 작업 — T48-m의 화면 몫

**`features/overview/api.ts`**

```ts
export type Overview = {
  projects: {
    id: string; code: string; name: string; status: "ACTIVE" | "ARCHIVED";
    experiments: { id: string; code: string; title: string; status: "DRAFT" | "SUBMITTED"; work_date: string | null; owner: { id: string; display_name: string } }[];
    tables: { id: string; code: string | null; name: string; role: string; formulations: { id: string; code: string }[] }[];
  }[];
  authors: { id: string; display_name: string; reports: { note_id: string; display_number: string; name: string; workflow_state: string; has_my_draft: boolean }[] }[];
  materials: { id: string; code: string; name: string }[];
  truncated: { experiments: boolean; reports: boolean; formulations: boolean };
};
export const getOverview = () => api.get<Overview>("/overview");
```

**`features/overview/Tree.tsx`**

```tsx
export type TreeNode = {
  id: string;            // 트리 안에서 하나뿐인 값(예: `p:{프로젝트 id}`, `p:{프로젝트 id}:exp`, `e:{실험 id}`)
  label: string;         // 항목의 글
  note?: string;         // 뒤에 붙는 보조 글(자식 수, 상태, 실험일)
  href?: string;         // 누르면 가는 주소. 없으면 펼치고 접기만
  children?: TreeNode[]; // 있으면 묶음. 빈 배열이면 화살표 없는 항목
};
export function Tree(props: { labelledBy: string; nodes: TreeNode[] }): JSX.Element;
```

그리는 모양:

```
ul.tree[role="tree"][aria-labelledby]
└─ li[role="treeitem"][aria-level][aria-label="{label}{note가 있으면 ', ' + note}"][tabIndex=0 또는 -1]
   │  [aria-expanded="true"|"false"]            ← 자식이 하나 이상일 때만. 자식이 없으면 속성을 달지 않는다
   ├─ div.tree-row
   │   ├─ span.tree-toggle[aria-hidden="true"]   `▸`(접힘) · `▾`(펼침) · 빈 글자(자식 없음)
   │   ├─ a[href][tabIndex=-1] {label}          ← href가 없으면 span
   │   └─ span.tree-note {note}
   └─ ul[role="group"]                           ← 펼쳤을 때만 그린다(접힌 묶음의 자식은 DOM에 없다)
```

- 화살표 글자는 `▸`·`▾` **(가정: 정렬 머리글의 ▲·▼와 같은 글자 방식. 서체에 없어 깨지면 Aside 점검에서 `icons.tsx`의 `up`·`down`으로 바꾼다)**. 방향은 `aria-expanded`와 글자로 말한다(색만으로 알리지 않는다).
- 마우스: 화살표나 줄의 빈 곳을 누르면 그 묶음을 펼치고 접는다(포커스도 그 항목으로 옮긴다). 글(링크)을 누르면 그 주소로 간다 — 보통 링크라 주소가 바뀌고 작업 공간이 그 화면의 탭을 연다(이미 열려 있으면 그 탭으로 간다). 전체 보기 탭은 남는다.
- 키보드(WAI-ARIA 트리 방식): 트리 하나에 Tab 정지점은 하나다(포커스를 가진 항목만 `tabIndex=0`, 처음에는 첫 항목). `↓`·`↑` 보이는 항목의 다음·이전, `→` 접힌 묶음이면 펼치고 펼친 묶음이면 첫 자식으로, `←` 펼친 묶음이면 접고 아니면 부모로, `Home`·`End` 보이는 첫·끝 항목, `Enter` 주소가 있으면 그 주소로 가고(`location.hash = href`) 없으면 펼치고 접는다. `Space`는 `Enter`와 같다 **(가정)**. 글자를 쳐서 찾기·`*`로 모두 펼치기는 없다(범위 밖).
- 여러 개 고르기가 없으므로 `aria-selected`·`aria-multiselectable`을 달지 않는다.
- 접힌 묶음의 자식을 DOM에 그리지 않으므로 자료가 많아도 처음 그리는 줄 수는 맨 위 항목 수다.

**`features/overview/OverviewPage.tsx`**: 14.3.1의 뼈대. `Overview`를 14.3.1의 표대로 `TreeNode[]` 셋으로 바꾸는 순수 함수 하나(`toTrees(data)`)와 화면. 보고서의 상태 글은 `ReportsPage.tsx`의 `STATE`를 가져다 쓴다(그 파일에서는 `STATE` 앞에 `export`만 더한다).

**고치는 기존 파일**: 14.3.1의 "들어가는 길 둘"과 `main.tsx` 한 줄.

#### 14.3.5 CSS — `styles.css` 맨 끝에 블록 하나(T48-m)

있는 토큰만 쓴다(`--row-h`는 T48-i가 더한 것).

```css
/* 전체 보기 트리(A-181): 줄 높이 --row-h, 한 단계 들여쓰기 --space-lg. 상자·선·그림자 없음 */
.tree, .tree ul { list-style: none; margin: 0; padding: 0; }
.tree ul { padding-left: var(--space-lg); }
.tree li + li { margin-top: 0; }
.tree-row { display: flex; align-items: center; gap: var(--space-xs); min-height: var(--row-h); }
.tree-toggle { flex: none; width: var(--space-xl); text-align: center; cursor: pointer; }
.tree-note { color: var(--c-text-sub); font-size: var(--font-label); }
.tree [role="treeitem"]:focus-visible { outline: none; }
.tree [role="treeitem"]:focus-visible > .tree-row { outline: 2px solid var(--c-point); outline-offset: 2px; }
```

- 포커스 링은 항목 전체(자식 포함)가 아니라 그 항목의 줄에만 그린다.
- 긴 글은 줄바꿈한다(가로로 넘기지 않는다). 375px에서 가장 깊은 단계(배합)의 들여쓰기는 16px × 3이다.

#### 14.3.6 시험

- **pytest**(서버 몫): 14.3.3의 4번.
- **e2e 새 파일** `frontend/tests/e2e/overview.spec.ts`: AT-238. 사용자 둘이 필요한 단계(남의 초안이 보이지 않음)는 기존 e2e가 다른 사용자로 보는 방식 그대로 한다. 요청 수는 `page.on("request")`로 `/api/v1/overview`를 센다.
- **고쳐야 하는 기존 e2e**:

| 파일 | 고칠 것 |
|---|---|
| `home-launcher.spec.ts` | 타일 수 12 → 13(16·25·31·52·126·382·640·727·765줄 근처의 `toHaveCount(12)`), 검토 전용 세션에서 흐린 타일에 `전체 보기`가 더해짐, 792~801줄 "역할에 따라 … 만 흐려진다"의 목록은 그대로(전체 보기는 흐려지지 않는다) — 그 시험에 `전체 보기`가 흐리지 않다는 단언을 더한다 |
| `reflow.spec.ts` 6줄, `coach-marks.spec.ts` 235줄 | 화면 주소 목록에 `#/overview` |
| `step-sidebar.spec.ts` 116줄 | 화면별 첫 구역 목록에 `["#/overview", "프로젝트"]` |
| `screen-consistency.spec.ts`의 `SCREENS` | `{ name: "전체 보기", batch: "B", go: url("#/overview"), gap16: true }`(머리 아래 문단이 없다). AT-232의 "화면 15개"는 그 시험이 도는 화면 전부를 뜻한다 |
| `operations.spec.ts` | 화면 머리의 `전체 보기` 링크(AT-238) |

  화면 목록을 도는 시험이 화면에 요구하는 것(`PageHead`의 `coach`, 구역 표시)은 그 시험 안의 다른 화면과 같은 방식으로 채운다.
- **단위 시험**: `registry.ts`·`icons.tsx`를 보는 vitest가 있으면 13개에 맞춘다. `Tree`의 키보드 이동은 e2e로 본다(따로 단위 시험을 만들지 않는다).
- **완료 조건**: AT-237(서버 몫)·AT-238(화면 몫) 통과, 13장 5번의 회귀 통과, 14.6의 Aside 점검 값 기록.

### 14.4 T48-n 파일 놓는 자리(A-182, D-85)

#### 14.4.1 컴포넌트 — 새 파일 `features/feedback/Dropzone.tsx` **(가정: 자리 — 로딩 버튼·확인 창과 같은 공통 부품 폴더)**

```tsx
/** 파일 놓는 자리(A-182). 파일 하나를 받아 onFile로 넘긴다. 올리는 일은 쓰는 쪽이 한다. */
export function Dropzone(props: {
  id: string;            // 숨긴 파일 입력의 id. 바깥의 <label htmlFor>가 이 id를 가리킨다
  accept: string;        // 파일 입력의 accept 그대로
  busy: boolean;         // 올리는 중
  disabled?: boolean;    // 올리기 말고 다른 일을 하는 중 등
  describedBy?: string;  // 형식·크기를 말하는 `i` 툴팁의 id
  onFile: (file: File) => void;
}): JSX.Element;
```

그리는 모양(조각 둘을 돌려준다):

```
div.dropzone[data-dropzone][aria-busy="true"(올리는 중)][data-disabled(쓸 수 없음)][data-file-over(파일을 끌어 온 동안)]
├─ span   `파일을 끌어다 놓거나 `                       ← 끌어 온 동안에는 이 줄 전체 대신 span `여기에 놓으세요.`
├─ LoadingButton.text[type="button"]  `찾아보기`        ← 누르면 숨긴 입력의 click(). busy면 로딩 모양, disabled면 비활성
└─ input#{id}.sr-only[type="file"][tabIndex=-1][accept][disabled][aria-describedby]
p.field-msg#{id}-msg[aria-live="polite"]               ← 평소 비어 있다(안내 자리)
```

- `찾아보기`는 있는 글자 버튼(`button.text`: 포인트 글자, hover 밑줄 — 링크 모양)이다. 새 링크 모양을 만들지 않는다. `aria-describedby`로 `describedBy`와 `{id}-msg`를 잇는다.
- 파일 입력은 `sr-only`로 숨기고 Tab 순서에서 뺀다(`tabIndex=-1`). 라벨(`label[htmlFor]`)에는 그대로 묶여 있다 — 라벨을 눌러도 파일 고르는 창이 열리고, 기존 시험의 `getByLabel(/파일 올리기/).setInputFiles(…)`가 그대로 된다. 영역에 `aria-label="파일 올리기"`를 달지 않는다(같은 이름이 둘이 되어 그 시험들이 깨진다).
- 입력에 `multiple`을 달지 않는다(고르는 창에서는 하나만). 고른 뒤 `value`를 비운다(같은 파일을 다시 고를 수 있게 — 지금 코드와 같다).
- 끌어다 놓기: 끄는 것이 파일일 때만(`dataTransfer.types`에 `Files`) 받는다. `dragenter`·`dragover`에서 `preventDefault()`와 `data-file-over` 붙이기, `dragleave`(영역 밖으로 나갈 때)와 `drop`에서 떼기. `drop`에서 파일이 하나면 `onFile(file)`, 둘 이상이면 올리지 않고 안내 자리에 `파일은 한 번에 하나씩 올리세요.` **(가정 — O-106)**. 다음에 파일을 받으면 안내를 지운다.
- `busy`이거나 `disabled`면 놓아도 받지 않는다(`data-file-over`도 붙이지 않는다).
- 영역의 빈 곳을 눌러도 아무 일이 없다(파일 고르는 창은 `찾아보기`와 라벨만 연다) **(가정)**.
- 영역 안의 글 `파일을 끌어다 놓거나 찾아보기`는 그 컨트롤의 글이지 설명글이 아니다(A-176의 검사 대상 `small`·`.caption`·입력칸 아래 문단이 아니다 — `span`이고 `.dropzone` 안에 있다). 영역 안에 다른 설명을 쓰지 않는다.

#### 14.4.2 쓰는 곳 둘

**실험 화면의 `첨부`** — `features/experiments/AttachmentsArea.tsx`(T48-f가 끝난 모습 위에)

```
section.panel[aria-label="첨부"][data-step="첨부"]              ← 구역의 onDragOver·onDrop을 지운다
├─ h2 `첨부`                                                   ← 제목 옆 `?`를 지운다(div.panel-head도 필요 없으면 h2만)
├─ div.field                                                   ← 쓸 수 있는 사람에게만(지금 그대로)
│   ├─ span.label-row( label[htmlFor="attach-file"] `파일 올리기` + Hint kind="info" id="hint-attach-file" )
│   └─ Dropzone id="attach-file" accept=… busy={busy} describedBy="hint-attach-file" onFile={upload}
└─ ul(첨부 목록) · p[role="alert"]
```

- `upload(files: FileList | null)`을 `upload(file: File)`로 바꾼다. 안의 올리는 순서(`uploadAttachment` → `addAttachment`)와 오류 처리(`showError`)는 그대로다.
- 구역 전체에 놓기는 없어진다 — 파일 놓는 자리에만 놓는다 **(가정)**. `첨부` 제목 옆 `?`(`파일을 고르거나 이 구역으로 끌어다 놓으세요.`)는 영역 안의 글이 같은 말을 하므로 지운다(4.6의 9번을 대체).
- `i`의 글(`PDF·DOCX·XLSX·CSV·TXT·PNG·JPEG, 50 MiB 이하`)과 `accept`는 그대로다.
- `첨부 지우기`를 하는 동안에도 `busy`가 참이라 파일 놓는 자리가 올리는 중 모양이 된다(지금도 그동안 파일 입력이 비활성이다) — 그대로 둔다 **(가정)**.

**실험·원료 화면의 `원본 파일`** — `features/assets/AssetsPanel.tsx`(T48-j가 끝난 모습 위에)

```
section.panel[aria-label="원본 파일"][data-step="원본 파일"]
├─ h2 `원본 파일`
├─ div.field
│   ├─ span.label-row( label[htmlFor="asset-file"] `파일 올리기` + Hint kind="info" id="hint-asset-file" )
│   └─ Dropzone id="asset-file" accept=… busy={busy} describedBy="hint-asset-file" onFile={upload}
└─ div.scroll-x.sticky-head > table.data[aria-label="원본 파일"]   ← T48-j 그대로
```

- `upload(e: ChangeEvent<HTMLInputElement>)`를 `upload(file: File)`로 바꾼다(46~49줄의 파일 꺼내기만 없어진다). 올리는 순서(업로드 세션 → 바이트 → 완료 → 다시 읽기)와 2초마다 다시 읽기는 그대로다.
- 입력의 id는 T48-j가 정한 것이 있으면 그것을 쓴다(`asset-file`은 없을 때의 이름).

#### 14.4.3 CSS — `styles.css` 맨 끝에 블록 하나(T48-n)

있는 토큰만 쓴다. 새 값은 없다(더 큰 영역이 필요하면 O-105).

```css
/* 파일 놓는 자리(A-182): 줄 너비를 채우는 큰 영역. 평소 2px 입력 테두리색 점선, 파일을 끌어 오면 포인트색 + 포인트 옅은 면 */
.dropzone { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: var(--space-xs); padding: var(--space-xxl) var(--space-lg); border: 2px dashed var(--c-control); border-radius: var(--radius); background: var(--c-bg); text-align: center; }
.dropzone[data-file-over] { border-color: var(--c-point); background: var(--c-point-tint); }
.dropzone[data-disabled], .dropzone[aria-busy="true"] { background: var(--c-line); color: var(--c-text-sub); }
```

- 끌어 온 상태는 색(테두리·면)과 **글**(`여기에 놓으세요.`)로 알린다(색만으로 알리지 않는다). 테두리 굵기가 같아 끌어 올 때 배치가 흔들리지 않는다.
- 높이: 위아래 여백 32px + 글자 버튼 32px + 테두리 4px = PC에서 100px, 767px 이하에서는 버튼이 44px이라 112px.
- 대비: 포인트 글자(`찾아보기`) / 포인트 옅은 면 5.46:1, 보조 글자색 / 선·면색 5.47:1, 입력 테두리색 / 바탕 4.19:1(DESIGN.md의 표).

#### 14.4.4 시험

- **e2e 새 파일** `frontend/tests/e2e/dropzone.spec.ts`: AT-239. 놓기는 `DataTransfer`에 파일을 담아 `dragenter`·`dragover`·`drop` 이벤트를 영역에 보낸다. 파일 고르는 창은 `page.waitForEvent("filechooser")`.
- **고쳐야 하는 기존 e2e**: `experiment-page.spec.ts` 267줄 근처(`첨부`의 `설명` 툴팁 글을 보는 단언)를 "`첨부` 구역에 `설명` 버튼 0개"로 바꾼다. 269줄(라벨 글이 정확히 `파일 올리기`)과 293줄(`끌어다 놓아도 돼요` 글자가 툴팁 밖에 없음)은 그대로 통과한다.
- **고치지 않아도 통과해야 하는 것**: `assets.spec.ts` 10~23줄, `experiment-page.spec.ts` 85줄, `extraction-preview.spec.ts` 10줄(모두 `getByLabel(/파일 올리기/).setInputFiles`), `screen-consistency`의 `실험`·`실험(행·열 있음)`·`실험·원료`(`fieldCaptions` 빈 배열, 구역 간격), `captions.test.ts`(새 `small`·`.caption` 없음), `tone.test.ts`(새 문장 둘은 부드러운 말투).
- **완료 조건**: AT-239 통과, 13장 5번의 회귀 통과, 14.6의 Aside 점검 값 기록.

### 14.5 DESIGN.md에 넣을 문장(초안, 마무리 단위가 옮긴다)

- **`컴포넌트`에 새 항목 `파일 놓는 자리`를 더한다**(`입력` 다음):
  - "파일을 올리는 곳은 모두 같은 **파일 놓는 자리**(`Dropzone`, `.dropzone`)다(A-182). 줄 너비를 채우는 큰 영역이고, 2px `control` 점선 테두리 + 6px + 바탕색 면, 위아래 여백 32px이다. 영역 가운데에 `파일을 끌어다 놓거나 찾아보기`를 쓴다. `찾아보기`는 글자 버튼(포인트 글자, hover 밑줄)이고 누르면 파일 고르는 창이 열린다. 영역에 파일을 놓으면 바로 올린다."
  - "파일을 영역 위로 끌어 오면 테두리가 포인트색, 면이 포인트 옅은 면이 되고 글이 `여기에 놓으세요.`로 바뀐다(색만으로 알리지 않는다)."
  - "올리는 동안 `찾아보기`는 로딩 버튼이고 영역은 `line` 면 + `text-sub` 글자이며 놓아도 받지 않는다. 쓸 수 없을 때도 같은 면이다."
  - "받는 형식·크기는 라벨 `파일 올리기` 옆 `i`에 둔다. 영역 안에 다른 설명을 쓰지 않는다. 문제(파일 여러 개를 놓음)는 영역 아래 안내 자리에 알린다."
  - "파일 입력(`input[type="file"]`)을 화면에 그대로 드러내지 않는다. 입력은 숨기되 라벨에 묶어 둔다(라벨을 눌러도 열린다). 키보드로는 `찾아보기`에 선다."
- **`컴포넌트`에 새 항목 `트리`를 더한다**(`표·지표` 다음):
  - "계층이 있는 자료는 트리로 보인다(A-181). 줄 높이는 `--row-h`, 한 단계 들여쓰기는 16px이고 상자·선·그림자가 없다. 묶음은 줄 앞의 화살표(접힘 `▸`, 펼침 `▾`)와 `aria-expanded`로 펼침을 말하고, 묶음의 자식 수는 이름 뒤에 보조 글자색 숫자로 쓴다."
  - "항목의 글은 그 항목의 화면으로 가는 링크다. 갈 화면이 없는 묶음은 글자다."
  - "키보드는 WAI-ARIA 트리 방식이다: 트리 하나에 Tab 정지점 하나, `↑`·`↓` 이동, `→` 펼치기·첫 자식, `←` 접기·부모, `Home`·`End`, `Enter` 열기. 포커스 링은 그 항목의 줄에만 그린다."
  - "화면의 맨 위 묶음은 트리의 항목이 아니라 구역(`h2`)으로 나눈다."
- **`머리줄·메뉴·탭`의 끌어다 놓기 강조 항목에 더한다**: "파일을 놓는 자리는 평소에도 점선이므로 끌어 온 상태를 색과 글로 알린다(`파일 놓는 자리`)."
- **런처 타일 항목**: 타일 수를 적은 곳이 있으면 13개로.

### 14.6 화면 확인(Aside 점검, A-135)

새 빌드인지 먼저 확인한 뒤(홈에 `전체 보기` 타일이 있으면 새 빌드다) 1440×900과 375px에서 잰다.

| 작업 단위 | 재는 것 |
|---|---|
| T48-l | 서버·백업 화면의 마지막 구역(`대기·실패 작업`) 아래에 문단이 없는지, 화면 맨 아래 여백이 다른 화면과 같은지 |
| T48-m | 홈 타일 13개의 줄 배치(1440·375), 타일 그림이 48px·팝오버 24px에서 읽히는지(사람이 본다), 세 구역의 간격(구역 사이 16px + 선 + 24px, 제목과 트리 8px), 항목 줄 높이 44px, 들여쓰기 16px씩, 화살표 글자가 깨지지 않는지, 포커스 링이 줄에만 그려지는지, 375px에서 가장 깊은 항목이 가로로 넘치지 않는지, 서버·백업 화면 머리의 `전체 보기` 링크가 `h1`과 같은 줄 오른쪽 끝인지, 좌우 분할에서 한쪽에 전체 보기·다른 쪽에 연 화면이 보이는지 |
| T48-n | 두 화면에서 영역의 폭 = 구역의 폭, 높이(1440에서 100px, 375에서 112px), 테두리 2px 점선과 색, 글과 `찾아보기`가 가운데 한 줄인지(375px에서 줄이 꺾여도 가운데), 파일을 끌어 올 때 테두리·면·글이 바뀌고 배치가 흔들리지 않는지, 올리는 중의 면과 로딩 표시, `i`가 라벨 바로 옆인지, 포커스 링이 `찾아보기`에 그려지는지 |

### 14.7 위험 요소

| 위험 | 대비 |
|---|---|
| 전체 보기 끝점이 남의 초안을 흘린다 | 가시성 규칙을 새로 쓰지 않고 기존 목록 서비스의 결과만 묶는다(D-83). AT-237 ①·②·④가 남의 초안 실험·보고서가 응답 어디에도 없음을 본다. 배합표·배합을 읽는 두 쿼리만 새것이고 배합에는 초안이 없다 |
| 실험·보고서가 "전체에서 최근 200건"이라 오래된 프로젝트·오래 안 쓴 사람의 것이 트리에서 빠지고, "전체"라는 이름과 어긋난다 | 넘으면 구역 위에 알린다(`truncated`). 목록 화면도 같은 한도다. 소규모 실험실에서 언제 넘는지는 재 보지 않았다 — O-102 |
| 응답 하나에 배합 수천 건이 실려 느려질 수 있다 | 필드를 id·번호로 줄이고 5,000건에서 자른다. 접힌 묶음의 자식은 그리지 않는다. 응답 시간은 재지 않았다(목표 값 없음) |
| 프로젝트·배합표·배합·원료를 눌러도 고른 것 없이 그 화면이 열려, 눌러 봐야 소용이 적다 | 지금 앱에 그런 주소가 없다. 실험·보고서는 바로 열린다. O-103 |
| 런처 ID가 서버와 화면에서 어긋나면(한쪽만 배포) 순서 저장이 거절되거나 타일이 안 보인다 | 화면은 모르는 ID를 건너뛰고 서버는 없는 ID를 맨 끝에 붙인다. 서버 몫과 화면 몫을 같은 배포에 넣는다(T48-k) |
| 타일이 12 → 13개가 되어 타일 수·순서를 세는 기존 e2e 여러 곳이 깨진다 | 14.3.6의 표. `home-launcher.spec.ts`를 통째로 돌려 확인한다 |
| `features/home/icons.tsx`·`AttachmentsArea.tsx`·`screen-consistency.spec.ts`·`experiment-page.spec.ts`는 지금 다른 작업(T48-f 등)이 고치는 중이다 | 9.2의 순서(그 작업이 병합된 뒤). 먼저 시작하지 않는다 |
| 트리의 키보드 동작을 직접 만든다(코드에 처음) | WAI-ARIA 작성 지침의 트리 방식 그대로, 기능을 줄였다(고르기·글자 찾기 없음). AT-238이 키마다 본다. 화면 낭독기로는 확인하지 않는다(확인한 환경은 Chromium뿐) |
| 화살표 글자 `▸`·`▾`가 서체에 없어 다른 서체로 그려지거나 깨질 수 있다 | Aside 점검에서 본다. 깨지면 있는 아이콘으로 바꾼다 |
| 파일 놓는 자리 밖(화면의 다른 곳)에 파일을 놓으면 브라우저가 그 파일을 열어 화면을 떠난다. 큰 영역이 생겨 끌어다 놓는 일이 늘면 빗나가는 일도 는다 | 지금도 같은 동작이다(실험 화면은 구역 밖, 실험·원료 화면은 어디든). T48-n은 막지 않는다(요청에 없다) — 책임자가 원하면 창 전체에서 파일 놓기의 기본 동작을 막는 것을 따로 정한다 |
| 실험 화면에서 `첨부` 구역 어디에나 놓던 것이 영역에만 되도록 좁아진다 | 영역이 구역 폭 전체이고 글이 자리를 말한다. AT-239이 제목에 놓으면 요청이 없음을 본다 |
| 숨긴 파일 입력에 화면 낭독기의 탐색 커서가 닿을 수 있다(Tab으로는 닿지 않는다) | 입력이 라벨(`파일 올리기`)에 묶여 있어 이름이 있고 눌러도 같은 창이 열린다 |
| `styles.css`의 맨 끝을 T48-m과 T48-n이 함께 고친다 | 블록이 서로 다른 선택자다. 나중에 병합하는 쪽이 앞 블록 뒤에 붙인다(9.2) |

### 14.8 범위 밖(요청에 없어 하지 않는 것)

- 전체 보기 화면의 찾기·거르기·정렬, 모두 펼치기·모두 접기, 펼친 상태 저장, 글자를 쳐서 찾기, 항목의 오른쪽 누름 메뉴, 트리에서 바로 만들기·고치기·지우기·옮기기.
- 주기적으로 다시 읽기, 다른 사람이 바꾼 것을 바로 보이기.
- 원료 아래 로트(O-104), 시료·결과·원본 파일·폴더·템플릿·측정 항목을 트리에 넣기, 재고 수량·입출고·보관 위치.
- 프로젝트·배합표·배합·원료를 고른 채로 여는 주소(O-103), 묶음을 펼칠 때만 읽는 방식·페이지 나누기(O-102).
- 검토 전용(휴대폰) 세션에서 전체 보기 열기.
- 파일 여러 개를 한 번에 올리기(O-106), 올리는 진행률 표시, 화면에서 형식·크기를 미리 검사하기(서버가 검사한다), 붙여넣기로 올리기, 폴더 올리기.
- 창 전체에서 파일 놓기의 기본 동작 막기, 보고서 본문 편집기 등 다른 곳에 파일 놓는 자리 두기(파일 입력은 두 곳뿐이다).
- 백업·복구 스크립트와 절차서 고치기, 서버·백업 화면의 다른 글 고치기(T48-g의 몫은 5장).

### 14.9 다른 장에 더할 글(마무리 단위 T48-k가 각 장으로 옮긴다)

아래 '고침 n'은 1~13장의 해당 자리에 넣을 글이다. 1·2·3·7번 고침(상태 줄·머리 문단·쓰는 말·4.12)은 이미 반영했다.

#### 고침 4 — 1장 목록, 10번 항목 바로 아래에 더한다

```
11. 서버·백업 화면(`#/operations`) 맨 아래에 백업·복구 스크립트와 절차서의 파일 위치를 적은 문장이 없다(14장).
12. 로그인한 사람 모두가 `전체 보기` 화면(`#/overview`)에서 프로젝트·작성자·원료를 트리로 보고, 항목을 눌러 그 항목의 화면을 탭으로 연다. 남의 초안은 보이지 않는다(14장).
13. 파일 올리기 두 곳(실험 화면의 `첨부`, 실험·원료 화면의 `원본 파일`)이 같은 파일 놓는 자리다: 큰 영역 안에 `파일을 끌어다 놓거나 찾아보기`가 있고, 놓거나 `찾아보기`로 고르면 올라간다(14장).
```

#### 고침 5 — 3.1의 첫 문장(120줄)

`` `styles.css`는 **T48-i만 고친다.** `` → `` `styles.css`는 **T48-i만 고친다**(T48-m·T48-n은 T48-i의 블록 뒤에 자기 블록 하나씩만 덧붙인다 — 14.3.5·14.4.3). ``

#### 고침 6 — 4.6 표의 9번 행, `가는 곳` 칸 끝에 덧붙인다

`` `파일을 고르거나 이 구역으로 끌어다 놓으세요.` `` 뒤에: ` **(T48-n이 이 툴팁을 없앤다 — 영역 안의 글이 같은 말을 한다. 14.4)**`

#### 고침 7 — 4.11 뒤(5장 앞)에 새 절을 더한다

```
### 4.12 T48-l · T48-m · T48-n

14장에 적는다(2026-11-21에 더해진 요청).
```

#### 고침 8 — 5.2 표, 45번 행 바로 아래에 행을 더한다

```
| 46 | `operations/OperationsPage.tsx:398` | `백업은 이 화면 또는 ops/backup/backup.sh, 복구 시험은 ops/restore/test_restore.sh와 절차서(ops/runbooks/backup-restore.md)로 수행해요.` | **삭제**(A-180). 툴팁으로 옮기지 않는다 — 사용자는 절차만 따르면 되고 파일 위치를 알 필요가 없다. T48-g는 이 문단을 건드리지 않는다(화면 맨 아래 `main.page`의 직계 문단이라 5.3의 두 검사에 걸리지 않는다) | T48-l |
```

#### 고침 9 — 9.1의 두 항목

- `화면 코드에 새 숫자를 쓰지 않는다. `styles.css`는 T48-i만 고친다.` → `화면 코드에 새 숫자를 쓰지 않는다. `styles.css`는 T48-i만 고친다(T48-m·T48-n은 맨 끝에 자기 블록만 덧붙인다).`
- 9.1 목록 맨 끝에 세 항목을 더한다:

```
- **전체 보기 화면은 읽기만 한다.** 서버는 끝점 하나(`GET /overview`)가 기존 목록 서비스들을 불러 모으고, 무엇이 보이는지는 그 서비스들의 규칙을 그대로 쓴다(새 가시성 규칙을 만들지 않는다). 화면은 받은 것을 그리기만 하고 권한을 판단하지 않는다.
- **트리는 `features/overview/Tree.tsx` 한 곳.** 다른 화면이 트리를 쓰게 되면 그때 공통 자리로 옮긴다.
- **파일을 고르고 놓는 일은 `features/feedback/Dropzone.tsx` 한 곳.** 올리는 순서(업로드 세션 → 바이트 → 완료)는 지금처럼 쓰는 쪽(`AttachmentsArea`·`AssetsPanel`)이 맡는다. 화면에 `input[type="file"]`을 따로 그리지 않는다.
```

#### 고침 10 — 9.2 표

T48-k 행을 아래로 바꾸고, 그 아래에 네 행을 더한다.

```
| **T48-k 마무리**(한 사람) | — | 전부(T48-l·T48-m·T48-n 포함) | 전체 `npm run typecheck && npm run lint && npm run test:unit && npm run test:e2e`, `pytest -q`, Aside 점검 기록 · 문서(이 명세 밖의 파일은 책임 세션이 고친다): 10.5 | 전체 통과, 문서 갱신 |
| **T48-l 서버·백업 문구** | 프론트엔드 | T48-g(같은 파일) | `features/operations/OperationsPage.tsx`(398줄 근처의 문단 하나) · 시험: `operations.spec.ts`(추가) | AT-236 통과 |
| **T48-m 전체 보기 화면 — 서버 몫** | 백엔드 | 없음 | `apps/search/overview.py`(새 파일), `apps/search/api.py`, `apps/accounts/home_layout.py` · 시험: `tests/integration/test_overview.py`(새 파일), `tests/integration/test_home_layout.py` | AT-237 통과, `pytest -q` 전체 통과 |
| **T48-m 전체 보기 화면 — 화면 몫** | 프론트엔드 | T48-i(토큰 `--row-h`), T48-l(같은 파일 `OperationsPage.tsx`), `features/home/icons.tsx`를 지금 고치고 있는 작업의 병합, 서버 몫(e2e를 돌릴 때) | `features/overview/OverviewPage.tsx`·`Tree.tsx`·`api.ts`(새 파일 셋), `features/home/registry.ts`, `features/home/icons.tsx`(그림 `overview` 하나), `main.tsx`(경로 한 줄), `features/operations/OperationsPage.tsx`(화면 머리의 링크 하나), `features/reports/ReportsPage.tsx`(`STATE`에 `export`만), `styles.css`(맨 끝 블록) · 시험: `overview.spec.ts`(새 파일), `home-launcher.spec.ts`, `reflow.spec.ts`, `coach-marks.spec.ts`, `step-sidebar.spec.ts`, `screen-consistency.spec.ts`, `operations.spec.ts` | AT-238 통과 |
| **T48-n 파일 놓는 자리** | 프론트엔드 | T48-f(같은 파일 `AttachmentsArea.tsx`), T48-j(같은 파일 `AssetsPanel.tsx`) | `features/feedback/Dropzone.tsx`(새 파일), `features/experiments/AttachmentsArea.tsx`, `features/assets/AssetsPanel.tsx`, `styles.css`(맨 끝 블록) · 시험: `dropzone.spec.ts`(새 파일), `experiment-page.spec.ts`(`첨부`의 `설명` 툴팁을 보는 267줄 근처) | AT-239 통과 |
```

#### 고침 11 — 9.2 "동시에 할 수 있는 것"

마지막 항목 `- T48-g는 프론트엔드의 다른 작업 단위가 모두 끝난 뒤에 한다. T48-k는 맨 마지막이다.`를 아래 네 항목으로 바꾼다.

```
- T48-g는 T48-a·c·e·f·i·j가 모두 끝난 뒤에 한다.
- **T48-l·T48-m·T48-n은 T48-a~T48-j가 끝난 뒤, T48-k 앞에 한다.** T48-m의 서버 몫만은 처음부터 다른 모든 작업 단위와 동시에 한다(프론트엔드 파일과 겹치지 않는다).
- 셋 사이에서 겹치는 소스 파일: `OperationsPage.tsx`(T48-g → T48-l → T48-m의 화면 몫, 이 순서로만), `styles.css`의 맨 끝(T48-m과 T48-n이 각자 블록을 덧붙인다 — 나중에 병합하는 쪽이 앞 블록 뒤에 붙인다). T48-n과 T48-m의 화면 몫은 그 밖의 소스 파일이 겹치지 않아 두 사람이 동시에 할 수 있다. 시험 파일 `screen-consistency.spec.ts`는 T48-g와 T48-m이 함께 고친다(T48-g 뒤에 T48-m).
- T48-k는 맨 마지막이다.
```

#### 고침 12 — 10.1 표, A-179 행 바로 아래에 세 행

```
| A-180 | 확정(2026-11-21) | **서버·백업 화면 맨 아래의 문장을 지운다**: `백업은 이 화면 또는 ops/backup/backup.sh, 복구 시험은 ops/restore/test_restore.sh와 절차서(ops/runbooks/backup-restore.md)로 수행해요.` 툴팁으로 옮기지 않는다 | 책임자 결정. 사용자는 절차만 따르면 되고 파일 위치를 알 필요가 없다. 스크립트·절차서 파일은 그대로 둔다(화면의 글만 지운다). A-176의 분류(5.2의 46번)로는 삭제. 반영: T48-l, AT-236 |
| A-181 | 확정(2026-11-21) | **모든 기록을 트리로 보는 화면을 둔다.** ① 맨 위 묶음은 셋: 프로젝트(프로젝트마다 그 실험, 그 배합표와 배합표마다의 배합), 작성자(사람마다 그 사람의 보고서), 원료 ② 로그인한 사람 모두가 본다. 무엇이 보이는지는 지금의 열람 규칙 그대로다(남의 초안만 빼고 전부 — A-52·A-69) ③ 홈 런처 타일 하나와 서버·백업 화면의 버튼 하나로 들어간다 ④ 자료는 화면에 들어올 때와 탭의 `새로 고침`을 누를 때만 읽는다(주기 요청 없음, A-98) ⑤ 항목을 누르면 그 항목의 화면이 작업 공간 탭으로 열린다 ⑥ 화살표로 펼치고 접으며 키보드로 다닌다 | 책임자 결정. 화면·타일 이름 `전체 보기`, 주소 `#/overview`, 원료 아래에 로트를 두지 않는 것은 이 명세의 가정이다. 재고 수량·보관 위치는 싣지 않는다(범위 밖). 구현은 D-83·D-84, 남은 판단은 O-102~O-104. 반영: T48-m, AT-237·AT-238 |
| A-182 | 확정(2026-11-21) | **파일 올리기는 공통 파일 놓는 자리 하나로 한다.** 큰 영역 안에 `파일을 끌어다 놓거나 찾아보기`를 쓰고, `찾아보기`는 링크 모양이며 누르면 운영체제의 파일 고르는 창이 열린다. 영역에 파일을 놓으면 올라간다. 실험 화면의 `첨부`와 실험·원료 화면의 `원본 파일` 두 곳에 쓴다 | 책임자 결정. 받는 형식·크기는 라벨 옆 `i`로 남긴다(A-176). T48-f가 `첨부` 제목 옆에 둔 `?`(`파일을 고르거나 이 구역으로 끌어다 놓으세요.`)와 구역 전체에 놓기는 없어진다. O-100 ②의 "파일 입력을 구역에 남긴다"는 그 자리에 파일 놓는 자리를 두는 것으로 바뀐다. 구현은 D-85, 남은 판단은 O-105·O-106. 반영: T48-n, AT-239, DESIGN.md |
```

#### 고침 13 — 10.2 표, D-82 행 바로 아래에 세 행

```
| D-83 | 전체 보기의 자료(A-181 ①②④): 읽기 전용 끝점 하나 `GET /overview`가 트리 전체를 한 번에 돌려준다. 서버는 기존 목록 서비스(프로젝트 목록, 실험 목록, 보고서 목록, 원료 목록)를 그대로 불러 프로젝트별·작성자별로 묶고, 배합표와 배합만 따로 두 번 읽는다. 필드는 트리를 그리고 여는 데 필요한 것뿐이다(id, 코드·번호, 제목·이름, 상태, 작성자). 한도는 실험·보고서가 목록 화면과 같은 최근 200건, 배합 5,000건이고 넘으면 `truncated`로 알린다 | 가시성 규칙을 새로 쓰지 않으니 남의 초안이 새는 길이 생기지 않는다(목록 화면에 보이는 것 = 트리에 보이는 것). 쿼리 수가 프로젝트·배합표 수와 무관하다. 조정: 한도 O-102, 원료 아래 로트 O-104 |
| D-84 | 전체 보기 화면(A-181 ③⑤⑥): 새 화면 `#/overview`, 런처 ID `overview`(목록의 맨 끝, 역할 조건 없음), 서버·백업 화면 머리의 링크 상자(`a.button`) `전체 보기`. 맨 위 묶음 셋은 화면의 구역 셋(`h2` `프로젝트`·`작성자`·`원료`)이고 구역마다 WAI-ARIA 트리 하나(`role="tree"`·`treeitem`·`group`, `aria-expanded`, 한 트리에 Tab 정지점 하나, ↑↓←→·Home·End·Enter). 항목은 링크이고 누르면 주소가 바뀌어 작업 공간이 탭을 연다. 자료는 화면이 그려질 때 한 번만 읽는다 | 코드에 트리 부품이 없다(프로젝트 화면의 폴더 묶음은 `nav` + `role="group"` + 고르는 버튼이라 펼침·화살표 이동이 없다). 구역 + `h2`는 모든 화면의 공통 배치다. 탭의 `새로 고침`이 화면을 다시 그리므로 따로 다시 읽기 버튼이 필요 없다. 조정: 항목을 고른 채로 여는 주소 O-103 |
| D-85 | 파일 놓는 자리(A-182): 공통 컴포넌트 `Dropzone` 하나. 2px 입력 테두리색 점선 + 6px + 위아래 여백 32px의 영역, 안에 글과 글자 버튼 `찾아보기`, 숨긴 파일 입력(라벨 `파일 올리기`에 묶인 채). 끌어 오면 포인트색 테두리 + 포인트 옅은 면 + 글 `여기에 놓으세요.`. 올리는 동안 `찾아보기`는 로딩 버튼. 여러 파일을 놓으면 올리지 않고 안내 자리에 알린다. 올리는 순서는 쓰는 쪽이 지금 코드 그대로 맡는다 | 있는 토큰과 있는 부품(글자 버튼, 로딩 버튼, 안내 자리, `Hint`)만 쓴다. 숨긴 입력이 라벨에 묶여 있어 기존 시험(`getByLabel(/파일 올리기/).setInputFiles`)이 그대로 통과한다. 조정: 영역의 크기 O-105, 여러 파일 O-106 |
```

#### 고침 14 — 10.3 표, O-101 행 바로 아래에 다섯 행

```
| O-102 | 전체 보기 트리에 싣는 양의 한도. 실험과 보고서는 지금 목록 서비스가 최근 200건까지만 준다(전체에서 200건이라, 오래된 프로젝트의 실험은 트리에서 빠질 수 있다) | 임시 기준(T48에 적용): 실험·보고서는 최근 200건, 배합은 5,000건, 프로젝트·배합표·원료는 전부. 넘으면 구역 위에 `최근 200건만 보여요.`처럼 알린다. 더 필요하면 묶음을 펼칠 때 그 묶음만 읽는 방식으로 다시 설계한다 | 책임자가 화면을 본 뒤 | 프로젝트 책임자 |
| O-103 | 프로젝트·배합표·배합·원료 항목을 눌렀을 때 **그 항목이 골라진 채로** 화면을 열지. 지금 앱에는 그런 주소가 없다(`#/projects`·`#/formulations`·`#/catalog`는 고른 것 없이 열린다) | 임시 기준(T48에 적용): 고른 것 없이 그 화면을 연다. 실험과 보고서만 그 항목의 화면이 바로 열린다 | T48-m 뒤 | 프로젝트 책임자 |
| O-104 | 원료 아래에 로트를 보일지 | 임시 기준(T48에 적용): 보이지 않는다(원료까지만). 로트는 실험·원료 화면에서 원료를 고르면 보인다 | T48-m 시작 전 | 프로젝트 책임자 |
| O-105 | 파일 놓는 자리의 크기. "큰 영역"을 위아래 여백 32px(있는 토큰 `--space-xxl`)로 읽었다 — PC에서 높이 약 100px. 더 크게 하려면 새 높이 값이 필요하다 | 임시 기준(T48에 적용): 위아래 여백 32px, 폭은 구역 폭 전체. 새 토큰을 만들지 않는다 | T48-n 시작 전(DESIGN.md의 "새 값은 먼저 묻는다") | 프로젝트 책임자 |
| O-106 | 파일 여러 개를 한 번에 놓거나 골랐을 때. 지금 코드는 첫 파일만 올리고 나머지는 말없이 버린다 | 임시 기준(T48에 적용): 하나도 올리지 않고 영역 아래 안내 자리에 `파일은 한 번에 하나씩 올리세요.`. 파일 고르는 창은 하나만 고르게 한다 | T48-n 시작 전 | 프로젝트 책임자 |
```

#### 고침 15 — 10.4 표와 10.5

10.4 표, AT-235 행 바로 아래에 네 행:

```
| AT-236 | P2 | NFR-006 | 서버·백업 화면의 파일 위치 문장 삭제 (A-180) (T48) | Manager로 `#/operations`: `main` 안에 글자 `ops/backup/backup.sh`·`ops/restore/test_restore.sh`·`ops/runbooks/backup-restore.md`가 0곳(툴팁 안 포함)이고 `백업은 이 화면 또는`으로 시작하는 문단 0개; `백업 실행` 구역과 `대기·실패 작업` 구역은 그대로 보임 | 미실행 · e2e `operations.spec.ts` |
| AT-237 | P0 | FR-032, NFR-008 | 전체 보기 끝점의 가시성·모양 (A-181, 규칙 6) (T48) | 사용자 갑·을, 프로젝트 둘(하나는 보관), 배합표·배합, 원료를 만든 뒤 을이 `GET /overview`: ① 갑이 만든 **초안 실험이 어디에도 없음**, 갑이 제출한 실험은 그 프로젝트 아래에 있음, 을 자신의 초안 실험은 `status` `DRAFT`로 있음 ② 갑이 쓰는 중인(제출한 적 없는) **보고서가 어디에도 없음**, 갑이 제출한 보고서는 `authors`의 갑 아래에 있음, 을 자신의 초안 보고서는 을 아래에 `has_my_draft: true`로 있음 ③ 폐기한 실험·보고서 없음 ④ 응답 전체에 다른 사람의 초안 제목 글자가 없음(응답 글자 전체에서 찾는다) ⑤ 역할이 하나도 없는 로그인 사용자도 200이고 Manager와 같은 프로젝트·원료를 받음 ⑥ 로그인하지 않으면 403 `AUTHENTICATION_REQUIRED` ⑦ 보관 프로젝트가 `status` `ARCHIVED`로 있음 ⑧ 배합표는 배합표 순서, 배합은 표에 들어온 순서, 배합표가 없는 옛 배합은 없음 ⑨ 필드가 14.3.2의 표와 같고 그 밖의 키가 없음(재고 수량·보관 위치·본문 없음) ⑩ 프로젝트 1개일 때와 3개일 때 쿼리 수가 같음 ⑪ 배합 한도를 2로 바꿔 배합 3개 → 배합 2개만 오고 `truncated.formulations`가 참 ⑫ 런처 기본 순서의 맨 끝이 `overview`이고, 이전에 저장한 순서를 읽으면 `overview`가 맨 끝에 붙음 | 미실행 · pytest `test_overview.py`, `test_home_layout.py` |
| AT-238 | P2 | FR-032, NFR-006 | 전체 보기 화면 (A-181) (T48) | 홈의 타일이 13개이고 `전체 보기`가 역할 없는 사용자에게도 흐리지 않음; 누르면 `#/overview`, 선택된 탭의 글 `전체 보기`; `h2`가 차례로 `프로젝트`·`작성자`·`원료`이고 구역마다 `role="tree"` 하나; 프로젝트 항목은 접힌 채(`aria-expanded="false"`)이고 화살표를 누르면 `실험`·`배합표` 묶음이 보임; 실험 항목을 누르면 `#/experiments/{id}` 탭이 새로 열리고 `전체 보기` 탭이 남아 있으며 돌아오면 펼친 상태 그대로; 내 초안 보고서는 `#/reports/{id}`로, 제출된 보고서는 `#/notes/{id}`로 감; 다른 사용자로 보면 앞 사용자의 초안 실험·초안 보고서 항목 0개; 키보드: Tab 한 번에 트리의 한 항목만 포커스, ↓·↑로 보이는 항목을 오가고, →로 펼치고 한 번 더 →로 첫 자식, ←로 접고 한 번 더 ←로 부모, Home·End, Enter로 실험이 열림; 화면을 연 뒤 3초 동안 `GET /api/v1/overview` 요청이 1번뿐; 다른 탭에서 실험을 만들어도 트리에 없고 탭의 `새로 고침` 뒤에 있으며 그때 요청이 1번 늘어남; Manager의 `#/operations` 화면 머리에 `전체 보기` 링크가 있고 누르면 `#/overview`; 375px에서 가로로 넘치지 않고 항목 줄 높이 44px 이상; `screen-consistency`의 `전체 보기` 통과 | 미실행 · e2e `overview.spec.ts`, `home-launcher.spec.ts`, `operations.spec.ts`, `screen-consistency.spec.ts`, `reflow.spec.ts` |
| AT-239 | P2 | FR-030, NFR-006 | 파일 놓는 자리 (A-182) (T48) | 실험 화면 `첨부`와 실험·원료 화면 `원본 파일`에서: `[data-dropzone]`이 하나이고 그 글이 `파일을 끌어다 놓거나 찾아보기`; 폭 = 구역의 폭(±1px), 테두리 2px 점선·색 = `--c-control`의 계산 값; 화면에 보이는 `input[type="file"]` 0개; `button` `찾아보기`를 누르면 파일 고르는 창 이벤트가 생기고 키보드(Tab으로 포커스 → Enter)로도 같음; Tab 정지점은 `찾아보기` 하나(숨긴 입력에는 서지 않음); `getByLabel(/파일 올리기/)`가 숨긴 입력 하나만 찾고 거기에 파일을 넣으면 목록에 그 파일이 생김; 영역에 파일 하나를 놓으면(`drop` 이벤트) 올리는 요청이 가고 목록에 생김; 파일을 끌어 영역 위에 오면 `data-file-over`가 붙고 테두리 색 = `--c-point`, 배경 = `--c-point-tint`의 계산 값, 글이 `여기에 놓으세요.`이고 떠나면 돌아옴; 파일 둘을 놓으면 요청 0번이고 안내 자리에 `파일은 한 번에 하나씩 올리세요.`; 올리는 요청을 붙잡아 둔 동안 `찾아보기`가 비활성 + `aria-busy="true"`이고 그동안 놓은 파일은 요청 0번; 라벨 글이 정확히 `파일 올리기`이고 옆 `정보` 버튼의 글이 `PDF·DOCX·XLSX·CSV·TXT·PNG·JPEG, 50 MiB 이하`; 실험 화면 `첨부` 제목 옆 `설명` 버튼 0개이고 `첨부` 제목에 파일을 놓으면 요청 0번; 읽기만 하는 사람의 실험 화면에는 `[data-dropzone]` 0개; 375px에서 가로로 넘치지 않고 `찾아보기`의 높이 44px 이상; `screen-consistency`의 `fieldCaptions`가 두 화면에서 빈 배열 | 미실행 · e2e `dropzone.spec.ts`, `experiment-page.spec.ts`, `assets.spec.ts`, `screen-consistency.spec.ts` |
```

10.5 "고칠 문서" 표에 세 행을 더한다(`DESIGN.md` 행 위):

```
| `docs/design/api-and-permissions.md` | (위 행에 더해) 14.3.2의 `GET /overview` |
| 홈 런처 명세(`docs/design/`의 home-launcher 명세)와 `docs/product/functional-spec.md` | 런처 타일 13개(`overview` 맨 끝, 역할 조건 없음), 새 화면 `전체 보기`, 서버·백업 화면 머리의 링크, 파일 올리기 두 곳의 파일 놓는 자리, 서버·백업 화면 맨 아래 문장 삭제 |
| `docs/testing/acceptance-and-operations.md` | (위 행에 더해) AT-230의 "세 `h2` 옆에 `설명` 버튼"을 "`배합`·`결과 데이터` 두 `h2`"로(`첨부`의 `?`는 AT-239로 없어짐) |
```

10.5의 `DESIGN.md` 행 `11장` → `11장과 14.5`.

10.5 "이전 결정에서 없어지는 것" 표에 세 행을 더한다:

```
| T48-f(4.6의 9번, AT-230) | `첨부` 제목 옆 `?` 툴팁(`파일을 고르거나 이 구역으로 끌어다 놓으세요.`)과 `첨부` 구역 어디에나 파일을 놓는 것 → 파일 놓는 자리에만 놓는다(A-182) |
| O-100 ②, 4.10(`원본 파일`의 파일 올리기) | 눈에 보이는 `input[type="file"]` → 파일 놓는 자리(라벨과 `i`는 그대로) |
| 홈 런처 명세(A-44) | 타일 12개 → 13개 |
```

#### 고침 16 — 13장

6번 항목을 아래 두 항목으로 바꾼다.

```
6. **추가 작업 단위(14장)**: 먼저 정할 것은 O-104(T48-m 전)·O-105·O-106(T48-n 전)이고, 답이 없으면 임시 기준으로 만든다. 백엔드 개발자는 T48-d 다음에 바로 T48-m의 서버 몫을 한다(프론트엔드를 기다리지 않는다). 프론트엔드 개발자는 T48-g까지 끝난 뒤 **T48-l → T48-n → T48-m의 화면 몫** 순서로 한다(한 줄 삭제가 먼저, 이미 끝난 T48-f·T48-j 위에 얹는 것이 다음, 서버 몫을 기다리는 가장 큰 것이 마지막). 두 사람이면 T48-l 뒤에 T48-n과 T48-m의 화면 몫을 나눠 동시에 한다(겹치는 것은 `styles.css`의 맨 끝뿐). T48-m의 화면 몫은 14.3.2의 계약만 보고 만들고, AT-238은 서버 몫이 병합된 서버에서 돌린다. 완료 조건은 5번과 같다.
7. **마무리(T48-k)**: 둘을 합친 뒤 `cd frontend && npm run typecheck && npm run lint && npm run test:unit && npm run test:e2e`, `pytest -q`, 6.2의 문장 대조(서버의 422 글 = 화면에 보이는 글), Aside 점검(7.3과 14.6), 문서 갱신(10.5). 실행하지 않은 시험을 통과했다고 쓰지 않는다.
```

### 14.10 책임자 답(2026-11-21) — 14장의 임시 기준보다 앞선다

- **O-102 트리에 싣는 양**: 묶음마다(프로젝트의 실험, 작성자의 보고서, 배합표의 배합) **최근 20건만 보이고, 묶음 끝의 `더보기`를 누를 때마다 20건씩 더 보인다.** 구현 **(가정)**: 서버 `GET /overview`는 200건 한도 없이 열람 규칙에 맞는 것 전부를 한 번에 준다(`truncated` 없음). 20건씩 끊어 보이는 것은 화면이 한다(펼친 묶음마다 보이는 수를 화면 상태로 들고, 탭을 새로 고치면 처음 20건으로 돌아간다). `더보기`는 남은 것이 있을 때만 그 묶음의 마지막 항목 아래에 `treeitem`이 아닌 글자 버튼으로 둔다. 정렬은 최근 것이 위(실험은 실험일·만든 순, 보고서는 목록 화면과 같은 순서). 원료·프로젝트·배합표·작성자 목록에는 한도가 없다.
- **O-105 파일 놓는 자리의 크기**: 임시 기준 그대로 — 위아래 여백 32px(있는 토큰), 폭은 구역 전체, 새 토큰 없음.
- **O-106 여러 파일**: **모두 차례로 올린다.** 놓거나 고른 순서대로 하나씩 올리고(동시에 보내지 않는다), 실패한 파일만 안내 자리에 `{파일 이름}: {서버 오류 글}`로 줄마다 알린다. 파일 고르는 창은 여러 개를 고를 수 있다(`multiple`). AT-239의 "파일 둘을 놓으면 요청 0번" 단언은 "두 파일이 차례로 올라가 목록에 둘 다 생김"으로 바꾼다.
- **O-103·O-104**: 임시 기준 그대로(고른 것 없이 화면만 연다, 원료 아래 로트 없음).

### 14.11 추가 작업 단위 T48-o · T48-p(책임자 요청 2026-11-21)

**T48-o 담당 인계를 사용자·권한 화면으로 옮긴다(확정).** 담당 인계(A-30)는 작성자가 퇴사·휴직 등으로 이어 쓸 수 없을 때 그 사람의 작성 중 보고서를 다른 Author에게 넘기는 기능이다(Manager 전용, A-52 ③ "퇴사자 이관"). 지금은 프로젝트 화면에 두 곳(프로젝트 상세의 `담당 인계`, 화면 아래 `프로젝트 없는 보고서 담당 인계`)이 있고 Manager에게 모든 작성 중 보고서를 늘 보여 준다.

- 프로젝트 화면의 두 인계 구역을 지운다(`ProjectsPage.tsx`의 `Handover`).
- 사용자·권한 화면(`PermissionsPage.tsx`)의 사용자 줄마다 아이콘이 아닌 글자 버튼 `초안 인계`를 둔다 **(가정: 그 사람이 담당인 작성 중 보고서가 있을 때만 보인다 — 수를 함께 보인다, 예 `초안 인계 2`)**. 누르면 창(`dialog.modal`)이 열리고, 그 사람이 담당인 작성 중 보고서(`DRAFT`·`RETURNED`, 프로젝트 유무 무관)를 줄마다 번호·작성자 + `새 담당자` 선택칸(활성 Author, 그 사람 제외) + `인계 사유`로 보인다. 아래 줄은 `닫기` + 주요 `인계`(체크한 줄만, 또는 줄마다 버튼 — 구현자가 기존 `responsibility-transfers` 명령 한 건씩 보내는 것으로 정한다). 초안 내용은 보이지 않는다(A-29).
- 서버: 새 읽기 끝점 `GET /users/{uid}/handover` → `{ notes: [{note_id, display_number, workflow_state, author, responsible, project_code|null}], candidates: [...] }` — `list_handover`와 같은 필드, 조건은 `responsible_user = uid`, `ACTIVE`, `DRAFT`·`RETURNED`, 프로젝트 무관. 권한은 `notes.transfer`(Manager). 사용자 목록에 줄마다 수를 보이려면 `GET /users`(또는 `/roles`) 응답에 `handover_count`를 더하거나 화면이 사용자마다 부르지 않게 한 번에 받는 방법을 구현자가 정한다(쿼리 수가 사용자 수에 비례하지 않게). 인계 명령(`POST /users/{id}/responsibility-transfers`)은 그대로 쓴다. 옛 `GET /notes/handover`·`GET /projects/{pid}/handover`는 남기되 화면은 쓰지 않는다 **(가정)**.
- 시험: pytest(남의 초안 내용 없음, Manager 아니면 403, 다른 사람 담당 노트 없음, 프로젝트 있는 옛 노트도 나옴), e2e(프로젝트 화면에 인계 구역 0개, 사용자·권한에서 버튼 → 창 → 인계 → 새 담당자가 이어서 저장 200, 버튼 수가 줄어듦).

**T48-p 측정 결과 비교의 `저장하지 않은 변경이 있어요`(확정)**: `저장한 표` 구역 안의 문단을 화면 머리 `저장` 버튼 바로 왼쪽(같은 `.group`)으로 옮긴다. `저장` 버튼이 없을 때(남의 표)는 `다른 이름으로 저장` 버튼 왼쪽. `role="status"` 유지. e2e: 문장의 위치가 `저장` 버튼과 같은 줄·왼쪽.
