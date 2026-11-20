# T46 알림 화면 구조·보고서 열람 화면 다듬기 구현 명세

> 설계 제안(책임자 요청 2026-11-20 반영, 구현 전) · 갱신: 2026-11-20 · 관련: [DESIGN.md](../../DESIGN.md), [T45 명세](t45-ui-polish-spec.md), [결정 기록](../decisions/decision-log.md), [인수 시험](../testing/acceptance-and-operations.md), [API·권한](api-and-permissions.md), [데이터 모델](data-model.md)

프론트엔드 개발자와 백엔드 개발자가 이 문서만 보고 구현하기 위한 작업 지시서다. 책임자가 말한 것은 9장의 **A-138~A-144** 초안에, 구현 방법은 **설계 제안 D-55~D-61**에, 책임자 판단이 필요한 것은 **결정 필요 O-80~O-86**(임시 기준 포함)에 적었다. 이 번호들은 결정 기록에 아직 없다(마무리 단위에서 옮긴다). 요구사항에 없어 이 문서가 정한 것은 **(가정)** 으로 표시했다. 줄 번호는 `feat/report-edit-ux`의 6d369b7 기준이며 조금 어긋날 수 있다(컴포넌트·글자로 찾는다). 아직 아무것도 구현·실행하지 않았다.

이 문서에서 쓰는 말:

- **알림 화면**: `#/notifications`, `frontend/src/features/notifications/NotificationsPage.tsx`.
- **보고서 열람 화면**: `#/notes/{보고서 id}`, `frontend/src/features/history/NoteHistoryPage.tsx`. 책임자가 "보고서 읽기"라고 부른 화면이다.
- **완료된 알림**: 읽은 알림. 목록 응답의 `read`가 참인 알림이다(체크한 알림 + 설정 `auto_read_processed`로 읽은 것으로 보이는 알림). 한 번 읽은 알림은 되돌리지 않는다(A-136).
- **정리**: 완료된 알림을 목록에서 영구히 빼는 일. 되돌릴 수 없다.
- **바로가기 아이콘**: 알림 줄에서 관련 화면으로 가는 아이콘 링크(오른쪽 위가 열린 둥근 사각형 + 그 모서리에서 나가는 화살표).
- **스낵바**: 화면 아래 가운데 4초 안내(`features/feedback/feedback.ts`의 `snackbar()`). 책임자가 "토스트"라고 부른 것이다.
- **고르기 창**: 이미지 복사에서 표·이미지 여럿 중 하나를 고르는 모달.
- **구역**: 위 1px 선이 있는 `.panel` + `h2`. **단위**: 이 작업을 나눈 조각(T46-a ~ T46-f).
- **Aside 점검**: Aside 브라우저로 실제 화면을 열어 DOM 좌표·계산된 스타일을 재는 일(A-135).

## 1. 목표와 끝난 모습

1. 알림 화면: 구역은 위에서부터 `시스템 알림` · `보고서` · `완료된 알림` 셋이다. 보고서 제목은 구역 제목이 아니라 알림 줄 안에 있다. 알림마다 생긴 날짜·시각이 보인다. 읽은 알림은 종류와 상관없이 맨 아래 `완료된 알림`에 모인다.
2. 알림 화면 머리의 `모두 읽음` 옆에 `완료된 알림 정리`가 있고, 확인 창을 거쳐 완료된 알림을 목록에서 뺀다. 정리한 알림은 다시 나타나지 않는다.
3. 모든 알림(시스템·보고서)에 관련 화면으로 가는 바로가기 아이콘이 있다. 아이콘 모양은 하나다. 갈 수 없는 대상에는 아이콘이 없다.
4. 보고서 열람 화면: `h1`은 보고서 번호만이다. 개정본 목록은 라디오 단추로 고른다(버튼·글머리 없음). 날짜 앞 `제출`이 없다. 내보내기 아이콘의 이름·툴팁은 `내려받기`다. 복사 버튼 넷은 `공유` 구역에 있다.
5. 복사(링크 둘·텍스트·이미지)의 결과는 스낵바로 알린다.
6. `이미지 복사`는 보고서 본문의 표 또는 첨부 이미지 하나를 PNG로 복사한다. 둘 이상이면 고르기 창이 뜬다.
7. 화면의 당연한 말(12.1 목록)이 지워진다.

**바꾸지 않는 것**: 권한 규칙, 화면 주소, 런처, 알림이 생기는 조건, 읽음 규칙(A-136), 홈의 최근 알림(`features/home/RecentNotifications.tsx`), 상단 줄, 보고서 편집 화면, 알림 구역을 감싼 `data-section="알림 목록"`, 보고서 열람 화면의 기존 `data-section` 이름, `data-coach` 문구. 백엔드 변경은 5.1·5.2·7장에 적은 것뿐이다.

## 2. 지금 상태

### 2.1 알림 화면 — `features/notifications/NotificationsPage.tsx`

| 책임자 요청 | 지금(줄) |
|---|---|
| 날짜·시각 | 응답에 `created_at`이 있지만 화면에 쓰지 않는다 |
| `보고서`를 `h2`로, 보고서 제목은 줄 안에 | 44~47줄: 설정 `grouping`이 `NOTE`면 응답의 `group`(보고서 id · `system` · `restricted`)마다 구역을 만들고 70줄에서 `h2`를 `{번호} · {제목}`으로 쓴다. `TIME`이면 구역 하나(`시간순 알림`, `h2`는 낭독 전용) |
| `완료된 알림` | 없다. 읽은 알림은 제자리에서 취소선만 그어진다(80~83줄) |
| 완료된 알림 정리 | 없다. 서버에도 지우는 끝점이 없다 |
| 모든 알림에 바로가기 | 86줄: 백업 알림에만 있고 아이콘은 `operations`(서버 모양). 접근 가능 여부(`accessible`)를 보지 않는다 |

백엔드 확인(`backend/apps/notifications/models.py`·`services.py`, `backend/apps/reviews/api.py`, `backend/apps/operations/services.py`, `backend/apps/jobs/worker.py`):

- 알림 행을 지우는 것을 막는 규칙은 없다. `CLAUDE.md` 규칙 5(제출 개정본·원본 바이트·감사기록)와 규칙 10(작성자·출처 관계)의 대상이 아니고, `Notification`을 가리키는 다른 테이블도 없다. 재설정 요청의 처리 여부는 알림이 아니라 감사기록에서 읽는다.
- **그러나 행을 지우면 같은 알림이 다시 생긴다.** `notify()`는 `dedup_key`(유일)로 `get_or_create`한다. 백업 알림의 키는 `BACKUP_DUE:{서울 날짜}:{사용자}`이고 worker가 루프마다 `notify_backup_due()`를 부른다. 백업이 밀린 날에 그날의 백업 알림 행을 지우면 다음 루프에서 안 읽은 알림으로 되살아난다. 재설정 요청(`PASSWORD_RESET_REQUESTED:{대상}:{서울 날짜}:{사용자}`)도 같은 날 다시 요청하면 되살아난다. 검토 알림(`{종류}:{개정본 id}:{사용자}`)은 다시 생기지 않는다.
- A-33은 "끈 알림·숨긴 알림도 기록은 지우지 않는다(목록에서만 숨김)"고 정했다.
- 목록은 최신 100건이고, 끈 종류(`muted_kinds`)와 `hide_read_after_days`가 지난 읽은 알림은 서버가 뺀다. 안 읽은 수(`/notifications/summary`)는 같은 목록에서 센다.

### 2.2 보고서 열람 화면 — `features/history/NoteHistoryPage.tsx`

| 책임자 요청 | 지금(줄) |
|---|---|
| `h1`에서 `기록` 빼기 | 74줄 `` `${번호} 기록` `` |
| 버튼을 없애고 라디오로 | 86~96줄: `ul` 글머리 + 버튼 `v1 · 승인` + `{이름} · ` + `제출 {시각}`. 이름은 서버가 만드는 `제목_V{개정번호}`라 버튼의 `v1`과 겹친다 |
| `제출` 지우기 | 93줄 |
| 복사 안내를 스낵바로 | 107·108줄: 텍스트·이미지 복사는 114줄의 화면 안 문단(`role="status"`)에 쓴다. 103·104줄: 링크 복사 둘은 안내가 없고 실패도 알리지 않는다(`navigator.clipboard?.writeText`) |
| 이미지 복사 = 표·이미지 | 108줄: `copyNotes([noteId], "IMAGE", …)`가 서버(`POST /notes/clipboard`)에서 보고서 **글**을 받아 캔버스에 줄 단위로 그린다(`features/clipboard/copy.ts`의 `render`). 표·이미지를 복사하는 기능은 없다 |
| 내보내기 툴팁 | `features/exports/ExportPanel.tsx` 66줄 `label="내보내기"`(이름 = 툴팁) |
| `공유` 구역 | 101~113줄: 복사 버튼 넷이 `선택한 개정본` 구역 안, 제목 바로 아래에 있다 |

표와 이미지가 있는 곳:

