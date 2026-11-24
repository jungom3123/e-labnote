import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { LauncherIcon, type IconId } from "../home/icons";
import type { DocNode } from "./doc";

// 링크 멘션(FR-035, A-218): 본문에는 대상 ID만 저장하고 칩은 지금 제목을 그린다. label은 넣을 때(제출본은 제출 때) 제목.
export type MentionKind = "ticket" | "experiment" | "formulation" | "note";

export type MentionAttrs = { kind: MentionKind; id: string; version_id: string | null; label: string };

const ICON: Record<MentionKind, IconId> = { ticket: "tickets", experiment: "catalog", formulation: "formulations", note: "daily" };
const ROUTE: Record<MentionKind, string> = { ticket: "tickets", experiment: "experiments", formulation: "formulations", note: "notes" };

/** 멘션할 수 있는 앱 주소 하나인가(다른 사이트·여러 줄은 아님). 해석은 서버가 한다(D-89). */
export const MENTION_URL = /^(?:https?:\/\/[^\s#]+)?#\/(?:tickets|experiments|formulations|reports|notes)\/\S+$/;

/** 문서에서 이 종류로 멘션한 대상 ID들 */
export function mentionIds(doc: DocNode, kind: MentionKind): Set<string> {
  const out = new Set<string>();

  const walk = (n: DocNode) => {
    if (n.type === "mention" && n.attrs?.kind === kind) out.add(String(n.attrs.id));

    n.content?.forEach(walk);
  };

  walk(doc);

  return out;
}

export const mentionHref = (a: Pick<MentionAttrs, "kind" | "id">) => `#/${ROUTE[a.kind]}/${a.id}`;

export const resolveMention = (url: string) => api.post<MentionAttrs>("/mentions/resolve", { url });

type Label = { visible: boolean; label: string | null };

// 지금 제목: 같은 틱에 그려진 칩들을 한 번에 묻고, 답을 받으면 버린다(다시 그리는 칩은 바뀐 제목을 새로 묻는다)
const cache = new Map<string, Promise<Label>>();
let queue: { ref: string; settle: (l: Label) => void }[] = [];

function flush() {
  const batch = queue;

  queue = [];
  api.get<Record<string, Label>>(`/mentions/labels?refs=${encodeURIComponent(batch.map((b) => b.ref).join(","))}`).then(
    (got) => batch.forEach((b) => b.settle(got[b.ref] ?? { visible: false, label: null })),
    () => batch.forEach((b) => b.settle({ visible: true, label: null })), // 못 물으면 넣을 때 제목을 그대로 보인다
  ).finally(() => batch.forEach((b) => cache.delete(b.ref)));
}

function currentLabel(ref: string): Promise<Label> {
  let p = cache.get(ref);

  if (!p) {
    p = new Promise((settle) => {
      if (queue.length === 0) queueMicrotask(flush);

      queue.push({ ref, settle });
    });
    cache.set(ref, p);
  }

  return p;
}

export function MentionChip({ kind, id, label }: Pick<MentionAttrs, "kind" | "id" | "label">) {
  const [now, setNow] = useState<Label | null>(null);

  useEffect(() => {
    let live = true;

    currentLabel(`${kind}:${id}`).then((l) => { if (live) setNow(l); });

    return () => { live = false; };
  }, [kind, id]);

  if (now && !now.visible) {
    return <span className="mention hidden"><LauncherIcon id="lock" />볼 수 없는 항목</span>;
  }

  const shown = now?.label ?? label;

  return (
    <a className="mention" href={mentionHref({ kind, id })} title={now?.label && now.label !== label ? `넣을 때: ${label}` : undefined}>
      <LauncherIcon id={ICON[kind]} />{shown}
    </a>
  );
}

function MentionView({ node }: ReactNodeViewProps) {
  // SAFETY: 이 노드 뷰는 아래 Mention 노드에만 붙고, 그 속성은 addAttributes의 네 칸이다.
  const a = node.attrs as MentionAttrs;

  return <NodeViewWrapper as="span" className="mention-wrap"><MentionChip kind={a.kind} id={a.id} label={a.label} /></NodeViewWrapper>;
}

/** 편집기 멘션 노드: 안쪽 원자 노드라 커서가 한 번에 건너뛰고 Backspace 한 번에 지워진다. */
export const Mention = Node.create({
  name: "mention",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({ kind: { default: null }, id: { default: null }, version_id: { default: null }, label: { default: "" } }),
  parseHTML: () => [{ tag: "span[data-mention]", getAttrs: (el) => ({ kind: el.getAttribute("data-kind"), id: el.getAttribute("data-id"), version_id: el.getAttribute("data-version") || null, label: el.textContent ?? "" }) }],
  renderHTML: ({ node, HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-mention": "", "data-kind": node.attrs.kind, "data-id": node.attrs.id, "data-version": node.attrs.version_id ?? "" }), node.attrs.label],
  renderText: ({ node }) => node.attrs.label,
  addNodeView: () => ReactNodeViewRenderer(MentionView),
});
