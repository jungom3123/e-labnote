# T44 화면 공통 배치 구현 명세

> 설계 제안(책임자 결정 A-130 반영, 구현 전) · 갱신: 2026-11-19 · 관련: [DESIGN.md `화면 공통 배치(A-130)`](../../DESIGN.md), [결정 기록 A-119~A-130](../decisions/decision-log.md), [T38~T42 명세](t38-t42-flat-ux-spec.md), [구현 계획](../plans/implementation-plan.md), [인수 시험](../testing/acceptance-and-operations.md)

프론트엔드 개발자가 이 문서만 보고 구현하기 위한 작업 지시서다. 책임자가 정한 것은 A-130과 DESIGN.md의 문장뿐이고, 부품 이름·값·문구·작업 나누기는 **설계 제안 D-48**(결정 기록에 아직 없는 새 번호, D-47 다음)이다. 요구사항에 없어 이 문서가 정한 것은 **(가정)** 으로 표시했다. 줄 번호는 2026-11-19 `feat/report-edit-ux`(ba214a4 + 작업 중 변경) 기준이며 조금 어긋날 수 있다. 아직 아무것도 구현·실행하지 않았다.

## 1. 목표와 끝난 모습

모든 화면이 같은 뼈대를 쓴다. 끝나면 아래가 모두 참이다.

1. 로그인 뒤의 모든 화면(홈 제외)은 `main.page`의 첫 요소가 **화면 머리**(`header.page-head`: 왼쪽 `h1` 24/36/600, 오른쪽 끝 `.actions`)이고, 머리의 위치·너비·높이·글자 크기가 화면마다 같다. 보고서 편집도 같다. 높이는 44px로 맞춘다 **(가정)**.
2. 머리 위에는 선이 없고, 머리 아래 16px에 첫 구역(`.panel`)의 위 1px 선이 온다(머리 아래 한 줄 설명이 있는 화면은 그 줄 다음). 보고서 편집의 선 두 줄(카드 위 선 + 머리 아래 선)은 이 한 줄로 바뀐다.
3. `<details>`·`<summary>`가 화면 코드에 없다.
4. 화면을 이루는 묶음은 모두 `.panel` + `h2`다.
5. 이미 확인을 묻던 동작은 모두 모달 확인 창으로 묻는다(인라인 확인 묶음·`window.confirm` 없음. 예외는 11장 O-72).
6. 화면 코드의 인라인 `style`은 계산값(2.4의 허용 목록)뿐이다.

**바꾸지 않는 것**: 서버·API·데이터 모델·권한(백엔드 작업 없음, `git diff --stat backend/`가 비어야 한다), `main.tsx`의 화면 고르기, 런처 등록표, 화면 주소, `data-coach` 문구와 개수, `data-step`·`data-section`의 이름과 순서(2.5의 예외 둘 제외), 버튼의 접근 가능한 이름(4·5장에 적은 것 제외).

## 2. 공통 규칙

### 2.1 뼈대

```
main.page
├─ header.page-head        h1 + (이름·상태) + .actions      ← PageHead 부품
├─ p (선택, 한 줄)          화면 설명 또는 전체 상태
├─ section.panel           h2 + 내용                         ← 첫 구역의 위 선이 머리 아래 선
└─ section.panel …         구역 안 작은 묶음은 h3, 펼친 편집 폼은 .panel.quiet
```

- 머리 `.actions`의 순서: 위험 묶음 → 보조 묶음 → 주요 버튼(맨 오른쪽). 보고서 편집만 `목록으로 → 삭제 → 임시 저장 → 제출`(A-123).
- 주요 버튼(`.primary`)은 화면에 하나. **(가정)** 목록 안에서 펼친 편집 폼(`.panel.quiet`, 의견 수정)의 저장 버튼 하나와 열린 창 안의 주요 버튼 하나는 따로 센다.
- 입력 한 줄을 보내는 버튼(`검색`, `넣기`, `폴더 추가`, 구역 안 `만들기`)은 머리로 올리지 않고 그 줄(`.field-row`)에 둔다 **(가정)**.
- 입력 묶음이 여럿인 양식(보고서 편집, 실험)은 첫 구역에 `.panel.form-groups`(묶음 사이 32px)를 쓴다.
- `h2` 글자는 그 구역의 `data-step`·`data-section` 이름과 같게 쓴다 **(가정)**. `h2`·`h3`·`p`에 `margin` 인라인을 쓰지 않는다(전역 `margin: 0`, 간격은 부모 grid의 `gap`).

### 2.2 아이콘 버튼과 글자 버튼

**아이콘 버튼으로 두는 것은 아래 목록이 전부다.** 목록에 없는 버튼은 글자 버튼으로 둔다(결정·보내기·만들기·삭제·줄 안의 `빼기`·`제거`·`비우기`·`저장`·복사 4종(A-109) 포함).

| 화면 | 버튼(접근 가능한 이름 = 툴팁) | 아이콘 | 상태 |
|---|---|---|---|
| 보고서 편집 | `실험 불러오기`, `배합표 불러오기`, 본문 서식 도구, `표 옮기기` | 기존 | 이미 됨 |
| 보고서 열람 | `내보내기` | `download` | 이미 됨 |
| 탭 줄·사이드바 | `좌우 분할`, `사이드바 펴기`·`사이드바 접기`, `사용 방법` | 기존 | 이미 됨 |
| 알림 | `설정` | `settings`(새) | 새로 |
| 홈 | `화면 설정`(O-68) | `settings`(새) | 글자 → 아이콘 |
| 서버·백업 | `새로 고침` | `refresh`(새) | 글자 → 아이콘 |
| 템플릿(측정 템플릿 새 버전 편집) | `위로`, `아래로` | `up`, `down`(새) | 글자 → 아이콘 |
| 배합표(행마다) | `{배합번호} 복사` | `copy`(새) | 글자 → 아이콘 |
| 실험(머리) | `이전 실험에서 불러오기` | `import`(새) | 입력칸 → 아이콘 + 창 |

모든 아이콘 버튼은 `IconButton`(`features/nav/IconButton.tsx`)으로 만든다(이름 `aria-label`, 툴팁 `role="tooltip"`, 44px). 창을 여는 것은 `popup="dialog"`.

### 2.3 확인 창

- 인라인 확인 묶음(`role="group"` + `… 확인`)과 `window.confirm`을 `ConfirmDialog`(3.2)로 바꾼다. 문구는 5장 표 그대로.
- 사유가 규칙인 동작(정정, 실험 초안 폐기, 검토 반려, 프로젝트 보관·복원, 사용자 비활성화)은 화면의 사유 입력칸을 없애고 창 안 사유 칸으로 옮긴다. 서버의 사유 규칙과 요청 본문은 그대로다(6장).
- 실패하면 창을 닫고 화면의 기존 오류 자리(`role="alert"` 문단 또는 오류 배너)에 보인다.
- 지금 확인 없이 바로 실행되는 동작에는 확인 창을 새로 붙이지 않는다(O-69).

### 2.4 인라인 `style`

- 지우고 클래스로 바꾼다: 줄 배치(`display:flex…alignItems:end` → `.field-row`), 세로 쌓기(`display:grid; gap:8` → `.stack`), 전체 너비(`display:block; width:100%` → `.wide`), `margin: 0`(삭제), 체크박스 라벨(→ `.check-label`), 칩 목록(→ `.chip-list`), 제안 목록(→ `.combo`·`.combo-list`), 가로 스크롤(→ `.scroll-x`), 굵기·색(→ 3.4의 상태 클래스).
- **허용 목록(그대로 둔다)**: 표 칸 입력 폭(`width: 88/96/128/160`), `Workspace.tsx` 칸 비율, `RichBody.tsx` 손잡이·놓을 자리 좌표, `charts.tsx` 막대 크기·색, `CoachMarks.tsx` 가림색.

