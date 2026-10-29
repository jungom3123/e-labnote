# API 계약·권한 명세

> 상태: 설계 제안 v0.1(구현 전 계약) · 갱신: 2026-10-30 · 기준: [PRD](../product/prd.md), [데이터 모델](data-model.md)

아래 API는 아직 구현되지 않았다. OpenAPI는 구현 시 이 계약을 기준으로 생성·검증한다.

## 1. 공통 규약

기본 경로는 `/api/v1`이다. 인증은 동일 출처 서버 세션을 기본으로 한다. 변경 요청은 CSRF를 검사하고 로그인·재인증에도 예외를 두지 않는다. UUID는 문자열, 서버 시각은 UTC ISO 8601, 업무일은 `YYYY-MM-DD`이다. 페이지 목록은 기본 50건·최대 100건의 커서 방식 제안이다.

성공 응답은 `data`, `meta`를 사용한다. 오류는 다음 형태로 통일한다.

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "제출에 필요한 항목을 확인하세요.",
    "fields": {"primary_experiment_state": "실험번호 또는 없음을 선택하세요."},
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

## 2. 권한 체계

권한 판정은 **활성 사용자·세션 ∩ 세션 모드 ∩ 실제 권한(역할 ∪ Custom ALLOW − Custom DENY, D-26) ∩ 프로젝트/자료 범위 ∩ 소유 범위 ∩ 상태 불변 규칙**이다. 권한이 있다고 확정본 수정이나 비활성 계정 접근이 허용되는 것은 아니다.

`화면 이름`·`설명`은 서버 `CATALOG`(`backend/apps/authorization/policy.py`)의 문장 그대로이며 `GET /roles`·`GET /users/{id}/access`의 `catalog`로 화면에 내려간다. 권한 표의 행 묶음(`group`)은 노트 · 검토·의견 · 프로젝트 관리 · 시스템 관리 · 자료 묶음 · 내보내기 순이다(A-49).

| 기능 코드 | 화면 이름 | 설명 | 범위 |
|---|---|---|---|
| users.manage | 사용자 관리 | 사용자 계정을 만들고 비활성화하며 암호 재설정 링크를 발급한다 | SYSTEM |
| permissions.manage | 권한 지정 | 이 범위에서 다른 사람의 역할·권한을 바꾼다 | SYSTEM 또는 관리 가능한 PROJECT |
| operations.view | 운영 대시보드 | 백업·복구 시험·작업 대기열 등 운영 상태를 본다 | SYSTEM |
| audit.read | 감사기록 열람 | 이 범위에서 누가 언제 무엇을 바꿨는지 감사기록을 본다 | SYSTEM/PROJECT |
| projects.create | 프로젝트 생성 | 새 프로젝트를 만들고 그 프로젝트의 관리 권한을 받는다 | SYSTEM |
| projects.manage | 프로젝트 정보·종료·보관 | 프로젝트 이름·상태를 바꾸고 종료하거나 보관한다 | PROJECT |
| projects.members.manage | 프로젝트 참여자 관리 | 프로젝트 참여자 목록에 사람을 넣거나 뺀다 | PROJECT |
| templates.manage | 템플릿 관리 | 자료 묶음의 노트 템플릿을 만들고 고친다 | COLLECTION |
| catalog.read | 자료 열람 | 자료 묶음의 템플릿·원료·로트·배합을 본다(원본 파일 제외) | SYSTEM/COLLECTION (로그인 사용자 기본 SYSTEM, A-48) |
| catalog.manage | 자료 등록·개정 | 자료 묶음에 원료·로트·배합을 등록하고 개정한다 | COLLECTION |
| notes.read | 제출 노트 열람 | 제출된 노트와 그 이력을 본다 | SYSTEM/PROJECT (로그인 사용자 기본 SYSTEM, A-20) |
| notes.draft.read | 초안 열람(본인) | 자기 초안을 본다. 남의 초안은 줄 수 없다 | PROJECT + SELF/ANY |
| notes.create | 노트 작성 | 이 프로젝트에 새 노트를 만든다 | PROJECT |
| notes.edit | 작업 초안 수정 | 작업 중인 초안의 내용을 고친다 | PROJECT + SELF/ANY |
| notes.submit | 제출 | 작성한 초안을 검토받도록 제출한다 | PROJECT + SELF/담당 인계 확인 |
| notes.amend | 새 정정 초안 작성 | 제출된 노트를 고치는 새 정정 초안을 만든다 | PROJECT |
| notes.archive | 노트 보관·초안 폐기 표시 | 노트를 보관하거나 초안에 폐기 표시를 한다 | PROJECT |
| notes.review | 검토·승인·반려 | 제출된 노트를 검토하고 승인하거나 반려한다 | PROJECT + 지정 검토 요청 |
| comments.write | 의견 작성 | 노트에 의견을 남기고 자기 의견을 고치거나 철회한다 | PROJECT + 노트 열람 가능 |
| assets.upload | 원본 업로드 | 원본 파일을 올려 보존한다 | COLLECTION/대상 PROJECT |
| assets.read | 허용된 원본·미리보기 열람 | 자료 묶음의 원본 정보와 미리보기를 본다 | COLLECTION |
| assets.download | 원본 다운로드 | 자료 묶음의 원본 파일을 내려받는다 | COLLECTION |
| assets.copy_out | 선택 자료를 대상 프로젝트에 공개 | 원본에서 고른 표·자료를 대상 프로젝트 노트에 공개한다 | 원본 COLLECTION |
| notes.import | 노트에 선택 데이터 삽입 | (권한 카탈로그 밖, P1 미구현) | 대상 PROJECT, P1 |
| exports.create | 허용 범위 내보내기 | 이 프로젝트에서 볼 수 있는 기록을 파일로 내보낸다 | PROJECT |
| exports.archive_all | 제한 자료 포함 보존용 내보내기 | 제한 자료까지 포함한 전체 보존용 묶음을 내보낸다 | SYSTEM, 별도 명시 부여 |