- **표**: 본문(`snapshot.body_json`, Tiptap 문서)의 `table` 노드. `features/body/BodyView.tsx`가 `div.note-body` 안에 `<table>`로 그린다.
- **이미지**: 본문에는 이미지 노드가 없다(편집기가 허용하지 않는다). 이미지는 개정본의 첨부(`snapshot.attachments[]`)다. 서버는 첨부마다 `asset_id`·`asset_version_id`·`filename`·`sha256`·`byte_size`·`caption`을 준다(`backend/apps/notes/submission.py` 99줄 — 프론트 타입 `features/reviews/api.ts` 37줄에는 앞의 둘이 빠져 있다). PNG·JPEG 첨부는 `GET /assets/{asset_id}/versions/{asset_version_id}/preview`가 그림 바이트로 준다. 보고서 열람 화면은 지금 첨부를 보여 주지 않는다.
- D-20(A-32로 승인)은 복사 내용을 서버가 만들고 감사기록(`note.copied_out`)을 남기며 "원본 첨부 파일 바이트는 포함하지 않는다"고 정했다. 책임자의 이번 요청(올린 이미지를 복사)은 이 제한을 이미지 첨부에 한해 바꾼다(A-143).

## 3. 새 공통 부품

### 3.1 바로가기 아이콘(D-57)

`features/home/icons.tsx`의 `DRAWINGS`와 `LauncherIcon`의 `id` 타입 두 곳에 `"open"`을 더한다. 시작 그림(좌표는 그려 보지 않았다 — Aside 점검에서 24px로 보고 다듬는다):

```tsx
// 바로가기: 오른쪽 위가 열린 둥근 사각형 + 그 모서리에서 나가는 화살표. 옅은 면은 사각형 안
open: <><rect x="5" y="6" width="13" height="13" rx="2" fill="currentColor" stroke="none" opacity=".35" /><path d="M11 6H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-4" /><path d="M14 4h6v6" /><path d="M20 4l-9 9" /></>,
```

조건: 사각형의 오른쪽 위 모서리가 열려 있다, 화살표는 그 모서리에서 오른쪽 위로 나간다, 듀오톤(주선 + 35% 면), 선 굵기·끝 모양은 `LauncherIcon`의 기본값. 쓰는 곳은 `IconButton`(`features/nav/IconButton.tsx`)의 `href` 형태다(이름 = 툴팁).

### 3.2 복사 결과는 스낵바(D-59)

클립보드에 쓰는 동작은 성공하면 `snackbar(글)`, 실패하면 오류 배너로 알린다. 화면 안에 결과 문단을 두지 않는다.

- 서버 호출이 낀 복사(텍스트·이미지)의 실패: `showError(e)`(지금과 같다).
- 서버 호출이 없는 복사(링크)의 실패 — `navigator.clipboard`가 없거나 거부: `banner("복사하지 못했습니다.")` **(가정)**.

### 3.3 고르기 창(D-60)

새 파일 `features/clipboard/ImagePickDialog.tsx`. 범용 부품으로 만들지 않는다(이미지 복사 전용).

```tsx
export type CopyImage = { label: string; png: Blob }; // label: "표 1", "이미지 1"
export function ImagePickDialog(props: { images: CopyImage[]; onCopy: (png: Blob) => Promise<void>; onClose: () => void })
```

```
dialog.modal.image-pick[aria-label="이미지 복사"]      ← 부모가 열 때만 그린다(showModal은 마운트 때)
├─ div.modal-body                                      ← 넘치면 세로 스크롤
│   └─ label                                           ← 선택지마다, 세로로 나열
│        ├─ input[type=radio][name="copy-image"]        ← 처음에는 첫 선택지가 골라져 있다
│        └─ figure
│             ├─ figcaption  "표 1"                      ← 그림 왼쪽 위 바로 위
│             └─ img[alt=""][src=URL.createObjectURL(png)]
└─ div.modal-foot   보조 `취소` · 주요 `복사`(LoadingButton)
```

- 라디오의 접근 가능한 이름은 캡션 글자다(`표 1`). 그림은 `alt=""`.
- `복사`: `onCopy(고른 png)`를 기다린 뒤 창을 닫는다(성공·실패 모두 — 결과는 부모가 스낵바·배너로 알린다). 닫힐 때 만든 object URL을 `revokeObjectURL`한다.
- `styles.css` 맨 끝에 더할 것:

```css
/* 이미지 복사 고르기 창: 선택지는 세로, 축소 그림은 모두 같은 폭 */
dialog.modal.image-pick { max-height: calc(100vh - 32px); }
dialog.modal.image-pick[open] { display: flex; flex-direction: column; }
.image-pick .modal-body { overflow-y: auto; }
.image-pick label { display: flex; align-items: flex-start; gap: var(--space-md); }
.image-pick figure { margin: 0; display: grid; gap: var(--space-xs); justify-items: start; }
.image-pick figcaption { font-size: var(--font-label); line-height: var(--line-label); color: var(--c-text-sub); }
.image-pick img { display: block; width: 240px; height: auto; border: 1px solid var(--c-line); }
```

## 4. 단위별 바꿀 내용

### 4.1 T46-b 알림 화면(D-55·D-56·D-57)

`features/notifications/NotificationsPage.tsx`의 끝난 모습:

```
main.page
├─ PageHead  title="알림 보기"   meta: 안 읽은 수 배지(지금 그대로)
│    div.group   위험 `완료된 알림 정리`      ← 완료된 알림이 1건 이상일 때만
│    div.group   보조 `모두 읽음`            ← 안 읽은 알림이 있을 때만(지금 그대로)
│    `설정` 아이콘(지금 그대로)
├─ div.sections[data-section="알림 목록"]
│   ├─ section.panel[aria-label="시스템 알림"]   h2 `시스템 알림`  + `이 묶음 읽음`
│   ├─ section.panel[aria-label="보고서"]        h2 `보고서`       + `이 묶음 읽음`
│   ├─ section.panel[aria-label="완료된 알림"]   h2 `완료된 알림`  (버튼 없음)
│   └─ p `알림이 없습니다.`                       ← 전체 0건일 때
└─ 설정 창 · 정리 확인 창
```

1. **어느 구역에 넣나**: `read`가 참이면 `완료된 알림`. 거짓이고 `target_type === "note_revision"`이면 `보고서`, 그 밖이면 `시스템 알림`. 구역 안 순서는 서버가 준 순서(최신순) 그대로다. 항목이 없는 구역은 그리지 않는다 **(가정)**. 구역 머리는 셋 다 `div.panel-head`(왼쪽 `h2`)이고, `시스템 알림`·`보고서`에는 오른쪽 끝에 `이 묶음 읽음`(그 구역의 알림 전부를 `POST /notifications/read` `{ ids }`로 읽음)이 있다.
2. **설정 `grouping`은 이 화면에서 더 쓰지 않는다**(O-80 임시 기준). 46~47줄의 갈래와 `시간순 알림` 구역을 지운다. `features/notifications/NotificationSettings.tsx`의 `보기 방식` 선택칸(50~55줄)을 지운다. `Prefs` 타입과 저장 요청의 `grouping` 값은 그대로 둔다(받은 값을 그대로 돌려보낸다).
3. **알림 글**(`span.check-text`). 종류는 지금의 `KIND` 표 그대로다.

   | 알림 | 글 |
   |---|---|
   | 보고서 알림, `accessible` 참 | `{종류} · {display_number} · {title} · v{revision_no}` 예: `검토 요청 · DRL-261117-1 · 점도 측정 · v1` |
   | 보고서 알림, `accessible` 거짓 | `{종류} · 접근할 수 없는 기록` |
   | 시스템 알림 | `{종류}`, `subject`가 있으면 ` · {subject}`(지금 그대로) |

   체크박스 이름은 지금처럼 `{알림 글} 읽음`.
4. **날짜·시각**: 알림 글 라벨 다음에 `<time dateTime={created_at}>`. 글자는 `YYYY-MM-DD HH:mm`(서울 시각, `(KST)` 없음) — `new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" })`. `features/reports/IncludedExperiments.tsx` 17줄이 이미 쓰는 형식과 같다. 취소선은 긋지 않는다.
5. **줄 안 순서**: 체크박스 라벨(알림 글) → 시각 → 상태 배지(지금 그대로) → 바로가기 아이콘 → `ResetRequest`(지금 그대로).
6. **바로가기 아이콘**: `accessible`이 참일 때만 그린다. 거짓이면 아무것도 그리지 않는다(비활성 아이콘도 없다). 아이콘은 모두 `<LauncherIcon id="open" />`. 완료된 알림에도 그린다. 눌러도 읽음으로 바꾸지 않는다 **(가정 — 읽음은 체크박스로만, A-136)**.

   | 알림 | 주소 | 이름(= 툴팁) |
   |---|---|---|
   | 보고서 알림(`note_id`·`target_id` 있음) | `#/notes/{note_id}/revisions/{target_id}` | `보고서로 이동` |
   | `BACKUP_DUE` | `#/operations` | `서버·백업 관리하기로 이동`(지금 그대로) |
   | `PASSWORD_RESET_REQUESTED` | `#/permissions` | `사용자·권한 설정하기로 이동` |

   `Item` 타입에 `note_id: string | null`을 더한다. 눌렀을 때 대상을 볼 수 없게 됐으면 대상 화면이 지금처럼 알린다(보고서 열람 화면의 오류 배너, 그 밖은 `main.tsx`의 막힌 화면 처리).
