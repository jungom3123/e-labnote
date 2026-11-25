import { ReactNode, useEffect, useId, useRef } from "react";

/**
 * 입력 창(A-209): 제목(h2) + 부모가 준 양식. 부모가 열 때만 그리고, Esc·취소로 닫히면 onClose로 걷어낸다.
 * 양식의 버튼 줄은 `.modal-foot`에 두고, 왼쪽 `취소`는 `<FormDialogCancel />`로 둔다.
 */
export function FormDialog({ title, extra, onClose, children }: { title: string; extra?: ReactNode; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);

  // 안쪽 창(확인·인계)의 닫힘은 무시한다: React는 close를 부모 창 handler까지 전한다
  return (
    <dialog ref={dialog} className="modal form-dialog" aria-labelledby={id} onClose={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-body">
        <h2 id={id}>{title}{extra && <> {extra}</>}</h2>
        {children}
      </div>
    </dialog>
  );
}

/** 창을 닫는 취소 버튼(가장 가까운 dialog를 닫는다) */
export function FormDialogCancel() {
  return <button type="button" onClick={(e) => e.currentTarget.closest("dialog")?.close()}>취소</button>;
}
