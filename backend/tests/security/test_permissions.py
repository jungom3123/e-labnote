"""T02·T35 — FR-003, NFR-001 / AT-005, AT-007, AT-086~AT-092 (역할 3개 + 소유자, A-52~A-56)."""
import uuid

import pytest

from apps.core.contracts import ResourceRef
from tests.conftest import actor_for, grant_author, meta
from tests.integration.test_submission import world  # noqa: F401

pytestmark = pytest.mark.django_db

A, B = uuid.uuid4(), uuid.uuid4()


def proj(pid):
    return ResourceRef("project", pid)


def give_role(user, action):
    from apps.authorization.models import PermissionGrant

    PermissionGrant.objects.create(user=user, action=action, scope_type="SYSTEM", scope_id=None, ownership="ANY")


def code_of(excinfo):
    return excinfo.value.code


def roles_body(manager=False, approver=False, author=None, epoch=0, reason="역할 변경"):
    author = (not approver) if author is None else author  # 기본은 Author와 Approver 중 정확히 하나
    return {"manager": manager, "approver": approver, "author": author,
            "expected_authz_epoch": epoch, "reason": reason}


# ---- 규칙표 (단위) ----

def test_rule_table_per_role(make_user):
    from apps.authorization.services import authorize
    from apps.core.errors import PermissionDeniedError

    nobody, author, approver, manager, other = (make_user() for _ in range(5))
    from apps.authorization.models import PermissionGrant

    PermissionGrant.objects.all().delete()  # 규칙표는 역할 없는 상태에서 시작해 단위로 시험한다
    give_role(author, "role.author")
    give_role(approver, "role.approver")
    give_role(manager, "role.manager")

    def ok(user, action, target=proj(A), owner=None):
        authorize(actor_for(user), action, target, owner_id=owner)

    def denied(user, action, target=proj(A), owner=None):
        with pytest.raises(PermissionDeniedError):
            ok(user, action, target, owner)

    for action in ("notes.read", "catalog.read", "assets.read", "assets.download", "audit.read", "projects.create", "exports.create"):
        ok(nobody, action)                                    # 열람 계열은 로그인만
    denied(nobody, "notes.create"); ok(author, "notes.create"); ok(author, "notes.create", proj(B))
    ok(author, "notes.edit", owner=author.id); denied(author, "notes.edit", owner=other.id); denied(author, "notes.edit")
    ok(author, "notes.amend", owner=author.id); denied(author, "notes.amend", owner=other.id)
    ok(nobody, "notes.draft.read", owner=nobody.id); denied(manager, "notes.draft.read", owner=other.id)
    denied(author, "notes.review"); ok(approver, "notes.review", proj(B))
    ok(author, "comments.write"); ok(approver, "comments.write", proj(B)); denied(nobody, "comments.write")
    for action in ("notes.archive", "notes.transfer", "projects.archive", "permissions.manage", "users.manage", "operations.view"):
        denied(author, action); denied(approver, action); ok(manager, action)
    ok(author, "projects.update", owner=author.id); denied(author, "projects.update", owner=other.id); ok(manager, "projects.update", owner=other.id)
    ok(nobody, "assets.upload", ResourceRef("system", A)); ok(nobody, "assets.upload", ResourceRef("system", A), owner=nobody.id)
    denied(nobody, "assets.upload", ResourceRef("system", A), owner=other.id)
    # catalog.manage·templates.manage: SYSTEM 대상(원료·문서·템플릿)은 새로 만들면 누구나·고치면 만든 사람, 프로젝트 대상(배합표)은 Author
    for action in ("catalog.manage", "templates.manage"):
        c = ResourceRef("system", A)
        ok(nobody, action, c); ok(nobody, action, c, nobody.id); denied(nobody, action, c, other.id)
        ok(author, action, proj(A)); denied(nobody, action, proj(A)); ok(author, action, proj(B))
    ok(author, "measurements.manage"); ok(author, "measurements.manage", owner=author.id); denied(author, "measurements.manage", owner=other.id)
    denied(approver, "measurements.manage"); denied(manager, "measurements.manage")  # Manager 단독은 Author가 아니다
    for removed in ("projects.manage", "projects.members.manage", "assets.copy_out", "exports.archive_all", "no.such.action"):
        denied(manager, removed)                              # 규칙표에 없으면 기본 거부


