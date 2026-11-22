# 케미존 전자연구노트 (ELN)

소규모 화학 실험실의 내부 전자연구노트. 연구원이 프로젝트별 실험·업무 결과를 기록하고, 검토자가 **특정 버전**을 승인하며, 기록의 과거 상태와 출처(노트 ↔ 실험 ↔ 배합 버전 ↔ 원료·로트 ↔ 시료·결과 ↔ 원본 파일)를 언제든 확인할 수 있게 하는 것이 목표다.

**현재 단계: P0 MVP(T01~T15)와 P1(T16~T24) 구현 완료, 출시 승인 전. P1은 PR #1(`docs/record-p1-decisions`)로 2026-10-20 `main`에 병합됐다. P1 결정은 결정 기록 A-18~A-30. 홈 런처·화면 계층은 T27(A-44, 2026-10-29). 2026-11-09 손그림 기획안·권한 최소화 결정 A-49~A-56 확정. T35 권한 최소화는 2026-11-10 구현(설계: [T35 명세](docs/design/t35-minimal-permissions-spec.md)), T28 측정 항목 마스터·측정 템플릿은 2026-11-11 구현(설계: [T28 명세](docs/design/t28-measurement-items-spec.md)), T29 배합 페이지 보강은 2026-11-11 구현(설계: [T29 명세](docs/design/t29-formulation-page-spec.md)), T30 실험 페이지는 2026-11-11 구현(설계: [T30 명세](docs/design/t30-experiment-page-spec.md), 결정 A-72~A-77), T31 실험 결과 표는 2026-11-11 구현(설계: [T31 명세](docs/design/t31-experiment-results-spec.md), 결정 A-79~A-81), T32 보고서 페이지는 2026-11-11 구현(설계: [T32 명세](docs/design/t32-report-page-spec.md), 결정 A-83~A-86), T33 측정 결과 비교는 2026-11-11 구현(설계: [T33 명세](docs/design/t33-result-comparison-spec.md), 결정 A-90~A-94), T34 작업 공간(탭·분할·배율·배합 끌어다 놓기)은 2026-11-11 구현(설계: [T34 명세](docs/design/t34-workspace-tabs-spec.md), 결정 A-96~A-99), T36 A-56 나머지 삭제 정리(서명·재인증, 체크포인트, 복사 한 노트 제한, 프로젝트 `CLOSED`, 자료 묶음)는 2026-11-13 구현(설계: [T36 명세](docs/design/t36-a56-cleanup-spec.md), 결정 A-101~A-104), A-105(2026-11-13)로 구버전 데이터 호환(백업 복원 때 옛 형식 변환·`test_upgrade.sh`·옛 서명·체크포인트 테이블)을 삭제(실제 옛 데이터 없음), T37 보고서 본문 표 서식·병합은 2026-11-13 구현(설계: [T37 명세](docs/design/t37-result-table-format-spec.md), 결정 A-106), 2026-11-17 A-107~A-118 확정(플랫 디자인·화면 공통 UX) 중 T38 플랫 디자인 바탕(5색·그림자 없음·버튼 위계·`Hint`)은 2026-11-17 구현(설계: [T38~T42 명세](docs/design/t38-t42-flat-ux-spec.md), D-43, `DESIGN.md`는 Flat Five로 다시 씀), T39 공통 피드백(오류 배너·로딩 버튼·3초 완료 화면·스낵바)은 2026-11-17 구현(D-44), T40(런처 전환·내보내기 창·의견 스레드)·T41(진행 순서 사이드바)·T42(사용 방법 코치마크)는 2026-11-17 구현(D-45~D-47), 2026-11-18 A-119(사이드바 접힘 기본·홈 제외·보기 도구 아이콘)와 T43 A-120~A-122(화면 용어 ‘보고서’·새 보고서 FAB·코치마크 대상 모양) 구현, 2026-11-19 A-123(보고서 편집 탭 이름·머리 버튼 순서·본문 도구 아이콘과 툴팁, `결과 상태` 서버까지 삭제 — 마이그레이션 `notes 0007`)·A-124(불러오기 마법사 모달·글자 크기 토큰)·A-125(입력칸 옆 버튼 정렬 `.field-row`)·A-126(템플릿 세 구역)·A-127(프로젝트 코드 영문 대문자·숫자)·A-128(작성 중 보고서 삭제는 사유 없이 확인 창)·A-129(불러오기 아이콘·표 옮기기)·A-130(모든 화면 공통 배치, T44: [명세](docs/design/t44-screen-consistency-spec.md)) 구현, 2026-11-20 T45 화면 다듬기(A-131~A-135: 간격 토큰·사이드바 번호·사용자·권한 용어와 이니셜 툴팁·알림 화면 체크박스, [명세](docs/design/t45-ui-polish-spec.md)) 구현, 같은 날 A-136(알림 읽음 되돌리기 없음)·A-137(휴대폰 폭) 구현, T46 알림 화면 구역·정리와 보고서 열람 화면 공유·이미지 복사·당연한 말 삭제(A-138~A-144, [명세](docs/design/t46-notifications-report-read-spec.md)) 구현, T47 배합표 새 행 일괄 저장·잠금·창, 입력 안내 자리, 알림 팝오버, 툴팁 두 종류, 부드러운 말투, 필수 `*`(A-145~A-151, [명세](docs/design/t47-formulation-notifications-tone-spec.md)) 구현, 같은 날 A-152(로그인 화면 체크박스·`*` 삭제와 링크 정렬, `내 실험만` 삭제, 화면 설정 창 저장 버튼 자리) 구현, 2026-11-20 T50 탭 사이드바(진행 순서 사이드바 삭제, 열린 탭을 왼쪽 사이드바로, 아래에 계정·사용 방법·설정, 휴대폰은 ☰ 서랍, A-119의 사이드바 부분을 대체)를 구현(설계: [T50 명세](docs/design/t50-tab-sidebar-spec.md), 결정 A-153·D-73, 임시 기준 O-91~O-94는 책임자 결정 전) — [기획안 구현 계획](docs/plans/sketch-pages-plan.md).** 시험 증빙: [docs/release-evidence/2026-10-19-mvp-local.md](docs/release-evidence/2026-10-19-mvp-local.md). 승인된 저장소: `https://github.com/jungom3123/e-labnote` (비공개, 기본 브랜치 `main`). 이 폴더를 저장소 최상위로 쓴다(`docs/`·`backend/`·`frontend/`·`ops/`). 로컬 시험: `cd backend && .venv/Scripts/python -m pytest -q`, `cd frontend && npm run test:e2e`. 코드로 메울 수 있는 출시 차단 항목은 2026-10-20 보강 완료(남은 것은 운영 결정·검토 환경 시험). 기본 시험 DB는 SQLite, `ELN_TEST_PG=1`이면 내장 PostgreSQL(pgserver)로 같은 시험과 병렬 시험을 돌린다.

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
2. 보고서(노트)는 프로젝트에 묶이지 않고 여러 프로젝트의 실험을 담는다. 실험·배합은 한 프로젝트에 속한다(A-51).
3. 초안은 바로 저장 가능. 나머지 필수 검사는 **제출** 시에만 한다.
4. 보고서의 포함 실험은 미선택 / 실험 있음 / 명시적 없음을 구분한다. 제출에는 실험 하나 이상 또는 명시적 없음 필요(A-51).
5. 제출 개정본·원본 파일 바이트·감사기록은 덮어쓰지 않는다. 정정은 새 개정본.
6. 권한은 모든 요청에서 서버가 검사한다(기본 거부). UI 숨김은 보안이 아니다.
7. 원본 파일 바이트는 덮어쓰지 않고 보존한다. 로그인한 사람은 원본을 열람·다운로드한다(A-55).
8. 실험일(업무일)과 서버 기록시각은 별개. 과거 날짜 기록이 작성시각을 소급하지 않는다.
9. 여러 노트 작업은 노트별로 독립 처리하고, 한 노트의 저장·제출은 원자적으로 처리한다.
10. 비활성화·보관은 과거 작성자·서명·출처 관계를 지우지 않는다.

> 규칙 2·3·4·7은 2026-11-09(A-51·A-55)에 바뀌었다. 규칙 5의 서명 항목은 A-105(2026-11-13)로 옛 서명 테이블을 지워 뺐다. **규칙 7(원본 열람·다운로드는 로그인 사용자 전원)은 T35로 2026-11-10 구현됐다.** **규칙 2·3·4(보고서는 프로젝트 없이 생성·포함한 실험 목록·제출 검사)는 T32로 2026-11-11 구현됐다.** T32 이전에 만든 옛 노트는 프로젝트·번호(`PAM-0001`)·대표 실험·배합 값을 그대로 가진 채 읽힌다(규칙 1·10). 새 보고서 번호는 `{이니셜}-{yymmdd}-{n}`(A-84).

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
