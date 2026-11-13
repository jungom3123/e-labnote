"""T36(A-89): 원본의 자료 묶음 소속을 없앤다. '실험 첨부' 묶음(LAB)이 하던 제출 전 숨김 표시는 Asset.for_experiment가 대신한다(A-77).
UploadSession에도 같은 표시를 둔다(업로드가 끝나 Asset이 만들어질 때 쓴다). 되돌릴 수 없다(백업 필수)."""
from django.db import migrations, models


def mark_experiment_assets(apps, schema_editor):
    Asset = apps.get_model("assets", "Asset")
    UploadSession = apps.get_model("assets", "UploadSession")
    Asset.objects.filter(collection__scope="LAB", collection__name="실험 첨부").update(for_experiment=True)
    UploadSession.objects.filter(collection__scope="LAB", collection__name="실험 첨부").update(for_experiment=True)


class Migration(migrations.Migration):
    dependencies = [("assets", "0001_initial"), ("catalog", "0007_result_table")]

    operations = [
        migrations.AddField(model_name="asset", name="for_experiment", field=models.BooleanField(default=False)),
        migrations.AddField(model_name="uploadsession", name="for_experiment", field=models.BooleanField(default=False)),
        migrations.RunPython(mark_experiment_assets, migrations.RunPython.noop),
        migrations.RemoveField(model_name="asset", name="collection"),
        migrations.RemoveField(model_name="uploadsession", name="collection"),
    ]
