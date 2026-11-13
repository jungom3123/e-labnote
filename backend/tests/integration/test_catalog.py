"""T04 — FR-009 / AT-017(등록 부분), AT-022, AT-023, AT-049."""
from decimal import Decimal

import pytest

from tests.conftest import actor_for, ensure_item, grant_author, meta, new_experiment

pytestmark = pytest.mark.django_db


def cat():
    from apps.catalog import services

    return services


@pytest.fixture
def admin(make_user):
    return make_user("admin", admin=True)


@pytest.fixture
def project(admin):
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    p = create_project(actor_for(admin), ProjectInput("P-1", "합성"), meta())
    grant_author(admin, p)
    return p


@pytest.fixture
def coll(admin):
    return cat().create_collection(actor_for(admin), {"scope": "PERSONAL", "name": "내 자료"}, meta())


def test_legacy_experiment_code_is_kept_and_new_codes_are_issued(admin, project):
    """A-63: 옛 번호(앞자리 0)는 그대로 읽히고, 새 실험은 번호를 직접 받지 않는다."""
    from apps.catalog.models import Experiment
    from apps.core.errors import ValidationFailedError

    a = actor_for(admin)
    old = Experiment.objects.create(project_id=project, code="0012", title="옛 실험", status="SUBMITTED", created_by_id=admin.id)
    from apps.catalog import experiments

    assert experiments.get_experiment(a, old.id)["code"] == "0012"
    with pytest.raises(ValidationFailedError):
        experiments.register_experiment(a, {"project_id": project, "code": "0013"}, meta())
    new = experiments.register_experiment(a, {"project_id": project, "work_date": "2026-04-01"}, meta())
    assert experiments.get_experiment(a, new)["code"] == "P-1-T260401"


def test_case_and_hyphen_are_not_merged(admin, coll):
    a = actor_for(admin)
    cat().register_formulation(a, {"collection_id": coll, "code": "F-01", "name": "x"}, meta())
    cat().register_formulation(a, {"collection_id": coll, "code": "f01", "name": "y"}, meta())
    assert sorted(f["code"] for f in cat().list_formulations(a, coll)) == ["F-01", "f01"]


def test_project_with_experiment_cannot_be_deleted(admin, project):
    from apps.core.errors import StateConflictError
    from apps.projects.services import delete_project

    new_experiment(admin, project)
    with pytest.raises(StateConflictError):
        delete_project(actor_for(admin), project, meta())


def test_closed_project_blocks_new_experiment(admin, project):
    from apps.core.errors import StateConflictError
    from apps.projects.contracts import LifecycleInput
    from apps.projects.services import change_project_state, get_project

    a = actor_for(admin)
    change_project_state(a, project, LifecycleInput("ARCHIVED", get_project(a, project)["row_version"], "보관"), meta())
    with pytest.raises(StateConflictError):
        new_experiment(admin, project)


def test_reference_only_vs_structured_formulation_versions(admin, coll):
    from apps.core.errors import ValidationFailedError

    a = actor_for(admin)
    mat = cat().register_material(a, {"collection_id": coll, "code": "M-1", "name": "에폭시 수지"}, meta())
    f = cat().register_formulation(a, {"collection_id": coll, "code": "F-0012", "name": "기준 배합"}, meta())
    v1 = cat().create_formulation_version(a, f, {"registration_status": "REFERENCE_ONLY"}, meta())
    v2 = cat().create_formulation_version(a, f, {
        "registration_status": "STRUCTURED",
        "components": [{"material_id": str(mat), "amount": "12.50", "unit": "g"}],
    }, meta())
    assert (v1.version, v2.version) == (1, 2)
    versions = cat().list_formulation_versions(a, f)
    assert [v["registration_status"] for v in versions] == ["REFERENCE_ONLY", "STRUCTURED"]
    assert versions[0]["components"] == []
    assert versions[1]["components"][0]["amount"] == "12.50"  # 문자열 원문·정밀도 보존

    with pytest.raises(ValidationFailedError):  # 번호만 등록은 내용이 없어야 함
        cat().create_formulation_version(a, f, {"registration_status": "REFERENCE_ONLY", "components": [
            {"material_id": str(mat), "amount": "1", "unit": "g"}]}, meta())
    with pytest.raises(ValidationFailedError):  # 정식 배합은 구성 필요
        cat().create_formulation_version(a, f, {"registration_status": "STRUCTURED", "components": []}, meta())


def test_formulation_versions_are_immutable(admin, coll):
    from apps.catalog.models import FormulationComponent, FormulationVersion

    a = actor_for(admin)
    mat = cat().register_material(a, {"collection_id": coll, "code": "M-1", "name": "수지"}, meta())
    f = cat().register_formulation(a, {"collection_id": coll, "code": "F1", "name": "x"}, meta())
    v = cat().create_formulation_version(a, f, {
        "registration_status": "STRUCTURED", "components": [{"material_id": str(mat), "amount": "1", "unit": "g"}]}, meta())
    version = FormulationVersion.objects.get(id=v.id)
    version.frozen_metadata = {"변조": True}
    with pytest.raises(PermissionError):
        version.save()
    with pytest.raises(PermissionError):
        version.delete()
    comp = FormulationComponent.objects.get(formulation_version=version)
    comp.unit = "kg"
    with pytest.raises(PermissionError):
        comp.save()