### 2.5 사이드바·코치마크

- `data-step`·`data-section`의 이름과 순서는 그대로 둔다. 속성은 새 `section.panel`로 옮겨도 된다. 없어지는 것은 둘뿐이다: 알림의 `알림 설정`, 보고서 열람의 `새 보고서 만들기`(둘 다 창으로 옮김).
- 창(`<dialog>`) 안에는 `data-step`·`data-section`·`data-coach`를 달지 않는다.
- `data-coach`는 지금 달린 요소에 그대로 둔다(`h1`의 것은 `PageHead`의 `coach`로 넘긴다). 새로 달지 않는다.

## 3. 공통 부품 (0단계에서 만든다)

### 3.1 `PageHead` — 새 파일 `frontend/src/features/nav/PageHead.tsx`

필요한 이유: 화면 16곳이 `h1`을 제각각(맨 `h1` 12곳, `div.page-head` 2곳, `.note-card header` 2곳) 쓴다.

```tsx
type Props = { title: ReactNode; coach?: string; meta?: ReactNode; children?: ReactNode };

export function PageHead({ title, coach, meta, children }: Props) {
  return (
    <header className="page-head">
      <h1 data-coach={coach}>{title}</h1>
      {meta}
      {children && <div className="actions">{children}</div>}
    </header>
  );
}
```

- `meta`: `h1` 옆 14px 글자·배지·`Hint`(보고서 이름과 저장 상태, 실험 저장 상태, 사용자·권한 설명). 글자는 `<span className="name">`.
- `children`: `.actions` 안에 들어갈 묶음(`<div className="group">…`)과 버튼. 없으면 `.actions`를 그리지 않는다.
- `main` 안의 `header`는 배너 랜드마크가 아니다(머리줄 `header.app-header`와 겹치지 않는다).
- 쓰는 곳: 4장의 모든 화면(홈·로그인·암호 재설정 제외).

### 3.2 `ConfirmDialog` — 새 파일 `frontend/src/features/feedback/ConfirmDialog.tsx`

필요한 이유: 확인을 묻는 곳 14곳(5장)이 인라인 묶음·`window.confirm`·직접 쓴 `<dialog>` 세 가지로 갈려 있다. 범용 Modal이 아니다(질문 + 선택 사유 + 버튼 둘만).

```tsx
type Props = {
  title: string;                       // 한 줄 질문. 창의 접근 가능한 이름(aria-labelledby)
  detail?: ReactNode;                  // 질문 아래 한 줄 설명
  confirmLabel: string;                // 동작 이름(12자 이내)
  tone?: "danger" | "primary";         // 기본 "danger"
  reason?: { label: string; maxLength?: number }; // 있으면 사유 칸(필수: 공백뿐이면 확인 버튼 비활성)
  onConfirm: (reason: string) => void | Promise<void>; // reason은 trim한 값, 사유 칸이 없으면 ""
  onClose: () => void;                 // 닫힌 뒤(취소·Esc·확인 끝) 부모가 걷어낸다
};
```

```html
<dialog class="modal confirm" aria-labelledby="{id}">
  <div class="modal-body">
    <p id="{id}">{title}</p>
    <p class="caption">{detail}</p>                       <!-- detail 있을 때 -->
    <label>{reason.label} <input class="wide" maxlength /></label>  <!-- reason 있을 때 -->
  </div>
  <div class="modal-foot">
    <button type="button">취소</button>                    <!-- 왼쪽 끝 -->
    <LoadingButton class="danger primary | primary">{confirmLabel}</LoadingButton>
  </div>
</dialog>
```

동작(`Wizard`와 같은 방식):

- 부모가 열 때만 그린다(`{state && <ConfirmDialog … />}`). 마운트되면 `showModal()`.
- `취소`·Esc → `dialog.close()` → `onClose`. 확인을 누르면 `onConfirm`이 끝날 때까지 로딩 버튼이고(그동안 Esc·취소 막음), **성공·실패 모두** 끝나면 `dialog.close()` → `onClose`. 오류 표시는 `onConfirm` 안에서 화면이 한다.
- 닫기는 항상 `dialog.close()`로 한다(그래야 브라우저가 연 버튼으로 포커스를 돌린다). 바깥(가림)을 눌러도 닫지 않는다.
- 처음 포커스: 사유 칸이 있으면 사유 칸, 없으면 `취소`(DOM 첫 요소 — 브라우저 기본).
- `<dialog>`는 `p`·`ul`·`span`·`tr` 안에 둘 수 없다. 화면 컴포넌트의 `main`·`section`·`article` 바로 아래에 한 번만 두고, 대상(행·항목)은 상태로 넘긴다.

### 3.3 아이콘 — `frontend/src/features/home/icons.tsx`

`DRAWINGS`와 `LauncherIcon`의 `id` 타입에 `settings`(톱니바퀴), `refresh`(도는 화살표), `up`·`down`(화살표), `copy`(겹친 사각형 둘), `import`(받침 + 아래 화살표)를 더한다. 24×24, 주선은 기존처럼 `stroke: currentColor`, 보조 면 하나를 `fill="currentColor" stroke="none" opacity=".35"`로 넣어 듀오톤으로 그린다. 뒤에 색 상자를 두지 않는다.

### 3.4 CSS — `frontend/src/styles.css` (0단계에서 한 번에. 뒤 단계는 이 파일을 고치지 않는다)

고침(머리 정렬을 `end` → `center`로, 최소 높이 44px는 **(가정)** — 아이콘 버튼 높이에 맞춰 버튼이 있든 없든 머리 높이가 같게):

```css
/* 화면 머리(A-130): 모든 화면 같은 높이·정렬. 선은 머리가 아니라 첫 구역(.panel)이 긋는다 */
.page-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-md) var(--space-lg); min-height: 44px; }
.page-head h1 { min-width: 0; overflow-wrap: anywhere; }
.page-head .name { color: var(--c-text-sub); font-size: var(--font-label); line-height: var(--line-label); }
/* 보고서 카드: 위 선·위 여백 없음. 머리와 첫 구역 사이는 다른 화면과 같은 16px */
.note-card { display: grid; gap: var(--space-lg); }
.panel.form-groups { gap: var(--space-xxl); }
.modal-body { padding: var(--space-xl); display: grid; gap: var(--space-md); }
dialog.modal.confirm .modal-foot > :first-child { margin-right: auto; }
```

지움: `.note-card header …` 규칙 여섯 줄(279, 284~288줄), `summary { padding: 10px 0; }`(410줄).

더함:

