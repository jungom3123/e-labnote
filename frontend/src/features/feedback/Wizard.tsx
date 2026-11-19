import { ReactNode, useEffect, useRef, useState } from "react";
import { LoadingButton } from "./LoadingButton";

export type WizardStep = { name: string; ready: boolean; body: ReactNode }; // ready=false면 다음(마지막이면 끝내기)을 누를 수 없다

/**
 * 단계별 모달 창(엑셀 마법사처럼). 부모가 열 때만 그려 넣고, 닫으면 onCancel로 부모가 걷어낸다.
 * 단계 목록은 렌더마다 바뀌어도 된다(건너뛰는 단계는 목록에서 뺀다).
 */
export function Wizard(props: {
  title: string;
  steps: WizardStep[];
  finishLabel: string;
  onFinish: () => void | Promise<void>;
  onCancel: () => void;
  busy?: boolean;
  footNote?: ReactNode; // 본문 아래·버튼 위의 오류·충돌 안내
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const downOnBackdrop = useRef(false); // 안에서 눌러 끌어 밖에서 놓는 것은 닫지 않는다
  const escOnList = useRef(false); // 콤보박스 제안 목록을 닫는 Esc는 창을 닫지 않는다
  const [i, setI] = useState(0);
  const last = props.steps.length - 1;
  const step = props.steps[Math.min(i, last)];

  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);

  useEffect(() => {
    const first = body.current?.querySelector<HTMLElement>("input:not([disabled]), select:not([disabled]), textarea:not([disabled])");

    (first ?? body.current)?.focus();
  }, [step.name]);

  return (
    <dialog ref={dialog} className="modal wizard" aria-label={props.title}
      onKeyDownCapture={(e) => { escOnList.current = e.key === "Escape" && e.target instanceof HTMLElement && e.target.getAttribute("aria-expanded") === "true"; }}
      onCancel={(e) => { if (escOnList.current || props.busy) e.preventDefault(); escOnList.current = false; }}
      // 보내는 중에 브라우저가 Esc 반복으로 강제로 닫으면 다시 연다: 닫힌 뒤 요청이 끝나 본문에 들어가면 취소한 줄 안다
      onClose={() => { if (props.busy) dialog.current?.showModal(); else props.onCancel(); }}
      onMouseDown={(e) => { downOnBackdrop.current = e.target === dialog.current; }}
      onClick={(e) => { if (downOnBackdrop.current && e.target === dialog.current && !props.busy) dialog.current?.close(); }}>
      <div className="wizard-head">
        <h2>{props.title}</h2>
        <small className="caption">{Math.min(i, last) + 1} / {props.steps.length} · {step.name}</small>
      </div>
      <div className="modal-body" ref={body} tabIndex={-1}>{step.body}</div>
      {props.footNote}
      <div className="modal-foot">
        <button type="button" className="wizard-cancel" onClick={() => dialog.current?.close()} disabled={props.busy}>취소</button>
        {i > 0 && <button type="button" onClick={() => setI(i - 1)} disabled={props.busy}>이전</button>}
        {i < last
          ? <button type="button" className="primary" disabled={!step.ready} onClick={() => setI(i + 1)}>다음</button>
          : <LoadingButton className="primary" busy={props.busy} disabled={!step.ready} onClick={props.onFinish}>{props.finishLabel}</LoadingButton>}
      </div>
    </dialog>
  );
}