def test_material_lot_coa_and_experiment_links(admin, project, coll):
    from django.db.models import ProtectedError

    from apps.catalog.models import Material

    a = actor_for(admin)
    mat = cat().register_material(a, {"collection_id": coll, "code": "M-7", "name": "경화제", "supplier_name": "합성공급"}, meta())
    lot = cat().register_lot(a, {"material_id": mat, "supplier_lot_code": "0012A", "received_date": "2026-10-01"}, meta())
    doc = cat().register_document(a, {"collection_id": coll, "type": "COA", "title": "경화제 COA", "material_id": mat}, meta())
    dv = cat().add_document_version(a, doc, {"revision_code": "R1", "issued_date": "2026-09-30", "lot_ids": [str(lot)]}, meta())
    exp = new_experiment(admin, project, work_date="2026-10-02", title="경화 시험")
    ex = cat().record_execution(a, {"experiment_id": exp, "executed_date": "2026-10-02", "materials": [
        {"material_lot_id": str(lot), "actual_value": "3.0", "unit": "g"}]}, meta())
    sample = cat().register_sample(a, {"experiment_id": exp, "execution_id": ex, "code": "S-01"}, meta())
    ensure_item(a, "경도", "Shore D")
    cat().record_measurement(a, {"sample_id": sample, "metric_name": "경도", "value": "0", "unit": "Shore D", "value_status": "MEASURED"}, meta())

    trace = cat().trace_lot(a, lot)
    assert trace["supplier_lot_code"] == "0012A"
    assert trace["documents"] == [{"document_version_id": str(dv), "type": "COA", "revision_code": "R1"}]
    assert trace["executions"][0]["experiment_code"] == "P-1-T261002"
    with pytest.raises(ProtectedError):  # 사용 중인 참조는 삭제되지 않는다
        Material.objects.get(id=mat).delete()


def test_missing_measurement_is_not_zero(admin, project):
    from apps.catalog.models import MeasurementResult
    from apps.core.errors import ValidationFailedError

    a = actor_for(admin)
    exp = new_experiment(admin, project)
    sample = cat().register_sample(a, {"experiment_id": exp, "code": "S-1"}, meta())
    ensure_item(a, "점도", "cP")
    m = cat().record_measurement(a, {"sample_id": sample, "metric_name": "점도", "unit": "cP", "value_status": "NOT_MEASURED"}, meta())
    assert MeasurementResult.objects.get(id=m).value_decimal is None
    with pytest.raises(ValidationFailedError):
        cat().record_measurement(a, {"sample_id": sample, "metric_name": "점도", "value": "0", "unit": "cP", "value_status": "NOT_MEASURED"}, meta())
    with pytest.raises(ValidationFailedError):
        cat().record_measurement(a, {"sample_id": sample, "metric_name": "점도", "unit": "cP", "value_status": "MEASURED"}, meta())
    from django.db import IntegrityError, transaction

    # 모델 제약도 0 대체를 막는다
    with pytest.raises(IntegrityError), transaction.atomic():
        MeasurementResult.objects.create(sample_id=sample, metric_name="x", unit="u", value_status="NOT_MEASURED", value_decimal=Decimal("0"))


def test_no_inventory_or_location_fields_or_routes():
    from django.apps import apps
    from django.urls import get_resolver

    banned = ("quantity", "stock", "inventory", "location", "storage_location", "on_hand")
    for model in apps.get_app_config("catalog").get_models():
        for f in model._meta.get_fields():
            assert not any(b in f.name for b in banned), (model.__name__, f.name)
    routes = " ".join(str(p.pattern) for p in get_resolver().url_patterns[0].url_patterns) + " ".join(
        str(p.pattern) for r in get_resolver().url_patterns for p in getattr(r, "url_patterns", []))
    assert not any(b in routes for b in ("inventory", "stock", "location"))


def test_catalog_api_roundtrip(api, admin, project):
    a = api()
    a.login("admin")
    coll = a.post("/api/v1/collections", {"scope": "PERSONAL", "name": "내 자료"}, key="c1").json()["data"]["id"]
    res = a.post("/api/v1/materials", {"collection_id": coll, "code": "M-1", "name": "수지"}, key="m1")
    assert res.status_code == 201
    mats = a.get(f"/api/v1/materials?collection_id={coll}").json()["data"]
    assert [m["code"] for m in mats] == ["M-1"]
    exp = a.post("/api/v1/experiments", {"project_id": str(project), "work_date": "2026-04-01", "title": "t"}, key="e1")
    assert exp.status_code == 201 and exp.json()["data"]["code"] == "P-1-T260401"
    assert a.post("/api/v1/experiments", {"project_id": str(project), "code": "0012"}, key="e2").status_code == 422
    assert [x["code"] for x in a.get(f"/api/v1/experiments?project_id={project}").json()["data"]] == ["P-1-T260401"]  # 만든 사람은 자기 초안을 본다
