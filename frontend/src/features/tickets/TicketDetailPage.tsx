import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { RichBody } from "../body/RichBody";
import { BodyView } from "../body/BodyView";
import { toDoc, type DocNode } from "../body/doc";
import { seoulMinute } from "../dates/seoul";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { showError, snackbar } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";
import { useRun } from "../feedback/useRun";
import { Bone, Skeleton, SkeletonField } from "../feedback/Skeleton";
import { CommentThread } from "../history/CommentThread";
import { PageHead } from "../nav/PageHead";
import { Facts } from "../nav/Facts";
import { useTab } from "../workspace/Workspace";
import {
  deleteTicket, getTicket, isOverdue, listAreas, listAssignees, listFields, PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL,
  updateTicket, type Person, type Priority, type Ticket, type TicketChanges, type TicketField, type TicketStatus, type WorkArea,
} from "./api";

type Props = { ticketKey: string; canWrite: boolean; userId: string; userName: string };

/** 고치는 중인 값(A-226): 저장 버튼을 누를 때 한 번에 보낸다 */
type Draft = {
  title: string; body: DocNode | null; work_area_id: string; status: TicketStatus; priority: Priority; assignee_id: string;
  co_ids: string[]; start_date: string; due_date: string; custom: Record<string, string>;
};

