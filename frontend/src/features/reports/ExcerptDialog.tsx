import { useState } from "react";
import { ApiError } from "../../api/client";
import { Draft, ExcerptPart, excerpt } from "../daily-notes/api";
import { Experiment, ExperimentSummary, getExperiment } from "../experiments/api";
import { ExperimentCombobox, expNo } from "../experiments/ExperimentCombobox";
import { useSubmitKey } from "../measurements/api";
import { showError } from "../feedback/feedback";
import { Wizard, WizardStep } from "../feedback/Wizard";

const submittedOnly = (x: ExperimentSummary) => x.status === "SUBMITTED"; // A-85: 초안 실험은 넣을 수 없다(서버도 422)

const PREVIEW = 100;

type Option = { part: ExcerptPart; label: string; empty: boolean; preview?: string };

function optionsOf(x: Experiment): Option[] {
  const text = (part: ExcerptPart, label: string, v: string): Option => ({ part, label, empty: !v.trim(), preview: v.trim().slice(0, PREVIEW) });

  return [
    text("purpose", "목적", x.purpose),
    text("method", "방법 및 조건", x.method),
    { part: "formulations", label: "배합", empty: !x.runs.some((r) => Object.values(r.formulations).some(Boolean)) },
    { part: "results", label: "결과 표", empty: x.result_table.columns.length === 0 || x.runs.length === 0 },
    text("conclusion", "고찰 및 결론", x.conclusion),
    { part: "attachments", label: `첨부 ${x.attachments.length}개`, empty: x.attachments.length === 0 },
  ];
}

const runLabel = (x: Experiment, r: Experiment["runs"][number]) =>
  `No.${r.run_no} ${x.slots.map((s) => r.formulations[s.id]?.code).filter(Boolean).join(" / ")}`.trim();

/**
 * 실험 내용 발췌 창(A-71·A-83·A-85): 제출된 실험을 고르고 체크한 부분을 본문에 사본으로 넣는다.
 * 체크가 하나도 없으면 포함한 실험 목록에만 넣는다. 넣은 뒤에는 평범한 본문이라 고칠 수 있다.
 */
export function ExcerptDialog(props: {
  prepare: () => Promise<Draft | null>; // 대기 중인 자동저장을 먼저 끝내고 최신 초안을 돌려준다
  cursor: number | null;
  onDone: (d: Draft) => void;
  onCancel: () => void;
  onReload: () => void;
}) {
  const [exp, setExp] = useState<Experiment | null>(null);
  const [parts, setParts] = useState<Set<ExcerptPart>>(new Set());
  const [runs, setRuns] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const submit = useSubmitKey();

  async function pick(x: ExperimentSummary | null) {
    setExp(null); setParts(new Set()); setError("");

    if (!x) return;

    try {
      const full = await getExperiment(x.id);
      setExp(full);
      setRuns(new Set(full.runs.map((r) => r.id)));
    } catch (e) {
      setError(showError(e));
    }
  }

  const toggle = <T,>(set: Set<T>, v: T) => {
  const next = new Set(set);

  if (!next.delete(v)) next.add(v);

  return next;
};

  const needsRuns = parts.has("formulations") || parts.has("results");

  async function insert() {
    if (!exp) return;
    setBusy(true); setError(""); setConflict(false);

    try {
      const d = await props.prepare();

      if (!d) return;
      const list = optionsOf(exp).map((o) => o.part).filter((p) => parts.has(p));
      const run_ids = needsRuns && runs.size < exp.runs.length ? [...runs] : null;
      const sig = JSON.stringify([d.draft_version, exp.id, list, run_ids, props.cursor]);
      const res = await excerpt(d.note_id, d.draft_version, { experiment_id: exp.id, parts: list, run_ids, insert_at: props.cursor }, submit.keyFor(sig));
      submit.done();
      props.onDone(res.draft);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setConflict(true);
      else setError(showError(e));
    } finally {
      setBusy(false);
    }
  }

  const parts_ = exp ? optionsOf(exp).filter((o) => parts.has(o.part)) : [];

  const steps: WizardStep[] = [
    { name: "실험 고르기", ready: !!exp, body: (
      <>
        <small className="caption">제출한 실험만 넣을 수 있습니다.</small>
        <ExperimentCombobox label="실험 검색" accept={submittedOnly} onPick={pick} />
        {exp && <p>{expNo(exp)} · {exp.title}</p>}
      </>
    ) },
    { name: "넣을 부분", ready: true, body: exp && (
      <fieldset>
        <legend>{expNo(exp)} · 본문에 넣을 부분 (고르지 않으면 목록에만 넣습니다)</legend>
        {optionsOf(exp).map((o) => (
          <div key={o.part}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44 }}>
              <input type="checkbox" checked={parts.has(o.part)} disabled={o.empty} onChange={() => setParts(toggle(parts, o.part))} />
              {o.label}{o.empty && " (내용 없음)"}
            </label>
            {o.preview && <small className="caption" style={{ display: "block" }}>{o.preview}{o.preview.length >= PREVIEW && "…"}</small>}
          </div>
        ))}
      </fieldset>
    ) },
    ...(needsRuns && exp ? [{ name: "행 고르기", ready: runs.size > 0, body: (
      <fieldset>
        <legend>행 고르기</legend>
        <button type="button" onClick={() => setRuns(new Set(exp.runs.map((r) => r.id)))}>전체 선택</button>
        {exp.runs.map((r) => (
          <label key={r.id} style={{ display: "flex", alignItems: "center", gap: 6, minHeight: 44 }}>
            <input type="checkbox" checked={runs.has(r.id)} onChange={() => setRuns(toggle(runs, r.id))} /> {runLabel(exp, r)}
          </label>
        ))}
      </fieldset>
    ) }] : []),
    { name: "확인", ready: !!exp, body: exp && (
      <>
        <p>{expNo(exp)} · {exp.title}</p>
        <p>{parts_.length ? `본문에 넣을 부분: ${parts_.map((o) => o.label).join(", ")}` : "본문에는 넣지 않고 포함한 실험 목록에만 넣습니다."}</p>
        {needsRuns && <p>행 {runs.size}개 / 전체 {exp.runs.length}개</p>}
      </>
    ) },
  ];

  return (
    <Wizard title="실험 내용 발췌" steps={steps} busy={busy} onCancel={props.onCancel} onFinish={insert} finishLabel={parts.size === 0 ? "목록에만 넣기" : "본문에 넣기"}
      footNote={<>
        {conflict && <p role="alert">다른 창에서 먼저 고쳤습니다. <button onClick={props.onReload}>다시 불러오기</button></p>}
        {error && <p role="alert">{error}</p>}
      </>} />
  );
}
