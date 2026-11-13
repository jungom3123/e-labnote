"""내보내기 패키지 생성 (worker). 요청 때 고정한 개정본만 담고, 생성 시점 권한을 다시 검사한다."""
import hashlib
import io
import json
import re
import zipfile

from django.utils import timezone

from apps.assets import storage
from apps.assets.models import AssetVersion
from apps.core.contracts import ActorContext, SessionMode
from apps.core.errors import PermissionDeniedError
from apps.exports.models import ExportJob
from apps.exports.services import EXPIRY, _authorize_scope
from apps.notes.contracts import STATEMENTS
from apps.notes.models import NoteRevision
from apps.notes.services import can_view_revision

KIND = {"AUTHOR_SUBMIT": "작성자 확인", "REVIEW_APPROVE": "검토 확인"}


def _requester(job) -> ActorContext:
    from apps.accounts.models import User

    u = User.objects.get(id=job.requester_id)
    return ActorContext(u.id, "export-worker", SessionMode.WORKSPACE, u.authz_epoch)


def _safe(name: str) -> str:
    return re.sub(r"[^\w.\-가-힣]", "_", name)[:80] or "file"


def _attestations(rev) -> list:
    return [{"kind": a.kind, "actor_id": str(a.actor_id), "actor_name": a.actor_name_snapshot, "statement_version": a.statement_version,
             "statement": STATEMENTS.get(a.statement_version), "content_hash": a.content_hash, "occurred_at": a.occurred_at.isoformat()}
            for a in rev.attestations.order_by("occurred_at")]


def _decisions(rev) -> list:
    from apps.notes.submission import review_decisions

    return review_decisions(rev)


DECISION = {"APPROVE": "승인", "RETURN": "반려"}


def _markdown(rev, snap, attestations, decisions) -> str:
    def ref(kind):
        if kind == "experiment" and "experiments" in snap:  # schema 2
            return ", ".join(e["code"] for e in snap["experiments"]) or ("없음" if snap.get("no_experiments") else "미선택")
        r = snap.get(f"primary_{kind}")
        if r:
            return r["code"] + (f" v{r['version_no']}" if "version_no" in r else f" · {r.get('title', '')}")
        return f"없음 ({snap.get(f'{kind}_none_reason')})"

    lines = [
        f"# {snap['display_number']} v{rev.revision_no} · {snap.get('title', '')}", "",
        *([f"- 프로젝트: {snap['project']['code']} · {snap['project']['name']}"] if snap.get("project") else []),
        f"- 업무일: {snap.get('work_date')}",
        f"- 작성: {snap['author']['display_name']} / 제출: {snap['submitted_by']['display_name']}" + (" (인계 후 제출)" if snap.get("handed_over") else ""),
        f"- 실험번호: {ref('experiment')}", *([] if "experiments" in snap else [f"- 배합번호: {ref('formulation')}"]),
        f"- 제출 시각(UTC): {rev.submitted_at.isoformat()}", f"- 스냅샷 지문(sha256): {rev.snapshot_hash}", "",
    ]
    if snap.get("amendment_reason"):
        lines += [f"정정 사유: {snap['amendment_reason']}", ""]
    for label, key in (("목적", "purpose"), ("결과", "result_summary"), ("해석", "interpretation")):
        if snap.get(key):
            lines += [f"## {label}", snap[key], ""]
    from apps.notes.body import lines as body_lines

    blocks = body_lines(snap.get("body_json"))
    if any(blocks):
        lines += ["## 본문", *blocks, ""]
    if snap.get("attachments"):
        lines += ["## 첨부", *[f"- {a['filename']} ({a.get('caption', '')}) sha256 {a['sha256']}" for a in snap["attachments"]], ""]
    decided = [f"- {DECISION.get(d['decision'], d['decision'])} · {d['actor_name']} · {d['at']}" + (f" · {d['reason']}" if d["reason"] else "")
               for d in decisions]
    lines += ["## 검토 결정", *(decided or ["- 아직 없음"]), ""]
    if attestations:  # T36 이전 개정본의 옛 서명
        lines += ["## 내부 확인 서명", *[f"- {KIND.get(a['kind'], a['kind'])} · {a['actor_name']} · {a['occurred_at']} · “{a['statement']}”"
                                    for a in attestations], "",
                  "> 앱 내부 확인 기록이며 공인 전자서명·외부 시점인증이 아닙니다."]
    return "\n".join(lines)


