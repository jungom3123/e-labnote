"""T36(A-89): grant 범위에서 COLLECTION을 뺀다(행은 T35 0004에서 이미 0건이지만 남았으면 지운다). 정책 버전이 바뀌므로 판정 캐시를 무효화한다."""
from django.db import migrations, models
from django.db.models import F


def forward(apps, schema_editor):
    apps.get_model("authorization", "PermissionGrant").objects.filter(scope_type="COLLECTION").delete()
    apps.get_model("accounts", "User").objects.update(authz_epoch=F("authz_epoch") + 1)


class Migration(migrations.Migration):
    dependencies = [("authorization", "0004_roles"), ("accounts", "0001_initial")]

    operations = [
        migrations.RunPython(forward, migrations.RunPython.noop),
        migrations.RemoveConstraint(model_name="permissiongrant", name="grant_scope_shape"),
        migrations.AddConstraint(
            model_name="permissiongrant",
            constraint=models.CheckConstraint(
                condition=models.Q(scope_type="SYSTEM", scope_id__isnull=True) | models.Q(scope_type="PROJECT", scope_id__isnull=False),
                name="grant_scope_shape"),
        ),
    ]
