# T45 화면 다듬기(사용자·권한, 간격, 사이드바, 알림) 구현 명세

> 설계 제안(책임자 요청 2026-11-19 반영, 구현 전) · 갱신: 2026-11-19 · 관련: [DESIGN.md](../../DESIGN.md), [T44 명세](t44-screen-consistency-spec.md), [결정 기록](../decisions/decision-log.md), [인수 시험](../testing/acceptance-and-operations.md), [API·권한](api-and-permissions.md)

프론트엔드 개발자와 백엔드 개발자가 이 문서만 보고 구현하기 위한 작업 지시서다. 책임자가 말한 것은 9장의 A-131~A-135 초안에 적었고, 부품·값·문구·작업 나누기는 **설계 제안 D-49~D-54**, 책임자 판단이 필요한 것은 **결정 필요 O-75~O-79**(임시 기준 포함)다. 이 번호들은 결정 기록에 아직 없다(마무리 단계에서 옮긴다). 요구사항에 없어 이 문서가 정한 것은 **(가정)** 으로 표시했다. 줄 번호는 `feat/report-edit-ux`의 48ff5ac 기준이며 조금 어긋날 수 있다. 아직 아무것도 구현·실행하지 않았다.

이 문서에서 쓰는 말:

- **구역**: 화면을 이루는 큰 묶음. 위 1px 선이 있는 `.panel` + `h2`.
- **묶음**: 구역 안의 작은 덩어리. `h3` 소제목으로 시작하는 덩어리, `.panel.quiet`, 보고서·실험 양식의 입력 묶음(제목·실험·결과 요약·본문).
- **단위**: 이 작업을 나눈 조각(T45-a ~ T45-f).
- **Aside 점검**: Aside 브라우저로 실제 화면을 열어 DOM 좌표·계산된 스타일을 재는 일. 화면 캡처는 되면 함께 남긴다(2026-11-19에 캡처는 CDP 시간 초과로 실패했고 DOM 측정은 됐다).

## 1. 목표와 끝난 모습

1. 사용자·권한 화면: 계정 추가 줄의 입력칸 셋과 버튼의 아래 선이 같다. 이니셜 설명은 `이니셜` 라벨 옆 물음표 툴팁에만 있다. 라벨은 `로그인 아이디`·`닉네임`이다. 사용자별 이니셜 줄에 확정된 이니셜 글자가 따로 보이지 않는다.
2. 모든 화면에서 구역 사이 간격과 구역 안 묶음 사이 간격이 각각 토큰 하나로 정해진다. 묶음 사이는 보고서 작성 화면과 같은 32px이다.
3. 사이드바 항목 앞 표시는 모든 화면에서 24px 원 안의 숫자다(완료한 단계만 체크). 번호 없는 점은 없다.
4. 알림 화면: 안 읽은 수는 `h1` 옆 숫자 배지 하나, 묶음마다 되풀이되던 건수 글은 없다. 항목 앞은 읽음 체크박스이고 읽은 항목의 글에는 취소선이 있다. `이 묶음 읽음`은 묶음 제목과 같은 줄 오른쪽 끝에 있다. 다른 화면으로 가는 동작은 툴팁 달린 아이콘 버튼이다. `설정` 아이콘은 톱니바퀴로 읽힌다.
5. 위 배치를 자동 검사가 고정하고, 각 단위는 Aside 점검을 거쳐야 끝난다.

**바꾸지 않는 것**: 데이터 모델, 권한 규칙, 화면 주소, 런처, `data-step`·`data-section`의 이름과 순서, `data-coach` 문구, API 필드 이름(`login_name`, `display_name`, `initials`). 백엔드 변경은 7장에 적은 것뿐이다.

## 2. 지금 상태(원인)

### 2.1 사용자·권한 화면 — `frontend/src/features/permissions/PermissionsPage.tsx`

| 책임자 지적 | 원인(파일:줄) | 상태 |
|---|---|---|
| 계정 추가 줄에서 이니셜 입력칸만 위로 올라간다 | 200~203줄: 안내 글 `<small className="caption">`이 `<label>` **안**에 있다. 라벨은 위로 쌓는 격자(`styles.css` 63줄)라 라벨 상자가 안내 글만큼 아래로 길어지고, 줄은 아래쪽 선 정렬(`styles.css` 65줄 `.field-row`)이라 그 라벨의 입력칸만 위로 밀린다 | 남아 있음 |
| 사용자별 이니셜 칸 밑 안내 글 | 241줄: `.field-row`의 직계 `small`(줄 전체를 차지, `styles.css` 66줄). 정렬은 깨지지 않지만 사용자마다 같은 글이 되풀이된다 | 남아 있음 |
| 확정된 이니셜을 칸 왼쪽에 또 보여 줌 | 238줄 `<span>{initials \|\| "이니셜 없음"}</span>` | 남아 있음 |
| 라벨 `로그인명`·`표시명` | 198·199줄. 같은 말이 `features/auth/LoginPage.tsx` 58·73줄(`로그인명`), 서버 오류 문구 `backend/apps/accounts/services.py` 91·96줄에도 있다 | 남아 있음 |
| 역할 셋(Manager 체크박스, Author·Approver 라디오)의 모양·줄이 다르다 | 130~138줄. 지금은 셋 다 `.check-label`(글자 오른쪽, 18px)이고 같은 줄이다 | **이미 해결됨**(48ff5ac). Aside 실측(1440px): 같은 줄, 세로 중심 차이 2px. 책임자 사진은 그 이전 빌드로 보인다 |
| `사용자` 아래 사용자 묶음 왼쪽 세로선 | `styles.css` 262줄 `.panel.quiet`에 왼쪽 선이 없다 | **이미 해결됨**(48ff5ac). Aside 실측: 왼쪽 테두리 없음 |

이미 해결된 둘은 코드를 고치지 않고 자동 검사로 고정한다(6.1). 남은 2px 차이는 브라우저 기본 바깥 여백(라디오와 체크박스가 다르다)에서 오며 이번에는 손대지 않는다(11장).

### 2.2 간격 — `frontend/src/styles.css`

Aside 실측(1440px)과 CSS를 맞춰 본 결과다.

| 곳 | 지금 간격 | 원인(줄) |
|---|---|---|
| 보고서 작성 화면의 입력 묶음 사이(책임자가 좋다고 한 기준) | 32px, 선 없음 | 286줄 `.panel.form-groups { gap: 32px }` |
| 실험 화면 첫 구역의 입력 묶음 사이 | 32px | 같은 규칙 |
| 구역과 구역 사이(대부분의 화면) | 앞 구역 끝 → 16px → 선 1px → 24px → `h2` (합 41px) | 239줄 `.page { gap: 16px }` + 260줄 `.panel`의 위 선·위 여백 24px |
| 알림 화면의 구역 사이 | 8px → 선 → 24px | `NotificationsPage.tsx` 44줄: 구역들을 `div.stack`으로 감쌌다. `.stack`의 간격은 8px(266줄) |
| 내 보고서(`#/daily`) | 16px(값은 같다) | 242·614줄: `main`이 격자가 아니라 세로 flex. 값을 따로 적어 뒀다 |
| 홈 | 24px | 500줄 `.page.home`(2열 배치의 칸 사이) |
| 구역 안 묶음 사이 — 사용자·권한의 사용자와 사용자 | 8px | 260줄 `.panel { gap: 8px }`. `.panel.quiet`(262줄)는 위 여백이 없다 |
| 구역 안 묶음 사이 — 프로젝트의 폴더 묶음, 보고서 열람 `검토 결정`·`바뀐 내용`, 배합표 `미리보기`, 실험·원료 `새 실험` | 8px | 부모(`.panel` 또는 `.stack`)의 간격 8px 그대로 |
| 묶음 안 — 프로젝트 폴더 묶음(`ProjectsPage.tsx` 90줄), 프로젝트 상세 `담당 인계`(219줄), 실험 `배합 고르기`(`FormulationPicker.tsx` 44줄) | 소제목과 내용 사이 0px | 감싸개에 클래스가 없어 격자 간격이 없다 |