def test_inactive_user_is_denied_even_with_roles(make_user):
    from apps.authorization.services import authorize
    from apps.core.errors import PermissionDeniedError

    u = make_user()
    give_role(u, "role.manager")
    actor = actor_for(u)
    u.is_active = False
    u.save()
    with pytest.raises(PermissionDeniedError):
        authorize(actor, "notes.read", proj(A))


def test_review_only_session_limits_are_unchanged(make_user):
    from apps.authorization.services import authorize
    from apps.core.contracts import ActorContext, SessionMode
    from apps.core.errors import PermissionDeniedError

    u = make_user()
    give_role(u, "role.approver")
    give_role(u, "role.manager")
    a = ActorContext(u.id, "m", SessionMode.REVIEW_ONLY, 0)
    authorize(a, "notes.review", proj(A))
    authorize(a, "notes.read", proj(A))
    for action in ("assets.download", "audit.read", "notes.create", "permissions.manage"):
        with pytest.raises(PermissionDeniedError) as e:
            authorize(a, action, proj(A))
        assert e.value.code == "MODE_RESTRICTED"


def test_new_account_starts_as_author(make_user):
    from apps.authorization.services import capabilities

    assert capabilities(actor_for(make_user()))["roles"] == {"manager": False, "approver": False, "author": True}


# ---- 역할 관리 (AT-091) ----

def test_set_roles_replaces_all_three_and_bumps_epoch(api, make_user):
    from apps.audit.models import AuditEvent
    admin, kim = make_user("admin", admin=True), make_user("kim")
    a = api()
    a.login("admin")
    res = a.put(f"/api/v1/users/{kim.id}/roles", roles_body(approver=True, epoch=0, reason="합류"), key="k1")
    assert res.status_code == 200 and res.json()["data"]["version"] == 1
    kc = api()
    kc.login("kim")
    assert kc.get("/api/v1/me/capabilities").json()["data"]["roles"] == {
        "manager": False, "approver": True, "author": False}
    ev = AuditEvent.objects.get(action="permission.changed", resource_id=kim.id)
    assert ev.reason == "합류" and ev.before_ref == "authz_epoch:0" and "approver:1 author:0" in ev.after_ref
    # 전체 교체: 다음 호출에서 Author로 되돌린다
    a.put(f"/api/v1/users/{kim.id}/roles", roles_body(epoch=1), key="k2")
    assert kc.get("/api/v1/me/capabilities").json()["data"]["roles"] == {"manager": False, "approver": False, "author": True}


def test_set_roles_error_matrix(api, make_user):
    admin, kim, gone = make_user("admin", admin=True), make_user("kim"), make_user("gone")
    gone.is_active = False
    gone.save()
    a = api()
    a.login("admin")
    path = f"/api/v1/users/{kim.id}/roles"
    assert a.put(path, {**roles_body(), "reason": ""}, key="1").status_code == 400
    assert a.put(path, {**roles_body(), "expected_authz_epoch": "x"}, key="2").status_code == 400
    for bad in ({"manager": "yes"}, {"author": "nope"}, {"author": None}):
        res = a.put(path, {**roles_body(), **bad}, key=uuid.uuid4().hex)
        assert res.status_code == 422 and res.json()["error"]["code"] == "VALIDATION_FAILED"
    for k in ("approver", "author"):
        missing = {kk: v for kk, v in roles_body().items() if kk != k}
        assert a.put(path, missing, key=f"3{k}").status_code == 422
    for both in (True, False):  # Author와 Approver는 정확히 하나만 (AT-089)
        res = a.put(path, roles_body(approver=both, author=both), key=f"x{both}")
        assert res.status_code == 422 and res.json()["error"]["fields"] == {"author": "Author와 Approver 중 하나만 고르세요."}
    assert a.put(f"/api/v1/users/{uuid.uuid4()}/roles", roles_body(), key="4").status_code == 404
    assert a.put(f"/api/v1/users/{gone.id}/roles", roles_body(), key="5").status_code == 409
    assert a.put(path, roles_body(epoch=9), key="6").status_code == 409
    ok = a.put(path, roles_body(), key="7")
    again = a.put(path, roles_body(), key="7")
    assert ok.status_code == 200 and again.json()["data"]["replayed"] is True
    assert a.put(path, roles_body(approver=True), key="7").status_code == 409  # 같은 키·다른 내용


