// 노트 본문 v2 = Tiptap/ProseMirror 문서 JSON. v1({ blocks: [{ text }] })은 읽을 때 바꾼다.
type AttrValue = string | number | boolean | null | number[];

export type DocNode = {
  type: string;
  attrs?: Record<string, AttrValue>;
  content?: DocNode[];
  text?: string;
  marks?: { type: string }[];
};

export type LegacyBody = { blocks?: { type?: string; text: string }[] };

export function toDoc(body: DocNode | LegacyBody | string | null | undefined): DocNode {
  if (body instanceof Object && "type" in body && body.type === "doc") return body;

  const blocks = body instanceof Object
    ? ("blocks" in body ? body.blocks ?? [] : [])
    : (body?.split("\n").map((text) => ({ text })) ?? []);

  return {
    type: "doc",
    content: blocks.map((b) => (b.text ? { type: "paragraph", content: [{ type: "text", text: b.text }] } : { type: "paragraph" })),
  };
}