정리하면 원인은 셋이다. ① 구역 안 묶음 사이를 정하는 규칙이 `.form-groups` 하나뿐이라 그 클래스를 안 쓴 화면은 8px이다. ② 구역을 `.page`의 직계가 아닌 감싸개에 넣으면 감싸개 간격을 따른다(알림). ③ 간격 값이 토큰 이름 없이 규칙마다 따로 적혀 있다.

### 2.3 사이드바 — `frontend/src/features/sidebar/StepSidebar.tsx`

- 60~62줄: 화면에 `data-step`이 하나라도 있으면 진행 순서 방식, 없으면 `data-section`을 읽는 구역 목차 방식이다.
- 189줄: 구역 목차 방식이면 표시 안을 비운다(`null`). `styles.css` 220줄 `.step-mark:empty`가 빈 표시를 10px 점으로 줄인다. 현재 항목은 포인트 채움(파란 점), 나머지는 흰 점이다.
- Aside 실측: 번호 원 — 사용자·권한, 프로젝트, 실험·원료, 배합표, 측정 결과, 템플릿, 검토하기(그리고 보고서 편집, 실험). 번호 없는 점 — 내 보고서, 서버·백업, 변경 이력, 보고서 찾기, 알림(그리고 보고서 열람).
- **맨 숫자로 그려지는 갈래는 코드와 현재 빌드 어디에서도 찾지 못했다.** 목록은 `list-style: none`(209줄)이라 `ol` 기본 번호가 나오지 않고, 가로 띠(227~236줄)에서도 원은 그대로다. 현재가 아닌 항목의 원은 1px 회색 테두리라 옅어서 맨 숫자처럼 보였을 가능성이 있다(추정, 확인 못 함). 본문에는 기본 번호가 붙는 `ol`이 있다(보고서 찾기 결과 `SearchPage.tsx` 88줄, 측정 템플릿 항목 `MeasurementTemplatesPanel.tsx` 176·220줄, 의견 이력 `CommentThread.tsx` 95줄). 이것들은 사이드바가 아니라 내용 목록이라 그대로 둔다.

### 2.4 알림 화면 — `frontend/src/features/notifications/NotificationsPage.tsx`

| 책임자 지적 | 원인(줄) |
|---|---|
| 머리 밑 `안 읽은 알림 N건` 문장 | 43줄 |
| 묶음마다 `알림 N건 · 안 읽음 N건` | 55줄 |
| `이 묶음 읽음`이 위·아래 어느 것의 버튼인지 헷갈린다 | 56줄: 건수 글 옆, 묶음 제목과 목록 사이 줄에 있다 |
| 항목 앞 검은 점 | 57줄 `<ul>` 기본 글머리(`styles.css` 150줄) |
| 회색 `안내` 배지와 밑줄 링크의 모양이 다르다 | 64줄: 검토 요청이 아닌 모든 알림에 상태 `INFO` → `안내` 배지가 붙는다(정보가 없다). 65줄: 백업 알림에만 글자 링크 `서버·백업 관리하기로` |
| `h1` 줄의 해처럼 보이는 아이콘 | 41줄 `설정` 아이콘 버튼. `features/home/icons.tsx` 27줄의 톱니바퀴(둥근 톱니 외곽 + 가운데 원에 옅은 면)가 24px에서 해로 읽힌다(Aside로 확인). 홈의 `화면 설정`도 같은 아이콘이다 |

백엔드 확인(`backend/apps/notifications/services.py`, `backend/apps/reviews/api.py`):

- 읽음으로 바꾸는 끝점만 있다(`POST /notifications/{id}/read`, `POST /notifications/read`). **안 읽음으로 되돌리는 끝점은 없다.**
- 목록의 `read`는 저장된 읽음 시각이 있거나, 사용자 설정 `auto_read_processed`가 켜져 있고 상태가 `PROCESSED`·`SUPERSEDED`이면 참이다(54·82줄). 뒤의 경우는 읽음 시각을 지워도 계속 읽음으로 나온다.
- 상단 종 아이콘의 숫자는 `frontend/src/main.tsx` 114~117줄에서 화면 주소가 바뀔 때만 다시 읽는다. 알림 화면에서 읽음 처리를 해도 종의 숫자는 그대로다.

## 3. 공통 규칙(모든 화면에 적용)

### 3.1 간격 토큰(D-49)

구역 사이와 구역 안 묶음 사이를 각각 토큰 하나로 정한다.

| 토큰 | 값 | 뜻 |
|---|---|---|
| `--gap-section` | `var(--space-lg)` = 16px | 구역과 구역 사이, 화면 머리와 첫 구역 사이의 빈칸. 그 다음에 구역 자신의 위 선 1px + 위 여백 24px이 온다(구역의 모양은 A-130 그대로) |
| `--gap-group` | `var(--space-xxl)` = 32px | 구역 안 묶음과 묶음 사이. 보고서 작성 화면의 입력 묶음 사이와 같은 값 |

그 밖의 간격은 지금 값 그대로다: 제목(`h2`·`h3`)과 그 아래 내용 사이, 묶음 안 항목 사이 8px(`--space-md`), 라벨과 입력칸 사이 4px(`--space-xs`).

`styles.css`에서 바꿀 것:

```css
/* :root 간격 토큰 아래에 더한다 */
--gap-section: var(--space-lg);  /* 구역 사이 */
--gap-group: var(--space-xxl);   /* 구역 안 묶음 사이 */

/* 값은 그대로, 숫자 대신 토큰으로 */
.page { gap: var(--gap-section); }            /* 239줄 */
.page.reports { gap: var(--gap-section); }    /* 614줄 */
.note-card { gap: var(--gap-section); }       /* 285줄 */
.panel.form-groups { gap: var(--gap-group); } /* 286줄 */

/* 새 규칙 */
/* 구역 여럿을 감싸는 묶음(알림 목록): .page와 같은 간격 */
.sections { display: grid; gap: var(--gap-section); }
/* 구역 안 묶음: 소제목(h3), .panel.quiet, h3로 시작하는 덩어리는 앞 내용과 32px(부모 간격 8px + 24px). 구역 제목(h2) 바로 다음은 8px 그대로 */
:is(.panel:not(.form-groups), .stack) > :is(h3, .panel.quiet, :has(> h3:first-child)):not(:first-child, h2 + *) { margin-top: calc(var(--gap-group) - var(--space-md)); }
```

- `.panel`(260줄)은 고치지 않는다. 위 선 1px·위 여백 24px·안쪽 간격 8px 그대로다.
- 홈(`.page.home`, 500줄)은 2열 배치라 예외로 둔다 **(가정)**.
- 구역은 `.page`·`.note-card`·`.sections`의 직계 자식으로만 둔다. 다른 감싸개(`.stack` 등)에 구역을 넣지 않는다.
- `h3`로 시작하는 덩어리의 감싸개에는 `.stack`을 붙여 소제목과 내용 사이를 8px로 한다.

화면 코드에서 고칠 곳(이 규칙이 닿게):

| 파일:줄 | 바꿀 내용 |
|---|---|
| `features/notifications/NotificationsPage.tsx` 44 | `className="stack"` → `className="sections"`(`data-section="알림 목록"`은 그대로) |
| `features/projects/ProjectsPage.tsx` 90 | 폴더 묶음 `div[role="group"]`에 `className="stack"` |
| `features/projects/ProjectsPage.tsx` 219 | `className={projectId ? "stack" : "panel"}` |
| `features/experiments/FormulationPicker.tsx` 44 | 감싸개 `div`에 `className="stack"` |

위 표는 코드를 읽어 찾은 것이다. 6.1의 자동 검사가 15개 화면을 돌며 나머지를 찾아 주므로, 검사가 짚은 곳은 같은 방법(감싸개를 `.sections` 또는 `.stack`으로)으로 고친다.

### 3.2 라벨 옆 설명(D-50)

입력칸 **밑**(라벨 안)에 안내 글을 두지 않는다. 한 줄 양식(`.field-row`) 칸의 설명은 라벨 글자 옆 물음표(`Hint`, `features/nav/Hint.tsx`)로 옮긴다.

