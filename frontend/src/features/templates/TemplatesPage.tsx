import { useEffect, useState } from "react";
import { api, ApiError, newRequestKey } from "../../api/client";
import type { LegacyBody } from "../body/doc";
import { MeasurementTemplatesPanel } from "../measurements/MeasurementTemplatesPanel";

type Collection = { id: string; scope: string; name: string };

type Template = { id: string; name: string; active: boolean; is_default: boolean; latest_version_no: number | null };

type FieldRow = { label: string; type: "text" | "number" | "date" };

const TYPE_LABEL: Record<FieldRow["type"], string> = { text: "글", number: "숫자", date: "날짜" };

export function TemplatesPage({ canWrite = true }: { canWrite?: boolean }) {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [collId, setCollId] = useState("");
  const [templates, setTemplates] = useState<Template[]>([]);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get<Collection[]>("/collections").then(setCollections, () => setCollections([]));
  }, []);
  const reload = (id = collId) => (id ? api.get<Template[]>(`/templates?collection_id=${id}`).then(setTemplates) : Promise.resolve());
  useEffect(() => {
    reload(collId).catch(() => setTemplates([]));
  }, [collId]);

  async function run<T>(fn: () => Promise<T>) {
    setError("");
    setBusy(true);

    try {
      await fn();
      await reload();
    } catch (e) {
      setError(e instanceof ApiError ? Object.values(e.fields ?? {}).join(" ") || e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <h1>템플릿 만들기</h1>
      <p>템플릿을 고치면 새 버전이 만들어지며, 이미 작성한 노트는 바뀌지 않습니다. 사용된 템플릿은 삭제하지 않고 사용 중지합니다.</p>
      <label>
        자료 묶음
        <select value={collId} onChange={(e) => setCollId(e.target.value)}>
          <option value="">선택</option>
          {collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      {collId && (
        <>
          <ul aria-label="템플릿 목록">
            {templates.map((t) => (
              <li key={t.id}>
                <strong>{t.name}</strong> · {t.latest_version_no ? `버전 ${t.latest_version_no}` : "버전 없음"}
                {t.is_default && " · 기본"}
                {!t.active && " · 사용 중지"}
                {t.active && (
                  <>
                    {" "}<button onClick={() => setEditing(t.id)} disabled={busy}>새 버전</button>
                    {!t.is_default && t.latest_version_no && (
                      <button onClick={() => run(() => api.post(`/templates/${t.id}/default`, {}, newRequestKey()))}>기본으로 지정</button>
                    )}
                    <button className="danger" onClick={() => run(() => api.post(`/templates/${t.id}/retire`, { reason: "사용 중지" }, newRequestKey()))}>사용 중지</button>
                  </>
                )}
                {editing === t.id && (
                  <VersionEditor onCancel={() => setEditing(null)}
                    onSave={(data) => run(async () => {
                      await api.post(`/templates/${t.id}/versions`, data, newRequestKey());
                      setEditing(null);
                    })} />
                )}
              </li>
            ))}
          </ul>
          <div>
            <label>새 템플릿 이름 <input value={name} onChange={(e) => setName(e.target.value)} /></label>
            <button className="primary" disabled={!name.trim()} onClick={() => run(() => api.post("/templates", { collection_id: collId, name }, newRequestKey())).then(() => setName(""))}>
              템플릿 만들기
            </button>
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <MeasurementTemplatesPanel canWrite={canWrite} />
    </main>
  );
}

type VersionDraft = { initial_body: LegacyBody; field_schema: { key: string; label: string; type: FieldRow["type"] }[] };

function VersionEditor({ onSave, onCancel }: { onSave: (d: VersionDraft) => void; onCancel: () => void }) {
  const [bodyText, setBodyText] = useState("");
  const [fields, setFields] = useState<FieldRow[]>([]);

  function save() {
    onSave({
      initial_body: { blocks: bodyText.split("\n").map((line) => ({ type: "paragraph", text: line })) },
      field_schema: fields.filter((f) => f.label.trim()).map((f, i) => ({ key: `field_${i + 1}`, label: f.label.trim(), type: f.type })),
    });
  }

  return (
    <section aria-label="새 버전 편집" className="panel quiet">
      <label>
        기본 본문
        <textarea value={bodyText} onChange={(e) => setBodyText(e.target.value)} rows={4} style={{ display: "block", width: "100%" }} />
      </label>
      {fields.map((f, i) => (
        <div key={i}>
          <label>항목 {i + 1} 이름 <input value={f.label} onChange={(e) => setFields(fields.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} /></label>
          <select aria-label={`항목 ${i + 1} 형식`} value={f.type}
            onChange={(e) => setFields(fields.map((x, j) => (j === i ? { ...x, /* SAFETY: 선택지는 TYPE_LABEL의 FieldRow["type"] 키로만 만든다. */ type: e.target.value as FieldRow["type"] } : x)))}>
            {Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      ))}
      <div>
        <button onClick={() => setFields([...fields, { label: "", type: "text" }])}>입력 항목 추가</button>
        <button className="primary" onClick={save}>버전 저장</button>
        <button onClick={onCancel}>취소</button>
      </div>
    </section>
  );
}