def test_last_active_manager_cannot_be_removed(api, make_user):
    admin = make_user("admin", admin=True)
    a = api()
    a.login("admin")
    res = a.put(f"/api/v1/users/{admin.id}/roles", roles_body(manager=False), key="k")
    assert res.status_code == 409
    other = make_user("other")
    assert a.put(f"/api/v1/users/{other.id}/roles", roles_body(manager=True), key="k2").status_code == 200
    assert a.put(f"/api/v1/users/{admin.id}/roles", roles_body(manager=False, epoch=admin.authz_epoch), key="k3").status_code == 200


def test_roles_listing_is_manager_only_and_complete(api, make_user):
    admin, kim = make_user("admin", admin=True), make_user("kim")
    a = api()
    a.login("admin")
    res = a.get("/api/v1/roles")
    assert res.status_code == 200 and res["Cache-Control"] == "private, no-store"
    data = res.json()["data"]
    assert [u["login_name"] for u in data["users"]] == ["admin", "kim"]
    assert data["users"][0]["manager"] is True and data["users"][1]["author"] is True
    assert "projects" not in data and data["policy_version"]
    k = api()
    k.login("kim")
    assert k.get("/api/v1/roles").status_code == 403
    assert k.put(f"/api/v1/users/{admin.id}/roles", roles_body(), key="x").status_code == 403
    assert k.get("/api/v1/users").status_code == 403
    assert a.get("/api/v1/users").status_code == 200


def test_review_only_session_cannot_edit_roles(api, make_user):
    admin, kim = make_user("admin", admin=True), make_user("kim")
    give_role(admin, "role.approver")
    a = api()
    a.post("/api/v1/auth/login", {"login_name": "admin", "password": "synthetic-Pass-1234", "mode": "REVIEW_ONLY"})
    a.csrf = a.client.cookies["csrftoken"].value
    res = a.put(f"/api/v1/users/{kim.id}/roles", roles_body(), key="m")
    assert res.status_code == 403 and res.json()["error"]["code"] == "MODE_RESTRICTED"


# ---- 삭제된 끝점 (AT-092) ----

def test_removed_endpoints_are_gone(api, make_user):
    admin, kim = make_user("admin", admin=True), make_user("kim")
    a = api()
    a.login("admin")
    pid = a.get("/api/v1/projects").json()["data"][0]["id"]
    assert a.get(f"/api/v1/users/{kim.id}/permission-grants").status_code == 404
    assert a.put(f"/api/v1/users/{kim.id}/permission-grants", {}, key="1").status_code == 404
    assert a.post("/api/v1/permissions/preview", {}).status_code == 404
    assert a.get(f"/api/v1/projects/{pid}/members").status_code == 404
    assert a.put(f"/api/v1/projects/{pid}/members", {}, key="2").status_code == 404


# ---- 프로젝트는 누구나 (AT-090) ----

