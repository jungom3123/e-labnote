import { useEffect, useRef, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";
import { Skeleton, SkeletonLines } from "../feedback/Skeleton";
import { useRun } from "../feedback/useRun";
import { Avatar } from "../nav/Avatar";
import { Hint } from "../nav/Hint";
import type { Revision } from "../reviews/api";
import { relativeTime } from "./relativeTime";
import { MentionChip, type MentionKind } from "../body/mention";

type CommentRow = {
  id: string; author_id: string; author_name: string; text: string | null; withdrawn: boolean; edited: boolean; version: number;
  target_revision_no: number | null; created_at: string;
  kind: "USER" | "BACKLINK"; source: { kind: MentionKind; id: string } | null;
};

const kst = (iso: string) => new Date(iso).toLocaleString("sv-SE", { timeZone: "Asia/Seoul" });

type Props = {
  path: string; // 목록·쓰기 경로: /notes/{id}/comments · /experiments/{id}/comments · /tickets/{키}/comments
  userId: string; userName: string;
  revisions?: Revision[]; // 보고서 의견만 대상 버전을 고른다
  noun?: "의견" | "댓글"; // 보고서는 의견, 실험·티켓은 댓글(A-220)
  primary?: boolean; // 화면에 주요 버튼이 따로 있으면 false(주요 버튼은 화면당 하나)
};

/** 의견·댓글: 오래된 것부터 쌓이는 SNS식 스레드. 맨 아래에 입력칸(A-111). 멘션 백링크는 칩 + 고정 문구이고 고칠 수 없다(D-90). */
export function CommentThread({ path, userId, userName, revisions, noun = "의견", primary = true }: Props) {
  const [items, setItems] = useState<CommentRow[] | null>(null);
  const [failed, setFailed] = useState(false); // 첫 읽기가 실패하면 스켈레톤을 끝낸다(오류는 배너가 알린다)
  const sent = useRef(false);
  const [text, setText] = useState("");
  const [target, setTarget] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [historyOf, setHistoryOf] = useState<{ id: string; rows: { version: number; text: string }[] } | null>(null);
  const list = useRef<HTMLOListElement>(null);

  const reload = () => api.get<CommentRow[]>(path).then(setItems, (e) => { showError(e); setFailed(true); });
  const { run, error } = useRun(reload);
  useEffect(() => {
    reload();
  }, [path]);

  useEffect(() => {
    if (!sent.current) return;

    sent.current = false;
    list.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [items]);

  const now = new Date();

  return (
    <section aria-label={noun} className="panel">
      <h2>{noun}{revisions && <> <Hint kind="info" text="확정 본문과 별도로 남아요." /></>}</h2>
      {!items && !failed && <Skeleton><SkeletonLines rows={2} avatar /></Skeleton>}
      <ol className="comments" aria-label={`${noun} 목록`} ref={list}>
        {(items ?? []).map((c) => (
          <li key={c.id}>
            <Avatar userId={c.author_id} name={c.author_name} />
            <div className="comment-body">
              <div className="comment-meta">
                <strong>{c.author_name}</strong>
                {c.target_revision_no && <span>v{c.target_revision_no}</span>}
                <time dateTime={c.created_at} title={kst(c.created_at)}>{relativeTime(c.created_at, now)}</time>
                {c.edited && !c.withdrawn && <span>수정됨</span>}
              </div>
              {editing === c.id ? (
                <div className="comment-edit stack">
                  <textarea aria-label="의견 수정" rows={2} value={editText} onChange={(e) => setEditText(e.target.value)} />
                  <div className="comment-actions">
                    <LoadingButton className="small primary" onClick={() => run(() => api.post(`/comments/${c.id}/revisions`, { text: editText, expected_comment_version: c.version }, newRequestKey())).then((ok) => { if (ok) setEditing(null); })}>
                      수정 저장
                    </LoadingButton>
                    <button className="small text" onClick={() => setEditing(null)}>취소</button>
                  </div>
                </div>
              ) : c.source ? (
                <p className="comment-text backlink"><MentionChip kind={c.source.kind} id={c.source.id} label="" />{c.text}</p>
              ) : (
                <p className={c.withdrawn ? "comment-text withdrawn" : "comment-text"}>{c.withdrawn ? `철회된 ${noun}` : c.text}</p>
              )}
              {!c.source && <div className="comment-actions">
                {c.author_id === userId && !c.withdrawn && <button className="small text" onClick={() => { setEditing(c.id); setEditText(c.text ?? ""); }}>수정</button>}
                <button className="small text" onClick={() => api.get<{ version: number; text: string }[]>(`/comments/${c.id}/revisions`).then((rows) => setHistoryOf({ id: c.id, rows }), showError)}>이력</button>
                {c.author_id === userId && !c.withdrawn && (
                  <button className="small text danger" onClick={() => run(() => api.post(`/comments/${c.id}/withdraw`, {}, newRequestKey()))}>철회</button>
                )}
              </div>}
              {historyOf?.id === c.id && (
                <ol aria-label="의견 이력">{historyOf.rows.map((h) => <li key={h.version}>{h.version}: {h.text}</li>)}</ol>
              )}
            </div>
          </li>
        ))}
      </ol>
      <div className="comment-compose">
        <Avatar userId={userId} name={userName} />
        <div>
          <textarea aria-label={`새 ${noun}`} placeholder={`${noun}을 남겨 보세요`} rows={2} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="actions">
            {revisions && (
              <label>대상 버전
                <select value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">보고서 전체</option>
                  {revisions.map((r) => <option key={r.id} value={r.id}>v{r.revision_no}</option>)}
                </select>
              </label>
            )}
            <LoadingButton className={primary ? "primary" : undefined} disabled={!text.trim()} onClick={() => run(async () => { await api.post(path, revisions ? { text, target_revision_id: target || null } : { text }, newRequestKey()); sent.current = true; }).then((ok) => {
              if (!ok) return;

              setText("");
            })}>
              {noun} 남기기
            </LoadingButton>
          </div>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
