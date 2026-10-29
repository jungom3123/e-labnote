"""T04 — 자료 범위 권한 (NFR-001, FR-009)."""
import pytest

from apps.authorization.services import grant_default_user
from tests.conftest import actor_for, grant_author, meta

pytestmark = pytest.mark.django_db


def cat():
    from apps.catalog import services

    return services


@pytest.fixture
def admin(make_user):
    return make_user("admin", admin=True)


def test_personal_collection_is_readable_but_only_owner_edits(make_user):
    """A-48: 자료 묶음은 누구나 읽지만 수정은 관리 grant 보유자만, 원본 파일은 별도 grant."""
    from apps.assets.services import list_assets
    from apps.core.errors import PermissionDeniedError

    kim, lee = make_user("kim"), make_user("lee")
    grant_default_user(lee)
    coll = cat().create_collection(actor_for(kim), {"scope": "PERSONAL", "name": "김 자료"}, meta())
    cat().register_material(actor_for(kim), {"collection_id": coll, "code": "M-1", "name": "공개 원료"}, meta())
    assert [c["id"] for c in cat().list_collections(actor_for(lee))] == [str(coll)]
    assert [m["code"] for m in cat().list_materials(actor_for(lee), coll)] == ["M-1"]
    with pytest.raises(PermissionDeniedError):
        cat().register_material(actor_for(lee), {"collection_id": coll, "code": "M-2", "name": "x"}, meta())
    with pytest.raises(PermissionDeniedError):  # 원본 보존 != 원본 공개
        list_assets(actor_for(lee), coll)


def test_revoking_default_catalog_read_hides_foreign_collections(make_user):
    from apps.authorization.models import PermissionGrant
    from apps.core.errors import PermissionDeniedError

    kim, lee = make_user("kim"), make_user("lee")
    grant_default_user(lee)
    coll = cat().create_collection(actor_for(kim), {"scope": "PERSONAL", "name": "김 자료"}, meta())
    PermissionGrant.objects.create(user=lee, action="catalog.read", scope_type="SYSTEM", effect="DENY")
    assert cat().list_collections(actor_for(lee)) == []
    with pytest.raises(PermissionDeniedError):
        cat().list_materials(actor_for(lee), coll)


def test_fresh_user_lists_foreign_templates_but_cannot_create(make_user):
    from apps.core.errors import PermissionDeniedError
    from apps.templates import services as tpl

    kim, lee = make_user("kim"), make_user("lee")
    grant_default_user(lee)
    coll = cat().create_collection(actor_for(kim), {"scope": "PERSONAL", "name": "김 양식"}, meta())
    tid = tpl.create_template(actor_for(kim), {"collection_id": coll, "name": "김 템플릿"}, meta())
    assert [t["id"] for t in tpl.list_templates(actor_for(lee), coll)] == [str(tid)]
    with pytest.raises(PermissionDeniedError):
        tpl.create_template(actor_for(lee), {"collection_id": coll, "name": "x"}, meta())


def test_read_grant_does_not_allow_manage(admin, make_user):
    from apps.authorization.models import PermissionGrant
    from apps.core.errors import PermissionDeniedError

    coll = cat().create_collection(actor_for(admin), {"scope": "LAB", "name": "실험실 공용"}, meta())
    reader = make_user()
    PermissionGrant.objects.create(user=reader, action="catalog.read", scope_type="COLLECTION", scope_id=coll)
    assert cat().list_materials(actor_for(reader), coll) == []
    with pytest.raises(PermissionDeniedError):
        cat().register_material(actor_for(reader), {"collection_id": coll, "code": "M", "name": "x"}, meta())


def test_lab_collection_requires_system_permission_manager(make_user):
    from apps.core.errors import PermissionDeniedError

    with pytest.raises(PermissionDeniedError):
        cat().create_collection(actor_for(make_user()), {"scope": "LAB", "name": "x"}, meta())


def test_project_scoped_experiments(admin, make_user):
    from apps.authorization.models import PermissionGrant
    from apps.core.errors import PermissionDeniedError
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    a = actor_for(admin)
    pa = create_project(a, ProjectInput("A", "A"), meta())
    pb = create_project(a, ProjectInput("B", "B"), meta())
    grant_author(admin, pb)
    eb = cat().register_experiment(a, {"project_id": pb, "code": "E", "title": "B 실험"}, meta())
    member = make_user()
    PermissionGrant.objects.create(user=member, action="notes.read", scope_type="PROJECT", scope_id=pa)
    with pytest.raises(PermissionDeniedError):
        cat().list_experiments(actor_for(member), pb)
    with pytest.raises(PermissionDeniedError):
        cat().get_experiment(actor_for(member), eb)
    with pytest.raises(PermissionDeniedError):  # 열람만으로 등록 불가
        cat().register_experiment(actor_for(member), {"project_id": pa, "code": "E2", "title": "x"}, meta())


def test_execution_cannot_use_lot_from_unreadable_collection(admin, make_user):
    from apps.authorization.models import PermissionGrant
    from apps.core.errors import PermissionDeniedError
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    a = actor_for(admin)
    private = cat().create_collection(a, {"scope": "PERSONAL", "name": "관리자 자료"}, meta())
    mat = cat().register_material(a, {"collection_id": private, "code": "M", "name": "x"}, meta())
    lot = cat().register_lot(a, {"material_id": mat, "supplier_lot_code": "L1"}, meta())
    p = create_project(a, ProjectInput("P", "P"), meta())
    grant_author(admin, p)
    exp = cat().register_experiment(a, {"project_id": p, "code": "E", "title": "t"}, meta())
    worker = make_user()
    PermissionGrant.objects.create(user=worker, action="notes.create", scope_type="PROJECT", scope_id=p)
    with pytest.raises(PermissionDeniedError):
        cat().record_execution(actor_for(worker), {"experiment_id": exp, "executed_date": "2026-10-02", "materials": [
            {"material_lot_id": str(lot), "actual_value": "1", "unit": "g"}]}, meta())
