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
from django.db.models import Q
from django.db.migrations.recorder import MigrationRecorder
from django.utils import timezone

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


# 이관·복원 변환이 남기는 감사기록의 정확한 모양. request_id는 클라이언트 헤더 값이라 접두사만으로는 거르지 않는다.
MIGRATION_REQUEST_ID = "migration:t36"
MIGRATION_ACTIONS = ("material.code_deduplicated", "project.lifecycle_changed")
MIGRATION_EVENTS = Q(actor__isnull=True, request_id=MIGRATION_REQUEST_ID, action__in=MIGRATION_ACTIONS)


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
        "attestations": InternalAttestation.objects.count(), "audit_events": AuditEvent.objects.exclude(MIGRATION_EVENTS).count(),  # 이관·복원 변환이 더한 기록은 세트 건수와 비교하지 않는다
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
        assets, missing = [], []
        for v in versions:
            src = storage.path_of(v.storage_key)
            entry = {"asset_version_id": str(v.id), "storage_key": v.storage_key, "sha256": v.sha256, "byte_size": v.byte_size,
                     "scan_state": v.scan.state}
            if not src.exists():
                missing.append(entry)
                continue
            dst = target / "files" / v.storage_key
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, dst)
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


def run_backup_with_maintenance(target, wait_seconds=60) -> "BackupSet":  # noqa: F821
    """점검 모드 켜기 -> 다른 RUNNING 작업 대기 -> create_backup -> finally 점검 끄기. 명령과 작업 처리기가 공용.

    LEASE(5분)보다 오래 걸려도 worker가 하나뿐이면 무해하다. worker가 둘 이상이면 둘째가 임대 만료로 보고 작업을
    FAILED 처리할 수 있고, 도중에 프로세스가 죽으면 finally가 돌지 않아 점검 모드가 켜진 채 남는다
    (worker 재시작 시 recover_interrupted_backup이 정리한다).
    """
    from apps.jobs.models import BackgroundJob
    from apps.operations.models import MaintenanceState

    MaintenanceState.objects.update_or_create(id=1, defaults={"active": True, "reason": "backup"})
    try:
        deadline = time.monotonic() + wait_seconds
        # 자기 자신(backup.create)은 기다리지 않는다
        while BackgroundJob.objects.filter(status="RUNNING").exclude(kind="backup.create").exists():
            if time.monotonic() > deadline:
                raise TimeoutError("실행 중인 작업이 끝나지 않아 백업을 중단했다")
            time.sleep(1)
        return create_backup(target)
    finally:
        MaintenanceState.objects.filter(id=1).update(active=False)


def recover_interrupted_backup() -> None:
    """worker 시작 시 호출. worker는 하나뿐이므로 이때 RUNNING인 백업은 이전 프로세스가 죽으며 남긴 것이다."""
    from apps.jobs.models import BackgroundJob
    from apps.operations.models import BackupSet, MaintenanceState

    BackgroundJob.objects.filter(kind="backup.create", status="RUNNING").update(
        status="FAILED", last_error_code="WorkerRestarted", lease_until=None)
    BackupSet.objects.filter(status="RUNNING").update(status="FAILED", error_code="WorkerRestarted")
    # 사람이 켠 점검(사유가 backup이 아님)은 건드리지 않는다
    MaintenanceState.objects.filter(id=1, active=True, reason="backup").update(active=False)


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


def _upgrade_legacy_experiments(records: list) -> list:
    """catalog 0006(T30) 이전 세트의 실험·수행 기록을 이관과 같게 바꾼다: 상태 이름·SUBMITTED, 차시 번호, 첫 칸(s1)의 배합."""
    legacy = {r["pk"] for r in records if r["model"] == "catalog.experiment" and "status" not in r["fields"]}
    if not legacy:
        return records
    by_exp = {}
    for r in records:
        if r["model"] == "catalog.experiment" and r["pk"] in legacy:
            r["fields"].pop("registration_status", None)
            r["fields"]["status"] = "SUBMITTED"
        elif r["model"] == "catalog.executionrecord" and r["fields"]["experiment"] in legacy:
            by_exp.setdefault(r["fields"]["experiment"], []).append(r)
    extra, seq = [], {}
    for eid, runs in by_exp.items():
        for n, r in enumerate(sorted(runs, key=lambda r: (r["fields"]["executed_date"], r["pk"])), start=1):
            r["fields"]["run_no"], seq[eid] = n, n
            if r["fields"].get("formulation_version"):
                extra.append({"model": "catalog.executionformulation",
                              "fields": {"execution": r["pk"], "slot_id": "s1", "formulation_version": r["fields"]["formulation_version"]}})
    for r in records:
        if r["model"] == "catalog.experiment" and r["pk"] in seq:
            r["fields"]["run_seq"] = seq[r["pk"]]
    return records + extra


