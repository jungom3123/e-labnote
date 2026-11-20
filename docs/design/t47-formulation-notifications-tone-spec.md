# T47 배합표 입력 흐름·알림 팝오버·말투·필수 표시 구현 명세

> 설계 제안 · 구현 2026-11-20(T47, 책임자 요청 반영) · 갱신: 2026-11-20 · 관련: [DESIGN.md](../../DESIGN.md), [T46 명세](t46-notifications-report-read-spec.md), [T34 명세](t34-workspace-tabs-spec.md), [T29 명세](t29-formulation-page-spec.md), [기능 명세](../product/functional-spec.md), [결정 기록](../decisions/decision-log.md), [인수 시험](../testing/acceptance-and-operations.md), [API·권한](api-and-permissions.md)

프론트엔드 개발자와 백엔드 개발자가 이 문서만 보고 구현하기 위한 작업 지시서다. 책임자가 말한 것은 10장의 **A-145~A-151** 초안에, 구현 방법은 **설계 제안 D-62~D-72**에, 책임자 판단이 필요한 것은 **결정 필요 O-87~O-90**(임시 기준 포함)에 적었다. 이 번호들은 결정 기록에 아직 없다(마무리 단위에서 옮긴다). 요구사항에 없어 이 문서가 정한 것은 **(가정)** 으로 표시했다. 줄 번호는 `feat/report-edit-ux`의 7b7d0d5 기준이며 조금 어긋날 수 있다(컴포넌트·글자로 찾는다). 아직 아무것도 구현·실행하지 않았다.

이 문서에서 쓰는 말:

- **배합표 화면**: `#/formulations`, `frontend/src/features/formulation-table/FormulationTablePage.tsx`.
- **새 행**: `행 추가`로 만든, 아직 서버에 없는 행. 화면(브라우저 메모리)에만 있다.
- **저장된 행**: 서버에 있는 행(배합번호가 발급된 행).
- **표의 `저장`**: `배합 구성` 구역 머리 오른쪽 끝의 버튼 하나. 새 행을 한꺼번에 저장한다.
- **표 창**: `배합표 추가`·`배합표 복사`·`이름·역할 수정`이 여는 모달 하나.
- **열 추가 창**: `열 추가`가 여는 모달.
- **번호 앞글자**: 배합번호에서 일련번호 숫자 앞의 글자(예: `COAT1-U-`).
- **안내 자리**: 입력칸 아래에 늘 비워 두는 한 줄(`.field-msg`). 안내가 떠도 아래 내용이 밀리지 않는다.
- **알림 팝오버**: 상단 줄의 `알림` 아이콘을 누르면 그 아래 펼쳐지는 작은 면.
- **바로가기 아이콘**: T46에서 만든 `open` 아이콘(`features/home/icons.tsx`).
- **부드러운 말투**: `~예요/이에요`·`~해요`·`~했어요`·`~하세요`로 끝나는 문장.
- **구역**: 위 1px 선이 있는 `.panel` + `h2`. **작업 단위**: 이 작업을 나눈 조각(T47-a ~ T47-h). 배합의 `%`·`g`는 **표 단위**라고 쓴다.
- **Aside 점검**: Aside 브라우저로 실제 화면을 열어 DOM 좌표·계산된 스타일을 재는 일(A-135).

## 1. 목표와 끝난 모습

1. 배합표 화면: 새 행은 표의 `저장`을 누를 때만 서버에 간다. 새 행의 배합번호 칸에서 일련번호를 고친다. 저장된 행은 잠겨 있고 행의 `수정`으로 풀어 고치면 새 버전이 된다.
2. 배합표 화면: 표 만들기·복사·이름 수정과 열 추가는 모달이다. 표 단위는 드롭다운 하나이고, 한 번 정하면 붙여넣기에서 다시 묻지 않는다. 붙여넣기 안내는 `h2` 옆 툴팁이다.
3. 검색 칸에서 일치하는 것이 없으면, 미리 비워 둔 안내 자리에 빨간 글로 알리고 입력칸 테두리가 빨갛게 된다. 원료 검색의 안내 옆에는 `실험·원료` 탭을 여는 바로가기 아이콘이 있다. 같은 안내 자리를 다른 화면의 검색 칸과 프로젝트 코드 검증에도 쓴다.
4. 상단 줄 `알림` 아이콘은 화면을 옮기지 않고 알림 팝오버를 연다. 안 읽은 알림만 보이고, 체크하면 읽음이 되어 사라진다. `자세히 보기`가 알림 화면으로 간다.
5. 설명 툴팁 아이콘은 둘이다: 사용 방법은 `?`, 덧붙이는 정보는 `i`.
6. 화면의 모든 문장과 서버가 돌려주는 오류 문장이 부드러운 말투다.
7. 필수 칸의 라벨 뒤에 빨간 `*`가 있고, 라벨의 `(필수)`·`(선택)` 글자는 없다.

**바꾸지 않는 것**: 권한 규칙(표 안의 쓰기는 Author이면서 표 소유자, A-66), 화면 주소, 배합번호 형식(A-65·D-34), 저장된 행의 번호·옛 버전(규칙 5), 행 `복사`의 동작(서버가 번호를 바로 발급), 붙여넣기 미리보기·등록의 서버 동작, 알림 화면(`#/notifications`)의 구역·정리, 홈의 최근 알림, 화면 위 오류 배너, 내보내기 파일 안의 글, 감사기록 코드, 설계 문서의 말투. 백엔드 변경은 6장·8장에 적은 것뿐이다.

## 2. 지금 상태

### 2.1 배합표 화면 — `features/formulation-table/FormulationTablePage.tsx`

| 책임자 요청 | 지금(줄) |
|---|---|
| 붙여넣기 안내를 툴팁으로 | 390줄: `h2` 아래 `small.caption` 한 문단 |
| 표 만들기·복사·이름 수정을 모달로 | 185~193줄: `TableSwitcher`가 같은 줄에 인라인 양식(`data-step="새 배합표"`)을 편다 |
| 일련번호 칸을 새 행 안으로 | 257줄: 표 아래 `일련번호 직접 입력(선택)` + 258~261줄 `행 (+)`(누르면 곧바로 번호만 있는 행을 서버에 만든다) |
| 새 행은 `저장`을 누를 때만 | 316~358줄 `NewRow`: 마지막 `(새 행)`에 값을 넣고 행을 떠나거나 Enter를 누르면 곧바로 서버에 만든다 |
| 저장된 행 잠금 + `수정` | 284~313줄 `RowEditor`: 칸이 늘 편집 가능하고, 값이 달라지면 행의 `저장`이 켜진다 |
| `원료가 아닌 열 이름` → `열 이름`, `종류` 삭제 | 264~271줄 |
| 표 단위는 드롭다운, 다시 묻지 않기 | 115~121줄: `%`·`g` 버튼 둘(A-23). 393~395줄: 붙여넣기 구역이 표 단위와 상관없이 `붙여넣기 단위` 버튼으로 다시 묻는다 |
| `열 (+)` → 표 머리의 `열 추가` + 모달 | 262~275줄: 표 아래 줄에 원료 검색·열 이름·종류·`열 (+)`가 나란히 있다. 237줄: `버전` 머리 칸 다음에 빈 `<th />` |

### 2.2 검색 칸과 입력칸 검증

- `role="combobox"`를 쓰는 곳은 넷이다: `formulation-table/MaterialCombobox.tsx`, `experiments/ExperimentCombobox.tsx`, `experiments/FormulationEntry.tsx`(97~117줄), `analytics/ComparisonPage.tsx`(497~512줄). 넷 다 일치하는 것이 없으면 제안 목록(`ul[role="listbox"]`) 안에 `<li>일치하는 …이 없습니다.</li>`를 넣는다. `MaterialCombobox`의 목록은 `.combo-list.inline`(흐름 안)이라 아래 내용을 민다.
- 넷 다 입력칸의 `onBlur`가 목록을 닫는다. 안내를 목록 안에 둔 채 그 옆에 바로가기 아이콘을 두면, 아이콘을 누르는 순간 입력칸이 포커스를 잃어 안내와 아이콘이 사라진다(누름이 닿지 않는다).
- 입력칸 검증 안내(`.field-error`)를 쓰는 곳은 둘이다: `projects/ProjectsPage.tsx` 117줄(프로젝트 코드, A-127 — 잘못됐을 때만 `<p>`를 그려 아래 칸을 민다), `experiments/ResultTable.tsx` 174줄(표 칸 안의 `span`).

### 2.3 알림 아이콘 — `features/nav/TopBar.tsx` 33줄

`IconButton`의 링크 형태(`href="#/notifications"`)다. 알림 화면에 있으면 `aria-current="page"`. 안 읽은 수 배지는 `main.tsx` 114~122줄이 `GET /notifications/summary`로 읽고, 창 이벤트 `eln:notifications-changed`(`NOTIFICATIONS_CHANGED`)가 오면 다시 읽는다.

기존 팝오버 `features/nav/AllScreensPopover.tsx`는 `@floating-ui`를 쓰지 않는다. CSS로 머리줄 아래에 붙이고(`.all-screens`: `position: absolute; top: 100%`), 닫는 길은 넷이다: Esc(연 버튼으로 포커스 복귀), `[data-menu]` 밖을 누름, 포커스가 `[data-menu]` 밖으로 나감, 화면 주소가 바뀜.

### 2.4 작업 공간 탭(바로가기가 기대는 동작)

`features/workspace/state.ts`의 `open(ws, hash, titleOf)`가 주소(`location.hash`)가 바뀔 때마다 불린다. 주소가 `#/catalog`가 되면: 그 탭이 없으면 탭을 더해 초점 칸에 보이고, 있으면 초점 칸에 그 탭을 보인다(분할 중 다른 칸에 이미 보이면 초점만 그 칸으로 옮긴다). 숨은 탭도 마운트된 채 남으므로 배합표 탭의 새 행은 사라지지 않는다. **탭을 여는 별도 함수는 없고 주소를 바꾸는 것이 유일한 길이다.**

### 2.5 서버 — `backend/apps/imports/table.py`, `backend/apps/catalog/numbering.py`

- `POST {표}/rows`(`issue_formulation`)는 **이미 `serial`과 `cells`·`remark`를 한 요청에서 함께 받는다**(523~542줄: 서로 독립으로 읽는다). 일련번호가 이미 쓰였으면 422 `fields.serial`. 이 부분은 고칠 것이 없다.
- 다음 일련번호와 자릿수는 서버만 안다(`next_serial`: 형식에 맞는 마지막 행 +1, 이미 쓴 값은 건너뜀, 자릿수는 마지막 행의 자릿수 또는 형식 기본값). 표 응답에는 이 값이 없다.

## 3. 새 공통 부품

### 3.1 설명 툴팁의 두 종류(D-70) — `features/nav/Hint.tsx`

```tsx
export function Hint({ text, id, kind = "help" }: { text: string; id?: string; kind?: "help" | "info" })
```

| `kind` | 아이콘 | 버튼 이름(`aria-label`) | 쓰는 곳 |
|---|---|---|---|
| `help`(기본) | 원 + `?`(지금 그림 그대로) | `설명`(지금 그대로) | 어떻게 쓰는지 알려 주는 글 |
| `info` | 원 + `i`: `<circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><path d="M12 8h.01" />` | `정보` | 자리를 아끼려고 뒤로 옮긴 덧붙이는 정보 |

- 버튼에 `data-kind={kind}`를 단다(시험용).
- 툴팁 글의 줄바꿈(`\n`)이 보이도록 `styles.css` 143줄 규칙에 `white-space: pre-line`을 쓴다(`white-space: normal` 대신). 지금 글들에는 줄바꿈이 없어 모양이 그대로다.
- 분류(책임자 기준: 방법을 알려 주면 `?`, 사실·결과를 덧붙이면 `i`). 글은 5장의 말투 규칙으로 바꾼 뒤의 글이다.

| # | 파일:줄 | 글(바꾼 뒤) | `kind` |
|---|---|---|---|
| 1 | `analytics/ComparisonPage.tsx:389` | `요약은 숫자로 읽힌 값만 세어요. 빈칸·한계 표기(<, >)·글자는 넣지 않아요. CSV에도 요약이 들어가요.` | `info` |
| 2 | `experiments/ExperimentDetailPage.tsx:305` | `제출하면 로그인한 모든 사람이 봐요.` | `info` |
| 3 | `daily-notes/NoteCard.tsx:241` | `내 입력은 복구 안내로 보관돼요.` | `info` |
| 4 | `permissions/PermissionsPage.tsx:82` | `Manager는 사용자·권한·서버 관리, Approver는 모든 프로젝트의 검토·승인, Author는 모든 프로젝트의 보고서 작성을 맡아요. 열람은 로그인한 모두에게 열려 있어요.` | `info` |
| 5 | `permissions/PermissionsPage.tsx:249`(`INITIALS_HELP`, 17줄) | `영문 2~5자. 보고서 번호 앞에 붙어요(예: HGD-261111-1). 바꿔도 이미 만든 보고서 번호는 그대로예요.` | `help`(무엇을 넣는지 알려 준다) |
| 6 | `history/NoteHistoryPage.tsx:170` | `링크를 받아도 권한이 생기지 않아요.` | `info` |
| 7 | `history/NoteHistoryPage.tsx:246` | `결과·서명·검토 상태는 가져오지 않아요.` | `info` |
| 8 | `history/NoteHistoryPage.tsx:265` | `실험번호는 다시 골라요.` | `info` **(가정: 판단이 갈린다)** |
| 9 | `projects/ProjectsPage.tsx:221` | `작성 중인 보고서를 다른 Author에게 넘겨요. 최초 작성자는 그대로 남고, 초안 내용은 여기서 보이지 않아요.` | `help` **(가정: 판단이 갈린다 — 이 구역이 무엇을 하는지 알려 준다)** |
| 10 | `history/CommentThread.tsx:61` | `확정 본문과 별도로 남아요.` | `info` |
| 11 | `formulation-table/FormulationTablePage.tsx:226` | `번호 칸을 끌어 실험의 배합 칸에 놓으세요. 여러 행은 먼저 선택하세요. 키보드로는 실험 화면의 ‘배합 고르기’를 써요.` | `help` |
| 12 | 새로: `기존 시트 붙여넣기` `h2` 옆(4.5) | 4.5의 두 줄 | `help` |

