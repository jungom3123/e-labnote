import { useCallback, useId, useState } from "react";
import type { TableSummary } from "../formulation-table/api";
import { useSuggestions } from "../search/useSuggestions";
import { FormulationHit, searchFormulations, Slot, Unresolved } from "./api";

const SEP = /[,;\n，]/;

/** 마지막 구분자 뒤 토막(자동완성 검색어)과 그 앞부분. */
const split = (v: string) => {
  const i = Math.max(...[",", ";", "\n", "，"].map((c) => v.lastIndexOf(c)));

  return { head: v.slice(0, i + 1), tail: v.slice(i + 1).trim() };
};

export const slotName = (s: Slot) => s.name || "배합";

/** 번호 직접 입력 + 자동완성. 해석하지 못한 번호는 입력에 남기고 칩으로 알린다. */
export function FormulationEntry({ projectId, slots, tables, unresolved, onSubmit }: {
  projectId: string; slots: Slot[]; tables: TableSummary[]; unresolved: Unresolved[];
  onSubmit: (slot: Slot, text: string, tableId: string | undefined) => Promise<Unresolved[] | null>;
}) {
  const id = useId();
  const [sending, setSending] = useState(false);
  const [slotId, setSlotId] = useState("");
  const [tableId, setTableId] = useState("");
  const [text, setText] = useState("");
  const slot = slots.find((s) => s.id === slotId) ?? slots[0];
  const table = tables.find((t) => t.id === tableId) ?? tables[0];
  const { head, tail } = split(text);
  const search = useCallback((q: string) => searchFormulations(projectId, q), [projectId]);
  const { found, open, setOpen, active, done, navigate } = useSuggestions(tail, search);

  const pick = (h: FormulationHit) => {
    if (!h.latest_version_id) return;

    setText(`${head}${head && !head.endsWith("\n") ? " " : ""}${h.code}, `);
    setOpen(false);
  };

  async function go() {
    if (!text.trim() || sending || !slot) return;

    setSending(true);

    const left = await onSubmit(slot, text, table?.id).finally(() => setSending(false));

    if (left) setText(left.map((u) => u.text).join(", "));
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing || navigate(e)) return;

    if (e.key === "Enter") {
      e.preventDefault();

      if (open && found[active]) pick(found[active]);
      else go();
    }
  }

  const show = open && tail !== "" && found.length > 0;
  const none = tail !== "" && done === tail && found.length === 0;

  return (
    <div className="field-row">
      {slots.length > 1 && (
        <label>넣을 칸
          <select value={slot?.id} onChange={(e) => setSlotId(e.target.value)}>
            {slots.map((s) => <option key={s.id} value={s.id}>{slotName(s)}</option>)}
          </select>
        </label>
      )}
      <label>배합표(숫자만 입력할 때)
        <select value={table?.id ?? ""} onChange={(e) => setTableId(e.target.value)}>
          {tables.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      <div className="combo">
        <label>배합번호 입력
          <input role="combobox" aria-autocomplete="list" aria-expanded={show} aria-controls={`${id}-list`} aria-invalid={none || undefined} aria-describedby={`${id}-msg`} placeholder="PAM-U-001, PAM-U-003~005"
            aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined} value={text}
            onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} onBlur={() => setOpen(false)}
            onPaste={(e) => { // 입력 칸이 줄바꿈을 공백으로 바꾸므로 구분자로 먼저 바꿔 넣는다
              const t = e.clipboardData.getData("text");

              if (SEP.test(t) && t.includes("\n")) { e.preventDefault(); setText(text + t.trim().replace(/\r?\n/g, ", ")); }
            }} />
        </label>
        <ul role="listbox" id={`${id}-list`} aria-label="배합 제안" hidden={!show} className="combo-list">
          {found.map((h, i) => (
            <li key={h.formulation_id} role="option" id={`${id}-${i}`} aria-selected={i === active} aria-disabled={!h.latest_version_id || undefined}
              onMouseDown={(e) => { e.preventDefault(); pick(h); }}>
              {h.code} · {h.table_name}{!h.latest_version_id && " (값 없음)"}
            </li>
          ))}
        </ul>
        <p id={`${id}-msg`} className="field-msg" aria-live="polite">{none ? "일치하는 배합이 없어요." : ""}</p>
      </div>
      <button type="button" disabled={sending || !text.trim()} onClick={go}>넣기</button>
      {unresolved.length > 0 && (
        <ul role="alert" aria-label="넣지 못한 번호" className="chip-list">
          {unresolved.map((u, i) => (
            <li key={`${u.text}-${i}`} className="badge danger">{u.text} — {u.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
