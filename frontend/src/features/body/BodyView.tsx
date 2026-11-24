import { ReactNode } from "react";
import { DocNode, LegacyBody, toDoc } from "./doc";
import { MentionChip, type MentionKind } from "./mention";
import { AttrIn, CELL_FORMAT_NAMES, cellToken } from "./tableFormat";

// 읽기 전용 렌더러. HTML 문자열을 주입하지 않고 허용 노드만 React 요소로 만든다.
function inline(n: DocNode, key: number): ReactNode {
  if (n.type === "hardBreak") return <br key={key} />;

  if (n.type === "mention") {
    const a = n.attrs ?? {};

    // SAFETY: 서버가 저장 때 mention의 kind를 네 종류로, id·label을 글자로 검사한다(notes/body.py).
    return <MentionChip key={key} kind={a.kind as MentionKind} id={String(a.id)} label={String(a.label ?? "")} />;
  }

  if (n.type !== "text") return null;
  const marks = new Set((n.marks ?? []).map((m) => m.type));

  if (marks.has("subscript")) return <sub key={key}>{n.text}</sub>;

  if (marks.has("superscript")) return <sup key={key}>{n.text}</sup>;

  return <span key={key}>{n.text}</span>;
}

// 병합(colSpan·rowSpan)과 서식 토큰(목록에 있는 값만 data-*로)
function cellProps(n: DocNode) {
  const span = (v: AttrIn) => {
    const k = Number(v);

    return Number.isInteger(k) && k > 1 ? k : undefined;
  };

  const data = Object.fromEntries(CELL_FORMAT_NAMES.flatMap((name) => {
    const t = cellToken(name, n.attrs?.[name]);

    return t == null ? [] : [[`data-${name}`, String(t)]];
  }));

  return { colSpan: span(n.attrs?.colspan), rowSpan: span(n.attrs?.rowspan), ...data };
}

function block(n: DocNode, key: number): ReactNode {
  const kids = (n.content ?? []).map(block);

  switch (n.type) {
    case "paragraph":
      return <p key={key}>{(n.content ?? []).map(inline)}</p>;
    case "heading": {
      const level = Number(n.attrs?.level ?? 1);
      const H = level === 1 ? "h3" : level === 2 ? "h4" : "h5";

      return <H key={key}>{(n.content ?? []).map(inline)}</H>;
    }

    case "bulletList":
      return <ul key={key}>{kids}</ul>;
    case "orderedList":
      return <ol key={key} start={Number(n.attrs?.start ?? 1)}>{kids}</ol>;
    case "listItem":
      return <li key={key}>{kids}</li>;
    case "table":
      return <table key={key}><tbody>{kids}</tbody></table>;
    case "tableRow":
      return <tr key={key}>{kids}</tr>;
    case "tableHeader":
      return <th key={key} {...cellProps(n)}>{kids}</th>;
    case "tableCell":
      return <td key={key} {...cellProps(n)}>{kids}</td>;
    default:
      return null;
  }
}

export function BodyView({ body }: { body: DocNode | LegacyBody | null | undefined }) {
  return <div className="note-body">{(toDoc(body).content ?? []).map(block)}</div>;
}