def _upgrade_legacy_notes(records: list) -> list:
    """notes 0005(T32) 이전 세트의 작업 초안을 이관과 같게 바꾼다: 제출된 실험에 LINKED → 포함 목록 1건, NONE → no_experiments."""
    from uuid import uuid4

    from django.utils import timezone

    legacy = [r for r in records if r["model"] == "notes.noteworkingcopy" and "no_experiments" not in r["fields"]]
    if not legacy:
        return records
    status = {r["pk"]: r["fields"]["status"] for r in records if r["model"] == "catalog.experiment"}
    extra = []
    for r in legacy:
        f = r["fields"]
        f["no_experiments"] = f.get("primary_experiment_state") == "NONE"
        if f.get("primary_experiment_state") == "LINKED" and status.get(str(f.get("primary_experiment"))) == "SUBMITTED":
            extra.append({"model": "notes.noteexperiment", "pk": str(uuid4()), "fields": {
                "note": r["pk"], "experiment": f["primary_experiment"], "excerpts": [], "added_by": f["updated_by"],
                "added_at": timezone.now().isoformat()}})
    return records + extra


def _upgrade_legacy_measurements(records: list) -> list:
    """catalog 0007(T31) 이전 세트의 item 없는 측정 결과를 이관(0004)과 같은 규칙으로 항목에 연결한다: (이름 키, 단위 키)마다 항목, 세트에 있으면 그것."""
    from collections import Counter
    from uuid import uuid4

    from django.utils import timezone

    from apps.core.validation import norm_key

    def common(values):  # 0004 _most_common: 가장 많이 쓰인 값, 동률이면 사전순 첫째
        c = Counter(values)
        return sorted(c, key=lambda v: (-c[v], v))[0]

    todo = [r for r in records if r["model"] == "catalog.measurementresult" and not r["fields"].get("item")]
    if not todo:
        return records
    by_key = {r["fields"]["key"]: r["pk"] for r in records if r["model"] == "measurements.measurementitem"}
    groups = {}
    for r in todo:  # 0004와 같은 키: 이름키 200자 + U+001F + 단위키 100자
        groups.setdefault(f"{norm_key(r['fields']['metric_name'])[:200]}{norm_key(r['fields']['unit'])[:100]}", []).append(r)
    extra = []
    for key, rows in groups.items():
        if key not in by_key:
            by_key[key] = str(uuid4())
            extra.append({"model": "measurements.measurementitem", "pk": by_key[key], "fields": {
                "name": common(r["fields"]["metric_name"] for r in rows), "key": key, "unit": common(r["fields"]["unit"] for r in rows),
                "kind": "NUMBER", "grade_options": [], "active": True, "created_by": None, "created_at": timezone.now().isoformat()}})
        for r in rows:
            r["fields"]["item"] = by_key[key]
    return records + extra


def _upgrade_legacy_collections(records: list) -> list:
    """catalog 0008·templates 0002·assets 0002·authorization 0005(T36) 이전 세트를 이관과 같은 규칙으로 바꾼다(명세 3.4).
    배합표인 묶음만 FormulationTable로 남기고, 배합표 아닌 묶음의 배합은 table=None, 원료 코드는 연구실 유일하게 정리하고(O-60),
    템플릿 기본은 연구실에 하나, '실험 첨부' 묶음의 원본은 for_experiment=True. 서명·체크포인트·재인증 이벤트는 건드리지 않는다."""
    from uuid import uuid4

    from django.utils import timezone

    colls = {r["pk"]: r["fields"] for r in records if r["model"] == "catalog.collection"}
    if not colls:
        return records
    tables = {pk for pk, f in colls.items() if f.get("is_formulation_table")}
    lab_default = min((r["pk"] for r in records if r["model"] == "templates.template" and r["fields"].get("is_default")
                       and colls.get(r["fields"].get("collection"), {}).get("scope") == "LAB"), default=None)
    # catalog 0008 dedupe_material_codes와 같은 규칙: 등록 감사기록의 시각 순(기록 없는 원료는 뒤), 같으면 id 순. 첫 행만 코드를 둔다
    from django.utils.dateparse import parse_datetime

    reg = {}
    for r in records:
        if r["model"] == "audit.auditevent" and r["fields"].get("action") == "material.registered":
            at = parse_datetime(r["fields"]["at"]).timestamp()
            reg[r["fields"]["resource_id"]] = min(at, reg.get(r["fields"]["resource_id"], at))
    materials = sorted((r for r in records if r["model"] == "catalog.material"),
                       key=lambda r: (r["pk"] not in reg, reg.get(r["pk"], 0), r["pk"]))
    taken, seen, extra = {r["fields"]["code"] for r in materials}, set(), []
    for r in materials:
        f = r["fields"]
        if f["code"] not in seen:
            seen.add(f["code"])
            continue
        suffix, n = f" ({colls.get(f.get('collection'), {}).get('name', '')[:40]})", 1  # 이름은 40자까지만 — 결과가 항상 100자 안에 든다
        while True:
            new = f["code"][: 100 - len(suffix)] + suffix
            if new not in taken:
                break
            n += 1
            suffix = f" ({n})"
        taken.add(new)
        extra.append({"model": "audit.auditevent", "pk": str(uuid4()), "fields": {
            "actor": None, "action": "material.code_deduplicated", "resource_type": "material", "resource_id": r["pk"],
            "before_ref": f["code"], "after_ref": new, "at": timezone.now().isoformat(), "request_id": MIGRATION_REQUEST_ID,
            "reason": "T36: 연구실 공통 원료 코드 유일화(A-104)"}})
        f["code"] = new
    out = []
    for r in records:
        m, f = r["model"], r["fields"]
        if m == "catalog.collection":
            if r["pk"] not in tables:
                continue
            r["model"] = "catalog.formulationtable"
            for k in ("scope", "owner_user", "is_formulation_table"):
                f.pop(k, None)
        elif m == "catalog.formulation":
            f["table"] = f.pop("collection", None) if f.get("collection") in tables else None
            f.pop("collection", None)
        elif m in ("catalog.material", "catalog.sourcedocument", "templates.template", "assets.asset", "assets.uploadsession"):
            c = colls.get(f.pop("collection", None), {})
            if m == "templates.template":
                f["is_default"] = bool(f.get("is_default")) and r["pk"] == lab_default
            elif m in ("assets.asset", "assets.uploadsession"):
                f["for_experiment"] = c.get("scope") == "LAB" and c.get("name") == "실험 첨부"
        elif m == "authorization.permissiongrant" and f.get("scope_type") == "COLLECTION":
            continue
        out.append(r)
    return out + extra


