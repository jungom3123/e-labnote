import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "../../api/client";
import { DocNode, toDoc } from "../body/doc";
import { RichBody } from "../body/RichBody";
import { ExtractionDialog } from "../extraction-preview/ExtractionDialog";
import { ImportDialog } from "../formulation-table/ImportDialog";
import { Project } from "../projects/api";
import { SubmitDialog } from "../reviews/SubmitDialog";
import { createNote, discardNote, Draft, DraftChanges, DraftResponse, getDraft, NumberState, resumeReturned, saveDraft, startAmendment } from "./api";
import { Card } from "./cardStore";
import { clearRecovery, loadRecovery, saveRecovery } from "./recoveryStore";
import { SaveQueue, SaveStatus } from "./saveQueue";

type Experiment = { id: string; code: string; title: string };

export type Form = {
  title: string;
  result_status: string;
  result_summary: string;
  body: DocNode;
  expState: NumberState;
  expId: string;
  expReason: string;
  formState: NumberState;
  formReason: string;
};

const STATUS_TEXT: Record<SaveStatus, string> = {
  clean: "저장됨", dirty: "미저장 변경 있음", saving: "저장 중", saved: "서버 저장 완료",
  failed: "저장 실패", conflict: "수정 충돌", auth: "다시 로그인 필요",
};

// 색만으로 구분하지 않는다: 배지 글자가 상태를 말하고 색은 보조
const STATUS_BADGE: Record<SaveStatus, string> = {
  clean: "", dirty: "warn", saving: "info", saved: "ok", failed: "danger", conflict: "danger", auth: "danger",
};

const RESULT_STATUS: [string, string][] = [["", "선택 안 함"], ["IN_PROGRESS", "진행 중"], ["WAITING", "결과 대기"], ["DONE", "완료"], ["STOPPED", "중단"]];
const NONE_REASON: [string, string][] = [["NON_EXPERIMENT", "실험 아님"], ["ONE_OFF", "일회성 업무"], ["OTHER", "기타"]];

export function formOf(d: Draft): Form {
  return {
    title: d.title,
    result_status: d.result_status,
    result_summary: d.result_summary,
    body: toDoc(d.body_json),
    expState: d.primary_experiment_state,
    expId: d.primary_experiment?.id ?? "",
    expReason: d.experiment_none_reason ?? "NON_EXPERIMENT",
    formState: d.primary_formulation_state,
    formReason: d.formulation_none_reason ?? "NON_EXPERIMENT",
  };
}

export function changesOf(f: Form, d: Draft): DraftChanges {
  const changes: DraftChanges = {
    title: f.title,
    result_status: f.result_status,
    result_summary: f.result_summary,
    body_json: f.body,
    primary_experiment_state: f.expState,
    primary_experiment_id: f.expState === "LINKED" ? f.expId : null,
    experiment_none_reason: f.expState === "NONE" ? f.expReason : null,
  };

  // 배합 연결 선택 화면은 이후 작업. 이미 연결된 값은 그대로 둔다.
  if (!(f.formState === "LINKED" && d.primary_formulation_state === "LINKED")) {
    changes.primary_formulation_state = f.formState;
    changes.primary_formulation_version_id = null;
    changes.formulation_none_reason = f.formState === "NONE" ? f.formReason : null;
  }

  return changes;
}

const same = (a: Form, b: Form) => JSON.stringify(a) === JSON.stringify(b);

