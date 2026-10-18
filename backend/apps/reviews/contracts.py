from dataclasses import dataclass
from typing import Optional
from uuid import UUID


@dataclass(frozen=True)
class ReviewDecisionInput:
    expected_review_version: int
    target_revision_id: UUID
    decision: str  # APPROVE/RETURN
    reason: str = ""
    auth_event_id: Optional[UUID] = None
