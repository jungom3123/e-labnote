"""T05 — FR-004 / AT-011."""
import pytest

from tests.conftest import actor_for, meta

pytestmark = pytest.mark.django_db

FIELDS = [{"key": "temperature", "label": "온도", "type": "number"}, {"key": "method", "label": "방법", "type": "text"}]


def tpl():
    from apps.templates import services

    return services


@pytest.fixture
def admin(make_user):
    return make_user("admin", admin=True)


@pytest.fixture
def coll(admin):
    from apps.catalog.services import create_collection

    return create_collection(actor_for(admin), {"scope": "PERSONAL", "name": "템플릿"}, meta())


def body(text):
    return {"blocks": [{"type": "paragraph", "text": text}]}


def test_new_version_does_not_change_existing_version(admin, coll):
    a = actor_for(admin)
    t = tpl().create_template(a, {"collection_id": coll, "name": "합성 기록"}, meta())
    v1 = tpl().create_template_version(a, t, {"field_schema": FIELDS, "initial_body": body("목적:")}, meta())
    v2 = tpl().create_template_version(a, t, {"field_schema": FIELDS[:1], "initial_body": body("목적과 결과:")}, meta())
    assert (v1.version, v2.version) == (1, 2)

    chosen = tpl().version_for_new_note(a, v1.id)
    assert chosen["version_no"] == 1 and chosen["initial_body"] == body("목적:")
    assert chosen["field_schema"] == FIELDS
    # 돌려준 사본을 고쳐도 저장된 버전은 그대로다
    chosen["initial_body"]["blocks"][0]["text"] = "변조"
    assert tpl().version_for_new_note(a, v1.id)["initial_body"] == body("목적:")


def test_versions_are_immutable_and_undeletable(admin, coll):
    from apps.templates.models import TemplateVersion

    a = actor_for(admin)
    t = tpl().create_template(a, {"collection_id": coll, "name": "x"}, meta())
    v = TemplateVersion.objects.get(id=tpl().create_template_version(a, t, {"field_schema": [], "initial_body": body("")}, meta()).id)
    v.initial_body = body("변조")
    with pytest.raises(PermissionError):
        v.save()
    with pytest.raises(PermissionError):
        v.delete()


def test_retired_template_blocks_new_selection(admin, coll):
    from apps.core.errors import StateConflictError

    a = actor_for(admin)
    t = tpl().create_template(a, {"collection_id": coll, "name": "x"}, meta())
    v = tpl().create_template_version(a, t, {"field_schema": [], "initial_body": body("")}, meta())
    tpl().retire_template(a, t, meta(reason="양식 개편"))
    with pytest.raises(StateConflictError):
        tpl().version_for_new_note(a, v.id)
    listed = tpl().list_templates(a, coll)
    assert listed[0]["active"] is False
    with pytest.raises(StateConflictError):  # 사용 중지 후 새 버전도 만들지 않는다
        tpl().create_template_version(a, t, {"field_schema": [], "initial_body": body("")}, meta())


def test_invalid_field_schema_rejected(admin, coll):
    from apps.core.errors import ValidationFailedError

    a = actor_for(admin)
    t = tpl().create_template(a, {"collection_id": coll, "name": "x"}, meta())
    for bad in (
        [{"key": "a b", "label": "x", "type": "text"}],
        [{"key": "a", "label": "x", "type": "script"}],
        [{"key": "a", "label": "x", "type": "text"}, {"key": "a", "label": "y", "type": "text"}],
        "not-a-list",
    ):
        with pytest.raises(ValidationFailedError):
            tpl().create_template_version(a, t, {"field_schema": bad, "initial_body": body("")}, meta())


def test_default_template_is_unique_per_collection(admin, coll):
    a = actor_for(admin)
    t1 = tpl().create_template(a, {"collection_id": coll, "name": "A"}, meta())
    t2 = tpl().create_template(a, {"collection_id": coll, "name": "B"}, meta())
    for t in (t1, t2):
        tpl().create_template_version(a, t, {"field_schema": [], "initial_body": body("")}, meta())
    tpl().set_default_template(a, t1, meta())
    tpl().set_default_template(a, t2, meta())
    d = tpl().default_template(a, coll)
    assert d["id"] == str(t2) and d["latest_version_no"] == 1
    assert [x["is_default"] for x in tpl().list_templates(a, coll)] == [False, True]


def test_template_permissions(admin, coll, make_user):
    from apps.authorization.models import PermissionGrant
    from apps.core.errors import PermissionDeniedError

    a = actor_for(admin)
    t = tpl().create_template(a, {"collection_id": coll, "name": "x"}, meta())
    v = tpl().create_template_version(a, t, {"field_schema": [], "initial_body": body("")}, meta())
    reader = make_user()
    with pytest.raises(PermissionDeniedError):
        tpl().version_for_new_note(actor_for(reader), v.id)
    PermissionGrant.objects.create(user=reader, action="catalog.read", scope_type="COLLECTION", scope_id=coll)
    assert tpl().version_for_new_note(actor_for(reader), v.id)["version_no"] == 1
    with pytest.raises(PermissionDeniedError):
        tpl().create_template_version(actor_for(reader), t, {"field_schema": [], "initial_body": body("")}, meta())
    with pytest.raises(PermissionDeniedError):
        tpl().retire_template(actor_for(reader), t, meta())


def test_template_api(api, admin, coll):
    a = api()
    a.login("admin")
    res = a.post("/api/v1/templates", {"collection_id": str(coll), "name": "API 템플릿"}, key="t1")
    tid = res.json()["data"]["id"]
    res = a.post(f"/api/v1/templates/{tid}/versions", {"field_schema": FIELDS, "initial_body": body("목적")}, key="t2")
    assert res.status_code == 201 and res.json()["data"]["version_no"] == 1
    assert a.post(f"/api/v1/templates/{tid}/retire", {"reason": "개편"}, key="t3").status_code == 200
    listed = a.get(f"/api/v1/templates?collection_id={coll}").json()["data"]
    assert listed[0]["active"] is False