7. **`완료된 알림 정리`**: `<button className="danger">`. 누르면 `ConfirmDialog`(`features/feedback/ConfirmDialog.tsx`) — `title="완료된 알림 {N}건을 정리할까요?"`(N = 화면의 완료된 알림 수), `detail="정리한 알림은 다시 볼 수 없습니다."`, `confirmLabel="정리"`(위험 채움). 확인하면 `api.post<{ cleared: number }>("/notifications/clear", {}, newRequestKey())` → 목록 다시 읽기(`reload`) → `snackbar("알림 {cleared}건을 정리했습니다.")`. 실패하면 `showError(e)`.
8. **설정 창의 라벨**(12.1의 6번): 범례 `받을 알림` 아래 `검토 요청 알림(끌 수 없음)` → `검토 요청(끌 수 없음)`, `승인 알림` → `승인`, `반려 알림` → `반려`.
9. `styles.css` 맨 끝: `.check-list time { font-size: var(--font-label); line-height: var(--line-label); color: var(--c-text-sub); white-space: nowrap; }`

### 4.2 T46-c 보고서 열람 화면(D-58)

`features/history/NoteHistoryPage.tsx`의 구역 순서: 화면 머리 → `개정본 목록` → `선택한 개정본` → **`공유`** → `버전 비교` → `의견`.

1. **`h1`**(74줄): `title={snap?.display_number ?? "보고서"}` — 불러오기 전·볼 수 없을 때는 `보고서` **(가정: 빈 제목을 두지 않는다)**.
2. **개정본 목록**(86~96줄): `<ul aria-label="개정본 목록" className="check-list" data-coach=…>`. 항목마다 `<li><label className="check-label"><input type="radio" name="revision" checked={selected?.id === r.id} onChange={지금 버튼의 onClick} /> <span>{글}</span></label></li>`. 버튼은 지운다.
   - 글: `{r.name ?? "v" + r.revision_no} · {검토 상태} · {제출 시각}` 뒤에 정정 사유가 있으면 ` · 정정: {사유}`. 검토 상태가 없으면 그 토막을 뺀다 **(가정: 지금은 `-`)**. 제출 시각의 형식은 지금 그대로(`toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })`), 앞의 `제출 `만 지운다.
   - 예: `점도 측정_V1 · 반려 · 2026. 11. 17. 오후 3:02:11`
3. **`선택한 개정본`의 `h2`**(100줄): `` {selected.name ?? `v${selected.revision_no} · ${snap.title}`} ``. 지금의 `v1 · 점도 측정 (점도 측정_V1)`은 같은 말을 두 번 한다.
4. **`공유` 구역**: 101~113줄의 `div.actions`(버튼 넷 + `Hint`)를 `선택한 개정본` 구역에서 빼서, 그 구역 바로 다음에 `<section aria-label="공유" className="panel" data-section="공유"><h2>공유</h2>…</section>`로 둔다. 선택한 개정본이 있을 때만 그린다. 버튼 넷은 지금처럼 한 `.group` 안에 둔다(`flat-design.spec.ts`가 그 묶음을 센다). 검토 전용 세션에서 텍스트·이미지 복사가 없는 것도 그대로다. (O-83)
5. **내려받기**: `features/exports/ExportPanel.tsx` 66줄 `label="내려받기"`, 67줄 창의 `aria-label="내려받기"`. 그 밖의 문구는 그대로(O-84).

### 4.3 T46-d 복사 스낵바와 이미지 복사(D-59·D-60)

**스낵바**(3.2):

| 곳 | 성공 글 |
|---|---|
| `NoteHistoryPage.tsx` `이 버전 링크 복사` | `이 버전 링크를 복사했습니다.` |
| `NoteHistoryPage.tsx` `현재 보고서 링크 복사` | `현재 보고서 링크를 복사했습니다.` |
| `NoteHistoryPage.tsx` `텍스트 복사` | `텍스트를 복사했습니다.` |
| `NoteHistoryPage.tsx` `이미지 복사` | `이미지를 복사했습니다.` |
| `features/search/SearchPage.tsx` 121·126줄(`LinkCopyBar`) | 지금 글 그대로(`보고서 N개 링크를 복사했습니다.` 등) |
| `features/auth/ResetLinkBox.tsx` 33줄 | `복사했습니다.` |

- `NoteHistoryPage.tsx`: 상태 `copied`와 114줄 문단을 지운다. 링크 복사 둘은 `copyLinks([noteUrl(noteId, selected.id)])`·`copyLinks([noteUrl(noteId)])`(`features/clipboard/copy.ts`에 이미 있다)를 기다린 뒤 스낵바, 실패하면 `banner("복사하지 못했습니다.")`.
- `SearchPage.tsx`: `done` 상태와 131줄 `span`을 지우고 스낵바로. 링크 복사 실패는 위와 같은 배너.
- `ResetLinkBox.tsx`: `copied` 상태와 33줄을 지우고 스낵바로. 실패 문단(34줄)은 입력칸을 가리키는 안내라 그대로 둔다.
- 보고서 찾기·재설정 링크까지 넓힌 것은 화면 공통 배치 규칙(A-130: 한 화면에서 정한 모양은 다른 화면에도) 때문이다 **(가정)**.

**이미지 복사** — `NoteHistoryPage.tsx`의 `이미지 복사` 버튼(`LoadingButton`으로 바꾼다):

1. **후보를 모은다.** 순서는 표 먼저, 그다음 이미지다.
   - 표: 화면에 그려진 선택한 개정본의 본문 표 — `section[aria-label="선택한 개정본"] .note-body table` 전부, 문서 순서. 캡션 `표 1`, `표 2`….
   - 이미지: `snap.attachments` 중 `filename`이 `.png`·`.jpg`·`.jpeg`로 끝나고(대소문자 무시) `asset_id`·`asset_version_id`가 있는 것, 첨부 순서. 캡션 `이미지 1`, `이미지 2`…. `features/reviews/api.ts`의 `Snapshot.attachments` 타입에 `asset_id?: string; asset_version_id?: string`을 더한다.
2. **후보마다 PNG를 만든다**(`Promise.allSettled`, 실패한 후보는 뺀다 **(가정)**). `features/clipboard/copy.ts`에 더할 함수:

   ```ts
   /** 화면에 그려진 요소(본문 표)를 PNG로: 계산된 스타일을 인라인으로 옮긴 복제본 → SVG foreignObject → 캔버스(흰 바탕, 2배 크기) */
   export function elementToPng(el: HTMLElement): Promise<Blob>
   /** 같은 출처의 그림 주소(첨부 미리보기)를 PNG로: Image → 캔버스 → toBlob("image/png") */
   export function imageUrlToPng(url: string): Promise<Blob>
   /** PNG 한 장을 클립보드에 쓴다 */
   export const copyPng = (png: Blob) => navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
   ```

   이미지 주소는 `/api/v1/assets/${asset_id}/versions/${asset_version_id}/preview`. 외부 라이브러리는 더하지 않는다.
3. **개수에 따라**:
   - 0개: `snackbar("복사할 표나 이미지가 없습니다.")`. 버튼은 숨기거나 비활성으로 하지 않는다 **(가정: 누르면 이유를 말한다)**.
   - 1개: 창 없이 바로 4번.
   - 2개 이상: 고르기 창(3.3)을 연다. `복사`를 누르면 4번.
4. **복사한다**: 먼저 `api.post("/notes/clipboard", { note_ids: [noteId], format: "IMAGE", revision_id: selected.id }, newRequestKey())`로 서버 권한 검사와 감사기록(`note.copied_out`)을 거친다(돌려준 글은 쓰지 않는다). 성공하면 `copyPng(png)` → `snackbar("이미지를 복사했습니다.")`. 어느 쪽이든 실패하면 복사하지 않고 `showError(e)`.

`copy.ts`의 `copyNotes`·`render`는 보고서 찾기 화면이 계속 쓰므로 그대로 둔다(O-85).

### 4.4 T46-e 당연한 말 지우기(D-61)

12.1 목록의 7·8번(`features/reviews/ReviewInbox.tsx`, `features/projects/ProjectsPage.tsx`). 1~6번은 T46-b·T46-c가 자기 화면에서 한다.

## 5. 데이터 모델과 API 계약

공통: 경로 앞은 `/api/v1`, 성공 본문은 `{ "data": …, "meta": {} }`, 오류 본문은 `{ "error": { "code": string, "message": string, "fields": object, "request_id": string } }`. 변경 요청에는 `X-CSRFToken` 헤더가 필요하다(없거나 틀리면 403 `CSRF_FAILED`).

### 5.1 데이터 모델

`notifications.Notification`에 열 하나를 더한다(마이그레이션 `backend/apps/notifications/migrations/0003_notification_cleared_at.py`).

| 열 | 타입 | 뜻 |
|---|---|---|
| `cleared_at` | `DateTimeField(null=True)` | 사용자가 정리한 시각. 값이 있으면 목록·안 읽은 수에서 영구히 뺀다. 행과 `dedup_key`는 남는다 |

### 5.2 새 끝점 — `POST /notifications/clear`

