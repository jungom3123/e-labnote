// 노트 본문 v2 = Tiptap/ProseMirror 문서 JSON. v1({ blocks: [{ text }] })은 읽을 때 바꾼다.
export type DocNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  text?: string;
  marks?: { type: string }[];
};

export type LegacyBody = { blocks?: { type?: string; text: string }[] };

export function toDoc(body: DocNode | LegacyBody | string | null | undefined): DocNode {
  if (body && typeof body === "object" && (body as DocNode).type === "doc") return body as DocNode;
  const blocks = typeof body === "string"
    ? body.split("\n").map((text) => ({ text }))
    : ((body as LegacyBody | null)?.blocks ?? []);
  return {
    type: "doc",
    content: blocks.map((b) => (b.text ? { type: "paragraph", content: [{ type: "text", text: b.text }] } : { type: "paragraph" })),
  };
}
