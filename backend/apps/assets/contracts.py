from dataclasses import dataclass
from typing import Optional
from uuid import UUID


@dataclass(frozen=True)
class UploadInput:
    collection_id: UUID
    filename: str
    byte_size: int
    asset_id: Optional[UUID] = None  # 기존 원본의 새 버전
