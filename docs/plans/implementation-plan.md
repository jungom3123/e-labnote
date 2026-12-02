# 구현 계획

> 상태: 검토용 계획 v0.1 · 갱신: 2026-12-02 · 기준: [PRD](../product/prd.md), [기능 명세](../product/functional-spec.md), [아키텍처](../design/architecture.md), [데이터 모델](../design/data-model.md), [API·권한](../design/api-and-permissions.md) · 연결표: [추적표](traceability.md)

아래 파일·명령·시험은 **앞으로 만들고 실행할 대상**이다. 현재 존재하거나 통과한 것이 아니며, 이 문서는 구현·커밋·푸시 허가가 아니다.

**목표:** 내부 실험실의 기록·자료 연결·검토·보존·복구가 가능한 MVP를 만들고, 승인된 후속 기능을 별도 검증 후 추가한다.

**아키텍처:** 프론트엔드와 단일 API 백엔드, 관계형 DB, 비공개 파일 저장소, 같은 코드베이스의 작업 프로세스. 한 노트의 변경은 원자적으로, 여러 노트 작업은 독립적으로 처리한다.

**기술 구성:** React·TypeScript, Django 5.2 LTS 계열·DRF, PostgreSQL, 비공개 저장소, pytest·Playwright. 정확한 패치·편집기·운영 스토리지는 구현 전 검증·승인한다(O-13).

## 1. 전역 제약

노트 ID는 자동 발급·유지하고 복제만 새 ID를 사용한다. 한 노트는 한 프로젝트에 속한다. 초안은 프로젝트만으로 생성 가능하고 필수 검사는 제출 때 수행한다. 제출본·원본·서명 이력을 덮어쓰지 않는다. 권한은 서버에서 매 요청 검사한다. MVP에는 외부 공유·외부 시점인증·재고·보관 위치가 없다. P1 기능을 P0 출시 조건에 임의 포함하지 않는다.

노트 저장·원본·출처·권한 요구를 편의 기능보다 우선한다. 실제 연구 데이터·암호·토큰은 Git 저장소와 일반 운영 로그에 넣지 않는다. P0 기능을 줄여야 한다면 백업·권한·충돌 방지·원본 보존을 생략하는 대신 편의 범위를 줄인다.

## 2. 검토 집중 항목

| 경계 입력·상황 | 기대 동작 | 담당 작업 |
|---|---|---|
| 저장 응답 유실 직후 같은 요청 재시도 | 중복 노트·체크포인트·표 생성 없음 | T07·T08·T16 |
| 권한 회수와 검색·내보내기·불러오기 실행이 교차 | 현재 권한 검사, 이미 전송된 바이트와 향후 접근 구분 | T02·T11·T12·T16 |
| 한 화면 여러 카드에서 한국어 입력·날짜 전환·부분 실패 | 카드별 내용·커서·저장 상태 유지 | T07·T08 |
| 검토자가 이전 버전을 연 뒤 새 절차 진행 | 실제 본 버전만 승인 가능 | T09 |
| 숨김 열·앞자리 0·수식 캐시 없음·혼합 프로젝트 원본 | 추정·전체 공개 금지, 원본·선택 사본·경고 보존 | T06·T16·T17 |

## 3. 제안 저장소 구조

```text
eln/
  docs/                         # 이 문서 묶음, 설계 변경·검증 근거
  backend/
    pyproject.toml
    manage.py
    config/                     # 환경별 설정·URL·보안 설정
    apps/
      core/                     # ActorContext, 결과 DTO, 오류·요청키
      accounts/                 # 인증·세션·인계
      authorization/            # grant·정책·쿼리 범위
      projects/                 # 폴더·프로젝트
      catalog/                  # 실험·원료·로트·배합·시료·측정
      measurements/             # T28 측정 항목 마스터·측정 템플릿
      templates/                # 템플릿 버전
      assets/                   # 원본·검사·추출
      notes/                    # 초안·체크포인트·제출 스냅샷
      reviews/                  # 검토·내부 확인 서명
      comments/                 # 댓글·이력
      notifications/            # 검토 알림
      audit/                    # 추가 전용 이벤트
      search/                   # 권한 필터 검색
      exports/                  # 데이터·원본 내보내기
      operations/               # 상태·백업·복구 관측
      jobs/                     # 작업 큐·worker
      imports/                  # P1 선택 데이터 삽입
      analytics/                # P1 결과 집계
    tests/
      integration/
      security/
      concurrency/
      performance/
  frontend/
    src/
      api/                      # 타입·요청·오류 처리
      features/                 # 기능별 UI·상태·시험
      shared/                   # 기본 UI·날짜·접근성
    tests/e2e/
  ops/
    compose.dev.yml
    backup/
    restore/
    runbooks/
  .github/workflows/ci.yml       # GitHub 사용 시. 다른 CI면 동일 검증 제공
```

각 기능 폴더에서 `models.py`, `contracts.py`, `services.py`, `api.py`, `tests/`처럼 책임을 나누고 파일이 커지면 같은 기능 내부 패키지로 분리한다. 실제 저장소가 나중에 제공되면 기존 구조를 먼저 확인한 뒤 변경 경로를 조정한다.

## 4. 공통 인터페이스 규칙

Python 서비스는 입력 DTO를 검증해 도메인 결과 DTO를 반환한다. API 계층은 이를 JSON으로 변환한다. 아래 타입은 T01에서 `backend/apps/core/contracts.py`에 계약을 만들고 관련 기능 작업에서 구현한다. UUID는 표준 UUID 타입이며 JSONValue는 JSON 직렬화 가능한 값이다.

| 타입 | 최소 필드 |
|---|---|
| ActorContext | user_id: UUID, session_id: str, mode: WORKSPACE/REVIEW_ONLY, authz_epoch: int, auth_event_id: UUID 또는 None |
| CommandMeta | request_id: str, idempotency_key: str, reason: str 또는 None |
| ResourceRef | resource_type: str, resource_id: UUID |
| VersionRef | id: UUID, version: int |
| NoteDraftView | note_id: UUID, draft_version: int, etag: str, content: JSONValue |
| MutationResult | resource_id: UUID, version: int, replayed: bool |
| JobRef | job_id: UUID, status: str |
| Page | items: list[JSONValue], next_cursor: str 또는 None |

구체 입력 DTO는 해당 모듈 `contracts.py`에 정의하며 필드는 [API 문서](../design/api-and-permissions.md)를 따른다. 다른 모듈은 모델을 직접 고치는 대신 공개 서비스 함수를 호출한다.

## 5. 모든 작업의 실행 방식