| 항목 | 내용 |
|---|---|
| 권한 | 로그인한 사용자. 자기 알림만 바뀐다. 검토 전용(모바일) 세션에서도 허용한다 **(가정: 읽음 끝점과 같게)** |
| 요청 본문 | `{}`(내용은 보지 않는다). `Idempotency-Key`는 서버가 보지 않는다(읽음 끝점과 같다) |
| 대상 | 지금 `GET /notifications`가 `read: true`로 돌려줄 내 알림 전부. 끈 종류·숨김 기간 때문에 목록에 없는 알림과 최신 100건 밖의 알림은 건드리지 않는다 |
| 성공 | 200, `data: { "cleared": number }`(이번에 정리한 건수). 정리할 것이 없어도 200, `cleared: 0`. 두 번 부르면 둘째는 `0` |
| 그 뒤 | `GET /notifications`와 `GET /notifications/summary`는 정리한 알림을 돌려주지도 세지도 않는다. 같은 `dedup_key`로 `notify()`가 다시 불려도 새 알림이 생기지 않는다 |
| 오류 | 로그인하지 않았으면 다른 끝점과 같은 인증 오류, CSRF 오류 403 `CSRF_FAILED`, `POST`가 아니면 405 |
| 감사기록 | 남기지 않는다 **(가정: 읽음 끝점과 같게. 행이 남아 있다)** |

### 5.3 지금 쓰는 계약(그대로)

| 호출 | 요청 | 응답 |
|---|---|---|
| `GET /notifications` | — | 200, `data`: 알림 배열(최신순, 최대 100건). 5.1 뒤로는 정리한 알림이 빠진다 |
| `POST /notifications/read` | `{ "ids": string[] }` 또는 `{}`(내 알림 전부) | 200, `data: { "updated": number }`. 남의 알림·없는 id는 조용히 건너뛴다 |
| `GET /notifications/summary` | — | 200, `data: { "unread": number, "show_badge": boolean }` |
| `GET·PUT /notifications/preferences` | `{ muted_kinds: string[], auto_read_processed: boolean, hide_read_after_days: number \| null, grouping: "NOTE" \| "TIME", show_unread_badge: boolean }` | 200, 같은 모양. `grouping`은 서버가 계속 받고 저장한다 |
| `GET /notes/{note_id}/revisions` | — | 200, `data`: 개정본 배열(오래된 것부터). 항목: `id`, `name`(`제목_V{개정번호}`), `revision_no`, `submitted_at`(ISO 8601), `review_status`(`OPEN`·`APPROVED`·`RETURNED` 또는 null), `amendment_reason` |
| `GET /notes/{note_id}/revisions/{revision_id}` | — | 200, 위 항목 + `snapshot`, `decisions`. `snapshot.attachments[]`: `{ asset_id, asset_version_id, filename, sha256, byte_size, caption }` |
| `POST /notes/clipboard` | `{ "note_ids": string[1~20], "format": "TEXT" \| "IMAGE", "revision_id": string \| null }` + `Idempotency-Key` | 200, `data: { format, items: [{ note_id, revision_no, lines, text, link }], skipped: string[] }`. 보고서마다 감사기록 `note.copied_out`. 오류: 422 `VALIDATION_FAILED`(`fields.format`·`fields.note_ids`·`fields.revision_id`), 404 `RESOURCE_NOT_FOUND`(볼 수 있는 보고서가 하나도 없음), 403 `MODE_RESTRICTED`(검토 전용 세션) |
| `GET /assets/{asset_id}/versions/{asset_version_id}/preview` | — | PNG·JPEG 첨부면 200, `Content-Type: image/png` 또는 `image/jpeg`. 볼 수 없거나 없으면 404, 안전 검사를 통과하지 않았으면 오류 응답 |

알림 한 건의 필드:

| 필드 | 타입 | 뜻 |
|---|---|---|
| `id` | string(UUID) | |
| `kind` | string | `REVIEW_REQUESTED`·`REVIEW_APPROVED`·`REVIEW_RETURNED`·`BACKUP_DUE`·`PASSWORD_RESET_REQUESTED` |
| `created_at` | string(ISO 8601) | 알림이 생긴 시각 |
| `read` | boolean | 읽음 시각이 있거나 자동 읽음 설정에 해당 |
| `accessible` | boolean | 거짓이면 아래 값들이 `null` |
| `target_type` | string | `note_revision`(보고서 알림) · `system` · `user` |
| `target_id` | string 또는 null | 보고서 알림이면 개정본 id |
| `note_id` | string 또는 null | 보고서 알림이면 보고서 id |
| `subject`, `title`, `display_number` | string 또는 null | |
| `revision_no` | number 또는 null | |
| `state` | string | `ACTION_NEEDED`·`PROCESSED`·`SUPERSEDED`·`INFO`·`UNKNOWN` |
| `group` | string | 보고서 id · `system` · `restricted`. T46부터 화면은 쓰지 않는다 |

## 6. 화면 확인

### 6.1 단위별 e2e(`frontend/tests/e2e/`)

| 단위 | 파일 | 더하거나 고칠 확인 |
|---|---|---|
| T46-b | `notifications.spec.ts` | 첫 시험(5~53줄)에서 `보기 방식` 조작과 `시간순 알림` 단언(31~38·41·45줄)을 지우고, 설정 창에 `보기 방식`이 없음을 확인한다. 40줄 이름 → `검토 요청(끌 수 없음)`. 둘째 시험(55~71줄)은 `grouping` 준비를 빼고 0건 화면만 본다. 넷째 시험(92줄~): 구역을 `getByRole("region", { name: "보고서" })`로, 줄을 제목으로 찾는다(`알림 화면 A`·`알림 화면 B`). 새 확인은 AT-183·AT-184·AT-186 |
| T46-b | `review.spec.ts` 46~50줄 | 구역 `보고서`, 줄 글 `승인 · {번호} · 점도 측정 결과 · v1`. `이 묶음 읽음` 뒤 그 줄이 `완료된 알림` 구역에 있다 |
| T46-b | `operations.spec.ts` 36~48줄 | 고치지 않아도 통과해야 한다(구역 이름·링크 이름 그대로) |
| T46-c | `history.spec.ts` 32~35줄 | 제목 이름 `{번호}`(정확히 일치). 목록 글 `점도 측정_V1 · 반려`, `점도 측정_V2 · 승인`. 새 확인은 AT-187 |
| T46-c | `exports.spec.ts` 28·36줄, 41·44·116·117줄 | `v1 · 내보낼 기록` → `내보낼 기록_V1`. 버튼·창 이름 `내려받기` |
| T46-c | `flat-design.spec.ts` 104~112·125~140줄, `step-sidebar.spec.ts` 117줄, `report-page.spec.ts` 193~195줄 | 고치지 않아도 통과해야 한다. 사이드바 항목 수를 세는 단언이 있으면 `공유` 하나만큼 고친다 |
| T46-d | `note-clipboard.spec.ts` 50·55줄 | `page.locator("main").getByRole("status")` → `page.locator(".toast")`. 새 확인은 AT-188·AT-189 |
| T46-e | `projects.spec.ts` 26줄 | `코드 E2E001` → `E2E001`. 검토함 버튼 글을 단언하는 곳이 있으면 12.1의 7번 글로 |

### 6.2 Aside 점검(화면 단위의 완료 조건, A-135)

새 빌드인지 먼저 확인한 뒤(T46-b가 들어간 빌드면 알림 설정 창에 `보기 방식`이 없다) 1440×900에서 잰다.

| 단위 | 재는 것 |
|---|---|
| T46-b | 세 구역의 순서와 구역 사이 16px, 줄 안 순서(글 → 시각 → 배지 → 바로가기), 바로가기 아이콘이 24px에서 "밖으로 나가는 화살표"로 읽히는지(사람이 본다), 툴팁 글, 머리의 `완료된 알림 정리`(위험 테두리)와 `모두 읽음`이 서로 다른 묶음(24px)인지, 375px에서 줄이 넘치지 않는지 |
| T46-c | `h1` 글, 라디오 18px·글자 오른쪽·줄 높이 44px, 글머리 없음, `공유` 구역의 위치와 위 선 |
| T46-d | 스낵바 넷, 고르기 창: 축소 그림 폭이 모두 240px, 캡션 왼쪽이 그림 왼쪽과 같고 그림 바로 위, 창이 화면 높이를 넘지 않고 본문이 스크롤, 붙여넣은 PNG가 표로 읽히는지(사람이 본다) |

## 7. 백엔드 작업(T46-a)

- `backend/apps/notifications/models.py`: `Notification.cleared_at = models.DateTimeField(null=True)` + 마이그레이션 `0003_notification_cleared_at.py`.
- `backend/apps/notifications/services.py`:
  - `list_notifications`의 조회에 `cleared_at=None` 조건을 더한다(안 읽은 수는 이 함수를 쓰므로 같이 맞는다).
  - 새 함수:

    ```python
    def clear_read(actor: ActorContext) -> int:
        """완료된(읽은 것으로 보이는) 내 알림을 목록에서 영구히 뺀다. 행은 남겨 같은 dedup_key의 알림이 다시 생기지 않게 한다."""
        ids = [n["id"] for n in list_notifications(actor) if n["read"]]
        return Notification.objects.filter(id__in=ids, recipient_id=actor.user_id, cleared_at=None).update(cleared_at=timezone.now())
    ```

- `backend/apps/reviews/api.py`: `path("notifications/clear", notifications_clear)`를 `notifications/<uuid:nid>/read` 앞에 더한다. `POST`만, `ok({"cleared": n})`.
- `backend/apps/authorization/mode_policy.py` 20줄: `r"|notifications/(([0-9a-f-]+/)?read|clear)"`.
- 시험(AT-185) — `backend/tests/integration/test_notifications.py`, `backend/tests/security/test_mobile_mode.py`.
- 문서(`api-and-permissions.md`의 알림 표 한 줄, `data-model.md` 210줄의 열 목록)는 T46-f가 고친다.

