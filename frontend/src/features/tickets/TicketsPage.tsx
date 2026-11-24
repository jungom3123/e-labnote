import { FormEvent, useEffect, useState } from "react";
import { toDoc } from "../body/doc";
import { showError } from "../feedback/feedback";
import { FormDialog, FormDialogCancel } from "../feedback/FormDialog";
import { LoadingButton } from "../feedback/LoadingButton";
import { useRun } from "../feedback/useRun";
import { PageHead } from "../nav/PageHead";
import { listProjects, type Project } from "../projects/api";
import { SortTh, type SortState } from "../table/sort";
import { TicketBoard } from "./TicketBoard";
import {
  createTicket, isOverdue, listAssignees, listTickets, moveTicket, PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL, ticketHref,
  type Person, type Ticket, type TicketSort,
} from "./api";

type Col = Exclude<TicketSort, "rank">;

type View = "list" | "board";

const VIEW_KEY = "eln:tickets:view";
const savedView = (): View => (localStorage.getItem(VIEW_KEY) === "board" ? "board" : "list");

/** 티켓 목록(T52, A-216): 거르기·서버 정렬(빈 값은 맨 뒤)·새 티켓 창. */
export function TicketsPage({ canWrite }: { canWrite: boolean }) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [project, setProject] = useState("");
  const [status, setStatus] = useState("");
  const [assignee, setAssignee] = useState("");
  const [sort, setSort] = useState<SortState<Col>>(null);
  const [making, setMaking] = useState(false);
  const [view, setView] = useState<View>(savedView);
  const board = view === "board";

  // 보드는 프로젝트 하나를 본다(Jira 보드처럼): 전체를 고른 채 보드로 바꾸면 첫 프로젝트를 고른다
  const boardProject = board && !project ? projects[0]?.id ?? "" : project;

  const reload = () => (board && !boardProject ? Promise.resolve(setTickets([]))
    : listTickets({ project: boardProject, status, assignee, ...(board ? { sort: "rank" as const } : { sort: sort?.key, dir: sort?.dir }) }).then(setTickets));

  const { run, busy, error } = useRun(reload);

  useEffect(() => {
    Promise.all([listProjects(), listAssignees()]).then(([p, a]) => { setProjects(p.filter((x) => x.status === "ACTIVE")); setPeople(a); }, showError);
  }, []);

  useEffect(() => { reload().catch(showError); }, [boardProject, status, assignee, sort, board]);

  const choose = (v: View) => {
    localStorage.setItem(VIEW_KEY, v);
    setView(v);

    if (v === "board" && !project && projects[0]) setProject(projects[0].id);
  };

  const toggle = (key: Col) => setSort((s) => (s?.key !== key ? { key, dir: "asc" } : s.dir === "asc" ? { key, dir: "desc" } : null));

  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const text = (name: string) => String(d.get(name) ?? "");
    const body = text("description").trim();

    run(() => createTicket({
      project_id: text("project_id"), title: text("title"), priority: text("priority"), assignee_id: text("assignee_id") || null,
      start_date: text("start_date") || null, due_date: text("due_date") || null, description: body ? toDoc(body) : null,
    })).then((ok) => { if (ok) setMaking(false); });
  }

  return (
    <div className="page">
      <PageHead title="티켓" coach="큰 업무를 작은 작업으로 나눠 맡아요.">
        <div className="group" role="group" aria-label="보기 방식">
          <button type="button" aria-pressed={!board} onClick={() => choose("list")}>목록</button>
          <button type="button" aria-pressed={board} onClick={() => choose("board")}>보드</button>
        </div>
        {canWrite && <button type="button" className="primary" onClick={() => setMaking(true)}>새 티켓</button>}
      </PageHead>
      <section className="panel" aria-labelledby="tickets-title">
        <div className="panel-head">
          <h2 id="tickets-title" className="sr-only">티켓</h2>
          <div className="field-row">
            <label>프로젝트
              <select value={boardProject} onChange={(e) => setProject(e.target.value)}>
                {!board && <option value="">전체</option>}
                {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
              </select>
            </label>
            <label>상태
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">전체</option>
                {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            </label>
            <label>담당자
              <select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                <option value="">전체</option>
                <option value="none">없음</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          </div>
        </div>
        {board ? <TicketBoard tickets={tickets} canWrite={canWrite} busy={busy} onMove={(t, st, before) => { run(() => moveTicket(t, st, before)); }} /> : (
          <div className="scroll-x">
            <table className="data" aria-label="티켓">
              <thead>
                <tr>
                  <SortTh k="key" sort={sort} onToggle={toggle}>키</SortTh>
                  <th scope="col" className="fill">제목</th>
                  <SortTh k="status" sort={sort} onToggle={toggle}>상태</SortTh>
                  <SortTh k="priority" sort={sort} onToggle={toggle}>우선순위</SortTh>
                  <SortTh k="assignee" sort={sort} onToggle={toggle}>담당자</SortTh>
                  <SortTh k="due" sort={sort} onToggle={toggle}>마감일</SortTh>
                </tr>
              </thead>
              <tbody>
                {tickets.map((t) => (
                  <tr key={t.id}>
                    <td><a href={ticketHref(t.key)}>{t.key}</a></td>
                    <td className="fill">{t.title}</td>
                    <td>{STATUS_LABEL[t.status]}</td>
                    <td>{PRIORITY_LABEL[t.priority]}</td>
                    <td>{t.assignee?.name ?? "—"}</td>
                    <td>{t.due_date ?? "—"}{isOverdue(t) && <> <span className="badge danger">기한 지남</span></>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {error && !making && <p role="alert">{error}</p>}
      {making && (
        <FormDialog title="새 티켓" onClose={() => setMaking(false)}>
          <form onSubmit={add} className="stack">
            <label>프로젝트
              <select name="project_id" required data-required defaultValue={project}>
                <option value="" disabled>선택</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
              </select>
            </label>
            <label>제목 <input name="title" required data-required maxLength={200} /></label>
            <div className="field-row">
              <label>담당자
                <select name="assignee_id" defaultValue="">
                  <option value="">없음</option>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <label>우선순위
                <select name="priority" defaultValue="MEDIUM">
                  {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
                </select>
              </label>
            </div>
            <div className="field-row">
              <label>시작일 <input type="date" name="start_date" /></label>
              <label>마감일 <input type="date" name="due_date" /></label>
            </div>
            <label>설명 <textarea name="description" rows={4} /></label>
            {error && <p role="alert">{error}</p>}
            <div className="modal-foot"><FormDialogCancel /><LoadingButton type="submit" className="primary" busy={busy}>만들기</LoadingButton></div>
          </form>
        </FormDialog>
      )}
    </div>
  );
}
