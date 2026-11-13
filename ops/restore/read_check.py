# 구버전 스냅샷을 현재 코드로 읽는다 (AT-055). `manage.py shell -c "$(cat read_check.py)"`. 실패하면 예외로 종료 코드가 0이 아니다.
import uuid

from apps.accounts.models import User
from apps.core.contracts import ActorContext, CommandMeta, SessionMode
from apps.core.idempotency import payload_hash
from apps.exports.packager import _attestations, _decisions, _markdown
from apps.notes.body import lines
from apps.notes.clipboard import clipboard_content
from apps.notes.diff import compare_revisions
from apps.notes.models import NoteRevision
from apps.notes.services import get_revision
from apps.search.contracts import SearchQuery
from apps.search.indexing import rebuild_all
from apps.search.services import search_records

admin = User.objects.get(login_name="drill-admin")
actor = ActorContext(admin.id, "upgrade-check", SessionMode.WORKSPACE, admin.authz_epoch)
revs = list(NoteRevision.objects.select_related("note").order_by("note_id", "revision_no"))
assert revs, "구버전 개정본이 없다"
rebuild_all()
for rev in revs:
    snap = rev.snapshot_json
    assert payload_hash(snap) == rev.snapshot_hash, f"스냅샷 해시 불일치 {rev.id}"
    assert all(a.content_hash == rev.snapshot_hash for a in rev.attestations.all()), f"서명 해시 불일치 {rev.id}"
    view = get_revision(actor, rev.note_id, rev.id)
    assert view["snapshot"]["title"] == snap["title"]
    assert snap.get("body_schema_version", 1) == 1, "구버전 스냅샷 본문은 v1이어야 한다(변환해 저장하면 안 됨)"
    lines(snap.get("body_json"))
    assert snap["title"] in _markdown(rev, snap, _attestations(rev), _decisions(rev))
    copied = clipboard_content(actor, {"note_ids": [str(rev.note_id)], "format": "TEXT", "revision_id": str(rev.id)},
                               CommandMeta("upgrade-check", uuid.uuid4().hex, None))
    assert snap["title"] in copied["items"][0]["text"]
    assert search_records(actor, SearchQuery(q=snap["title"])).total >= 1, f"검색 안 됨 {snap['title']}"
    if rev.revision_no > 1:
        prev = next(r for r in revs if r.note_id == rev.note_id and r.revision_no == rev.revision_no - 1)
        compare_revisions(actor, prev.id, rev.id)
print(f"PASS: 구버전 개정본 {len(revs)}건 열람·비교·검색·내보내기·복사")
