from django.db import migrations


class Migration(migrations.Migration):
    """T36: 색인의 collection_id 삭제(파생 데이터)."""

    dependencies = [("search", "0001_initial")]
    operations = [migrations.RemoveField(model_name="searchdocument", name="collection_id")]
