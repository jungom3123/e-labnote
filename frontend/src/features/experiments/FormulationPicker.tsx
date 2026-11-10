import { useEffect, useId, useState } from "react";
import { getTableById, Row, TableSummary } from "../formulation-table/api";

export type Pick = { id: string; code: string };

/**
 * 집어 놓기(끌기 대안, WCAG 2.5.7). 목록에서 배합을 집으면(↑↓ 이동, Space·클릭 집기/내려놓기, Esc 모두 내려놓기)
 * 부모가 "칸에 놓기" 버튼을 보여 준다. 놓는 자리는 끌어다 놓기(T34)와 같은 서버 명령이다.
 */
export function FormulationPicker({ tables, picked, setPicked }: { tables: TableSummary[]; picked: Pick[]; setPicked: (p: Pick[]) => void }) {
  const id = useId();
  const [tableId, setTableId] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [active, setActive] = useState(0);
  const tid = tables.find((t) => t.id === tableId)?.id ?? tables[0]?.id;

  useEffect(() => {
    if (!tid) {
      setRows([]);

      return;
    }

    let live = true; // 표를 빨리 바꿀 때 늦은 응답 버림
    getTableById(tid).then((t) => { if (live) { setRows(t.rows); setActive(0); } }, () => { if (live) setRows([]); });

    return () => { live = false; };
  }, [tid]);

  const toggle = (r: Row) => {
    if (!r.version_id) return;

    setPicked(picked.some((p) => p.id === r.formulation_id) ? picked.filter((p) => p.id !== r.formulation_id) : [...picked, { id: r.formulation_id, code: r.code }]);
  };

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(rows.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === " " && rows[active]) { e.preventDefault(); toggle(rows[active]); }
    else if (e.key === "Escape") setPicked([]);
  }

  return (
    <div>
      <h3>배합 고르기</h3>
      <label>배합표 선택
        <select value={tid ?? ""} onChange={(e) => setTableId(e.target.value)}>
          {tables.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      <small className="caption"> ↑↓로 이동, Space로 집기/내려놓기, Esc로 모두 내려놓기. 집은 뒤 칸 머리글의 "놓기" 버튼을 누르세요. (집은 배합 {picked.length}개)</small>
      <ul role="listbox" aria-multiselectable="true" aria-label="배합 목록" tabIndex={0} aria-activedescendant={rows[active] ? `${id}-${active}` : undefined}
        onKeyDown={onKeyDown} style={{ listStyle: "none", margin: 0, padding: 0, maxHeight: 200, overflow: "auto" }}>
        {rows.map((r, i) => {
          const on = picked.some((p) => p.id === r.formulation_id);

          return (
            <li key={r.formulation_id} id={`${id}-${i}`} role="option" aria-selected={on} aria-disabled={!r.version_id || undefined}
              style={{ cursor: r.version_id ? "pointer" : "default", fontWeight: on ? 700 : 400, outline: i === active ? "1px dotted currentColor" : undefined, background: on ? "var(--selected, #e8eefc)" : undefined }}
              onClick={() => { setActive(i); toggle(r); }}>
              {on ? "✓ " : ""}{r.code}{!r.version_id && " (값 없음)"}
            </li>
          );
        })}
        {rows.length === 0 && <li>배합이 없습니다.</li>}
      </ul>
    </div>
  );
}
