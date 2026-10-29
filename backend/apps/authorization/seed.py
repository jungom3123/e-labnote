"""시작 역할(A-20·A-31·A-48). 시험 준비(conftest)가 쓴다. 이관 0004_roles는 같은 값을 자기 파일에 고정해 둔다.
이관 뒤 역할은 DB가 원본이다."""

_MANAGER = ["users.manage", "permissions.manage", "operations.view", "audit.read", "projects.create"]

# Author·Approver는 프로젝트 범위, Manager·기본 사용자는 시스템 범위. exports.archive_all은 별도 명시 부여.
SEED_ROLES = {
    "AUTHOR": {"label": "Author", "scope_type": "PROJECT", "grants": [
        ("notes.read", "ANY"), ("notes.create", "ANY"), ("notes.draft.read", "SELF"), ("notes.edit", "SELF"),
        ("notes.submit", "SELF"), ("notes.amend", "ANY"), ("comments.write", "ANY"),
    ]},
    "APPROVER": {"label": "Approver", "scope_type": "PROJECT", "grants": [
        ("notes.read", "ANY"), ("notes.review", "ANY"), ("comments.write", "ANY"),
    ]},
    "MANAGER": {"label": "Manager", "scope_type": "SYSTEM", "grants": [(a, "ANY") for a in _MANAGER]},
    # 로그인 사용자 기본 묶음: 모든 제출 노트 열람 + 모든 자료 묶음 열람(원본 파일 제외). 회수는 DENY 행.
    "DEFAULT_USER": {"label": "기본 사용자", "scope_type": "SYSTEM", "grants": [
        ("notes.read", "ANY"), ("catalog.read", "ANY"),
    ]},
}


def seed_roles(Role, RoleGrant) -> None:
    # 계약: 0004의 과거 모델에는 name·label·scope_type·action·ownership만 있으므로 이 필드만 쓴다.
    """없는 역할·권한 줄만 만든다(멱등). 이미 있는 역할은 손대지 않는다."""
    for name, spec in SEED_ROLES.items():
        role, created = Role.objects.get_or_create(
            name=name, defaults={"label": spec["label"], "scope_type": spec["scope_type"]}
        )
        if created:
            for action, own in spec["grants"]:
                RoleGrant.objects.create(role=role, action=action, ownership=own)
