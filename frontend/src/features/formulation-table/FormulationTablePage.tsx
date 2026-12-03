import { useEffect, useRef, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { useSubmitKey } from "../measurements/api";
import { listProjects, Project } from "../projects/api";
import {
  addColumn, addRow, Column, commitPaste, copyTable, createTable, getTable, getTableById, listTables, Material, Preview, previewPaste, Row, saveRow, setUnit, Table, TableSummary, updateTable,
} from "./api";
import { MaterialCombobox } from "./MaterialCombobox";
import { Hint } from "../nav/Hint";
import { IconButton } from "../nav/IconButton";
import { PageHead } from "../nav/PageHead";
import { LauncherIcon } from "../home/icons";
import { startFormulationDrag } from "../workspace/formulationDrag";
import { useTab } from "../workspace/Workspace";
import { banner, isFieldError, showError, snackbar } from "../feedback/feedback";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { LoadingButton } from "../feedback/LoadingButton";
import { Wizard } from "../feedback/Wizard";
import { Bone, Skeleton, SkeletonCard, SkeletonLines } from "../feedback/Skeleton";

const message = showError;

/** 입력칸에 묶이지 않는 오류는 배너로 알린다(showError가 글을 돌려주면 그것도 배너로) */
// oxlint-disable-next-line anti-slop/no-unknown-parameters
function report(e: unknown) {
  const text = showError(e);

  if (text) banner(text);
}

type Run = <T>(fn: () => Promise<T>, done?: (r: T) => string) => Promise<boolean>;

const PASTE_HINT = "엑셀에서 첫 행(열 이름)부터 표를 복사해 붙여넣으세요.\n숫자 열의 '-'과 빈 칸은 0으로, '16.449 (건조 30분)' 같이 괄호 안에 있는 내용은 비고에 들어가요.";

// SC-12: 프로젝트 배합표. 표 여러 개, 원료 열, 새 행 한꺼번에 저장·행 복사, 기존 시트 붙여넣기 이관. 쓰기 컨트롤은 Author에게만 보이고 서버가 다시 검사한다.
export function FormulationTablePage({ canWrite, userId, focus }: { canWrite: boolean; userId: string; focus?: string }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false); // 프로젝트 목록 첫 응답(성공·실패)이 왔는가
  const [projectId, setProjectId] = useState("");
  const [counts, setCounts] = useState<Map<string, number>>(new Map()); // 프로젝트 카드의 배합표 수(A-208)
  const [tables, setTables] = useState<TableSummary[]>([]);
  const [table, setTable] = useState<Table | null>(null);
  const [settled, setSettled] = useState<string | null>(null); // 마지막으로 읽기가 끝난 프로젝트 ID("" = 배합 주소를 풀었으나 프로젝트 없음). null = 아직 없음
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(0); // 저장하지 않은 새 행·수정 중인 행 수
  const [pasteDirty, setPasteDirty] = useState(false); // 붙여넣을 표 칸에 글이 있다
  const tab = useTab();
  const current = useRef(projectId); // 저장 중에 프로젝트를 바꿔도 늦게 끝난 다시 읽기가 지금 프로젝트를 읽게

  current.current = projectId;
  const [discard, setDiscard] = useState<(() => void) | null>(null); // 버리기 확인을 거쳐 실행할 전환
  // 쓰기 컨트롤: Author이면서 표 소유자(소유자 없는 옛 표는 Author 누구나). 서버가 다시 검사한다
  const writable = canWrite && (!table?.owner || table.owner.id === userId);
  const wanted = useRef(""); // 고른 표 ID. 비면 첫 표
  const opening = useRef(""); // 배합 주소로 열 때 고를 표(프로젝트를 고른 뒤 쓴다)
  const seq = useRef(0); // 늦게 온 옛 응답이 새 선택을 덮지 않게

  useEffect(() => { listProjects().then((r) => { setProjects(r); setProjectsLoaded(true); }, () => { setProjects([]); setProjectsLoaded(true); }); }, []);
  useEffect(() => { tab?.setDirty(dirty > 0 || pasteDirty); }, [dirty, pasteDirty]);

  async function load(id = current.current) {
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
      setSettled(id);
    } catch (e) {
      if (n !== seq.current) return; // 늦게 실패한 옛 프로젝트가 지금 상태를 덮지 않게

      setError(message(e));
      setSettled(id);
    }
  }

  useEffect(() => { wanted.current = opening.current; opening.current = ""; void load(); }, [projectId]);
  // 배합 주소(`#/formulations/{id}`, 링크 멘션 FR-035)로 열면 그 배합이 있는 프로젝트·표를 고른다
  useEffect(() => {
    if (!focus) return;

    api.get<{ project_id: string | null; table_id: string | null }>(`/mentions/formulations/${focus}`).then((at) => {
      opening.current = at.table_id ?? "";

      if (at.project_id) setProjectId(at.project_id);
      else setSettled("");
    }, (e) => { setError(message(e)); setSettled(""); });
  }, [focus]);
  // 고르기 전 시작점(A-208): 프로젝트마다 배합표 수. 못 읽은 프로젝트는 수를 비운다
  useEffect(() => {
    if (projectId || !projects.length) return;

    let live = true;

    void Promise.all(projects.map((p) => listTables(p.id).then((l): [string, number] => [p.id, l.length], () => null)))
      .then((r) => { if (live) setCounts(new Map(r.filter((x): x is [string, number] => !!x))); });

    return () => { live = false; };
  }, [projectId, projects]);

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

  // 저장하지 않은 행이 있으면 프로젝트·배합표를 바꾸기 전에 묻는다
  const guard = (go: () => void) => { if (dirty > 0) setDiscard(() => go); else go(); };

  return (
    <div className="page">
      <PageHead title="배합표" coach="프로젝트별 배합표를 정리해요." />
      <section className="panel">
        <div className="field-row">
          <label>
            프로젝트
            <select value={projectId} onChange={(e) => { const v = e.target.value; guard(() => setProjectId(v)); }}>
              <option value="">선택</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
            </select>
          </label>
          {projectId && (
            <TableSwitcher tables={tables} current={table} canAuthor={canWrite} isOwner={writable} busy={busy} guard={guard}
              onSwitch={(id) => guard(() => { wanted.current = id; void load(); })}
              onSubmit={async (mode, f, key) => {
                if (mode === "create") wanted.current = (await createTable(projectId, f, key)).id;
                else if (mode === "copy" && table?.table_id) wanted.current = (await copyTable(table.table_id, f, key)).table_id;
                else if (table?.table_id) await updateTable(table.table_id, { name: f.name, role: f.role });

                await load();
              }} />
          )}
        </div>
        {!projectId && !focus && !projectsLoaded && (
          <Skeleton className="project-cards">
            <SkeletonCard frame="project-card" />
            <SkeletonCard frame="project-card" />
            <SkeletonCard frame="project-card" />
          </Skeleton>
        )}
        {!projectId && projects.length > 0 && (
          <ul className="project-cards" aria-label="프로젝트 고르기">
            {projects.map((p) => (
              <li key={p.id}>
                <button type="button" className="project-card" onClick={() => setProjectId(p.id)}>
                  <strong>{p.code}</strong>
                  <span>{p.name}</span>
                  {counts.has(p.id) && <small>배합표 {counts.get(p.id)}개</small>}
                </button>
              </li>
            ))}
          </ul>
        )}
        {projectId && settled === projectId && tables.length === 0 && <p role="status">배합표가 없어요. <Hint kind="help" text="[배합표 추가]에서 표 약어를 정해 배합표를 만드세요." /></p>}
      </section>
      {(projectId ? !table && settled !== projectId : !!focus && settled === null) && (
        <section className="panel">
          <Skeleton>
            <Bone kind="heading" short />
            <SkeletonLines rows={5} />
          </Skeleton>
        </section>
      )}
      {table && tables.length > 0 && (
        <>
          <TableSection key={table.table_id ?? "default"} table={table} run={run} busy={busy} canWrite={canWrite} writable={writable}
            notify={setNotice} reload={() => load()} onDirty={setDirty} focus={focus} />
          {writable && <PastePanel table={table} onDirty={setPasteDirty} onDone={(t) => run(async () => t, (m) => m)} />}
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {discard && (
        <ConfirmDialog title={`저장하지 않은 행 ${dirty}개를 버릴까요?`} confirmLabel="버리기" onClose={() => setDiscard(null)} onConfirm={() => discard()} />
      )}
    </div>
  );
}

type Mode = "create" | "copy" | "edit";

type Form = { name: string; role: string; code: string };

function TableSwitcher({ tables, current, canAuthor, isOwner, busy, guard, onSwitch, onSubmit }: {
  tables: TableSummary[]; current: Table | null; canAuthor: boolean; isOwner: boolean; busy: boolean; guard: (go: () => void) => void;
  onSwitch: (id: string) => void; onSubmit: (mode: Mode, f: Form, key: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<Mode | null>(null);
  const value = current?.table_id ?? "";
  const named = current?.table_id && current.owner !== null; // 이름·역할 수정은 소유자가 있는 표만

  return (
    <>
      {tables.length > 0 && (
        <label>
          배합표
          <select aria-label="배합표 선택" value={value} onChange={(e) => onSwitch(e.target.value)}>
            {tables.map((t) => <option key={t.id} value={t.id}>{[t.code, t.name, t.role !== t.name && t.role].filter(Boolean).join(" · ")}</option>)}
          </select>
        </label>
      )}
      {canAuthor && (
        <>
          <button disabled={busy} onClick={() => guard(() => setMode("create"))}>배합표 추가</button>
          {named && current.table_id && <button disabled={busy} onClick={() => guard(() => setMode("copy"))}>배합표 복사</button>}
          {named && isOwner && <button disabled={busy} onClick={() => setMode("edit")}>이름·역할 수정</button>}
        </>
      )}
      {mode && <TableDialog mode={mode} current={current} onClose={() => setMode(null)} onSubmit={onSubmit} />}
    </>
  );
}

/** 표 창: 배합표 추가·복사·이름·역할 수정(단계 하나짜리 Wizard) */
function TableDialog({ mode, current, onClose, onSubmit }: { mode: Mode; current: Table | null; onClose: () => void; onSubmit: (mode: Mode, f: Form, key: string) => Promise<void> }) {
  const [f, setF] = useState<Form>(() => mode === "create" ? { name: "", role: "", code: "" }
    : mode === "copy" ? { name: `${current?.name ?? ""} 복사`, role: current?.role ?? "", code: "" }
      : { name: current?.name ?? "", role: current?.role ?? "", code: "" });

  const [errs, setErrs] = useState<Record<string, string>>({});
  const [working, setWorking] = useState(false);
  const submit = useSubmitKey();
  const title = mode === "create" ? "배합표 추가" : mode === "copy" ? "배합표 복사" : "이름·역할 수정";
  const edit = (k: keyof Form, v: string) => { setF({ ...f, [k]: v }); setErrs({ ...errs, [k]: "" }); };
  const err = (k: string) => errs[k] ?? "";

  async function go() {
    setErrs({}); setWorking(true);

    try {
      await onSubmit(mode, { name: f.name.trim(), role: f.role.trim(), code: f.code.trim() }, submit.keyFor(JSON.stringify([mode, current?.table_id, f])));
      submit.done(); onClose();
    } catch (e) {
      if (isFieldError(e) && ["name", "role", "code"].some((k) => k in e.fields)) setErrs(e.fields);
      else { onClose(); report(e); }
    } finally { setWorking(false); }
  }

  const body = (
    <div className="stack">
      <label>배합표 이름 <input aria-required="true" value={f.name} maxLength={200} aria-invalid={!!err("name") || undefined} aria-describedby="tbl-name-msg" onChange={(e) => edit("name", e.target.value)} /></label>
      <p id="tbl-name-msg" className="field-msg" aria-live="polite">{err("name")}</p>
      <label>역할 <input value={f.role} maxLength={50} placeholder="상도·하도" aria-invalid={!!err("role") || undefined} aria-describedby="tbl-role-msg" onChange={(e) => edit("role", e.target.value)} /></label>
      <p id="tbl-role-msg" className="field-msg" aria-live="polite">{err("role")}</p>
      {mode !== "edit" && (
        <>
          <label>표 약어 <input aria-required="true" value={f.code} maxLength={10} placeholder="영문·숫자 10자 이내" aria-invalid={!!err("code") || undefined} aria-describedby="tbl-code-msg" onChange={(e) => edit("code", e.target.value)} /></label>
          <p id="tbl-code-msg" className="field-msg" aria-live="polite">{err("code")}</p>
        </>
      )}
    </div>
  );

  return (
    <Wizard title={title} finishLabel={mode === "edit" ? "저장" : "만들기"} busy={working} onFinish={go} onCancel={onClose}
      steps={[{ name: title, ready: !!f.name.trim() && (mode === "edit" || !!f.code.trim()), body }]} />
  );
}

/** 열 추가 창: 원료 검색 또는 열 이름(둘 중 하나) + 단위(표 단위 / 텍스트) */
function ColumnDialog({ table, onClose, onDone }: { table: Table; onClose: () => void; onDone: () => Promise<void> }) {
  const [material, setMaterial] = useState<Material | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Column["kind"]>("NUMBER");
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [working, setWorking] = useState(false);
  const submit = useSubmitKey();
  const taken = table.columns.flatMap((c) => (c.material_id ? [c.material_id] : []));

  async function go() {
    setErrs({}); setWorking(true);

    const body = material ? { material_id: material.id } : { name: name.trim(), kind };

    try {
      await addColumn(table, body, submit.keyFor(JSON.stringify(body)));
      submit.done(); onClose(); await onDone();
    } catch (e) {
      if (isFieldError(e) && ("material_id" in e.fields || "name" in e.fields)) setErrs(e.fields);
      else { onClose(); report(e); }
    } finally { setWorking(false); }
  }

  const body = (
    <div className="stack">
      <MaterialCombobox taken={taken} disabled={name.trim() !== ""} error={errs.material_id} onLeave={onClose}
        onPick={(m) => {
          setMaterial(m); setErrs({});

          if (m) setName("");
        }} />
      <label>열 이름 <input maxLength={100} value={name} disabled={!!material} aria-invalid={!!errs.name || undefined} aria-describedby="col-name-msg"
        onChange={(e) => { setName(e.target.value); setErrs({}); }} /></label>
      <p id="col-name-msg" className="field-msg" aria-live="polite">{errs.name ?? ""}</p>
      <label>단위
        <select value={material ? "NUMBER" : kind} disabled={!!material} onChange={(e) => /* SAFETY: 선택지는 Column["kind"] 값으로만 만든다. */ setKind(e.target.value as Column["kind"])}>
          <option value="NUMBER">{table.unit}</option>
          <option value="TEXT">텍스트</option>
        </select>
      </label>
    </div>
  );

  return <Wizard title="열 추가" finishLabel="추가" busy={working} onFinish={go} onCancel={onClose} steps={[{ name: "열 추가", ready: !!material || !!name.trim(), body }]} />;
}

type NewRow = { key: string; serial: string; cells: Record<string, string>; remark: string; error: string; bad: string[]; req: string; retry?: boolean }; // retry: 응답을 못 받아 같은 요청키로 다시 보낼 행

const blank = (serial: string): NewRow => ({ key: newRequestKey(), serial, cells: {}, remark: "", error: "", bad: [], req: newRequestKey() });

/** 배합 구성 구역: 단위·표·새 행. 새 행은 표의 `저장`을 누를 때만 서버에 간다. */
function TableSection({ table, run, busy, canWrite, writable, notify, reload, onDirty, focus }: {
  table: Table; run: Run; busy: boolean; canWrite: boolean; writable: boolean; notify: (m: string) => void; reload: () => Promise<void>; onDirty: (n: number) => void; focus?: string;
}) {
  const tab = useTab();
  const split = !!tab?.split; // 선택 칸·끌기는 두 칸으로 볼 때만
  const [selected, setSelected] = useState<string[]>([]);
  const [rows, setRows] = useState<NewRow[]>([]);
  const [editing, setEditing] = useState<string[]>([]); // 풀어서 고치는 중인 저장된 행
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const submit = useSubmitKey();
  const noUnit = !table.unit;
  const off = busy || saving;
  const dirty = rows.length + editing.length;

  useEffect(() => { if (!split) setSelected([]); }, [split]);
  const live = useRef(true); // 버리고 다른 표로 가면 남은 새 행을 보내지 않는다

  useEffect(() => { onDirty(dirty); }, [dirty]);
  useEffect(() => { // StrictMode의 두 번째 마운트에서 다시 켠다
    live.current = true;

    return () => { live.current = false; onDirty(0); };
  }, []);

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const code = (serial: string) => `${table.number_prefix}${String(Number(serial)).padStart(table.serial_width, "0")}`;

  // 보내기 전 검사: 일련번호 형식, 저장된 행·위쪽 새 행과의 중복
  const problem = (r: NewRow, i: number): string => {
    if (!/^\d+$/.test(r.serial.trim()) || Number(r.serial) < 1) return "1 이상의 정수를 입력하세요.";

    const c = code(r.serial.trim());

    if ((!r.retry && table.rows.some((x) => x.code === c)) || rows.slice(0, i).some((x) => /^\d+$/.test(x.serial.trim()) && Number(x.serial) >= 1 && code(x.serial.trim()) === c)) return "이미 쓰인 일련번호예요.";

    return "";
  };

  function addNew() {
    const last = rows[rows.length - 1];
    const next = !last ? table.next_serial : /^\d+$/.test(last.serial.trim()) ? Number(last.serial) + 1 : "";

    setRows([...rows, blank(String(next))]);
  }

  const patch = (key: string, p: Partial<NewRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, error: "", bad: [], req: newRequestKey(), retry: false, ...p } : r)));

  async function saveAll() {
    setSaving(true); notify("");

    const left: NewRow[] = [];
    let saved = 0;
    let stop = false;

    for (const [i, r] of rows.entries()) {
      if (stop || !live.current) { left.push(r); continue; }

      const msg = problem(r, i);

      if (msg) { left.push({ ...r, error: msg, bad: ["serial"] }); continue; }

      const empty = r.remark.trim() === "" && Object.values(r.cells).every((v) => v.trim() === "");

      try {
        await addRow(table, empty ? { serial: Number(r.serial) } : { serial: Number(r.serial), cells: r.cells, remark: r.remark }, r.req);
        saved++;
      } catch (e) {
        if (isFieldError(e)) {
          left.push({ ...r, error: Object.values(e.fields).join(" "), bad: Object.keys(e.fields).map((k) => (k === "serial" || k === "code" ? "serial" : k.replace(/^cells\./, ""))) });
        } else {
          left.push({ ...r, retry: true }); stop = true; report(e); // 서버에는 저장됐을 수 있다: 같은 키로 다시 보내면 서버가 같은 결과를 돌려준다
        }
      }
    }

    if (!live.current) return;

    setRows(left);

    try { await reload(); } catch (e) { report(e); }

    if (saved > 0) notify(`${saved}개 행을 저장했어요.${left.length ? ` 저장하지 못한 행 ${left.length}개.` : ""}`);
    setSaving(false);
  }

  // 끈 행이 선택에 들어 있으면 선택한 행 전부(표 순서), 아니면 그 행 하나
  const startDrag = (e: React.PointerEvent, r: Row) => {
    // SAFETY: 포인터 이벤트의 target은 항상 Element다.
    if ((e.target as Element).closest("input,button,select,textarea")) return;

    const items = (selected.includes(r.formulation_id) ? table.rows.filter((x) => selected.includes(x.formulation_id)) : [r]).map((x) => ({ id: x.formulation_id, code: x.code }));

    e.preventDefault(); // 글자 선택·기본 끌기가 6px 문턱 전에 끌기를 취소하지 않게
    startFormulationDrag(e, items, table.project_id, (ok) => { if (ok) setSelected((s) => s.filter((id) => !items.some((i) => i.id === id))); });
  };

  return (
    <section aria-label="배합 구성" className="panel">
      <div className="panel-head">
        <h2>배합 구성</h2>
      </div>
      {canWrite && !writable && table.owner && <p>이 배합표는 {table.owner.display_name}만 작성할 수 있어요. 복사해서 쓰세요.</p>}
      {split && (
        <p><Hint text="번호 칸을 끌어 실험의 배합 표에 놓으세요. 여러 행은 먼저 선택하세요. 키보드로는 실험 화면의 ‘배합 선택’을 써요." />{" "}
          <span role="status">{selected.length > 0 && `선택 ${selected.length}개`}</span></p>
      )}
      <div className="field-row">
        <div className="field">
          <span className="label-row"><label id="table-unit-label">단위</label></span>
          {/* 둘 중 하나를 고르는 토글(티켓 목록·보드와 같은 모양, A-241). 고르기 전에는 아무것도 눌려 있지 않다 */}
          <div className="group" role="group" aria-labelledby="table-unit-label" aria-describedby="table-unit-msg" data-required>
            {["%", "g"].map((u) => (
              <button key={u} type="button" aria-pressed={table.unit === u} disabled={!writable || off}
                onClick={() => { if (table.unit !== u) run(() => setUnit(table, u)); }}>{u}</button>
            ))}
          </div>
          <p id="table-unit-msg" className="field-msg" aria-live="polite">{writable && noUnit ? "단위를 먼저 고르세요." : ""}</p>
        </div>
        {writable && (
          <div className="actions">
            <div className="group">
              <button disabled={off || noUnit} onClick={() => setAdding(true)}>열 추가</button>
              <button disabled={off || noUnit} onClick={addNew}>행 추가</button>
            </div>
            <LoadingButton className="primary" busy={saving} disabled={rows.length === 0 || busy} onClick={saveAll}>저장</LoadingButton>
          </div>
        )}
      </div>
      <div className="scroll-x">
      <table className="data" aria-label="배합표">
        <thead>
          <tr>
            {split && <th aria-label="선택" />}
            <th>배합번호</th>
            {table.columns.map((c) => <th key={c.id} className={c.kind === "NUMBER" ? "num" : undefined}>{c.name}{c.kind === "NUMBER" && table.unit ? ` (${table.unit})` : ""}</th>)}
            <th className="fill">비고</th>
            <th>버전</th>
            <th className="row-act"><span className="sr-only">동작</span></th>
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r) => (
            <RowEditor key={r.formulation_id} row={r} columns={table.columns} run={run} busy={off} canWrite={writable} focused={r.formulation_id === focus}
              editing={editing.includes(r.formulation_id)} onEdit={(on) => setEditing((l) => (on ? [...l, r.formulation_id] : l.filter((x) => x !== r.formulation_id)))}
              drag={split ? { checked: selected.includes(r.formulation_id), toggle: () => toggle(r.formulation_id), start: (e) => startDrag(e, r) } : undefined}
              onCopy={() => run(async () => {
                const res = await addRow(table, { copy_from: r.formulation_id }, submit.keyFor(`copy:${r.formulation_id}`));

                submit.done();

                return res.code;
              }, (c) => `${c}로 복사했어요.`)} />
          ))}
          {rows.map((r, i) => {
            const n = i + 1;
            const msg = r.error || problem(r, i);
            const wide = (c: Column) => ({ width: c.kind === "NUMBER" ? 88 : 128 });

            return (
              <tr key={r.key} className="editing">
                {split && <td />}
                <th scope="row">
                  {table.number_prefix}
                  <input inputMode="numeric" size={table.serial_width + 1} aria-label={`새 행 ${n} 일련번호`} disabled={saving} value={r.serial}
                    aria-invalid={r.bad.includes("serial") || (!r.error && !!msg) || undefined} onChange={(e) => patch(r.key, { serial: e.target.value })} />
                </th>
                {table.columns.map((c) => (
                  <td key={c.id} className={c.kind === "NUMBER" ? "num" : undefined}>
                    <input aria-label={`새 행 ${n} ${c.name}`} disabled={saving} value={r.cells[c.id] ?? ""} inputMode={c.kind === "NUMBER" ? "decimal" : undefined} style={wide(c)}
                      aria-invalid={r.bad.includes(c.id) || undefined} onChange={(e) => patch(r.key, { cells: { ...r.cells, [c.id]: e.target.value } })} />
                  </td>
                ))}
                <td className="fill"><input aria-label={`새 행 ${n} 비고`} disabled={saving} value={r.remark} style={{ minWidth: 160 }} onChange={(e) => patch(r.key, { remark: e.target.value })} /></td>
                <td>—</td>
                <td className="row-act">
                  <button className="small" aria-label={`새 행 ${n} 취소`} disabled={saving} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>취소</button>
                  {msg && <p className="field-error" role="alert">{msg}</p>}
                </td>
              </tr>
            );
          })}
          {table.rows.length === 0 && rows.length === 0 && <tr><td className="empty" colSpan={table.columns.length + (split ? 5 : 4)}>행이 없어요.</td></tr>}
        </tbody>
      </table>
      </div>
      {adding && <ColumnDialog table={table} onClose={() => setAdding(false)} onDone={reload} />}
    </section>
  );
}

