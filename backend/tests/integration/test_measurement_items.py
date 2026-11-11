"""T28 — FR-028 / AT-095(항목 마스터), AT-097(이관·자동 연결). 권한은 security/test_measurements_permissions.py."""
import contextlib
import importlib

import pytest

from tests.conftest import actor_for, meta, new_experiment

pytestmark = pytest.mark.django_db
BASE = "/api/v1/measurement-items"


def login(api, user):
    a = api()
    assert a.login(user.login_name).status_code == 200
    return a


@contextlib.contextmanager
def at_0006():
    """catalog를 0006으로 되돌려(item NULL 허용) 이관 전 DB를 만들고, 끝나면 최신으로 되돌린다. transaction=True 시험에서만 쓴다."""
    from django.db import connection
    from django.db.migrations.executor import MigrationExecutor

    latest = MigrationExecutor(connection).loader.graph.leaf_nodes()
    MigrationExecutor(connection).migrate([("catalog", "0006_experiment_page")])
    try:
        yield
    finally:
        MigrationExecutor(connection).migrate(latest)


def legacy_result(sample, name, unit, value="1"):
    from apps.catalog.models import MeasurementResult

    return MeasurementResult.objects.create(sample_id=sample, metric_name=name.strip(), item=None, unit=unit.strip(), value_text=value,
                                            value_decimal=value, value_status="MEASURED")


def make(a, name="점도", unit="cP", kind="NUMBER", grades=None, key=None):
    return a.post(BASE, {"name": name, "unit": unit, "kind": kind, "grade_options": grades or []}, key=key or f"k-{name}-{unit}-{kind}")


def test_norm_key_absorbs_space_case_and_fullwidth():
    from apps.core.validation import norm_key

    assert norm_key(" 점 도 ") == norm_key("점도") == "점도"
    assert norm_key("ＶＩＳＣＯＳＩＴＹ") == norm_key("viscosity") == "viscosity"
    assert norm_key("점도(25℃)") != norm_key("점도")  # 기호·괄호는 보존


def test_create_validates_and_rejects_duplicates(make_user, api):
    a = login(api, make_user("w1"))
    r = make(a)
    assert r.status_code == 201
    item_id = r.json()["data"]["id"]
    dup = make(a, name=" 점 도 ", unit=" cp ", key="k2")  # 이름·단위 정규화 후 같으면 중복
    assert dup.status_code == 422 and dup.json()["error"]["fields"]["name"] == "같은 이름과 단위의 항목이 이미 있습니다: 점도 (cP)"
    assert make(a, name=" 점 도 ", unit="mPa·s", key="k2b").status_code == 201  # O-26: 단위가 다르면 다른 항목
    assert make(a, name="ＶＩＳＣ", unit="x").status_code == 201
    assert make(a, name="VISC", unit="x", key="k3").status_code == 422
    # 필드 검증
    assert make(a, name="a", unit="").json()["error"]["fields"] == {"unit": "숫자 항목에는 단위가 필요합니다."}
    assert make(a, name="b", kind="X").json()["error"]["fields"] == {"kind": "NUMBER, GRADE 또는 TEXT여야 합니다."}
    assert "grade_options" in make(a, name="c", unit="", kind="GRADE", grades=["우수"]).json()["error"]["fields"]
    assert "grade_options" in make(a, name="d", unit="", kind="GRADE", grades=["우수", "우수"]).json()["error"]["fields"]
    assert "grade_options" in make(a, name="e", unit="u", grades=["우수", "불량"]).json()["error"]["fields"]
    assert make(a, name="외관", unit="", kind="GRADE", grades=["우수", "양호", "불량"]).status_code == 201
    # 사용 중지된 항목과 겹쳐도 같다
    assert a.patch(f"{BASE}/{item_id}", {"active": False}, key="off").status_code == 200
    assert make(a, name="점도", key="k4").status_code == 422


def test_search_uses_normalized_prefix_and_hides_inactive(make_user, api):
    a = login(api, make_user("w2"))
    make(a, name="Viscosity 60rpm", unit="cP")
    off = make(a, name="Viscosity old", unit="cP").json()["data"]["id"]
    a.patch(f"{BASE}/{off}", {"active": False}, key="off")
    names = lambda q: [i["name"] for i in a.get(f"{BASE}?q={q}").json()["data"]]  # noqa: E731
    assert names("viscosity") == ["Viscosity 60rpm"] and names("VIS cos") == ["Viscosity 60rpm"]
    assert len(a.get(f"{BASE}?q=viscosity&include_inactive=1").json()["data"]) == 2
    assert len(a.get(BASE).json()["data"]) == 1