```css
.check-label { display: inline-flex; align-items: center; gap: var(--space-sm); min-height: 44px; }
.chip-list { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--space-sm); }
.combo { position: relative; }
.combo-list { list-style: none; margin: 0; padding: 0; position: absolute; z-index: 10; left: 0; right: 0; background: var(--c-bg); border: 1px solid var(--c-control); border-radius: var(--radius); }
.combo-list.inline { position: static; border: 0; }                 /* 원료 검색: 칸 아래에 펼쳐지는 목록 */
:is(.combo-list, .listbox) [role="option"] { cursor: pointer; }
:is(.combo-list, .listbox) [role="option"][aria-disabled="true"] { cursor: default; }
:is(.combo-list, .listbox) [role="option"][aria-selected="true"] { background: var(--c-point-tint); }
.listbox { list-style: none; margin: 0; padding: 0; max-height: 200px; overflow: auto; }
.listbox [aria-selected="true"] { font-weight: 600; }
.listbox [data-active] { outline: 1px dotted currentColor; }
.scroll-x { overflow-x: auto; }
.wrap-any { overflow-wrap: anywhere; }
.field-row > .grow { flex: 1; min-width: 0; }
.auth-box { display: grid; gap: var(--space-md); max-width: 320px; margin: 15vh auto; padding: 0 var(--space-lg); }
.pick-list { display: grid; justify-items: start; gap: var(--space-xs); padding-left: var(--space-12); }
button.pick[aria-pressed="true"], .unread { font-weight: 600; }
.drag-handle { cursor: grab; touch-action: none; user-select: none; }
.comment-text.withdrawn { color: var(--c-text-sub); }
.comment-actions .danger { margin-left: var(--space-12); }
.note-body :is(h3, h4, h5) { margin: var(--space-md) 0 var(--space-xs); }
select { max-width: 100%; }
optgroup { color: var(--c-text-sub); }
option { color: var(--c-text); }
```

## 4. 화면별 목록

모든 화면 공통: 맨 `h1`(또는 `div.page-head`)을 `PageHead`로 바꾸고 `data-coach` 문구는 `coach`로 넘긴다. `h1` 글자는 지금 그대로다(O-66). 아래 표는 그 밖의 어긋난 곳과 바꿀 내용이다. 파일 경로는 `frontend/src/features/` 아래다.

