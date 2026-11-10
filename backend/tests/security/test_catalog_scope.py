"""T04·T35 — 자료 권한: 누구나 열람·새로 등록, 수정은 만든 사람만, PROJECT 묶음은 그 프로젝트 Author (NFR-001, FR-009 / AT-093)."""
import pytest

from tests.conftest import actor_for, grant_author, meta, new_experiment

pytestmark = pytest.mark.django_db


def cat():
    from apps.catalog import services

    return services


def experiments():
    from apps.catalog import experiments

    return experiments


@pytest.fixture
def admin(make_user):
    return make_user("admin", admin=True)


def test_foreign_personal_collection_is_readable_and_open_to_new_entries(make_user):
    from apps.assets.services import list_assets

    kim, lee = make_user("kim"), make_user("lee")
    coll = cat().create_collection(actor_for(kim), {"scope": "PERSONAL", "name": "김 자료"}, meta())
    cat().register_material(actor_for(kim), {"collection_id": coll, "code": "M-1", "name": "공개 원료"}, meta())
    assert [c["id"] for c in cat().list_collections(actor_for(lee))] == [str(coll)]
    assert [m["code"] for m in cat().list_materials(actor_for(lee), coll)] == ["M-1"]
    cat().register_material(actor_for(lee), {"collection_id": coll, "code": "M-2", "name": "남이 추가"}, meta())
    assert list_assets(actor_for(lee), coll) == []  # 원본 목록도 열람 가능


def test_foreign_templates_can_be_created_but_only_creator_changes_versions(make_user):
    from apps.core.errors import PermissionDeniedError
    from apps.templates import services as tpl

    kim, lee = make_user("kim"), make_user("lee")
    coll = cat().create_collection(actor_for(kim), {"scope": "PERSONAL", "name": "김 양식"}, meta())
    tid = tpl.create_template(actor_for(kim), {"collection_id": coll, "name": "김 템플릿"}, meta())
    tpl.create_template_version(actor_for(kim), tid, {"field_schema": [], "initial_body": {}}, meta())
    assert [t["id"] for t in tpl.list_templates(actor_for(lee), coll)] == [str(tid)]
    assert tpl.create_template(actor_for(lee), {"collection_id": coll, "name": "남의 묶음에 새 템플릿"}, meta())
    for call in (
        lambda: tpl.create_template_version(actor_for(lee), tid, {"field_schema": [], "initial_body": {}}, meta()),
        lambda: tpl.retire_template(actor_for(lee), tid, meta()),
        lambda: tpl.set_default_template(actor_for(lee), tid, meta()),
    ):
        with pytest.raises(PermissionDeniedError):
            call()
    tpl.set_default_template(actor_for(kim), tid, meta())


def test_formulation_versions_and_document_versions(make_user):
    from apps.core.errors import PermissionDeniedError

    kim, lee = make_user("kim"), make_user("lee")
    coll = cat().create_collection(actor_for(kim), {"scope": "PERSONAL", "name": "김 자료"}, meta())
    fid = cat().register_formulation(actor_for(kim), {"collection_id": coll, "code": "F-1", "name": "배합"}, meta())
    cat().create_formulation_version(actor_for(kim), fid, {"registration_status": "REFERENCE_ONLY"}, meta())
    with pytest.raises(PermissionDeniedError):  # 남이 만든 배합의 새 버전은 불가
        cat().create_formulation_version(actor_for(lee), fid, {"registration_status": "REFERENCE_ONLY"}, meta())
    cat().create_formulation_version(actor_for(kim), fid, {"registration_status": "REFERENCE_ONLY"}, meta())
    # 문서 새 버전은 생성자 필드가 없어 누구나(9장 ③)
    did = cat().register_document(actor_for(kim), {"collection_id": coll, "type": "COA", "title": "COA"}, meta())
    cat().add_document_version(actor_for(lee), did, {"revision_code": "A"}, meta())


def test_lab_collection_requires_manager(make_user):
    from apps.core.errors import PermissionDeniedError

    with pytest.raises(PermissionDeniedError):
        cat().create_collection(actor_for(make_user()), {"scope": "LAB", "name": "x"}, meta())
    cat().create_collection(actor_for(make_user(admin=True)), {"scope": "LAB", "name": "실험실"}, meta())


def test_project_scoped_collection_and_experiments_need_system_author(admin, make_user):
    from apps.core.errors import PermissionDeniedError
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    grant_author(admin, None)
    a = actor_for(admin)
    pa = create_project(a, ProjectInput("A", "A"), meta())
    pb = create_project(a, ProjectInput("B", "B"), meta())
    eb = new_experiment(admin, pb, title="B 실험")
    member = make_user()
    grant_author(member, pa)
    assert [e["id"] for e in experiments().list_experiments(actor_for(member), pb)] == [str(eb)]  # 열람은 누구나(제출된 실험)
    assert experiments().get_experiment(actor_for(member), eb)
    with pytest.raises(PermissionDeniedError):  # Author가 아니면 어느 프로젝트에도 등록 불가
        experiments().register_experiment(actor_for(make_user(approver=True)), {"project_id": pb, "title": "x"}, meta())
    experiments().register_experiment(actor_for(member), {"project_id": pb, "title": "시스템 Author"}, meta())
    # PROJECT 범위 묶음: 프로젝트 생성자·Manager만 만들고, 안에는 Author만 등록
    with pytest.raises(PermissionDeniedError):
        cat().create_collection(actor_for(member), {"scope": "PROJECT", "project_id": pa, "name": "남의"}, meta())
    coll = cat().create_collection(a, {"scope": "PROJECT", "project_id": pa, "name": "A 배합표"}, meta())
    cat().register_material(actor_for(member), {"collection_id": coll, "code": "PM", "name": "x"}, meta())
    outsider = make_user(approver=True)
    with pytest.raises(PermissionDeniedError):
        cat().register_material(actor_for(outsider), {"collection_id": coll, "code": "PM2", "name": "x"}, meta())
    assert cat().list_materials(actor_for(outsider), coll)  # 열람은 누구나
