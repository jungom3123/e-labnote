import { BodyView } from "../body/BodyView";
import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import { banner, celebrate, showError } from "../feedback/feedback";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { LoadingButton } from "../feedback/LoadingButton";
import { Bone, Skeleton, SkeletonLines } from "../feedback/Skeleton";
import { PageHead } from "../nav/PageHead";
import { Facts } from "../nav/Facts";
import { decide, experimentsLine, getReview, InboxItem, listInbox, ReviewDetail } from "./api";


/** 검토함: 지정된 정확한 개정본만 보여주고, 열었던 그 버전에 대해서만 승인·반려한다. */
export function ReviewInbox() {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [loaded, setLoaded] = useState(false); // 첫 응답(성공·실패)이 오기 전에는 빈 상태 문장을 그리지 않는다
  const [opening, setOpening] = useState(false);
  const [detail, setDetail] = useState<ReviewDetail | null>(null);
  const [returning, setReturning] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false); // 암호 확인이 없어 연타되면 두 번째 요청이 409로 보이지 않게

  const reload = () => listInbox().then(setItems, (e) => setError(showError(e))).finally(() => setLoaded(true));
  useEffect(() => {
    reload();
  }, []);

  async function open(id: string) {
    setError("");
    setResult("");
    setOpening(true);

    try {
      setDetail(await getReview(id));
    } catch (e) {
      setError(showError(e));
    } finally {
      setOpening(false);
    }
  }

  async function submit(decision: "APPROVE" | "RETURN", reason = "") {
    if (!detail || busy) return;
    setError("");
    setBusy(true);

    try {
      await decide(detail.id, {
        expected_review_version: detail.row_version, target_revision_id: detail.revision.id, decision, reason,
      });
      setResult(decision === "APPROVE" ? "승인했어요." : "반려했어요.");
      celebrate(decision === "APPROVE" ? "[검토 승인]을 완료했어요 !" : "[검토 반려]를 완료했어요 !");
      setReturning(false); // 반려 창이 언마운트되며 닫혀도 close 이벤트가 오지 않아, 다음 검토 대상에서 다시 열리지 않게 직접 닫는다
      setDetail(null);
      await reload();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) banner("검토 대상이 바뀌었거나 이미 처리됐어요. 목록에서 다시 열어 확인하세요.");
      else setError(showError(e));
    } finally {
      setBusy(false);
    }
  }

  const snap = detail?.revision.snapshot;

  return (
    <div className="page">
      <PageHead title="검토하기" coach="검토를 요청받은 보고서예요." />
      {result && <p role="status" aria-label="검토 결과">{result}</p>}
      <section className="panel">
        {!loaded && <Skeleton><SkeletonLines /></Skeleton>}
        {loaded && items.length === 0 && <p>지정된 검토 요청이 없어요.</p>}
        <ul className="pick-list">
          {items.map((i) => (
            <li key={i.id}>
              <button className="pick" onClick={() => open(i.id)}>{i.display_number} · {i.name ?? `v${i.revision_no} · ${i.title}`}</button> ({i.project_code && `${i.project_code}, `}{i.submitted_by})
            </li>
          ))}
        </ul>
      </section>
      {opening && !detail && (
        <Skeleton className="panel">
          <Bone kind="heading" short />
          <Bone />
          <Bone />
          <Bone />
        </Skeleton>
      )}
      {detail && snap && (
        <section aria-label="검토 대상" className="panel">
          <h2>{snap.display_number} v{detail.revision.revision_no} · {snap.title}</h2>
          <Facts items={[["업무일", snap.work_date], ["작성한 사람", snap.author.display_name], ["제출한 사람", `${snap.submitted_by.display_name}${snap.handed_over ? " (인계 후 제출)" : ""}`]]} />
          {snap.amendment_reason && <p>정정 사유: {snap.amendment_reason}</p>}
          <p>{experimentsLine(snap)}</p>
          <p>결과 요약: {snap.result_summary}</p>
          <BodyView body={snap.body_json} />
          {snap.attachments.length > 0 && (
            <ul aria-label="첨부">{snap.attachments.map((a) => <li key={a.sha256}>{a.filename} · {a.caption} · sha256 {a.sha256.slice(0, 12)}…</li>)}</ul>
          )}
          <small className="caption">스냅샷 지문 {detail.revision.snapshot_hash.slice(0, 16)}…</small>
          <div className="actions">
            <LoadingButton className="danger" onClick={() => setReturning(true)} disabled={busy}>반려</LoadingButton>
            <LoadingButton className="primary" data-coach="이 개정본을 승인해요." onClick={() => submit("APPROVE")} disabled={busy}>승인</LoadingButton>
          </div>
          {error && <p role="alert">{error}</p>}
          {returning && (
            <ConfirmDialog title="이 개정본을 반려할까요?" confirmLabel="반려" reason={{ label: "반려 사유" }}
              onConfirm={(reason) => submit("RETURN", reason)} onClose={() => setReturning(false)} />
          )}
        </section>
      )}
    </div>
  );
}