`kind="info"`를 더할 곳은 여덟(1·2·3·4·6·7·8·10번, 여섯 파일)이다. 나머지는 기본값이라 고치지 않는다.

### 3.2 안내 자리(D-67) — `styles.css`의 `.field-msg`

입력칸 아래의 안내(검색에서 일치 없음, 입력 검증)는 **늘 그려 두는 한 줄**에 쓴다. 안내가 없을 때는 빈 줄이다. 쓰는 모양:

```tsx
<input aria-invalid={bad || undefined} aria-describedby={msgId} … />
<p id={msgId} className="field-msg" aria-live="polite">{bad ? "안내 글" : ""}</p>
```

`styles.css` 맨 끝에 더할 것(24px은 아이콘 크기로, `button.hint`가 이미 쓰는 값이다):

```css
/* 안내 자리: 입력칸 아래에 늘 한 줄을 비워 둔다. 안내가 떠도 아래 내용이 밀리지 않는다 */
.field-msg { display: flex; align-items: center; gap: var(--space-xs); min-height: 24px; margin: 0; font-size: var(--font-label); line-height: var(--line-label); color: var(--c-danger); }
.field-msg .icon-button { width: 24px; height: 24px; min-height: 24px; }
/* 한 줄 양식(.field-row) 안: 아래쪽 선 정렬(A-125)을 지키려고, 자리는 줄이 비워 두고 안내는 그 위에 띄운다 */
.field-row:has(.field-msg) { row-gap: calc(24px + var(--space-md)); padding-bottom: 24px; }
.field-row .field-msg { position: absolute; top: 100%; left: 0; white-space: nowrap; }
.field-row .field:has(> .field-msg) { position: relative; }
@media (max-width: 767px) {
  .field-msg.action { min-height: 44px; }
  .field-msg .icon-button { width: 44px; height: 44px; min-height: 44px; }
}
```

- **한 줄 양식(`.field-row`) 안에서는** 안내 자리를 반드시 `.combo` 또는 `.field`(둘 다 `position: relative`가 된다)의 직계 자식으로 둔다. `.field-row`의 직계 자식으로 두지 않는다. 라벨 하나짜리 칸은 `<div className="field"><label>…<input/></label><p className="field-msg"/></div>`로 감싼다.
- 세로로 쌓는 양식(`.stack`, 모달 본문)에서는 안내 자리가 흐름 안의 한 줄이다(입력칸 라벨 바로 다음 형제).
- 바로가기 아이콘이 들어가는 안내 자리에는 `action` 클래스를 붙인다(휴대폰 폭에서 44px을 미리 비운다).
- **적용하는 곳**: 콤보박스 넷(4.6), 프로젝트 코드(4.6), 배합표 화면의 표 단위(4.4), 표 창의 칸(4.2), 열 추가 창의 `원료 검색`·`열 이름`(4.5).
- **적용하지 않는 곳 (가정)**: 표 칸 안의 오류(`ResultTable.tsx`, 배합표의 새 행)는 칸마다 자리를 비우지 않고 지금의 `.field-error` 글자 모양을 쓴다. 양식 전체의 오류 문단(`p[role="alert"]`)과 화면 위 오류 배너는 그대로다.

### 3.3 필수 표시(D-72) — `styles.css`

표시가 붙는 조건: 입력칸(`input`·`select`·`textarea`)에 `data-required`, `required`, `aria-required="true"` 중 하나가 있다. 화면 코드에 `*` 글자를 쓰지 않는다.

```css
/* 필수 칸: 라벨 글 뒤 빨간 *. 낭독기에는 읽히지 않고(대체 글이 빈 값) 필수 여부는 required·aria-required가 말한다 */
label:has(> :is([data-required], [required], [aria-required="true"])) { grid-template-columns: auto 1fr; }
label:has(> :is([data-required], [required], [aria-required="true"])) > :is(input, select, textarea) { grid-column: 1 / -1; }
label:has(> :is([data-required], [required], [aria-required="true"]))::after { content: "*" / ""; grid-row: 1; grid-column: 2; justify-self: start; color: var(--c-danger); }
.field:has(:is([data-required], [required], [aria-required="true"])) .label-row > label::after { content: "*" / ""; margin-left: var(--space-xs); color: var(--c-danger); }
```

- 라벨은 이미 `display: inline-grid`(65줄)다. 라벨 글은 1행 1열, `*`는 1행 2열, 입력칸은 2행 전체가 된다.
- **낭독기**: `content: "*" / ""`의 빈 대체 글 때문에 `*`는 접근 가능한 이름에 들어가지 않는다. 필수 여부는 속성으로 전한다: `data-required`만 있고 `required`가 없는 칸에는 **`aria-required="true"`를 함께 단다**(아래 목록). 새로 만드는 필수 칸은 `data-required`를 쓰지 않는다(`data-required`는 사이드바의 단계 완료 계산에 쓰여 뜻이 달라진다) — `required` 또는 `aria-required="true"`를 쓴다.
- **이 방식이 통하는지는 AT-198의 첫 단언으로 확인한다**: 필수 칸이 `getByRole("textbox", { name: "프로젝트 이름", exact: true })`로 찾아진다. 찾아지지 않으면(시험 도구나 브라우저가 대체 글을 무시) CSS의 `::after` 규칙 둘을 지우고 대신 라벨 글 뒤에 `<span className="req" aria-hidden="true">*</span>`를 넣는다(`.req { grid-row: 1; grid-column: 2; justify-self: start; color: var(--c-danger); }`, 나머지 두 규칙은 그대로).
- `aria-required="true"`를 더할 곳(지금 `data-required`만 있다): `analytics/ComparisonPage.tsx:256`, `templates/TemplatesPage.tsx:79`, `permissions/PermissionsPage.tsx:144`, `measurements/MeasurementTemplatesPanel.tsx:123·184`, `daily-notes/NoteCard.tsx:244·247`.
- 필수인데 지금 표시가 하나도 없어 `aria-required="true"`를 새로 달 곳: `feedback/ConfirmDialog.tsx:47`(사유 칸 — 사유가 있는 확인 창 전부), `reviews/SubmitDialog.tsx:48`(검토자 선택), 배합표 화면의 표 단위(4.4), 표 창의 `배합표 이름`·`표 약어`(4.2).
- 이미 `required`가 있어 저절로 `*`가 붙는 곳: 로그인·암호 재설정의 칸, `projects/ProjectsPage.tsx:104·111·114·228·233`, `catalog/CatalogPage.tsx:45`(`opt_`로 시작하지 않는 칸), `experiments/ExperimentsPanel.tsx:86·91`, `permissions/PermissionsPage.tsx:198·199`.
- 붙이지 않는 곳 **(가정)**: 칸 하나에 글을 넣고 바로 누르는 입력(의견 입력, `붙여넣을 표`, `배합번호 입력`, 검색 칸, 이니셜 저장). 열 추가 창의 `원료 검색`·`열 이름`(둘 중 하나만 채운다).
- `(필수)`·`(선택)` 글자를 지울 곳(넷): `FormulationTablePage.tsx:188` `역할(선택)` → `역할`, 같은 파일 257줄 `일련번호 직접 입력(선택)`(칸째 삭제), `experiments/ExperimentsPanel.tsx:92` `제목(선택)` → `제목`, 같은 파일 93줄 `이전 실험에서 불러오기(선택)` → `이전 실험에서 불러오기`.

## 4. 작업 단위별 바꿀 내용

### 4.1 T47-d 배합표 화면의 뼈대

`FormulationTablePage.tsx`의 끝난 모습:

```
main.page
├─ PageHead  title="배합표 정리하기"
├─ section.panel[data-step="프로젝트·배합표 고르기"]
│   └─ div.field-row   프로젝트 select · 배합표 select · `배합표 추가` · `배합표 복사` · `이름·역할 수정`
├─ section.panel[aria-label="배합 구성"][data-step="배합 구성"]
│   ├─ div.panel-head   h2 `배합 구성`  +  주요 `저장`(표의 `저장`, 오른쪽 끝)      ← 쓸 수 있는 사람에게만
│   ├─ div.field-row
│   │    └─ div.field   label `단위` select  +  p.field-msg
│   ├─ p (소유자가 아닌 Author에게: `이 배합표는 {이름}만 작성할 수 있어요. 복사해서 쓰세요.`)
│   ├─ table[aria-label="배합표"]
│   │    thead: (선택) · 배합번호 · 열들 · 비고 · 버전 · th(보조 작은 버튼 `열 추가`)
│   │    tbody: 저장된 행들 → 새 행들
│   └─ div.actions      보조 `행 추가`
├─ section.panel[data-step="기존 시트 붙여넣기"]   h2 `기존 시트 붙여넣기` + Hint
└─ 표 창 · 열 추가 창 · 버리기 확인 창 (열 때만 그린다)
```

- `저장`은 `className="primary"`의 `LoadingButton`. 이 화면의 주요 버튼은 이것 하나다 — 붙여넣기의 `등록`은 `primary`를 떼어 보조 버튼으로 바꾼다(D-66, `screen-consistency.spec.ts`가 `main` 안의 주요 버튼을 1개 이하로 본다).
- `행 추가`·`열 추가`·`저장`·`수정`·`복사`는 지금의 `writable`(Author이면서 표 소유자)일 때만 그린다.

### 4.2 T47-d 표 창(D-65) — `배합표 추가`·`배합표 복사`·`이름·역할 수정`

- `TableSwitcher`의 인라인 양식(185~193줄)과 `data-step="새 배합표"`를 지운다. 세 버튼은 늘 같은 자리에 있다(양식이 열려도 숨기지 않는다).
- 버튼을 누르면 `features/feedback/Wizard.tsx`를 **단계 하나**로 그린다(확인함: 단계가 하나면 `이전`·`다음` 없이 `취소`와 끝내기 버튼만 그리고, 첫 입력칸에 포커스를 준다. `Wizard.tsx`는 고치지 않는다).

| 버튼 | `title` = 단계 `name` | `finishLabel` | 칸 | 처음 값 |
|---|---|---|---|---|
| `배합표 추가` | `배합표 추가` | `만들기` | `배합표 이름`·`역할`·`표 약어` | 모두 빈 값 |
| `배합표 복사` | `배합표 복사` | `만들기` | `배합표 이름`·`역할`·`표 약어` | 이름 `{지금 표 이름} 복사`, 역할 = 지금 표, 약어 빈 값 |
| `이름·역할 수정` | `이름·역할 수정` | `저장` | `배합표 이름`·`역할` | 지금 표의 값 |

- 칸: `배합표 이름`(`aria-required="true"`, `maxLength` 200), `역할`(`maxLength` 50, `placeholder="상도·하도"`, 표시 없음), `표 약어`(`aria-required="true"`, `maxLength` 10, `placeholder="영문·숫자 10자 이내"`). 칸마다 아래에 안내 자리(3.2).
- 단계의 `ready`: 이름이 비어 있지 않고, 약어 칸이 있으면 약어도 비어 있지 않다.
- 끝내기: 지금과 같은 호출(`createTable`·`copyTable`·`updateTable`, 요청키는 `useSubmitKey`). 성공하면 창을 닫고 그 표로 전환한다(지금 그대로).
- 실패: 422·400이고 `fields`에 `name`·`role`·`code`가 있으면 창을 연 채 그 칸의 안내 자리에 `fields`의 글을 쓰고 `aria-invalid="true"`. 그 밖의 오류는 창을 닫고 `showError(e)`(오류 배너).

### 4.3 T47-d 새 행·표의 `저장`·잠금(D-62·D-63·D-64)

**새 행**

1. `행 추가`를 누르면 `tbody` 맨 아래에 새 행이 하나 생긴다. 서버 호출은 없다. `(새 행)`이 늘 있던 마지막 빈 행(`NewRow`)과 값을 넣고 떠나면 저장하던 동작(blur·Enter)은 지운다.
2. 새 행의 배합번호 칸(`th[scope="row"]`): 번호 앞글자(글자 그대로, 표 응답의 `number_prefix`) + 일련번호 입력칸(`inputMode="numeric"`, `size` = `serial_width + 1`, `aria-label="새 행 {n} 일련번호"`). `{n}`은 새 행끼리의 순서(1부터)다.
3. 일련번호의 처음 값: 새 행이 하나도 없을 때 더한 행은 표 응답의 `next_serial`, 그 밖에는 **바로 위 새 행의 지금 값 + 1**. 값은 숫자만 보인다(`1`, 책임자 요청 "첫 행이면 1" 그대로 — O-89 해소). 0 채우기는 서버가 저장할 때 한다. 사용자는 0을 붙이든 말든 숫자를 넣을 수 있고 서버에는 정수로 보낸다. 위 행의 값을 나중에 고쳐도 이미 만든 아래 행의 값은 따라 바뀌지 않는다 **(가정)**.
4. 값 칸·비고 칸의 이름: `새 행 {n} {열 이름}`, `새 행 {n} 비고`. 버전 칸은 `—`. 마지막 칸에는 작은 버튼 `취소`(`aria-label="새 행 {n} 취소"`, 그 새 행을 지운다)와 그 행의 오류 글(`p.field-error[role="alert"]`).
5. 분할 화면의 선택 칸은 새 행에서 비어 있다(지금 `NewRow`와 같다).

