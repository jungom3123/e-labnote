"""복구 시험용 합성 데이터. 실제 연구 데이터가 아니다. 빈 시험 환경에서만 실행한다."""
import io

from django.core.management.base import BaseCommand, CommandError

SYNTHETIC_PASSWORD = "synthetic-Drill-pass-2026"  # 시험 환경 전용 합성 값


class Command(BaseCommand):
    help = "합성 사용자·프로젝트·제출/승인 노트·원본 첨부·비활성 사용자를 만든다(복구 시험용)"

    def handle(self, *args, **kwargs):
        from apps.accounts.models import User
        from apps.accounts.services import deactivate_user, reauthenticate
        from apps.assets import services as assets
        from apps.assets.contracts import UploadInput
        from apps.authorization.models import PermissionGrant
        from apps.authorization.policy import ROLE_PRESETS
        from apps.catalog.services import create_collection
        from apps.core.contracts import ActorContext, CommandMeta, SessionMode
        from apps.jobs.worker import run_until_idle
        from apps.notes import services as notes
        from apps.notes.contracts import DraftCreateInput, SubmitInput
        from apps.projects.contracts import ProjectInput
        from apps.projects.services import create_project
        from apps.reviews import services as reviews
        from apps.reviews.contracts import ReviewDecisionInput
        from apps.reviews.models import ReviewRequest

        if User.objects.exists():
            raise CommandError("빈 시험 환경에서만 실행한다")

        def actor(u):
            u.refresh_from_db()
            return ActorContext(u.id, "seed", SessionMode.WORKSPACE, u.authz_epoch)

        def meta(reason=None):
            import uuid

            return CommandMeta("seed", uuid.uuid4().hex, reason)

        admin = User.objects.create_superuser("drill-admin", "복구 시험 관리자", SYNTHETIC_PASSWORD)
        reviewer = User.objects.create_user("drill-reviewer", "복구 시험 검토자", SYNTHETIC_PASSWORD)
        retired = User.objects.create_user("drill-retired", "퇴사한 연구원", SYNTHETIC_PASSWORD)
        project = create_project(actor(admin), ProjectInput("DRILL", "복구 시험"), meta())
        for a, own in ROLE_PRESETS["AUTHOR"]["grants"]:  # 생성자는 Author를 자동으로 받지 않는다(A-47)
            PermissionGrant.objects.create(user=admin, action=a, scope_type="PROJECT", scope_id=project, ownership=own)
        for a in ("notes.read", "notes.review"):
            PermissionGrant.objects.create(user=reviewer, action=a, scope_type="PROJECT", scope_id=project)
        PermissionGrant.objects.create(user=retired, action="notes.read", scope_type="PROJECT", scope_id=project)

        coll = create_collection(actor(admin), {"scope": "PERSONAL", "name": "시험 원본"}, meta())
        data = "합성 측정 원본: 점도 1200 cP".encode()
        uid = assets.begin_upload(actor(admin), UploadInput(coll, "측정원본.txt", len(data)), meta())
        assets.write_upload_content(actor(admin), uid, io.BytesIO(data))
        assets.complete_upload(actor(admin), uid, meta())
        run_until_idle()
        version_id = assets.upload_result(actor(admin), uid)["version_id"]

        v = notes.create_note(actor(admin), DraftCreateInput(project_id=project), meta())
        v = notes.save_draft(actor(admin), v.note_id, {
            "title": "합성 점도 측정", "result_summary": "1200 cP", "result_status": "DONE",
            "primary_experiment_state": "NONE", "experiment_none_reason": "ONE_OFF",
            "primary_formulation_state": "NONE", "formulation_none_reason": "ONE_OFF",
        }, v.etag, meta())
        notes.add_attachment(actor(admin), v.note_id, {"asset_version_id": version_id, "caption": "원본"}, meta())
        auth = reauthenticate(actor(admin), SYNTHETIC_PASSWORD, meta())
        rev = notes.submit_note(actor(admin), v.note_id, SubmitInput(v.draft_version, reviewer.id, auth, "submit-v1"), meta())
        review = ReviewRequest.objects.get(note_revision_id=rev.id)
        auth2 = reauthenticate(actor(reviewer), SYNTHETIC_PASSWORD, meta())
        reviews.decide_review(actor(reviewer), review.id, ReviewDecisionInput(0, rev.id, "APPROVE", "", auth2), meta())
        deactivate_user(actor(admin), retired.id, meta("퇴사"))
        self.stdout.write(f"seeded project={project} note={v.note_id} revision={rev.id}")