def test_anyone_creates_project_gets_no_role_others_cannot_edit(api, make_user):
    make_user("admin", admin=True)
    make_user("kim"); make_user("lee")
    k, l, a = api(), api(), api()
    for c, n in ((k, "kim"), (l, "lee"), (a, "admin")):
        c.login(n)
    created = k.post("/api/v1/projects", {"code": "KIM1", "name": "김 프로젝트"}, key="p1")
    assert created.status_code == 201
    pid = created.json()["data"]["id"]
    assert k.get("/api/v1/me/capabilities").json()["data"]["roles"] == {"manager": False, "approver": False, "author": True}
    ver = k.get(f"/api/v1/projects/{pid}").json()["data"]["row_version"]
    assert l.patch(f"/api/v1/projects/{pid}", {"name": "남이 수정", "expected_row_version": ver}, key="u1").status_code == 403
    assert k.patch(f"/api/v1/projects/{pid}", {"name": "내가 수정", "expected_row_version": ver}, key="u2").status_code == 200
    assert a.patch(f"/api/v1/projects/{pid}", {"name": "관리자 수정", "expected_row_version": ver + 1}, key="u3").status_code == 200
    life = {"target_status": "ARCHIVED", "expected_version": ver + 2, "reason": "보관"}
    assert k.post(f"/api/v1/projects/{pid}/lifecycle", life, key="l1").status_code == 403
    assert a.post(f"/api/v1/projects/{pid}/lifecycle", life, key="l2").status_code == 200
    assert l.get("/api/v1/projects").status_code == 200 and pid in {p["id"] for p in l.get("/api/v1/projects").json()["data"]}


# ---- 인계·검토자 후보 (AT-087, AT-089) ----

def test_handover_candidates_are_system_authors_and_approver_author_is_allowed(world, make_user):
    from apps.notes.services import list_handover, list_reviewers, transfer_responsibility
    from tests.integration.test_submission import complete_draft

    view = complete_draft(world)
    heir, second = make_user("heir"), make_user("second", approver=True)
    ids = {c["id"] for c in list_handover(actor_for(world.admin), world.project)["candidates"]}
    assert str(heir.id) in ids and str(world.writer.id) in ids and str(world.reviewer.id) not in ids and str(second.id) not in ids
    transfer_responsibility(actor_for(world.admin), view.note_id, heir.id, meta(reason="인계"))
    reviewers = {r["id"] for r in list_reviewers(actor_for(world.writer), world.project)}
    assert reviewers == {str(world.reviewer.id), str(second.id)}   # 프로젝트 무관 활성 Approver(Author 아님), 본인 제외


# ---- 전원 열람 (AT-086) · 작성은 Author, 수정은 본인 (AT-088) ----

def test_user_without_roles_reads_everything_but_anonymous_cannot(api, make_user):
    make_user("kim")
    anon = api()
    res = anon.get("/api/v1/projects")
    assert res.status_code == 403 and res.json()["error"]["code"] == "AUTHENTICATION_REQUIRED"
    k = api()
    k.login("kim")
    for path in ("/api/v1/projects", "/api/v1/folders", "/api/v1/materials", "/api/v1/source-documents", "/api/v1/templates", "/api/v1/assets", "/api/v1/audit-events", "/api/v1/search?q=a"):
        assert k.get(path).status_code == 200, path
    assert k.get("/api/v1/collections").status_code == 404  # T36: 자료 묶음 끝점은 없다


def test_only_project_authors_write_and_only_owners_edit(world, make_user):
    from apps.core.errors import NotFoundError, PermissionDeniedError
    from apps.notes import services as notes
    from apps.notes.contracts import DraftCreateInput
    from tests.integration.test_submission import complete_draft, decide, open_review, submit

    with pytest.raises(PermissionDeniedError):                       # Author가 아니면 작성 불가
        notes.create_note(actor_for(make_user(approver=True)), DraftCreateInput(), meta())
    view = complete_draft(world)
    peer = make_user("peer")
    grant_author(peer, world.project)
    assert notes.create_note(actor_for(peer), DraftCreateInput(), meta())
    with pytest.raises(NotFoundError):                               # 같은 Author라도 남의 초안은 보이지도 폐기되지도 않는다
        notes.discard_draft(actor_for(peer), view.note_id, meta(reason="x"))
    rev = submit(world, view)
    decide(world, open_review(rev.id).id, rev.id)
    from apps.notes.models import Note

    with pytest.raises(PermissionDeniedError):                       # 남의 확정본은 정정 시작 불가(owner 검사)
        notes.start_amendment(actor_for(peer), view.note_id, Note.objects.get(id=view.note_id).latest_finalized_revision_id, meta(reason="x"))
    notes.start_amendment(actor_for(world.writer), view.note_id, Note.objects.get(id=view.note_id).latest_finalized_revision_id, meta(reason="내 노트"))


