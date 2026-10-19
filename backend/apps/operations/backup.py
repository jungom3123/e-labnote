"""일관된 백업 세트·복원·복구 검증 (운영 문서 5장).

DB 덤프는 DB 종류와 무관한 Django 직렬화(JSON)를 쓴다.
ponytail: 전체 객체 JSON 직렬화 — 자료가 커지면 운영 PostgreSQL에서는 pg_dump + 같은 명세 형식으로 바꾼다.
검색 색인·작업 큐·세션은 재생성 가능한 파생/일시 데이터라 세트에서 뺀다. 원본·스냅샷·서명·감사기록은 반드시 포함한다.
"""
import hashlib
import itertools
import json
import shutil
import time
from pathlib import Path

from django.apps import apps
from django.core import serializers
from django.db import connection, transaction
from django.db.migrations.recorder import MigrationRecorder
from django.utils import timezone

from apps.assets.processing import REMOVED_BY_ANTIVIRUS

EXCLUDED_APPS = {"contenttypes", "sessions", "search", "jobs", "operations"}
EXCLUDED_MODELS = {"auth.permission", "auth.group"}
CHUNK = 1024 * 1024


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(CHUNK):
            h.update(chunk)
    return h.hexdigest()


def _models():
    for m in apps.get_models():
        if m._meta.app_label in EXCLUDED_APPS or m._meta.label_lower in EXCLUDED_MODELS or not m._meta.managed:
            continue
        yield m


def _counts() -> dict:
    from apps.accounts.models import User
    from apps.audit.models import AuditEvent
    from apps.assets.models import AssetVersion
    from apps.authorization.models import PermissionGrant
    from apps.notes.models import Note, NoteRevision
    from apps.reviews.models import InternalAttestation

    return {
        "users": User.objects.count(), "inactive_users": User.objects.filter(is_active=False).count(),
        "grants": PermissionGrant.objects.count(), "notes": Note.objects.count(), "revisions": NoteRevision.objects.count(),
        "attestations": InternalAttestation.objects.count(), "audit_events": AuditEvent.objects.count(),
        "asset_versions": AssetVersion.objects.count(),
    }


def _schema() -> dict:
    out = {}
    for app, name in MigrationRecorder.Migration.objects.values_list("app", "name").order_by("app", "name"):
        out[app] = name  # 앱별 마지막 적용 마이그레이션
    return out


def _required_secrets() -> list:
    names = ["DJANGO_SECRET_KEY"]
    if connection.vendor == "postgresql":
        names.append("POSTGRES_PASSWORD")
    return names


def create_backup(target) -> "BackupSet":  # noqa: F821
    from apps.assets import storage
    from apps.assets.models import AssetVersion, ExtractionArtifact
    from apps.audit.models import AuditEvent
    from apps.operations.models import BackupSet

    target = Path(target)
    if target.exists() and any(target.iterdir()):
        raise ValueError("백업 대상 디렉터리가 비어 있지 않다")
    (target / "files").mkdir(parents=True, exist_ok=True)
    bset = BackupSet.objects.create(location=str(target))
    try:
        snapshot_at = timezone.now()
        with transaction.atomic():  # 한 트랜잭션 안에서 읽어 DB 덤프·명세의 기준을 맞춘다
            with open(target / "db.json", "w", encoding="utf-8") as f:
                serializers.serialize("json", itertools.chain.from_iterable(m._default_manager.order_by("pk") for m in _models()), stream=f)
            counts = _counts()
            versions = list(AssetVersion.objects.select_related("scan").order_by("uploaded_at"))
            derived_keys = list(ExtractionArtifact.objects.filter(status="SUCCEEDED").values_list("text_object_key", flat=True))
        assets, missing, removed = [], [], []
        for v in versions:
            src = storage.path_of(v.storage_key)
            entry = {"asset_version_id": str(v.id), "storage_key": v.storage_key, "sha256": v.sha256, "byte_size": v.byte_size,
                     "scan_state": v.scan.state}
            if v.scan.error_code == REMOVED_BY_ANTIVIRUS:
                removed.append(entry)  # 서버 백신이 막은 감염 원본: 누락이 아니라 격리 기록(내려받기 불가로 이미 확정)
                continue
            if not src.exists():
                missing.append(entry)
                continue
            dst = target / "files" / v.storage_key
            dst.parent.mkdir(parents=True, exist_ok=True)
            try:
                shutil.copyfile(src, dst)
            except OSError as e:  # 읽을 수 없는 원본 하나가 백업 전체를 실패시키지 않게 누락으로 남긴다
                missing.append({**entry, "reason": f"UNREADABLE:{type(e).__name__}"})
                continue
            if _sha256(dst) != v.sha256 or dst.stat().st_size != v.byte_size:
                missing.append({**entry, "reason": "HASH_MISMATCH"})
                continue
            assets.append(entry)
        derived = []
        for key in derived_keys:
            src = storage.path_of(key)
            if src.exists():
                dst = target / "files" / key
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(src, dst)
                derived.append({"key": key, "sha256": _sha256(dst)})
        status = "SUCCESS" if not missing else "INCOMPLETE"
        manifest = {
            "backup_id": str(bset.id), "snapshot_at": snapshot_at.isoformat(), "status": status,
            "db": {"vendor": connection.vendor, "file": "db.json", "sha256": _sha256(target / "db.json")},
            "schema": _schema(), "counts": counts, "assets": assets, "derived": derived, "missing": missing,
            "removed_by_antivirus": removed,
            "required_secrets": _required_secrets(),
            "secret_recovery": "운영 비밀 저장소에서 별도로 복구한다. 키·암호는 이 세트에 포함하지 않는다.",
            "excluded": sorted(EXCLUDED_APPS | EXCLUDED_MODELS),
        }
        (target / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
        BackupSet.objects.filter(id=bset.id).update(
            status=status, finished_at=timezone.now(), snapshot_at=snapshot_at, manifest_hash=_sha256(target / "manifest.json"),
            asset_count=len(assets), missing_count=len(missing),
        )
        AuditEvent.objects.create(action="backup.completed", resource_type="backup_set", resource_id=bset.id,
                                  request_id="backup", after_ref=status)
    except Exception as e:  # noqa: BLE001 — 실패도 세트 상태로 남긴다
        BackupSet.objects.filter(id=bset.id).update(status="FAILED", finished_at=timezone.now(), error_code=type(e).__name__[:100])
        raise
    bset.refresh_from_db()
    return bset


def verify_backup_files(source) -> dict:
    source = Path(source)
    manifest = json.loads((source / "manifest.json").read_text(encoding="utf-8"))
    mismatched, missing = [], []
    if _sha256(source / manifest["db"]["file"]) != manifest["db"]["sha256"]:
        mismatched.append("db.json")
    for item in manifest["assets"] + [{"storage_key": d["key"], "sha256": d["sha256"]} for d in manifest["derived"]]:
        p = source / "files" / item["storage_key"]
        if not p.exists():
            missing.append(item["storage_key"])
        elif _sha256(p) != item["sha256"]:
            mismatched.append(item["storage_key"])
    ok = not mismatched and not missing and manifest["status"] == "SUCCESS"
    return {"ok": ok, "mismatched": mismatched, "missing": missing + [m["storage_key"] for m in manifest["missing"]],
            "manifest_status": manifest["status"]}


def restore_backup(source) -> dict:
    """빈 새 환경(마이그레이션 완료)에 세트를 복원한다. 운영 DB를 덮어쓰지 않도록 기존 사용자가 있으면 거부한다."""
    from django.conf import settings

    from apps.accounts.models import User
    from apps.search.indexing import rebuild_all

    source = Path(source)
    if User.objects.exists():
        raise RuntimeError("대상 DB가 비어 있지 않다 — 격리된 새 환경에서만 복원한다")
    check = verify_backup_files(source)
    if not check["ok"]:
        raise RuntimeError(f"백업 세트 검증 실패: {check}")
    manifest = json.loads((source / "manifest.json").read_text(encoding="utf-8"))
    root = Path(settings.ASSET_ROOT)
    for item in manifest["assets"] + [{"storage_key": d["key"]} for d in manifest["derived"]]:
        dst = root / item["storage_key"]
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source / "files" / item["storage_key"], dst)
    with transaction.atomic(), connection.constraint_checks_disabled():
        from apps.projects.models import Project

        Project.objects.filter(is_common=True).delete()  # 마이그레이션이 새로 만든 공통 업무 행 → 백업의 원래 행으로 대체
        with open(source / "db.json", encoding="utf-8") as f:
            for obj in serializers.deserialize("json", f):
                obj.save()
    connection.check_constraints()
    return {"restored_assets": len(manifest["assets"]), "search_documents": rebuild_all()}


