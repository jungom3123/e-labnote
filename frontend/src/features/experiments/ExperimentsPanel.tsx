import { useEffect, useState } from "react";
import { useSubmitKey } from "../measurements/api";
import { listProjects, Project } from "../projects/api";
import { createExperiment, ExperimentSummary, listExperiments } from "./api";
import { ExperimentCombobox, expNo } from "./ExperimentCombobox";
import { isFieldError, showError } from "../feedback/feedback";
import { Wizard } from "../feedback/Wizard";
import { SkeletonRows } from "../feedback/Skeleton";
import { SortTh, useSort } from "../table/sort";
import { seoulDay } from "../dates/seoul";

/** 새 실험 창: 만들면 그 실험 화면으로 간다 */
function NewExperimentDialog({ projects, onClose }: { projects: Project[]; onClose: () => void }) {
  const [projectId, setProjectId] = useState("");
  const [workDate, setWorkDate] = useState(seoulDay());
  const [title, setTitle] = useState("");
  const [source, setSource] = useState<ExperimentSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = useSubmitKey();

  async function create() {
    setBusy(true); setError("");

    try {
      const sig = [projectId, workDate, title, source?.id].join("|");
      const r = await createExperiment({ project_id: projectId, work_date: workDate, title, copy_from: source?.id }, submit.keyFor(sig));

      submit.done();
      location.hash = `#/experiments/${r.id}`;
      onClose();
    } catch (err) {
      if (isFieldError(err)) setError(showError(err));
      else { onClose(); showError(err); }
    } finally {
      setBusy(false);
    }
  }

  const body = (
    <div className="stack">
      <label>프로젝트
        <select data-required value={projectId} onChange={(e) => setProjectId(e.target.value)} required>
          <option value="">선택</option>
          {projects.filter((p) => p.status === "ACTIVE").map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
        </select>
      </label>
      <label>실험일 <input type="date" value={workDate} onChange={(e) => setWorkDate(e.target.value)} required /></label>
      <label>제목 <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} /></label>
      <ExperimentCombobox label="이전 실험에서 불러오기" onPick={setSource} />
    </div>
  );

  return (
    <Wizard title="새 실험" finishLabel="만들기" busy={busy} onFinish={create} onCancel={onClose}
      footNote={error && <p role="alert">{error}</p>}
      steps={[{ name: "새 실험", ready: !!projectId && !!workDate, body }]} />
  );
}

export function ExperimentsPanel({ canWrite }: { canWrite: boolean }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [filterProject, setFilterProject] = useState("");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<ExperimentSummary[]>([]);
  const [listError, setListError] = useState("");
  const [loaded, setLoaded] = useState(false); // 첫 응답(성공·실패)이 왔는가
  const [creating, setCreating] = useState(false);

  const { sorted, sort, toggle } = useSort<ExperimentSummary, "no" | "title" | "date" | "owner" | "status" | "runs">(rows, (x, k) => ({
    no: expNo(x), title: x.title, date: x.work_date, owner: x.owner.display_name, status: x.status, runs: x.run_count,
  })[k]);

  useEffect(() => { listProjects().then(setProjects, () => setProjects([])); }, []);
  useEffect(() => {
    let live = true; // 늦게 온 옛 응답이 새 필터의 결과를 덮지 않게

    const t = setTimeout(() => listExperiments({ projectId: filterProject, q: q.trim() }).then(
      (r) => { if (live) { setRows(r); setListError(""); setLoaded(true); } },
      () => { if (live) { setRows([]); setListError("실험 목록을 불러오지 못했어요."); setLoaded(true); } },
    ), 200);

    return () => { live = false; clearTimeout(t); };
  }, [filterProject, q]);

  return (
    <section aria-label="실험" className="panel">
      <div className="panel-head">
        <h2>실험</h2>
        {canWrite && <button type="button" onClick={() => setCreating(true)}>새 실험</button>}
      </div>
      <div className="field-row">
        <label>프로젝트
          <select value={filterProject} onChange={(e) => setFilterProject(e.target.value)}>
            <option value="">전체</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
          </select>
        </label>
        <label>검색어 <input value={q} onChange={(e) => setQ(e.target.value)} /></label>
      </div>
      {listError && <p role="alert">{listError}</p>}
      <div className="scroll-x sticky-head">
        <table className="data" aria-label="실험 목록">
          <thead>
            <tr>
              <SortTh k="no" sort={sort} onToggle={toggle}>번호</SortTh>
              <SortTh k="title" sort={sort} onToggle={toggle} className="fill">제목</SortTh>
              <SortTh k="date" sort={sort} onToggle={toggle}>실험일</SortTh>
              <SortTh k="owner" sort={sort} onToggle={toggle}>작성자</SortTh>
              <SortTh k="status" sort={sort} onToggle={toggle}>상태</SortTh>
              <SortTh k="runs" sort={sort} onToggle={toggle} className="num">시험 수</SortTh>
            </tr>
          </thead>
          {!loaded ? <SkeletonRows cols={6} /> : (
          <tbody>
            {sorted.map((x) => (
              <tr key={x.id}>
                <td><a href={`#/experiments/${x.id}`}>{expNo(x)}</a></td>
                <td className="fill">{x.title}</td><td>{x.work_date ?? "—"}</td><td>{x.owner.display_name}</td>
                <td>{x.status === "DRAFT" ? "초안" : "제출됨"}</td><td className="num">{x.run_count}</td>
              </tr>
            ))}
            {rows.length === 0 && !listError && <tr><td className="empty" colSpan={6}>실험이 없어요.</td></tr>}
          </tbody>
          )}
        </table>
      </div>
      {creating && <NewExperimentDialog projects={projects} onClose={() => setCreating(false)} />}
    </section>
  );
}
