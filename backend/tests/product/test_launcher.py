"""제품 실행기(eln): 데이터 폴더 설정·화면 제공·백업 보존·첫 관리자·설정 연결."""
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from eln import config as elncfg

BACKEND = Path(__file__).resolve().parents[2]


# ---- 데이터 폴더 설정 ----

def test_config_roundtrip_and_secrets_are_generated(tmp_path):
    cfg = elncfg.create(tmp_path / "data", port=18081, db_port=50001)
    again = elncfg.load(tmp_path / "data")
    assert again.secret_key == cfg.secret_key and len(cfg.secret_key) > 40
    assert again.db_password != again.db_super_password
    assert again.transport == "http-local" and again.local_only
    with pytest.raises(elncfg.ConfigError):
        elncfg.create(tmp_path / "data")  # 기존 설정(비밀값)을 덮어쓰지 않는다


def _edit(data_dir, **changes):
    path = data_dir / "eln.json"
    raw = json.loads(path.read_text(encoding="utf-8"))
    raw.update(changes)
    path.write_text(json.dumps(raw), encoding="utf-8")


def test_lan_requires_tls_proxy_or_explicit_insecure_opt_in(tmp_path):
    d = tmp_path / "data"
    elncfg.create(d, db_port=50002)
    _edit(d, bind="0.0.0.0")
    with pytest.raises(elncfg.ConfigError, match="tls"):
        elncfg.load(d)
    _edit(d, allow_insecure_lan=True)
    assert elncfg.load(d).transport == "http-lan-insecure"
    _edit(d, allow_insecure_lan=False, behind_proxy=True)
    assert elncfg.load(d).transport == "https"
    (d / "tls").mkdir()
    (d / "tls" / "cert.pem").write_text("x")
    (d / "tls" / "key.pem").write_text("x")
    with pytest.raises(elncfg.ConfigError, match="함께"):
        elncfg.load(d)
    _edit(d, behind_proxy=False)
    assert elncfg.load(d).tls and elncfg.load(d).transport == "https"


@pytest.mark.parametrize("change", [{"unknown": 1}, {"port": 0}, {"backup_hour": 24}, {"backup_keep": 0}, {"format": 9}])
def test_invalid_config_is_rejected(tmp_path, change):
    d = tmp_path / "data"
    elncfg.create(d, db_port=50003)
    _edit(d, **change)
    with pytest.raises(elncfg.ConfigError):
        elncfg.load(d)


def test_settings_follow_data_dir_without_trusting_proxy_headers(tmp_path):
    d = tmp_path / "data"
    elncfg.create(d, db_port=50004)
    code = ("from django.conf import settings as s; import json; print(json.dumps({'db': s.DATABASES['default']['NAME'], "
            "'user': s.DATABASES['default']['USER'], 'secure_cookie': s.SESSION_COOKIE_SECURE, 'debug': s.DEBUG, "
            "'proxy': getattr(s, 'SECURE_PROXY_SSL_HEADER', None), 'assets': str(s.ASSET_ROOT), 'transport': s.TRANSPORT}))")
    env = {k: v for k, v in os.environ.items() if not k.startswith(("DJANGO_", "POSTGRES_", "ELN_"))}
    out = subprocess.run([sys.executable, "-c", f"import django; django.setup(); {code}"], cwd=BACKEND, check=True,
                         capture_output=True, text=True, env={**env, "ELN_DATA_DIR": str(d), "DJANGO_SETTINGS_MODULE": "config.settings",
                                                               "DJANGO_DEBUG": "1"}).stdout
    s = json.loads(out.strip().splitlines()[-1])
    assert s["db"] == "eln" and s["user"] == "eln_app"  # 슈퍼유저가 아닌 앱 역할
    assert s["debug"] is False  # 제품 실행은 DJANGO_DEBUG를 무시한다
    assert s["secure_cookie"] is False and s["transport"] == "http-local"
    assert s["proxy"] is None  # 직접 서비스할 때 X-Forwarded-Proto를 믿지 않는다
    assert Path(s["assets"]) == (d / "assets").resolve()


# ---- 화면 제공·상태 확인 ----

