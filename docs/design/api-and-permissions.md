# API 계약·권한 명세

> 상태: 설계 제안 v0.3(T35 권한 최소화 + A-57 시스템 Author + A-61 Author·Approver 배타 + T28 측정 항목·템플릿 + T31 결과 표 + T32 보고서 + T33 비교 표 + T36 정리 + T37 표 서식 반영) · 갱신: 2026-12-02 · 기준: [PRD](../product/prd.md), [데이터 모델](data-model.md), [T36 정리 명세](t36-a56-cleanup-spec.md), [T35 권한 최소화 명세](t35-minimal-permissions-spec.md), [T28 측정 항목 명세](t28-measurement-items-spec.md)

이 문서는 구현 전 계약으로 시작했고, 구현된 경로는 각 T 작업 기록([구현 계획](../plans/implementation-plan.md))을 함께 본다. 2026-11-10 T35로 2장 권한 체계와 관련 끝점이 바뀌었다. 2026-11-11 A-57(D-31)로 Author가 프로젝트별 역할에서 시스템 전체 역할이 됐고, 같은 날 A-61(D-32)로 모든 계정이 Author로 시작하며 Author·Approver는 계정마다 하나만 갖는다(구현 진행 중, [T35 명세 11·12장](t35-minimal-permissions-spec.md)). 2026-11-11 T28로 측정 항목·측정 템플릿 끝점과 action `measurements.manage`가 추가됐다(4장 끝, [T28 명세 5장](t28-measurement-items-spec.md)). 2026-11-13 T36으로 제출·승인의 서명·재인증, 초안 체크포인트, 복사 한 노트 제한, 프로젝트 `CLOSED`, 자료 묶음이 없어졌다(A-101~A-104, D-41, [T36 명세 5장](t36-a56-cleanup-spec.md)).

## 1. 공통 규약

기본 경로는 `/api/v1`이다. 인증은 동일 출처 서버 세션을 기본으로 한다. 변경 요청은 CSRF를 검사하고 로그인에도 예외를 두지 않는다. UUID는 문자열, 서버 시각은 UTC ISO 8601, 업무일은 `YYYY-MM-DD`이다. 페이지 목록은 기본 50건·최대 100건의 커서 방식 제안이다.

