import { FormEvent, useState } from "react";
import { FormDialog, FormDialogCancel } from "../feedback/FormDialog";
import { LoadingButton } from "../feedback/LoadingButton";
import { useRun } from "../feedback/useRun";
import { createField, deleteField, FIELD_KIND_LABEL, updateField, type FieldKind, type TicketField } from "./api";

const KINDS: FieldKind[] = ["TEXT", "NUMBER", "DATE", "SELECT"];
const splitOptions = (raw: string) => raw.split(",").map((s) => s.trim()).filter(Boolean);

/** 열 관리(A-224, 관리자만): 모든 프로젝트 공통 열을 더하고 이름·보기를 바꾸거나 숨긴다. 종류는 만든 뒤 바꾸지 않는다. */
export function FieldsDialog({ fields, onChanged, onClose }: { fields: TicketField[]; onChanged: () => Promise<void>; onClose: () => void }) {
  const { run, busy, error } = useRun(onChanged);
  const [kind, setKind] = useState<FieldKind>("TEXT");

  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const d = new FormData(form);

    run(() => createField({ name: String(d.get("name") ?? ""), kind, options: kind === "SELECT" ? splitOptions(String(d.get("options") ?? "")) : [] }))
      .then((ok) => { if (ok) form.reset(); });
  }

  return (
    <FormDialog title="열 관리" onClose={onClose}>
      <div className="stack">
        {fields.length > 0 && (
          <ul className="check-list" aria-label="추가한 열">
            {fields.map((f) => (
              <li key={f.id}>
                <form className="field-row" onSubmit={(e) => {
                  e.preventDefault();
                  const d = new FormData(e.currentTarget);

                  run(() => updateField(f.id, f.kind === "SELECT" ? { name: String(d.get("name")), options: splitOptions(String(d.get("options"))) } : { name: String(d.get("name")) }));
                }}>
                  <label>{FIELD_KIND_LABEL[f.kind]} 열 이름 <input name="name" defaultValue={f.name} maxLength={40} required /></label>
                  {f.kind === "SELECT" && <label>보기(쉼표로 나눔) <input name="options" defaultValue={f.options.join(", ")} required /></label>}
                  <LoadingButton type="submit" busy={busy}>저장</LoadingButton>
                  <button type="button" className="danger" disabled={busy} onClick={() => run(() => deleteField(f.id))}>숨기기</button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <form className="stack" onSubmit={add} aria-label="새 열">
          <div className="field-row">
            <label>이름 <input name="name" required data-required maxLength={40} /></label>
            <label>종류
              <select value={kind} onChange={(e) => setKind(KINDS.find((k) => k === e.target.value) ?? "TEXT")}>
                {KINDS.map((k) => <option key={k} value={k}>{FIELD_KIND_LABEL[k]}</option>)}
              </select>
            </label>
          </div>
          {kind === "SELECT" && <label>보기(쉼표로 나눔) <input name="options" required data-required /></label>}
          {error && <p role="alert">{error}</p>}
          <div className="modal-foot"><FormDialogCancel /><LoadingButton type="submit" className="primary" busy={busy}>열 추가</LoadingButton></div>
        </form>
      </div>
    </FormDialog>
  );
}
