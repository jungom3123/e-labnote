"""T06 — FR-010, NFR-007 / AT-024, AT-026, AT-047."""
import datetime as dt
import io

import pytest
from django.utils import timezone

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


def upload(user, coll, filename, data, asset_id=None):
    from apps.assets.contracts import UploadInput

    a = actor_for(user)
    uid = svc().begin_upload(a, UploadInput(coll, filename, len(data), asset_id), meta())
    svc().write_upload_content(a, uid, io.BytesIO(data))
    svc().complete_upload(a, uid, meta())
    return svc().upload_result(a, uid)


def work(now=None):
    from apps.jobs.worker import run_until_idle

    run_until_idle(now=now)


def extraction(version_id):
    from apps.assets.models import ExtractionArtifact

    return ExtractionArtifact.objects.filter(asset_version_id=version_id)


@pytest.mark.parametrize("name,data,expected", [
    ("a.txt", "반응 온도 80도".encode(), "반응 온도 80도"),
    ("a.csv", "시료,경도\nS-0012,80\n".encode("cp949"), "S-0012,80"),
    ("a.docx", files.docx(["첫 문단", "둘째 문단"]), "첫 문단\n둘째 문단"),
    ("a.pdf", files.pdf("Viscosity 1200 cP"), "Viscosity 1200 cP"),
], ids=["txt", "csv-cp949", "docx", "pdf"])
def test_text_extraction(admin, coll, name, data, expected):
    res = upload(admin, coll, name, data)
    work()
    art = extraction(res["version_id"]).get()
    assert art.status == "SUCCEEDED"
    assert expected in svc().extracted_text(actor_for(admin), res["version_id"])


def test_extraction_failure_keeps_clean_original(admin, coll):
    from apps.assets.models import AssetScan

    broken = b"%PDF-1.4\n garbage without objects"
    res = upload(admin, coll, "broken.pdf", broken)
    work()
    assert AssetScan.objects.get(asset_version_id=res["version_id"]).state == "CLEAN"
    art = extraction(res["version_id"]).get()
    assert art.status == "FAILED" and art.error_code
    stream = svc().fetch_asset(actor_for(admin), res["version_id"], "download")
    assert b"".join(stream.streaming_content) == broken
    detail = svc().get_version(actor_for(admin), res["version_id"])
    assert (detail["scan_state"], detail["extraction_status"]) == ("CLEAN", "FAILED")


def test_unsupported_extraction_is_explicit(admin, coll):
    res = upload(admin, coll, "photo.png", files.PNG)
    work()
    detail = svc().get_version(actor_for(admin), res["version_id"])
    assert (detail["scan_state"], detail["extraction_status"]) == ("CLEAN", "UNSUPPORTED")


def test_new_version_keeps_old_bytes(admin, coll, asset_root):
    from apps.assets.models import AssetVersion

    v1 = upload(admin, coll, "a.txt", b"first")
    v2 = upload(admin, coll, "a.txt", b"second", asset_id=v1["asset_id"])
    assert v2["asset_id"] == v1["asset_id"] and v2["version_no"] == 2
    old = AssetVersion.objects.get(id=v1["version_id"])
    assert (asset_root / old.storage_key).read_bytes() == b"first"
    old.original_filename = "변조.txt"
    with pytest.raises(PermissionError):
        old.save()


def test_worker_crash_is_retried_without_duplicate_output(admin, coll):
    from apps.jobs.models import BackgroundJob
    from apps.jobs.worker import claim_next

    res = upload(admin, coll, "a.txt", b"hello")
    job = claim_next()  # 작업을 가져간 뒤 worker가 죽었다고 가정
    assert job.status == "RUNNING"
    work()  # 임대 만료 전에는 다시 가져가지 않는다
    assert BackgroundJob.objects.get(id=job.id).status == "RUNNING"
    later = timezone.now() + dt.timedelta(hours=1)
    work(now=later)
    assert BackgroundJob.objects.get(id=job.id).status == "SUCCEEDED"
    assert extraction(res["version_id"]).count() == 1

    # 같은 추출 작업을 다시 넣어도 결과는 하나
    from apps.jobs.services import enqueue

    enqueue("asset.extract", {"version_id": res["version_id"]}, unique_key=f"again:{res['version_id']}")
    work(now=later)
    assert extraction(res["version_id"]).count() == 1


def test_failing_job_backs_off_then_fails(monkeypatch):
    from apps.jobs import worker
    from apps.jobs.models import BackgroundJob
    from apps.jobs.services import enqueue

    def boom(payload):
        raise RuntimeError("민감한 본문이 들어간 오류 메시지")

    monkeypatch.setitem(worker.HANDLERS, "test.boom", boom)
    job = enqueue("test.boom", {}, unique_key="boom", max_attempts=2)
    now = timezone.now()
    work(now=now)
    j = BackgroundJob.objects.get(id=job.job_id)
    assert (j.status, j.attempts) == ("RETRY_WAIT", 1)
    work(now=now + dt.timedelta(hours=1))
    j.refresh_from_db()
    assert (j.status, j.attempts) == ("FAILED", 2)
    assert j.last_error_code == "RuntimeError" and "민감" not in j.last_error_code


def test_enqueue_is_unique_per_key():
    from apps.jobs.models import BackgroundJob
    from apps.jobs.services import enqueue

    a = enqueue("asset.scan", {"version_id": "x"}, unique_key="scan:x")
    b = enqueue("asset.scan", {"version_id": "x"}, unique_key="scan:x")
    assert a.job_id == b.job_id and BackgroundJob.objects.count() == 1


def test_document_version_can_link_clean_file(admin, coll):
    from apps.catalog.models import SourceDocumentVersion
    from apps.catalog.services import add_document_version, register_document

    res = upload(admin, coll, "coa.pdf", files.pdf("COA lot 0012A"))
    work()
    a = actor_for(admin)
    doc = register_document(a, {"collection_id": coll, "type": "COA", "title": "COA"}, meta())
    dv = add_document_version(a, doc, {"revision_code": "R1", "asset_version_id": res["version_id"]}, meta())
    v = SourceDocumentVersion.objects.get(id=dv)
    assert (v.source_kind, str(v.asset_version_id)) == ("FILE", res["version_id"])


def test_job_that_keeps_crashing_is_failed_after_max_attempts():
    from apps.jobs.models import BackgroundJob
    from apps.jobs.services import enqueue
    from apps.jobs.worker import claim_next

    ref = enqueue("asset.scan", {"version_id": "x"}, unique_key="crashy", max_attempts=2)
    t = timezone.now()
    for i in range(2):  # 두 번 가져가고 두 번 모두 worker가 죽음
        assert claim_next(t + dt.timedelta(hours=i)).id == ref.job_id
    assert claim_next(t + dt.timedelta(hours=5)) is None
    job = BackgroundJob.objects.get(id=ref.job_id)
    assert (job.status, job.last_error_code) == ("FAILED", "LeaseExpired")
