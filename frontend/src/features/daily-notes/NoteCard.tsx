import { useEffect, useRef, useState } from "react";
import { api, ApiError, newRequestKey } from "../../api/client";
import { Project } from "../projects/api";
import { createNote, discardNote, Draft, NumberState, saveDraft } from "./api";
import { Card } from "./cardStore";

type Experiment = { id: string; code: string; title: string };
type Form = {
  title: string;
  result_status: string;
  result_summary: string;
  body: string;
  expState: NumberState;
  expId: string;
  expReason: string;
  formState: NumberState;
  formReason: string;
};
export type SaveStatus = "clean" | "dirty" | "saving" | "saved" | "failed" | "conflict" | "auth";

const STATUS_TEXT: Record<SaveStatus, string> = {
  clean: "저장됨", dirty: "미저장 변경 있음", saving: "저장 중", saved: "서버 저장 완료",
  failed: "저장 실패", conflict: "수정 충돌", auth: "다시 로그인 필요",
};
const RESULT_STATUS: [string, string][] = [["", "선택 안 함"], ["IN_PROGRESS", "진행 중"], ["WAITING", "결과 대기"], ["DONE", "완료"], ["STOPPED", "중단"]];
const NONE_REASON: [string, string][] = [["NON_EXPERIMENT", "실험 아님"], ["ONE_OFF", "일회성 업무"], ["OTHER", "기타"]];

export function formOf(d: Draft): Form {
  return {
    title: d.title,
    result_status: d.result_status,
    result_summary: d.result_summary,
    body: (d.body_json.blocks ?? []).map((b) => b.text).join("\n"),
    expState: d.primary_experiment_state,
    expId: d.primary_experiment?.id ?? "",
    expReason: d.experiment_none_reason ?? "NON_EXPERIMENT",
    formState: d.primary_formulation_state === "LINKED" ? "LINKED" : d.primary_formulation_state,
    formReason: d.formulation_none_reason ?? "NON_EXPERIMENT",
  };
}

export function changesOf(f: Form, d: Draft) {
  const changes: Record<string, unknown> = {
    title: f.title,
    result_status: f.result_status,
    result_summary: f.result_summary,
    body_json: { blocks: f.body.split("\n").map((text) => ({ type: "paragraph", text })) },
    primary_experiment_state: f.expState,
    primary_experiment_id: f.expState === "LINKED" ? f.expId : null,
    experiment_none_reason: f.expState === "NONE" ? f.expReason : null,
  };
  // 배합 연결 화면은 자료실 선택 UI가 필요해 이후 작업에서 추가한다. 연결된 값은 그대로 둔다.
  if (!(f.formState === "LINKED" && d.primary_formulation_state === "LINKED")) {
    Object.assign(changes, {
      primary_formulation_state: f.formState,
      primary_formulation_version_id: null,
      formulation_none_reason: f.formState === "NONE" ? f.formReason : null,
    });
  }
  return changes;
}

