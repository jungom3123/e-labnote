import { Hint } from "../nav/Hint";
import { FormEvent, useEffect, useId, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { Folder, FORMAT_LABEL, FormulationFormat, listFolders, listProjects, Project, ProjectStatus, STATUS_LABEL } from "./api";
import { showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";
import { useRun } from "../feedback/useRun";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { SkeletonRows } from "../feedback/Skeleton";
import { PageHead } from "../nav/PageHead";
import { FormDialog, FormDialogCancel } from "../feedback/FormDialog";

const NEXT: Record<ProjectStatus, { to: ProjectStatus; label: string }[]> = {
  ACTIVE: [{ to: "ARCHIVED", label: "보관" }],
  ARCHIVED: [{ to: "ACTIVE", label: "복원" }],
};

// 프로젝트 코드는 영문 대문자·숫자만(소문자는 입력 때 대문자로 바꾼다, A-127)
const CODE_BAD = /[^A-Z0-9]/;

export function ProjectsPage({ isManager }: { isManager: boolean }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [loaded, setLoaded] = useState(false); // 첫 읽기가 끝났는가(성공·실패)
  const [selected, setSelected] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [making, setMaking] = useState<"project" | "folder" | null>(null); // 열린 입력 창(A-209)
  const [folderFilter, setFolderFilter] = useState("all"); // 표 위 폴더 거르기: all · none(미분류) · 폴더 id
  const codeBad = CODE_BAD.test(code);

  async function reload() {
    const [p, f] = await Promise.all([listProjects(), listFolders()]);
    setProjects(p);
    setFolders(f);
  }

  const { run, busy, error, setError } = useRun(reload);

  useEffect(() => {
    reload().catch((e) => setError(showError(e))).finally(() => setLoaded(true));
  }, []);

  function addFolder(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const name = String(new FormData(form).get("name"));
    run(() => api.post("/folders", { name }, newRequestKey())).then((ok) => { if (ok) { form.reset(); setMaking(null); } });
  }

  function addProject(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const d = new FormData(form);
    const text = (name: string) => String(d.get(name) ?? ""); // 이 폼에는 파일 입력이 없다

    run(() =>
      api.post("/projects", { code: text("code"), name: text("name"), folder_id: text("folder_id") || null, formulation_format: text("formulation_format") || null }, newRequestKey()),
    ).then((ok) => { if (ok) { form.reset(); setCode(""); setMaking(null); } });
  }

  const project = projects.find((p) => p.id === selected);
  const folderName = (id: string | null) => folders.find((f) => f.id === id)?.name ?? "미분류";
  const shown = projects.filter((p) => folderFilter === "all" || (folderFilter === "none" ? p.folder_id === null : p.folder_id === folderFilter));

  return (
    <div className="page">
      {/* 프로젝트는 표, 만들기는 제목 줄 버튼 → 창(A-209) */}
      <PageHead title="프로젝트" coach="프로젝트와 담당자를 관리해요.">
        <button type="button" onClick={() => setMaking("folder")}>폴더 추가</button>
        <button type="button" className="primary" onClick={() => setMaking("project")}>새 프로젝트</button>
      </PageHead>
      <section className="panel" aria-labelledby="projects-title">
        <div className="panel-head">
          <h2 id="projects-title" className="sr-only">프로젝트</h2>
          <label>폴더
            <select aria-label="폴더" value={folderFilter} onChange={(e) => setFolderFilter(e.target.value)}>
              <option value="all">전체</option>
              {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              <option value="none">미분류</option>
            </select>
          </label>
        </div>
        <div className="scroll-x">
          <table className="data" aria-label="프로젝트">
            <thead><tr><th>코드</th><th className="fill">이름</th><th>폴더</th></tr></thead>
            {!loaded ? <SkeletonRows cols={3} /> : (
            <tbody>
              {shown.map((p) => (
                <tr key={p.id} className={p.id === selected ? "picked" : undefined}>
                  <td><button type="button" className="text" aria-label={`${p.code} · ${p.name}`} aria-pressed={p.id === selected} onClick={() => setSelected(p.id)}>{p.code}</button></td>
                  <td className="fill">{p.name}{p.status !== "ACTIVE" && <> <span className="badge">{STATUS_LABEL[p.status]}</span></>}</td>
                  <td>{folderName(p.folder_id)}</td>
                </tr>
              ))}
            </tbody>
            )}
          </table>
        </div>
      </section>
      {making === "folder" && (
        <FormDialog title="폴더 추가" onClose={() => setMaking(null)}>
          <form onSubmit={addFolder} className="stack">
            <label>새 폴더 이름 <input name="name" required className="wide" /></label>
            <div className="modal-foot"><FormDialogCancel /><LoadingButton type="submit" className="primary" busy={busy}>추가</LoadingButton></div>
          </form>
        </FormDialog>
      )}
      {making === "project" && (
        <FormDialog title="새 프로젝트" onClose={() => setMaking(null)}>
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
                <option value="">-</option>
                {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </label>
            <FormatSelect name="formulation_format" defaultValue="" />
            {error && <p role="alert">{error}</p>}
            <div className="modal-foot"><FormDialogCancel /><LoadingButton type="submit" className="primary" aria-label="프로젝트 만들기" busy={busy} disabled={codeBad}>만들기</LoadingButton></div>
          </form>
        </FormDialog>
      )}
      {project && <ProjectDetail key={project.id + project.row_version} project={project} folders={folders} run={run} isManager={isManager} />}
      {error && !making && <p role="alert">{error}</p>}
    </div>
  );
}

function ProjectDetail({ project, folders, run, isManager }: { project: Project; folders: Folder[]; run: <T>(fn: () => Promise<T>) => Promise<boolean>; isManager: boolean }) {
  const [folderId, setFolderId] = useState(project.folder_id ?? "");
  const [format, setFormat] = useState(project.formulation_format ?? "");
  const [changing, setChanging] = useState<{ to: ProjectStatus; label: string } | null>(null);

  return (
    <section aria-label="프로젝트 상세" className="panel">
      <h2>{project.name}</h2>
      <p>{project.code}{project.status !== "ACTIVE" && ` · ${STATUS_LABEL[project.status]}`}</p>
      <div className="field-row">
        <label>
          폴더
          <select value={folderId} onChange={(e) => setFolderId(e.target.value)}>
            <option value="">-</option>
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
