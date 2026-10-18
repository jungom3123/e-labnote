"""모듈 간 공통 계약 (구현 계획 §4)."""
from dataclasses import dataclass
from enum import Enum
from typing import Any, Optional
from uuid import UUID

JSONValue = Any


class SessionMode(str, Enum):
    WORKSPACE = "WORKSPACE"
    REVIEW_ONLY = "REVIEW_ONLY"


@dataclass(frozen=True)
class ActorContext:
    user_id: UUID
    session_id: str
    mode: SessionMode
    authz_epoch: int
    auth_event_id: Optional[UUID] = None


@dataclass(frozen=True)
class CommandMeta:
    request_id: str
    idempotency_key: str
    reason: Optional[str] = None


@dataclass(frozen=True)
class ResourceRef:
    resource_type: str
    resource_id: UUID


@dataclass(frozen=True)
class VersionRef:
    id: UUID
    version: int


@dataclass(frozen=True)
class NoteDraftView:
    note_id: UUID
    draft_version: int
    etag: str
    content: JSONValue


@dataclass(frozen=True)
class MutationResult:
    resource_id: UUID
    version: int
    replayed: bool


@dataclass(frozen=True)
class JobRef:
    job_id: UUID
    status: str


@dataclass(frozen=True)
class Page:
    items: list
    next_cursor: Optional[str] = None


@dataclass(frozen=True)
class LoginInput:
    login_name: str
    password: str
    client_ip: str = ""
    mode: str = ""  # 요청 모드(REVIEW_ONLY만 의미 있음)