## 8. 모듈 경계, 작업 나누기와 순서

### 8.1 모듈 경계

- **알림 규칙은 서버의 `apps/notifications/services.py`만 안다**(무엇이 읽은 알림인지, 무엇을 정리하는지, 무엇을 목록에서 빼는지). `apps/reviews/api.py`는 지금처럼 경로만 잇는다. 화면은 응답의 `read`·`target_type`·`accessible`만 보고 구역과 바로가기를 정하며, `group`과 설정 `grouping`에 기대지 않는다. 화면이 정리할 알림의 id를 고르지 않는다(서버가 고른다).
- **PNG 만들기와 클립보드 쓰기는 `features/clipboard/`만 한다**(`copy.ts`, `ImagePickDialog.tsx`). `NoteHistoryPage.tsx`는 후보(표 요소·첨부 주소)를 모으고 결과를 알릴 뿐이다. 고르기 창은 보고서도 서버도 모른다(캡션과 PNG만 받는다).
- **안내는 `features/feedback/feedback.ts`의 기존 함수만 쓴다**(`snackbar`·`banner`·`showError`). 새 안내 부품을 만들지 않는다.
- **아이콘 그림은 `features/home/icons.tsx` 한 곳**에 둔다. 화면에 SVG를 직접 쓰지 않는다.
- **이미지 복사의 권한 검사와 감사기록은 서버의 기존 `POST /notes/clipboard`가 한다.** 프론트엔드가 권한을 판단하지 않는다.

### 8.2 단위와 파일 범위

경로는 `frontend/src/`, `frontend/tests/e2e/`, `backend/` 아래다. 적지 않은 파일은 건드리지 않는다.

| 단위 | 담당 | 고치는 파일 |
|---|---|---|
| **T46-a 알림 정리 끝점** | 백엔드 | `apps/notifications/models.py`, `apps/notifications/migrations/0003_notification_cleared_at.py`(새 파일), `apps/notifications/services.py`, `apps/reviews/api.py`, `apps/authorization/mode_policy.py` · 시험: `tests/integration/test_notifications.py`, `tests/security/test_mobile_mode.py` |
| **T46-b 알림 화면** | 프론트엔드 | `features/notifications/NotificationsPage.tsx`, `features/notifications/NotificationSettings.tsx`, `features/home/icons.tsx`(`open`), `styles.css`(맨 끝 `.check-list time`) · 시험: `notifications.spec.ts`, `review.spec.ts`(46~50줄) |
| **T46-c 보고서 열람 화면** | 프론트엔드 | `features/history/NoteHistoryPage.tsx`, `features/exports/ExportPanel.tsx`(66·67줄) · 시험: `history.spec.ts`, `exports.spec.ts` |
| **T46-d 복사 스낵바·이미지 복사** | 프론트엔드 | `features/history/NoteHistoryPage.tsx`(`공유` 구역 안과 복사 상태), `features/clipboard/copy.ts`, `features/clipboard/ImagePickDialog.tsx`(새 파일), `features/reviews/api.ts`(37줄 타입), `features/search/SearchPage.tsx`(`LinkCopyBar`), `features/auth/ResetLinkBox.tsx`, `styles.css`(맨 끝 `.image-pick`) · 시험: `note-clipboard.spec.ts` |
| **T46-e 당연한 말** | 프론트엔드 | `features/reviews/ReviewInbox.tsx`(70줄), `features/projects/ProjectsPage.tsx`(144줄) · 시험: `projects.spec.ts`(26줄) |
| **T46-f 마무리**(한 사람) | — | 전체 `npm run typecheck && npm run lint && npm run test:e2e`, `pytest -q`, Aside 점검 기록 · 문서: 결정 기록·인수 시험(9장), 추적표(FR-020·FR-025·NFR-006 줄에 T46과 새 AT), 구현 계획, `DESIGN.md`(10장), `api-and-permissions.md`, `data-model.md`, `CHANGELOG.md`, `CLAUDE.md` 현재 단계 |

### 8.3 순서

- `NoteHistoryPage.tsx`는 T46-c와 T46-d가 고친다. **T46-c를 먼저 병합하고 T46-d를 그 위에서 한다.**
- `styles.css`는 T46-b와 T46-d가 맨 끝에 서로 다른 블록을 더한다.
- T46-a, T46-b, T46-c, T46-e는 파일이 겹치지 않아 처음부터 동시에 진행한다. T46-b의 정리 버튼은 5.2의 계약만 보고 만들고, AT-186은 T46-a가 병합된 뒤 돌린다.
- e2e는 고정 포트(8000·5173)를 써서 한 번에 한 사람만 돌린다.

완료 조건(단위마다): ① 자기 인수 시험을 먼저 넣어 실패를 확인한 뒤 통과 ② 6.1의 고칠 확인 통과 ③ `screen-consistency`·`flat-design`·`step-sidebar`·`coach-marks`·`reflow` 통과(회귀) ④ 화면 단위는 6.2의 Aside 점검 값 기록. T46-a는 `pytest -q` 통과.

## 9. 결정 기록·인수 시험에 붙일 행(초안)

### 9.1 확정 결정 — `| ID | 상태 | 결정 | 영향 |`

| ID | 상태 | 결정 | 영향 |
|---|---|---|---|
| A-138 | 확정(2026-11-20) | **알림 화면 구조.** ① 알림마다 생긴 날짜·시각을 보인다 ② 보고서 제목을 `h2`로 쓰지 않는다. `h2`는 `보고서`이고 보고서 제목은 알림 줄에 적는다 ③ 맨 아래 `h2` `완료된 알림`에 읽은 알림을 프로젝트·보고서 구분 없이 모은다 | 책임자 요청. A-134 ④의 보고서별 묶음 구역이 `보고서` 구역 하나로 바뀐다. 구현은 D-55, 설정 `보기 방식`(A-33 ④)은 O-80. 반영: T46-b, AT-183 |
| A-139 | 확정(2026-11-20) | **완료된 알림을 정리(삭제)하는 버튼 `완료된 알림 정리`를 `모두 읽음` 옆에 둔다** | 책임자 요청. A-33의 "기록은 지우지 않는다"는 설정으로 끄거나 숨긴 알림에 관한 말이고, 정리는 사용자가 직접 하는 새 동작이다. 행을 실제로 지울지는 O-81, 구현은 D-56. 반영: T46-a·T46-b, AT-185·AT-186 |
| A-140 | 확정(2026-11-20) | **모든 알림(시스템·보고서)에 관련 화면으로 가는 버튼을 달고, 그 버튼은 모두 바로가기 아이콘 하나로 한다** | 책임자 요청(아이콘 그림 첨부). O-79 해소(붙인다). 대상 주소는 D-57, 검토 요청의 대상은 O-82. 반영: T46-b, AT-184, DESIGN.md |
| A-141 | 확정(2026-11-20) | **보고서 열람 화면 다듬기.** ① `h1`은 보고서 번호만(`기록` 삭제) ② 개정본 목록의 버튼을 없애고 글머리를 라디오 단추로 ③ 날짜 앞 `제출` 삭제 ④ 내보내기 버튼의 툴팁은 `내려받기` ⑤ 공유 버튼은 `검토 결정`과 `의견` 사이에 `h2` `공유`로 따로 | 책임자 요청. 구현은 D-58, 공유의 범위·자리는 O-83, 용어 범위는 O-84. 반영: T46-c, AT-187 |
| A-142 | 확정(2026-11-20) | **복사 안내는 토스트(스낵바)로.** 텍스트 복사·이미지 복사의 안내를 스낵바로 내고, `이 버전 링크 복사`·`현재 보고서 링크 복사`도 누르면 스낵바로 알린다 | 책임자 요청. 다른 화면의 복사까지 넓힌 것은 D-59. 반영: T46-d, AT-188, DESIGN.md |
| A-143 | 확정(2026-11-20) | **이미지 복사는 보고서 안의 표나 올린 이미지를 복사하는 기능이다.** 여럿이면 모달로 고른다: 라디오 단추, 세로 나열, 축소한 표·이미지를 같은 가로 크기로 함께 보이고, 왼쪽 위 바로 위에 `표 1`·`이미지 1` 캡션 | 책임자 요청. D-20의 "원본 첨부 파일 바이트는 포함하지 않는다"가 이미지 첨부에 한해 바뀐다(PNG로 다시 그린 그림이 클립보드에 들어간다. 원본은 A-55로 이미 로그인 사용자 모두 내려받는다). 구현은 D-60. 반영: T46-d, AT-189 |
| A-144 | 확정(2026-11-20) | **화면의 당연한 말은 지운다**(예: 제출 시각 앞의 `제출`). 판단하기 어려운 것은 책임자에게 묻는다 | 책임자 요청. 지울 목록은 D-61(12.1), 물을 목록은 O-86(12.2). 반영: T46-b·c·e, AT-190, DESIGN.md |

### 9.2 설계 제안 — `| ID | 제안 | 이유·조정 범위 |`

