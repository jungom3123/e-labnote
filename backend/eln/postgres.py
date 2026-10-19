"""데이터 폴더 안의 PostgreSQL(내장 16.x 바이너리) 초기화·기동·정지.

이 PC에서만(127.0.0.1) 접속을 받고 모든 접속에 scram-sha-256 암호를 요구한다.
앱은 슈퍼유저가 아닌 `eln_app` 역할로 `eln` DB에 접속한다.
"""
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from eln.config import Config

APP_ROLE, APP_DB, SUPER_ROLE = "eln_app", "eln", "eln_super"


def bin_dir() -> Path:
    import pgserver

    return Path(pgserver.__file__).parent / "pginstall" / "bin"


def _exe(name: str) -> str:
    return str(bin_dir() / (name + (".exe" if os.name == "nt" else "")))


def _ensure_timezone_db() -> None:
    # Windows용 내장 배포본에는 시간대 DB가 없다 → 같은 TZif 형식인 tzdata 패키지 파일을 채운다
    import tzdata

    tzdir = bin_dir().parent / "share" / "postgresql" / "timezone"
    if not tzdir.exists():
        shutil.copytree(Path(tzdata.__file__).parent / "zoneinfo", tzdir)


def _run(args, **kw) -> subprocess.CompletedProcess:
    return subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace", **kw)


def _check(res: subprocess.CompletedProcess, what: str) -> None:
    if res.returncode != 0:
        raise RuntimeError(f"{what} 실패({res.returncode}): {(res.stderr or res.stdout).strip()[-2000:]}")


def initialized(cfg: Config) -> bool:
    return (cfg.pgdata / "PG_VERSION").exists()


def init_cluster(cfg: Config) -> None:
    """빈 pgdata에 클러스터를 만들고, 앱 역할·DB를 준비한다."""
    if initialized(cfg):
        raise RuntimeError(f"이미 DB가 있습니다: {cfg.pgdata}")
    _ensure_timezone_db()
    cfg.logs.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        pwfile = Path(tmp) / "pw"
        pwfile.write_text(cfg.db_super_password, encoding="utf-8")
        res = _run([_exe("initdb"), "-D", str(cfg.pgdata), "-U", SUPER_ROLE, f"--pwfile={pwfile}", "--encoding=UTF8",
                    "--locale=C", "--auth-host=scram-sha-256", "--auth-local=scram-sha-256", "--data-checksums"])
    _check(res, "initdb")
    with open(cfg.pgdata / "postgresql.conf", "a", encoding="utf-8") as f:
        f.write(f"\n# 케미존 ELN\nlisten_addresses = '127.0.0.1'\nport = {cfg.db_port}\n"
                "password_encryption = 'scram-sha-256'\ntimezone = 'UTC'\nlog_timezone = 'UTC'\n")
    start(cfg)
    try:
        sql = (f"CREATE ROLE {APP_ROLE} LOGIN PASSWORD '{_sql_literal(cfg.db_password)}';"
               f"CREATE DATABASE {APP_DB} OWNER {APP_ROLE} ENCODING 'UTF8' TEMPLATE template0;")
        for stmt in sql.split(";")[:-1]:
            _check(psql(cfg, stmt, user=SUPER_ROLE, db="postgres"), "역할·DB 생성")
    finally:
        stop(cfg)


def _sql_literal(value: str) -> str:
    return value.replace("'", "''")


def psql(cfg: Config, sql: str, user=APP_ROLE, db=APP_DB) -> subprocess.CompletedProcess:
    pw = cfg.db_super_password if user == SUPER_ROLE else cfg.db_password
    env = {**os.environ, "PGPASSWORD": pw}
    return _run([_exe("psql"), "-h", "127.0.0.1", "-p", str(cfg.db_port), "-U", user, "-d", db,
                 "-v", "ON_ERROR_STOP=1", "-qAt", "-c", sql], env=env)


def running(cfg: Config) -> bool:
    return initialized(cfg) and _run([_exe("pg_ctl"), "status", "-D", str(cfg.pgdata)]).returncode == 0


def start(cfg: Config) -> bool:
    """이미 실행 중이면 False(정지 책임 없음), 이번에 띄웠으면 True."""
    if running(cfg):
        return False
    _ensure_timezone_db()
    cfg.logs.mkdir(parents=True, exist_ok=True)
    # pg_ctl은 자식 postgres를 띄우고 바로 끝난다. 콘솔 Ctrl+C가 DB까지 바로 죽이지 않도록 새 프로세스 그룹으로 띄운다.
    # 출력 파이프를 잡으면 postgres가 그 파이프를 물려받아 끝나지 않으므로 출력은 버리고 오류는 로그 파일에서 본다.
    flags = subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0
    code = subprocess.run([_exe("pg_ctl"), "start", "-D", str(cfg.pgdata), "-l", str(cfg.logs / "postgres.log"), "-w", "-t", "60"],
                          stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=flags).returncode
    if code != 0:
        raise RuntimeError(f"PostgreSQL 시작 실패({code}). {cfg.logs / 'postgres.log'}를 확인하세요.")
    return True


def stop(cfg: Config) -> None:
    if running(cfg):
        _check(_run([_exe("pg_ctl"), "stop", "-D", str(cfg.pgdata), "-m", "fast", "-w", "-t", "60"]), "PostgreSQL 정지")


def django_database(cfg: Config) -> dict:
    return {"ENGINE": "django.db.backends.postgresql", "NAME": APP_DB, "USER": APP_ROLE, "PASSWORD": cfg.db_password,
            "HOST": "127.0.0.1", "PORT": str(cfg.db_port), "CONN_MAX_AGE": 60, "CONN_HEALTH_CHECKS": True}


def dump(cfg: Config, target) -> None:
    """DB 전체 덤프(pg_dump 사용자 지정 형식). 업그레이드 전 안전장치 — 복원은 pg_restore."""
    env = {**os.environ, "PGPASSWORD": cfg.db_password}
    _check(_run([_exe("pg_dump"), "-h", "127.0.0.1", "-p", str(cfg.db_port), "-U", APP_ROLE, "-d", APP_DB,
                 "-Fc", "-f", str(target)], env=env), "pg_dump")
