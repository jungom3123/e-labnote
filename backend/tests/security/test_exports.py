"""T12 — FR-015, FR-016 / AT-038, AT-040, AT-041."""
import io
import json
import zipfile

import pytest

from tests.conftest import actor_for, grant_author, meta
from tests.integration.test_submission import _attach, complete_draft, decide, grant, open_review, submit

pytestmark = pytest.mark.django_db


def exports():
    from apps.exports import services

    return services


def work():
    from apps.jobs.worker import run_until_idle

    run_until_idle()


@pytest.fixture
def world(make_user, settings, tmp_path):
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    settings.ASSET_ROOT = tmp_path / "assets"
    settings.ASSET_SCAN_COMMAND = None
    admin = make_user("admin", admin=True)
    project = create_project(actor_for(admin), ProjectInput("P-1", "합성"), meta())
    grant_author(admin, project)
    writer, reviewer, reader = make_user("writer"), make_user("reviewer"), make_user("reader")
    grant(writer, project, "notes.read", "notes.create", "notes.edit", "notes.submit", "notes.draft.read", "notes.amend", "exports.create")
    grant(reviewer, project, "notes.read", "notes.review")
    grant(reader, project, "notes.read", "exports.create")
    return type("W", (), {"admin": admin, "project": project, "writer": writer, "reviewer": reviewer, "reader": reader})


def finalized_with_file(world):
    v = complete_draft(world)
    v, res = _attach(world, v, "비밀원료-배합표.txt", b"secret source bytes")
    rev = submit(world, v)
    decide(world, open_review(rev.id).id, rev.id)
    return v, rev, res


def create(user, note_id=None, project_id=None, **kw):
    from apps.exports.contracts import ExportInput

    scope = ("NOTE", note_id) if note_id else ("PROJECT", project_id)
    return exports().create_export(actor_for(user), ExportInput(scope[0], scope[1], **kw), meta())


def package(user, export_id):
    res = exports().download_export(actor_for(user), export_id)
    return zipfile.ZipFile(io.BytesIO(b"".join(res.streaming_content)))


def test_link_does_not_grant_access(world, make_user):
    from apps.core.errors import NotFoundError
    from apps.notes.services import get_revision

    v, rev, _ = finalized_with_file(world)
    with pytest.raises(NotFoundError):
        get_revision(actor_for(make_user()), v.note_id, rev.id)


def test_restricted_export_omits_source_bytes_and_names(world):
    v, rev, res = finalized_with_file(world)
    job = create(world.reader, note_id=v.note_id, include_attachments=True)
    work()
    detail = exports().get_export(actor_for(world.reader), job.job_id)
    assert detail["status"] == "SUCCEEDED" and detail["complete"] is False
    assert detail["restrictions"][0]["reason"] == "NO_DOWNLOAD_PERMISSION"
    z = package(world.reader, job.job_id)
    names = z.namelist()
    assert not any(n.startswith("attachments/") for n in names)
    manifest = json.loads(z.read("manifest.json"))
    assert manifest["complete"] is False and manifest["mode"] == "GENERAL"
    everything = b"".join(z.read(n) for n in names).decode("utf-8")
    assert "비밀원료" not in everything and "secret source bytes" not in everything
    assert "접근 제한 원본" in everything


def test_writer_with_download_permission_gets_bytes_and_matching_hashes(world):
    import hashlib

    v, rev, res = finalized_with_file(world)
    job = create(world.writer, note_id=v.note_id, include_attachments=True)
    work()
    z = package(world.writer, job.job_id)
    manifest = json.loads(z.read("manifest.json"))
    assert manifest["complete"] is True
    att = manifest["attachments"][0]
    assert hashlib.sha256(z.read(att["path"])).hexdigest() == att["sha256"] == hashlib.sha256(b"secret source bytes").hexdigest()
    snap = json.loads(z.read(manifest["revisions"][0]["path"]))
    from apps.core.idempotency import payload_hash
    from apps.notes.models import NoteRevision

    stored = NoteRevision.objects.get(id=rev.id).snapshot_hash
    assert payload_hash(snap["snapshot"]) == manifest["revisions"][0]["snapshot_hash"] == stored
    assert detail_hash(world.writer, job.job_id) == hashlib.sha256(exports_bytes(world.writer, job.job_id)).hexdigest()


def detail_hash(user, export_id):
    return exports().get_export(actor_for(user), export_id)["package_hash"]


def exports_bytes(user, export_id):
    return b"".join(exports().download_export(actor_for(user), export_id).streaming_content)


def test_revoked_permission_blocks_build_and_download(world):
    from apps.authorization.models import PermissionGrant
    from apps.core.errors import PermissionDeniedError

    v, rev, _ = finalized_with_file(world)
    pending = create(world.reader, note_id=v.note_id)
    built = create(world.reader, note_id=v.note_id, include_history=True)
    work()
    PermissionGrant.objects.filter(user=world.reader, action="exports.create").delete()
    with pytest.raises(PermissionDeniedError):
        exports().download_export(actor_for(world.reader), built.job_id)

    # 생성 전에 회수되면 작업이 권한 회수로 실패한다
    PermissionGrant.objects.create(user=world.reader, action="exports.create", scope_type="PROJECT", scope_id=world.project)
    job = create(world.reader, note_id=v.note_id, include_attachments=True)
    PermissionGrant.objects.filter(user=world.reader, action="notes.read").delete()
    work()
    detail = exports().get_export(actor_for(world.reader), job.job_id)
    assert (detail["status"], detail["error_code"]) == ("FAILED", "PERMISSION_REVOKED")
    assert pending  # 앞서 만든 작업도 존재


def test_only_requester_can_download_and_archive_mode_needs_system_grant(world):
    from apps.core.errors import NotFoundError, PermissionDeniedError

    v, rev, _ = finalized_with_file(world)
    job = create(world.writer, note_id=v.note_id)
    work()
    with pytest.raises(NotFoundError):
        exports().download_export(actor_for(world.reader), job.job_id)
    with pytest.raises(PermissionDeniedError):
        create(world.writer, note_id=v.note_id, mode="ARCHIVE")


def test_create_requires_export_grant(world, make_user):
    from apps.core.errors import PermissionDeniedError

    v, rev, _ = finalized_with_file(world)
    viewer = make_user()
    grant(viewer, world.project, "notes.read")
    with pytest.raises(PermissionDeniedError):
        create(viewer, note_id=v.note_id)


def test_revision_view_redacts_unreadable_attachment_names(world):
    from apps.notes.services import get_revision

    v, rev, _ = finalized_with_file(world)
    shown = get_revision(actor_for(world.reader), v.note_id, rev.id)["snapshot"]["attachments"][0]
    assert shown["filename"] == "접근 제한 원본" and shown["restricted"] is True
    own = get_revision(actor_for(world.writer), v.note_id, rev.id)["snapshot"]["attachments"][0]
    assert own["filename"] == "비밀원료-배합표.txt"


def test_export_api(api, world):
    v, rev, _ = finalized_with_file(world)
    w = api()
    w.login("writer")
    res = w.post("/api/v1/exports", {"scope_type": "NOTE", "scope_id": str(v.note_id), "include_attachments": True}, key="e1")
    assert res.status_code == 201
    eid = res.json()["data"]["id"]
    work()
    detail = w.get(f"/api/v1/exports/{eid}").json()["data"]
    assert detail["status"] == "SUCCEEDED"
    dl = w.get(f"/api/v1/exports/{eid}/download")
    assert dl.status_code == 200 and dl["Content-Disposition"].startswith("attachment;")
    assert "no-store" in dl["Cache-Control"]
