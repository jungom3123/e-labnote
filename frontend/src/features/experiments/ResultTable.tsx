import { useEffect, useRef, useState } from "react";
import { Cell, Column, Experiment, ResultTable as Table } from "./api";
import { Hint } from "../nav/Hint";
import { ItemPicker } from "../measurements/ItemPicker";
import { listTemplates, type TemplateSummary } from "../measurements/api";

export type ColumnsBody = { template_version_id: string | null; extra_item_ids: string[] };

/** ok false: 저장 안 됨. msg는 입력 오류(422) 문구이고 다른 오류는 page가 맨 위에 보인다. */
export type SaveResult = { ok: boolean; msg?: string };

type Props = {
  exp: Experiment; writable: boolean; working: boolean;
  onColumns: (build: (rt: Table) => ColumnsBody) => void;
  onCell: (runId: string, itemId: string, value: string | null) => Promise<SaveResult>;
};

const extraOf = (rt: Table) => rt.columns.filter((c) => c.source === "EXTRA").map((c) => c.item_id);

const head = (c: Column) => `${c.name} (${c.unit || "단위 없음"})${c.active ? "" : " · 사용 중지"}`;

const hint = (c: Column, cell?: Cell) => (cell?.status === "BELOW_LIMIT" ? "한계 미만(집계 제외)" : cell?.status === "ABOVE_LIMIT" ? "한계 초과(집계 제외)"
  : c.kind === "NUMBER" && cell?.status === "NOT_MEASURED" && cell.value ? "집계 제외" : "");

