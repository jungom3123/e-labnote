from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("projects", "0002_seed_common_project")]

    operations = [
        migrations.AddField(
            model_name="project", name="formulation_format",
            field=models.CharField(blank=True, max_length=20, null=True),
        ),
    ]
