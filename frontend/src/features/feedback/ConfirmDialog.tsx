import { ReactNode, useEffect, useId, useRef, useState } from "react";
import { LoadingButton } from "./LoadingButton";

/**
 * 확인 모달(질문 + 선택 사유 + 취소·확인). 부모가 열 때만 그리고, 닫히면 onClose로 걷어낸다.
 * 성공·실패 모두 끝나면 닫는다(오류는 onConfirm 안에서 화면이 보인다). `p`·`ul`·`tr` 안에 두지 않는다.
 */
export function ConfirmDialog(props: {
  title: string; // 한 줄 질문 = 창의 접근 가능한 이름
  detail?: ReactNode;
  confirmLabel: string;
  tone?: "danger" | "primary";
  reason?: { label: string; maxLength?: number }; // 있으면 필수 사유 칸
  onConfirm: (reason: string) => void | Promise<void>; // reason은 trim한 값
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const tone = props.tone ?? "danger";

  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);

  async function confirm() {
    setBusy(true);

    try {
      await props.onConfirm(reason.trim());
    } finally {
      dialog.current?.close(); // 닫아야 브라우저가 연 버튼으로 포커스를 돌린다
    }
  }

  return (
    <dialog ref={dialog} className="modal confirm" aria-labelledby={id}
      onCancel={(e) => { if (busy) e.preventDefault(); }}
      onClose={props.onClose}>
      <div className="modal-body">
        <p id={id}>{props.title}</p>
        {props.detail && <p className="caption">{props.detail}</p>}
        {props.reason && (
          <label>{props.reason.label} <input className="wide" value={reason} maxLength={props.reason.maxLength} onChange={(e) => setReason(e.target.value)} /></label>
        )}
      </div>
      <div className="modal-foot">
        <button type="button" disabled={busy} onClick={() => dialog.current?.close()}>취소</button>
        <LoadingButton className={tone === "danger" ? "danger primary" : "primary"} disabled={!!props.reason && !reason.trim()} onClick={confirm}>{props.confirmLabel}</LoadingButton>
      </div>
    </dialog>
  );
}