관련 표시용 부수 권한은 묶어서 안내하되, 클릭 하나로 시스템 관리·연구내용 열람·원본 다운로드를 무조건 함께 부여하지 않는다. 권한 관리자는 자신에게 위임된 범위를 넘어 다른 관리자 권한을 만들 수 없다. 마지막 활성 시스템 관리자의 권한 제거·비활성화는 대체 관리자 없이는 409로 막는다(D-26).

초안 공개(A-29 확정): 작성자만 열람한다. 다른 사람 초안 열람 체크박스는 두지 않는다(유일한 예외는 공식 담당 인계, A-30). 제출본은 로그인 사용자 전원에게 기본 공개하고(A-20) 관리자가 인원별로 줄일 수 있다. Author(작성 계열)와 Approver(`notes.review`) 권한은 같은 프로젝트에서 한 사람에게 함께 부여하지 않는다(D-24). 이 검사는 역할 정의·역할 지정·Custom 저장 뒤의 실제 권한으로 한다(A-49, D-26). 자기 검토는 기본 금지이며 최초 작성자 또는 실제 제출자의 자기 승인으로 처리되지 않게 한다.

## 3. 상태·모드 가드

| 행위 | ACTIVE 프로젝트 | CLOSED 프로젝트 | ARCHIVED 프로젝트 | REVIEW_ONLY 세션 |
|---|---|---|---|---|
| 노트 열람·검색 | 권한에 따름 | 권한에 따름 | 권한에 따름 | 허용 범위 |
| 초안 생성·수정·제출 | DRAFT에서 가능 | 불가 | 불가 | 불가 |
| 승인·반려 | 열린 제출 요청 | 기존 열린 제출 요청 | 불가 | 권한 있으면 가능 |
| 의견 작성 | 열람 가능 노트 | 열람 가능 노트 | 기본 불가 | 권한 있으면 가능 |
| 보관·관리 | 별도 권한 | 별도 권한 | 복원 등 별도 권한 | 불가 |
| 다운로드·내보내기 | 별도 권한 | 별도 권한 | 별도 권한 | MVP 기본 불가 |
| P1 불러오기·복제 | 편집 가능한 초안/새 노트 | 불가 | 불가 | 불가 |
| 개인 화면 설정 저장(`PUT /me/home-layout`) | 해당 없음 | 해당 없음 | 해당 없음 | 불가(403 `MODE_RESTRICTED`). 읽기(GET)는 허용 |

모바일 세션 한도는 서버 세션 속성으로 검사하며 임의 요청 헤더 하나로 WORKSPACE로 바꾸지 않는다. 실제 기기 인증까지 제공하는 것은 아니며 관련 미정 사항은 [결정 문서](../decisions/decision-log.md)를 따른다.

## 4. 계정·프로젝트·권한·템플릿 API