**표의 `저장`** — 새 행이 하나 이상일 때만 켜진다(O-87). 누르면 새 행을 **위에서부터 하나씩 차례로**(동시에 보내지 않는다 — 서버의 발급 순서가 표의 행 순서다) 처리한다:

1. 보내기 전 검사: 일련번호가 `^\d+$`가 아니거나 1보다 작으면 `1 이상의 정수를 입력하세요.`, 같은 번호(번호 앞글자 + 0 채운 일련번호)가 저장된 행이나 위쪽 새 행에 있으면 `이미 쓰인 일련번호예요.` — 그 행은 보내지 않고 남긴다.
2. 요청: 6.2의 `POST {표}/rows`. 값 칸과 비고가 모두 비어 있으면 본문은 `{ "serial": n }`(번호만 있는 행, O-90), 아니면 `{ "serial": n, "cells": {…}, "remark": "…" }`. 요청키는 새 행마다 하나이고, 그 행의 값이 바뀔 때마다 새로 만든다(응답을 못 받고 그대로 다시 보낼 때만 같은 키가 간다).
3. 성공하면 그 새 행을 지운다.
4. 422·400이고 `fields`가 있으면 그 행을 남기고 `Object.values(fields).join(" ")`를 그 행의 오류 글로 쓴다. `fields`의 키가 `serial`·`code`면 일련번호 칸에, `cells.{열 id}`면 그 칸에 `aria-invalid="true"`. 다음 행으로 넘어간다.
5. 그 밖의 오류(권한·충돌·연결 끊김)는 `showError(e)`(오류 배너)로 알리고 **남은 행을 보내지 않고 멈춘다**. 남은 새 행은 그대로다.
6. 끝나면 표를 한 번 다시 읽고(지금의 `load()`), 아래 안내 문단(`p[role="status"]`)에 `{저장한 수}개 행을 저장했어요.`, 남은 행이 있으면 뒤에 ` 저장하지 못한 행 {남은 수}개.`를 쓴다. 저장한 수가 0이면 안내를 쓰지 않는다.
7. 새 행의 상태는 `TableGrid`(표 id로 `key`가 걸려 있다)에 두어, 표를 다시 읽어도(열 추가·표 단위 변경·행 복사) 사라지지 않게 한다. 표를 다시 읽을 때마다 1번의 중복 검사를 다시 해 겹치는 새 행에 오류 글을 보인다.

**저장된 행**

1. 값 칸과 비고 칸은 `readOnly`다(이름 `{번호} {열 이름}`·`{번호} 비고`는 지금 그대로). 행(`tr`)에 `className="locked"`.
2. 마지막 칸: 작은 버튼 `수정`(`aria-label="{번호} 수정"`) + 지금의 `{번호} 복사` 아이콘 버튼.
3. `수정`을 누르면 그 행만 풀린다(`readOnly` 해제, `locked` 제거). 마지막 칸은 작은 버튼 `저장`(`aria-label="{번호} 저장"`, `LoadingButton`, 값이 달라졌을 때만 켜짐)과 `취소`(`aria-label="{번호} 취소"`, 값을 되돌리고 다시 잠근다)로 바뀌고, `복사`는 비활성이다.
4. 행의 `저장`: 지금의 `saveRow`(6.3) 그대로 → 새 버전. 성공하면 다시 잠기고 안내 문단에 `{번호} 저장했어요.`. 배합번호 칸은 어느 상태에서도 글자다(바뀌지 않는다).
5. 번호만 있는 행(버전 `—`)도 `수정`으로 값을 넣으면 버전 1이 된다(`expected_version_no: null`, 지금 그대로). `복사`는 지금처럼 비활성이다.
6. 잠긴 모양(`styles.css`): `tr.locked input { border-color: transparent; background: none; }` — 글자처럼 보이고, 풀리면 입력칸 테두리가 나타난다. 칸 너비·여백은 두 상태가 같다(풀 때 표가 흔들리지 않는다).

**저장하지 않은 입력을 잃지 않게 (가정)**: 새 행이 있거나 수정 중인 행이 있는 동안 ① `useTab()?.setDirty(true)`(없으면 `false`) — 탭 새로 고침이 지금의 확인 창을 띄운다 ② 프로젝트나 배합표를 바꾸려 하면 `ConfirmDialog`: `title="저장하지 않은 행 {N}개를 버릴까요?"`, `confirmLabel="버리기"`. `취소`면 선택이 그대로다.

### 4.4 T47-d 표 단위(D-66)

- 115~121줄의 버튼 둘을 다음으로 바꾼다(안내 자리가 있으므로 `.field`로 감싼다, 3.2):

  ```tsx
  <div className="field-row">
    <div className="field">
      <label>단위 <select aria-required="true" aria-invalid={…} aria-describedby={msgId} …>…</select></label>
      <p id={msgId} className="field-msg" aria-live="polite">{…}</p>
    </div>
  </div>
  ```

- 선택지: 표 단위가 없을 때만 맨 앞에 `<option value="" disabled>선택</option>`, 그리고 `%`, `g`. 고르면 지금처럼 `setUnit(table, u)`(6.4). 쓸 수 없는 사람에게는 `disabled`.
- **표 단위가 없는 표**(`table.unit === ""`)를 쓸 수 있는 사람이 열면: `행 추가`·`열 추가`·붙여넣기의 `등록`이 비활성이고, 단위 선택칸은 `aria-invalid="true"`, 그 안내 자리에 `단위를 먼저 고르세요.`. 표 단위를 고르면 셋이 켜지고 안내가 사라진다. 쓸 수 없는 사람에게는 안내를 보이지 않는다. `NewRow`의 `단위(% / g)를 먼저 고르세요` 글(355줄)은 지운다.
- **붙여넣기 구역**: `붙여넣기 단위` 버튼 묶음(393~395줄)과 상태 `unit`을 지운다. 등록 요청의 `unit`은 늘 `table.unit`이다.

### 4.5 T47-d 열 추가 창·붙여넣기 안내(D-65)

- 표 아래 줄의 `MaterialCombobox`·`원료가 아닌 열 이름`·`종류`·`열 (+)`(262~275줄)를 지운다. 표 머리의 마지막 `<th>`(237줄)에 작은 보조 버튼 `열 추가`를 둔다.
- `열 추가`를 누르면 `Wizard` 단계 하나: `title` = 단계 `name` = `열 추가`, `finishLabel="추가"`. 본문의 칸은 위에서부터:
  1. `MaterialCombobox`(라벨 `원료 검색`) — 4.6의 새 모양. 고르면 입력칸에 `{이름} · {코드}`가 남는다.
  2. `<label>열 이름 <input maxLength={100} /></label>` + 안내 자리
  3. `<label>단위 <select>`: 선택지 둘 — 표 단위(`%` 또는 `g`, 값 `NUMBER`)와 `텍스트`(값 `TEXT`). 처음 값은 표 단위.
- **원료와 열 이름은 둘 중 하나만**: 원료를 고르면 `열 이름` 칸은 값이 비워지고 비활성, `단위`는 표 단위로 고정되고 비활성(원료 열은 늘 숫자다). `열 이름`에 글자가 있으면 `원료 검색` 칸은 검색어가 비워지고 비활성. 한쪽을 지우면 다른 쪽이 다시 켜진다.
- 단계의 `ready`: 원료를 골랐거나 `열 이름`이 비어 있지 않다.
- `추가`: 원료면 `addColumn(table, { material_id })`, 아니면 `addColumn(table, { name, kind })`(6.5). 성공하면 창을 닫고 표를 다시 읽는다. 422·400의 `fields.material_id`는 `원료 검색`의 안내 자리에, `fields.name`은 `열 이름`의 안내 자리에 쓰고 그 칸에 `aria-invalid="true"`. 그 밖의 오류는 창을 닫고 `showError(e)`.
- 표 머리는 지금 그대로다: 숫자 열은 `{이름} ({표 단위})`, 텍스트 열은 `{이름}`.
- **붙여넣기 안내**: 390줄의 `small.caption`을 지우고 `<h2>기존 시트 붙여넣기 <Hint kind="help" text={…} /></h2>`. 글은 줄바꿈 하나로 나눈 두 문장이다:

  ```
  엑셀에서 첫 행(열 이름)부터 표를 복사해 붙여넣으세요.
  숫자 열의 '-'과 빈 칸은 0으로, '16.449 (건조 30분)' 같이 괄호 안에 있는 내용은 비고에 들어가요.
  ```

### 4.6 T47-e 검색 칸의 일치 없음 안내와 바로가기(D-67·D-68)

콤보박스 넷에 같은 규칙을 쓴다.

1. 제안 목록 안의 `<li>일치하는 …</li>`를 지운다. 목록(`ul[role="listbox"]`)은 일치하는 것이 하나 이상일 때만 보인다(`hidden={!show || found.length === 0}`, `aria-expanded`도 같은 값).
2. `.combo` 안, 목록 다음에 안내 자리를 둔다. **일치 없음** = 검색어가 비어 있지 않고, 그 검색어의 검색이 끝났고, 결과가 0건. 이 상태는 목록의 열림·입력칸의 포커스와 상관없이 **검색어가 바뀔 때까지 남는다**(포커스를 잃어도 지우지 않는다).
3. 일치 없음이면 입력칸에 `aria-invalid="true"`(빨간 테두리는 86줄의 기존 규칙), `aria-describedby`는 안내 자리의 id.

| 파일 | 안내 글 |
|---|---|
| `formulation-table/MaterialCombobox.tsx` | `일치하는 원료가 없어요. 실험·원료 화면에서 등록하세요.` + 바로가기 아이콘 |
| `experiments/ExperimentCombobox.tsx` | `일치하는 실험이 없어요.` |
| `experiments/FormulationEntry.tsx`, `analytics/ComparisonPage.tsx` | `일치하는 배합이 없어요.` |

**`MaterialCombobox`의 새 모양**

```tsx
export function MaterialCombobox(props: { taken: string[]; disabled?: boolean; onPick: (m: Material | null) => void; onLeave?: () => void })
```

- 고르면 `onPick(m)`을 부르고 입력칸에 `{이름} · {코드}`를 남긴다. 글자를 고치면 `onPick(null)`(`ExperimentCombobox`와 같은 방식).
- 목록의 `inline` 클래스를 뗀다(다른 콤보박스처럼 입력칸 아래에 뜬다). `styles.css` 621줄의 `.combo-list.inline` 규칙은 쓰는 곳이 없어지므로 지운다.
- 안내 자리: `<p className="field-msg action"><span id={msgId} aria-live="polite">{글}</span>{일치 없음 && 바로가기}</p>`.
- **바로가기**: `<IconButton label="실험·원료로 이동" href="#/catalog" icon={<LauncherIcon id="open" />} onClick={props.onLeave} />`. 링크의 기본 동작이 주소를 `#/catalog`로 바꾸고, 2.4의 동작이 `실험·원료` 탭을 열거나(없을 때) 그 탭으로 옮긴다(있을 때). 다른 코드는 필요 없다.
- 열 추가 창은 `onLeave`에서 **창을 걷어낸다**(창을 그리는 상태를 끈다). 모달을 연 채 탭을 옮기면 숨은 탭의 `<dialog>`가 문서에서 떨어졌다 다시 붙으면서 모달이 아닌 채로 열려 보인다.

**프로젝트 코드**(`projects/ProjectsPage.tsx` 117줄): `{codeBad && <p …>}`를 늘 그리는 `<p id="project-code-error" className="field-msg" aria-live="polite">{codeBad ? "영문 대문자와 숫자만 쓸 수 있어요." : ""}</p>`로 바꾸고, 입력칸의 `aria-describedby`를 늘 `project-code-error`로 둔다(세로 양식 `.stack` 안이라 흐름 안의 줄이다).

### 4.7 T47-f 알림 팝오버(D-69)

**공용 조각** — 새 파일 `features/notifications/NotificationLine.tsx`. `NotificationsPage.tsx`에서 다음을 옮긴다: `Item` 타입, `KIND`, `TIME`, `NOTIFICATIONS_CHANGED`, 알림 글을 만드는 식(77~79줄), 바로가기 주소·이름을 정하는 식(81~84줄), 그리고 줄의 공통 부분을 그리는 컴포넌트:

```tsx
/** 알림 한 줄의 공통 부분(li 안에 넣는다): 체크박스 라벨 → 시각 → children → 바로가기 아이콘 */
export function NotificationLine(props: { n: Item; busy: boolean; onRead: () => void; children?: ReactNode })
```

- 그리는 것은 지금 알림 화면의 줄과 같다: `label.check-label`(체크박스 `aria-label="{알림 글} 읽음"`, `checked={n.read}`, `disabled={n.read || busy}` + `span.check-text`), `<time dateTime>`(`YYYY-MM-DD HH:mm`, 서울 시각), `children`, 바로가기 `IconButton`(갈 수 있을 때만).
- `NotificationsPage.tsx`는 이 컴포넌트를 쓰고 `children`으로 상태 배지를 넘긴다. `ResetRequest`는 지금처럼 그 뒤에 둔다. 알림 화면의 모양·시험은 달라지지 않아야 한다.
- `KIND`·`NOTIFICATIONS_CHANGED`를 가져다 쓰는 `home/RecentNotifications.tsx`·`main.tsx`의 import 경로를 새 파일로 바꾼다.