type Drag = { checked: boolean; toggle: () => void; start: (e: React.PointerEvent) => void };

/** 저장된 행: 잠겨 있고 `수정`으로 풀어 고치면 새 버전이 된다. */
function RowEditor({ row, columns, run, busy, canWrite, editing, onEdit, onCopy, drag, focused }: {
  row: Row; columns: Column[]; run: Run; busy: boolean; canWrite: boolean; editing: boolean; onEdit: (on: boolean) => void; onCopy: () => void; drag?: Drag; focused: boolean;
}) {
  const tr = useRef<HTMLTableRowElement>(null);

  useEffect(() => { if (focused) tr.current?.scrollIntoView({ block: "center" }); }, [focused]);
  const [cells, setCells] = useState<Record<string, string>>(row.cells);
  const [remark, setRemark] = useState(row.remark);
  const base = useRef(row.version_no); // 수정을 시작한 버전: 그 사이 다른 저장이 있으면 서버가 409로 알린다
  const dirty = JSON.stringify(cells) !== JSON.stringify(row.cells) || remark !== row.remark;

  // 잠겨 있을 때만 서버 값을 따라간다(고치는 중인 입력은 다시 읽기로 덮지 않는다)
  useEffect(() => { if (!editing) { setCells(row.cells); setRemark(row.remark); base.current = row.version_no; } }, [row, editing]);

  async function save() {
    if (await run(() => saveRow(row.formulation_id, { cells, remark, expected_version_no: base.current }), () => `${row.code} 저장했어요.`)) onEdit(false);
  }

  return (
    <tr ref={tr} className={[editing ? "editing" : "locked", focused ? "picked" : ""].join(" ").trim()}>
      {drag && <td><input type="checkbox" aria-label={`${row.code} 선택`} disabled={!row.version_id} checked={drag.checked} onChange={drag.toggle} /></td>}
      <th scope="row" {...(drag && row.version_id ? { onPointerDown: drag.start, onDragStart: (e: React.DragEvent) => e.preventDefault(), className: "drag-handle" } : {})}>{row.code}</th>
      {columns.map((c) => (
        <td key={c.id} className={c.kind === "NUMBER" ? "num" : undefined}>
          <input aria-label={`${row.code} ${c.name}`} value={cells[c.id] ?? ""} inputMode={c.kind === "NUMBER" ? "decimal" : undefined} readOnly={!editing}
            onChange={(e) => setCells({ ...cells, [c.id]: e.target.value })} style={{ width: c.kind === "NUMBER" ? 88 : 128 }} />
        </td>
      ))}
      <td className="fill"><input aria-label={`${row.code} 비고`} value={remark} readOnly={!editing} onChange={(e) => setRemark(e.target.value)} style={{ minWidth: 160 }} /></td>
      <td>{row.version_no ? `v${row.version_no}` : "—"}</td>
      <td className="row-act">
        <span className="row-actions">
          {/* 보고서 본문에 붙여 넣으면 배합 멘션이 된다(FR-035) */}
          <IconButton label={`${row.code} 주소 복사`} icon={<LauncherIcon id="open" />}
            onClick={() => navigator.clipboard.writeText(`${location.origin}${location.pathname}#/formulations/${row.formulation_id}`).then(() => snackbar("주소를 복사했어요."), showError)} />
        </span>
        {canWrite && (
          <span className="row-actions">
            {editing
              ? (
                <>
                  <LoadingButton className="small" aria-label={`${row.code} 저장`} disabled={!dirty || busy} onClick={save}>저장</LoadingButton>
                  <button className="small" aria-label={`${row.code} 취소`} disabled={busy} onClick={() => { setCells(row.cells); setRemark(row.remark); onEdit(false); }}>취소</button>
                </>
              )
              : <IconButton label={`${row.code} 수정`} icon={<LauncherIcon id="edit" />} disabled={busy} onClick={() => onEdit(true)} />}
            <IconButton label={`${row.code} 복사`} icon={<LauncherIcon id="copy" />} disabled={busy || editing || !row.version_id} onClick={onCopy} />
          </span>
        )}
      </td>
    </tr>
  );
}

