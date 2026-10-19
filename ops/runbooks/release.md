# 출시 절차서

> 상태: 설계 제안(운영 환경 미구성) · 갱신: 2026-10-19 · 관련 문서: [인수 시험·운영](../../docs/testing/acceptance-and-operations.md) 8·9장, [시험 증빙](../../docs/release-evidence/2026-10-19-mvp-local.md), [백업·복구 절차서](backup-restore.md)

## 1. 출시 전

1. CI(`.github/workflows/ci.yml`)가 대상 커밋에서 모두 통과했는지 확인한다. 확인 범위는 비밀정보 검사, 백엔드(SQLite·PostgreSQL 18), 복구 시험, 프론트 형 검사·단위·UI 시험이다.
2. 출시 체크리스트의 승인 항목(O-01·02·07·08·09·10·11·12·13)이 결정됐는지 확인한다. 미정 항목에 걸린 운영 기능은 켜지 않는다.
3. 운영 DB 기준으로 백업 세트를 만들고, 격리 환경에서 복구 시험을 통과시킨다([백업·복구 절차서](backup-restore.md)).
4. 앱 버전, 스키마 변경, 원본 저장 영향, 최근 유효 백업, 복구 방법을 출시 기록에 적는다.

## 2. 배포

제품 설치는 [설치·운영 안내서](../../docs/product-package/install-and-operations.md)의 `setup.cmd` → `eln init` → `eln start`를 따른다. 비밀값은 데이터 폴더의 `eln.json`에서 만들어지고, DB 변경은 시작 때 덤프 후 자동 적용된다. 아래는 별도 서버(Linux·외부 PostgreSQL) 구성용이다.

1. 비밀값(`DJANGO_SECRET_KEY`, DB 암호)은 운영 비밀 저장소에서 주입한다. 저장소·로그에 넣지 않는다.
2. `DJANGO_DEBUG`는 설정하지 않는다. `DJANGO_ALLOWED_HOSTS`를 지정하고 HTTPS 프록시 뒤에서 실행한다.
3. `python manage.py migrate` → 웹 프로세스 → `python manage.py run_worker`(별도 프로세스) 순으로 띄운다.
4. 최초 관리자는 `python manage.py createsuperuser`로 만든다. 일반 계정은 화면이나 API의 초기 계정 발급으로 만든다.

## 3. 배포 후 점검

로그인, 권한, 노트 읽기, 초안 저장, 제출·검토, 첨부 업로드·검사, 검색, 운영 대시보드(작업 처리 정상·백업·복구 시험 상태)를 확인한다. 점검용 기록은 시험 기록으로 표시해 실제 연구 결과와 구분한다.

## 4. 되돌리기

데이터를 바꾼 마이그레이션은 코드만 되돌려서는 복구되지 않는다. 구버전 호환 경로가 없으면 마지막 유효 백업 세트로 격리 복원·검증한 뒤 전환한다.
