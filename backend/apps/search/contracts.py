import datetime as dt
from dataclasses import dataclass
from typing import Optional
from uuid import UUID

from apps.core.contracts import Page


@dataclass(frozen=True)
class SearchQuery:
    q: str = ""
    project_id: Optional[UUID] = None
    author_id: Optional[UUID] = None
    state: Optional[str] = None
    kind: Optional[str] = None
    work_date_from: Optional[dt.date] = None
    work_date_to: Optional[dt.date] = None
    include_history: bool = False
    cursor: Optional[str] = None
    limit: int = 50


@dataclass(frozen=True)
class SearchPage(Page):
    total: int = 0  # 현재 권한으로 볼 수 있는 결과만 센다
