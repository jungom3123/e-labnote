import { computePosition, flip, offset, shift } from "@floating-ui/dom";
import { useEffect, useId, useRef, useState } from "react";

/** 긴 설명 글을 물음표 버튼 뒤로 옮긴다(A-110). hover·키보드 포커스·터치로 보이고 Esc로 닫힌다. 설명이 붙는 컨트롤은 같은 id를 aria-describedby로 건다. */
export function Hint({ text, id }: { text: string; id?: string }) {
  const auto = useId();
  const tip = id ?? auto;
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open || !button.current || !box.current) return;

    const el = box.current;

    void computePosition(button.current, el, { strategy: "fixed", placement: "bottom", middleware: [offset(6), flip(), shift({ padding: 8 })] })
      .then((p) => { el.style.left = `${p.x}px`; el.style.top = `${p.y}px`; });
  }, [open]);

  return (
    <>
      <button
        ref={button} type="button" className="hint" aria-label="설명" aria-describedby={tip}
        onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onKeyDown={(e) => { if (open && e.key === "Escape") { e.stopPropagation(); setOpen(false); } }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7" /><path d="M12 17h.01" />
        </svg>
      </button>
      <span ref={box} role="tooltip" id={tip} className="tooltip hint-tip" hidden={!open}>{text}</span>
    </>
  );
}
