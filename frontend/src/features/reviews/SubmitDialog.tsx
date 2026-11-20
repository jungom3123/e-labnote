import { useEffect, useState } from "react";
import { Draft } from "../daily-notes/api";
import { listReviewers, Reviewer, submitNote } from "./api";
import { isFieldError, showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";

/** 제출 확인: 대상 노트번호·버전·의사표시 문구를 보여주고, 지정 검토자에게 제출한다. */
export function SubmitDialog({ draft, onDone, onCancel, onExperimentsError }: { draft: Draft; onDone: () => void; onCancel: () => void; onExperimentsError: (text: string) => void }) {
  const [reviewers, setReviewers] = useState<Reviewer[]>([]);
  const [reviewerId, setReviewerId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    listReviewers(draft.project_id).then(setReviewers, (e) => setError(showError(e)));
  }, [draft.project_id]);

  async function submit() {
    setBusy(true);
    setError("");

    try {
      await submitNote(draft.note_id, {
        expected_draft_version: draft.draft_version,
        reviewer_id: reviewerId,
      });
      onDone();
    } catch (e) {
      if (!isFieldError(e)) return setError(showError(e));

      const { experiments, ...rest } = e.fields;

      // 포함한 실험 오류는 그 영역 옆에 보인다(규칙 4). 그것만 틀렸으면 창을 닫아 바로 고치게 한다
      if (experiments) onExperimentsError(experiments);

      if (experiments && Object.keys(rest).length === 0) return onCancel();
      setError([e.message, ...Object.values(rest)].join(" "));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="dialog" aria-label="제출 확인" aria-modal="true" className="dialog">
      <strong>{draft.display_number} · 작업 버전 {draft.draft_version}</strong>
      <label>
        검토자
        <select aria-required="true" value={reviewerId} onChange={(e) => setReviewerId(e.target.value)}>
          <option value="">선택</option>
          {reviewers.map((r) => <option key={r.id} value={r.id}>{r.display_name} ({r.login_name})</option>)}
        </select>
      </label>
      <div className="actions">
        <LoadingButton className="primary" onClick={submit} disabled={!reviewerId}>제출</LoadingButton>
        <button onClick={onCancel} disabled={busy}>취소</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
