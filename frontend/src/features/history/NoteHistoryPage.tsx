import { BodyView } from "../body/BodyView";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { shortName } from "../reports/ReportsPage";
import { api, newRequestKey } from "../../api/client";
import { copyLinks, copyNotes, copyPng, elementToPng, imageUrlToPng, noteUrl } from "../clipboard/copy";
import { CopyImage, ImagePickDialog } from "../clipboard/ImagePickDialog";
import { ExportPanel } from "../exports/ExportPanel";
import { seoulDateTime, seoulDay } from "../dates/seoul";
import { experimentsLine, Revision } from "../reviews/api";
import { Hint } from "../nav/Hint";
import { PageHead } from "../nav/PageHead";
import { Facts } from "../nav/Facts";
import { useTab } from "../workspace/Workspace";
import { showError, banner, snackbar } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";
import { Bone, Skeleton, SkeletonField } from "../feedback/Skeleton";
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
  const [loaded, setLoaded] = useState(false); // 첫 읽기(개정본 목록·고른 개정본)가 끝났다(성공·실패). 개정본을 바꿔 읽을 때는 옛 내용을 둔다
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [diff, setDiff] = useState<Diff | null>(null);
  const [error, setError] = useState("");
  const [copying, setCopying] = useState(false);
  const [made, setMade] = useState("");
  const [picks, setPicks] = useState<{ images: CopyImage[]; revId: string } | null>(null);
  const shown = useRef<HTMLElement>(null);
  const latest = useRef(0); // 개정본을 빨리 넘길 때 마지막으로 고른 응답만 반영

  // 복사 결과는 스낵바, 실패는 오류 배너(A-142). 링크 복사는 서버 호출이 없어 브라우저가 거부할 때만 실패한다.
  async function copyDone<T>(fn: () => Promise<T>, done: string) {
    try { await fn(); snackbar(done); } catch (e) { if (e instanceof TypeError || e instanceof DOMException) banner("복사하지 못했어요."); else showError(e); }
  }

  // 권한 검사와 감사기록은 서버의 기존 복사 끝점이 한다(D-20). 돌려준 글은 쓰지 않는다.
  // revId는 그림을 만든 개정본: 그 사이 다른 개정본을 골라도 감사기록이 그림과 맞는다. 서버 오류는 클립보드 오류와 따로 알린다.
  async function copyOne(png: Blob, revId: string) {
    try {
      await api.post("/notes/clipboard", { note_ids: [noteId], format: "IMAGE", revision_id: revId }, newRequestKey());
    } catch (e) {
      showError(e);

      return;
    }

    await copyDone(() => copyPng(png), "이미지를 복사했어요.");
  }

  // 후보: 화면의 본문 표(문서 순서) → PNG·JPEG 첨부. 그리지 못한 후보는 뺀다.
  async function copyImage() {
    const revId = selected!.id;
    const tables = [...(shown.current?.querySelectorAll<HTMLElement>(".note-body table") ?? [])];
    const files = (selected?.snapshot?.attachments ?? []).filter((a) => /\.(png|jpe?g)$/i.test(a.filename) && a.asset_id && a.asset_version_id);

    const jobs = [
      ...tables.map((t, i) => ({ label: `표 ${i + 1}`, make: () => elementToPng(t) })),
      ...files.map((a, i) => ({ label: `이미지 ${i + 1}`, make: () => imageUrlToPng(`/api/v1/assets/${a.asset_id}/versions/${a.asset_version_id}/preview`) })),
    ];

    const done = await Promise.allSettled(jobs.map((j) => j.make()));
    const images = done.flatMap((r, i) => (r.status === "fulfilled" ? [{ label: jobs[i].label, png: r.value }] : []));

    if (images.length === 0) snackbar("복사할 표나 이미지가 없어요.");
    else if (images.length === 1) await copyOne(images[0].png, revId);
    else setPicks({ images, revId });
  }

  async function pick(revId: string) {
    const n = ++latest.current;

    try {
      const rev = await api.get<Revision>(`/notes/${noteId}/revisions/${revId}`);

      if (n === latest.current) setSelected(rev);
    } catch (e) { setError(showError(e)); }
  }

  useEffect(() => {
    api.get<Revision[]>(`/notes/${noteId}/revisions`).then(async (revs) => {
      setRevisions(revs);
      // 특정 버전 링크면 그 버전을, 아니면 최신 개정본을 연다
      const target = revisionId ?? revs[revs.length - 1]?.id;

      if (target) setSelected(await api.get<Revision>(`/notes/${noteId}/revisions/${target}`));
    }, () => banner("이 보고서를 볼 수 없어요.")).catch((e) => showError(e)).finally(() => setLoaded(true));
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

  useEffect(() => { tab?.setTitle("보고서"); }, []); // 예전에 저장된 탭 이름(보고서 번호)을 바꾼다

  // 첫 읽기 동안은 머리까지 스켈레톤 상자 안에 그린다(300ms 지연·빈 h1·data-coach 없음)
  if (!loaded) {
    return (
      <div className="page">
        <Skeleton>
          <Bone kind="title" short />
          <Bone kind="label" />
          <section className="panel"><SkeletonField /><Bone /><Bone /><Bone /></section>
        </Skeleton>
      </div>
    );
  }

  return (
    <div className="page">
      {/* h1은 보고서 이름, 바로 아래 이름 붙인 번호·업무일·작성한 사람(A-206, T56). 복사 4개는 머리의 공유 메뉴 하나 */}
      <PageHead title={selected && snap ? shortName(selected.name ?? snap.title) : snap?.display_number ?? "보고서"} coach="이 보고서의 개정본 기록이에요."
        sub={snap && <Facts items={[["번호", snap.display_number], ["업무일", snap.work_date], ["옛 프로젝트", snap.project && `${snap.project.code} · ${snap.project.name}`], ["작성한 사람", snap.author.display_name]]} />}>
        {(revisions.length > 0 && !reviewOnly || selected && snap) && (
          <div className="group">
            {revisions.length > 0 && !reviewOnly && <button onClick={() => setCopying(true)}>새 보고서 만들기</button>}
            {revisions.length > 0 && !reviewOnly && <ExportPanel scopeType="NOTE" scopeId={noteId} />}
            {selected && snap && (
              <ShareMenu>
                <button aria-describedby="hint-link-perm" onClick={() => copyDone(() => copyLinks([noteUrl(noteId, selected.id)]), "이 버전 링크를 복사했어요.")}>이 버전 링크 복사</button>
                <button aria-describedby="hint-link-perm" onClick={() => copyDone(() => copyLinks([noteUrl(noteId)]), "현재 보고서 링크를 복사했어요.")}>현재 보고서 링크 복사</button>
                {!reviewOnly && (
                  <>
                    <button onClick={() => copyDone(() => copyNotes([noteId], "TEXT", selected.id), "텍스트를 복사했어요.")}>텍스트 복사</button>
                    <LoadingButton onClick={copyImage}>이미지 복사</LoadingButton>
                  </>
                )}
                <Hint kind="info" id="hint-link-perm" text="링크를 받아도 권한이 생기지 않아요." />
              </ShareMenu>
            )}
          </div>
        )}
      </PageHead>
      {made && <p role="status">{made}</p>}
      {error && <p role="alert">{error}</p>}
      {selected && snap && (
        <section ref={shown} aria-label="선택한 개정본" className="panel">
          {/* 개정본 구역 대신 버전 이름 자리의 드롭박스(T56). 개정본이 하나면 잠근다 */}
          <select aria-label="개정본" className="revision-select" data-view-only value={selected.id} disabled={revisions.length < 2} data-coach="개정본을 고르면 그 내용을 봐요." onChange={(e) => pick(e.target.value)}>
            {revisions.map((r) => (
              <option key={r.id} value={r.id}>
                {[`v${r.revision_no}`, REVIEW.get(r.review_status ?? ""), seoulDateTime(r.submitted_at), r.amendment_reason && `정정: ${r.amendment_reason}`].filter(Boolean).join(" · ")}
              </option>
            ))}
          </select>
          <p>{experimentsLine(snap)}</p>
          <p>결과: {snap.result_summary}</p>
          <BodyView body={snap.body_json} />
          {(selected.decisions ?? []).length > 0 && (
            <>
              <h3>검토 결정</h3>
              <ul aria-label="검토 결정">
                {selected.decisions!.map((d) => (
                  <li key={d.at + d.decision}>
                    {DECISION.get(d.decision) ?? d.decision} · {d.actor_name} · {seoulDateTime(d.at)}{d.reason && ` · ${d.reason}`}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      {revisions.length > 1 && (
        <section className="panel">
          <h2>버전 비교</h2>
          <div className="field-row" data-view-only>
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
              {diff.fields.length === 0 && diff.body.length === 0 && <p>바뀐 내용이 없어요.</p>}
              <table>
                <tbody>
                  {diff.fields.map((f) => (
                    <tr key={f.field}><th scope="row">{FIELD.get(f.field) ?? f.field}</th><td>이전: {String(f.before ?? "")}</td><td>이후: {String(f.after ?? "")}</td></tr>
                  ))}
                </tbody>
              </table>
              {diff.body.map((b, i) => <p key={i}>{b.op === "added" ? "추가: " : "삭제: "}{b.text}</p>)}
              {diff.attachments.added.map((a) => <p key={a.sha256}>첨부 추가: {a.filename}</p>)}
              {diff.attachments.removed.map((a) => <p key={a.sha256}>첨부 제거: {a.filename}</p>)}
            </section>
          )}
        </section>
      )}
      <CommentThread path={`/notes/${noteId}/comments`} userId={userId} userName={userName} revisions={revisions} />
      {picks && <ImagePickDialog images={picks.images} onCopy={(png) => copyOne(png, picks.revId)} onClose={() => setPicks(null)} />}
      {copying && <CopyDialog noteId={noteId} onMade={setMade} onClose={() => setCopying(false)} />}
    </div>
  );
}

const COPY_ITEMS: [string, string][] = [["title", "제목"], ["purpose", "목적"], ["body", "본문"], ["formulation_description", "배합 설명"], ["experiments", "포함한 실험"], ["attachments", "첨부"]];

// FR-023: 최신 제출본을 바탕으로 새 노트(새 ID)를 만든다. 결과·서명·검토 상태는 옮기지 않는다. 열 때만 그린다.
function CopyDialog({ noteId, onMade, onClose }: { noteId: string; onMade: (message: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<Set<string>>(new Set(["title", "purpose", "body"]));
  const [workDate, setWorkDate] = useState(seoulDay());
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState("");

  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);

  async function copy(mode: "NEW_EXPERIMENT" | "FOLLOW_UP") {
    setError("");

    try {
      const res = await api.post<{ draft: { display_number: string } }>(`/notes/${noteId}/copies`, { mode, items: [...items], work_date: workDate }, key);
      setKey(newRequestKey());
      onMade(`${res.draft.display_number} 초안을 만들었어요(보고서 화면에서 이어서 쓰세요).`);
      dialog.current?.close();
    } catch (e) {
      setError(showError(e));
    }
  }

  return (
    <dialog ref={dialog} className="modal confirm copy-dialog" aria-label="새 보고서 만들기" onClose={onClose}>
      <div className="modal-body">
        <fieldset aria-describedby="hint-copy-items">
          <legend>가져올 항목 <Hint kind="info" id="hint-copy-items" text="결과·서명·검토 상태는 가져오지 않아요." /></legend>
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
        <LoadingButton onClick={() => copy("FOLLOW_UP")}>같은 실험 후속 보고서</LoadingButton>
        <LoadingButton aria-describedby="hint-copy-new" onClick={() => copy("NEW_EXPERIMENT")}>새 실험으로 복제</LoadingButton>
        <Hint kind="info" id="hint-copy-new" text="실험번호는 다시 골라요." />
      </div>
    </dialog>
  );
}

/** 머리의 `공유` 메뉴(A-206): 누르면 복사 4가지가 든 면이 버튼 아래에 열린다. Esc·밖 누르기로 닫힌다 */
function ShareMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();

  useEffect(() => {
    if (!open) return;

    const onKey = (e: KeyboardEvent) => {
      const at = document.activeElement;

      // 설명 툴팁(i)의 Esc는 툴팁만 닫는다. 메뉴는 메뉴 안의 버튼에서 누른 Esc로만 닫힌다
      if (e.key !== "Escape" || !at?.closest('[data-menu="share"]') || at.matches(".hint")) return;

      setOpen(false);
      document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(id)}"]`)?.focus();
    };

    const outside = (e: Event) => { if (!(e.target instanceof Element) || !e.target.closest('[data-menu="share"]') && !e.target.closest("dialog")) setOpen(false); };

    addEventListener("keydown", onKey);
    addEventListener("mousedown", outside);

    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("mousedown", outside);
    };
  }, [open]);

  return (
    <span data-menu="share" className="share-anchor">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>공유</button>
      {open && <div id={id} className="share-menu"><div className="group">{children}</div></div>}
    </span>
  );
}
