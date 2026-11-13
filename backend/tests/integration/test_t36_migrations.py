"""T36 — AT-141, AT-142, AT-143 (A-89·A-102·A-103·A-104): 구버전 모양의 데이터를 새 마이그레이션으로 이관한다.
같은 규칙을 구버전 백업 복원 변환(`_upgrade_legacy_collections`·`_upgrade_legacy_projects`)이 다시 구현하므로, 둘이 어긋나면 ops/restore/test_upgrade.sh가 잡는다."""
import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

BEFORE = {("catalog", "0007_result_table"), ("templates", "0001_initial"), ("assets", "0001_initial"),
          ("authorization", "0004_roles"), ("projects", "0003_formulation_format"), ("exports", "0002_export_project_null"),
          ("search", "0001_initial")}
APPS = {a for a, _ in BEFORE}


def _targets(forward: bool):
    leaves = MigrationExecutor(connection).loader.graph.leaf_nodes()
    return [n for n in leaves if n[0] not in APPS] + (leaves and [n for n in leaves if n[0] in APPS] if forward else sorted(BEFORE))


@pytest.mark.django_db(transaction=True)
def test_migrations_dissolve_collections_keep_ids_and_archive_closed_projects():
    latest = _targets(True)
    ex = MigrationExecutor(connection)
    ex.migrate(_targets(False))
    try:
        apps = MigrationExecutor(connection).loader.project_state(_targets(False)).apps
        M = apps.get_model
        user = M("accounts", "User").objects.create(login_name="mig", display_name="이관")
        closed = M("projects", "Project").objects.create(code="CLS", name="종료", status="CLOSED", row_version=4)
        active = M("projects", "Project").objects.create(code="ACT", name="진행")
        M("projects", "ProjectMembership").objects.create(project=closed, user=user)
        Coll = M("catalog", "Collection")
        table = Coll.objects.create(scope="PROJECT", project=active, name="배합표", is_formulation_table=True, table_code="L", table_position=2)
        legacy = Coll.objects.create(scope="PROJECT", project=active, name="옛묶음")
        mine = Coll.objects.create(scope="PERSONAL", owner_user=user, name="개" * 150)  # 이름이 길어도 코드가 100자를 넘지 않아야 한다
        lab = Coll.objects.create(scope="LAB", name="연구실")
        attach = Coll.objects.create(scope="LAB", name="실험 첨부")
        row = M("catalog", "Formulation").objects.create(collection=table, code="T-1", code_key="T-1", seq=1, name="행")
        old = M("catalog", "Formulation").objects.create(collection=legacy, code="OLD-1", code_key="OLD-1", seq=1, name="옛 배합")
        fv = M("catalog", "FormulationVersion").objects.create(formulation=old, version_no=1, registration_status="REFERENCE_ONLY", created_by=user)
        exp = M("catalog", "Experiment").objects.create(project=active, code="E1", created_by=user)
        run = M("catalog", "ExecutionRecord").objects.create(experiment=exp, executed_date="2026-10-01", created_by=user, run_no=1)
        M("catalog", "ExecutionFormulation").objects.create(execution=run, slot_id="s1", formulation_version=fv)
        a = M("catalog", "Material").objects.create(collection=mine, code="DUP", name="A")
        b = M("catalog", "Material").objects.create(collection=lab, code="DUP", name="B")
        M("catalog", "SourceDocument").objects.create(collection=lab, type="COA", title="d")
        M("templates", "Template").objects.create(collection=mine, name="개인 기본", is_default=True)
        M("templates", "Template").objects.create(collection=lab, name="연구실 기본", is_default=True)
        pub = M("assets", "Asset").objects.create(collection=lab, owner_user=user, display_name="공개.txt")
        hid = M("assets", "Asset").objects.create(collection=attach, owner_user=user, display_name="첨부.png")
        M("authorization", "PermissionGrant").objects.create(user=user, action="catalog.read", scope_type="COLLECTION", scope_id=lab.id)
        M("exports", "ExportJob").objects.create(requester=user, scope_type="NOTE", scope_id=lab.id, mode="GENERAL")
        # 등록 시각은 b가 먼저, a가 나중(id 순서와 무관) — 먼저 등록된 b가 코드를 지킨다
        Audit = M("audit", "AuditEvent")
        for m, at in ((b, "2026-01-01T00:00:00+00:00"), (a, "2026-02-01T00:00:00+00:00")):
            ev = Audit.objects.create(actor=None, action="material.registered", resource_type="material", resource_id=m.id, request_id="r")
            Audit.objects.filter(id=ev.id).update(at=at)
        first, second = b.id, a.id

        MigrationExecutor(connection).migrate(latest)

        from apps.assets.models import Asset
        from apps.audit.models import AuditEvent
        from apps.authorization.models import PermissionGrant
        from apps.catalog.models import ExecutionFormulation, Formulation, FormulationTable, Material
        from apps.projects.models import Project
        from apps.templates.models import Template

        # 배합표: 행 ID·표 소속·열 값이 그대로
        assert list(FormulationTable.objects.values_list("id", flat=True)) == [table.id]
        t = FormulationTable.objects.get(id=table.id)
        assert (t.project_id, t.table_code, t.table_position, t.name) == (active.id, "L", 2, "배합표")
        assert Formulation.objects.get(id=row.id).table_id == table.id
        # 배합표 아닌 묶음의 배합: 표 없이 남고 그 버전을 쓰던 차시 연결이 그대로
        assert Formulation.objects.get(id=old.id).table_id is None
        assert ExecutionFormulation.objects.get(execution_id=run.id).formulation_version_id == fv.id
        # CLOSED → ARCHIVED, 감사기록 1건
        p = Project.objects.get(id=closed.id)
        assert (p.status, p.row_version) == ("ARCHIVED", 5) and Project.objects.get(id=active.id).status == "ACTIVE"
        ev = AuditEvent.objects.get(action="project.lifecycle_changed", resource_id=closed.id)
        assert (ev.before_ref, ev.after_ref, ev.actor_id) == ("CLOSED", "ARCHIVED", None)
        # 같은 코드 원료: 둘 다 남고 뒤의 것에 옛 묶음 이름, 감사기록
        codes = {str(m.id): m.code for m in Material.objects.all()}
        assert codes[str(first)] == "DUP" and codes[str(second)] == "DUP (" + "개" * 40 + ")" and len(codes[str(second)]) <= 100
        d = AuditEvent.objects.get(action="material.code_deduplicated")
        assert (d.resource_id, d.before_ref, d.after_ref) == (second, "DUP", codes[str(second)])
        # 기본 템플릿은 연구실에 하나(LAB 묶음의 것)
        assert list(Template.objects.filter(is_default=True).values_list("name", flat=True)) == ["연구실 기본"] and Template.objects.count() == 2
        # 실험 첨부 표시, grant·ExportJob
        assert Asset.objects.get(id=hid.id).for_experiment is True and Asset.objects.get(id=pub.id).for_experiment is False
        assert not PermissionGrant.objects.filter(scope_type="COLLECTION").exists()
    finally:
        MigrationExecutor(connection).migrate(latest)


