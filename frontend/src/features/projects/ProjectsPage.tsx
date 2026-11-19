import { Hint } from "../nav/Hint";
import { FormEvent, useEffect, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { Folder, FORMAT_LABEL, FormulationFormat, listFolders, listProjects, Project, ProjectStatus, STATUS_LABEL } from "./api";
import { showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { PageHead } from "../nav/PageHead";

const NEXT: Record<ProjectStatus, { to: ProjectStatus; label: string }[]> = {
  ACTIVE: [{ to: "ARCHIVED", label: "보관" }],
  ARCHIVED: [{ to: "ACTIVE", label: "복원" }],
};

// 프로젝트 코드는 영문 대문자·숫자만(소문자는 입력 때 대문자로 바꾼다, A-127)
const CODE_BAD = /[^A-Z0-9]/;

export function ProjectsPage({ isManager }: { isManager: boolean }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const codeBad = CODE_BAD.test(code);

  async function reload() {
    const [p, f] = await Promise.all([listProjects(), listFolders()]);
    setProjects(p);
    setFolders(f);
  }

  useEffect(() => {
    reload().catch((e) => setError(showError(e)));
  }, []);

  async function run<T>(fn: () => Promise<T>) {
    setError("");
    setBusy(true);

    try {
      await fn();
    } catch (e) {
      setError(showError(e));
      setBusy(false);

      return false;
    }

    // 저장은 끝났다. 목록을 다시 못 읽어도 입력은 비워 같은 요청을 새 키로 또 보내지 않게 한다
    await reload().catch((e) => setError(showError(e)));
    setBusy(false);

    return true;
  }

  function addFolder(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const name = String(new FormData(form).get("name"));
    run(() => api.post("/folders", { name }, newRequestKey())).then((ok) => { if (ok) form.reset(); });
  }

  function addProject(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const d = new FormData(form);
    const text = (name: string) => String(d.get(name) ?? ""); // 이 폼에는 파일 입력이 없다

    run(() =>
      api.post("/projects", { code: text("code"), name: text("name"), folder_id: text("folder_id") || null, formulation_format: text("formulation_format") || null }, newRequestKey()),
    ).then((ok) => { if (ok) { form.reset(); setCode(""); } });
  }

  const project = projects.find((p) => p.id === selected);
  const groups: { id: string | null; name: string }[] = [...folders, { id: null, name: "미분류" }];

  return (
    <main className="page">
      <PageHead title="프로젝트 관리하기" coach="프로젝트와 담당자를 관리합니다." />
      <section className="panel" data-step="프로젝트 목록">
        <h2>프로젝트 목록</h2>
        <nav aria-label="프로젝트 폴더" className="stack">
          {groups.map((g) => {
            const items = projects.filter((p) => p.folder_id === g.id);

            if (g.id === null && items.length === 0) return null;

            return (
              <div role="group" aria-label={g.name} key={g.id ?? "none"} className="stack">
                <h3>{g.name}</h3>
                <div className="pick-list">
                  {items.map((p) => (
                    <button key={p.id} className="pick" aria-pressed={p.id === selected} onClick={() => setSelected(p.id)}>
                      {p.code} · {p.name} ({STATUS_LABEL[p.status]})
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </nav>
        <form onSubmit={addFolder} className="field-row">
          <label>새 폴더 이름 <input name="name" required /></label>
          <LoadingButton type="submit" busy={busy}>폴더 추가</LoadingButton>
        </form>
      </section>
      <section className="panel" data-step="새 프로젝트">
        <h2>새 프로젝트</h2>
        <form onSubmit={addProject} className="stack">
          <label>프로젝트 이름 <input data-required name="name" required maxLength={200} /></label>
          <label>
            프로젝트 코드
            <input data-required name="code" required maxLength={50} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
              aria-invalid={codeBad || undefined} aria-describedby={codeBad ? "project-code-error" : undefined} />
          </label>
          {codeBad && <p id="project-code-error" className="field-error">영문 대문자와 숫자만 쓸 수 있습니다.</p>}
          <label>
            생성 위치
            <select name="folder_id" defaultValue="">
              <option value="">미분류</option>
              {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
          <FormatSelect name="formulation_format" defaultValue="" />
          <LoadingButton type="submit" className="primary" busy={busy} disabled={codeBad}>프로젝트 생성</LoadingButton>
        </form>
      </section>
      <Handover projectId={null} />
      {project && <ProjectDetail key={project.id + project.row_version} project={project} folders={folders} run={run} isManager={isManager} />}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}

function ProjectDetail({ project, folders, run, isManager }: { project: Project; folders: Folder[]; run: <T>(fn: () => Promise<T>) => Promise<boolean>; isManager: boolean }) {
  const [folderId, setFolderId] = useState(project.folder_id ?? "");
  const [format, setFormat] = useState(project.formulation_format ?? "");
  const [changing, setChanging] = useState<{ to: ProjectStatus; label: string } | null>(null);

  return (
    <section aria-label="프로젝트 상세" className="panel" data-step="프로젝트 상세">
      <h2>{project.name}</h2>
      <p>코드 {project.code} · 상태 {STATUS_LABEL[project.status]}</p>
      <div className="field-row">
        <label>
          폴더
          <select value={folderId} onChange={(e) => setFolderId(e.target.value)}>
            <option value="">미분류</option>
            {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
        <button onClick={() => run(() => api.patch(`/projects/${project.id}`, { folder_id: folderId || null, expected_row_version: project.row_version }, newRequestKey()))}>
          폴더 이동
        </button>
      </div>
      <div className="field-row">
        {project.formulation_format === "PROJECT_EXP"
          ? <p>형식 3(약어-실험번호-배합번호) · 기존 번호 유지, 새 행은 약어-일련번호(A-49)</p>
          : <FormatSelect value={format} onChange={(e) => setFormat(e.target.value)} />}
        <button disabled={!format || format === project.formulation_format}
          onClick={() => run(() => api.patch(`/projects/${project.id}`, { formulation_format: format, expected_row_version: project.row_version }, newRequestKey()))}>
          형식 저장
        </button>
        <small>첫 배합번호를 발급한 뒤에는 바꿀 수 없습니다.</small>
      </div>
      <Handover projectId={project.id} />
      {isManager && !project.is_common && (
        <div className="actions">
          {NEXT[project.status].map((n) => (
            <button key={n.to} className={n.to === "ARCHIVED" ? "danger" : undefined} onClick={() => setChanging(n)}>{n.label}</button>
          ))}
        </div>
      )}
      {changing && (
        <ConfirmDialog title={`${project.name} 프로젝트를 ${changing.label}할까요?`} reason={{ label: "상태 변경 사유" }} confirmLabel={changing.label}
          tone={changing.to === "ARCHIVED" ? "danger" : "primary"}
          onConfirm={async (reason) => { await run(() => api.post(`/projects/${project.id}/lifecycle`, { target_status: changing.to, expected_version: project.row_version, reason }, newRequestKey())); }}
          onClose={() => setChanging(null)} />
      )}
    </section>
  );
}

type Person = { id: string; display_name: string; is_active: boolean };

type HandoverView = { notes: { note_id: string; display_number: string; workflow_state: string; author: Person; responsible: Person }[]; candidates: Person[] };

const who = (p: Person) => p.display_name + (p.is_active ? "" : " (비활성)");

/** 담당 인계(AT-051): Manager일 때만 보인다(GET이 실패하면 숨김). 초안 내용은 보이지 않고 번호·작성자·담당자만 나온다(A-29). */
function Handover({ projectId }: { projectId: string | null }) {
  const [view, setView] = useState<HandoverView | null>(null);
  const [error, setError] = useState("");

  const load = () => api.get<HandoverView>(projectId ? `/projects/${projectId}/handover` : "/notes/handover").then(setView, () => setView(null));

  useEffect(() => {
    load();
  }, [projectId]);

  async function transfer(e: FormEvent<HTMLFormElement>, row: HandoverView["notes"][number]) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    setError("");

    try {
      await api.post(`/users/${row.responsible.id}/responsibility-transfers`,
        { object_type: "note", object_id: row.note_id, to_user_id: String(d.get("to_user_id")), reason: String(d.get("reason")) }, newRequestKey());
      await load();
    } catch (err) {
      setError(showError(err));
    }
  }

  if (!view) return null;

  return (
    <section aria-label={projectId ? "담당 인계" : "프로젝트 없는 보고서 담당 인계"} className={projectId ? "stack" : "panel"} data-step={projectId ? "담당 인계" : "프로젝트 없는 보고서 담당 인계"}>
      {projectId ? <h3>담당 인계</h3> : <h2>프로젝트 없는 보고서 담당 인계</h2>}
      <p><Hint text="작성 중인 보고서를 다른 Author에게 넘깁니다. 최초 작성자는 그대로 남고, 초안 내용은 여기서 보이지 않습니다." /></p>
      {view.notes.length === 0 && <p>작성 중인 보고서가 없습니다.</p>}
      {view.notes.map((n) => (
        <form key={n.note_id} aria-label={n.display_number} onSubmit={(e) => transfer(e, n)} className="field-row">
          <p>{n.display_number} · 작성 {who(n.author)} · 담당 {who(n.responsible)}</p>
          <label>
            새 담당자
            <select name="to_user_id" required defaultValue="">
              <option value="" disabled>선택</option>
              {view.candidates.filter((c) => c.id !== n.responsible.id).map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}
            </select>
          </label>
          <label>인계 사유 <input data-required name="reason" required /></label>
          <button type="submit">인계</button>
        </form>
      ))}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function FormatSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label>
      배합번호 형식
      <select {...props}>
        {/* '기본'은 펼친 목록의 묶음 이름으로만 보이고, 고른 뒤 칸에는 형식 이름만 보인다 */}
        <optgroup label="기본"><option value="">약어-일련번호</option></optgroup>
        {/* SAFETY: FORMAT_LABEL은 Record<FormulationFormat, string>이라 키가 모두 FormulationFormat이다. */ (Object.keys(FORMAT_LABEL) as FormulationFormat[]).filter((f) => f !== "PROJECT_EXP").map((f) => <option key={f} value={f}>{FORMAT_LABEL[f]}</option>)}
      </select>
    </label>
  );
}
