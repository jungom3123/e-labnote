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
| 배포 묶음 | `ops/product/build_release.py` → `ChemizoneELN-1.0.0-win64.zip`(39 MiB, Python 3.10 내장). 공백 포함 경로에 풀고 묶음 안 Python만으로 `smoke.py` | 통과(78초). `eln.cmd --version`·오류 안내 확인 |
| HTTP 부하 | `ops/product/load.py`: 실제 서버에 연구원 계정 N명(계정 발급→링크로 암호→Author 권한), 동시 시작 후 초안 저장(If-Match)·번호 검색 반복 | 10명×30회: 저장 p50 180·p95 230·최대 676 ms, 검색 p95 119 ms, 오류 0/600. 30명×20회: 저장 p95 618 ms, 검색 p95 402 ms, 오류 0/1,200 |
| 복구 시간 | 합성 노트 2,000건(본문·결과 포함, 첨부 없음) 데이터 폴더 | `eln backup`(복구 시험 포함) 25초, 백업 세트 11 MB, `eln restore` 새 폴더 복원·검증 40초(6개 점검 PASS) |
| 대상 데이터 폴더 | `C:\Users\pwns3\Desktop\vibe coding\enote-db-test`에 `eln init` → `eln.cmd start`(공백 포함 경로) → 관리자 로그인 → `eln backup` | 운영 화면 DB·원본 저장소·작업 처리·용량·백업·복구 시험 **정상**. 보안·운영 **경고**(외부 악성코드 검사기 미연결), 서버 시간 **미점검**(동기화 확인 수단 없음) → 7장에서 해소 |

## 3. 자동 시험

| 범위 | 결과 |
|---|---|
| 백엔드 `pytest -q` | 304 passed·6 skipped(SQLite). 제품 실행기 17건(`tests/product`), 계정 관리 3건 추가 |
| 프론트 형 검사·lint | 오류 0 |
| 프론트 단위 | 6 passed |
| UI(e2e) | 35 passed(계정 관리, 늦은 응답 중 커서 보존 포함) |
| CI | 6장: 5개 작업 모두 통과(Linux·Windows 수명주기 포함) |

## 4. 실측으로 찾아 고친 결함

1. **pg_ctl 출력 파이프** — 출력을 잡으면 postgres 자식 프로세스가 파이프를 물려받아 `eln init`이 끝나지 않았다. 출력은 버리고 오류는 `logs/postgres.log`로 본다.
2. **한국어 Windows의 pip** — Python 3.10 기본 pip이 requirements 파일의 한글 주석을 cp949로 읽다 실패했다. 실행 패키지 목록은 ASCII만 쓴다.
3. **e2e 링크 이름 충돌** — ‘설치 후 할 일’ 링크 이름이 메뉴의 ‘프로젝트’와 겹쳐 기존 시험이 깨졌다. 링크 글자를 ‘바로 가기’로 바꿨다.
4. **Windows 포트 중복 열기** — 이미 다른 서버가 쓰는 웹 포트로 두 번째 서버가 오류 없이 떴다(SO_REUSEADDR). 시작 전에 포트에 접속해 보고 쓰는 중이면 DB까지 정리하고 종료한다.
5. **경로 목록 순서** — 상태 확인 경로를 맨 앞에 두면 기존 경로 검사 시험의 가정이 깨졌다. include 뒤로 옮겼다.

## 5. 남은 한계

- 판매 계약·지원 정책·배포 형태·원격 지원과 운영 결정은 위임 결정 A-34~A-38로 정했다([판매 출시 점검표](../product-package/release-checklist.md)). 코드 서명 인증서는 사지 않았다(SHA-256 확인으로 대체).
- ~~서버 시간 동기화 확인과 외부 악성코드 검사기는 연결하지 않았다.~~ → 7장에서 해소(D-32·D-33). EICAR 실측은 8장.
- Windows 서비스 등록은 작업 스케줄러 안내만 있고 자동 등록하지 않는다(시스템 설정 변경).
- 2,000건·첨부 없음까지 측정했다. 첨부가 수십 GB가 되면 백업·복구 시험 시간이 파일 복사 시간만큼 늘어난다(디스크 속도 비례). 복구 시험은 백업마다 하므로 그 규모에서는 주기 조정을 검토한다.

## 6. CI 결과

GitHub Actions 실행 39286497500(커밋 `973fd64`, 2026-10-19T16:34Z~16:38Z): 5개 작업 모두 통과.

| 작업 | 결과 |
|---|---|
| secret-scan | 통과 |
| backend (sqlite) | 304 passed·6 skipped, 새 환경 복구 시험·구버전 데이터 호환 시험 통과 |
| backend (postgres) | PostgreSQL 18 서비스 컨테이너에서 310 passed |
| frontend | 형 검사·lint·단위 6·UI 35 passed, **Linux 제품 수명주기 시험 통과** |
| windows-bundle | Python 내장 배포 묶음 빌드 → 공백 포함 경로에 풀어 **묶음 안 Python만으로 수명주기 시험 통과**, 묶음 zip을 7일 보관 산출물로 업로드 |

## 7. 남은 경고 해소 (2026-10-20, 같은 브랜치)