export function NoteCard(props: {
  card: Card;
  userId: string;
  workDate: string;
  projects: Project[];
  /** 이 사용자가 노트를 만들 수 있는 프로젝트(없으면 전부 표시, 서버가 다시 검사한다) */
  writable?: Set<string>;
  onCreated: (d: Draft) => void;
  onHide: () => void;
  onVoided: () => void;
  onStatus: (s: SaveStatus) => void;
  register: (save: (() => Promise<boolean>) | null) => void;
}) {
  const { card, workDate, projects, userId } = props;
  const [draft, setDraft] = useState<Draft | null>(card.draft);
  const [form, setForm] = useState<Form | null>(card.draft ? formOf(card.draft) : null);
  const [status, setStatusState] = useState<SaveStatus>("clean");
  const [error, setError] = useState("");
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [discarding, setDiscarding] = useState(false);
  const [reason, setReason] = useState("");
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
    props.onStatus(s);
    const d = draftRef.current;

    if (s === "saved" && d) clearRecovery(userId, d.note_id);
  }

  function attach(d: Draft) {
    draftRef.current = d;
    setDraft(d);
    queue.current?.dispose();
    queue.current = new SaveQueue<Form, DraftResponse>({
      getForm: () => formRef.current!,
      send: (f, key) => saveDraft(draftRef.current!, changesOf(f, draftRef.current!), key),
      onSaved: (res) => {
        draftRef.current = res.draft; // 다음 저장은 새 ETag로
        setDraft(res.draft);
      },
      onStatus: setStatus,
    });
    props.register(() => queue.current!.flush());
  }

  useEffect(() => {
    if (card.draft) {
      attach(card.draft);
      const rec = loadRecovery<Form>(userId, card.draft.note_id);

      if (rec && !same(rec.form, formOf(card.draft))) setRecovery(rec.form);
    }

    return () => {
      queue.current?.dispose();
      props.register(null);
    };
  }, []);

  useEffect(() => {
    if (draft) api.get<Experiment[]>(`/experiments?project_id=${draft.project_id}`).then(setExperiments, () => setExperiments([]));
  }, [draft?.project_id]);

  async function create(projectId: string) {
    setError("");

    try {
      const res = await createNote(projectId, workDate, card.createKey);
      formRef.current = formOf(res.draft);
      setForm(formRef.current);
      attach(res.draft);
      props.onCreated(res.draft);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }

  function edit(patch: Partial<Form>) {
    const next = { ...formRef.current!, ...patch };
    formRef.current = next; // 저장 대기열이 최신 입력을 즉시 보도록
    setForm(next);

    if (draftRef.current) saveRecovery(userId, draftRef.current.note_id, next, draftRef.current.draft_version);
    queue.current?.touch();
  }

  async function reloadFromServer() {
    const d = draftRef.current!;
    const res = await api.get<DraftResponse>(`/notes/${d.note_id}/draft`);
    // 내 입력은 탭 복구 내용으로 남겨 두고 서버 최신본으로 다시 연다
    saveRecovery(userId, d.note_id, formRef.current!, d.draft_version);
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
    if (draftRef.current) clearRecovery(userId, draftRef.current.note_id);
    setRecovery(null);
  }

  async function confirmDiscard() {
    if (!draft) return;

    try {
      await discardNote(draft.note_id, reason);
      clearRecovery(userId, draft.note_id);
      props.onVoided();
    } catch (e) {
      setError(e instanceof ApiError ? Object.values(e.fields ?? {}).join(" ") || e.message : String(e));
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
    const res = await getDraft(draftRef.current!.note_id);
    reopened(res.draft);
  }

  function reopened(d: Draft) {
    draftRef.current = d;
    setDraft(d);
    formRef.current = formOf(d);
    setForm(formRef.current);
    setStatusState("clean");
  }

  if (!draft || !form) {
    return (
      <article aria-label="새 노트" className="note-card">
        <p>프로젝트를 선택하면 초안이 만들어집니다.</p>
        <label>
          프로젝트
          <select defaultValue="" onChange={(e) => e.target.value && create(e.target.value)}>
            <option value="">선택</option>
            {projects.filter((p) => p.status === "ACTIVE" && (!props.writable || props.writable.has(p.id))).map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
          </select>
        </label>
        <button onClick={props.onHide}>닫기</button>
        {error && <p role="alert">{error}</p>}
      </article>
    );
  }

  if (draft.workflow_state !== "DRAFT") {
    return <LockedCard draft={draft} onReopen={reopened} onHide={props.onHide} />;
  }

  const ime = {
    onCompositionStart: () => queue.current?.setComposing(true),
    onCompositionEnd: () => queue.current?.setComposing(false),
  };

  return (
    <article
      aria-label={`${draft.display_number} ${draft.project_code}`}
      className="note-card"
      onBlur={(e) => {
        // 카드 밖으로 포커스가 나가면 즉시 저장 시도
        if (status === "dirty" && !(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) void queue.current?.flush();
      }}
    >
      <header>
        <strong className="number">{draft.display_number}</strong>
        <span className="project">{draft.project_code} · {draft.project_name}</span>
        <span role="status" className={`badge ${STATUS_BADGE[status]}`}>{STATUS_TEXT[status]}</span>
      </header>
      {draft.latest_finalized_revision_no && (
        <p className="notice info">정정 작성 중 · 기존 v{draft.latest_finalized_revision_no} 확정</p>
      )}
      {recovery && (
        <div role="region" aria-label="복구 안내" className="notice warn">
          서버에 저장되지 않은 입력이 이 탭에 남아 있습니다(백업 아님).{" "}
          <button onClick={applyRecovery}>복구</button> <button onClick={dropRecovery}>버리기</button>
        </div>
      )}
      {status === "conflict" && (
        <div role="region" aria-label="충돌 안내" className="notice danger">
          다른 곳에서 먼저 저장했습니다. 내 입력은 지우지 않았습니다.{" "}
          <button onClick={reloadFromServer}>서버 최신본 열기(내 입력은 복구 안내로 보관)</button>
        </div>
      )}
      <label>제목 <input value={form.title} maxLength={300} onChange={(e) => edit({ title: e.target.value })} {...ime} style={wide} /></label>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <label>
          실험번호
          <select value={form.expState} onChange={(e) => /* SAFETY: 선택지는 NumberState 값으로만 만든다. */ edit({ expState: e.target.value as NumberState })}>
            <option value="UNSET">아직 선택하지 않음</option>
            <option value="LINKED">연결</option>
            <option value="NONE">없음</option>
          </select>
        </label>
        {form.expState === "LINKED" && (
          <label>
            실험
            <select value={form.expId} onChange={(e) => edit({ expId: e.target.value })}>
              <option value="">선택</option>
              {experiments.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.title}</option>)}
            </select>
          </label>
        )}
        {form.expState === "NONE" && (
          <label>
            실험 없음 사유
            <select value={form.expReason} onChange={(e) => edit({ expReason: e.target.value })}>
              {NONE_REASON.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        )}
        <label>
          배합번호
          <select value={form.formState} onChange={(e) => /* SAFETY: 선택지는 NumberState 값으로만 만든다. */ edit({ formState: e.target.value as NumberState })}>
            <option value="UNSET">아직 선택하지 않음</option>
            {form.formState === "LINKED" && <option value="LINKED">연결됨 ({draft.primary_formulation?.code})</option>}
            <option value="NONE">없음</option>
          </select>
        </label>
        {form.formState === "NONE" && (
          <label>
            배합 없음 사유
            <select value={form.formReason} onChange={(e) => edit({ formReason: e.target.value })}>
              {NONE_REASON.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        )}
        <label>
          결과 상태
          <select value={form.result_status} onChange={(e) => edit({ result_status: e.target.value })}>
            {RESULT_STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      </div>
      <label>결과 요약 <textarea value={form.result_summary} rows={2} onChange={(e) => edit({ result_summary: e.target.value })} {...ime} style={wide} /></label>
      <div>
        <span className="field-label">본문</span>
        <RichBody value={form.body} onChange={(body) => edit({ body })} onComposing={(c) => queue.current?.setComposing(c)} />
        <button type="button" onClick={() => setImporting(true)} disabled={status === "saving" || status === "conflict"}>배합표에서 불러오기</button>
      </div>
      {(draft.attachments ?? []).length > 0 && (
        <section aria-label="첨부">
          <span className="field-label">첨부</span>
          {draft.attachments!.map((a) => (
            <div key={a.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span>{a.filename}{a.caption ? ` · ${a.caption}` : ""}</span>
              <button type="button" onClick={() => setExtracting(a)}>추출 결과 확인</button>
            </div>
          ))}
        </section>
      )}
      <footer>
        <button onClick={() => queue.current?.flush()} disabled={status === "saving" || status === "conflict"}>저장</button>
        <button onClick={props.onHide}>닫기</button>
        <button className="danger" onClick={() => setDiscarding(true)}>폐기</button>
        <button onClick={openSubmit} disabled={status === "saving" || status === "conflict"} className="primary" style={{ marginLeft: "auto" }}>제출</button>
      </footer>
      {extracting && (
        <ExtractionDialog draft={draft} attachment={extracting} prepare={prepareImport} onCancel={() => setExtracting(null)}
          onInserted={(res) => { setExtracting(null); clearRecovery(userId, res.draft.note_id); reopened(res.draft); }} />
      )}
      {importing && (
        <ImportDialog draft={draft} projects={projects} prepare={prepareImport} onCancel={() => setImporting(false)}
          onInserted={(res) => { setImporting(false); clearRecovery(userId, res.draft.note_id); reopened(res.draft); }} />
      )}
      {submitting && (
        <SubmitDialog draft={draft} onCancel={() => setSubmitting(false)}
          onDone={() => { setSubmitting(false); void reloadDraft(); }} />
      )}
      {discarding && (
        <div>
          <label>폐기 사유 <input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <button className="danger" disabled={!reason.trim()} onClick={confirmDiscard}>폐기 확인</button>
          <button onClick={() => setDiscarding(false)}>취소</button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </article>
  );
}

/** 제출·반려·확정 상태의 카드. 제출본은 직접 수정하지 않고, 반려 후 다시 작성·정정으로 새 작업 초안을 연다. */
function LockedCard({ draft, onReopen, onHide }: { draft: Draft; onReopen: (d: Draft) => void; onHide: () => void }) {
  const [reason, setReason] = useState("");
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
      setError(e instanceof ApiError ? Object.values(e.fields ?? {}).join(" ") || e.message : String(e));
    }
  }

  return (
    <article aria-label={`${draft.display_number} ${draft.project_code}`} className="note-card locked">
      <header>
        <strong className="number">{draft.display_number}</strong>
        <span className="project">{draft.project_code} · {draft.project_name}</span>
        <span role="status" className={`badge ${draft.workflow_state === "FINALIZED" ? "ok" : draft.workflow_state === "RETURNED" ? "warn" : "info"}`}>{label}</span>
      </header>
      <p style={{ margin: 0 }}><strong>{draft.title}</strong> — {draft.result_summary}</p>
      {draft.workflow_state === "RETURNED" && <button onClick={() => run(() => resumeReturned(draft.note_id))}>다시 작성</button>}
      {draft.workflow_state === "FINALIZED" && draft.latest_finalized_revision_id && (
        <div>
          <label>정정 사유 <input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <button disabled={!reason.trim()} onClick={() => run(() => startAmendment(draft.note_id, draft.latest_finalized_revision_id!, reason))}>
            정정 시작
          </button>
        </div>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <a href={`#/notes/${draft.note_id}`}>기록 보기</a>
        <button onClick={onHide}>닫기</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </article>
  );
}

const wide = { display: "block", width: "100%" } as const;
