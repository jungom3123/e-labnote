import { useEffect, useState } from "react";
import { api, ApiError, newRequestKey } from "../../api/client";
import { ExportPanel } from "../exports/ExportPanel";
import { Revision } from "../reviews/api";

type Diff = {
  fields: { field: string; before: unknown; after: unknown }[];
  body: { op: "added" | "removed"; text: string }[];
  attachments: { added: { filename: string; sha256: string }[]; removed: { filename: string; sha256: string }[] };
};
type CommentRow = { id: string; author_id: string; author_name: string; text: string | null; withdrawn: boolean; edited: boolean; version: number; target_revision_no: number | null };

const FIELD: Record<string, string> = {
  title: "제목", work_date: "업무일", purpose: "목적", result_status: "결과 상태", result_summary: "결과 요약", interpretation: "해석",
  formulation_description: "배합 설명", amendment_reason: "정정 사유", primary_experiment: "실험번호", primary_formulation: "배합번호",
};
const REVIEW: Record<string, string> = { OPEN: "검토 대기", APPROVED: "승인", RETURNED: "반려" };
const KIND: Record<string, string> = { AUTHOR_SUBMIT: "작성자 확인", REVIEW_APPROVE: "검토 확인" };

/** 노트 열람·이력: 특정 개정본(불변 스냅샷), 내부 확인 서명, 두 버전 비교, 후속 의견(본문과 분리). */
export function NoteHistoryPage({ noteId, userId, revisionId, reviewOnly = false }: { noteId: string; userId: string; revisionId?: string; reviewOnly?: boolean }) {
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [selected, setSelected] = useState<Revision | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [diff, setDiff] = useState<Diff | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get<Revision[]>(`/notes/${noteId}/revisions`).then(async (revs) => {
      setRevisions(revs);
      // 특정 버전 링크면 그 버전을, 아니면 최신 개정본을 연다
      const target = revisionId ?? revs[revs.length - 1]?.id;
      if (target) setSelected(await api.get<Revision>(`/notes/${noteId}/revisions/${target}`));
    }, () => setError("이 기록을 볼 수 없습니다."));
  }, [noteId, revisionId]);

  async function compare() {
    setError("");
    try {
      setDiff(await api.get<Diff>(`/notes/${noteId}/diff?from=${from}&to=${to}`));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }

  const snap = selected?.snapshot;
  return (
    <main style={{ padding: 16, display: "grid", gap: 12, maxWidth: 960 }}>
      <h1>{snap?.display_number ?? ""} 기록</h1>
      {error && <p role="alert">{error}</p>}
      <ul aria-label="개정본 목록">
        {revisions.map((r) => (
          <li key={r.id}>
            <button onClick={async () => setSelected(await api.get<Revision>(`/notes/${noteId}/revisions/${r.id}`))} aria-pressed={selected?.id === r.id}>
              v{r.revision_no} · {REVIEW[r.review_status ?? ""] ?? "-"}
            </button>{" "}
            제출 {new Date(r.submitted_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}{r.amendment_reason && ` · 정정: ${r.amendment_reason}`}
          </li>
        ))}
      </ul>
      {selected && snap && (
        <section aria-label="선택한 개정본" style={{ border: "1px solid #ccc", borderRadius: 8, padding: 12, display: "grid", gap: 4 }}>
          <h2 style={{ margin: 0 }}>v{selected.revision_no} · {snap.title}</h2>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => navigator.clipboard?.writeText(`${location.origin}/#/notes/${noteId}/revisions/${selected.id}`)}>이 버전 링크 복사</button>
            <button onClick={() => navigator.clipboard?.writeText(`${location.origin}/#/notes/${noteId}`)}>현재 노트 링크 복사</button>
            <span style={{ fontSize: 12 }}>링크를 받아도 권한이 생기지 않습니다.</span>
          </div>
          <p style={{ margin: 0 }}>업무일 {snap.work_date} · {snap.project.code} · 작성 {snap.author.display_name}</p>
          <p style={{ margin: 0 }}>결과: {snap.result_summary}</p>
          {(snap.body_json.blocks ?? []).map((b, i) => <p key={i} style={{ margin: 0 }}>{b.text}</p>)}
          <h3 style={{ margin: "8px 0 0" }}>내부 확인 서명</h3>
          <ul>
            {selected.attestations.map((a) => (
              <li key={a.kind + a.occurred_at}>
                {KIND[a.kind] ?? a.kind} · {a.actor_name} · {new Date(a.occurred_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} (KST) · “{a.statement}” · 지문 {a.content_hash.slice(0, 12)}…
              </li>
            ))}
          </ul>
          <p style={{ margin: 0, fontSize: 12 }}>앱 내부 확인 기록이며 공인 전자서명·외부 시점인증이 아닙니다.</p>
        </section>
      )}
      {revisions.length > 1 && (
        <div style={{ display: "flex", gap: 8, alignItems: "end" }}>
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
      )}
      {diff && (
        <section aria-label="변경 비교" style={{ border: "1px solid #ccc", borderRadius: 8, padding: 12 }}>
          {diff.fields.length === 0 && diff.body.length === 0 && <p>바뀐 내용이 없습니다.</p>}
          <table>
            <tbody>
              {diff.fields.map((f) => (
                <tr key={f.field}><th scope="row">{FIELD[f.field] ?? f.field}</th><td>이전: {String(f.before ?? "")}</td><td>이후: {String(f.after ?? "")}</td></tr>
              ))}
            </tbody>
          </table>
          {diff.body.map((b, i) => <p key={i} style={{ margin: 0 }}>{b.op === "added" ? "+ 추가: " : "- 삭제: "}{b.text}</p>)}
          {diff.attachments.added.map((a) => <p key={a.sha256} style={{ margin: 0 }}>+ 첨부 추가: {a.filename}</p>)}
          {diff.attachments.removed.map((a) => <p key={a.sha256} style={{ margin: 0 }}>- 첨부 제거: {a.filename}</p>)}
        </section>
      )}
      {revisions.length > 0 && !reviewOnly && <ExportPanel scopeType="NOTE" scopeId={noteId} />}
      <Comments noteId={noteId} userId={userId} revisions={revisions} />
    </main>
  );
}

function Comments({ noteId, userId, revisions }: { noteId: string; userId: string; revisions: Revision[] }) {
  const [items, setItems] = useState<CommentRow[]>([]);
  const [text, setText] = useState("");
  const [target, setTarget] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [historyOf, setHistoryOf] = useState<{ id: string; rows: { version: number; text: string }[] } | null>(null);
  const [error, setError] = useState("");

  const reload = () => api.get<CommentRow[]>(`/notes/${noteId}/comments`).then(setItems, () => setItems([]));
  useEffect(() => {
    reload();
  }, [noteId]);

  async function run(fn: () => Promise<unknown>) {
    setError("");
    try {
      await fn();
      await reload();
    } catch (e) {
      setError(e instanceof ApiError ? [e.message, ...Object.values(e.fields ?? {})].join(" ") : String(e));
    }
  }

  return (
    <section aria-label="의견" style={{ display: "grid", gap: 6 }}>
      <h2 style={{ margin: 0 }}>의견 (확정 본문과 별도)</h2>
      <ul>
        {items.map((c) => (
          <li key={c.id}>
            <strong>{c.author_name}</strong>{c.target_revision_no ? ` · v${c.target_revision_no}에 대해` : " · 노트 전체"}:{" "}
            {c.withdrawn ? <em>철회된 의견</em> : <>{c.text}{c.edited && " (수정됨)"}</>}
            {c.author_id === userId && !c.withdrawn && (
              <>
                {" "}<button onClick={() => { setEditing(c.id); setEditText(c.text ?? ""); }}>수정</button>
                <button onClick={() => run(() => api.post(`/comments/${c.id}/withdraw`, {}, newRequestKey()))}>철회</button>
              </>
            )}
            <button onClick={async () => setHistoryOf({ id: c.id, rows: await api.get(`/comments/${c.id}/revisions`) })}>이력</button>
            {editing === c.id && (
              <div>
                <label>의견 수정 <input value={editText} onChange={(e) => setEditText(e.target.value)} /></label>
                <button onClick={() => run(() => api.post(`/comments/${c.id}/revisions`, { text: editText, expected_comment_version: c.version }, newRequestKey())).then(() => setEditing(null))}>
                  수정 저장
                </button>
              </div>
            )}
            {historyOf?.id === c.id && (
              <ol aria-label="의견 이력">{historyOf.rows.map((h) => <li key={h.version}>{h.version}: {h.text}</li>)}</ol>
            )}
          </li>
        ))}
      </ul>
      <label>새 의견 <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} style={{ display: "block", width: "100%" }} /></label>
      <label>대상 버전
        <select value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">노트 전체</option>
          {revisions.map((r) => <option key={r.id} value={r.id}>v{r.revision_no}</option>)}
        </select>
      </label>
      <button disabled={!text.trim()} onClick={() => run(() => api.post(`/notes/${noteId}/comments`, { text, target_revision_id: target || null }, newRequestKey())).then(() => setText(""))}>
        의견 남기기
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
