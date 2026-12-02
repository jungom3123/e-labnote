import { useState } from "react";
import { Skeleton, SkeletonCard } from "../feedback/Skeleton";
import { isOverdue, PRIORITY_LABEL, STATUSES, STATUS_LABEL, type Ticket, type TicketStatus } from "./api";

type Props = { tickets: Ticket[]; loading?: boolean; canWrite: boolean; busy: boolean; onMove: (t: Ticket, status: TicketStatus, beforeKey: string | null) => void; onOpen: (t: Ticket) => void };

/** 티켓 보드(T52-d, A-217): 상태 세 열. 카드를 끌어 다른 열·카드 앞에 놓고, 끌기 대신 카드의 상태 메뉴를 쓸 수 있다. */
export function TicketBoard({ tickets, loading, canWrite, busy, onMove, onOpen }: Props) {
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

  if (loading) {
    return (
      <Skeleton className="board">
        {STATUSES.map((s) => (
          <div key={s} className="board-col">
            <h3>{STATUS_LABEL[s]}</h3>
            <div className="board-cards"><SkeletonCard frame="board-card" lines={1} /><SkeletonCard frame="board-card" lines={1} /></div>
          </div>
        ))}
      </Skeleton>
    );
  }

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
                  {/* 한 줄(A-225): 제목 · 코드 · 우선순위 · 담당자 · 마감일. 제목을 누르면 상세 창 */}
                  <span className="board-line">
                    <button type="button" className="ticket-open" title={t.title} onClick={() => onOpen(t)}>{t.title}</button>
                    <span className="key">{t.key}</span>
                    {t.priority !== "NONE" && <span>{PRIORITY_LABEL[t.priority]}</span>}
                    {t.assignee && <span>{t.assignee.name}</span>}
                    {t.due_date && <span>{t.due_date}</span>}
                    {isOverdue(t) && <span className="badge danger">기한 지남</span>}
                  </span>
                  {canWrite && (
                    <select className="compact" aria-label={`${t.key} 상태`} value={t.status} disabled={busy} onChange={(e) => onMove(t, STATUSES.find((x) => x === e.target.value) ?? t.status, null)}>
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