**팝오버** — 새 파일 `features/nav/NotificationBell.tsx`. `TopBar.tsx` 33~35줄을 `<NotificationBell hash={hash} badge={badge} />`로 바꾼다.

```
span[data-menu].all-screens-anchor
├─ IconButton  label="알림"  expanded={open}  controls="notification-popover"  describedBy={배지 id}  (자식: UnreadBadge)
└─ div#notification-popover.notification-popover[role="group"][aria-label="안 읽은 알림"]     ← 열렸을 때만
    ├─ ul.check-list
    │   └─ li   NotificationLine (children 없음)
    ├─ p  `안 읽은 알림이 없어요.`                    ← 0건일 때(목록 대신)
    └─ div.notification-popover-foot   a.button[href="#/notifications"] `자세히 보기`
```

1. `알림` 아이콘은 링크가 아니라 버튼이다. 누르면 팝오버가 열리고 닫힌다. 화면은 옮기지 않는다. 알림 화면에 있을 때의 `aria-current` 표시는 없어진다 **(가정)**.
2. 열 때마다 `GET /notifications`(6.6)를 읽어 `read`가 거짓인 것만, 서버가 준 순서(최신순)로 **앞에서 10건**까지 보인다 **(가정: 10건)**. 읽는 데 실패하면 `showError(e)`.
3. 줄의 체크박스를 체크하면 `POST /notifications/read` `{ "ids": [id] }`(알림 화면과 같은 호출, 요청 중에는 그 체크박스 비활성). 성공하면 그 줄을 목록에서 빼고 `window.dispatchEvent(new CustomEvent(NOTIFICATIONS_CHANGED, { detail: "popover" }))`. 실패하면 `showError(e)`이고 줄은 남는다.
4. 상단 줄의 안 읽은 수 배지는 `main.tsx`가 이미 이 이벤트를 듣고 다시 읽는다(고칠 것 없음). 알림 화면(`NotificationsPage.tsx`)은 이 이벤트의 `detail`이 `"popover"`일 때만 목록을 다시 읽는다(서버 요청만, 이벤트를 다시 내지 않는다 — 자기가 낸 이벤트에는 반응하지 않는다).
5. 닫는 길은 `AllScreensPopover`와 같다: Esc(`알림` 버튼으로 포커스 복귀), `[data-menu]` 밖을 누름, 포커스가 밖으로 나감, 화면 주소가 바뀜, 팝오버 안의 링크(바로가기·`자세히 보기`)를 누름.
6. 줄은 두 줄이다: 첫 줄 체크박스 + 알림 글, 둘째 줄 날짜·시각(알림 글의 왼쪽에 맞춘다), 바로가기 아이콘은 줄의 오른쪽 끝(두 줄에 걸쳐 가운데). `자세히 보기`는 팝오버의 오른쪽 아래.
7. `styles.css` 맨 끝에 더할 것(면의 모양은 `.all-screens`와 같다. 18px은 체크박스 폭으로, 83줄이 이미 쓰는 값이다):

```css
/* 알림 팝오버: 머리줄 아래 오른쪽에 붙는 면. 그림자 대신 1px 테두리 */
.notification-popover { position: absolute; top: 100%; right: var(--space-xl); width: min(100vw - 32px, 560px); max-height: 80vh; overflow-y: auto; padding: var(--space-lg); background: var(--c-bg); border: 1px solid var(--c-control); border-radius: 0 0 var(--radius) var(--radius); }
@media (prefers-reduced-motion: no-preference) { .notification-popover { transform-origin: top right; animation: zoom-in 150ms ease-out; } }
@media (max-width: 640px) { .notification-popover { left: 0; right: 0; width: auto; } }
.notification-popover .check-list > li { display: grid; grid-template-columns: 1fr auto; align-items: center; column-gap: var(--space-md); }
.notification-popover .check-list time { grid-column: 1; padding-left: calc(18px + var(--space-sm)); }
.notification-popover .check-list .icon-button { grid-column: 2; grid-row: 1 / span 2; }
.notification-popover-foot { display: flex; justify-content: flex-end; margin-top: var(--space-md); }
```

### 4.8 T47-g·T47-b 말투(D-71)

5장의 규칙으로 바꾼다. 프론트엔드는 `frontend/src/**`, 백엔드는 `backend/apps/**`.

### 4.9 T47-c 공통 부품

3장의 셋(`Hint`의 `kind`, `.field-msg`, 필수 표시 CSS)과 `(필수)`·`(선택)` 삭제, `aria-required` 달기.

## 5. 말투 규칙(D-71)

**바꾸는 것**: 사용자가 화면에서 읽는 문장 전부.

- 프론트엔드: JSX 글, `placeholder`·`aria-label`·`title`·`data-coach`, `Hint`의 `text`, `snackbar`·`banner`·`celebrate`·`flash`에 넘기는 글, `window.confirm`의 글, `api/client.ts`의 기본 오류 글. 지금 `니다`로 끝나는 문장은 약 200곳(52개 파일)이다.
- 백엔드: API 응답의 오류 `message`와 `fields` 값이 되는 글 — `core/errors.py`의 기본 글, `DomainError`·`ValidationFailedError`·`StateConflictError`·`PermissionDeniedError`·`NotFoundError` 등에 넘기는 글, `operations/middleware.py`의 점검 안내, 붙여넣기 미리보기 행의 `error` 글, 그 밖에 응답 본문에 실리는 문장. 약 200곳(`backend/apps`).

**바꾸지 않는 것**: 주석·docstring, 마이그레이션 파일, 모델의 `help_text`·`verbose_name`(마이그레이션이 생긴다), 내보내기 파일에 들어가는 글(`exports/packager.py`의 `notice` 등), 복사해 나가는 보고서 본문, 감사기록에 남는 글(`before_ref`·`after_ref`)과 알림의 `subject`, 감사기록·오류의 코드(`VALIDATION_FAILED` 등), `seed_synthetic.py`의 합성 자료, 버튼·제목·라벨 같은 명사형 글, 이미 `~하세요`·`~할까요?`·`~해요`로 끝나는 문장, 설계 문서.

**규칙**: 문장의 **맨 끝 서술어만** 바꾼다. 문장 가운데의 말(`만료되었거나`, `~하고`)은 그대로 둔다. 마침표·콜론·괄호 같은 뒤따르는 부호와 `{값}`은 그대로 둔다.

| 지금 끝말 | 바꾼 끝말 | 예 |
|---|---|---|
| `~했습니다` · `~하였습니다` | `~했어요` | `저장했습니다.` → `저장했어요.` |
| `~었습니다` · `~았습니다` | `~었어요` · `~았어요` | `옮겼습니다` → `옮겼어요`, `못했습니다.` → `못했어요.`, `빠졌습니다.` → `빠졌어요.` |
| `~되었습니다` · `~됐습니다` | `~됐어요` | `저장되었습니다` → `저장됐어요`, `백업할 때가 됐습니다` → `백업할 때가 됐어요` |
| `~없습니다` · `~있습니다` | `~없어요` · `~있어요` | `권한이 없습니다.` → `권한이 없어요.`, `볼 수 있습니다` → `볼 수 있어요` |
| `~않습니다` | `~않아요` | `올바르지 않습니다.` → `올바르지 않아요.` |
| `~입니다`(앞말에 받침 없음) | `~예요` | `50자 이내입니다.` → `50자 이내예요.`, `없는 배합번호입니다.` → `없는 배합번호예요.` |
| `~입니다`(앞말에 받침 있음) | `~이에요` | `열 수 없는 화면입니다.` → `열 수 없는 화면이에요.`, `점검(백업) 중입니다.` → `점검(백업) 중이에요.` |
| `~아닙니다` | `~아니에요` | |
| `~합니다` | `~해요` | `필요합니다.` → `필요해요.`, `시작합니다.` → `시작해요.` |
| `~됩니다` | `~돼요` | `표시됩니다.` → `표시돼요.`, `개정본 지정은 보고서 하나일 때만 됩니다.` → `…때만 돼요.` |
| 그 밖의 `~ㅂ니다`·`~습니다` | 해요체(`~아요/어요`) | `봅니다` → `봐요`, `남습니다` → `남아요`, `넣습니다` → `넣어요`, `찾습니다` → `찾아요`, `씁니다` → `써요`, `모입니다` → `모여요`, `빠집니다` → `빠져요`, `넘깁니다` → `넘겨요`, `고릅니다` → `골라요`, `맡습니다` → `맡아요`, `들어갑니다` → `들어가요`, `붙습니다` → `붙어요`, `셉니다` → `세어요` |
| `~하십시오` · `~십시오` | `~하세요` · `~세요` | |

**두 사람이 같은 글을 만들어야 하는 문장**(서버가 만들고 e2e가 글자로 확인한다 — 백엔드 개발자는 정확히 이 글로 바꾸고, 프론트엔드 개발자는 e2e의 기대 글을 이 글로 바꾼다):

| 서버 파일 | 바꾼 글 | 확인하는 e2e |
|---|---|---|
| `catalog/experiments.py:348` | `없는 배합번호예요.` | `experiment-page.spec.ts:56` |
| `catalog/experiments.py:496` | `한 행의 한 칸에는 배합 하나만 넣어요.` | `formulation-drop.spec.ts:148` |
| `catalog/results.py:160` | `값이 들어 있는 열은 뺄 수 없어요: {열 이름들}` | `experiment-results.spec.ts:91` |
| `measurements/services.py:30` | `같은 이름과 단위의 항목이 이미 있어요: {이름} ({단위})` | `measurement-templates.spec.ts:20` |
| `core/errors.py:33·68` | `대상을 찾을 수 없어요.` | `experiment-page.spec.ts:101`(`찾을 수 없어요`) |
| `core/errors.py:45` | `링크가 만료되었거나 이미 사용됐어요.` | `password-reset.spec.ts:34` |
| `catalog/numbering.py:49` | `이미 쓰인 일련번호예요.` | 새 시험 AT-192 |
| `catalog/numbering.py:98` | `이미 있는 배합번호예요: {번호}` | — |
| `imports/table.py:491` | `다른 사람이 먼저 이 배합을 고쳤어요. 최신 값을 확인하세요.` | — |

이 표에 없는 서버 문장을 e2e가 확인하다 어긋나면 마무리 단위(T47-h)에서 규칙표대로 맞춘다.

**자동 검사**(각자 자기 쪽에 넣는다, AT-199·AT-200): 소스의 문자열에 `습니다`·`입니다`·`합니다`·`됩니다`·`십시오`가 남아 있으면 실패하는 시험. 주석·docstring과 위 "바꾸지 않는 것"의 파일은 뺀다.

## 6. 데이터 모델과 API 계약

데이터 모델 변경은 없다(테이블·열·마이그레이션 없음).

공통: 경로 앞은 `/api/v1`, 성공 본문은 `{ "data": …, "meta": {} }`, 오류 본문은 `{ "error": { "code": string, "message": string, "fields": object, "request_id": string } }`. 변경 요청에는 `X-CSRFToken` 헤더가 필요하다(없거나 틀리면 403 `CSRF_FAILED`). 로그인하지 않았으면 403 `AUTHENTICATION_REQUIRED`. 아래에서 `{표}`는 `/formulation-tables/{table_id}`이고, 같은 끝점이 `/projects/{project_id}/formulation-table`(그 프로젝트의 첫 표) 아래에도 있다. **이 장에서 바뀌는 것은 6.1의 새 필드 셋, 6.5의 문장 하나, 오류 문장의 말투뿐이다.** 나머지는 지금 계약을 옮겨 적은 것이다.

### 6.1 `GET {표}` — 새 필드 셋(D-63)

200, `data`:

| 필드 | 타입 | 뜻 |
|---|---|---|
| `table_id` | string(UUID) 또는 null | 프로젝트에 표가 하나도 없으면 null |
| `project_id`, `project_code` | string | |
| `name`, `role` | string | |
| `code` | string 또는 null | 표 약어. 옛 표는 null |
| `owner` | `{ id: string, display_name: string }` 또는 null | null이면 Author 누구나 쓴다 |
| `position` | number | |
| `format` | string | `HASH`·`F`·`PROJECT_SERIAL` |
| `unit` | string | `%`·`g` 또는 `""`(아직 정하지 않음) |
| `columns` | `{ id: string, name: string, kind: "NUMBER" \| "TEXT", material_id: string \| null }[]` | |
| `rows` | `{ formulation_id: string, code: string, version_id: string \| null, version_no: number \| null, cells: { [열 id]: string }, remark: string, unit: string }[]` | 발급 순 |
| **`number_prefix`** | string | **새 필드.** 이 표에서 새로 발급되는 배합번호의 번호 앞글자. 표 약어가 있는 표 `"{project_code}-{code}-"`, 옛 표는 프로젝트 형식에 따라 `"{project_code}-"`(`PROJECT_SERIAL`) · `"# "`(`HASH`) · `"F"`(`F`) |
| **`next_serial`** | number(1 이상의 정수) | **새 필드.** 지금 `serial` 없이 `POST {표}/rows`를 보내면 발급될 일련번호 |
| **`serial_width`** | number | **새 필드.** 일련번호를 0으로 채우는 자릿수. 배합번호 = `number_prefix` + 일련번호를 이 자릿수로 0 채운 글자 |

- 표가 없을 때(`table_id` null): `number_prefix: ""`, `next_serial: 1`, `serial_width: 3`.
- 오류: 404 `RESOURCE_NOT_FOUND`(없는 표·프로젝트), 403 `PERMISSION_DENIED`.

