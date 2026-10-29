"""T21 — FR-003, FR-011, FR-017 / AT-074, AT-080 (A-20, A-28, A-29, A-30)."""
import pytest

from tests.conftest import actor_for, meta
from tests.integration.test_submission import complete_draft, grant, submit, world  # noqa: F401
from tests.security.test_permissions import c

pytestmark = pytest.mark.django_db


def put_access(admin, user, project_id, *custom, system_custom=()):
    """기본 사용자 역할은 그대로 두고 한 프로젝트의 Custom만 바꾼다."""
    from apps.authorization.access import replace_access

    user.refresh_from_db()
    data = {
        "system": {"roles": ["DEFAULT_USER"], "custom": list(system_custom)},
        "projects": [{"project_id": str(project_id), "roles": [], "custom": list(custom)}],
    }
    return replace_access(actor_for(admin), user.id, data, user.authz_epoch, meta())


def new_user(admin, login):
    from apps.accounts.models import User
    from apps.accounts.services import create_user

    create_user(actor_for(admin), login, "합성 사용자", meta())
    return User.objects.get(login_name=login)


def test_new_user_reads_submitted_notes_of_every_project_by_default(world):
    from apps.notes.services import get_revision, list_revisions
    from apps.search.contracts import SearchQuery
    from apps.search.services import search_records

    view = complete_draft(world)
    rev = submit(world, view)
    viewer = new_user(world.admin, "viewer")
    a = actor_for(viewer)
    assert [r["id"] for r in list_revisions(a, view.note_id)] == [str(rev.id)]
    assert get_revision(a, view.note_id, rev.id)["id"] == str(rev.id)
    assert search_records(a, SearchQuery(q="업무 결과")).total == 1


def test_project_list_shows_all_projects_to_default_reader(world):
    from apps.projects.services import list_projects

    viewer = new_user(world.admin, "viewer")
    assert str(world.project) in {p["id"] for p in list_projects(actor_for(viewer))}


def test_admin_can_revoke_default_read(world):
    from apps.core.errors import NotFoundError, PermissionDeniedError
    from apps.notes.services import list_revisions

    view = complete_draft(world)
    submit(world, view)
    viewer = new_user(world.admin, "viewer")
    put_access(world.admin, viewer, world.project, system_custom=[c("notes.read", "DENY")])
    with pytest.raises((PermissionDeniedError, NotFoundError)):
        list_revisions(actor_for(viewer), view.note_id)


def test_default_reader_never_sees_others_drafts(world):
    from apps.core.errors import NotFoundError
    from apps.notes.services import get_note
    from apps.search.contracts import SearchQuery
    from apps.search.services import search_records

    view = complete_draft(world)
    viewer = new_user(world.admin, "viewer")
    with pytest.raises(NotFoundError):
        get_note(actor_for(viewer), view.note_id)
    assert search_records(actor_for(viewer), SearchQuery(q="업무 결과")).total == 0


def test_others_draft_read_cannot_be_granted(world):
    from apps.core.errors import ValidationFailedError

    viewer = new_user(world.admin, "viewer")
    with pytest.raises(ValidationFailedError):
        put_access(world.admin, viewer, world.project, c("notes.draft.read", ownership="ANY"))
    put_access(world.admin, viewer, world.project, c("notes.draft.read", ownership="SELF"))


def test_writer_and_reviewer_roles_cannot_overlap_in_a_project(world):
    from apps.core.errors import ValidationFailedError

    user = new_user(world.admin, "both")
    with pytest.raises(ValidationFailedError):
        put_access(world.admin, user, world.project, c("notes.create"), c("notes.review"))
    put_access(world.admin, user, world.project, c("notes.create"))


def test_seed_roles_separate_write_and_review():
    from apps.authorization.policy import WRITE_ACTIONS
    from apps.authorization.seed import SEED_ROLES

    author = {a for a, _ in SEED_ROLES["AUTHOR"]["grants"]}
    approver = {a for a, _ in SEED_ROLES["APPROVER"]["grants"]}
    manager = {a for a, _ in SEED_ROLES["MANAGER"]["grants"]}
    assert WRITE_ACTIONS <= author and "notes.review" not in author
    assert "notes.review" in approver and not (WRITE_ACTIONS & approver)
    assert {"users.manage", "permissions.manage"} <= manager and not (manager & (WRITE_ACTIONS | {"notes.review"}))


def test_handover_lets_new_experimenter_continue_but_not_a_reviewer(world, make_user):
    from apps.core.errors import ValidationFailedError
    from apps.notes.services import get_note, transfer_responsibility

    view = complete_draft(world)
    with pytest.raises(ValidationFailedError):
        transfer_responsibility(actor_for(world.admin), view.note_id, world.reviewer.id, meta(reason="퇴사"))
    heir = make_user("heir")
    grant(heir, world.project, "notes.read", "notes.edit", "notes.submit", "notes.draft.read")
    transfer_responsibility(actor_for(world.admin), view.note_id, heir.id, meta(reason="퇴사"))
    assert get_note(actor_for(heir), view.note_id)["id"] == str(view.note_id)


def test_new_user_reads_every_collection_by_default(world):
    """A-48: 기본 묶음에 catalog.read(SYSTEM)가 들어 있어 남의 자료 묶음이 목록에 보인다."""
    from apps.catalog.services import create_collection, list_collections

    coll = create_collection(actor_for(world.admin), {"scope": "PERSONAL", "name": "관리자 자료"}, meta())
    viewer = new_user(world.admin, "viewer")
    assert [c["id"] for c in list_collections(actor_for(viewer))] == [str(coll)]