| ID | 제안 | 이유·조정 범위 |
|---|---|---|
| D-55 | 알림 화면(A-138): 읽은 알림은 `완료된 알림`, 안 읽은 알림은 `target_type`이 `note_revision`이면 `보고서`, 아니면 `시스템 알림`. 빈 구역은 그리지 않는다. 알림 글은 종류가 맨 앞(`검토 요청 · {번호} · {제목} · v1`). 시각은 `YYYY-MM-DD HH:mm`(서울 시각, `(KST)` 없음). `이 묶음 읽음`은 `시스템 알림`·`보고서` 머리에 남긴다. 설정 `grouping`은 화면에서 쓰지 않는다 | 홈의 최근 알림과 시스템 알림이 이미 종류를 맨 앞에 쓴다. 시각 형식은 포함한 실험의 발췌 기록이 쓰는 것과 같고, 완료된 알림은 오래될 수 있어 연도를 넣었다. `hide_read_after_days`는 완료된 알림을 기간 뒤 저절로 숨기는 설정으로, `auto_read_processed`는 처리된 요청을 바로 완료된 알림으로 보내는 설정으로 그대로 맞는다 |
| D-56 | 정리(A-139): 행을 지우지 않고 `Notification.cleared_at`을 채워 목록·안 읽은 수에서 영구히 뺀다. 끝점 `POST /notifications/clear`(본문 없음, 응답 `cleared` 건수, 다시 불러도 안전, 감사기록 없음, 검토 전용 세션 허용). 화면은 위험 버튼 + 확인 창(사유 없음) | 행을 지우면 백업 알림이 같은 날 다시 생긴다(`dedup_key` + worker 루프). 열 하나로 재발생을 막고 A-33과도 어긋나지 않는다. 되돌릴 수 없는 동작이라 DESIGN.md의 확인 창 규칙을 따랐다. 조정: O-81 |
| D-57 | 바로가기(A-140): 아이콘 `open` 하나. 보고서 알림 → 그 개정본(`#/notes/{id}/revisions/{id}`), 백업 알림 → `#/operations`, 재설정 요청 → `#/permissions`. `accessible`이 거짓이면 아이콘을 그리지 않는다. 눌러도 읽음으로 바꾸지 않는다 | 보고서 알림의 주소는 홈의 최근 알림과 같다. 재설정 요청은 줄 안 `링크 발급`이 그대로 있고, 바로가기는 계정을 관리하는 화면으로 보낸다. 읽음을 되돌릴 수 없으므로(A-136) 이동만으로 읽음이 되지 않게 했다. 조정: O-82 |
| D-58 | 보고서 열람 화면(A-141): 개정본 목록은 `ul.check-list` + 항목마다 라디오(`name="revision"`), 글은 `{이름} · {검토 상태} · {시각}`. `선택한 개정본`의 `h2`는 이름(`제목_V1`) 하나. `공유` 구역은 `선택한 개정본` 바로 다음. 내보내기 버튼과 창의 이름을 `내려받기`로 | 목록 역할과 이름을 지켜 기존 시험·낭독 이름이 유지된다. 이름에 제목과 버전이 다 들어 있어 `v1 · 제목 (제목_V1)`의 되풀이를 없앤다. 복사 버튼은 선택한 개정본에 작용하므로 그 구역 옆에 뒀다. 아이콘 버튼은 이름 = 툴팁 규칙이라 둘을 같이 바꾼다 |
| D-59 | 복사 결과(A-142): 성공은 `snackbar()`, 실패는 오류 배너. 보고서 열람 화면의 네 버튼과 함께 보고서 찾기의 복사 줄, 재설정 링크의 `복사`에도 적용 | 화면 공통 배치(A-130). 서버 변경 없음. 조정: 다른 화면을 빼려면 4.3 표의 아래 두 줄만 뺀다 |
| D-60 | 이미지 복사(A-143): 후보는 본문 표(화면의 `table` 요소)와 PNG·JPEG 첨부(미리보기 주소). 표는 SVG `foreignObject` → 캔버스로, 첨부는 `Image` → 캔버스로 PNG를 만든다(라이브러리 없음). 고르기 창의 축소 그림은 복사될 PNG 그 자체다. 0개는 스낵바 `복사할 표나 이미지가 없습니다.`, 1개는 바로 복사, 2개 이상은 고르기 창. 복사 직전에 기존 `POST /notes/clipboard`(`format: "IMAGE"`)를 불러 권한 검사와 감사기록을 남긴다 | 백엔드 변경 없이 D-20의 "서버가 권한을 검사하고 복사를 감사기록에 남긴다"를 지킨다. 축소 그림과 복사 결과가 같은 PNG라 만드는 길이 하나다. 한계: 감사기록에 어느 표·이미지인지는 남지 않는다, Chromium 밖 브라우저는 확인하지 않았다(11장) |
| D-61 | 당연한 말(A-144): 12.1의 여덟 곳을 지운다. 기준 — 값만 봐도 뜻이 하나로 읽히면 앞의 말을 지우고, 같은 화면에 비슷한 값이 둘 이상이라 헷갈리면 남긴다(예: `업무일`, `작성`·`담당`) | 판단이 갈리는 곳은 지우지 않고 12.2로 물었다. 코치마크·툴팁은 손대지 않았다 |

### 9.3 결정 필요 — `| ID | 결정할 사항 | 지금 사용하는 임시 기준 | 결정 시점 | 책임 역할 |`

| ID | 결정할 사항 | 지금 사용하는 임시 기준 | 결정 시점 | 책임 역할 |
|---|---|---|---|---|
| O-80 | 알림 설정의 `보기 방식`(보고서별 묶음 / 시간순, A-33 ④)을 어떻게 할지. 구역이 `시스템 알림`·`보고서`·`완료된 알림`으로 정해지면서 두 방식이 같은 화면이 된다 | 임시 기준(T46에 적용): 설정 창에서 `보기 방식`을 지운다. 서버의 값과 API는 그대로 둔다(되살리기 쉽다) | T46-b 시작 전 | 프로젝트 책임자 |
| O-81 | 정리한 알림의 행을 DB에서 실제로 지울지. 지우면 백업 알림이 같은 날 다시 생기는 것을 따로 막아야 한다 | 임시 기준(T46에 적용): 지우지 않는다. 정리 시각만 적고 목록에서 영구히 뺀다(사용자 눈에는 삭제와 같다) | T46-a 시작 전 | 프로젝트 책임자 |
| O-82 | 아직 처리하지 않은 검토 요청 알림의 바로가기를 어디로 보낼지: 보고서 열람 화면(그 개정본) 또는 `검토하기` 화면. 승인·반려는 `검토하기`에서만 한다 | 임시 기준(T46에 적용): 모든 보고서 알림은 보고서 열람 화면의 그 개정본으로(홈의 최근 알림과 같다) | 책임자가 화면을 본 뒤 | 프로젝트 책임자 |
| O-83 | `공유` 구역에 넣을 버튼과 자리. `검토 결정`(선택한 개정본 구역의 끝)과 `의견` 사이에는 `버전 비교` 구역도 있다 | **확정 2026-11-20(책임자)**: 자리는 `선택한 개정본`(검토 결정) 바로 다음, `버전 비교` 앞. 버튼은 `이 버전 링크 복사`·`현재 보고서 링크 복사`·`텍스트 복사`·`이미지 복사` 넷(내려받기는 화면 머리에 그대로) | 해소 | 프로젝트 책임자 |
| O-84 | `내보내기`라는 말을 어디까지 `내려받기`로 바꿀지: 창 이름, 실패 문구 `내보내기를 만들지 못했습니다.`, 검토 전용 안내 `…내려받기·내보내기는 막혀 있습니다`(여기서 `내려받기`는 원본 파일) | 임시 기준(T46에 적용): 버튼 이름·툴팁과 창 이름만 바꾼다. 나머지 문구는 그대로 | 책임자가 화면을 본 뒤 | 프로젝트 책임자 |
| O-85 | 보고서 찾기 화면의 `이미지 복사`(고른 보고서 여럿의 글을 그림 한 장으로)를 어떻게 할지. 이미지 복사의 뜻이 표·이미지 복사로 정해졌다(A-143) | 임시 기준(T46에 적용): 그대로 둔다 | 책임자가 화면을 본 뒤 | 프로젝트 책임자 |
| O-86 | 당연한 말인지 판단이 갈리는 여덟 곳(12.2)을 지울지 | **확정 2026-11-20(책임자)**: 12.3대로 일곱 곳을 바꾸고 5번(`점검`)만 그대로 둔다 | 해소 | 프로젝트 책임자 |

### 9.4 인수 시험 — `| 시험 ID | 단계 | 요구사항 | 시나리오 | 합격 기준 | 상태 |`

