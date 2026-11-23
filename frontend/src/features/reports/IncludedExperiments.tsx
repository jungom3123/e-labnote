import { useState } from "react";
import type { Draft, ExcerptPart, IncludedExperiment } from "../daily-notes/api";
import { IconButton } from "../nav/IconButton";
import { expNo } from "../experiments/ExperimentCombobox";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { seoulMinute } from "../dates/seoul";

const SHORT: Record<ExcerptPart, string> = { purpose: "목적", method: "방법", formulations: "배합", results: "결과", conclusion: "결론", attachments: "첨부" };

// 플라스크 + 더하기(듀오톤: 액체는 옅게, 윤곽은 진하게)
const ADD_EXPERIMENT_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
    <path d="M5.2 15h9.6l1.7 3a2 2 0 0 1-1.8 3H5.3a2 2 0 0 1-1.8-3z" opacity=".35" />
    <path d="M7 3h6M8 3v6l-4.5 9a2 2 0 0 0 1.8 3h9.4a2 2 0 0 0 1.8-3L12 9V3M19 2.5v5M16.5 5h5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);


const record = (e: IncludedExperiment["excerpts"][number]) =>
  [seoulMinute(e.at).slice(5), e.parts.map((p) => SHORT[p]).join("·") || "목록만", e.run_nos?.map((n) => `No.${n}`).join(", ")].filter(Boolean).join(" ");

/** 포함한 실험 영역: 미선택 / 실험 있음 / 명시적 없음(규칙 4). 실험을 빼도 본문에 넣은 내용과 첨부는 남는다. */
export function IncludedExperiments(props: {
  draft: Draft;
  noExperiments: boolean;
  error: string;
  disabled: boolean;
  onNoExperiments: (v: boolean) => void;
  onAdd: () => void;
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
          <span className="included-icon" aria-hidden="true">{ADD_EXPERIMENT_ICON}</span>
          <span>{status}</span>
          <button type="button" className="text" onClick={props.onAdd} disabled={props.disabled}>실험 불러오기</button>
        </div>
      ) : (
      <div className="included-row">
        <IconButton label="실험 불러오기" icon={ADD_EXPERIMENT_ICON} onClick={props.onAdd} disabled={props.disabled} />
        {list.map((x) => (
          <span key={x.id}>{expNo(x)} {x.title}{" "}
            <button type="button" className="text small" aria-label={`${expNo(x)} 빼기`} onClick={() => setConfirming({ id: x.id, label: expNo(x) })} disabled={props.disabled}>빼기</button>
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
