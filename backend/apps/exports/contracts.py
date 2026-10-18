from dataclasses import dataclass
from uuid import UUID


@dataclass(frozen=True)
class ExportInput:
    scope_type: str  # NOTE/PROJECT
    scope_id: UUID
    include_attachments: bool = False
    include_history: bool = False
    mode: str = "GENERAL"
