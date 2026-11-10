import { useEffect, useId, useState } from "react";
import { Material, searchMaterials } from "./api";

/** 원료 검색 콤보박스(WAI-ARIA list autocomplete). 원료를 만들지는 않는다. */
export function MaterialCombobox({ taken, disabled, onPick }: { taken: string[]; disabled?: boolean; onPick: (m: Material) => void }) {
  const id = useId();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Material[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    if (!q.trim()) {
      setFound([]); setOpen(false); setActive(-1);

      return;
    }

    let live = true;


    const t = setTimeout(() => searchMaterials(q.trim()).then(
      (r) => { if (live) { setFound(r); setOpen(true); setActive(-1); } },
      () => { if (live) { setFound([]); setOpen(true); } },
    ), 200);

    return () => { live = false; clearTimeout(t); };
  }, [q]);

  const pick = (m: Material) => {
    if (taken.includes(m.id)) return;

    onPick(m); setQ(""); setOpen(false);
  };

  const move = (d: number) => setActive((a) => Math.min(found.length - 1, Math.max(0, a + d)));

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Escape") setOpen(false);
    else if (e.key === "Enter" && open && !e.nativeEvent.isComposing) {
      const m = found[active] ?? (found.length === 1 ? found[0] : undefined);

      if (m) { e.preventDefault(); pick(m); }
    }
    else if (e.key === "Tab") setOpen(false);
  }

  const showList = open && q.trim() !== "";

  return (
    <div style={{ position: "relative" }}>
      <label>
        원료 검색
        <input role="combobox" aria-autocomplete="list" aria-expanded={showList} aria-controls={`${id}-list`} disabled={disabled}
          aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKeyDown} onBlur={() => setOpen(false)} />
      </label>
      <ul role="listbox" id={`${id}-list`} aria-label="원료 제안" hidden={!showList} style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {found.map((m, i) => {
          const added = taken.includes(m.id);

          return (
            <li key={m.id} role="option" id={`${id}-${i}`} aria-selected={i === active} aria-disabled={added || undefined}
              style={{ cursor: added ? "default" : "pointer", background: i === active ? "var(--selected, #e8eefc)" : undefined }}
              onMouseDown={(e) => { e.preventDefault(); pick(m); }}>
              {m.name} · {m.code}{added && " (추가됨)"}{m.supplier_name && <small> {m.supplier_name}</small>}
            </li>
          );
        })}
        {found.length === 0 && <li>일치하는 원료가 없습니다. 실험·원료 화면에서 등록하세요.</li>}
      </ul>
      {showList && (
        <span role="status" aria-live="polite" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
          검색 결과 {found.length}건
        </span>
      )}
    </div>
  );
}
