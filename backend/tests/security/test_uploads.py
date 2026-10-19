"""T06 — FR-010, NFR-002 / AT-024, AT-025."""
import hashlib
import io
import sys

import pytest

from tests import files
from tests.conftest import actor_for, meta

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def asset_root(settings, tmp_path):
    settings.ASSET_ROOT = tmp_path / "assets"
    settings.ASSET_SCAN_COMMAND = None
    return settings.ASSET_ROOT


@pytest.fixture
def admin(make_user):
    return make_user("admin", admin=True)


@pytest.fixture
def coll(admin):
    from apps.catalog.services import create_collection

    return create_collection(actor_for(admin), {"scope": "PERSONAL", "name": "원본"}, meta())


def svc():
    from apps.assets import services

    return services


def upload(user, coll, filename, data, declared=None):
    from apps.assets.contracts import UploadInput

    a = actor_for(user)
    uid = svc().begin_upload(a, UploadInput(coll, filename, declared if declared is not None else len(data)), meta())
    svc().write_upload_content(a, uid, io.BytesIO(data))
    job = svc().complete_upload(a, uid, meta())
    return job, svc().upload_result(a, uid)


def work():
    from apps.jobs.worker import run_until_idle

    run_until_idle()


def scan_state(version_id):
    from apps.assets.models import AssetScan

    return AssetScan.objects.get(asset_version_id=version_id)


def test_stored_bytes_match_length_and_hash(admin, coll, asset_root):
    data = files.docx(["반응 온도 80도"])
    _, res = upload(admin, coll, "결과.docx", data)
    from apps.assets.models import AssetVersion

    v = AssetVersion.objects.get(id=res["version_id"])
    assert v.byte_size == len(data) and v.sha256 == hashlib.sha256(data).hexdigest()
    stored = (asset_root / v.storage_key).read_bytes()
    assert stored == data


def test_disallowed_extension_rejected(admin, coll):
    from apps.assets.contracts import UploadInput
    from apps.core.errors import DomainError

    for name in ("run.exe", "macro.docm", "noext"):
        with pytest.raises(DomainError) as e:
            svc().begin_upload(actor_for(admin), UploadInput(coll, name, 10), meta())
        assert e.value.status == 415


def test_oversize_rejected_up_front_and_while_streaming(admin, coll, settings):
    from apps.assets.contracts import UploadInput
    from apps.core.errors import DomainError

    settings.ASSET_MAX_BYTES = 100
    with pytest.raises(DomainError) as e:
        svc().begin_upload(actor_for(admin), UploadInput(coll, "a.txt", 101), meta())
    assert e.value.status == 413
    a = actor_for(admin)
    uid = svc().begin_upload(a, UploadInput(coll, "a.txt", 50), meta())
    with pytest.raises(DomainError) as e:
        svc().write_upload_content(a, uid, io.BytesIO(b"x" * 51))  # 신고 길이 초과
    assert e.value.status == 413


def test_complete_requires_declared_length(admin, coll):
    from apps.assets.contracts import UploadInput
    from apps.core.errors import DomainError

    a = actor_for(admin)
    uid = svc().begin_upload(a, UploadInput(coll, "a.txt", 10), meta())
    svc().write_upload_content(a, uid, io.BytesIO(b"short"))
    with pytest.raises(DomainError) as e:
        svc().complete_upload(a, uid, meta())
    assert e.value.code == "UPLOAD_INCOMPLETE"


def test_path_like_filename_is_metadata_only(admin, coll, asset_root):
    from apps.assets.models import AssetVersion

    _, res = upload(admin, coll, "..\\..\\..\\etc/evil.txt", b"hello")
    v = AssetVersion.objects.get(id=res["version_id"])
    assert v.original_filename == "evil.txt"
    assert (asset_root / v.storage_key).resolve().is_relative_to(asset_root.resolve())


@pytest.mark.parametrize("name,data,reason", [
    ("fake.pdf", files.PNG, "TYPE_MISMATCH"),
    ("fake.png", b"MZ\x90\x00 not an image", "TYPE_MISMATCH"),
    ("bomb.docx", files.docx(["x"], compress_payload=60_000_000), "ARCHIVE_TOO_LARGE"),
    ("slip.docx", files.docx(["x"], extra={"../../evil.txt": "x"}), "ARCHIVE_PATH"),
    ("macro.docx", files.docx(["x"], extra={"word/vbaProject.bin": "x"}), "MACRO_PRESENT"),
    ("binary.txt", b"abc\x00def", "TYPE_MISMATCH"),
], ids=["fake-pdf", "fake-png", "zip-bomb", "zip-slip", "macro", "binary-txt"])
def test_dangerous_files_are_quarantined_and_blocked(admin, coll, name, data, reason, settings):
    from apps.core.errors import DomainError

    settings.ASSET_MAX_UNZIPPED_BYTES = 50_000_000
    _, res = upload(admin, coll, name, data)
    work()
    scan = scan_state(res["version_id"])
    assert (scan.state, scan.error_code) == ("QUARANTINED", reason)
    for purpose in ("download", "preview"):
        with pytest.raises(DomainError) as e:
            svc().fetch_asset(actor_for(admin), res["version_id"], purpose)
        assert e.value.code == "ASSET_NOT_AVAILABLE"