@pytest.fixture
def web_root(settings, tmp_path):
    root = tmp_path / "web"
    (root / "assets").mkdir(parents=True)
    (root / "index.html").write_text("<!doctype html><title>t</title>", encoding="utf-8")
    (root / "assets" / "app-1a2b.js").write_text("console.log(1)", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("secret", encoding="utf-8")
    settings.WEB_ROOT = root
    return root


def test_spa_index_assets_and_traversal(client, web_root):
    res = client.get("/")
    assert res.status_code == 200 and "script-src 'self'" in res["Content-Security-Policy"]
    assert res["Cache-Control"] == "no-cache"
    js = client.get("/assets/app-1a2b.js")
    assert js.status_code == 200 and "immutable" in js["Cache-Control"] and js["Content-Type"].startswith("text/javascript")
    assert client.get("/../secret.txt").status_code == 404
    assert client.get("/assets/..%2f..%2fsecret.txt").status_code == 404
    assert client.get("/missing.js").status_code == 404
    assert client.post("/").status_code == 405


def test_missing_build_is_reported(client, settings, tmp_path):
    settings.WEB_ROOT = tmp_path / "none"
    assert client.get("/").status_code == 503


@pytest.mark.django_db
def test_health_is_public_and_minimal(client):
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    assert set(res.json()) == {"status", "db", "version"} and res.json()["db"] == "ok"


# ---- 백업 보존 ----

def _set(root, name, status="SUCCESS"):
    p = root / name
    p.mkdir(parents=True)
    (p / "manifest.json").write_text(json.dumps({"status": status}), encoding="utf-8")
    return p


def test_prune_keeps_recent_complete_sets_and_never_touches_other_files(tmp_path):
    from eln.backups import prune

    cfg = elncfg.create(tmp_path / "data", db_port=50005)
    cfg.backup_keep = 2
    b = cfg.backups
    _set(b, "20261001T020000Z")
    _set(b, "20261002T020000Z", "INCOMPLETE")
    _set(b, "20261003T020000Z")
    _set(b, "20261004T020000Z", "INCOMPLETE")
    _set(b, "20261005T020000Z")
    (b / "수동 보관").mkdir()
    assert prune(cfg) == ["20261001T020000Z", "20261002T020000Z"]
    assert sorted(p.name for p in b.iterdir()) == ["20261003T020000Z", "20261004T020000Z", "20261005T020000Z", "수동 보관"]


def test_prune_does_nothing_when_latest_backup_failed(tmp_path):
    from eln.backups import prune

    cfg = elncfg.create(tmp_path / "data", db_port=50006)
    cfg.backup_keep = 1
    for name in ("20261001T020000Z", "20261002T020000Z"):
        _set(cfg.backups, name)
    _set(cfg.backups, "20261003T020000Z", "INCOMPLETE")
    assert prune(cfg) == [] and len(list(cfg.backups.iterdir())) == 3


def test_restore_refuses_non_empty_target_and_incomplete_set(tmp_path):
    from eln.backups import restore_into_new

    good = _set(tmp_path / "b", "20261001T020000Z")
    bad = _set(tmp_path / "b", "20261002T020000Z", "INCOMPLETE")
    (tmp_path / "used").mkdir()
    (tmp_path / "used" / "x").write_text("x")
    with pytest.raises(RuntimeError, match="비어 있지"):
        restore_into_new(good, tmp_path / "used")
    with pytest.raises(RuntimeError, match="SUCCESS"):
        restore_into_new(bad, tmp_path / "new")
    assert not (tmp_path / "new").exists()


# ---- 첫 관리자 ----

@pytest.mark.django_db
def test_first_admin_needs_strong_password_and_empty_install(monkeypatch, make_user):
    from django.core.management import CommandError, call_command

    from apps.accounts.models import User
    from apps.authorization.models import PermissionGrant

    monkeypatch.setenv("ELN_ADMIN_PASSWORD", "short")
    with pytest.raises(CommandError, match="암호"):
        call_command("eln_create_admin", login="boss", name="책임자")
    monkeypatch.setenv("ELN_ADMIN_PASSWORD", "Lab-admin-pass-2026")
    call_command("eln_create_admin", login="boss", name="책임자")
    boss = User.objects.get(login_name="boss")
    assert boss.check_password("Lab-admin-pass-2026")
    assert PermissionGrant.objects.filter(user=boss, scope_type="SYSTEM").exists()
    with pytest.raises(CommandError, match="이미"):
        call_command("eln_create_admin", login="boss2", name="둘째")


# ---- LAN HTTPS 인증서 ----

def test_tls_issue_chains_to_stable_local_ca_and_enables_https(tmp_path):
    from cryptography import x509
    from cryptography.hazmat.primitives.asymmetric import ec

    from eln import tls

    cfg = elncfg.create(tmp_path / "data", db_port=50007)
    tls.issue(cfg, ["192.168.0.10", "lab-server", "192.168.0.10"])
    ca = x509.load_pem_x509_certificate((cfg.data_dir / "tls" / "ca.crt").read_bytes())
    leaf = x509.load_pem_x509_certificates(cfg.tls_cert.read_bytes())[0]
    leaf.verify_directly_issued_by(ca)
    san = leaf.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
    assert "lab-server" in san.get_values_for_type(x509.DNSName)
    assert {str(i) for i in san.get_values_for_type(x509.IPAddress)} >= {"192.168.0.10", "127.0.0.1"}
    assert not leaf.extensions.get_extension_for_class(x509.BasicConstraints).value.ca
    assert isinstance(leaf.public_key(), ec.EllipticCurvePublicKey)
    assert elncfg.load(cfg.data_dir).tls and elncfg.load(cfg.data_dir).transport == "https"

    tls.issue(cfg, ["192.168.0.11"])  # 주소가 바뀌어도 CA는 그대로(연구원 PC 재설치 불필요)
    again = x509.load_pem_x509_certificate((cfg.data_dir / "tls" / "ca.crt").read_bytes())
    assert again.serial_number == ca.serial_number
    with pytest.raises(ValueError):
        tls.issue(cfg, [" "])


def test_busy_web_port_is_detected_before_start(tmp_path):
    import socket

    from eln.runtime import _port_in_use

    cfg = elncfg.create(tmp_path / "data", db_port=50008)
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        s.listen()
        cfg.port = s.getsockname()[1]
        assert _port_in_use(cfg)
    assert not _port_in_use(cfg)


# ---- 악성코드 검사기 연결 ----

def test_scan_command_keeps_quoted_paths_with_spaces():
    assert elncfg.split_command('"C:/Program Files/Windows Defender/MpCmdRun.exe" -Scan -File {file}') ==         ["C:/Program Files/Windows Defender/MpCmdRun.exe", "-Scan", "-File", "{file}"]


def test_scanner_command_is_saved_only_after_a_real_probe(tmp_path, capsys):
    from eln.__main__ import main

    d = tmp_path / "data"
    elncfg.create(d, db_port=50009)
    ok, bad = tmp_path / "ok scanner.py", tmp_path / "bad.py"
    ok.write_text("import sys; sys.exit(0)")
    bad.write_text("import sys; sys.exit(3)")
    assert main(["scanner", "--data", str(d), "--command", f'"{sys.executable}" "{bad}" {{file}}']) == 1
    assert elncfg.load(d).asset_scan_command == ""  # 검사가 실패하면 저장하지 않는다
    assert main(["scanner", "--data", str(d), "--command", f'"{sys.executable}" "{ok}" {{file}}']) == 0
    assert elncfg.load(d).asset_scan_command.endswith("{file}")
    assert main(["scanner", "--data", str(d), "--off"]) == 0
    assert elncfg.load(d).asset_scan_command == ""


def test_too_long_backup_path_is_rejected_before_backups_silently_fail(tmp_path):
    """Windows 경로 260자 제한(긴 경로 지원 꺼짐): 백업 파일 경로 = 백업 폴더 + 약 100자. 실측에서 261자로 INCOMPLETE."""
    d = tmp_path / "data"
    elncfg.create(d, db_port=50010)
    _edit(d, backup_dir="C:/" + "b" * 160)
    with pytest.raises(elncfg.ConfigError, match="경로"):
        elncfg.load(d)
    with pytest.raises(elncfg.ConfigError, match="경로"):
        elncfg.create(tmp_path / ("d" * 160), db_port=50011)