/** 결과 데이터 표(T31): 행 = 차시, 열 = 측정 항목, 셀 = 입력 원문. */
export function ResultTable({ exp, writable, working, onColumns, onCell }: Props) {
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [adding, setAdding] = useState(false);
  const rt = exp.result_table;
  const tpl = rt.template;

  useEffect(() => {
    if (writable) listTemplates().then(setTemplates, () => setTemplates([]));
  }, [writable]);

  const latest = tpl && templates.find((t) => t.id === tpl.template_id)?.latest_version_id;
  const options = templates.filter((t) => t.active && t.latest_version_id);

  return (
    <section aria-label="결과 데이터" className="panel" data-step="결과 데이터">
      <div className="panel-head">
        <h2>결과 데이터</h2>
        {writable && <Hint text="배합을 넣으면 행(No.)이 생겨요. 측정 템플릿을 고르거나 ‘열 추가’로 열을 만든 뒤 값을 넣으세요." />}
        {writable && (
          <div className="field-row">
            <select aria-label="측정 템플릿" value={tpl?.template_id ?? ""} disabled={working}
              onChange={(e) => {
                const vid = e.target.value ? (templates.find((t) => t.id === e.target.value)?.latest_version_id ?? null) : null;

                onColumns((cur) => ({ template_version_id: vid, extra_item_ids: extraOf(cur) }));
              }}>
              <option value="">측정 템플릿 없음</option>
              {tpl && !options.some((t) => t.id === tpl.template_id) && <option value={tpl.template_id}>{tpl.name}</option>}
              {options.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <button type="button" aria-expanded={adding} onClick={() => setAdding(!adding)}>열 추가</button>
          </div>
        )}
      </div>
      {writable && tpl && tpl.latest_version_no > tpl.version_no && (
        <p role="status">
          새 버전 v{tpl.latest_version_no} 있음 {latest && <button type="button" disabled={working} onClick={() => onColumns((cur) => ({ template_version_id: latest, extra_item_ids: extraOf(cur) }))}>최신 버전으로 바꾸기</button>}
        </p>
      )}
      {!writable && tpl && <p>측정 템플릿 {tpl.name} v{tpl.version_no}</p>}
      {writable && adding && (
        <ItemPicker taken={rt.columns.map((c) => c.item_id)} onCreated={() => undefined}
          onPick={(i) => { setAdding(false); onColumns((cur) => ({ template_version_id: cur.template?.version_id ?? null, extra_item_ids: [...new Set([...extraOf(cur), i.id])] })); }} />
      )}
      <div className="scroll-x">
          <table className="data" aria-label="결과 표">
            <thead>
              <tr>
                <th scope="col">No.</th>
                {rt.columns.map((c) => (
                  <th scope="col" key={c.item_id} className={c.kind === "NUMBER" ? "num" : undefined}>
                    {head(c)}
                    {writable && c.source === "EXTRA" && (
                      <> <button type="button" disabled={working} aria-label={`${c.name} 열 빼기`}
                        onClick={() => onColumns((cur) => ({ template_version_id: cur.template?.version_id ?? null, extra_item_ids: extraOf(cur).filter((x) => x !== c.item_id) }))}>열 빼기</button></>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {exp.runs.map((r, ri) => (
                <tr key={r.id}>
                  <th scope="row" title={`${exp.code}#${r.run_no}`}>No.{r.run_no} <small>{r.label}</small></th>
                  {rt.columns.map((c) => {
                    const cell = rt.cells[r.id]?.[c.item_id];
                    const next = exp.runs[ri + 1];

                    return (
                      <td key={c.item_id} className={c.kind === "NUMBER" ? "num" : undefined}>
                        {writable
                          ? <CellInput col={c} cell={cell} label={`No.${r.run_no} ${c.name}`} id={`${r.id}:${c.item_id}`} nextId={next && `${next.id}:${c.item_id}`}
                            onSave={(v) => onCell(r.id, c.item_id, v || null)} />
                          : <span title={hint(c, cell) || undefined} data-status={cell?.status}>{cell?.value ?? ""}</span>}
                        {hint(c, cell) === "집계 제외" && <small> 집계 제외</small>}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {exp.runs.length === 0 && <tr><td className="empty" colSpan={rt.columns.length + 1}>행이 없어요.</td></tr>}
              {exp.runs.length > 0 && rt.columns.length === 0 && <tr><td className="empty" colSpan={1}>열이 없어요.</td></tr>}
            </tbody>
          </table>
        </div>
    </section>
  );
}

function CellInput({ col, cell, label, id, nextId, onSave }: {
  col: Column; cell?: Cell; label: string; id: string; nextId?: string; onSave: (v: string) => Promise<SaveResult>;
}) {
  const server = cell?.value ?? "";
  const [value, setValue] = useState(server);
  const [error, setError] = useState("");
  const [unsaved, setUnsaved] = useState(false);
  const sent = useRef(server); // 이미 보낸(또는 서버에 있는) 값: blur·Enter가 겹쳐도 한 번만 저장
  const serverRef = useRef(server);
  const valueRef = useRef(value);

  serverRef.current = server;
  valueRef.current = value;
  const list = col.kind === "GRADE" ? `dl-${id}` : undefined;

  // 입력 중(보낸 값과 다른 글)이면 서버 값으로 덮어쓰지 않는다
  useEffect(() => {
    if (valueRef.current.trim() !== sent.current) return;

    sent.current = server;
    setValue(server);
  }, [server]);

  async function commit() {
    const v = value.trim();

    if (v === sent.current) return;

    sent.current = v;

    const r = await onSave(v);

    setError(r.msg ?? "");
    setUnsaved(!r.ok);

    if (!r.ok) sent.current = serverRef.current; // 다음 blur·Enter에 다시 보낸다
  }

  return (
    <>
      <input aria-label={label} data-cell={id} value={value} maxLength={50} list={list} inputMode={col.kind === "NUMBER" ? "decimal" : undefined}
        data-status={cell?.status} title={hint(col, cell) || undefined} style={{ width: 96 }}
        aria-invalid={error ? true : undefined} aria-describedby={error ? `err-${id}` : undefined}
        onChange={(e) => setValue(e.target.value)} onBlur={commit}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;

          if (e.key === "Escape") {
            setValue(server);
            sent.current = server;
            setError("");
            setUnsaved(false);
          } else if (e.key === "Enter") {
            e.preventDefault();

            const nx = nextId && document.querySelector<HTMLInputElement>(`[data-cell="${nextId}"]`);

            if (nx) nx.focus(); else commit();
          }
        }} />
      {list && <datalist id={list}>{col.grade_options.map((o) => <option key={o} value={o} />)}</datalist>}
      {error && <span role="alert" id={`err-${id}`} className="field-error"> {error}</span>}
      {unsaved && !error && <span role="status" className="field-error"> 저장 안 됨</span>}
    </>
  );
}