성공 응답은 `data`, `meta`를 사용한다. 오류는 다음 형태로 통일한다.

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "제출에 필요한 항목을 확인하세요.",
    "fields": {"experiments": "실험을 하나 이상 넣거나 ‘실험 없음’을 선택하세요."},
    "request_id": "request-reference"
  }
}
```

실제 내부 경로·SQL·스택 추적·원본 내용은 오류 응답에 포함하지 않는다. 기술 근거: [S04](../references/sources.md#s04), [S10](../references/sources.md#s10).

### 상태 코드

| HTTP | 코드 예 | 계약 |
|---|---|---|
| 400 | INVALID_REQUEST / VERSION_PRECONDITION_REQUIRED / INVALID_TOKEN | JSON·형식 오류, 필수 버전 조건·Idempotency-Key 누락, 만료·사용된 초기 설정/재설정 토큰 |
| 403 | AUTHENTICATION_REQUIRED / AUTHENTICATION_FAILED / PERMISSION_DENIED / MODE_RESTRICTED / CSRF_FAILED | 세션 인증 필요, 권한·모드 거부. 프레임워크 기본과 일관되게 구분 |
| 404 | RESOURCE_NOT_FOUND | 존재하지 않거나 존재 자체를 숨겨야 하는 리소스 |
| 409 | STATE_CONFLICT / IDEMPOTENCY_MISMATCH / DRAFT_VERSION_CONFLICT | 업무 상태·요청키·제출 대상 버전 충돌 |
| 412 | DRAFT_ETAG_MISMATCH | 초안 PATCH의 If-Match 불일치 |
| 413 | PAYLOAD_TOO_LARGE | 파일·본문 허용 크기 초과 |
| 415 | UNSUPPORTED_MEDIA_TYPE | 허용되지 않는 업로드 형식 |
| 422 | VALIDATION_FAILED | 제출 필수 항목 등 의미적 검증 실패 |
| 429 | RATE_LIMITED | 로그인·업로드·검색 등의 제한 초과 |
| 503 | DEPENDENCY_UNAVAILABLE | 필수 저장·검사 구성요소 장애 |

DRF 기본 검증 응답과 다른 422 구분은 중앙 예외 처리기로 명시 구현한다. 인증 안 됨을 401로 가정한 프론트 분기를 만들지 않는다. 기본 세션 인증 응답과 CSRF 요건은 [S10](../references/sources.md#s10)을 참고한다.

## 2. 권한 체계 (T35, A-52~A-55, A-57, A-61)

권한 판정은 **활성 사용자·세션 ∩ 세션 모드 ∩ 역할(Manager·Approver·Author — 셋 다 시스템 전체, A-57) ∩ 소유자(본인이 만든 것인지) ∩ 상태 불변 규칙**이다. `authorize(actor, action, target, owner_id=None)`가 아래 규칙표로 판정하며 표에 없는 action은 거부한다(규칙 6). 역할은 `PermissionGrant`에 `role.author`(SYSTEM, D-31)·`role.approver`(SYSTEM)·`role.manager`(SYSTEM) 행으로 저장한다. 기능 코드별 체크박스·자료 묶음별 grant·참여자 관리·프로젝트별 Author 지정은 없앴다. **활성 계정은 `role.author`·`role.approver` 중 정확히 하나를 갖고**(계정 생성 시 Author, Manager가 계정별로 토글), `role.manager`는 독립이다. 역할 없는 계정은 없다(A-61, D-32).

| action | 규칙 | 뜻 |
|---|---|---|
| `notes.read`, `catalog.read`, `assets.read`, `assets.download`, `audit.read`, `projects.create`, `exports.create` | 로그인 | 제출본·자료·원본·변경 이력(O-19 임시 기준) 열람, 프로젝트 생성, 내보내기 생성. `catalog.read`는 측정 항목·측정 템플릿 열람도 포함(T28) |
| `assets.upload` | 새 원본: 로그인 / 기존 원본의 새 버전: `Asset.owner_user` | 원본 업로드 |
| `notes.draft.read` | 소유자(작성자 또는 담당자) | 초안 열람(A-29). 다른 사람은 Manager라도 404. T30: 실험 초안·폐기본도 이 action(owner=`created_by`)으로 판정하고 아니면 404(A-69·A-75) |
| `notes.create` | Author(어느 프로젝트든, 공통 업무 포함, A-57) | 노트·실험·배합표 행·시료·측정 등록, 배합번호 발급 |
| `notes.edit`, `notes.submit`, `notes.amend` | Author **이고** 담당자(`responsible_user`) 본인 | 초안 수정·제출·정정 |
| `notes.review` | Approver(시스템 전체, A-53) | 검토·승인·반려. 자기 승인 금지는 별도 검사 |
| `comments.write` | Author 또는 Approver | 의견 |
| `tickets.read` | 로그인 사용자(검토 전용 포함) | 티켓 목록·상세(D-87) |
| `tickets.write` | Manager·Approver·Author 중 하나 | 티켓 만들기·고치기·보드 이동(D-87) |
| `tickets.delete` | 보고자 또는 Manager | 티켓 삭제 표시(D-87). 세부 업무 삭제는 만든 사람 또는 Manager(D-91) |
| `tickets.fields` | Manager | 티켓 추가 열 만들기·바꾸기·숨기기(A-224). 완료·담당자 이전·공동 담당자 규칙은 서비스가 검사한다([T54 명세](t54-ticket-tree-spec.md) 3.2) |
| `notes.archive`, `notes.transfer`, `projects.archive`, `permissions.manage`, `users.manage`, `operations.view` | Manager | 남의 초안 폐기, 담당 인계, 프로젝트 보관·복원(T36: `종료` 없음, A-102), 역할 지정, 계정 관리, 운영 화면. 기본 템플릿 지정도 `permissions.manage`(T36) |
| `projects.update` | 프로젝트 생성자(`created_by`) 또는 Manager | 프로젝트 정보 수정, 빈 프로젝트 삭제. ~~PROJECT 범위 묶음 생성~~(T36에서 묶음 삭제) |
| `catalog.manage`, `templates.manage` | PROJECT 범위 묶음(배합표): Author **이고** (`owner_id`가 None 또는 본인)(T29, D-34 ⑥). ~~배합 행의 `owner_id`는 `creator_of("formulation.registered")`, 없으면 `creator_of("formulation.issued")` — 번호만 발급한 행도 발급한 사람만 고친다. `owner_id`를 넘기지 않는 열·단위·표 생성은 Author 판정 그대로~~ **2026-11-11 A-66·D-35 ③(설계 제안):** `owner_id` = **배합표 소유자**(표 생성 감사기록 행위자 → `Project.created_by` → 없으면 None). 행 발급·행 저장·열·단위·붙여넣기·이름·역할 수정 모두 이 검사. 표 생성·표 복사는 Author 판정만 / 그 밖: 새 항목은 로그인, 기존 항목의 새 버전·사용 중지는 만든 사람(등록 감사기록의 행위자: `template.created`·`formulation.registered`). ~~기본 템플릿 지정은 묶음 전체 속성이라 묶음 소유자(PERSONAL은 주인, PROJECT는 Author, LAB은 Manager)~~ **T36(2026-11-13, D-41 ②·④):** 규칙 이름 `_collection_rule` → `_catalog_rule`(판정 동일). 대상이 배합표면 `ResourceRef("project", table.project_id)`로 위 판정, 원료·문서·템플릿은 `SYSTEM` 대상으로 새로 만들기는 로그인 전원·고치기는 만든 사람. `ResourceRef("collection", …)`은 만들지 않는다. 기본 템플릿은 연구실에 하나이고 지정은 Manager(`permissions.manage`) | 자료·템플릿 등록·개정 |
| `measurements.manage` (T28) | Author **이고** (`owner_id`가 None — 새 항목·새 템플릿 — 또는 `owner_id == 본인`). 이관으로 생긴 항목(`created_by` NULL)은 `owner_id=None`이라 Author 누구나 | 측정 항목 생성·수정(이름·단위·등급 선택지·사용 중지), 측정 템플릿 생성·새 버전·사용 중지. Approver는 못 만든다(A-61). `created_by`를 모델에 기록하므로 D-26처럼 감사기록을 뒤지지 않는다(D-33). REVIEW_ONLY 세션은 쓰기 403 `MODE_RESTRICTED`. **T33(A-91):** 저장한 비교 표의 만들기(owner 없음)·고치기·삭제(owner=`created_by`)에도 쓴다 — 새 action 없음. 비교 표 피벗·저장한 표 열람은 `catalog.read`, CSV는 `exports.create`(둘 다 로그인). 피벗·CSV는 POST라 검토 전용 세션은 미들웨어가 막는다 |

삭제된 action: `projects.manage`(→ `projects.update`·`projects.archive`), `projects.members.manage`, `assets.copy_out`, `exports.archive_all`. 정책 버전 `2026-11-10.1` → A-57 구현 뒤 `2026-11-11.1`(D-31, 설계 제안) → T28 `measurements.manage` 추가 뒤 `2026-11-11.2` → T29 `_collection_rule` project 가지 소유자 검사 뒤 `2026-11-11.3`. A-66 표 단위 소유자 반영 때 다음 정책 버전으로 올린다(D-35, 미구현). T30은 새 action 없이 기존 규칙만 쓴다(정책 버전 그대로 `2026-11-11.3`): 실험 읽기 `notes.read`(초안·폐기본은 `notes.draft.read` owner=`created_by`, 아니면 404), 생성 `notes.create`, 수정·제출·폐기·칸·배합 연결·차시 삭제·불러오기·첨부는 `catalog.manage` owner=`created_by`(Author ∧ 본인, 프로젝트 ACTIVE). 다른 Author가 제출된 남의 실험에 쓰면 403, 남의 초안이면 404(D-36). T32도 새 action이 없다(정책 버전 그대로 `2026-11-11.3`): 프로젝트 없는 보고서의 판정 대상은 `SYSTEM`(`notes.*`는 대상 프로젝트를 보지 않음), 실험 넣기·발췌·빼기는 `notes.edit`(Author ∧ 담당자), 넣는 실험은 `experiments.readable`로 읽고 `SUBMITTED`가 아니면 422, 이니셜 지정은 `users.manage`(D-38). T33(2026-11-11)도 새 action 없이 `catalog.read`·`exports.create`·`measurements.manage`를 쓴다(정책 버전 그대로). **T36(2026-11-13):** action 목록은 그대로이고 `_collection_rule` → `_catalog_rule` 이름 변경·묶음 대상 삭제·grant 범위 `COLLECTION` 삭제(`authorization/0005`, `authz_epoch` +1)로 정책 버전 `2026-11-13.1`(D-41 ②).

초안 공개(A-29 확정): 작성자·담당자만 열람한다. 유일한 예외는 공식 담당 인계(A-30)이며 인계 대상은 Author다(A-57, 프로젝트 무관). ~~Author와 Approver는 한 사람이 겸할 수 있다(A-53, D-24 대체).~~ Author와 Approver는 한 계정이 함께 가질 수 없다 — 계정마다 둘 중 하나이며 Manager가 토글한다(A-61, 2026-11-11). 자기 검토는 금지이며 최초 작성자·담당자·실제 제출자가 검토자로 지정되거나 결정하는 것을 서버가 거부한다. 담당 인계는 DRAFT·RETURNED 노트만 된다(그 밖은 409). 마지막 활성 Manager의 Manager 해제는 대체 Manager 없이는 막는다. 만든 사람이 비활성화된 템플릿·배합은 아무도 고치지 않는다 — Author가 복사하거나 새로 만든다(A-58).

## 3. 상태·모드 가드

| 행위 | ACTIVE 프로젝트 | ARCHIVED 프로젝트 | REVIEW_ONLY 세션 |
|---|---|---|---|
| 노트 열람·검색 | 로그인 사용자 전원(초안은 본인) | 같음 | 허용 범위 |
| 초안 생성·수정·제출 | DRAFT에서 가능 | 불가 | 불가 |
| 승인·반려 | 열린 제출 요청 | 불가 | Approver면 가능 |
| 의견 작성 | Author·Approver | 기본 불가 | Approver면 가능 |
| 보관·관리 | Manager | 복원은 Manager | 불가 |
| 다운로드·내보내기 | 로그인 사용자 | 같음 | 불가 |
| P1 불러오기·복제 | 편집 가능한 초안/새 노트 | 불가 | 불가 |
| 개인 화면 설정 저장(`PUT /me/home-layout`) | 해당 없음 | 해당 없음 | 불가(403 `MODE_RESTRICTED`). 읽기(GET)는 허용 |

T36(2026-11-13, A-102)으로 `CLOSED`(종료) 열을 지웠다. 프로젝트 상태는 진행·보관 둘이고, 옛 종료 프로젝트는 마이그레이션 `projects/0004`가 모두 `ARCHIVED`로 옮겼다(열린 검토가 걸린 것은 Manager가 복원해야 처리). 코드의 `status != "ACTIVE"` 가드는 그대로다.

모바일 세션 한도는 서버 세션 속성으로 검사하며 임의 요청 헤더 하나로 WORKSPACE로 바꾸지 않는다. 실제 기기 인증까지 제공하는 것은 아니며 관련 미정 사항은 [결정 문서](../decisions/decision-log.md)를 따른다. REVIEW_ONLY 허용 action은 `notes.read`·`notes.draft.read`·`notes.review`·`comments.write`·`catalog.read`·`assets.read`뿐이다.

## 4. 계정·프로젝트·역할·템플릿 API

아래 `{id}`는 서버에서 발급한 해당 엔터티 UUID이다. 사용자 입력의 전체 필드를 모델에 자동 할당하지 말고 엔드포인트별 허용 필드만 처리한다.

| Method | 경로 | 동작·핵심 입력 |
|---|---|---|
| GET | /auth/csrf | CSRF 준비 |
| POST | /auth/login | login_name, password. 진입 경로·정책에 따라 세션 모드 설정 |
| POST | /auth/logout | 현재 세션 회수 |
| ~~POST~~ | ~~/auth/reauthenticate~~ | ~~현재 사용자 재인증, auth_event_id 발급~~ T36(A-101)으로 삭제(404). 재인증 오류(`ReauthRequiredError`)도 없어졌다 |
| GET | /me | 사용자·세션 모드·만료 정보. T32: `initials` 포함 |
| GET | /me/capabilities | `{policy_version, authz_epoch, roles: {manager, approver, author}}`(T35, A-57·D-31. 2026-11-10 계약의 `author_project_ids[]`는 `author` bool로 바뀜). `grants` 키 없음. 활성 사용자는 `author`·`approver` 중 정확히 하나가 true(A-61) |
| GET·PUT | /me/home-layout | 홈 런처 아이콘 순서·숨김(A-44, D-25). A-45 뒤 프론트는 `hidden`을 무시하고 항상 `[]`로 저장한다(서버 계약은 그대로). GET은 로그인한 누구나(REVIEW_ONLY 포함), `{order, hidden}`이며 `order`에는 레지스트리 전체 ID가 항상 들어 있다(`no-store`). PUT은 CSRF + `Idempotency-Key`, 본문 `{order, hidden}` 전체 교체. 알 수 없는 ID·중복·알 수 없는 키는 422 `VALIDATION_FAILED`. 감사기록 없음. 권한을 바꾸지 않는다. T56(A-235): 응답에 `shortcuts`(사이드바 바로 가기 ID 목록, null = 홈 앞 5개). PUT 본문의 `shortcuts`는 선택이며 없으면 저장된 값을 그대로 두고, null이면 기본으로, 목록은 0~5개·알려진 ID·중복 없음(아니면 422 `shortcuts`) |
| PUT | /me/avatar | T56(A-236·D-93) 내 프로필 사진. 본문 `{image}` — PNG·JPEG·WebP data URL(바이트가 형식과 맞고 32KB 이하, SVG 거부, 아니면 422 `image`) 또는 null(지움). CSRF + `Idempotency-Key`. REVIEW_ONLY 403 `MODE_RESTRICTED`. 감사기록 없음. 응답 `{image}` |
| GET | /avatars | T56 로그인한 누구나. 사진이 있는 사용자 전원(비활성 포함) `{사용자 ID: data URL}`. 의견·사이드바 동그라미가 사용자로 찾는다 |
| GET / POST | /users | Manager. 사용자 목록/초기 계정·초대 발급. 새 계정은 **Author로 시작**한다(A-61, D-32; 응답 모양은 그대로). 계정 추가 UI는 사용자·권한 화면(A-59). T32: 요청에 선택 `initials`(서버가 대문자로 저장), 응답·목록에 `initials`(없으면 `""`). 형식(영문 2~5자)·중복(대소문자 무시, 비활성 포함)·동시 입력 충돌은 422 |
| PATCH | /users/{id} | Manager, CSRF, Idempotency-Key. T32(A-84): `{initials, reason}` — 사유는 본문 `reason`(역할 변경과 같은 방식), 없으면 422. 형식·중복 422, 넣은 뒤 빈 값 422, 사용자 없음 404. 감사기록 `user.initials_changed`(전 → 후, 값이 같으면 없음). 바꿔도 이미 발급한 번호는 그대로 |
| POST | /users/{id}/deactivate | Manager. reason, Idempotency-Key. 계정 비활성화·세션 회수·감사기록. UI는 사용자·권한 화면(A-59) |
| POST | /auth/password-reset/request | 계정 존재 여부를 드러내지 않는 재설정 요청. 항상 202·빈 본문. IP당 `LOGIN_RATE_LIMIT`(기본 15분 5회)으로 제한하며 초과 시 429 `RATE_LIMITED`. 활성 계정이면 Manager에게 `PASSWORD_RESET_REQUESTED` 알림(사용자·날짜별 1건) (A-39) |
| POST | /users/{id}/password-reset-link | Manager, Idempotency-Key. 일회용 재설정 링크의 `{uid, token, expires_in_seconds}`를 201로 한 번 돌려준다(`Cache-Control: no-store`). 서버는 URL을 만들지 않는다. 토큰·uid는 감사기록·로그·알림에 남기지 않는다. 사용자 없음 404, 비활성 사용자 409 `STATE_CONFLICT`. 완료는 `/auth/password-reset/complete` (A-39) |
| POST | /auth/password-reset/complete | 유효한 일회용 토큰과 새 암호 |
| GET | /health | 로그인한 누구나. 헤더 연결 신호용. `{maintenance}`만 돌려주고 DB를 한 번 읽는다(실패 시 500). `no-store` |
| POST | /users/{id}/responsibility-transfers | Manager(`notes.transfer`). 대상·새 담당자(Author)·사유. 최초 작성자는 유지 |
| GET | /projects/{id}/handover | Manager(`notes.transfer`). 작성 중(DRAFT·RETURNED) 노트의 번호·작성자·담당자와 인계 후보(활성 Author 전원, A-57)만. 초안 내용은 없다(A-29). 프로젝트가 있는 옛 노트만 |
| GET | /notes/handover | Manager(`notes.transfer`). T32: 프로젝트 없는 작성 중(DRAFT·RETURNED) 보고서의 번호·작성자·담당자와 인계 후보만(내용 없음). 프로젝트 화면의 "프로젝트 없는 보고서 담당 인계" 영역 |
| GET / POST | /folders | 로그인 사용자. 전체 폴더 목록/생성 |
| PATCH / DELETE | /folders/{id} | Manager. 이름·상위 폴더 변경/내용을 이동한 뒤 폴더만 삭제. 생성·변경·삭제는 감사기록(`folder.*`) |
| GET / POST | /projects | 로그인 사용자. 전체 프로젝트 목록/생성(A-54). 생성자는 `projects.update`만 갖고 **Author를 자동으로 받지 않는다**(A-57·D-31; 작성하려면 Manager가 Author로 지정) |
| GET / PATCH | /projects/{id} | 상세(로그인 사용자)/정보 수정(생성자 또는 Manager, `projects.update`). expected_row_version |
| POST | /projects/{id}/lifecycle | Manager(`projects.archive`). ~~CLOSED/~~ARCHIVED/ACTIVE 전환, 사유·예상 버전. T36(A-102): 전이는 `ACTIVE ↔ ARCHIVED`뿐, `target_status: "CLOSED"`는 422 `{"target_status": "알 수 없는 상태입니다."}`, 열린 검토가 있으면 보관 409 |
| DELETE | /projects/{id} | 생성자 또는 Manager(D-27). 기록·참조 없는 빈 프로젝트만 삭제 |
| GET | /roles | Manager. `{policy_version, users: [{id, login_name, display_name, is_active, authz_epoch, manager, approver, author}]}`(A-57·D-31: `author`는 bool, `projects` 키 없음). `no-store` |
| PUT | /users/{id}/roles | Manager, CSRF, Idempotency-Key. `{manager, approver, author, expected_authz_epoch, reason}` 전체 교체(세 역할 모두 bool, A-57·D-31) → `{resource_id, version(새 authz_epoch), replayed}`. 사유 없음 400, 역할 값이 bool 아님·알 수 없는 키 422, **`author`·`approver`가 둘 다 true 또는 둘 다 false면 422 `VALIDATION_FAILED` `{"author": "Author와 Approver 중 하나만 고르세요."}`(A-61, D-32)**, 사용자 없음 404, 비활성 사용자·epoch 불일치·마지막 Manager 해제 409 `STATE_CONFLICT`. 감사기록 `permission.changed`(사유·epoch) |
| GET / POST | /templates | 접근 가능한 템플릿 조회/생성(새 템플릿은 로그인 사용자~~, PROJECT 묶음이면 Author~~). T36: `collection_id` 쿼리·입력 없음, 목록은 전체(이름 순), 생성 `{name}`·권한 `templates.manage` 대상 `SYSTEM` |
| POST | /templates/{id}/default | T36: Manager만(`permissions.manage`). 연구실에 기본 템플릿 하나(`one_default_template`) |
| POST | /templates/{id}/versions | 새로운 불변 템플릿 버전 생성(만든 사람). **T37:** `initial_body`도 노트 본문과 같은 본문 형식 검사(5.2)를 지난다 — 실패하면 422 `{"initial_body": "기본 본문 형식·크기를 확인하세요."}` |
| POST | /templates/{id}/retire | 사용 중지(만든 사람) |
| GET | /measurement-items?q=&include_inactive= | **T28.** `catalog.read`(로그인, REVIEW_ONLY 포함). `q`는 `key LIKE norm_key(q)%` 또는 `name ICONTAINS q`(공백·대소문자·전각만 다른 이름을 같은 항목으로 찾음). 기본은 `active`만, `include_inactive=1`이면 사용 중지 포함. `name` 순, 페이징 없음. 항목 모양 `{id, name, key, unit, kind, grade_options, active, created_by(uuid 또는 null), created_at}` |
| POST | /measurement-items | **T28.** `measurements.manage`(Author), CSRF, Idempotency-Key. `{name, unit, kind: NUMBER\|GRADE\|TEXT, grade_options[]}` → 201 `{id}`. 422 필드별: `name` 필수·200자, `kind` 값(`NUMBER, GRADE 또는 TEXT여야 합니다.`), NUMBER는 `unit` 필수·`grade_options` 비움, TEXT(T31, A-64)는 `unit` 선택·`grade_options` 비움(`글자 항목에는 등급 선택지를 넣지 않습니다.`), GRADE는 `grade_options` 2개 이상·중복 없음·각 1~50자. **중복 키**(사용 중지 항목 포함, 이름·단위가 모두 같을 때 — 같은 이름·다른 단위는 별개 항목, A-62) → 422 `{"name": "같은 이름의 항목이 이미 있습니다: {기존 name} ({기존 unit 또는 '단위 없음'})"}`. 같은 요청키 재전송은 재생(중복 검사는 `run_once` 안, T28 명세 11장), 다른 본문 409 `IDEMPOTENCY_MISMATCH` |
| PATCH | /measurement-items/{id} | **T28.** `measurements.manage` + 만든 사람(`created_by` NULL인 이관 항목은 Author 누구나). `{name?, unit?, grade_options?, active?}` 1개 이상 → `{resource_id, version: 0, replayed}`. `kind` 포함·알 수 없는 키·빈 본문 422, NUMBER 항목에 `grade_options` 422, 중복 키 422(위와 같은 문구), 이름·단위 변경 시 `key` 재계산. 사용 중지 항목도 수정 가능(되살리기). 감사기록 `measurement_item.updated`(`before_ref`에 `필드:전→후` 요약) |
| GET | /measurement-templates?include_inactive= | **T28.** `catalog.read`. `[{id, name, active, created_by, latest_version_no, latest_version_id(또는 null)}]`, `name` 순 |
| POST | /measurement-templates | **T28.** `measurements.manage`(Author). `{name}` → 201 `{id}`. 이름 유일성 없음 |
| GET | /measurement-templates/{id} | **T28.** `catalog.read`. `{id, name, active, created_by, created_at, versions: [{id, version_no, created_by, created_at, items: [항목…]}]}` — `versions`는 번호 오름차순, `items`는 `item_ids` 순서의 **현재** 항목 값(사용 중지 항목 포함, 없는 ID는 `(삭제된 항목)`으로 표시) |
| POST | /measurement-templates/{id}/versions | **T28.** `measurements.manage` + 만든 사람. `{item_ids: [uuid…]}` → 201 `{id, version_no}`. 422: 비어 있음·중복·존재하지 않음·사용 중지 항목 포함. 사용 중지 템플릿 409 `STATE_CONFLICT`. 번호는 `select_for_update` 뒤 `max+1`. 감사기록 `measurement_template.version_created` |
| POST | /measurement-templates/{id}/retire | **T28.** `measurements.manage` + 만든 사람. `{reason?}` → `{resource_id, version: 0, replayed}`. 멱등(이미 중지면 그대로 200). 되돌리기 끝점 없음. 감사기록 `measurement_template.retired` |

**삭제된 끝점(404):** `GET·PUT /users/{id}/permission-grants`, `POST /permissions/preview`, `GET·PUT /projects/{id}/members`.

역할 변경 PUT은 대상 사용자의 `authz_epoch`를 검사해 Manager끼리의 덮어쓰기를 막는다. 역할 변경은 변경 전후·행위자·사유를 감사기록에 남긴다. 복잡한 역할 상속 API는 제공하지 않는다.

## 5. 노트·검토 API

| Method | 경로 | 계약 |
|---|---|---|
| GET | /notes?scope=all\|mine&q=&author_id=&date_from=&date_to= | T32 보고서 목록(A-86). 보이는 행 = 제출 개정본이 있는 노트(로그인 전원) ∪ 내가 작성자·담당자인 노트, `VOID` 제외. 남의 노트는 마지막 제출본의 제목·개정번호. `q`(200자 이하) = 번호·제목 부분 일치 또는 본문 글자(기존 검색 색인의 가시성 규칙), `date_*` = 만든 날(O-46). 항목 `{note_id, display_number, name, title, workflow_state, revision_no, has_my_draft, author, created_date, updated_at, submitted_at}` — `submitted_at`은 마지막 제출 시각(없으면 null, T56 보고서 찾기의 제출한 날). `has_my_draft`는 내가 현재 담당자일 때만 true. 정렬: 내 노트는 작업 초안 `updated_at`, 남의 노트는 마지막 제출 시각, 내림차순 200건. 날짜 형식·극단 날짜·`q` 초과 422. ~~`work_date`·`project_id`·`state` 쿼리~~ 없음 |
| POST | /notes | T32: `{work_date?, template_version_id?}`로 **프로젝트 없는** 보고서 초안 생성(Author). `project_id`는 받지 않는다. 번호 `{이니셜}-{yymmdd}-{n}`(A-84), 이니셜 없으면 422 `initials`. Idempotency-Key 필수 |
| GET | /notes/{id} | 메타데이터, 현재/확정 버전 포인터, 허용 동작 |
| GET | /notes/{id}/draft | 편집 가능한 초안 표현과 strong ETag |
| PATCH | /notes/{id}/draft | If-Match + Idempotency-Key, 허용 필드만 수정 |
| ~~GET~~ | ~~/notes/{id}/checkpoints~~ | ~~열람 가능한 저장 체크포인트 목록~~ T36(A-89)으로 삭제(404). 저장은 체크포인트를 만들지 않는다(~~O-59: 쌓인 행은 DB·백업에만~~ A-105: 테이블 삭제) |
| ~~POST~~ | ~~/notes/{id}/restore-checkpoint~~ | ~~과거 내용을 새 작업 초안 상태로 복원~~ T36으로 삭제(404) |
| POST | /notes/{id}/submissions | expected_draft_version, reviewer_id(활성 Approver)~~, auth_event_id, statement_version~~. T36(A-101): 암호 재확인·서명 없음, 옛 두 키는 보내도 읽지 않는다(422 아님) |
| GET | /notes/{id}/revisions | 공식 제출 개정본 목록(로그인 사용자). T32: 항목마다 `name`(`제목_V{n}`) |
| GET | /notes/{id}/revisions/{revision_id} | 정확한 불변 본문·표·출처·검토 상태. 첨부 파일명 가림 없음(A-55). T36: ~~`attestations`는 유지(T36 이전 개정본은 당시 서명, 새 개정본은 `[]`)~~ A-105(2026-11-13)로 `attestations` 키 삭제, `decisions` `[{decision, actor_id, actor_name, at, reason}]` 추가 — 그 개정본 검토 요청의 `ReviewDecision`을 `at` 순으로, `actor_name`은 지금 표시명(이름 스냅샷 없음) |
| GET | /notes/{id}/diff?from=&to= | 두 접근 가능한 버전의 변경 비교. T32: 스냅샷 `schema 1`·`2`를 같은 형식(실험 번호 목록/없음/미선택)으로 맞춰 비교하고 대표 배합은 비교하지 않는다 |
| POST | /notes/{id}/amendments | base_revision_id, reason, 예상 상태. 새 작업 초안 생성(담당자 본인) |
| POST | /notes/{id}/resume-returned | 반려된 버전에서 작업 초안 생성 |
| POST | /notes/{id}/lifecycle | 초안 폐기 표시, 사유(본인 미제출 초안은 담당자, 그 밖은 Manager) |
| POST | /notes/{id}/excerpts | T32 실험 넣기·발췌. `{expected_draft_version, experiment_id, parts[0~6], run_ids\|null, insert_at\|null}` → `DraftView`. 한 트랜잭션: 블록 삽입(기존 노드만, 출처 줄 포함) + `NoteExperiment` 기록 + 선택 시 첨부 + 버전 +1 + 감사 `note.excerpted`. 제출된 실험만(내 초안 422, 볼 수 없는 실험 404). `parts []`는 연결만. `insert_at`이 본문 길이를 넘으면 끝에 붙이고 음수는 422. 노트를 잠그고 DRAFT를 다시 확인, 같은 요청키 재전송은 저장된 결과. 크기 초과·모르는 부분·남의 행 422, 버전 불일치 409 |
| DELETE | /notes/{id}/experiments/{experiment_id} | T32 포함 목록에서 빼기(연결만, 본문·첨부는 남음) → 204. 감사 `note.experiment_removed`, 버전 그대로. 연결 없음·남의 초안 404, DRAFT 아님 409 |
| GET | /reviews | 나에게 지정된 검토 요청 목록(Approver) |
| GET | /reviews/{id} | 검토 요청 버전과 정확한 대상 노트 개정본. T36: 응답에서 `statement`·`statement_version` 삭제 |
| POST | /reviews/{id}/decisions | expected_review_version, target_revision_id, APPROVE/RETURN, reason~~, auth_event_id~~. T36(A-101): 암호 재확인·서명 없음(`auth_event_id`는 읽지 않음). 자기 승인 403·버전 409·보관 프로젝트 409 그대로 |
| GET | /reviewers · /projects/{id}/reviewers | 제출 화면의 검토자 후보: 활성 Approver 전원(본인 제외, 프로젝트 무관). `/reviewers`는 T32에서 추가(프로젝트 없는 보고서용), 옛 경로는 유지 |
| GET / POST | /notes/{id}/comments | 의견 조회/작성(Author 또는 Approver). 한 번도 제출하지 않은 노트는 초안 소유자(작성자·담당자)만, 그 밖은 404. target_revision_id 선택 |
| POST | /comments/{id}/revisions | 본인 의견 수정본 추가. expected_comment_version |
| POST | /comments/{id}/withdraw | 본인 의견 철회 표시. 원문 보존 |
| GET | /notifications | 허용 대상의 알림 |
| POST | /notifications/{id}/read | 읽음 표시 |

### 5.1 초안 생성 예시

다음 UUID 문자열과 날짜는 계약 설명용 예시이다.

```http
POST /api/v1/notes
Idempotency-Key: draft-create-unique-client-key
Content-Type: application/json
```

```json
{
  "work_date": "2026-10-18",
  "template_version_id": null
}
```

T32(2026-11-11)부터 `project_id`는 받지 않는다(보내도 무시). 새 보고서는 프로젝트가 없고 번호는 `HGD-261111-1`처럼 이니셜·만든 날·일련번호다(A-84).

응답에는 note_id, display_number, draft_version을 반환한다. 제목·결과가 비어 있다는 이유로 초안 생성을 거절하지 않는다. 템플릿 미지정 시 기본 구조를 사용한다.

### 5.2 초안 수정과 ETag

GET `/notes/{id}/draft`는 편집용 필드와 row_version으로 구성된 표현을 반환한다. 권한에 따라 달라지는 allowed_actions는 이 표현이 아니라 `/notes/{id}`에서 제공한다. 이로써 ETag가 나타내는 초안 표현의 경계를 명확히 한다.

```http
PATCH /api/v1/notes/{note_id}/draft
If-Match: "draft-{note_id}-7"
Idempotency-Key: unique-save-request-key
Content-Type: application/json
```

```json
{
  "title": "업무 결과 기록",
  "no_experiments": true,
  "result_summary": "자료 정리 결과를 기록함"
}
```

T32(2026-11-11)부터 옛 키 `primary_experiment_state`·`primary_experiment_id`·`experiment_none_reason`·`primary_formulation_state`·`primary_formulation_version_id`·`formulation_none_reason`은 422(수정할 수 없는 항목)이고, `DraftView`는 이들 대신 `name`·`experiments_state`(`UNSET/INCLUDED/NONE`)·`no_experiments`·`experiments[]`·`legacy_formulation`을 준다. 연결이 있는데 `no_experiments: true`면 422. 세부는 [T32 명세 5장](t32-report-page-spec.md).

**본문 형식 검사(`body_json`, T37 2026-11-13, A-106·D-42).** 새 끝점·요청/응답 모양·권한·감사 이벤트는 없다(서식 변경도 `PATCH` 초안 저장, 감사 `note.draft_saved`). 서버는 `body_json`을 아래 규칙으로 검사하고, 어기면 422 `VALIDATION_FAILED` `{"body_json": "지원하지 않는 본문 형식입니다(제목·목록·첨자·표·표 서식만 가능)."}`이며 초안은 바뀌지 않는다.

| 대상 | 통과 조건 |
|---|---|
| `tableCell`·`tableHeader`의 `bg`·`size`·`bc` | `null` 또는 토큰 문자열 — `bg`: `yellow` `green` `blue` `red` `purple` `gray`, `size`: `S` `L` `XL`, `bc`: `black` `red` `blue` `green` `gray` |
| 같은 칸의 `bw` | `null` 또는 정수 `2`·`3`(불리언·문자열·`2.0` 거부) |
| 같은 칸의 `colspan`·`rowspan` | 없거나 정수 1~100(불리언 거부) |
| 같은 칸의 `colwidth` | `null` 또는 정수 0~10000의 목록(100개 이하) |
| 같은 칸의 `align` | `null`·`left`·`center`·`right` |
| 다른 속성(`style`·`color` 등), 칸이 아닌 노드의 서식 속성 | 거부 |
| `table`·`tableRow`의 자식 | `table`은 `tableRow`만, `tableRow`는 `tableCell`·`tableHeader`만 |
| 표 한 줄 너비 | 병합과 위 줄에서 내려온 `rowspan`을 포함해 100칸 이하 |
| 본문 전체 표 칸 수 | 표마다 줄 수 × 너비의 합 25,000 이하(2,000줄 × 10열 결과 발췌는 통과) |
| `orderedList.start` | `null` 또는 정수 0~1,000,000 |

같은 검사를 템플릿 `initial_body`(오류 필드 `initial_body`)에도 하고, 새 노트 생성(`create_note`)과 복사·제출 스냅샷(`snapshot_of`)에서도 다시 해 검사를 거치지 않은 옛 행이 노트·개정본으로 들어가지 않게 한다. 발췌·배합표·추출 삽입은 속성 없는 표를 넣으므로 그대로이고, 본문에 서식 있는 표가 있어도 통과한다. 텍스트 복사·내보내기 Markdown·검색·개정 비교는 응답 모양이 같고 병합 표의 글자 줄만 덮인 자리를 빈 칸으로 채워 열을 맞춘다(병합 없는 표의 출력은 이전과 같다). `/experiments/**`·`/comparisons/**`는 변경 없음.

성공 시 새 draft_version과 ETag를 반환한다. 불일치 시 412로 현재 버전만 안내하고 강제 덮어쓰기 옵션을 제공하지 않는다. 본문 전체를 받는 저장도 동일 조건을 적용한다. 표준적 조건부 요청의 근거는 [S06](../references/sources.md#s06)이다.

### 5.3 제출·승인의 버전 조건

제출 하위 리소스의 POST에는 초안용 If-Match를 다른 리소스의 ETag인 것처럼 적용하지 않는다. 본문의 expected_draft_version을 트랜잭션에서 검사한다. 불일치는 409 DRAFT_VERSION_CONFLICT이다. 검토 결정도 expected_review_version과 target_revision_id를 검사한다. T36(A-101)부터 제출·승인 어느 쪽도 재인증·서명을 요구하지 않는다 — 누가·언제는 개정본(`submitted_by`·`submitted_at`)·`ReviewDecision`·감사기록에 남는다.

제출 직전 클라이언트는 해당 노트의 저장 대기열을 완료하고 최종 버전을 표시한다. 여러 노트 제출은 독립적인 단일 제출 요청들이며 일괄 성공 응답으로 실패를 숨기지 않는다.

## 6. 자료·파일·검색·내보내기 API

| Method | 경로 | 계약 |
|---|---|---|
| ~~GET / POST~~ | ~~/collections~~ | ~~전체 자료 묶음 조회/생성(PERSONAL 누구나, PROJECT 그 프로젝트 생성자 또는 Manager, LAB Manager).~~ T36(A-89, D-41)으로 삭제(404). 원료·문서·템플릿·원본은 연구실 공통 하나 |
| GET / POST | /experiments | **T30:** 조회 `?project_id=&q=&mine=1`(모두 선택, 로그인, 남의 초안·폐기본 제외, 최대 200건). 생성 `{project_id, work_date?, title?, copy_from?}`(Author, 프로젝트 ACTIVE) → 201 `{id, code}`, 상태 `DRAFT`, 번호 자동(`code`를 보내면 422, A-63·A-73) |
| GET / PATCH | /experiments/{id} | **T30:** 조회 → `ExperimentView`(필드·칸·차시·경고·첨부, 남의 초안 404). **T31:** `result_table` `{template, columns[], cells{run_id:{item_id:{value, status}}}}` 추가(값 있는 셀만, `value`는 원문, 마스터에 없는 항목 열은 `(삭제된 항목)`·kind TEXT·active false). 수정 `{expected_row_version, title?, purpose?, method?, conclusion?}`(만든 사람만, 그 밖의 키 422). 과거 노트의 고정 표시값은 그대로 |
| POST | /experiments/{id}/submit | `{expected_row_version}` → 공개 전환 `SUBMITTED`(한 방향, 제출 뒤에도 만든 사람이 고침 — A-72). 두 번째 제출 409 |
| POST | /experiments/{id}/discard | `{reason}`(필수, 500자 이내) + `Idempotency-Key` → 200 `{id, status: "VOID", row_version}`. 만든 사람만·초안만(A-75): 남의 초안 404, 남의 제출 실험 403, `DRAFT`가 아니면 409. 감사 `experiment.discarded` |
| PUT | /experiments/{id}/slots | 배합 칸 전체 교체 1~6개(id 없는 원소 = 새 칸, 배합이 든 칸 삭제 422) |
| POST | /experiments/{id}/load-from | `{expected_row_version, source_id}` → 목적·방법(덮어씀)·칸 구성(차시가 없을 때만) 복사, `{experiment, slots_kept}`. **T31:** 대상에 표용 시료가 없으면 결과 열(템플릿 버전·추가 항목)도 복사하되 사용 중지된 템플릿 버전·항목은 빼고 `columns_dropped: [이름]`(템플릿은 "이름 v번호"), 응답에 `columns_kept`. `POST /experiments {copy_from}`도 같은 규칙 |
| PUT | /experiments/{id}/result-columns | **T31.** `{expected_row_version, template_version_id \| null, extra_item_ids[]}` 전체 교체(만든 사람만) → 200 `ExperimentView`. 템플릿과 겹치는 추가 항목은 서버가 뺀다. 404 없는 버전·남의 초안. 422: 새로 고르는 비활성 템플릿, 없는·중복·새로 넣는 사용 중지 항목, `extra_item_ids` 40개 초과(조회 전), 열 합계 40개 초과, 값이 있는 열 빼기(`값이 들어 있는 열은 뺄 수 없습니다: 점도 (cP)`). 409 버전 불일치·프로젝트 비활성. 같은 내용이면 버전·감사 그대로. 감사 `experiment.result_columns_changed` |
| POST | /experiments/{id}/results | **T31.** `{expected_row_version, cells: [{run_id, item_id, value \| null}]}` 1~200개, 한 트랜잭션(만든 사람만) → 200 `ExperimentView`. 셀은 원문 1~50자 그대로 저장(A-81), `null`·빈 문자열은 지움. NUMBER 해석은 데이터 모델 `MeasurementResult` 참고(절댓값 10^17 이상 422 `숫자가 너무 큽니다.`). 404 남의 차시·초안. 422 개수·열 아님·50자 초과·같은 칸 두 번. 409 버전 불일치·프로젝트 비활성. 원문이 같으면 버전 그대로. 감사 `experiment.results_changed` |
| POST | /experiments/{id}/formulation-links | 배합 연결 명령 하나(번호 입력 `text`+`table_id?` / 집어 놓기 `formulation_ids` / `run_id` 한 칸 교체 / `clear`). 해석된 것만 저장(부분 저장), 나머지 `unresolved[{text, reason, message}]`. 연결 시점 최신 버전 고정, 같은 프로젝트 배합만. ~~결과가 있는 차시의 채워진 칸 변경 409~~ 결과가 있어도 교체·비우기 200, 값 유지(A-80, T31 — 감사 `after_ref` 끝 `(결과 유지)`) |
| DELETE | /experiments/{id}/runs/{rid} | `?expected_row_version=` 차시 삭제. 번호는 다시 쓰지 않는다. **T31(A-80):** 표용 시료와 그 결과는 함께 지우고 200(감사 `before_ref`에 `(결과 N개)`), 옛 시료·로트 기록이 있으면 409 `옛 시료나 로트 기록이 있는 차시는 지울 수 없습니다.` |
| POST | /experiments/{id}/attachment-uploads | `{filename, byte_size}` → 201 업로드 ID(만든 사람 검사 뒤 ~~LAB 묶음 `실험 첨부`에~~ `for_experiment=True`로 `assets.begin_upload`(T36, D-41 ⑤), 415·413 그대로) |
| POST / DELETE | /experiments/{id}/attachments, /experiments/{id}/attachments/{aid} | 첨부 연결 `{asset_version_id, caption?}`(중복은 한 줄) / 연결 해제(원본 보존). `row_version` 안 올림. T36: 붙이는 원본이 `for_experiment=True`가 아니면 422 `{"asset_version_id": "실험 첨부로 올린 원본만 붙일 수 있습니다."}`. 제출 전 실험의 첨부 원본과 붙이지 않은 실험 첨부(T36: `Asset.for_experiment`) 원본은 올린 사람에게만 보인다(A-77, 다른 사람에게는 자료 목록·열람·내려받기·검색·내보내기에서 404·제외) |
| GET | /projects/{id}/formulations | `?q=&table_id=` 배합 자동완성(로그인, `code_key` 부분 일치, 표 순서 → `seq`, 최대 20건, 버전 없는 행은 `latest_version_id: null`) |
| GET / POST | /materials, /material-lots | 원료·로트 참조 등록(로그인~~, 배합표 묶음은 Author~~)·조회. 수량·위치 필드 없음. T29: `GET /materials?q=`는 `code`·`name`·`aliases`의 정규화 값(`norm_key`) 부분 일치, `name` 순 최대 20건~~, `collection_id`와 함께 쓸 수 있고 둘 다 없으면 전체~~. T36: `collection_id` 쿼리·입력·응답 키 삭제, `q`가 없으면 전체(코드 순, 상한 없음). 원료 코드는 연구실 유일 — 중복 422 `{"code": "이미 있는 원료 코드입니다."}` |
| GET ~~/ POST~~ | /formulations | 배합 식별 정보. T36(A-103): `POST`는 삭제(405), `GET`은 **표가 없는 옛 자료실 배합만**(`table` NULL, 없으면 `[]`) `[{id, code, name, active, latest_version}]`. 새 배합은 배합표 끝점으로만 만든다 |
| POST | /formulations/{id}/versions | 정식 또는 번호 참조용 고정 버전. T36: 표가 없는 옛 배합이면 409 `STATE_CONFLICT` `옛 자료실 배합은 읽기 전용입니다. 배합표에서 새로 만드세요.`. 배합표 행은 Author ∧ (소유자 없음 ∨ 본인), 소유자 = ~~`creator_of`(T29, §2)~~ 배합표 소유자(A-66, §2) |
| GET / POST | /projects/{id}/formulation-tables | 배합표 목록(`position` 순, 로그인) / 생성 `{name, role, code}`(Author, 프로젝트 ACTIVE, 409 그 밖). 이름 유일성 없음. ~~수정·삭제 끝점 없음(O-29).~~ `code`는 영문자·숫자 1~10자 필수, 프로젝트 안 대소문자 무시 중복·형식 오류 422, 이후 불변(A-65·D-35). T29 |
| PATCH | /formulation-tables/{tid} | 이름·역할 수정 `{name?, role?}`(빈 값으로 비우기 허용, `code`가 오면 422). 배합표 소유자만(`catalog.manage`, A-67·D-35 ④). 감사 `formulation_table.updated`. **DELETE 끝점 없음** |
| POST | /formulation-tables/{tid}/copy | 표 복사 `{code, name?, role?}`: 새 표(호출자 소유), 열 구성과 행 최신 값 복사, 번호 `{약어}-{새코드}-001`부터, `source.copied_from`. Author(A-66·D-35 ⑤). 감사 `formulation_table.copied` |
| GET | /formulation-tables/{tid} | 배합표(열 `material_id` 포함·단위·행 최신 버전·`owner_id`·`format`=발급 형식). **T47(D-63)**: 새 행 안내 `number_prefix`(번호 앞글자)·`next_serial`(서버가 다음에 줄 일련번호)·`serial_width`(0 채움 자릿수)를 더한다(프로젝트 기본 표 별칭 응답도 같다). 로그인 사용자. T29 |
| GET | /projects/{id}/formulation-table | 기본 표(`table_position` 최솟값). 표가 없으면 `table_id` null. 로그인 사용자 |
| POST | /formulation-tables/{tid}/columns | 원료 열 `{material_id}`(NUMBER, 이름 스냅샷, 같은 표 중복 422) 또는 이름 열 `{name, kind}`. 권한 notes.create(Author). T29 |
| PUT | /formulation-tables/{tid}/unit | 단위 % / g. 권한 notes.create(Author). T29 |
| POST | /formulation-tables/{tid}/rows | 행 발급: `{}`·`{serial}` 번호만 / `{cells, remark}` 번호 + 버전 1 / `{copy_from}` 같은 표 배합의 최신 버전 복사. 번호는 ~~프로젝트 범위(D-34)~~ 코드가 있는 표는 `{약어}-{코드}-{NNN}` 표 범위(A-65), 코드 없는 기존 표만 프로젝트 범위(D-34). 표 소유자만(A-66). `experiment_code`는 422(A-49). 응답 `formulation_id`·`code`·`version_id`·`version_no`와 호환용 `id`. 권한 notes.create(Author). T29 |
| POST | /formulation-tables/{tid}/paste-preview · /pastes | 표 단위 붙여넣기. 프로젝트 범위 번호 중복은 오류 행. 등록 행마다 `formulation.registered`. T29 |
| POST | /projects/{id}/formulation-table/paste-preview · /pastes | 붙여넣기 미리보기 · 원자적 등록(`skip_error_rows`). 권한 notes.create(Author). T29부터 기본 표 별칭 |
| POST·PUT | /projects/{id}/formulation-table/rows · /columns · /unit | 행 (+)·열 (+)·단위 % / g. 권한 notes.create(Author). T29부터 기본 표 별칭(쓰기 서비스는 표 ID와 프로젝트 ID를 모두 받는다) |
| PUT | /formulation-table/rows/{formulation_id} | 행 저장 = 새 배합 버전(`expected_version_no`). T29: `catalog.manage` · Author ∧ (소유자 없음 ∨ 본인), 아니면 403 |
| GET | /notes/{id}/extractions/{asset_version_id} | 이 노트 첨부의 추출 조각(위치 포함)·상태 |
| POST | /notes/{id}/extraction-inserts | 확인(`confirmed`)한 조각만 본문에 삽입(`expected_draft_version`, 요청키) |
| POST | /notes/clipboard | 텍스트·이미지 복사 내용(~~`note_ids` 정확히 1개~~, `format` TEXT/IMAGE). 열람 권한·감사기록, 검토 전용 세션 거부. **T36(A-89, D-41 ⑨):** `{note_ids: [uuid 1~20개], format, revision_id?}` → `{format, items: [{note_id, revision_no, lines, text, link}], skipped: [note_id]}`. 노트마다 독립 처리·감사기록 `note.copied_out` 한 건, 원본 바이트 없음. 목록 아님·빈 목록·21개 이상·중복 422 `{"note_ids": "한 번에 1~20개까지 복사할 수 있습니다."}`, 노트가 둘 이상인데 `revision_id` 422, 없거나 볼 수 없는 노트는 `skipped`(UUID 형식이 아닌 값은 422), 볼 수 있는 노트가 없으면 404. 상한 20은 설계 제안 |
| GET·PUT | /notifications/preferences | 사용자별 알림 설정(A-33). 검토 요청은 끌 수 없음(422) |
| GET | /notifications/summary | 메뉴 배지용 안 읽은 수·표시 여부 |
| POST | /notifications/read | 내 알림 여러 건(`ids`) 또는 전부 읽음. 응답 알림에는 `state`·`group` 포함 |
| POST | /notifications/clear | 읽은(완료된) 내 알림을 목록·안 읽은 수에서 영구히 뺀다(A-139). 본문 `{}`, 응답 `{ cleared }`, 반복 안전, 감사기록 없음, 검토 전용 세션 허용 |
| POST | /notes/{id}/copies | 새 실험 복제·같은 실험 후속(`mode`, `items`, `work_date`). 원본 열람 + notes.create(Author). T32: 새 노트는 프로젝트 없이 복제한 사람의 새 번호(이니셜 없으면 422), `items`의 `formulation`은 422·`experiments`는 포함 목록만 복사(`excerpts []`) |
| POST | /comparisons/pivot | **T33(2026-11-11, A-90·A-92·A-93, D-39)** 비교 표 피벗. 본문 `Definition` `{formulation_ids, item_ids, excluded_run_ids, manual_rows}`(네 키 필수, 빈 목록 허용, 한도 50·40·500·20) → 200 `{formulations, columns, rows, manual_rows, summary, excluded, available_items, truncated}`. 실험 행은 `experiments.visible(actor)`(제출됨 + 내 초안)의 T31 표용 시료 결과만. 쓰기가 아니므로 요청키·감사 없음. `catalog.read`(로그인), POST라 검토 전용 세션 403 `MODE_RESTRICTED`. 옛 `GET /analytics/metrics`·`/analytics/measurements`는 **삭제**(404) |
| POST | /comparisons/pivot.csv | 같은 본문 → `text/csv` UTF-8 BOM, `attachment; filename="comparison-{yyyymmdd}.csv"`, `no-store`, 수식 주입 방지(A-94). 요청키 없음. `exports.create`(로그인), 감사 `comparison.exported` |
| GET | /comparisons · /comparisons/{cid} | 저장한 표 목록(모든 사람의 표, `updated_at` 내림차순 200건) · 하나(`ComparisonView`, 404 없음). 로그인(A-91) |
| POST | /comparisons | `{name, ...Definition}` → 201 `ComparisonView`(전체 보기). 요청키 필수. `measurements.manage`(owner 없음) — Author만, Approver 403(A-91) |
| PUT | /comparisons/{cid} | `{expected_row_version, name, ...Definition}` 전체 교체 → 200. 요청키 필수. 만든 사람만(`measurements.manage` owner=`created_by`): 없음 404·남의 표 403을 버전 검사(409)·본문 검사(422)보다 먼저. 내용이 같으면 버전·감사 그대로 |
| DELETE | /comparisons/{cid} | 204(행 삭제 + 감사). 요청키 필수. 404 없음(두 번째 요청 포함)·403 만든 사람 아님 |
| POST | /notes/{id}/table-inserts | 고른 행·열을 본문 표로 삽입(`expected_draft_version`, 요청키). 노트 수정 권한 |
| POST | /projects/{id}/formulation-numbers | 행 (+): 프로젝트 형식에 맞는 다음 배합번호 발급(`experiment_code`·`work_date`·`serial` 선택). 권한 notes.create(Author) |
| GET / POST | /executions, /samples, /measurement-results | 수행·시료·측정 출처 등록(Author). **T30:** 계약은 그대로이고 가드만 바뀐다 — 보이지 않는 실험(남의 초안·폐기본)은 404, 쓰기는 실험을 만든 사람만. `POST /executions`의 `formulation_version_id`는 실험 첫 칸(`slots[0]`)의 `ExecutionFormulation`으로 저장. **T28:** `POST /measurement-results`의 요청(`metric_name` 자유 문자열)·응답은 그대로이고, 서버가 `norm_key(metric_name)`과 같은 키의 측정 항목이 있으면 `item`을 연결한다(없으면 NULL). `GET /experiments/{id}/samples`의 측정 항목에 `item_id`(uuid 또는 null) 추가. **T31:** `POST /measurement-results`는 이름·단위가 맞는 항목이 없으면 422 `{"metric_name": "측정 항목에 없는 이름·단위입니다. 측정 템플릿 화면에서 항목을 먼저 만드세요."}`(항목 자동 생성 없음), 표용 시료에 넣으면 422 `{"sample_id": "결과 표 시료에는 결과 표로 입력하세요."}`. `POST /samples`는 `^R\d+(-T\d*)?$` 코드 422(표용 시료 코드 예약). `GET /samples`에 표용 시료도 보인다 |
| GET / POST | /source-documents | SDS/MSDS/TDS/COA/원본 문서 메타데이터. T36: `collection_id` 쿼리·입력 없음, 목록은 전체 |
| POST | /source-documents/{id}/versions | 원본 AssetVersion을 연결한 개정본(로그인 사용자, D-26) |
| POST | /assets/uploads | 업로드 세션 생성, ~~대상 collection·~~길이·형식(기존 원본의 새 버전은 `owner_user`만). T36: 본문 `{filename, byte_size, asset_id?, for_experiment?}`. `for_experiment`는 새 원본일 때만 뜻이 있고 기존 원본의 새 버전이면 무시(원본의 값 유지) |
| PUT | /assets/uploads/{id}/content | 검사 전 격리 영역에 바이트 전송 |
| POST | /assets/uploads/{id}/complete | 서버 길이·해시 확인, 검사 작업 등록. 중복 처리 방지 |
| GET | /assets?~~collection_id=~~q= · /assets/{id}/versions/{version_id} | 로그인 사용자. 메타데이터·검사·추출 상태. T36: 목록은 `for_experiment=False` 원본을 이름 순 최대 200건, `q`는 이름 부분 일치(선택). 실험 첨부 숨김 규칙 그대로 |
| GET | /assets/{id}/versions/{version_id}/preview | 안전한 파생 미리보기. 검사 통과 필수 |
| GET | /assets/{id}/versions/{version_id}/download | 로그인 사용자(A-55). 서버 인증 경로로 원본 전송. 공개 원본 URL 없음 |
| GET | /search | 정확 코드·필터·허용 텍스트·원문 위치. 제출본·원본은 전원, 초안은 본인만 |
| POST | /exports | scope, fixed_versions, include flags. ~~`mode`는 `GENERAL`만(`ARCHIVE`는 422).~~ T36: `mode`는 읽지 않고 응답·매니페스트에서도 뺐다(`ExportJob.mode` 열 삭제). 개정본 JSON에 `decisions` 추가(~~`attestations` 유지~~ A-105로 삭제), Markdown은 `## 검토 결정` 절을 쓴다(~~`## 내부 확인 서명` 절은 옛 서명이 있을 때만~~ A-105로 삭제). 작업 생성. T32: scope `NOTE`는 프로젝트 없는 보고서도 되고(`ExportJob.project_id` NULL), scope `PROJECT`는 그 프로젝트의 옛 노트만 담는다 |
| GET | /exports/{id} | 작업 결과. `restrictions`는 항상 `[]`, `complete`는 `true` |
| GET | /exports/{id}/download | 요청자 본인·만료 전·현재 권한 재검사 후 파일 전송 |
| GET | /audit-events | 로그인 사용자(O-19 임시 기준). `project_id`로 범위 제한 가능. T32: 한 번도 제출하지 않은 보고서의 `note.*` 이벤트는 작성자·담당자 외에는 숨긴다(초안 규칙). 한계: 프로젝트 없는 보고서 이벤트는 프로젝트별 조회에 나오지 않고 전체 조회에만 나온다 |
| GET | /operations/summary | 운영 대시보드 요약(Manager) |
| GET | /operations/status | Manager(`operations.view`). 상태 카드 8개 `{key,title,status,message,detail,checked_at}`, 일부 카드(db·storage·worker·capacity·backup·restore_drill)에 선택 키 `metrics`(DB 응답 ms, 용량·데이터 양, 백업 경과 시간, 복구 시험 경과 일수 등. 측정 대상 없음은 null). 판정 추가: DB 중앙값 200ms 초과 WARN, 복구 시험 90일 경과 WARN. `private, no-store` (A-37) |
| GET | /operations/jobs | 허용된 작업 상태·안전한 오류 상세 |
| POST | /operations/jobs/{id}/retry | 재시도 가능한 작업만, 운영 권한·중복 방지 |
| GET | /operations/backups | Manager. `{targets[{root,free_bytes,total_bytes}], last_job, sets[최근 20]}`. 저장 위치 목록은 서버가 정한다(`BACKUP_TARGETS` 설정 또는 운영·원본 디스크를 뺀 Windows 드라이브). `private, no-store` (A-37) |
| POST | /operations/backups | Manager, Idempotency-Key. `{target}`이 위 `targets[].root`와 정확히 같을 때만 `backup.create` 작업을 큐에 넣고 202 `{job_id, location}`. 목록 밖 422, 진행 중 작업 있음 409 `STATE_CONFLICT`, 점검 모드 중 503. 실행은 worker가 한다 (A-37) |
| GET | /operations/restore-drills | 실제 복구 시험 표시(백업과 분리) |

복잡한 자료 편집은 기본 메타데이터 PATCH와 새 버전 생성으로 제한한다. 삭제는 사용 중지 또는 참조 보호를 적용한다. 파일 바이트를 업데이트하는 AssetVersion PATCH는 제공하지 않는다.

내부 링크는 프론트 경로 `/notes/{id}` 또는 `/notes/{id}/revisions/{revision_id}`를 복사한다. 공유 링크 발급 API나 외부 사용자 초대 API는 없다. 사용자 계정 발급은 승인된 내부 연구실 사용자만을 대상으로 한다.

## 7. P1 API

> **2026-10-19 구현 반영:** 실제로 만든 P1 경로는 6장 표의 배합표·표 삽입·추출 삽입·복제·집계 행이다. 아래 표는 구현 전 설계 제안으로 남긴다. 불러오기 세션(`/imports/sessions`)·추출 작업 생성 경로는 만들지 않았다. A-18로 원본이 파일 업로드에서 프로젝트 배합표로 바뀌었기 때문이다.

| Method | 경로 | 계약 |
|---|---|---|
| POST | /imports/sessions | target_note_id, source_kind, source_version_id. 권한·고정 버전 검사 |
| GET | /imports/sessions/{id}/schema | 행·열 식별자 목록·검색·페이지. 전체 내용 무단 전송 금지 |
| POST | /imports/sessions/{id}/selection | row_ids, column_ids, hidden 선택. 서버 선택 해시 생성 |
| GET | /imports/sessions/{id}/preview | 일부 셀 미리보기 + 실제 선택 개수·경고 |
| POST | /imports/sessions/{id}/commit | expected_draft_version, selection_hash, acknowledged_warnings. 권한 재검사·1회 삽입 |
| POST | /assets/{id}/versions/{version_id}/extractions | 지원 추출기 작업 생성 |
| GET | /extractions/{id} | 허용된 추출 결과·위치·상태 |
| POST | /notes/{id}/insert-extraction | 선택된 추출 범위·대상 버전·사용자 확인 기록 |
| POST | /notes/{id}/copies | NEW_EXPERIMENT/FOLLOW_UP, target_project_id, target_date. 새 ID |
| ~~GET~~ | ~~/analytics/measurements~~ | ~~조건·단위별 결과, 원본 결과 ID 기준 집계~~ T33(A-90)으로 삭제 → 6장 `/comparisons/*` |

선택 행·열 ID는 서버가 해당 원본 버전에 존재하는지 검증한다. 클라이언트가 전달한 셀 값·파일 경로를 원본 데이터로 믿지 않는다. import commit은 표 삽입·출처·공개 이벤트~~·체크포인트~~를 같은 트랜잭션에 저장한다(T36부터 체크포인트 없음).

## 8. 요청키·원자성·파일 다운로드

Idempotency-Key는 사용자·동작·대상에 결합한다. 같은 키·같은 내용·같은 권한이면 저장된 결과 참조를 반환하고, 다른 내용은 409로 거부한다. 동시 요청은 DB 유일 제약과 잠금으로 한 번만 적용한다. 이전 응답이 성공했는지 알 수 없는 클라이언트 재시도도 같은 키를 사용한다.

사용자가 비활성화되면 내보내기 생성과 다운로드 모두 막는다. 생성한 패키지에 들어갈 각각의 자료 접근도 실행 시 다시 검사한다. 다운로드 시작 직전에 현재 정책을 확인한다. 이미 사용자에게 전달된 바이트는 회수할 수 있는 대상으로 취급하지 않는다.

엄격한 회수 기준을 유지하기 위해 원본·내보내기는 서버 인증 경유 다운로드를 기본으로 한다. 만료 전까지 독립적으로 동작하는 객체 저장소 URL을 발급하려면 회수 지연을 별도 승인해야 하므로 MVP 기본 경로로 사용하지 않는다.

## 9. 감사 이벤트 최소 목록

`user.invited`, `user.deactivated`, `auth.login`, `auth.reauthenticated`, `permission.changed`, `project.lifecycle_changed`, `template.version_created`, `note.created`, `note.draft_saved`, `note.submitted`, `note.amendment_started`, `review.approved`, `review.returned`, `comment.created`, `comment.revised`, `comment.withdrawn`, `asset.uploaded`, `asset.downloaded`, `asset.scan_failed`, `import.committed`, `export.created`, `export.downloaded`, `backup.completed`, `restore.drill_completed`, `operations.backup_requested`, `auth.password_reset_requested`, `user.password_reset_link_issued`, `measurement_item.created`, `measurement_item.updated`, `measurement_template.created`, `measurement_template.version_created`, `measurement_template.retired`(T28), `formulation_table.created`, `formulation_table.column_added`, `formulation.issued`(복사는 `before_ref`=원본 번호), `formulation.registered`(붙여넣기 행마다, 소유자 판정에 씀)(T29), `experiment.created`, `experiment.updated`(본문 대신 `필드#해시/길이`), `experiment.submitted`, `experiment.discarded`, `experiment.slots_changed`, `experiment.formulation_linked`, `experiment.formulation_unlinked`, `experiment.result_columns_changed`, `experiment.results_changed`, `experiment.run_deleted`, `experiment.loaded_from`, `experiment.attachment_added`, `experiment.attachment_removed`(T30), `note.excerpted`, `note.experiment_removed`, `user.initials_changed`(T32), `comparison.created`, `comparison.updated`, `comparison.deleted`(ref는 `이름 · 배합 n · 항목 n · 뺀 행 n · 직접 입력 n` 개수 요약, 직접 입력 값 글자는 싣지 않음), `comparison.exported`(대상 ID가 없어 `ResourceRef("comparison", UUID(int=0))`)(T33).

**T36(2026-11-13, 명세 5.7):** `auth.reauthenticated`·`note.checkpoint_restored`·`collection.created`는 더 남기지 않는다(옛 기록은 그대로 조회). `formulation_table.*`의 `resource_type`은 새 기록부터 `"formulation_table"`(옛 기록은 `"collection"` 그대로, 소유자 판정 `creator_of`는 action·`resource_id`만 보므로 영향 없음). `material.code_deduplicated`(행위자 없음, `before_ref` 옛 코드·`after_ref` 새 코드)는 마이그레이션·복원 변환만 남긴다(A-104). `project.lifecycle_changed`는 `CLOSED` → `ARCHIVED` 이관 때 행위자 없이 남는 건이 있다(A-102).

`permission.changed`는 역할 변경(T35)에 남긴다(`before_ref`/`after_ref`에 `authz_epoch`, 사유 필수). 프로젝트 생성은 역할을 바꾸지 않으므로(A-57·D-31) 기록하지 않는다. 계정 생성 때의 기본 Author(A-61)는 변경이 아니라 기본값이므로 `user.invited`만 남긴다. `measurement_item.updated`는 바뀐 필드를 `before_ref`에 `name:점도→점도(25℃)` 식 요약으로 남긴다(항목 이름 수정이 과거 템플릿 버전의 표시를 바꾸므로 전·후를 추적하기 위해, T28 명세 11장).

알림은 노트 외 대상도 가진다. 모든 항목에 `target_type`·`target_id`·`subject`가 있고, `BACKUP_DUE`(system, 마지막 유효 스냅샷이 24시간을 넘으면 Manager에게 하루 1회, 서울 날짜 기준)와 `PASSWORD_RESET_REQUESTED`(user, Manager)는 `group: "system"`이며 끌 수 없다. 재설정 요청의 `PROCESSED` 여부는 감사기록(`user.password_reset_link_issued`·`auth.password_set`)으로 판단한다.

권한 변경·보관·정정·반려·책임 인계는 사유를 보존한다. 인증 실패의 세부 정보는 공격자가 계정 존재를 추측할 수 없는 수준으로 사용자에게 표시하며, 운영 로그에도 암호·토큰·전체 연구 본문은 기록하지 않는다.