작업 하나(T번호)를 한 단위로 진행한다. 시작 전에 해당 작업의 FR/NFR을 [PRD](../product/prd.md#6-기능-요구사항)에서, 관련 AT를 [추적표](traceability.md)에서 확인한다. 선행 작업이 끝나지 않았으면 시작하지 않는다.

각 작업의 체크리스트는 다음 사이클을 줄여 적은 것이다.

1. **시험** — 나열한 시나리오의 실패하는 시험을 먼저 작성한다.
2. **RED 확인** — 검증 명령을 실행해 실패 원인이 미구현 동작인지 확인하고 기록한다. (모듈 누락 등 예상된 실패 포함)
3. **구현** — 시험을 통과하는 최소 구현.
4. **검증** — 검증 명령의 시험이 모두 PASS이고, 작업에 UI 시험 파일이 있으면 그것도 통과해야 합격이다. UI 시험은 frontend 디렉터리에서 `npm run test:e2e -- tests/e2e/<파일명>.spec.ts`로 따로 실행한다(T01에서 Playwright에 연결). 보안·데이터 모델 변경은 관련 권한·복구 시험도 재실행한다.
5. **커밋** — 변경을 검토하고 해당 작업 파일만 stage해 적힌 메시지로 커밋한다. 승인된 저장소·브랜치에만 푸시하고, 실제 명령·커밋 SHA·결과를 작업 기록에 남긴다.

검증 명령은 구현된 저장소 최상위에서 실행하며 개발 환경·의존성·DB가 먼저 준비돼 있어야 한다. T13의 복구 시험 명령은 승인된 격리 환경에서만 실행한다. 체크박스는 실제로 수행한 뒤에만 체크한다.

## 6. P0 MVP 작업

### T01. 계정·공통 계약·개발 기반

- **요구사항:** FR-001, NFR-002, NFR-008 · **선행:** 없음
- **경로:** `backend/pyproject.toml, frontend/package.json, frontend/playwright.config.ts, backend/config/, backend/apps/core/contracts.py, backend/apps/core/idempotency.py, backend/apps/accounts/{models,services,api}.py, backend/apps/audit/services.py; frontend/src/features/auth/; ops/compose.dev.yml`
- **인터페이스:** 입력: LoginInput. 출력: authenticate_user(login: LoginInput) -> ActorContext, deactivate_user(actor: ActorContext, user_id: UUID, meta: CommandMeta) -> MutationResult; append_event(actor: ActorContext, action: str, target: ResourceRef, meta: CommandMeta) -> UUID.
- **시험 파일:** `backend/tests/security/test_auth.py; frontend/tests/e2e/login.spec.ts`

- [x] 시험: 잘못된 암호·재설정 토큰 재사용은 거부; 비활성화 직후 기존 세션 사용 거부; 로그인에도 CSRF 검사; 사용자 비활성화 뒤 과거 작성자 참조 유지.
- [x] 구현: 환경 설정·의존성 잠금·단위/UI 시험 실행 설정, 암호·세션·일회용 초기 설정, 공통 오류, 최소 추가 전용 감사 서비스, 테스트 DB·합성 fixture를 구현한다. 담당 인계는 최초 작성자와 현재 담당자를 분리해 보존한다.
- [x] 검증: `cd backend && pytest tests/security/test_auth.py -q`
- [x] 커밋: `feat: add secure identity and core contracts`

> **T01 작업 기록 (2026-10-19, SQLite·Windows 로컬):** RED — `accounts.User` 미설치로 전체 실패 확인. GREEN — `pytest tests/security/test_auth.py -q` 15 passed, `npm run test:e2e` 2 passed, `manage.py check --deploy`는 환경값(SECRET_KEY·ALLOWED_HOSTS)과 HSTS 하위도메인·preload 경고만 남음(O-01·O-02 결정 후 설정). 미실행: PostgreSQL 위 시험(Docker 없음). 범위 조정: ResponsibilityTransfer는 인계 대상(노트)이 생기는 T07, UserSession·AuthenticationEvent는 재인증·세션 모드가 필요한 T09·T14에서 만든다. 관리자 판정은 T02 전 임시로 `User.is_system_admin`을 쓴다. 재설정 요청은 O-09 결정 전이라 토큰을 만들지 않고 감사기록만 남기며, 초기 계정 발급 토큰은 발급한 관리자 응답으로만 전달한다. 로그인 실패 제한(5회/15분)은 프로세스 로컬 캐시다. 커밋: 이 기록을 포함한 `main` 브랜치 커밋(`git log --grep "secure identity"`, 29f1e01), `origin`(jungom3123/e-labnote)에 푸시.

### T02. 인원별 권한·정책 미리보기

- **요구사항:** FR-003, NFR-001 · **선행:** T01
- **경로:** `backend/apps/authorization/{models,contracts,policy,services,api}.py; frontend/src/features/permissions/`
- **인터페이스:** 입력: ActorContext, ResourceRef. 출력: authorize(actor: ActorContext, action: str, target: ResourceRef) -> None; scope_queryset(actor: ActorContext, action: str, queryset) -> QuerySet; replace_grants(actor: ActorContext, target_user_id: UUID, grants: list, expected_epoch: int, meta: CommandMeta) -> MutationResult.
- **시험 파일:** `backend/tests/security/test_permissions.py; frontend/tests/e2e/permissions.spec.ts`

- [x] 시험: 프로젝트 A 권한으로 B 접근 불가; 본인/타인 범위 분리; 관리자가 위임 범위 밖 권한을 부여하지 못함; 권한 변경 버전 충돌; 회수 후 다음 요청 거부.
- [x] 구현: 체크박스와 적용 결과 미리보기, 정책 버전, 서버 기본 거부를 구현하고 이후 API에서 공통 정책을 사용한다.
- [x] 검증: `cd backend && pytest tests/security/test_permissions.py -q`
- [x] 커밋: `feat: add scoped per-user permissions`

> **T02 작업 기록 (2026-10-19, SQLite):** RED — `apps.authorization` 미존재로 19건 실패 확인. GREEN — `pytest tests -q` 29 passed(T01 회귀 포함), `npm run test:e2e` 4 passed. 설계 제안으로 정한 위임 규칙: `permissions.manage`(SYSTEM)는 전체, `permissions.manage`(PROJECT P)는 P에서 본인이 가진 기능만 부여·회수하며 관리자 권한은 만들 수 없다. 전체 교체는 요청자의 관리 범위 안 grant에만 적용하고 범위 밖 grant는 보존한다. 마지막 활성 시스템 관리자(`users.manage`+`permissions.manage` SYSTEM)의 관리 권한 제거는 409로 막는다. T01 임시 필드 `is_system_admin`은 제거하고 `createsuperuser`가 SYSTEM grant를 부여한다. P1 `notes.import`는 T16 전까지 카탈로그에 넣지 않는다. 권한 화면의 프로젝트 범위는 T03 전이라 ID 입력으로 두고, T03에서 프로젝트 선택으로 바꾼다. **T35(2026-11-10)로 기능 코드 체크박스·미리보기·위임 규칙은 역할 3개 모델로 대체됐다.**

### T03. 프로젝트·폴더·공통 업무

- **요구사항:** FR-002 · **선행:** T02
- **경로:** `backend/apps/projects/{models,contracts,services,api}.py; frontend/src/features/projects/`
- **인터페이스:** 입력: ProjectInput, LifecycleInput. 출력: create_project(actor: ActorContext, data: ProjectInput, meta: CommandMeta) -> UUID; change_project_state(actor: ActorContext, project_id: UUID, data: LifecycleInput, meta: CommandMeta) -> MutationResult.
- **시험 파일:** `backend/tests/integration/test_projects.py; frontend/tests/e2e/projects.spec.ts`

- [x] 시험: 폴더 변경 후 프로젝트 ID·코드 유지; 폴더 순환 거부; 기록이 있는 프로젝트 완전 삭제 거부; 공통 업무 프로젝트 선택 가능; 미처리 제출본의 프로젝트 보관 차단.
- [x] 구현: 폴더와 권한을 분리하고 프로젝트 수명주기·참여자·빈 프로젝트 삭제·공통 업무 등록을 구현한다.
- [x] 검증: `cd backend && pytest tests/integration/test_projects.py -q`
- [x] 커밋: `feat: add project lifecycle and folder navigation`

> **T03 작업 기록 (2026-10-19, SQLite):** RED — `apps.projects` 미존재로 14건 실패 확인. GREEN — `pytest tests -q` 43 passed, `npm run test:e2e` 6 passed. 이연한 시험 2건: ‘기록이 있는 프로젝트 삭제 거부’는 기록 테이블이 Project를 PROTECT로 참조해 DB가 거부하는 구조로 구현했고 첫 기록 테이블(실험)이 생기는 T04에서 시험한다. ‘미처리 제출본 프로젝트 보관 차단’은 검토 모델이 생기는 T09에서 수명주기 서비스에 추가·시험한다. 설계 제안: 폴더 관리는 `projects.create`(SYSTEM) 보유자가 하고, 폴더 목록은 볼 수 있는 프로젝트의 폴더·상위만 보인다. 프로젝트 목록은 해당 프로젝트 grant가 있는 사용자, 메타데이터 전체 목록은 SYSTEM `permissions.manage`·`audit.read` 보유자. 생성자에게 프로젝트 관리 프리셋(관리·참여자·권한 지정·열람·작성·본인 초안 열람/수정/제출·의견)을 실제 grant로 복사한다. 프로젝트 코드는 생성 후 변경하지 않는다. 공통 업무(`COMMON`)는 마이그레이션으로 만들고 종료·보관·삭제를 막는다. 참여자 변경은 API만 제공하고 화면은 후속 작업으로 남긴다. **T35(2026-11-10)로 참여자 API는 삭제됐고 프로젝트 목록·생성은 로그인 사용자 전원이다(A-54).**

### T04. 자료 식별자와 관계

- **요구사항:** FR-009 · **선행:** T03
- **경로:** `backend/apps/catalog/{models,contracts,services,api}.py; frontend/src/features/catalog/`
- **인터페이스:** 입력: ReferenceInput, FormulationVersionInput. 출력: register_reference(actor: ActorContext, data: ReferenceInput, meta: CommandMeta) -> UUID; create_formulation_version(actor: ActorContext, data: FormulationVersionInput, meta: CommandMeta) -> VersionRef.
- **시험 파일:** `backend/tests/integration/test_catalog.py; backend/tests/security/test_catalog_scope.py`

- [x] 시험: 실험 등록은 같은 프로젝트 코드 중복 거부; 0012 코드 유지; 번호만 있는 배합과 정식 배합 구분; 원료·로트·COA 연결 유지; 재고·위치 필드/API 없음.
- [x] 구현: 개인/프로젝트/실험실 collection, 실험·배합 버전·원료·로트·문서·시료·측정의 기본 등록과 조회를 구현한다.
- [x] 검증: `cd backend && pytest tests/integration/test_catalog.py tests/security/test_catalog_scope.py -q`
- [x] 커밋: `feat: add traceable experiment and source catalog`

> **T04 작업 기록 (2026-10-19, SQLite):** RED — `apps.catalog` 미존재로 15건 실패/오류 확인. GREEN — `pytest tests -q` 58 passed, `npm run test:e2e` 7 passed(자료실 스모크 추가). T03에서 이연한 ‘기록 있는 프로젝트 삭제 거부’를 실험 등록으로 시험했다. 설계 제안: 실험·수행·시료·측정은 프로젝트 권한(열람 `notes.read`, 등록 `notes.create`, 진행 중 프로젝트만)을 따른다. 자료 묶음 생성자에게 자료 열람·관리·템플릿·원본 업로드/열람/다운로드 grant를 복사하고, LAB 묶음은 SYSTEM `permissions.manage` 보유자만 만든다. 배합 버전·구성·문서 개정본은 불변(`ImmutableModel`), 측정값은 `MEASURED`일 때만 값을 갖도록 DB 제약으로 막는다. 숫자는 입력 원문 문자열을 함께 저장해 정밀도·앞자리 0을 보존한다. 로트 추적은 열람 권한 없는 프로젝트의 수행 기록을 제외한다. 문서 개정본의 원본 파일 연결(`asset_version_id`)은 T06에서 채운다.

### T05. 템플릿 버전

- **요구사항:** FR-004 · **선행:** T02
- **경로:** `backend/apps/templates/{models,contracts,services,api}.py; frontend/src/features/templates/`
- **인터페이스:** 입력: TemplateVersionInput. 출력: create_template_version(actor: ActorContext, template_id: UUID, data: TemplateVersionInput, meta: CommandMeta) -> VersionRef.
- **시험 파일:** `backend/tests/integration/test_templates.py`

- [x] 시험: 새 템플릿 버전 생성이 기존 선택 내용을 바꾸지 않음; 사용 중지 후 신규 선택 차단; 사용된 버전 완전 삭제 거부.
- [x] 구현: 구조화 필드·기본 본문과 버전 생성·사용 중지·기본 템플릿 조회를 구현한다.
- [x] 검증: `cd backend && pytest tests/integration/test_templates.py -q`
- [x] 커밋: `feat: add immutable template versions`

> **T05 작업 기록 (2026-10-19, SQLite):** RED — `apps.templates` 미존재로 7건 실패 확인. GREEN — `pytest tests -q` 65 passed, `npm run test:e2e` 8 passed(템플릿 화면 시험 추가, 편집기 닫힘 경쟁 버그 수정). 설계 제안: 템플릿은 자료 묶음에 속하며 생성·개정·사용 중지·기본 지정은 `templates.manage`, 조회·새 노트 선택은 `catalog.read`. 버전은 불변이고 템플릿·버전 삭제 API는 없다. 사용 중지된 템플릿은 새 노트 선택과 새 버전 생성을 막는다. 묶음마다 기본 템플릿은 하나(DB 부분 유일 제약). 입력 항목 형식은 text/number/date/select로 제한한다. 새 노트는 `version_for_new_note`가 돌려주는 사본을 복사하며, 실제 노트 연결은 T07에서 한다. 공통 입력 검증 헬퍼를 `apps/core/validation.py`로 옮겼다.

### T06. 원본 보관·검사·기본 추출

- **요구사항:** FR-010, NFR-002, NFR-007 · **선행:** T02, T04
- **경로:** `backend/apps/assets/{models,contracts,services,storage,api}.py; backend/apps/jobs/{models,worker}.py; frontend/src/features/assets/`
- **인터페이스:** 입력: UploadInput. 출력: begin_upload(actor: ActorContext, data: UploadInput, meta: CommandMeta) -> UUID; complete_upload(actor: ActorContext, upload_id: UUID, meta: CommandMeta) -> JobRef; fetch_asset(actor: ActorContext, version_id: UUID, purpose: str) -> StorageStream.
- **시험 파일:** `backend/tests/security/test_uploads.py; backend/tests/integration/test_asset_jobs.py`

- [x] 시험: 가짜 형식·과대 압축·경로 이탈·검사 실패 안전 처리; 미검사 파일 차단; 추출 실패 후 CLEAN 원본 보존; 원본 버전 불변; worker 중단 재시도 출력 중복 없음.
- [x] 구현: 격리 업로드·검사·불변 원본·안전 미리보기·지원 문서의 기본 텍스트 추출·DB 작업 큐를 구현한다. 표 자동 삽입은 하지 않는다.
- [x] 검증: `cd backend && pytest tests/security/test_uploads.py tests/integration/test_asset_jobs.py -q`
- [x] 커밋: `feat: add private immutable assets and processing jobs`

> **T06 작업 기록 (2026-10-19, SQLite):** RED — `apps.assets`·`apps.jobs` 미존재로 27건 실패·2건 오류 확인. GREEN — `pytest tests -q` 94 passed, `npm run test:e2e` 9 passed(원본 업로드·격리·내려받기 시험 추가). 구현: 업로드 세션 → 격리 영역 스트리밍(신고 길이·50 MiB 한도 즉시 적용) → 완료 시 서버 길이·sha256 확인, 내용 주소 객체키로 쓰기 1회 확정, `AssetVersion`(불변)·`AssetScan`(PENDING)·검사 작업을 한 트랜잭션에 등록. 검사는 서명 바이트 기반 형식 판별(위장 형식), ZIP 경로 이탈·과대 압축(총량·압축비)·매크로(vbaProject.bin) 격리, 선택적 외부 검사 명령(종료코드 0/1/기타 → CLEAN/QUARANTINED/FAILED). 외부 검사기를 설정하지 않으면 구조 검사만 하고 엔진을 `structural-v1`로 기록한다 — 운영 전 악성코드 검사기 연결 여부는 O-12와 함께 결정 필요. 추출은 TXT/CSV(UTF-8·CP949)·DOCX 문단(표준 라이브러리, DTD 거부)·PDF 내장 텍스트(`pypdf` 5.x 추가)이며 실패·미지원을 원본 검사 상태와 별도로 기록한다. DB 작업 큐(`BackgroundJob`)는 고유키·임대 만료 재획득·지수 대기 재시도·최대 시도 후 FAILED, 오류는 예외 종류만 남긴다. 다운로드는 서버 인증 경로·`attachment`·`nosniff`·`no-store`, 미리보기는 이미지(CSP sandbox) 또는 추출 텍스트만. 문서 개정본에 CLEAN 원본 연결(`FILE`)을 추가했다. 남은 것: 버려진 격리 파일·미연결 객체 정리 작업, 노트 첨부 연결(T07~T09), 운영 객체 저장소(O-13).

### T07. 노트 ID·초안·하루 카드 화면

- **요구사항:** FR-005, FR-006, FR-007 · **선행:** T03, T04, T05, T06
- **경로:** `backend/apps/notes/{models,contracts,creation,api}.py; frontend/src/features/daily-notes/{DailyWorkspace,NoteCard,cardStore}.tsx`
- **인터페이스:** 입력: DraftCreateInput. 출력: create_note(actor: ActorContext, data: DraftCreateInput, meta: CommandMeta) -> NoteDraftView; load_daily_notes(actor: ActorContext, work_date: date) -> Page.
- **시험 파일:** `backend/tests/integration/test_note_creation.py; frontend/tests/e2e/daily-notes.spec.ts`

- [x] 시험: 프로젝트만으로 초안 생성; 동일 생성키 재시도는 같은 ID; 같은 실험에 여러 노트 허용; 카드별 다른 프로젝트·내용 유지; 카드 닫기와 폐기 분리; 날짜 필터가 실제 날짜를 변경하지 않음.
- [x] 구현: ID·화면 번호 발급, 명시적 번호 상태, 구조화 메타데이터와 본문, 카드 추가·조회·독립 저장 UX를 구현한다.
- [x] 검증: `cd backend && pytest tests/integration/test_note_creation.py -q`
- [x] 커밋: `feat: add independent daily note drafts`

> **T07 작업 기록 (2026-10-19, SQLite):** RED — `apps.notes` 미존재로 16건 실패 확인. GREEN — `pytest tests -q` 110 passed, `npm run test:e2e` 10 passed(하루 작성: 두 프로젝트 카드 독립 저장, 한 카드 저장만 실패시킨 부분 실패, 닫기·새로고침 복귀, 날짜 이동, 사유 있는 폐기). 구현: 노트 ID(UUID)·화면 번호 `{프로젝트 코드}-{프로젝트별 4자리 순번}`(카운터 행 잠금, UNIQUE(project, seq)), 프로젝트만으로 초안 생성(같은 생성 요청키 재시도는 같은 노트), 템플릿 기본 본문 복사, 실험·배합 번호 상태 UNSET/LINKED/NONE를 서비스와 DB CHECK 제약으로 강제(실험은 같은 프로젝트만, 배합은 자료 묶음 열람 권한 필요), `PATCH /notes/{id}/draft`는 If-Match 필수(없으면 400, 불일치 412)·Idempotency-Key·허용 필드만(프로젝트 변경 불가), 미래 업무일 경고, 업무일과 서버 시각 분리. 설계 제안: 초안 소유자는 현재 담당자이며 열람은 작성자·담당자 본인(SELF) 또는 ANY 권한. 한 번도 제출하지 않은 본인 초안 폐기는 `notes.edit`, 그 밖은 `notes.archive`. 담당 인계(T01 이연분, AT-051)는 `projects.manage`로 하며 최초 작성자를 유지한다. 계획의 `creation.py` 분리 대신 다른 앱과 같은 `services.py` 한 파일로 두었다. 이후 작업으로 남김: 자동저장·저장 대기열·한국어 조합·늦은 응답·로컬 복구·날짜 이동 시 미저장 안내(T08), 배합 연결 선택 UI(자료실 선택 필요).

### T08. 자동저장·체크포인트·동시 수정

- **요구사항:** FR-008, NFR-004, NFR-006 · **선행:** T07
- **경로:** `backend/apps/notes/{drafts,checkpoints}.py; frontend/src/features/daily-notes/{saveQueue,recoveryStore}.ts`
- **인터페이스:** 입력: DraftPatchInput, expected_version. 출력: save_draft(actor: ActorContext, note_id: UUID, data: DraftPatchInput, expected_version: int, meta: CommandMeta) -> NoteDraftView; restore_checkpoint(actor: ActorContext, note_id: UUID, checkpoint_id: UUID, expected_version: int, meta: CommandMeta) -> NoteDraftView.
- **시험 파일:** `backend/tests/concurrency/test_draft_conflicts.py; frontend/tests/e2e/autosave.spec.ts`

- [x] 시험: 동시 PATCH 한 건만 성공, 다른 요청 412; 응답 유실 재시도 중복 없음; 늦은 응답이 최신 입력을 지우지 않음; 한국어 조합·커서 보존; 한 카드 실패가 다른 저장을 취소하지 않음.
- [x] 구현: 원자적 버전 검사·전체 체크포인트·카드별 저장 대기열·정책에 따른 로컬 임시 복구를 구현한다.
- [x] 검증: `cd backend && pytest tests/concurrency/test_draft_conflicts.py -q`
- [x] 커밋: `feat: protect drafts from lost updates`

> **T08 작업 기록 (2026-10-19, SQLite):** RED — 체크포인트 미구현으로 SQLite 4건·PostgreSQL 6건 실패 확인. GREEN — `pytest tests -q` SQLite 116 passed·3 skipped, `ELN_TEST_PG=1 pytest tests -q` PostgreSQL 16.2 119 passed, `npm run test:e2e` 14 passed(2회 연속). **실제 PostgreSQL 시험 환경 추가:** Docker 없이 `pgserver`(PyPI, PostgreSQL 16.2 내장 바이너리)로 로컬 서버를 띄우는 `ELN_TEST_PG=1` 모드를 `config/settings_test.py`에 두었다(Windows 배포본에 없는 시간대 DB는 `tzdata` 파일로 채움). 병렬 시험(8개 동시 PATCH 중 1건만 성공·나머지 412, 같은 요청키 4건 동시 재시도는 1회 적용·3회 재생, 8개 동시 노트 생성의 번호 충돌 없음)은 이 모드에서만 실행한다. 운영 제안은 PostgreSQL 18이므로 버전 차이 검증은 T15에 남긴다. 구현: 실제 변경마다 전체 스냅샷 체크포인트(불변), 무변경 저장은 버전·체크포인트를 늘리지 않음, DB와 무관한 비교 후 갱신(`row_version` 조건 UPDATE), 같은 요청키의 동시 요청이 버전 충돌로 끝나도 먼저 처리된 결과를 재생(`run_once`), 체크포인트 목록·복원(복원도 새 버전·이력, 409 `DRAFT_VERSION_CONFLICT`, 참조·권한 재검사). 프론트: 카드별 저장 대기열(요청 1개씩, 입력 멈춤 2초 자동저장, 포커스 이탈 즉시 저장, 한글 조합 중 보류, 늦은 응답이 새 입력을 완료로 덮지 않음, 같은 내용 재시도는 같은 요청키), 충돌 시 내 입력 보존·서버 최신본 열기, 날짜 이동 전 미저장 안내. 로컬 복구는 O-11 결정 전 기본안으로 탭 메모리(sessionStorage)만 쓰고 사용자·노트별 격리, 저장 성공·로그아웃 시 삭제, ‘백업 아님’ 표시 — 관리 PC 영구 저장은 O-11 결정 후. 수정한 결함: 날짜 변경 직후 추가한 카드가 늦게 온 목록에 덮이던 경쟁, 다중 프로세스 SQLite 쓰기 교착(`transaction_mode: IMMEDIATE`).

### T09. 제출·검토·내부 확인·정정

- **요구사항:** FR-011, FR-020, NFR-003 · **선행:** T08
- **경로:** `backend/apps/notes/{submission,snapshots,amendments}.py; backend/apps/reviews/{models,contracts,services,api}.py; backend/apps/notifications/services.py; frontend/src/features/reviews/`
- **인터페이스:** 입력: SubmitInput, ReviewDecisionInput. 출력: submit_note(actor: ActorContext, note_id: UUID, data: SubmitInput, meta: CommandMeta) -> VersionRef; decide_review(actor: ActorContext, review_id: UUID, data: ReviewDecisionInput, meta: CommandMeta) -> MutationResult.
- **시험 파일:** `backend/tests/integration/test_submission.py; backend/tests/concurrency/test_review_races.py; frontend/tests/e2e/review.spec.ts`

- [x] 시험: 제출 필수 검사·NONE/UNSET 구분; 미검사 첨부 차단; 정확한 버전·해시·행위자 확인; 중복 승인 거부; 반려 원문 유지; 정정 중 이전 확정본 유지; 서명 대리 생성 없음; 외부 TSA 호출 없음.
- [x] 구현: 불변 제출 스냅샷·의사표시·재인증·검토함·기본 알림·승인/반려·정정 버전 흐름을 구현한다.
- [x] 검증: `cd backend && pytest tests/integration/test_submission.py tests/concurrency/test_review_races.py -q`
- [x] 커밋: `feat: add version-bound submission and review`

> **T09 작업 기록 (2026-10-19, SQLite):** RED — 제출·검토 모듈 미존재로 21건 실패(PG 전용 2건 건너뜀) 확인. GREEN — SQLite 137 passed·5 skipped, PostgreSQL 16.2 142 passed(병렬 이중 승인 1회만 적용, 병렬 제출 개정본 1개), `npm run test:e2e` 15 passed(제출 → 지정 검토자 승인 → 알림 → 정정 시작, 2회 연속). 구현: 재인증 이벤트(같은 사용자·같은 세션·5분 이내, D-09; 암호 미저장)와 `POST /auth/reauthenticate`. 제출은 노트·초안 행 잠금 아래 버전 확인(409 `DRAFT_VERSION_CONFLICT`) → 필수 검사(제목·결과 요약 공백 불가, 실험·배합 UNSET 불가, 첨부 CLEAN, 정정 사유) → 불변 전체 스냅샷(당시 코드·표시명·템플릿 버전·첨부 버전·sha256·작성자/실제 제출자/인계 여부)과 해시 → 작성자 확인 서명(`AUTHOR_SUBMIT`, 당시 표시명·문구 버전·재인증 이벤트) → 지정 검토 요청 → 알림을 한 트랜잭션에서 만든다. 검토 결정은 검토자가 연 개정본 ID·요청 버전이 맞고 OPEN일 때 1회만(조건부 UPDATE), 승인은 재인증·`REVIEW_APPROVE` 서명, 반려는 사유 필수, 자기 검토(작성자·담당자·제출자) 금지. 반려 후 다시 작성·확정본 정정은 같은 노트 ID의 다음 개정번호이며 정정 중에도 기존 확정본 포인터를 유지한다. 노트 첨부는 원본 버전 고정 참조이고 원본 내려받기 권한은 원본 쪽에서 계속 검사한다(원본 보존 ≠ 공개). 검토함·알림은 목록 반환 전에 권한을 다시 검사해 접근할 수 없는 노트의 제목·번호를 숨긴다. T03 이연분: 열린 검토가 있는 프로젝트 보관 차단, 종료 프로젝트의 기존 검토 처리 허용. 외부 TSA·인증서 필드 없음. PostgreSQL 시험이 SQLite에서 안 보이던 결함(`FOR UPDATE`와 외부 조인)을 잡아 수정했다. 설계 제안 갱신: 프로젝트 생성자 프리셋에 `notes.amend` 추가. 남은 것: 여러 노트 일괄 제출(현재 카드별 제출), 첨부 추가 화면(API만), 반려 사유의 카드 내 표시.

### T10. 댓글·변경 비교·감사 화면

- **요구사항:** FR-012, FR-013 · **선행:** T09
- **경로:** `backend/apps/comments/{models,services,api}.py; backend/apps/notes/diff.py; backend/apps/audit/api.py; frontend/src/features/history/`
- **인터페이스:** 입력: CommentInput. 출력: add_comment(actor: ActorContext, note_id: UUID, data: CommentInput, meta: CommandMeta) -> UUID; compare_revisions(actor: ActorContext, left_id: UUID, right_id: UUID) -> JSONValue.
- **시험 파일:** `backend/tests/integration/test_history.py; frontend/tests/e2e/history.spec.ts`

- [x] 시험: 댓글 수정·철회 후 원문 보존; 확정 본문과 후속 의견 구분; 다른 프로젝트의 버전 diff 거부; 감사 조회 범위 분리; 변경 전후 첨부 버전 표시.
- [x] 구현: 본문·표·첨부 차이와 댓글 이력, 운영 로그와 구분되는 업무 감사 조회를 구현한다.
- [x] 검증: `cd backend && pytest tests/integration/test_history.py -q`
- [x] 커밋: `feat: add revision comparison and audit history`

> **T10 작업 기록 (2026-10-19, SQLite):** RED — 댓글·비교·감사 조회 미구현으로 9건 실패 확인. GREEN — SQLite 146 passed·5 skipped, PostgreSQL 151 passed, `npm run test:e2e` 16 passed(이력 화면: v1 반려·v2 승인 목록, 내부 확인 서명 표시, v1↔v2 비교, 의견 작성·수정·철회·이력, 프로젝트 범위 감사 조회). 구현: 의견은 `comments.write` + 노트 열람 가능할 때만, 특정 개정본 대상/노트 전체 구분, 수정은 새 `CommentRevision`(불변)·조건부 버전 갱신(409), 철회는 표시만 하고 원문 이력 유지, 확정 스냅샷·해시와 완전히 분리. 비교는 같은 노트의 두 개정본 스냅샷에서 필드·참조 표시값·본문 줄 단위·첨부 버전 추가/제거를 계산하고, 다른 노트·열람 불가 버전은 거부(존재 숨김). 감사 조회 `GET /audit-events`는 읽기 전용(생성·수정·삭제 API 없음)이며 SYSTEM `audit.read`는 전체, PROJECT `audit.read`는 그 프로젝트의 노트·개정본·의견·실험·시료·자료 묶음 이벤트만 보고 본문은 포함하지 않는다. 설계 제안: 프로젝트 감사 범위는 자원 ID 목록으로 계산한다(규모가 커지면 이벤트에 project_id 열 추가). 철회된 의견의 원문 이력은 노트 열람자에게 공개한다(원문 보존 원칙) — 공개 범위를 줄일지는 결정 필요.

### T11. 정확 검색·본문·첨부 색인

- **요구사항:** FR-014, NFR-005 · **선행:** T06, T09
- **경로:** `backend/apps/search/{models,indexing,services,api}.py; frontend/src/features/search/`
- **인터페이스:** 입력: SearchQuery. 출력: search_records(actor: ActorContext, query: SearchQuery) -> Page; rebuild_search_document(owner: ResourceRef) -> None.
- **시험 파일:** `backend/tests/security/test_search_visibility.py; backend/tests/performance/test_search.py`

- [x] 시험: 실험·배합·로트 정확 일치 우선; 비공개 자료가 결과·개수·자동완성에 없음; 미권한 원본 추출 내용 차단; 짧은 한국어 검색·부분 번호 성능; 색인 복구 후 동일 대상 조회.
- [x] 구현: 현재 권한으로 검색·개수·커서를 계산하고 원본과 노트의 색인 범위를 분리한다. 벡터 DB는 만들지 않는다.
- [x] 검증: `cd backend && pytest tests/security/test_search_visibility.py tests/performance/test_search.py -q`
- [x] 커밋: `feat: add permission-aware exact and text search`

> **T11 작업 기록 (2026-10-19, SQLite):** RED — 검색 앱 미존재로 9건 실패·1건 오류 확인. GREEN — SQLite 156 passed·5 skipped, PostgreSQL 161 passed, `npm run test:e2e` 17 passed. 성능 측정(NFR-005 제안 목표 대비, 합성 색인 문서 1만 건, 로컬 개발 PC·단일 프로세스·동시 사용자 없음): SQLite p95 번호 정확 19 ms·부분 번호 20 ms·짧은 한국어 21 ms, PostgreSQL 16.2 p95 각각 194·187·184 ms — 목표(번호 1초, 본문 2초) 이내. 동시 사용자 부하·실제 노트 1만 건·운영 서버 측정은 T15에 남긴다. 구현: 색인 문서(제출 개정본·작업 초안·원본 추출본)를 업무 트랜잭션 안에서 동기 갱신하고 `rebuild_search_index` 명령으로 원본에서 재생성. 결과·전체 개수·자동완성 모두 같은 현재 권한 필터(제출본 `notes.read`, 초안은 본인·담당자 SELF 또는 ANY, 원본 추출본은 원본 묶음 `assets.read` — 노트 권한과 분리)를 거치며 회수는 다음 요청부터 반영된다. 정렬은 번호 정확 일치(노트번호·실험·배합·시료·사용 로트, 앞뒤 공백 경계로 0012≠12) → 번호 일부 → 제목 → 본문. 과거 개정본은 선택 시에만 포함. 프로젝트·작성자·상태·업무일 필터. 내장 PostgreSQL에 `pg_trgm`이 없어 `ILIKE` 순차 검색을 쓴다(운영 PostgreSQL에서 trigram 색인 검토). 알려진 한계: SQLite의 `LIKE`는 ASCII 대소문자를 구분하지 않아 개발 DB에서만 `F-01`/`f-01` 정확 일치가 겹친다(PostgreSQL은 구분). 자료(시료·로트) 변경은 해당 노트를 다시 저장하거나 재색인하기 전까지 번호 색인에 반영되지 않는다.

### T12. 내부 링크·권한 기반 내보내기

- **요구사항:** FR-015, FR-016 · **선행:** T10, T11
- **경로:** `backend/apps/exports/{models,contracts,services,packager,api}.py; frontend/src/features/exports/`
- **인터페이스:** 입력: ExportInput. 출력: create_export(actor: ActorContext, data: ExportInput, meta: CommandMeta) -> JobRef; download_export(actor: ActorContext, export_id: UUID) -> StorageStream.
- **시험 파일:** `backend/tests/security/test_exports.py; backend/tests/integration/test_export_integrity.py`

- [x] 시험: 특정 버전 링크가 바뀌지 않음; 원본 권한 없으면 패키지에 원본·민감한 출처명 미포함; 제한 명세 표시; 생성 후 권한 회수 시 다운로드 차단; 패키지 해시와 고정 버전 일치.
- [x] 구현: HTML/Markdown·JSON·허용 원본·서명·이력·manifest 패키지를 만들고 일반/보존용 내보내기를 구분한다.
- [x] 검증: `cd backend && pytest tests/security/test_exports.py tests/integration/test_export_integrity.py -q`
- [x] 커밋: `feat: add controlled record export`

> **T12 작업 기록 (2026-10-19, SQLite):** RED — 내보내기 앱 미존재로 9건 실패 확인. GREEN — SQLite 167 passed·5 skipped, PostgreSQL 172 passed, `npm run test:e2e` 18 passed(특정 버전 링크, 권한 회수 후 같은 링크 접근 불가, 노트 내보내기 생성·내려받기). 구현: 현재 노트 링크(`#/notes/{id}`)와 특정 버전 링크(`#/notes/{id}/revisions/{rid}`)를 구분하고 링크는 권한을 부여하지 않는다(서버가 매번 검사, 불가 시 제목 없이 안내). 내보내기는 요청 때 개정본 ID를 고정(이력 포함이면 전체, 아니면 확정본 또는 최신 제출본)하고 작업 큐에서 생성: 생성 시 현재 권한 재검사(회수 시 `PERMISSION_REVOKED`로 실패), ZIP에 `manifest.json`(대상·지문·포함 원본·제외 항목·완전본 여부), 개정본별 JSON(스냅샷·서명)과 읽기용 Markdown, 허용된 원본(바이트 sha256 일치)을 담는다. 일반 내보내기는 원본 내려받기 권한이 없으면 원본 바이트를 빼고 파일명을 ‘접근 제한 원본’으로 가리며 ‘제한된 내보내기’로 표시(완전본이라 하지 않음). 보존용 전체 내보내기는 `exports.archive_all`(SYSTEM) 별도 권한. 내려받기는 요청자 본인·만료 전·현재 권한 재확인 후 서버 경유(attachment, no-store), 감사기록 `export.created`/`export.downloaded`. 개정본·검토 화면도 원본 열람 권한이 없으면 첨부 파일명을 가린다(볼 수 있으면 스냅샷 그대로라 지문 일치). 설계 제안: 패키지 보관 7일, 초안은 내보내지 않음, 프로젝트 생성자 기본 권한에 `exports.create`는 넣지 않음(별도 부여). 남은 것: 프로젝트 단위 내보내기 화면(API·서비스는 있음), 만료 패키지 정리 작업. **T35(2026-11-10)로 보존용 모드·파일명 가림·제한 명세는 없어졌다(A-55).**

### T13. 운영 대시보드·백업·복구

- **요구사항:** FR-018, FR-019, NFR-007, NFR-008 · **선행:** T12
- **경로:** `backend/apps/operations/{models,services,api}.py; frontend/src/features/operations/; ops/backup/; ops/restore/; ops/runbooks/`
- **인터페이스:** 입력: 검증된 운영 설정·BackupSet. 출력: collect_operations(actor: ActorContext) -> JSONValue; record_restore_drill(backup_set_id: str, evidence: JSONValue) -> UUID.
- **시험 파일:** `backend/tests/integration/test_operations.py; ops/restore/test_restore.sh`

- [x] 시험: 미점검은 정상으로 표시되지 않음; 백업 실패와 복구 시험 실패 구분; 새 환경에서 DB·원본·키 복구 후 권한·지문 확인; 누락 원본을 가진 백업은 성공 처리하지 않음.
- [x] 구현: 일관된 백업 세트·분리 권한·용량·작업 실패 관측·수동 복구 절차와 실제 복구 시험 기록을 구현한다.
- [x] 검증: `(cd backend && pytest tests/integration/test_operations.py -q) && bash ops/restore/test_restore.sh`
- [x] 커밋: `feat: add operational health and verified recovery`

> **T13 작업 기록 (2026-10-19, SQLite):** RED — 운영 앱 미존재로 11건 실패 확인. GREEN — `pytest tests/integration/test_operations.py -q` 11 passed(전체 SQLite 178 passed·5 skipped), `bash ops/restore/test_restore.sh` 통과(합성 데이터 → 백업 SUCCESS → 다른 DB·원본 디렉터리·비밀키의 새 환경 복원 → 건수·개정본 지문·서명-해시 연결·원본 해시·대표 노트 열람·검색 재색인 6개 점검 PASS → 변조 세트 복원 거부 → 증빙 기록), `npm run test:e2e` 19 passed. 구현: 점검 모드(변경 API 503 `MAINTENANCE`, worker 정지), 일관된 백업 세트(한 트랜잭션 DB 직렬화 + 같은 기준의 원본 명세·sha256 검증, 비밀값은 이름만, 누락 시 INCOMPLETE·유효 복구 지점 아님), 격리 환경 복원(빈 DB에서만, 세트 검증 실패 시 중단), 복구 검증 증빙과 `RestoreDrill` 기록, 운영 대시보드(DB·원본 저장소 쓰기 점검·작업 처리 하트비트/대기/실패·저장소별 용량·백업 유효 스냅샷과 RPO 24시간 제안 기준·복구 시험·보안 건수·서버 시간) — 미점검(`UNCHECKED`)은 정상으로 표시하지 않고 백업 성공과 복구 시험 성공을 분리, 실패 작업 재시도. 절차서 `ops/runbooks/backup-restore.md`. 설계 제안: DB 덤프는 DB 무관 Django 직렬화(운영 대용량에서 pg_dump 전환 검토), 검색 색인·작업 큐·세션은 세트에서 제외. 미검증: PostgreSQL 운영 DB 기준 복구 시험, 시간 동기화 점검 수단, 백업 위치·암호화·보존(O-07·O-08).

### T14. 모바일 조회·검토 모드

- **요구사항:** FR-017 · **선행:** T09, T10, T12
- **경로:** `backend/apps/accounts/session_modes.py; backend/apps/authorization/mode_policy.py; frontend/src/features/mobile/`
- **인터페이스:** 입력: ActorContext.mode, action. 출력: enforce_session_mode(actor: ActorContext, action: str) -> None.
- **시험 파일:** `backend/tests/security/test_mobile_mode.py; frontend/tests/e2e/mobile-review.spec.ts`

- [x] 시험: REVIEW_ONLY에서 PATCH·생성·복제·보관·관리·내보내기 직접 API 요청도 거부; 허용된 승인·반려·의견은 정상; 모바일에서 검토 버전·표 스크롤 확인.
- [x] 구현: 모바일 탐색·읽기·검토·의견 화면과 서버 세션 한도를 구현한다. 물리적 기기 강제 통제가 필요한지 출시 결정 기록을 남긴다.
- [x] 검증: `cd backend && pytest tests/security/test_mobile_mode.py -q`
- [x] 커밋: `feat: add restricted mobile review mode`

> **T14 작업 기록 (2026-10-19, SQLite):** RED — 세션 모드 한도 미구현으로 4건 실패 확인. GREEN — SQLite 184 passed·5 skipped, PostgreSQL(아래 커밋 직전 실행) 통과, `npm run test:e2e` 20 passed(iPhone 13 에뮬레이션: 검토 전용 표시, 작성 메뉴 없음, 페이지 가로 넘침 없음, 직접 API 작성 403 `MODE_RESTRICTED`, 재인증 승인 성공). 구현: 세션 모드는 로그인 때 서버가 정해 세션 속성으로 고정(사용자가 ‘검토 전용’ 선택 또는 모바일 브라우저 식별자 → `REVIEW_ONLY`, 모바일에서 작업 모드 요청은 무시, 같은 세션에서 헤더로 올릴 수 없음). REVIEW_ONLY 허용 기능은 열람(`notes.read`·`notes.draft.read`·`catalog.read`·`assets.read`)·검토(`notes.review`)·의견(`comments.write`)뿐이며 `authorize()`와 권한 변경 경로에서 강제하고, 미들웨어가 변경 요청 경로 허용 목록(로그인·로그아웃·재인증·검토 결정·의견·알림 읽음)으로 한 번 더 막는다(이중 방어). 원본 내려받기·내보내기는 MVP 기본 불가. 화면: 축소 메뉴, 홈=검토함, 내보내기 숨김, 표 자체 가로 스크롤. **출시 결정 기록(O-10, 결정 필요 유지):** 현재 통제는 서버 세션 한도이며 실제 기기 종류를 강제로 보장하지 않는다(브라우저 식별자는 위조 가능). `/me`가 `device_control: false`를 돌려주고 화면에도 표시한다. 기기 강제 통제가 필요하면 MDM·기기 인증서 등 별도 수단을 출시 전에 결정해야 하며, 그 전까지 ‘PC 전용 보안 검증 완료’로 표시하지 않는다.

### T15. MVP 통합 인수·CI·출시 준비

- **요구사항:** 모든 P0 FR, NFR-001~008 · **선행:** T01~T14
- **경로:** `.github/workflows/ci.yml; frontend/package.json; backend/pyproject.toml; docs/release-evidence/; ops/runbooks/release.md`
- **인터페이스:** 입력: [시험 및 운영 문서]의 P0 시험·실제 환경 승인. 출력: 커밋 SHA에 연결된 시험 결과·복구 근거·출시 판단 기록.
- **시험 파일:** `backend/tests/ 전체; frontend/tests/e2e/ 전체; 보안·성능·복구 증빙`

- [x] 시험: P0 시나리오 전부 통과; 권한 누출·원본 손실·조용한 덮어쓰기 없음; 미정 운영 항목 승인; 외부 공유·TSA·재고·위치가 비활성/미구현 상태.
- [x] 구현: CI에 형 검사·단위·DB 통합·UI·비밀정보 검사를 연결하고 검토 환경에서 대표 사용자 업무·복구를 확인한다.
- [x] 검증: `(cd backend && pytest -q) && (cd frontend && npm run typecheck && npm run test:unit && npm run test:e2e)`
- [x] 커밋: `chore: prepare verified MVP release`

> **T15 작업 기록 (2026-10-19, SQLite):** RED — 추가한 출시 차단 시험 중 API 캐시 금지 기본값 1건, 첨부 캡션 검색 1건 실패 확인(나머지 범위 제외·로그 보호·보관 열람·스냅샷 고정 시험은 기존 구현으로 통과). 프론트 단위 시험(저장 대기열 6건)은 구현 뒤 회귀 시험으로 작성해 RED 단계가 없었다. GREEN — SQLite 192 passed·6 skipped, PostgreSQL 16.2 198 passed, 프론트 형 검사·단위 6 passed·UI 20 passed(2회 연속), 복구 시험 통과, 비밀정보 검사 0건. 결과·측정값·AT 대응표는 [시험 증빙](../release-evidence/2026-10-19-mvp-local.md)에 있다. 구현: CI(`.github/workflows/ci.yml` — 비밀정보 검사, 백엔드 SQLite·PostgreSQL 18 서비스 컨테이너(병렬·부하 시험 포함), 마이그레이션 누락 검사, 복구 시험, 프론트 형 검사·단위·UI), 비밀정보 검사 스크립트(`ops/ci/secret_scan.py`), API 응답 기본 `Cache-Control: private, no-store`, 첨부 캡션 검색(파일명은 원본 권한 대상이라 색인 제외), 동시 10명 부하 측정, 출시 절차서(`ops/runbooks/release.md`). 수정한 결함: 템플릿 버전 저장 중 ‘새 버전’ 재클릭 경쟁. **출시 판단: 아직 출시 준비 완료 아님** — 운영 결정 O-01·02·07·08·09·10·11·12·13, 검토 환경 인수 시험, PostgreSQL 운영 DB 복구 시험, 증빙 4장의 ‘부분’ 항목(AT-020·045·053·055·056)이 남았다. 형 검사는 프론트 TypeScript만 한다(백엔드 mypy 미도입).

## 7. P1 채택 후속 기능

### T16. 배합표 이관·입력 폼·불러오기 마법사

> **2026-10-19 범위 변경(A-18):** 원본은 XLSX/CSV 업로드가 아니라 프로젝트 배합표다. 기존 시트는 붙여넣기 이관(기능 명세 8.6), 새 배합은 입력 폼(8.7)으로 넣는다. 아래 시험에 AT-071·AT-072를 더한다. 원본 파일 대신 붙여넣은 원문 고정 사본이 출처다.

- **요구사항:** FR-021 · **선행:** T15, T22, T23
- **경로:** `backend/apps/imports/{models,table,insert,api}.py; frontend/src/features/formulation-table/`
- **인터페이스(구현):** `parse_table(text, fmt, project_code, number_column)`, `preview_paste`·`commit_paste`(붙여넣기), `get_table`·`add_column`·`set_unit`·`save_row`(입력 폼), `insert_table(actor, note_id, data, meta) -> NoteDraftView`(노트 삽입). 행 (+)는 T22 `issue_formulation`.
- **시험 파일:** `backend/tests/integration/test_formulation_table.py; backend/tests/security/test_import_visibility.py; frontend/tests/e2e/import-wizard.spec.ts`

- [x] 시험: 행·열 교집합과 전체 개수 일치; 앞자리 0·빈 값·단위 보존; 숨김 열 제외; 수식 캐시 없음 경고; 원본 권한 회수 시 commit 거부; 선택하지 않은 데이터 미공개; 재시도 표 중복 없음.
- [x] 구현: 고정 원본 버전·선택 스냅샷·공개 이벤트·대상 초안 버전 검사를 포함한 마법사를 구현한다. 최초 원본과 노트 내 수정본을 분리한다.
- [x] 검증: `cd backend && pytest tests/integration/test_formulation_table.py tests/security/test_import_visibility.py -q`
- [x] 커밋: `feat: add provenance-preserving table import`

> **T16 작업 기록 (2026-10-19, SQLite):** RED — 두 시험 파일 11건 실패·8건 오류 확인. GREEN — 19 passed, 전체 `pytest -q` 241 passed·6 skipped, `npm run test:e2e` 26 passed. 구현: 붙여넣기는 탭 구분 텍스트를 읽고(첫 행 = 열 이름), 형식과 맞는 값이 가장 많은 열을 번호 열로 제안한다. 비어 있지 않은 값이 모두 `숫자`·`숫자 (메모)`인 열은 숫자 열(`-`·빈 칸만 있는 열 포함), 아니면 글자 열. 숫자 열의 `-`·빈 칸 = 0, 괄호 안 = 비고(`LFP: 건조 30분`), 표시 정밀도(`3.600`) 보존. 붙여넣기 안 중복·기존 번호는 오류 행이며 `skip_error_rows` 없이는 아무것도 등록하지 않는다. 원문은 `TablePaste`(불변)에, 행 값은 `FormulationVersion.frozen_metadata.cells`(불변)에 고정하고 숫자 값은 `FormulationComponent`로도 남긴다. 열 목록·단위는 `Collection.table_columns`·`table_unit`. 입력 폼 행 저장은 새 버전을 만들고 `expected_version_no`가 다르면 409. 노트 삽입은 배합표 순서로 행·열 교집합만 표로 만들어 본문 끝에 붙이고(숫자 열 머리에 단위), `NoteTableInsert`에 출처를 남긴다. 초안 버전이 다르면 409, 같은 요청키는 1회, 원본 프로젝트 열람·대상 노트 수정 권한을 모두 검사. **AT-059·AT-060(수식·숨김·병합 셀)은 파일 업로드를 전제로 한 시험이라 A-18로 적용 대상이 아니다.** 붙여넣기는 시트 프로그램이 복사해 준 표시값만 받는다.

### T17. 추출 결과 확인·선택 삽입

- **요구사항:** FR-022 · **선행:** T16
- **경로:** `backend/apps/assets/processing.py`(위치 조각 `SEGMENTERS`); `backend/apps/imports/extraction_insert.py; frontend/src/features/extraction-preview/`
- **인터페이스:** 입력: ExtractionInsertInput. 출력: insert_extraction(actor: ActorContext, note_id: UUID, data: ExtractionInsertInput, meta: CommandMeta) -> NoteDraftView.
- **시험 파일:** `backend/tests/integration/test_extraction_insert.py; frontend/tests/e2e/extraction-preview.spec.ts`

- [x] 시험: 원본 페이지·시트·셀 위치 보존; 추출 실패 후 원본 유지; 확인하지 않은 값 자동 확정 없음; 지원하지 않는 형식에 성공 표시 없음; 원본 읽기·공개 권한 검사.
- [x] 구현: 승인된 파일 형식에 한해 추출 결과와 원문을 비교하고 선택한 부분만 노트에 삽입한다. 스캔 OCR·모든 표 완벽 복원은 포함하지 않는다.
- [x] 검증: `cd backend && pytest tests/integration/test_extraction_insert.py -q`
- [x] 커밋: `feat: add reviewed extraction insertion`

> **T17 작업 기록 (2026-10-19, SQLite):** RED — `tests/integration/test_extraction_insert.py` 실패 확인. GREEN — 8 passed, 전체 `pytest -q` 249 passed·6 skipped, `npm run test:e2e` 27 passed. 구현: 같은 원본 바이트·추출기 버전(`text-basic 1`)에서 위치가 붙은 조각을 다시 만든다 — TXT `n줄`, CSV `n행`(칸 목록, 표로 삽입), DOCX `문단 n`, PDF `n쪽 m줄`. XLSX·이미지는 ‘미지원’, 저장된 추출이 실패면 ‘실패’로 표시하고 조각·삽입이 없다(원본은 그대로). 대상은 이 노트에 첨부한 원본만이며 원본 열람 권한(`assets.read`)과 노트 수정 권한을 함께 검사한다. `confirmed: true` 없이는 넣지 않는다. 고른 조각은 원본 순서로 본문 끝에 넣고 마지막에 `출처: 파일명 vN · 위치들 (추출기 …)` 문단을 붙이며 `ExtractionInsert`(불변)에 기록한다. 초안 버전 확인(409)·요청키 1회. 출시 차단 시험의 ‘P1 미구현 경로’ 목록에서 구현된 불러오기·추출 삽입을 뺐다(범위 밖 차단은 유지).



### T18. 새 실험 복제·동일 실험 후속 기록

- **요구사항:** FR-023, FR-005 · **선행:** T15
- **경로:** `backend/apps/notes/copies.py; frontend/src/features/note-copy/`
- **인터페이스:** 입력: CopyNoteInput. 출력: copy_note(actor: ActorContext, source_note_id: UUID, data: CopyNoteInput, meta: CommandMeta) -> NoteDraftView.
- **시험 파일:** `backend/tests/integration/test_note_copy.py; frontend/tests/e2e/note-copy.spec.ts`

- [x] 시험: 복제는 새 노트 ID; 후속 기록은 같은 실험 참조 허용; 새 실험 번호는 재확인; 결과·서명·검토 상태 미승계; 파일·배합 공개 범위 검사.
- [x] 구현: 템플릿·목적·방법 등 재사용 항목 선택과 원본 노트 연결을 제공하되 새로운 실제 측정으로 자동 간주하지 않는다.
- [x] 검증: `cd backend && pytest tests/integration/test_note_copy.py -q`
- [x] 커밋: `feat: add safe note copy and follow-up flows`

> **T18 작업 기록 (2026-10-19, SQLite):** RED — `tests/integration/test_note_copy.py` 8건 실패 확인. GREEN — 8 passed, 전체 `pytest -q` 257 passed·6 skipped, `npm run test:e2e` 28 passed. 구현: `apps/notes/copies.py` `copy_note`. 기준 내용은 원본의 최신 확정본(없으면 최신 제출본) 스냅샷, 제출본이 없으면 본인·인계받은 초안. 고를 수 있는 항목은 제목·목적·본문·배합 설명·배합 연결·첨부이고 결과 요약·결과 상태·해석·서명·검토 상태는 항목 자체가 없다. 새 실험 복제는 실험번호 `UNSET`, 같은 실험 후속은 원본 실험을 `LINKED`(원본에 실험이 없으면 422). 연결 검증은 초안 저장과 같은 `_apply_changes`를 쓰고, 첨부는 원본 묶음 열람 권한을 확인한다. 새 노트는 `create_note`로 새 ID·번호를 받고 `Note.copied_from`·`copy_mode`에 출처를 남긴다. 작성 권한(`notes.create`)이 없으면 거부, 같은 요청키는 1회. 화면: 노트 이력 화면의 ‘이 노트를 바탕으로 새 노트 만들기’.

### T19. 간단한 그래프·집계

- **요구사항:** FR-024 · **선행:** T16
- **경로:** `backend/apps/analytics/{contracts,services,api}.py; frontend/src/features/analytics/`
- **인터페이스:** 입력: MeasurementQuery. 출력: aggregate_measurements(actor: ActorContext, query: MeasurementQuery) -> JSONValue.
- **시험 파일:** `backend/tests/integration/test_analytics.py; frontend/tests/e2e/analytics.spec.ts`

- [x] 시험: 동일 결과의 여러 노트 참조는 한 번 집계; 값이 같지만 실제 다른 측정은 구별; 단위·방법·조건 불일치 경고; 미측정을 0으로 집계하지 않음; 권한 있는 결과만 사용.
- [x] 구현: 원본 결과 ID 기준 표·간단한 선/점/막대 그래프를 제공한다. 자유 본문에서 AI로 측정값을 추정하지 않는다.
- [x] 검증: `cd backend && pytest tests/integration/test_analytics.py -q`
- [x] 커밋: `feat: add traceable measurement summaries`

> **T19 작업 기록 (2026-10-19, SQLite):** RED — 서비스 모듈을 빼고 실행해 5건 실패 확인(시험을 먼저 썼고 실패 실행은 구현 직후 되돌려 확인). GREEN — 5 passed, 전체 `pytest -q` 262 passed·6 skipped, `npm run test:e2e` 29 passed. 구현: `apps/analytics/services.py`. 집계 단위는 `MeasurementResult` 하나이며 현재 노트가 측정 결과를 직접 참조하는 모델은 없다. 같은 `origin_key`(같은 원본에서 온 결과)는 한 번만 센다. 값이 같아도 다른 결과는 따로 센다. `MEASURED`가 아닌 결과(미측정·한계 밖·무효)는 값으로 쓰지 않고 상태별 개수만 알린다. 단위별로 개수·최소·최대·평균을 따로 내고, 단위·방법·조건이 섞이면 `UNIT_MISMATCH`·`METHOD_MISMATCH`·`CONDITION_MISMATCH` 경고. 프로젝트 `notes.read`가 있어야 한다. 화면(SC-13): 프로젝트·측정 항목·단위·그래프 종류(점·선·막대) 선택, 그래프는 라이브러리 없이 SVG. 기본 단위는 결과가 가장 많은 단위. 출시 차단 시험의 P1 미구현 경로 목록은 이제 비었고 범위 밖 경로 차단만 남는다.

### T20. 알림 사용성 개선

- **요구사항:** FR-020 후속 개선 · **선행:** T15
- **경로:** `backend/apps/notifications/{services,preferences}.py; frontend/src/features/notifications/`
- **인터페이스:** 입력: NotificationPreferenceInput. 출력: mark_notification_read(actor: ActorContext, notification_id: UUID) -> MutationResult.
- **시험 파일:** `backend/tests/integration/test_notifications.py; frontend/tests/e2e/notifications.spec.ts`

- [x] 시험: 이미 처리된 검토와 중복 알림 구분; 접근권한이 사라진 노트의 제목 노출 없음; 읽음 상태 사용자별 분리.
- [x] 구현: 기본 검토함 이후 읽음·묶음·중복 방지 사용성을 개선한다. 이메일·메신저 연결은 자동 포함하지 않는다.
- [x] 검증: `cd backend && pytest tests/integration/test_notifications.py -q`
- [x] 커밋: `feat: refine in-app review notifications`

> **T20 작업 기록 (2026-10-19, SQLite):** RED — `tests/integration/test_notifications.py` 5건 실패 확인. GREEN — 5 passed, 전체 `pytest -q` 267 passed·6 skipped, `npm run test:e2e` 29 passed. 구현: 알림마다 `state`(검토 요청: 처리 필요·이미 처리됨·이전 버전, 결과 알림: 안내)와 `group`(노트 ID, 볼 수 없으면 `restricted`)을 붙인다. 권한이 사라진 노트는 제목·번호·상태(`UNKNOWN`)를 숨긴다. 같은 알림 한 번(기존 `dedup_key`), 읽음은 사용자별이며 `POST /notifications/read`(`ids` 없으면 전부)로 여러 건을 한 번에 처리하되 본인 알림만 바뀐다. 화면은 노트별 묶음·안 읽은 개수·‘이 묶음 읽음’·‘모두 읽음’. 이메일·메신저 연결은 없다. **후속(A-33):** 알림 설정을 추가했다 — `NotificationPreference`(사용자당 1행)에 끈 종류(승인·반려만)·처리된 요청 자동 읽음 표시·읽은 알림 숨김(7/30/90일)·노트별/시간순·메뉴 배지. `GET·PUT /notifications/preferences`, `GET /notifications/summary`. 시험 `tests/integration/test_notification_preferences.py`(8건, RED 8건 확인 후 GREEN), e2e `notifications.spec.ts`.

### T21. 기본 조회 공개·Author/Approver 역할

- **요구사항:** FR-003, FR-011, FR-017(A-20, A-28, A-29) · **선행:** T15
- [x] 시험: 새 사용자는 기본으로 모든 프로젝트 제출본·과거 버전 조회 가능; 관리자가 회수하면 즉시 거부; 남의 초안은 관리자 부여로도 열람 불가(공식 인계받은 담당자만 예외, AT-051 회귀); 원본 다운로드는 기본 공개 아님; 같은 프로젝트에서 작성 계열과 검토 권한 동시 부여 거부; 모바일에서 조회 누구나·승인은 지정 검토자만.
- [x] 구현: 기본 권한 묶음에 SYSTEM 범위 `notes.read` 추가, `notes.draft.read`의 ANY 범위 제거, Author·Approver 기본 묶음과 역할 충돌 검사 추가(D-24), 프로젝트 생성자 묶음 정리. 기본 거부 구조는 유지.
- [x] 커밋: `feat: default note visibility for signed-in users`

> **T21 작업 기록 (2026-10-19, SQLite):** RED — `tests/security/test_default_visibility.py` 6건 실패 확인. GREEN — `pytest -q` 200 passed·6 skipped, `npm run test:e2e` 23 passed. 구현: `notes.read`에 SYSTEM 범위 허용, 계정 발급·최초 관리자에게 기본 부여, 검색·로트 추적·프로젝트 목록이 SYSTEM 열람을 반영. `notes.draft.read`는 본인(SELF)만 부여 가능, 기존 ANY grant는 마이그레이션 0002에서 제거하고 기존 활성 사용자에게 기본 열람을 부여. 같은 프로젝트의 작성 계열+검토 동시 보유는 422. Approver에게 담당 인계 거부. 권한 화면에 ‘Author/Approver 묶음 적용’ 버튼. 프로젝트 생성자 묶음 = 관리 + Author. 기존 모바일 e2e는 검토자에게 작성 권한을 함께 주던 준비 단계를 역할 분리에 맞게 고쳤다. **T35(2026-11-10)로 기본 묶음·회수·겸임 금지는 없어졌다(A-52·A-53).**

### T22. 프로젝트 배합번호 형식·자동 발급

- **요구사항:** FR-026(A-22, A-26, A-27) · **선행:** T15
- [x] 시험: 형식 1·2·3 번호 생성·인식; 공백만 다른 번호 동일 취급; 실험번호 미입력 시 실험일 `T yymmdd`; 기존 번호+1·형식 불일치 시 1·임의 값 뒤 +1·사용 중 값 건너뜀; 동시 발급 중복 없음; 첫 발급 후 형식 변경 거부.
- [x] 구현: 프로젝트 설정에 형식 저장, 서버 원자적 다음 번호 발급(D-19, D-23).
- [x] 커밋: `feat: per-project formulation number formats`

> **T22 작업 기록 (2026-10-19, SQLite):** RED — `tests/integration/test_formulation_numbers.py` 12건 실패 확인. GREEN — 13 passed, 전체 `pytest -q` 213 passed·6 skipped, `npm run test:e2e` 24 passed. 구현: `Project.formulation_format`, 프로젝트 배합표 `Collection.is_formulation_table`(프로젝트당 1개), `Formulation.code_key`(공백 제거 유일)·`seq`(표 순서), `apps/catalog/numbering.py`(해석·표기·다음 일련번호·발급). 발급은 프로젝트 행 잠금 + 요청키로 1회 처리. 발급 권한은 프로젝트 `notes.create`(Author). 형식 1·2의 ‘이전 행’은 표 전체의 마지막 행, 형식 3은 같은 실험번호의 마지막 행. 직접 입력한 일련번호가 이미 쓰였으면 422. 프로젝트 생성·상세 화면에 형식 선택.

### T23. 본문 편집기(제목·목록·첨자·표)

- **요구사항:** FR-010(A-19), AT-056 표 부분 · **선행:** T15
- [x] 시험: 제목·목록·아래/위첨자·표 저장·복원; 기존 문단 본문 변환 무손실; 버전 비교·검색·내보내기가 새 구조를 읽음; 한국어 조합 입력 중 저장 확정 없음.
- [x] 구현: Tiptap 3.x MIT 패키지만 사용, 버전 고정(D-16). `body_schema_version` 올리고 변환 규칙 추가.
- [x] 커밋: `feat: structured rich-text body editor`

> **T23 작업 기록 (2026-10-19, SQLite):** RED — `tests/integration/test_note_body.py` 8건 실패 확인. GREEN — `pytest -q` 222 passed·6 skipped, `npm run test:e2e` 25 passed. 구현: 본문 스키마 v2 = Tiptap 문서 JSON. `apps/notes/body.py`가 허용 노드(문단·제목 1~3·목록·표·줄바꿈)와 표시(아래/위첨자)만 통과시키고, v1 문단 본문은 읽기·저장 때 v2로 바꾼다. 이미 제출된 v1 스냅샷은 그대로 두고 비교·검색·내보내기가 두 형식을 같은 텍스트 줄(제목 `##`, 목록 `- `, 표 `| a | b |`, 첨자 ₂·³)로 읽는다. 화면: `RichBody`(편집, `@tiptap/*` 3.32.0 고정, 굵게·기울임·링크 등 미사용) + `BodyView`(읽기 전용, HTML 문자열 주입 없음). 서식 버튼은 마우스로 눌러도 편집기 포커스를 유지한다. 부모 상태가 늦게 돌아와 입력 중 글자가 지워지던 문제를 ‘마지막으로 내보낸 값’ 비교로 막았다. 옛 탭 복구 기록의 문자열 본문도 변환한다.

### T24. 노트 URL·이미지·텍스트 복사

- **요구사항:** FR-025(A-21) · **선행:** T15, T23
- [x] 시험: URL은 여러 노트 복사; 이미지·텍스트 요청에 노트 2개 이상이면 거부; 권한 없는 노트 내용 미포함; 복사마다 감사기록; 모바일은 URL만.
- [x] 구현: 서버가 텍스트·이미지 내용을 권한 검사 후 생성, 브라우저 Clipboard API로 복사(D-20).
- [x] 커밋: `feat: single-note copy and multi-note link copy`

> **T24 작업 기록 (2026-10-19, SQLite):** RED — `tests/security/test_clipboard.py` 7건 실패 확인. GREEN — 7 passed, 전체 `pytest -q` 275 passed·6 skipped, `npm run test:e2e` 30 passed. 구현: `POST /notes/clipboard {note_ids, format: TEXT|IMAGE, revision_id?}`. `note_ids`가 정확히 1개가 아니면 422. 내용은 지정 개정본 또는 최신 확정·제출본(볼 수 없으면 본인·인계받은 초안)에서 서버가 만들고, 첨부는 파일 이름만 넣는다(볼 수 없는 원본 이름은 기존 가림 규칙). 복사할 때마다 `note.copied_out` 감사기록. 검토 전용(모바일) 세션은 서비스·미들웨어 모두에서 403(`MODE_RESTRICTED`). 이미지는 서버가 준 줄을 브라우저 캔버스로 PNG로 그려 `ClipboardItem`에 넣는다(추가 라이브러리 없음). 링크 복사는 서버 호출 없이 브라우저에서 여러 노트 URL을 줄바꿈으로 복사하며 모바일에서도 된다(링크는 권한을 주지 않음). 화면: 검색 결과 체크박스 + ‘선택한 노트 링크 복사’, 노트 이력 화면 ‘텍스트 복사’·‘이미지 복사’. **한계(D-20):** 화면 캡처·노트 하나씩 반복 복사는 막지 못하며 감사기록으로 추적만 한다. 같은 작업 중 T20의 일괄 읽음 경로가 모바일 허용 목록에 빠진 문제를 찾아 별도 커밋으로 고쳤다.

> **출시 차단 보강 (2026-10-20):** 증빙의 ‘부분’ 항목 중 코드로 메울 수 있는 것을 보강했다. AT-051 — `GET /projects/{id}/handover`(`list_handover`, 관리 권한·초안 내용 없음)와 프로젝트 상세 ‘담당 인계’ 화면. AT-055 — `ops/restore/test_upgrade.sh`(MVP 커밋 데이터의 마이그레이션·복원 호환, CI 포함 → A-105(2026-11-13)로 삭제, AT-055 폐지). AT-056 — T23으로 이미 충족, 증빙만 갱신. 운영 환경이 필요한 AT-045·053은 남는다.

### T27. 홈 런처·화면 계층

- **요구사항:** FR-027, FR-020(A-44, D-25), AT-082~AT-085 · **선행:** T14, T20
- [x] 시험: 사용자별 배치 저장·기본값·정규화(일부 순서만 보내면 나머지가 기본 순서로 뒤에 붙음)·알 수 없는 ID/중복/잘못된 본문 422·숨김이 `/me/capabilities`를 바꾸지 않음·감사기록 없음; 휴대폰(REVIEW_ONLY) GET 허용·PUT 403 `MODE_RESTRICTED`; 비로그인 403·`Idempotency-Key` 없으면 400. E2E: 홈 계층·권한별 타일, 최근 알림 패널, ‘모든 화면’ 팝오버 키보드·포커스, 아이콘 전용 상단 줄 접근성, 화면 설정 저장·복원(전체 레지스트리 ID로 PUT 200).
- [x] 구현: `accounts.HomeLayout`·`home_layout.py`(레지스트리·정규화)·`GET·PUT /me/home-layout`. 프론트 홈(`#/`), 하루 작성 `#/daily`로 이동, `TopBar`·`AllScreensPopover`·`IconButton`, 화면 설정 창, 알림 설정 공용 컴포넌트 추출, `HeaderMenu` 삭제.
- [x] 커밋: `feat: per-user home launcher layout api`, `feat: home launcher and icon-only top bar`, `feat: screen settings dialog for home icons and notifications`, `docs: record home launcher decisions (A-44, FR-027, T27)`

> **T27 작업 기록 (2026-10-29, SQLite):** 백엔드 `pytest -q` 330 passed·6 skipped, 프론트 typecheck 오류 없음·lint 오류 0, `npm run test:e2e` 54 passed. 하루 작성 주소가 `#/`에서 `#/daily`로 바뀌어 e2e의 메뉴 이동 도우미를 `openScreen`으로 바꾸고 `header-menu.spec.ts`를 `home-launcher.spec.ts`로 대체했다. 설계: [홈 런처 설계](../design/home-launcher-spec.md).

### T28~T35. 손그림 기획안 반영 (설계 제안, 2026-11-09)

- **요구사항:** FR-028~FR-032, A-49~A-56 · **세부 계획:** [기획안 구현 계획](sketch-pages-plan.md)
- **순서:** T35 권한 최소화 → T28 측정 항목·템플릿 → T29 배합 페이지 → T30 실험 페이지 → T31 실험 결과 표 → T32 보고서 → T33 측정 결과 비교 → T34 탭·좌우 분할·칸별 확대축소·배합 드롭
- 각 T는 실패하는 시험 → 최소 구현 → 회귀 → 기능 단위 커밋. AT는 각 T 착수 때 추가하고 추적표를 같은 변경에서 갱신한다. T35(2026-11-10)·T28·T29·T30·T31·T32·T33·T34(2026-11-11)·T36·T37(2026-11-13)을 구현했다.
- **A-105(2026-11-13):** 아래 각 T의 검증 줄과 작업 기록에 나오는 `bash ops/restore/test_upgrade.sh`(구버전 데이터 호환 시험)는 삭제됐다. 기록은 당시 그대로 두고, 이후 검증에서는 빼고 실행한다.

#### T35. 권한 최소화

- **요구사항:** FR-003·FR-002·FR-009·FR-010·FR-013·FR-017·FR-027 공통(A-52~A-55, O-19 임시 기준), AT-086~AT-093 · **선행:** T27 · **설계:** [T35 권한 최소화 명세](../design/t35-minimal-permissions-spec.md)
- **경로:** `backend/apps/authorization/{policy,services,api}.py`, `backend/apps/authorization/migrations/0004_roles.py`, 명세 4장의 호출부(accounts·assets·catalog·templates·projects·notes·exports·operations), `backend/tests/**`; `frontend/src/main.tsx`, `features/home/registry.ts`, `features/permissions/PermissionsPage.tsx`, `features/projects/ProjectsPage.tsx`, `features/assets/AssetsPanel.tsx`, `features/exports/ExportPanel.tsx`, `frontend/tests/e2e/**`
- **인터페이스:** `authorize(actor, action, target, owner_id=None)` 서명 유지(내부는 역할 규칙표). `GET /me/capabilities → {policy_version, authz_epoch, roles}`, `GET /roles`, `PUT /users/{id}/roles`. 삭제: `/users/{id}/permission-grants`, `/permissions/preview`, `/projects/{id}/members`.
- [ ] 시험: 전원 열람(원본·변경 이력 포함); 남의 초안은 누구도 못 봄; 비Author 작성 거부·Author의 남의 노트 수정/제출/정정 거부; Approver 시스템 전체 승인·자기 승인 금지·겸임 허용; 누구나 프로젝트 생성(역할 없음, A-57), 정보 수정은 생성자/Manager, 보관은 Manager; Manager 전용·마지막 Manager 보호·사유·epoch·감사기록; 삭제 끝점 404·`ARCHIVE` 422·REVIEW_ONLY 유지·마이그레이션 이관; 만든 사람만 수정·배합표는 Author·런처 흐림.
- [ ] 구현: 역할 3종 행(`PermissionGrant` 재사용)·규칙표·역할 관리 API·마이그레이션(되돌림 불가)·호출부 46곳·프론트 역할 모델·권한 화면·런처 흐림 규칙·‘권한 없음’ 안내 삭제.
- [ ] 검증: `(cd backend && pytest -q) && bash ops/restore/test_upgrade.sh && (cd frontend && npm run typecheck && npm run lint && npm run test:e2e)`
- [ ] 커밋: `feat: role-based minimal permissions (T35, A-52~A-55)`

> **T35 작업 기록 (2026-11-10):** 시험 결과(SQLite): 백엔드 `pytest -q` 331 passed·6 skipped(기준선 333에서 옛 권한 시험 삭제·뒤집기 후 새 시험 추가), `makemigrations --check` 변경 없음, `ops/restore/test_upgrade.sh` 통과, 프론트 typecheck 통과·lint 오류 0, `npm run test:e2e` 64 passed. `ELN_TEST_PG=1`은 이 PC에서 pg_ctl 시작 시간 초과로 돌리지 못했다. 보안 검토 지적 5건과 코드 리뷰 지적은 같은 변경에서 반영했다([명세](../design/t35-minimal-permissions-spec.md) 10장). 문서는 명세 8장대로 같은 날 갱신했다(API·권한 §2·§4·§6, 아키텍처 §6, 데이터 모델 §3·§4.1·§8, 홈 런처 설계 §4, 추적표, AT-086~AT-093, 결정 기록 D-26~D-30·O-23~O-25, CHANGELOG, CLAUDE.md 규칙 7).

#### T28. 측정 항목 마스터·측정 템플릿

- **요구사항:** FR-028(A-50 "결과 열은 측정 템플릿 항목", A-56 "원료·템플릿은 연구실 공통 하나"), NFR-008(구버전 `metric_name` 이관 호환), AT-095~AT-098 · **선행:** T35 · **설계:** [T28 측정 항목 명세](../design/t28-measurement-items-spec.md)(구현 모델 D-33, 임시 기준 O-26, 구현 편차 11장)
- **경로(백엔드):** 새 앱 `backend/apps/measurements/{__init__,models,services,api}.py`·`migrations/0001_initial.py`; `backend/apps/catalog/migrations/0004_measurement_item_fk.py`(FK 추가 + `metric_name` 이관); `backend/apps/catalog/models.py`(`MeasurementResult.item`), `backend/apps/catalog/services.py`(`record_measurement` 자동 연결·`list_samples` `item_id`); `backend/apps/core/validation.py`(`norm_key`); `backend/apps/authorization/policy.py`(`measurements.manage`, `POLICY_VERSION = "2026-11-11.2"`); `backend/config/{settings,urls}.py`; `ops/restore/test_upgrade.sh`(미연결 결과 0건 확인). **경로(프론트):** `frontend/src/features/measurements/{api.ts,MeasurementTemplatesPanel.tsx,ItemPicker.tsx}`, `frontend/src/features/templates/TemplatesPage.tsx`(패널 삽입), `frontend/src/main.tsx`.
- **인터페이스:** `norm_key(value) -> str`(NFKC → 소문자 → 공백 제거); `authorize(actor, "measurements.manage", SYSTEM, owner_id)`(`owner_id=None`은 생성, 그 밖은 `created_by`). 끝점 `GET·POST /measurement-items`, `PATCH /measurement-items/{id}`, `GET·POST /measurement-templates`, `GET /measurement-templates/{id}`, `POST /measurement-templates/{id}/versions`·`/retire`(계약은 명세 5장·API 문서 §4). `POST /measurement-results` 요청·응답 불변, `item` 자동 연결.
- **시험 파일:** `backend/tests/integration/test_measurement_items.py`(AT-095·AT-097), `backend/tests/integration/test_measurement_templates.py`(AT-096), `backend/tests/security/test_measurements_permissions.py`(AT-095 권한), `frontend/tests/e2e/measurement-templates.spec.ts`(AT-098)
- [x] 시험: 정규화 키 중복 422·`q` 접두 검색; NUMBER/GRADE 검증; 만든 사람만 PATCH·이관 항목은 Author 누구나; Approver·REVIEW_ONLY 열람만; 요청키 재생·불일치 409; 템플릿 버전 순서·불변·사용 중지 409·멱등; `catalog/0004` 이관(항목 2개, 재실행 멱등)과 `record_measurement` 자동 연결·`list_samples` `item_id`; e2e 항목 생성 → 중복 안내 → 템플릿 버전 1·2 → 사용 중지.
- [x] 구현: 모델 3개·마이그레이션 2개·서비스·API·규칙표 action·`norm_key`·`record_measurement` 한 줄·템플릿 화면의 "측정 템플릿" 영역·항목 자동완성(`ItemPicker`). 런처 타일 추가 없음.
- [ ] 검증: `(cd backend && .venv/Scripts/python -m pytest -q) && bash ops/restore/test_upgrade.sh && (cd frontend && npm run typecheck && npm run lint && npm run test:e2e)`
- [ ] 커밋: `feat: measurement item master and templates (T28, FR-028)`

> **T28 작업 기록 (2026-11-11):** 시험 결과(SQLite): 백엔드 `pytest -q` 350 passed·6 skipped, `makemigrations --check` 변경 없음, `ops/restore/test_upgrade.sh` 통과, 프론트 typecheck 통과·lint 오류 0, `npm run test:e2e` 66 passed. `ELN_TEST_PG=1` 미실행. 코드 리뷰 지적(중복 제출 방지, 긴 정규화 키 422, `include_inactive` 판정, N+1, 자동완성 응답 경쟁, 제안 목록 접근성, 감사 전·후 분리)은 같은 변경에서 반영 — 백엔드 `pytest -q` 건수(기준선 331 passed·6 skipped 대비), `makemigrations --check`, `ops/restore/test_upgrade.sh`, 프론트 typecheck·lint·`npm run test:e2e` 건수, `ELN_TEST_PG=1` 실행 여부(T35와 같이 이 PC에서 못 돌리면 그렇게 적는다)를 채운다. 커밋: (기입). 명세와 달리 구현한 점 두 가지 — 항목 생성의 중복 키 검사를 `run_once` 안에서 수행해 같은 요청키·같은 본문 재전송은 422가 아니라 첫 결과를 재생하고, 감사기록 `measurement_item.updated`의 전·후 요약(`필드:전→후`)을 `before_ref`에 저장 — 는 [명세 11장](../design/t28-measurement-items-spec.md)에 적었다. 문서는 명세 8장대로 같은 날 갱신했다(데이터 모델 §2·§4.2·§5.1·§11·§12, API·권한 §2·§4·§6·§9, 아키텍처 §3·§4, 결정 기록 D-33·O-26·A-50 비고, 기획안 계획 §2·§4·§5, 추적표, AT-095~AT-098, PRD FR-028, CHANGELOG, CLAUDE.md 첫 단락).

#### T29. 배합 페이지 보강

- **요구사항:** FR-029(A-49 번호 분리·형식 3 신규 선택 금지, A-63 `약어-일련번호`, A-52·A-57·A-61 권한, A-58 퇴사자 자료), FR-026·FR-021·FR-009, NFR-008(기존 단일 배합표 호환), AT-099~AT-103 · **선행:** T28 · **설계:** [T29 배합 페이지 명세](../design/t29-formulation-page-spec.md)(구현 모델 D-34, 임시 기준 O-27~O-30, 구현 편차 10장)
- **경로(백엔드):** `backend/apps/catalog/{models,numbering,services,api}.py`, `backend/apps/catalog/migrations/0005_formulation_tables.py`(제약 삭제 + `table_role`·`table_position`), `backend/apps/imports/{table,api,insert}.py`(표 목록·생성, 표 단위 열·단위·행·붙여넣기, `issue_formulation`, `save_row` 소유자 검사, 기본 표 선택), `backend/apps/projects/services.py`(`validate_format`·`formulation_format_stored`), `backend/apps/authorization/policy.py`(`_collection_rule`, `POLICY_VERSION = "2026-11-11.3"`), `ops/restore/test_upgrade.sh`(0005 확인 줄) · **(프론트):** `frontend/src/features/formulation-table/{api.ts,FormulationTablePage.tsx,MaterialCombobox.tsx}`, `frontend/src/features/projects/{api.ts,ProjectsPage.tsx}`, `frontend/src/main.tsx`
- **인터페이스:** `validate_format(fmt, choosing=True)`, `issue_format(project)`, `formulation_owner(f) = creator_of("formulation.registered") or creator_of("formulation.issued")`. 끝점 `GET·POST /projects/{id}/formulation-tables`, `GET /formulation-tables/{tid}`, `POST /formulation-tables/{tid}/columns·rows·paste-preview·pastes`, `PUT /formulation-tables/{tid}/unit`, `GET /materials?q=`. `/projects/{id}/formulation-table/*`는 기본 표 별칭(쓰기는 표 ID·프로젝트 ID 모두 받음). 계약은 명세 5장·API 문서 §6
- **시험 파일:** `backend/tests/integration/test_formulation_numbers.py`(AT-099), `backend/tests/integration/test_formulation_tables.py`(AT-100~AT-102), `backend/tests/integration/test_formulation_table.py`(기존 시험 갱신), `backend/tests/security/test_formulation_permissions.py`(AT-102 권한), `frontend/tests/e2e/formulation-page.spec.ts`(AT-103), `import-wizard.spec.ts` 회귀
- [x] 시험: `PROJECT_SERIAL` 해석·생성, 형식 없음·형식 3 프로젝트의 발급, 형식 3 선택 422; 배합표 여러 개·프로젝트 범위 번호·동시 발급·기본 표; 원료 검색(별칭·공백)·원료 열·`FormulationComponent.material`; 빈 행 저장·복사·요청키 재생; 만든 사람만 수정(번호만 있는 행은 발급자, 붙여넣기는 붙여넣은 사람), Approver·REVIEW_ONLY·비로그인 거부; e2e 표 추가 → 원료 열 → 빈 행 → 복사 → 두 번째 표 번호 이어짐.
- [x] 구현: `Collection` 필드 2개·제약 삭제·마이그레이션, 번호 형식 `PROJECT_SERIAL`·프로젝트 범위 발급, 표 단위 끝점, 원료 검색 뷰, 규칙표 1줄, 표 전환기·원료 콤보박스·마지막 빈 행·복사 버튼·형식 선택지.
- [ ] 검증: `(cd backend && .venv/Scripts/python -m pytest -q && .venv/Scripts/python manage.py makemigrations --check) && bash ops/restore/test_upgrade.sh && (cd frontend && npm run typecheck && npm run lint && npm run test:e2e)`
- [ ] 커밋: `feat: formulation page with multiple tables, material columns and row copy (T29, FR-029)`

> **T29 작업 기록 (2026-11-11):** 시험 결과(SQLite): 백엔드 pytest 377 passed·7 skipped(배합표 약어·표 소유자·표 복사 결정 A-65~A-67 반영 후), makemigrations --check 변경 없음, test_upgrade.sh 통과, 프론트 typecheck 통과·lint 오류 0. `npm run test:e2e` 67 passed. `ELN_TEST_PG=1` 미실행(두 스레드 동시 발급 시험은 PG 전용이라 skip). 코드 리뷰 지적(옛 등록 경로의 프로젝트 범위 번호 중복, 응답 순서, 한글 조합 중 Enter, 남의 행 저장 버튼, 콤보박스 blur)은 같은 변경에서 반영. 명세와 달리 구현한 점 — 배합 소유자를 첫 버전 `created_by`(D-26) 대신 감사기록 행위자 `creator_of`로 판정(번호만 있는 행도 발급자만), 붙여넣기 행마다 `formulation.registered`, `issue_formulation`을 `imports/table.py`로 이동, 쓰기 끝점이 표 ID·프로젝트 ID 모두 받음, 행 발급 응답에 호환용 `id`, 프로젝트 응답에 `formulation_format_stored`, 빈 행은 행 밖 blur·Enter에서 저장(AT-103은 Tab 두 번), 별칭 검색은 e2e 밖 — 는 [명세 10장](../design/t29-formulation-page-spec.md)에 적었다. 문서는 명세 8장대로 같은 날 갱신했다(결정 기록 D-34·O-27~O-30·A-18·A-27·A-49·A-63·D-23·D-26 비고, 데이터 모델 §3·§4, API·권한 §2·§6·§9, 아키텍처 모듈 표, T35 명세 §3, 기능 명세 SC-12·8.8, 기획안 계획 §2·§4·§6, 추적표, AT-099~AT-103, PRD FR-029, CHANGELOG, CLAUDE.md 첫 단락).

#### T30. 실험 페이지

- **요구사항:** FR-030(A-50 실험 페이지·배합 칸·차시, A-63 실험번호, A-69 초안 열람, A-70 로트 없음, A-72~A-77), FR-029(배합 연결)·FR-010(첨부)·FR-032(권한), NFR-008(옛 실험·차시 이관), AT-104~AT-110 · **선행:** T29 · **설계:** [T30 실험 페이지 명세](../design/t30-experiment-page-spec.md)(구현 모델 D-36, O-31~O-36 → A-72~A-77, 구현 편차 13장)
- **경로(백엔드):** 새 파일 `backend/apps/catalog/experiments.py`(실험 서비스·`parse_entries`·`visible`), `backend/apps/catalog/{models,services,api}.py`, `backend/apps/catalog/migrations/0006_experiment_page.py`, `backend/apps/assets/services.py`(`hidden_versions`)·`audit/queries.py`·`exports/packager.py`(초안 첨부 숨김), `backend/apps/analytics/services.py`·`search/services.py`(초안 제외), `backend/apps/notes/{services,submission}.py`(대표 실험 가시성·제출 검사), `backend/apps/operations/backup.py`(옛 백업 `registration_status`), `ops/restore/test_upgrade.sh`(0006 확인) · **(프론트):** 새 폴더 `frontend/src/features/experiments/`(`api.ts`, `ExperimentsPanel.tsx`, `ExperimentDetailPage.tsx`, `FormulationEntry.tsx`, `FormulationPicker.tsx`, `ExperimentCombobox.tsx`, `AttachmentsArea.tsx`), `features/catalog/CatalogPage.tsx`, `features/nav/TopBar.tsx`, `main.tsx`
- **인터페이스:** `visible(actor)`, `readable(actor, eid)`·`writable(actor, eid)`(새 action 없음 — `notes.read`/`notes.draft.read`/`catalog.manage` owner=`created_by`), `parse_entries(text)`. 끝점 `GET·POST /experiments`, `GET·PATCH /experiments/{eid}`, `POST …/submit`·`/discard`·`/load-from`·`/formulation-links`·`/attachment-uploads`·`/attachments`, `PUT …/slots`, `DELETE …/runs/{rid}`·`/attachments/{aid}`, `GET /projects/{pid}/formulations`(계약은 명세 6장·13장, API 문서 §6). `POST /executions`·`/samples`·`/measurement-results` 계약 유지
- **시험 파일:** `backend/tests/integration/test_experiments.py`(AT-104·AT-106·AT-108), `backend/tests/integration/test_experiment_links.py`(AT-107), `backend/tests/security/test_experiment_permissions.py`(AT-105), 기존 시험의 `POST /experiments` 본문·기대 번호 갱신, `frontend/tests/e2e/experiment-page.spec.ts`(AT-109·AT-110), `catalog`·`search`·`analytics` spec 회귀
- [x] 시험: 실험번호 자동 발급·동시 발급·`code` 422; 남의 초안 404(목록·검색·시료·분석·로트 추적·노트 연결·첨부 원본)·제출 뒤 전원 열람·만든 사람만 쓰기·초안 폐기; 필드·칸·불러오기·감사기록(해시·길이); 번호 입력 문법·부분 저장·고정 버전·차시 삭제 뒤 번호 미재사용; 첨부 업로드·형식·용량·연결 삭제 뒤 원본 보존; e2e 새 실험 → 번호 입력 → 칸 2개 → 첨부 → 불러오기, 공개 범위·키보드 집어 놓기.
- [x] 구현: 모델 필드·새 모델 2개·마이그레이션(옛 행 `SUBMITTED`, 옛 차시 배합 `s1`), 실험 서비스·끝점·가드, 초안 첨부 숨김, 실험 목록 패널(`실험·원료` 화면)·상세 화면. 런처 타일 추가 없음(A-76).
- [ ] 검증: `(cd backend && .venv/Scripts/python -m pytest -q && .venv/Scripts/python manage.py makemigrations --check) && bash ops/restore/test_upgrade.sh && (cd frontend && npm run typecheck && npm run lint && npm run test:e2e)`
- [ ] 커밋: `feat: experiment page with slots, runs, formulation links and attachments (T30, FR-030)`

> **T30 작업 기록 (2026-11-11):** 시험 결과(SQLite): 백엔드 `pytest -q` 411 passed·9 skipped, `makemigrations --check` 변경 없음, `ops/restore/test_upgrade.sh` 통과(옛 실험·차시 시드와 복원 경로 확인 포함), 프론트 typecheck·lint 오류 0, `npm run test:e2e` 69 passed. 보안 검토(초안 첨부 우회 2건·감사기록 노출 1건 등)와 코드 리뷰 지적은 같은 변경에서 반영. 복원 뒤 PostgreSQL 키 순서 재설정 누락(기존 문제)도 함께 고침. `ELN_TEST_PG=1`로 새 시험을 돌려 통과. 명세와 달리 구현한 점 — `Experiment.run_seq`(차시 번호 미재사용), `experiment_status`에 `VOID`, 초안 폐기 끝점 `POST /experiments/{eid}/discard`, 초안 첨부 숨김을 `assets/services.py` `hidden_versions` 한 곳에(버전 단위), 옛 백업 `registration_status` 변환, 옛 `POST /executions`는 첫 칸(`slots[0]`), 번호 구분자는 NFKC 뒤(전각 쉼표 동작), `test_upgrade.sh`가 옛 실험·차시 2개를 심어 확인 — 는 [명세 13장](../design/t30-experiment-page-spec.md)에 적었다. 결정 O-31~O-36은 A-72~A-77로 확정. 문서는 명세 11장대로 같은 날 갱신했다(결정 기록 D-36·O-31~O-36·A-72~A-77·A-49·A-50·A-52·A-63·A-69·A-70 비고, 데이터 모델 §4, API·권한 §2·§6, 아키텍처 모듈 표, T35 명세 §3.2, 홈 런처 설계 §4, 기능 명세 SC-15, 기획안 계획 §2·§4·§5·§6·§8.1, 추적표, AT-104~AT-110, PRD FR-030, CHANGELOG, CLAUDE.md 첫 단락).

#### T31. 실험 결과 표

- **요구사항:** FR-030(A-50 결과 표, A-79~A-81), FR-028(A-64 TEXT·`item` NOT NULL), FR-024(분석 호환)·FR-032(공개 범위), NFR-008(`item` NULL 보정·옛 백업 복원), AT-111~AT-116 · **선행:** T28·T30 · **설계:** [T31 실험 결과 표 명세](../design/t31-experiment-results-spec.md)(구현 모델 D-37, 초안 O-37~O-39 → A-79~A-81, 구현 편차 12장)
- **경로(백엔드):** 새 파일 `backend/apps/catalog/results.py`(결과 표 서비스·`interpret`·`is_table_sample`), `backend/apps/catalog/migrations/0007_result_table.py`, `backend/apps/measurements/migrations/0002_item_kind_text.py`, `backend/apps/catalog/{models,experiments,services,api}.py`, `backend/apps/measurements/{models,services}.py`, `backend/apps/analytics/services.py`(글자 값 요약 제외), `backend/apps/operations/backup.py`(`_upgrade_legacy_measurements`), `ops/restore/test_upgrade.sh`(미연결 결과 시드·2B 확인) · **(프론트):** 새 파일 `frontend/src/features/experiments/ResultTable.tsx`, `features/experiments/{api.ts,ExperimentDetailPage.tsx}`, `features/measurements/{api.ts,ItemPicker.tsx,MeasurementTemplatesPanel.tsx}`
- **인터페이스:** `interpret(kind, grade_options, raw) -> (status, decimal)`, `is_table_sample(sample)`. 끝점 `PUT /experiments/{eid}/result-columns`, `POST /experiments/{eid}/results`, `GET /experiments/{eid}`의 `result_table`(계약은 명세 5장·12장, API 문서 §6). 새 action 없음(T30 `readable`/`writable`)
- **시험 파일:** `backend/tests/integration/test_experiment_results.py`(AT-111~AT-113), `backend/tests/security/test_experiment_results_permissions.py`(AT-114), `backend/tests/integration/test_experiment_links.py`(AT-116, AT-107 문구), `backend/tests/integration/test_measurement_items.py`(AT-111 TEXT), `test_analytics.py`·`test_catalog.py`·`security/test_experiment_permissions.py` 갱신, `frontend/tests/e2e/experiment-results.spec.ts`(AT-115), `analytics.spec.ts` 갱신
- [x] 시험: TEXT 항목·새 CHECK·`item` NOT NULL·0007 backfill 멱등; 열 바꾸기(템플릿 버전 고정·추가 항목·40열·값 있는 열 빼기 422·불러오기·복사); 셀 해석(숫자·한계 표기·글자·큰 수·반올림)·저장·비우기·원자성·요청키·감사기록; 옛 끝점 가드·항목 없는 이름 422; 분석이 글자 값 제외; 공개 범위; 값 있는 차시의 배합 교체·삭제(A-80); e2e 템플릿 선택 → 열 추가 → 셀 입력 → 열 빼기 → 차시 삭제 확인.
- [x] 구현: 모델 필드·`Sample.is_table`·마이그레이션 2개, 결과 표 서비스·끝점 2개·`result_table`, T30 409 해제, 옛 끝점 가드, 분석 2줄, 복원 보정, `ResultTable` 화면·차시 삭제 확인.
- [ ] 검증: `(cd backend && .venv/Scripts/python -m pytest -q && .venv/Scripts/python manage.py makemigrations --check) && bash ops/restore/test_upgrade.sh && (cd frontend && npm run typecheck && npm run lint && npm run test:e2e)`
- [ ] 커밋: `feat: experiment result table with text items and free-form cells (T31, FR-030)`

> **T31 작업 기록 (2026-11-11):** 시험 결과(SQLite): 백엔드 `pytest -q` 434 passed·9 skipped, `makemigrations --check` 변경 없음, `ops/restore/test_upgrade.sh` 통과(미연결 결과 시드의 2A·2B 확인 포함). `ELN_TEST_PG=1`은 관련 시험 파일 8개만 돌려 72 passed(전체는 미실행). e2e: experiment-results.spec.ts 통과(단독 실행), 전체 e2e 70 passed. 명세와 달리 구현한 점 — 표용 시료를 코드 대신 `Sample.is_table`로 식별(코드 `R{n}`, 충돌 시 `R{n}-T`…), 옛 `POST /measurement-results`는 항목이 없으면 422(자동 생성 없음, 보안 리뷰), 숫자 해석 한도(10^17·소수 10자리·밑줄/쉼표는 글자·`≦` `≧`), `extra_item_ids` 40개 초과 선검사, 불러오기·복사의 사용 중지 열 제외와 `columns_dropped`, PostgreSQL `SET CONSTRAINTS ALL IMMEDIATE`·복원 보정 키 통일, 마이그레이션 되돌림 불가 조건, 셀 저장 실패 재전송·한글 조합 Enter 무시 등 화면 세부, 삭제된 항목 열 표시 — 는 [명세 12장](../design/t31-experiment-results-spec.md)에 적었다. 결정 O-37~O-39(명세 초안)는 A-79~A-81로 확정. 문서는 명세 10장대로 같은 날 갱신했다(결정 기록 A-79~A-81·D-37·A-50·A-64·A-70·A-72·D-33·D-36 비고, 데이터 모델 §4·§5.1, API·권한 §4·§6·§9, 아키텍처 모듈 표, T28·T30 명세, 기능 명세 SC-15·8.9, 기획안 계획 §2·§4·§5, 추적표, AT-111~AT-116·AT-107·AT-068·AT-069, PRD FR-028·FR-030, CHANGELOG, CLAUDE.md 첫 단락).

#### T32. 보고서 페이지

- **요구사항:** FR-031(A-51 보고서, A-71 발췌 사본, A-83~A-86), FR-005(번호·이니셜), FR-007(A-56 대체), FR-011(제출 검사), FR-013(목록·검색), FR-023(복제 항목), FR-032(공개 범위, A-69), NFR-008(`notes/0005`·옛 백업 복원), AT-117~AT-124 · **선행:** T30·T31 · **설계:** [T32 보고서 페이지 명세](../design/t32-report-page-spec.md)(구현 모델 D-38, 초안 O-40~O-43 → A-83~A-86, 남은 결정 O-44~O-46, 구현 편차 12장)
- **경로(백엔드):** `backend/apps/accounts/{models,services,api}.py` + `migrations/0005_user_initials.py`, `backend/apps/notes/{models,services,submission,copies,clipboard,diff,contracts,api}.py` + 새 파일 `notes/excerpts.py`·`migrations/0005_report.py`, `backend/apps/exports/{models,services,packager}.py` + `migrations/0002_export_project_null.py`, `backend/apps/{reviews,comments}/services.py`, `reviews/api.py`(`GET /reviewers`), `audit/queries.py`, `search/indexing.py`, `operations/backup.py`(`_upgrade_legacy_notes`), `operations/management/commands/seed_synthetic.py`, `ops/restore/test_upgrade.sh` · **(프론트):** `frontend/src/features/daily-notes/{NoteCard.tsx,api.ts}`(삭제 `DailyWorkspace.tsx`·`cardStore.ts`), 보고서 목록·편집·발췌 창·포함한 실험 화면, `features/{home/registry.ts,nav/TopBar.tsx,history/NoteHistoryPage.tsx,reviews/*,projects/ProjectsPage.tsx,permissions/PermissionsPage.tsx,formulation-table/ImportDialog.tsx,experiments/ExperimentCombobox.tsx,body/RichBody.tsx}`, `main.tsx`
- **인터페이스:** `report_name(title, revision_no)`, `excerpts.build_blocks(view, parts, run_nos, at, actor_name)`. 끝점 `POST /notes`(프로젝트 없음), `GET /notes?scope&q&author_id&date_from&date_to`, `POST /notes/{nid}/excerpts`, `DELETE /notes/{nid}/experiments/{eid}`, `GET /notes/handover`, `GET /reviewers`, `PATCH /users/{uid}`(이니셜), `POST /users`의 `initials`(계약은 명세 5장·12장, API 문서 §4·§5). 새 action 없음, 정책 버전 그대로
- **시험 파일:** 새 파일 `backend/tests/integration/test_reports.py`(AT-117~AT-120·AT-122·AT-124), `backend/tests/security/test_report_permissions.py`(AT-121), 기존 백엔드 시험 다수(번호·프로젝트·대표 실험 단정, 시험 사용자 이니셜), e2e 다수(`helpers.newReport`, `daily-notes.spec.ts` 삭제, `permissions.spec.ts` 이니셜) — 보고서 e2e(AT-123)
- [x] 시험: 이관·멱등·중복 번호 멈춤; 번호 발급(이니셜·날짜·동시·건너뛰기·이니셜 없음 422·이니셜 변경 뒤 옛 번호 불변); 발췌(블록·제출된 실험만·`insert_at`·고친 뒤 저장·같은 실험 두 번·첨부·크기·버전·요청키)·빼기; 제출 검사·스냅샷 `schema 2`·`제목_V{n}`·복사·비교(`schema 1`·`2`); 공개 범위·REVIEW_ONLY·감사 조회 숨김; 목록 찾기·검색·내보내기·인계; 이니셜 형식·중복·비활성 포함·동시 입력.
- [x] 구현: 모델·마이그레이션 3개, 번호 발급·이니셜 끝점, 발췌·빼기·목록·인계 끝점, 제출 검사·스냅샷·이름, 프로젝트 없는 노트가 지나는 검토·의견·검색·내보내기·감사·복원 경로, 보고서 목록·편집 화면·발췌 창, 사용자·권한 화면 이니셜 칸, 프로젝트 화면 인계 영역.
- [ ] 검증: `(cd backend && .venv/Scripts/python -m pytest -q && .venv/Scripts/python manage.py makemigrations --check) && bash ops/restore/test_upgrade.sh && (cd frontend && npm run typecheck && npm run lint && npm run test:e2e)`
- [ ] 커밋: `feat: report page with initials numbering and experiment excerpts (T32, FR-031)`

> **T32 작업 기록 (2026-11-11):** 시험 결과(SQLite): 백엔드 `pytest -q` 475 passed·9 skipped, `makemigrations --check` 변경 없음, `ops/restore/test_upgrade.sh` 통과(대표 실험 `LINKED`·`NONE` 시드의 2A·2B 확인 포함). `ELN_TEST_PG=1`은 구현 1차(리뷰 수정 전) 전체 478 passed, 리뷰 수정 뒤에는 관련 시험 파일 4개만 돌려 67 passed(수정 뒤 PG 전체는 미실행). e2e: 73 passed(전체). 명세와 달리 구현한 점 — `PATCH /users/{uid}` 사유는 본문 `reason`, 검토자 후보 새 경로 `GET /reviewers`, `has_my_draft`는 현재 담당자일 때만, 목록 정렬 기준과 큰 열 미적재, 프로젝트 없는 보고서의 프로젝트 상태 검사 생략, `ExportJob.project_id` NULL 허용(`exports/0002`), 감사 조회의 프로젝트별 한계와 미제출 보고서 이벤트 숨김(보안 리뷰), 발췌 `insert_at` 범위 처리·노트 잠금·요청키 재전송, 목록 `q`·날짜 한도와 이니셜 동시 입력 422, 개정본 비교의 `schema 1`·`2` 정규화, 첫 계정 이니셜 절차, 화면 구성(타일 `보고서`, `#/reports/{id}`, `DailyWorkspace`·`cardStore` 삭제, 배합표 불러오기 창의 프로젝트 선택, 프로젝트 없는 보고서 인계 영역) — 는 [명세 12장](../design/t32-report-page-spec.md)에 적었다. 결정 O-40~O-43(명세 초안)은 A-83~A-86으로 확정, 새 O-44~O-46은 임시 기준으로 구현. 문서는 명세 10장대로 같은 날 갱신했다.

#### T33. 측정 결과 비교

- **요구사항:** FR-032(A-56 비교 표, A-90~A-94), FR-024(A-90: 그래프 삭제, 요약 행), AT-125~AT-131(AT-068·AT-069 대체) · **선행:** T28·T31 · **설계:** [T33 측정 결과 비교 명세](../design/t33-result-comparison-spec.md)(구현 모델 D-39, 초안 O-47~O-51 → A-90~A-94, 구현 편차 12장)
- **경로(백엔드):** 새 파일 `backend/apps/analytics/{models,comparisons}.py` + `migrations/0001_initial.py`, `analytics/api.py`(경로 교체), 삭제 `analytics/services.py` · **(프론트):** 새 파일 `frontend/src/features/analytics/{ComparisonPage.tsx,api.ts}`, 삭제 `AnalyticsPage.tsx`, `main.tsx`, `features/measurements/ItemPicker.tsx`(`canCreate`), `api/client.ts`(`postBlob`)
- **인터페이스:** `comparisons.clean(data)`(피벗·CSV·저장 공용 검사), `pivot(actor, definition)`, `to_csv(pivot)`, `_summary`·`_safe`. 끝점 `POST /comparisons/pivot`·`/comparisons/pivot.csv`, `GET·POST /comparisons`, `GET·PUT·DELETE /comparisons/{cid}`(계약은 명세 5장·12장, API 문서 §6). 새 action 없음, 정책 버전 그대로. 옛 `/analytics/*` 삭제
- **시험 파일:** 새 파일 `backend/tests/integration/test_comparisons.py`(AT-125·AT-127·AT-128·AT-130·AT-131), `backend/tests/security/test_comparison_permissions.py`(AT-126), 기존 3곳을 피벗 호출로 교체(`test_experiment_results.py`, `security/test_experiment_results_permissions.py`, `security/test_experiment_permissions.py`), 삭제 `test_analytics.py`; e2e 새 파일 `frontend/tests/e2e/result-comparison.spec.ts`(AT-129), 삭제 `analytics.spec.ts`
- [x] 시험: 피벗(차시 = 행·순서·배합 열·열 = 항목·단위 다른 열·`available_items`·한도·뺀 행), 공개 범위(남의 초안·내 초안·`VOID`·저장한 표를 남이 열 때·Approver·검토 전용), 저장·불러오기·버전·요청키·감사, CSV(BOM·인용·수식 주입·요약 네 줄), 요약(`MEASURED` 숫자만·유효숫자 6자리), 직접 입력 행(해석·한도·원문 저장).
- [x] 구현: `SavedComparison`·마이그레이션 1개, 구성 검사·피벗·요약·CSV·저장 명령, 끝점 6개 경로, 비교 표 화면(배합·항목 넣기, 행 빼기·되돌리기, 직접 입력 행, 요약 행, 저장한 표, CSV).
- [x] 검증: `(cd backend && .venv/Scripts/python -m pytest -q && .venv/Scripts/python manage.py makemigrations --check) && (cd frontend && npm run typecheck && npm run lint && npm run test:e2e)`
- [x] 커밋: `feat: result comparison table with saved views, manual rows and CSV (T33, FR-032)`

> **T33 작업 기록 (2026-11-11):** 시험 결과(SQLite): 백엔드 `pytest -q` 493 passed·9 skipped, `makemigrations --check` 변경 없음. `ELN_TEST_PG=1`은 비교 표 시험 파일 2개만 돌려 23 passed(PG 전체는 미실행). `ops/restore/test_upgrade.sh`는 옛 데이터 변환이 없어 대상이 아니며 커밋 전 실행에서 통과했다. e2e 전체 73 passed, secret scan 0건. 명세와 달리 구현한 점 — pivot·CSV는 요청키 없음·저장 명령은 요청키 필수, `comparison.exported` 대상 `ResourceRef("comparison", UUID(int=0))`, 권한 검사가 본문 검사보다 먼저(PUT은 소유자 404·403이 `expected_row_version` 형식 검사 400보다 먼저), 직접 입력 셀 키 정규화, 조회 사이 배합 연결이 바뀐 차시 건너뛰기, `row_count`는 500행 자르기 전 개수, 기존 보안 시험 하나의 이름·범위 변경, 프론트 `api.postBlob`·직접 입력 칸 `aria-label` 단위 포함·피벗 호출 조건·삭제 404 처리 — 는 [명세 12장](../design/t33-result-comparison-spec.md)에 적었다. 결정 O-47~O-51(명세 초안)은 A-90~A-94로 확정, 남은 결정 필요 없음. 문서는 명세 10장대로 같은 날 갱신했다.

#### T34. 탭·분할·배율 + 배합 끌어다 놓기

- **요구사항:** FR-033(A-96~A-99), FR-030·FR-029(A-50 드롭), NFR-006, FR-010(A-40), AT-132~AT-136 · **선행:** T29·T30 · **설계:** [T34 작업 공간 명세](../design/t34-workspace-tabs-spec.md)(구현 모델 D-40, 초안 O-52~O-55 → A-96~A-99, 구현 편차 12장)
- **경로(백엔드):** 없음 · **(프론트):** 새 폴더 `frontend/src/features/workspace/`(`state.ts`, `state.test.ts`, `Workspace.tsx`, `TabBar.tsx`, `formulationDrag.ts`), 고침 `main.tsx`(`screenFor(hash)`·로그아웃 때 지우기), `features/nav/TopBar.tsx`(둘째 줄), `styles.css`, `features/daily-notes/NoteCard.tsx`, `features/analytics/ComparisonPage.tsx`, `features/reports/ReportEditPage.tsx`, `features/history/NoteHistoryPage.tsx`, `features/formulation-table/FormulationTablePage.tsx`, `features/experiments/ExperimentDetailPage.tsx`, `features/assets/AssetsPanel.tsx`·`features/operations/OperationsPage.tsx`(보일 때만 주기 요청)
- **인터페이스:** `useTab(): TabApi | null`(`split`·`visible`·`setTitle`·`setDirty`·`close`), `DROP_EVENT = "eln:formulation-drop"`·`startFormulationDrag(e, items, projectId, done)`·놓을 자리 `data-formulation-drop`, `state.ts`의 `tabKey`·`open`·`close`·`toggleSplit`·`setRatio`·`setZoom`·`load`·`dump`. 서버 끝점·권한 변경 없음(끌기는 `POST /experiments/{eid}/formulation-links` 그대로)
- **시험 파일:** 새 파일 vitest `frontend/src/features/workspace/state.test.ts`(AT-135), e2e `frontend/tests/e2e/workspace-tabs.spec.ts`(AT-132~AT-135), `frontend/tests/e2e/formulation-drop.spec.ts`(AT-136), 기존 `report-page.spec.ts`에 새로 고침 한 번(A-98)
- [x] 시험: 탭 열기·전환·상태 유지·새로 고침·닫기·8개 한도, 탭 키보드·이름, 분할·경계선·배율·휴대폰, `sessionStorage` 저장·지우기·깨진 값, 배합 끌어다 놓기(여러 행·차시 칸·422·취소·다른 프로젝트·배율 60 %).
- [x] 구현: 작업 공간(탭 줄·한 칸/두 칸·경계선·칸별 배율·탭별 새로 고침·미저장 확인), 배합 끌어다 놓기(분할 중 선택 칸·번호 칸 끌기, 실험 배합 칸 머리글·차시 칸에 놓기).
- [x] 검증: `(cd frontend && npm run typecheck && npm run lint && npx vitest run && npm run test:e2e) && git diff --stat backend/`(백엔드 변경 없음 확인, 회귀 `pytest -q` 한 번)
- [x] 커밋: (기입)

> **T34 작업 기록 (2026-11-11):** 시험 결과(SQLite, 2026-11-11): 백엔드 `pytest -q` 493 passed·9 skipped, `makemigrations --check` 변경 없음, `test_upgrade.sh` 통과, secret scan 0건, 프론트 typecheck·lint 오류 0, vitest 23 passed, e2e 전체 83 passed. 명세와 달리 구현한 점 — `TabApi.visible`과 보일 때만 도는 주기 요청(`AssetsPanel` 2초·`OperationsPage` 30초, 백업 진행 5초는 그대로), 렌더 중 `open(state, hash)`로 보기 끌어내기와 방금 닫은 탭 재열기 방지, `NoteCard` 미저장에 `auth` 포함·로그아웃 때 저장 멈춤 플래그, 마지막 탭 Delete 뒤 홈 첫 타일 포커스, `forget()`의 스크롤·nonce 정리, `aria-controls`는 보이는 탭에만, 칸 초점은 DOM 캡처 리스너, 분할을 풀어도 배율 유지, 끌기 세부(`pointerId`·선택 유지·쓰기 중 놓기 무시 등), 서버 422 문구 `한 행의 한 칸에는…`, e2e 준비의 `GET` 뒤 `PUT …/slots`, 기존 e2e 하나(`report-page.spec.ts`) 수정 — 는 [명세 12장](../design/t34-workspace-tabs-spec.md)에 적었다. 결정 O-52~O-55(명세 초안)는 A-96~A-99로 확정, 남은 결정 필요 없음. 문서는 명세 10장대로 같은 날 갱신했다.

#### T36. A-56 나머지 삭제 정리 — **구현(2026-11-13)**

- **요구사항:** FR-011·FR-008·FR-025·FR-002·FR-009·FR-004·FR-029·NFR-008(A-56·A-89, A-101~A-104), AT-137~AT-143 · **선행:** T33 · **설계:** [T36 정리 명세](../design/t36-a56-cleanup-spec.md)(구현 모델 D-41, 결정 필요 O-56~O-60 → A-101~A-104·O-59 임시 기준, 구현 편차 13장)
- **범위:** 제출·승인 때 전자서명·재인증, 초안 체크포인트, 복사 한 노트 제한(→ 1~20개), 프로젝트 `CLOSED`, 자료 묶음(`Collection` → `FormulationTable`)·`ProjectMembership`·`ExportJob.mode`·grant 범위 `COLLECTION`. 쌓인 서명·인증 이벤트·체크포인트 행은 읽기 전용 보존(→ A-105: 서명·체크포인트 테이블 삭제, 인증 이벤트는 유지)
- **마이그레이션:** `templates/0002`·`assets/0002`·`search/0002`·`catalog/0008`·`projects/0004`·`exports/0003`·`authorization/0005`. `catalog/0008`·`projects/0004`·`templates/0002`·`assets/0002`는 되돌릴 수 없다(적용 전 백업). ~~구버전 백업 복원은 `_upgrade_legacy_projects`·`_upgrade_legacy_collections`~~(→ A-105로 삭제, 스키마가 다른 백업은 거부)
- **시험 파일:** 새 `backend/tests/integration/test_t36_migrations.py`, ~~`ops/restore/t36_check.py`(`test_upgrade.sh` 2A·2B 공통)~~(→ A-105로 삭제), 그 밖은 명세 8.2의 기존 시험 수정

> **T36 작업 기록 (2026-11-13):** 명세와 달리 구현한 점은 [T36 명세 13장](../design/t36-a56-cleanup-spec.md)(실제 경로 `POST /notes/{id}/submissions`·`POST /reviews/{id}/decisions`, `UploadSession.for_experiment` 추가, 실험 첨부 연결의 `for_experiment` 검사 신설, `OLD_REF` 한계로 배합표 보존 단언은 `test_t36_migrations.py`로 옮김 등). 시험 결과(SQLite, 2026-11-13): 백엔드 `pytest -q` 497 passed·9 skipped, `ELN_TEST_PG=1` 506 passed, `makemigrations --check` 변경 없음, `test_upgrade.sh` 통과(2A·2B), secret scan 0건(442 파일), 프론트 typecheck·lint 오류 0, vitest 23 passed, e2e 전체 83 passed

> **A-105 후속 (2026-11-13, PR #18):** 책임자 결정으로 구버전 데이터 호환을 지웠다 — 백업 복원 옛 형식 변환 `_upgrade_legacy_*` 5개, `ops/restore/test_upgrade.sh`·`fingerprint.py`·`read_check.py`·`t36_check.py`·CI 단계·`tests/integration/test_backup_legacy.py`, 옛 서명·체크포인트 테이블(`reviews/0002_delete_internalattestation`·`notes/0006_delete_draftcheckpoint`)과 읽는 코드(개정본 `attestations`, 내보내기 옛 서명 블록, 이력 화면 `내부 확인 서명(이전 기록)`). 스키마가 다른 백업은 변환하지 않고 거부한다. `ReviewDecision`·`AuthenticationEvent`·T36 마이그레이션은 유지. AT-031·AT-055·AT-138·AT-143 폐지. 세부는 [T36 명세 13장](../design/t36-a56-cleanup-spec.md)

#### T37. 보고서 본문 표 서식·병합 — **구현(2026-11-13)**

- **요구사항:** FR-010·FR-031(A-100 → A-106), AT-144~AT-148 · **선행:** T36 · **설계:** [T37 명세](../design/t37-result-table-format-spec.md)(구현 모델 D-42, O-65 → A-106, 구현 편차 13장)
- **범위:** 실험 결과 표에는 서식·병합 없음(`catalog` 변경 없음). 보고서 본문의 모든 표에 엑셀식 셀 병합·병합 풀기, 배경색·테두리 굵기/색·글자 크기(정해진 토큰 목록). 본문 JSON 표 칸 속성 `bg`·`size`·`bw`·`bc` + 값 검사, 표 구조·줄 너비 100칸·본문 표 칸 25,000 상한, 템플릿 `initial_body` 같은 검사, `lines()` 병합 줄 맞춤, 읽기 화면(`BodyView`)의 병합·서식 표시
- **마이그레이션:** 없음(본문 스키마 버전 2 그대로)
- **시험 파일:** 새 `backend/tests/integration/test_body_table_format.py`, 새 `frontend/tests/e2e/report-table-format.spec.ts`, `rich-body.spec.ts`·`workspace-tabs.spec.ts` 사례 추가

> **T37 작업 기록 (2026-11-13):** 명세와 달리 구현한 점은 [T37 명세 13장](../design/t37-result-table-format-spec.md)(공용 토큰 파일 `tableFormat.ts`, 병합 안내는 늘 붙어 있는 `aria-live` 글자, 선택 상자의 키보드 고르기는 Enter에 한 번 적용, 병합은 `mergeCells` dispatch 콜백에서 왼쪽 위 내용 복원, 보안 검토로 더한 줄 너비·본문 칸 수 상한·표 자식 제한·`colwidth`·`align`·`orderedList.start` 검사·템플릿 본문 검사, T37 e2e 중 발견한 작업 공간 탭 경쟁 수정 등). 시험 결과(SQLite, 2026-11-13): 백엔드 `pytest -q` 573 passed·8 skipped, `ELN_TEST_PG=1` 581 passed, `makemigrations --check` 변경 없음, `test_restore.sh` 통과, secret scan 0건(443 파일), 프론트 typecheck·lint 오류 0, vitest 23 passed, e2e 전체 88 passed

### T38~T42. 플랫 디자인·화면 공통 UX (설계 제안, 2026-11-17)

- **요구사항:** NFR-006 중심(A-107~A-118) · **설계:** [T38~T42 명세](../design/t38-t42-flat-ux-spec.md)(구현 모델 D-43~D-47, 결정 필요 없음)
- **순서:** T38 → T39 → T40 → T41 → T42. 브랜치를 쌓는다(T39는 T38에서, …). **백엔드 변경 없음**(다섯 작업 모두 `git diff --stat backend/`가 비어야 한다)
- 각 T는 실패하는 시험 → 최소 구현 → 회귀(전체 e2e) → 기능 단위 커밋. 새 의존성 없음

#### T38. 플랫 디자인 바탕

- **요구사항:** NFR-006(A-107·A-109·A-110·A-115), AT-149~AT-153 · **선행:** T37 · **설계:** 명세 3장(D-43)
- **경로(프론트):** `DESIGN.md`(다시 씀), `frontend/src/styles.css`, 새 `frontend/src/features/nav/Hint.tsx`, `features/history/NoteHistoryPage.tsx`, `features/daily-notes/NoteCard.tsx`, `features/experiments/ExperimentDetailPage.tsx`, `features/reviews/ReviewInbox.tsx`, `main.tsx`, 그 밖 버튼 줄·긴 설명이 있는 화면
- **인터페이스:** 색 변수 11개(`--c-bg`·`--c-text`·`--c-line`·`--c-point`·`--c-danger` + 파생 6개), 버튼 클래스 `primary`·`text`·`danger`·`danger primary`, 배치 클래스 `.actions`·`.group`, `Hint({ text, id? })`
- **시험 파일:** 새 vitest `frontend/src/design/tokens.test.ts`(AT-149), 새 e2e `frontend/tests/e2e/flat-design.spec.ts`(AT-150~AT-153), `reflow.spec.ts` 회귀, 이름이 바뀐 버튼을 쓰는 e2e 갱신
- [x] 시험: 5색·대비 계산·그림자 0건; 화면의 계산된 그림자·배경; 버튼 위계·12px/24px 간격·주요 버튼 하나; 휴대폰에서 버튼 한 줄; 설명 툴팁(포커스·Esc·hover)
- [x] 구현: 토큰 교체·옛 변수 삭제, `.panel` 등 상자 → 위 선, 버튼 5종·`nowrap`, `.actions`·`.group`, `Hint`, 명세 3.7의 화면, `DESIGN.md`
- [x] 검증: `(cd frontend && npm run typecheck && npm run lint && npm run test:unit && npm run test:e2e) && git diff --stat backend/`
- [x] 커밋: `feat: flat five-color design system and button hierarchy (T38, A-107)`

> **T38 작업 기록 (2026-11-17):** 명세와 달리 구현한 점은 [T38~T42 명세 13장](../design/t38-t42-flat-ux-spec.md)(표시 주석 `T37-COLORS`, 실험 화면 주요 버튼은 `.group` 안, `.page > * { min-width: 0 }` 보호 규칙, 권한 화면 버튼 줄 `.actions`, 긴 설명 4곳 `Hint`, 시험이 바꾼 구성원 역할 되돌림 등). 시험 결과(SQLite, 2026-11-17): 프론트 typecheck·lint 오류 0, vitest 29 passed(새 `tokens.test.ts` 6), e2e 전체 92 passed·0 failed·0 skipped(새 `flat-design.spec.ts` 4), `git diff --stat main -- backend/` 비어 있음(백엔드 변경 없음)

#### T39. 공통 피드백(오류 배너·로딩 버튼·완료 화면)

- **요구사항:** NFR-006·FR-011·NFR-004(A-112·A-113·A-116), AT-154~AT-157 · **선행:** T38 · **설계:** 명세 4장(D-44)
- **경로(프론트):** 새 폴더 `frontend/src/features/feedback/`(`feedback.ts`·`Feedback.tsx`·`LoadingButton.tsx`·`feedback.test.ts`), `main.tsx`, `features/workspace/Workspace.tsx`(`hasUnsavedInput`), `styles.css`, `ApiError`를 잡는 화면과 `primary` 버튼이 있는 화면
- **인터페이스:** `isFieldError(e)`, `showError(e): string`, `banner(msg)`, `snackbar(msg)`, `celebrate(msg)`, `LoadingButton({ busy?, onClick → Promise })`, `hasUnsavedInput(): boolean`
- **시험 파일:** vitest `features/feedback/feedback.test.ts`(AT-154), 새 e2e `frontend/tests/e2e/feedback.spec.ts`(AT-155~AT-157), `getByRole("alert")`를 쓰는 e2e 9개·`review.spec.ts`·`mobile-review.spec.ts` 회귀
- [x] 시험: 오류 분류; 배너·새로고침·탭 유지·확인 창; 로딩 버튼(요청 1번); 완료 화면 3초·동작 줄이기
- [x] 구현: 피드백 모듈·`Feedback` 마운트, 토스트 이전, 화면의 `catch` 한 줄 교체, 버튼 교체, `celebrate` 세 곳
- [x] 검증: T38과 같음
- [x] 커밋: `feat: error banner, loading buttons and completion screen (T39)`

> **T39 작업 기록 (2026-11-17):** 명세와 달리 구현한 점은 [T38~T42 명세 13장](../design/t38-t42-flat-ux-spec.md)(`Feedback.tsx` → `FeedbackHost.tsx` 파일 이름, 스낵바 `Snackbar`는 로그인한 화면에만, 충돌 안내 인라인 예외, 실패 뒤 입력 유지, 로딩 버튼을 바꾸지 않은 곳 등). 시험 결과(SQLite, 2026-11-17): 프론트 typecheck·lint 오류 0, vitest 40 passed(새 `feedback.test.ts` 11), e2e 전체 97 passed·0 failed·0 skipped(새 `feedback.spec.ts` 4), `git diff --stat feat/t38-flat-design -- backend/` 비어 있음(백엔드 변경 없음)

#### T40. 런처 전환·내보내기 창·의견 스레드

- **요구사항:** FR-016·FR-012·FR-027·NFR-006(A-117·A-118·A-111), AT-158~AT-161 · **선행:** T39 · **설계:** 명세 5장(D-45)
- **경로(프론트):** `styles.css`, `features/exports/ExportPanel.tsx`(다시 씀), `features/history/NoteHistoryPage.tsx`, 새 `features/history/CommentThread.tsx`·`relativeTime.ts`·`relativeTime.test.ts`, `features/home/icons.tsx`
- **인터페이스:** `ExportPanel({ scopeType, scopeId })`(그대로), `CommentThread({ noteId, userId, userName, revisions })`, `relativeTime(iso, now): string`. 서버 끝점 변경 없음(`POST /exports`에 `include_attachments: true` 고정)
- **시험 파일:** e2e `exports.spec.ts`(다시 씀, AT-159·AT-160), `history.spec.ts`(AT-161), `home-launcher.spec.ts`(AT-158), vitest `relativeTime.test.ts`
- [x] 시험: 확대 전환·동작 줄이기; 내보내기 창(포커스·본문·자동 내려받기·스낵바·실패 배너·취소); 의견 순서·아바타·상대 시각·수정·철회·이력
- [x] 구현: `zoom-in` 키프레임, 내보내기 아이콘 버튼 + `<dialog>`, `CommentThread`
- [x] 검증: T38과 같음
- [x] 커밋: `feat: export dialog, comment thread and launcher zoom (T40)`

> **T40 작업 기록 (2026-11-17):** 명세와 달리 구현한 점은 [T38~T42 명세 13장](../design/t38-t42-flat-ux-spec.md)(`CommentThread`의 `userName` 속성, 내보내기 아이콘 버튼의 위치, 확인 반복의 취소 방식 등). 시험 결과(SQLite, 2026-11-17): 프론트 typecheck·lint 오류 0, vitest 48 passed(새 8), e2e 전체 99 중 98 passed·1 failed·0 skipped(`notifications.spec.ts` 설정 저장 안내가 전체 실행에서 한 번 실패, 단독 재실행 통과 — T39에서도 보인 간헐 실패), `git diff --stat backend/` 비어 있음.

#### T41. 진행 순서 사이드바

- **요구사항:** NFR-006·FR-033(A-108), AT-162~AT-165 · **선행:** T40 · **설계:** 명세 6장(D-46)
- **경로(프론트):** 새 폴더 `frontend/src/features/sidebar/`(`PageShell.tsx`·`StepSidebar.tsx`·`steps.ts`·`steps.test.ts`), `main.tsx`, `features/nav/TopBar.tsx`(`--header-h`), `styles.css`, 모든 화면 TSX(속성만 — 명세 6.5)
- **인터페이스:** 화면 규약 `data-step="이름"`·`data-required`·`data-section="이름"`, `isDone(values)`, `currentIndex(focused, spied)`, 접힘 모듈 저장소(기본 접힘, `foldSidebar()`, A-119)
- **시험 파일:** vitest `features/sidebar/steps.test.ts`(AT-162), 새 e2e `frontend/tests/e2e/step-sidebar.spec.ts`(AT-163~AT-165), `reflow.spec.ts`·`workspace-tabs.spec.ts`·`home-launcher.spec.ts` 회귀
- [x] 시험: 단계 판정; 포커스 따라가기·순서 무관 체크·누르면 이동·접기 유지; 구역 목차·스크롤 강조·모든 화면; 분할·휴대폰에서 띠
- [x] 구현: `PageShell`·`StepSidebar`, 머리줄 높이 변수, 화면별 속성
- [x] 검증: T38과 같음
- [x] 커밋: `feat: step sidebar with focus tracking and section contents (T41, A-108)`

> **T41 작업 기록 (2026-11-17):** 명세와 달리 구현한 점은 [T38~T42 명세 13장](../design/t38-t42-flat-ux-spec.md)(보고서·실험의 `제출` 단계 없음, 홈의 `PageShell` 위치와 태블릿 홈의 알림 패널, 스크롤 추적 방식, 화면별 단계 이름) 참고. 시험 결과(SQLite, 2026-11-17): 프론트 typecheck·lint 오류 0, vitest 56 passed(새 8), e2e 전체 109 passed·0 failed·0 skipped(109 중), `git diff --stat backend/` 비어 있음.

#### T42. 사용 방법 코치마크

- **요구사항:** NFR-006(A-114), AT-166·AT-167 · **선행:** T41 · **설계:** 명세 7장(D-47)
- **경로(프론트):** 새 `frontend/src/features/coach/CoachMarks.tsx`, `features/sidebar/StepSidebar.tsx`(버튼), `styles.css`, 모든 화면 TSX(`data-coach` 속성만)
- **인터페이스:** 화면 규약 `data-coach="설명"`, `CoachMarks({ root, onClose })`
- **시험 파일:** 새 e2e `frontend/tests/e2e/coach-marks.spec.ts`(AT-166·AT-167)
- [x] 시험: 시작·원형 강조·이전/다음·Esc·닫기·포커스 복귀; 모든 화면에 버튼·끝까지 진행; 분할 칸 범위; 휴대폰
- [x] 구현: `CoachMarks`, `사용 방법` 버튼, 화면별 설명 글
- [x] 검증: T38과 같음
- [x] 커밋: `feat: coach marks behind a help button on every screen (T42, A-114)`

> **T42 작업 기록 (2026-11-17):** 명세와 달리 구현한 점은 [T38~T42 명세 13장](../design/t38-t42-flat-ux-spec.md)(`CoachMarks`를 `document.body` 포털로 그림, 숨은 탭·칸 밖 이탈 시 닫기, 아이콘 버튼 `.coach-label`, 원 크기 한도, 화면당 `data-coach` 2~4개, 확인하지 못한 것)에 있다. 시험: vitest 60개(`coach.test.ts` 4개 포함), 전체 e2e 113개 통과.

#### T52. 티켓(목록·상세·보드)

- **요구사항:** FR-034(A-216·A-217, D-86~D-88), AT-240~AT-247 · **선행:** T51 · **설계:** [T52·T53 명세](../design/t52-t53-tickets-mentions-spec.md) 3장
- **경로(서버):** 새 앱 `backend/apps/tickets/`(`models.py`·`services.py`·`api.py`·`contracts.py`), `authorization/policy.py`(`tickets.read`·`tickets.write`·`tickets.delete`), `accounts/home_layout.py`(런처 `tickets`)
- **경로(프론트):** 새 `frontend/src/features/tickets/`(`TicketsPage.tsx`·`TicketBoard.tsx`·`TicketDetailPage.tsx`·`api.ts`), `main.tsx`(`#/tickets`·`#/tickets/{키}`), `features/home/registry.ts`, `styles.css`
- **시험 파일:** pytest `backend/tests/test_tickets.py`, e2e `frontend/tests/e2e/tickets.spec.ts`·`ticket-board.spec.ts`
- [ ] T52-a 서버 모델·API·권한·감사기록
- [ ] T52-b 목록·새 티켓 창·날짜 선택기·정렬·거르기
- [ ] T52-c 상세·바로 저장
- [ ] T52-d 보드·끌기·상태 메뉴·휴대폰

#### T53. 링크 멘션·댓글·백링크

- **요구사항:** FR-035·FR-008·FR-012(A-218~A-220, D-89·D-90, O-107·O-108), AT-248~AT-253 · **선행:** T52 · **설계:** [T52·T53 명세](../design/t52-t53-tickets-mentions-spec.md) 4·5장
- **경로(서버):** 새 앱 `backend/apps/mentions/`(해석·제목·`MentionLink`), `comments/models.py`(대상 종류·백링크), `notes/excerpts.py`·`notes/services.py`(멘션→포함한 실험, 제출 스냅숏 `mentions`), `tickets/services.py`(설명 저장 때 백링크)
- **경로(프론트):** `features/body/RichBody.tsx`·`BodyView.tsx`(멘션 노드·붙여넣기·칩), `features/history/CommentThread.tsx`(대상 종류), `features/experiments/ExperimentDetailPage.tsx`(댓글), `features/reports/IncludedExperiments.tsx`(버튼 제거)
- **시험 파일:** pytest `backend/tests/test_mentions.py`·`test_comments_targets.py`, e2e `frontend/tests/e2e/mentions.spec.ts`·`backlinks.spec.ts`
- [ ] T53-a 멘션 해석·제목 API, 편집기 칩
- [ ] T53-b 댓글 대상 넓히기, 실험·티켓 댓글
- [ ] T53-c 멘션→출처 연결, `실험 추가` 버튼 제거
- [ ] T53-d 백링크 댓글

#### T54. 티켓 트리

- **요구사항:** FR-036(A-221~A-224, D-91·D-92, O-109·O-110), AT-254~AT-261 · **선행:** T52 · **설계:** [T54 명세](../design/t54-ticket-tree-spec.md)
- **경로(서버):** `backend/apps/tickets/`(`models.py` WorkArea·TicketField·공동 담당자, `areas.py`, `fields.py`, `services.py` 담당자 권한·알림·`place`, 이관 0002·0003), `notifications/services.py`(티켓 알림), `authorization/policy.py`(`tickets.fields`)
- **경로(프론트):** `features/tickets/`(`TicketTree.tsx`·`FieldsDialog.tsx`·`TicketsPage.tsx`·`TicketDetailPage.tsx`·`api.ts`), `features/notifications/`(티켓 묶음), `styles.css`
- **시험 파일:** pytest `backend/tests/integration/test_ticket_tree.py`, e2e `frontend/tests/e2e/tickets.spec.ts`
- [x] 서버: 세부 업무·트리 순서·대표/공동 담당자·완료/이전 권한·알림·추가 열
- [x] 화면: 트리·우클릭 메뉴·끌어다 놓기·상세 담당자·열 관리·알림 묶음

> **T54 작업 기록 (2026-11-25, SQLite):** pytest 전체와 vitest 전체를 통과했다. e2e 전체 197개 중 195개가 통과했고, 실패한 배합표 스펙 2개(`getByLabel("프로젝트")`가 프로젝트 카드 목록에도 걸림)는 역할로 고르게 고친 뒤 그 스펙 4개가 통과했다. 기존 시험의 티켓 생성은 세부 업무·대표 담당자 필수에 맞춰 공용 도우미(`tests/conftest.py` `new_ticket`, e2e `helpers.ts` `createTicket`)로 바꿨다. PostgreSQL 위 이관은 실행하지 않았다.

#### T55. 티켓 화면 정리

- **요구사항:** FR-036(A-225·A-226), AT-262~AT-265 · **선행:** T54 · **설계:** [T54 명세](../design/t54-ticket-tree-spec.md) 7장
- **경로(서버):** `backend/apps/tickets/`(`models.py` 우선순위 `NONE`, 이관 0004, `services.py` 고치기에 `work_area_id`)
- **경로(프론트):** `features/tickets/`(`TicketBoard.tsx`·`TicketTree.tsx`·`TicketsPage.tsx`·`TicketDetailPage.tsx`의 `TicketDialog`·`api.ts`), `main.tsx`, `styles.css`
- **시험 파일:** pytest `backend/tests/integration/test_ticket_ux.py`, e2e `frontend/tests/e2e/tickets.spec.ts`·`ticket-board.spec.ts`
- [x] 서버: 우선순위 `-`(기본·정렬 맨 뒤), 한 번 저장에 세부 업무 포함(같은 프로젝트만)
- [x] 화면: 보드 한 줄 카드·작은 상태 칸·세부 업무 버튼, 제목 → 코드와 상세 창, 정보 줄 이름, 공동 담당자 `없음`, 시작일 열, 저장 버튼 하나

#### T56. 화면 의견 반영

- **요구사항:** A-227~A-237, D-93, O-111, AT-266~AT-276 · **선행:** T55 · **설계:** [T56 명세](../design/t56-ui-feedback-spec.md)
- **경로(서버):** `backend/apps/accounts/`(`home_layout.py` `shortcuts`, `avatar.py`, `api.py` `me/avatar`·`avatars`, 이관 0006·0007), `backend/apps/notes/services.py`(목록 `submitted_at`)
- **경로(프론트):** `features/reports/ReportsPage.tsx`(`useReportList`·`ReportFilters`), `features/search/SearchPage.tsx`, `features/history/NoteHistoryPage.tsx`·`CommentThread.tsx`, `features/home/`(`LauncherEditor.tsx`·`registry.ts`·`ScreenSettingsDialog.tsx`·`HomePage.tsx`), `features/nav/`(`Facts.tsx`·`Avatar.tsx`·`AvatarCropDialog.tsx`), `features/workspace/TabSidebar.tsx`, `features/tickets/`, `main.tsx`, `styles.css`
- **시험 파일:** pytest `backend/tests/integration/test_home_layout.py`·`test_avatar.py`·`test_reports.py`, e2e `tickets.spec.ts`·`home-launcher.spec.ts`·`report-page.spec.ts`·`history.spec.ts`·`experiment-page.spec.ts`·`search.spec.ts`·`tab-sidebar.spec.ts`·`avatar.spec.ts`
- [x] 서버: 목록 `submitted_at`, 바로 가기 저장, 프로필 사진 저장·읽기
- [x] 화면: `-` 기본값, 열 제목 정렬, 칩 크기, 내 보고서 상태, 개정본 드롭박스·정보 줄·창 폭·아이콘 테두리, 보고서 찾기 표, 묶음 안 순서 변경, 바로 가기 고르기, 프로필 사진·자르기 창, 설정 창 높이
- [x] 티켓 링크는 창으로(A-237): 알림 `티켓으로 이동`·티켓 멘션 칩 → `TicketLinkDialog`(`features/tickets/TicketDetailPage.tsx`, `main.tsx`)
- [ ] 새 탭 대신 창의 남은 후보(O-111): 비교 표의 실험·배합표의 원료 등록, 결정 뒤 구현

#### T57. 스켈레톤 로딩 화면

- **요구사항:** NFR-006, A-238~A-240, D-94~D-98, O-112·O-113, AT-277~AT-287 · **선행:** T56 · **설계:** [T57 명세](../design/t57-skeleton-spec.md)
- **경로(프론트만):** `features/feedback/Skeleton.tsx`(새), `styles.css`(토큰 2개·스켈레톤 블록), `DESIGN.md`, 화면 파일(홈·머리줄·사이드바, 보고서·찾기·열람·의견·검토·알림·추출 창, 실험·배합·원료·첨부·비교·템플릿·측정, 티켓·프로젝트·권한·인계 창·변경 이력·서버·백업·전체 보기)
- **시험 파일:** vitest `src/design/skeleton.test.ts`, e2e `skeleton-base.spec.ts`·`skeleton-records.spec.ts`·`skeleton-work.spec.ts`, 도우미 `tests/e2e/skeleton-helpers.ts`
- [x] 묶음 0 공용 부품·토큰·정적 검사 ①
- [x] 묶음 1~4 화면(읽는 중 빈 상태 문장이 먼저 보이던 곳 포함)
- [x] 묶음 5 정적 검사 ②·③, 문서

## 8. 개발 순서와 병렬화 경계

T01→T02→T03→T04를 기본 기반으로 삼고, T05는 권한 계약 이후 독립 작업 가능하다. T06 원본 보관과 T07~T09 노트 흐름은 파일·권한 계약을 먼저 고정한다. 검색·내보내기는 불변 버전 모델이 나온 뒤 만든다. T13 복구는 MVP 출시 전에 반드시 완료한다.

P1 작업은 MVP 검토 후 각 기능의 UI·API·DB·시험을 한 묶음으로 구현한다. 권한·출처·버전 모델을 바꾸는 작업은 다른 기능과 무검토 병렬 수정하지 않는다. P1 전체를 묶어 한 번에 운영 배포하지 않는다.

## 9. 실행 전 결정과 산출물

코드 작성 전에는 기술 스택·편집기, 개인 시트 형식의 P1 지원안, 검토 정책의 기본값을 검토한다. 운영 전에는 서버·접속 범위·계정 발급 전달 수단·백업 위치·보존기간·복구 목표·모바일 보장 범위를 승인한다. 상세 항목은 [결정 기록](../decisions/decision-log.md#3-결정-필요-항목과-임시-기준)에 있다.

각 기능의 완료 산출물은 소스·마이그레이션·API 계약·단위/통합/UI 시험·필요한 운영 절차·문서 변경·커밋 SHA이다. 커밋·푸시는 배포와 다르며 운영 적용은 검토 환경 확인 후 별도 수행한다. DB 변경에는 이전 데이터 변환과 복구 방법이 필요하다.

## 10. 개발 계획 검토 기준

모든 FR에 작업과 시험이 연결되어 있는지, P0/P1 구분이 PRD와 같은지, 함수·경로·상태·오류명이 API와 같은지 확인한다. 실제 기능 시험 결과가 없는 단계에서는 ‘동작 완료’, ‘보안 검증 완료’, ‘배포 준비 완료’로 표시하지 않는다.
