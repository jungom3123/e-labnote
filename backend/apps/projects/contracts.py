from dataclasses import dataclass
from typing import Optional
from uuid import UUID


@dataclass(frozen=True)
class ProjectInput:
    code: str
    name: str
    folder_id: Optional[UUID] = None
    formulation_format: Optional[str] = None


@dataclass(frozen=True)
class LifecycleInput:
    target_status: str
    expected_version: int
    reason: str
