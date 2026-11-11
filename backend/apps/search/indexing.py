"""색인 갱신. 업무 트랜잭션 안에서 동기로 호출한다.

ponytail: 동기 갱신. 색인 비용이 저장 지연을 키우면 BackgroundJob(`search.index`)으로 옮긴다.
"""
from django.db import transaction

from apps.search.models import SearchDocument

REVIEW_STATE = {"OPEN": "SUBMITTED", "APPROVED": "FINALIZED", "RETURNED": "RETURNED"}


def _body_text(body_json) -> str:
    from apps.notes.body import lines

    return "\n".join(lines(body_json))


def _experiment_codes(experiment_id) -> list:
    """대표 실험의 시료번호·사용 로트까지 번호 검색에 포함한다."""
    from apps.catalog.models import ExecutionMaterial, Sample

    if not experiment_id:
        return []
    samples = Sample.objects.filter(experiment_id=experiment_id).values_list("code", flat=True)
    lots = ExecutionMaterial.objects.filter(execution__experiment_id=experiment_id).values_list("material_lot__supplier_lot_code", flat=True)
    return [*samples, *lots]


def _codes(*values) -> str:
    return " " + " ".join(v for v in values if v) + " "


def _upsert(owner_type, owner_id, **fields):
    SearchDocument.objects.update_or_create(owner_type=owner_type, owner_id=owner_id, defaults=fields)


def index_revision(rev) -> None:
    from apps.notes.models import Note

    note = Note.objects.get(id=rev.note_id)  # 최신 개정본 포인터를 다시 읽는다
    s = rev.snapshot_json
    from apps.reviews.models import ReviewRequest

    review = ReviewRequest.objects.filter(note_revision_id=rev.id).first()  # 방금 바뀐 검토 상태를 새로 읽는다
    if "experiments" in s:  # schema 2: 포함한 실험 전부
        exps, form = s["experiments"], None
    else:  # schema 1: 옛 대표 실험·배합
        exps, form = [s["primary_experiment"]] if s.get("primary_experiment") else [], s.get("primary_formulation")
    _upsert(
        "note_revision", rev.id, kind="NOTE", note_id=note.id, project_id=note.project_id, revision_no=rev.revision_no,
        is_latest=rev.id == note.latest_submitted_revision_id, state=REVIEW_STATE.get(review.status, "SUBMITTED") if review else "SUBMITTED",
        display_number=note.display_number, title=s.get("title", ""),
        body_text="\n".join([s.get("purpose", ""), s.get("result_summary", ""), s.get("interpretation", ""),
                             s.get("formulation_description", ""), _body_text(s.get("body_json")),
                             # 첨부 캡션은 노트 본문의 일부로 검색한다. 파일명은 원본 권한 대상이라 넣지 않는다.
                             *[a.get("caption", "") for a in s.get("attachments", [])]]),
        codes=_codes(note.display_number, *[e["code"] for e in exps], form and form["code"],
                     *[c for e in exps for c in _experiment_codes(e["id"])]),
        work_date=s.get("work_date"), author_id=note.author_user_id, responsible_id=note.responsible_user_id,
    )
    SearchDocument.objects.filter(kind="NOTE", note_id=note.id).exclude(owner_id=note.latest_submitted_revision_id).update(is_latest=False)


def index_draft(note) -> None:
    """작성 중 초안만 색인한다. 제출 후 내용은 개정본 문서가 맡는다."""
    from apps.notes.models import Note, NoteWorkingCopy

    note = Note.objects.get(id=note.id)
    if note.lifecycle_state != "ACTIVE" or note.workflow_state != "DRAFT":
        SearchDocument.objects.filter(owner_type="note_draft", owner_id=note.id).delete()
        return
    d = NoteWorkingCopy.objects.select_related("primary_formulation_version__formulation").get(note=note)
    fv = d.primary_formulation_version
    exps = list(note.experiment_links.select_related("experiment"))  # 제출된 실험만 들어간다(A-85)
    _upsert(
        "note_draft", note.id, kind="DRAFT", note_id=note.id, project_id=note.project_id, is_latest=True, state="DRAFT",
        display_number=note.display_number, title=d.title,
        body_text="\n".join([d.purpose, d.result_summary, d.interpretation, d.formulation_description, _body_text(d.body_json),
                             *note.attachments.values_list("caption", flat=True)]),
        codes=_codes(note.display_number, *[l.experiment.code for l in exps], fv and fv.formulation.code,
                     *[c for l in exps for c in _experiment_codes(l.experiment_id)]),
        work_date=d.work_date, author_id=note.author_user_id, responsible_id=note.responsible_user_id,
    )


def index_asset(version, text: str) -> None:
    """원본 추출 텍스트는 원본 묶음의 열람 권한으로만 검색된다(노트 권한과 분리)."""
    _upsert(
        "asset_version", version.id, kind="ASSET", collection_id=version.asset.collection_id, asset_version_id=version.id,
        is_latest=True, state="CLEAN", title=version.original_filename, body_text=text, codes=_codes(),
        author_id=version.uploaded_by_id,
    )


@transaction.atomic
def rebuild_all() -> int:
    """원본 기록에서 색인을 처음부터 다시 만든다(색인 복구)."""
    from apps.assets import storage
    from apps.assets.models import ExtractionArtifact
    from apps.notes.models import Note, NoteRevision

    SearchDocument.objects.all().delete()
    for rev in NoteRevision.objects.select_related("note").iterator():
        index_revision(rev)
    for note in Note.objects.filter(workflow_state="DRAFT", lifecycle_state="ACTIVE").iterator():
        index_draft(note)
    for art in ExtractionArtifact.objects.filter(status="SUCCEEDED").select_related("asset_version__asset").iterator():
        index_asset(art.asset_version, storage.read_bytes(art.text_object_key).decode("utf-8"))
    return SearchDocument.objects.count()
