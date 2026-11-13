"""T04·T35·T36 — 자료 권한: 연구실 공통(묶음 없음). 누구나 열람·새로 등록, 수정은 만든 사람만, 기본 템플릿은 Manager (NFR-001, FR-009 / AT-093, AT-142)."""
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


def test_foreign_materials_are_readable_and_open_to_new_entries(make_user):
    from apps.assets.services import list_assets

    kim, lee = make_user("kim"), make_user("lee")
    cat().register_material(actor_for(kim), {"code": "M-1", "name": "공개 원료"}, meta())
    assert [m["code"] for m in cat().list_materials(actor_for(lee))] == ["M-1"]
    cat().register_material(actor_for(lee), {"code": "M-2", "name": "남이 추가"}, meta())
    assert list_assets(actor_for(lee)) == []  # 원본 목록도 열람 가능


def test_foreign_templates_can_be_created_but_only_creator_changes_versions(make_user):
    from apps.core.errors import PermissionDeniedError
    from apps.templates import services as tpl

    kim, lee = make_user("kim"), make_user("lee")
    tid = tpl.create_template(actor_for(kim), {"name": "김 템플릿"}, meta())
    tpl.create_template_version(actor_for(kim), tid, {"field_schema": [], "initial_body": {}}, meta())
    assert [t["id"] for t in tpl.list_templates(actor_for(lee))] == [str(tid)]
    assert tpl.create_template(actor_for(lee), {"name": "남이 만든 새 템플릿"}, meta())
    for call in (
        lambda: tpl.create_template_version(actor_for(lee), tid, {"field_schema": [], "initial_body": {}}, meta()),
        lambda: tpl.retire_template(actor_for(lee), tid, meta()),
        lambda: tpl.set_default_template(actor_for(lee), tid, meta()),
    ):
        with pytest.raises(PermissionDeniedError):
            call()
    with pytest.raises(PermissionDeniedError):  # 기본 템플릿은 Manager만(만든 사람도 아님)
        tpl.set_default_template(actor_for(kim), tid, meta())
    tpl.set_default_template(actor_for(make_user("boss", admin=True)), tid, meta())


def test_document_versions_are_open_and_old_library_formulations_are_read_only(make_user):
    from apps.catalog.models import Formulation
    from apps.core.errors import StateConflictError

    kim, lee = make_user("kim"), make_user("lee")
    old = Formulation.objects.create(table=None, code="F-1", name="옛 배합")
    with pytest.raises(StateConflictError):  # 표가 없는 옛 배합은 누구에게도 새 버전이 열리지 않는다(A-103)
        cat().create_formulation_version(actor_for(kim), old.id, {"registration_status": "REFERENCE_ONLY"}, meta())
    # 문서 새 버전은 생성자 필드가 없어 누구나(9장 ③)
    did = cat().register_document(actor_for(kim), {"type": "COA", "title": "COA"}, meta())
    cat().add_document_version(actor_for(lee), did, {"revision_code": "A"}, meta())


def test_experiments_need_system_author_and_materials_are_open_to_all(admin, make_user):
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
    # 원료는 연구실 공통: 역할과 관계없이 로그인 사용자 누구나 등록·열람(T36)
    cat().register_material(actor_for(member), {"code": "PM", "name": "x"}, meta())
    outsider = make_user(approver=True)
    cat().register_material(actor_for(outsider), {"code": "PM2", "name": "x"}, meta())
    assert len(cat().list_materials(actor_for(outsider))) == 2
