import { FormEvent, useEffect, useState } from "react";
import { api, ApiError, newRequestKey } from "../../api/client";
import { Folder, FORMAT_LABEL, FormulationFormat, listFolders, listProjects, Project, ProjectStatus, STATUS_LABEL } from "./api";

const NEXT: Record<ProjectStatus, { to: ProjectStatus; label: string }[]> = {
  ACTIVE: [{ to: "CLOSED", label: "종료" }, { to: "ARCHIVED", label: "보관" }],
  CLOSED: [{ to: "ACTIVE", label: "재개" }, { to: "ARCHIVED", label: "보관" }],
  ARCHIVED: [{ to: "ACTIVE", label: "복원" }],
};

export function ProjectsPage({ canCreate }: { canCreate: boolean }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function reload() {
    const [p, f] = await Promise.all([listProjects(), listFolders()]);
    setProjects(p);
    setFolders(f);
  }

  useEffect(() => {
    reload().catch((e) => setError(e.message));
  }, []);

  async function run<T>(fn: () => Promise<T>) {
    setError("");

    try {
      await fn();
      await reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }

  function addFolder(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const name = String(new FormData(form).get("name"));
    run(() => api.post("/folders", { name }, newRequestKey())).then(() => form.reset());
  }

  function addProject(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const d = new FormData(form);
    const text = (name: string) => String(d.get(name) ?? ""); // 이 폼에는 파일 입력이 없다

    run(() =>
      api.post("/projects", { code: text("code"), name: text("name"), folder_id: text("folder_id") || null, formulation_format: text("formulation_format") || null }, newRequestKey()),
    ).then(() => form.reset());
  }

  const project = projects.find((p) => p.id === selected);
  const groups: { id: string | null; name: string }[] = [...folders, { id: null, name: "미분류" }];

  return (
    <main className="page">
      <div>
        <h1>프로젝트</h1>
        <nav aria-label="프로젝트 폴더">
          {groups.map((g) => {
            const items = projects.filter((p) => p.folder_id === g.id);

            if (g.id === null && items.length === 0) return null;

            return (
              <div role="group" aria-label={g.name} key={g.id ?? "none"}>
                <strong>{g.name}</strong>
                {items.map((p) => (
                  <button key={p.id} aria-pressed={p.id === selected} onClick={() => setSelected(p.id)}
                    style={{ display: "block", marginLeft: 12, fontWeight: p.id === selected ? "bold" : undefined }}>
                    {p.code} · {p.name} ({STATUS_LABEL[p.status]})
                  </button>
                ))}
              </div>
            );
          })}
        </nav>
        {canCreate && (
          <>
            <form onSubmit={addFolder} style={{ marginTop: 16 }}>
              <label>새 폴더 이름 <input name="name" required /></label>
              <button type="submit">폴더 추가</button>
            </form>
            <form onSubmit={addProject} style={{ marginTop: 16, display: "grid", gap: 4 }}>
              <label>프로젝트 코드 <input name="code" required maxLength={50} /></label>
              <label>프로젝트 이름 <input name="name" required maxLength={200} /></label>
              <label>
                생성 위치
                <select name="folder_id" defaultValue="">
                  <option value="">미분류</option>
                  {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </label>
              <FormatSelect name="formulation_format" defaultValue="" />
              <button type="submit" className="primary">프로젝트 생성</button>
            </form>
          </>
        )}
      </div>
      {project && <ProjectDetail key={project.id + project.row_version} project={project} folders={folders} run={run} />}
      {error && <p role="alert" style={{ gridColumn: "1 / -1" }}>{error}</p>}
    </main>
  );
}

function ProjectDetail({ project, folders, run }: { project: Project; folders: Folder[]; run: <T>(fn: () => Promise<T>) => Promise<void> }) {
  const [folderId, setFolderId] = useState(project.folder_id ?? "");
  const [reason, setReason] = useState("");
  const [format, setFormat] = useState(project.formulation_format ?? "");

  return (
    <section aria-label="프로젝트 상세" style={{ display: "grid", gap: 8, alignContent: "start" }}>
      <h2>{project.name}</h2>
      <p>코드 {project.code} · 상태 {STATUS_LABEL[project.status]}</p>
      <div>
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
      <div>
        <FormatSelect value={format} onChange={(e) => setFormat(e.target.value)} />
        <button disabled={!format || format === project.formulation_format}
          onClick={() => run(() => api.patch(`/projects/${project.id}`, { formulation_format: format, expected_row_version: project.row_version }, newRequestKey()))}>
          형식 저장
        </button>
        <small style={{ display: "block" }}>첫 배합번호를 발급한 뒤에는 바꿀 수 없습니다.</small>
      </div>
      {!project.is_common && (
        <div>
          <label>상태 변경 사유 <input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          {NEXT[project.status].map((n) => (
            <button key={n.to} disabled={!reason.trim()}
              onClick={() => run(() => api.post(`/projects/${project.id}/lifecycle`, { target_status: n.to, expected_version: project.row_version, reason }, newRequestKey()))}>
              {n.label}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function FormatSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label>
      배합번호 형식
      <select {...props} style={{ display: "block", maxWidth: "100%" }}>
        <option value="">나중에 정함</option>
        {/* SAFETY: FORMAT_LABEL은 Record<FormulationFormat, string>이라 키가 모두 FormulationFormat이다. */ (Object.keys(FORMAT_LABEL) as FormulationFormat[]).map((f) => <option key={f} value={f}>{FORMAT_LABEL[f]}</option>)}
      </select>
    </label>
  );
}