| 시험 ID | 단계 | 요구사항 | 시나리오 | 합격 기준 | 상태 |
|---|---|---|---|---|---|
| AT-183 | P1 | FR-020, NFR-006 | 알림 화면 구조 (A-138) (T46) | 검토 요청 두 건을 받은 사용자: `region` `보고서` 안에 두 줄이 있고 `h2`는 `보고서` 하나(보고서 번호가 든 `h2` 0개); 줄 글이 `검토 요청 · {번호} · {제목} · v1`; 줄마다 `time` 요소가 있고 글이 `^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$`, `datetime` = `created_at`; 한 줄을 체크하면 그 줄이 `region` `완료된 알림`으로 옮겨 가 체크됨·비활성·취소선; `완료된 알림`은 `main` 안 마지막 구역; 설정 창에 `보기 방식` 없음 | 미실행 · e2e `notifications.spec.ts`, `review.spec.ts` |
| AT-184 | P1 | FR-020, NFR-006 | 알림 바로가기 아이콘 (A-140) (T46) | 보고서 알림 줄의 링크 `보고서로 이동`의 `href`가 `#/notes/{note_id}/revisions/{target_id}`이고 누르면 그 개정본이 열림; 백업 알림 `서버·백업 관리하기로 이동` → `#/operations`; 재설정 요청 `사용자·권한 설정하기로 이동` → `#/permissions`; 세 링크의 `svg` 그림(`innerHTML`)이 같음; 툴팁 글 = 이름; 목록 응답을 `accessible: false`로 바꿔 주면 그 줄에 링크 0개; 링크를 눌러도 안 읽은 수 그대로 | 미실행 · e2e `notifications.spec.ts`, `operations.spec.ts` |
| AT-185 | P1 | FR-020 | 알림 정리 끝점 (A-139) (T46) | 읽은 알림 1·안 읽은 알림 1 → `POST /notifications/clear` 200 `cleared: 1` → 목록에 안 읽은 알림만, 안 읽은 수 그대로; 다시 부르면 `cleared: 0`; 남의 알림은 그대로; `auto_read_processed`가 참이면 처리된 검토 요청(읽음 시각 없음)도 정리되고 거짓이면 남음; 백업 알림을 읽고 정리한 뒤 같은 날 `notify_backup_due()`를 다시 불러도 목록에 백업 알림 없음, 그 행은 `cleared_at`이 찬 채 남아 있음; 검토 전용 세션 200 | 미실행 · pytest `test_notifications.py`, `test_mobile_mode.py` |
| AT-186 | P1 | FR-020, NFR-006 | 완료된 알림 정리 화면 (A-139) (T46) | 완료된 알림이 없으면 `완료된 알림 정리` 버튼 0개; 있으면 화면 머리에서 `모두 읽음`보다 왼쪽에 위험 테두리 버튼; 누르면 이름이 `완료된 알림 \d+건을 정리할까요?`인 창; `취소`면 그대로; `정리`면 `region` `완료된 알림` 0개·버튼 0개·스낵바 `알림 \d+건을 정리했습니다.`; 새로 고쳐도 0개; 안 읽은 알림과 상단 종의 숫자는 그대로 | 미실행 · e2e `notifications.spec.ts` |
| AT-187 | P2 | NFR-006 | 보고서 열람 화면 다듬기 (A-141) (T46) | `h1` 글 = 보고서 번호(정확히 일치); 개정본 목록에 `button` 0개, 개정본 수만큼 `radio`, 최신 개정본이 체크됨, `list-style-type: none`; 목록 글에 `제출` 없음; `v1` 라디오를 고르면 `선택한 개정본` `h2`가 `{제목}_V1`; `region` `공유`가 `선택한 개정본` 아래·`의견` 위에 있고 복사 버튼 넷이 그 안에(선택한 개정본 구역 안에는 0개); 아이콘 버튼 이름·툴팁 `내려받기`, `내보내기` 이름의 버튼 0개 | 미실행 · e2e `history.spec.ts`, `exports.spec.ts` |
| AT-188 | P2 | FR-015, FR-025, NFR-006 | 복사 스낵바 (A-142) (T46) | 보고서 열람 화면에서 네 버튼을 차례로 누르면 `.toast` 글이 각각 `이 버전 링크를 복사했습니다.`·`현재 보고서 링크를 복사했습니다.`·`텍스트를 복사했습니다.`·`이미지를 복사했습니다.`(이미지는 표 하나인 보고서); `main` 안에 `role="status"` 복사 문단 0개; 클립보드 글이 각각 그 주소·보고서 글; 보고서 찾기의 링크 복사도 `.toast` | 미실행 · e2e `note-clipboard.spec.ts` |
| AT-189 | P2 | FR-025, NFR-006 | 이미지 복사 고르기 창 (A-143) (T46) | 본문에 표 둘인 보고서: `이미지 복사` → 창 `이미지 복사`에 라디오 `표 1`·`표 2`(첫째 체크됨), 선택지가 세로(둘째의 y가 첫째 아래), 두 `img`의 폭이 같음(±1px), 캡션의 왼쪽 = `img`의 왼쪽(±1px)이고 캡션 아래 ≤ `img` 위; `표 2` → `복사` → 창 닫힘·스낵바·클립보드에 `image/png`·`POST /notes/clipboard` 한 번; `취소`면 호출 0번. 개정본 응답에 PNG 첨부 하나를 넣고 미리보기 주소를 그림으로 채워 주면 `표 1`·`표 2`·`이미지 1` 셋. 표 하나: 창 없이 스낵바·`image/png`. 표·이미지 없음: 창 없이 스낵바 `복사할 표나 이미지가 없습니다.`, `/notes/clipboard` 호출 0번 | 미실행 · e2e `note-clipboard.spec.ts` |
| AT-190 | P2 | NFR-006 | 당연한 말 삭제 (A-144) (T46) | 12.1의 여덟 곳이 `바꿀 글`대로: 프로젝트 상세에 `코드 `·`상태 ` 없음, 검토함 버튼 글에 제목이 한 번, 알림 설정의 체크박스 이름 `검토 요청(끌 수 없음)`·`승인`·`반려` 등 | 미실행 · e2e `projects.spec.ts`, `review.spec.ts`, `notifications.spec.ts`, `history.spec.ts` |

## 10. DESIGN.md에 넣을 문장(초안, T46-f가 옮긴다)

- **`화면 공통 배치`의 `아이콘 버튼` 항목 끝에 더한다**: "다른 화면으로 가는 줄 안 동작의 아이콘은 바로가기 하나다(`open`: 오른쪽 위가 열린 둥근 사각형과 그 모서리에서 나가는 화살표, A-140). 대상마다 다른 아이콘을 쓰지 않고 어디로 가는지는 이름(= 툴팁)이 말한다. 갈 수 없는 대상에는 아이콘을 그리지 않는다."
- **`오류 배너·로딩 버튼·완료 화면·스낵바`의 `스낵바` 항목 끝에 더한다**: "클립보드 복사의 결과(링크·텍스트·이미지)는 화면 안 문단이 아니라 스낵바로 알린다. 실패는 오류 배너다(A-142)."
- **`구역·카드·창`에 새 항목**: "**고르기 창**(`dialog.modal.image-pick`, A-143): 여럿 중 하나를 그림으로 보고 고를 때 쓴다. 선택지는 세로로 나열하고, 선택지마다 라디오 + 캡션(그림 왼쪽 위 바로 위, 14px 보조 글자색) + 같은 폭(240px)의 축소 그림(1px `line` 테두리). 본문은 넘치면 스크롤, 아래 줄은 `취소`와 주요 버튼. 고를 것이 하나뿐이면 창 없이 바로 실행한다."
- **`화면 공통 배치`의 `확인 창` 항목 끝에 더한다**: "목록에서 영구히 빼는 정리(완료된 알림 정리)도 같은 확인 창을 거친다(A-139)."
- **`배지·알림 띠·오류`의 마지막 항목 끝에 더한다**: "끝난 항목은 종류 구분 없이 맨 아래 `완료된 …` 구역에 모은다(A-138). 목록에서 하나를 골라 아래에 보여 줄 때는 글머리 대신 라디오 단추를 쓴다(A-141)."
- **`글자`에 더한다**: "보면 아는 말은 쓰지 않는다(A-144). 값만 봐도 뜻이 하나로 읽히면 앞의 말(`제출`·`코드`·`상태`)을 붙이지 않고, 화면·구역 이름을 줄마다 되풀이하지 않는다. 같은 화면에 비슷한 값이 둘 이상일 때만 말을 붙인다(`업무일`, `작성`·`담당`)."

## 11. 위험 요소와 범위 밖

