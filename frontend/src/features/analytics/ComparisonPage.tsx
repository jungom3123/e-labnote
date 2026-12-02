import { useEffect, useId, useRef, useState } from "react";
import { showError } from "../feedback/feedback";
import { ApiError } from "../../api/client";
import { searchFormulations, type FormulationHit } from "../experiments/api";
import { ItemPicker } from "../measurements/ItemPicker";
import { errorText, useSubmitKey } from "../measurements/api";
import { listProjects, type Project } from "../projects/api";
import { Hint } from "../nav/Hint";
import { PageHead } from "../nav/PageHead";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { useTab } from "../workspace/Workspace";
import {
  createComparison, deleteComparison, downloadCsv, getComparison, getPivot, listComparisons, updateComparison,
  type Comparison, type ComparisonRow, type Definition, type Pivot, type PivotColumn,
} from "./api";
import { LoadingButton } from "../feedback/LoadingButton";
import { SkeletonRows } from "../feedback/Skeleton";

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
  const [pivotDone, setPivotDone] = useState<string | null>(null); // 읽기가 끝난(성공·실패) 마지막 pivotKey. 저장 오류를 지워도 스켈레톤이 다시 돌지 않게
  const [showSummary, setShowSummary] = useState(readSummaryPref); // 보는 사람마다 이 브라우저에 기억한다
  const [alert, setAlert] = useState("");
  const [confirm, setConfirm] = useState("");
  const [list, setList] = useState<ComparisonRow[]>([]);
  const [loaded, setLoaded] = useState<Comparison | null>(null);
  const [name, setName] = useState("");
  const [snapshot, setSnapshot] = useState("");
  const [conflict, setConflict] = useState(false);
  const [asking, setAsking] = useState(false);
  const [discarding, setDiscarding] = useState<string | null>(null); // 저장 안 한 변경을 두고 다른 표를 열려는 표 ID(빈 글자 = 새 표)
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
      setPivotDone(pivotKey);

      return;
    }

    let ok = true; // 늦게 온 옛 응답 버림

    getPivot(JSON.parse(pivotKey)).then((p) => {
      if (!ok) return;

      setPivot(p);
      setPivotDone(pivotKey);
      setAlert("");
      setLabels((l) => ({
        ...l, ...Object.fromEntries(p.formulations.map((f) => [f.formulation_id, f.code])),
        ...Object.fromEntries([...p.columns, ...p.available_items].map((c) => [c.item_id, head(c)])),
      }));
    }, (e) => {
      if (!ok) return;

      setPivotDone(pivotKey);
      setAlert(errorText(/* SAFETY: api()는 항상 Error(ApiError 포함)를 던진다. */ e as Error));
    });

    return () => { ok = false; };
    // formulationIds·itemIds·manualSent는 pivotKey에 이미 들어 있다
  }, [pivotKey]);

  function reset() {
    setFormulationIds([]); setItemIds([]); setExcluded([]); setManual([]); setManualSent([]);
    setLoaded(null); setName(""); setSnapshot(""); setConflict(false); setAlert(""); setConfirm(""); setPivot(null); setAsking(false);
  }

  async function load(id: string, force = false) {
    if (dirty && !force) return setDiscarding(id);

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

    if (formulationIds.length >= MAX_FORMULATIONS) return setAlert("배합은 50개까지예요.");

    setLabels((l) => ({ ...l, [id]: code }));
    setFormulationIds([...formulationIds, id]);
  }

  function addItems(c: { id: string; label: string }[]) {
    const fresh = c.filter((x) => !itemIds.includes(x.id));

    if (itemIds.length + fresh.length > MAX_ITEMS) return setAlert("항목은 40개까지예요.");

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
  const itemAsk = confirm.startsWith("item:") ? confirm.slice(5) : "";
  const rowIdx = confirm.startsWith("row:") ? Number(confirm.slice(4)) : -1;
  const rowAsk = manual[rowIdx];
  // 서버가 돌려준 직접 입력 행은 마지막으로 보낸(manualSent) 이름 있는 행과 같은 순서다
  const shownOf = (i: number) => (manualSent[i]?.label.trim() ? pivot?.manual_rows[manualSent.slice(0, i).filter((m) => m.label.trim()).length] : undefined);

  // 저장하지 않은 변경 안내는 저장 버튼 바로 왼쪽에 둔다(남의 표면 다른 이름으로 저장 왼쪽)
  const notice = dirty && <p role="status">저장하지 않은 변경이 있어요</p>;

  return (
    <div className="page">
      <PageHead title="측정 결과" coach="배합별 측정 결과를 나란히 비교해요.">
        {canWrite && loaded && own && <div className="group"><button type="button" className="danger" onClick={() => setAsking(true)}>삭제</button></div>}
        {((canWrite && loaded) || live) && (
          <div className="group">
            {canWrite && !own && notice}
            {canWrite && loaded && <button type="button" disabled={!name.trim() || unnamed} onClick={() => save(true)}>다른 이름으로 저장</button>}
            {live && <button type="button" onClick={download}>CSV 내려받기</button>}
          </div>
        )}
        {canWrite && own && <div className="group">{notice}<LoadingButton type="button" className="primary" disabled={!name.trim() || unnamed} onClick={() => save(false)}>저장</LoadingButton></div>}
      </PageHead>

      <section aria-label="저장한 표" className="panel">
        <h2>저장한 표</h2>
        <div className="field-row">
          <select aria-label="저장한 표" value={loaded?.id ?? ""} onChange={(e) => load(e.target.value)}>
            <option value="">(새 표)</option>
            {list.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.owner.display_name}</option>)}
          </select>
          {canWrite && <label>표 이름 <input data-required aria-required="true" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} /></label>}
        </div>
        {loaded && !own && <p>{loaded.owner.display_name}님의 표 · 고치려면 ‘다른 이름으로 저장’</p>}
        {conflict && (
          <p role="alert">다른 창에서 먼저 고쳤어요. {loaded && <button type="button" onClick={() => load(loaded.id)}>다시 불러오기</button>}</p>
        )}
      </section>
      {alert && <p role="alert">{alert}</p>}

      <section aria-label="비교할 배합" className="panel">
        <h2>배합 <Hint kind="help" text="배합번호를 넣으면 그 배합으로 한 실험 결과가 모여요." /></h2>
        <FormulationAdder taken={formulationIds} onPick={addFormulation} />
        <ul aria-label="넣은 배합" className="chip-list">
          {formulationIds.map((id) => {
            const code = labels[id] ?? "배합";

            return (
              <li key={id}>{code} <button type="button" aria-label={`${code} 빼기`} onClick={() => setFormulationIds(formulationIds.filter((x) => x !== id))}>빼기</button></li>
            );
          })}
        </ul>
      </section>

      <section aria-label="비교할 항목" className="panel">
        <h2>항목</h2>
        <ItemPicker canCreate={false} taken={itemIds} onCreated={() => undefined} onPick={(i) => addItems([{ id: i.id, label: head(i) }])} />
        {available.length > 0 && (
          <>
            <ul aria-label="값이 있는 항목" className="chip-list">
              {available.map((c) => (
                <li key={c.item_id}><button type="button" onClick={() => addItems([{ id: c.item_id, label: head(c) }])}>{head(c)} 넣기</button></li>
              ))}
            </ul>
            <button type="button" onClick={() => addItems(available.map((c) => ({ id: c.item_id, label: head(c) })))}>값이 있는 항목 모두 넣기</button>
          </>
        )}
        <ul aria-label="넣은 항목" className="chip-list">
          {itemIds.map((id) => {
            const label = labels[id] ?? "항목";
            const n = valueCount(id);

            return (
              <li key={id}>
                {label} <button type="button" aria-label={`${label} 빼기`} onClick={() => (n ? setConfirm(`item:${id}`) : dropItem(id))}>빼기</button>
              </li>
            );
          })}
        </ul>
      </section>

      {live && (
        <section aria-label="비교 표 영역" className="panel">
          <h2>비교 표</h2>
          <div className="scroll-x">
            <table aria-label="비교 표">
              <thead>
                <tr>
                  <th scope="col">배합</th><th scope="col">행</th><th scope="col">실험일</th>
                  {columns.map((c) => <th scope="col" key={c.item_id}>{head(c)}</th>)}
                  <th scope="col">동작</th>
                </tr>
              </thead>
              {pivot === null && pivotDone !== pivotKey ? <SkeletonRows cols={columns.length + 4} /> : (
              <tbody>
                {(pivot?.formulations ?? []).map((f) => (f.row_count === 0 ? (
                  <tr key={f.formulation_id}><td colSpan={columns.length + 4}>{f.code} · 보이는 실험 행이 없어요.</td></tr>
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
                          aria-invalid={!m.label.trim() || undefined} aria-describedby={!m.label.trim() ? `manual-name-${mi}` : undefined}
                          onChange={(e) => setManual(manual.map((x, i) => (i === mi ? { ...x, label: e.target.value } : x)))}
                          onBlur={() => setManualSent(manual)} />
                        {!m.label.trim() && <span className="field-error" id={`manual-name-${mi}`}> 이름을 넣으세요.</span>}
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
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              )}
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
            <label className="check-label">
              <input type="checkbox" aria-describedby="hint-summary" checked={showSummary} onChange={(e) => { setShowSummary(e.target.checked); writeSummaryPref(e.target.checked); }} /> 요약 보기(개수·최소·최대·평균)
            </label>
            {showSummary && <Hint kind="info" id="hint-summary" text="요약은 숫자로 읽힌 값만 세어요. 빈칸·한계 표기(<, >)·글자는 넣지 않아요. CSV에도 요약이 들어가요." />}
          </p>
          <p>
            <button type="button" disabled={manual.length >= MAX_MANUAL} onClick={() => setRows([...manual, { label: "", cells: {} }])}>행 추가(직접 입력)</button>
            {manual.length >= MAX_MANUAL && " 직접 입력 행은 20개까지예요."}
          </p>
          {itemIds.length === 0 && <p role="status">항목을 넣으면 값이 보여요.</p>}
          {pivot?.truncated && <p role="status">행이 많아 500개까지만 보여요.</p>}
        </section>
      )}

      {pivot && pivot.excluded.length > 0 && (
        <section aria-label="뺀 행" className="panel">
          <h2>뺀 행</h2>
          <ul className="chip-list">
            {pivot.excluded.map((x) => (
              <li key={x.run_id}>{x.label} <button type="button" aria-label={`${x.label} 되돌리기`} onClick={() => setExcluded(excluded.filter((id) => id !== x.run_id))}>되돌리기</button></li>
            ))}
          </ul>
        </section>
      )}

      {asking && (
        <ConfirmDialog title="저장한 표를 삭제할까요?" detail="저장한 표와 직접 입력한 행이 지워져요. 실험 결과는 그대로예요." confirmLabel="삭제"
          onConfirm={remove} onClose={() => setAsking(false)} />
      )}
      {itemAsk && (
        <ConfirmDialog title={`${labels[itemAsk] ?? "항목"} 항목을 뺄까요?`} detail={`직접 입력한 값 ${valueCount(itemAsk)}개가 함께 지워져요.`} confirmLabel="빼기"
          onConfirm={() => dropItem(itemAsk)} onClose={() => setConfirm("")} />
      )}
      {rowAsk && (
        <ConfirmDialog title={`${rowAsk.label.trim() || `직접 입력 행 ${rowIdx + 1}`} 행을 뺄까요?`} detail="직접 입력한 행이 지워져요." confirmLabel="빼기"
          onConfirm={() => setRows(manual.filter((_, i) => i !== rowIdx))} onClose={() => setConfirm("")} />
      )}
      {discarding !== null && (
        <ConfirmDialog title="저장하지 않은 변경을 버릴까요?" detail="버리고 다른 표를 열어요." confirmLabel="버리고 열기"
          onConfirm={() => load(discarding, true)} onClose={() => setDiscarding(null)} />
      )}
    </div>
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
  const [done, setDone] = useState(""); // 검색이 끝난 검색어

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
      (r) => { if (ok) { setFound(r); setDone(tail); setOpen(true); setActive(-1); } },
      (e) => { if (ok) { setFound([]); setOpen(false); showError(e); } }, // 검색 실패는 '일치 없음'이 아니다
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

  const show = open && q.trim() !== "" && found.length > 0;
  const none = q.trim() !== "" && done === q.trim() && found.length === 0;

  return (
    <div className="field-row">
      <label>프로젝트
        <select value={projectId} onChange={(e) => { setProjectId(e.target.value); setQ(""); }}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
        </select>
      </label>
      <div className="combo">
        <label>배합번호
          <input role="combobox" aria-autocomplete="list" aria-expanded={show} aria-controls={`${id}-list`} aria-invalid={none || undefined} aria-describedby={`${id}-msg`}
            aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined} value={q}
            onChange={(e) => setQ(e.target.value)} onKeyDown={onKeyDown} onBlur={() => setOpen(false)} />
        </label>
        <ul role="listbox" id={`${id}-list`} aria-label="배합 제안" hidden={!show} className="combo-list">
          {found.map((h, i) => (
            <li key={h.formulation_id} role="option" id={`${id}-${i}`} aria-selected={i === active} aria-disabled={!pickable(h) || undefined}
              onMouseDown={(e) => { e.preventDefault(); pick(h); }}>
              {h.code} · {h.table_name}{!h.latest_version_id ? " (값 없음)" : taken.includes(h.formulation_id) ? " (추가됨)" : ""}
            </li>
          ))}
        </ul>
        <p id={`${id}-msg`} className="field-msg" aria-live="polite">{none ? "일치하는 배합이 없어요." : ""}</p>
      </div>
    </div>
  );
}
