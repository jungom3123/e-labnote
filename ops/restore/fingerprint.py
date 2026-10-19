# 개정본·서명·검토 결정 지문 (AT-055). 구버전·현재 코드 양쪽에서 `manage.py shell -c "$(cat fingerprint.py)"`로 실행한다.
# 두 지문이 같아야 업그레이드·복원 뒤에도 기존 스냅샷과 서명이 그대로라는 뜻이다.
import json
import os

from apps.notes.models import NoteRevision
from apps.reviews.models import InternalAttestation, ReviewDecision

out = {
    "revisions": sorted([str(r.id), str(r.note_id), r.revision_no, r.snapshot_hash] for r in NoteRevision.objects.all()),
    "attestations": sorted([str(a.id), str(a.note_revision_id), a.kind, a.content_hash] for a in InternalAttestation.objects.all()),
    "decisions": sorted([str(d.id), str(d.review_request.note_revision_id), d.decision, d.reason] for d in ReviewDecision.objects.all()),
}
with open(os.environ["FINGERPRINT_OUT"], "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, sort_keys=True)
