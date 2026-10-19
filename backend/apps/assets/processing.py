"""검사·추출 작업 처리기. 같은 버전을 다시 처리해도 결과가 중복되지 않는다."""
import errno
import io
import os
import subprocess
import zipfile
from xml.etree import ElementTree

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.assets import storage
from apps.assets.models import AssetScan, AssetVersion, ExtractionArtifact
from apps.jobs.services import enqueue

# 업로드 허용 확장자 → 형식. 원본 보관 허용과 추출 지원은 별도 목록이다.
ALLOWED = {".pdf": "pdf", ".docx": "docx", ".xlsx": "xlsx", ".csv": "csv", ".txt": "txt", ".png": "png", ".jpg": "jpeg", ".jpeg": "jpeg"}
EXTRACTABLE = {"pdf", "docx", "txt", "csv"}
EXTRACTOR_ID, EXTRACTOR_VERSION = "text-basic", "1"
TEXT_KINDS = {"txt", "csv"}


class Rejected(Exception):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


def detect(data: bytes) -> str:
    if data.startswith(b"%PDF-"):
        return "pdf"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if data.startswith(b"PK\x03\x04"):
        try:
            names = set(zipfile.ZipFile(io.BytesIO(data)).namelist())
        except zipfile.BadZipFile:
            return "unknown"
        if "word/document.xml" in names:
            return "docx"
        if "xl/workbook.xml" in names:
            return "xlsx"
        return "zip"
    head = data[:65536]
    if b"\0" not in head:
        for enc in ("utf-8", "cp949"):
            try:
                head.decode(enc)
                return "text"
            except UnicodeDecodeError as e:
                if e.start > len(head) - 4:  # 잘린 다중바이트 문자
                    return "text"
    return "unknown"


def _check_archive(data: bytes) -> None:
    total = 0
    for info in zipfile.ZipFile(io.BytesIO(data)).infolist():
        name = info.filename.replace("\\", "/")
        if name.startswith("/") or ".." in name.split("/") or ":" in name.split("/")[0]:
            raise Rejected("ARCHIVE_PATH")
        if name.lower().endswith("vbaproject.bin"):
            raise Rejected("MACRO_PRESENT")
        total += info.file_size
        if total > settings.ASSET_MAX_UNZIPPED_BYTES or (info.file_size > 1_000_000 and info.file_size > 200 * max(info.compress_size, 1)):
            raise Rejected("ARCHIVE_TOO_LARGE")


# 검사기별 '위협 발견' 종료 코드. 나머지는 0 = 정상, 그 밖 = 검사 오류(FAILED). 기본은 ClamAV 규칙(1).
INFECTED_EXIT = {"mpcmdrun.exe": 2}  # Microsoft Defender: 0 위협 없음, 2 위협 발견


def _external_scan(path) -> tuple:
    cmd = settings.ASSET_SCAN_COMMAND
    if not cmd:
        return "CLEAN", "structural-v1", ""
    exe = os.path.basename(cmd[0]).lower()
    engine = f"external:{exe}"[:50]
    # {file}이 있으면 그 자리에, 없으면 맨 뒤에 파일 경로를 넣는다
    args = [str(path) if a == "{file}" else a for a in cmd] if "{file}" in cmd else [*cmd, str(path)]
    try:
        r = subprocess.run(args, capture_output=True, timeout=300)
    except (OSError, subprocess.TimeoutExpired):
        return "FAILED", engine, "SCANNER_ERROR"
    if r.returncode == 0:
        return "CLEAN", engine, ""
    if r.returncode == INFECTED_EXIT.get(exe, 1):
        return "QUARANTINED", engine, "MALWARE_DETECTED"
    return "FAILED", engine, "SCANNER_ERROR"


# 서버 PC 실시간 백신이 원본을 지우거나(파일 없음) 열기를 막은 경우. 재시도해도 돌아오지 않으므로 격리로 확정한다.
# 실측(Windows 10, Defender, EICAR): 파일은 남아 있는데 열면 OSError errno 22(EINVAL, winerror 없음), 뒤이어 삭제.
AV_WINERRORS = {225, 226}  # ERROR_VIRUS_INFECTED, ERROR_VIRUS_DELETED
REMOVED_BY_ANTIVIRUS = "REMOVED_BY_ANTIVIRUS"


def _blocked_by_antivirus(e: OSError) -> bool:
    return isinstance(e, FileNotFoundError) or e.errno == errno.EINVAL or getattr(e, "winerror", None) in AV_WINERRORS


