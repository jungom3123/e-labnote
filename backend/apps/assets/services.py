"""원본 업로드·조회 (FR-010). 검사 전·격리 파일은 열람·다운로드·추출하지 않는다."""
import os
import re
from uuid import UUID

from django.conf import settings
from django.db import transaction
from django.http import FileResponse, HttpResponse

from apps.assets import storage
from apps.assets.contracts import UploadInput
from apps.assets.models import Asset, AssetScan, AssetVersion, UploadSession
from apps.assets.processing import ALLOWED
from apps.audit.services import append_event
from apps.authorization.services import allowed_scope, authorize
from apps.catalog.models import Collection
from apps.core.contracts import ActorContext, CommandMeta, JobRef, ResourceRef
from apps.core.errors import DomainError, NotFoundError
from apps.core.validation import get_or_404
from apps.jobs.models import BackgroundJob
from apps.jobs.services import enqueue


class UnsupportedMediaTypeError(DomainError):
    status, code, message = 415, "UNSUPPORTED_MEDIA_TYPE", "허용되지 않는 파일 형식입니다."


class PayloadTooLargeError(DomainError):
    status, code, message = 413, "PAYLOAD_TOO_LARGE", "허용 크기를 넘었습니다."


class UploadIncompleteError(DomainError):
    status, code, message = 409, "UPLOAD_INCOMPLETE", "전송된 길이가 신고한 길이와 다릅니다."


class AssetNotAvailableError(DomainError):
    status, code, message = 409, "ASSET_NOT_AVAILABLE", "안전 검사를 통과하지 않은 원본은 열 수 없습니다."


def safe_display_name(filename: str) -> str:
    name = re.split(r"[\\/]", str(filename or ""))[-1]
    name = "".join(ch for ch in name if ch.isprintable()).strip()[:200]
    return name or "file"


def _coll_ref(collection_id) -> ResourceRef:
    return ResourceRef("collection", collection_id)


def _my_session(actor: ActorContext, upload_id, lock=False) -> UploadSession:
    qs = UploadSession.objects.select_for_update() if lock else UploadSession.objects
    s = qs.filter(id=upload_id, actor_id=actor.user_id).first()
    if s is None:
        raise NotFoundError()
    return s


def begin_upload(actor: ActorContext, data: UploadInput, meta: CommandMeta) -> UUID:
    asset = None
    if data.asset_id:
        asset = get_or_404(Asset, data.asset_id, "asset_id")
        collection = asset.collection
    else:
        collection = get_or_404(Collection, data.collection_id, "collection_id")
    authorize(actor, "assets.upload", _coll_ref(collection.id))
    name = safe_display_name(data.filename)
    kind = ALLOWED.get(os.path.splitext(name)[1].lower())
    if kind is None:
        raise UnsupportedMediaTypeError()
    if not isinstance(data.byte_size, int) or data.byte_size <= 0:
        raise DomainError(fields={"byte_size": "파일 길이가 필요합니다."})
    if data.byte_size > settings.ASSET_MAX_BYTES:
        raise PayloadTooLargeError()
    s = UploadSession.objects.create(
        actor_id=actor.user_id, collection=collection, asset=asset, filename=name, declared_type=kind, declared_size=data.byte_size,
    )
    return s.id


def write_upload_content(actor: ActorContext, upload_id, stream) -> None:
    s = _my_session(actor, upload_id)
    if s.state == "COMPLETED":
        raise DomainError("이미 완료된 업로드입니다.")
    try:
        size, digest = storage.write_quarantine(s.id, stream, min(s.declared_size, settings.ASSET_MAX_BYTES))
    except storage.TooLarge:
        raise PayloadTooLargeError()
    UploadSession.objects.filter(id=s.id).update(received_size=size, sha256=digest, state="RECEIVED")