`Hint`는 `<button>`이라 `<label>` 안에 넣으면 라벨이 입력칸이 아니라 그 버튼에 묶인다. 그래서 라벨과 입력칸을 나눠 쓴다.

```tsx
<div className="field">
  <span className="label-row">
    <label htmlFor={id}>이니셜</label>
    <Hint id={hintId} text={INITIALS_HELP} />
  </span>
  <input id={id} aria-describedby={hintId} … />
</div>
```

`styles.css`에 더할 것(`.field`는 267줄에 이미 있고 지금 쓰는 곳이 없다):

```css
/* 라벨 옆 물음표: 줄 높이는 다른 라벨(21px)과 같게 두고 24px 버튼은 넘치게 둔다 */
.label-row { display: inline-flex; align-items: center; gap: var(--space-xs); height: var(--line-label); }
/* 767px 이하 블록(399~412줄) 안에 */
.label-row { height: auto; }
.field { margin-bottom: var(--space-md); min-width: 0; }
.field > :is(input, select) { width: 100%; }
```

### 3.3 구역 머리 줄(D-52)

구역 전체에 적용되는 버튼은 구역 제목과 같은 줄 오른쪽 끝에 둔다. 화면 머리(`.page-head`: 왼쪽 `h1`, 오른쪽 버튼)와 같은 문법이다. 이번에는 알림 화면만 쓴다(다른 화면을 이 모양으로 옮기지 않는다).

```css
.panel-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-md) var(--space-lg); min-height: 40px; }
.panel-head > button { margin-left: auto; }
```

## 4. 단위별 바꿀 내용

### 4.1 T45-a 사용자·권한 화면과 용어

`features/permissions/PermissionsPage.tsx`:

1. **계정 추가 줄**(197~205줄): 라벨 글자 `로그인명` → `로그인 아이디`, `표시명` → `닉네임`. 이니셜 칸을 3.2의 구조로 바꾸고 202줄의 `small`을 지운다. 입력칸의 `aria-label="이니셜"`·`maxLength`·대문자 변환은 그대로.
2. **사용자별 이니셜 줄**(236~244줄): 238줄 `span`과 241줄 `small`을 지운다. 이니셜 칸을 3.2의 구조로 바꾼다(입력칸의 `aria-label="{닉네임} 이니셜"` 그대로, `id`는 `useId()`). 남는 순서: 이니셜 칸 → `이니셜 저장` → 오류 문단.
3. **설명 글**(17줄 `INITIALS_HELP`): 두 곳 모두 같은 글 하나를 쓴다 **(가정)** — `영문 2~5자. 보고서 번호 앞에 붙습니다(예: HGD-261111-1). 바꿔도 이미 만든 보고서 번호는 그대로입니다.`
4. **역할 줄·세로선**: 코드를 고치지 않는다(이미 해결). 6.1의 검사만 더한다.

용어(O-76 임시 기준: 화면에 보이는 모든 곳을 같이 바꾼다):

- `features/auth/LoginPage.tsx` 58·73줄: `로그인명` → `로그인 아이디`.
- 서버 오류 문구 2개는 T45-e(7.1).
- 확인 창 제목 `{닉네임}({로그인 아이디}) 계정을 비활성화할까요?`는 값만 보이므로 그대로.

### 4.2 T45-b 간격 토큰

3.1 전부. 화면 코드는 3.1의 표 네 곳과 자동 검사가 짚는 곳.

### 4.3 T45-c 사이드바 번호 통일(D-51)

`features/sidebar/StepSidebar.tsx`:

- 189줄: 방식과 상관없이 `{ok ? <LauncherIcon id="check" /> : i + 1}`. 구역 목차 방식에서는 `ok`가 늘 거짓이라 숫자만 나온다.
- 173줄: 목록 요소는 늘 `ol`(번호가 붙으므로).
- 그대로 두는 것: 두 방식의 구분(60~62줄), `nav`의 이름(`진행 순서` / `이 화면의 구역`), `aria-current` 값, 누를 때의 포커스 동작, 완료 체크(진행 순서 방식에서만) **(가정: 책임자가 말한 통일 대상은 점과 숫자이고, 완료 체크는 A-108 그대로 둔다)**.

`styles.css` 220줄 `.step-mark:empty { … }`를 지운다.

### 4.4 T45-d 알림 화면(D-52·D-53)

`features/notifications/NotificationsPage.tsx`의 끝난 모습:

```
main.page
├─ PageHead  title="알림 보기"
│    meta    안 읽은 수 배지(0이면 없음)
│    버튼    보조 `모두 읽음`(안 읽음이 있을 때) · `설정` 아이콘
├─ div.sections[data-section="알림 목록"]
│   └─ section.panel[aria-label={묶음 이름}]            ← 묶음마다
│        ├─ div.panel-head
│        │    ├─ h2  묶음 제목
│        │    └─ button `이 묶음 읽음`                   ← 보고서별 보기이고 그 묶음에 안 읽음이 있을 때만
│        └─ ul.check-list
│             └─ li.unread | li.read
│                  ├─ label.check-label  input[type=checkbox] + span.check-text(알림 글)
│                  ├─ span.badge         상태(있을 때)
│                  ├─ 이동 아이콘 버튼    (백업 알림)
│                  └─ ResetRequest       (암호 재설정 요청 — 지금 그대로)
└─ p `알림이 없습니다.`                                  ← 0건일 때(지금 그대로)
```

1. **안 읽은 수**: 43줄 문단을 지운다. `PageHead`의 `meta`에 `<UnreadBadge badge={{ unread, show_badge: true }} />`(`features/home/LauncherGrid.tsx`의 기존 부품 — 종 아이콘 위 배지와 같은 모양·같은 이름 `안 읽은 알림 N건`, 0이면 그리지 않는다). 메뉴 배지를 끄는 설정(`show_unread_badge`)과 상관없이 보인다 **(가정)**.
2. **묶음 건수 글**: 55줄 `small`을 지운다. 대신할 글은 두지 않는다(건수는 목록이, 안 읽음은 체크박스가 보여 준다).
3. **`이 묶음 읽음`**: 글자·동작 그대로, 자리만 `div.panel-head` 안 `h2` 오른쪽. 시간순 보기에서는 묶음이 하나뿐이라 `모두 읽음`과 같으므로 그리지 않고, `h2.sr-only`는 `panel-head` 없이 그대로 둔다 **(가정)**.
4. **읽음 체크박스**: `ul`에 `className="check-list"`. 항목마다 `<label className="check-label">` 안에 체크박스와 알림 글(`span.check-text`).
   - 체크박스: `checked={n.read}`, 이름 `aria-label="{알림 글} 읽음"`. 체크하면 지금의 `markRead([n.id])`(= `POST /notifications/read` `{ ids: [id] }`) → 목록 다시 읽기. 실패하면 `showError(e)`로 알린다(체크는 서버 값에 묶여 있어 저절로 안 읽음으로 남는다).
   - **읽은 항목(O-75 임시 기준)**: 체크된 채 `disabled`. 되돌리기는 없다.
   - 읽은 항목 `li.read`: 글에 취소선 + 보조 글자색. 안 읽은 항목 `li.unread`: 굵게(지금 그대로). T44가 넣은 낭독 전용 글 `안 읽음 `(61줄)은 지운다(체크박스 상태가 대신 말한다).
   - 알림 글의 구성(62~63줄)은 그대로다.
5. **상태 배지**: `안내`(`INFO`)는 그리지 않는다. `처리 필요`는 `badge info`, `이미 처리됨`·`이전 버전(새 개정본 있음)`은 `badge`. 글자는 지금 그대로.
6. **이동 아이콘**: 65줄의 글자 링크를 `<IconButton label="서버·백업 관리하기로 이동" href="#/operations" icon={<LauncherIcon id="operations" />} />`로 바꾼다(`features/nav/IconButton.tsx`, 툴팁 = 이름). 배지 다음에 붙여 두고 오른쪽 끝으로 밀지 않는다. 보고서 알림에는 이동 아이콘을 새로 붙이지 않는다(O-79).
7. **종 아이콘 숫자 맞추기**: `NotificationsPage.tsx`에서 `export const NOTIFICATIONS_CHANGED = "eln:notifications-changed"`를 내보내고, 읽음 처리가 끝날 때마다 `window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED))`. `frontend/src/main.tsx` 114~117줄의 효과가 이 이벤트에도 `/notifications/summary`를 다시 읽는다(`features/daily-notes/api.ts`의 `REPORTS_CHANGED`와 같은 방식).
8. **`설정` 아이콘**(D-53, `features/home/icons.tsx` 27줄 `settings`): 각진 톱니 8개, 가운데 구멍을 크게, 옅은 면은 가운데 원이 아니라 몸통 고리에 둔다. 시작 그림(좌표는 그려 보지 않았다 — Aside 점검에서 24px로 보고 다듬는다):