| 위험 | 대비 |
|---|---|
| 표를 PNG로 만드는 길(SVG `foreignObject` → 캔버스)은 Chromium에서만 확인된 방식이다. 다른 브라우저는 캔버스를 오염된 것으로 보아 `toBlob`이 실패할 수 있고, 그림 안에서는 앱 서체 대신 시스템 서체가 쓰일 수 있다 | 실패한 후보는 빼고, 하나도 없으면 `복사할 표나 이미지가 없습니다.`로 끝난다(멈추지 않는다). AT-189가 Chromium에서 `image/png`를 확인하고, 붙여넣은 모양은 Aside 점검에서 사람이 본다. 확인한 환경은 지금도 Chromium뿐이다(DESIGN.md `미해결`) |
| 이미지 첨부의 그림이 클립보드로 나간다(D-20의 제한 변경) | 책임자 결정(A-143)으로 적는다. 복사마다 서버 권한 검사와 감사기록을 거친다. 검토 전용 세션에는 버튼이 없고 서버도 403으로 막는다 |
| 감사기록(`note.copied_out`, `IMAGE:revision:{id}`)에 어느 표·이미지를 복사했는지 남지 않는다 | 지금의 감사 단위(보고서·개정본)와 같다. 더 자세히 남기려면 끝점을 바꿔야 한다(이번 범위 밖) |
| `http://` 주소로 쓰면 브라우저가 `navigator.clipboard`를 주지 않아 모든 복사가 실패한다 | 링크 복사는 `복사하지 못했습니다.` 배너로 알린다(지금은 아무 반응이 없다). 운영 주소의 `https` 여부는 이 작업이 정하지 않는다 |
| 읽음으로 체크했지만 아직 처리하지 않은 검토 요청·재설정 요청도 완료된 알림이라 정리된다 | 할 일은 `검토하기`·`사용자·권한 설정하기` 화면에 그대로 남는다. 확인 창이 "다시 볼 수 없습니다"를 말한다 |
| 정리는 화면에 보이는 최신 100건 안의 완료된 알림만 뺀다. 더 오래된 완료된 알림이 그 뒤에 올라온다 | 다시 누르면 된다. 스낵바가 정리한 건수를 말한다 |
| 검토 전용(모바일) 세션의 Manager가 백업·재설정 알림의 바로가기를 누르면 막힌 화면으로 간다 | `main.tsx`의 지금 막힌 화면 처리 그대로. 알림 화면은 세션 종류를 모른다(지금도 그렇다) |
| `보기 방식`을 지우면 A-33 ④가 화면에서 사라진다 | O-80으로 묻는다. 서버 값은 남아 되살릴 수 있다 |
| 기존 e2e 여럿이 알림 구역 이름·글 순서·`기록` 제목·`v1 · ` 글에 기대고 있다 | 6.1에 파일·줄을 적었다. 각 단위가 같은 변경에서 고친다 |
| 바로가기 아이콘 좌표는 그려 보지 않았다 | Aside 점검에서 사람이 보고 다듬는다. 조건(3.1)만 지키면 좌표는 바꿔도 된다 |

**범위 밖**(요청에 없어 하지 않는 것):

- 홈의 최근 알림(모양·읽음 처리·재설정 요청의 주소), 상단 줄.
- 보고서 열람 화면에 첨부 목록을 보여 주는 일, 날짜 형식을 화면끼리 맞추는 일(개정본 목록·검토 결정은 지금 형식 그대로).
- 보고서 찾기의 `이미지 복사` 동작(O-85), `copyNotes`·`render` 정리.
- 알림을 한 건씩 정리하는 버튼, 정리 되돌리기, 정리한 알림 조회.
- 검토하기 화면을 주소로 바로 여는 길(O-82가 `검토하기`로 정해지면 따로 설계한다).
- 12.2의 여덟 곳(O-86).

## 12. 당연한 말 목록

`frontend/src/features/` 아래 화면의 보이는 글을 훑었다. 코치마크와 툴팁은 뺐다.

### 12.1 지운다(D-61)

| # | 파일:줄 | 지금 | 바꿀 글 | 단위 |
|---|---|---|---|---|
| 1 | `history/NoteHistoryPage.tsx:74` | `h1` `DRL-261117-1 기록` | `DRL-261117-1` | T46-c |
| 2 | `history/NoteHistoryPage.tsx:90` | 버튼 `v1 · 승인`(옆의 이름 `점도 측정_V1`과 버전이 겹친다) | 버튼 삭제. 줄 글 `점도 측정_V1 · 승인 · {시각}` | T46-c |
| 3 | `history/NoteHistoryPage.tsx:93` | `제출 2026. 11. 17. 오후 3:02:11` | `2026. 11. 17. 오후 3:02:11` | T46-c |
| 4 | `history/NoteHistoryPage.tsx:100` | `h2` `v1 · 점도 측정 (점도 측정_V1)` | `점도 측정_V1` | T46-c |
| 5 | `notifications/NotificationsPage.tsx:62·70` | 구역 이름·제목 `DRL-261117-1 알림`, `DRL-261117-1 · 점도 측정`, `접근할 수 없는 기록 알림` | 없어진다(구역 `보고서`) | T46-b |
| 6 | `notifications/NotificationSettings.tsx:8·33` | 범례 `받을 알림` 아래 `검토 요청 알림(끌 수 없음)`·`승인 알림`·`반려 알림` | `검토 요청(끌 수 없음)`·`승인`·`반려` | T46-b |
| 7 | `reviews/ReviewInbox.tsx:70` | 버튼 `DRL-261117-1 점도 측정_V1 · 점도 측정`(제목이 두 번) | `DRL-261117-1 · 점도 측정_V1`. 이름이 없는 옛 항목은 `{번호} · v{n} · {제목}` | T46-e |
| 8 | `projects/ProjectsPage.tsx:144` | `코드 PAM · 상태 진행 중` | `PAM · 진행 중` | T46-e |

### 12.3 책임자 답(2026-11-20, O-86 해소) — T46-e에서 바꾼다

| 12.2 # | 결정 | 바꿀 글 |
|---|---|---|
| 1 | 지운다 | 시각 뒤 `(KST)`와 표 머리 `시각(KST)` → `시각`. 내보내기 파일 안 표기는 그대로 |
| 2 | 지운다 | `개정본 목록` → `개정본`, `프로젝트 목록` → `프로젝트`, `보고서 목록` → `보고서`, `검토 요청 목록` → `검토 요청`. `h2`·`data-section`·`aria-label`·사이드바 항목을 함께 바꾸고 기대는 시험도 고친다 |
| 3 | 바꾼다 | 알림 화면 구역 `h2`는 `시스템`·`보고서`·`완료`(A-138의 `완료된 알림`도 `완료`) |
| 4 | 지운다 | 한 사람만 있는 줄의 `작성`·`제출`·`작성자` 접두어. 검토함 상세처럼 작성자·제출자가 나란히 있는 곳은 그대로 |
| 5 | 그대로 | `점검 {시각}` |
| 6 | 바꾼다 | 변경 이력 화면 입력칸 라벨 `감사 범위` → `대상` (`h2`는 그대로) |
| 7 | 바꾼다 | `기록 보기` → `보고서 보기`, `이 기록을 볼 수 없습니다.` → `이 보고서를 볼 수 없습니다.`, `같은 실험 후속 기록` → `같은 실험 후속 보고서` |
| 8 | 바꾼다 | 버전 비교의 `+ `·`- ` 기호를 지우고 말만(`추가: …`, `삭제: …`, `첨부 추가: …`, `첨부 제거: …`) |

### 12.2 책임자에게 묻는다(O-86) — 답은 12.3

| # | 파일:줄 | 글 | 왜 판단이 어려운가 |
|---|---|---|---|
| 1 | `history/NoteHistoryPage.tsx:125`, `history/AuditPage.tsx:43`, `history/CommentThread.tsx:15` | 시각 뒤 `(KST)`, 표 머리 `시각(KST)` | 국내 연구실 한 곳이라 당연해 보이지만, 검토 결정·감사 기록은 증빙으로 내보일 수 있어 시간대를 밝힌 것일 수 있다 |
| 2 | `history/NoteHistoryPage.tsx:85`, `projects/ProjectsPage.tsx:82`, `reports/ReportsPage.tsx:109`, `reviews/ReviewInbox.tsx:65` | 구역 제목의 `목록`: `개정본 목록`·`프로젝트 목록`·`보고서 목록`·`검토 요청 목록` | 목록 위의 `목록`은 당연하지만, 사이드바 항목 이름이기도 하고(`data-section`·`data-step`) 시험 여럿이 이 이름에 기댄다 |
| 3 | `notifications/NotificationsPage.tsx:70` | 구역 제목 `시스템 알림` | 화면이 알림 화면이라 `알림`은 당연하다. 하지만 책임자가 새 구역을 `완료된 알림`이라 불렀고 이 구역도 `시스템 알림`이라 불렀다. `시스템`·`보고서`·`완료`로 맞출지 |
| 4 | `history/NoteHistoryPage.tsx:115`, `reviews/ReviewInbox.tsx:70`, `experiments/ExperimentDetailPage.tsx:309` | 이름 앞의 `작성 홍길동`, `제출 홍길동`, `작성자 홍길동` | 그 줄에 사람이 한 명뿐이라 당연해 보이지만, 인계가 있으면 작성자와 제출자가 다르고 검토함 상세(78줄)는 둘을 나란히 쓴다 |
| 5 | `operations/OperationsPage.tsx:321` | 상태 카드의 `점검 2026. 11. 20. 오전 9:00:00` | 카드의 시각은 점검 시각일 것 같지만, `마지막 백업` 같은 카드에서는 백업한 시각으로 읽힐 수 있다 |
| 6 | `history/AuditPage.tsx:31·32` | `h2` `감사 범위` 바로 아래 입력칸 라벨 `감사 범위` | 같은 말이 두 번이지만, 입력칸에는 보이는 라벨을 둔다는 규칙(DESIGN.md `입력`)이 있어 라벨을 지우기 어렵다. 구역 제목을 바꿀지 라벨을 바꿀지 |
| 7 | `daily-notes/NoteCard.tsx:317`, `history/NoteHistoryPage.tsx:54·221` | 버튼 `기록 보기`, 오류 `이 기록을 볼 수 없습니다.`, 버튼 `같은 실험 후속 기록` | 보고서 열람 화면의 `h1`에서 `기록`을 뺐다. 그 화면으로 가는 버튼과 문구의 `기록`도 `보고서`로 바꿀지 |
| 8 | `history/NoteHistoryPage.tsx:162~164` | `+ 추가: …`, `- 삭제: …`, `+ 첨부 추가: …` | 기호와 말이 같은 뜻을 두 번 말한다. 다만 색 없이 구분하려고 일부러 둘 다 쓴 것일 수 있다 |
