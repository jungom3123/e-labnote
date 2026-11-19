import { useEffect, useId, useState } from "react";
import { ExperimentSummary, listExperiments } from "./api";

// 새 번호는 약어를 품는다(A-78, `PAM-T260401`). 약어 없는 옛 번호만 `PAM · 0077`로 보인다
export const expNo = (x: Pick<ExperimentSummary, "project_code" | "code">) => (x.code.startsWith(`${x.project_code}-`) ? x.code : `${x.project_code} · ${x.code}`);
export const expLabel = (x: ExperimentSummary) => `${expNo(x)}${x.title ? ` · ${x.title}` : ""}`;

/** 실험 검색 콤보박스(MaterialCombobox와 같은 WAI-ARIA list autocomplete). 고르면 onPick(실험), 글자를 고치면 onPick(null). */
export function ExperimentCombobox({ label, hideLabel, disabled, excludeId, accept, onPick }: { label: string; hideLabel?: boolean; disabled?: boolean; excludeId?: string; accept?: (x: ExperimentSummary) => boolean; onPick: (x: ExperimentSummary | null) => void }) {
  const id = useId();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<ExperimentSummary[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    if (!q.trim()) {
      setFound([]); setOpen(false); setActive(-1);

      return;
    }

    let live = true; // 늦게 온 옛 응답 버림

    const t = setTimeout(() => listExperiments({ q: q.trim() }).then(
      (r) => { if (live) { setFound(r.filter((x) => x.id !== excludeId && (accept?.(x) ?? true))); setOpen(true); setActive(-1); } },
      () => { if (live) { setFound([]); setOpen(true); } },
    ), 200);

    return () => { live = false; clearTimeout(t); };
  }, [q, excludeId, accept]);

  const pick = (x: ExperimentSummary) => { onPick(x); setQ(expLabel(x)); setOpen(false); setFound([]); };

  function onKeyDown(ev: React.KeyboardEvent) {
    if (ev.key === "ArrowDown") { ev.preventDefault(); setOpen(true); setActive((a) => Math.min(found.length - 1, a + 1)); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (ev.key === "Escape") setOpen(false);
    else if (ev.key === "Enter" && open && !ev.nativeEvent.isComposing) {
      const x = found[active] ?? (found.length === 1 ? found[0] : undefined);

      if (x) { ev.preventDefault(); pick(x); }
    }
  }

  const show = open && q.trim() !== "";

  return (
    <div style={{ position: "relative" }}>
      <label>
        {hideLabel ? <span className="sr-only">{label}</span> : label}
        <input role="combobox" aria-autocomplete="list" aria-expanded={show} aria-controls={`${id}-list`} disabled={disabled}
          aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined} value={q}
          onChange={(ev) => { setQ(ev.target.value); onPick(null); }} onKeyDown={onKeyDown} onBlur={() => setOpen(false)} />
      </label>
      <ul role="listbox" id={`${id}-list`} aria-label={`${label} 제안`} hidden={!show} style={{ listStyle: "none", margin: 0, padding: 0, position: "absolute", zIndex: 10, left: 0, right: 0, background: "var(--c-bg)", border: "1px solid var(--c-control)" }}>
        {found.map((x, i) => (
          <li key={x.id} role="option" id={`${id}-${i}`} aria-selected={i === active} style={{ cursor: "pointer", background: i === active ? "var(--c-point-tint)" : undefined }}
            onMouseDown={(ev) => { ev.preventDefault(); pick(x); }}>
            {expLabel(x)}
          </li>
        ))}
        {found.length === 0 && <li>일치하는 실험이 없습니다.</li>}
      </ul>
    </div>
  );
}
