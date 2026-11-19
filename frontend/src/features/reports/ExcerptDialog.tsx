import { useEffect, useRef, useState } from "react";
import { ApiError } from "../../api/client";
import { Draft, ExcerptPart, excerpt } from "../daily-notes/api";
import { Experiment, ExperimentSummary, getExperiment } from "../experiments/api";
import { ExperimentCombobox, expNo } from "../experiments/ExperimentCombobox";
import { useSubmitKey } from "../measurements/api";
import { showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";

const submittedOnly = (x: ExperimentSummary) => x.status === "SUBMITTED"; // A-85: 초안 실험은 넣을 수 없다(서버도 422)

const FOCUSABLE = "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])";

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
  const box = useRef<HTMLDivElement>(null);
  const submit = useSubmitKey();

  useEffect(() => { box.current?.querySelector<HTMLElement>("input")?.focus(); }, []);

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

  function onKeyDown(e: React.KeyboardEvent) {
    // 콤보박스 제안 목록이 열려 있으면 Esc는 그 목록만 닫는다
    const listOpen = e.target instanceof HTMLElement && e.target.getAttribute("aria-expanded") === "true";

    if (e.key === "Escape" && !listOpen) return props.onCancel();

    if (e.key !== "Tab") return;
    const items = [...box.current!.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const [first, last] = [items[0], items[items.length - 1]];

    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  return (
    <div ref={box} role="dialog" aria-label="실험 내용 발췌" aria-modal="true" className="dialog" onKeyDown={onKeyDown}>
      <small className="caption">제출한 실험만 넣을 수 있습니다.</small>
      <ExperimentCombobox label="실험 검색" accept={submittedOnly} onPick={pick} />
      {exp && (
        <>
          <fieldset>
            <legend>{expNo(exp)} · 본문에 넣을 부분</legend>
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
          {needsRuns && (
            <fieldset>
              <legend>행 고르기</legend>
              <button type="button" onClick={() => setRuns(new Set(exp.runs.map((r) => r.id)))}>전체 선택</button>
              {exp.runs.map((r) => (
                <label key={r.id} style={{ display: "flex", alignItems: "center", gap: 6, minHeight: 44 }}>
                  <input type="checkbox" checked={runs.has(r.id)} onChange={() => setRuns(toggle(runs, r.id))} /> {runLabel(exp, r)}
                </label>
              ))}
            </fieldset>
          )}
        </>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <LoadingButton className="primary" onClick={insert} busy={busy} disabled={!exp || (needsRuns && runs.size === 0)}>{parts.size === 0 ? "목록에만 넣기" : "본문에 넣기"}</LoadingButton>
        <button onClick={props.onCancel} disabled={busy}>취소</button>
      </div>
      {conflict && <p role="alert">다른 창에서 먼저 고쳤습니다. <button onClick={props.onReload}>다시 불러오기</button></p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
