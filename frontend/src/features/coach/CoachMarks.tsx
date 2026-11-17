import { computePosition, flip, offset, shift } from "@floating-ui/dom";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { shade, spotlight, stepLabel, type Spot } from "./coach";

const alive = (el: HTMLElement) => el.isConnected && el.getClientRects().length > 0;

/**
 * 사용 방법: 화면 전체를 덮는 투명한 `<dialog>`의 배경 radial-gradient로 대상 둘레만 남기고 어둡게 한다(D-47).
 * 대상 요소는 건드리지 않는다. 칸 배율(zoom) 밖에서 그리도록 호출하는 쪽이 document.body 포털로 둔다.
 */
export function CoachMarks({ root, onClose }: { root: HTMLElement; onClose: () => void }) {
  const dlg = useRef<HTMLDialogElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [list] = useState(() => [...root.querySelectorAll<HTMLElement>("[data-coach]")].filter(alive));
  const [i, setI] = useState(0);
  const [spot, setSpot] = useState<Spot | null>(null);

  const step = (d: number) => {
    let j = i + d;

    while (list[j] && !alive(list[j])) j += d; // 진행 중 사라진 대상은 건너뛴다

    if (list[j]) setI(j);
    else if (d > 0) dlg.current?.close();
  };

  useLayoutEffect(() => {
    dlg.current!.showModal();
    next.current?.focus();
  }, []);

  useEffect(() => {
    const el = list[i];
    let raf = 0;

    if (!el) return dlg.current?.close();

    const place = () => {
      if (!root.isConnected) return dlg.current?.close(); // 탭이 숨겨지거나 화면이 바뀜

      if (!alive(el)) return step(1);

      const s = spotlight(el.getBoundingClientRect(), innerWidth, innerHeight);
      const ref = { getBoundingClientRect: () => ({ x: s.x - s.r, y: s.y - s.r, left: s.x - s.r, top: s.y - s.r, right: s.x + s.r, bottom: s.y + s.r, width: 2 * s.r, height: 2 * s.r }) };

      setSpot(s);
      void computePosition(ref, tip.current!, { strategy: "fixed", placement: "bottom", middleware: [offset(8), flip(), shift({ padding: 8 })] })
        .then((p) => { tip.current!.style.left = `${p.x}px`; tip.current!.style.top = `${p.y}px`; });
    };

    const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(place); };

    el.scrollIntoView({ block: "center", inline: "nearest" });
    place();
    document.addEventListener("scroll", later, true);
    addEventListener("resize", later);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("scroll", later, true);
      removeEventListener("resize", later);
    };
  }, [i]);

  const last = i === list.length - 1;

  return (
    <dialog
      ref={dlg}
      className="coach"
      aria-label="사용 방법"
      style={spot ? { background: shade(spot) } : undefined}
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") step(1);
        else if (e.key === "ArrowLeft") step(-1);
      }}
    >
      <div ref={tip} className="coach-tip" aria-live="polite">{list[i]?.dataset.coach}</div>
      <div className="coach-controls">
        <button type="button" className="text" onClick={() => dlg.current?.close()}>닫기</button>
        <span className="coach-count" aria-live="polite">{stepLabel(i, list.length)}</span>
        <button type="button" disabled={i === 0} onClick={() => step(-1)}>이전</button>
        <button type="button" ref={next} className="primary" onClick={() => step(1)}>{last ? "마침" : "다음"}</button>
      </div>
    </dialog>
  );
}
