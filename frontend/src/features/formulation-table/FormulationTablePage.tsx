import { useEffect, useRef, useState } from "react";
import { newRequestKey } from "../../api/client";
import { useSubmitKey } from "../measurements/api";
import { listProjects, Project } from "../projects/api";
import {
  addColumn, addRow, Column, commitPaste, copyTable, createTable, getTable, getTableById, listTables, Preview, previewPaste, Row, saveRow, setUnit, Table, TableSummary, updateTable,
} from "./api";
import { MaterialCombobox } from "./MaterialCombobox";
import { Hint } from "../nav/Hint";
import { IconButton } from "../nav/IconButton";
import { PageHead } from "../nav/PageHead";
import { LauncherIcon } from "../home/icons";
import { startFormulationDrag } from "../workspace/formulationDrag";
import { useTab } from "../workspace/Workspace";
import { showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";

const message = showError;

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
  // 쓰기 컨트롤: Author이면서 표 소유자(소유자 없는 옛 표는 Author 누구나). 서버가 다시 검사한다
  const writable = canWrite && (!table?.owner || table.owner.id === userId);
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
      <PageHead title="배합표 정리하기" coach="프로젝트별 배합표를 정리합니다." />
      <section className="panel" data-step="프로젝트·배합표 고르기">
        <h2>프로젝트·배합표 고르기</h2>
        <div className="field-row">
          <label>
            프로젝트
            <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">선택</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
            </select>
          </label>
          {projectId && (
            <TableSwitcher tables={tables} current={table} canAuthor={canWrite} isOwner={writable} busy={busy} projectId={projectId}
              onSwitch={(id) => { wanted.current = id; void load(); }}
              onSubmit={async (mode, f, key) => {
                if (mode === "create") wanted.current = (await createTable(projectId, f, key)).id;
                else if (mode === "copy" && table?.table_id) wanted.current = (await copyTable(table.table_id, f, key)).table_id;
                else if (table?.table_id) await updateTable(table.table_id, { name: f.name, role: f.role });

                await load();
              }} />
          )}
        </div>
        {projectId && tables.length === 0 && <p>배합표가 없습니다. 먼저 [배합표 추가]에서 표 약어를 정해 배합표를 만드세요.</p>}
      </section>
      {table && tables.length > 0 && (
        <>
          <section aria-label="배합 구성" className="panel" data-step="배합 구성">
            <h2>배합 구성</h2>
            <div role="group" aria-label="단위" className="field-row">
              <span>단위</span>
              {["%", "g"].map((u) => (
                <button key={u} aria-pressed={table.unit === u} disabled={!writable || busy}
                  onClick={() => run(() => setUnit(table, u))}>{u}</button>
              ))}
            </div>
            {canWrite && !writable && table.owner && <p>이 배합표는 {table.owner.display_name}만 작성할 수 있습니다. 복사해서 쓰세요.</p>}
            <TableGrid key={table.table_id ?? "default"} table={table} run={run} busy={busy} canWrite={writable} />
          </section>
          {writable && <PastePanel table={table} onDone={(t) => run(async () => t, (m) => m)} />}
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}

type Mode = "create" | "copy" | "edit";

type Form = { name: string; role: string; code: string };

function TableSwitcher({ tables, current, canAuthor, isOwner, busy, projectId, onSwitch, onSubmit }: {
  tables: TableSummary[]; current: Table | null; canAuthor: boolean; isOwner: boolean; busy: boolean; projectId: string;
  onSwitch: (id: string) => void; onSubmit: (mode: Mode, f: Form, key: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [f, setF] = useState<Form>({ name: "", role: "", code: "" });
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const submit = useSubmitKey();
  const value = current?.table_id ?? "";
  const named = current?.table_id && current.owner !== null; // 이름·역할 수정은 소유자가 있는 표만

  useEffect(() => { setMode(null); setError(""); }, [projectId, value]);

  function open(m: Mode) {
    setError(""); setMode(m);
    setF(m === "create" ? { name: "", role: "", code: "" } : m === "copy" ? { name: `${current?.name ?? ""} 복사`, role: current?.role ?? "", code: "" } : { name: current?.name ?? "", role: current?.role ?? "", code: "" });
  }

  async function go() {
    if (!mode) return;

    setError(""); setWorking(true);

    try {
      await onSubmit(mode, { name: f.name.trim(), role: f.role.trim(), code: f.code.trim() }, submit.keyFor(JSON.stringify([mode, value, f])));
      submit.done(); setMode(null);
    } catch (e) { setError(message(e)); } finally { setWorking(false); }
  }

  return (
    <>
      {tables.length > 0 && (
        <label>
          배합표
          <select aria-label="배합표 선택" value={value} onChange={(e) => onSwitch(e.target.value)}>
            {tables.map((t) => <option key={t.id} value={t.id}>{[t.code, t.name, t.role].filter(Boolean).join(" · ")}</option>)}
          </select>
        </label>
      )}
      {canAuthor && !mode && (
        <>
          <button disabled={busy} onClick={() => open("create")}>배합표 추가</button>
          {named && current.table_id && <button disabled={busy} onClick={() => open("copy")}>배합표 복사</button>}
          {named && isOwner && <button disabled={busy} onClick={() => open("edit")}>이름·역할 수정</button>}
        </>
      )}
      {canAuthor && mode && (
        <div data-step="새 배합표" className="field-row">
          <label>{mode === "edit" ? "배합표 이름" : "새 배합표 이름"} <input data-required value={f.name} maxLength={200} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label>역할(선택) <input value={f.role} maxLength={50} placeholder="상도·하도" onChange={(e) => setF({ ...f, role: e.target.value })} /></label>
          {mode !== "edit" && <label>표 약어 <input data-required value={f.code} maxLength={10} placeholder="영문·숫자 10자 이내" onChange={(e) => setF({ ...f, code: e.target.value })} /></label>}
          <LoadingButton className="primary" busy={working} disabled={!f.name.trim() || (mode !== "edit" && !f.code.trim())} onClick={go}>{mode === "edit" ? "저장" : "만들기"}</LoadingButton>
          <button disabled={working} onClick={() => setMode(null)}>취소</button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}

function TableGrid({ table, run, busy, canWrite }: { table: Table; run: Run; busy: boolean; canWrite: boolean }) {
  const split = !!useTab()?.split; // 선택 칸·끌기는 두 칸으로 볼 때만
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => { if (!split) setSelected([]); }, [split]);
  const [colName, setColName] = useState("");
  const [colKind, setColKind] = useState<Column["kind"]>("NUMBER");
  const [serial, setSerial] = useState("");
  const submit = useSubmitKey();
  const taken = table.columns.flatMap((c) => (c.material_id ? [c.material_id] : []));

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  // 끈 행이 선택에 들어 있으면 선택한 행 전부(표 순서), 아니면 그 행 하나
  const startDrag = (e: React.PointerEvent, r: Row) => {
    // SAFETY: 포인터 이벤트의 target은 항상 Element다.
    if ((e.target as Element).closest("input,button,select,textarea")) return;

    const items = (selected.includes(r.formulation_id) ? table.rows.filter((x) => selected.includes(x.formulation_id)) : [r]).map((x) => ({ id: x.formulation_id, code: x.code }));

    e.preventDefault(); // 글자 선택·기본 끌기가 6px 문턱 전에 끌기를 취소하지 않게
    startFormulationDrag(e, items, table.project_id, (ok) => { if (ok) setSelected((s) => s.filter((id) => !items.some((i) => i.id === id))); });
  };

  return (
    <>
      {split && (
        <p><Hint text="번호 칸을 끌어 실험의 배합 칸에 놓으세요. 여러 행은 먼저 선택하세요. 키보드로는 실험 화면의 ‘배합 고르기’를 씁니다." />{" "}
          <span role="status">{selected.length > 0 && `선택 ${selected.length}개`}</span></p>
      )}
      <table aria-label="배합표">
        <thead>
          <tr>
            {split && <th aria-label="선택" />}
            <th>배합번호</th>
            {table.columns.map((c) => <th key={c.id}>{c.name}{c.kind === "NUMBER" && table.unit ? ` (${table.unit})` : ""}</th>)}
            <th>비고</th>
            <th>버전</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r) => (
            <RowEditor key={`${r.formulation_id}-${r.version_no}`} row={r} columns={table.columns} run={run} busy={busy} canWrite={canWrite}
              drag={split ? { checked: selected.includes(r.formulation_id), toggle: () => toggle(r.formulation_id), start: (e) => startDrag(e, r) } : undefined}
              onCopy={() => run(async () => {
                const res = await addRow(table, { copy_from: r.formulation_id }, submit.keyFor(`copy:${r.formulation_id}`));

                submit.done();

                return res.code;
              }, (code) => `${code}로 복사했습니다.`)} />
          ))}
          {canWrite && <NewRow table={table} run={run} busy={busy} split={split} />}
        </tbody>
      </table>
      {canWrite && (
        <div className="field-row">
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
    </>
  );
}

type Drag = { checked: boolean; toggle: () => void; start: (e: React.PointerEvent) => void };

function RowEditor({ row, columns, run, busy, canWrite, onCopy, drag }: { row: Row; columns: Column[]; run: Run; busy: boolean; canWrite: boolean; onCopy: () => void; drag?: Drag }) {
  const [cells, setCells] = useState<Record<string, string>>(row.cells);
  const [remark, setRemark] = useState(row.remark);
  const dirty = JSON.stringify(cells) !== JSON.stringify(row.cells) || remark !== row.remark;

  return (
    <tr>
      {drag && <td><input type="checkbox" aria-label={`${row.code} 선택`} disabled={!row.version_id} checked={drag.checked} onChange={drag.toggle} /></td>}
      <th scope="row" {...(drag && row.version_id ? { onPointerDown: drag.start, onDragStart: (e: React.DragEvent) => e.preventDefault(), className: "drag-handle" } : {})}>{row.code}</th>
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
            <button disabled={!dirty || busy} onClick={() => run(() => saveRow(row.formulation_id, { cells, remark, expected_version_no: row.version_no }), () => `${row.code} 저장했습니다.`)}>
              저장
            </button>
            <IconButton label={`${row.code} 복사`} icon={<LauncherIcon id="copy" />} disabled={busy || !row.version_id} onClick={onCopy} />
          </>
        )}
      </td>
    </tr>
  );
}

// 마지막 빈 행: 값을 넣고 행을 떠나거나 Enter를 누르면 번호와 값이 한 번에 만들어진다.
function NewRow({ table, run, busy, split }: { table: Table; run: Run; busy: boolean; split: boolean }) {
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
      {split && <td />}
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
    <section className="panel" data-step="기존 시트 붙여넣기">
      <h2>기존 시트 붙여넣기</h2>
      <small className="caption">엑셀·구글 시트에서 첫 행(열 이름)부터 표를 복사해 붙여넣으세요. 숫자 열의 `-`·빈 칸은 0, `16.449 (건조 30분)`의 괄호 안은 비고로 들어갑니다.</small>
      <label>붙여넣을 표 <textarea className="wide" value={text} rows={6} onChange={(e) => { setText(e.target.value); setPreview(null); }} /></label>
      <div className="field-row">
        <div role="group" aria-label="붙여넣기 단위" className="field-row">
          {["%", "g"].map((u) => <button key={u} aria-pressed={unit === u} onClick={() => setUnitChoice(u)}>{u}</button>)}
        </div>
        <button disabled={!text.trim()} onClick={() => runPreview()}>미리보기</button>
      </div>
      {preview && (
        <section aria-label="붙여넣기 미리보기" className="stack">
          <h3>미리보기</h3>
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
          <LoadingButton className="primary" disabled={errors.length > 0 && !skip} onClick={commit}>등록</LoadingButton>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