# ---- 마이그레이션 0004 (AT-092) ----

def test_migration_0004_maps_old_grants_to_roles(make_user):
    import importlib

    from django.apps import apps

    from apps.accounts.models import User
    from apps.authorization.models import PermissionGrant
    from apps.projects.models import Project

    forward = importlib.import_module("apps.authorization.migrations.0004_roles").forward
    writer, reviewer, both, half, creator = (make_user() for _ in range(5))
    PermissionGrant.objects.all().delete()  # 옛 DB 상태에서 시작
    p = Project.objects.create(code="OLD", name="옛", created_by=creator)  # 생성자는 더 이상 Author가 되지 않는다

    def old(user, action, st="PROJECT", sid=None):
        PermissionGrant.objects.create(user=user, action=action, scope_type=st, scope_id=sid if st != "SYSTEM" else None)

    old(writer, "notes.create", sid=p.id); old(writer, "notes.create", sid=uuid.uuid4()); old(writer, "notes.edit", sid=p.id); old(writer, "catalog.read", "SYSTEM")
    old(reviewer, "notes.review", sid=p.id)
    old(both, "users.manage", "SYSTEM"); old(both, "permissions.manage", "SYSTEM")
    old(half, "users.manage", "SYSTEM")
    before = {u.id: u.authz_epoch for u in User.objects.all()}
    forward(apps, None)
    forward(apps, None)  # 다시 돌려도 같은 결과
    got = {(User.objects.get(id=g.user_id).id, g.action, g.scope_id) for g in PermissionGrant.objects.all()}
    # 모두 정확히 하나의 Author/Approver: 검토 권한 보유자만 Approver, 권한 없는 계정(creator)도 Author
    assert got == {(writer.id, "role.author", None), (reviewer.id, "role.approver", None), (both.id, "role.manager", None),
                   (both.id, "role.author", None), (half.id, "role.author", None), (creator.id, "role.author", None)}
    assert all(User.objects.get(id=uid).authz_epoch > e for uid, e in before.items())


# ---- 보안 검토 보완 (T35) ----

def test_template_owner_is_the_creator_even_before_first_version(make_user):
    from apps.core.errors import PermissionDeniedError
    from apps.templates import services as tpl

    kim, lee = make_user("kim"), make_user("lee")
    tid = tpl.create_template(actor_for(lee), {"name": "lee 템플릿"}, meta())
    with pytest.raises(PermissionDeniedError):  # 버전이 없어도 남이 선점할 수 없다
        tpl.create_template_version(actor_for(kim), tid, {"field_schema": [], "initial_body": {}}, meta())
    tpl.create_template_version(actor_for(lee), tid, {"field_schema": [], "initial_body": {}}, meta())
    with pytest.raises(PermissionDeniedError):  # 기본 지정은 Manager만(템플릿 생성자도 불가)
        tpl.set_default_template(actor_for(lee), tid, meta())
    tpl.set_default_template(actor_for(make_user("boss", admin=True)), tid, meta())


def test_folder_changes_are_manager_only_and_audited(make_user):
    from apps.audit.models import AuditEvent
    from apps.core.errors import PermissionDeniedError
    from apps.projects import services as svc

    admin, kim = make_user(admin=True), make_user("kim")
    fid = svc.create_folder(actor_for(kim), "김 폴더", None, meta())
    for call in (lambda: svc.update_folder(actor_for(kim), fid, {"name": "x"}, meta()),
                 lambda: svc.delete_folder(actor_for(kim), fid, meta())):
        with pytest.raises(PermissionDeniedError):
            call()
    svc.update_folder(actor_for(admin), fid, {"name": "y"}, meta())
    svc.delete_folder(actor_for(admin), fid, meta())
    assert {"folder.created", "folder.updated", "folder.deleted"} <= set(AuditEvent.objects.values_list("action", flat=True))


