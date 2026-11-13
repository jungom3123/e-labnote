"""T36(A-89): 템플릿의 자료 묶음 소속을 없앤다(연구실 공통). 기본 템플릿은 연구실에 하나 — LAB 묶음의 것 중 id가 가장 작은 하나만
남기고 나머지(개인·프로젝트 묶음 포함)의 기본 지정은 내린다. 되돌릴 수 없다(백업 필수)."""
from django.db import migrations, models


def pick_default(apps, schema_editor):
    Template = apps.get_model("templates", "Template")
    keep = Template.objects.filter(is_default=True, collection__scope="LAB").order_by("id").values_list("id", flat=True).first()
    Template.objects.filter(is_default=True).exclude(id=keep).update(is_default=False)


class Migration(migrations.Migration):
    dependencies = [("templates", "0001_initial"), ("catalog", "0007_result_table")]

    operations = [
        migrations.RunPython(pick_default, migrations.RunPython.noop),
        migrations.RemoveConstraint(model_name="template", name="one_default_template"),
        migrations.RemoveField(model_name="template", name="collection"),
        migrations.AddConstraint(
            model_name="template",
            constraint=models.UniqueConstraint(condition=models.Q(("is_default", True)), fields=("is_default",), name="one_default_template"),
        ),
    ]
