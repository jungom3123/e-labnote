import { Hint } from "../nav/Hint";
import { FormEvent, useEffect, useId, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { Folder, FORMAT_LABEL, FormulationFormat, listFolders, listProjects, Project, ProjectStatus, STATUS_LABEL } from "./api";
import { showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";
import { useRun } from "../feedback/useRun";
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
  const [code, setCode] = useState("");
  const codeBad = CODE_BAD.test(code);

  async function reload() {
    const [p, f] = await Promise.all([listProjects(), listFolders()]);
    setProjects(p);
    setFolders(f);
  }

  const { run, busy, error, setError } = useRun(reload);

  useEffect(() => {
    reload().catch((e) => setError(showError(e)));
  }, []);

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
      <PageHead title="프로젝트" coach="프로젝트와 담당자를 관리해요." />
      <section className="panel" data-step="프로젝트">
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
                      {p.code} · {p.name}{p.status !== "ACTIVE" && ` (${STATUS_LABEL[p.status]})`}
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
          <label>이름 <input aria-label="프로젝트 이름" data-required name="name" required maxLength={200} /></label>
          <label>
            코드
            <input aria-label="프로젝트 코드" data-required name="code" required maxLength={50} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
              aria-invalid={codeBad || undefined} aria-describedby="project-code-error" />
          </label>
          <p id="project-code-error" className="field-msg" aria-live="polite">{codeBad ? "영문 대문자와 숫자만 쓸 수 있어요." : ""}</p>
          <label>
            생성 위치
            <select name="folder_id" defaultValue="">
              <option value="">미분류</option>
              {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
          <FormatSelect name="formulation_format" defaultValue="" />
          <LoadingButton type="submit" className="primary" aria-label="프로젝트 만들기" busy={busy} disabled={codeBad}>만들기</LoadingButton>
        </form>
      </section>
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
      <p>{project.code}{project.status !== "ACTIVE" && ` · ${STATUS_LABEL[project.status]}`}</p>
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
          ? <p data-keep-caption>형식 3(약어-실험번호-배합번호) · 기존 번호 유지, 새 행은 약어-일련번호(A-49)</p>
          : <FormatSelect hint="첫 배합번호를 발급한 뒤에는 바꿀 수 없어요." value={format} onChange={(e) => setFormat(e.target.value)} />}
        <button disabled={!format || format === project.formulation_format}
          onClick={() => run(() => api.patch(`/projects/${project.id}`, { formulation_format: format, expected_row_version: project.row_version }, newRequestKey()))}>
          형식 저장
        </button>
      </div>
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

function FormatSelect({ hint, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & { hint?: string }) {
  const id = useId();

  return (
    <div className="field">
      <span className="label-row"><label htmlFor={id}>배합번호 형식</label>{hint && <Hint kind="info" text={hint} />}</span>
      <select id={id} {...props}>
        {/* '기본'은 펼친 목록의 묶음 이름으로만 보이고, 고른 뒤 칸에는 형식 이름만 보인다 */}
        <optgroup label="기본"><option value="">약어-일련번호</option></optgroup>
        {/* SAFETY: FORMAT_LABEL은 Record<FormulationFormat, string>이라 키가 모두 FormulationFormat이다. */ (Object.keys(FORMAT_LABEL) as FormulationFormat[]).filter((f) => f !== "PROJECT_EXP").map((f) => <option key={f} value={f}>{FORMAT_LABEL[f]}</option>)}
      </select>
    </div>
  );
}
