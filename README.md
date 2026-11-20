# 케미존 전자연구노트

> 상태: P0·P1과 화면 개편(T27~T43) 구현 완료, 출시 승인 전 · 갱신: 2026-11-21 · 관련 문서: [CLAUDE.md](CLAUDE.md), [결정 기록](docs/decisions/decision-log.md), [변경 기록](CHANGELOG.md)

소규모 화학 실험실의 내부 전자연구노트다. 연구원이 실험·업무 결과를 보고서로 기록하고, 검토자가 **특정 개정본**을 승인한다. 보고서 ↔ 실험 ↔ 배합 버전 ↔ 원료·로트 ↔ 측정 결과 ↔ 원본 파일의 출처와 과거 상태를 언제든 확인할 수 있다.

AI 에이전트(Claude Code 등)로 작업할 때의 규칙·불변 원칙·문서 지도는 [CLAUDE.md](CLAUDE.md)에 있다.

## 현재 상태

- **구현:** P0 MVP(T01~T15), P1(T16~T24), 화면 개편(T27~T43)을 `main`에 병합했다.
- **출시 전 남은 일:** 운영 결정(서버·외부 접속·보존 등)과 검토 환경 시험. 목록은 [인수 시험·운영 9장](docs/testing/acceptance-and-operations.md)의 출시 체크리스트에 있다.
- **시험 증빙:** [docs/release-evidence/2026-10-19-mvp-local.md](docs/release-evidence/2026-10-19-mvp-local.md). 작업별 시험 결과는 [구현 계획](docs/plans/implementation-plan.md)의 작업 기록에 있다.

## 화면

로그인하면 홈 런처에서 12개 화면으로 간다. 열린 화면은 탭으로 쌓이고, 좌우 분할·칸 배율을 쓸 수 있다.

| 화면 | 하는 일 |
|---|---|
| 내 보고서 | 보고서 목록, 오른쪽 아래 `+`로 새 보고서. 보고서는 프로젝트에 묶이지 않고 여러 프로젝트의 실험을 담는다 |
| 보고서 찾기 | 제목·본문·원본 추출 글 검색, 링크·내용 복사 |
| 검토하기 | 제출된 개정본 승인·반려 |
| 알림 | 보고서별 묶음 또는 시간순 |
| 프로젝트 | 프로젝트·Author 관리, 작성 중 보고서 인계 |
| 실험·원료 | 실험(차시·배합 칸·결과 표), 원료·로트·COA |
| 배합표 | 배합 버전, 기존 시트 붙여넣기 |
| 측정 결과 | 측정 항목별 결과 비교 표 |
| 템플릿 | 보고서 템플릿 버전 |
| 사용자·권한 | 계정 추가·비활성화, Approver 지정 |
| 변경 이력 | 감사기록 |
| 서버·백업 | 상태, 백업 실행, 대기·실패 작업 |

**공통 화면 규칙:** 5색 플랫 디자인([DESIGN.md](DESIGN.md)), 왼쪽 탭 사이드바(열린 화면 세로 탭, 펼친 채 시작·접힘 기억, 휴대폰은 ☰ `메뉴` 서랍), 사이드바 아래 `사용 방법` 코치마크(모든 화면), 오류는 화면 위 배너, 완료 버튼은 로딩 표시. 휴대폰은 검토 전용(열람·검색·검토·의견).

## 기술 구성

| 영역 | 사용 |
|---|---|
| 백엔드 | Python 3.10+, Django 5.2, Django REST Framework 3.16, pypdf |
| DB | 운영 PostgreSQL(필수), 로컬 개발·기본 시험은 SQLite |
| 프론트엔드 | React 18, TypeScript, Vite 6, Tiptap 3(본문 편집기), Pretendard |
| 시험 | pytest(+ `ELN_TEST_PG=1`이면 내장 PostgreSQL), vitest, Playwright |
| 운영 | `ops/` — 백업·복구 스크립트, 비밀정보 검사, 절차서 |

## 로컬 실행

백엔드(포트 8000):

```bash
cd backend
python -m venv .venv
.venv/Scripts/pip install -r requirements.lock
.venv/Scripts/python manage.py migrate
.venv/Scripts/python manage.py createsuperuser
DJANGO_DEBUG=1 DJANGO_SECRET_KEY=<로컬용 임의 값> .venv/Scripts/python manage.py runserver 127.0.0.1:8000
```

- 백그라운드 작업(원본 검사·글 추출, 내보내기, 백업)은 별도 프로세스 `manage.py run_worker`로 돌린다.
- PostgreSQL로 띄우려면 `ops/compose.dev.yml`을 쓰고 `POSTGRES_DB`·`POSTGRES_USER`·`POSTGRES_PASSWORD`를 환경변수로 준다(암호는 저장소에 넣지 않는다).
- 복구 시험용 합성 데이터: `manage.py seed_synthetic`.
- macOS·Linux에서는 `.venv/Scripts/` 대신 `.venv/bin/`.

