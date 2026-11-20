import { computePosition, flip, offset, shift } from "@floating-ui/dom";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { coachLastOrder, controlsCorner, radiusPx, spotlight, stepLabel, type Spot } from "./coach";

const alive = (el: HTMLElement) => el.isConnected && el.getClientRects().length > 0;

/**
 * 사용 방법: 화면 전체를 덮는 투명한 `<dialog>` 안 SVG 마스크로 대상 모양(둥근 사각형)만 남기고 어둡게 한다(D-47).
 * root는 돌 범위(사이드바·초점 칸)이고 이 순서대로 [data-coach]를 모은다. 대상 요소는 건드리지 않는다. 칸 배율(zoom) 밖에서 그리도록 호출하는 쪽이 document.body 포털로 둔다.
 */
export function CoachMarks({ root, onClose }: { root: HTMLElement[]; onClose: () => void }) {
  const tipId = useId();
  const maskId = `${tipId.replace(/:/g, "")}-mask`;
  const dlg = useRef<HTMLDialogElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  const [list] = useState(() => coachLastOrder(root.flatMap((r) => [...r.querySelectorAll<HTMLElement>("[data-coach]")]).filter(alive), (e) => e.hasAttribute("data-coach-last")));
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

  // 처음 그릴 때 설명 글이 (0,0)에 보이지 않게 레이아웃 단계에서 맞춘다
  useLayoutEffect(() => {
    const el = list[i];
    let raf = 0;

    if (!el) return dlg.current?.close();

    const place = () => {
      if (!root.every((r) => r.isConnected)) return dlg.current?.close(); // 탭이 숨겨지거나 화면이 바뀜

      if (!alive(el)) return step(1);

      const r = el.getBoundingClientRect();
      const scale = el.offsetWidth ? r.width / el.offsetWidth : 1; // 칸 배율(zoom)
      const s = spotlight(r, radiusPx(getComputedStyle(el).borderTopLeftRadius, r.width, scale), innerWidth, innerHeight);
      const ref = { getBoundingClientRect: () => ({ x: s.x, y: s.y, left: s.x, top: s.y, right: s.x + s.width, bottom: s.y + s.height, width: s.width, height: s.height }) };

      setSpot(s);
      void computePosition(ref, tip.current!, { strategy: "fixed", placement: "bottom", middleware: [offset(8), flip(), shift({ padding: 8, crossAxis: true })] })
        .then((p) => {
          const t = tip.current!;
          const c = controls.current!.getBoundingClientRect();

          t.style.left = `${p.x}px`;
          t.style.top = `${p.y}px`;
          t.style.visibility = "visible";
          // 구멍·설명 글을 가리면 조작 상자를 다른 모서리로 옮긴다(크기는 모서리와 무관)
          controls.current!.dataset.corner = controlsCorner([s, { x: p.x, y: p.y, width: t.offsetWidth, height: t.offsetHeight }], c, innerWidth, innerHeight);
        });
    };

    const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(place); };
    const r0 = el.getBoundingClientRect();

    if (r0.top < 0 || r0.left < 0 || r0.bottom > innerHeight || r0.right > innerWidth) el.scrollIntoView({ block: "center", inline: "nearest" }); // 이미 다 보이면 화면을 움직이지 않는다

    // SAFETY: 활성 요소가 있어도 버튼이 아닐 수 있으나 `disabled`는 버튼만 참이 되고 그 외에는 undefined라 같은 분기로 처리된다.
    const a = document.activeElement as HTMLButtonElement | null;

    if (!dlg.current!.contains(a) || a?.disabled) next.current?.focus(); // 비활성이 된 `이전`에서 포커스가 빠져나간 경우
    place();

    // 방향키는 문서에서 받는다(포커스가 창 밖·비활성 단추에 있어도 동작). 창이 모달이라 뒤 화면은 받지 않는다
    const key = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") step(1);
      else if (e.key === "ArrowLeft") step(-1);
    };

    const ro = new ResizeObserver(later); // 스크롤·창 크기 없이 배치만 바뀌는 경우(늦게 온 목록, 펼침)

    ro.observe(el);
    root.forEach((r) => ro.observe(r));
    document.addEventListener("scroll", later, true);
    document.addEventListener("keydown", key);
    addEventListener("resize", later);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("scroll", later, true);
      document.removeEventListener("keydown", key);
      removeEventListener("resize", later);
    };
  }, [i]);

  // 화면이 바뀌면 남은 칸 단계가 사라진 노드를 가리키므로 사이드바 단계에 있어도 닫는다
  useEffect(() => {
    const on = () => dlg.current?.close();

    addEventListener("hashchange", on);

    return () => removeEventListener("hashchange", on);
  }, []);

  const last = i === list.length - 1;

  return (
    <dialog
      ref={dlg}
      className="coach"
      aria-label="사용 방법"
      onClose={onClose}
      aria-describedby={tipId}
    >
      {spot && (
        <svg className="coach-shade" aria-hidden="true">
          <mask id={maskId}>
            <rect width="100%" height="100%" fill="white" />
            <rect className="coach-hole" x={spot.x} y={spot.y} width={spot.width} height={spot.height} rx={spot.rx} fill="black" />
          </mask>
          <rect width="100%" height="100%" style={{ fill: "var(--c-shade)" }} mask={`url(#${maskId})`} />
        </svg>
      )}
      <div ref={tip} id={tipId} className="coach-tip" aria-live="polite">{list[i]?.dataset.coach}</div>
      <div ref={controls} className="coach-controls" data-corner="br">
        <button type="button" className="text" onClick={() => dlg.current?.close()}>닫기</button>
        <span className="coach-count" aria-live="polite">{stepLabel(i, list.length)}</span>
        <button type="button" disabled={i === 0} onClick={() => step(-1)}>이전</button>
        <button type="button" ref={next} className="primary" onClick={() => step(1)}>{last ? "마침" : "다음"}</button>
      </div>
    </dialog>
  );
}
