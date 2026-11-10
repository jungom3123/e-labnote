# 되돌리기(reverse)는 T31 데이터가 생기기 전까지만 안전하다: 0007을 되돌리면 Sample.is_table·Experiment 결과 열은 사라지고,
# 결과 표가 넣은 글자·기호 값(MEASURED + decimal NULL)은 옛 CHECK에 걸려 실패한다. 출시 뒤에는 되돌리지 않고 백업으로 복구한다.
import importlib

import django.db.models.deletion
from django.db import migrations, models


def backfill(apps, schema_editor):
    """item NULL인 결과(T28~T31 사이 옛 끝점으로 들어온 것)를 0004와 같은 규칙으로 항목에 연결한다. 멱등."""
    importlib.import_module("apps.catalog.migrations.0004_measurement_item_fk").link_metric_names(apps, schema_editor)
    if schema_editor is not None and schema_editor.connection.vendor == "postgresql":
        schema_editor.execute("SET CONSTRAINTS ALL IMMEDIATE")  # 같은 트랜잭션에서 NOT NULL로 바꾸기 전에 지연된 FK 검사를 마친다


class Migration(migrations.Migration):

    dependencies = [
        ('catalog', '0006_experiment_page'),
        ('measurements', '0002_item_kind_text'),
    ]

    operations = [
        migrations.AddField(
            model_name='experiment',
            name='measurement_template_version',
            field=models.ForeignKey(null=True, on_delete=django.db.models.deletion.PROTECT, related_name='+', to='measurements.measurementtemplateversion'),
        ),
        migrations.AddField(model_name='experiment', name='extra_item_ids', field=models.JSONField(default=list)),
        migrations.AddField(model_name='sample', name='is_table', field=models.BooleanField(default=False)),
        migrations.RunPython(backfill, migrations.RunPython.noop),
        migrations.AlterField(
            model_name='measurementresult',
            name='item',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='results', to='measurements.measurementitem'),
        ),
        migrations.RemoveConstraint(model_name='measurementresult', name='measurement_value_status'),
        migrations.AddConstraint(
            model_name='measurementresult',
            constraint=models.CheckConstraint(
                condition=models.Q(models.Q(('value_status', 'MEASURED'), _negated=True), models.Q(('value_text', ''), _negated=True), _connector='OR')
                & models.Q(models.Q(('value_status__in', ['NOT_MEASURED', 'INVALID']), _negated=True), ('value_decimal__isnull', True), _connector='OR'),
                name='measurement_value_status'),
        ),
    ]
