from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("catalog", "0002_formulation_numbering")]

    operations = [
        migrations.AddField(model_name="collection", name="table_columns", field=models.JSONField(default=list)),
        migrations.AddField(model_name="collection", name="table_unit", field=models.CharField(blank=True, max_length=4)),
    ]
