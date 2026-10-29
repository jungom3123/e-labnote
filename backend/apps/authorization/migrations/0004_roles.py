"""역할을 DB에 저장하고 기본 묶음을 역할 지정으로 옮긴다(설계 §4.4).

A-20·A-48: 기본 사용자 묶음(notes.read·catalog.read, SYSTEM)은 DEFAULT_USER 역할 지정으로 바꾸고,
관리자가 회수했던 기능은 DENY 행으로 회수 상태를 보존한다. 나머지 행은 ALLOW로 남기고 역할로 되돌리는
추측은 하지 않는다(A-47: 생성자 자동 부여와 의도한 지정을 구분할 수 없음, A-49). 되돌리기는 지원하지 않는다.
"""
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models
from django.db.models import F

DEFAULT_ACTIONS = ("notes.read", "catalog.read")


def forward(apps, schema_editor):
    from apps.authorization.seed import seed_roles

    User = apps.get_model("accounts", "User")
    Grant = apps.get_model("authorization", "PermissionGrant")
    Role = apps.get_model("authorization", "Role")
    seed_roles(Role, apps.get_model("authorization", "RoleGrant"))
    Assignment = apps.get_model("authorization", "RoleAssignment")
    users = list(User.objects.filter(is_active=True).values_list("id", flat=True))
    for user_id in users:
        Assignment.objects.get_or_create(user_id=user_id, role_id="DEFAULT_USER", scope_id=None)
        for action in DEFAULT_ACTIONS:
            rows = Grant.objects.filter(
                user_id=user_id, action=action, scope_type="SYSTEM", scope_id=None, ownership="ANY", effect="ALLOW"
            )
            if not rows.delete()[0]:  # 회수돼 있던 기능은 역할이 다시 주지 않도록 막는다
                Grant.objects.get_or_create(
                    user_id=user_id, action=action, scope_type="SYSTEM", scope_id=None, ownership="ANY", effect="DENY"
                )
    User.objects.filter(id__in=users).update(authz_epoch=F("authz_epoch") + 1)


class Migration(migrations.Migration):

    dependencies = [
        ('authorization', '0003_default_catalog_read'),
        ('accounts', '0001_initial'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='Role',
            fields=[
                ('name', models.CharField(max_length=32, primary_key=True, serialize=False)),
                ('label', models.CharField(max_length=64)),
                ('scope_type', models.CharField(max_length=16)),
                ('version', models.IntegerField(default=1)),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
        ),
        migrations.CreateModel(
            name='RoleAssignment',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('scope_id', models.UUIDField(null=True)),
            ],
        ),
        migrations.CreateModel(
            name='RoleGrant',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('action', models.CharField(max_length=64)),
                ('ownership', models.CharField(default='ANY', max_length=8)),
            ],
        ),
        migrations.RemoveConstraint(
            model_name='permissiongrant',
            name='uniq_grant',
        ),
        migrations.AddField(
            model_name='permissiongrant',
            name='effect',
            field=models.CharField(default='ALLOW', max_length=8),
        ),
        migrations.AddConstraint(
            model_name='permissiongrant',
            constraint=models.UniqueConstraint(fields=('user', 'action', 'scope_type', 'scope_id', 'ownership', 'effect'), name='uniq_grant'),
        ),
        migrations.AddConstraint(
            model_name='permissiongrant',
            constraint=models.CheckConstraint(condition=models.Q(('effect__in', ['ALLOW', 'DENY'])), name='grant_effect'),
        ),
        migrations.AddField(
            model_name='roleassignment',
            name='role',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to='authorization.role'),
        ),
        migrations.AddField(
            model_name='roleassignment',
            name='user',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='role_assignments', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='rolegrant',
            name='role',
            field=models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='grants', to='authorization.role'),
        ),
        migrations.AddConstraint(
            model_name='roleassignment',
            constraint=models.UniqueConstraint(fields=('user', 'role', 'scope_id'), name='uniq_role_assignment'),
        ),
        migrations.AddConstraint(
            model_name='roleassignment',
            constraint=models.UniqueConstraint(condition=models.Q(('scope_id__isnull', True)), fields=('user', 'role'), name='uniq_role_assignment_system'),
        ),
        migrations.AddConstraint(
            model_name='rolegrant',
            constraint=models.UniqueConstraint(fields=('role', 'action'), name='uniq_role_grant'),
        ),
        migrations.RunPython(forward, migrations.RunPython.noop),
    ]
