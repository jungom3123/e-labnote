import datetime as dt
from dataclasses import dataclass
from typing import Optional
from uuid import UUID

from apps.core.contracts import NoteDraftView


@dataclass(frozen=True)
class DraftCreateInput:
    project_id: UUID
    work_date: Optional[dt.date] = None  # 없으면 오늘(Asia/Seoul)
    template_version_id: Optional[UUID] = None


@dataclass(frozen=True)
class DraftSaveResult(NoteDraftView):
    replayed: bool = False
    warnings: tuple = ()


def etag_of(note_id, version: int) -> str:
    return f'"draft-{note_id}-{version}"'


@dataclass(frozen=True)
class SubmitInput:
    expected_draft_version: int
    reviewer_id: UUID
    auth_event_id: Optional[UUID]
    statement_version: str


# 의사표시 문구 버전. 문구를 바꾸면 새 버전을 추가하고 옛 버전은 서명 기록 해석용으로 남긴다.
STATEMENTS = {
    "submit-v1": "이 버전의 기록과 첨부를 확인하고 제출합니다.",
    "review-v1": "이 버전을 검토했습니다.",
}