| 시험 | 방법 | 결과 |
|---|---|---|
| Defender 자동 연결 | `ops/product/smoke.py` 새 데이터 폴더에서 `eln init` → 원본 업로드(HTTP) → 작업 처리기 검사 | `scan_engine` = `external:mpcmdrun.exe`, CLEAN. 전체 수명주기 통과(66초) |
| 검사기 연결 명령 | `eln scanner --data enote-db-test`(자동 감지) | Defender 명령 저장. 시험 검사 실패 명령은 저장 거부(자동 시험) |
| 서버 시간 | 이 PC에서 SNTP 측정 | `time.windows.com` 응답 없음(UDP), `pool.ntp.org`·`time.google.com`·`time.bora.net` 약 +0.14초 → 기본값 `pool.ntp.org` |
| 대상 데이터 폴더 재확인 | `enote-db-test`에서 `eln start` → 운영 화면 수집 → `eln stop` | **8개 카드 모두 정상**(보안·운영: 외부 검사기, 서버 시간: 차이 +0.1초). 종료 후 DB까지 내려감 확인 |
| 자동 시험 | `pytest -q` | 311 passed·6 skipped(검사 명령 `{file}` 자리·엔진별 종료 코드, SNTP 정상·경고·미동기화·응답 없음, 따옴표 경로, 검사 명령 시험 후 저장) |

`enote-db-test`에 `초기-관리자-암호.txt`(평문)가 남아 있다. 제품이 만든 파일이 아니며(초기 설치 때 수동 작성), 첫 로그인 후 암호를 바꾸고 지워야 한다.

## 8. 악성 시험 파일(EICAR) 실측과 고친 결함 (2026-10-20)

EICAR 표준 시험 문자열(무해)을 짧은 임시 데이터 폴더(`eln init`, Defender 자동 연결)에 업로드했다. 시험 후 폴더는 지웠다.

| 단계 | 결과 |
|---|---|
| 깨끗한 파일 | CLEAN, `external:mpcmdrun.exe`, 내려받기 가능 |
| EICAR 파일 | 저장 직후 Windows 실시간 보호가 열기를 막고(OSError errno 22, winerror 없음) 이어서 삭제 → **QUARANTINED**(`os-antivirus`, `REMOVED_BY_ANTIVIRUS`), 내려받기 거부 |
| 그 뒤 `eln backup` | 백업 SUCCESS·복구 시험 SUCCESS. 명세에 원본 1·누락 0·백신 제거 1 |
| 긴 경로 데이터 폴더 | 백업 폴더 경로 171자 → `eln init`이 이유와 함께 거부, 아무것도 만들지 않음 |
| 회귀 | `pytest -q` 316 passed·6 skipped, `smoke.py` 통과(업로드 검사 `external:mpcmdrun.exe`), e2e 35 passed, 비밀정보 0건 |

실측으로 찾아 고친 결함(4장에 이어):

6. **백신이 지운 원본** — 검사 작업이 파일을 읽지 못해 재시도만 반복했고 원본은 ‘검사 대기’에 머물렀다. 그 뒤 모든 백업이 원본 누락으로 INCOMPLETE가 되어 운영 화면 경고가 계속되고 오래된 백업 정리도 멈췄다. 백신 차단(파일 없음·EINVAL·Windows 바이러스 오류 225/226)은 격리로 확정하고, 백업·복원 검증은 이 원본을 누락이 아닌 ‘백신 제거’로 기록한다. 권한 오류 같은 일시 오류는 계속 재시도한다.
7. **읽을 수 없는 원본 하나가 백업 전체를 실패시킴** — 원본 복사 중 오류가 나면 백업 세트가 FAILED였다. 해당 원본만 누락(사유 포함)으로 남기고 나머지는 백업한다.
8. **Windows 경로 길이** — 데이터 폴더 경로가 길면(백업 파일 경로 261자) 원본 복사가 FileNotFoundError로 실패해 매번 INCOMPLETE였다(긴 경로 지원 꺼짐이 Windows 기본값). 설정 검사에서 백업 폴더 경로 150자 초과를 미리 거부한다.
9. **관리자 홈 레이아웃 밀림** — ‘설치 후 할 일’이 서버 응답 3개를 기다린 뒤 화면 맨 위에 나타나 ‘노트 추가’ 버튼을 아래로 밀었다. 그 사이 클릭이 빗나가 새 노트 카드가 생기지 않았다(CI e2e 자동저장 시험 2건이 두 번 연속 실패해 발견, 로컬에서는 통과). 영역을 본문 아래로 옮겼고, `/operations` 응답을 1.5초 늦춰도 버튼 위치가 같은지 재는 e2e를 추가했다(수정 전 코드에서 실패 확인). e2e 36 passed.
10. **‘노트 추가’ 버튼 깜빡임(9번의 실제 근본 원인)** — 9번을 고친 뒤 문서만 바꾼 커밋에서도 같은 e2e가 실패했다. 하루 작성 화면이 권한 목록과 프로젝트 목록을 따로 불러오는데, 권한이 먼저 오면 프로젝트가 오기 전까지 ‘쓸 수 있는 프로젝트 없음’으로 계산되어 버튼이 잠깐 꺼졌고 그 순간의 클릭은 무시됐다. 두 목록이 모두 온 뒤에만 판단하게 고쳤다. 프로젝트 응답을 2초 늦춰 재현하는 e2e를 추가했다(수정 전 실패·수정 후 통과 확인). e2e 37 passed.
