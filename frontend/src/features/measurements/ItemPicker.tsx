import { useEffect, useState } from "react";
import { asKind, createItem, itemKey, errorText, itemLabel, searchItems, splitOptions, useSubmitKey, type Item } from "./api";
import { LoadingButton } from "../feedback/LoadingButton";

/** 항목 검색(200 ms 디바운스) + 없으면 바로 새 항목 만들기. */
export function ItemPicker({ taken, onPick, onCreated, canCreate = true }: { taken: string[]; onPick: (i: Item) => void; onCreated: () => void; canCreate?: boolean }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Item[]>([]);
  const [making, setMaking] = useState(false);
  const [unit, setUnit] = useState("");
  const [kind, setKind] = useState<Item["kind"]>("NUMBER");
  const [opts, setOpts] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = useSubmitKey();

  useEffect(() => {
    if (!q.trim()) {
      setFound([]);

      return;
    }

    let live = true;
    const t = setTimeout(() => searchItems(q.trim()).then((r) => live && setFound(r.filter((i) => i.active)), () => live && setFound([])), 200);

    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);

  const exact = found.some((i) => i.key === itemKey(q, unit));

  async function make() {
    const body = { name: q.trim(), unit: unit.trim(), kind, grade_options: kind === "GRADE" ? splitOptions(opts) : [] };

    setError("");
    setBusy(true);

    try {
      const { id } = await createItem(body, submit.keyFor(JSON.stringify(body)));
      const created = (await searchItems(q.trim())).find((i) => i.id === id);

      submit.done();
      onCreated();

      if (created) {
        onPick(created);
        setQ("");
        setMaking(false);
      }
    } catch (e) {
      setError(errorText(/* SAFETY: api()는 항상 Error(ApiError 포함)를 던진다. */ e as Error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <label>항목 검색 <input value={q} onChange={(e) => { setQ(e.target.value); setMaking(false); }} /></label>
      {q.trim() && (
        <ul aria-label="항목 제안">
          {found.map((i) => {
            const added = taken.includes(i.id);

            return (
              <li key={i.id}>
                <button type="button" disabled={added} onClick={() => { onPick(i); setQ(""); }}>{itemLabel(i)}{added && " (추가됨)"}</button>
              </li>
            );
          })}
          {canCreate && !exact && (
            <li>
              <button type="button" onClick={() => setMaking(true)}>"{q.trim()}" 새 항목 만들기</button>
            </li>
          )}
        </ul>
      )}
      {canCreate && making && (
        <div className="panel quiet">
          <label>새 항목 단위 <input value={unit} onChange={(e) => setUnit(e.target.value)} /></label>
          <label>새 항목 종류
            <select value={kind} onChange={(e) => setKind(asKind(e.target.value))}>
              <option value="NUMBER">숫자</option><option value="GRADE">등급</option><option value="TEXT">글자</option>
            </select>
          </label>
          {kind === "GRADE" && <label>새 항목 등급 선택지 <input value={opts} onChange={(e) => setOpts(e.target.value)} /></label>}
          <LoadingButton type="button" className="primary" busy={busy} onClick={make}>항목 만들고 추가</LoadingButton>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
