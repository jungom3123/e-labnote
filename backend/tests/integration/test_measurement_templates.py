"""T28 — FR-028 / AT-096(측정 템플릿·불변 버전)."""
import pytest

from tests.conftest import actor_for, meta

pytestmark = pytest.mark.django_db
T = "/api/v1/measurement-templates"


def login(api, user):
    a = api()
    assert a.login(user.login_name).status_code == 200
    return a


def item(a, name, unit="cP"):
    r = a.post("/api/v1/measurement-items", {"name": name, "unit": unit, "kind": "NUMBER", "grade_options": []}, key=f"i-{name}")
    return r.json()["data"]["id"]


def test_template_versions_keep_order_and_validate(make_user, api):
    a = login(api, make_user("w1"))
    i1, i2 = item(a, "점도"), item(a, "경도", "H")
    tid = a.post(T, {"name": "코팅 기본"}, key="t1").json()["data"]["id"]
    assert a.get(T).json()["data"][0]["latest_version_no"] is None
    v1 = a.post(f"{T}/{tid}/versions", {"item_ids": [i1, i2]}, key="v1")
    v2 = a.post(f"{T}/{tid}/versions", {"item_ids": [i2, i1]}, key="v2")
    assert (v1.status_code, v1.json()["data"]["version_no"], v2.json()["data"]["version_no"]) == (201, 1, 2)
    d = a.get(f"{T}/{tid}").json()["data"]
    assert [v["version_no"] for v in d["versions"]] == [1, 2]
    assert [x["id"] for x in d["versions"][0]["items"]] == [i1, i2] and [x["id"] for x in d["versions"][1]["items"]] == [i2, i1]
    s = a.get(T).json()["data"][0]
    assert s["latest_version_no"] == 2 and s["latest_version_id"] == v2.json()["data"]["id"]
    # 같은 요청키 재전송은 새 버전을 만들지 않는다
    assert a.post(f"{T}/{tid}/versions", {"item_ids": [i1, i2]}, key="v1").json()["data"]["version_no"] == 1
    for ids, msg in (([], "항목을 하나 이상 고르세요."), ("x", "항목을 하나 이상 고르세요."), ([i1, i1], "같은 항목이 두 번 들어 있습니다."),
                     (["nope"], "존재하지 않는 항목이 있습니다."), ([i1, "00000000-0000-4000-8000-000000000000"], "존재하지 않는 항목이 있습니다.")):
        r = a.post(f"{T}/{tid}/versions", {"item_ids": ids}, key=f"bad-{msg}-{ids}")
        assert r.status_code == 422 and r.json()["error"]["fields"] == {"item_ids": msg}
    a.patch(f"/api/v1/measurement-items/{i2}", {"active": False}, key="off")
    assert a.post(f"{T}/{tid}/versions", {"item_ids": [i1, i2]}, key="off2").json()["error"]["fields"] == {"item_ids": "사용 중지된 항목은 넣을 수 없습니다."}
    # 중지된 항목도 상세에는 그대로 보인다
    assert a.get(f"{T}/{tid}").json()["data"]["versions"][0]["items"][1]["active"] is False


def test_retire_is_idempotent_and_blocks_new_versions(make_user, api):
    a = login(api, make_user("w2"))
    i1 = item(a, "점도")
    tid = a.post(T, {"name": "x"}, key="t").json()["data"]["id"]
    assert a.post(f"{T}/{tid}/retire", {}, key="r1").status_code == 200
    assert a.post(f"{T}/{tid}/retire", {}, key="r2").status_code == 200
    assert a.post(f"{T}/{tid}/versions", {"item_ids": [i1]}, key="v").status_code == 409
    assert a.get(T).json()["data"] == [] and len(a.get(f"{T}?include_inactive=1").json()["data"]) == 1


def test_only_creator_edits_and_inactive_creator_freezes(make_user, api):
    owner, other = make_user("o"), make_user("p")
    a, b = login(api, owner), login(api, other)
    i1 = item(a, "점도")
    tid = a.post(T, {"name": "x"}, key="t").json()["data"]["id"]
    assert b.post(f"{T}/{tid}/versions", {"item_ids": [i1]}, key="v").status_code == 403
    assert b.post(f"{T}/{tid}/retire", {}, key="r").status_code == 403
    assert b.post(T, {"name": "내 것"}, key="mine").status_code == 201
    owner.is_active = False
    owner.save()
    assert b.post(f"{T}/{tid}/versions", {"item_ids": [i1]}, key="v2").status_code == 403


def test_versions_immutable_and_audit_trail(make_user):
    from apps.audit.models import AuditEvent
    from apps.measurements import services as s
    from apps.measurements.models import MeasurementItem, MeasurementTemplate, MeasurementTemplateVersion

    a = actor_for(make_user("w3"))
    i = s.create_item(a, {"name": "점도", "unit": "cP", "kind": "NUMBER"}, meta())
    s.update_item(a, i, {"name": "점도(25℃)"}, meta())
    t = s.create_template(a, {"name": "x"}, meta())
    v = MeasurementTemplateVersion.objects.get(id=s.create_template_version(a, t, {"item_ids": [str(i)]}, meta()).id)
    s.retire_template(a, t, meta())
    actions = set(AuditEvent.objects.values_list("action", flat=True))
    assert {"measurement_item.created", "measurement_item.updated", "measurement_template.created",
            "measurement_template.version_created", "measurement_template.retired"} <= actions
    ev = AuditEvent.objects.get(action="measurement_item.updated")
    assert (ev.before_ref, ev.after_ref) == ("name=점도", "name=점도(25℃)")
    v.item_ids = []
    with pytest.raises(PermissionError):
        v.save()
    for obj in (v, MeasurementTemplate.objects.get(id=t), MeasurementItem.objects.get(id=i)):
        with pytest.raises(PermissionError):
            obj.delete()
