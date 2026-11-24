import { useState } from "react";
import { isOverdue, PRIORITY_LABEL, STATUSES, STATUS_LABEL, ticketHref, type Ticket, type TicketStatus } from "./api";

type Props = { tickets: Ticket[]; canWrite: boolean; busy: boolean; onMove: (t: Ticket, status: TicketStatus, beforeKey: string | null) => void };

/** 티켓 보드(T52-d, A-217): 상태 세 열. 카드를 끌어 다른 열·카드 앞에 놓고, 끌기 대신 카드의 상태 메뉴를 쓸 수 있다. */
export function TicketBoard({ tickets, canWrite, busy, onMove }: Props) {
  const [dragging, setDragging] = useState<Ticket | null>(null);
  const [over, setOver] = useState<TicketStatus | null>(null);

  const drop = (status: TicketStatus, beforeKey: string | null) => {
    const t = dragging;

    setDragging(null);
    setOver(null);

    if (t && beforeKey !== t.key) onMove(t, status, beforeKey);
  };

  const accept = (status: TicketStatus) => (e: React.DragEvent) => {
    if (!dragging) return;

    e.preventDefault();
    setOver(status);
  };

  return (
    <div className="board">
      {STATUSES.map((s) => {
        const cards = tickets.filter((t) => t.status === s).sort((a, b) => a.board_rank - b.board_rank);

        return (
          <section key={s} className="board-col" aria-label={STATUS_LABEL[s]} data-drop-over={over === s || undefined}
            onDragOver={accept(s)} onDragLeave={(e) => {
              const to = e.relatedTarget;

              if (!(to instanceof Node) || !e.currentTarget.contains(to)) setOver(null);
            }}
            onDrop={(e) => { e.preventDefault(); drop(s, null); }}>
            <h3>{STATUS_LABEL[s]} <span className="count">{cards.length}</span></h3>
            <ol className="board-cards">
              {cards.map((t) => (
                <li key={t.id} className="board-card" draggable={canWrite && !busy}
                  onDragStart={(e) => { e.dataTransfer.setData("text/plain", t.key); setDragging(t); }}
                  onDragEnd={() => { setDragging(null); setOver(null); }}
                  onDrop={(e) => { e.preventDefault(); e.stopPropagation(); drop(s, t.key); }}>
                  <a href={ticketHref(t.key)}>{t.key}</a>
                  <span className="title">{t.title}</span>
                  <span className="meta">
                    <span>{PRIORITY_LABEL[t.priority]}</span>
                    {t.assignee && <span>{t.assignee.name}</span>}
                    {t.due_date && <span>{t.due_date}</span>}
                    {isOverdue(t) && <span className="badge danger">기한 지남</span>}
                  </span>
                  {canWrite && (
                    <select aria-label={`${t.key} 상태`} value={t.status} disabled={busy} onChange={(e) => onMove(t, STATUSES.find((x) => x === e.target.value) ?? t.status, null)}>
                      {STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
                    </select>
                  )}
                </li>
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