```tsx
settings: <>
  <path d="M12 2.2V5.8M12 18.2V21.8M2.2 12H5.8M18.2 12H21.8M5.07 5.07L7.62 7.62M18.93 5.07L16.38 7.62M5.07 18.93L7.62 16.38M18.93 18.93L16.38 16.38" strokeWidth="2.6" strokeLinecap="butt" />
  <circle cx="12" cy="12" r="4.5" strokeWidth="3.4" opacity=".35" />
  <circle cx="12" cy="12" r="6.2" />
  <circle cx="12" cy="12" r="2.8" />
</>,
```

   조건: 톱니는 끝이 각지고 몸통에 붙어 있다(떨어진 가는 선이면 해로 읽힌다), 구멍 반지름 2.8 이상, 듀오톤(주선 + 35% 면) 유지. 홈의 `화면 설정`도 같이 바뀐다.

`styles.css`에 더할 것:

```css
.check-list { list-style: none; margin: 0; padding: 0; display: grid; }
.check-list > li { display: flex; flex-wrap: wrap; align-items: center; gap: 0 var(--space-md); margin: 0; min-height: 44px; }
.check-list .check-label { color: var(--c-text); font-size: var(--font-body); line-height: var(--line-body); }
.check-list .read .check-text { text-decoration: line-through; color: var(--c-text-sub); }
```

홈의 최근 알림(`features/home/RecentNotifications.tsx`), 런처 배지(`LauncherGrid.tsx`), 상단 줄(`features/nav/TopBar.tsx`)은 고치지 않는다.

## 5. 데이터 모델과 API 계약

데이터 모델 변경은 없다. 공통: 경로 앞은 `/api/v1`, 성공 본문은 `{ "data": …, "meta": {} }`, 오류 본문은 `{ "error": { "code": string, "message": string, "fields": object, "request_id": string } }`. 변경 요청에는 `X-CSRFToken` 헤더가 필요하다.

### 5.1 지금 쓰는 계약(그대로)

| 호출 | 요청 | 응답 |
|---|---|---|
| `GET /notifications` | — | 200, `data`: 알림 배열(최신순, 최대 100건) |
| `POST /notifications/read` | `{ "ids": string[] }` 또는 `{}`(내 알림 전부) | 200, `data: { "updated": number }`. 남의 알림·없는 id는 조용히 건너뛴다 |
| `POST /notifications/{id}/read` | `{}` | 204, 본문 없음. 없거나 남의 알림이면 404 `RESOURCE_NOT_FOUND` |
| `GET /notifications/summary` | — | 200, `data: { "unread": number, "show_badge": boolean }` |
| `POST /users` | `{ "login_name": string, "display_name": string, "initials"?: string }` | 지금 그대로 |
| `PATCH /users/{id}` | `{ "initials": string, "reason": string }` | 지금 그대로 |

알림 한 건의 필드:

| 필드 | 타입 | 뜻 |
|---|---|---|
| `id` | string(UUID) | |
| `kind` | string | `REVIEW_REQUESTED`·`REVIEW_APPROVED`·`REVIEW_RETURNED`·`BACKUP_DUE`·`PASSWORD_RESET_REQUESTED` |
| `created_at` | string(ISO 8601) | |
| `read` | boolean | 읽음 시각이 있거나 자동 읽음 설정에 해당 |
| `accessible` | boolean | 거짓이면 아래 값들이 `null` |
| `target_type` | string | `note_revision` 등 |
| `target_id`, `note_id` | string 또는 null | |
| `subject`, `title`, `display_number` | string 또는 null | |
| `revision_no` | number 또는 null | |
| `state` | string | `ACTION_NEEDED`·`PROCESSED`·`SUPERSEDED`·`INFO`·`UNKNOWN` |
| `group` | string | 보고서 id, `system`, `restricted` |

### 5.2 조건부 — O-75가 "되돌리기를 허용한다"로 정해질 때만

임시 기준(막는다)에서는 아래를 만들지 않는다.

**`POST /notifications/{id}/unread`** — 내 알림 하나의 읽음 시각을 지운다.

- 요청 본문: `{}`(내용은 보지 않는다).
- 성공: 204, 본문 없음. 이미 안 읽음이어도 204.
- 오류: 없는 id이거나 남의 알림이면 404 `RESOURCE_NOT_FOUND`(`"대상을 찾을 수 없습니다."`, 둘을 구분하지 않는다). 인증·CSRF 오류는 다른 끝점과 같다.
- 검토 전용 세션에서도 허용한다(읽음 끝점과 같게).
- 감사기록은 남기지 않는다(읽음 끝점과 같게).

**`GET /notifications` 항목에 `auto_read: boolean` 추가** — 사용자 설정 `auto_read_processed` 때문에 읽음으로 보이는 알림이면 참(읽음 시각이 있어도 참). 이런 알림은 읽음 시각을 지워도 계속 읽음이므로 화면은 체크박스를 체크된 채 비활성으로 둔다.

화면(그때의 T45-d 추가분): 읽은 항목의 체크박스는 `disabled={n.auto_read}`. 체크를 풀면 `POST /notifications/{id}/unread` → 목록 다시 읽기 → `NOTIFICATIONS_CHANGED`.

## 6. 화면 확인(D-54)

### 6.1 자동 검사 — `frontend/tests/e2e/screen-consistency.spec.ts`

기존 화면별 시험(15개 화면, 1280px)의 `measure()`에 아래를 더한다. 모두 `main.page` 안의 보이는 요소만 본다.

| # | 검사 | 합격 | 넣는 단위 |
|---|---|---|---|
| 1 | 구역 사이: 앞 형제 요소가 있는 `.panel:not(.quiet)`마다 `위쪽 y − 앞 형제 아래쪽 y` | 16px ±1, 위 테두리 1px, 위 여백 24px | T45-b |
| 2 | 묶음 사이: 부모가 `.panel`(`.form-groups` 제외) 또는 `.stack`이고, 자신이 `h3`·`.panel.quiet`·첫 자식이 `h3`인 요소이며, 앞 형제가 있고 그 앞 형제가 `h2`가 아닌 것마다 `위쪽 y − 앞 형제 아래쪽 y` | 32px ±1 | T45-b |
| 3 | 입력 묶음 사이: `.panel.form-groups`의 `row-gap` | 32px | T45-b |
| 4 | 왼쪽 선 없음: 모든 `.panel`의 왼쪽 테두리 폭 | 0px | T45-b |
| 5 | 사이드바 표시: `.step-sidebar .step-mark`마다 크기·모양·내용 | 24×24px, 둥글기 50%, 내용은 차례대로 `1…n`의 숫자이거나 `svg`(완료 체크). 빈 표시 0개 | T45-c |
| 6 | 한 줄 입력칸 아래 선: `.field-row`의 직계 `label`·`.field` 안에 있는 `input`(체크박스·라디오 제외)·`select`의 아래쪽 y | 그 `label`·`.field`의 아래쪽 y와 ±1px | T45-a |
| 7 | 체크박스·라디오: `label`의 직계 `input[type=checkbox]`·`input[type=radio]`마다 | 크기 18×18px, 라벨 글자(텍스트 범위의 사각형)의 왼쪽이 입력의 오른쪽보다 같거나 크고, 세로 중심 차이 2px 이하 | T45-a |

1번의 "앞 형제"는 화면에 보이는 순서 기준이다: 위치가 고정되어 흐름에서 빠진 요소(예: 내 보고서 `#/daily`의 `.fab-dock`, `position: fixed`·`sticky`·`absolute`)와 크기 0인 요소는 건너뛴다.