| 화면(주소) · 파일 | 지금 어긋난 곳 | 바꿀 내용 |
|---|---|---|
| **보고서 편집** `#/reports/{id}` · `daily-notes/NoteCard.tsx`(0단계) | 216~226 머리가 `strong.number` 16px, 카드 위 선 + 머리 아래 선 두 줄 · 242·245·338 `style={wide}` · 279~285 직접 쓴 `<dialog>` · 313~334 잠긴 카드: 머리에 버튼 없음, 319 `margin` 인라인, 322~327 화면에 `정정 사유` 입력 + `정정 시작`, 329 인라인 flex 링크 | 작성 중: `PageHead`(`title` = 번호, `meta` = `<span className="name">{이름} (초안)…</span>` + 저장 상태 배지(`role="status"` 유지), 버튼 순서 그대로). 머리 아래 내용 전체를 `<div className="panel form-groups">`로 감싼다(안내 띠·제목·실험·결과 요약·본문·첨부·오류). `wide`는 클래스로. 삭제 확인은 `ConfirmDialog`. 잠긴 카드: `PageHead`(`meta` = 이름 + 상태 배지, 버튼 `목록으로`(`a.button`) → `기록 보기`(`a.button`) → 반려면 주요 `다시 작성`, 확정이면 주요 `정정`). `정정` → `ConfirmDialog`(5장 2번). 내용은 `div.panel` |
| 같은 화면 · `reports/IncludedExperiments.tsx`, `reports/ExcerptDialog.tsx`, `formulation-table/ImportDialog.tsx`, `extraction-preview/ExtractionDialog.tsx`, `reviews/SubmitDialog.tsx` | IncludedExperiments 49 체크 라벨 인라인, 57 `display:block` 인라인, 58~64 인라인 `빼기 확인` 묶음, 68 `margin` · ExcerptDialog 111·115·125 · ImportDialog 84·95·99 · ExtractionDialog 69·72·74·84 · SubmitDialog 53 인라인 배치 | 체크 라벨 → `.check-label`, 버튼 줄 → `.actions`, 세로 목록 → `.stack`, 스크롤 영역 → `.listbox`. `빼기 확인` → `ConfirmDialog`(5장 3번, `section` 바로 아래에 둔다). 인라인 창(`div.dialog`)은 그대로(O-71) |
| **내 보고서** `#/daily` · `reports/ReportsPage.tsx` | 82 `h1`에 `margin` 인라인 · 88 인라인 flex, 구역·`h2` 없음 · 99 체크 라벨 인라인 · 104~106 목록에 구역 없음 | `PageHead` 뒤 새 보고서 단추 자리(`.fab-dock`)는 그대로. `section.panel[data-section="찾기"]` + `h2` `찾기` + `.field-row`, `section.panel[data-section="보고서 목록"]` + `h2` `보고서 목록` + 표(또는 빈 안내) |
| **보고서 열람** `#/notes/{id}` · `history/NoteHistoryPage.tsx`, `history/CommentThread.tsx`, `body/BodyView.tsx` | 70~73 `div.page-head` · 75 개정본 목록에 구역·`h2` 없음 · 89·104~106·110·149~151 `margin` 인라인 · 123 버전 비교 인라인 flex, 구역 없음 · 140 `h2` 없는 `.panel` · 182~207 `<details>` · CommentThread 61·62·75·85·91 인라인 · BodyView 41·46 인라인 | `PageHead`(`title` = `{번호} 기록`), 버튼: 보조 묶음에 글자 버튼 `새 보고서 만들기`(검토 전용이 아니고 개정본이 있을 때) + `내보내기` 아이콘. `section.panel[data-section="개정본 목록"]` + `h2`. `section.panel[data-section="버전 비교"]` + `h2` `버전 비교` + `.field-row`, 비교 결과는 그 구역 안 `h3` `바뀐 내용`. `<details>`는 창으로(4.1). 인라인은 3.4 클래스로 |
| **보고서 찾기** `#/search` · `search/SearchPage.tsx` | 66 인라인 flex 폼, 구역·`h2` 없음 · 75 체크 라벨 · 80 `h2` 없는 구역 | `section.panel[data-section="검색 조건"]` + `h2` + `form.field-row`(`검색`은 줄 안 주요 버튼), `section.panel[data-section="검색 결과"]` + `h2` |
| **템플릿** `#/templates` · `templates/TemplatesPage.tsx`, `measurements/MeasurementTemplatesPanel.tsx` | TemplatesPage 107 인라인, 110~116 라벨 + 선택칸이 배치 없이 나란히, 118~122 버튼 줄 배치 없음 · MeasurementTemplatesPanel 78~83, 228~232 같은 문제, 220~221 `위로`·`아래로` 글자 버튼 | 107 → `.wide`, 항목 줄 → `.field-row`, 버튼 줄 → `.actions`(보조 `취소`·`입력 항목 추가` → 주요 `버전 저장`). `위로`·`아래로` → `IconButton`(이름 그대로). `제거`·`수정`·`새 버전`·`사용 중지`·`펼치기`는 글자 그대로(O-69, O-70, O-74) |
| **알림** `#/notifications` · `notifications/NotificationsPage.tsx`, `notifications/NotificationSettings.tsx`, `auth/ResetLinkBox.tsx` | 36~39 문단 안 `모두 읽음` · 41~44 `<details>` · 46 인라인 grid · 56 묶음 제목이 `strong` · 61·100 굵기 인라인(안 읽음이 굵기뿐) · NotificationSettings 32·34·40·55 인라인 · ResetLinkBox 27~29 인라인 | `PageHead` 버튼: 보조 묶음 `모두 읽음`(안 읽음 있을 때, `data-coach` 유지) + `설정` 아이콘. 머리 아래 한 줄 `안 읽은 알림 N건`. `<details>`는 창으로(4.2). 목록 감싸개 `div.stack[data-section="알림 목록"]`, 묶음 제목 `h2`. 안 읽은 줄: `className="unread"` + 앞에 `<span className="sr-only">안 읽음 </span>`. ResetLinkBox: `.stack` + `.field-row`, 입력칸 `className="grow"` |
| **프로젝트** `#/projects` · `projects/ProjectsPage.tsx` | 78 `h1`이 `div` 안 · 91 인라인(굵기·들여쓰기) · 100·105·126 `hr`로만 나눔, 구역·`h2` 없음 · 106·140·220 인라인 grid · 127·129 쓸모없는 `gridColumn` · 143~164 라벨 + 버튼 배치 없음 · 163 인라인 · 167~175 화면에 `상태 변경 사유` 입력 + 버튼 · 242·244 인라인 | `section.panel[data-step="프로젝트 목록"]` + `h2`: 폴더별 `div.pick-list`, 그 아래 `폴더 추가` 줄(기존 `.field-row`). `section.panel[data-step="새 프로젝트"]` + `h2` `새 프로젝트` + `form.stack`(칸·순서·검사 그대로, A-127). 프로젝트 없는 보고서 담당 인계: `section.panel` + `h2`. 상세: `section.panel[data-step="프로젝트 상세"]`, 폴더·형식 줄 → `.field-row`, 그 안 담당 인계는 `h3`, 인계 폼 → `form.field-row`(첫 줄 설명은 `p`). `보관`(위험)·`복원`(보조) 버튼만 남기고 사유는 `ConfirmDialog`(5장 4번). `hr` 셋과 인라인은 지운다 |
| **실험·원료** `#/catalog` · `catalog/CatalogPage.tsx`, `experiments/ExperimentsPanel.tsx`, `experiments/ExperimentCombobox.tsx` | CatalogPage 42 인라인 flex(간격 4px) · ExperimentsPanel 57·82 인라인 flex, 64 체크 라벨, 새 실험 폼에 제목 없음 · ExperimentCombobox 49·56·58 인라인 | 등록 폼 → `form.field-row`. ExperimentsPanel: 찾기 줄 → `.field-row`, 새 실험 폼 위 `h3` `새 실험` + `form.field-row`(`만들기`가 이 화면의 주요 버튼). 콤보박스 → `.combo`·`.combo-list`(강조는 `aria-selected`로 CSS가 칠한다) |
| **실험** `#/experiments/{id}` · `experiments/ExperimentDetailPage.tsx`, `FormulationEntry.tsx`, `FormulationPicker.tsx`, `ResultTable.tsx`, `AttachmentsArea.tsx` | 303~315 머리 안에 입력칸(콤보박스) · 316~321 머리 아래 문단 셋 · 297 인라인 · 제목·목적·방법·결론이 구역 밖 · 326~347 인라인 확인 묶음 셋 · 410~416 줄 안 인라인 삭제 확인 · FormulationEntry 84·97·108·111 인라인, 121~123 인라인 테두리(둥글기 4px) · FormulationPicker 53·59 인라인 · ResultTable 42·69 인라인, 153·173 셀 오류에 `aria-invalid` 없음 · AttachmentsArea 53~55 최상위 구역인데 `.panel.quiet` + `h3` | `PageHead`(`title` = `[{번호}]`, `meta` = `<span role="status" aria-label="저장 상태" className="name">`), 버튼: 위험 `초안 폐기` → `이전 실험에서 불러오기` 아이콘 → 주요 `제출` + `Hint`. 머리 아래 한 줄: `{프로젝트 코드} · 실험일 … · 작성자 … · {초안 · 나만 볼 수 있습니다 \| 제출됨 · 모두 볼 수 있습니다}`. 오류 문단과 `불러오기 결과` 문단은 그 줄 다음에 그대로. 첫 구역 `section.panel.form-groups`에 제목·목적·방법 및 조건·고찰 및 결론(입력칸 `.wide`, `data-step`·`data-coach` 그대로). 확인 셋: 제출·폐기 → `ConfirmDialog`(5장 5·6번), 불러오기 → 창(4.3). 행 삭제 확인 → `ConfirmDialog`(7번). FormulationEntry: `.field-row`·`.combo`, 넣지 못한 번호 → `ul.chip-list` 안 `li.badge.danger`. FormulationPicker: `ul.listbox`, 현재 줄 `data-active`. ResultTable: `.field-row`·`.scroll-x`, 셀 오류 때 입력칸 `aria-invalid="true"` + `aria-describedby`, 문구에 `className="field-error"`(`role="alert"` 유지). AttachmentsArea: `.panel` + `h2` `첨부` |
| **배합표** `#/formulations` · `formulation-table/FormulationTablePage.tsx`, `formulation-table/MaterialCombobox.tsx`, `sidebar/StepSidebar.tsx` | 84~101 고르기에 구역·`h2` 없음 · 105·158·175·245·381·382 인라인 flex · 108·383 켜진 토글에 `primary` 클래스(주요 버튼이 여럿으로 보임) · 213 `.panel`·`h2` 없는 구역 · 281 인라인 · 296 `복사` 글자 버튼 · 377~421 `<details>` · MaterialCombobox 53·59·65·74 인라인 · StepSidebar 161~162 `<details>` 처리 | `section.panel[data-step="프로젝트·배합표 고르기"]` + `h2` + `.field-row`(프로젝트, 배합표, 추가·복사·수정 버튼과 펼친 폼). 단위 토글: `primary` 클래스를 빼고 `aria-pressed` 모양만. `section.panel[data-step="배합 구성"]` + `h2`. 끌기 칸 → `.drag-handle`. `복사` → `IconButton`(이름 `{배합번호} 복사`). `<details>` → `section.panel[data-step="기존 시트 붙여넣기"]` + `h2` `기존 시트 붙여넣기`(늘 보임, O-67), 미리보기는 `h3` `미리보기`. MaterialCombobox: `.combo` + `ul.combo-list.inline`, 낭독 전용 글 → `.sr-only`. StepSidebar: 162줄의 `details:not([open])` 갈래와 161줄 주석의 해당 구절 삭제 |
| **측정 결과** `#/analytics` · `analytics/ComparisonPage.tsx` | 233 `h2` 없는 `.panel` · 234·483 인라인 flex · 244~246 저장·삭제가 구역 안, `삭제`에 위험 모양 없음 · 252~257·299~303·369~373 인라인 확인 · 123 `window.confirm` · 267·283·291·410 인라인 목록 · 311 `.panel`·`h2` 없음 · 312 인라인 · 418 문단 안 `CSV 내려받기` · 489·496·499 인라인 | `PageHead` 버튼: 위험 `삭제`(내 표를 열었을 때) → 보조 `다른 이름으로 저장`(표를 열었을 때)·`CSV 내려받기`(표가 그려질 때) → 주요 `저장`(내 표·새 표). 쓰기 권한이 없으면 `CSV 내려받기`만. 조건·비활성 규칙은 지금 그대로. `저장한 표` 구역: `h2` + `.field-row`(선택칸, 표 이름). 확인 넷 → `ConfirmDialog`(5장 8~11번). 목록 → `.chip-list`. `section.panel[data-step="비교 표"]` + `h2` `비교 표` + `.scroll-x`. 배합 넣기 → `.field-row`·`.combo` |
| **검토하기** `#/reviews` · `reviews/ReviewInbox.tsx` | 63 목록에 구역·`h2` 없음 · 72~76 `margin` 인라인 · 82 `hr` · 83~88 주요 `승인`이 왼쪽, 화면에 `반려 사유` 입력 + `반려` | `section.panel[data-step="검토 요청 목록"]` + `h2`, 줄 버튼에 `className="pick"`. 검토 대상 구역 끝 `div.actions[data-step="결정"]`: 위험 `반려` → 주요 `승인`(맨 오른쪽). `반려` → `ConfirmDialog`(5장 14번). `hr`·인라인 삭제 |
| **사용자·권한** `#/permissions` · `permissions/PermissionsPage.tsx` | 82 문단 안 `Hint` 하나 · 191~193 `.panel.quiet` + `strong`, 인라인 flex · 124~125 사용자마다 `strong` 제목 · 126~130·233·238 인라인 · 143~147 화면에 `비활성화 사유` 입력 + 56 `window.confirm` · 149 사용자마다 주요 `저장`(주요 버튼 여럿) | `PageHead`의 `meta`에 `Hint`. `section.panel[data-step="계정 추가"]` + `h2` + `form.field-row`(주요 `계정 추가`). `section.panel` + `h2` `사용자` 안에 사용자마다 `section.panel.quiet[data-step]` + `h3`. 역할 줄 → `.field-row` + `.check-label`. `비활성화` → `ConfirmDialog`(5장 12번), 화면의 사유 칸 삭제. 사용자별 `저장`은 보조로(O-73). 이니셜 줄 → `.field-row` |
| **변경 이력** `#/audit` · `history/AuditPage.tsx` | 29~49 구역·`h2` 없음 | `section.panel[data-section="감사 범위"]` + `h2` + 선택칸(`data-coach` 유지), `section.panel[data-section="기록"]` + `h2` + 표 |
| **서버·백업** `#/operations` · `operations/OperationsPage.tsx` | 307 상태 묶음에 `.panel`·`h2` 없음 · 310·373 `h2.heading-body`(16px `h2`) · 319 `hr` · 326 `.stack` 구역, `h2` 없음 · 162·341·354·360·386 인라인 · 348 `새로 고침` 글자 버튼 · 290 `window.confirm` | `section.panel[data-section="상태"]` + `h2` `상태` + `.status-grid`, 카드 제목은 `h3`. `hr` 삭제. `section.panel[data-section="백업 실행"]` + `h2`. `section.panel[data-section="대기·실패 작업"]` + `h2`(클래스 없이). 인라인 → `.wide`·`.wrap-any`, 386의 폭 제한 삭제. `새로 고침` → `IconButton`. 점검 모드 끄기 확인 → `ConfirmDialog`(5장 13번, 백업 진행 중일 때만) |
| **홈** `#/` · `home/HomePage.tsx` | 54 `화면 설정` 글자 버튼(설정은 톱니바퀴 규칙) | `IconButton`(이름·툴팁 `화면 설정`, 아이콘 `settings`, 비활성 조건 그대로)로 바꾼다(O-68). 포커스 돌리기는 `head.current.querySelector('[aria-label="화면 설정"]')`(같은 파일의 `사용 방법` 방식). 머리(날짜 `h1`)·창은 그대로 |
| **로그인·암호 재설정** · `auth/LoginPage.tsx`, `auth/ResetPasswordPage.tsx` | LoginPage 6·61·76·80, ResetPasswordPage 12·59·63 인라인 | 감싸개 → `className="auth-box"`, 입력칸 → `.wide`. 머리줄·`PageHead` 없음(예외) |

