import { BodyView } from "../body/BodyView";
import { useEffect, useState } from "react";
import { api, ApiError, newRequestKey } from "../../api/client";
import { copyNotes } from "../clipboard/copy";
import { ExportPanel } from "../exports/ExportPanel";
import { todaySeoul } from "../daily-notes/api";
import { experimentsLine, Revision } from "../reviews/api";
import { useTab } from "../workspace/Workspace";

type Diff = {
  fields: { field: string; before: unknown; after: unknown }[];
  body: { op: "added" | "removed"; text: string }[];
  attachments: { added: { filename: string; sha256: string }[]; removed: { filename: string; sha256: string }[] };
};

type CommentRow = { id: string; author_id: string; author_name: string; text: string | null; withdrawn: boolean; edited: boolean; version: number; target_revision_no: number | null };

const FIELD = new Map(Object.entries({
  title: "제목", work_date: "업무일", purpose: "목적", result_status: "결과 상태", result_summary: "결과 요약", interpretation: "해석",
  formulation_description: "배합 설명", amendment_reason: "정정 사유", primary_experiment: "실험번호", primary_formulation: "배합번호", experiments: "포함한 실험",
}));

const REVIEW = new Map(Object.entries({ OPEN: "검토 대기", APPROVED: "승인", RETURNED: "반려" }));
const DECISION = new Map(Object.entries({ APPROVE: "승인", RETURN: "반려" }));
const KIND = new Map(Object.entries({ AUTHOR_SUBMIT: "작성자 확인", REVIEW_APPROVE: "검토 확인" }));