실패 문구에는 화면 이름과 요소(태그·이름·잰 값)를 넣는다. 각 단위는 자기 검사를 먼저 넣어 **실패를 확인한 뒤** 고친다. 1·2번은 고치기 전 알림·사용자·권한·프로젝트 등에서, 5번은 번호 없는 점을 쓰는 여섯 화면에서, 6번은 사용자·권한에서 실패해야 한다. 7번과 4번은 지금도 통과해야 한다(통과하지 않으면 2.1의 "이미 해결됨"이 틀린 것이므로 고치기 전에 보고한다).

### 6.2 단위별 e2e(자기 파일에)

| 단위 | 파일 | 더하거나 고칠 확인 |
|---|---|---|
| T45-a | `permissions.spec.ts` | 57·58·85·86줄 라벨을 `로그인 아이디`·`닉네임`으로. 92줄 `toContainText("ZQ")` → 이니셜 입력칸 `toHaveValue("ZQ")`, 100줄 `span` 찾기 → 입력칸 `toHaveValue("ZR")`. 새 확인: 계정 추가 구역과 사용자 구역에 `영문 2~5자` 글이 보이지 않다가 `이니셜` 옆 `설명` 버튼에 포커스하면 툴팁에 보인다. 사용자 구역에 `이니셜 없음`·확정 이니셜 글자가 따로 없다. 계정 추가 줄의 입력칸 셋과 `계정 추가` 버튼의 아래쪽 y 차이 1px 이하. Manager·Author·Approver 세 입력의 세로 중심 차이 2px 이하 |
| T45-a | `helpers.ts` 6, `login.spec.ts` 6·14·24·26·35, `feedback.spec.ts` 80, `notifications.spec.ts` 77, `step-sidebar.spec.ts` 89·280, `workspace-tabs.spec.ts` 313 | `getByLabel("로그인명")` → `getByLabel("로그인 아이디")` |
| T45-c | `step-sidebar.spec.ts` | 새 확인: 서버·백업(구역 목차)의 표시 글이 `["1", "2", "3"]`, 보고서 편집(진행 순서)도 숫자, 두 화면의 표시 크기가 같다 |
| T45-d | `notifications.spec.ts` | 새 시험: 안 읽은 알림이 있는 사용자로 — `h1` 옆 배지 숫자 = 종 아이콘 배지 숫자, `안 읽은 알림 N건` 문단과 `알림 N건` 글이 없음, 목록 글머리 없음(`list-style-type: none`), `안내` 글자 없음. 항목의 체크박스를 체크 → 체크됨·비활성, 글의 `text-decoration-line`이 `line-through`, `h1` 배지와 종 배지가 같이 1 줄어든다. `이 묶음 읽음`이 묶음 제목과 같은 줄(세로 범위가 겹침)이고 제목보다 오른쪽 |
| T45-d | `operations.spec.ts` 41 | 링크 이름이 `서버·백업 관리하기로 이동`이 된다(지금 선택자는 부분 일치라 그대로 통과). 툴팁 글자 = 이름 확인을 더한다 |
| T45-d | `review.spec.ts` 49~50 | 고치지 않아도 통과해야 한다(버튼 이름·구역 이름 그대로) |

### 6.3 Aside 점검(모든 단위의 완료 조건)

1. **새 빌드인지 먼저 확인한다.** 책임자가 이전 빌드의 화면을 본 일이 있었다. 점검할 서버를 지금 코드로 다시 띄우고, 화면에서 `getComputedStyle(document.documentElement).getPropertyValue("--gap-group")`이 `32px`로 나오는지(T45-b가 들어간 빌드인지) 본다.
2. 1440×900에서 단위별 항목을 DOM 좌표·계산된 스타일로 재고 값을 적는다. 화면 캡처는 되면 함께 남기고, 실패하면 잰 값 표를 증빙으로 쓴다.

| 단위 | 재는 것 |
|---|---|
| T45-a | 사용자·권한: 계정 추가 줄 네 요소의 아래쪽 y, `이니셜` 라벨과 물음표의 위치(같은 줄), 툴팁 글, 사용자 구역에 이니셜 글자 중복 없음, 역할 세 입력의 중심 y, 사용자 구역 왼쪽 테두리. 로그인 화면 라벨 |
| T45-b | 화면 다섯 곳 이상(보고서 편집, 사용자·권한, 프로젝트, 알림, 보고서 열람)에서 구역 사이 16px·묶음 사이 32px. 보고서 편집의 값이 고치기 전과 같은지 |
| T45-c | 번호 원이던 화면 둘과 점이던 화면 둘에서 표시 크기·내용. 접힌 상태·편 상태·가로 띠(칸 폭 767px 이하) |
| T45-d | 알림: `h1` 배지와 종 배지 숫자, 체크 전후의 체크박스·취소선, `이 묶음 읽음` 위치, 이동 아이콘 툴팁, 보고서별·시간순 보기 둘 다. `설정` 아이콘이 톱니바퀴로 읽히는지는 사람이 눈으로 본다(홈의 `화면 설정`도) |

## 7. 백엔드 작업(T45-e)

### 7.1 늘 하는 것 — 용어(O-76 임시 기준)

`backend/apps/accounts/services.py`의 오류 문구 둘만 바꾼다. 필드 키(`login_name`)와 상태 코드(422)는 그대로다.

| 줄 | 지금 | 바꿀 글 |
|---|---|---|
| 91 | `로그인명과 표시명을 입력하세요.` | `로그인 아이디와 닉네임을 입력하세요.` |
| 96 | `이미 사용 중인 로그인명입니다.` | `이미 사용 중인 로그인 아이디입니다.` |

이 문구를 단언하는 시험은 찾지 못했다(`backend/tests`, `frontend/tests` 검색). `pytest -q`로 확인한다.

### 7.2 조건부 — O-75가 "되돌리기를 허용한다"일 때만

- `backend/apps/notifications/services.py`: `mark_unread(actor, notification_id)` — 받는 사람이 `actor`인 그 알림의 `read_at`을 `None`으로. 해당 행이 없으면 `NotFoundError`. 목록 항목 두 곳(`_system_item`, `list_notifications`)에 `auto_read` 키를 더한다(이미 계산하는 값).
- `backend/apps/reviews/api.py`: `path("notifications/<uuid:nid>/unread", …)`, `POST`, 204.
- `backend/apps/authorization/mode_policy.py` 20줄: 검토 전용 세션 허용 경로에 `notifications/{id}/unread`를 더한다.
- 시험(`backend/tests/integration/test_notifications.py`, `backend/tests/security/test_mobile_mode.py`): 읽음 → 되돌리기 → 목록 `read` 거짓, 두 번 불러도 204, 남의 알림 404이고 그 알림은 그대로, 자동 읽음 대상은 되돌려도 `read` 참·`auto_read` 참, 검토 전용 세션 204.
- 문서: `docs/design/api-and-permissions.md`의 알림 표에 한 줄.

## 8. 작업 나누기와 순서

경로는 `frontend/src/`, `frontend/tests/e2e/`, `backend/` 아래다. 적지 않은 파일은 건드리지 않는다.

