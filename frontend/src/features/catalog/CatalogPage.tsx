import { FormEvent, ReactNode, useEffect, useState } from "react";
import { api, JsonBody, newRequestKey } from "../../api/client";
import { AssetsPanel } from "../assets/AssetsPanel";
import { ExperimentsPanel } from "../experiments/ExperimentsPanel";
import { showError } from "../feedback/feedback";

type Material = { id: string; code: string; name: string; supplier_name: string };

type Lot = { id: string; supplier_lot_code: string; received_date: string | null };

type Formulation = { id: string; code: string; name: string; latest_version: number | null };

function useLoad<T>(path: string | null): [T[], () => void] {
  const [items, setItems] = useState<T[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (path) api.get<T[]>(path).then(setItems, () => setItems([]));
    else setItems([]);
  }, [path, tick]);

  return [items, () => setTick((t) => t + 1)];
}

function AddForm({ label, fields, onSubmit }: { label: string; fields: [string, string][]; onSubmit: (d: Record<string, string>) => Promise<void> }) {
  const [error, setError] = useState("");

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setError("");

    try {
      // SAFETY: 이 폼에는 text input만 있어 FormData 값이 모두 문자열이다.
      await onSubmit(Object.fromEntries(new FormData(form)) as Record<string, string>);
      form.reset();
    } catch (err) {
      setError(showError(err));
    }
  }

  return (
    <form onSubmit={submit} style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "end" }}>
      {fields.map(([name, text]) => (
        <label key={name}>{text} <input name={name} required={!name.startsWith("opt_")} /></label>
      ))}
      <button type="submit">{label}</button>
      {error && <span role="alert">{error}</span>}
    </form>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="panel" data-step={title}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export function CatalogPage({ canWrite }: { userId: string; canWrite: boolean }) {
  const [materials, reloadMaterials] = useLoad<Material>("/materials");
  const [materialId, setMaterialId] = useState("");
  const [lots, reloadLots] = useLoad<Lot>(materialId ? `/material-lots?material_id=${materialId}` : null);
  const [formulations] = useLoad<Formulation>("/formulations");
  const post = (path: string, data: JsonBody, reload: () => void) => api.post(path, data, newRequestKey()).then(reload);

  return (
    <main className="page">
      <h1 data-coach="실험과 원료·로트를 등록합니다.">실험·원료 등록하기</h1>
      <p>원료·로트·배합·문서의 출처 관계만 관리합니다. 재고 수량·보관 위치는 다루지 않습니다.</p>

      <ExperimentsPanel canWrite={canWrite} />

      <AssetsPanel />
      <Panel title="원료">
        <ul>
          {materials.map((m) => (
            <li key={m.id}>
              <button className="pick" onClick={() => setMaterialId(m.id)} aria-pressed={m.id === materialId}>{m.code} · {m.name}</button>
              {m.supplier_name && ` (${m.supplier_name})`}
            </li>
          ))}
        </ul>
        <AddForm label="원료 등록" fields={[["code", "원료 코드"], ["name", "원료명"], ["opt_supplier", "공급사"]]}
          onSubmit={(d) => post("/materials", { code: d.code, name: d.name, supplier_name: d.opt_supplier }, reloadMaterials)} />
      </Panel>
      {materialId && (
        <Panel title="로트">
          <ul>{lots.map((l) => <li key={l.id}>{l.supplier_lot_code}{l.received_date && ` · 입고 ${l.received_date}`}</li>)}</ul>
          <AddForm label="로트 등록" fields={[["code", "공급사 로트"]]}
            onSubmit={(d) => post("/material-lots", { material_id: materialId, supplier_lot_code: d.code }, reloadLots)} />
        </Panel>
      )}
      {formulations.length > 0 && (
        <Panel title="옛 자료실 배합">
          <p>배합표로 옮겨지지 않은 이전 기록입니다. 읽기 전용이며, 새 배합은 프로젝트의 배합표에서 만드세요.</p>
          <ul>
            {formulations.map((f) => <li key={f.id}>{f.code} · {f.name} · {f.latest_version ? `버전 ${f.latest_version}` : "버전 없음"}</li>)}
          </ul>
        </Panel>
      )}
    </main>
  );
}
