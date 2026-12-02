import { FormEvent, useEffect, useState } from "react";
import type { JsonBody } from "../../api/client";
import { toDoc } from "../body/doc";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { showError } from "../feedback/feedback";
import { FormDialog, FormDialogCancel } from "../feedback/FormDialog";
import { LoadingButton } from "../feedback/LoadingButton";
import { useRun } from "../feedback/useRun";
import { PageHead } from "../nav/PageHead";
import { listProjects, type Project } from "../projects/api";
import { FieldsDialog } from "./FieldsDialog";
import { TicketBoard } from "./TicketBoard";
import { TicketDialog } from "./TicketDetailPage";
import { TicketTree, type TreeActions } from "./TicketTree";
import {
  createArea, createTicket, deleteArea, listAreas, listAssignees, listFields, listTickets, moveArea, moveTicket, placeTicket, PRIORITIES,
  PRIORITY_LABEL, renameArea, STATUSES, STATUS_LABEL, type Person, type Ticket, type TicketField, type WorkArea,
} from "./api";

type View = "tree" | "board";

type Dialog = { kind: "ticket"; area?: WorkArea } | { kind: "area"; project: Project } | { kind: "rename"; area: WorkArea } | { kind: "delete"; area: WorkArea } | { kind: "fields" };

const VIEW_KEY = "eln:tickets:view";
const savedView = (): View => (localStorage.getItem(VIEW_KEY) === "board" ? "board" : "tree");

/** 티켓(T52·T54·T55): 프로젝트 > 세부 업무 > 티켓 트리와 상태 보드. 거르기는 프로젝트·상태·담당자, 보드는 세부 업무도. 제목을 누르면 상세 창. */
export function TicketsPage({ canWrite, isManager, userId, userName }: { canWrite: boolean; isManager: boolean; userId: string; userName: string }) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loaded, setLoaded] = useState(false); // 첫 reload()가 끝났는가(성공·실패)
  const [projectsDone, setProjectsDone] = useState(false); // 프로젝트 목록 첫 응답이 왔는가
  const [projects, setProjects] = useState<Project[]>([]);
  const [areas, setAreas] = useState<WorkArea[]>([]);
  const [fields, setFields] = useState<TicketField[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [project, setProject] = useState("");
  const [status, setStatus] = useState("");
  const [assignee, setAssignee] = useState("");
  const [area, setArea] = useState(""); // 보드의 세부 업무 거르기(A-225). 빈 값은 전체
  const [opened, setOpened] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [view, setView] = useState<View>(savedView);
  const board = view === "board";

  // 보드는 프로젝트 하나를 본다(Jira 보드처럼): 전체를 고른 채 보드로 바꾸면 첫 프로젝트를 고른다
  const boardProject = board && !project ? projects[0]?.id ?? "" : project;

  const reload = () => (board && !boardProject ? Promise.resolve(setTickets([]))
    : Promise.all([
      listTickets({ project: boardProject, status, assignee, sort: board ? "rank" : "tree" }),
      listAreas(), listFields(),
    ]).then(([t, a, f]) => { setTickets(t); setAreas(a); setFields(f); }));

  const { run, busy, error } = useRun(reload);

  useEffect(() => {
    Promise.all([listProjects(), listAssignees()]).then(([p, a]) => { setProjects(p.filter((x) => x.status === "ACTIVE")); setPeople(a); }, showError).finally(() => setProjectsDone(true));
  }, []);

  useEffect(() => { reload().catch(showError).finally(() => { if (!board || boardProject) setLoaded(true); }); }, [boardProject, status, assignee, board]);

  const choose = (v: View) => {
    localStorage.setItem(VIEW_KEY, v);
    setView(v);

    if (v === "board" && !project && projects[0]) setProject(projects[0].id);
  };

  // 표의 줄은 프로젝트별로 그리므로 프로젝트 목록도 기다린다. 보드인데 프로젝트가 없으면 티켓은 읽을 것이 없다
  const loading = !projectsDone || (!loaded && !(board && !boardProject));
  const close = () => setDialog(null);
  const shown = projects.filter((p) => !project || p.id === project);

  const act: TreeActions = {
    addArea: (p) => setDialog({ kind: "area", project: p }),
    addTicket: (a) => setDialog({ kind: "ticket", area: a }),
    renameArea: (a) => setDialog({ kind: "rename", area: a }),
    deleteArea: (a) => setDialog({ kind: "delete", area: a }),
    placeTicket: (t, areaId, before) => { run(() => placeTicket(t, areaId, before)); },
    moveArea: (a, before) => { run(() => moveArea(a.id, before)); },
    openTicket: (t) => setOpened(t.key),
  };

  const boardAreas = areas.filter((a) => a.project_id === boardProject).sort((x, y) => x.rank - y.rank);
  const boardTickets = area && boardAreas.some((a) => a.id === area) ? tickets.filter((t) => t.work_area.id === area) : tickets;

  return (
    <div className="page">
      <PageHead title="티켓" coach="프로젝트의 세부 업무를 티켓으로 나눠 맡아요. 줄을 우클릭하면 더할 수 있어요.">
        <div className="group" role="group" aria-label="보기 방식">
          <button type="button" aria-pressed={!board} onClick={() => choose("tree")}>목록</button>
          <button type="button" aria-pressed={board} onClick={() => choose("board")}>보드</button>
        </div>
        {isManager && !board && <button type="button" onClick={() => setDialog({ kind: "fields" })}>열 관리</button>}
        {canWrite && <button type="button" className="primary" onClick={() => setDialog({ kind: "ticket" })}>새 티켓</button>}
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
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          </div>
        </div>
        {board && boardAreas.length > 0 && (
          <div className="group area-filter" role="group" aria-label="세부 업무">
            <button type="button" aria-pressed={!area} onClick={() => setArea("")}>전체</button>
            {boardAreas.map((a) => <button key={a.id} type="button" aria-pressed={area === a.id} onClick={() => setArea(a.id)}>{a.name}</button>)}
          </div>
        )}
        {board
          ? <TicketBoard loading={loading} tickets={boardTickets} canWrite={canWrite} busy={busy} onMove={(t, st, before) => { run(() => moveTicket(t, st, before)); }} onOpen={(t) => setOpened(t.key)} />
          : <TicketTree loading={loading} projects={shown} areas={areas} tickets={tickets} fields={fields} canWrite={canWrite} busy={busy} act={act} />}
      </section>
      {error && !dialog && <p role="alert">{error}</p>}
      {dialog?.kind === "ticket" && (
        <NewTicketDialog projects={projects} areas={areas} people={people} userId={userId} start={dialog.area ?? areas.find((a) => a.project_id === project)}
          busy={busy} error={error} onClose={close} onSubmit={(body) => run(() => createTicket(body)).then((ok) => { if (ok) close(); })} />
      )}
      {(dialog?.kind === "area" || dialog?.kind === "rename") && (
        <NameDialog title={dialog.kind === "area" ? `${dialog.project.code} 세부 업무` : "세부 업무 이름"} initial={dialog.kind === "rename" ? dialog.area.name : ""}
          submitLabel={dialog.kind === "area" ? "만들기" : "저장"} busy={busy} error={error} onClose={close}
          onSubmit={(name) => run(() => (dialog.kind === "area" ? createArea(dialog.project.id, name) : renameArea(dialog.area.id, name))).then((ok) => { if (ok) close(); })} />
      )}
      {dialog?.kind === "delete" && (
        <ConfirmDialog title={`'${dialog.area.name}' 세부 업무를 삭제할까요?`} confirmLabel="삭제" tone="danger"
          onConfirm={async () => { await run(() => deleteArea(dialog.area.id)); }} onClose={close} />
      )}
      {dialog?.kind === "fields" && <FieldsDialog fields={fields} onChanged={reload} onClose={close} />}
      {opened && <TicketDialog key={opened} ticketKey={opened} canWrite={canWrite} userId={userId} userName={userName}
        onClose={() => { setOpened(null); reload().catch(showError); }} />}
    </div>
  );
}