def test_patch_rules_and_idempotency(make_user, api):
    a = login(api, make_user("w3"))
    gid = make(a, name="외관", unit="", kind="GRADE", grades=["우수", "불량"]).json()["data"]["id"]
    nid = make(a).json()["data"]["id"]
    assert a.patch(f"{BASE}/{gid}", {"kind": "NUMBER"}, key="p1").json()["error"]["fields"] == {"kind": "종류는 바꿀 수 없습니다."}
    assert a.patch(f"{BASE}/{gid}", {}, key="p2").status_code == 422
    assert a.patch(f"{BASE}/{gid}", {"zzz": 1}, key="p3").status_code == 422
    assert a.patch(f"{BASE}/{nid}", {"grade_options": ["a", "b"]}, key="p4").status_code == 422
    assert a.patch(f"{BASE}/{gid}", {"grade_options": ["우수", "양호", "불량"]}, key="p5").status_code == 200
    assert a.patch(f"{BASE}/{nid}", {"name": "외 관"}, key="p6").status_code == 200  # 외관(단위 없음)과 단위가 달라 충돌 아님
    r1 = a.patch(f"{BASE}/{nid}", {"name": "점도(25℃)"}, key="p7")
    r2 = a.patch(f"{BASE}/{nid}", {"name": "점도(25℃)"}, key="p7")
    assert (r1.json()["data"]["replayed"], r2.json()["data"]["replayed"]) == (False, True)
    assert a.patch(f"{BASE}/{nid}", {"name": "다른"}, key="p7").status_code == 409
    item = [i for i in a.get(BASE).json()["data"] if i["id"] == nid][0]
    from apps.core.validation import item_key

    assert item["key"] == item_key("점도(25℃)", "cP") == "점도(25°c)cp"
    other = make(a, name="경도", unit="H").json()["data"]["id"]
    assert a.patch(f"{BASE}/{other}", {"name": "점도(25℃)"}, key="p9").status_code == 200  # 단위가 달라 통과
    assert a.patch(f"{BASE}/{other}", {"unit": "cP"}, key="p10").status_code == 422  # 단위만 바꿔도 충돌 재검사
    assert a.patch(f"{BASE}/00000000-0000-4000-8000-000000000000", {"active": False}, key="p8").status_code == 404
    assert a.patch(f"{BASE}/{nid}", {"active": False}).status_code == 400  # Idempotency-Key 없음
    # 같은 요청키 재전송
    first, again = make(a, name="새", key="same"), make(a, name="새", key="same")
    assert first.status_code == again.status_code == 201 and first.json()["data"]["id"] == again.json()["data"]["id"]


def test_create_replay_returns_same_item(make_user, api):
    a = login(api, make_user("w4"))
    i1, i2 = make(a, key="r1").json()["data"]["id"], make(a, key="r1").json()["data"]["id"]
    assert i1 == i2
    assert make(a, name="점도", unit="다름", key="r1").status_code == 409