def test_restore_conversion_orders_by_registration_and_truncates_long_collection_names():
    """복원 변환(`_upgrade_legacy_collections`)도 마이그레이션과 같은 순서·접미사 규칙이다."""
    from apps.operations.backup import _upgrade_legacy_collections

    def mat(pk, coll):
        return {"model": "catalog.material", "pk": pk, "fields": {"collection": coll, "code": "DUP", "name": pk}}

    records = [
        {"model": "catalog.collection", "pk": "c1", "fields": {"scope": "PERSONAL", "name": "긴" * 150, "is_formulation_table": False}},
        {"model": "catalog.collection", "pk": "c2", "fields": {"scope": "LAB", "name": "연구실", "is_formulation_table": False}},
        mat("00000000-0000-4000-8000-000000000001", "c1"), mat("ffffffff-0000-4000-8000-000000000002", "c2"),
        mat("77777777-0000-4000-8000-000000000003", "c2"),  # 등록 기록이 없는 원료는 뒤
        {"model": "audit.auditevent", "pk": "e1", "fields": {"action": "material.registered", "resource_id": "ffffffff-0000-4000-8000-000000000002", "at": "2026-01-01T00:00:00+00:00"}},
        {"model": "audit.auditevent", "pk": "e2", "fields": {"action": "material.registered", "resource_id": "00000000-0000-4000-8000-000000000001", "at": "2026-02-01T00:00:00+00:00"}},
    ]
    out = {r["pk"]: r["fields"]["code"] for r in _upgrade_legacy_collections(records) if r["model"] == "catalog.material"}
    assert out["ffffffff-0000-4000-8000-000000000002"] == "DUP"
    assert out["00000000-0000-4000-8000-000000000001"] == "DUP (" + "긴" * 40 + ")"
    assert out["77777777-0000-4000-8000-000000000003"] == "DUP (연구실)" and all(len(c) <= 100 for c in out.values())