| 단위 | 고치는 파일 | 백엔드 |
|---|---|---|
| **T45-b 간격 토큰** | `styles.css`(`:root` 토큰, 239·285·286·614줄, 새 규칙 둘), `features/notifications/NotificationsPage.tsx`(44줄 한 곳), `features/projects/ProjectsPage.tsx`(90·219줄), `features/experiments/FormulationPicker.tsx`(44줄), 자동 검사가 짚는 화면 파일 · 시험: `screen-consistency.spec.ts`(검사 1~4) | 없음 |
| **T45-c 사이드바 번호** | `features/sidebar/StepSidebar.tsx`(173·189줄), `styles.css`(220줄 삭제) · 시험: `screen-consistency.spec.ts`(검사 5), `step-sidebar.spec.ts` | 없음 |
| **T45-a 사용자·권한과 용어** | `features/permissions/PermissionsPage.tsx`, `features/auth/LoginPage.tsx`, `styles.css`(`.label-row`, 767px 블록의 `.field`) · 시험: `screen-consistency.spec.ts`(검사 6·7), `permissions.spec.ts`, 6.2의 `로그인명` 선택자 파일들 | 없음(문구는 T45-e) |
| **T45-d 알림 화면** | `features/notifications/NotificationsPage.tsx`, `features/home/icons.tsx`(`settings`), `main.tsx`(114~117줄 효과), `styles.css`(`.panel-head`, `.check-list` — 파일 맨 끝에) · 시험: `notifications.spec.ts`, `operations.spec.ts` | 임시 기준에서는 없음 |
| **T45-e 백엔드** | `backend/apps/accounts/services.py`(91·96줄). 조건부: 7.2의 파일들 | **있음** |
| **T45-f 마무리**(한 사람) | 전체 `npm run typecheck && npm run lint && npm run test:e2e`, `pytest -q`, Aside 점검 기록 · 문서: 결정 기록(9장), 인수 시험(9장), 추적표(NFR-006·FR-020 줄에 T45와 새 AT), 구현 계획, `DESIGN.md`(10장), `CHANGELOG.md`, `CLAUDE.md` 현재 단계, 조건부로 `api-and-permissions.md` | — |

겹치는 파일:

- `styles.css`: 네 단위가 모두 고치지만 줄이 다르다(T45-b 위쪽 토큰·간격 규칙, T45-c 220줄, T45-a 66줄 근처와 767px 블록, T45-d 맨 끝).
- `screen-consistency.spec.ts`: T45-b·c·a가 `measure()`에 자기 검사를 더한다.
- `NotificationsPage.tsx`: T45-b가 44줄 한 곳을 먼저 바꾸고 T45-d가 화면을 다시 짠다.
- `notifications.spec.ts`: T45-a(77줄 라벨)와 T45-d(새 시험). `step-sidebar.spec.ts`: T45-a(89·280줄 라벨)와 T45-c(새 확인).
- `DESIGN.md`와 결정 기록·인수 시험 문서는 T45-f만 고친다.

순서: **T45-b → T45-c → T45-a → T45-d** 순으로 병합한다. T45-b가 병합된 뒤에는 T45-c·a·d를 동시에 진행해도 되고(화면 파일이 겹치지 않는다), 겹치는 파일은 위 병합 순서로 맞춘다. T45-e는 프론트엔드와 파일이 겹치지 않아 처음부터 따로 진행한다. e2e는 고정 포트(8000·5173)를 써서 한 번에 한 사람만 돌린다.

완료 조건(단위마다): ① 6.1의 자기 검사가 고치기 전 실패·고친 뒤 통과 ② 6.2의 자기 e2e 통과 ③ `screen-consistency`·`flat-design`·`step-sidebar`·`coach-marks` 통과(회귀) ④ 6.3의 Aside 점검 값 기록. T45-e는 `pytest -q` 통과.

## 9. 결정 기록·인수 시험에 붙일 행(초안)

### 9.1 확정 결정 — 결정 기록 `| ID | 상태 | 결정 | 영향 |`

| ID | 상태 | 결정 | 영향 |
|---|---|---|---|
| A-131 | 확정(2026-11-19) | **사용자·권한 화면 다듬기.** ① 이니셜 입력칸 밑 안내 글을 지우고 `이니셜` 라벨 옆 작은 물음표의 툴팁으로 옮긴다(계정 추가·사용자별 칸 모두) ② 라벨 `로그인명` → `로그인 아이디`, `표시명` → `닉네임` ③ 역할 Manager·Author·Approver는 같은 모양·같은 줄 ④ 사용자 묶음 왼쪽 세로선 없음 ⑤ 사용자별 이니셜 줄에 확정된 이니셜을 따로 보여 주지 않는다(입력칸 값만) | 책임자 요청(2026-11-19): 칸 밑 글 때문에 입력칸 한 줄 정렬이 어긋남. ③·④는 48ff5ac에서 이미 고쳐져 시험으로 고정. 반영: T45-a, AT-176, AT-180 |
| A-132 | 확정(2026-11-19) | **구역·소제목 간격을 모든 화면에서 하나의 규칙으로 맞춘다.** 기준은 보고서 작성 화면의 소제목 사이 여백(32px) | 책임자 요청(화면마다 간격이 다름). 구현 규칙은 D-49, 선 있는 구역 사이 값은 O-77. 반영: T45-b, AT-177, DESIGN.md |
| A-133 | 확정(2026-11-19) | **사이드바 항목 앞 표시는 모든 화면에서 동그라미 안 숫자**(번호 없는 점을 쓰지 않는다) | 책임자 요청(화면마다 점·숫자가 섞여 보임). 반영: T45-c, AT-178, DESIGN.md |
| A-134 | 확정(2026-11-19) | **알림 화면 다듬기.** ① `안 읽은 알림 N건` 문장을 지우고 개수는 `h1` 옆 숫자 배지로. 묶음마다 되풀이되는 건수 글도 줄인다(되풀이되는 글·숫자 최소화) ② 상태 표시와 이동 동작의 모양을 맞추고, 이동은 툴팁 달린 아이콘으로 ③ 항목 앞 글머리 점 대신 읽음 체크박스 — 체크하면 읽음 처리, 글에 취소선 ④ `이 묶음 읽음`은 그 묶음의 오른쪽에 두고, 여러 알림이 한 묶음임이 보이게 한다 ⑤ `설정` 아이콘은 톱니바퀴로 읽혀야 한다 | 책임자 요청. 구현 모양은 D-52·D-53, 체크 해제는 O-75. 반영: T45-d, AT-179 |
| A-135 | 확정(2026-11-19) | **눈에 보이는 배치는 실제 브라우저로 확인한다.** 화면 작업의 완료 조건에 Aside 브라우저 점검을 넣고, 배치 어긋남(입력칸 아래 선, 체크박스·라디오 글자 위치, 구역 간격, 사이드바 표시 모양)을 자동 검사로 고정한다 | 책임자 지적(Playwright 시험이 배치 어긋남을 못 잡음). 반영: D-54, `screen-consistency.spec.ts` |

### 9.2 설계 제안 — 결정 기록 `| ID | 제안 | 이유·조정 범위 |`