def complete_upload(actor: ActorContext, upload_id, meta: CommandMeta) -> JobRef:
    """서버가 길이·해시를 확인하고 원본을 확정한 뒤 검사 작업을 같은 트랜잭션에서 등록한다. 반복 호출은 같은 결과."""
    with transaction.atomic():
        s = _my_session(actor, upload_id, lock=True)
        if s.state == "COMPLETED":
            job = BackgroundJob.objects.get(unique_key=f"scan:{s.version_id}")
            return JobRef(job.id, job.status)
        if s.state != "RECEIVED" or s.received_size != s.declared_size:
            raise UploadIncompleteError()
        key = storage.promote(s.id, s.sha256)
        asset = s.asset or Asset.objects.create(collection=s.collection, owner_user_id=actor.user_id, display_name=s.filename)
        locked = Asset.objects.select_for_update().get(id=asset.id)
        no = (locked.versions.order_by("-version_no").values_list("version_no", flat=True).first() or 0) + 1
        v = AssetVersion.objects.create(
            asset=locked, version_no=no, original_filename=s.filename, storage_key=key, byte_size=s.received_size,
            sha256=s.sha256, declared_type=s.declared_type, uploaded_by_id=actor.user_id,
        )
        AssetScan.objects.create(asset_version=v)
        UploadSession.objects.filter(id=s.id).update(state="COMPLETED", version=v)
        append_event(actor, "asset.uploaded", ResourceRef("asset_version", v.id), meta, after_ref=f"sha256:{s.sha256}")
        return enqueue("asset.scan", {"version_id": str(v.id)}, unique_key=f"scan:{v.id}")


def upload_result(actor: ActorContext, upload_id) -> dict:
    s = _my_session(actor, upload_id)
    if s.version_id is None:
        raise UploadIncompleteError()
    v = s.version
    return {"asset_id": str(v.asset_id), "version_id": str(v.id), "version_no": v.version_no}


def _extraction_status(v: AssetVersion) -> str:
    art = v.extractions.order_by("-created_at").first()
    if art:
        return art.status
    if BackgroundJob.objects.filter(unique_key__startswith=f"extract:{v.id}:").exclude(status="SUCCEEDED").exists():
        return "QUEUED"
    return "NOT_REQUESTED"


def _version_view(v: AssetVersion) -> dict:
    return {
        "id": str(v.id), "asset_id": str(v.asset_id), "version_no": v.version_no, "original_filename": v.original_filename,
        "byte_size": v.byte_size, "sha256": v.sha256, "declared_type": v.declared_type,
        "uploaded_at": v.uploaded_at.isoformat(), "scan_state": v.scan.state, "scan_engine": v.scan.engine,
        "scan_error": v.scan.error_code, "extraction_status": _extraction_status(v),
    }


def _readable_version(actor: ActorContext, version_id, action="assets.read") -> AssetVersion:
    v = get_or_404(AssetVersion, version_id, "version_id")
    authorize(actor, action, _coll_ref(v.asset.collection_id))
    return v


def get_version(actor: ActorContext, version_id) -> dict:
    return _version_view(_readable_version(actor, version_id))


def list_assets(actor: ActorContext, collection_id) -> list:
    coll = get_or_404(Collection, collection_id, "collection_id")
    authorize(actor, "assets.read", _coll_ref(coll.id))
    out = []
    for a in coll.assets.order_by("display_name"):
        latest = a.versions.order_by("-version_no").first()
        out.append({"id": str(a.id), "display_name": a.display_name, **({
            "version_id": str(latest.id), "version_no": latest.version_no,
            "scan_state": latest.scan.state, "extraction_status": _extraction_status(latest),
        } if latest else {})})
    return out


def readable_collection_ids(actor: ActorContext) -> set:
    return allowed_scope(actor, "assets.read").any_ids


def extracted_text(actor: ActorContext, version_id) -> str:
    v = _readable_version(actor, version_id)
    if v.scan.state != "CLEAN":
        raise AssetNotAvailableError()
    art = v.extractions.filter(status="SUCCEEDED").first()
    if art is None:
        raise AssetNotAvailableError("추출된 텍스트가 없습니다.")
    return storage.read_bytes(art.text_object_key).decode("utf-8")


def fetch_asset(actor: ActorContext, version_id, purpose: str):
    """서버 인증 경로로만 전송한다. 공개 원본 URL은 없다."""
    action = "assets.download" if purpose == "download" else "assets.read"
    v = _readable_version(actor, version_id, action)
    if v.scan.state != "CLEAN":
        raise AssetNotAvailableError()
    if purpose == "download":
        res = FileResponse(storage.open_stream(v.storage_key), as_attachment=True, filename=v.original_filename,
                           content_type="application/octet-stream")
        append_event(actor, "asset.downloaded", ResourceRef("asset_version", v.id), CommandMeta("download", ""))
    elif v.declared_type in ("png", "jpeg"):
        res = FileResponse(storage.open_stream(v.storage_key), content_type=f"image/{v.declared_type}")
        res["Content-Security-Policy"] = "sandbox; default-src 'none'"
    else:
        res = HttpResponse(extracted_text(actor, version_id), content_type="text/plain; charset=utf-8")
    res["X-Content-Type-Options"] = "nosniff"
    res["Cache-Control"] = "private, no-store"
    return res
