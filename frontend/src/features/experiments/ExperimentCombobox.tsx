import { useCallback, useId, useRef, useState } from "react";
import { useSuggestions } from "../search/useSuggestions";
import { ExperimentSummary, listExperiments } from "./api";

// 새 번호는 약어를 품는다(A-78, `PAM-T260401`). 약어 없는 옛 번호만 `PAM · 0077`로 보인다
export const expNo = (x: Pick<ExperimentSummary, "project_code" | "code">) => (x.code.startsWith(`${x.project_code}-`) ? x.code : `${x.project_code} · ${x.code}`);
export const expLabel = (x: ExperimentSummary) => `${expNo(x)}${x.title ? ` · ${x.title}` : ""}`;

/** 실험 검색 콤보박스(MaterialCombobox와 같은 WAI-ARIA list autocomplete). 고르면 onPick(실험), 글자를 고치면 onPick(null). */
export function ExperimentCombobox({ label, hideLabel, disabled, excludeId, accept, onPick }: { label: string; hideLabel?: boolean; disabled?: boolean; excludeId?: string; accept?: (x: ExperimentSummary) => boolean; onPick: (x: ExperimentSummary | null) => void }) {
  const id = useId();
  const [q, setQ] = useState("");
  const picked = useRef(""); // 고른 뒤 입력칸에 남긴 글: 다시 검색하지 않는다
  const search = useCallback((s: string) => listExperiments({ q: s }).then((r) => r.filter((x) => x.id !== excludeId && (accept?.(x) ?? true))), [excludeId, accept]);
  const { found, setFound, open, setOpen, active, done, navigate } = useSuggestions(q === picked.current ? "" : q.trim(), search);

  const pick = (x: ExperimentSummary) => { onPick(x); picked.current = expLabel(x); setQ(expLabel(x)); setOpen(false); setFound([]); };

  function onKeyDown(ev: React.KeyboardEvent) {
    if (navigate(ev)) return;

    if (ev.key === "Enter" && open && !ev.nativeEvent.isComposing) {
      const x = found[active] ?? (found.length === 1 ? found[0] : undefined);

      if (x) { ev.preventDefault(); pick(x); }
    }
  }

  const show = open && q.trim() !== "" && found.length > 0;
  const none = q.trim() !== "" && done === q.trim() && q !== picked.current && found.length === 0;

  return (
    <div className="combo">
      <label>
        {hideLabel ? <span className="sr-only">{label}</span> : label}
        <input role="combobox" aria-autocomplete="list" aria-expanded={show} aria-controls={`${id}-list`} aria-invalid={none || undefined} aria-describedby={`${id}-msg`} disabled={disabled}
          aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined} value={q}
          onChange={(ev) => { setQ(ev.target.value); onPick(null); }} onKeyDown={onKeyDown} onBlur={() => setOpen(false)} />
      </label>
      <ul role="listbox" id={`${id}-list`} aria-label={`${label} 제안`} hidden={!show} className="combo-list">
        {found.map((x, i) => (
          <li key={x.id} role="option" id={`${id}-${i}`} aria-selected={i === active}
            onMouseDown={(ev) => { ev.preventDefault(); pick(x); }}>
            {expLabel(x)}
          </li>
        ))}
      </ul>
      <p id={`${id}-msg`} className="field-msg" aria-live="polite">{none ? "일치하는 실험이 없어요." : ""}</p>
    </div>
  );
}