def test_comments_on_never_submitted_note_are_owner_only(world, make_user):
    from apps.comments import services as comments
    from apps.comments.contracts import CommentInput
    from apps.core.errors import NotFoundError
    from tests.integration.test_submission import complete_draft

    view = complete_draft(world)  # 제출 전
    comments.add_comment(actor_for(world.writer), view.note_id, CommentInput("내 메모", None), meta())
    for u in (world.reviewer, make_user()):
        with pytest.raises(NotFoundError):
            comments.list_comments(actor_for(u), view.note_id)
        with pytest.raises(NotFoundError):
            comments.add_comment(actor_for(u), view.note_id, CommentInput("엿보기", None), meta())
    assert len(comments.list_comments(actor_for(world.writer), view.note_id)) == 1


def test_submitted_note_cannot_be_transferred_to_its_reviewer(world):
    from apps.core.errors import StateConflictError
    from apps.notes.services import transfer_responsibility
    from tests.integration.test_submission import complete_draft, submit

    grant_author(world.reviewer, world.project)
    view = complete_draft(world)
    submit(world, view)
    with pytest.raises(StateConflictError):
        transfer_responsibility(actor_for(world.admin), view.note_id, world.reviewer.id, meta(reason="x"))


def test_deactivate_user_refuses_to_remove_the_last_manager(make_user, monkeypatch):
    from apps.accounts import services as accounts
    from apps.accounts.services import deactivate_user
    from apps.core.errors import StateConflictError

    admin, second, clerk = make_user(admin=True), make_user(admin=True), make_user()
    deactivate_user(actor_for(admin), second.id, meta(reason="퇴사"))      # 한 명 남으면 허용
    monkeypatch.setattr(accounts, "_require_user_admin", lambda actor: None)  # 권한 검사를 건너뛴 동시 요청을 흉내 낸다
    with pytest.raises(StateConflictError):
        deactivate_user(actor_for(clerk), admin.id, meta(reason="마지막"))
    from apps.accounts.models import User

    assert User.objects.get(id=admin.id).is_active  # 롤백됨


def test_roles_put_checks_permission_before_validation(api, make_user):
    make_user("admin", admin=True)
    kim = make_user("kim")
    k = api()
    k.login("kim")
    res = k.put(f"/api/v1/users/{kim.id}/roles", {**roles_body(), "reason": ""}, key="v")
    assert res.status_code == 403


def test_project_scoped_author_row_from_old_0004_grants_nothing(make_user):
    """옛 0004가 돌았던 DB에 남은 PROJECT 범위 role.author 행은 시스템 Author가 아니다(O-23)."""
    from apps.authorization.models import PermissionGrant
    from apps.authorization.services import _roles

    u = make_user("stale-author")
    PermissionGrant.objects.filter(user=u).delete()
    PermissionGrant.objects.create(user=u, action="role.author", scope_type="PROJECT", scope_id=uuid.uuid4(), ownership="ANY")
    assert _roles(u.id).author is False


def test_bootstrap_admin_is_manager_and_author(make_user):
    """createsuperuser로 만든 최초 관리자는 Manager이면서 Author다(2026-11-11 책임자 결정)."""
    from apps.authorization.services import _roles

    r = _roles(make_user("first-admin", admin=True).id)
    assert (r.manager, r.author, r.approver) == (True, True, False)


def test_create_user_error_messages_use_login_id_and_nickname(api, make_user):
    """AT-180: 서버 오류 문구는 화면 용어(로그인 아이디·닉네임)를 쓴다. 필드 키와 상태 코드는 그대로."""
    make_user("admin", admin=True)
    a = api()
    a.login("admin")
    blank = a.post("/api/v1/users", {"login_name": " ", "display_name": "닉"}, key="u1")
    assert blank.status_code == 422 and blank.json()["error"]["fields"] == {"login_name": "로그인 아이디와 닉네임을 입력하세요."}
    assert a.post("/api/v1/users", {"login_name": "newbie", "display_name": "새내기"}, key="u2").status_code == 201
    dup = a.post("/api/v1/users", {"login_name": "newbie", "display_name": "또"}, key="u3")
    assert dup.status_code == 422 and dup.json()["error"]["fields"] == {"login_name": "이미 사용 중인 로그인 아이디입니다."}