### 6.2 `POST {표}/rows` — 행 만들기(바뀌지 않음, 새 행 저장이 쓴다)

| 항목 | 내용 |
|---|---|
| 권한 | Author이면서 표 소유자(소유자 없는 옛 표는 Author 누구나) |
| 헤더 | `Idempotency-Key: {UUID}` — 같은 키·같은 본문을 다시 보내면 처음 결과를 돌려준다 |
| 요청 본문 | `{ "serial"?: number, "cells"?: { [열 id]: string }, "remark"?: string }` 또는 `{ "copy_from": string(배합 id) }`. `serial`과 `cells`는 함께 보낼 수 있다. `cells`가 없으면 번호만 있는 행(버전 없음), 있으면 버전 1까지 한 트랜잭션에 만든다. `cells`에 없는 열은 빈 값으로 본다(숫자 열의 빈 값·`-`는 `0`) |
| 성공 | 201, `data: { "formulation_id": string, "id": string, "code": string, "version_id": string \| null, "version_no": number \| null }` |
| 422 `VALIDATION_FAILED` | `fields.serial`: `1 이상의 정수를 입력하세요.` · `이미 쓰인 일련번호예요.` / `fields.code`: `이미 있는 배합번호예요: {번호}` / `fields["cells.{열 id}"]`: `{열 이름}: 숫자를 입력하세요.` / `fields.cells`: 없는 열·형식 오류 / `fields.unit`: `단위(% / g)를 먼저 고르세요.`(숫자 열이 있는데 표 단위가 없고 `cells`를 보냄) / `fields.copy_from` |
| 그 밖 | 403 `PERMISSION_DENIED`, 404 `RESOURCE_NOT_FOUND`, 409 `STATE_CONFLICT`(표가 없음 등), 409 `IDEMPOTENCY_MISMATCH`(같은 키에 다른 본문) |

### 6.3 `PUT /formulation-table/rows/{formulation_id}` — 저장된 행 고치기(바뀌지 않음)

요청 `{ "cells": { [열 id]: string }, "remark": string, "expected_version_no": number | null }` + `Idempotency-Key`. 성공 200, `data: { "version_id": string, "version_no": number }`(값이 최신 버전과 같으면 새 버전을 만들지 않고 최신 버전을 돌려준다). 오류: 409 `STATE_CONFLICT`(`expected_version_no`가 최신과 다름 — `다른 사람이 먼저 이 배합을 고쳤어요. 최신 값을 확인하세요.`), 422(`fields["cells.{열 id}"]`·`fields.cells`·`fields.unit`), 403, 404.

### 6.4 `PUT {표}/unit` — 표 단위(바뀌지 않음)

요청 `{ "unit": "%" | "g" }`. 성공 200, `data: { "unit": string }`. 오류: 422 `fields.unit`(`단위는 % 또는 g 중에서 고르세요.`), 403, 404, 409.

### 6.5 `POST {표}/columns` — 열 추가(문장 하나만 바뀜)

요청 `{ "material_id": string }` 또는 `{ "name": string(1~100자), "kind": "NUMBER" | "TEXT" }` + `Idempotency-Key`. 성공 201, `data: { "id": string, "name": string, "kind": "NUMBER" | "TEXT", "material_id": string | null }`. 오류: 422 `fields.material_id`(둘을 함께 보냄 · `이미 이 배합표에 있는 원료예요: {이름}`), 422 `fields.name`(**바꿀 글**: `열 이름(100자 이내)과 단위를 확인하세요.` — 화면에서 `종류`라는 말이 없어진다), 404(없는 원료), 403.

### 6.6 그대로 쓰는 계약

| 호출 | 요청 | 응답 |
|---|---|---|
| `GET /projects/{project_id}/formulation-tables` | — | 200, `data`: `{ id, name, role, code, position, unit, owner }[]` |
| `POST /projects/{project_id}/formulation-tables` | `{ name, role, code }` + `Idempotency-Key` | 201, 위 항목 하나. 422 `fields.name`·`fields.role`·`fields.code` |
| `PATCH /formulation-tables/{table_id}` | `{ name, role }` | 200, 위 항목 하나. 422 `fields.name`·`fields.role`·`fields.code`(약어는 못 바꾼다) |
| `POST /formulation-tables/{table_id}/copy` | `{ name, role, code }` + `Idempotency-Key` | 201, `data: { table_id }`. 422는 만들기와 같다 |
| `POST {표}/paste-preview` | `{ text: string, number_column: number \| null }` | 200, `data: { number_column, number_column_name, columns, rows: [{ line, code, cells, remark, error }] }` |
| `POST {표}/pastes` | `{ text, unit: "%" \| "g", number_column: number \| null, skip_error_rows: boolean }` + `Idempotency-Key` | 201, `data: { paste_id, created: number, skipped: [{ line, code, error }] }`. 422 `fields.unit`·`fields.text`·`fields.rows` |
| `GET /materials?q={검색어}` | — | 200, `data`: `{ id, code, name, supplier_name, grade, aliases }[]`(최대 20건) |
| `GET /notifications` | — | 200, `data`: 알림 배열(최신순, 최대 100건). 항목의 필드는 T46 명세 5.3과 같다: `id`, `kind`, `created_at`, `read`, `accessible`, `target_type`, `target_id`, `note_id`, `subject`, `title`, `display_number`, `revision_no`, `state`, `group` |
| `POST /notifications/read` | `{ "ids": string[] }` | 200, `data: { "updated": number }`. 남의 알림·없는 id는 조용히 건너뛴다 |
| `GET /notifications/summary` | — | 200, `data: { "unread": number, "show_badge": boolean }` |

## 7. 화면 확인

### 7.1 고쳐야 하는 기존 e2e(`frontend/tests/e2e/`)

| 파일 | 고칠 것 |
|---|---|
| `formulation-page.spec.ts` | 전부 새 흐름으로: 표 창(`getByRole("dialog", { name: "배합표 추가" })`, 라벨 `배합표 이름`·`역할`·`표 약어`), 표 단위는 `getByLabel("단위")`의 `selectOption("g")`, 원료 열은 `열 추가` 창에서, 새 행은 `행 추가` → `새 행 1 아크릴 수지` → 표의 `저장`, 55줄 `행 (+)` → `행 추가` + `저장`, 45·69줄 말투. 새 확인은 AT-192~AT-194 |
| `import-wizard.spec.ts` 22·29·35~39줄 | `붙여넣기 단위` 조작 대신 등록 전에 `단위` 선택칸에서 `g`를 고른다. `행 (+)` → `행 추가` + 표의 `저장`. 행 값 고치기는 `TBL1-A-001 수정` → 값 → `TBL1-A-001 저장`. 말투(`등록했어요`·`저장했어요`) |
| `workspace-tabs.spec.ts` 41~100줄 | 저장되지 않는 칸으로 쓰던 `원료가 아닌 열 이름`을 `붙여넣을 표`로 바꾼다. 67·77·110·149·337·345줄 말투 |
| `home-launcher.spec.ts` 262~306·691줄 | `알림`은 `link`가 아니라 `button`. 누르면 주소가 그대로이고 팝오버가 열린다(`aria-current` 단언 삭제, `aria-expanded`로). 말투 18곳 |
| `notifications.spec.ts` 48줄 | `link` → `button`. 44·63·197줄 말투. 새 확인은 AT-196 |
| `permissions.spec.ts` 113~119줄 | `설명` 버튼 이름을 3.1 분류대로(`PermissionsPage.tsx:82`는 `정보`, 이니셜은 `설명`). 19·33·68줄 말투 |
| `flat-design.spec.ts` 150줄 | 글 `링크를 받아도 권한이 생기지 않아요.`, 그 버튼 이름 `정보` |
| `experiment-page.spec.ts` 78줄 | 콤보박스 이름 `이전 실험에서 불러오기`. 36·56·57·86·101·106·109·129줄 말투 |
| `projects.spec.ts` 99줄 | `영문 대문자와 숫자만 쓸 수 있어요.` |
| `operations.spec.ts` 40줄 | `백업할 때가 됐어요`. 31줄 말투 |
| 말투만 고치는 파일 | `coach-marks`(161·165·176·208·221줄 — `data-coach` 글), `experiment-results`, `exports`, `extraction-preview`, `feedback`, `formulation-drop`, `history`, `login`, `measurement-templates`, `mobile-review`, `note-clipboard`, `note-copy`, `password-reset`, `report-edit-ux`, `report-page`, `report-table-format`, `reports-fab`, `result-comparison`, `review` — 지금 `니다`로 끝나는 기대 글이 29개 파일에 108줄 있다(위 파일 포함) |
| 고치지 않아도 통과해야 하는 파일 | `screen-consistency`(배합표 화면의 주요 버튼 1개 이하·구역 간격), `field-button-align`(한 줄 양식의 아래쪽 선 정렬), `step-sidebar`(323~325줄 `기존 시트 붙여넣기` 단계), `reflow`, `formulation-drop`의 끌기 |

프론트엔드 단위 시험 `src/features/feedback/feedback.test.ts`(4곳)의 기대 글도 말투를 맞춘다.

### 7.2 고쳐야 하는 기존 pytest(`backend/tests/`)

오류 문장을 글자로 확인하는 곳(지금 11개 파일 50줄): `integration/test_comparisons.py`, `test_experiment_results.py`, `test_experiment_links.py`, `test_home_layout.py`, `test_library_without_collections.py`, `test_measurement_items.py`, `test_measurement_templates.py`, `test_projects.py`, `test_reports.py`, `security/test_experiment_permissions.py`, `security/test_permissions.py`.

### 7.3 Aside 점검(화면 단위의 완료 조건, A-135)

새 빌드인지 먼저 확인한 뒤(상단 줄 `알림`을 눌러 팝오버가 열리면 새 빌드다) 1440×900과 375px에서 잰다.

| 작업 단위 | 재는 것 |
|---|---|
| T47-c | `?`와 `i` 아이콘이 24px에서 구분되는지(사람이 본다), `*`가 라벨 글 바로 뒤 4px·위험색인지, 안내 자리의 높이가 안내가 있을 때와 없을 때 같은지 |
| T47-d | 표의 `저장`이 구역 머리 오른쪽 끝·표 위에 있는지, `열 추가`가 `버전` 머리 칸 오른쪽 칸에 있는지, 잠긴 행과 풀린 행의 칸 너비가 같은지, 표 창·열 추가 창의 폭(640px 이하)과 아래 줄 버튼 자리 |
| T47-e | 일치 없음 전후로 콤보박스 아래 요소의 y가 같은지(네 곳), 한 줄 양식에서 입력칸과 옆 버튼의 아래쪽 선이 같은지, 375px에서 안내가 다음 줄의 라벨과 겹치지 않는지 |
| T47-f | 팝오버가 `알림` 아이콘 아래 오른쪽에 붙는지, 줄이 두 줄인지(시각의 왼쪽 = 알림 글의 왼쪽), 바로가기가 오른쪽 끝인지, `자세히 보기`가 오른쪽 아래인지, 375px에서 전체 너비인지 |

## 8. 백엔드 작업

### 8.1 T47-a 번호 안내 필드(D-63)

- `backend/apps/imports/table.py`: `issue_formulation`의 `apply` 안에서 번호를 정하는 부분(548~561줄: 형식·번호 앞글자·기존 번호 목록 고르기 → `next_serial` → 프로젝트 안에 이미 있으면 올리기)을 함수 하나로 뽑는다.

  ```python
  def _next_number(project, tbl, requested=None) -> tuple:
      """(일련번호, 자릿수, 번호 앞글자, 배합번호). issue_formulation의 apply(잠금 안)와 get_table(잠금 없이, 안내용)이 같이 쓴다."""
  ```

  `apply`는 이 함수의 결과를 그대로 쓰고(동작은 달라지지 않는다), `get_table`은 `requested=None`으로 불러 6.1의 세 필드를 채운다. 번호 앞글자는 `render(형식, 앞말, "", 0, 1)`의 마지막 한 글자(`0`)를 뗀 것이다.
- `get_table`의 안내 값은 잠금 없이 읽는 참고 값이다. 실제 발급은 지금처럼 `apply`가 프로젝트 잠금 안에서 다시 계산하고 검사한다.
- `add_column`의 420줄 문장을 6.5의 글로 바꾼다.
- 시험(AT-191): `backend/tests/integration/test_formulation_tables.py`.

### 8.2 T47-b 서버 문장의 말투(D-71)

- `backend/apps/**/*.py`에서 5장의 "바꾸는 것"을 규칙표대로 바꾼다. 5장의 "두 사람이 같은 글을 만들어야 하는 문장" 표는 글자 그대로 맞춘다.
- 7.2의 기대 글을 같은 변경에서 고친다.
- 자동 검사(AT-200): `backend/tests/integration/test_tone.py`(새 파일).

## 9. 모듈 경계, 작업 나누기와 순서

### 9.1 모듈 경계

