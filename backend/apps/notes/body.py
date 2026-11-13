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
}
# 표 칸 서식(A-106): 값은 이름표뿐이다. None은 기본값(편집기가 getJSON에 null로 내보낸다).
CELL_TOKENS = {
    "bg": {"yellow", "green", "blue", "red", "purple", "gray"}, "size": {"S", "L", "XL"},
    "bw": {2, 3}, "bc": {"black", "red", "blue", "green", "gray"},
}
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
    raise ValidationFailedError(fields={"body_json": "지원하지 않는 본문 형식입니다(제목·목록·첨자·표·표 서식만 가능)."})


def _span(v) -> bool:
    return type(v) is int and 1 <= v <= 100


def _check(node, depth=0) -> None:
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
    if kind in ("tableCell", "tableHeader"):
        for key, allowed in CELL_TOKENS.items():
            # bool은 int의 하위형이라 1==True가 집합에 걸리지 않게 type까지 본다
            if attrs.get(key) is not None and (type(attrs[key]) is bool or attrs[key] not in allowed):
                _fail()
        for key in ("colspan", "rowspan"):
            if key in attrs and not _span(attrs[key]):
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
    for child in content:
        _check(child, depth + 1)


def validate(body) -> dict:
    """저장 전 검사. v1도 받아 v2로 바꿔 저장한다."""
    doc = to_doc(body) if isinstance(body, dict) and body.get("type") != "doc" and "blocks" in body else body
    if not isinstance(doc, dict) or doc.get("type") != "doc":
        _fail()
    _check(doc)
    return doc


def _inline(node) -> str:
    if node.get("type") == "text":
        text, marks = node.get("text", ""), {m.get("type") for m in node.get("marks", [])}
        return text.translate(SUB) if "subscript" in marks else text.translate(SUP) if "superscript" in marks else text
    if node.get("type") == "hardBreak":
        return " "
    return "".join(_inline(c) for c in node.get("content", []))


def _table_grid(table) -> list:
    """병합에 덮인 자리를 빈 칸으로 채워 열을 맞춘다. 병합 없는 표는 줄마다 있는 칸을 그대로 잇는다."""
    taken, out = set(), []
    for r, row in enumerate(table.get("content", [])):
        cells, col = [], 0
        for cell in row.get("content", []):
            while (r, col) in taken:
                cells.append("")
                col += 1
            attrs = cell.get("attrs") or {}
            cs, rs = (v if _span(v) else 1 for v in (attrs.get("colspan", 1), attrs.get("rowspan", 1)))
            taken.update((r + i, col + j) for i in range(rs) for j in range(cs))
            cells += [_inline(cell)] + [""] * (cs - 1)
            col += cs
        while (r, col) in taken:
            cells.append("")
            col += 1
        out.append(cells)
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
