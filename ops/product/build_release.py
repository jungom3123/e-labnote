"""Windows 배포 묶음(Python 내장, 설치 불필요) 만들기.

결과: dist-release/ChemizoneELN-<버전>-win64/ 와 같은 이름의 .zip, .zip.sha256
고객은 압축을 풀고 eln.cmd만 쓴다(Python·Node 설치 불필요).
실행: backend/.venv/Scripts/python ops/product/build_release.py   (frontend에서 npm run build를 먼저)

Python 런타임은 이 PC에 설치된 CPython(빌드에 쓰는 Python과 같은 버전)을 그대로 옮긴다. 시험·개발 도구는 넣지 않는다.
"""
import hashlib
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend"
sys.path.insert(0, str(BACKEND))
from eln import __version__  # noqa: E402

NAME = f"ChemizoneELN-{__version__}-win64"
OUT = ROOT / "dist-release"
# 배포에 필요 없는 표준 설치 구성요소(용량·공격면 축소)
SKIP_PY = {"Doc", "Scripts", "Tools", "include", "libs", "tcl", "share", "NEWS.txt"}
SKIP_LIB = {"site-packages", "test", "idlelib", "tkinter", "turtledemo", "ensurepip", "lib2to3", "venv", "pydoc_data"}
SKIP_DLL = ("_tkinter", "tcl", "tk")
SKIP_ANY = shutil.ignore_patterns("__pycache__", "*.pyc")


def copy_python(target: Path) -> None:
    base = Path(sys.base_prefix)
    target.mkdir(parents=True)
    for item in base.iterdir():
        if item.name in SKIP_PY:
            continue
        if item.name == "Lib":
            shutil.copytree(item, target / "Lib", ignore=lambda d, names: [n for n in names if Path(d) == item and n in SKIP_LIB]
                            + list(SKIP_ANY(d, names)))
        elif item.name == "DLLs":
            shutil.copytree(item, target / "DLLs", ignore=lambda d, names: [n for n in names if n.startswith(SKIP_DLL)])
        elif item.is_file():
            shutil.copy2(item, target / item.name)
    (target / "Lib" / "site-packages").mkdir()


def install_packages(site: Path) -> None:
    subprocess.run([sys.executable, "-m", "pip", "install", "--disable-pip-version-check", "-q", "--no-deps", "--no-compile",
                    "--target", str(site), "-r", str(BACKEND / "requirements-runtime.txt")], check=True)
    # 프로그램 코드를 경로에 올린다(.pth 상대 경로는 site-packages 기준)
    (site / "chemizone-eln.pth").write_text("../../../app/backend\n", encoding="utf-8")
    # pgserver Windows 배포본에 없는 시간대 DB를 미리 채운다(설치 폴더가 읽기 전용이어도 되게)
    import tzdata

    tz = site / "pgserver" / "pginstall" / "share" / "postgresql" / "timezone"
    if not tz.exists():
        shutil.copytree(Path(tzdata.__file__).parent / "zoneinfo", tz, ignore=SKIP_ANY)


def copy_app(app: Path) -> None:
    keep = ["apps", "config", "eln", "manage.py", "pyproject.toml", "requirements-runtime.txt"]
    for name in keep:
        src = BACKEND / name
        dst = app / "backend" / name
        if src.is_dir():
            shutil.copytree(src, dst, ignore=SKIP_ANY)
        else:
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
    dist = ROOT / "frontend" / "dist"
    if not (dist / "index.html").exists():
        raise SystemExit("frontend/dist가 없습니다. frontend에서 npm run build를 먼저 실행하세요.")
    shutil.copytree(dist, app / "frontend" / "dist")


def copy_docs(root: Path) -> None:
    docs = root / "docs"
    docs.mkdir()
    for src in (ROOT / "docs" / "product-package").glob("*.md"):
        shutil.copy2(src, docs / src.name)
    shutil.copy2(ROOT / "THIRD_PARTY_NOTICES.md", root / "THIRD_PARTY_NOTICES.md")
    shutil.copy2(ROOT / "docs" / "product-package" / "eula.md", root / "EULA.md")


def write_launcher(root: Path) -> None:
    (root / "eln.cmd").write_bytes((
        "@echo off\r\nchcp 65001 >nul\r\n"
        "rem 케미존 ELN 서버 명령. 예) eln start --data \"D:\\ELN-data\"\r\n"
        "\"%~dp0python\\python.exe\" -I -m eln %*\r\n").encode("utf-8"))
    (root / "VERSION").write_text(__version__ + "\n", encoding="utf-8")
    (root / "README.txt").write_bytes((
        f"케미존 전자연구노트 서버 {__version__}\r\n\r\n"
        "1) 처음 한 번:  eln init --data \"D:\\ELN-data\"\r\n"
        "2) 실행:        eln start --data \"D:\\ELN-data\"\r\n"
        "3) 브라우저:    http://127.0.0.1:8080/\r\n\r\n"
        "자세한 내용: docs\\install-and-operations.md\r\n"
        "사용권: EULA.md · 제3자 구성요소: THIRD_PARTY_NOTICES.md\r\n").encode("utf-8"))


def main():
    if os.name != "nt":
        raise SystemExit("Windows 배포 묶음은 Windows에서 만든다.")
    root = OUT / NAME
    if root.exists():
        shutil.rmtree(root)
    root.mkdir(parents=True)
    copy_python(root / "python")
    install_packages(root / "python" / "Lib" / "site-packages")
    copy_app(root / "app")
    copy_docs(root)
    write_launcher(root)
    archive = OUT / f"{NAME}.zip"
    archive.unlink(missing_ok=True)
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for p in sorted(root.rglob("*")):
            if p.is_file():
                z.write(p, Path(NAME) / p.relative_to(root))
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    (OUT / f"{NAME}.zip.sha256").write_text(f"{digest}  {archive.name}\n", encoding="utf-8")
    print(f"{archive} ({archive.stat().st_size // (1024 * 1024)} MiB) sha256={digest}")


if __name__ == "__main__":
    main()