- **번호 규칙은 서버만 안다**(`apps/catalog/numbering.py`, `apps/imports/table.py`). 화면은 `number_prefix`·`next_serial`·`serial_width`를 받아 보여 주고 `+1`만 한다. 화면의 중복 검사는 편의이고, 서버가 다시 검사한다.
- **새 행의 저장은 화면이 행마다 따로 보낸다**(일괄 끝점 없음). 한 행의 번호·버전 1은 서버가 원자적으로 만든다(규칙 9).
- **모달은 `features/feedback/Wizard.tsx` 하나**를 쓴다. 표 창·열 추가 창을 위한 새 모달 부품을 만들지 않는다. `Wizard.tsx`는 고치지 않는다.
- **알림 줄의 글·시각·바로가기 규칙은 `features/notifications/NotificationLine.tsx` 한 곳**에 둔다. 알림 화면과 알림 팝오버가 같이 쓴다. 팝오버는 읽음 규칙을 모른다(서버의 `read`만 본다).
- **탭 열기는 주소 변경으로만** 한다. 화면이 작업 공간 상태(`features/workspace/`)를 직접 만지지 않는다.
- **안내 자리·필수 표시·툴팁 종류는 `styles.css`와 `features/nav/Hint.tsx`의 공통 규칙**이다. 화면마다 따로 만들지 않는다.

### 9.2 작업 단위와 파일 범위

경로는 `backend/`, `frontend/src/`, `frontend/tests/e2e/` 아래다. **백엔드 개발자는 `backend/**`만, 프론트엔드 개발자는 `frontend/**`만 고친다.** 적지 않은 파일은 건드리지 않는다.

| 작업 단위 | 담당 | 고치는 파일 |
|---|---|---|
| **T47-a 번호 안내 필드** | 백엔드 | `apps/imports/table.py` · 시험: `tests/integration/test_formulation_tables.py` |
| **T47-b 서버 문장 말투** | 백엔드 | `apps/**/*.py`(5장의 제외 대상은 빼고) · 시험: 7.2의 11개 파일, `tests/integration/test_tone.py`(새 파일) |
| **T47-c 공통 부품** | 프론트엔드 | `features/nav/Hint.tsx`, `styles.css`(143줄 `pre-line`, 맨 끝 `.field-msg`·필수 표시), `kind="info"`를 더할 여섯 파일(`analytics/ComparisonPage.tsx`, `experiments/ExperimentDetailPage.tsx`, `daily-notes/NoteCard.tsx`, `permissions/PermissionsPage.tsx`, `history/NoteHistoryPage.tsx`, `history/CommentThread.tsx`), `aria-required`를 달 파일(3.3: `analytics/ComparisonPage.tsx`, `templates/TemplatesPage.tsx`, `permissions/PermissionsPage.tsx`, `measurements/MeasurementTemplatesPanel.tsx`, `daily-notes/NoteCard.tsx`, `feedback/ConfirmDialog.tsx`, `reviews/SubmitDialog.tsx`), `experiments/ExperimentsPanel.tsx`(92·93줄) · 시험: `permissions.spec.ts`, `flat-design.spec.ts`, `experiment-page.spec.ts`(78줄), 새 `tooltip-required.spec.ts`(AT-197·AT-198) |
| **T47-d 배합표 화면** | 프론트엔드 | `features/formulation-table/FormulationTablePage.tsx`, `features/formulation-table/api.ts`(`Table`에 새 필드 셋, `addRow` 본문 타입에 `{ serial: number; cells?: Record<string, string>; remark?: string }`), `styles.css`(맨 끝 `tr.locked`) · 시험: `formulation-page.spec.ts`, `import-wizard.spec.ts`, `workspace-tabs.spec.ts`(41~100줄) |
| **T47-e 검색 칸 안내·바로가기** | 프론트엔드 | `features/formulation-table/MaterialCombobox.tsx`, `features/experiments/ExperimentCombobox.tsx`, `features/experiments/FormulationEntry.tsx`, `features/analytics/ComparisonPage.tsx`(497~512줄), `features/projects/ProjectsPage.tsx`(112~117줄), `styles.css`(621줄 삭제) · 시험: 새 `field-message.spec.ts`(AT-195), `projects.spec.ts` |
| **T47-f 알림 팝오버** | 프론트엔드 | `features/notifications/NotificationLine.tsx`(새 파일), `features/notifications/NotificationsPage.tsx`, `features/nav/NotificationBell.tsx`(새 파일), `features/nav/TopBar.tsx`, `features/home/RecentNotifications.tsx`·`main.tsx`(import 경로), `styles.css`(맨 끝 `.notification-popover`) · 시험: `notifications.spec.ts`, `home-launcher.spec.ts`(262~306·691줄) |
| **T47-g 화면 문장 말투** | 프론트엔드 | `frontend/src/**`의 문자열(5장) · 시험: 7.1의 말투 대상 전부, `features/feedback/feedback.test.ts`, 새 `src/design/tone.test.ts`(AT-199) |
| **T47-h 마무리**(한 사람) | — | 전체 `npm run typecheck && npm run lint && npm run test:unit && npm run test:e2e`, `pytest -q`, Aside 점검 기록 · 문서(이 명세 밖의 파일은 책임 세션이 고친다): 결정 기록·인수 시험(10장), 추적표, 기능 명세 8.7·8.8, `api-and-permissions.md`(6.1), `DESIGN.md`(11장), `CHANGELOG.md`, `CLAUDE.md` 현재 단계 |

## 10. 결정 기록·인수 시험에 붙일 행(초안)

### 10.1 확정 결정 — `| ID | 상태 | 결정 | 영향 |`

| ID | 상태 | 결정 | 영향 |
|---|---|---|---|
| A-145 | 확정(2026-11-20) | **배합표의 새 행은 표 오른쪽 위 `저장` 하나로 한꺼번에 저장하고, 저장된 행은 잠근다.** ① 새 행은 `저장`을 누르기 전까지 화면에만 있다(값을 넣고 칸을 떠나면 저장되던 동작 삭제) ② `일련번호 직접 입력(선택)`을 없애고 새 행의 배합번호 칸에서 일련번호를 고친다. 기본값은 표의 첫 행 1, 그 뒤는 윗행 + 1(A-27 유지) ③ 일부가 실패하면 실패한 행만 새 행으로 남긴다 ④ 저장된 행은 읽기 전용이고 행의 `수정` 버튼으로 풀어 고치면 새 버전이다. 배합번호는 바뀌지 않는다 | 책임자 요청. 기능 명세 8.7·8.8의 "행 (+)"·"마지막 빈 행"이 바뀐다. 구현은 D-62~D-64, 남은 판단은 O-87·O-89·O-90. 반영: T47-a·T47-d, AT-191~AT-193 |
| A-146 | 확정(2026-11-20) | **배합표 화면의 창과 열·단위.** ① `배합표 추가`·`배합표 복사`·`이름·역할 수정`은 모달 창 ② `열 (+)`는 `열 추가`로 이름을 바꿔 표 머리의 `버전` 오른쪽에 두고, 모달에서 원료 검색·열 이름·단위(표 단위 / `텍스트`)를 정한다. `텍스트` 열의 머리에는 `( )`가 없다 ③ `종류` 선택칸을 없애고 `원료가 아닌 열 이름`은 `열 이름`으로 ④ 표 단위는 표마다 하나이고 자리는 그대로이며 버튼 대신 드롭다운이다. 한 번 고르면 같은 표에서 다시 묻지 않는다 ⑤ 붙여넣기 안내 문구를 바꾸고 `h2` 오른쪽 툴팁 아이콘으로 옮긴다 | 책임자 요청. A-23의 "단위는 버튼"을 대체한다. 구현은 D-65·D-66, 남은 판단은 O-88. 반영: T47-d, AT-194 |
| A-147 | 확정(2026-11-20) | **검색에서 일치하는 것이 없으면 입력칸 아래에 미리 비워 둔 자리에 오류로 알리고 입력칸 테두리를 빨갛게 한다.** 다른 화면의 검색 칸과 입력칸 검증 안내에도 공통으로 쓴다. 원료 검색의 안내 오른쪽에는 `실험·원료` 화면을 탭으로 여는(이미 열려 있으면 옮겨 가는) 바로가기 아이콘을 둔다 | 책임자 요청. A-127의 "칸 아래 안내"가 늘 비워 둔 자리로 바뀐다. 구현은 D-67·D-68. 반영: T47-c·T47-e, AT-195, DESIGN.md |
| A-148 | 확정(2026-11-20) | **상단 줄의 알림 아이콘은 팝오버를 연다.** 안 읽은 알림만 보이고, 줄마다 첫 줄에 체크박스와 내용, 둘째 줄에 날짜·시각, 끝에 바로가기 아이콘이 있다. 체크하면 읽음이 되어 목록에서 빠진다. 오른쪽 아래 `자세히 보기`가 알림 화면으로 간다 | 책임자 요청. 알림 아이콘이 화면 이동 링크에서 버튼으로 바뀐다. 구현은 D-69. 반영: T47-f, AT-196, DESIGN.md |
| A-149 | 확정(2026-11-20) | **툴팁 아이콘은 둘로 나눈다.** 사용 방법을 설명하는 툴팁은 `?`, 자리를 아끼려고 덧붙이는 정보는 `i` | 책임자 요청. 분류는 D-70. 반영: T47-c, AT-197, DESIGN.md |
| A-150 | 확정(2026-11-20) | **화면의 문장과 서버가 돌려주는 오류 문장을 부드러운 말투로 바꾼다**(`~입니다`·`~합니다`·`~습니다`·`~십시오` → `~예요/이에요`·`~해요`·`~했어요`·`~하세요`). 설계 문서, 내보내기 파일 안의 글, 감사기록 코드는 빼고 | 책임자 요청. 규칙과 범위는 D-71. 반영: T47-b·T47-g, AT-199·AT-200, DESIGN.md |
| A-151 | 확정(2026-11-20) | **필수 입력칸·선택칸은 라벨 뒤에 빨간 `*`를 붙이고, 선택 칸에는 아무것도 붙이지 않는다.** 라벨의 `(필수)`·`(선택)` 글자는 지운다 | 책임자 요청. 구현은 D-72. 반영: T47-c, AT-198, DESIGN.md |

### 10.2 설계 제안 — `| ID | 제안 | 이유·조정 범위 |`