프론트엔드(포트 5173, `/api`는 8000으로 프록시):

```bash
cd frontend
npm install
npm run dev
```

## 시험

```bash
cd backend && .venv/Scripts/python -m pytest -q
```

```bash
cd frontend && npm run typecheck && npm run lint && npm run test:unit
```

```bash
cd frontend && npm run test:e2e
```

- e2e는 8000·5173 포트에 자체 서버를 띄운다. 개발 서버를 먼저 끈다.
- `ELN_TEST_PG=1`을 주면 백엔드 시험을 내장 PostgreSQL로 돌린다.
- 시험은 합성 데이터만 쓴다. 실제 연구 데이터·암호·토큰은 저장소와 로그에 넣지 않는다.

## 폴더

```text
backend/        Django 프로젝트(config/, apps/ — 보고서·실험·배합·원본·검토·검색·감사 등 앱별 모듈, tests/)
frontend/       React 앱(src/features/ — 화면·공통 기능별 모듈, tests/e2e/)
ops/            백업·복구 스크립트, 비밀정보 검사, 운영 절차서(runbooks/)
.github/workflows/ci.yml  CI(비밀정보 검사, 마이그레이션 누락, 백엔드 SQLite·PostgreSQL 18, 복구 시험, 프론트 형 검사·vitest·e2e)
docs/
  product/      PRD, 기능 명세
  design/       아키텍처, 데이터 모델, API·권한, 작업별 설계 명세(T28~T43)
  plans/        구현 계획, 추적표, 기획안 구현 계획
  testing/      인수 시험·백업·복구·배포
  decisions/    결정 기록(A- 확정, D- 설계 제안, O- 결정 필요)
  references/   외부 기술 근거
  release-evidence/  시험 증빙
DESIGN.md       화면 디자인 규칙(Flat Five)
CHANGELOG.md    날짜별 변경 기록
```

## 문서 읽는 순서

| 독자 | 순서 |
|---|---|
| 프로젝트 책임자 | [PRD](docs/product/prd.md) → [결정 기록](docs/decisions/decision-log.md) → [출시 체크리스트](docs/testing/acceptance-and-operations.md) |
| 기획·프론트엔드 | PRD → [기능 명세](docs/product/functional-spec.md) → [DESIGN.md](DESIGN.md) → [API·권한](docs/design/api-and-permissions.md) |
| 백엔드 | PRD → 결정 기록 → [아키텍처](docs/design/architecture.md) → [데이터 모델](docs/design/data-model.md) → API·권한 |
| 구현 담당 | [구현 계획](docs/plans/implementation-plan.md) → [추적표](docs/plans/traceability.md) → 해당 설계 명세 |
| QA·운영 | [인수 시험·운영](docs/testing/acceptance-and-operations.md) → [운영 절차서](ops/runbooks/) |

문서가 서로 다르면 **PRD → 결정 기록 → 기능 명세 → 설계 → 구현 계획·시험** 순으로 따른다.

## 핵심 원칙

| 구분 | 내용 |
|---|---|
| 용도 | 연구실 내부 기록. 국가연구개발과제 제출 시스템이 아니다 |
| 보고서 번호 | 서버가 발급하고 영구 유지(`{이니셜}-{yymmdd}-{n}`). 개정은 같은 번호, 복제만 새 번호 |
| 저장과 제출 | 초안은 바로 저장. 필수 검사는 **제출** 때만 |
| 불변 기록 | 제출 개정본·원본 파일 바이트·감사기록은 덮어쓰지 않는다. 정정은 새 개정본 |
| 권한 | 역할 3개(Manager·Approver·Author). 로그인한 사람은 남의 초안만 빼고 열람, 수정·제출은 만든 사람만. 서버가 매 요청 검사 |
| 날짜 | 실험일(업무일)과 서버 기록시각은 별개 |
| 범위 밖 | 재고 수량·입출고·보관 위치, 외부 협업자 공유, 외부 시점인증, AI 검색, 장비 연동, 실시간 공동편집, 오프라인 동기화 |

원료·로트·COA 연결은 **출처 추적**이라 범위 안이다. 전체 규칙은 [CLAUDE.md](CLAUDE.md)와 [결정 기록](docs/decisions/decision-log.md)에 있다.

## 저장소

`https://github.com/jungom3123/e-labnote` (비공개, 기본 브랜치 `main`). 작업 하나(T번호)를 기능 브랜치에서 실패하는 시험 → 구현 → 회귀 → 리뷰 순으로 진행하고 PR로 병합한다.
