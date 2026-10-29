"""기능 코드 카탈로그 (API 문서 §2). 미구현(P1) 기능 코드는 넣지 않는다."""
from uuid import UUID

from apps.core.contracts import ResourceRef

POLICY_VERSION = "2026-10-30.2"
SYSTEM = ResourceRef("system", UUID(int=0))

S, P, C = "SYSTEM", "PROJECT", "COLLECTION"

# action: (허용 scope_type, 소유 범위(SELF/ANY) 적용 여부, 화면 이름, 한 문장 설명, 화면 행 묶음)
CATALOG = {
    "users.manage": ({S}, False, "사용자 관리", "사용자 계정을 만들고 비활성화하며 암호 재설정 링크를 발급한다", "시스템 관리"),
    "permissions.manage": ({S, P}, False, "권한 지정", "이 범위에서 다른 사람의 역할·권한을 바꾼다", "프로젝트 관리"),
    "operations.view": ({S}, False, "운영 대시보드", "백업·복구 시험·작업 대기열 등 운영 상태를 본다", "시스템 관리"),
    "audit.read": ({S, P}, False, "감사기록 열람", "이 범위에서 누가 언제 무엇을 바꿨는지 감사기록을 본다", "시스템 관리"),
    "projects.create": ({S}, False, "프로젝트 생성", "새 프로젝트를 만들고 그 프로젝트의 관리 권한을 받는다", "프로젝트 관리"),
    "projects.manage": ({P}, False, "프로젝트 정보·종료·보관", "프로젝트 이름·상태를 바꾸고 종료하거나 보관한다", "프로젝트 관리"),
    "projects.members.manage": ({P}, False, "프로젝트 참여자 관리", "프로젝트 참여자 목록에 사람을 넣거나 뺀다", "프로젝트 관리"),
    "templates.manage": ({C}, False, "템플릿 관리", "자료 묶음의 노트 템플릿을 만들고 고친다", "자료 묶음"),
    "catalog.read": ({S, C}, False, "자료 열람", "자료 묶음의 템플릿·원료·로트·배합을 본다(원본 파일 제외)", "자료 묶음"),
    "catalog.manage": ({C}, False, "자료 등록·개정", "자료 묶음에 원료·로트·배합을 등록하고 개정한다", "자료 묶음"),
    "notes.read": ({S, P}, False, "제출 노트 열람", "제출된 노트와 그 이력을 본다", "노트"),
    "notes.draft.read": ({P}, True, "초안 열람(본인)", "자기 초안을 본다. 남의 초안은 줄 수 없다", "노트"),
    "notes.create": ({P}, False, "노트 작성", "이 프로젝트에 새 노트를 만든다", "노트"),
    "notes.edit": ({P}, True, "작업 초안 수정", "작업 중인 초안의 내용을 고친다", "노트"),
    "notes.submit": ({P}, True, "제출", "작성한 초안을 검토받도록 제출한다", "노트"),
    "notes.amend": ({P}, False, "새 정정 초안 작성", "제출된 노트를 고치는 새 정정 초안을 만든다", "노트"),
    "notes.archive": ({P}, False, "노트 보관·초안 폐기 표시", "노트를 보관하거나 초안에 폐기 표시를 한다", "노트"),
    "notes.review": ({P}, False, "검토·승인·반려", "제출된 노트를 검토하고 승인하거나 반려한다", "검토·의견"),
    "comments.write": ({P}, False, "의견 작성", "노트에 의견을 남기고 자기 의견을 고치거나 철회한다", "검토·의견"),
    "assets.upload": ({C, P}, False, "원본 업로드", "원본 파일을 올려 보존한다", "자료 묶음"),
    "assets.read": ({C}, False, "허용된 원본·미리보기 열람", "자료 묶음의 원본 정보와 미리보기를 본다", "자료 묶음"),
    "assets.download": ({C}, False, "원본 다운로드", "자료 묶음의 원본 파일을 내려받는다", "자료 묶음"),
    "assets.copy_out": ({C}, False, "선택 자료를 대상 프로젝트에 공개", "원본에서 고른 표·자료를 대상 프로젝트 노트에 공개한다", "자료 묶음"),
    "exports.create": ({P}, False, "허용 범위 내보내기", "이 프로젝트에서 볼 수 있는 기록을 파일로 내보낸다", "내보내기"),
    "exports.archive_all": ({S}, False, "제한 자료 포함 보존용 내보내기", "제한 자료까지 포함한 전체 보존용 묶음을 내보낸다", "내보내기"),
}

# 남의 초안 열람(ANY)은 부여하지 않는다(A-29). 담당 인계는 responsible_user로 처리한다(A-30).
SELF_ONLY = {"notes.draft.read"}

# Author 작성 계열과 Approver 검토는 같은 프로젝트에서 한 사람에게 함께 주지 않는다(A-28, A-31, D-24).
WRITE_ACTIONS = {"notes.create", "notes.edit", "notes.submit", "notes.amend"}
