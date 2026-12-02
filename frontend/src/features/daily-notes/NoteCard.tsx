import { useEffect, useRef, useState } from "react";
import { api } from "../../api/client";
import { DocNode, toDoc } from "../body/doc";
import { RichBody } from "../body/RichBody";
import { ExcerptDialog } from "../reports/ExcerptDialog";
import { IncludedExperiments } from "../reports/IncludedExperiments";
import { mentionIds } from "../body/mention";
import { ExtractionDialog } from "../extraction-preview/ExtractionDialog";
import { ImportDialog } from "../formulation-table/ImportDialog";
import { Project } from "../projects/api";
import { SubmitDialog } from "../reviews/SubmitDialog";
import { discardNote, Draft, REPORTS_CHANGED, DraftChanges, DraftResponse, getDraft, removeExperiment, resumeReturned, saveDraft, startAmendment } from "./api";
import { Hint } from "../nav/Hint";
import { PageHead } from "../nav/PageHead";
import { Facts } from "../nav/Facts";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { useTab } from "../workspace/Workspace";
import { clearRecovery, loadRecovery, saveRecovery } from "./recoveryStore";
import { SaveQueue, SaveStatus } from "./saveQueue";
import { celebrate, showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";

export type Form = {
  title: string;
  result_summary: string;
  body: DocNode;
  noExperiments: boolean;
};

const STATUS_TEXT: Record<SaveStatus, string> = {
  clean: "저장됨", dirty: "미저장 변경 있음", saving: "저장 중", saved: "서버 저장 완료",
  failed: "저장 실패", conflict: "수정 충돌", auth: "다시 로그인 필요",
};

// 색만으로 구분하지 않는다: 글자가 상태를 말하고 색은 보조. 평소(저장됨·저장 중)는 보조 글자색, 문제만 경고·위험(A-203)
const STATUS_TONE: Record<SaveStatus, string> = {
  clean: "done", dirty: "warn", saving: "", saved: "done", failed: "danger", conflict: "danger", auth: "danger",
};

export function formOf(d: Draft): Form {
  return {
    title: d.title,
    result_summary: d.result_summary,
    body: toDoc(d.body_json),
    noExperiments: d.no_experiments,
  };
}

export const changesOf = (f: Form): DraftChanges => ({
  title: f.title,
  result_summary: f.result_summary,
  body_json: f.body,
  no_experiments: f.noExperiments,
});

const same = (a: Form, b: Form) => JSON.stringify(a) === JSON.stringify(b);

export function NoteCard(props: { initial: Draft; userId: string; projects: Project[] }) {
  const { initial, projects, userId } = props;
  const [draft, setDraft] = useState<Draft>(initial);
  const [form, setForm] = useState<Form>(formOf(initial));
  const [status, setStatusState] = useState<SaveStatus>("clean");
  const tab = useTab();

  useEffect(() => { tab?.setDirty(["dirty", "saving", "failed", "conflict", "auth"].includes(status)); }, [status]);

  const [error, setError] = useState("");
  const [expError, setExpError] = useState("");
  const [excerpting, setExcerpting] = useState<string | null>(null); // 발췌할 실험(포함한 실험의 `발췌`)
  const cursor = useRef<number | null>(null); // 본문 커서가 있는 최상위 블록 다음 번호(발췌를 넣을 자리)
  const [deleting, setDeleting] = useState(false);
  const [recovery, setRecovery] = useState<Form | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [extracting, setExtracting] = useState<NonNullable<Draft["attachments"]>[number] | null>(null);
  const draftRef = useRef(draft);
  const formRef = useRef(form);
  const queue = useRef<SaveQueue<Form, DraftResponse> | null>(null);

  function setStatus(s: SaveStatus, err?: string) {
    setStatusState(s);
    setError(err ?? "");
    const d = draftRef.current;

    if (s === "saved" && d) clearRecovery(userId, d.note_id);
  }

  function attach(d: Draft) {
    draftRef.current = d;
    setDraft(d);
    queue.current?.dispose();
    queue.current = new SaveQueue<Form, DraftResponse>({
      getForm: () => formRef.current,
      send: (f, key) => saveDraft(draftRef.current, changesOf(f), key),
      onSaved: (res) => {
        draftRef.current = res.draft; // 다음 저장은 새 ETag로
        setDraft(res.draft);
      },
      onStatus: setStatus,
    });
  }

  useEffect(() => {
    attach(initial);
    const rec = loadRecovery<Form>(userId, initial.note_id);

    if (rec && !same(rec.form, formOf(initial))) setRecovery(rec.form);

    return () => queue.current?.dispose();
  }, []);

  function edit(patch: Partial<Form>) {
    const next = { ...formRef.current, ...patch };
    formRef.current = next; // 저장 대기열이 최신 입력을 즉시 보도록
    setForm(next);

    saveRecovery(userId, draftRef.current.note_id, next, draftRef.current.draft_version);
    queue.current?.touch();
  }

  async function reloadFromServer() {
    const d = draftRef.current;
    const res = await api.get<DraftResponse>(`/notes/${d.note_id}/draft`);
    // 내 입력은 탭 복구 내용으로 남겨 두고 서버 최신본으로 다시 연다
    saveRecovery(userId, d.note_id, formRef.current, d.draft_version);
    setRecovery(formRef.current);
    draftRef.current = res.draft;
    setDraft(res.draft);
    formRef.current = formOf(res.draft);
    setForm(formRef.current);
    queue.current?.resume();
    setStatus("clean");
  }

  function applyRecovery() {
    if (recovery) edit({ ...recovery, body: toDoc(recovery.body) }); // 옛 탭 기록은 문자열 본문일 수 있다
    setRecovery(null);
  }

  function dropRecovery() {
    clearRecovery(userId, draftRef.current.note_id);
    setRecovery(null);
  }

  async function confirmDiscard() {
    try {
      await discardNote(draft.note_id);
      window.dispatchEvent(new Event(REPORTS_CHANGED));
      clearRecovery(userId, draft.note_id);
      tab?.close();
      location.hash = "#/daily";
    } catch (e) {
      setError(showError(e));
    }
  }

  /** 제출 전 저장 대기열을 비워 최신 서버 버전을 확보한다. */
  async function openSubmit() {
    if (status !== "saved" && status !== "clean") {
      const ok = await queue.current!.flush();

      if (!ok) return;
    }

    setSubmitting(true);
  }

  async function prepareImport(): Promise<Draft | null> {
    if (status !== "saved" && status !== "clean" && !(await queue.current!.flush())) return null;

    return draftRef.current;
  }

  async function reloadDraft() {
    const res = await getDraft(draftRef.current.note_id);
    reopened(res.draft);
  }

  async function removeIncluded(experimentId: string) {
    if (!(await prepareImport())) return;
    setError("");

    try {
      await removeExperiment(draftRef.current.note_id, experimentId);
      await reloadDraft();
    } catch (e) {
      setError(showError(e));
    }
  }

  function reopened(d: Draft) {
    cursor.current = null;
    setExpError("");
    draftRef.current = d;
    setDraft(d);
    formRef.current = formOf(d);
    setForm(formRef.current);
    setStatusState("clean");
  }

  if (draft.workflow_state !== "DRAFT") {
    return <LockedCard draft={draft} onReopen={reopened} />;
  }

  const ime = {
    onCompositionStart: () => queue.current?.setComposing(true),
    onCompositionEnd: () => queue.current?.setComposing(false),
  };

  return (
    <article
      aria-label={`보고서 ${draft.display_number}`}
      className="note-card"
      onBlur={(e) => {
        // 카드 밖으로 포커스가 나가면 즉시 저장 시도
        if (status === "dirty" && !(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) void queue.current?.flush();
      }}
    >
      <PageHead title={form.title.trim() || "제목 없음"} crumb={<><a href="#/daily">내 보고서</a> / {draft.display_number}</>} sub={draft.project_code && <Facts items={[["옛 프로젝트", `${draft.project_code} · ${draft.project_name}`]]} />} meta={
        <>
          {/* 저장 상태는 배지가 아니라 보조 글자(A-203). 문제 상태만 색 */}
          <span role="status" className={`save-state ${STATUS_TONE[status]}${status === "saved" ? " just-saved" : ""}`.trim()}>{STATUS_TEXT[status]}</span>
        </>
      }>
        <a href="#/daily" className="button">목록으로</a>
        <button className="danger" onClick={() => setDeleting(true)}>삭제</button>
        <LoadingButton data-coach="지금까지 쓴 내용을 저장해요." onClick={async () => { await queue.current?.flush(); }} disabled={status === "saving" || status === "conflict"} className="tonal">임시 저장</LoadingButton>
        <LoadingButton data-coach="다 썼으면 검토자에게 제출해요." onClick={openSubmit} disabled={status === "saving" || status === "conflict"} className="primary">제출</LoadingButton>
      </PageHead>
      <div className="panel form-groups">
      {draft.latest_finalized_revision_no && (
        <p className="notice info">정정 작성 중 · 기존 v{draft.latest_finalized_revision_no} 확정</p>
      )}
      {recovery && (
        <div role="region" aria-label="복구 안내" className="notice warn">
          서버에 저장되지 않은 입력이 이 탭에 남아 있어요(백업 아님).{" "}
          <button onClick={applyRecovery}>복구</button> <button onClick={dropRecovery}>버리기</button>
        </div>
      )}
      {status === "conflict" && (
        <div role="region" aria-label="충돌 안내" className="notice danger">
          다른 곳에서 먼저 저장했어요. 내 입력은 지우지 않았어요.{" "}
          <button aria-describedby="hint-note-reload" onClick={reloadFromServer}>서버 최신본 열기</button> <Hint kind="info" id="hint-note-reload" text="내 입력은 복구 안내로 보관돼요." />
        </div>
      )}
      <label data-coach="보고서 제목을 써요.">제목 <input data-required aria-required="true" value={form.title} maxLength={300} onChange={(e) => edit({ title: e.target.value })} {...ime} className="wide" /></label>
      <IncludedExperiments draft={draft} mentioned={mentionIds(form.body, "experiment")} noExperiments={form.noExperiments} error={expError} disabled={status === "saving" || status === "conflict"}
        onNoExperiments={(noExperiments) => edit({ noExperiments })} onExcerpt={setExcerpting} onRemove={removeIncluded} />
      <label data-coach="결과를 한두 줄로 요약해요.">결과 요약 <textarea data-required aria-required="true" value={form.result_summary} rows={2} onChange={(e) => edit({ result_summary: e.target.value })} {...ime} className="wide" /></label>
      <div>
        <span className="field-label">본문</span>
        <RichBody value={form.body} cursorRef={cursor} onImportTable={() => setImporting(true)} importDisabled={status === "saving" || status === "conflict"} onChange={(body) => edit({ body })} onComposing={(c) => queue.current?.setComposing(c)} />
      </div>
      {(draft.attachments ?? []).length > 0 && (
        <section aria-label="첨부">
          <span className="field-label">첨부</span>
          {draft.attachments!.map((a) => (
            <div key={a.id} className="actions">
              <span>{a.filename}{a.caption ? ` · ${a.caption}` : ""}</span>
              <button type="button" onClick={() => setExtracting(a)}>추출 결과 확인</button>
            </div>
          ))}
        </section>
      )}
      {/* 커서 번호는 편집기가 끝에 몰래 더한 빈 문단 때문에 폼 길이를 넘을 수 있어 자른다 */}
      {excerpting && (
        <ExcerptDialog experimentId={excerpting} prepare={prepareImport} cursor={cursor.current === null ? null : Math.min(cursor.current, form.body.content?.length ?? 0)} onCancel={() => setExcerpting(null)}
          onDone={(d) => { setExcerpting(null); clearRecovery(userId, d.note_id); reopened(d); }} onReload={() => { setExcerpting(null); void reloadFromServer(); }} />
      )}
      {extracting && (
        <ExtractionDialog draft={draft} attachment={extracting} prepare={prepareImport} onCancel={() => setExtracting(null)}
          onInserted={(res) => { setExtracting(null); clearRecovery(userId, res.draft.note_id); reopened(res.draft); }} />
      )}
      {importing && (
        <ImportDialog draft={draft} projects={projects} prepare={prepareImport} onCancel={() => setImporting(false)}
          onInserted={(res) => { setImporting(false); clearRecovery(userId, res.draft.note_id); reopened(res.draft); }} />
      )}
      {submitting && (
        <SubmitDialog draft={draft} onExperimentsError={setExpError} onCancel={() => setSubmitting(false)}
          onDone={() => { setSubmitting(false); celebrate("[보고서 제출]을 완료했어요 !"); void reloadDraft(); }} />
      )}
      {error && <p role="alert">{error}</p>}
      </div>
      {deleting && <ConfirmDialog title="작성중인 보고서를 삭제할까요?" confirmLabel="삭제" onConfirm={confirmDiscard} onClose={() => setDeleting(false)} />}
    </article>
  );
}

/** 제출·반려·확정 상태의 카드. 제출본은 직접 수정하지 않고, 반려 후 다시 작성·정정으로 새 작업 초안을 연다. */
function LockedCard({ draft, onReopen }: { draft: Draft; onReopen: (d: Draft) => void }) {
  const [amending, setAmending] = useState(false);
  const [error, setError] = useState("");
  const n = draft.latest_submitted_revision_no;

  const label =
    draft.workflow_state === "SUBMITTED" ? `제출됨 · v${n} 검토 대기`
    : draft.workflow_state === "RETURNED" ? `반려됨 · v${n}`
    : `확정 v${draft.latest_finalized_revision_no}`;

  async function run(fn: () => Promise<{ draft: Draft }>) {
    setError("");

    try {
      onReopen((await fn()).draft);
    } catch (e) {
      setError(showError(e));
    }
  }

  return (
    <article aria-label={`보고서 ${draft.display_number}`} className="note-card locked">
      <PageHead title={draft.title.trim() || "제목 없음"} crumb={<><a href="#/daily">내 보고서</a> / {draft.display_number}</>} sub={<Facts items={[["이름", draft.name], ["옛 프로젝트", draft.project_code && `${draft.project_code} · ${draft.project_name}`]]} />} meta={
        <>
          <span role="status" className={`badge ${draft.workflow_state === "FINALIZED" ? "ok" : draft.workflow_state === "RETURNED" ? "warn" : "info"}`}>{label}</span>
        </>
      }>
        <a href="#/daily" className="button">목록으로</a>
        <a href={`#/notes/${draft.note_id}`} className="button">보고서 보기</a>
        {draft.workflow_state === "RETURNED" && <LoadingButton className="primary" onClick={() => run(() => resumeReturned(draft.note_id))}>다시 작성</LoadingButton>}
        {draft.workflow_state === "FINALIZED" && draft.latest_finalized_revision_id && <button className="primary" onClick={() => setAmending(true)}>정정</button>}
      </PageHead>
      <div className="panel">
        <p><strong>{draft.title}</strong> — {draft.result_summary}</p>
        {error && <p role="alert">{error}</p>}
      </div>
      {amending && (
        <ConfirmDialog title="확정된 보고서를 정정할까요?" detail="새 개정본으로 고쳐요." tone="primary" confirmLabel="정정 시작" reason={{ label: "정정 사유" }}
          onConfirm={(reason) => run(() => startAmendment(draft.note_id, draft.latest_finalized_revision_id!, reason))} onClose={() => setAmending(false)} />
      )}
    </article>
  );
}
