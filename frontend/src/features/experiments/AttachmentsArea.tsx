import { ChangeEvent, DragEvent, useEffect, useState } from "react";
import { newRequestKey } from "../../api/client";
import { addAttachment, Attachment, Experiment, getExperiment, removeAttachment, uploadAttachment } from "./api";
import { showError } from "../feedback/feedback";
import { Hint } from "../nav/Hint";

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
      setError(showError(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true); setError("");

    try {
      onChange((await removeAttachment(exp.id, id, newRequestKey())).attachments);
    } catch (err) {
      setError(showError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="첨부" className="panel" data-step="첨부" onDragOver={(e: DragEvent) => { if (writable) e.preventDefault(); }}
      onDrop={(e: DragEvent) => { if (!writable) return; e.preventDefault(); upload(e.dataTransfer.files); }}>
      <div className="panel-head">
        <h2>첨부</h2>
        {writable && <Hint text="파일을 고르거나 이 구역으로 끌어다 놓으세요." />}
      </div>
      {writable && (
        <div className="field">
          <span className="label-row"><label htmlFor="attach-file">파일 올리기</label><Hint kind="info" id="hint-attach-file" text="PDF·DOCX·XLSX·CSV·TXT·PNG·JPEG, 50 MiB 이하" /></span>
          <input id="attach-file" type="file" disabled={busy} aria-describedby="hint-attach-file" accept=".pdf,.docx,.xlsx,.csv,.txt,.png,.jpg,.jpeg"
            onChange={(e: ChangeEvent<HTMLInputElement>) => { upload(e.target.files); e.target.value = ""; }} />
        </div>
      )}
      <ul>
        {exp.attachments.map((a) => (
          <li key={a.id}>
            {a.filename} · {SCAN.get(a.scan_state)}
            {a.scan_state === "CLEAN" && <> · <a href={`/api/v1/assets/${a.asset_id}/versions/${a.asset_version_id}/download`}>원본 내려받기</a></>}
            {writable && <> <button type="button" disabled={busy} aria-label={`${a.filename} 첨부 지우기`} onClick={() => remove(a.id)}>첨부 지우기</button></>}
          </li>
        ))}
        {exp.attachments.length === 0 && <li>첨부가 없어요.</li>}
      </ul>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