아래 `{id}`는 서버에서 발급한 해당 엔터티 UUID이다. 사용자 입력의 전체 필드를 모델에 자동 할당하지 말고 엔드포인트별 허용 필드만 처리한다.

| Method | 경로 | 동작·핵심 입력 |
|---|---|---|
| GET | /auth/csrf | CSRF 준비 |
| POST | /auth/login | login_name, password. 진입 경로·정책에 따라 세션 모드 설정 |
| POST | /auth/logout | 현재 세션 회수 |
| POST | /auth/reauthenticate | 현재 사용자 재인증, auth_event_id 발급 |
| GET | /me | 사용자·세션 모드·만료 정보 |
| GET | /me/capabilities | 프로젝트/자료별 허용 동작, 정책 버전 |
| GET·PUT | /me/home-layout | 홈 런처 아이콘 순서·숨김(A-44, D-25). A-45 뒤 프론트는 `hidden`을 무시하고 항상 `[]`로 저장한다(서버 계약은 그대로). GET은 로그인한 누구나(REVIEW_ONLY 포함), `{order, hidden}`이며 `order`에는 레지스트리 전체 ID가 항상 들어 있다(`no-store`). PUT은 CSRF + `Idempotency-Key`, 본문 `{order, hidden}` 전체 교체. 알 수 없는 ID·중복·알 수 없는 키는 422 `VALIDATION_FAILED`. 감사기록 없음. 권한을 바꾸지 않는다 |
| GET / POST | /users | 사용자 목록/초기 계정·초대 발급 |
| POST | /users/{id}/deactivate | reason, Idempotency-Key. 계정 비활성화·세션 회수·감사기록 |
| POST | /auth/password-reset/request | 계정 존재 여부를 드러내지 않는 재설정 요청. 항상 202·빈 본문. IP당 `LOGIN_RATE_LIMIT`(기본 15분 5회)으로 제한하며 초과 시 429 `RATE_LIMITED`. 활성 계정이면 `users.manage` 보유자에게 `PASSWORD_RESET_REQUESTED` 알림(사용자·날짜별 1건) (A-39) |
| POST | /users/{id}/password-reset-link | `users.manage` + `permissions.manage`(링크는 그 사람이 되는 수단이라 권한을 줄 수 있는 사람만), Idempotency-Key. 일회용 재설정 링크의 `{uid, token, expires_in_seconds}`를 201로 한 번 돌려준다(`Cache-Control: no-store`). 서버는 URL을 만들지 않는다. 토큰·uid는 감사기록·로그·알림에 남기지 않는다. 사용자 없음 404, 비활성 사용자 409 `STATE_CONFLICT`. 완료는 `/auth/password-reset/complete` (A-39) |
| POST | /auth/password-reset/complete | 유효한 일회용 토큰과 새 암호 |
| GET | /health | 로그인한 누구나. 헤더 연결 신호용. `{maintenance}`만 돌려주고 DB를 한 번 읽는다(실패 시 500). `no-store` |
| POST | /users/{id}/responsibility-transfers | 대상·새 담당자·사유. 최초 작성자는 유지 |
| GET | /projects/{id}/handover | `projects.manage`. 작성 중(DRAFT·RETURNED) 노트의 번호·작성자·담당자와 인계 후보(Approver가 아닌 Author)만. 초안 내용은 없다(A-29) |
| GET / POST | /folders | 권한 있는 프로젝트를 담는 표시용 폴더 목록/생성 |
| PATCH / DELETE | /folders/{id} | 이름·상위 폴더 변경/내용을 이동한 뒤 폴더만 삭제 |
| GET / POST | /projects | 허용 프로젝트 목록/생성. 생성자는 그 프로젝트의 `projects.manage`·`projects.members.manage`·`permissions.manage`만 자동으로 받고 Author(`notes.create` 등)는 받지 않는다. Author·Approver는 Manager가 지정한다(A-47) |
| GET / PATCH | /projects/{id} | 상세/정보 수정. expected_row_version |
| POST | /projects/{id}/lifecycle | CLOSED/ARCHIVED/ACTIVE 전환, 사유·예상 버전 |
| DELETE | /projects/{id} | 기록·참조 없는 빈 프로젝트만 삭제 |
| GET / PUT | /projects/{id}/members | 참여자 조회/명시적 변경 집합과 예상 버전 |
| GET | /roles | 시스템이든 프로젝트든 `permissions.manage` 보유자(REVIEW_ONLY 세션은 403 `MODE_RESTRICTED`). `{roles:[{name, label, scope_type, version, grants:[{action, ownership}]}], catalog:[{action, label, description, group, scope_types, ownership, self_only}]}` (A-49, D-26) |
| PUT | /roles/{name} | 시스템 `permissions.manage`만. 본문 `{grants:[{action, ownership}], expected_version, reason}` + `Idempotency-Key`. 줄 전체 교체 후 그 역할의 지정 대상 전원 `authz_epoch` +1·감사 `role.changed`. 200 `{resource_id, version, replayed}`; 400 사유·`expected_version`·요청키 없음; 403 `PERMISSION_DENIED`(시스템 Manager 아님) 또는 `MODE_RESTRICTED`; 404 없는 역할; 409 `STATE_CONFLICT`(version 불일치, 또는 관리 기능을 빼서 활성 관리자가 0명이 됨); 422 `VALIDATION_FAILED` `fields.grants`(모르는 기능, 범위 밖 `이 역할의 범위에서 쓸 수 없는 기능입니다.`, 같은 기능 중복, 역할 자체 겸임 `작성 계열과 검토·승인·반려를 한 역할에 함께 넣을 수 없습니다.`, 지정 대상 겸임 `이 권한을 넣으면 {표시이름}이(가) {프로젝트 코드}에서 작성과 검토를 함께 갖게 됩니다.` + 2건 이상이면 ` (외 N건)`) |
| GET | /users/{id}/access | `permissions.manage` 보유자(REVIEW_ONLY 403). `{user_id, authz_epoch, policy_version, system:{roles, custom}, projects:[{project_id, code, name, roles, custom}], collections:[{collection_id, name, custom}], effective:[{action, scope_type, scope_id, ownership}], catalog, roles, outside_scope_count}`. `custom` 항목은 `{action, ownership, effect}`. `projects`는 시스템 `permissions.manage` 보유자에게는 모든 프로젝트(지정이 없어도), 아니면 본인이 `permissions.manage`를 가진 프로젝트만이며 `collections`는 빈 목록(자료 묶음 행은 시스템 담당만 위임). 위임 범위 밖 행은 빠지고 `outside_scope_count`로만 센다. `effective`는 대상의 전체 실제 권한이며 프로젝트 담당에게도 거르지 않는다(D-26, O-20) |
| PUT | /users/{id}/access | 본문 `{system:{roles, custom}, projects:[{project_id, roles, custom}], collections:[{collection_id, custom}], expected_authz_epoch, reason}` + `Idempotency-Key`. 전체 교체이되 **위임 범위 안의 행만** 지운다(`system`을 빼면 시스템 역할도 모두 뺀 것으로 본다). `custom.ownership` 생략 시 `ANY`, `effect`(`ALLOW`/`DENY`) 필수. 200 `{resource_id, version(새 authz_epoch), replayed}`; 400 사유·epoch·요청키 없음; 403 `PERMISSION_DENIED` `위임받은 범위 밖의 권한은 바꿀 수 없습니다.`(위임 밖 추가, 또는 시스템 담당이 아닌 사람의 DENY 행 제거) 또는 `MODE_RESTRICTED`; 404 사용자 없음; 409 `STATE_CONFLICT`(epoch 불일치·마지막 관리자); 422 `VALIDATION_FAILED`(형식은 `fields`에 `system.roles.0`·`projects.1.custom.2` 같은 경로별 문구, 같은 권한 ALLOW·DENY 동시 `같은 권한을 더하고 빼기를 함께 할 수 없습니다.`, 시스템 범위로 허용된 기능의 새 범위 DENY `fields.custom` `시스템 범위로 허용된 권한은 시스템 범위에서 빼세요.`, 겸임 `fields.grants` `같은 프로젝트에서 Author(작성)와 Approver(검토) 권한을 함께 줄 수 없습니다.`). 감사 `permission.changed`(before/after에 전체 지정·Custom 상태) |
| POST | /users/{id}/access/preview | PUT과 같은 본문(epoch·사유 무시), 같은 검사. `{added, removed, effective}` — 모두 실제 권한 기준 `{action, scope_type, scope_id, ownership}`. 저장하지 않는다 |
| GET / POST | /templates | 접근 가능한 템플릿 조회/생성 |
| POST | /templates/{id}/versions | 새로운 불변 템플릿 버전 생성 |
| POST | /templates/{id}/retire | 사용 중지 |

