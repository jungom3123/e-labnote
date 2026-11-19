import { BodyView } from "../body/BodyView";
import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import { banner, celebrate, showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";
import { decide, experimentsLine, getReview, InboxItem, listInbox, ReviewDetail } from "./api";

const RESULT_STATUS = new Map(Object.entries({ IN_PROGRESS: "진행 중", WAITING: "결과 대기", DONE: "완료", STOPPED: "중단", "": "선택 안 함" }));

/** 검토함: 지정된 정확한 개정본만 보여주고, 열었던 그 버전에 대해서만 승인·반려한다. */
export function ReviewInbox() {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [detail, setDetail] = useState<ReviewDetail | null>(null);
  const [reason, setReason] = useState("");
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false); // 암호 확인이 없어 연타되면 두 번째 요청이 409로 보이지 않게

  const reload = () => listInbox().then(setItems, (e) => setError(showError(e)));
  useEffect(() => {
    reload();
  }, []);

  async function open(id: string) {
    setError("");
    setResult("");

    try {
      setDetail(await getReview(id));
    } catch (e) {
      setError(showError(e));
    }
  }

  async function submit(decision: "APPROVE" | "RETURN") {
    if (!detail || busy) return;
    setError("");
    setBusy(true);

    try {
      await decide(detail.id, {
        expected_review_version: detail.row_version, target_revision_id: detail.revision.id, decision, reason,
      });
      setResult(decision === "APPROVE" ? "승인했습니다." : "반려했습니다.");
      celebrate(decision === "APPROVE" ? "[검토 승인]을 완료했어요 !" : "[검토 반려]를 완료했어요 !");
      setDetail(null);
      setReason("");
      await reload();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) banner("검토 대상이 바뀌었거나 이미 처리됐습니다. 목록에서 다시 열어 확인하세요.");
      else setError(showError(e));
    } finally {
      setBusy(false);
    }
  }

  const snap = detail?.revision.snapshot;

  return (
    <main className="page">
      <h1 data-coach="검토를 요청받은 보고서입니다.">검토하기</h1>
      {result && <p role="status" aria-label="검토 결과">{result}</p>}
      {items.length === 0 && <p>지정된 검토 요청이 없습니다.</p>}
      <ul data-step="검토 요청 목록">
        {items.map((i) => (
          <li key={i.id}>
            <button onClick={() => open(i.id)}>{i.display_number} {i.name ?? `v${i.revision_no}`} · {i.title}</button> ({i.project_code && `${i.project_code}, `}제출 {i.submitted_by})
          </li>
        ))}
      </ul>
      {detail && snap && (
        <section aria-label="검토 대상" className="panel" data-step="검토 대상">
          <h2 style={{ margin: 0 }}>{snap.display_number} v{detail.revision.revision_no} · {snap.title}</h2>
          <p style={{ margin: 0 }}>업무일 {snap.work_date} · 작성 {snap.author.display_name} · 제출 {snap.submitted_by.display_name}{snap.handed_over ? " (인계 후 제출)" : ""}</p>
          {snap.amendment_reason && <p style={{ margin: 0 }}>정정 사유: {snap.amendment_reason}</p>}
          <p style={{ margin: 0 }}>{experimentsLine(snap)}</p>
          <p style={{ margin: 0 }}>결과({RESULT_STATUS.get(snap.result_status) ?? snap.result_status}): {snap.result_summary}</p>
          <BodyView body={snap.body_json} />
          {snap.attachments.length > 0 && (
            <ul aria-label="첨부">{snap.attachments.map((a) => <li key={a.sha256}>{a.filename} · {a.caption} · sha256 {a.sha256.slice(0, 12)}…</li>)}</ul>
          )}
          <small className="caption">스냅샷 지문 {detail.revision.snapshot_hash.slice(0, 16)}…</small>
          <hr />
          <div className="actions" data-step="결정" style={{ alignItems: "end" }}>
            <LoadingButton className="primary" data-coach="이 개정본을 승인합니다." onClick={() => submit("APPROVE")} disabled={busy}>승인</LoadingButton>
            <div className="group" style={{ alignItems: "end" }}>
              <label>반려 사유 <input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
              <LoadingButton className="danger" onClick={() => submit("RETURN")} disabled={busy || !reason.trim()}>반려</LoadingButton>
            </div>
          </div>
          {error && <p role="alert">{error}</p>}
        </section>
      )}
    </main>
  );
}
