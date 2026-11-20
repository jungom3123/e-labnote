import { useEffect, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import type { LegacyBody } from "../body/doc";
import { MeasurementTemplatesPanel } from "../measurements/MeasurementTemplatesPanel";
import { showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";
import { PageHead } from "../nav/PageHead";

type Template = { id: string; name: string; active: boolean; is_default: boolean; latest_version_no: number | null };

type FieldRow = { label: string; type: "text" | "number" | "date" };

const TYPE_LABEL: Record<FieldRow["type"], string> = { text: "글", number: "숫자", date: "날짜" };

export function TemplatesPage({ canWrite = true, isManager = false }: { canWrite?: boolean; isManager?: boolean }) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const reload = () => api.get<Template[]>("/templates").then(setTemplates);
  useEffect(() => {
    reload().catch(() => setTemplates([]));
  }, []);

  async function run<T>(fn: () => Promise<T>) {
    setError("");
    setBusy(true);

    try {
      await fn();
    } catch (e) {
      setError(showError(e));
      setBusy(false);

      return false;
    }

    // 저장은 끝났다. 목록을 다시 못 읽어도 입력은 비워 같은 요청을 새 키로 또 보내지 않게 한다
    await reload().catch((e) => setError(showError(e)));
    setBusy(false);

    return true;
  }

  return (
    <main className="page">
      <PageHead title="템플릿" coach="보고서 틀과 측정 항목을 만들고 고쳐요." />
      <section aria-label="보고서 템플릿" className="panel" data-step="보고서 템플릿">
        <h2>보고서 템플릿</h2>
        <p>새 보고서에 미리 채울 본문과 입력 칸이에요. 고치면 새 버전이 되고, 이미 쓴 보고서는 그대로예요.</p>
        <ul aria-label="보고서 템플릿 목록">
          {templates.map((t) => (
            <li key={t.id}>
              <strong>{t.name}</strong> · {t.latest_version_no ? `버전 ${t.latest_version_no}` : "버전 없음"}
              {t.is_default && " · 기본"}
              {!t.active && " · 사용 중지"}
              {t.active && (
                <>
                  {" "}<button onClick={() => setEditing(t.id)} disabled={busy}>새 버전</button>
                  {isManager && !t.is_default && t.latest_version_no && (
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
        <div className="field-row">
          <label>새 보고서 템플릿 이름 <input data-required aria-required="true" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <LoadingButton className="primary" disabled={!name.trim()} onClick={() => run(() => api.post("/templates", { name }, newRequestKey())).then((ok) => { if (ok) setName(""); })}>
            보고서 템플릿 만들기
          </LoadingButton>
        </div>
        {error && <p role="alert">{error}</p>}
      </section>
      <MeasurementTemplatesPanel canWrite={canWrite} />
    </main>
  );
}

type VersionDraft = { initial_body: LegacyBody; field_schema: { key: string; label: string; type: FieldRow["type"] }[] };

function VersionEditor({ onSave, onCancel }: { onSave: (d: VersionDraft) => Promise<boolean>; onCancel: () => void }) {
  const [bodyText, setBodyText] = useState("");
  const [fields, setFields] = useState<FieldRow[]>([]);

  async function save() {
    await onSave({
      initial_body: { blocks: bodyText.split("\n").map((line) => ({ type: "paragraph", text: line })) },
      field_schema: fields.filter((f) => f.label.trim()).map((f, i) => ({ key: `field_${i + 1}`, label: f.label.trim(), type: f.type })),
    });
  }

  return (
    <section aria-label="새 버전 편집" className="panel quiet" data-step="새 버전 편집">
      <label>
        기본 본문
        <textarea value={bodyText} onChange={(e) => setBodyText(e.target.value)} rows={4} className="wide" />
      </label>
      {fields.map((f, i) => (
        <div key={i} className="field-row">
          <label>항목 {i + 1} 이름 <input value={f.label} onChange={(e) => setFields(fields.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} /></label>
          <select aria-label={`항목 ${i + 1} 형식`} value={f.type}
            onChange={(e) => setFields(fields.map((x, j) => (j === i ? { ...x, /* SAFETY: 선택지는 TYPE_LABEL의 FieldRow["type"] 키로만 만든다. */ type: e.target.value as FieldRow["type"] } : x)))}>
            {Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      ))}
      <div className="actions">
        <button onClick={onCancel}>취소</button>
        <button onClick={() => setFields([...fields, { label: "", type: "text" }])}>입력 항목 추가</button>
        <LoadingButton className="primary" onClick={save}>버전 저장</LoadingButton>
      </div>
    </section>
  );
}