예외(바꾸지 않음): `main.tsx` 145줄의 검토 전용 안내, 실험 284~288줄·서버·백업 301줄·보고서 편집 실패 안내 같은 불러오는 중·오류 상태(`h1` 없이 문단만).

### 4.1 보고서 열람 — `새 보고서 만들기` 창

`CopyPanel`을 `<dialog className="modal" aria-label="새 보고서 만들기">`로 바꾼다. 여는 방식·닫기·포커스는 `ConfirmDialog`와 같다(열 때만 그림, `dialog.close()`로 닫음).

- 본문: `가져올 항목` 묶음(체크박스 6개, `Hint` 유지), `새 보고서 업무일`.
- 아래 줄: 왼쪽 `취소`, 오른쪽 보조 `같은 실험 후속 기록`·`새 실험으로 복제`(주요 버튼 없음 **(가정)** — 둘 중 어느 것도 기본이 아니다). `Hint`(`실험번호는 다시 고릅니다.`) 유지.
- 성공: 창을 닫고 화면 머리 아래 `<p role="status">{번호} 초안을 만들었습니다(보고서 화면에서 이어서 쓰세요).</p>`. 실패: 창을 연 채 본문 아래 `role="alert"`.

### 4.2 알림 — `설정` 창

`NotificationsPage`가 `<dialog className="modal" aria-label="알림 설정">`을 열 때만 그린다(열 때마다 저장된 값에서 다시 시작한다). `NotificationSettings`의 `primary` 속성을 없애고 `onCancel?: () => void`를 더한다.

- `onCancel`이 있으면(알림 화면): 입력 묶음을 `div.modal-body`로, 맨 아래를 `div.modal-foot`(`취소` + 주요 `설정 저장`)로 그린다. 저장 성공 → `onSaved(p)` → 화면이 창을 닫고 `snackbar("알림 설정을 저장했습니다.")`. 실패 → 창 안 `role="alert"`.
- `onCancel`이 없으면(홈의 화면 설정 창): 지금과 같다(보조 `설정 저장`, 창 안 완료 문구).

### 4.3 실험 — `이전 실험에서 불러오기` 창

머리의 콤보박스와 인라인 `불러오기 확인`을 `Wizard`(`features/feedback/Wizard.tsx`) 한 단계로 바꾼다: `title="이전 실험에서 불러오기"`, 단계 `{ name: "실험 검색", ready: !!source, body }`, `finishLabel="불러오기"`, `onFinish` = 지금의 `doLoad` 뒤 창 닫기, `busy={working}`. `body`는 `<ExperimentCombobox label="실험 검색" hideLabel excludeId={exp.id} onPick={setSource} />`와 `<p className="notice warn">목적·방법이 덮어써집니다. 배합은 다시 골라야 합니다.</p>`. 결과 안내(`불러오기 결과`)는 화면에 그대로 보인다.

## 5. 확인 창 문구

`tone`을 안 적은 줄은 `danger`. 여는 버튼의 이름은 지금 그대로(2번 `정정`, 4번 `보관`·`복원`은 사유 칸이 빠지며 남는 버튼).

