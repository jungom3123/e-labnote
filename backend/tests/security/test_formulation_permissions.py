"""T29 — AT-102 (A-52·A-58·A-61, T35): 배합표는 Author만 쓰고, 행은 만든 사람만 고친다. 소유자 = creator_of."""
import pytest

from tests.conftest import TEST_PASSWORD, Api, actor_for, meta
from tests.integration.test_submission import world  # noqa: F401

pytestmark = pytest.mark.django_db


def t():
    from apps.imports import table

    return table


@pytest.fixture
def rows(world, make_user):
    """writer가 만든 행(값 있음)과 번호만 있는 행."""
    w = actor_for(world.writer)
    tid = t().default_table(w, world.project)
    col = t().add_column(w, tid, {"name": "NMP", "kind": "NUMBER"}, meta())
    t().set_unit(w, tid, {"unit": "g"}, meta())
    valued = t().issue_formulation(w, tid, {"cells": {col["id"]: "1"}}, meta())
    bare = t().issue_formulation(w, tid, {}, meta())
    other = make_user("other")
    approver = make_user("approver", approver=True)
    return type("R", (), {"tid": tid, "col": col, "valued": valued, "bare": bare, "other": other, "approver": approver})


def save(row_id, user, col, value="2", expected=1):
    return t().save_row(actor_for(user), row_id, {"cells": {col["id"]: value}, "expected_version_no": expected}, meta())


def test_only_the_creator_edits_a_row(world, rows):
    from apps.core.errors import PermissionDeniedError

    with pytest.raises(PermissionDeniedError):
        save(rows.valued["formulation_id"], rows.other, rows.col)
    assert save(rows.valued["formulation_id"], world.writer, rows.col)["version_no"] == 2


def test_number_only_row_is_owned_by_its_issuer(world, rows):
    """D-26(첫 버전 소유자)을 대체: 번호만 있는 행도 발급한 사람(creator_of)만 값을 넣는다."""
    from apps.core.errors import PermissionDeniedError

    with pytest.raises(PermissionDeniedError):
        save(rows.bare["formulation_id"], rows.other, rows.col, expected=None)
    assert save(rows.bare["formulation_id"], world.writer, rows.col, expected=None)["version_no"] == 1


def test_generic_formulation_version_endpoint_uses_same_owner(world, rows):
    from apps.catalog import services as cat
    from apps.core.errors import PermissionDeniedError

    body = {"registration_status": "REFERENCE_ONLY"}
    with pytest.raises(PermissionDeniedError):
        cat.create_formulation_version(actor_for(rows.other), rows.valued["formulation_id"], body, meta())
    cat.create_formulation_version(actor_for(world.writer), rows.valued["formulation_id"], body, meta())


def test_copy_and_paste_owner_is_the_actor(world, rows):
    from apps.core.errors import PermissionDeniedError

    o = actor_for(rows.other)
    copy = t().issue_formulation(o, rows.tid, {"copy_from": rows.valued["formulation_id"]}, meta())  # 누구나 복사
    assert t().get_table(o, rows.tid)["rows"][-1]["owner_id"] == str(rows.other.id)
    assert save(copy["formulation_id"], rows.other, rows.col, expected=1)["version_no"] == 2
    with pytest.raises(PermissionDeniedError):
        save(copy["formulation_id"], world.writer, rows.col, expected=2)
    text = "구분\t양\nP-1-100\t3"
    t().commit_paste(o, rows.tid, {"text": text, "unit": "g"}, meta())
    pasted = next(r for r in t().get_table(o, rows.tid)["rows"] if r["code"] == "P-1-100")
    assert pasted["owner_id"] == str(rows.other.id)


def test_approver_cannot_write_anything(world, rows):
    from apps.core.errors import PermissionDeniedError

    a = actor_for(rows.approver)
    calls = (
        lambda: t().create_table(a, world.project, {"name": "x"}, meta()),
        lambda: t().add_column(a, rows.tid, {"name": "y", "kind": "TEXT"}, meta()),
        lambda: t().set_unit(a, rows.tid, {"unit": "%"}, meta()),
        lambda: t().issue_formulation(a, rows.tid, {}, meta()),
        lambda: t().issue_formulation(a, rows.tid, {"copy_from": rows.valued["formulation_id"]}, meta()),
        lambda: save(rows.valued["formulation_id"], rows.approver, rows.col),
    )
    for call in calls:
        with pytest.raises(PermissionDeniedError):
            call()
    assert t().get_table(a, rows.tid)["rows"]  # 열람은 로그인 사용자 모두
    assert t().list_tables(a, world.project)


