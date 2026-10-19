"""서버 실행: DB 기동 → 마이그레이션 → 작업 처리기 → 자동 백업 → 웹(cheroot)."""
import datetime as dt
import logging
import os
import ssl
import subprocess
import sys
import threading
import time
from pathlib import Path

from eln import __version__
from eln.config import Config

BACKEND = Path(__file__).resolve().parent.parent
log = logging.getLogger("eln")


def env_for(cfg: Config, extra=None) -> dict:
    env = {k: v for k, v in os.environ.items() if not k.startswith(("DJANGO_", "POSTGRES_", "SQLITE_", "ASSET_"))}
    return {**env, "ELN_DATA_DIR": str(cfg.data_dir), "PYTHONIOENCODING": "utf-8", **(extra or {})}


def manage(cfg: Config, *args, check=False, env=None, quiet=False) -> subprocess.CompletedProcess:
    res = subprocess.run([sys.executable, str(BACKEND / "manage.py"), *args], cwd=BACKEND, env=env_for(cfg, env),
                         capture_output=quiet, text=True, encoding="utf-8", errors="replace")
    if check and res.returncode != 0:
        raise RuntimeError(f"manage.py {args[0]} 실패: {(res.stderr or res.stdout or '').strip()[-2000:]}")
    return res


# ---- 단일 실행·종료 요청 ----

def _run_dir(cfg: Config) -> Path:
    d = cfg.data_dir / "run"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _lock(cfg: Config):
    import fasteners

    return fasteners.InterProcessLock(str(_run_dir(cfg) / "server.lock"))


def is_running(cfg: Config) -> bool:
    lock = _lock(cfg)
    if lock.acquire(blocking=False):
        lock.release()
        return False
    return True


def request_stop(cfg: Config) -> bool:
    if not is_running(cfg):
        return False
    (_run_dir(cfg) / "stop").write_text(dt.datetime.now().isoformat(), encoding="utf-8")
    return True


def url(cfg: Config, which="public") -> str:
    host = "127.0.0.1" if which == "local" or cfg.local_only or cfg.bind in ("0.0.0.0", "::") else cfg.bind
    return f"{'https' if cfg.tls else 'http'}://{host}:{cfg.port}/"


def local_ssl_context(cfg: Config):
    if not cfg.tls:
        return None
    ctx = ssl.create_default_context()
    ctx.check_hostname = False  # 이 PC 안의 상태 확인용. 인증서 이름은 LAN 주소에 맞춰져 있다
    ctx.verify_mode = ssl.CERT_NONE
    return ctx


# ---- 작업 처리기 감시 ----

class Supervisor(threading.Thread):
    """manage.py run_worker를 띄우고, 죽으면 다시 띄운다."""

    def __init__(self, cfg: Config, stop: threading.Event):
        super().__init__(daemon=True, name="worker-supervisor")
        self.cfg, self.stop_event, self.proc = cfg, stop, None

    def run(self):
        while not self.stop_event.is_set():
            with open(self.cfg.logs / "worker.log", "a", encoding="utf-8") as out:
                self.proc = subprocess.Popen([sys.executable, str(BACKEND / "manage.py"), "run_worker"], cwd=BACKEND,
                                             env=env_for(self.cfg), stdout=out, stderr=subprocess.STDOUT)
                while self.proc.poll() is None and not self.stop_event.wait(1):
                    pass
            if not self.stop_event.is_set():
                log.error("작업 처리기가 종료됨(코드 %s). 5초 뒤 다시 시작", self.proc.returncode)
                self.stop_event.wait(5)

    def terminate(self):
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(10)
            except subprocess.TimeoutExpired:
                self.proc.kill()


class BackupScheduler(threading.Thread):
    """매일 backup_hour 이후 그날 성공한 백업이 없으면 백업하고 복구 시험까지 한다."""

    def __init__(self, cfg: Config, stop: threading.Event):
        super().__init__(daemon=True, name="backup-scheduler")
        self.cfg, self.stop_event = cfg, stop

    def run(self):
        from eln import backups

        while not self.stop_event.wait(60):
            now = dt.datetime.now()
            if now.hour < self.cfg.backup_hour or backups.has_backup_since(self.cfg, now.replace(hour=0, minute=0, second=0)):
                continue
            try:
                log.info("자동 백업 결과: %s", backups.run_backup(self.cfg, drill=True))
            except Exception:  # noqa: BLE001 — 실패는 기록하고 다음 주기에 다시 시도한다(운영 화면에도 실패로 보인다)
                log.exception("자동 백업 실패")
                self.stop_event.wait(1800)