| # | 화면 · 여는 버튼 | `title` | `detail` | 사유 칸 | `confirmLabel` |
|---|---|---|---|---|---|
| 1 | 보고서 편집 · `삭제` | 작성중인 보고서를 삭제할까요? | — | — | 삭제 |
| 2 | 보고서(확정) · `정정` | 확정된 보고서를 정정할까요? | 새 개정본으로 고칩니다. | `정정 사유` | 정정 시작 (`primary`) |
| 3 | 보고서 편집 · 실험 `빼기` | {실험번호} 실험을 목록에서 뺄까요? | 목록에서만 빠집니다. 본문에 넣은 내용과 첨부는 남습니다. | — | 빼기 |
| 4 | 프로젝트 · `보관` / `복원` | {이름} 프로젝트를 보관할까요? / 복원할까요? | — | `상태 변경 사유` | 보관 / 복원(`primary`) |
| 5 | 실험 · `제출` | 실험을 제출할까요? | 제출하면 로그인한 모든 사람이 봅니다. 되돌릴 수 없습니다. 제출 뒤에도 계속 고칠 수 있습니다. | — | 제출 (`primary`) |
| 6 | 실험 · `초안 폐기` | 초안을 폐기할까요? | 폐기하면 목록에서 사라집니다. | `폐기 사유`(500자) | 폐기 |
| 7 | 실험 · `행 삭제`(결과가 있는 행만) | No.{n} 행을 삭제할까요? | 이 행의 결과 {N}개가 함께 지워집니다. | — | 삭제 |
| 8 | 측정 결과 · `삭제` | 저장한 표를 삭제할까요? | 저장한 표와 직접 입력한 행이 지워집니다. 실험 결과는 그대로입니다. | — | 삭제 |
| 9 | 측정 결과 · 항목 `빼기`(직접 입력 값이 있을 때만) | {항목} 항목을 뺄까요? | 직접 입력한 값 {n}개가 함께 지워집니다. | — | 빼기 |
| 10 | 측정 결과 · 직접 입력 행 `빼기`(값이 있을 때만) | {행 이름} 행을 뺄까요? | 직접 입력한 행이 지워집니다. | — | 빼기 |
| 11 | 측정 결과 · 다른 표 고르기(저장 안 한 변경이 있을 때만) | 저장하지 않은 변경을 버릴까요? | 버리고 다른 표를 엽니다. | — | 버리고 열기 |
| 12 | 사용자·권한 · `비활성화` | {표시명}({로그인명}) 계정을 비활성화할까요? | 이 사용자는 더 이상 로그인할 수 없습니다. 과거 기록은 그대로 남습니다. | `비활성화 사유` | 비활성화 |
| 13 | 서버·백업 · `점검 모드 끄기`(백업 진행 중일 때만) | 점검 모드를 끌까요? | 백업이 진행 중일 수 있습니다. | — | 점검 모드 끄기 |
| 14 | 검토하기 · `반려` | 이 개정본을 반려할까요? | — | `반려 사유` | 반려 |

1번의 질문과 3·5·7·8·9·10·12·13번의 설명은 지금 화면의 글 그대로이고, 나머지 질문·설명은 **(가정)** 이다.

## 6. 데이터 모델과 API 계약

**데이터 모델·API 변경 없음.** 새 끝점·필드·오류 코드가 없다. 창으로 옮겨도 아래 호출의 경로·본문·오류 처리(`showError(e)`)는 지금 코드 그대로 쓴다. 사유는 `ConfirmDialog`가 넘긴 값(trim됨)을 넣는다.

| 동작 | 지금 쓰는 호출(그대로) | 사유 |
|---|---|---|
| 보고서 삭제 | `discardNote(note_id)` | 없음(A-128) |
| 정정 시작 | `startAmendment(note_id, latest_finalized_revision_id, reason)` | 필수 |
| 실험 초안 폐기 | `discardExperiment(experimentId, reason, newRequestKey())` | 필수(서버 규칙) |
| 실험 제출 · 행 삭제 · 불러오기 | `submitExperiment` · `deleteRun` · `loadFrom`(`write()`로 감싼 지금 방식) | 없음 |
| 검토 반려 | `decide(id, { expected_review_version, target_revision_id, decision: "RETURN", reason })` | 필수 |
| 프로젝트 보관·복원 | `POST /projects/{id}/lifecycle` `{ target_status, expected_version, reason }` | 필수 |
| 사용자 비활성화 | `POST /users/{id}/deactivate` `{ reason }` | 필수 |
| 점검 모드 끄기 | `POST /operations/maintenance` `{ active: false, reason: "백업 중단 복구" }` | 고정 문구 |
| 새 보고서 만들기 | `POST /notes/{id}/copies` `{ mode: "NEW_EXPERIMENT" \| "FOLLOW_UP", items: string[], work_date }` | 없음 |
| 알림 설정 저장 | `PUT /notifications/preferences`(본문 = `Prefs`) | 없음 |
| 저장한 표 삭제 | `deleteComparison(id)`(404는 지금처럼 이미 지워진 것으로 처리) | 없음 |

## 7. 접근성

- **이름과 툴팁**: 아이콘 버튼의 `aria-label`과 툴팁 글자는 같다. 툴팁은 hover·키보드 포커스에서 보이고 Esc로 닫히며 비활성 버튼에도 보인다(`IconButton`이 맡는다). 줄마다 되풀이되는 버튼은 대상을 이름에 넣는다(`{배합번호} 복사`).
- **창**: 네이티브 `<dialog>` + `showModal()`(포커스 가두기·Esc·뒤 화면 비활성은 브라우저). 닫히면 연 버튼으로 포커스가 돌아온다. 연 버튼이 사라진 경우(행 삭제, 보고서 삭제)는 브라우저 기본 위치로 둔다(알려진 한계). 창 이름: `ConfirmDialog`는 질문 문장, 그 밖은 `aria-label`.
- **키보드**: 모든 동작이 Tab·Enter·Space로 된다. 창 안 순서는 본문 → `취소` → 확인. 사유가 비면 확인 버튼이 `disabled`.
- **누르는 영역**: 767px 이하에서 44px 이상(기존 전역 규칙이 `button`·`a.button`·`select`·`input`을 맡고, `IconButton`은 늘 44px, `.check-label`은 44px). 화면 머리는 좁으면 `.actions`가 다음 줄로 꺾인다(버튼 글자는 꺾이지 않는다).
- **색만으로 알리지 않는다**: 안 읽은 알림은 굵기 + 낭독 전용 `안 읽음`, 토글은 `aria-pressed`, 입력 오류는 `aria-invalid` + `.field-error` 문구, 위험 버튼은 글자가 동작을 말한다.
- **제목 순서**: 화면마다 `h1` 하나 → 구역 `h2` → 구역 안 `h3`. 건너뛰지 않는다.

## 8. 시험 계획

실행: `cd frontend && npm run typecheck && npm run lint && npm run test:e2e`(백엔드는 바뀌지 않아 `pytest`는 마지막에 한 번만). e2e는 고정 포트(8000·5173)를 써서 **한 번에 한 사람만** 돌린다.

### 8.1 새 시험 — `frontend/tests/e2e/screen-consistency.spec.ts` (AT-175로 제안, 0단계에서 실패하는 채로 먼저 쓴다)

화면마다 시험 하나(`화면 공통 배치: {화면 이름}`)를 만들어 묶음별로 `-g`로 골라 돌릴 수 있게 한다. 대상 15곳: 내 보고서, 보고서 찾기, 템플릿, 검토하기, 알림, 프로젝트, 실험·원료, 배합표(프로젝트를 고른 상태), 측정 결과, 사용자·권한, 변경 이력, 서버·백업, 보고서 편집, 실험, 보고서 열람(제출된 보고서). 준비 데이터는 `step-sidebar.spec.ts` 92~118줄과 `flat-design.spec.ts`의 `submittedNote` 방식. 1280px에서 화면마다:

1. `main.page h1`이 하나이고 `.page-head` 안에 있으며 `font-size` 24px · `line-height` 36px · `font-weight` 600.
2. `.page-head`의 상자(x, y, 너비, 높이 44px)가 첫 화면(내 보고서)과 ±1px로 같다. 보고서 편집도 같다.
3. `.page-head`와 `.note-card`의 위·아래 테두리 폭이 0이고, `main.page`의 첫 `.panel`은 위 테두리가 1px이다. 눈에 보이는 순서로 머리 바로 아래가 `.panel`인 화면(보고서 편집 포함)은 그 선의 y가 머리 아래 16px(±1)이다.
4. `main.page details`, `main.page summary`가 0개.
5. `main.page` 안에서(`.rich-body` 안 제외) `style`에 `font-size`·`font-weight`·`margin`·`display`·`gap`이 든 요소가 0개.
6. 보이는 `button`·`a.button`·`a.icon-button` 가운데 보이는 글자가 없는 것은 접근 가능한 이름이 있고, 안에 `role="tooltip"` 글자가 그 이름과 같다(제외: `button.hint`, `button.fab`).
7. 보이는 `.primary`가 1개 이하.

375px에서 화면마다: 보이는 `button`·`a.button`·`select`·`input`(체크박스·라디오·파일 제외)의 높이가 44px 이상, 문서 가로 넘침 없음.

### 8.2 기존 시험에 더할 확인(각 묶음이 자기 파일에)

- 확인 창 공통(실험 초안 폐기로): 사유가 비면 `폐기` 비활성, Esc로 닫히면 `초안 폐기`에 포커스, `폐기` 버튼은 위험 채움(`experiment-page.spec.ts`, `flat-design.spec.ts`).
- 알림 `설정`: 누르면 `알림 설정` 창, `취소` 뒤 다시 열면 바꾼 값이 남지 않음, 닫히면 `설정` 버튼에 포커스(`notifications.spec.ts`).
- 보고서 열람 `새 보고서 만들기` 창에서 복제(`note-copy.spec.ts`).

### 8.3 고쳐야 하는 기존 시험

| 파일(줄) | 지금 | 바꿀 것 | 단계 |
|---|---|---|---|
| `report-edit-ux.spec.ts` 39~40 | `header`의 아래 테두리 1px, 카드 `rowGap` 32px | 카드 안 `.panel.form-groups`의 위 테두리 1px·`rowGap` 32px | 0 |
| `report-edit-ux.spec.ts` 210, `report-page.spec.ts` 67·194, `review.spec.ts` 14 | `card.locator(".number")` | `card.getByRole("heading", { level: 1 })` | 0 |
| `report-page.spec.ts` 178~179, `review.spec.ts` 53~54 | `정정 사유` 채우고 `정정 시작` | 먼저 `정정`을 누르고 창에서 같은 순서 | 0 |
| `report-page.spec.ts` 140 | 구역 안 버튼 `빼기 확인` | 창 `…목록에서 뺄까요?`의 버튼 `빼기` | A |
| `note-copy.spec.ts` 25 | 글자 `이 보고서를 바탕으로 새 보고서 만들기` 누르기 | 버튼 `새 보고서 만들기` | A |
| `notifications.spec.ts` 26·52, `home-launcher.spec.ts` 688 | `summary` `알림 설정` | 버튼 `설정`(`exact: true`), 52줄은 그 버튼이 보이는지 | A |
| `projects.spec.ts` 28·71 | 상세 안 `상태 변경 사유` | `보관`을 누른 뒤 창 안 칸. 71줄은 `보관`·`복원` 버튼이 없는지로 | A |
| `experiment-page.spec.ts` 105·143, `experiment-results.spec.ts` 110·118, `formulation-drop.spec.ts` 185, `flat-design.spec.ts` 120 | `getByRole("group", { name: "제출 확인" \| "폐기 확인" \| "No.2 삭제 확인" })` | `getByRole("dialog", { name: 5장의 title })` | B |
| `result-comparison.spec.ts` 194·203~205 | `group` `… 빼기 확인`·`삭제 확인` | 창(5장 8·9번). 205줄의 글은 `detail`로 남는다 | B |
| `feedback.spec.ts` 183 | 화면의 `반려 사유` | `반려`를 누른 뒤 창 안 칸. `mobile-review.spec.ts`도 반려 흐름이 있으면 같이 | B |
| `permissions.spec.ts` 65~66·73~74 | `page.once("dialog")` + `{이름} 비활성화 사유` | `비활성화`를 누른 뒤 창 안 `비활성화 사유` → `비활성화` | B |
| `operations.spec.ts` 23~24 | `main hr` 1개, `백업 실행`이 `.panel`이 아님 | `main hr` 0개, `백업 실행`이 `.panel` | B |
| `import-wizard.spec.ts` 21 | `기존 시트 붙여넣기(이관)` 글자 누르기 | 줄 삭제(늘 보인다) | B |
| `step-sidebar.spec.ts` 309·325~326 | 누르면 `SUMMARY`에 포커스 | `TEXTAREA`(붙여넣을 표)에 포커스, 주석 고침 | B |

이름을 그대로 둔 버튼(`위로`·`아래로`·`{배합번호} 복사`·`새로 고침`·`화면 설정`)은 역할·이름 선택자가 그대로 통한다. `step-sidebar.spec.ts` 113~117줄의 화면별 첫 항목과 `coach-marks.spec.ts`의 단계 수는 **바뀌면 안 된다**(바뀌면 구현이 2.5를 어긴 것이다).

## 9. 작업 나누기와 순서

백엔드 작업은 없다. 프론트엔드를 세 덩어리로 나누고 파일이 겹치지 않게 한다. **0단계가 병합된 뒤** 묶음 A와 묶음 B를 동시에 진행한다. `styles.css`는 0단계만 고친다(묶음 작업 중 규칙이 더 필요하면 마무리 단계에 모아 넣는다). 경로는 `frontend/src/`와 `frontend/tests/e2e/` 아래다.

| 단계 | 고치는 파일(이 밖의 파일은 건드리지 않는다) |
|---|---|
| **0단계 — 공통 부품**(묶음 A 담당자가 먼저) | `styles.css`, `features/nav/PageHead.tsx`(새), `features/feedback/ConfirmDialog.tsx`(새), `features/home/icons.tsx`, `features/daily-notes/NoteCard.tsx` · 시험: `screen-consistency.spec.ts`(새), `report-edit-ux.spec.ts`, `review.spec.ts`, `report-page.spec.ts`의 67·178~179·194줄 |
| **묶음 A** — 내 보고서·보고서 열람·보고서 찾기·알림·템플릿·프로젝트·홈·로그인 | `features/reports/ReportsPage.tsx`·`IncludedExperiments.tsx`·`ExcerptDialog.tsx`, `features/history/NoteHistoryPage.tsx`·`CommentThread.tsx`, `features/body/BodyView.tsx`, `features/notifications/NotificationsPage.tsx`·`NotificationSettings.tsx`, `features/templates/TemplatesPage.tsx`, `features/measurements/MeasurementTemplatesPanel.tsx`, `features/projects/ProjectsPage.tsx`, `features/search/SearchPage.tsx`, `features/home/HomePage.tsx`, `features/auth/LoginPage.tsx`·`ResetPasswordPage.tsx`·`ResetLinkBox.tsx`, `features/formulation-table/ImportDialog.tsx`, `features/extraction-preview/ExtractionDialog.tsx`, `features/reviews/SubmitDialog.tsx` · 시험: `report-page.spec.ts`(140줄), `note-copy.spec.ts`, `notifications.spec.ts`, `home-launcher.spec.ts`, `projects.spec.ts` |
| **묶음 B** — 실험·원료·실험·배합표·측정 결과·검토하기·사용자·권한·변경 이력·서버·백업 | `features/catalog/CatalogPage.tsx`, `features/experiments/ExperimentsPanel.tsx`·`ExperimentDetailPage.tsx`·`ExperimentCombobox.tsx`·`FormulationEntry.tsx`·`FormulationPicker.tsx`·`ResultTable.tsx`·`AttachmentsArea.tsx`, `features/formulation-table/FormulationTablePage.tsx`·`MaterialCombobox.tsx`, `features/sidebar/StepSidebar.tsx`, `features/analytics/ComparisonPage.tsx`, `features/reviews/ReviewInbox.tsx`, `features/permissions/PermissionsPage.tsx`, `features/history/AuditPage.tsx`, `features/operations/OperationsPage.tsx` · 시험: `experiment-page.spec.ts`, `experiment-results.spec.ts`, `formulation-drop.spec.ts`, `flat-design.spec.ts`, `result-comparison.spec.ts`, `feedback.spec.ts`, `mobile-review.spec.ts`, `permissions.spec.ts`, `operations.spec.ts`, `import-wizard.spec.ts`, `step-sidebar.spec.ts` |
| **마무리**(한 사람) | 전체 `npm run test:e2e` · 백엔드 `pytest` 한 번 · `styles.css`에서 안 쓰게 된 `.heading-body` 삭제와 모아 둔 규칙 · 문서: 결정 기록(D-48, O-66~O-74), 구현 계획 T44, 추적표, 인수 시험 AT-175, `DESIGN.md`(부품 이름), `CHANGELOG.md`, `CLAUDE.md` 현재 단계 |