def login(name, mode=None):
    a = Api()
    body = {"login_name": name, "password": TEST_PASSWORD}
    if mode:
        body["mode"] = mode
    assert a.post("/api/v1/auth/login", body).status_code == 200
    a.csrf = a.client.cookies["csrftoken"].value
    return a


def code_of(res):
    return res.json()["error"]["code"]


def test_http_contract_and_error_codes(world, rows):
    pid, tid = world.project, rows.tid
    anon = Api()
    assert anon.get(f"/api/v1/formulation-tables/{tid}").status_code == 403
    assert code_of(anon.get(f"/api/v1/formulation-tables/{tid}")) == "AUTHENTICATION_REQUIRED"
    w = login("writer")
    res = w.get(f"/api/v1/projects/{pid}/formulation-tables")
    assert res.status_code == 200 and res.json()["data"][0]["position"] == 1
    made = w.post(f"/api/v1/projects/{pid}/formulation-tables", {"name": "하도", "role": "하도"}, key="k1")
    assert made.status_code == 201 and made.json()["data"]["position"] == 2
    got = w.get(f"/api/v1/formulation-tables/{tid}").json()["data"]
    assert got["format"] == "PROJECT_SERIAL" and got["columns"][0]["material_id"] is None and "owner_id" in got["rows"][0]
    new = w.post(f"/api/v1/formulation-tables/{tid}/rows", {"cells": {rows.col["id"]: "5"}, "remark": ""}, key="k2")
    assert new.status_code == 201 and new.json()["data"]["version_no"] == 1
    # 기본 표 별칭 경로가 그대로 동작
    assert w.get(f"/api/v1/projects/{pid}/formulation-table").json()["data"]["table_id"] == str(tid)
    assert w.post(f"/api/v1/projects/{pid}/formulation-table/rows", {}, key="k3").status_code == 201
    # 남의 행 저장 403, 원료 검색 200
    o = login("other")
    res = o.put(f"/api/v1/formulation-table/rows/{rows.valued['formulation_id']}",
                {"cells": {rows.col["id"]: "9"}, "expected_version_no": 1}, key="k4")
    assert res.status_code == 403 and code_of(res) == "PERMISSION_DENIED"
    assert o.get("/api/v1/materials?q=아크").status_code == 200
    # Approver·REVIEW_ONLY
    ap = login("approver")
    res = ap.post(f"/api/v1/formulation-tables/{tid}/rows", {}, key="k5")
    assert res.status_code == 403 and code_of(res) == "PERMISSION_DENIED"
    ro = login("writer", mode="REVIEW_ONLY")
    res = ro.post(f"/api/v1/formulation-tables/{tid}/rows", {}, key="k6")
    assert res.status_code == 403 and code_of(res) == "MODE_RESTRICTED"


def test_project_collection_template_is_creator_only(world, rows):
    """_collection_rule 변경의 부수 효과(A-52): PROJECT 묶음 양식도 새 버전·폐기는 만든 사람만."""
    from apps.catalog import services as cat
    from apps.core.errors import PermissionDeniedError
    from apps.templates import services as tpl

    coll = cat.create_collection(actor_for(world.admin), {"scope": "PROJECT", "project_id": world.project, "name": "양식"}, meta())
    tid = tpl.create_template(actor_for(world.writer), {"collection_id": coll, "name": "양식"}, meta())
    body = {"field_schema": [], "initial_body": {}}
    with pytest.raises(PermissionDeniedError):
        tpl.create_template_version(actor_for(rows.other), tid, body, meta())
    with pytest.raises(PermissionDeniedError):
        tpl.retire_template(actor_for(rows.other), tid, meta())
    tpl.create_template_version(actor_for(world.writer), tid, body, meta())
