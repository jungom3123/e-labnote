# 되돌리기는 TEXT 항목이 생기기 전까지만 안전하다(옛 CHECK는 TEXT를 허용하지 않는다). 출시 뒤에는 되돌리지 않는다.
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('measurements', '0001_initial'),
    ]

    operations = [
        migrations.RemoveConstraint(model_name='measurementitem', name='measurement_item_kind'),
        migrations.AddConstraint(
            model_name='measurementitem',
            constraint=models.CheckConstraint(condition=models.Q(('kind__in', ['NUMBER', 'GRADE', 'TEXT'])), name='measurement_item_kind'),
        ),
    ]
