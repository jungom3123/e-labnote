# 설치·운영 안내서

> 상태: 확정(위임 결정 A-34~A-38, 제품 1.0.0) · 갱신: 2026-10-20 · 관련 문서: [사용 안내서](user-guide.md), [출시 점검표](release-checklist.md), [제3자 구성요소 고지](../../THIRD_PARTY_NOTICES.md), [백업·복구 절차서](../../ops/runbooks/backup-restore.md)

케미존 전자연구노트(ELN) 서버를 연구실 PC 한 대에 설치하고 운영하는 방법이다. 연구원은 웹 브라우저로 접속하므로 연구원 PC에는 프로그램을 설치하지 않는다.

## 1. 구성 한눈에 보기

서버 PC 한 대가 아래를 모두 실행한다. `eln start` 한 번이면 순서대로 뜨고, 끌 때도 함께 꺼진다.

| 구성요소 | 역할 | 위치 |
|---|---|---|
| PostgreSQL 16(내장) | 기록·권한·감사기록 DB. 이 PC 안(127.0.0.1)에서만 접속을 받고 암호(scram-sha-256)를 요구한다 | `데이터폴더/pgdata` |
| 웹 서버 | 화면과 API 제공. 기본은 이 PC에서만 접속, 인증서를 두면 LAN에 HTTPS로 공개 | 프로그램 폴더 |
| 작업 처리기 | 첨부 검사·텍스트 추출. 멈추면 자동으로 다시 띄운다 | 프로그램 폴더 |
| 자동 백업 | 매일 정한 시각 백업 + 격리 환경 복구 시험, 최근 N개 보존 | `데이터폴더/backups`(변경 권장) |

**데이터 폴더 하나에 모든 자료가 있다.** 프로그램 폴더는 바꿔 끼워도 되고, 데이터 폴더는 백업 대상이다.

```text
데이터폴더/
  eln.json   설정과 비밀값(DB 암호·서명 키). 서버 관리자만 접근
  pgdata/    DB
  assets/    원본 첨부 파일
  backups/   자동 백업 세트(YYYYMMDDTHHMMSSZ)와 업그레이드 전 DB 덤프
  logs/      server.log, eln.log, worker.log, postgres.log
  tls/       LAN HTTPS 인증서(eln tls로 생성)
  run/       실행 잠금·종료 요청(지우지 않는다)
```

## 2. 요구 사항

| 항목 | 기준 |
|---|---|
| 서버 OS | Windows 10/11 64비트(검증), Linux x86-64(CI 검증) |
| Python | 필요 없음(배포 묶음에 포함). 소스 폴더 설치 때만 3.10 이상 |
| 사양(제안 목표) | 4코어·8 GB 메모리·SSD. 동시 10명 저장 p95 269 ms는 CI 측정값이며 운영 환경 측정은 아님 |
| 디스크 | 데이터 폴더 = 첨부 총량 + DB. 백업은 그 2배 이상을 **다른 디스크**에 |
| 브라우저 | 최신 Chrome·Edge(연구원 PC) |

## 3. 설치

1. 받은 `ChemizoneELN-버전-win64.zip`의 SHA-256 값이 함께 받은 `.sha256` 파일과 같은지 확인한다.

```bat
certutil -hashfile ChemizoneELN-1.0.0-win64.zip SHA256
```

2. 압축을 원하는 위치(예: `C:\ChemizoneELN`)에 푼다. Python 등 다른 프로그램을 설치할 필요가 없다. (소스 폴더로 받은 경우에는 `setup.cmd`를 먼저 실행한다. Python 3.10 이상이 필요하다.)
3. 데이터 폴더를 만든다. 첫 관리자 계정도 함께 만든다.

```bat
eln init --data "D:\ELN-data" --admin-login admin --admin-name "연구소장"
```

암호는 12자 이상이어야 하고 흔한 암호·숫자만으로 된 암호는 거부된다. 웹 포트를 바꾸려면 `--port 8443`를 붙인다. 데이터 폴더는 `D:\ELN-data`처럼 **짧은 경로**에 둔다. Windows 경로 길이 한도(260자) 때문에 백업 폴더 경로가 150자를 넘으면 `eln init`·`eln start`가 거부한다. `eln init`은 이 PC의 Microsoft Defender를 시험 검사해 동작하면 원본 검사에 자동 연결한다(‘악성코드 검사: Microsoft Defender 연결’). 서버 PC 실시간 백신이 감염 원본을 지우면 그 파일은 ‘격리됨’으로 확정되고 내려받을 수 없으며 백업 명세에 따로 기록된다.

4. 서버를 시작한다.