def _upgrade_legacy_projects(records: list) -> list:
    """projects 0004·exports 0003(T36) 이전 세트를 이관과 같게 바꾼다: CLOSED → ARCHIVED(감사기록 1건씩), 참여자 표·ExportJob.mode 버림."""
    from uuid import uuid4

    from django.utils import timezone

    out, extra = [], []
    for r in records:
        if r["model"] == "projects.projectmembership":
            continue
        if r["model"] == "exports.exportjob":
            r["fields"].pop("mode", None)
        elif r["model"] == "projects.project" and r["fields"].get("status") == "CLOSED":
            r["fields"]["status"] = "ARCHIVED"
            r["fields"]["row_version"] = r["fields"].get("row_version", 0) + 1
            extra.append({"model": "audit.auditevent", "pk": str(uuid4()), "fields": {
                "actor": None, "action": "project.lifecycle_changed", "resource_type": "project", "resource_id": r["pk"],
                "before_ref": "CLOSED", "after_ref": "ARCHIVED", "at": timezone.now().isoformat(), "request_id": MIGRATION_REQUEST_ID,
                "reason": "T36: CLOSED 상태 삭제(A-89)"}})
        out.append(r)
    return out + extra


def reset_sequences() -> None:
    """PostgreSQL: 명시한 기본키로 복원한 표의 번호 순서를 최댓값 뒤로 맞춘다(안 하면 복원 뒤 첫 쓰기가 키 충돌)."""
    if connection.vendor != "postgresql":
        return
    from django.apps import apps
    from django.core.management.color import no_style

    with connection.cursor() as cur:
        for sql in connection.ops.sequence_reset_sql(no_style(), apps.get_models()):
            cur.execute(sql)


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
            records = _upgrade_legacy_projects(_upgrade_legacy_measurements(_upgrade_legacy_notes(
                _upgrade_legacy_experiments(_upgrade_legacy_collections(json.load(f))))))
        for obj in serializers.deserialize("python", records):
            obj.save()
    connection.check_constraints()
    reset_sequences()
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
    expected = dict(manifest["counts"])
    with open(Path(source) / manifest["db"]["file"], encoding="utf-8") as f:  # T36 이전 세트: 복원 변환이 버린 COLLECTION 범위 grant는 기대 건수에서 뺀다
        expected["grants"] -= sum(1 for r in json.load(f) if r["model"] == "authorization.permissiongrant" and r["fields"].get("scope_type") == "COLLECTION")
    check("counts_match_manifest", actual == expected, {"expected": expected, "actual": actual})
    bad_snapshots = [str(r.id) for r in NoteRevision.objects.all() if payload_hash(r.snapshot_json) != r.snapshot_hash]
    check("revision_snapshot_hashes", not bad_snapshots, bad_snapshots)
    bad_atts = [str(a.id) for a in InternalAttestation.objects.select_related("note_revision")
                if a.content_hash != a.note_revision.snapshot_hash]
    check("attestations_bound_to_revision_hash", not bad_atts, bad_atts)
    bad_files = []
    for v in AssetVersion.objects.all():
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
