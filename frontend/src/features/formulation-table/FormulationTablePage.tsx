import { useEffect, useState } from "react";
import { ApiError, newRequestKey } from "../../api/client";
import { listProjects, Project } from "../projects/api";
import { addColumn, addRow, Column, commitPaste, getTable, Preview, previewPaste, Row, saveRow, setUnit, Table } from "./api";

const message = (cause: unknown) => (cause instanceof ApiError ? [cause.message, ...Object.values(cause.fields)].join(" ") : String(cause));

// SC-12: 프로젝트 배합표. 기존 시트 붙여넣기 이관(1회성) + 입력 폼(행·열 추가, 단위 % / g).
export function FormulationTablePage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [table, setTable] = useState<Table | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => { listProjects().then(setProjects, () => setProjects([])); }, []);

  async function load(id = projectId) {
    setError("");

    if (!id) return setTable(null);

    try { setTable(await getTable(id)); } catch (e) { setError(message(e)); }
  }

  useEffect(() => { void load(); }, [projectId]);

  async function run<T>(fn: () => Promise<T>, done?: string) {
    setError(""); setNotice("");

    try {
      await fn();

      if (done) setNotice(done);
      await load();
    } catch (e) {
      setError(message(e));
    }
  }

  return (
    <main className="page">
      <h1>배합표 정리하기</h1>
      <label>
        프로젝트
        <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">선택</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
        </select>
      </label>
      {table && (
        <>
          <div role="group" aria-label="단위" style={{ display: "flex", gap: 8, alignItems: "center", margin: "12px 0" }}>
            <span>단위</span>
            {["%", "g"].map((u) => (
              <button key={u} aria-pressed={table.unit === u} className={table.unit === u ? "primary" : ""}
                onClick={() => run(() => setUnit(table.project_id, u))}>{u}</button>
            ))}
            {!table.format && <small>배합번호 형식이 없어 행 추가를 할 수 없습니다. 프로젝트 화면에서 형식을 고르세요.</small>}
          </div>
          <TableGrid table={table} run={run} />
          <PastePanel table={table} onDone={(t) => run(async () => t, t)} />
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}

function TableGrid({ table, run }: { table: Table; run: <T>(fn: () => Promise<T>, done?: string) => Promise<void> }) {
  const [colName, setColName] = useState("");
  const [colKind, setColKind] = useState<Column["kind"]>("NUMBER");
  const [experiment, setExperiment] = useState("");
  const [serial, setSerial] = useState("");
  const exp = table.format === "PROJECT_EXP";

  return (
    <section aria-label="배합 구성">
      <table aria-label="배합표">
        <thead>
          <tr>
            <th>배합번호</th>
            {table.columns.map((c) => <th key={c.id}>{c.name}{c.kind === "NUMBER" && table.unit ? ` (${table.unit})` : ""}</th>)}
            <th>비고</th>
            <th>버전</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r) => <RowEditor key={`${r.formulation_id}-${r.version_no}`} row={r} columns={table.columns} run={run} />)}
        </tbody>
      </table>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end", marginTop: 8 }}>
        {exp && <label>실험번호(비우면 오늘 T+yymmdd) <input value={experiment} onChange={(e) => setExperiment(e.target.value)} /></label>}
        <label>일련번호 직접 입력(선택) <input inputMode="numeric" value={serial} onChange={(e) => setSerial(e.target.value)} style={{ width: 96 }} /></label>
        <button disabled={!table.format} onClick={() => run(async () => {
          await addRow(table.project_id, { experiment_code: exp ? experiment : undefined, serial: serial ? Number(serial) : undefined });
          setSerial("");
        })}>행 (+)</button>
        <label>새 열 이름 <input value={colName} onChange={(e) => setColName(e.target.value)} /></label>
        <label>
          종류
          <select value={colKind} onChange={(e) => /* SAFETY: 선택지는 Column["kind"] 값으로만 만든다. */ setColKind(e.target.value as Column["kind"])}>
            <option value="NUMBER">숫자(양)</option>
            <option value="TEXT">글자</option>
          </select>
        </label>
        <button disabled={!colName.trim()} onClick={() => run(async () => { await addColumn(table.project_id, colName.trim(), colKind); setColName(""); })}>열 (+)</button>
      </div>
    </section>
  );
}