| ID | 제안 | 이유·조정 범위 |
|---|---|---|
| D-49 | 간격 토큰 둘(A-132): `--gap-section`(16px, 구역 사이 — 그 뒤에 구역의 위 선 1px + 위 여백 24px)과 `--gap-group`(32px, 구역 안 묶음 사이). 구역 안에서 `h3`·`.panel.quiet`·`h3`로 시작하는 덩어리는 CSS 규칙 하나가 앞 내용과 32px 띄운다(`h2` 바로 다음은 8px). 구역은 `.page`·`.note-card`·`.sections`의 직계로만 둔다 | 원인이 "묶음 간격 규칙이 `.form-groups`에만 있음 + 감싸개마다 다른 간격 + 숫자를 규칙마다 따로 적음"이라 토큰과 규칙 하나로 모았다. 구역의 모양(A-130: 위 선 + 24px)과 보고서 작성 화면의 값은 바뀌지 않는다. 홈은 2열 배치라 예외. 조정: 선 있는 구역 사이를 32px로 줄일지는 O-77 |
| D-50 | 입력칸 밑(라벨 안)에 안내 글을 두지 않고 라벨 옆 `Hint`로 옮긴다. 구조는 `div.field` > `span.label-row`(`label[for]` + `Hint`) + 입력칸. 입력칸은 `aria-describedby`로 툴팁 글에 묶는다 | `Hint`가 버튼이라 `<label>` 안에 넣으면 라벨이 버튼에 묶인다. 라벨 줄 높이를 21px로 고정해 옆 칸의 라벨과 글자 높이가 같다. 조정: 다른 화면의 줄 아래 안내 글은 O-78 |
| D-51 | 사이드바(A-133): 구역 목차 방식에서도 표시에 번호를 넣고 `.step-mark:empty` 규칙을 지운다. 목록은 늘 `ol`. 두 방식의 구분·`nav` 이름·완료 체크(진행 순서 방식만)는 그대로 | 한 줄 바꾸고 한 규칙 지우면 된다. 맨 숫자로 그려지는 갈래는 코드·현재 빌드에서 찾지 못했다(옅은 1px 테두리의 원이 그렇게 보였을 것으로 추정). 조정: 완료 체크도 숫자로 바꾸길 원하면 189줄만 고친다 |
| D-52 | 알림 화면(A-134): ① 안 읽은 수는 `PageHead`의 `meta`에 기존 `UnreadBadge` ② 묶음 건수 글 삭제(대체 없음) ③ `ul.check-list` + 항목마다 체크박스 라벨, 읽은 항목은 취소선 + 보조 글자색 ④ `안내` 배지는 그리지 않고, 상태는 `.badge` 한 모양, 이동은 줄 안 `IconButton`(백업 알림: `서버·백업 관리하기로 이동`) ⑤ **묶음 표시는 구역 머리 줄**(`div.panel-head`: 왼쪽 `h2`, 오른쪽 끝 `이 묶음 읽음`) + 구역의 위 선. 세로선·상자는 쓰지 않는다. 시간순 보기에서는 묶음 버튼을 그리지 않는다 ⑥ 읽음 처리 뒤 `NOTIFICATIONS_CHANGED` 이벤트로 상단 종의 숫자를 다시 읽는다 | ⑤의 이유: 왼쪽 세로선은 A-130이 금지했고 같은 날 사용자·권한에서도 지웠다. 상자는 DESIGN.md `하지 말 것`(구역마다 상자)과 어긋난다. 묶음은 이미 구역의 위 선과 `h2`로 나뉘어 있고, 버튼이 헷갈린 원인은 묶음 표시가 약해서가 아니라 버튼이 제목과 목록 사이 줄 중간에 있어서다. 제목 줄 오른쪽 끝은 화면 머리와 같은 문법이라 새로 배울 것이 없다. 조정: 책임자가 화면을 본 뒤 더 강한 묶음 표시를 원하면 그때 다시 정한다 |
| D-53 | `설정` 아이콘(`icons.tsx`의 `settings`)을 각진 톱니 8개 + 큰 가운데 구멍 + 몸통 고리에 옅은 면으로 다시 그린다. 홈의 `화면 설정`도 같이 바뀐다 | Aside 확인: 지금 그림(둥근 톱니 외곽 + 가운데 원에 옅은 면)이 24px에서 해로 읽힌다. 명세의 좌표는 그려 보지 않은 시작 그림이라 Aside 점검에서 다듬는다 |
| D-54 | 화면 확인(A-135): `screen-consistency.spec.ts`에 배치 검사 일곱(구역 사이 16px, 묶음 사이 32px, 입력 묶음 32px, 구역 왼쪽 선 0, 사이드바 표시 24px 원 + 숫자, 한 줄 입력칸 아래 선, 체크박스·라디오 글자 위치)을 15개 화면에 돌린다. 각 단위는 검사를 먼저 넣어 실패를 본 뒤 고치고, 새 빌드임을 확인한 Aside 점검(DOM 좌표·계산된 스타일, 캡처는 되면 함께)을 완료 조건으로 한다 | 기존 시험은 역할·이름·글자만 보고 좌표를 보지 않았다. Aside 캡처는 2026-11-19에 CDP 시간 초과로 실패해 DOM 측정을 기본으로 했다 |

### 9.3 결정 필요 — 결정 기록 `| ID | 결정할 사항 | 지금 사용하는 임시 기준 | 결정 시점 | 책임 역할 |`

| ID | 결정할 사항 | 지금 사용하는 임시 기준 | 결정 시점 | 책임 역할 |
|---|---|---|---|---|
| O-75 | 알림의 읽음 체크를 풀어 안 읽음으로 되돌릴 수 있게 할지. 지금 서버에는 되돌리는 끝점이 없다. 허용하려면 끝점 하나(`POST /notifications/{id}/unread`)와 목록 필드 하나(`auto_read`)를 더해야 하고, 자동 읽음 설정에 걸린 알림은 그래도 되돌릴 수 없다 | 임시 기준(T45에 적용): 막는다 — 읽은 알림의 체크박스는 체크된 채 비활성. 백엔드 변경 없음 | T45-d 시작 전(늦어도 책임자가 화면을 본 뒤) | 프로젝트 책임자 |
| O-76 | 용어 `로그인 아이디`·`닉네임`을 사용자·권한 화면 밖에도 쓸지: 로그인 화면·암호 재설정 요청의 `로그인명` 라벨, 서버 오류 문구 둘(`로그인명과 표시명을 입력하세요.`, `이미 사용 중인 로그인명입니다.`), 문서의 옛 용어 | 임시 기준(T45에 적용): 화면에 보이는 곳은 모두 바꾼다(로그인 화면, 암호 재설정 요청, 서버 오류 문구 둘). 문서는 화면 문구를 그대로 옮겨 적은 곳만 고친다. API 필드 이름은 그대로 | T45-a 시작 전 | 프로젝트 책임자 |
| O-77 | 선으로 나뉜 구역 사이(앞 구역 끝 → 다음 구역 제목: 16px + 선 + 24px = 41px)도 묶음 사이와 같은 32px로 줄일지. 줄이려면 구역의 위 여백을 24px → 16px로 바꿔야 하고(A-130의 DESIGN.md 문장 변경), 보고서 작성 화면의 첫 입력칸 위도 8px 줄어든다 | 임시 기준(T45에 적용): 줄이지 않는다. 구역 사이는 41px, 구역 안 묶음 사이는 32px(토큰 둘) | 책임자가 화면을 본 뒤 | 프로젝트 책임자 |
| O-78 | 다른 화면의 줄 아래 안내 글도 물음표 툴팁으로 옮길지: 프로젝트 `첫 배합번호를 발급한 뒤에는 바꿀 수 없습니다.`, 배합표 붙여넣기 안내, 실험 첨부 안내, 재설정 링크 안내, 알림 설정 안내, 배합 고르기 키보드 안내 | 임시 기준(T45에 적용): 그대로 둔다. 금지하는 것은 라벨 안(입력칸 바로 밑) 안내 글뿐 | 책임자가 화면을 본 뒤 | 프로젝트 책임자 |
| O-79 | 알림 화면의 보고서 알림(검토 요청·승인·반려)에도 그 보고서로 가는 이동 아이콘을 붙일지. 홈의 최근 알림은 누르면 보고서로 가지만 알림 화면에는 지금 그런 이동이 없다 | 임시 기준(T45에 적용): 붙이지 않는다(새 동작이다). 이동 아이콘은 지금 링크가 있는 백업 알림뿐 | 책임자가 화면을 본 뒤 | 프로젝트 책임자 |

### 9.4 인수 시험 — `| 시험 ID | 단계 | 요구사항 | 시나리오 | 합격 기준 | 상태 |`

