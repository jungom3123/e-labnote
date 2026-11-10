"""T35: 기능 코드 grant를 역할 3개(role.author/approver/manager)로 옮기고 나머지 grant를 지운다. 되돌릴 수 없다(백업 필수)."""
from django.db import migrations
from django.db.models import F

ROLES = ("role.author", "role.approver", "role.manager")


def forward(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    Grant = apps.get_model("authorization", "PermissionGrant")

    def give(user_id, action, scope_type, scope_id=None):
        Grant.objects.get_or_create(user_id=user_id, action=action, scope_type=scope_type, scope_id=scope_id, ownership="ANY")

    # Author와 Approver는 배타: 검토 권한이 있던 사람은 Approver, 나머지(권한 없는 계정 포함)는 Author.
    approvers = set(Grant.objects.filter(action__in=("notes.review", "role.approver")).values_list("user_id", flat=True))  # role.approver: 재실행 대비
    for uid in User.objects.values_list("id", flat=True):
        if uid not in approvers:
            Grant.objects.filter(user_id=uid, action="role.author", scope_type="PROJECT").delete()  # 옛 0004 잔재
        give(uid, "role.approver" if uid in approvers else "role.author", "SYSTEM")
    users = set(Grant.objects.filter(action="users.manage", scope_type="SYSTEM").values_list("user_id", flat=True))
    perms = set(Grant.objects.filter(action="permissions.manage", scope_type="SYSTEM").values_list("user_id", flat=True))
    for uid in users & perms:
        give(uid, "role.manager", "SYSTEM")
    Grant.objects.exclude(action__in=ROLES).delete()
    User.objects.update(authz_epoch=F("authz_epoch") + 1)


class Migration(migrations.Migration):
    dependencies = [
        ("authorization", "0003_default_catalog_read"),
        ("accounts", "0001_initial"),
        ("projects", "0003_formulation_format"),
    ]

    operations = [migrations.RunPython(forward, migrations.RunPython.noop)]