def _port_in_use(cfg: Config) -> bool:
    """Windows는 같은 포트를 두 번 열어도 실패하지 않을 수 있어(SO_REUSEADDR) 먼저 접속해 본다."""
    import socket

    host = "127.0.0.1" if cfg.bind in ("0.0.0.0", "::") else cfg.bind
    with socket.socket(socket.AF_INET6 if ":" in host else socket.AF_INET) as s:
        s.settimeout(1)
        return s.connect_ex((host, cfg.port)) == 0


def _upgrade(cfg: Config) -> None:
    """새 버전의 DB 변경이 있으면 먼저 DB를 덤프하고 적용한다(되돌리기용, 원본 파일은 바뀌지 않는다)."""
    from eln import postgres

    if manage(cfg, "migrate", "--check", quiet=True).returncode == 0:
        return
    target = cfg.backups / f"pre-upgrade-{dt.datetime.now(dt.timezone.utc):%Y%m%dT%H%M%SZ}-to-{__version__}.dump"
    cfg.backups.mkdir(parents=True, exist_ok=True)
    postgres.dump(cfg, target)
    log.info("DB 변경 적용 전 덤프: %s", target)
    manage(cfg, "migrate", "--noinput", check=True, quiet=True)
    log.info("DB 변경을 적용했습니다(버전 %s).", __version__)


# ---- 웹 서버 ----

def _logging(cfg: Config):
    cfg.logs.mkdir(parents=True, exist_ok=True)
    handler = logging.FileHandler(cfg.logs / "server.log", encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
    console = logging.StreamHandler()
    console.setFormatter(logging.Formatter("%(message)s"))
    for h in (handler, console):
        log.addHandler(h)
    log.setLevel(logging.INFO)


def serve(cfg: Config) -> int:
    from cheroot import wsgi

    from eln import postgres

    _logging(cfg)
    lock = _lock(cfg)
    if not lock.acquire(blocking=False):
        log.error("이 데이터 폴더로 이미 서버가 실행 중입니다.")
        return 1
    stop_file = _run_dir(cfg) / "stop"
    stop_file.unlink(missing_ok=True)
    stop = threading.Event()
    started_db = False
    server = worker = None
    try:
        log.info("케미존 ELN %s · 데이터 %s", __version__, cfg.data_dir)
        started_db = postgres.start(cfg)
        _upgrade(cfg)
        if not cfg.local_only and not cfg.https:
            log.warning("경고: 암호화 없이 LAN에 열려 있습니다(allow_insecure_lan). 암호·연구 기록이 네트워크에 평문으로 흐릅니다.")

        os.environ.update(env_for(cfg))
        os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
        sys.path.insert(0, str(BACKEND))
        from django.core.wsgi import get_wsgi_application

        app = get_wsgi_application()
        worker = Supervisor(cfg, stop)
        worker.start()
        BackupScheduler(cfg, stop).start()

        server = wsgi.Server((cfg.bind, cfg.port), app, numthreads=16, server_name="chemizone-eln", shutdown_timeout=10)
        if cfg.tls:
            from cheroot.ssl.builtin import BuiltinSSLAdapter

            server.ssl_adapter = BuiltinSSLAdapter(str(cfg.tls_cert), str(cfg.tls_key))
        if _port_in_use(cfg):
            log.error("웹 포트 %s를 이미 다른 프로그램이 쓰고 있습니다. eln.json의 port를 바꾸세요.", cfg.port)
            return 1
        try:
            server.prepare()
        except OSError as e:
            log.error("웹 포트 %s를 열 수 없습니다(%s). 다른 프로그램이 쓰고 있으면 eln.json의 port를 바꾸세요.", cfg.port, e)
            return 1
        threading.Thread(target=server.serve, daemon=True, name="web").start()
        log.info("접속 주소: %s  (종료: Ctrl+C 또는 eln stop)", url(cfg))
        while not stop_file.exists():
            time.sleep(1)
        log.info("종료 요청을 받았습니다.")
    except KeyboardInterrupt:
        log.info("Ctrl+C — 종료합니다.")
    finally:
        stop.set()
        if server:
            server.stop()
        if worker:
            worker.terminate()
        if started_db:
            postgres.stop(cfg)
        stop_file.unlink(missing_ok=True)
        lock.release()
        log.info("종료했습니다.")
    return 0
