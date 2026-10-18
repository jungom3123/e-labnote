import { FormEvent, ReactNode, useEffect, useState } from "react";
import { api, ApiError, newRequestKey } from "../../api/client";
import { AssetsPanel } from "../assets/AssetsPanel";
import { listProjects, Project } from "../projects/api";

type Collection = { id: string; scope: "PERSONAL" | "PROJECT" | "LAB"; name: string };
type Material = { id: string; code: string; name: string; supplier_name: string };
type Lot = { id: string; supplier_lot_code: string; received_date: string | null };
type Formulation = { id: string; code: string; name: string; latest_version: number | null };
type Experiment = { id: string; code: string; title: string };

const SCOPE: Record<Collection["scope"], string> = { PERSONAL: "개인", PROJECT: "프로젝트", LAB: "실험실" };

function useLoad<T>(path: string | null): [T[], () => void] {
  const [items, setItems] = useState<T[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (path) api.get<T[]>(path).then(setItems, () => setItems([]));
    else setItems([]);
  }, [path, tick]);
  return [items, () => setTick((t) => t + 1)];
}

function AddForm({ label, fields, onSubmit }: { label: string; fields: [string, string][]; onSubmit: (d: Record<string, string>) => Promise<unknown> }) {
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setError("");
    try {
      await onSubmit(Object.fromEntries(new FormData(form)) as Record<string, string>);
      form.reset();
    } catch (err) {
      setError(err instanceof ApiError ? Object.values(err.fields ?? {}).join(" ") || err.message : String(err));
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
    <section aria-label={title} style={{ border: "1px solid #ddd", padding: 8, display: "grid", gap: 6 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>{title}</h2>
      {children}
    </section>
  );
}

export function CatalogPage() {
  const [collections, reloadCollections] = useLoad<Collection>("/collections");
  const [collId, setCollId] = useState("");
  const [materials, reloadMaterials] = useLoad<Material>(collId ? `/materials?collection_id=${collId}` : null);
  const [materialId, setMaterialId] = useState("");
  const [lots, reloadLots] = useLoad<Lot>(materialId ? `/material-lots?material_id=${materialId}` : null);
  const [formulations, reloadFormulations] = useLoad<Formulation>(collId ? `/formulations?collection_id=${collId}` : null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [experiments, reloadExperiments] = useLoad<Experiment>(projectId ? `/experiments?project_id=${projectId}` : null);

  useEffect(() => {
    listProjects().then(setProjects, () => setProjects([]));
  }, []);

  const post = (path: string, data: object, reload: () => void) => api.post(path, data, newRequestKey()).then(reload);

  return (
    <main style={{ padding: 16, display: "grid", gap: 12, maxWidth: 960 }}>
      <h1>자료실</h1>
      <p>원료·로트·배합·문서의 출처 관계만 관리합니다. 재고 수량·보관 위치는 다루지 않습니다.</p>

      <Panel title="자료 묶음">
        <label>
          자료 묶음 선택
          <select value={collId} onChange={(e) => { setCollId(e.target.value); setMaterialId(""); }}>
            <option value="">선택</option>
            {collections.map((c) => <option key={c.id} value={c.id}>[{SCOPE[c.scope]}] {c.name}</option>)}
          </select>
        </label>
        <AddForm label="개인 자료 묶음 만들기" fields={[["name", "묶음 이름"]]}
          onSubmit={(d) => post("/collections", { scope: "PERSONAL", name: d.name }, reloadCollections)} />
      </Panel>

      {collId && (
        <>
          <AssetsPanel collectionId={collId} />
          <Panel title="원료">
            <ul>
              {materials.map((m) => (
                <li key={m.id}>
                  <button onClick={() => setMaterialId(m.id)} aria-pressed={m.id === materialId}>{m.code} · {m.name}</button>
                  {m.supplier_name && ` (${m.supplier_name})`}
                </li>
              ))}
            </ul>
            <AddForm label="원료 등록" fields={[["code", "원료 코드"], ["name", "원료명"], ["opt_supplier", "공급사"]]}
              onSubmit={(d) => post("/materials", { collection_id: collId, code: d.code, name: d.name, supplier_name: d.opt_supplier }, reloadMaterials)} />
          </Panel>
          {materialId && (
            <Panel title="로트">
              <ul>{lots.map((l) => <li key={l.id}>{l.supplier_lot_code}{l.received_date && ` · 입고 ${l.received_date}`}</li>)}</ul>
              <AddForm label="로트 등록" fields={[["code", "공급사 로트"]]}
                onSubmit={(d) => post("/material-lots", { material_id: materialId, supplier_lot_code: d.code }, reloadLots)} />
            </Panel>
          )}
          <Panel title="배합">
            <ul>
              {formulations.map((f) => (
                <li key={f.id}>
                  {f.code} · {f.name} · {f.latest_version ? `버전 ${f.latest_version}` : "버전 없음"}{" "}
                  <button onClick={() => post(`/formulations/${f.id}/versions`, { registration_status: "REFERENCE_ONLY" }, reloadFormulations)}>
                    번호만 등록 버전 추가
                  </button>
                </li>
              ))}
            </ul>
            <AddForm label="배합 등록" fields={[["code", "배합 코드"], ["name", "배합명"]]}
              onSubmit={(d) => post("/formulations", { collection_id: collId, code: d.code, name: d.name }, reloadFormulations)} />
          </Panel>
        </>
      )}

      <Panel title="실험번호">
        <label>
          실험 프로젝트
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">선택</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
          </select>
        </label>
        {projectId && (
          <>
            <ul>{experiments.map((x) => <li key={x.id}>{x.code} · {x.title}</li>)}</ul>
            <AddForm label="실험 등록" fields={[["code", "실험번호"], ["title", "실험 제목"]]}
              onSubmit={(d) => post("/experiments", { project_id: projectId, code: d.code, title: d.title }, reloadExperiments)} />
          </>
        )}
      </Panel>
    </main>
  );
}