def build_export(export_id) -> None:
    job = ExportJob.objects.get(id=export_id)
    if job.status in ("SUCCEEDED", "FAILED"):
        return  # 재시도·중복 작업
    actor = _requester(job)
    revisions = list(NoteRevision.objects.filter(id__in=job.fixed_revision_ids).select_related("note").order_by("note__seq", "revision_no"))
    try:
        _authorize_scope(actor, job.project_id)
        if not all(can_view_revision(actor, r) for r in revisions):
            raise PermissionDeniedError()
    except PermissionDeniedError:
        ExportJob.objects.filter(id=job.id).update(status="FAILED", error_code="PERMISSION_REVOKED")
        return

    from apps.assets.services import hidden_versions

    hidden = hidden_versions(actor.user_id).values("id")  # 요청자가 볼 수 없는 제출 전 실험 첨부는 담지 않는다(O-36)
    buf, manifest_revs, manifest_atts = io.BytesIO(), [], []
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for rev in revisions:
            snap = rev.snapshot_json
            base = f"notes/{_safe(snap['display_number'])}-v{rev.revision_no}"
            attestations, decisions = _attestations(rev), _decisions(rev)
            z.writestr(f"{base}.json", json.dumps({"revision_id": str(rev.id), "revision_no": rev.revision_no,
                                                   "snapshot_hash": rev.snapshot_hash, "submitted_at": rev.submitted_at.isoformat(),
                                                   "snapshot": snap, "attestations": attestations, "decisions": decisions}, ensure_ascii=False, indent=2))
            z.writestr(f"{base}.md", _markdown(rev, snap, attestations, decisions))
            manifest_revs.append({"note_id": str(rev.note_id), "display_number": snap["display_number"], "revision_no": rev.revision_no,
                                  "snapshot_hash": rev.snapshot_hash, "redacted": False,
                                  "path": f"{base}.json", "markdown_path": f"{base}.md"})
            if not job.include_attachments:
                continue
            for a in rev.snapshot_json.get("attachments", []):
                av = AssetVersion.objects.select_related("asset", "scan").exclude(id__in=hidden).filter(id=a["asset_version_id"]).first()
                if av is None or av.scan.state != "CLEAN":
                    continue
                path = f"attachments/{av.id}-{_safe(av.original_filename)}"
                if path not in z.namelist():
                    z.writestr(path, storage.read_bytes(av.storage_key))
                    manifest_atts.append({"asset_version_id": str(av.id), "sha256": av.sha256, "byte_size": av.byte_size, "path": path})
        manifest = {
            "export_id": str(job.id), "created_at": timezone.now().isoformat(), "requester_id": str(job.requester_id),
            "mode": job.mode, "scope": {"type": job.scope_type, "id": str(job.scope_id)},
            "complete": True,
            "attachments_included": job.include_attachments, "history_included": job.include_history,
            "revisions": manifest_revs, "attachments": manifest_atts, "restrictions": [],
            "notice": "앱 내부 확인 기록이며 외부 시점인증이 아닙니다.",
        }
        z.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
    data = buf.getvalue()
    key = f"exports/{job.id}.zip"
    storage.write_derived(key, data)
    ExportJob.objects.filter(id=job.id).update(
        status="SUCCEEDED", package_key=key, package_hash=hashlib.sha256(data).hexdigest(), restriction_manifest=[],
        complete=manifest["complete"], expires_at=timezone.now() + EXPIRY,
    )