type NewTicketProps = {
  projects: Project[]; areas: WorkArea[]; people: Person[]; userId: string; start?: WorkArea; busy: boolean; error: string;
  onClose: () => void; onSubmit: (body: JsonBody) => void;
};

/** 새 티켓(A-222·A-223): 세부 업무와 대표 담당자는 꼭 고른다. 대표 담당자는 처음에 나 */
function NewTicketDialog({ projects, areas, people, userId, start, busy, error, onClose, onSubmit }: NewTicketProps) {
  const [projectId, setProjectId] = useState(start?.project_id ?? "");
  const choices = areas.filter((a) => a.project_id === projectId).sort((x, y) => x.rank - y.rank);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const text = (name: string) => String(d.get(name) ?? "");
    const body = text("description").trim();

    onSubmit({
      work_area_id: text("work_area_id"), title: text("title"), priority: text("priority"), assignee_id: text("assignee_id"),
      start_date: text("start_date") || null, due_date: text("due_date") || null, description: body ? toDoc(body) : null,
    });
  }

  return (
    <FormDialog title="새 티켓" onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <div className="field-row">
          <label>프로젝트
            <select required data-required value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="" disabled>선택</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
            </select>
          </label>
          <label>세부 업무
            <select key={projectId} name="work_area_id" required data-required defaultValue={start?.project_id === projectId ? start.id : ""}>
              <option value="" disabled>선택</option>
              {choices.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
        </div>
        <label>제목 <input name="title" required data-required maxLength={200} /></label>
        <div className="field-row">
          <label>담당자
            <select name="assignee_id" required data-required defaultValue={userId}>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label>우선순위
            <select name="priority" defaultValue="NONE">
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
  );
}

function NameDialog({ title, initial, submitLabel, busy, error, onClose, onSubmit }: {
  title: string; initial: string; submitLabel: string; busy: boolean; error: string; onClose: () => void; onSubmit: (name: string) => void;
}) {
  return (
    <FormDialog title={title} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); onSubmit(String(new FormData(e.currentTarget).get("name") ?? "")); }}>
        <label>이름 <input name="name" required data-required maxLength={100} defaultValue={initial} /></label>
        {error && <p role="alert">{error}</p>}
        <div className="modal-foot"><FormDialogCancel /><LoadingButton type="submit" className="primary" busy={busy}>{submitLabel}</LoadingButton></div>
      </form>
    </FormDialog>
  );
}
