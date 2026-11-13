from dataclasses import dataclass
from typing import Optional
from uuid import UUID


@dataclass(frozen=True)
class UploadInput:
    filename: str
    byte_size: int
    asset_id: Optional[UUID] = None  # 기존 원본의 새 버전(이 경우 for_experiment는 무시하고 원본의 값을 쓴다)
    for_experiment: bool = False  # 새 원본이 실험 첨부인가(제출된 실험에 붙기 전까지 올린 사람만 본다)
