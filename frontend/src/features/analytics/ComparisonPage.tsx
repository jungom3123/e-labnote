import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../../api/client";
import { searchFormulations, type FormulationHit } from "../experiments/api";
import { ItemPicker } from "../measurements/ItemPicker";
import { errorText, useSubmitKey } from "../measurements/api";
import { listProjects, type Project } from "../projects/api";
import { Hint } from "../nav/Hint";
import { useTab } from "../workspace/Workspace";
import {
  createComparison, deleteComparison, downloadCsv, getComparison, getPivot, listComparisons, updateComparison,
  type Comparison, type ComparisonRow, type Definition, type Pivot, type PivotColumn,
} from "./api";
import { LoadingButton } from "../feedback/LoadingButton";

type Manual = Definition["manual_rows"][number];

const MAX_FORMULATIONS = 50;
const MAX_ITEMS = 40;
const MAX_MANUAL = 20;

const head = (c: { name: string; unit: string; active: boolean }) => `${c.name} (${c.unit || "단위 없음"})${c.active ? "" : " · 사용 중지"}`;

const statusHint = (s?: string) => (s === "BELOW_LIMIT" ? "한계 미만" : s === "ABOVE_LIMIT" ? "한계 초과" : undefined);

const hasValue = (m: Manual) => Object.values(m.cells).some((v) => v.trim());

/** 서버로 보낼 구성: 이름 빈 직접 입력 행은 빼고, 셀은 표의 열만·공백 없이. */
function buildDef(formulationIds: string[], itemIds: string[], excluded: string[], manual: Manual[]): Definition {
  return {
    formulation_ids: formulationIds, item_ids: itemIds, excluded_run_ids: excluded,
    manual_rows: manual.flatMap((m) => (m.label.trim() ? [{
      label: m.label.trim(),
      cells: Object.fromEntries(itemIds.flatMap((id) => (m.cells[id]?.trim() ? [[id, m.cells[id].trim()]] : []))),
    }] : [])),
  };
}

/** 측정 결과 비교 표(T33): 배합 × 측정 항목. 숫자 해석·요약은 서버 응답만 쓴다. */
const SUMMARY_PREF = "eln.comparison.summary";

function readSummaryPref() {
  try {
    return localStorage.getItem(SUMMARY_PREF) !== "off";
  } catch {
    return true;
  }
}

function writeSummaryPref(on: boolean) {
  try {
    localStorage.setItem(SUMMARY_PREF, on ? "on" : "off");
  } catch {
    // 저장소를 못 쓰면 이번 화면에서만 적용한다
  }
}