정책 변경 PUT은 기존 정책 버전을 검사해 관리자끼리의 덮어쓰기를 막는다. 권한 변경은 변경 전후·행위자·사유를 감사기록에 남긴다. 역할은 기본 권한 묶음 4개(`AUTHOR`·`APPROVER`·`MANAGER`·`DEFAULT_USER`)의 정의 편집만 지원하고 새 역할 추가·삭제·상속은 제공하지 않는다(A-49). 구 `GET/PUT /users/{id}/permission-grants`·`POST /permissions/preview`는 삭제됐다(404).

## 5. 노트·검토 API

| Method | 경로 | 계약 |
|---|---|---|
| GET | /notes?work_date=&project_id=&state= | 권한·초안 공개 범위 필터, 커서 페이지 |
| POST | /notes | 프로젝트로 초안 생성. Idempotency-Key 필수 |
| GET | /notes/{id} | 메타데이터, 현재/확정 버전 포인터, 허용 동작 |
| GET | /notes/{id}/draft | 편집 가능한 초안 표현과 strong ETag |
| PATCH | /notes/{id}/draft | If-Match + Idempotency-Key, 허용 필드만 수정 |
| GET | /notes/{id}/checkpoints | 열람 가능한 저장 체크포인트 목록 |
| POST | /notes/{id}/restore-checkpoint | 과거 내용을 새 작업 초안 상태로 복원. 현재 내용 덮어쓰기 전 버전 검사·이력 |
| POST | /notes/{id}/submissions | expected_draft_version, reviewer_id, auth_event_id, statement_version |
| GET | /notes/{id}/revisions | 공식 제출 개정본 목록 |
| GET | /notes/{id}/revisions/{revision_id} | 정확한 불변 본문·표·출처·검토 상태 |
| GET | /notes/{id}/diff?from=&to= | 두 접근 가능한 버전의 변경 비교 |
| POST | /notes/{id}/amendments | base_revision_id, reason, 예상 상태. 새 작업 초안 생성 |
| POST | /notes/{id}/resume-returned | 반려된 버전에서 작업 초안 생성 |
| POST | /notes/{id}/lifecycle | 보관·복원·초안 폐기 표시, 사유 |
| GET | /reviews | 나에게 지정된 검토 요청 목록 |
| GET | /reviews/{id} | 검토 요청 버전과 정확한 대상 노트 개정본 |
| POST | /reviews/{id}/decisions | expected_review_version, target_revision_id, APPROVE/RETURN, reason, auth_event_id |
| GET / POST | /notes/{id}/comments | 의견 조회/작성. target_revision_id 선택 |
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
  "project_id": "11111111-1111-4111-8111-111111111111",
  "work_date": "2026-10-18",
  "template_version_id": null
}
```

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
  "primary_experiment_state": "NONE",
  "primary_experiment_id": null,
  "experiment_none_reason": "NON_EXPERIMENT",
  "primary_formulation_state": "NONE",
  "primary_formulation_version_id": null,
  "formulation_none_reason": "NON_EXPERIMENT",
  "result_summary": "자료 정리 결과를 기록함"
}
```

