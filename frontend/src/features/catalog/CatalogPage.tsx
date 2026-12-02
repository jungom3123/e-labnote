import { ReactNode, useEffect, useState } from "react";
import { api, JsonBody } from "../../api/client";
import { AssetsPanel } from "../assets/AssetsPanel";
import { ExperimentsPanel } from "../experiments/ExperimentsPanel";
import { isFieldError, showError } from "../feedback/feedback";
import { SkeletonRows } from "../feedback/Skeleton";
import { Wizard } from "../feedback/Wizard";
import { useSubmitKey } from "../measurements/api";
import { Hint } from "../nav/Hint";
import { PageHead } from "../nav/PageHead";
import { SortTh, useSort } from "../table/sort";

type Material = { id: string; code: string; name: string; supplier_name: string };

type Lot = { id: string; supplier_lot_code: string; received_date: string | null };

type Formulation = { id: string; code: string; name: string; latest_version: number | null };

/** loaded: 이 경로의 첫 응답(성공·실패)이 왔는가. 경로가 바뀌면 다시 false, 저장 뒤 다시 읽기(tick)는 그대로 둔다. */
function useLoad<T>(path: string | null): [T[], () => void, boolean] {
  const [items, setItems] = useState<T[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => { setLoaded(false); }, [path]);
  useEffect(() => {
    if (path) api.get<T[]>(path).then((r) => { setItems(r); setLoaded(true); }, () => { setItems([]); setLoaded(true); });
    else setItems([]);
  }, [path, tick]);

  return [items, () => setTick((t) => t + 1), loaded];
}

