"""T36(A-89·A-103·A-104): 자료 묶음(Collection)을 없애고 배합표만 남긴다. 되돌릴 수 없다(백업 필수).

순서(명세 3.2): ① 원료 코드 정리(같은 코드는 뒤의 것에 옛 묶음 이름을 붙임) ② 배합표가 아닌 묶음의 배합은 table=NULL(읽기 전용, 기록은 지우지 않음)
③ 원료·문서의 묶음 열 삭제, 원료 코드 연구실 유일 ④ 배합표가 아닌 묶음 삭제(남은 참조가 있으면 ProtectedError로 실패) ⑤ 묶음 전용 열 삭제
⑥ 제자리 이름 바꾸기 Collection → FormulationTable, Formulation.collection → table(행 ID·FK 값·URL·감사기록 resource_id 불변).
"""
from django.db import migrations, models

import django.db.models.deletion

REASON = "T36: 연구실 공통 원료 코드 유일화(A-104)"


def dedupe_material_codes(apps, schema_editor):
    """같은 코드가 둘 이상이면 등록 시각이 가장 빠른 첫 행만 두고 나머지 코드를 `{코드} ({옛 묶음 이름})`, 그래도 겹치면 `{코드} (2)`…로 바꾼다."""
    Material = apps.get_model("catalog", "Material")
    AuditEvent = apps.get_model("audit", "AuditEvent")
    # 같은 코드면 원료 등록 감사기록의 시각이 빠른 것을 남긴다(id는 무작위 UUID라 순서가 아니다). 기록 없는 원료는 뒤, 같으면 id 순
    reg = {}
    for rid, at in AuditEvent.objects.filter(action="material.registered").values_list("resource_id", "at"):
        reg[rid] = min(at.timestamp(), reg.get(rid, at.timestamp()))
    rows = sorted(Material.objects.select_related("collection"), key=lambda m: (m.id not in reg, reg.get(m.id, 0), str(m.id)))
    seen, taken, changed = set(), {m.code for m in rows}, []
    for m in rows:
        if m.code not in seen:
            seen.add(m.code)
            continue
        suffix, n = f" ({m.collection.name[:40]})", 1  # 이름은 40자까지만 — 결과가 항상 100자 안에 든다
        while True:
            new = m.code[: 100 - len(suffix)] + suffix  # 100자를 넘으면 코드 앞부분을 줄인다(개정본 스냅샷의 글자는 그대로)
            if new not in taken:
                break
            n += 1
            suffix = f" ({n})"
        taken.add(new)
        Material.objects.filter(id=m.id).update(code=new)
        AuditEvent.objects.create(actor=None, action="material.code_deduplicated", resource_type="material", resource_id=m.id,
                                  before_ref=m.code, after_ref=new, request_id="migration:t36", reason=REASON)
        changed.append(new)
    if changed:
        print(f"\n[T36] 원료 코드 {len(changed)}건 정리: {', '.join(changed)}")


def detach_legacy_formulations(apps, schema_editor):
    Formulation = apps.get_model("catalog", "Formulation")
    n = Formulation.objects.filter(collection__is_formulation_table=False).update(collection=None)
    if n:
        print(f"\n[T36] 표가 없는 옛 자료실 배합 {n}건: 읽기 전용으로 유지")


def drop_plain_collections(apps, schema_editor):
    Collection = apps.get_model("catalog", "Collection")
    Collection.objects.filter(is_formulation_table=False).delete()  # 가리키는 행이 남았으면 ProtectedError로 실패한다(조용히 넘기지 않음)
    if schema_editor.connection.vendor == "postgresql":
        schema_editor.execute("SET CONSTRAINTS ALL IMMEDIATE")  # 같은 트랜잭션에서 이어지는 ALTER 전에 지연된 FK 검사를 마친다


class Migration(migrations.Migration):
    dependencies = [
        ("catalog", "0007_result_table"),
        ("templates", "0002_lab_common"),
        ("assets", "0002_drop_collection"),
        ("audit", "0001_initial"),
        ("projects", "0003_formulation_format"),
    ]

    operations = [
        migrations.AlterField(
            model_name="formulation", name="collection",
            field=models.ForeignKey(null=True, on_delete=django.db.models.deletion.PROTECT, related_name="formulations", to="catalog.collection"),
        ),
        migrations.RunPython(dedupe_material_codes, migrations.RunPython.noop),
        migrations.RunPython(detach_legacy_formulations, migrations.RunPython.noop),
        migrations.RemoveConstraint(model_name="material", name="uniq_material_code"),
        migrations.RemoveField(model_name="material", name="collection"),
        migrations.AddConstraint(model_name="material", constraint=models.UniqueConstraint(fields=("code",), name="uniq_material_code")),
        migrations.RemoveField(model_name="sourcedocument", name="collection"),
        migrations.RunPython(drop_plain_collections, migrations.RunPython.noop),
        migrations.RemoveConstraint(model_name="collection", name="collection_scope_shape"),
        migrations.RemoveField(model_name="collection", name="scope"),
        migrations.RemoveField(model_name="collection", name="owner_user"),
        migrations.RemoveField(model_name="collection", name="is_formulation_table"),
        migrations.AlterField(
            model_name="collection", name="project",
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="+", to="projects.project"),
        ),
        migrations.RemoveConstraint(model_name="formulation", name="uniq_formulation_code"),  # RenameField는 제약의 열 이름을 따라가지 않아 다시 만든다
        migrations.RemoveConstraint(model_name="formulation", name="uniq_formulation_code_key"),
        migrations.RenameModel("Collection", "FormulationTable"),
        migrations.RenameField("Formulation", "collection", "table"),
        migrations.AddConstraint(model_name="formulation", constraint=models.UniqueConstraint(fields=("table", "code"), name="uniq_formulation_code")),
        migrations.AddConstraint(model_name="formulation", constraint=models.UniqueConstraint(fields=("table", "code_key"), name="uniq_formulation_code_key")),
    ]
