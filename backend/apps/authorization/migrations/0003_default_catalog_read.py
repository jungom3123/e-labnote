"""A-48: 기존 활성 사용자에게 모든 자료 묶음 열람(catalog.read, SYSTEM)을 기본으로 준다."""
from django.db import migrations
from django.db.models import F


def forward(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    Grant = apps.get_model("authorization", "PermissionGrant")
    changed = set()
    for user_id in User.objects.filter(is_active=True).values_list("id", flat=True):
        _, created = Grant.objects.get_or_create(
            user_id=user_id, action="catalog.read", scope_type="SYSTEM", scope_id=None, ownership="ANY"
        )
        if created:
            changed.add(user_id)
    User.objects.filter(id__in=changed).update(authz_epoch=F("authz_epoch") + 1)


class Migration(migrations.Migration):
    dependencies = [("authorization", "0002_default_read_and_self_only_drafts"), ("accounts", "0001_initial")]

    operations = [migrations.RunPython(forward, migrations.RunPython.noop)]