function PastePanel({ table, onDirty, onDone }: { table: Table; onDirty: (d: boolean) => void; onDone: (notice: string) => void }) {
  const [text, setText] = useState("");

  useEffect(() => { onDirty(text.trim() !== ""); }, [text]);
  useEffect(() => () => { onDirty(false); }, []);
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
      const r = await commitPaste(table, { text, unit: table.unit, number_column: preview?.number_column ?? null, skip_error_rows: skip }, key);
      setText(""); setPreview(null); setKey(newRequestKey());
      onDone(`${r.created}개 행을 등록했어요.${r.skipped.length ? ` 건너뛴 행 ${r.skipped.length}개.` : ""}`);
    } catch (e) { setError(message(e)); }
  }

  return (
    <section className="panel">
      <h2>기존 시트 붙여넣기 <Hint kind="help" text={PASTE_HINT} /></h2>
      <textarea aria-label="붙여넣을 표" className="wide" value={text} rows={6} onChange={(e) => { setText(e.target.value); setPreview(null); }} />
      <div className="field-row">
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
          <div className="scroll-x">
          <table className="data">
            <thead>
              <tr>
                <th>행</th><th>{preview.number_column_name}</th>
                {preview.columns.map((c) => <th key={c.id} className={c.kind === "NUMBER" ? "num" : undefined}>{c.name} · {c.kind === "NUMBER" ? "숫자" : "글자"}</th>)}
                <th className="fill">비고</th><th>확인</th>
              </tr>
            </thead>
            <tbody>
              {preview.rows.map((r) => (
                <tr key={r.line}>
                  <td>{r.line}</td><td>{r.code}</td>
                  {preview.columns.map((c) => <td key={c.id} className={c.kind === "NUMBER" ? "num" : undefined}>{r.cells[c.id]}</td>)}
                  <td className="fill">{r.remark}</td><td>{r.error || "정상"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          {errors.length > 0 && (
            <label><input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} /> 오류 행 {errors.length}개를 건너뛰고 등록</label>
          )}
          <LoadingButton disabled={!table.unit || (errors.length > 0 && !skip)} onClick={commit}>등록</LoadingButton>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