function RowEditor({ row, columns, run }: { row: Row; columns: Column[]; run: <T>(fn: () => Promise<T>, done?: string) => Promise<void> }) {
  const [cells, setCells] = useState<Record<string, string>>(row.cells);
  const [remark, setRemark] = useState(row.remark);
  const dirty = JSON.stringify(cells) !== JSON.stringify(row.cells) || remark !== row.remark;

  return (
    <tr>
      <th scope="row">{row.code}</th>
      {columns.map((c) => (
        <td key={c.id}>
          <input aria-label={`${row.code} ${c.name}`} value={cells[c.id] ?? ""} inputMode={c.kind === "NUMBER" ? "decimal" : undefined}
            onChange={(e) => setCells({ ...cells, [c.id]: e.target.value })} style={{ width: c.kind === "NUMBER" ? 88 : 128 }} />
        </td>
      ))}
      <td><input aria-label={`${row.code} 비고`} value={remark} onChange={(e) => setRemark(e.target.value)} style={{ width: 160 }} /></td>
      <td>{row.version_no ? `v${row.version_no}` : "—"}</td>
      <td>
        <button disabled={!dirty} onClick={() => run(() => saveRow(row.formulation_id, { cells, remark, expected_version_no: row.version_no }), `${row.code} 저장했습니다.`)}>
          저장
        </button>
      </td>
    </tr>
  );
}

function PastePanel({ table, onDone }: { table: Table; onDone: (notice: string) => void }) {
  const [text, setText] = useState("");
  const [unit, setUnitChoice] = useState(table.unit || "g");
  const [numberColumn, setNumberColumn] = useState<number | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [skip, setSkip] = useState(false);
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState("");
  const errors = preview?.rows.filter((r) => r.error) ?? [];
  const headers = text.split(/\r?\n/)[0]?.split("\t") ?? [];

  async function runPreview(col = numberColumn) {
    setError("");

    try { setPreview(await previewPaste(table.project_id, text, col)); } catch (e) { setError(message(e)); }
  }

  async function commit() {
    setError("");

    try {
      const r = await commitPaste(table.project_id, { text, unit, number_column: preview?.number_column ?? null, skip_error_rows: skip }, key);
      setText(""); setPreview(null); setKey(newRequestKey());
      onDone(`${r.created}개 행을 등록했습니다.${r.skipped.length ? ` 건너뛴 행 ${r.skipped.length}개.` : ""}`);
    } catch (e) { setError(message(e)); }
  }

  return (
    <details style={{ marginTop: 24 }}>
      <summary>기존 시트 붙여넣기(이관)</summary>
      <small className="caption">엑셀·구글 시트에서 첫 행(열 이름)부터 표를 복사해 붙여넣으세요. 숫자 열의 `-`·빈 칸은 0, `16.449 (건조 30분)`의 괄호 안은 비고로 들어갑니다.</small>
      <label>붙여넣을 표 <textarea value={text} rows={6} onChange={(e) => { setText(e.target.value); setPreview(null); }} style={{ width: "100%" }} /></label>
      <div style={{ display: "flex", gap: 8, alignItems: "end", flexWrap: "wrap" }}>
        <div role="group" aria-label="붙여넣기 단위" style={{ display: "flex", gap: 4 }}>
          {["%", "g"].map((u) => <button key={u} aria-pressed={unit === u} className={unit === u ? "primary" : ""} onClick={() => setUnitChoice(u)}>{u}</button>)}
        </div>
        <button disabled={!text.trim()} onClick={() => runPreview()}>미리보기</button>
      </div>
      {preview && (
        <section aria-label="붙여넣기 미리보기">
          <label>
            배합번호 열
            <select value={preview.number_column} onChange={(e) => { const c = Number(e.target.value); setNumberColumn(c); void runPreview(c); }}>
              {headers.map((h, i) => <option key={i} value={i}>{h || `열 ${i + 1}`}</option>)}
            </select>
          </label>
          <p>행 {preview.rows.length}개 · 열 {preview.columns.length}개 · 오류 행 {errors.length}개</p>
          <table>
            <thead>
              <tr>
                <th>행</th><th>{preview.number_column_name}</th>
                {preview.columns.map((c) => <th key={c.id}>{c.name} · {c.kind === "NUMBER" ? "숫자" : "글자"}</th>)}
                <th>비고</th><th>확인</th>
              </tr>
            </thead>
            <tbody>
              {preview.rows.map((r) => (
                <tr key={r.line}>
                  <td>{r.line}</td><td>{r.code}</td>
                  {preview.columns.map((c) => <td key={c.id}>{r.cells[c.id]}</td>)}
                  <td>{r.remark}</td><td>{r.error || "정상"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {errors.length > 0 && (
            <label><input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} /> 오류 행 {errors.length}개를 건너뛰고 등록</label>
          )}
          <button className="primary" disabled={errors.length > 0 && !skip} onClick={commit}>등록</button>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
