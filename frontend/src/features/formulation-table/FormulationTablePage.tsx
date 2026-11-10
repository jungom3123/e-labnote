import { useEffect, useRef, useState } from "react";
import { ApiError, newRequestKey } from "../../api/client";
import { useSubmitKey } from "../measurements/api";
import { listProjects, Project } from "../projects/api";
import {
  addColumn, addRow, Column, commitPaste, createTable, getTable, getTableById, listTables, Preview, previewPaste, Row, saveRow, setUnit, Table, TableSummary,
} from "./api";
import { MaterialCombobox } from "./MaterialCombobox";

const message = (cause: unknown) => (cause instanceof ApiError ? [cause.message, ...Object.values(cause.fields)].join(" ") : String(cause));

type Run = <T>(fn: () => Promise<T>, done?: (r: T) => string) => Promise<boolean>;

// SC-12: 프로젝트 배합표. 표 여러 개, 원료 열, 빈 행 저장·행 복사, 기존 시트 붙여넣기 이관. 쓰기 컨트롤은 Author에게만 보이고 서버가 다시 검사한다.
export function FormulationTablePage({ canWrite, userId }: { canWrite: boolean; userId: string }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [tables, setTables] = useState<TableSummary[]>([]);
  const [table, setTable] = useState<Table | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const wanted = useRef(""); // 고른 표 ID. 비면 첫 표
  const seq = useRef(0); // 늦게 온 옛 응답이 새 선택을 덮지 않게

  useEffect(() => { listProjects().then(setProjects, () => setProjects([])); }, []);

  async function load(id = projectId) {
    setError("");

    if (!id) {
      seq.current++;
      setTables([]);

      return setTable(null);
    }

    const n = ++seq.current;

    try {
      const list = await listTables(id);
      const pick = list.find((t) => t.id === wanted.current) ?? list[0];
      const next = pick ? await getTableById(pick.id) : await getTable(id);

      if (n !== seq.current) return;

      wanted.current = pick?.id ?? "";
      setTables(list);
      setTable(next);
    } catch (e) { setError(message(e)); }
  }

  useEffect(() => { wanted.current = ""; void load(); }, [projectId]);

  const run: Run = async (fn, done) => {
    setError(""); setNotice(""); setBusy(true);

    try {
      const r = await fn();

      if (done) setNotice(done(r));
      await load();

      return true;
    } catch (e) {
      setError(message(e));

      return false;
    } finally {
      setBusy(false);
    }
  };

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
      {projectId && (
        <TableSwitcher tables={tables} value={wanted.current} canWrite={canWrite} busy={busy} projectId={projectId}
          onSwitch={(id) => { wanted.current = id; void load(); }}
          onCreate={async (name, role, key) => { const t = await createTable(projectId, { name, role }, key); wanted.current = t.id; await load(); }} />
      )}
      {projectId && tables.length === 0 && table && <p>배합표가 없습니다. 첫 행이나 열을 추가하면 {table.project_code} 배합표가 만들어집니다.</p>}
      {table && (
        <>
          <div role="group" aria-label="단위" style={{ display: "flex", gap: 8, alignItems: "center", margin: "12px 0" }}>
            <span>단위</span>
            {["%", "g"].map((u) => (
              <button key={u} aria-pressed={table.unit === u} className={table.unit === u ? "primary" : ""} disabled={!canWrite || busy}
                onClick={() => run(() => setUnit(table, u))}>{u}</button>
            ))}
          </div>
          <TableGrid key={table.table_id ?? "default"} table={table} run={run} busy={busy} canWrite={canWrite} userId={userId} />
          {canWrite && <PastePanel table={table} onDone={(t) => run(async () => t, (m) => m)} />}
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}

function TableSwitcher({ tables, value, canWrite, busy, projectId, onSwitch, onCreate }: {
  tables: TableSummary[]; value: string; canWrite: boolean; busy: boolean; projectId: string;
  onSwitch: (id: string) => void; onCreate: (name: string, role: string, key: string) => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const submit = useSubmitKey();

  useEffect(() => { setAdding(false); setError(""); }, [projectId]);

  async function create() {
    setError(""); setWorking(true);

    try {
      await onCreate(name.trim(), role.trim(), submit.keyFor(JSON.stringify([name.trim(), role.trim()])));
      submit.done(); setName(""); setRole(""); setAdding(false);
    } catch (e) { setError(message(e)); } finally { setWorking(false); }
  }

  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end", margin: "8px 0" }}>
      {tables.length > 0 && (
        <label>
          배합표
          <select aria-label="배합표 선택" value={value} onChange={(e) => onSwitch(e.target.value)}>
            {tables.map((t) => <option key={t.id} value={t.id}>{t.role ? `${t.name} · ${t.role}` : t.name}</option>)}
          </select>
        </label>
      )}
      {canWrite && !adding && <button disabled={busy} onClick={() => setAdding(true)}>배합표 추가</button>}
      {canWrite && adding && (
        <>
          <label>새 배합표 이름 <input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} /></label>
          <label>역할(선택) <input value={role} maxLength={50} placeholder="상도·하도" onChange={(e) => setRole(e.target.value)} /></label>
          <button className="primary" disabled={working || !name.trim()} onClick={create}>만들기</button>
          <button disabled={working} onClick={() => setAdding(false)}>취소</button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function TableGrid({ table, run, busy, canWrite, userId }: { table: Table; run: Run; busy: boolean; canWrite: boolean; userId: string }) {
  const [colName, setColName] = useState("");
  const [colKind, setColKind] = useState<Column["kind"]>("NUMBER");
  const [serial, setSerial] = useState("");
  const submit = useSubmitKey();
  const taken = table.columns.flatMap((c) => (c.material_id ? [c.material_id] : []));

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
          {table.rows.map((r) => (
            <RowEditor key={`${r.formulation_id}-${r.version_no}`} row={r} columns={table.columns} run={run} busy={busy} canWrite={canWrite} userId={userId}
              onCopy={() => run(async () => {
                const res = await addRow(table, { copy_from: r.formulation_id }, submit.keyFor(`copy:${r.formulation_id}`));

                submit.done();

                return res.code;
              }, (code) => `${code}로 복사했습니다.`)} />
          ))}
          {canWrite && <NewRow table={table} run={run} busy={busy} />}
        </tbody>
      </table>
      {canWrite && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end", marginTop: 8 }}>
          <label>일련번호 직접 입력(선택) <input inputMode="numeric" value={serial} onChange={(e) => setSerial(e.target.value)} style={{ width: 96 }} /></label>
          <button disabled={busy} onClick={() => run(async () => {
            await addRow(table, serial ? { serial: Number(serial) } : {}, submit.keyFor(`row:${serial}`));
            submit.done(); setSerial("");
          })}>행 (+)</button>
          <MaterialCombobox taken={taken} disabled={busy}
            onPick={(m) => run(async () => { await addColumn(table, { material_id: m.id }, submit.keyFor(`col:${m.id}`)); submit.done(); })} />
          <label>원료가 아닌 열 이름 <input value={colName} onChange={(e) => setColName(e.target.value)} /></label>
          <label>
            종류
            <select value={colKind} onChange={(e) => /* SAFETY: 선택지는 Column["kind"] 값으로만 만든다. */ setColKind(e.target.value as Column["kind"])}>
              <option value="NUMBER">숫자(양)</option>
              <option value="TEXT">글자</option>
            </select>
          </label>
          <button disabled={busy || !colName.trim()} onClick={() => run(async () => {
            await addColumn(table, { name: colName.trim(), kind: colKind }, submit.keyFor(`name:${colName.trim()}:${colKind}`));
            submit.done(); setColName("");
          })}>열 (+)</button>
        </div>
      )}
    </section>
  );
}

function RowEditor({ row, columns, run, busy, canWrite, userId, onCopy }: { row: Row; columns: Column[]; run: Run; busy: boolean; canWrite: boolean; userId: string; onCopy: () => void }) {
  const [cells, setCells] = useState<Record<string, string>>(row.cells);
  const [remark, setRemark] = useState(row.remark);
  const dirty = JSON.stringify(cells) !== JSON.stringify(row.cells) || remark !== row.remark;
  const others = !!row.owner_id && !!userId && row.owner_id !== userId;

  return (
    <tr>
      <th scope="row">{row.code}</th>
      {columns.map((c) => (
        <td key={c.id}>
          <input aria-label={`${row.code} ${c.name}`} value={cells[c.id] ?? ""} inputMode={c.kind === "NUMBER" ? "decimal" : undefined} readOnly={!canWrite}
            onChange={(e) => setCells({ ...cells, [c.id]: e.target.value })} style={{ width: c.kind === "NUMBER" ? 88 : 128 }} />
        </td>
      ))}
      <td><input aria-label={`${row.code} 비고`} value={remark} readOnly={!canWrite} onChange={(e) => setRemark(e.target.value)} style={{ width: 160 }} /></td>
      <td>{row.version_no ? `v${row.version_no}` : "—"}</td>
      <td>
        {canWrite && (
          <>
            <button disabled={!dirty || busy || others} onClick={() => run(() => saveRow(row.formulation_id, { cells, remark, expected_version_no: row.version_no }), () => `${row.code} 저장했습니다.`)}>
              저장
            </button>
            {others && <small> 만든 사람만 고칠 수 있습니다</small>}
            <button aria-label={`${row.code} 복사`} disabled={busy || !row.version_id} onClick={onCopy}>복사</button>
          </>
        )}
      </td>
    </tr>
  );
}

// 마지막 빈 행: 값을 넣고 행을 떠나거나 Enter를 누르면 번호와 값이 한 번에 만들어진다.
function NewRow({ table, run, busy }: { table: Table; run: Run; busy: boolean }) {
  const [cells, setCells] = useState<Record<string, string>>({});
  const [remark, setRemark] = useState("");
  const submit = useSubmitKey();
  const first = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const noUnit = !table.unit && table.columns.some((c) => c.kind === "NUMBER");
  const filled = remark.trim() !== "" || Object.values(cells).some((v) => v.trim() !== "");

  async function save() {
    if (!filled || inFlight.current || busy || noUnit) return;

    inFlight.current = true;
    const body = { cells, remark };

    const ok = await run(async () => {
      await addRow(table, body, submit.keyFor(JSON.stringify(body)));
      submit.done(); setCells({}); setRemark("");
    });

    inFlight.current = false;

    if (ok) first.current?.focus();
  }

  const onKeyDown = (e: React.KeyboardEvent) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void save(); } };

  return (
    <tr onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) void save(); }}>
      <th scope="row">(새 행)</th>
      {table.columns.map((c, i) => (
        <td key={c.id}>
          <input ref={i === 0 ? first : undefined} aria-label={`새 행 ${c.name}`} disabled={busy || noUnit} value={cells[c.id] ?? ""} inputMode={c.kind === "NUMBER" ? "decimal" : undefined}
            onKeyDown={onKeyDown} onChange={(e) => setCells({ ...cells, [c.id]: e.target.value })} style={{ width: c.kind === "NUMBER" ? 88 : 128 }} />
        </td>
      ))}
      <td><input aria-label="새 행 비고" disabled={busy || noUnit} value={remark} onKeyDown={onKeyDown} onChange={(e) => setRemark(e.target.value)} style={{ width: 160 }} /></td>
      <td>—</td>
      <td>{noUnit && <small>단위(% / g)를 먼저 고르세요</small>}</td>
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

    try { setPreview(await previewPaste(table, text, col)); } catch (e) { setError(message(e)); }
  }

  async function commit() {
    setError("");

    try {
      const r = await commitPaste(table, { text, unit, number_column: preview?.number_column ?? null, skip_error_rows: skip }, key);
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
