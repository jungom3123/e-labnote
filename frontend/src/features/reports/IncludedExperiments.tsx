import { useState } from "react";
import type { Draft, ExcerptPart, IncludedExperiment } from "../daily-notes/api";
import { Hint } from "../nav/Hint";
import { expNo } from "../experiments/ExperimentCombobox";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { seoulMinute } from "../dates/seoul";

const SHORT: Record<ExcerptPart, string> = { purpose: "목적", method: "방법", formulations: "배합", results: "결과", conclusion: "결론", attachments: "첨부" };

// 플라스크(듀오톤: 액체는 옅게, 윤곽은 진하게)
const EXPERIMENT_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
    <path d="M5.2 15h9.6l1.7 3a2 2 0 0 1-1.8 3H5.3a2 2 0 0 1-1.8-3z" opacity=".35" />
    <path d="M7 3h6M8 3v6l-4.5 9a2 2 0 0 0 1.8 3h9.4a2 2 0 0 0 1.8-3L12 9V3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);


const record = (e: IncludedExperiment["excerpts"][number]) =>
  [seoulMinute(e.at).slice(5), e.parts.map((p) => SHORT[p]).join("·") || "목록만", e.run_nos?.map((n) => `No.${n}`).join(", ")].filter(Boolean).join(" ");

/**
 * 포함한 실험 영역: 미선택 / 실험 있음 / 명시적 없음(규칙 4). 본문에 멘션한 실험이 곧 포함한 실험이다(A-219):
 * 고르는 버튼 대신 본문에 실험 주소를 붙여 넣는다. 실험마다 `발췌`로 내용을 본문에 넣고(D-90),
 * 멘션 없이 발췌로만 남은 실험만 `빼기`로 뺀다(멘션한 실험은 본문의 칩을 지우면 빠진다).
 */
export function IncludedExperiments(props: {
  draft: Draft;
  mentioned: Set<string>;
  noExperiments: boolean;
  error: string;
  disabled: boolean;
  onNoExperiments: (v: boolean) => void;
  onExcerpt: (experimentId: string) => void;
  onRemove: (experimentId: string) => void;
}) {
  const [confirming, setConfirming] = useState<{ id: string; label: string } | null>(null);
  const list = props.draft.experiments;

  const status = list.length > 0 ? `실험 ${list.length}개` : props.noExperiments ? "실험 없음" : "실험을 아직 고르지 않았어요";

  return (
    <section aria-label="포함한 실험" className="included">
      <div className="included-field">
      <span className="field-label">실험</span>
      {/* 아직 실험이 없으면 넣을 자리가 보이는 점선 칸 + 글자 버튼(A-205). 넣으면 목록 줄로 바뀐다 */}
      {list.length === 0 ? (
        <div className="dropzone included-empty">
          <span className="included-icon" aria-hidden="true">{EXPERIMENT_ICON}</span>
          <span>{status}</span>
          <Hint kind="help" text="본문에 실험 주소를 붙여 넣으면 여기에 들어와요." />
        </div>
      ) : (
      <div className="included-row">
        {list.map((x) => (
          <span key={x.id}>{expNo(x)} {x.title}{" "}
            <button type="button" className="text small" aria-label={`${expNo(x)} 발췌`} onClick={() => props.onExcerpt(x.id)} disabled={props.disabled}>발췌</button>
            {!props.mentioned.has(x.id) && (
              <button type="button" className="text small" aria-label={`${expNo(x)} 빼기`} onClick={() => setConfirming({ id: x.id, label: expNo(x) })} disabled={props.disabled}>빼기</button>
            )}
          </span>
        ))}
      </div>
      )}
      {list.length === 0 && (
        <label className="check-label">
          <input type="checkbox" checked={props.noExperiments} onChange={(e) => props.onNoExperiments(e.target.checked)} /> 실험 없음
        </label>
      )}
      </div>
      {list.map((x) => (
        <div key={x.id}>
          {x.excerpts.map((e) => <small key={e.at} className="caption">발췌 {record(e)}</small>)}
        </div>
      ))}
      {props.draft.legacy_formulation && <small className="caption">이전 대표 배합: {props.draft.legacy_formulation.code} v{props.draft.legacy_formulation.version_no}</small>}
      {props.error && <p role="alert">{props.error}</p>}
      {confirming && (
        <ConfirmDialog title={`${confirming.label} 실험을 목록에서 뺄까요?`} detail="목록에서만 빠져요. 본문에 넣은 내용과 첨부는 남아요." confirmLabel="빼기"
          onConfirm={() => props.onRemove(confirming.id)} onClose={() => setConfirming(null)} />
      )}
    </section>
  );
}