```bat
eln start --data "D:\ELN-data"
```

5. 서버 PC의 브라우저로 `http://127.0.0.1:8080/`에 접속해 로그인한다. 첫 화면의 **설치 후 할 일**을 따라 프로젝트·계정·권한을 준비한다.

## 4. 연구실 LAN에 공개하기(HTTPS)

기본값은 **서버 PC 안에서만** 접속된다. 다른 PC에서 쓰려면 HTTPS 인증서를 둔다. 암호화 없이 LAN에 여는 설정은 막혀 있다.

1. 서버 PC의 고정 IP(또는 이름)로 인증서를 만든다.

```bat
eln tls --data "D:\ELN-data" --name 192.168.0.10 --name eln-server
```

이 명령은 서버 전용 사설 인증기관(`tls\ca.crt`)과 서버 인증서를 만들고, 서버가 모든 네트워크 주소에서 접속을 받도록 설정을 바꾼다.

2. 서버를 다시 시작한다(`eln stop` → `eln start`).
3. **연구원 PC마다 한 번** `ca.crt`를 신뢰하도록 설치한다. `ca.crt`는 공개해도 되지만 `ca-key.pem`·`key.pem`은 서버 밖으로 옮기지 않는다.

```bat
certutil -user -addstore Root ca.crt
```

4. 서버 PC의 Windows 방화벽에서 웹 포트(기본 8080)의 인바운드를 **연구실 네트워크 대역에만** 허용한다(관리자 권한 필요).

```bat
netsh advfirewall firewall add rule name="Chemizone ELN" dir=in action=allow protocol=TCP localport=8080 remoteip=192.168.0.0/24
```

5. 연구원은 `https://192.168.0.10:8080/`으로 접속한다.

회사에서 발급한 인증서가 있으면 `tls\cert.pem`(인증서 체인)과 `tls\key.pem`(개인키)만 그 파일로 바꾸면 된다. HTTPS 역방향 프록시 뒤에 둘 때는 `eln.json`의 `behind_proxy`를 `true`로 하고 `bind`는 `127.0.0.1`로 둔다. 인터넷에 직접 공개하는 구성은 지원 범위가 아니다(O-02).

## 5. PC를 켜면 자동으로 시작

Windows 작업 스케줄러에 등록한다(관리자 권한). 로그인하지 않아도 실행되도록 서버 전용 Windows 계정을 쓰는 것을 권장한다.

```bat
schtasks /Create /TN "Chemizone ELN" /SC ONSTART /RU "서버계정" /RP * /TR "\"C:\ChemizoneELN\eln.cmd\" start --data \"D:\ELN-data\""
```

데이터 폴더는 그 계정과 관리자만 읽고 쓸 수 있게 폴더 권한을 정한다(`eln.json`에 비밀값이 있다).

## 6. 매일 하는 일과 확인 위치

| 확인 | 위치 |
|---|---|
| 서버·DB·작업 처리·용량·백업·복구 시험·보안 상태 | 웹 **운영** 화면(관리자) |
| 실행 여부·상태 확인 응답 | `eln status --data …` |
| 오류 원인 | `logs\server.log`, `logs\eln.log`, `logs\worker.log`, `logs\postgres.log` |

운영 화면의 **경고**는 무시하지 않는다. 외부 악성코드 검사기가 연결되지 않았으면 ‘보안·운영’이 경고로 남는다(아래 9장). ‘서버 시간’은 `time_server`(기본 `pool.ntp.org`)와의 차이가 2초를 넘으면 경고, 시간 서버에 닿지 않으면 미점검이다. 경고가 뜨면 Windows 설정 → 시간 및 언어 → **지금 동기화**를 누른다.

## 7. 백업과 복원

### 자동 백업
서버가 켜져 있으면 매일 `backup_hour`(기본 02시) 이후 첫 1회 백업한다. 백업 중 약 수 초~수 분은 **점검 중**으로 저장이 잠시 막히고, 입력은 화면에 남아 다시 저장하면 된다. 백업이 끝나면 곧바로 **격리 임시 환경에 복원해 검증**하고 결과를 운영 화면 ‘복구 시험’에 기록한다. 완전한 백업 세트를 최근 `backup_keep`개(기본 14) 남기고 그보다 오래된 것만 지운다. 가장 최근 백업이 실패했으면 아무것도 지우지 않는다.

**백업은 다른 디스크에 둔다.** `eln.json`의 `backup_dir`를 예: `"E:\\ELN-backup"`으로 바꾸고 재시작한다. 같은 디스크의 백업은 디스크 고장에 대비가 되지 않는다. 주 1회 이상 백업 폴더를 외부 매체로 복사하는 것을 권장한다.