export function NoteCard(props: {
  card: Card;
  workDate: string;
  projects: Project[];
  onCreated: (d: Draft) => void;
  onHide: () => void;
  onVoided: () => void;
  register: (save: (() => Promise<boolean>) | null) => void;
}) {
  const { card, workDate, projects } = props;
  const [draft, setDraft] = useState<Draft | null>(card.draft);
  const [form, setForm] = useState<Form | null>(card.draft ? formOf(card.draft) : null);
  const [status, setStatus] = useState<SaveStatus>("clean");
  const [error, setError] = useState("");
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [discarding, setDiscarding] = useState(false);
  const [reason, setReason] = useState("");
  const saveKey = useRef<string | null>(null);
  const formRef = useRef(form);
  formRef.current = form;
  const draftRef = useRef(draft);
  draftRef.current = draft;

  useEffect(() => {
    if (draft) api.get<Experiment[]>(`/experiments?project_id=${draft.project_id}`).then(setExperiments, () => setExperiments([]));
  }, [draft?.project_id]);

  async function create(projectId: string) {
    setError("");
    try {
      const res = await createNote(projectId, workDate, card.createKey);
      setDraft(res.draft);
      setForm(formOf(res.draft));
      props.onCreated(res.draft);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }

  async function save(): Promise<boolean> {
    const d = draftRef.current;
    const f = formRef.current;
    if (!d || !f) return true;
    setStatus("saving");
    setError("");
    const sent = f;
    saveKey.current ??= newRequestKey(); // 응답 유실 재시도는 같은 키
    try {
      const res = await saveDraft(d, changesOf(sent, d), saveKey.current);
      saveKey.current = null;
      setDraft(res.draft);
      // 저장하는 동안 새 입력이 있었으면 완료로 덮지 않는다
      setStatus(formRef.current === sent ? "saved" : "dirty");
      return true;
    } catch (e) {
      const err = e as ApiError;
      if (err.code === "DRAFT_ETAG_MISMATCH") setStatus("conflict");
      else if (err.code === "AUTHENTICATION_REQUIRED") setStatus("auth");
      else setStatus("failed");
      if (err.status && err.status < 500) saveKey.current = null;
      setError(err.message);
      return false;
    }
  }

  useEffect(() => {
    if (!draft) return;
    props.register(save);
    return () => props.register(null);
  }, [draft?.note_id]);

  function edit(patch: Partial<Form>) {
    setForm((f) => (f ? { ...f, ...patch } : f));
    setStatus("dirty");
  }

  async function confirmDiscard() {
    if (!draft) return;
    try {
      await discardNote(draft.note_id, reason);
      props.onVoided();
    } catch (e) {
      setError(e instanceof ApiError ? Object.values(e.fields ?? {}).join(" ") || e.message : String(e));
    }
  }

  if (!draft || !form) {
    return (
      <article aria-label="새 노트" style={cardStyle}>
        <p>프로젝트를 선택하면 초안이 만들어집니다.</p>
        <label>
          프로젝트
          <select defaultValue="" onChange={(e) => e.target.value && create(e.target.value)}>
            <option value="">선택</option>
            {projects.filter((p) => p.status === "ACTIVE").map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
          </select>
        </label>
        <button onClick={props.onHide}>닫기</button>
        {error && <p role="alert">{error}</p>}
      </article>
    );
  }

  return (
    <article aria-label={`${draft.display_number} ${draft.project_code}`} style={cardStyle}>
      <header style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
        <strong>{draft.display_number}</strong>
        <span>{draft.project_code} · {draft.project_name}</span>
        <span role="status" style={{ marginLeft: "auto" }}>{STATUS_TEXT[status]}</span>
      </header>
      <label>제목 <input value={form.title} maxLength={300} onChange={(e) => edit({ title: e.target.value })} style={wide} /></label>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <label>
          실험번호
          <select value={form.expState} onChange={(e) => edit({ expState: e.target.value as NumberState })}>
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
          <select value={form.formState} onChange={(e) => edit({ formState: e.target.value as NumberState })}>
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
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <label>
          결과 상태
          <select value={form.result_status} onChange={(e) => edit({ result_status: e.target.value })}>
            {RESULT_STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      </div>
      <label>결과 요약 <textarea value={form.result_summary} rows={2} onChange={(e) => edit({ result_summary: e.target.value })} style={wide} /></label>
      <label>본문 <textarea value={form.body} rows={4} onChange={(e) => edit({ body: e.target.value })} style={wide} /></label>
      <footer style={{ display: "flex", gap: 8 }}>
        <button onClick={save} disabled={status === "saving"}>저장</button>
        <button onClick={props.onHide}>닫기</button>
        <button onClick={() => setDiscarding(true)}>폐기</button>
      </footer>
      {discarding && (
        <div>
          <label>폐기 사유 <input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <button disabled={!reason.trim()} onClick={confirmDiscard}>폐기 확인</button>
          <button onClick={() => setDiscarding(false)}>취소</button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </article>
  );
}

const cardStyle = { border: "1px solid #ccc", borderRadius: 8, padding: 12, display: "grid", gap: 8 } as const;
const wide = { display: "block", width: "100%" } as const;
