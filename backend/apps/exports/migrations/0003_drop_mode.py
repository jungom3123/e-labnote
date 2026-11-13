from django.db import migrations


class Migration(migrations.Migration):
    """T36: ExportJob.mode 삭제(A-89). 되돌리면 기본값 GENERAL로 되살아난다."""

    dependencies = [("exports", "0002_export_project_null")]
    operations = [migrations.RemoveField(model_name="exportjob", name="mode")]
