"""AT-200: 서버가 돌려주는 문장의 말투(A-150, D-71). 문자열 리터럴에 딱딱한 끝말이 남으면 실패한다."""
import ast
import re
from pathlib import Path

APPS = Path(__file__).resolve().parents[2] / "apps"
SKIP = {"packager.py", "seed_synthetic.py"}
STIFF = re.compile(r"습니다|입니다|합니다|됩니다|십시오")


def literals(path):
    tree = ast.parse(path.read_text(encoding="utf-8"))
    docs = {id(n.body[0].value) for n in ast.walk(tree)
            if isinstance(n, (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)) and n.body
            and isinstance(n.body[0], ast.Expr) and isinstance(getattr(n.body[0], "value", None), ast.Constant)}
    for n in ast.walk(tree):
        if isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in docs:
            yield n.lineno, n.value


def test_no_stiff_endings_in_server_strings():
    bad = [f"{p.relative_to(APPS)}:{line}: {s}" for p in APPS.rglob("*.py")
           if "migrations" not in p.parts and p.name not in SKIP
           for line, s in literals(p) if STIFF.search(s)]
    assert not bad, "\n".join(bad)


def test_shared_sentences_with_frontend_are_exact():
    allsrc = "\n".join(p.read_text(encoding="utf-8") for p in APPS.rglob("*.py") if "migrations" not in p.parts)
    for s in ("없는 배합번호예요.", "한 행의 한 칸에는 배합 하나만 넣어요.", "값이 들어 있는 열은 뺄 수 없어요: ",
              "같은 이름과 단위의 항목이 이미 있어요: ", "대상을 찾을 수 없어요.", "링크가 만료되었거나 이미 사용됐어요.",
              "이미 쓰인 일련번호예요.", "이미 있는 배합번호예요: ", "다른 사람이 먼저 이 배합을 고쳤어요. 최신 값을 확인하세요.",
              "열 이름(100자 이내)과 단위를 확인하세요."):
        assert s in allsrc, s
