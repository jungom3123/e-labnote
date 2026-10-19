"""자동 백업·보존 개수 정리·복구 시험·새 데이터 폴더로 복원."""
import datetime as dt
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from eln.config import Config, create, load, save
from eln.runtime import BACKEND, manage

SET_NAME = re.compile(r"^\d{8}T\d{6}Z$")  # 이 형식의 폴더만 자동 정리 대상(다른 파일은 건드리지 않는다)


def _sets(cfg: Config) -> list:
    if not cfg.backups.exists():
        return []
    return sorted(p for p in cfg.backups.iterdir() if p.is_dir() and SET_NAME.match(p.name))


def _complete(path: Path) -> bool:
    try:
        return json.loads((path / "manifest.json").read_text(encoding="utf-8")).get("status") == "SUCCESS"
    except (OSError, ValueError):
        return False


def has_backup_since(cfg: Config, since: dt.datetime) -> bool:
    stamp = since.astimezone(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    return any(p.name >= stamp and _complete(p) for p in _sets(cfg))


def run_backup(cfg: Config, drill=True) -> dict:
    target = cfg.backups / dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    cfg.backups.mkdir(parents=True, exist_ok=True)
    res = manage(cfg, "backup_create", "--target", str(target), quiet=True)
    result = {"target": str(target), "backup": "SUCCESS" if res.returncode == 0 else "FAILED",
              "detail": (res.stdout + res.stderr).strip()[-1000:]}
    if res.returncode != 0:
        return result
    result["pruned"] = prune(cfg)
    if drill:
        result["drill"] = restore_drill(cfg, target)
    return result


def prune(cfg: Config) -> list:
    """완전한 백업 세트를 최근 backup_keep개 남긴다. 가장 최근 것이 완전하지 않으면 아무것도 지우지 않는다."""
    sets = _sets(cfg)
    if not sets or not _complete(sets[-1]):
        return []
    complete = [p for p in sets if _complete(p)]
    keep = set(complete[-cfg.backup_keep:])
    oldest_kept = min(keep).name
    removed = []
    for p in sets:
        # 남길 세트보다 오래된 것만 지운다(그 사이의 실패 세트는 원인 확인용으로 둔다)
        if p not in keep and p.name < oldest_kept:
            shutil.rmtree(p)
            removed.append(p.name)
    return removed


def restore_drill(cfg: Config, backup_set: Path) -> str:
    """임시 격리 환경(SQLite·임시 원본 폴더)에 복원·검증하고 결과를 운영 DB에 기록한다."""
    with tempfile.TemporaryDirectory(prefix="eln-drill-") as tmp:
        tmp = Path(tmp)
        evidence = tmp / "evidence.json"
        env = {k: v for k, v in os.environ.items() if not k.startswith(("ELN_", "DJANGO_", "POSTGRES_"))}
        env.update({"DJANGO_SECRET_KEY": secrets.token_urlsafe(32), "DJANGO_DEBUG": "1", "SQLITE_PATH": str(tmp / "drill.sqlite3"),
                    "ASSET_ROOT": str(tmp / "assets"), "PYTHONIOENCODING": "utf-8"})
        steps = [["backup_restore", "--source", str(backup_set)],
                 ["restore_verify", "--source", str(backup_set), "--evidence", str(evidence)]]
        for step in steps:
            r = subprocess.run([sys.executable, str(BACKEND / "manage.py"), *step], cwd=BACKEND, env=env,
                               capture_output=True, text=True, encoding="utf-8", errors="replace")
            if r.returncode != 0 and not evidence.exists():
                (tmp / "failed.json").write_text(json.dumps({"backup_id": backup_set.name, "status": "FAILED", "duration_seconds": 0,
                                                             "checks": [{"name": step[0], "ok": False, "detail": r.stderr[-500:]}]}),
                                                 encoding="utf-8")
                evidence = tmp / "failed.json"
                break
        status = json.loads(evidence.read_text(encoding="utf-8")).get("status", "FAILED")
        manage(cfg, "record_restore_drill", "--evidence", str(evidence), check=True, quiet=True)
    return status


def restore_into_new(source, data_dir, like=None) -> Config:
    """백업 세트를 비어 있는 새 데이터 폴더로 복원한다. 운영 데이터 폴더를 덮어쓰지 않는다."""
    from eln import postgres

    data_dir = Path(data_dir)
    if data_dir.exists() and any(data_dir.iterdir()):
        raise RuntimeError(f"복원 대상 폴더가 비어 있지 않습니다: {data_dir}")
    source = Path(source).resolve()
    if not _complete(source):
        raise RuntimeError(f"완전한(SUCCESS) 백업 세트가 아닙니다: {source}")
    cfg = create(data_dir)
    if like:
        old = load(like)
        for k in ("port", "bind", "allowed_hosts", "allow_insecure_lan", "behind_proxy", "backup_dir",
                  "backup_hour", "backup_keep", "asset_scan_command", "time_server"):
            setattr(cfg, k, getattr(old, k))
        if old.backups == old.data_dir / old.backup_dir:  # 데이터 폴더 안 백업이면 새 폴더 안으로
            cfg.backup_dir = "backups"
        if old.tls:
            (cfg.data_dir / "tls").mkdir()
            shutil.copy2(old.tls_cert, cfg.tls_cert)
            shutil.copy2(old.tls_key, cfg.tls_key)
        cfg.validate()
        save(cfg)
    postgres.init_cluster(cfg)
    postgres.start(cfg)
    try:
        manage(cfg, "backup_restore", "--source", str(source), check=True)
        manage(cfg, "restore_verify", "--source", str(source), "--evidence", str(cfg.logs / "restore-evidence.json"), check=True)
    finally:
        postgres.stop(cfg)
    return cfg