### 지금 백업

```bat
eln backup --data "D:\ELN-data"
```

### 복원
복원은 **항상 새 빈 폴더로** 한다. 운영 데이터 폴더를 덮어쓰지 않는다.

```bat
eln stop --data "D:\ELN-data"
eln restore --from "E:\ELN-backup\20261020T170000Z" --data "D:\ELN-data-restored" --like "D:\ELN-data"
eln start --data "D:\ELN-data-restored"
```

`--like`는 포트·공개 설정·인증서를 기존 폴더에서 가져온다. 비밀값과 DB 암호는 새로 만든다. 복원 직후 `logs\restore-evidence.json`에 검증 결과(개수·해시·서명 연결·원본 파일·대표 노트 열람·검색 재색인)가 남는다. 확인이 끝나면 새 폴더로 운영을 이어 가고, 옛 폴더는 원인 확인 뒤 보관한다.

## 8. 업그레이드

1. `eln backup`으로 최신 백업을 만든다.
2. `eln stop` 후 프로그램 폴더를 새 버전의 압축 해제본으로 바꾼다. 데이터 폴더는 그대로 둔다.
3. `eln start`. DB 구조 변경이 있으면 서버가 먼저 `backups\pre-upgrade-…-to-버전.dump`로 DB 전체를 덤프한 뒤 적용한다.

되돌릴 때는 옛 프로그램 폴더로 바꾸고 7장의 방법으로 업그레이드 전 백업 세트를 새 폴더에 복원한다. 덤프 파일은 DB 단독 비상 복구용이며(`pg_restore`) 기술 지원과 함께 쓴다.

## 9. 보안 설정

| 항목 | 기본값 | 바꾸는 곳 |
|---|---|---|
| 접속 범위 | 서버 PC 안에서만 | `eln tls`(LAN HTTPS) |
| 세션 | 8시간, 브라우저 종료 시 만료, HttpOnly·SameSite, HTTPS면 Secure·HSTS | 고정 |
| 로그인 실패 | 15분에 5회 실패 시 잠시 거부 | 고정 |
| 화면 보안 정책 | CSP(같은 출처 스크립트만), 프레임 금지, nosniff | 고정 |
| 악성코드 검사 | `eln init`이 Microsoft Defender를 시험 검사해 동작하면 자동 연결. 없거나 꺼져 있으면 구조 검사만(경고 표시) | `eln scanner --data … [--command "검사 명령 {file}" \| --off]`. 명령은 깨끗한 시험 파일 검사를 통과해야 저장되며 서버를 다시 시작하면 적용 |
| 서버 시간 점검 | `pool.ntp.org`와 SNTP 비교(UDP 123) | `eln.json`의 `time_server`. 내부 NTP 주소 또는 빈 값(점검 안 함) |
| 첨부 최대 크기 | 50 MiB | 고정(O-12) |

암호 분실: 사용자는 로그인 화면의 **암호를 잊었어요**로 요청하고, 관리자는 **사용자** 화면에서 재설정 링크를 발급해 본인에게 직접 전달한다. 관리자 본인이 암호를 잊었으면 서버 PC에서 다른 관리자 계정으로 링크를 발급하거나 다음을 실행한다.

```bat
eln manage --data "D:\ELN-data" -- changepassword admin
```

## 10. 문제 해결

| 증상 | 확인 |
|---|---|
| `eln start`가 “이미 서버가 실행 중” | 다른 창에서 실행 중이다. `eln status`로 확인, `eln stop`으로 종료 |
| “PostgreSQL 시작 실패” | `logs\postgres.log`. 포트 충돌이면 `eln.json`의 `db_port`를 빈 포트로 바꾼다 |
| 웹 포트 사용 중 | `eln.json`의 `port` 변경 후 재시작 |
| 화면이 “화면 파일이 없습니다” | 배포 폴더에 `frontend\dist`가 빠졌다. 배포본을 다시 받는다 |
| 연구원 PC에서 “안전하지 않음” 경고 | 그 PC에 `ca.crt`가 설치되지 않았거나, 접속 주소가 `eln tls --name`에 없다 |
| 운영 화면 ‘작업 처리’ 경고 | `logs\worker.log`. 서버가 자동으로 다시 띄우지만 반복되면 지원 요청 |
| 백업 실패 | `logs\eln.log`의 “자동 백업 실패”, 백업 디스크 여유 공간 |

지원 요청 때는 `eln status` 출력과 `logs` 폴더를 보낸다. `eln.json`과 `tls\*.pem`은 보내지 않는다.
