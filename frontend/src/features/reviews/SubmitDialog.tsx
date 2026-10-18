import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import { Draft } from "../daily-notes/api";
import { listReviewers, reauthenticate, Reviewer, submitNote } from "./api";

const STATEMENT = "이 버전의 기록과 첨부를 확인하고 제출합니다.";

/** 제출 확인: 대상 노트번호·버전·의사표시 문구를 보여주고, 재인증 후 지정 검토자에게 제출한다. */
export function SubmitDialog({ draft, onDone, onCancel }: { draft: Draft; onDone: () => void; onCancel: () => void }) {
  const [reviewers, setReviewers] = useState<Reviewer[]>([]);
  const [reviewerId, setReviewerId] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    listReviewers(draft.project_id).then(setReviewers, (e) => setError(e.message));
  }, [draft.project_id]);

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const authEventId = await reauthenticate(password);
      await submitNote(draft.note_id, {
        expected_draft_version: draft.draft_version,
        reviewer_id: reviewerId,
        auth_event_id: authEventId,
        statement_version: "submit-v1",
      });
      onDone();
    } catch (e) {
      const err = e as ApiError;
      const fields = Object.values(err.fields ?? {}).filter((v) => typeof v === "string");
      setError([err.message, ...fields].join(" "));
    } finally {
      setPassword("");
      setBusy(false);
    }
  }

  return (
    <div role="dialog" aria-label="제출 확인" aria-modal="true" style={{ border: "2px solid #444", borderRadius: 8, padding: 12, display: "grid", gap: 8 }}>
      <strong>{draft.display_number} · 작업 버전 {draft.draft_version}</strong>
      <p style={{ margin: 0 }}>{STATEMENT}</p>
      <p style={{ margin: 0, fontSize: 13 }}>
        내부 확인 서명입니다(인증된 사용자·의사표시·대상 버전·서버 시각을 연결). 공인 전자서명이나 외부 시점인증이 아닙니다.
      </p>
      <label>
        검토자
        <select value={reviewerId} onChange={(e) => setReviewerId(e.target.value)}>
          <option value="">선택</option>
          {reviewers.map((r) => <option key={r.id} value={r.id}>{r.display_name} ({r.login_name})</option>)}
        </select>
      </label>
      <label>
        암호 재확인
        <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={submit} disabled={busy || !reviewerId || !password}>확인하고 제출</button>
        <button onClick={onCancel} disabled={busy}>취소</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