| 시험 ID | 단계 | 요구사항 | 시나리오 | 합격 기준 | 상태 |
|---|---|---|---|---|---|
| AT-176 | P2 | NFR-006 | 사용자·권한 화면 다듬기 (A-131) (T45) | 계정 추가 줄의 입력칸 셋과 `계정 추가` 버튼의 아래쪽 선 차이 1px 이하; 이니셜 안내 글은 화면에 없고 `이니셜` 옆 `설명` 버튼의 툴팁에 있음(계정 추가·사용자별 칸); 사용자 구역에 확정 이니셜 글자가 따로 없음; Manager·Author·Approver 입력은 18px·글자 오른쪽·세로 중심 차이 2px 이하; 사용자 구역 왼쪽 테두리 0 | 미실행 · e2e `permissions.spec.ts`, `screen-consistency.spec.ts` |
| AT-177 | P2 | NFR-006 | 구역·묶음 간격 (A-132) (T45) | 15개 화면에서 구역 사이 16px(+ 위 선 1px + 위 여백 24px), 구역 안 묶음(`h3`·`.panel.quiet`·`h3`로 시작하는 덩어리) 사이 32px, 보고서 편집·실험의 입력 묶음 사이 32px; `:root`에 `--gap-section`·`--gap-group` | 미실행 · e2e `screen-consistency.spec.ts` |
| AT-178 | P2 | NFR-006 | 사이드바 번호 원 (A-133) (T45) | 15개 화면에서 사이드바 표시가 24px 원이고 내용이 `1…n` 숫자(완료한 단계는 체크); 빈 표시 없음; 서버·백업(구역 목차)의 표시가 `1`·`2`·`3` | 미실행 · e2e `screen-consistency.spec.ts`, `step-sidebar.spec.ts` |
| AT-179 | P1 | FR-020, NFR-006 | 알림 화면 다듬기 (A-134) (T45) | `안 읽은 알림 N건` 문단·묶음 건수 글·`안내` 배지·목록 글머리 없음; `h1` 옆 배지 숫자 = 상단 종 배지 숫자; 항목 체크 → 읽음(체크됨·비활성)·글에 취소선·두 배지가 같이 줄어듦; `이 묶음 읽음`은 묶음 제목과 같은 줄 오른쪽이고 누르면 그 묶음만 읽음; 백업 알림의 이동은 이름과 같은 툴팁이 달린 아이콘 링크 | 미실행 · e2e `notifications.spec.ts`, `operations.spec.ts`, `review.spec.ts` |
| AT-180 | P2 | NFR-006 | 용어 `로그인 아이디`·`닉네임` (A-131, O-76) (T45) | 로그인 화면·암호 재설정 요청·계정 추가의 라벨이 `로그인 아이디`, 계정 추가의 라벨이 `닉네임`; 화면과 서버 오류 문구에 `로그인명`·`표시명`이 없음 | 미실행 · e2e `login.spec.ts`, `permissions.spec.ts`, pytest |
| AT-181 | P1 | FR-020 | 알림 안 읽음으로 되돌리기 (O-75가 허용으로 정해질 때만) (T45) | `POST /notifications/{id}/unread` 204 → 목록 `read` 거짓; 두 번 불러도 204; 남의 알림·없는 id 404 `RESOURCE_NOT_FOUND`이고 그 알림은 그대로; 자동 읽음 대상은 되돌려도 `read`·`auto_read` 참; 검토 전용 세션 204; 화면에서 체크를 풀면 취소선이 사라지고 배지가 는다 | 보류(O-75) |

## 10. DESIGN.md에 넣을 문장(초안, T45-f가 옮긴다)

- **`배치와 간격` 첫 항목 뒤에 더한다**: "간격 토큰은 둘이다(A-132). 구역 사이는 `--gap-section`(16px, 그 뒤에 구역의 위 선과 위 여백 24px), 구역 안 묶음(`h3` 소제목·`.panel.quiet`·입력 묶음) 사이는 `--gap-group`(32px). 제목과 그 아래 내용, 묶음 안 항목 사이는 8px. 화면 코드에 간격 숫자를 따로 적지 않는다."
- **`배치와 간격` 셋째 항목에서 지운다**: "목록 안에서 펼친 편집 폼은 왼쪽 2px 선 + 왼쪽 여백 16px."(`화면 공통 배치`의 "왼쪽 세로선을 쓰지 않는다"와 어긋나는 옛 문장이다)
- **`화면 공통 배치`의 `구역` 항목 끝에 더한다**: "구역은 `.page`·`.note-card`·`.sections`의 직계 자식으로만 둔다(다른 감싸개에 넣으면 간격이 달라진다). 구역 전체에 적용되는 버튼은 구역 제목과 같은 줄 오른쪽 끝에 둔다(`.panel-head`) — 화면 머리와 같은 문법이다."
- **`입력`에 더한다**: "입력칸 밑(라벨 안)에 안내 글을 두지 않는다. 한 줄 양식의 칸 설명은 라벨 글자 옆 `Hint`로 옮긴다(`.field` + `.label-row`). 확정된 값을 입력칸 옆에 글자로 다시 보여 주지 않는다."
- **`진행 순서 사이드바` 둘째 항목의 마지막 문장을 바꾼다**: "구역 목차는 번호 대신 작은 점이다." → "구역 목차도 같은 번호 원이다(완료 체크만 없다, A-133)."
- **`배지·알림 띠·오류`에 더한다**: "같은 숫자·글을 한 화면에서 되풀이하지 않는다. 개수는 제목 옆 숫자 배지 하나로 보인다. 정보가 없는 상태 배지(`안내`)는 그리지 않는다. 읽고 지우는 목록은 글머리 대신 체크박스를 쓰고, 끝난 항목의 글에는 취소선을 긋는다."
- **`화면 공통 배치`의 `아이콘 버튼` 항목에 더한다**: "다른 화면으로 가는 줄 안 동작은 글자 링크가 아니라 툴팁 달린 아이콘 링크다. 아이콘은 24px에서 뜻이 읽혀야 한다(톱니바퀴는 각진 톱니와 큰 구멍)."
- **`미해결` 위에 새 절 `화면 확인`**: "눈에 보이는 배치는 `screen-consistency.spec.ts`의 좌표 검사로 고정하고, 화면 작업은 새 빌드임을 확인한 실제 브라우저 점검(DOM 좌표·계산된 스타일, 되면 캡처)을 거쳐야 끝난다(A-135)."

## 11. 위험 요소와 범위 밖

| 위험 | 대비 |
|---|---|
| 책임자가 이전 빌드의 화면을 보고 지적했을 수 있다(역할 줄·세로선이 그랬다) | 6.3의 1번(새 빌드 확인)을 점검 첫 단계로 둔다. 책임자에게 보일 때도 같은 확인을 한다 |
| 묶음 사이 규칙이 `:has()`와 형제 선택자에 기대어, 뜻하지 않은 덩어리에 24px이 더 붙을 수 있다 | 대상 부모를 `.panel`·`.stack`으로 좁혔고, 6.1의 검사 2가 15개 화면에서 잰다. 어긋나는 곳이 나오면 감싸개 클래스를 고친다(규칙에 예외를 늘리지 않는다) |
| 라벨을 `label[for]`로 나누며 `getByLabel` 선택자·낭독 이름이 달라질 수 있다 | 입력칸의 `aria-label`을 그대로 둔다. `permissions.spec.ts`의 이니셜 선택자가 그대로 통과해야 한다 |
| `로그인명` 라벨은 로그인 도우미(`helpers.ts`)가 써서, 바꾸는 순간 거의 모든 e2e가 깨진다 | T45-a가 6.2의 선택자 파일을 같은 변경에서 고친다 |
| 읽은 알림의 체크박스가 비활성이라 잘못 누른 체크를 되돌릴 수 없다 | O-75로 책임자에게 묻는다. 허용으로 정해지면 5.2·7.2대로 더한다 |
| `h1` 배지와 종 배지가 다른 호출(목록·요약)에서 와 숫자가 잠깐 다를 수 있다 | 읽음 처리 뒤 둘 다 다시 읽는다(`NOTIFICATIONS_CHANGED`). 서버는 두 값을 같은 규칙으로 센다 |
| 새 톱니바퀴 좌표는 그려 보지 않았다 | Aside 점검에서 사람이 보고 다듬는다. 조건(각진 톱니, 큰 구멍, 듀오톤)만 지키면 좌표는 바꿔도 된다 |
| 줄 번호가 구현 시점에 어긋난다 | 컴포넌트·클래스·글자로 찾는다 |

**범위 밖**(요청에 없어 하지 않는 것):

- 체크박스와 라디오의 남은 세로 차이 2px(브라우저 기본 바깥 여백). 전역 여백을 0으로 맞추면 모든 화면의 체크박스 옆 간격이 바뀌므로 이번에는 손대지 않는다.
- 목록 줄 안에서 펼치는 편집 폼(`li` 안의 `.panel.quiet`: 템플릿 새 버전, 측정 항목 수정)의 위 간격. 6.1의 검사 대상이 아니다.
- 본문 `ol`의 기본 번호(보고서 찾기 결과 등), 홈의 최근 알림 모양, 상단 줄.
- 다른 화면의 구역 제목 줄을 `.panel-head`로 옮기는 일, 줄 아래 안내 글 옮기기(O-78), 보고서 알림의 이동 아이콘(O-79).
- 사이드바 원의 테두리 굵기·색(1px 입력 테두리색 그대로).