export function ComparisonPage({ userId, canWrite }: { userId: string; canWrite: boolean }) {
  const [formulationIds, setFormulationIds] = useState<string[]>([]);
  const [itemIds, setItemIds] = useState<string[]>([]);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [manual, setManual] = useState<Manual[]>([]);
  const [manualSent, setManualSent] = useState<Manual[]>([]); // 포커스를 잃을 때 서버에 알린 직접 입력 행
  const [labels, setLabels] = useState<Record<string, string>>({}); // 배합·항목 ID → 이름
  const [pivot, setPivot] = useState<Pivot | null>(null);
  const [showSummary, setShowSummary] = useState(readSummaryPref); // 보는 사람마다 이 브라우저에 기억한다
  const [alert, setAlert] = useState("");
  const [confirm, setConfirm] = useState("");
  const [list, setList] = useState<ComparisonRow[]>([]);
  const [loaded, setLoaded] = useState<Comparison | null>(null);
  const [name, setName] = useState("");
  const [snapshot, setSnapshot] = useState("");
  const [conflict, setConflict] = useState(false);
  const [asking, setAsking] = useState(false);
  const submit = useSubmitKey();
  const loadSeq = useRef(0); // 늦게 온 불러오기 응답 버림

  const def = buildDef(formulationIds, itemIds, excluded, manual);
  const now = JSON.stringify([name, def]);
  const empty = formulationIds.length === 0 && itemIds.length === 0 && manual.length === 0 && !name;
  const unnamed = manual.some((m) => !m.label.trim());
  const dirty = loaded ? now !== snapshot || unnamed : !empty;
  const tab = useTab();

  useEffect(() => { tab?.setDirty(dirty); }, [dirty]);
  const own = !loaded || loaded.owner.id === userId;
  const pivotKey = JSON.stringify(buildDef(formulationIds, itemIds, excluded, manualSent));
  const live = formulationIds.length > 0 || manualSent.length > 0;

  const refresh = () => listComparisons().then(setList, () => setList([]));

  useEffect(() => { refresh(); }, []);

  useEffect(() => {
    if (formulationIds.length === 0 && itemIds.length === 0 && manualSent.length === 0) {
      setPivot(null);

      return;
    }

    let ok = true; // 늦게 온 옛 응답 버림

    getPivot(JSON.parse(pivotKey)).then((p) => {
      if (!ok) return;

      setPivot(p);
      setAlert("");
      setLabels((l) => ({
        ...l, ...Object.fromEntries(p.formulations.map((f) => [f.formulation_id, f.code])),
        ...Object.fromEntries([...p.columns, ...p.available_items].map((c) => [c.item_id, head(c)])),
      }));
    }, (e) => ok && setAlert(errorText(/* SAFETY: api()는 항상 Error(ApiError 포함)를 던진다. */ e as Error)));

    return () => { ok = false; };
    // formulationIds·itemIds·manualSent는 pivotKey에 이미 들어 있다
  }, [pivotKey]);

  function reset() {
    setFormulationIds([]); setItemIds([]); setExcluded([]); setManual([]); setManualSent([]);
    setLoaded(null); setName(""); setSnapshot(""); setConflict(false); setAlert(""); setConfirm(""); setPivot(null); setAsking(false);
  }

  async function load(id: string) {
    if (dirty && !window.confirm("저장하지 않은 변경이 있습니다. 버리고 다른 표를 열까요?")) return;

    const seq = ++loadSeq.current;

    if (!id) return reset();

    try {
      const c = await getComparison(id);

      if (seq !== loadSeq.current) return;

      reset();
      setLoaded(c); setName(c.name);
      setFormulationIds(c.formulation_ids); setItemIds(c.item_ids); setExcluded(c.excluded_run_ids);
      setManual(c.manual_rows); setManualSent(c.manual_rows);
      setSnapshot(JSON.stringify([c.name, buildDef(c.formulation_ids, c.item_ids, c.excluded_run_ids, c.manual_rows)]));
    } catch (e) {
      setAlert(errorText(/* SAFETY: api()는 항상 Error(ApiError 포함)를 던진다. */ e as Error));
    }
  }

  async function save(asNew: boolean) {
    setAlert(""); setConflict(false);

    const sent = name.trim();

    try {
      const key = submit.keyFor(JSON.stringify([asNew, loaded?.id, now]));
      const c = asNew || !loaded ? await createComparison(name.trim(), def, key) : await updateComparison(loaded.id, loaded.row_version, name.trim(), def, key);

      submit.done();
      setLoaded(c); setName((cur) => (cur.trim() === sent ? c.name : cur)); setSnapshot(JSON.stringify([c.name, buildDef(c.formulation_ids, c.item_ids, c.excluded_run_ids, c.manual_rows)]));
      refresh();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.code === "STATE_CONFLICT") setConflict(true); else setAlert(errorText(/* SAFETY: api()는 항상 Error(ApiError 포함)를 던진다. */ e as Error));
    }
  }

  async function remove() {
    if (!loaded) return;

    try {
      await deleteComparison(loaded.id);
      setAsking(false);
      reset();
      refresh();
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) { // 이미 지워진 표
        reset();
        refresh();

        return;
      }

      setAlert(errorText(/* SAFETY: api()는 항상 Error(ApiError 포함)를 던진다. */ e as Error));
    }
  }

  async function download() {
    try {
      const url = URL.createObjectURL(await downloadCsv(def, showSummary));
      const a = document.createElement("a");

      const d = new Date();

      a.href = url;
      a.download = `comparison-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (e) {
      setAlert(errorText(/* SAFETY: api()는 항상 Error(ApiError 포함)를 던진다. */ e as Error));
    }
  }

  function addFormulation(id: string, code: string) {
    if (formulationIds.includes(id)) return;

    if (formulationIds.length >= MAX_FORMULATIONS) return setAlert("배합은 50개까지입니다.");

    setLabels((l) => ({ ...l, [id]: code }));
    setFormulationIds([...formulationIds, id]);
  }

  function addItems(c: { id: string; label: string }[]) {
    const fresh = c.filter((x) => !itemIds.includes(x.id));

    if (itemIds.length + fresh.length > MAX_ITEMS) return setAlert("항목은 40개까지입니다.");

    setLabels((l) => ({ ...l, ...Object.fromEntries(fresh.map((x) => [x.id, x.label])) }));
    setItemIds([...itemIds, ...fresh.map((x) => x.id)]);
  }

  function dropItem(id: string) {
    const next = manual.map((m) => ({ ...m, cells: Object.fromEntries(Object.entries(m.cells).filter(([k]) => k !== id)) }));

    setItemIds(itemIds.filter((x) => x !== id)); setManual(next); setManualSent(next); setConfirm("");
  }

  const setRows = (next: Manual[]) => { setManual(next); setManualSent(next); setConfirm(""); };

  const available = (pivot?.available_items ?? []).filter((c) => !itemIds.includes(c.item_id));
  const valueCount = (id: string) => manual.filter((m) => m.cells[id]?.trim()).length;
  const columns: PivotColumn[] = pivot?.columns ?? [];
  // 서버가 돌려준 직접 입력 행은 마지막으로 보낸(manualSent) 이름 있는 행과 같은 순서다
  const shownOf = (i: number) => (manualSent[i]?.label.trim() ? pivot?.manual_rows[manualSent.slice(0, i).filter((m) => m.label.trim()).length] : undefined);

  return (
    <main className="page">
      <h1 data-coach="배합별 측정 결과를 나란히 비교합니다.">측정 결과 비교</h1>

      <section aria-label="저장한 표" className="panel" data-step="저장한 표">
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
          <label>저장한 표
            <select value={loaded?.id ?? ""} onChange={(e) => load(e.target.value)}>
              <option value="">(새 표)</option>
              {list.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.owner.display_name}</option>)}
            </select>
          </label>
          {canWrite && (
            <>
              <label>표 이름 <input data-required value={name} maxLength={100} onChange={(e) => setName(e.target.value)} /></label>
              {own && <LoadingButton type="button" className="primary" disabled={!name.trim() || unnamed} onClick={() => save(false)}>저장</LoadingButton>}
              {loaded && <button type="button" disabled={!name.trim() || unnamed} onClick={() => save(true)}>다른 이름으로 저장</button>}
              {loaded && own && <button type="button" onClick={() => setAsking(true)}>삭제</button>}
            </>
          )}
        </div>
        {loaded && !own && <p>{loaded.owner.display_name}님의 표 · 고치려면 ‘다른 이름으로 저장’</p>}
        {canWrite && dirty && <p role="status">저장하지 않은 변경이 있습니다</p>}
        {asking && (
          <div role="group" aria-label="삭제 확인">
            <p>저장한 표와 직접 입력한 행이 지워집니다. 실험 결과는 그대로입니다.</p>
            <button type="button" onClick={remove}>삭제</button> <button type="button" onClick={() => setAsking(false)}>취소</button>
          </div>
        )}
        {conflict && (
          <p role="alert">다른 창에서 먼저 고쳤습니다. {loaded && <button type="button" onClick={() => load(loaded.id)}>다시 불러오기</button>}</p>
        )}
      </section>
      {alert && <p role="alert">{alert}</p>}

      <section aria-label="비교할 배합" className="panel" data-step="배합">
        <h2>배합</h2>
        <FormulationAdder taken={formulationIds} onPick={addFormulation} />
        <ul aria-label="넣은 배합" style={{ listStyle: "none", padding: 0, display: "flex", gap: 6, flexWrap: "wrap" }}>
          {formulationIds.map((id) => {
            const code = labels[id] ?? "배합";

            return (
              <li key={id}>{code} <button type="button" aria-label={`${code} 빼기`} onClick={() => setFormulationIds(formulationIds.filter((x) => x !== id))}>빼기</button></li>
            );
          })}
        </ul>
      </section>

      <section aria-label="비교할 항목" className="panel" data-step="항목">
        <h2>항목</h2>
        <ItemPicker canCreate={false} taken={itemIds} onCreated={() => undefined} onPick={(i) => addItems([{ id: i.id, label: head(i) }])} />
        {available.length > 0 && (
          <>
            <ul aria-label="값이 있는 항목" style={{ listStyle: "none", padding: 0, display: "flex", gap: 6, flexWrap: "wrap" }}>
              {available.map((c) => (
                <li key={c.item_id}><button type="button" onClick={() => addItems([{ id: c.item_id, label: head(c) }])}>{head(c)} 넣기</button></li>
              ))}
            </ul>
            <button type="button" onClick={() => addItems(available.map((c) => ({ id: c.item_id, label: head(c) })))}>값이 있는 항목 모두 넣기</button>
          </>
        )}
        <ul aria-label="넣은 항목" style={{ listStyle: "none", padding: 0, display: "flex", gap: 6, flexWrap: "wrap" }}>
          {itemIds.map((id) => {
            const label = labels[id] ?? "항목";
            const n = valueCount(id);

            return (
              <li key={id}>
                {label} <button type="button" aria-label={`${label} 빼기`} onClick={() => (n ? setConfirm(`item:${id}`) : dropItem(id))}>빼기</button>
                {confirm === `item:${id}` && (
                  <span role="group" aria-label={`${label} 빼기 확인`}>
                    {" "}직접 입력한 값 {n}개가 함께 지워집니다. <button type="button" onClick={() => dropItem(id)}>빼기</button> <button type="button" onClick={() => setConfirm("")}>취소</button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {!live ? <p>배합번호를 넣으면 그 배합으로 한 실험 결과가 모입니다.</p> : (
        <section aria-label="비교 표 영역" data-step="비교 표">
          <div style={{ overflowX: "auto" }}>
            <table aria-label="비교 표">
              <thead>
                <tr>
                  <th scope="col">배합</th><th scope="col">행</th><th scope="col">실험일</th>
                  {columns.map((c) => <th scope="col" key={c.item_id}>{head(c)}</th>)}
                  <th scope="col">동작</th>
                </tr>
              </thead>
              <tbody>
                {(pivot?.formulations ?? []).map((f) => (f.row_count === 0 ? (
                  <tr key={f.formulation_id}><td colSpan={columns.length + 4}>{f.code} · 보이는 실험 행이 없습니다.</td></tr>
                ) : (pivot?.rows ?? []).filter((r) => r.group_formulation_id === f.formulation_id).map((r) => (
                  <tr key={r.run_id}>
                    <td>{r.formulations.map((s, i) => <span key={i} title={s.slot_name}>{i > 0 && " / "}{s.code ? `${s.code} v${s.version_no}` : "—"}</span>)}</td>
                    <th scope="row"><a href={`#/experiments/${r.experiment_id}`}>{r.label}</a>{r.experiment_status === "DRAFT" && " (초안)"}</th>
                    <td>{r.work_date ?? ""}</td>
                    {columns.map((c) => {
                      const cell = r.cells[c.item_id];

                      return <td key={c.item_id} title={statusHint(cell?.status)} data-status={cell?.status}>{cell?.value ?? ""}</td>;
                    })}
                    <td><button type="button" aria-label={`${r.label} 빼기`} onClick={() => setExcluded([...excluded, r.run_id])}>빼기</button></td>
                  </tr>
                ))))}
                {manual.map((m, mi) => {
                  const shown = shownOf(mi);
                  const nm = m.label.trim() || `직접 입력 행 ${mi + 1}`;

                  return (
                    <tr key={mi}>
                      <td>직접 입력</td>
                      <th scope="row">
                        <input aria-label={`직접 입력 행 ${mi + 1} 이름`} value={m.label} maxLength={50}
                          onChange={(e) => setManual(manual.map((x, i) => (i === mi ? { ...x, label: e.target.value } : x)))}
                          onBlur={() => setManualSent(manual)} />
                        {!m.label.trim() && <small> 이름을 넣으세요.</small>}
                      </th>
                      <td />
                      {columns.map((c) => (
                        <td key={c.item_id}>
                          <input aria-label={`${nm} ${head(c)}`} data-cell={`${mi}:${c.item_id}`} value={m.cells[c.item_id] ?? ""} maxLength={50}
                            list={c.kind === "GRADE" ? `dl-${mi}-${c.item_id}` : undefined} inputMode={c.kind === "NUMBER" ? "decimal" : undefined}
                            title={statusHint(shown?.cells[c.item_id]?.status)} style={{ width: 96 }}
                            onChange={(e) => setManual(manual.map((x, i) => (i === mi ? { ...x, cells: { ...x.cells, [c.item_id]: e.target.value } } : x)))}
                            onBlur={() => setManualSent(manual)}
                            onKeyDown={(e) => {
                              if (e.nativeEvent.isComposing || e.key !== "Enter") return;

                              e.preventDefault();
                              document.querySelector<HTMLInputElement>(`[data-cell="${mi + 1}:${c.item_id}"]`)?.focus();
                            }} />
                          {c.kind === "GRADE" && <datalist id={`dl-${mi}-${c.item_id}`}>{c.grade_options.map((o) => <option key={o} value={o} />)}</datalist>}
                        </td>
                      ))}
                      <td>
                        <button type="button" aria-label={`${nm} 행 빼기`} onClick={() => (hasValue(m) ? setConfirm(`row:${mi}`) : setRows(manual.filter((_, i) => i !== mi)))}>빼기</button>
                        {confirm === `row:${mi}` && (
                          <span role="group" aria-label={`${nm} 행 빼기 확인`}>
                            {" "}직접 입력한 행이 지워집니다. <button type="button" onClick={() => setRows(manual.filter((_, i) => i !== mi))}>빼기</button> <button type="button" onClick={() => setConfirm("")}>취소</button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {showSummary && pivot && (pivot.rows.length > 0 || manual.length > 0) && (
                <tfoot>
                  {([["개수", "count"], ["최소", "min"], ["최대", "max"], ["평균", "mean"]] as const).map(([t, k]) => (
                    <tr key={k}>
                      <th scope="row" colSpan={3}>{t}</th>
                      {columns.map((c) => <td key={c.item_id}>{pivot.summary[c.item_id]?.[k] ?? ""}</td>)}
                      <td />
                    </tr>
                  ))}
                </tfoot>
              )}
            </table>
          </div>
          <p>
            <label>
              <input type="checkbox" aria-describedby="hint-summary" checked={showSummary} onChange={(e) => { setShowSummary(e.target.checked); writeSummaryPref(e.target.checked); }} /> 요약 보기(개수·최소·최대·평균)
            </label>
            {showSummary && <Hint id="hint-summary" text="요약은 숫자로 읽힌 값만 셉니다. 빈칸·한계 표기(<, >)·글자는 넣지 않습니다. CSV에도 요약이 들어갑니다." />}
          </p>
          <p>
            <button type="button" disabled={manual.length >= MAX_MANUAL} onClick={() => setRows([...manual, { label: "", cells: {} }])}>행 추가(직접 입력)</button>
            {manual.length >= MAX_MANUAL && " 직접 입력 행은 20개까지입니다."}
          </p>
          {itemIds.length === 0 && <p>항목을 넣으면 값이 보입니다.</p>}
          {pivot?.truncated && <p role="status">행이 많아 500개까지만 보입니다.</p>}
        </section>
      )}

      {pivot && pivot.excluded.length > 0 && (
        <section aria-label="뺀 행" className="panel" data-step="뺀 행">
          <h2>뺀 행</h2>
          <ul style={{ listStyle: "none", padding: 0 }}>
            {pivot.excluded.map((x) => (
              <li key={x.run_id}>{x.label} <button type="button" aria-label={`${x.label} 되돌리기`} onClick={() => setExcluded(excluded.filter((id) => id !== x.run_id))}>되돌리기</button></li>
            ))}
          </ul>
        </section>
      )}

      {live && <p><button type="button" onClick={download}>CSV 내려받기</button></p>}
    </main>
  );
}

/** 프로젝트 고르기 + 배합번호 자동완성 콤보박스(하나씩 넣는다). */
function FormulationAdder({ taken, onPick }: { taken: string[]; onPick: (id: string, code: string) => void }) {
  const id = useId();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<FormulationHit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    listProjects().then((p) => { setProjects(p); setProjectId((cur) => cur || p[0]?.id || ""); }, () => setProjects([]));
  }, []);

  useEffect(() => {
    const tail = q.trim();

    if (!tail || !projectId) {
      setFound([]); setOpen(false); setActive(-1);

      return;
    }

    let ok = true;

    const t = setTimeout(() => searchFormulations(projectId, tail).then(
      (r) => { if (ok) { setFound(r); setOpen(true); setActive(-1); } },
      () => { if (ok) { setFound([]); setOpen(true); } },
    ), 200);

    return () => { ok = false; clearTimeout(t); };
  }, [q, projectId]);

  const pickable = (h: FormulationHit) => !!h.latest_version_id && !taken.includes(h.formulation_id);

  const pick = (h: FormulationHit) => {
    if (!pickable(h)) return;

    onPick(h.formulation_id, h.code);
    setQ(""); setOpen(false);
  };

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing) return;

    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(found.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Escape") setOpen(false);
    else if (e.key === "Enter" && open) {
      e.preventDefault();

      const h = found[active >= 0 ? active : 0];

      if (h) pick(h);
    }
  }

  const show = open && q.trim() !== "";

  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
      <label>프로젝트
        <select value={projectId} onChange={(e) => { setProjectId(e.target.value); setQ(""); }}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
        </select>
      </label>
      <div style={{ position: "relative" }}>
        <label>배합번호
          <input role="combobox" aria-autocomplete="list" aria-expanded={show} aria-controls={`${id}-list`}
            aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined} value={q}
            onChange={(e) => setQ(e.target.value)} onKeyDown={onKeyDown} onBlur={() => setOpen(false)} />
        </label>
        <ul role="listbox" id={`${id}-list`} aria-label="배합 제안" hidden={!show}
          style={{ listStyle: "none", margin: 0, padding: 0, position: "absolute", zIndex: 10, left: 0, right: 0, background: "var(--c-bg)", border: "1px solid var(--c-control)" }}>
          {found.map((h, i) => (
            <li key={h.formulation_id} role="option" id={`${id}-${i}`} aria-selected={i === active} aria-disabled={!pickable(h) || undefined}
              style={{ cursor: pickable(h) ? "pointer" : "default", background: i === active ? "var(--c-point-tint)" : undefined }}
              onMouseDown={(e) => { e.preventDefault(); pick(h); }}>
              {h.code} · {h.table_name}{!h.latest_version_id ? " (값 없음)" : taken.includes(h.formulation_id) ? " (추가됨)" : ""}
            </li>
          ))}
          {found.length === 0 && <li>일치하는 배합이 없습니다.</li>}
        </ul>
      </div>
    </div>
  );
}
