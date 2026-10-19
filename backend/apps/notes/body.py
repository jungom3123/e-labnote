"""노트 본문 (FR-010, A-19, D-16). 스키마 v2 = Tiptap/ProseMirror 문서 JSON.

허용: 문단·제목(1~3)·글머리/번호 목록·표·줄바꿈, 표시: 아래/위첨자.
v1(`{"blocks": [{"type": "paragraph", "text": ...}]}`)은 읽을 때 v2로 바꾼다. 제출된 옛 스냅샷은 그대로 둔다.
"""
from apps.core.errors import ValidationFailedError

SCHEMA_VERSION = 2
MAX_DEPTH = 12
# 노드: 허용 attrs
NODES = {
    "doc": set(), "paragraph": set(), "text": set(), "hardBreak": set(),
    "heading": {"level"}, "bulletList": set(), "orderedList": {"start", "type"}, "listItem": set(),
    "table": set(), "tableRow": set(), "tableHeader": {"colspan", "rowspan", "colwidth", "align"}, "tableCell": {"colspan", "rowspan", "colwidth", "align"},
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
    raise ValidationFailedError(fields={"body_json": "지원하지 않는 본문 형식입니다(제목·목록·첨자·표만 가능)."})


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
        return ["| " + " | ".join(_inline(c) for c in row.get("content", [])) + " |" for row in node.get("content", [])]
    return [line for c in node.get("content", []) for line in _block_lines(c, prefix)]


def lines(body) -> list:
    """비교·검색·내보내기용 텍스트 줄. v1·v2 모두 읽는다."""
    return [line for block in to_doc(body).get("content", []) for line in _block_lines(block)]
