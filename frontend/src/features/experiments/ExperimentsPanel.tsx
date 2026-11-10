import { FormEvent, useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import { useSubmitKey } from "../measurements/api";
import { listProjects, Project } from "../projects/api";
import { createExperiment, ExperimentSummary, listExperiments } from "./api";
import { ExperimentCombobox } from "./ExperimentCombobox";

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
const errText = (e: Error) => (e instanceof ApiError ? Object.values(e.fields ?? {}).join(" ") || e.message : "요청을 처리하지 못했습니다.");

export function ExperimentsPanel({ canWrite }: { canWrite: boolean }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [filterProject, setFilterProject] = useState("");
  const [mine, setMine] = useState(false);
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<ExperimentSummary[]>([]);
  const [listError, setListError] = useState("");
  const [projectId, setProjectId] = useState("");
  const [workDate, setWorkDate] = useState(today());
  const [title, setTitle] = useState("");
  const [source, setSource] = useState<ExperimentSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = useSubmitKey();

  useEffect(() => { listProjects().then(setProjects, () => setProjects([])); }, []);
  useEffect(() => {
    let live = true; // 늦게 온 옛 응답이 새 필터의 결과를 덮지 않게

    const t = setTimeout(() => listExperiments({ projectId: filterProject, q: q.trim(), mine }).then(
      (r) => { if (live) { setRows(r); setListError(""); } },
      () => { if (live) { setRows([]); setListError("실험 목록을 불러오지 못했습니다."); } },
    ), 200);

    return () => { live = false; clearTimeout(t); };
  }, [filterProject, q, mine]);

  async function create(ev: FormEvent) {
    ev.preventDefault();
    setBusy(true); setError("");

    try {
      const sig = [projectId, workDate, title, source?.id].join("|");
      const r = await createExperiment({ project_id: projectId, work_date: workDate, title, copy_from: source?.id }, submit.keyFor(sig));
      submit.done();
      location.hash = `#/experiments/${r.id}`;
    } catch (err) {
      setError(err instanceof Error ? errText(err) : "요청을 처리하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="실험" className="panel">
      <h2>실험</h2>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
        <label>프로젝트 필터
          <select value={filterProject} onChange={(e) => setFilterProject(e.target.value)}>
            <option value="">전체</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
          </select>
        </label>
        <label><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> 내 실험만</label>
        <label>실험 검색 <input value={q} onChange={(e) => setQ(e.target.value)} /></label>
      </div>
      {listError && <p role="alert">{listError}</p>}
      <table aria-label="실험 목록">
        <thead><tr><th>번호</th><th>제목</th><th>실험일</th><th>작성자</th><th>상태</th><th>차시 수</th></tr></thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.id}>
              <td><a href={`#/experiments/${x.id}`}>{x.project_code} · {x.code}</a></td>
              <td>{x.title}</td><td>{x.work_date ?? "—"}</td><td>{x.owner.display_name}</td>
              <td>{x.status === "DRAFT" ? "초안" : "제출됨"}</td><td>{x.run_count}</td>
            </tr>
          ))}
          {rows.length === 0 && !listError && <tr><td colSpan={6}>실험이 없습니다.</td></tr>}
        </tbody>
      </table>
      {canWrite && (
        <form onSubmit={create} aria-label="새 실험" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
          <label>프로젝트
            <select value={projectId} onChange={(e) => setProjectId(e.target.value)} required>
              <option value="">선택</option>
              {projects.filter((p) => p.status === "ACTIVE").map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
            </select>
          </label>
          <label>실험일 <input type="date" value={workDate} onChange={(e) => setWorkDate(e.target.value)} required /></label>
          <label>제목(선택) <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} /></label>
          <ExperimentCombobox label="이전 실험에서 불러오기(선택)" onPick={setSource} />
          <button type="submit" className="primary" disabled={busy || !projectId}>만들기</button>
          {error && <span role="alert">{error}</span>}
        </form>
      )}
    </section>
  );
}
