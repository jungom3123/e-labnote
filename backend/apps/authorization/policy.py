"""기능 코드 카탈로그 (API 문서 §2). 미구현(P1) 기능 코드는 넣지 않는다."""
from uuid import UUID

from apps.core.contracts import ResourceRef

POLICY_VERSION = "2026-10-30.1"
SYSTEM = ResourceRef("system", UUID(int=0))

S, P, C = "SYSTEM", "PROJECT", "COLLECTION"

# action: (허용 scope_type, 소유 범위(SELF/ANY) 적용 여부, 화면 이름)
CATALOG = {
    "users.manage": ({S}, False, "사용자 관리"),
    "permissions.manage": ({S, P}, False, "권한 지정"),
    "operations.view": ({S}, False, "운영 대시보드"),
    "audit.read": ({S, P}, False, "감사기록 열람"),
    "projects.create": ({S}, False, "프로젝트 생성"),
    "projects.manage": ({P}, False, "프로젝트 정보·종료·보관"),
    "projects.members.manage": ({P}, False, "프로젝트 참여자 관리"),
    "templates.manage": ({C}, False, "템플릿 관리"),
    "catalog.read": ({S, C}, False, "자료 열람"),
    "catalog.manage": ({C}, False, "자료 등록·개정"),
    "notes.read": ({S, P}, False, "제출 노트 열람"),
    "notes.draft.read": ({P}, True, "초안 열람"),
    "notes.create": ({P}, False, "노트 작성"),
    "notes.edit": ({P}, True, "작업 초안 수정"),
    "notes.submit": ({P}, True, "제출"),
    "notes.amend": ({P}, False, "새 정정 초안 작성"),
    "notes.archive": ({P}, False, "노트 보관·초안 폐기 표시"),
    "notes.review": ({P}, False, "검토·승인·반려"),
    "comments.write": ({P}, False, "의견 작성"),
    "assets.upload": ({C, P}, False, "원본 업로드"),
    "assets.read": ({C}, False, "허용된 원본·미리보기 열람"),
    "assets.download": ({C}, False, "원본 다운로드"),
    "assets.copy_out": ({C}, False, "선택 자료를 대상 프로젝트에 공개"),
    "exports.create": ({P}, False, "허용 범위 내보내기"),
    "exports.archive_all": ({S}, False, "제한 자료 포함 보존용 내보내기"),
}

# 최초 관리자(createsuperuser) 기본 체크. exports.archive_all은 별도 명시 부여.
BOOTSTRAP_ADMIN = ["users.manage", "permissions.manage", "operations.view", "audit.read", "projects.create"]

# 로그인 사용자 기본 묶음(A-20, A-48): 모든 프로젝트의 제출 노트 열람 + 모든 자료 묶음 열람(원본 파일 제외).
# 관리자가 인원별로 회수할 수 있다. 수정(catalog.manage·templates.manage)과 원본(assets.*)은 묶음별 grant가 따로 필요하다.
DEFAULT_USER = [("notes.read", "SYSTEM"), ("catalog.read", "SYSTEM")]

# 남의 초안 열람(ANY)은 부여하지 않는다(A-29). 담당 인계는 responsible_user로 처리한다(A-30).
SELF_ONLY = {"notes.draft.read"}

# Author 작성 계열과 Approver 검토는 같은 프로젝트에서 한 사람에게 함께 주지 않는다(A-28, A-31, D-24).
WRITE_ACTIONS = {"notes.create", "notes.edit", "notes.submit", "notes.amend"}

# 역할 묶음(A-31). Author·Approver는 프로젝트 범위, Manager는 시스템 범위. 묶음은 체크박스를 채우는 편의일 뿐이다.
ROLE_PRESETS = {
    "AUTHOR": {"label": "Author", "scope": "PROJECT", "grants": [
        ("notes.read", "ANY"), ("notes.create", "ANY"), ("notes.draft.read", "SELF"), ("notes.edit", "SELF"),
        ("notes.submit", "SELF"), ("notes.amend", "ANY"), ("comments.write", "ANY"),
    ]},
    "APPROVER": {"label": "Approver", "scope": "PROJECT", "grants": [
        ("notes.read", "ANY"), ("notes.review", "ANY"), ("comments.write", "ANY"),
    ]},
    "MANAGER": {"label": "Manager", "scope": "SYSTEM", "grants": [(a, "ANY") for a in BOOTSTRAP_ADMIN]},
}