순서와 검증:

1. **0단계**: `screen-consistency.spec.ts`를 쓰고 실패를 확인 → 부품·CSS·`NoteCard` → `npm run test:e2e -- screen-consistency -g "보고서 편집"`과 `report-edit-ux`·`report-page`·`review`·`flat-design`·`coach-marks`·`step-sidebar` 통과.
2. **묶음 A·B**: 화면 하나씩 — 그 화면의 `screen-consistency` 시험이 실패하는지 확인 → 고침 → 그 화면의 기존 시험 파일 + `-g "{화면 이름}"` 통과. e2e를 한쪽이 도는 동안 다른 쪽은 `npm run typecheck`·`npm run lint`만 돌린다.
3. **마무리**: 전체 시험, 문서 갱신.

## 10. 위험 요소

| 위험 | 대비 |
|---|---|
| 창 안으로 옮긴 사유 칸·버튼 때문에 기존 시험 선택자가 많이 깨진다 | 8.3 표를 묶음별로 나눠 같은 변경에서 고친다. 버튼 이름은 5장에 고정 |
| `ConfirmDialog`를 `p`·`ul`·`tr` 안에 그리면 React가 DOM 중첩 경고를 내고 배치가 깨진다 | 3.2의 위치 규칙(구역 바로 아래 한 번) |
| 확인 실패 때 창이 닫혀 사유를 다시 써야 한다 | DESIGN.md 규칙대로 둔다(뒤 화면 오류가 가려지지 않게). 사유는 짧다 |
| 화면 머리 정렬을 `end` → `center`, 높이 44px로 바꿔 이미 `.page-head`를 쓰던 실험·보고서 열람이 몇 px 움직인다 | 의도한 변화. `screen-consistency` 2번이 고정한다 |
| `data-step` 요소를 구역으로 옮기다 이름·순서가 바뀌면 사이드바·코치마크 시험이 깨진다 | 2.5 규칙, `step-sidebar`·`coach-marks`를 0단계와 각 묶음 끝에 돌린다 |
| 묶음 A·B가 `styles.css`를 같이 고쳐 충돌한다 | 0단계에서 3.4를 한 번에 넣고 그 뒤로는 잠근다 |
| 분할 칸·칸 배율에서 모달이 한쪽 칸만이 아니라 화면 전체를 막는다 | 내보내기 창과 같은 기존 동작. 바꾸지 않는다 |
| 줄 번호가 구현 시점에 어긋난다 | 표의 컴포넌트·버튼 이름으로 찾는다 |

## 11. 범위 밖과 결정 필요

**범위 밖**: 서버·API·권한, 새 기능, 화면 주소·런처·탭·사이드바·코치마크의 동작, 어두운 모드, 목록 안에서 펼치는 편집 폼(`.panel.quiet`: 새 버전·수정·열 추가)의 방식.

**결정 필요**(번호는 O-65 다음으로 제안했고 결정 기록에는 아직 없다. 결정 시점은 모두 0단계 시작 전이며, 답이 없으면 임시 기준대로 구현한다):

| ID | 물음 | 임시 기준 |
|---|---|---|
| O-66 | 화면 제목(`h1`)을 런처 이름과 맞출지: `알림 보기`→`알림`, `프로젝트 관리하기`→`프로젝트`, `실험·원료 등록하기`→`실험·원료`, `배합표 정리하기`→`배합표`, `측정 결과 비교`→`측정 결과`, `사용자·권한 설정하기`→`사용자·권한`, `변경 이력 보기`→`변경 이력`, `서버·백업 관리하기`→`서버·백업` | 바꾸지 않는다 |
| O-67 | 배합표의 `기존 시트 붙여넣기`를 늘 보이는 `h2` 구역으로 둘지, 머리 버튼 → 모달 마법사(붙여넣기 → 미리보기 → 등록)로 옮길지 | 늘 보이는 `h2` 구역(화면 맨 아래) |
| O-68 | 홈의 `화면 설정` 글자 버튼을 톱니바퀴 아이콘으로 바꿀지 | 바꾼다. 이름·툴팁은 `화면 설정` 그대로 |
| O-69 | 지금 확인 없이 바로 실행되는 동작(보고서 템플릿·측정 템플릿 `사용 중지`, 의견 `철회`, 실험 `첨부 지우기`·`칸 지우기`·`비우기`)에 확인 창을 새로 붙일지 | 붙이지 않는다(동작이 바뀐다) |
| O-70 | 줄 안의 `빼기`·`제거`·`비우기`·`칸 지우기`·`행 삭제`·`열 빼기`·`첨부 지우기`·재설정 링크 `복사`를 아이콘으로 바꿀지 | 글자 그대로. 아이콘은 2.2 표뿐 |
| O-71 | 인라인 창 셋(보고서 `제출 확인`, `추출 결과 확인`, 홈 `화면 설정`)을 모달 `<dialog>`로 바꿀지 | 그대로(DESIGN.md가 인라인 창을 허용). 인라인 스타일만 정리 |
| O-72 | 탭 `새로 고침`의 브라우저 확인 창(`workspace/Workspace.tsx` 159줄 `window.confirm`)도 모달로 바꿀지 | 그대로(화면이 아니라 작업 공간 공통 동작) |
| O-73 | 사용자·권한에서 사용자마다 있는 주요 `저장`을 보조로 낮추고 `계정 추가`만 주요로 둘지 | 그렇게 한다 |
| O-74 | 측정 템플릿 목록의 `펼치기`·`접기`(버전별 항목을 숨김)를 늘 보이게 바꿀지 | 그대로(상세를 따로 불러오고 목록이 길어진다) |

검토 `반려`를 창으로 옮기는 것은 A-125의 "검토 반려 줄은 그대로"(정렬에 관한 문장)와 달라 보이지만, 뒤에 확정된 DESIGN.md `화면 공통 배치`의 "사유가 규칙인 동작(정정·실험 폐기·반려 등)은 같은 모달 안에 사유 칸"을 따랐다.