성공 시 새 draft_version과 ETag를 반환한다. 불일치 시 412로 현재 버전만 안내하고 강제 덮어쓰기 옵션을 제공하지 않는다. 본문 전체를 받는 저장도 동일 조건을 적용한다. 표준적 조건부 요청의 근거는 [S06](../references/sources.md#s06)이다.

### 5.3 제출·승인의 버전 조건

제출 하위 리소스의 POST에는 초안용 If-Match를 다른 리소스의 ETag인 것처럼 적용하지 않는다. 본문의 expected_draft_version을 트랜잭션에서 검사한다. 불일치는 409 DRAFT_VERSION_CONFLICT이다. 검토 결정도 expected_review_version과 target_revision_id를 검사한다.

제출 직전 클라이언트는 해당 노트의 저장 대기열을 완료하고 최종 버전을 표시한다. 여러 노트 제출은 독립적인 단일 제출 요청들이며 일괄 성공 응답으로 실패를 숨기지 않는다.

## 6. 자료·파일·검색·내보내기 API

| Method | 경로 | 계약 |
|---|---|---|
| GET / POST | /collections | 접근 가능한 자료 묶음 조회/생성 |
| GET / POST | /experiments | 프로젝트별 실험 조회/번호 등록 |
| GET / PATCH | /experiments/{id} | 메타데이터 조회/수정. 과거 노트의 고정 표시값은 그대로 |
| GET / POST | /materials, /material-lots | 원료·로트 참조 등록·조회. 수량·위치 필드 없음 |
| GET / POST | /formulations | 배합 식별 정보 |
| POST | /formulations/{id}/versions | 정식 또는 번호 참조용 고정 버전 |
| GET | /projects/{id}/formulation-table | 배합표(열·단위·행 최신 버전). 권한 notes.read |
| POST | /projects/{id}/formulation-table/paste-preview · /pastes | 붙여넣기 미리보기 · 원자적 등록(`skip_error_rows`). 권한 notes.create |
| POST·PUT | /projects/{id}/formulation-table/rows · /columns · /unit | 행 (+)·열 (+)·단위 % / g. 권한 notes.create |
| PUT | /formulation-table/rows/{formulation_id} | 행 저장 = 새 배합 버전(`expected_version_no`) |
| GET | /notes/{id}/extractions/{asset_version_id} | 이 노트 첨부의 추출 조각(위치 포함)·상태. 원본 assets.read |
| POST | /notes/{id}/extraction-inserts | 확인(`confirmed`)한 조각만 본문에 삽입(`expected_draft_version`, 요청키) |
| POST | /notes/clipboard | 텍스트·이미지 복사 내용(`note_ids` 정확히 1개, `format` TEXT/IMAGE). 열람 권한·감사기록, 검토 전용 세션 거부 |
| GET·PUT | /notifications/preferences | 사용자별 알림 설정(A-33). 검토 요청은 끌 수 없음(422) |
| GET | /notifications/summary | 메뉴 배지용 안 읽은 수·표시 여부 |
| POST | /notifications/read | 내 알림 여러 건(`ids`) 또는 전부 읽음. 응답 알림에는 `state`·`group` 포함 |
| POST | /notes/{id}/copies | 새 실험 복제·같은 실험 후속(`mode`, `items`, `work_date`). 원본 열람 + 프로젝트 notes.create |
| GET | /analytics/metrics?project_id · /analytics/measurements?project_id&metric_name[&experiment_code] | 측정 항목 목록 · 원본 결과 기준 집계(단위별 요약·제외 개수·경고). 권한 notes.read |
| POST | /notes/{id}/table-inserts | 고른 행·열을 본문 표로 삽입(`expected_draft_version`, 요청키). 원본 프로젝트 notes.read + 노트 수정 권한 |
| POST | /projects/{id}/formulation-numbers | 행 (+): 프로젝트 형식에 맞는 다음 배합번호 발급(`experiment_code`·`work_date`·`serial` 선택). 권한 notes.create(Author) |
| GET / POST | /executions, /samples, /measurement-results | 수행·시료·측정 출처 등록 |
| GET / POST | /source-documents | SDS/MSDS/TDS/COA/원본 문서 메타데이터 |
| POST | /source-documents/{id}/versions | 원본 AssetVersion을 연결한 개정본 |
| POST | /assets/uploads | 업로드 세션 생성, 대상 collection·길이·형식 |
| PUT | /assets/uploads/{id}/content | 검사 전 격리 영역에 바이트 전송 |
| POST | /assets/uploads/{id}/complete | 서버 길이·해시 확인, 검사 작업 등록. 중복 처리 방지 |
| GET | /assets/{id}/versions/{version_id} | 허용된 메타데이터·검사·추출 상태 |
| GET | /assets/{id}/versions/{version_id}/preview | 안전한 파생 미리보기. 검사·권한 필수 |
| GET | /assets/{id}/versions/{version_id}/download | 서버 인증 경로로 원본 전송. 공개 원본 URL 없음 |
| GET | /search | 정확 코드·필터·허용 텍스트·원문 위치, 권한 적용 후 개수 |
| POST | /exports | scope, fixed_versions, include flags. 작업 생성 |
| GET | /exports/{id} | 작업 결과와 제한된 포함·제외 명세 |
| GET | /exports/{id}/download | 현재 권한·만료 재검사 후 파일 전송 |
| GET | /audit-events | 범위 제한 감사기록 조회 |
| GET | /operations/summary | 운영 대시보드 요약 |
| GET | /operations/status | `operations.view`. 상태 카드 8개 `{key,title,status,message,detail,checked_at}`, 일부 카드(db·storage·worker·capacity·backup·restore_drill)에 선택 키 `metrics`(DB 응답 ms, 용량·데이터 양, 백업 경과 시간, 복구 시험 경과 일수 등. 측정 대상 없음은 null). 판정 추가: DB 중앙값 200ms 초과 WARN, 복구 시험 90일 경과 WARN. `private, no-store` (A-37) |
| GET | /operations/jobs | 허용된 작업 상태·안전한 오류 상세 |
| POST | /operations/jobs/{id}/retry | 재시도 가능한 작업만, 운영 권한·중복 방지 |
| GET | /operations/backups | `operations.view`. `{targets[{root,free_bytes,total_bytes}], last_job, sets[최근 20]}`. 저장 위치 목록은 서버가 정한다(`BACKUP_TARGETS` 설정 또는 운영·원본 디스크를 뺀 Windows 드라이브). `private, no-store` (A-37) |
| POST | /operations/backups | `operations.view`, Idempotency-Key. `{target}`이 위 `targets[].root`와 정확히 같을 때만 `backup.create` 작업을 큐에 넣고 202 `{job_id, location}`. 목록 밖 422, 진행 중 작업 있음 409 `STATE_CONFLICT`, 점검 모드 중 503. 실행은 worker가 한다 (A-37) |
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
| GET | /analytics/measurements | 조건·단위별 결과, 원본 결과 ID 기준 집계 |

선택 행·열 ID는 서버가 해당 원본 버전에 존재하는지 검증한다. 클라이언트가 전달한 셀 값·파일 경로를 원본 데이터로 믿지 않는다. import commit은 표 삽입·출처·공개 이벤트·체크포인트를 같은 트랜잭션에 저장한다.

## 8. 요청키·원자성·파일 다운로드

Idempotency-Key는 사용자·동작·대상에 결합한다. 같은 키·같은 내용·같은 권한이면 저장된 결과 참조를 반환하고, 다른 내용은 409로 거부한다. 동시 요청은 DB 유일 제약과 잠금으로 한 번만 적용한다. 이전 응답이 성공했는지 알 수 없는 클라이언트 재시도도 같은 키를 사용한다.

자료권한이 회수되면 내보내기 생성과 다운로드 모두 막는다. 생성한 패키지에 들어갈 각각의 자료 권한도 실행 시 다시 검사한다. 다운로드 시작 직전에 현재 정책을 확인한다. 이미 사용자에게 전달된 바이트는 회수할 수 있는 대상으로 취급하지 않는다.

엄격한 권한 회수 기준을 유지하기 위해 원본·내보내기는 서버 인증 경유 다운로드를 기본으로 한다. 만료 전까지 독립적으로 동작하는 객체 저장소 URL을 발급하려면 회수 지연을 별도 승인해야 하므로 MVP 기본 경로로 사용하지 않는다.

## 9. 감사 이벤트 최소 목록

`user.invited`, `user.deactivated`, `auth.login`, `auth.reauthenticated`, `permission.changed`, `role.changed`, `project.lifecycle_changed`, `template.version_created`, `note.created`, `note.draft_saved`, `note.submitted`, `note.amendment_started`, `review.approved`, `review.returned`, `comment.created`, `comment.revised`, `comment.withdrawn`, `asset.uploaded`, `asset.downloaded`, `asset.scan_failed`, `import.committed`, `export.created`, `export.downloaded`, `backup.completed`, `restore.drill_completed`, `operations.backup_requested`, `auth.password_reset_requested`, `user.password_reset_link_issued`.

알림은 노트 외 대상도 가진다. 모든 항목에 `target_type`·`target_id`·`subject`가 있고, `BACKUP_DUE`(system, 마지막 유효 스냅샷이 24시간을 넘으면 `operations.view` 보유자에게 하루 1회, 서울 날짜 기준)와 `PASSWORD_RESET_REQUESTED`(user, `users.manage` 보유자)는 `group: "system"`이며 끌 수 없다. 재설정 요청의 `PROCESSED` 여부는 감사기록(`user.password_reset_link_issued`·`auth.password_set`)으로 판단한다.

권한 변경·보관·정정·반려·책임 인계는 사유를 보존한다. 인증 실패의 세부 정보는 공격자가 계정 존재를 추측할 수 없는 수준으로 사용자에게 표시하며, 운영 로그에도 암호·토큰·전체 연구 본문은 기록하지 않는다.