/** 노트 열람·이력: 특정 개정본(불변 스냅샷), 검토 결정, 두 버전 비교, 후속 의견(본문과 분리). */
export function NoteHistoryPage({ noteId, userId, revisionId, reviewOnly = false }: { noteId: string; userId: string; revisionId?: string; reviewOnly?: boolean }) {
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [selected, setSelected] = useState<Revision | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [diff, setDiff] = useState<Diff | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  async function runCopy(fn: () => Promise<{ copied: number }>, done: string) {
    setCopied(""); setError("");

    try { await fn(); setCopied(done); } catch (e) { setError(e instanceof ApiError ? e.message : String(e)); }
  }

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
  const tab = useTab();

  useEffect(() => { if (snap?.display_number) tab?.setTitle(snap.display_number); }, [snap?.display_number]);

  return (
    <main className="page">
      <h1>{snap?.display_number ?? ""} 기록</h1>
      {error && <p role="alert">{error}</p>}
      <ul aria-label="개정본 목록">
        {revisions.map((r) => (
          <li key={r.id}>
            <button onClick={async () => setSelected(await api.get<Revision>(`/notes/${noteId}/revisions/${r.id}`))} aria-pressed={selected?.id === r.id}>
              v{r.revision_no} · {REVIEW.get(r.review_status ?? "") ?? "-"}
            </button>{" "}
            {r.name && `${r.name} · `}
            제출 {new Date(r.submitted_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}{r.amendment_reason && ` · 정정: ${r.amendment_reason}`}
          </li>
        ))}
      </ul>
      {!reviewOnly && revisions.length > 0 && <CopyPanel noteId={noteId} />}
      {selected && snap && (
        <section aria-label="선택한 개정본" className="panel">
          <h2 style={{ margin: 0 }}>v{selected.revision_no} · {snap.title}{selected.name && ` (${selected.name})`}</h2>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => navigator.clipboard?.writeText(`${location.origin}/#/notes/${noteId}/revisions/${selected.id}`)}>이 버전 링크 복사</button>
            <button onClick={() => navigator.clipboard?.writeText(`${location.origin}/#/notes/${noteId}`)}>현재 노트 링크 복사</button>
            {!reviewOnly && (
              <>
                <button onClick={() => runCopy(() => copyNotes([noteId], "TEXT", selected.id), "텍스트를 복사했습니다.")}>텍스트 복사</button>
                <button onClick={() => runCopy(() => copyNotes([noteId], "IMAGE", selected.id), "이미지를 복사했습니다.")}>이미지 복사</button>
              </>
            )}
            <small>링크를 받아도 권한이 생기지 않습니다.</small>
          </div>
          {copied && <p role="status">{copied}</p>}
          <p style={{ margin: 0 }}>업무일 {snap.work_date} · {snap.project && `${snap.project.code} · `}작성 {snap.author.display_name}</p>
          <p style={{ margin: 0 }}>{experimentsLine(snap)}</p>
          <p style={{ margin: 0 }}>결과: {snap.result_summary}</p>
          <BodyView body={snap.body_json} />
          {(selected.decisions ?? []).length > 0 && (
            <>
              <h3 style={{ margin: "8px 0 0" }}>검토 결정</h3>
              <ul aria-label="검토 결정">
                {selected.decisions!.map((d) => (
                  <li key={d.at + d.decision}>
                    {DECISION.get(d.decision) ?? d.decision} · {d.actor_name} · {new Date(d.at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} (KST){d.reason && ` · ${d.reason}`}
                  </li>
                ))}
              </ul>
            </>
          )}
          {selected.attestations.length > 0 && <h3 style={{ margin: "8px 0 0" }}>내부 확인 서명(이전 기록)</h3>}
          <ul>
            {selected.attestations.map((a) => (
              <li key={a.kind + a.occurred_at}>
                {KIND.get(a.kind) ?? a.kind} · {a.actor_name} · {new Date(a.occurred_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} (KST) · “{a.statement}” · 지문 {a.content_hash.slice(0, 12)}…
              </li>
            ))}
          </ul>
          {selected.attestations.length > 0 && <small className="caption">앱 내부 확인 기록이며 공인 전자서명·외부 시점인증이 아닙니다.</small>}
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
        <section aria-label="변경 비교" className="panel">
          {diff.fields.length === 0 && diff.body.length === 0 && <p>바뀐 내용이 없습니다.</p>}
          <table>
            <tbody>
              {diff.fields.map((f) => (
                <tr key={f.field}><th scope="row">{FIELD.get(f.field) ?? f.field}</th><td>이전: {String(f.before ?? "")}</td><td>이후: {String(f.after ?? "")}</td></tr>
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

  async function run<T>(fn: () => Promise<T>) {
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
                {" "}<button className="small" onClick={() => { setEditing(c.id); setEditText(c.text ?? ""); }}>수정</button>
                <button className="small danger" onClick={() => run(() => api.post(`/comments/${c.id}/withdraw`, {}, newRequestKey()))}>철회</button>
              </>
            )}
            <button className="small text" onClick={async () => setHistoryOf({ id: c.id, rows: await api.get(`/comments/${c.id}/revisions`) })}>이력</button>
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
      <button className="primary" disabled={!text.trim()} onClick={() => run(() => api.post(`/notes/${noteId}/comments`, { text, target_revision_id: target || null }, newRequestKey())).then(() => setText(""))}>
        의견 남기기
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

const COPY_ITEMS: [string, string][] = [["title", "제목"], ["purpose", "목적"], ["body", "본문"], ["formulation_description", "배합 설명"], ["experiments", "포함한 실험"], ["attachments", "첨부"]];

// FR-023: 최신 제출본을 바탕으로 새 노트(새 ID)를 만든다. 결과·서명·검토 상태는 옮기지 않는다.
function CopyPanel({ noteId }: { noteId: string }) {
  const [items, setItems] = useState<Set<string>>(new Set(["title", "purpose", "body"]));
  const [workDate, setWorkDate] = useState(todaySeoul());
  const [key, setKey] = useState(newRequestKey);
  const [done, setDone] = useState("");
  const [error, setError] = useState("");

  async function copy(mode: "NEW_EXPERIMENT" | "FOLLOW_UP") {
    setError(""); setDone("");

    try {
      const res = await api.post<{ draft: { display_number: string } }>(`/notes/${noteId}/copies`, { mode, items: [...items], work_date: workDate }, key);
      setKey(newRequestKey());
      setDone(`${res.draft.display_number} 초안을 만들었습니다(보고서 화면에서 이어서 쓰세요).`);
    } catch (e) {
      setError(e instanceof ApiError ? [e.message, ...Object.values(e.fields)].join(" ") : String(e));
    }
  }

  return (
    <details className="panel">
      <summary>이 노트를 바탕으로 새 노트 만들기</summary>
      <fieldset>
        <legend>가져올 항목(결과·서명·검토 상태는 가져오지 않음)</legend>
        {COPY_ITEMS.map(([id, label]) => (
          <label key={id} style={{ marginRight: 12 }}>
            <input type="checkbox" checked={items.has(id)} onChange={(e) => {
              const n = new Set(items);

              if (e.target.checked) n.add(id); else n.delete(id);
              setItems(n);
            }} /> {label}
          </label>
        ))}
      </fieldset>
      <label>새 노트 업무일 <input type="date" value={workDate} onChange={(e) => setWorkDate(e.target.value)} /></label>
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <button onClick={() => copy("NEW_EXPERIMENT")}>새 실험으로 복제(실험번호 다시 선택)</button>
        <button onClick={() => copy("FOLLOW_UP")}>같은 실험 후속 기록</button>
      </div>
      {done && <p role="status">{done}</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