def test_unscanned_file_is_blocked(admin, coll):
    from apps.core.errors import DomainError

    _, res = upload(admin, coll, "a.txt", b"hello")  # 작업 미실행 → PENDING
    assert scan_state(res["version_id"]).state == "PENDING"
    with pytest.raises(DomainError) as e:
        svc().fetch_asset(actor_for(admin), res["version_id"], "download")
    assert e.value.code == "ASSET_NOT_AVAILABLE"


def test_external_scanner_results(admin, coll, settings, tmp_path):
    script = tmp_path / "scanner.py"
    script.write_text("import sys\nsys.exit(1 if b'EICAR' in open(sys.argv[1],'rb').read() else (2 if b'BROKEN' in open(sys.argv[1],'rb').read() else 0))\n")
    settings.ASSET_SCAN_COMMAND = [sys.executable, str(script)]
    _, infected = upload(admin, coll, "a.txt", b"EICAR test")
    _, broken = upload(admin, coll, "b.txt", b"BROKEN")
    _, clean = upload(admin, coll, "c.txt", b"fine")
    work()
    assert scan_state(infected["version_id"]).state == "QUARANTINED"
    assert scan_state(broken["version_id"]).state == "FAILED"
    ok = scan_state(clean["version_id"])
    assert ok.state == "CLEAN" and ok.engine.startswith("external")


def test_scanner_file_placeholder_and_engine_exit_codes(admin, coll, settings, tmp_path, monkeypatch):
    """Microsoft Defender(MpCmdRun)처럼 파일 위치가 인자 중간에 오고 위협 발견 코드가 2인 검사기."""
    import os

    from apps.assets import processing

    script = tmp_path / "scanner.py"
    script.write_text("import sys\nf = sys.argv[sys.argv.index('-File') + 1]\nsys.exit(2 if b'EICAR' in open(f,'rb').read() else 0)\n")
    settings.ASSET_SCAN_COMMAND = [sys.executable, str(script), "-File", "{file}", "-DisableRemediation"]
    monkeypatch.setitem(processing.INFECTED_EXIT, os.path.basename(sys.executable).lower(), 2)
    _, infected = upload(admin, coll, "a.txt", b"EICAR test")
    _, clean = upload(admin, coll, "c.txt", b"fine")
    work()
    assert scan_state(infected["version_id"]).state == "QUARANTINED"
    assert scan_state(clean["version_id"]).state == "CLEAN"


def test_structural_only_scan_is_labelled(admin, coll):
    _, res = upload(admin, coll, "a.txt", b"hello")
    work()
    scan = scan_state(res["version_id"])
    assert scan.state == "CLEAN" and scan.engine == "structural-v1"


def test_download_requires_permission_and_safe_headers(api, admin, coll, make_user):
    from apps.authorization.models import PermissionGrant

    _, res = upload(admin, coll, "결과.txt", b"hello")
    work()
    a = api()
    a.login("admin")
    r = a.get(f"/api/v1/assets/{res['asset_id']}/versions/{res['version_id']}/download")
    assert r.status_code == 200
    assert b"".join(r.streaming_content) == b"hello"
    assert r["Content-Type"] == "application/octet-stream"
    assert r["Content-Disposition"].startswith("attachment;")
    assert r["X-Content-Type-Options"] == "nosniff"
    assert "no-store" in r["Cache-Control"]

    reader = make_user("reader")
    PermissionGrant.objects.create(user=reader, action="assets.read", scope_type="COLLECTION", scope_id=coll)
    b = api()
    b.login("reader")
    assert b.get(f"/api/v1/assets/{res['asset_id']}/versions/{res['version_id']}").status_code == 200
    denied = b.get(f"/api/v1/assets/{res['asset_id']}/versions/{res['version_id']}/download")
    assert denied.status_code == 403

    stranger = make_user("stranger")
    c = api()
    c.login("stranger")
    assert c.get(f"/api/v1/assets/{res['asset_id']}/versions/{res['version_id']}").status_code == 403


def test_download_is_audited(admin, coll):
    from apps.audit.models import AuditEvent

    _, res = upload(admin, coll, "a.txt", b"hello")
    work()
    svc().fetch_asset(actor_for(admin), res["version_id"], "download")
    assert AuditEvent.objects.filter(action="asset.downloaded", resource_id=res["version_id"]).count() == 1


def test_upload_api_flow(api, admin, coll):
    a = api()
    a.login("admin")
    data = b"col1,col2\n0012,3\n"
    res = a.post("/api/v1/assets/uploads", {"collection_id": str(coll), "filename": "표.csv", "byte_size": len(data)}, key="u1")
    assert res.status_code == 201
    uid = res.json()["data"]["id"]
    put = a.client.put(f"/api/v1/assets/uploads/{uid}/content", data, content_type="application/octet-stream", HTTP_X_CSRFTOKEN=a.csrf)
    assert put.status_code == 204
    done = a.post(f"/api/v1/assets/uploads/{uid}/complete", key="u2")
    assert done.status_code == 200 and done.json()["data"]["job"]["status"] == "QUEUED"
    again = a.post(f"/api/v1/assets/uploads/{uid}/complete", key="u3")  # 중복 완료 처리 방지
    assert again.json()["data"]["version_id"] == done.json()["data"]["version_id"]
    listed = a.get(f"/api/v1/assets?collection_id={coll}").json()["data"]
    assert listed[0]["display_name"] == "표.csv" and listed[0]["scan_state"] == "PENDING"
