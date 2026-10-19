"""원본 파일 악성코드 검사기 연결. 실제로 깨끗한 시험 파일을 검사해 정상(0)으로 끝나는 명령만 설정한다."""
import os
import subprocess
import tempfile
from pathlib import Path

from eln.config import split_command

DEFENDER = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Windows Defender" / "MpCmdRun.exe"
DEFENDER_COMMAND = f'"{DEFENDER}" -Scan -ScanType 3 -File {{file}} -DisableRemediation'


def probe(command: str) -> bool:
    cmd = split_command(command)
    with tempfile.TemporaryDirectory() as d:
        sample = Path(d) / "eln-scanner-probe.txt"
        sample.write_text("chemizone eln scanner probe (clean)", encoding="ascii")
        args = [str(sample) if a == "{file}" else a for a in cmd] if "{file}" in cmd else [*cmd, str(sample)]
        try:
            return subprocess.run(args, capture_output=True, timeout=120).returncode == 0
        except (OSError, subprocess.TimeoutExpired):
            return False


def detect() -> str:
    """이 PC의 Microsoft Defender가 검사에 응답하면 그 명령, 아니면 빈 값(다른 백신이 Defender를 끈 경우 등)."""
    return DEFENDER_COMMAND if os.name == "nt" and DEFENDER.exists() and probe(DEFENDER_COMMAND) else ""
