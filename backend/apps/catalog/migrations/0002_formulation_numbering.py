"""T22: 프로젝트 배합표 표시, 공백 무시 번호 키, 표 순서."""
from django.db import migrations, models
from django.db.models import Q


def fill(apps, schema_editor):
    Formulation = apps.get_model("catalog", "Formulation")
    seq = {}
    for f in Formulation.objects.order_by("collection_id", "code"):
        seq[f.collection_id] = seq.get(f.collection_id, 0) + 1
        f.code_key = "".join(f.code.split())
        f.seq = seq[f.collection_id]
        f.save(update_fields=["code_key", "seq"])


class Migration(migrations.Migration):
    dependencies = [("catalog", "0001_initial"), ("projects", "0003_formulation_format")]

    operations = [
        migrations.AddField(model_name="collection", name="is_formulation_table", field=models.BooleanField(default=False)),
        migrations.AddConstraint(
            model_name="collection",
            constraint=models.UniqueConstraint(fields=["project"], condition=Q(is_formulation_table=True), name="one_formulation_table"),
        ),
        migrations.AddField(model_name="formulation", name="code_key", field=models.CharField(default="", max_length=100), preserve_default=False),
        migrations.AddField(model_name="formulation", name="seq", field=models.IntegerField(default=0)),
        migrations.RunPython(fill, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name="formulation",
            constraint=models.UniqueConstraint(fields=["collection", "code_key"], name="uniq_formulation_code_key"),
        ),
    ]
