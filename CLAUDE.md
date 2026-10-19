# 케미존 전자연구노트 (ELN)

소규모 화학 실험실의 내부 전자연구노트. 연구원이 프로젝트별 실험·업무 결과를 기록하고, 검토자가 **특정 버전**을 승인하며, 기록의 과거 상태와 출처(노트 ↔ 실험 ↔ 배합 버전 ↔ 원료·로트 ↔ 시료·결과 ↔ 원본 파일)를 언제든 확인할 수 있게 하는 것이 목표다.

**현재 단계: P0 MVP(T01~T15)와 P1(T16~T24) 구현 완료, 출시 승인 전. 판매용 제품 패키지(T25·T26, 설계 제안)는 시험 브랜치 `test/sellable-product`에만 있고 병합하지 않는다 — [설치·운영 안내서](docs/product-package/install-and-operations.md), 실행기 `backend/eln/`, 시험 `pytest tests/product`·`python ops/product/smoke.py`·`load.py`, 배포 묶음 `python ops/product/build_release.py`. P1은 브랜치 `docs/record-p1-decisions`(PR #1, 초안)에 있고 아직 `main`에 합치지 않았다. P1 결정은 결정 기록 A-18~A-30.** 시험 증빙: [docs/release-evidence/2026-10-19-mvp-local.md](docs/release-evidence/2026-10-19-mvp-local.md). 승인된 저장소: `https://github.com/jungom3123/e-labnote` (비공개, 기본 브랜치 `main`). 이 폴더를 저장소 최상위로 쓴다(`docs/`·`backend/`·`frontend/`·`ops/`). 로컬 시험: `cd backend && .venv/Scripts/python -m pytest -q`, `cd frontend && npm run test:e2e`, 구버전 데이터 호환 `bash ops/restore/test_upgrade.sh`. 코드로 메울 수 있는 출시 차단 항목은 2026-10-20 보강 완료(남은 것은 운영 결정·검토 환경 시험). 기본 시험 DB는 SQLite, `ELN_TEST_PG=1`이면 내장 PostgreSQL(pgserver)로 같은 시험과 병렬 시험을 돌린다.

## 문서 지도

| 할 일 | 먼저 읽을 문서 |
|---|---|
| 범위·우선순위 판단 | [docs/product/prd.md](docs/product/prd.md) → [docs/decisions/decision-log.md](docs/decisions/decision-log.md) |
| 화면·입력·상태 전이 | [docs/product/functional-spec.md](docs/product/functional-spec.md) |
| 모듈 경계·보안·동시성 | [docs/design/architecture.md](docs/design/architecture.md) |
| 테이블·제약·버전 규칙 | [docs/design/data-model.md](docs/design/data-model.md) |
| 엔드포인트·권한 코드·오류 | [docs/design/api-and-permissions.md](docs/design/api-and-permissions.md) |
| 작업(T01~T20) 구현 | [docs/plans/implementation-plan.md](docs/plans/implementation-plan.md) |
| FR → T → AT 연결 | [docs/plans/traceability.md](docs/plans/traceability.md) |
| 인수 시험·백업·복구·배포 | [docs/testing/acceptance-and-operations.md](docs/testing/acceptance-and-operations.md) |
| 외부 기술 근거(S01~S10) | [docs/references/sources.md](docs/references/sources.md) |

문서가 서로 충돌하면 **PRD 확정 요구사항 → 결정 기록 → 기능 명세 → 설계(아키텍처·데이터·API) → 구현 계획·시험** 순으로 따른다.

## 바꾸면 안 되는 규칙

1. 노트 ID는 서버가 자동 발급하고 영구 유지한다. 개정은 같은 ID, 복제만 새 ID.
2. 한 노트는 한 프로젝트. 하루 작성 화면은 여러 독립 노트를 모아 보여줄 뿐이다.
3. 프로젝트만 선택하면 초안 저장 가능. 나머지 필수 검사는 **제출** 시에만 한다.
4. 실험번호·배합번호는 `UNSET`(미선택) / `LINKED` / `NONE`(명시적 없음)을 구분한다. 제출에는 `LINKED` 또는 `NONE` 필요.
5. 제출 개정본·원본 파일 바이트·서명·감사기록은 덮어쓰지 않는다. 정정은 새 개정본.
6. 권한은 모든 요청에서 서버가 검사한다(기본 거부). UI 숨김은 보안이 아니다.
7. 원본 보존 ≠ 원본 공개. 노트에 복사한 선택 표와 원본 전체는 다른 권한 객체다.
8. 실험일(업무일)과 서버 기록시각은 별개. 과거 날짜 기록이 작성시각을 소급하지 않는다.
9. 여러 노트 작업은 노트별로 독립 처리하고, 한 노트의 저장·제출은 원자적으로 처리한다.
10. 비활성화·보관은 과거 작성자·서명·출처 관계를 지우지 않는다.

## 범위 밖 (요청이 와도 먼저 확인)

재고 수량·입출고·보관 위치, 외부 협업자 공유, 외부 시점인증(TSA), AI 검색·벡터 DB, 장비 직접 연동, 실시간 공동편집, 오프라인 동기화. 원료·로트·COA 연결은 **출처 추적**이므로 범위 안이다. 미구현 기능은 메뉴·API를 만들지 않는다(기능 플래그로 가장하지 않음).

## 문서 작성 규칙

- 언어는 한국어, UTF-8 Markdown. 파일·폴더 이름은 영문 kebab-case.
- 모든 문서 첫 줄 아래에 `> 상태 · 갱신일 · 관련 문서` 한 줄을 둔다.
- 항목 상태는 세 가지로만 표기한다: **확정**(책임자 결정), **설계 제안**(구현용 초기안), **결정 필요**(임시 기준과 결정 시점을 함께 적음). 제안을 확정처럼 쓰지 않는다.
- ID 체계: `FR-`/`NFR-` 요구사항, `SC-` 화면, `T` 작업, `AT-` 인수 시험, `A-` 확정 결정, `D-` 설계 제안, `O-` 결정 필요, `S` 외부 출처. 기존 ID는 재사용·재번호하지 않는다.
- 범위·요구사항을 바꾸면 PRD, [결정 기록](docs/decisions/decision-log.md), [추적표](docs/plans/traceability.md)를 같은 변경에서 갱신한다.
- 성능·용량·RPO/RTO 수치는 측정 전까지 "제안 목표"로 쓴다. 실행하지 않은 시험을 통과했다고 쓰지 않는다.

## 구현 시 작업 방식

- [구현 계획](docs/plans/implementation-plan.md)의 작업 하나(T번호)를 한 단위로 진행한다: 실패하는 시험 → 실패 확인 → 최소 구현 → 회귀 → 기능 단위 커밋.
- 실제 연구 데이터·암호·토큰은 저장소와 로그에 넣지 않는다. 시험은 합성 데이터만 쓴다.
- 커밋·푸시·외부 서비스 연결은 사용자가 승인한 저장소·브랜치에서만 한다.