@pytest.mark.django_db(transaction=True)
def test_migration_groups_metric_names_and_is_idempotent(make_user):
    from apps.catalog import services as c
    from apps.catalog.models import MeasurementResult
    from apps.measurements.models import MeasurementItem
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project
    from django.apps import apps as registry

    admin = make_user("adm", admin=True)
    a = actor_for(admin)
    p = create_project(a, ProjectInput("P-1", "합성"), meta())
    e = new_experiment(admin, p)
    s = c.register_sample(a, {"experiment_id": str(e), "code": "S-1"}, meta())
    mig = importlib.import_module("apps.catalog.migrations.0004_measurement_item_fk")
    with at_0006():
        for name, unit in (("점도", "cP"), ("점 도", " cp "), ("점도", "mPa·s"), ("경도", "H")):
            legacy_result(s, name, unit)
        assert MeasurementResult.objects.filter(item__isnull=False).count() == 0
        mig.link_metric_names(registry, None)
        mig.link_metric_names(registry, None)
    items = {i.key: i for i in MeasurementItem.objects.all()}
    k = {"cP": "점도cp", "mPa": "점도mpa·s", "H": "경도h"}
    assert set(items) == set(k.values()) and all(i.created_by_id is None and i.kind == "NUMBER" for i in items.values())  # 단위가 다르면 별개 항목
    assert (items[k["cP"]].name, items[k["cP"]].unit) == ("점 도", "cP")  # 동률이면 사전순 첫째
    assert {r.unit: r.item_id for r in MeasurementResult.objects.filter(metric_name="점도")} == {"cP": items[k["cP"]].id, "mPa·s": items[k["mPa"]].id}
    assert MeasurementResult.objects.filter(item__isnull=True).count() == 0
    # 이관 뒤 자동 연결: 이름+단위 키가 같으면 기존 항목, 모르는 이름·단위는 422(항목을 마스터에서 먼저 만든다, T31)
    from apps.core.errors import ValidationFailedError

    m = c.record_measurement(a, {"sample_id": str(s), "metric_name": "점 도", "value": "2", "value_status": "MEASURED", "unit": "cP"}, meta())
    assert MeasurementResult.objects.get(id=m).item_id == items[k["cP"]].id
    n_items = MeasurementItem.objects.count()
    for name, unit in (("점도", "Gardner"), ("모름", "cP")):
        with pytest.raises(ValidationFailedError) as err:
            c.record_measurement(a, {"sample_id": str(s), "metric_name": name, "value": "2", "value_status": "MEASURED", "unit": unit}, meta())
        assert err.value.fields == {"metric_name": "측정 항목에 없는 이름·단위입니다. 측정 템플릿 화면에서 항목을 먼저 만드세요."}
    assert MeasurementItem.objects.count() == n_items  # 마스터를 늘리지 않는다
    listed = c.list_samples(a, e)[0]["measurements"]
    assert {x["item_id"] for x in listed} == {str(i.id) for i in items.values()}
    # 이관 항목(created_by NULL)은 Author 누구나 고친다
    other = make_user("w5")
    from apps.measurements import services as ms

    assert ms.update_item(actor_for(other), items[k["H"]].id, {"unit": "HB"}, meta()).replayed is False


def test_include_inactive_is_a_real_boolean(make_user, api):
    a = login(api, make_user("w6"))
    off = make(a).json()["data"]["id"]
    a.patch(f"{BASE}/{off}", {"active": False}, key="off")
    count = lambda q: len(a.get(f"{BASE}{q}").json()["data"])  # noqa: E731
    assert [count(q) for q in ("", "?include_inactive=0", "?include_inactive=false", "?include_inactive=1", "?include_inactive=true")] == [0, 0, 0, 1, 1]


def test_overlong_normalized_key_is_422_and_audit_has_before_after(make_user, api):
    a = login(api, make_user("w7"))
    long_name = "㈜" * 100  # 200자지만 NFKC로 300자가 된다
    assert make(a, name=long_name).json()["error"]["fields"] == {"name": "값을 확인하세요."}
    iid = make(a).json()["data"]["id"]
    assert a.patch(f"{BASE}/{iid}", {"name": long_name}, key="long").status_code == 422
    assert a.patch(f"{BASE}/{iid}", {"unit": "mPa"}, key="u").status_code == 200
    from apps.audit.models import AuditEvent

    ev = AuditEvent.objects.get(action="measurement_item.updated")
    assert (ev.before_ref, ev.after_ref) == ("unit=cP", "unit=mPa")


@pytest.mark.django_db(transaction=True)
def test_migration_truncates_overlong_legacy_key(make_user):
    from apps.catalog import services as c
    from apps.catalog.models import MeasurementResult
    from apps.measurements.models import MeasurementItem
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    adm2 = make_user("adm2", admin=True)
    a = actor_for(adm2)
    p = create_project(a, ProjectInput("P-2", "합성"), meta())
    e = new_experiment(adm2, p)
    s = c.register_sample(a, {"experiment_id": str(e), "code": "S-1"}, meta())
    from django.db import connection
    from django.db.migrations.loader import MigrationLoader

    with at_0006():
        legacy_result(s, "㈜" * 100, "x")
        historical = MigrationLoader(connection).project_state(("catalog", "0004_measurement_item_fk")).apps  # 실제 이관과 같이 save() 재정의 없는 모델
        importlib.import_module("apps.catalog.migrations.0004_measurement_item_fk").link_metric_names(historical, None)
        assert len(MeasurementItem.objects.get().key) == 202 and MeasurementResult.objects.filter(item__isnull=True).count() == 0
