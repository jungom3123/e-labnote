"""기능 코드 카탈로그 (API 문서 §2). 미구현(P1) 기능 코드는 넣지 않는다."""
from uuid import UUID

from apps.core.contracts import ResourceRef

POLICY_VERSION = "2026-10-19.1"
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
    "catalog.read": ({C}, False, "자료 열람"),
    "catalog.manage": ({C}, False, "자료 등록·개정"),
    "notes.read": ({P}, False, "노트 열람"),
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
