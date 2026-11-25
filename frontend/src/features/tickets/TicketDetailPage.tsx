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
  deleteTicket, getTicket, isOverdue, listAreas, listAssignees, listFields, placeTicket, PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL,
  updateTicket, type Person, type Ticket, type TicketChanges, type TicketField, type WorkArea,
} from "./api";

/** 티켓 상세(T52-c, `#/tickets/키`): 오른쪽 칸을 바꾸면 바로 저장, 설명은 `설명 저장`. */
export function TicketDetailPage({ ticketKey, canWrite, userId, userName }: { ticketKey: string; canWrite: boolean; userId: string; userName: string }) {
  const [t, setT] = useState<Ticket | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [areas, setAreas] = useState<WorkArea[]>([]);
  const [fields, setFields] = useState<TicketField[]>([]);
  const [body, setBody] = useState<DocNode | null>(null);
  const [title, setTitle] = useState("");
  const [deleting, setDeleting] = useState(false);
  const tab = useTab();

  const load = () => getTicket(ticketKey).then((x) => { setT(x); setTitle(x.title); setBody(toDoc(x.description)); tab?.setTitle(x.key); });
  const { run, busy, error } = useRun(load);

  useEffect(() => {
    load().catch(showError);
    Promise.all([listAssignees(), listAreas(), listFields()]).then(([p, a, f]) => { setPeople(p); setAreas(a); setFields(f); }, showError);
  }, [ticketKey]);

  if (!t) return <div className="page" aria-busy="true" />;

  if (t.deleted) return <div className="page"><PageHead title={t.key} /><p role="status">삭제된 티켓이에요.</p></div>;

  const save = (changes: TicketChanges) => run(() => updateTicket(t, changes));
  const coIds = t.co_assignees.map((p) => p.id);
  const setCo = (ids: string[]) => save({ co_assignee_ids: ids });
  const doneLocked = !t.can.complete; // 완료로 바꾸거나 푸는 것은 대표 담당자만(A-223)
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
            <label>세부 업무
              <select value={t.work_area.id} disabled={!canWrite || busy} onChange={(e) => run(() => placeTicket(t, e.target.value, null))}>
                {areas.filter((a) => a.project_id === t.project.id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
            <label>상태
              <select value={t.status} disabled={!canWrite || busy || (doneLocked && t.status === "DONE")} onChange={(e) => save({ status: STATUSES.find((s) => s === e.target.value) })}>
                {STATUSES.map((s) => <option key={s} value={s} disabled={s === "DONE" && doneLocked}>{STATUS_LABEL[s]}</option>)}
              </select>
            </label>
            <label>우선순위
              <select value={t.priority} disabled={!canWrite || busy} onChange={(e) => save({ priority: PRIORITIES.find((p) => p === e.target.value) })}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
              </select>
            </label>
            <label>대표 담당자
              <select value={t.assignee?.id ?? ""} disabled={!canWrite || busy || !t.can.transfer} onChange={(e) => save({ assignee_id: e.target.value })}>
                {!t.assignee && <option value="" disabled>선택</option>}
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <div className="ticket-co" role="group" aria-labelledby="ticket-co-title">
              <span id="ticket-co-title" className="ticket-co-title">공동 담당자</span>
              {t.co_assignees.map((p) => (
                <span key={p.id} className="field-row">
                  {p.name}
                  {canWrite && t.can.co_assignees && <button type="button" className="text" aria-label={`${p.name} 빼기`} disabled={busy} onClick={() => setCo(coIds.filter((id) => id !== p.id))}>빼기</button>}
                </span>
              ))}
              {canWrite && t.can.co_assignees && (
                <select aria-label="공동 담당자 더하기" value="" disabled={busy} onChange={(e) => setCo([...coIds, e.target.value])}>
                  <option value="">더하기</option>
                  {people.filter((p) => p.id !== t.assignee?.id && !coIds.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              )}
            </div>
            <label>시작일 <input type="date" value={t.start_date ?? ""} disabled={!canWrite || busy} onChange={(e) => save({ start_date: e.target.value || null })} /></label>
            <label>마감일 <input type="date" value={t.due_date ?? ""} disabled={!canWrite || busy} onChange={(e) => save({ due_date: e.target.value || null })} /></label>
            {fields.map((f) => <CustomField key={f.id} f={f} value={t.custom[f.id] ?? ""} disabled={!canWrite || busy} onSave={(v) => save({ custom: { [f.id]: v || null } })} />)}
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

/** 관리자가 더한 열 한 칸(A-224). 글·숫자는 칸을 떠날 때, 날짜·선택은 고르면 바로 저장한다 */
function CustomField({ f, value, disabled, onSave }: { f: TicketField; value: string; disabled: boolean; onSave: (v: string) => void }) {
  if (f.kind === "SELECT") {
    return (
      <label>{f.name}
        <select value={value} disabled={disabled} onChange={(e) => onSave(e.target.value)}>
          <option value="">—</option>
          {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
          {value && !f.options.includes(value) && <option value={value}>{value}</option>}
        </select>
      </label>
    );
  }

  if (f.kind === "DATE") return <label>{f.name} <input type="date" value={value} disabled={disabled} onChange={(e) => onSave(e.target.value)} /></label>;

  return (
    <label>{f.name}
      <input key={value} defaultValue={value} inputMode={f.kind === "NUMBER" ? "decimal" : undefined} maxLength={200} disabled={disabled}
        onBlur={(e) => { if (e.target.value.trim() !== value) onSave(e.target.value.trim()); }} />
    </label>
  );
}
