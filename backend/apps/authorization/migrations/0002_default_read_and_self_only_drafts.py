"""A-20·A-29: 기존 활성 사용자에게 기본 제출 노트 열람을 주고, 남의 초안 열람(ANY) grant를 제거한다."""
from django.db import migrations
from django.db.models import F


def forward(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    Grant = apps.get_model("authorization", "PermissionGrant")
    changed = set(Grant.objects.filter(action="notes.draft.read", ownership="ANY").values_list("user_id", flat=True))
    Grant.objects.filter(action="notes.draft.read", ownership="ANY").delete()
    for user_id in User.objects.filter(is_active=True).values_list("id", flat=True):
        _, created = Grant.objects.get_or_create(
            user_id=user_id, action="notes.read", scope_type="SYSTEM", scope_id=None, ownership="ANY"
        )
        if created:
            changed.add(user_id)
    User.objects.filter(id__in=changed).update(authz_epoch=F("authz_epoch") + 1)


class Migration(migrations.Migration):
    dependencies = [("authorization", "0001_initial"), ("accounts", "0001_initial")]

    operations = [migrations.RunPython(forward, migrations.RunPython.noop)]
