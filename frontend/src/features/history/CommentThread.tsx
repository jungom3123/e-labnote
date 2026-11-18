import { useEffect, useRef, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";
import { Hint } from "../nav/Hint";
import type { Revision } from "../reviews/api";
import { relativeTime } from "./relativeTime";

type CommentRow = {
  id: string; author_id: string; author_name: string; text: string | null; withdrawn: boolean; edited: boolean; version: number;
  target_revision_no: number | null; created_at: string;
};

const initials = (name: string) => name.slice(0, 2);
const kst = (iso: string) => `${new Date(iso).toLocaleString("sv-SE", { timeZone: "Asia/Seoul" })} (KST)`;

/** 노트 의견: 오래된 것부터 쌓이는 SNS식 스레드. 맨 아래에 입력칸(A-111). */
export function CommentThread({ noteId, userId, userName, revisions }: { noteId: string; userId: string; userName: string; revisions: Revision[] }) {
  const [items, setItems] = useState<CommentRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const sent = useRef(false);
  const [text, setText] = useState("");
  const [target, setTarget] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [historyOf, setHistoryOf] = useState<{ id: string; rows: { version: number; text: string }[] } | null>(null);
  const [error, setError] = useState("");
  const list = useRef<HTMLOListElement>(null);

  const reload = () => api.get<CommentRow[]>(`/notes/${noteId}/comments`).then((rows) => { setItems(rows); setFailed(false); }, (e) => { setFailed(true); showError(e); });
  useEffect(() => {
    reload();
  }, [noteId]);

  useEffect(() => {
    if (!sent.current) return;

    sent.current = false;
    list.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [items]);

  async function run<T>(fn: () => Promise<T>) {
    setError("");

    try {
      await fn();
      await reload();

      return true;
    } catch (e) {
      setError(showError(e));

      return false;
    }
  }

  const now = new Date();

  return (
    <section aria-label="의견" className="panel" data-section="의견">
      <h2 style={{ margin: 0 }}>의견 <Hint text="확정 본문과 별도로 남습니다." /></h2>
      {items?.length === 0 && !failed && <p style={{ margin: 0 }}>아직 의견이 없습니다.</p>}
      <ol className="comments" aria-label="의견 목록" ref={list}>
        {(items ?? []).map((c) => (
          <li key={c.id}>
            <span className="avatar" aria-hidden="true">{initials(c.author_name)}</span>
            <div className="comment-body">
              <div className="comment-meta">
                <strong>{c.author_name}</strong>
                {c.target_revision_no && <span>v{c.target_revision_no}</span>}
                <time dateTime={c.created_at} title={kst(c.created_at)}>{relativeTime(c.created_at, now)}</time>
                {c.edited && !c.withdrawn && <span>수정됨</span>}
              </div>
              {editing === c.id ? (
                <div className="comment-edit" style={{ display: "grid", gap: 8 }}>
                  <textarea aria-label="의견 수정" rows={2} value={editText} onChange={(e) => setEditText(e.target.value)} />
                  <div className="comment-actions">
                    <LoadingButton className="small primary" onClick={() => run(() => api.post(`/comments/${c.id}/revisions`, { text: editText, expected_comment_version: c.version }, newRequestKey())).then((ok) => { if (ok) setEditing(null); })}>
                      수정 저장
                    </LoadingButton>
                    <button className="small text" onClick={() => setEditing(null)}>취소</button>
                  </div>
                </div>
              ) : (
                <p className="comment-text" style={c.withdrawn ? { color: "var(--c-text-sub)" } : undefined}>{c.withdrawn ? "철회된 의견" : c.text}</p>
              )}
              <div className="comment-actions">
                {c.author_id === userId && !c.withdrawn && <button className="small text" onClick={() => { setEditing(c.id); setEditText(c.text ?? ""); }}>수정</button>}
                <button className="small text" onClick={() => api.get<{ version: number; text: string }[]>(`/comments/${c.id}/revisions`).then((rows) => setHistoryOf({ id: c.id, rows }), showError)}>이력</button>
                {c.author_id === userId && !c.withdrawn && (
                  <button className="small text danger" style={{ marginLeft: 12 }} onClick={() => run(() => api.post(`/comments/${c.id}/withdraw`, {}, newRequestKey()))}>철회</button>
                )}
              </div>
              {historyOf?.id === c.id && (
                <ol aria-label="의견 이력">{historyOf.rows.map((h) => <li key={h.version}>{h.version}: {h.text}</li>)}</ol>
              )}
            </div>
          </li>
        ))}
      </ol>
      <div className="comment-compose">
        <span className="avatar" aria-hidden="true">{initials(userName)}</span>
        <div>
          <textarea aria-label="새 의견" placeholder="의견을 남겨 보세요" rows={2} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="actions">
            <label>대상 버전
              <select value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="">보고서 전체</option>
                {revisions.map((r) => <option key={r.id} value={r.id}>v{r.revision_no}</option>)}
              </select>
            </label>
            <LoadingButton className="primary" disabled={!text.trim()} onClick={() => run(async () => { await api.post(`/notes/${noteId}/comments`, { text, target_revision_id: target || null }, newRequestKey()); sent.current = true; }).then((ok) => {
              if (!ok) return;

              setText("");
            })}>
              의견 남기기
            </LoadingButton>
          </div>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
