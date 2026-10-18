"""비공개 로컬 파일 저장소. 객체키는 서버가 만들고 원본 파일명은 경로에 쓰지 않는다.

ponytail: 단일 서버 로컬 디스크. 운영 스토리지(O-13) 결정 시 같은 함수 시그니처로 객체 저장소 구현을 추가한다.
"""
import hashlib
import os
from pathlib import Path

from django.conf import settings

CHUNK = 1024 * 1024


class TooLarge(Exception):
    pass


def _root() -> Path:
    root = Path(settings.ASSET_ROOT)
    root.mkdir(parents=True, exist_ok=True)
    return root


def path_of(key: str) -> Path:
    p = (_root() / key).resolve()
    if not p.is_relative_to(_root().resolve()):
        raise ValueError("storage key escapes root")
    return p


def _quarantine(upload_id) -> Path:
    return path_of(f"quarantine/{upload_id}")


def write_quarantine(upload_id, stream, limit: int) -> tuple:
    """바이트를 격리 영역에 쓰며 길이 제한을 즉시 적용한다. (길이, sha256)."""
    path = _quarantine(upload_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    digest, size = hashlib.sha256(), 0
    try:
        with open(path, "wb") as f:
            while chunk := stream.read(CHUNK):
                size += len(chunk)
                if size > limit:
                    raise TooLarge()
                digest.update(chunk)
                f.write(chunk)
    except TooLarge:
        path.unlink(missing_ok=True)
        raise
    return size, digest.hexdigest()


def promote(upload_id, sha256: str) -> str:
    """격리 파일을 내용 주소 객체로 확정한다. 이미 같은 내용이 있으면 덮어쓰지 않는다."""
    key = f"objects/{sha256[:2]}/{sha256}"
    target = path_of(key)
    target.parent.mkdir(parents=True, exist_ok=True)
    src = _quarantine(upload_id)
    if target.exists():
        src.unlink(missing_ok=True)
    else:
        os.replace(src, target)
        os.chmod(target, 0o444)
    return key


def write_derived(key: str, data: bytes) -> None:
    path = path_of(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def read_bytes(key: str) -> bytes:
    return path_of(key).read_bytes()


def open_stream(key: str):
    return open(path_of(key), "rb")
