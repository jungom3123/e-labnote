import { KeyboardEvent, MouseEvent, useRef, useState } from "react";

export type TreeNode = {
  id: string; // 트리 안에서 하나뿐인 값
  label: string;
  note?: string; // 뒤에 붙는 보조 글(자식 수, 상태, 실험일)
  href?: string; // 누르면 가는 주소. 없으면 펼치고 접기만
  children?: TreeNode[]; // 있으면 묶음. 빈 배열이면 화살표 없는 항목
  paged?: true; // 자식을 PAGE건씩 보이고 `더보기`로 더 본다
};

const PAGE = 20;

type Row = { node: TreeNode; parent: TreeNode | null };

/** WAI-ARIA 트리(A-181). 트리 하나에 Tab 정지점 하나, 화살표·Home·End·Enter로 움직인다. 접힌 묶음의 자식은 그리지 않는다. */
export function Tree({ labelledBy, nodes }: { labelledBy: string; nodes: TreeNode[] }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [shown, setShown] = useState<Readonly<Record<string, number>>>({});
  const [focus, setFocus] = useState("");
  const refs = useRef(new Map<string, HTMLLIElement>());

  const limit = (n: TreeNode) => (n.paged ? shown[n.id] ?? PAGE : n.children?.length ?? 0);

  // 지금 보이는 항목을 위에서 아래 순서로
  const rows: Row[] = [];

  const walk = (list: TreeNode[], parent: TreeNode | null) => list.forEach((n) => {
    rows.push({ node: n, parent });

    if (open.has(n.id) && n.children) walk(n.children.slice(0, limit(n)), n);
  });

  walk(nodes, null);

  const active = rows.some((r) => r.node.id === focus) ? focus : rows[0]?.node.id;

  const toggle = (id: string, on: boolean) => setOpen((s) => {
    const t = new Set(s);

    if (on) t.add(id);
    else t.delete(id);

    return t;
  });

  const go = (id: string | undefined) => {
    if (!id) return;

    setFocus(id);
    refs.current.get(id)?.focus();
  };

  function key(e: KeyboardEvent<HTMLLIElement>, n: TreeNode) {
    if (e.target !== e.currentTarget) return; // 안쪽 항목의 키는 그 항목이 받는다

    const i = rows.findIndex((r) => r.node.id === n.id);
    const expandable = (n.children?.length ?? 0) > 0;
    const expanded = open.has(n.id);

    const act = () => {
      if (n.href) location.hash = n.href;
      else if (expandable) toggle(n.id, !expanded);
    };

    const moves = new Map<string, () => void>(Object.entries({
      ArrowDown: () => go(rows[i + 1]?.node.id),
      ArrowUp: () => go(rows[i - 1]?.node.id),
      Home: () => go(rows[0]?.node.id),
      End: () => go(rows.at(-1)?.node.id),
      ArrowRight: () => {
        if (!expandable) return;

        if (expanded) go(n.children?.[0]?.id);
        else toggle(n.id, true);
      },
      ArrowLeft: () => {
        if (expandable && expanded) toggle(n.id, false);
        else go(rows[i]?.parent?.id);
      },
      Enter: act,
      " ": act,
    }));

    const move = moves.get(e.key);

    if (!move) return;

    e.preventDefault();
    move();
  }

  // 글(링크)을 누르면 이동, 화살표나 줄의 빈 곳을 누르면 펼치고 접는다
  function click(e: MouseEvent<HTMLDivElement>, n: TreeNode) {
    if (e.target instanceof Element && e.target.closest("a")) return;

    setFocus(n.id);
    e.currentTarget.parentElement?.focus();

    if (n.children?.length) toggle(n.id, !open.has(n.id));
  }

  const item = (n: TreeNode, level: number) => {
    const kids = n.children ?? [];
    const expanded = open.has(n.id);
    const visible = kids.slice(0, limit(n));

    return (
      <li key={n.id} role="treeitem" aria-level={level} aria-label={n.note ? `${n.label}, ${n.note}` : n.label} tabIndex={n.id === active ? 0 : -1}
        aria-expanded={kids.length ? expanded : undefined} ref={(el) => { if (el) refs.current.set(n.id, el); else refs.current.delete(n.id); }} onKeyDown={(e) => key(e, n)}>
        <div className="tree-row" onClick={(e) => click(e, n)}>
          <span className="tree-toggle" aria-hidden="true">{kids.length ? (expanded ? "▾" : "▸") : ""}</span>
          {n.href ? <a href={n.href} tabIndex={-1}>{n.label}</a> : <span>{n.label}</span>}
          {n.note && <span className="tree-note">{n.note}</span>}
        </div>
        {expanded && kids.length > 0 && (
          <ul role="group">
            {visible.map((c) => item(c, level + 1))}
            {visible.length < kids.length && (
              <li role="none"><button type="button" className="text" onClick={() => setShown((s) => ({ ...s, [n.id]: limit(n) + PAGE }))}>더보기</button></li>
            )}
          </ul>
        )}
      </li>
    );
  };

  return <ul className="tree" role="tree" aria-labelledby={labelledBy}>{nodes.map((n) => item(n, 1))}</ul>;
}
