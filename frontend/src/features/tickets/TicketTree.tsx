import { useEffect, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from "react";
import type { Project } from "../projects/api";
import { SkeletonRows } from "../feedback/Skeleton";
import { assigneeText, isOverdue, PRIORITY_LABEL, STATUS_LABEL, type Ticket, type TicketField, type WorkArea } from "./api";

export type TreeActions = {
  addArea: (p: Project) => void;
  addTicket: (a: WorkArea) => void;
  renameArea: (a: WorkArea) => void;
  deleteArea: (a: WorkArea) => void;
  placeTicket: (t: Ticket, areaId: string, beforeKey: string | null) => void;
  moveArea: (a: WorkArea, beforeId: string | null) => void;
  openTicket: (t: Ticket) => void;
};

type Props = { loading?: boolean; projects: Project[]; areas: WorkArea[]; tickets: Ticket[]; fields: TicketField[]; canWrite: boolean; busy: boolean; act: TreeActions };

type Drag = { kind: "ticket"; t: Ticket } | { kind: "area"; a: WorkArea };

type MenuItem = { label: string; run: () => void };

type Menu = { x: number; y: number; title: string; items: MenuItem[] };

const FOLD_KEY = "eln:tickets:folded";
const savedFolded = () => new Set<string>(JSON.parse(localStorage.getItem(FOLD_KEY) ?? "[]"));

/** 티켓 트리(T54, A-221): 프로젝트 > 세부 업무 > 티켓. 행 우클릭(또는 `⋯`·Shift+F10)으로 추가 메뉴, 끌어다 놓아 순서를 바꾼다. */
export function TicketTree({ loading, projects, areas, tickets, fields, canWrite, busy, act }: Props) {
  const [folded, setFolded] = useState(savedFolded);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);

  const toggle = (id: string) => setFolded((s) => {
    const next = new Set(s);

    if (!next.delete(id)) next.add(id);

    localStorage.setItem(FOLD_KEY, JSON.stringify([...next]));

    return next;
  });

  useEffect(() => {
    if (!menu) return;

    const close = (e: Event) => { if (!(e.target instanceof Element) || !e.target.closest(".row-menu")) setMenu(null); };
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };

    addEventListener("mousedown", close);
    addEventListener("keydown", onKey);
    addEventListener("scroll", close, true);

    return () => { removeEventListener("mousedown", close); removeEventListener("keydown", onKey); removeEventListener("scroll", close, true); };
  }, [menu]);

  useEffect(() => { if (menu) document.querySelector<HTMLElement>(".row-menu [role=menuitem]")?.focus(); }, [menu]);

  const open = (title: string, items: MenuItem[]) => (e: MouseEvent | KeyboardEvent) => {
    if ("key" in e && !(e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey))) return;

    if (!canWrite || busy || items.length === 0) return;

    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();

    setMenu("clientX" in e && e.clientX ? { x: e.clientX, y: e.clientY, title, items } : { x: r.left + 24, y: r.bottom, title, items });
  };

  const cols = 6 + fields.length;
  const areasOf = (p: Project) => areas.filter((a) => a.project_id === p.id).sort((x, y) => x.rank - y.rank);
  const ticketsOf = (a: WorkArea) => tickets.filter((t) => t.work_area.id === a.id).sort((x, y) => x.tree_rank - y.tree_rank);

  /** 끌어다 놓기: 티켓은 티켓 앞이나 세부 업무 끝으로, 세부 업무는 같은 프로젝트의 세부 업무 앞이나 끝으로 */
  const target = (id: string, ok: boolean) => ({
    "data-drop-over": over === id || undefined,
    onDragOver: (e: DragEvent) => { if (drag && ok) { e.preventDefault(); setOver(id); } },
    onDragLeave: () => setOver((o) => (o === id ? null : o)),
  });

  const endDrag = () => { setDrag(null); setOver(null); };

  const handle = (d: Drag) => (canWrite && !busy ? {
    draggable: true,
    onDragStart: (e: DragEvent) => { e.dataTransfer.setData("text/plain", d.kind === "ticket" ? d.t.key : d.a.name); setDrag(d); },
    onDragEnd: endDrag,
  } : {});

  const sibling = <T,>(list: T[], item: T, step: number) => list[list.indexOf(item) + step];

  return (
    <div className="scroll-x">
      <table className="data ticket-tree" role="treegrid" aria-label="티켓">
        <thead>
          <tr>
            <th scope="col" className="fill">이름</th>
            <th scope="col">상태</th>
            <th scope="col">담당자</th>
            <th scope="col">시작일</th>
            <th scope="col">마감일</th>
            <th scope="col">우선순위</th>
            {fields.map((f) => <th key={f.id} scope="col">{f.name}</th>)}
          </tr>
        </thead>
        {loading ? <SkeletonRows cols={cols} /> : (
        <tbody>
          {projects.flatMap((p) => {
            const list = areasOf(p);
            const openP = !folded.has(p.id);
            const pTitle = `${p.code} · ${p.name}`;
            const pItems: MenuItem[] = [{ label: "세부 업무 추가", run: () => act.addArea(p) }];

            const projectRow = (
              <tr key={p.id} className="tree-level-1" aria-level={1} aria-expanded={openP} tabIndex={0}
                onContextMenu={open(pTitle, pItems)} onKeyDown={open(pTitle, pItems)}
                {...target(p.id, drag?.kind === "area" && drag.a.project_id === p.id)}
                onDrop={(e) => {
                  e.preventDefault();

                  if (drag?.kind === "area") act.moveArea(drag.a, null);

                  endDrag();
                }}>
                <td colSpan={cols}>
                  <button type="button" className="tree-toggle" aria-label={`${p.code} ${openP ? "접기" : "펴기"}`} onClick={() => toggle(p.id)}>{openP ? "▾" : "▸"}</button>
                  <b>{p.code} · {p.name}</b>
                  {canWrite && <button type="button" className="text row-menu-button" aria-label={`${p.code} 메뉴`} aria-haspopup="menu" disabled={busy} onClick={open(pTitle, pItems)}>⋯</button>}
                </td>
              </tr>
            );

            if (!openP) return [projectRow];

            return [projectRow, ...list.flatMap((a) => {
              const rows = ticketsOf(a);
              const openA = !folded.has(a.id);

              const areaItems: MenuItem[] = [
                { label: "티켓 추가", run: () => act.addTicket(a) },
                { label: "이름 바꾸기", run: () => act.renameArea(a) },
                ...(sibling(list, a, -1) ? [{ label: "위로 옮기기", run: () => act.moveArea(a, sibling(list, a, -1).id) }] : []),
                ...(sibling(list, a, 1) ? [{ label: "아래로 옮기기", run: () => act.moveArea(a, sibling(list, a, 2)?.id ?? null) }] : []),
                ...(rows.length === 0 ? [{ label: "세부 업무 삭제", run: () => act.deleteArea(a) }] : []),
              ];

              const areaRow = (
                <tr key={a.id} className="tree-level-2" aria-level={2} aria-expanded={openA} tabIndex={0}
                  onContextMenu={open(a.name, areaItems)} onKeyDown={open(a.name, areaItems)} {...handle({ kind: "area", a })}
                  {...target(a.id, (drag?.kind === "area" && drag.a.project_id === a.project_id && drag.a.id !== a.id) || (drag?.kind === "ticket" && drag.t.project.id === a.project_id))}
                  onDrop={(e) => {
                    e.preventDefault();

                    if (drag?.kind === "area" && drag.a.id !== a.id) act.moveArea(drag.a, a.id);
                    else if (drag?.kind === "ticket") act.placeTicket(drag.t, a.id, null);

                    endDrag();
                  }}>
                  <td colSpan={cols}>
                    <span className="tree-indent" />
                    <button type="button" className="tree-toggle" aria-label={`${a.name} ${openA ? "접기" : "펴기"}`} onClick={() => toggle(a.id)}>{openA ? "▾" : "▸"}</button>
                    {a.name} <span className="count">{rows.length}</span>
                    {canWrite && <button type="button" className="text row-menu-button" aria-label={`${a.name} 메뉴`} aria-haspopup="menu" disabled={busy} onClick={open(a.name, areaItems)}>⋯</button>}
                  </td>
                </tr>
              );

              if (!openA) return [areaRow];

              return [areaRow, ...rows.map((t) => {
                const items: MenuItem[] = [
                  { label: "티켓 추가", run: () => act.addTicket(a) },
                  { label: "열기", run: () => act.openTicket(t) },
                  ...(sibling(rows, t, -1) ? [{ label: "위로 옮기기", run: () => act.placeTicket(t, a.id, sibling(rows, t, -1).key) }] : []),
                  ...(sibling(rows, t, 1) ? [{ label: "아래로 옮기기", run: () => act.placeTicket(t, a.id, sibling(rows, t, 2)?.key ?? null) }] : []),
                ];

                return (
                  <tr key={t.id} className="tree-level-3" aria-level={3} tabIndex={0}
                    onContextMenu={open(t.key, items)} onKeyDown={open(t.key, items)} {...handle({ kind: "ticket", t })}
                    {...target(t.id, drag?.kind === "ticket" && drag.t.id !== t.id && drag.t.project.id === t.project.id)}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();

                      if (drag?.kind === "ticket" && drag.t.id !== t.id) act.placeTicket(drag.t, a.id, t.key);

                      endDrag();
                    }}>
                    <td className="fill">
                      <span className="tree-indent" /><span className="tree-indent" />
                      <button type="button" className="ticket-open" onClick={() => act.openTicket(t)}>{t.title}<span className="key">{t.key}</span></button>
                      {canWrite && <button type="button" className="text row-menu-button" aria-label={`${t.key} 메뉴`} aria-haspopup="menu" disabled={busy} onClick={open(t.key, items)}>⋯</button>}
                    </td>
                    <td>{STATUS_LABEL[t.status]}</td>
                    <td>{assigneeText(t)}</td>
                    <td>{t.start_date ?? "—"}</td>
                    <td>{t.due_date ?? "—"}{isOverdue(t) && <> <span className="badge danger">기한 지남</span></>}</td>
                    <td>{PRIORITY_LABEL[t.priority]}</td>
                    {fields.map((f) => <td key={f.id}>{t.custom[f.id] ?? "—"}</td>)}
                  </tr>
                );
              })];
            })];
          })}
        </tbody>
        )}
      </table>
      {menu && (
        <div className="row-menu" role="menu" aria-label={`${menu.title} 메뉴`} style={{ left: menu.x, top: menu.y }}>
          {menu.items.map((i) => <button key={i.label} type="button" role="menuitem" className="text" onClick={() => { setMenu(null); i.run(); }}>{i.label}</button>)}
        </div>
      )}
    </div>
  );
}
