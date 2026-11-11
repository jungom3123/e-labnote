import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import { Draft } from "../daily-notes/api";
import { listReviewers, reauthenticate, Reviewer, submitNote } from "./api";

const STATEMENT = "이 버전의 기록과 첨부를 확인하고 제출합니다.";

/** 제출 확인: 대상 노트번호·버전·의사표시 문구를 보여주고, 재인증 후 지정 검토자에게 제출한다. */
export function SubmitDialog({ draft, onDone, onCancel, onExperimentsError }: { draft: Draft; onDone: () => void; onCancel: () => void; onExperimentsError: (text: string) => void }) {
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
      if (!(e instanceof ApiError)) return setError(String(e));
      const { experiments, ...rest } = e.fields;

      // 포함한 실험 오류는 그 영역 옆에 보인다(규칙 4). 그것만 틀렸으면 창을 닫아 바로 고치게 한다
      if (experiments) onExperimentsError(experiments);

      if (experiments && Object.keys(rest).length === 0) return onCancel();
      setError([e.message, ...Object.values(rest)].join(" "));
    } finally {
      setPassword("");
      setBusy(false);
    }
  }

  return (
    <div role="dialog" aria-label="제출 확인" aria-modal="true" className="dialog">
      <strong>{draft.display_number} · 작업 버전 {draft.draft_version}</strong>
      <p style={{ margin: 0 }}>{STATEMENT}</p>
      <small className="caption">
        내부 확인 서명입니다(인증된 사용자·의사표시·대상 버전·서버 시각을 연결). 공인 전자서명이나 외부 시점인증이 아닙니다.
      </small>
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
        <button className="primary" onClick={submit} disabled={busy || !reviewerId || !password}>확인하고 제출</button>
        <button onClick={onCancel} disabled={busy}>취소</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
