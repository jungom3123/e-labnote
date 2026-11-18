import { useEffect, useMemo, useState } from "react";
import { newRequestKey } from "../../api/client";
import type { Draft, DraftResponse } from "../daily-notes/api";
import { Project } from "../projects/api";
import { getTable, insertIntoNote, Table } from "./api";
import { showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";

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
    setTable(null); setRows(new Set()); setCols(new Set());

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

  return (
    <div role="dialog" aria-label="배합표에서 불러오기" aria-modal="true" className="dialog">
      <label>
        배합표 프로젝트
        <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {props.projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
        </select>
      </label>
      {table && saved.length === 0 && <p>이 프로젝트 배합표에 저장된 배합이 없습니다.</p>}
      {table && saved.length > 0 && (
        <div style={{ display: "grid", gap: 8 }}>
          <fieldset>
            <legend>배합(행) · 전체 {saved.length}개 중 {rows.size}개 선택</legend>
            <label>번호 찾기 <input value={filter} onChange={(e) => setFilter(e.target.value)} /></label>
            <button type="button" onClick={() => setRows(new Set(shown.map((r) => r.version_id!)))}>보이는 행 모두 선택</button>
            <div style={{ maxHeight: 160, overflowY: "auto" }}>
              {shown.map((r) => (
                <label key={r.version_id} style={{ display: "block" }}>
                  <input type="checkbox" checked={rows.has(r.version_id!)} onChange={(e) => setRows(toggle(rows, r.version_id!, e.target.checked))} /> {r.code} (v{r.version_no})
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>항목(열) · {cols.size}개 선택</legend>
            {table.columns.map((c) => (
              <label key={c.id} style={{ display: "inline-block", marginRight: 12 }}>
                <input type="checkbox" checked={cols.has(c.id)} onChange={(e) => setCols(toggle(cols, c.id, e.target.checked))} /> {c.name}
              </label>
            ))}
            <label style={{ display: "block" }}><input type="checkbox" checked={remark} onChange={(e) => setRemark(e.target.checked)} /> 비고 포함</label>
          </fieldset>
          <p>
            보고서에 행 {rows.size}개 × 열 {cols.size + (remark ? 1 : 0)}개 표를 넣습니다. 고른 값만 이 보고서에 공개되고 배합표 전체는 붙지 않습니다.
            {props.draft.project_id && projectId !== props.draft.project_id && " 다른 프로젝트의 값이 이 보고서의 프로젝트에 공개됩니다."}
          </p>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <div style={{ display: "flex", gap: 8 }}>
        <LoadingButton className="primary" disabled={!rows.size || !cols.size} onClick={insert}>불러오기</LoadingButton>
        <button onClick={props.onCancel}>취소</button>
      </div>
    </div>
  );
}
