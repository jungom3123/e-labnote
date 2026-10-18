from dataclasses import dataclass
from typing import Optional
from uuid import UUID


@dataclass(frozen=True)
class CommentInput:
    text: str
    target_revision_id: Optional[UUID] = None
