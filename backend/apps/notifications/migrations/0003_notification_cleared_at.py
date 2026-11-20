from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('notifications', '0002_notification_preference'),
    ]

    operations = [
        migrations.AddField(
            model_name='notification',
            name='cleared_at',
            field=models.DateTimeField(null=True),
        ),
    ]
