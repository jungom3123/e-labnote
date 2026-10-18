"""저장소 추적 파일의 비밀정보 패턴 검사(CI). 합성 시험 값은 이름·값으로 표시해 둔다."""
import re
import subprocess
import sys

PATTERNS = [
    ("private-key", re.compile(r"-----BEGIN (RSA |EC |OPENSSH |DSA |)PRIVATE KEY-----")),
    ("aws-access-key", re.compile(r"AKIA[0-9A-Z]{16}")),
    ("github-token", re.compile(r"gh[pousr]_[A-Za-z0-9]{36}")),
    ("slack-token", re.compile(r"xox[baprs]-[A-Za-z0-9-]{10,}")),
    ("api-key-like", re.compile(r"sk-[A-Za-z0-9]{32,}")),
    ("hardcoded-secret", re.compile(r"(?i)(secret_key|password|passwd|api_key|access_token)\s*[=:]\s*['\"][^'\"\s]{8,}['\"]")),
]
# 합성·시험 전용 값임을 드러내는 표지가 있는 줄은 허용한다
ALLOW = re.compile(r"synthetic|test-only|not-a-real|not-a-secret|ci-only|wrong-|example", re.I)
SKIP_SUFFIX = (".lock", "package-lock.json", ".png", ".jpg", ".pdf", ".zip")


def main() -> int:
    files = subprocess.run(["git", "ls-files"], capture_output=True, text=True, check=True).stdout.split()
    hits = []
    for path in files:
        if path.endswith(SKIP_SUFFIX):
            continue
        try:
            text = open(path, encoding="utf-8").read()
        except (UnicodeDecodeError, FileNotFoundError):
            continue
        for no, line in enumerate(text.splitlines(), 1):
            for name, pattern in PATTERNS:
                if pattern.search(line) and not ALLOW.search(line):
                    hits.append(f"{path}:{no}: {name}")
    for h in hits:
        print(h)
    print(f"secret scan: {len(files)} files, {len(hits)} findings")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
