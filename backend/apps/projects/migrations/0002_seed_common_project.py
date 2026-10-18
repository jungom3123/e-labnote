from django.db import migrations


def seed(apps, schema_editor):
    Project = apps.get_model("projects", "Project")
    Project.objects.get_or_create(is_common=True, defaults={"code": "COMMON", "name": "공통 업무"})


class Migration(migrations.Migration):
    dependencies = [("projects", "0001_initial")]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
