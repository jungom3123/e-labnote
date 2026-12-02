import { FormEvent, useEffect, useId, useRef, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { showError } from "../feedback/feedback";
import { Skeleton, SkeletonLines } from "../feedback/Skeleton";
import { Hint } from "../nav/Hint";

type Person = { id: string; display_name: string; is_active: boolean };

type HandoverView = {
  notes: { note_id: string; display_number: string; workflow_state: string; author: Person; responsible: Person; project_code: string | null }[];
  candidates: Person[];
};

const who = (p: Person) => p.display_name + (p.is_active ? "" : " (비활성)");

/** 초안 인계(A-30): 그 사람이 담당인 작성 중 보고서를 다른 Author에게 넘긴다. 초안 내용은 보이지 않고 번호·작성자만 나온다(A-29). */
export function HandoverDialog({ userId, name, onChanged, onClose }: { userId: string; name: string; onChanged: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [view, setView] = useState<HandoverView | null>(null);
  const [error, setError] = useState("");

  const load = () => api.get<HandoverView>(`/users/${userId}/handover`).then(setView, (e) => setError(showError(e)));

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    load();
  }, []);

  async function transfer(e: FormEvent<HTMLFormElement>, noteId: string) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    setError("");

    try {
      await api.post(`/users/${userId}/responsibility-transfers`,
        { object_type: "note", object_id: noteId, to_user_id: String(d.get("to_user_id")), reason: String(d.get("reason")) }, newRequestKey());
      await load();
      onChanged();
    } catch (err) {
      setError(showError(err));
    }
  }

  return (
    <dialog ref={dialog} className="modal" aria-labelledby={id} onClose={onClose}>
      <div className="modal-body">
        <h2 id={id}>{name} 초안 인계 <Hint text="작성 중인 보고서를 다른 작성자에게 넘겨요. 최초 작성자는 그대로 남고, 초안 내용은 여기서 보이지 않아요." /></h2>
        {!view && !error && <Skeleton><SkeletonLines rows={2} /></Skeleton>}
        {view?.notes.length === 0 && <p>넘길 작성 중 보고서가 없어요.</p>}
        {view?.notes.map((n) => (
          <form key={n.note_id} aria-label={n.display_number} onSubmit={(e) => transfer(e, n.note_id)} className="field-row">
            <p data-keep-caption>{n.display_number} · 작성 {who(n.author)}</p>
            <label>
              새 담당자
              <select name="to_user_id" required defaultValue="">
                <option value="" disabled>선택</option>
                {view.candidates.filter((c) => c.id !== userId).map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}
              </select>
            </label>
            <label>인계 사유 <input data-required name="reason" required /></label>
            <button type="submit" className="primary">인계</button>
          </form>
        ))}
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="modal-foot">
        <button type="button" onClick={() => dialog.current?.close()}>닫기</button>
      </div>
    </dialog>
  );
}
