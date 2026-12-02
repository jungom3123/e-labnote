import { useEffect, useMemo, useState } from "react";
import { newRequestKey } from "../../api/client";
import type { Draft, DraftResponse } from "../daily-notes/api";
import { Project } from "../projects/api";
import { getTable, insertIntoNote, Table } from "./api";
import { showError } from "../feedback/feedback";
import { Wizard, WizardStep } from "../feedback/Wizard";
import { Skeleton, SkeletonLines } from "../feedback/Skeleton";

// 배합표에서 행·열을 골라 노트 본문 끝에 고정 표로 넣는다(원본 전체를 붙이지 않음).
export function ImportDialog(props: {
  draft: Draft;
  projects: Project[];
  prepare: () => Promise<Draft | null>; // 대기 중인 자동저장을 먼저 끝내고 최신 초안을 돌려준다
  onInserted: (res: DraftResponse) => void;
  onCancel: () => void;
}) {
  const [projectId, setProjectId] = useState(props.draft.project_id ?? props.projects[0]?.id ?? "");
  const [table, setTable] = useState<Table | null>(null);
  const [rows, setRows] = useState<Set<string>>(new Set());
  const [cols, setCols] = useState<Set<string>>(new Set());
  const [remark, setRemark] = useState(false);
  const [filter, setFilter] = useState("");
  const [key] = useState(newRequestKey);
  const [error, setError] = useState("");

  useEffect(() => {
    setTable(null); setRows(new Set()); setCols(new Set()); setError("");

    if (!projectId) return;

    let live = true; // 프로젝트를 바꾸면 이전 프로젝트의 늦은 응답은 버린다

    getTable(projectId).then((t) => live && setTable(t), (e) => live && setError(showError(e)));

    return () => { live = false; };
  }, [projectId]);

  const saved = useMemo(() => (table?.rows ?? []).filter((r) => r.version_id), [table]);
  const shown = saved.filter((r) => r.code.toLowerCase().includes(filter.trim().toLowerCase()));

  const toggle = (set: Set<string>, id: string, on: boolean) => {
    const next = new Set(set);

    if (on) next.add(id); else next.delete(id);

    return next;
  };

  async function insert() {
    setError("");

    try {
      const latest = await props.prepare();

      if (!latest) return setError("초안 저장을 먼저 마치세요.");

      const res = await insertIntoNote(latest.note_id, {
        source_project_id: projectId, version_ids: [...rows], column_ids: [...cols], include_remark: remark,
        expected_draft_version: latest.draft_version,
      }, key);

      props.onInserted(res);
    } catch (e) {
      setError(showError(e));
    }
  }

  const steps: WizardStep[] = [
    { name: "배합표 찾기", ready: saved.length > 0, body: (
      <>
        <select aria-label="배합표 프로젝트" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {props.projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
        </select>
        {projectId && !table && !error && <Skeleton><SkeletonLines rows={1} /></Skeleton>}
        {table && saved.length === 0 && <p>이 프로젝트 배합표에 저장된 배합이 없어요.</p>}
      </>
    ) },
    { name: "배합(행)", ready: rows.size > 0, body: (
      <fieldset>
        <legend>배합(행) · 전체 {saved.length}개 중 {rows.size}개 선택</legend>
        <label>번호 찾기 <input value={filter} onChange={(e) => setFilter(e.target.value)} /></label>
        <button type="button" onClick={() => setRows(new Set(shown.map((r) => r.version_id!)))}>보이는 행 모두 선택</button>
        <div>
          {shown.map((r) => (
            <label key={r.version_id} className="wide">
              <input type="checkbox" checked={rows.has(r.version_id!)} onChange={(e) => setRows(toggle(rows, r.version_id!, e.target.checked))} /> {r.code} (v{r.version_no})
            </label>
          ))}
        </div>
      </fieldset>
    ) },
    { name: "항목(열)", ready: cols.size > 0, body: (
      <fieldset>
        <legend>항목(열) · {cols.size}개 선택</legend>
        <div className="actions">
          {(table?.columns ?? []).map((c) => (
            <label key={c.id} className="check-label">
              <input type="checkbox" checked={cols.has(c.id)} onChange={(e) => setCols(toggle(cols, c.id, e.target.checked))} /> {c.name}
            </label>
          ))}
        </div>
        <label className="wide"><input type="checkbox" checked={remark} onChange={(e) => setRemark(e.target.checked)} /> 비고 포함</label>
      </fieldset>
    ) },
    { name: "확인", ready: rows.size > 0 && cols.size > 0, body: (
      <p>
        보고서에 행 {rows.size}개 × 열 {cols.size + (remark ? 1 : 0)}개 표를 넣어요. 고른 값만 이 보고서에 공개되고 배합표 전체는 붙지 않아요.
        {props.draft.project_id && projectId !== props.draft.project_id && " 다른 프로젝트의 값이 이 보고서의 프로젝트에 공개돼요."}
      </p>
    ) },
  ];

  return <Wizard title="배합표에서 불러오기" steps={steps} onCancel={props.onCancel} onFinish={insert} finishLabel="불러오기" footNote={error && <p role="alert">{error}</p>} />;
}