| ID | 제안 | 이유·조정 범위 |
|---|---|---|
| D-62 | 새 행의 저장(A-145): 일괄 끝점을 만들지 않고 기존 `POST {표}/rows`를 새 행마다 위에서부터 차례로 보낸다(본문에 `serial` + `cells` + `remark`, 행마다 요청키). 입력 오류(422·400 + `fields`)는 그 행만 남기고 다음 행으로, 그 밖의 오류는 배너로 알리고 멈춘다. 보내기 전에 화면이 일련번호 형식과 중복을 먼저 걸러 낸다 | 서버가 이미 `serial`과 `cells`를 한 요청에서 받는다(확인함). 행들이 함께 성공해야 할 이유가 없고 규칙 9가 항목별 독립 처리를 허용한다. 차례로 보내야 발급 순서 = 표의 행 순서가 된다. 조정: 한꺼번에 성공·실패해야 한다면 일괄 끝점을 새로 설계한다 |
| D-63 | 일련번호의 기본값(A-145 ②): 표 응답에 `number_prefix`·`next_serial`·`serial_width`를 더한다. 첫 새 행은 `next_serial`, 그 뒤 새 행은 윗 새 행 + 1. 서버는 번호 계산을 함수 하나(`_next_number`)로 뽑아 발급과 안내가 같이 쓴다 | 번호 형식이 넷이고(새 표·옛 형식 셋) 붙여넣은 옛 번호·건너뛰기 규칙이 있어 화면이 행 글자에서 번호를 다시 읽으면 서버와 어긋난다. 번호 규칙을 서버 한 곳에 둔다 |
| D-64 | 잠금과 수정(A-145 ④): 저장된 행의 칸은 `readOnly` 입력칸(테두리·면 없이 글자처럼), 마지막 칸에 작은 버튼 `수정` + `복사` 아이콘. `수정`을 누르면 그 행의 마지막 칸이 `저장`·`취소`로 바뀐다. 표의 `저장`은 새 행만 저장한다. 새 행이나 수정 중인 행이 있으면 탭 새로 고침·프로젝트·배합표 전환 전에 확인 창을 띄운다 | 입력칸을 남겨 칸 이름으로 값을 읽는 기존 시험과 낭독 이름이 유지된다. 자동 저장이 없어졌으므로 입력을 잃지 않게 막는 장치가 새로 필요하다. 조정: O-87 |
| D-65 | 모달(A-146 ①②): 표 창과 열 추가 창 모두 기존 `Wizard`를 단계 하나로 쓴다(`Wizard.tsx`는 고치지 않는다). 열 추가 창에서 원료와 열 이름은 한쪽을 채우면 다른 쪽이 비활성이 되고, 원료를 고르면 단위는 표 단위로 고정된다. 입력칸 오류는 그 칸의 안내 자리에, 그 밖의 오류는 창을 닫고 배너로 | DESIGN.md가 범용 모달을 새로 만들지 않게 한다. 단계가 하나면 `Wizard`가 `취소`와 끝내기 버튼만 그리는 것을 확인했다. 서버가 원료 열을 늘 숫자로 만들고 둘을 함께 보내면 거부한다 |
| D-66 | 표 단위(A-146 ④): `단위` 선택칸 하나(`선택`·`%`·`g`). 표 단위가 없는 표에서는 `행 추가`·`열 추가`·붙여넣기 `등록`이 비활성이고 선택칸 아래 안내 자리에 `단위를 먼저 고르세요.`. 붙여넣기 구역의 단위 버튼은 없애고 표 단위를 보낸다. 표의 `저장`이 이 화면의 주요 버튼이고 붙여넣기 `등록`은 보조 버튼으로 내린다 | 표 단위를 묻는 곳을 하나로 줄이면 "다시 선택하지 않게"가 저절로 지켜진다. 화면마다 주요 버튼은 하나다(DESIGN.md). 조정: O-88 |
| D-67 | 안내 자리(A-147): CSS 클래스 `.field-msg` 하나 — 늘 그려 두는 높이 24px의 한 줄, 위험색 14px 글. 세로 양식에서는 흐름 안의 줄, 한 줄 양식(`.field-row`)에서는 줄이 아래 여백을 미리 비우고 안내는 입력칸 아래에 띄운다(아래쪽 선 정렬 유지). 적용: 콤보박스 넷, 프로젝트 코드, 표 단위, 표 창, 열 추가 창. 표 칸 안의 오류는 지금의 `.field-error` 그대로. 일치 없음은 검색어가 바뀔 때까지 남는다 | 한 줄 양식 안에서 자리를 흐름에 넣으면 옆 버튼과의 아래쪽 선 정렬(A-125)이 깨진다. 표 칸마다 자리를 비우면 표가 두 배로 높아진다. 포커스를 잃을 때 안내를 지우면 옆의 바로가기를 누를 수 없다 |
| D-68 | 원료 바로가기(A-147): `IconButton`의 링크 형태(`href="#/catalog"`, 이름 `실험·원료로 이동`, 아이콘 `open`). 주소가 바뀌면 작업 공간이 탭을 열거나 옮긴다. 누를 때 열 추가 창을 걷어낸다 | 작업 공간에서 탭을 여는 길은 주소 변경 하나뿐이고 이미 "없으면 열고 있으면 옮긴다"로 동작한다. 모달을 연 채 탭이 숨으면 `<dialog>`가 모달이 아닌 채로 남는다 |
| D-69 | 알림 팝오버(A-148): 새 `NotificationBell`(버튼 + 팝오버), 여닫는 방식은 `AllScreensPopover`와 같다(머리줄 아래 CSS 배치, Esc·밖 누름·포커스 이탈·주소 변경으로 닫힘). 열 때마다 `GET /notifications`를 읽어 안 읽은 것 최신 10건. 줄은 새 공용 컴포넌트 `NotificationLine`(알림 화면과 같이 쓴다). 읽음은 `POST /notifications/read`, 그 뒤 `eln:notifications-changed` 이벤트(`detail: "popover"`)로 배지와 열려 있는 알림 화면을 맞춘다. 팝오버 폭은 `모든 화면` 팝오버와 같은 `min(100vw - 32px, 560px)` | 서버 변경이 없다. 팝오버 문법을 하나로 유지한다. 알림 글·바로가기 규칙이 두 벌이 되지 않는다. 조정: 건수 |
| D-70 | 툴팁 종류(A-149): `Hint`에 `kind`(`help` 기본 = `?`·이름 `설명`, `info` = `i`·이름 `정보`). 분류는 3.1의 표(12곳: `help` 4, `info` 8). 툴팁 글의 줄바꿈을 보이게 한다(`pre-line`) | 기본값이 지금 모양이라 고치는 곳이 `info` 8곳뿐이다. 이름이 달라 낭독기와 시험이 둘을 구분한다. 8·9번은 판단이 갈린다(책임자가 표를 보고 바꾸면 된다) |
| D-71 | 말투(A-150): 5장의 규칙표 — 문장의 맨 끝 서술어만 바꾼다. 범위는 화면 문자열 전부와 API 오류의 `message`·`fields` 값. 주석·마이그레이션·모델 `help_text`·내보내기 내용·감사기록에 남는 글·알림 `subject`·합성 자료는 뺀다. 남은 딱딱한 끝말을 잡는 정적 시험을 양쪽에 둔다 | 서버 문장이 화면에 그대로 보이므로 양쪽을 같이 바꿔야 한 화면에 두 말투가 섞이지 않는다. 저장된 기록과 내보낸 파일은 바뀌면 안 된다(규칙 5). 정적 시험이 없으면 새 문장이 다시 딱딱해진다 |
| D-72 | 필수 표시(A-151): CSS만으로 — `data-required`·`required`·`aria-required="true"` 중 하나가 있는 칸의 라벨 뒤에 `::after`로 `*`(위험색, 대체 글 빈 값이라 낭독기는 읽지 않는다). 필수 여부는 `required`·`aria-required`가 전한다. `(필수)`·`(선택)` 글자 넷을 지운다. 칸 하나짜리 동작 입력(의견·검색 등)에는 붙이지 않는다 | 화면 코드에 `*`를 쓰지 않아 빠뜨릴 일이 없고, 이미 `required`가 있는 칸은 고치지 않아도 붙는다. 새 필수 칸에 `data-required`를 쓰지 않는 것은 사이드바의 단계 완료 계산이 그 표시를 세기 때문이다. 대체 글 문법이 통하지 않으면 3.3의 `span` 방식으로 바꾼다 |

### 10.3 결정 필요 — `| ID | 결정할 사항 | 지금 사용하는 임시 기준 | 결정 시점 | 책임 역할 |`

| ID | 결정할 사항 | 지금 사용하는 임시 기준 | 결정 시점 | 책임 역할 |
|---|---|---|---|---|
| O-87 | 표의 `저장`이 수정 중인 저장된 행(행의 `수정`으로 푼 행)도 함께 저장할지 | 임시 기준(T47에 적용): 표의 `저장`은 새 행만 저장하고 새 행이 없으면 비활성이다. 수정 중인 행은 그 행의 `저장`으로 저장한다 | 책임자가 화면을 본 뒤 | 프로젝트 책임자 |
| O-88 | 새 배합표를 만들 때(표 창) 표 단위를 함께 정하게 할지. 그러면 새 표에는 "단위 없음" 상태가 없어진다(서버의 표 만들기에 `unit`을 더해야 한다) | 임시 기준(T47에 적용): 표 창에서는 묻지 않는다. 표 단위가 없는 표는 `배합 구성`의 `단위`에서 먼저 고른다(그 전에는 행·열 추가와 붙여넣기 등록이 비활성) | 책임자가 화면을 본 뒤 | 프로젝트 책임자 |
| O-89 | 새 행의 일련번호 칸에 자릿수를 맞춘 값(`001`)을 보일지 숫자만(`1`) 보일지 | ~~임시 기준: `001`~~ → **해소 2026-11-20: 숫자만 `1`**(책임자 요청 원문 "초기 값은 첫 행이면 1"). `1`·`01`·`001` 어느 것을 넣어도 같은 번호다 | T47-d 시작 전 | 프로젝트 책임자 |
| O-90 | 값을 하나도 넣지 않은 새 행을 저장하면 무엇을 만들지: 번호만 있는 행(버전 없음, 예전 `행 (+)`와 같다) 또는 모든 숫자 칸이 0인 버전 1 | 임시 기준(T47에 적용): 번호만 있는 행을 만든다. 0으로 찬 버전 1은 되돌릴 수 없는 기록이 된다(규칙 5) | T47-d 시작 전 | 프로젝트 책임자 |

### 10.4 인수 시험 — `| 시험 ID | 단계 | 요구사항 | 시나리오 | 합격 기준 | 상태 |`

| 시험 ID | 단계 | 요구사항 | 시나리오 | 합격 기준 | 상태 |
|---|---|---|---|---|---|
| AT-191 | P1 | FR-021, FR-026 | 번호 안내 필드와 한 요청 저장 (A-145) (T47) | 표 약어 `U`인 빈 표: `get_table`이 `number_prefix == "{프로젝트 코드}-U-"`, `next_serial == 1`, `serial_width == 3`; `serial: 20`으로 발급한 뒤 `next_serial == 21`이고, `serial` 없이 발급한 번호의 일련번호가 직전 `next_serial`과 같음; 형식 `F`·`HASH` 프로젝트의 옛 표는 `number_prefix`가 `"F"`·`"# "`; 표가 없는 프로젝트는 `("", 1, 3)`; `{ serial: 7, cells, remark }` 한 요청이 번호 `…-007`과 버전 1(그 값·비고)을 만들고, 같은 `serial`을 다시 보내면 422 `fields.serial`이며 행·버전이 늘지 않음; 기존 발급 시험이 그대로 통과 | 미실행 · pytest `test_formulation_tables.py` |
| AT-192 | P1 | FR-021, FR-026, NFR-006 | 새 행과 표의 `저장` (A-145) (T47) | `행 추가` → `새 행 1 일련번호` 값 `1`, 행 머리에 번호 앞글자 글자; 값을 넣고 Tab으로 행 밖으로 나가도 `POST …/rows` 0번; `행 추가` 한 번 더 → 둘째 `2`; 둘째를 `7`로 고치고 `행 추가` → 셋째 `8`; 셋째를 `1`로 고치고 표의 `저장` → 행 머리 `…-001`·`…-007`이 생기고 `POST …/rows`는 2번, 새 행은 하나 남아 일련번호 칸 `aria-invalid="true"`와 글 `이미 쓰인 일련번호예요.`; 남은 행의 `취소` → 새 행 0개, 표의 `저장` 비활성; 값이 빈 새 행을 저장하면 버전 칸 `—`; 요청을 가로채 422 `fields.serial`로 답하면 그 행만 남고 그 글이 보임; 표의 `저장`은 `배합 구성` 구역 머리의 오른쪽 끝·표보다 위; `행 (+)` 버튼·`일련번호 직접 입력` 라벨·`(새 행)` 0개; 새 행이 있는 채 배합표를 바꾸면 이름이 `저장하지 않은 행 \d+개를 버릴까요?`인 창, `취소`면 그대로 | 미실행 · e2e `formulation-page.spec.ts` |
| AT-193 | P1 | FR-021, NFR-006 | 저장된 행 잠금과 수정 (A-145) (T47) | 저장된 행의 값·비고 칸이 `readonly`; `{번호} 수정` → 그 행만 편집 가능, `{번호} 저장`(값이 같으면 비활성)·`{번호} 취소`가 보이고 다른 행은 그대로 잠김; 값을 고치고 `취소` → 원래 값·잠김; 다시 고치고 `{번호} 저장` → 버전 칸 `v2`·잠김·행 머리 글자 그대로·안내 `{번호} 저장했어요.`; `{번호} 복사` → 다음 번호의 저장된 행이 생기고 값이 같음; 소유자가 아닌 Author에게는 `수정`·`행 추가`·`열 추가`·표의 `저장`이 0개 | 미실행 · e2e `formulation-page.spec.ts`, `import-wizard.spec.ts` |
| AT-194 | P1 | FR-021, FR-029, NFR-006 | 표 창·열 추가 창·표 단위·붙여넣기 안내 (A-146) (T47) | `배합표 추가` → `dialog` `배합표 추가`가 열리고 `main`의 인라인 양식 0개, `역할(선택)` 라벨 0개, 이름·약어가 비면 `만들기` 비활성, 만들면 창이 닫히고 그 표로 전환; 이미 있는 약어면 창이 열린 채 `표 약어` 칸 `aria-invalid`와 그 아래 글; `배합표 복사`·`이름·역할 수정`도 `dialog`(수정에는 `표 약어` 없음, 끝내기 버튼 `저장`); `단위`는 `select`(이름 `단위`인 `button` 묶음 0개), 표 단위가 없으면 `행 추가`·`열 추가`가 비활성이고 `단위를 먼저 고르세요.`, `g`를 고르면 켜짐; `열 추가` 버튼이 `버전` 머리 칸의 오른쪽 칸 안; 창에서 원료를 고르면 `열 이름`·`단위` 비활성, `추가` → 머리 `{원료 이름} (g)`; 열 이름 `메모` + 단위 `텍스트` → 머리 `메모`(괄호 없음), 단위 `g` → `점도 (g)`; `종류`·`원료가 아닌 열 이름` 라벨 0개; 붙여넣기 구역에 `붙여넣기 단위` 0개이고 등록 요청의 `unit`이 표 단위; `h2` `기존 시트 붙여넣기` 옆 `설명` 버튼의 툴팁이 두 줄(4.5의 두 문장), 구역에 `small.caption` 0개 | 미실행 · e2e `formulation-page.spec.ts`, `import-wizard.spec.ts` |
| AT-195 | P1 | NFR-006 | 안내 자리와 원료 바로가기 (A-147) (T47) | 열 추가 창의 `원료 검색`에 없는 말을 넣으면: 입력칸 `aria-invalid="true"`·테두리색 = 위험색, 글 `일치하는 원료가 없어요. 실험·원료 화면에서 등록하세요.`, `listbox`는 보이지 않음, 그 아래 `열 이름` 칸의 y가 넣기 전과 같음(±1px); 글 오른쪽에 링크 `실험·원료로 이동`(그림이 알림 화면의 바로가기와 같음); 입력칸에서 포커스를 빼도 글과 링크가 남음; 링크를 누르면 주소 `#/catalog`·탭 `실험·원료`가 선택됨·탭 2개·창 닫힘; 배합표 탭으로 돌아가 다시 누르면 탭 수 그대로 2개; 실험 검색·배합번호 콤보박스(세 곳)도 없는 말에 `일치하는 …이 없어요.`가 `listbox` 밖에 뜨고 아래 요소의 y가 그대로이며 옆 버튼과 입력칸의 아래쪽 선이 같음(±1px); 프로젝트 코드에 소문자·한글을 넣기 전후로 `생성 위치` 칸의 y가 같고 글 `영문 대문자와 숫자만 쓸 수 있어요.` | 미실행 · e2e `field-message.spec.ts`, `projects.spec.ts` |
| AT-196 | P1 | FR-020, NFR-006 | 알림 팝오버 (A-148) (T47) | 안 읽은 알림 2건·읽은 알림 1건인 사용자: 상단 줄 `button` `알림`(이름 `알림`인 `link` 0개)을 누르면 주소가 그대로이고 `aria-expanded="true"`, 팝오버 `안 읽은 알림`에 줄 2개(읽은 알림 없음, 최신이 위); 줄마다 체크박스(이름 `{알림 글} 읽음`)·`time`(글 `^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$`)·링크 `보고서로 이동`이 있고, `time`의 y가 알림 글보다 아래, 링크의 x가 알림 글보다 오른쪽; 한 줄을 체크하면 `POST /notifications/read`가 그 id로 한 번, 줄 1개, 상단 배지 숫자 1 감소; 알림 화면을 열어 둔 채 팝오버에서 체크하면 알림 화면의 그 줄이 `완료` 구역으로 옮겨 감; `자세히 보기`(팝오버의 오른쪽 아래) → 주소 `#/notifications`·팝오버 닫힘; Esc → 닫히고 `알림` 버튼에 포커스; 밖을 누르면 닫힘; 안 읽은 알림이 12건이면 줄 10개; 0건이면 `안 읽은 알림이 없어요.`; 알림 화면의 기존 시험(AT-183~AT-186)이 그대로 통과 | 미실행 · e2e `notifications.spec.ts`, `home-launcher.spec.ts` |
| AT-197 | P2 | NFR-006 | 툴팁 아이콘 둘 (A-149) (T47) | 3.1의 표대로: `info` 8곳 중 화면에 바로 보이는 곳(사용자·권한 화면 머리, 보고서 열람 화면의 `공유`·`의견`)의 버튼 이름이 `정보`·`data-kind="info"`, `help`인 곳(이니셜, 붙여넣기 `h2`)은 `설명`·`data-kind="help"`; 두 종류의 `svg` 그림(`innerHTML`)이 서로 다르고 같은 종류끼리는 같음; hover·포커스로 툴팁이 보이고 Esc로 닫히는 것은 그대로 | 미실행 · e2e `tooltip-required.spec.ts`, `permissions.spec.ts`, `flat-design.spec.ts` |
| AT-198 | P2 | NFR-006 | 필수 표시 (A-151) (T47) | `getByRole("textbox", { name: "프로젝트 이름", exact: true })`가 찾아짐(이름에 `*` 없음); 그 라벨의 `::after` `content`가 `*`를 담고 색 = 위험색, `*`의 왼쪽이 라벨 글의 오른쪽 뒤·같은 줄; 선택 칸(`생성 위치`, 표 창의 `역할`)의 라벨에는 `::after` 없음; 필수 칸마다 `required` 또는 `aria-required="true"`가 있음(프로젝트 이름·코드, 표 창의 `배합표 이름`·`표 약어`, 보고서 `제목`·`결과 요약`, 사유가 있는 확인 창의 사유, 제출 창의 검토자, 배합표의 `단위`); `frontend/src` 전체에 `(필수)`·`(선택)` 글자 0곳; 실험 만들기 양식의 라벨이 `제목`·`이전 실험에서 불러오기` | 미실행 · e2e `tooltip-required.spec.ts`, `experiment-page.spec.ts` |
| AT-199 | P2 | NFR-006 | 화면 문장 말투 (A-150) (T47) | `frontend/src/**/*.{ts,tsx}`(시험 파일 제외)의 문자열·JSX 글에 `습니다`·`입니다`·`합니다`·`됩니다`·`십시오`가 0곳(주석 제외); 7.1의 e2e가 바꾼 글로 통과 | 미실행 · vitest `src/design/tone.test.ts`, e2e 전체 |
| AT-200 | P2 | NFR-006 | 서버 문장 말투 (A-150) (T47) | `backend/apps/**/*.py`의 문자열에 같은 끝말이 0곳(주석·docstring·`migrations/`·`exports/packager.py`·`seed_synthetic.py` 제외); 5장 "두 사람이 같은 글" 표의 아홉 문장이 글자 그대로; 7.2의 pytest가 바꾼 글로 통과 | 미실행 · pytest `tests/integration/test_tone.py`, 전체 |