def verify_restore(source) -> dict:
    """복원된 환경을 명세와 대조한다. 하나라도 실패하면 FAILED."""
    from apps.accounts.models import User
    from apps.assets import storage
    from apps.assets.models import AssetVersion
    from apps.core.contracts import ActorContext, SessionMode
    from apps.core.idempotency import payload_hash
    from apps.notes.models import NoteRevision
    from apps.notes.services import can_view_revision
    from apps.reviews.models import InternalAttestation
    from apps.search.models import SearchDocument

    started = time.monotonic()
    manifest = json.loads((Path(source) / "manifest.json").read_text(encoding="utf-8"))
    checks = []

    def check(name, ok, detail=None):
        checks.append({"name": name, "ok": bool(ok), "detail": detail})

    actual = _counts()
    check("counts_match_manifest", actual == manifest["counts"], {"expected": manifest["counts"], "actual": actual})
    bad_snapshots = [str(r.id) for r in NoteRevision.objects.all() if payload_hash(r.snapshot_json) != r.snapshot_hash]
    check("revision_snapshot_hashes", not bad_snapshots, bad_snapshots)
    bad_atts = [str(a.id) for a in InternalAttestation.objects.select_related("note_revision")
                if a.content_hash != a.note_revision.snapshot_hash]
    check("attestations_bound_to_revision_hash", not bad_atts, bad_atts)
    bad_files = []
    for v in AssetVersion.objects.exclude(scan__error_code=REMOVED_BY_ANTIVIRUS):
        p = storage.path_of(v.storage_key)
        if not p.exists() or _sha256(p) != v.sha256:
            bad_files.append(str(v.id))
    check("asset_files_and_hashes", not bad_files, bad_files)
    readable = True
    for rev in NoteRevision.objects.select_related("note")[:20]:
        u = User.objects.get(id=rev.submitted_by_id)
        actor = ActorContext(u.id, "restore-verify", SessionMode.WORKSPACE, u.authz_epoch)
        readable &= (not u.is_active) or can_view_revision(actor, rev)
    check("representative_notes_readable_by_submitter", readable)
    revisions = NoteRevision.objects.count()
    check("search_index_regenerated", revisions == 0 or SearchDocument.objects.filter(kind="NOTE").exists())
    status = "SUCCESS" if all(c["ok"] for c in checks) else "FAILED"
    return {"status": status, "backup_id": manifest["backup_id"], "snapshot_at": manifest["snapshot_at"],
            "restored_at": timezone.now().isoformat(), "duration_seconds": int(time.monotonic() - started), "checks": checks}