const draftOf = (t: Ticket): Draft => ({
  title: t.title, body: toDoc(t.description), work_area_id: t.work_area.id, status: t.status, priority: t.priority, assignee_id: t.assignee?.id ?? "",
  co_ids: t.co_assignees.map((p) => p.id), start_date: t.start_date ?? "", due_date: t.due_date ?? "", custom: { ...t.custom },
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** 처음 값과 다른 칸만 보낸다 */
function changesOf(t: Ticket, d: Draft): TicketChanges {
  const o = draftOf(t);
  const c: TicketChanges = {};

  if (d.title !== o.title) c.title = d.title;
  if (!same(d.body, o.body)) c.description = d.body;
  if (d.work_area_id !== o.work_area_id) c.work_area_id = d.work_area_id;
  if (d.status !== o.status) c.status = d.status;
  if (d.priority !== o.priority) c.priority = d.priority;
  if (d.assignee_id !== o.assignee_id) c.assignee_id = d.assignee_id;
  if (!same(d.co_ids, o.co_ids)) c.co_assignee_ids = d.co_ids;
  if (d.start_date !== o.start_date) c.start_date = d.start_date || null;
  if (d.due_date !== o.due_date) c.due_date = d.due_date || null;

  const custom = Object.fromEntries(Object.entries(d.custom).filter(([k, v]) => v !== (o.custom[k] ?? "")).map(([k, v]) => [k, v.trim() || null]));

  if (Object.keys(custom).length) c.custom = custom;

  return c;
}

/** 티켓 상세 화면(`#/tickets/키`). 링크·알림으로 들어올 때 쓴다 */
export function TicketDetailPage(p: Props) {
  return <TicketDetail {...p} />;
}

/** 목록·보드에서 제목을 누르면 뜨는 창(A-225). 닫으면 onClose: 목록은 그때 다시 읽는다(저장이 끝나기 전에 닫아도 놓치지 않게) */
export function TicketDialog({ onClose, ...p }: Props & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);

  return (
    <dialog ref={dialog} className="modal ticket-dialog" aria-label={`티켓 ${p.ticketKey}`} onClose={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-body">
        <TicketDetail {...p} inDialog onDeleted={() => dialog.current?.close()} />
      </div>
    </dialog>
  );
}

/**
 * 알림·멘션 칩의 티켓 링크(`#/tickets/키`)는 탭 대신 하던 화면 위에 티켓 창으로 연다(A-237).
 * 주소를 직접 열거나 Ctrl·가운데 단추로 누르면 지금처럼 상세 화면이다.
 */
export function TicketLinkDialog(p: Omit<Props, "ticketKey">) {
  const [key, setKey] = useState<string | null>(null);

  useEffect(() => {
    const on = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest("a") : null;

      if (!a?.hash.startsWith("#/tickets/") || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;

      e.preventDefault();
      setKey(decodeURIComponent(a.hash.slice("#/tickets/".length)));
    };

    document.addEventListener("click", on);

    return () => document.removeEventListener("click", on);
  }, []);

  return key && <TicketDialog key={key} ticketKey={key} {...p} onClose={() => setKey(null)} />;
}

type DetailProps = Props & { inDialog?: boolean; onDeleted?: () => void };

function TicketDetail({ ticketKey, canWrite, userId, userName, inDialog, onDeleted }: DetailProps) {
  const [t, setT] = useState<Ticket | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [areas, setAreas] = useState<WorkArea[]>([]);
  const [fields, setFields] = useState<TicketField[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false); // 첫 읽기가 실패했다(스켈레톤을 끝낸다)
  const tab = useTab();
  const headId = useId();

  const load = () => getTicket(ticketKey).then((x) => { setT(x); setDraft(draftOf(x)); if (!inDialog) tab?.setTitle(x.key); });
  const { run, busy, error } = useRun(load);

  useEffect(() => {
    load().catch((e) => { setFailed(true); showError(e); });
    Promise.all([listAssignees(), listAreas(), listFields()]).then(([p, a, f]) => { setPeople(p); setAreas(a); setFields(f); }, showError);
  }, [ticketKey]);

  if (!t || !draft) {
    if (failed) return <div className="page" />;

    return (
      <div className="page">
        <Skeleton>
          <Bone kind={inDialog ? "heading" : "title"} short />
          <Bone kind="label" />
          <div className="ticket-detail">
            <section className="panel"><SkeletonField /><Bone /><Bone /><Bone /></section>
            <section className="panel"><div className="stack">{Array.from({ length: 6 }, (_, i) => <SkeletonField key={i} />)}</div></section>
          </div>
        </Skeleton>
      </div>
    );
  }

  const head = (meta?: ReactNode, actions?: ReactNode) => (inDialog
    ? <header className="page-head"><h2>{t.title}</h2>{meta}{actions && <div className="actions">{actions}</div>}</header>
    : <PageHead title={t.title} coach="이 티켓이에요." meta={meta}>{actions}</PageHead>);

  if (t.deleted) return <div className="page">{head()}<p role="status">삭제된 티켓이에요.</p></div>;

  const set = (d: Partial<Draft>) => setDraft({ ...draft, ...d });
  const changes = changesOf(t, draft);
  const dirty = Object.keys(changes).length > 0;
  const off = !canWrite || busy;
  const doneLocked = !t.can.complete; // 완료로 바꾸거나 푸는 것은 대표 담당자만(A-223)

  const save = () => run(() => updateTicket(t, changes)).then((ok) => { if (ok) snackbar("저장했어요."); });

  // 누가 언제 낸 티켓인지 이름을 붙여 적는다(A-225)
  const facts: [string, string][] = [
    ["코드", t.key], ["프로젝트", `${t.project.code} · ${t.project.name}`], ["발행한 사람", t.reporter.name], ["발행 시간", seoulMinute(t.created_at)],
  ];

  return (
    <div className="page">
      {head(isOverdue(t) ? <span className="badge danger">기한 지남</span> : undefined, canWrite && <>
        <button type="button" className="danger" onClick={() => setDeleting(true)}>삭제</button>
        <LoadingButton className="primary" busy={busy} disabled={!dirty || !draft.title.trim()} onClick={save}>저장</LoadingButton>
      </>)}
      <Facts items={facts} />
      {error && <p role="alert">{error}</p>}
      <div className="ticket-detail">
        <section className="panel" aria-label="제목과 설명">
          {canWrite && <label>제목 <input value={draft.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} /></label>}
          <h2>설명</h2>
          {canWrite && draft.body ? <RichBody value={draft.body} onChange={(body) => set({ body })} /> : <BodyView body={t.description} />}
        </section>
        <section className="panel" aria-label="티켓 정보">
          <div className="stack">
            <label>세부 업무
              <select value={draft.work_area_id} disabled={off} onChange={(e) => set({ work_area_id: e.target.value })}>
                {areas.filter((a) => a.project_id === t.project.id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
            <label>상태
              <select value={draft.status} disabled={off || (doneLocked && t.status === "DONE")} onChange={(e) => set({ status: STATUSES.find((s) => s === e.target.value) ?? draft.status })}>
                {STATUSES.map((s) => <option key={s} value={s} disabled={s === "DONE" && doneLocked}>{STATUS_LABEL[s]}</option>)}
              </select>
            </label>
            <label>우선순위
              <select value={draft.priority} disabled={off} onChange={(e) => set({ priority: PRIORITIES.find((p) => p === e.target.value) ?? draft.priority })}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
              </select>
            </label>
            <label>대표 담당자
              <select value={draft.assignee_id} disabled={off || !t.can.transfer} onChange={(e) => set({ assignee_id: e.target.value })}>
                {!draft.assignee_id && <option value="" disabled>선택</option>}
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <div className="ticket-co" role="group" aria-labelledby={`${headId}-co`}>
              <span id={`${headId}-co`} className="ticket-co-title">공동 담당자</span>
              {draft.co_ids.map((id) => {
                const name = people.find((p) => p.id === id)?.name ?? t.co_assignees.find((p) => p.id === id)?.name ?? "";

                return (
                  <span key={id} className="field-row">
                    {name}
                    {canWrite && t.can.co_assignees && <button type="button" className="text" aria-label={`${name} 빼기`} disabled={busy} onClick={() => set({ co_ids: draft.co_ids.filter((x) => x !== id) })}>빼기</button>}
                  </span>
                );
              })}
              {canWrite && t.can.co_assignees && (
                <select aria-label="공동 담당자 더하기" value="" disabled={busy} onChange={(e) => set({ co_ids: [...draft.co_ids, e.target.value] })}>
                  <option value="">-</option>
                  {people.filter((p) => p.id !== draft.assignee_id && !draft.co_ids.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              )}
            </div>
            <label>시작일 <input type="date" value={draft.start_date} disabled={off} onChange={(e) => set({ start_date: e.target.value })} /></label>
            <label>마감일 <input type="date" value={draft.due_date} disabled={off} onChange={(e) => set({ due_date: e.target.value })} /></label>
            {fields.map((f) => <CustomField key={f.id} f={f} value={draft.custom[f.id] ?? ""} disabled={off} onChange={(v) => set({ custom: { ...draft.custom, [f.id]: v } })} />)}
          </div>
        </section>
      </div>
      <CommentThread path={`/tickets/${t.key}/comments`} userId={userId} userName={userName} noun="댓글" />
      {deleting && (
        <ConfirmDialog title={`${t.key} 티켓을 삭제할까요?`} confirmLabel="삭제" tone="danger"
          onConfirm={async () => {
            if (!(await run(() => deleteTicket(t)))) return;

            snackbar(`${t.key} 티켓을 삭제했어요.`); // 숨은 목록 탭은 다시 읽지 않는다(A-98): 목록의 새로 고침으로 반영된다

            if (onDeleted) onDeleted();
            else if (tab) tab.close();
            else location.hash = "#/tickets";
          }} onClose={() => setDeleting(false)} />
      )}
    </div>
  );
}

/** 관리자가 더한 열 한 칸(A-224). 값은 저장 버튼으로 함께 보낸다(A-226) */
function CustomField({ f, value, disabled, onChange }: { f: TicketField; value: string; disabled: boolean; onChange: (v: string) => void }) {
  if (f.kind === "SELECT") {
    return (
      <label>{f.name}
        <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          <option value="">-</option>
          {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
          {value && !f.options.includes(value) && <option value={value}>{value}</option>}
        </select>
      </label>
    );
  }

  if (f.kind === "DATE") return <label>{f.name} <input type="date" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} /></label>;

  return (
    <label>{f.name}
      <input value={value} inputMode={f.kind === "NUMBER" ? "decimal" : undefined} maxLength={200} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