## 11. DESIGN.md에 넣을 문장(초안, 마무리 단위가 옮긴다)

- **`설명 툴팁(Hint)`의 첫 문장을 바꾼다**: "긴 설명 글(한 문장을 넘는 안내)은 아이콘 버튼 뒤로 옮긴다. 아이콘은 둘이다(A-149): 어떻게 쓰는지 알려 주는 글은 `?`(이름 `설명`), 자리를 아끼려고 덧붙이는 정보는 `i`(이름 `정보`). 글 안의 줄바꿈은 그대로 보인다."
- **`입력`의 `잘못된 입력` 항목을 바꾼다**: "잘못된 입력은 `aria-invalid="true"` → 위험색 테두리, 칸 아래 **안내 자리**(`.field-msg`: 늘 비워 두는 24px 한 줄, 14px 위험색, `aria-describedby`로 연결)에 글로 알린다. 안내가 떠도 아래 내용이 밀리지 않는다. 검색 칸에서 일치하는 것이 없을 때도 같은 자리에 알린다(제안 목록 안에 쓰지 않는다). 한 줄 양식에서는 줄이 자리를 비우고 안내를 입력칸 아래에 띄워 아래쪽 선 정렬을 지킨다. 표 칸 안의 오류는 자리를 비우지 않고 `.field-error` 글자로 쓴다(A-147)."
- **`입력`에 새 항목**: "필수 칸은 라벨 글 뒤에 위험색 `*`가 붙는다(A-151). 화면 코드에 `*`나 `(필수)`·`(선택)`을 쓰지 않는다 — 칸에 `required` 또는 `aria-required="true"`를 달면 CSS가 붙인다. 선택 칸에는 아무것도 붙이지 않는다."
- **`입력`에 새 항목**: "둘 이상에서 하나를 고르는 값(표 단위 등)은 버튼 묶음이 아니라 선택칸(`select`)으로 한다(A-146)."
- **`머리줄·메뉴·탭`에 새 항목**: "알림 팝오버(A-148): 상단 줄의 알림 아이콘 버튼 아래 오른쪽에 붙는 면(폭·테두리·여닫는 방식은 ‘모든 화면’ 팝오버와 같다). 안 읽은 알림만 최신 10건, 줄마다 첫 줄에 체크박스와 글, 둘째 줄에 시각, 오른쪽 끝에 바로가기 아이콘. 오른쪽 아래의 링크 상자 `자세히 보기`가 알림 화면으로 간다."
- **`표·지표`에 더한다**: "입력하는 표에서 저장된 행은 잠근다: 칸은 읽기 전용이고 테두리·면 없이 글자처럼 보인다. 행의 작은 버튼 `수정`으로 그 행만 푼다(A-145)."
- **`글자`에 더한다**: "문장은 부드러운 말투로 끝낸다(A-150): `~예요/이에요`·`~해요`·`~했어요`·`~하세요`. `~입니다`·`~합니다`·`~습니다`·`~십시오`를 쓰지 않는다. 서버가 돌려주는 오류 문장도 같다."

## 12. 위험 요소와 범위 밖

| 위험 | 대비 |
|---|---|
| 새 행의 기본 일련번호가 저장할 때는 이미 쓰였을 수 있다(그 사이 행 `복사`를 누르면 서버가 같은 번호를 먼저 쓴다, 다른 창에서 발급) | 표를 다시 읽을 때마다 화면이 중복을 다시 검사해 저장 전에 걸러 내고, 서버가 422로 다시 막는다. 그 행만 남고 번호를 고쳐 다시 저장하면 된다 |
| 새 행 여럿 중 일부만 저장될 수 있다(원자적이지 않다) | 책임자 결정(실패한 행만 남긴다). 안내 문단이 저장한 수와 남은 수를 말한다. 응답을 못 받은 행은 같은 요청키로 다시 가서 두 번 만들어지지 않는다 |
| 자동 저장이 없어져 저장하지 않은 입력을 잃을 수 있다(탭 닫기, 브라우저 새로 고침) | 탭 새로 고침과 프로젝트·배합표 전환에는 확인 창을 둔다(4.3). 탭 닫기와 브라우저 새로 고침은 지금의 다른 화면처럼 막지 않는다 |
| 필수 표시의 CSS 대체 글 문법(`content: "*" / ""`)을 시험 도구나 브라우저가 무시하면 칸의 접근 가능한 이름에 `*`가 섞인다 | AT-198의 첫 단언이 잡는다. 그때는 3.3의 `span` 방식으로 바꾼다(정해 둠). 확인한 환경은 지금도 Chromium뿐이다 |
| 필수 표시가 `required` 속성만으로도 붙어, 로그인·암호 재설정 화면의 칸에도 `*`가 생긴다 | 책임자 요청("필수 칸에는 `*`")대로다. 빼려면 그 화면만 예외 규칙을 더해야 한다 |
| 한 줄 양식에서 안내를 띄우는 방식은 줄이 꺾이는 좁은 폭에서 다음 줄과 겹칠 수 있다 | 줄 사이 간격을 안내 자리만큼 넓혀 둔다(3.2의 `row-gap`). Aside 점검에서 375px을 잰다. 긴 안내 둘이 나란히 뜨면 겹칠 수 있으나 지금 그런 양식은 없다 |
| 알림 아이콘이 버튼이 되면서 한 번 눌러 알림 화면으로 가던 길이 두 번(`알림` → `자세히 보기`)이 된다. 알림 화면에 있을 때 아이콘의 "현재 화면" 표시도 없어진다 | 책임자 결정(팝오버). `모든 화면`과 홈의 `알림` 타일은 그대로 한 번에 간다 |
| 두 사람이 따로 말투를 바꿔, 서버 문장을 확인하는 e2e의 기대 글이 어긋날 수 있다 | 5장의 표에 겹치는 문장을 글자로 정해 두었다. 나머지는 마무리 단위의 전체 e2e에서 잡아 규칙표대로 맞춘다 |
| 말투 변경이 약 400곳·100개 파일에 걸쳐 다른 작업과 충돌하기 쉽다 | 프론트엔드는 기능 단위(T47-c~f)를 먼저 병합하고 말투(T47-g)를 맨 마지막에 한 번에 한다. 새로 쓰는 문장은 처음부터 부드러운 말투로 쓴다 |
| 이미 저장된 글(알림 `subject`, 감사기록 참조 글, 붙여넣기의 건너뛴 행 오류 글)과 내보낸 파일은 옛 말투로 남는다 | 기록은 바꾸지 않는다(규칙 5). 화면에 섞여 보일 수 있는 것은 알림 `subject`뿐이고 지금 값은 명사형이다 |
| 표 단위가 없는 옛 표에서는 표 단위를 고르기 전까지 행·열 추가와 붙여넣기 등록이 막힌다(지금은 붙여넣기에서 단위를 고르며 등록할 수 있다) | 선택칸 바로 아래에 `단위를 먼저 고르세요.`가 보인다. O-88 |

**범위 밖**(요청에 없어 하지 않는 것):

- 새 행을 한꺼번에 원자적으로 저장하는 일괄 끝점, 새 행의 임시 보관(브라우저 저장소), Enter로 다음 행 만들기.
- 저장된 행의 삭제, 배합번호 바꾸기, 열 이름 바꾸기·열 삭제·열 순서 바꾸기, 열마다 다른 단위.
- 표를 만들 때 표 단위 정하기(O-88), 표 단위를 바꿀 때의 확인.
- 알림 팝오버에서 모두 읽음·정리·설정, 읽은 알림 보기, 홈의 최근 알림 바꾸기.
- 콤보박스 넷을 하나의 공용 컴포넌트로 합치는 일, 검색 실패(연결 끊김)와 일치 없음을 구분하는 일(지금처럼 둘 다 일치 없음으로 보인다).
- 내보내기 파일·복사해 나가는 글·감사기록·설계 문서의 말투.
- 어두운 모드, Chromium 밖 브라우저 확인.

## 13. 구현 순서와 검증

1. **동시에 시작**: 백엔드 개발자는 T47-a → T47-b, 프론트엔드 개발자는 T47-c → T47-e → T47-d → T47-f → T47-g. 두 사람의 파일은 겹치지 않는다(`backend/**` / `frontend/**`).
2. 프론트엔드 안의 순서에는 이유가 있다: T47-c의 `.field-msg`·필수 표시·`Hint kind`를 T47-d·T47-e가 쓰고, T47-e의 `MaterialCombobox` 새 모양을 T47-d의 열 추가 창이 쓴다. `styles.css`는 작업 단위마다 맨 끝에 자기 블록을 더한다. T47-g(말투)는 마지막에 한다.
3. T47-d는 6.1의 계약만 보고 만든다. AT-192~AT-194는 T47-a가 병합된 서버에서 돌린다. 서버 문장을 확인하는 e2e는 T47-b가 병합된 뒤 맞는다.
4. e2e는 고정 포트(8000·5173)를 써서 한 번에 한 사람만 돌린다. 개발 서버는 이미 떠 있다(띄우거나 내리지 않는다).
5. **작업 단위마다의 완료 조건**: ① 자기 인수 시험을 먼저 넣어 실패를 확인한 뒤 통과 ② 7.1·7.2의 고칠 확인 통과 ③ `screen-consistency`·`field-button-align`·`flat-design`·`step-sidebar`·`coach-marks`·`reflow` 통과(회귀) ④ 화면 단위는 7.3의 Aside 점검 값 기록. 백엔드 단위는 `cd backend && .venv/Scripts/python -m pytest -q` 통과.
6. **마무리(T47-h)**: 둘을 합친 뒤 `cd frontend && npm run typecheck && npm run lint && npm run test:unit && npm run test:e2e`, `pytest -q`, 5장의 겹치는 문장 대조, Aside 점검, 문서 갱신(9.2의 T47-h 줄). 실행하지 않은 시험을 통과했다고 쓰지 않는다.
