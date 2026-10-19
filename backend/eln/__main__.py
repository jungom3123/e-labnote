"""케미존 ELN 서버 명령.

    eln init    --data 폴더   새 데이터 폴더(설정·DB) 만들기와 첫 관리자 계정 발급
    eln start   --data 폴더   DB·웹·작업 처리기·자동 백업 실행(Ctrl+C 또는 `eln stop`으로 종료)
    eln stop    --data 폴더   실행 중인 서버에 종료 요청
    eln status  --data 폴더   실행 상태
    eln backup  --data 폴더   지금 백업 세트 만들기(+복구 시험)
    eln restore --data 새폴더 --from 백업세트 [--like 기존폴더]   백업 세트를 새 데이터 폴더로 복원
    eln tls     --data 폴더 --name 192.168.0.10 [--name lab-server]   LAN HTTPS 인증서 발급·LAN 공개
    eln scanner --data 폴더 [--command "검사 명령 {file}" | --off]   악성코드 검사기 연결(기본: Microsoft Defender 자동 감지)
    eln manage  --data 폴더 -- 명령…   Django 관리 명령
"""
import argparse
import getpass
import json
import os
import sys
import urllib.request

from eln import __version__
from eln.config import ConfigError, create, load


def _data_arg(p):
    p.add_argument("--data", required=True, help="데이터 폴더(설정·DB·원본·백업·로그)")


def cmd_init(args) -> int:
    from eln import postgres, runtime

    from eln import scanner
    from eln.config import save

    cfg = create(args.data, port=args.port, db_port=args.db_port)
    print(f"설정 생성: {cfg.data_dir / 'eln.json'}")
    cfg.asset_scan_command = scanner.detect()
    save(cfg)
    print("악성코드 검사: " + ("Microsoft Defender 연결" if cfg.asset_scan_command else
                             "검사기를 찾지 못해 구조 검사만 합니다. 다른 백신은 `eln scanner --command`로 연결하세요."))
    print("DB 초기화 중…")
    postgres.init_cluster(cfg)
    started = postgres.start(cfg)
    try:
        runtime.manage(cfg, "migrate", "--noinput", check=True, quiet=True)
        password = os.environ.get("ELN_ADMIN_PASSWORD") or _ask_password()
        runtime.manage(cfg, "eln_create_admin", "--login", args.admin_login, "--name", args.admin_name,
                       check=True, env={"ELN_ADMIN_PASSWORD": password})
    finally:
        if started:
            postgres.stop(cfg)
    print(f"\n완료. 시작: eln start --data \"{cfg.data_dir}\"  →  http://127.0.0.1:{cfg.port}/")
    print("eln.json에는 비밀값이 들어 있습니다. 이 폴더는 서버 관리자만 접근하게 두세요.")
    return 0


def _ask_password() -> str:
    while True:
        a = getpass.getpass("첫 관리자 암호(12자 이상): ")
        if a == getpass.getpass("암호 확인: "):
            return a
        print("두 암호가 다릅니다. 다시 입력하세요.")


def cmd_start(args) -> int:
    from eln import runtime

    return runtime.serve(load(args.data))


def cmd_stop(args) -> int:
    from eln import runtime

    cfg = load(args.data)
    if not runtime.request_stop(cfg):
        print("실행 중인 서버가 없습니다.")
        return 1
    print("종료 요청을 보냈습니다.")
    return 0


def cmd_status(args) -> int:
    from eln import postgres, runtime

    cfg = load(args.data)
    info = {"version": __version__, "data": str(cfg.data_dir), "server_running": runtime.is_running(cfg),
            "db_running": postgres.running(cfg), "url": runtime.url(cfg), "transport": cfg.transport}
    try:
        with urllib.request.urlopen(runtime.url(cfg, "local") + "api/v1/health", timeout=5,
                                    context=runtime.local_ssl_context(cfg)) as r:
            info["health"] = json.loads(r.read())
    except Exception as e:  # noqa: BLE001 — 상태 표시만 한다
        info["health"] = f"응답 없음: {e.__class__.__name__}"
    print(json.dumps(info, ensure_ascii=False, indent=2))
    return 0 if info["server_running"] else 1


def cmd_backup(args) -> int:
    from eln import backups, postgres

    cfg = load(args.data)
    started = postgres.start(cfg)
    try:
        result = backups.run_backup(cfg, drill=not args.no_drill)
    finally:
        if started:
            postgres.stop(cfg)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result["backup"] == "SUCCESS" else 1


def cmd_restore(args) -> int:
    from eln import backups

    backups.restore_into_new(args.source, args.data, like=args.like)
    print(f"복원 완료: {args.data}. 확인 후 이 폴더로 `eln start`를 실행하세요.")
    return 0


