# 구버전 DB를 0004_roles로 이관한 뒤 역할 저장 구조를 확인한다 (T28, A-49·D-26). `manage.py shell -c "$(cat roles_check.py)"`. 실패하면 예외로 종료 코드가 0이 아니다.
from apps.accounts.models import User
from apps.authorization.models import PermissionGrant, Role, RoleAssignment

assert Role.objects.count() == 4, f"역할이 4개가 아니다: {sorted(Role.objects.values_list('name', flat=True))}"
active = list(User.objects.filter(is_active=True))
assert active, "활성 사용자가 없다"
for u in active:
    assert RoleAssignment.objects.filter(user=u, role_id="DEFAULT_USER", scope_id=None).exists(), f"기본 사용자 역할 없음 {u.login_name}"
left = PermissionGrant.objects.filter(action__in=["notes.read", "catalog.read"], scope_type="SYSTEM", effect="ALLOW").count()
assert left == 0, f"기본 열람 SYSTEM ALLOW 행이 남았다: {left}건"
reviewer = User.objects.get(login_name="drill-reviewer")
assert PermissionGrant.objects.filter(user=reviewer, action="notes.review", scope_type="PROJECT", effect="ALLOW").exists(), "검토자의 프로젝트 notes.review ALLOW 행이 사라졌다"
retired = User.objects.get(login_name="drill-retired")
assert not retired.is_active and not RoleAssignment.objects.filter(user=retired).exists(), "비활성 사용자에게 역할이 지정됐다"
print(f"PASS: 역할 {Role.objects.count()}개, 활성 사용자 {len(active)}명 기본 사용자 역할, 기존 Custom 행 유지")
