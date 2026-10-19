# 제품 패키지 시험 증빙 — 1.0.0

> 상태: 자동·실측 시험 근거(로컬 Windows) · 출시 승인 아님 · 갱신: 2026-10-20 · 관련 문서: [판매 출시 점검표](../product-package/release-checklist.md), [설치·운영 안내서](../product-package/install-and-operations.md), [MVP 시험 증빙](2026-10-19-mvp-local.md)

브랜치 `test/sellable-product`(병합하지 않음)에서 실제로 실행한 결과다. 인수 시험 표의 AT-082~AT-086 상태는 아래 근거로 적었다. 검토 환경·고객 환경 시험이 아니다.

## 1. 환경

| 항목 | 값 |
|---|---|
| OS | Windows 10 Education 10.0.19045 |
| Python | 3.10.0(설치 시 기본 pip 21 포함 확인) |
| DB | PostgreSQL 16.2(pgserver 0.1.4 내장 실행 파일) |
| 웹 서버 | cheroot 11.1.2, TLS는 cryptography 50.0.2로 발급한 사설 CA 인증서 |
| 화면 | Vite 빌드(`frontend/dist`) |

## 2. 실측 결과

| 시험 | 방법 | 결과 |
|---|---|---|
| 깨끗한 설치 | `git archive`로 만든 복사본 + `frontend/dist`에서 `setup.cmd` | 통과(29초). 첫 시도에서 결함 발견 → 수정(4장) |
| 수명주기 | 깨끗한 설치의 가상 환경으로 `ops/product/smoke.py`: init → start → HTTP 로그인 → 프로젝트·노트 생성 → `eln backup`(복구 시험 포함) → stop(DB 종료 확인) → 새 폴더 `eln restore --like` → start → 같은 계정·노트 열람 → stop | 통과(67초) |
| HTTPS | `eln tls` 후 start, 사설 CA로 검증한 HTTPS 요청 | 인증서 검증 통과, HSTS `max-age=3600`, CSRF 쿠키 Secure, 평문 HTTP 연결 거부 |
| 업그레이드 | 알림 앱 마지막 DB 변경을 되돌린 뒤 start | `pre-upgrade-…-to-1.0.0.dump` 생성 후 변경 적용, `migrate --check` 통과 |
| 화면 제공 | 실행 서버에 HTTP 요청 | index CSP·`no-cache`, assets `text/javascript`, `..%2f` 경로 404 |
| 대상 데이터 폴더 | `C:\Users\pwns3\Desktop\vibe coding\enote-db-test`에 `eln init` → `eln.cmd start`(공백 포함 경로) → 관리자 로그인 → `eln backup` | 운영 화면 DB·원본 저장소·작업 처리·용량·백업·복구 시험 **정상**. 보안·운영 **경고**(외부 악성코드 검사기 미연결), 서버 시간 **미점검**(동기화 확인 수단 없음) |

## 3. 자동 시험

| 범위 | 결과 |
|---|---|
| 백엔드 `pytest -q` | 304 passed·6 skipped(SQLite). 제품 실행기 17건(`tests/product`), 계정 관리 3건 추가 |
| 프론트 형 검사·lint | 오류 0 |
| 프론트 단위 | 6 passed |
| UI(e2e) | 34 passed(계정 관리 시나리오 포함) |
| CI | 6장 참고(확인 전) |

## 4. 실측으로 찾아 고친 결함

1. **pg_ctl 출력 파이프** — 출력을 잡으면 postgres 자식 프로세스가 파이프를 물려받아 `eln init`이 끝나지 않았다. 출력은 버리고 오류는 `logs/postgres.log`로 본다.
2. **한국어 Windows의 pip** — Python 3.10 기본 pip이 requirements 파일의 한글 주석을 cp949로 읽다 실패했다. 실행 패키지 목록은 ASCII만 쓴다.
3. **e2e 링크 이름 충돌** — ‘설치 후 할 일’ 링크 이름이 메뉴의 ‘프로젝트’와 겹쳐 기존 시험이 깨졌다. 링크 글자를 ‘바로 가기’로 바꿨다.
4. **Windows 포트 중복 열기** — 이미 다른 서버가 쓰는 웹 포트로 두 번째 서버가 오류 없이 떴다(SO_REUSEADDR). 시작 전에 포트에 접속해 보고 쓰는 중이면 DB까지 정리하고 종료한다.
5. **경로 목록 순서** — 상태 확인 경로를 맨 앞에 두면 기존 경로 검사 시험의 가정이 깨졌다. include 뒤로 옮겼다.

## 5. 남은 한계

- 판매 계약·지원 정책·배포 형태·원격 지원(O-18~O-21)과 MVP 운영 결정은 코드로 정할 수 없다([판매 출시 점검표](../product-package/release-checklist.md)).
- 서버 시간 동기화 확인과 외부 악성코드 검사기는 연결하지 않았다(운영 화면에 그대로 표시).
- Windows 서비스 등록은 작업 스케줄러 안내만 있고 자동 등록하지 않는다(시스템 설정 변경).
- 대용량(수만 건·수십 GB) 백업·복구 시간은 측정하지 않았다. 복구 시험은 백업마다 하므로 자료가 매우 커지면 주기 조정이 필요할 수 있다.
- Linux 수명주기 시험은 CI에 넣었고 결과는 6장에 적는다.

## 6. CI 결과

푸시 직후 GitHub Actions 실행은 러너 대기(queued) 상태였다. 결과는 [PR #2](https://github.com/jungom3123/e-labnote/pull/2)의 검사 목록에서 확인한다. 이번 푸시부터 CI에 프론트 lint와 Linux 제품 수명주기 시험(`ops/product/smoke.py`)이 추가됐으며, Linux에서 처음 실행되는 시험이라 통과 여부는 아직 확인하지 않았다.
