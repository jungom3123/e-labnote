"""제3자 구성요소 고지(THIRD_PARTY_NOTICES.md) 생성.

제품에 들어가는 것만 모은다: 서버 실행 패키지(requirements-runtime.txt), 화면 빌드에 들어가는 npm 의존성(개발 도구 제외),
내장 PostgreSQL. 실행: backend/.venv/Scripts/python ops/product/notices.py
"""
import json
from importlib import metadata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def python_rows():
    names = [line.split("==")[0] for line in (ROOT / "backend" / "requirements-runtime.txt").read_text(encoding="utf-8").splitlines()
             if line and not line.startswith("#")]
    rows = []
    for name in names:
        meta = metadata.metadata(name)
        lic = meta.get("License-Expression") or ""
        if not lic:
            classifiers = [c.split(" :: ")[-1] for c in meta.get_all("Classifier") or [] if c.startswith("License ::")]
            first = (meta.get("License") or "").strip().splitlines()
            lic = ", ".join(classifiers) or (first[0][:60] if first else "") or "확인 필요"
        if lic == "확인 필요":
            lic = _license_file(name) or lic
        rows.append((meta["Name"], meta["Version"], lic, meta.get("Home-page") or _project_url(meta)))
    return rows


def _license_file(name) -> str:
    """메타데이터에 이름이 없으면 함께 배포된 LICENSE 파일 첫머리로 판단한다."""
    for f in metadata.files(name) or []:
        if "licen" in f.name.lower():
            head = f.locate().read_text(encoding="utf-8", errors="ignore")[:300]
            for key, label in (("Apache License", "Apache-2.0"), ("MIT License", "MIT"), ("BSD", "BSD")):
                if key in head:
                    return label
    return ""


def _project_url(meta) -> str:
    for u in meta.get_all("Project-URL") or []:
        label, _, url = u.partition(", ")
        if label.lower() in ("homepage", "source", "repository", "source code"):
            return url
    return ""


def npm_rows():
    lock = json.loads((ROOT / "frontend" / "package-lock.json").read_text(encoding="utf-8"))
    rows = []
    for path, pkg in sorted(lock["packages"].items()):
        if not path.startswith("node_modules/") or pkg.get("dev") or pkg.get("devOptional"):
            continue
        name = path.split("node_modules/")[-1]
        rows.append((name, pkg.get("version", ""), pkg.get("license", "확인 필요"), f"https://www.npmjs.com/package/{name}"))
    return rows


def main():
    out = ["# 제3자 구성요소 고지", "",
           "> 상태: 자동 생성(ops/product/notices.py) · 관련 문서: [설치·운영 안내서](docs/product-package/install-and-operations.md)", "",
           "케미존 전자연구노트 서버는 아래 오픈소스 구성요소를 포함하거나 설치 과정에서 내려받습니다. 각 구성요소의 저작권과 라이선스 전문은 "
           "해당 프로젝트에 있으며, 설치된 패키지 폴더(`backend/.venv/Lib/site-packages/*.dist-info`, `frontend/node_modules/*/LICENSE`)에도 들어 있습니다.", "",
           "## 내장 데이터베이스", "",
           "| 구성요소 | 라이선스 | 비고 |", "|---|---|---|",
           "| PostgreSQL 16.x (pgserver 패키지에 포함된 실행 파일) | PostgreSQL License | https://www.postgresql.org/about/licence/ |", "",
           "## 서버(Python)", "", "| 패키지 | 버전 | 라이선스 | 출처 |", "|---|---|---|---|"]
    out += [f"| {n} | {v} | {lic} | {u} |" for n, v, lic, u in python_rows()]
    out += ["", "psycopg는 LGPL-3.0입니다. 수정하지 않고 별도 패키지로 동적으로 불러 쓰며, 사용자는 같은 버전대의 다른 psycopg로 바꿔 설치할 수 있습니다.", "",
            "## 화면(브라우저로 전달되는 JavaScript)", "", "| 패키지 | 버전 | 라이선스 | 출처 |", "|---|---|---|---|"]
    out += [f"| {n} | {v} | {lic} | {u} |" for n, v, lic, u in npm_rows()]
    out.append("")
    (ROOT / "THIRD_PARTY_NOTICES.md").write_text("\n".join(out), encoding="utf-8", newline="\n")
    print(f"THIRD_PARTY_NOTICES.md: Python {len(python_rows())}개, npm {len(npm_rows())}개")


if __name__ == "__main__":
    main()
