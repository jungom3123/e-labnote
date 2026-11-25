from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    """세부 업무는 반드시 있어야 한다(A-222). 채우는 이관(0002)과 트랜잭션을 나눈다(PostgreSQL)."""

    dependencies = [
        ('tickets', '0002_work_areas'),
    ]

    operations = [
        migrations.AlterField(
            model_name='ticket',
            name='work_area',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='tickets', to='tickets.workarea'),
        ),
    ]
