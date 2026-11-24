"""노트 본문 (FR-010, A-19, D-16). 스키마 v2 = Tiptap/ProseMirror 문서 JSON.

허용: 문단·제목(1~3)·글머리/번호 목록·표·줄바꿈, 표시: 아래/위첨자.
v1(`{"blocks": [{"type": "paragraph", "text": ...}]}`)은 읽을 때 v2로 바꾼다. 제출된 옛 스냅샷은 그대로 둔다.
"""
from apps.core.errors import ValidationFailedError

SCHEMA_VERSION = 2
MAX_DEPTH = 12
CELL_ATTRS = {"colspan", "rowspan", "colwidth", "align", "bg", "size", "bw", "bc"}
# 노드: 허용 attrs
NODES = {
    "doc": set(), "paragraph": set(), "text": set(), "hardBreak": set(),
    "heading": {"level"}, "bulletList": set(), "orderedList": {"start", "type"}, "listItem": set(),
    "table": set(), "tableRow": set(), "tableHeader": CELL_ATTRS, "tableCell": CELL_ATTRS,
    "mention": {"kind", "id", "version_id", "label"},  # 링크 멘션(FR-035, A-218): ID 저장, 표시는 지금 제목
}
MENTION_KINDS = {"ticket", "experiment", "formulation", "note"}
# 표 칸 서식(A-106): 값은 이름표뿐이다. None은 기본값(편집기가 getJSON에 null로 내보낸다).
CELL_TOKENS = {
    "bg": {"yellow", "green", "blue", "red", "purple", "gray"}, "size": {"S", "L", "XL"},
    "bw": {2, 3}, "bc": {"black", "red", "blue", "green", "gray"},
}
MAX_CELLS = 25000  # 본문 전체 표 칸 수(줄 수 x 너비) 상한. 2000줄 x 10열 결과표(20,000)는 통과한다. 넘으면 422 — 병합·빈 줄로 인한 텍스트 증폭을 막는다.
CHILDREN = {"table": {"tableRow"}, "tableRow": {"tableCell", "tableHeader"}}  # 표 구조: 다른 노드를 줄·칸 자리에 둘 수 없다
MAX_COLS = 100  # 표 한 줄의 최대 칸 수(병합 포함). 넘으면 422 — 병합으로 줄 너비가 부풀어 글자 줄이 폭증하는 것을 막는다.
ALIGNS = {"left", "center", "right"}
MARKS = {"subscript", "superscript"}
SUB = str.maketrans("0123456789+-=()", "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎")
SUP = str.maketrans("0123456789+-=()", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾")


def to_doc(body) -> dict:
    if isinstance(body, dict) and body.get("type") == "doc":
        return body
    blocks = (body or {}).get("blocks", []) if isinstance(body, dict) else []
    return {"type": "doc", "content": [
        {"type": "paragraph", "content": [{"type": "text", "text": b["text"]}]} if b.get("text") else {"type": "paragraph"}
        for b in blocks if isinstance(b, dict)
    ]}


def _fail():
    raise ValidationFailedError(fields={"body_json": "지원하지 않는 본문 형식이에요(제목·목록·첨자·표·표 서식만 가능)."})


def _span(v) -> bool:
    return type(v) is int and 1 <= v <= 100


def _check(node, depth=0, budget=None) -> None:
    if depth > MAX_DEPTH or not isinstance(node, dict) or node.get("type") not in NODES:
        _fail()
    kind = node["type"]
    if set(node) - {"type", "attrs", "content", "text", "marks"}:
        _fail()
    attrs = node.get("attrs", {})
    if not isinstance(attrs, dict) or set(attrs) - NODES[kind]:
        _fail()
    if kind == "heading" and attrs.get("level") not in (1, 2, 3):
        _fail()
    if kind == "orderedList":
        s = attrs.get("start")  # 번호 목록 시작값: lines()가 1씩 더하므로 정수여야 한다
        if s is not None and not (type(s) is int and 0 <= s <= 1_000_000):
            _fail()
    if kind in ("tableCell", "tableHeader"):
        for key, allowed in CELL_TOKENS.items():
            # 형을 먼저 본다: bool은 int의 하위형, 2.0==2, list·dict는 집합 조회에서 TypeError
            v = attrs.get(key)
            if v is not None and not (type(v) is (int if key == "bw" else str) and v in allowed):
                _fail()
        w = attrs.get("colwidth")
        if w is not None and not (isinstance(w, list) and len(w) <= MAX_COLS and all(type(x) is int and 0 <= x <= 10000 for x in w)):
            _fail()
        a = attrs.get("align")
        if a is not None and not (type(a) is str and a in ALIGNS):
            _fail()
        for key in ("colspan", "rowspan"):
            if key in attrs and not _span(attrs[key]):
                _fail()
    if kind == "mention":
        ok = attrs.get("kind") in MENTION_KINDS and all(
            (type(attrs.get(k)) is str and 0 < len(attrs[k]) <= 300) if k in ("id", "label") else (attrs.get(k) is None or (type(attrs[k]) is str and len(attrs[k]) <= 64))
            for k in ("id", "label", "version_id"))
        if not ok or "content" in node:
            _fail()
    if kind == "text":
        if not isinstance(node.get("text"), str):
            _fail()
        marks = node.get("marks", [])
        if not isinstance(marks, list) or any(not isinstance(m, dict) or m.get("type") not in MARKS or set(m) - {"type"} for m in marks):
            _fail()
    elif "marks" in node or "text" in node:
        _fail()
    content = node.get("content", [])
    if not isinstance(content, list):
        _fail()
    budget = [0] if budget is None else budget
    for child in content:
        if kind in CHILDREN and (not isinstance(child, dict) or child.get("type") not in CHILDREN[kind]):
            _fail()
        _check(child, depth + 1, budget)
    if kind == "table":
        try:
            grid = _table_grid(node, strict=True, limit=MAX_CELLS - budget[0])
        except ValueError:
            _fail()
        budget[0] += sum(max(len(r), 1) for r in grid)
        if budget[0] > MAX_CELLS:
            _fail()


def validate(body) -> dict:
    """저장 전 검사. v1도 받아 v2로 바꿔 저장한다."""
    doc = to_doc(body) if isinstance(body, dict) and body.get("type") != "doc" and "blocks" in body else body
    if not isinstance(doc, dict) or doc.get("type") != "doc":
        _fail()
    _check(doc)
    return doc


def mentions(body) -> list:
    """본문의 멘션 속성 목록(문서 순서). 출처 연결·백링크가 쓴다(A-219, D-90)."""
    out, stack = [], [to_doc(body)]
    while stack:
        node = stack.pop()
        if isinstance(node, dict):
            if node.get("type") == "mention":
                out.append(node.get("attrs") or {})
            stack.extend(reversed(node.get("content") or []))
    return out


def _inline(node) -> str:
    if node.get("type") == "text":
        text, marks = node.get("text", ""), {m.get("type") for m in node.get("marks", [])}
        return text.translate(SUB) if "subscript" in marks else text.translate(SUP) if "superscript" in marks else text
    if node.get("type") == "hardBreak":
        return " "
    if node.get("type") == "mention":
        return (node.get("attrs") or {}).get("label") or ""
    return "".join(_inline(c) for c in node.get("content", []))


def _table_grid(table, strict=False, limit=None) -> list:
    """병합에 덮인 자리를 빈 칸으로 채워 열을 맞춘다. 병합 없는 표는 줄마다 있는 칸을 그대로 잇는다.

    열마다 '아래로 더 덮는 줄 수'만 세므로 일은 줄 수 x MAX_COLS 이하다. strict면 너비 초과에 ValueError, 아니면 잘라낸다(옛 본문 읽기용)."""
    rows, rem, out = table.get("content", []), [], []
    for r, row in enumerate(rows):
        cells, col = [], 0
        for cell in [*row.get("content", []), None]:  # None = 줄 끝: 남은 덮임 자리까지 채운다
            while col < len(rem) and rem[col]:
                rem[col] -= 1
                cells.append("")
                col += 1
            if cell is None:
                break
            attrs = cell.get("attrs") or {}
            cs, rs = (v if _span(v) else 1 for v in (attrs.get("colspan", 1), attrs.get("rowspan", 1)))
            rs = min(rs, len(rows) - r)
            if col + cs > MAX_COLS:
                if strict:
                    raise ValueError("table too wide")
                cs = MAX_COLS - col
                if cs <= 0:
                    continue
            rem.extend([0] * (col + cs - len(rem)))
            for k in range(col, col + cs):
                rem[k] = max(rem[k], rs - 1)
            cells += [_inline(cell)] + [""] * (cs - 1)
            col += cs
        for k in range(col, len(rem)):
            rem[k] = max(rem[k] - 1, 0)
        out.append(cells)
        if limit is not None:
            limit -= max(len(cells), 1)
            if limit < 0:
                raise ValueError("too many cells")  # 검사 중 일찍 끊어 큰 입력에서도 일이 상한에 비례하게 한다
    return out


def _block_lines(node, prefix="") -> list:
    kind = node.get("type")
    if kind == "heading":
        return ["#" * node.get("attrs", {}).get("level", 1) + " " + _inline(node)]
    if kind == "paragraph":
        return [prefix + _inline(node)]
    if kind in ("bulletList", "orderedList"):
        out, n = [], node.get("attrs", {}).get("start", 1) or 1
        for item in node.get("content", []):
            marker = "- " if kind == "bulletList" else f"{n}. "
            n += 1
            for i, child in enumerate(item.get("content", [])):
                out += _block_lines(child, prefix + (marker if i == 0 else "  "))
        return out
    if kind == "table":
        return ["| " + " | ".join(row) + " |" for row in _table_grid(node)]
    return [line for c in node.get("content", []) for line in _block_lines(c, prefix)]


def lines(body) -> list:
    """비교·검색·내보내기용 텍스트 줄. v1·v2 모두 읽는다."""
    return [line for block in to_doc(body).get("content", []) for line in _block_lines(block)]