/** 등록 창: 칸 이름 앞이 opt_이면 선택 입력. 입력 오류는 창 안에, 그 밖의 오류는 창을 닫고 배너로 알린다 */
function AddDialog({ title, fields, onSubmit, onClose }: {
  title: string; fields: [string, string][]; onSubmit: (d: Record<string, string>, key: string) => Promise<void>; onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = useSubmitKey();
  const optional = (name: string) => name.startsWith("opt_");
  const ready = fields.every(([name]) => optional(name) || !!values[name]?.trim());

  async function go() {
    setBusy(true); setError("");

    try {
      await onSubmit(values, submit.keyFor(JSON.stringify(values)));
      submit.done();
      onClose();
    } catch (err) {
      if (isFieldError(err)) setError(showError(err));
      else { onClose(); showError(err); }
    } finally {
      setBusy(false);
    }
  }

  const body = (
    <div className="stack">
      {fields.map(([name, text]) => (
        <label key={name}>{text} <input aria-required={!optional(name) || undefined} value={values[name] ?? ""} onChange={(e) => setValues({ ...values, [name]: e.target.value })} /></label>
      ))}
    </div>
  );

  return (
    <Wizard title={title} finishLabel="등록" busy={busy} onFinish={go} onCancel={onClose}
      footNote={error && <p role="alert">{error}</p>}
      steps={[{ name: title, ready, body }]} />
  );
}

function Panel({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="panel">
      <div className="panel-head">
        <h2>{title}{hint && <> <Hint kind="info" text={hint} /></>}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function CatalogPage({ canWrite }: { userId: string; canWrite: boolean }) {
  const [materials, reloadMaterials, materialsLoaded] = useLoad<Material>("/materials");
  const [materialId, setMaterialId] = useState("");
  const [lots, reloadLots, lotsLoaded] = useLoad<Lot>(materialId ? `/material-lots?material_id=${materialId}` : null);
  const [formulations] = useLoad<Formulation>("/formulations");
  const [dialog, setDialog] = useState<"material" | "lot" | null>(null);
  const mat = useSort<Material, "code" | "name" | "supplier">(materials, (m, k) => ({ code: m.code, name: m.name, supplier: m.supplier_name })[k]);
  const lot = useSort<Lot, "code" | "date">(lots, (l, k) => ({ code: l.supplier_lot_code, date: l.received_date })[k]);
  const old = useSort<Formulation, "code" | "name">(formulations, (f, k) => ({ code: f.code, name: f.name })[k]);
  const post = (path: string, data: JsonBody, key: string, reload: () => void) => api.post(path, data, key).then(reload);

  return (
    <div className="page">
      <PageHead title="실험·원료" coach="실험과 원료·로트를 등록해요." meta={<Hint kind="info" text="원료·로트·배합·문서의 출처 관계만 관리해요. 재고 수량·보관 위치는 다루지 않아요." />} />

      <ExperimentsPanel canWrite={canWrite} />

      <AssetsPanel />
      <Panel title="원료" action={<button type="button" onClick={() => setDialog("material")}>원료 등록</button>}>
        <div className="scroll-x sticky-head">
          <table className="data" aria-label="원료">
            <thead>
              <tr>
                <th scope="col"><span className="sr-only">고르기</span></th>
                <SortTh k="code" sort={mat.sort} onToggle={mat.toggle}>코드</SortTh>
                <SortTh k="name" sort={mat.sort} onToggle={mat.toggle} className="fill">이름</SortTh>
                <SortTh k="supplier" sort={mat.sort} onToggle={mat.toggle}>공급사</SortTh>
              </tr>
            </thead>
            {!materialsLoaded ? <SkeletonRows cols={4} /> : (
            <tbody>
              {mat.sorted.map((m) => (
                <tr key={m.id}>
                  <td><input type="radio" name="material" aria-label={`${m.code} 로트 보기`} checked={m.id === materialId} onChange={() => setMaterialId(m.id)} /></td>
                  <td>{m.code}</td><td className="fill">{m.name}</td><td>{m.supplier_name}</td>
                </tr>
              ))}
              {materials.length === 0 && <tr><td className="empty" colSpan={4}>원료가 없어요.</td></tr>}
            </tbody>
            )}
          </table>
        </div>
      </Panel>
      {materialId && (
        <Panel title="로트" action={<button type="button" onClick={() => setDialog("lot")}>로트 등록</button>}>
          <div className="scroll-x sticky-head">
            <table className="data" aria-label="로트">
              <thead>
                <tr>
                  <SortTh k="code" sort={lot.sort} onToggle={lot.toggle} className="fill">공급사 로트</SortTh>
                  <SortTh k="date" sort={lot.sort} onToggle={lot.toggle}>입고일</SortTh>
                </tr>
              </thead>
              {!lotsLoaded ? <SkeletonRows cols={2} /> : (
              <tbody>
                {lot.sorted.map((l) => <tr key={l.id}><td className="fill">{l.supplier_lot_code}</td><td>{l.received_date ?? ""}</td></tr>)}
                {lots.length === 0 && <tr><td className="empty" colSpan={2}>로트가 없어요.</td></tr>}
              </tbody>
              )}
            </table>
          </div>
        </Panel>
      )}
      {formulations.length > 0 && (
        <Panel title="옛 자료실 배합" hint="배합표로 옮겨지지 않은 이전 기록이에요. 읽기 전용이며, 새 배합은 프로젝트의 배합표에서 만드세요.">
          <div className="scroll-x sticky-head">
            <table className="data" aria-label="옛 자료실 배합">
              <thead>
                <tr>
                  <SortTh k="code" sort={old.sort} onToggle={old.toggle}>배합번호</SortTh>
                  <SortTh k="name" sort={old.sort} onToggle={old.toggle} className="fill">이름</SortTh>
                  <th scope="col">버전</th>
                </tr>
              </thead>
              <tbody>
                {old.sorted.map((f) => <tr key={f.id}><td>{f.code}</td><td className="fill">{f.name}</td><td>{f.latest_version ? `버전 ${f.latest_version}` : "버전 없음"}</td></tr>)}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      {dialog === "material" && (
        <AddDialog title="원료 등록" fields={[["code", "원료 코드"], ["name", "원료명"], ["opt_supplier", "공급사"]]} onClose={() => setDialog(null)}
          onSubmit={(d, key) => post("/materials", { code: d.code.trim(), name: d.name.trim(), supplier_name: (d.opt_supplier ?? "").trim() }, key, reloadMaterials)} />
      )}
      {dialog === "lot" && (
        <AddDialog title="로트 등록" fields={[["code", "공급사 로트"]]} onClose={() => setDialog(null)}
          onSubmit={(d, key) => post("/material-lots", { material_id: materialId, supplier_lot_code: d.code.trim() }, key, reloadLots)} />
      )}
    </div>
  );
}
