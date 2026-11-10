import { ChangeEvent, DragEvent, useEffect, useState } from "react";
import { ApiError, newRequestKey } from "../../api/client";
import { addAttachment, Attachment, Experiment, getExperiment, removeAttachment, uploadAttachment } from "./api";

const SCAN = new Map(Object.entries({ PENDING: "검사 대기", CLEAN: "검사 통과", QUARANTINED: "격리됨", FAILED: "검사 실패" }));

/** 첨부(파일 선택 또는 끌어다 놓기). 첨부는 실험 버전을 올리지 않는다. */
export function AttachmentsArea({ exp, writable, onChange }: { exp: Experiment; writable: boolean; onChange: (a: Attachment[]) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = exp.attachments.some((a) => a.scan_state === "PENDING");

  useEffect(() => {
    if (!pending) return;

    // 검사 대기가 있으면 2초마다 다시 읽는다(AssetsPanel 방식)
    const t = setInterval(() => getExperiment(exp.id).then((e) => onChange(e.attachments), () => {}), 2000);

    return () => clearInterval(t);
  }, [pending, exp.id]);

  async function upload(files: FileList | null) {
    const file = files?.[0];

    if (!file || busy) return;

    setBusy(true); setError("");

    try {
      const vid = await uploadAttachment(exp.id, file, newRequestKey());
      onChange((await addAttachment(exp.id, vid, newRequestKey())).attachments);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "업로드에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true); setError("");

    try {
      onChange((await removeAttachment(exp.id, id, newRequestKey())).attachments);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "지우지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="첨부" className="panel quiet" onDragOver={(e: DragEvent) => { if (writable) e.preventDefault(); }}
      onDrop={(e: DragEvent) => { if (!writable) return; e.preventDefault(); upload(e.dataTransfer.files); }}>
      <h3>첨부</h3>
      {writable && (
        <>
          <label>
            파일 올리기 (PDF·DOCX·XLSX·CSV·TXT·PNG·JPEG, 50 MiB 이하)
            <input type="file" disabled={busy} accept=".pdf,.docx,.xlsx,.csv,.txt,.png,.jpg,.jpeg"
              onChange={(e: ChangeEvent<HTMLInputElement>) => { upload(e.target.files); e.target.value = ""; }} />
          </label>
          <small className="caption">여기로 파일을 끌어다 놓아도 됩니다.{exp.status === "DRAFT" && " 제출하면 모두에게 공개됩니다."}</small>
        </>
      )}
      <ul>
        {exp.attachments.map((a) => (
          <li key={a.id}>
            {a.filename} · {SCAN.get(a.scan_state)}
            {a.scan_state === "CLEAN" && <> · <a href={`/api/v1/assets/${a.asset_id}/versions/${a.asset_version_id}/download`}>원본 내려받기</a></>}
            {writable && <> <button type="button" disabled={busy} aria-label={`${a.filename} 첨부 지우기`} onClick={() => remove(a.id)}>첨부 지우기</button></>}
          </li>
        ))}
        {exp.attachments.length === 0 && <li>첨부가 없습니다.</li>}
      </ul>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
