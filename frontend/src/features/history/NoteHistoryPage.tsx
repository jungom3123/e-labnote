import { BodyView } from "../body/BodyView";
import { useEffect, useRef, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { copyNotes } from "../clipboard/copy";
import { ExportPanel } from "../exports/ExportPanel";
import { todaySeoul } from "../daily-notes/api";
import { experimentsLine, Revision } from "../reviews/api";
import { Hint } from "../nav/Hint";
import { PageHead } from "../nav/PageHead";
import { useTab } from "../workspace/Workspace";
import { showError, banner } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";
import { CommentThread } from "./CommentThread";

type Diff = {
  fields: { field: string; before: unknown; after: unknown }[];
  body: { op: "added" | "removed"; text: string }[];
  attachments: { added: { filename: string; sha256: string }[]; removed: { filename: string; sha256: string }[] };
};

const FIELD = new Map(Object.entries({
  title: "제목", work_date: "업무일", purpose: "목적", result_summary: "결과 요약", interpretation: "해석",
  formulation_description: "배합 설명", amendment_reason: "정정 사유", primary_experiment: "실험번호", primary_formulation: "배합번호", experiments: "포함한 실험",
}));

const REVIEW = new Map(Object.entries({ OPEN: "검토 대기", APPROVED: "승인", RETURNED: "반려" }));
const DECISION = new Map(Object.entries({ APPROVE: "승인", RETURN: "반려" }));

/** 노트 열람·이력: 특정 개정본(불변 스냅샷), 검토 결정, 두 버전 비교, 후속 의견(본문과 분리). */
export function NoteHistoryPage({ noteId, userId, userName, revisionId, reviewOnly = false }: { noteId: string; userId: string; userName: string; revisionId?: string; reviewOnly?: boolean }) {
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [selected, setSelected] = useState<Revision | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [diff, setDiff] = useState<Diff | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [copying, setCopying] = useState(false);
  const [made, setMade] = useState("");

  async function runCopy(fn: () => Promise<{ copied: number }>, done: string) {
    setCopied(""); setError("");

    try { await fn(); setCopied(done); } catch (e) { setError(showError(e)); }
  }

  useEffect(() => {
    api.get<Revision[]>(`/notes/${noteId}/revisions`).then(async (revs) => {
      setRevisions(revs);
      // 특정 버전 링크면 그 버전을, 아니면 최신 개정본을 연다
      const target = revisionId ?? revs[revs.length - 1]?.id;

      if (target) setSelected(await api.get<Revision>(`/notes/${noteId}/revisions/${target}`));
    }, () => banner("이 기록을 볼 수 없습니다.")).catch((e) => showError(e));
  }, [noteId, revisionId]);

  async function compare() {
    setError("");

    try {
      setDiff(await api.get<Diff>(`/notes/${noteId}/diff?from=${from}&to=${to}`));
    } catch (e) {
      setError(showError(e));
    }
  }

  const snap = selected?.snapshot;
  const tab = useTab();

  useEffect(() => { if (snap?.display_number) tab?.setTitle(snap.display_number); }, [snap?.display_number]);

  return (
    <main className="page">
      <PageHead title={`${snap?.display_number ?? ""} 기록`} coach="이 보고서의 개정본 기록입니다.">
        {revisions.length > 0 && !reviewOnly && (
          <div className="group">
            <button onClick={() => setCopying(true)}>새 보고서 만들기</button>
            <ExportPanel scopeType="NOTE" scopeId={noteId} />
          </div>
        )}
      </PageHead>
      {made && <p role="status">{made}</p>}
      {error && <p role="alert">{error}</p>}
      <section className="panel" data-section="개정본 목록">
        <h2>개정본 목록</h2>
        <ul aria-label="개정본 목록" data-coach="개정본을 누르면 그 내용을 봅니다.">
          {revisions.map((r) => (
            <li key={r.id}>
              <button onClick={async () => { try { setSelected(await api.get<Revision>(`/notes/${noteId}/revisions/${r.id}`)); } catch (e) { setError(showError(e)); } }} aria-pressed={selected?.id === r.id}>
                v{r.revision_no} · {REVIEW.get(r.review_status ?? "") ?? "-"}
              </button>{" "}
              {r.name && `${r.name} · `}
              제출 {new Date(r.submitted_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}{r.amendment_reason && ` · 정정: ${r.amendment_reason}`}
            </li>
          ))}
        </ul>
      </section>
      {selected && snap && (
        <section aria-label="선택한 개정본" className="panel" data-section="선택한 개정본">
          <h2>v{selected.revision_no} · {snap.title}{selected.name && ` (${selected.name})`}</h2>
          <div className="actions">
            <div className="group">
              <button aria-describedby="hint-link-perm" onClick={() => navigator.clipboard?.writeText(`${location.origin}/#/notes/${noteId}/revisions/${selected.id}`)}>이 버전 링크 복사</button>
              <button aria-describedby="hint-link-perm" onClick={() => navigator.clipboard?.writeText(`${location.origin}/#/notes/${noteId}`)}>현재 보고서 링크 복사</button>
              {!reviewOnly && (
                <>
                  <button onClick={() => runCopy(() => copyNotes([noteId], "TEXT", selected.id), "텍스트를 복사했습니다.")}>텍스트 복사</button>
                  <button onClick={() => runCopy(() => copyNotes([noteId], "IMAGE", selected.id), "이미지를 복사했습니다.")}>이미지 복사</button>
                </>
              )}
              <Hint id="hint-link-perm" text="링크를 받아도 권한이 생기지 않습니다." />
            </div>
          </div>
          {copied && <p role="status">{copied}</p>}
          <p>업무일 {snap.work_date} · {snap.project && `${snap.project.code} · `}작성 {snap.author.display_name}</p>
          <p>{experimentsLine(snap)}</p>
          <p>결과: {snap.result_summary}</p>
          <BodyView body={snap.body_json} />
          {(selected.decisions ?? []).length > 0 && (
            <>
              <h3>검토 결정</h3>
              <ul aria-label="검토 결정">
                {selected.decisions!.map((d) => (
                  <li key={d.at + d.decision}>
                    {DECISION.get(d.decision) ?? d.decision} · {d.actor_name} · {new Date(d.at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} (KST){d.reason && ` · ${d.reason}`}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      {revisions.length > 1 && (
        <section className="panel" data-section="버전 비교">
          <h2>버전 비교</h2>
          <div className="field-row">
            <label>비교 기준
              <select value={from} onChange={(e) => setFrom(e.target.value)}>
                <option value="">선택</option>
                {revisions.map((r) => <option key={r.id} value={r.id}>v{r.revision_no}</option>)}
              </select>
            </label>
            <label>비교 대상
              <select value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="">선택</option>
                {revisions.map((r) => <option key={r.id} value={r.id}>v{r.revision_no}</option>)}
              </select>
            </label>
            <button onClick={compare} disabled={!from || !to}>비교</button>
          </div>
          {diff && (
            <section aria-label="변경 비교" className="stack">
              <h3>바뀐 내용</h3>
              {diff.fields.length === 0 && diff.body.length === 0 && <p>바뀐 내용이 없습니다.</p>}
              <table>
                <tbody>
                  {diff.fields.map((f) => (
                    <tr key={f.field}><th scope="row">{FIELD.get(f.field) ?? f.field}</th><td>이전: {String(f.before ?? "")}</td><td>이후: {String(f.after ?? "")}</td></tr>
                  ))}
                </tbody>
              </table>
              {diff.body.map((b, i) => <p key={i}>{b.op === "added" ? "+ 추가: " : "- 삭제: "}{b.text}</p>)}
              {diff.attachments.added.map((a) => <p key={a.sha256}>+ 첨부 추가: {a.filename}</p>)}
              {diff.attachments.removed.map((a) => <p key={a.sha256}>- 첨부 제거: {a.filename}</p>)}
            </section>
          )}
        </section>
      )}
      <CommentThread noteId={noteId} userId={userId} userName={userName} revisions={revisions} />
      {copying && <CopyDialog noteId={noteId} onMade={setMade} onClose={() => setCopying(false)} />}
    </main>
  );
}

const COPY_ITEMS: [string, string][] = [["title", "제목"], ["purpose", "목적"], ["body", "본문"], ["formulation_description", "배합 설명"], ["experiments", "포함한 실험"], ["attachments", "첨부"]];

// FR-023: 최신 제출본을 바탕으로 새 노트(새 ID)를 만든다. 결과·서명·검토 상태는 옮기지 않는다. 열 때만 그린다.
function CopyDialog({ noteId, onMade, onClose }: { noteId: string; onMade: (message: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<Set<string>>(new Set(["title", "purpose", "body"]));
  const [workDate, setWorkDate] = useState(todaySeoul());
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState("");

  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);

  async function copy(mode: "NEW_EXPERIMENT" | "FOLLOW_UP") {
    setError("");

    try {
      const res = await api.post<{ draft: { display_number: string } }>(`/notes/${noteId}/copies`, { mode, items: [...items], work_date: workDate }, key);
      setKey(newRequestKey());
      onMade(`${res.draft.display_number} 초안을 만들었습니다(보고서 화면에서 이어서 쓰세요).`);
      dialog.current?.close();
    } catch (e) {
      setError(showError(e));
    }
  }

  return (
    <dialog ref={dialog} className="modal confirm" aria-label="새 보고서 만들기" onClose={onClose}>
      <div className="modal-body">
        <fieldset aria-describedby="hint-copy-items">
          <legend>가져올 항목 <Hint id="hint-copy-items" text="결과·서명·검토 상태는 가져오지 않습니다." /></legend>
          {COPY_ITEMS.map(([id, label]) => (
            <label key={id} className="check-label">
              <input type="checkbox" checked={items.has(id)} onChange={(e) => {
                const n = new Set(items);

                if (e.target.checked) n.add(id); else n.delete(id);
                setItems(n);
              }} /> {label}
            </label>
          ))}
        </fieldset>
        <label>새 보고서 업무일 <input type="date" value={workDate} onChange={(e) => setWorkDate(e.target.value)} /></label>
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="modal-foot">
        <button type="button" onClick={() => dialog.current?.close()}>취소</button>
        <LoadingButton onClick={() => copy("FOLLOW_UP")}>같은 실험 후속 기록</LoadingButton>
        <LoadingButton aria-describedby="hint-copy-new" onClick={() => copy("NEW_EXPERIMENT")}>새 실험으로 복제</LoadingButton>
        <Hint id="hint-copy-new" text="실험번호는 다시 고릅니다." />
      </div>
    </dialog>
  );
}
