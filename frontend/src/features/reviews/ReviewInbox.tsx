import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import { decide, getReview, InboxItem, listInbox, reauthenticate, ReviewDetail } from "./api";

const RESULT_STATUS: Record<string, string> = { IN_PROGRESS: "진행 중", WAITING: "결과 대기", DONE: "완료", STOPPED: "중단", "": "선택 안 함" };
const NONE: Record<string, string> = { NON_EXPERIMENT: "실험 아님", ONE_OFF: "일회성 업무", OTHER: "기타" };

/** 검토함: 지정된 정확한 개정본만 보여주고, 열었던 그 버전에 대해서만 승인·반려한다. */
export function ReviewInbox() {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [detail, setDetail] = useState<ReviewDetail | null>(null);
  const [password, setPassword] = useState("");
  const [reason, setReason] = useState("");
  const [result, setResult] = useState("");
  const [error, setError] = useState("");

  const reload = () => listInbox().then(setItems, (e) => setError(e.message));
  useEffect(() => {
    reload();
  }, []);

  async function open(id: string) {
    setError("");
    setResult("");
    setDetail(await getReview(id));
  }

  async function submit(decision: "APPROVE" | "RETURN") {
    if (!detail) return;
    setError("");
    try {
      const auth = decision === "APPROVE" ? await reauthenticate(password) : null;
      await decide(detail.id, {
        expected_review_version: detail.row_version, target_revision_id: detail.revision.id, decision, reason, auth_event_id: auth,
      });
      setResult(decision === "APPROVE" ? "승인했습니다." : "반려했습니다.");
      setDetail(null);
      setPassword("");
      setReason("");
      await reload();
    } catch (e) {
      const err = e as ApiError;
      setError(err.status === 409 ? "검토 대상이 바뀌었거나 이미 처리됐습니다. 목록에서 다시 열어 확인하세요." : [err.message, ...Object.values(err.fields ?? {})].join(" "));
    }
  }

  const snap = detail?.revision.snapshot;
  return (
    <main style={{ padding: 16, display: "grid", gap: 12, maxWidth: 900 }}>
      <h1>검토함</h1>
      {result && <p role="status" aria-label="검토 결과">{result}</p>}
      {items.length === 0 && <p>지정된 검토 요청이 없습니다.</p>}
      <ul>
        {items.map((i) => (
          <li key={i.id}>
            <button onClick={() => open(i.id)}>{i.display_number} v{i.revision_no} · {i.title}</button> ({i.project_code}, 제출 {i.submitted_by})
          </li>
        ))}
      </ul>
      {detail && snap && (
        <section aria-label="검토 대상" style={{ border: "1px solid #ccc", borderRadius: 8, padding: 12, display: "grid", gap: 6 }}>
          <h2 style={{ margin: 0 }}>{snap.display_number} v{detail.revision.revision_no} · {snap.title}</h2>
          <p style={{ margin: 0 }}>업무일 {snap.work_date} · 작성 {snap.author.display_name} · 제출 {snap.submitted_by.display_name}{snap.handed_over ? " (인계 후 제출)" : ""}</p>
          {snap.amendment_reason && <p style={{ margin: 0 }}>정정 사유: {snap.amendment_reason}</p>}
          <p style={{ margin: 0 }}>
            실험번호: {snap.primary_experiment ? `${snap.primary_experiment.code} · ${snap.primary_experiment.title}` : `없음 (${NONE[snap.experiment_none_reason ?? ""] ?? ""})`}
            {" · "}배합번호: {snap.primary_formulation ? `${snap.primary_formulation.code} v${snap.primary_formulation.version_no}` : `없음 (${NONE[snap.formulation_none_reason ?? ""] ?? ""})`}
          </p>
          <p style={{ margin: 0 }}>결과({RESULT_STATUS[snap.result_status] ?? snap.result_status}): {snap.result_summary}</p>
          {(snap.body_json.blocks ?? []).map((b, i) => <p key={i} style={{ margin: 0 }}>{b.text}</p>)}
          {snap.attachments.length > 0 && (
            <ul aria-label="첨부">{snap.attachments.map((a) => <li key={a.sha256}>{a.filename} · {a.caption} · sha256 {a.sha256.slice(0, 12)}…</li>)}</ul>
          )}
          <p style={{ margin: 0, fontSize: 12 }}>스냅샷 지문 {detail.revision.snapshot_hash.slice(0, 16)}…</p>
          <hr />
          <p style={{ margin: 0 }}>{detail.statement}</p>
          <label>암호 재확인 <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <div style={{ display: "flex", gap: 8, alignItems: "end" }}>
            <button onClick={() => submit("APPROVE")} disabled={!password}>승인</button>
            <label>반려 사유 <input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
            <button onClick={() => submit("RETURN")} disabled={!reason.trim()}>반려</button>
          </div>
          {error && <p role="alert">{error}</p>}
        </section>
      )}
    </main>
  );
}
