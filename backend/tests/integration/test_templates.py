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


def body(text):
    return {"blocks": [{"type": "paragraph", "text": text}]}


def test_new_version_does_not_change_existing_version(admin):
    a = actor_for(admin)
    t = tpl().create_template(a, {"name": "합성 기록"}, meta())
    v1 = tpl().create_template_version(a, t, {"field_schema": FIELDS, "initial_body": body("목적:")}, meta())
    v2 = tpl().create_template_version(a, t, {"field_schema": FIELDS[:1], "initial_body": body("목적과 결과:")}, meta())
    assert (v1.version, v2.version) == (1, 2)

    chosen = tpl().version_for_new_note(a, v1.id)
    assert chosen["version_no"] == 1 and chosen["initial_body"] == body("목적:")
    assert chosen["field_schema"] == FIELDS
    # 돌려준 사본을 고쳐도 저장된 버전은 그대로다
    chosen["initial_body"]["blocks"][0]["text"] = "변조"
    assert tpl().version_for_new_note(a, v1.id)["initial_body"] == body("목적:")


def test_versions_are_immutable_and_undeletable(admin):
    from apps.templates.models import TemplateVersion

    a = actor_for(admin)
    t = tpl().create_template(a, {"name": "x"}, meta())
    v = TemplateVersion.objects.get(id=tpl().create_template_version(a, t, {"field_schema": [], "initial_body": body("")}, meta()).id)
    v.initial_body = body("변조")
    with pytest.raises(PermissionError):
        v.save()
    with pytest.raises(PermissionError):
        v.delete()


def test_retired_template_blocks_new_selection(admin):
    from apps.core.errors import StateConflictError

    a = actor_for(admin)
    t = tpl().create_template(a, {"name": "x"}, meta())
    v = tpl().create_template_version(a, t, {"field_schema": [], "initial_body": body("")}, meta())
    tpl().retire_template(a, t, meta(reason="양식 개편"))
    with pytest.raises(StateConflictError):
        tpl().version_for_new_note(a, v.id)
    listed = tpl().list_templates(a)
    assert listed[0]["active"] is False
    with pytest.raises(StateConflictError):  # 사용 중지 후 새 버전도 만들지 않는다
        tpl().create_template_version(a, t, {"field_schema": [], "initial_body": body("")}, meta())


def test_invalid_field_schema_rejected(admin):
    from apps.core.errors import ValidationFailedError

    a = actor_for(admin)
    t = tpl().create_template(a, {"name": "x"}, meta())
    for bad in (
        [{"key": "a b", "label": "x", "type": "text"}],
        [{"key": "a", "label": "x", "type": "script"}],
        [{"key": "a", "label": "x", "type": "text"}, {"key": "a", "label": "y", "type": "text"}],
        "not-a-list",
    ):
        with pytest.raises(ValidationFailedError):
            tpl().create_template_version(a, t, {"field_schema": bad, "initial_body": body("")}, meta())


def test_default_template_is_unique_in_the_lab(admin):
    a = actor_for(admin)
    t1 = tpl().create_template(a, {"name": "A"}, meta())
    t2 = tpl().create_template(a, {"name": "B"}, meta())
    for t in (t1, t2):
        tpl().create_template_version(a, t, {"field_schema": [], "initial_body": body("")}, meta())
    tpl().set_default_template(a, t1, meta())
    tpl().set_default_template(a, t2, meta())
    d = tpl().default_template(a)
    assert d["id"] == str(t2) and d["latest_version_no"] == 1
    assert [x["is_default"] for x in tpl().list_templates(a)] == [False, True]


def test_template_permissions(admin, make_user):
    from apps.core.errors import PermissionDeniedError

    a = actor_for(admin)
    t = tpl().create_template(a, {"name": "x"}, meta())
    v = tpl().create_template_version(a, t, {"field_schema": [], "initial_body": body("")}, meta())
    reader = make_user()  # 열람은 누구나, 새 버전·사용 중지는 만든 사람만
    assert tpl().version_for_new_note(actor_for(reader), v.id)["version_no"] == 1
    with pytest.raises(PermissionDeniedError):
        tpl().create_template_version(actor_for(reader), t, {"field_schema": [], "initial_body": body("")}, meta())
    with pytest.raises(PermissionDeniedError):
        tpl().retire_template(actor_for(reader), t, meta())


def test_template_api(api, admin):
    a = api()
    a.login("admin")
    res = a.post("/api/v1/templates", {"name": "API 템플릿"}, key="t1")
    tid = res.json()["data"]["id"]
    res = a.post(f"/api/v1/templates/{tid}/versions", {"field_schema": FIELDS, "initial_body": body("목적")}, key="t2")
    assert res.status_code == 201 and res.json()["data"]["version_no"] == 1
    assert a.post(f"/api/v1/templates/{tid}/retire", {"reason": "개편"}, key="t3").status_code == 200
    listed = a.get("/api/v1/templates").json()["data"]
    assert listed[0]["active"] is False


def test_concurrent_default_collision_is_a_409_not_a_500(admin, monkeypatch):
    from django.db import IntegrityError

    from apps.core.errors import StateConflictError
    from apps.templates import services

    a = actor_for(admin)
    t = tpl().create_template(a, {"name": "A"}, meta())

    def boom(*args, **kwargs):  # 다른 Manager가 먼저 기본을 지정해 유일 제약이 걸린 상황
        raise IntegrityError("one_default_template")

    monkeypatch.setattr(services, "append_event", boom)
    with pytest.raises(StateConflictError):
        tpl().set_default_template(a, t, meta())