def cmd_tls(args) -> int:
    from eln import tls
    from eln.config import save

    cfg = load(args.data)
    names = tls.issue(cfg, args.name)
    cfg.bind = "0.0.0.0"
    cfg.behind_proxy = False
    cfg.allowed_hosts = list(dict.fromkeys([*cfg.allowed_hosts, *names]))
    cfg.validate()
    save(cfg)
    print(f"HTTPS 인증서를 발급했습니다: {', '.join(names)}")
    print(f"1) 서버를 다시 시작하세요. 접속 주소: https://{names[0]}:{cfg.port}/")
    print(f"2) 연구원 PC마다 {cfg.data_dir / 'tls' / 'ca.crt'} 를 '신뢰할 수 있는 루트 인증 기관'에 한 번 설치하세요(설치 안내서 참고).")
    print(f"3) Windows 방화벽에서 TCP {cfg.port} 포트 인바운드를 연구실 네트워크에만 허용하세요.")
    return 0


def cmd_scanner(args) -> int:
    from eln import scanner
    from eln.config import save

    cfg = load(args.data)
    if args.off:
        cfg.asset_scan_command = ""
    else:
        command = args.command or scanner.detect()
        if not command or not scanner.probe(command):
            print("검사 명령이 깨끗한 시험 파일을 정상(종료 코드 0)으로 검사하지 못했습니다. 설정을 바꾸지 않았습니다.")
            return 1
        cfg.asset_scan_command = command
    save(cfg)
    print(f"악성코드 검사 명령: {cfg.asset_scan_command or '(없음 — 구조 검사만)'}. 서버를 다시 시작하면 적용됩니다.")
    return 0


def cmd_manage(args) -> int:
    from eln import postgres, runtime

    cfg = load(args.data)
    started = postgres.start(cfg)
    try:
        return runtime.manage(cfg, *[a for a in args.rest if a != "--"]).returncode
    finally:
        if started:
            postgres.stop(cfg)


def main(argv=None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if not stream.isatty():  # 파일·파이프로 보낼 때도 한글이 깨지지 않게
            stream.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(prog="eln", description=f"케미존 전자연구노트 서버 {__version__}")
    parser.add_argument("--version", action="version", version=__version__)
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("init", help="새 데이터 폴더 만들기")
    _data_arg(p)
    p.add_argument("--port", type=int, default=8080)
    p.add_argument("--db-port", type=int, help="DB 내부 포트(기본: 54329부터 빈 포트)")
    p.add_argument("--admin-login", default="admin")
    p.add_argument("--admin-name", default="관리자")
    p.set_defaults(fn=cmd_init)
    for name, fn, text in (("start", cmd_start, "서버 실행"), ("stop", cmd_stop, "서버 종료 요청"), ("status", cmd_status, "상태")):
        p = sub.add_parser(name, help=text)
        _data_arg(p)
        p.set_defaults(fn=fn)
    p = sub.add_parser("backup", help="지금 백업")
    _data_arg(p)
    p.add_argument("--no-drill", action="store_true", help="백업 뒤 복구 시험을 건너뜀")
    p.set_defaults(fn=cmd_backup)
    p = sub.add_parser("restore", help="백업 세트를 새 데이터 폴더로 복원")
    p.add_argument("--data", required=True, help="새(비어 있는) 데이터 폴더")
    p.add_argument("--from", dest="source", required=True, help="백업 세트 폴더")
    p.add_argument("--like", help="포트·공개 설정을 가져올 기존 데이터 폴더(비밀값은 새로 만든다)")
    p.set_defaults(fn=cmd_restore)
    p = sub.add_parser("tls", help="LAN HTTPS 인증서 발급·LAN 공개")
    _data_arg(p)
    p.add_argument("--name", action="append", required=True, help="연구원이 접속할 서버 IP 또는 이름(여러 번 가능)")
    p.set_defaults(fn=cmd_tls)
    p = sub.add_parser("scanner", help="악성코드 검사기 연결")
    _data_arg(p)
    g = p.add_mutually_exclusive_group()
    g.add_argument("--command", help='검사 명령. 파일 자리는 {file}(없으면 맨 뒤). 위협 발견 종료 코드: ClamAV 1, Defender 2')
    g.add_argument("--off", action="store_true", help="외부 검사기를 끄고 구조 검사만")
    p.set_defaults(fn=cmd_scanner)
    p = sub.add_parser("manage", help="Django 관리 명령")
    _data_arg(p)
    p.add_argument("rest", nargs=argparse.REMAINDER)
    p.set_defaults(fn=cmd_manage)

    args = parser.parse_args(argv)
    try:
        return args.fn(args)
    except (ConfigError, RuntimeError, ValueError) as e:
        print(f"오류: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
