"""T35: 기능 코드 grant를 역할 3개(role.author/approver/manager)로 옮기고 나머지 grant를 지운다. 되돌릴 수 없다(백업 필수)."""
from django.db import migrations
from django.db.models import F

ROLES = ("role.author", "role.approver", "role.manager")


def forward(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    Project = apps.get_model("projects", "Project")
    Grant = apps.get_model("authorization", "PermissionGrant")

    def give(user_id, action, scope_type, scope_id=None):
        Grant.objects.get_or_create(user_id=user_id, action=action, scope_type=scope_type, scope_id=scope_id, ownership="ANY")

    for uid, pid in list(Grant.objects.filter(action="notes.create", scope_type="PROJECT").values_list("user_id", "scope_id")):
        give(uid, "role.author", "PROJECT", pid)
    for uid in list(Grant.objects.filter(action="notes.review").values_list("user_id", flat=True)):
        give(uid, "role.approver", "SYSTEM")
    users = set(Grant.objects.filter(action="users.manage", scope_type="SYSTEM").values_list("user_id", flat=True))
    perms = set(Grant.objects.filter(action="permissions.manage", scope_type="SYSTEM").values_list("user_id", flat=True))
    for uid in users & perms:
        give(uid, "role.manager", "SYSTEM")
    for pid, uid in list(Project.objects.exclude(created_by=None).values_list("id", "created_by_id")):
        give(uid, "role.author", "PROJECT", pid)
    Grant.objects.exclude(action__in=ROLES).delete()
    User.objects.update(authz_epoch=F("authz_epoch") + 1)


class Migration(migrations.Migration):
    dependencies = [
        ("authorization", "0003_default_catalog_read"),
        ("accounts", "0001_initial"),
        ("projects", "0003_formulation_format"),
    ]

    operations = [migrations.RunPython(forward, migrations.RunPython.noop)]
