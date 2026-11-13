"""T12 — AT-038(특정 버전 링크), AT-039(내보내기 버전 고정)."""
import hashlib
import io
import json
import zipfile

import pytest

from tests.conftest import actor_for, meta
from tests.integration.test_submission import complete_draft, decide, open_review, submit
from tests.security.test_exports import create, world  # noqa: F401 — 같은 준비 상태 사용

pytestmark = pytest.mark.django_db


def _finalize(world):
    v = complete_draft(world, result_summary="원래 결과 1200", legacy_project=world.project)
    rev = submit(world, v)
    decide(world, open_review(rev.id).id, rev.id)
    return v, rev


def _amend_and_resubmit(world, v, rev):
    from apps.notes import services as notes

    w = actor_for(world.writer)
    view = notes.start_amendment(w, v.note_id, rev.id, meta(reason="정정"))
    view = notes.save_draft(w, v.note_id, {"result_summary": "정정 결과 1250"}, view.etag, meta())
    return submit(world, view)


def test_specific_revision_link_keeps_opening_same_snapshot(world):
    from apps.notes.services import get_revision

    v, rev = _finalize(world)
    before = get_revision(actor_for(world.reader), v.note_id, rev.id)
    _amend_and_resubmit(world, v, rev)
    after = get_revision(actor_for(world.reader), v.note_id, rev.id)
    assert after["snapshot"]["result_summary"] == "원래 결과 1200" == before["snapshot"]["result_summary"]
    assert after["snapshot_hash"] == before["snapshot_hash"]


def test_export_contents_are_fixed_at_request_time(world):
    from apps.exports import services
    from apps.jobs.worker import run_until_idle

    v, rev = _finalize(world)
    job = create(world.reader, note_id=v.note_id)
    _amend_and_resubmit(world, v, rev)  # 요청 후 생성 전 새 개정본
    run_until_idle()
    raw = b"".join(services.download_export(actor_for(world.reader), job.job_id).streaming_content)
    z = zipfile.ZipFile(io.BytesIO(raw))
    manifest = json.loads(z.read("manifest.json"))
    assert [r["revision_no"] for r in manifest["revisions"]] == [1]
    body = z.read(manifest["revisions"][0]["path"]).decode()
    assert "원래 결과 1200" in body and "정정 결과" not in body
    md = z.read(manifest["revisions"][0]["markdown_path"]).decode()
    assert "원래 결과 1200" in md and "## 검토 결정" in md and "내부 확인 서명" not in md  # 새 개정본은 서명 없음
    assert services.get_export(actor_for(world.reader), job.job_id)["package_hash"] == hashlib.sha256(raw).hexdigest()


def test_project_export_with_history(world):
    from apps.exports import services
    from apps.jobs.worker import run_until_idle

    v, rev = _finalize(world)
    _amend_and_resubmit(world, v, rev)
    other = complete_draft(world, title="두 번째 노트", legacy_project=world.project)
    submit(world, other)
    job = create(world.reader, project_id=world.project, include_history=True)
    run_until_idle()
    raw = b"".join(services.download_export(actor_for(world.reader), job.job_id).streaming_content)
    manifest = json.loads(zipfile.ZipFile(io.BytesIO(raw)).read("manifest.json"))
    pairs = sorted((r["display_number"], r["revision_no"]) for r in manifest["revisions"])
    assert pairs == [("P-1-0001", 1), ("P-1-0001", 2), ("P-1-0002", 1)]


def test_snapshot_keeps_reference_values_after_catalog_changes(world):
    """AT-022: 실험 제목 등 자료 최신본을 고쳐도 과거 제출 스냅샷의 당시 코드·표시값은 그대로다."""
    from apps.catalog.experiments import get_experiment, update_experiment
    from apps.catalog.models import Experiment
    from apps.notes.services import get_revision

    a = actor_for(world.admin)
    exp = Experiment.objects.create(project_id=world.project, code="0012", title="당시 실험명", status="SUBMITTED", created_by_id=world.admin.id).id
    v = complete_draft(world, experiments=[exp])
    rev = submit(world, v)
    update_experiment(a, exp, {"title": "바뀐 실험명"}, get_experiment(a, exp)["row_version"], meta())
    snap = get_revision(actor_for(world.reader), v.note_id, rev.id)["snapshot"]
    assert [(e["id"], e["code"], e["title"]) for e in snap["experiments"]] == [(str(exp), "0012", "당시 실험명")]
