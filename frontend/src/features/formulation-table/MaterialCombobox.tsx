import { useEffect, useId, useRef, useState } from "react";
import { LauncherIcon } from "../home/icons";
import { useSuggestions } from "../search/useSuggestions";
import { IconButton } from "../nav/IconButton";
import { Material, searchMaterials } from "./api";

/** 원료 검색 콤보박스(WAI-ARIA list autocomplete). 고르면 onPick(원료), 글자를 고치면 onPick(null). 원료를 만들지는 않는다. */
export function MaterialCombobox({ taken, disabled, onPick, onLeave, error }: { taken: string[]; disabled?: boolean; onPick: (m: Material | null) => void; onLeave?: () => void; error?: string }) {
  const id = useId();
  const [q, setQ] = useState("");
  const picked = useRef(""); // 고른 뒤 입력칸에 남긴 글: 다시 검색하지 않는다
  const { found, open, setOpen, active, done, navigate } = useSuggestions(q === picked.current ? "" : q.trim(), searchMaterials);

  // 비활성이 되면(열 이름을 쓰는 중) 검색어를 비운다
  useEffect(() => { if (disabled) { setQ(""); picked.current = ""; } }, [disabled]);

  const pick = (m: Material) => {
    if (taken.includes(m.id)) return;

    picked.current = `${m.name} · ${m.code}`;
    onPick(m); setQ(picked.current); setOpen(false);
  };

  function onKeyDown(e: React.KeyboardEvent) {
    if (navigate(e)) return;

    if (e.key === "Enter" && open && !e.nativeEvent.isComposing) {
      const m = found[active] ?? (found.length === 1 ? found[0] : undefined);

      if (m) { e.preventDefault(); pick(m); }
    }
    else if (e.key === "Tab") setOpen(false);
  }

  const showList = open && q.trim() !== "" && found.length > 0;
  const none = q.trim() !== "" && done === q.trim() && q !== picked.current && found.length === 0;

  return (
    <div className="combo">
      <label>
        원료 검색
        <input role="combobox" aria-autocomplete="list" aria-expanded={showList} aria-controls={`${id}-list`} disabled={disabled}
          aria-invalid={none || !!error || undefined} aria-describedby={`${id}-msg`}
          aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined} value={q}
          onChange={(e) => { setQ(e.target.value); onPick(null); }} onKeyDown={onKeyDown} onBlur={() => setOpen(false)} />
      </label>
      <ul role="listbox" id={`${id}-list`} aria-label="원료 제안" hidden={!showList} className="combo-list">
        {found.map((m, i) => {
          const added = taken.includes(m.id);

          return (
            <li key={m.id} role="option" id={`${id}-${i}`} aria-selected={i === active} aria-disabled={added || undefined}
              onMouseDown={(e) => { e.preventDefault(); pick(m); }}>
              {m.name} · {m.code}{added && " (추가됨)"}{m.supplier_name && <small> {m.supplier_name}</small>}
            </li>
          );
        })}
      </ul>
      <p className="field-msg action">
        <span id={`${id}-msg`} aria-live="polite">{none ? "일치하는 원료가 없어요. 실험·원료 화면에서 등록하세요." : error ?? ""}</span>
        {none && <IconButton label="실험·원료로 이동" href="#/catalog" icon={<LauncherIcon id="open" />} onClick={onLeave} />}
      </p>
      {showList && (
        <span role="status" aria-live="polite" className="sr-only">
          검색 결과 {found.length}건
        </span>
      )}
    </div>
  );
}
