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