def scan_version(version_id) -> None:
    scan = AssetScan.objects.select_related("asset_version").get(asset_version_id=version_id)
    if scan.state != "PENDING":
        return  # 이미 처리됨(재시도·중복 작업)
    v: AssetVersion = scan.asset_version
    try:
        data = storage.read_bytes(v.storage_key)
    except OSError as e:
        if not _blocked_by_antivirus(e):
            raise  # 권한·잠금 같은 일시 오류는 작업 재시도
        AssetScan.objects.filter(pk=scan.pk, state="PENDING").update(
            state="QUARANTINED", engine="os-antivirus", error_code=REMOVED_BY_ANTIVIRUS, scanned_at=timezone.now())
        return
    detected = detect(data)
    expected = "text" if v.declared_type in TEXT_KINDS else v.declared_type
    try:
        if detected != expected:
            raise Rejected("TYPE_MISMATCH")
        if detected in ("docx", "xlsx"):
            _check_archive(data)
        state, engine, code = _external_scan(storage.path_of(v.storage_key))
    except Rejected as r:
        state, engine, code = "QUARANTINED", "structural-v1", r.code
    with transaction.atomic():
        AssetScan.objects.filter(pk=scan.pk, state="PENDING").update(
            state=state, detected_type=detected, engine=engine, error_code=code, scanned_at=timezone.now()
        )
        if state == "CLEAN":
            if v.declared_type in EXTRACTABLE:
                enqueue("asset.extract", {"version_id": str(v.id)}, unique_key=f"extract:{v.id}:{EXTRACTOR_ID}:{EXTRACTOR_VERSION}")
            else:
                _save_artifact(v, "UNSUPPORTED")


def _save_artifact(v, status, key="", error=""):
    try:
        with transaction.atomic():
            ExtractionArtifact.objects.create(
                asset_version=v, extractor_id=EXTRACTOR_ID, extractor_version=EXTRACTOR_VERSION,
                status=status, text_object_key=key, error_code=error,
            )
    except IntegrityError:
        pass  # 이미 같은 결과가 있다


def _decode(data: bytes) -> str:
    for enc in ("utf-8-sig", "cp949"):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    raise ValueError("undecodable")


def _docx_text(data: bytes) -> str:
    xml = zipfile.ZipFile(io.BytesIO(data)).read("word/document.xml")
    if b"<!DOCTYPE" in xml or b"<!ENTITY" in xml:
        raise ValueError("dtd not allowed")
    ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    root = ElementTree.fromstring(xml)
    return "\n".join("".join(t.text or "" for t in p.iter(f"{ns}t")) for p in root.iter(f"{ns}p"))


def _pdf_text(data: bytes) -> str:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data), strict=True)
    return "\n".join(page.extract_text() or "" for page in reader.pages)


EXTRACTORS = {"txt": _decode, "csv": _decode, "docx": _docx_text, "pdf": _pdf_text}


def extract_version(version_id) -> None:
    v = AssetVersion.objects.get(id=version_id)
    if ExtractionArtifact.objects.filter(asset_version=v, extractor_id=EXTRACTOR_ID, extractor_version=EXTRACTOR_VERSION).exists():
        return
    if v.scan.state != "CLEAN":
        return  # 검사 전·격리 파일은 추출하지 않는다
    try:
        text = EXTRACTORS[v.declared_type](storage.read_bytes(v.storage_key))
    except Exception as e:  # noqa: BLE001 — 추출 실패는 원본 보존과 별개 상태로 기록
        _save_artifact(v, "FAILED", error=type(e).__name__[:50])
        return
    key = f"derived/{v.id}/{EXTRACTOR_ID}-{EXTRACTOR_VERSION}.txt"
    storage.write_derived(key, text.encode("utf-8"))
    with transaction.atomic():
        _save_artifact(v, "SUCCEEDED", key=key)
        from apps.search.indexing import index_asset

        index_asset(v, text)


# ---- 위치가 붙은 추출 조각 (T17, FR-022) ----
# 같은 원본 바이트·추출기 버전이면 같은 조각이 나온다. 스캔 OCR·표 완벽 복원은 하지 않는다.

def _line_segments(text: str, prefix="l", label="{n}줄") -> list:
    return [{"id": f"{prefix}{n}", "locator": label.format(n=n), "text": line.strip()}
            for n, line in enumerate(text.splitlines(), start=1) if line.strip()]


def _csv_segments(data: bytes) -> list:
    import csv

    rows = csv.reader(io.StringIO(_decode(data)))
    return [{"id": f"r{n}", "locator": f"{n}행", "text": " | ".join(r), "cells": r}
            for n, r in enumerate(rows, start=1) if any(c.strip() for c in r)]


def _docx_segments(data: bytes) -> list:
    return _line_segments(_docx_text(data), "p", "문단 {n}")


def _pdf_segments(data: bytes) -> list:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data), strict=True)
    out = []
    for page_no, page in enumerate(reader.pages, start=1):
        out += [{**s, "id": f"p{page_no}-{s['id']}", "locator": f"{page_no}쪽 {s['locator']}"}
                for s in _line_segments(page.extract_text() or "")]
    return out


SEGMENTERS = {"txt": ("TEXT", lambda d: _line_segments(_decode(d))), "csv": ("TABLE", _csv_segments),
              "docx": ("TEXT", _docx_segments), "pdf": ("TEXT", _pdf_segments)}
