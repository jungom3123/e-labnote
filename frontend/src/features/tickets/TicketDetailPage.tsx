import { useEffect, useState } from "react";
import { RichBody } from "../body/RichBody";
import { BodyView } from "../body/BodyView";
import { toDoc, type DocNode } from "../body/doc";
import { seoulMinute } from "../dates/seoul";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { showError, snackbar } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";
import { useRun } from "../feedback/useRun";
import { CommentThread } from "../history/CommentThread";
import { PageHead } from "../nav/PageHead";
import { useTab } from "../workspace/Workspace";
import {
  deleteTicket, getTicket, isOverdue, listAssignees, PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL,
  updateTicket, type Person, type Ticket, type TicketChanges,
} from "./api";

/** 티켓 상세(T52-c, `#/tickets/키`): 오른쪽 칸을 바꾸면 바로 저장, 설명은 `설명 저장`. */
export function TicketDetailPage({ ticketKey, canWrite, userId, userName }: { ticketKey: string; canWrite: boolean; userId: string; userName: string }) {
  const [t, setT] = useState<Ticket | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [body, setBody] = useState<DocNode | null>(null);
  const [title, setTitle] = useState("");
  const [deleting, setDeleting] = useState(false);
  const tab = useTab();

  const load = () => getTicket(ticketKey).then((x) => { setT(x); setTitle(x.title); setBody(toDoc(x.description)); tab?.setTitle(x.key); });
  const { run, busy, error } = useRun(load);

  useEffect(() => {
    load().catch(showError);
    listAssignees().then(setPeople, showError);
  }, [ticketKey]);

  if (!t) return <div className="page" aria-busy="true" />;

  if (t.deleted) return <div className="page"><PageHead title={t.key} /><p role="status">삭제된 티켓이에요.</p></div>;

  const save = (changes: TicketChanges) => run(() => updateTicket(t, changes));
  const bodyDirty = JSON.stringify(body) !== JSON.stringify(toDoc(t.description));

  return (
    <div className="page">
      <PageHead title={t.title} coach="이 티켓이에요."
        meta={isOverdue(t) ? <span className="badge danger">기한 지남</span> : undefined}
        sub={<>{t.key} · {t.project.code} · {t.project.name} · 보고자 {t.reporter.name} · {seoulMinute(t.created_at)}</>}>
        {canWrite && <button type="button" className="danger" onClick={() => setDeleting(true)}>삭제</button>}
      </PageHead>
      {error && <p role="alert">{error}</p>}
      <div className="ticket-detail">
        <section className="panel" aria-labelledby="ticket-body">
          {canWrite && (
            <div className="field-row">
              <label className="fill">제목 <input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /></label>
              <LoadingButton busy={busy} disabled={!title.trim() || title === t.title} onClick={() => save({ title })}>제목 저장</LoadingButton>
            </div>
          )}
          <h2 id="ticket-body">설명</h2>
          {canWrite && body
            ? <>
                <RichBody value={body} onChange={setBody} />
                <div className="actions"><LoadingButton busy={busy} disabled={!bodyDirty} onClick={() => save({ description: body })}>설명 저장</LoadingButton></div>
              </>
            : <BodyView body={t.description} />}
        </section>
        <section className="panel" aria-label="티켓 정보">
          <div className="stack">
            <label>상태
              <select value={t.status} disabled={!canWrite || busy} onChange={(e) => save({ status: STATUSES.find((s) => s === e.target.value) })}>
                {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            </label>
            <label>우선순위
              <select value={t.priority} disabled={!canWrite || busy} onChange={(e) => save({ priority: PRIORITIES.find((p) => p === e.target.value) })}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
              </select>
            </label>
            <label>담당자
              <select value={t.assignee?.id ?? ""} disabled={!canWrite || busy} onChange={(e) => save({ assignee_id: e.target.value || null })}>
                <option value="">없음</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label>시작일 <input type="date" value={t.start_date ?? ""} disabled={!canWrite || busy} onChange={(e) => save({ start_date: e.target.value || null })} /></label>
            <label>마감일 <input type="date" value={t.due_date ?? ""} disabled={!canWrite || busy} onChange={(e) => save({ due_date: e.target.value || null })} /></label>
          </div>
        </section>
      </div>
      <CommentThread path={`/tickets/${t.key}/comments`} userId={userId} userName={userName} noun="댓글" />
      {deleting && (
        <ConfirmDialog title={`${t.key} 티켓을 삭제할까요?`} confirmLabel="삭제" tone="danger"
          onConfirm={async () => {
            if (!(await run(() => deleteTicket(t)))) return;

            snackbar(`${t.key} 티켓을 삭제했어요.`); // 숨은 목록 탭은 다시 읽지 않는다(A-98): 목록의 새로 고침으로 반영된다

            if (tab) tab.close();
            else location.hash = "#/tickets";
          }} onClose={() => setDeleting(false)} />
      )}
    </div>
  );
}
