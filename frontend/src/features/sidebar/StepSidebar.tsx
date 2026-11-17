import { useEffect, useId, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { createPortal } from "react-dom";
import { CoachMarks } from "../coach/CoachMarks";
import { LauncherIcon } from "../home/icons";
import { currentIndex, isDone } from "./steps";

type Item = { el: HTMLElement; name: string };

type Mode = "step" | "section";

const KEY = "eln:sidebar-collapsed";
const INPUTS = 'input:not([type="hidden"]):not(:disabled), textarea:not(:disabled), select:not(:disabled), [contenteditable="true"]';

// 접힘은 모든 화면·모든 칸이 같이 쓴다. 숨은 탭도 같은 값을 보게 모듈 저장소로 둔다
let folded = (() => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
})();

const subs = new Set<() => void>();

const subscribe = (f: () => void) => {
  subs.add(f);

  return () => { subs.delete(f); };
};

const toggle = () => {
  folded = !folded;

  try {
    localStorage.setItem(KEY, folded ? "1" : "0");
  } catch {
    // 저장하지 못해도 이번 화면에서는 접힌다
  }

  subs.forEach((f) => f());
};

const same = (a: Item[], b: Item[]) => a.length === b.length && a.every((x, i) => x.el === b[i].el && x.name === b[i].name);

/**
 * 입력 화면은 진행 단계(`data-step`), 입력 없는 화면은 구역 목차(`data-section`). 목록은 화면 DOM을 읽어 만든다.
 * 숨은 탭은 문서 밖 포털이라 관찰자가 일하지 않고, 다시 붙으면 IntersectionObserver가 알아서 다시 알려 준다.
 */
export function StepSidebar({ body }: { body: RefObject<HTMLElement> }) {
  const [items, setItems] = useState<Item[]>([]);
  const [mode, setMode] = useState<Mode>("section");
  const [done, setDone] = useState("");
  const [focused, setFocused] = useState<number | null>(null);
  const [spied, setSpied] = useState<number | null>(null);
  const pin = useRef<{ i: number; top: number } | null>(null); // 누른 구역: 화면 끝이라 선에 못 닿아도 화면이 더 움직이기 전까지 현재로 둔다
  const nav = useRef<HTMLElement>(null);
  const help = useRef<HTMLButtonElement>(null);
  const [tour, setTour] = useState<HTMLElement | null>(null); // 코치마크 범위 = 이 칸(.shell)
  const listId = useId();
  const fold = useSyncExternalStore(subscribe, () => folded);
  const current = currentIndex(focused, spied);

  useEffect(() => {
    const root = body.current!;
    let raf = 0;

    const read = () => {
      const steps = [...root.querySelectorAll<HTMLElement>("[data-step]")];
      const m: Mode = steps.length ? "step" : "section";
      const els = m === "step" ? steps : [...root.querySelectorAll<HTMLElement>("[data-section]")];
      const next = els.map((el) => ({ el, name: el.getAttribute(`data-${m}`) ?? "" }));

      setMode(m);
      setItems((prev) => (same(prev, next) ? prev : next));
      setDone(els.map((el) => (isDone([...el.querySelectorAll<HTMLInputElement>("[data-required]")].map((i) => i.value ?? i.textContent ?? "")) ? "1" : "0")).join(""));

      // 중첩이면 가장 안쪽(DOM에서 나중)
      const f = m === "step" ? els.reduce((r, el, i) => (el.contains(document.activeElement) ? i : r), -1) : -1;

      setFocused(f < 0 ? null : f);
    };

    // 입력마다·DOM이 바뀔 때마다 부르므로 한 프레임에 한 번만 읽는다(포커스 이동 중에는 activeElement가 비어 있어 다음 프레임에 읽는다)
    const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(read); };
    const mo = new MutationObserver(later);
    const events = ["input", "change", "reset", "focusin", "focusout"];

    mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-step", "data-section", "data-required", "value"] });
    events.forEach((e) => root.addEventListener(e, later));
    read();

    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
      events.forEach((e) => root.removeEventListener(e, later));
    };
  }, []);

  // 스크롤 추적: 보이는 영역 위쪽 40% 선을 지난 마지막 항목(선 위에 아무것도 없으면 첫 항목). 관찰자는 그 선을 넘나드는 때를 알려 주는 신호로만 쓴다
  useEffect(() => {
    pin.current = null;

    if (!items.length) return;

    const pick = () => {
      const line = innerHeight * 0.4;

      setSpied(Math.max(0, items.reduce((r, x, i) => (x.el.getBoundingClientRect().top <= line ? i : r), -1)));
    };

    const io = new IntersectionObserver(() => { if (pin.current === null) pick(); }, { rootMargin: "0px 0px -60% 0px" });

    // 누른 구역이 제자리에서 움직였으면(스크롤) 누름 고정을 푼다. 스크롤은 창이든 칸이든 캡처로 받는다
    const release = () => {
      const p = pin.current;
      const el = p && items[p.i]?.el;

      if (p && el?.isConnected && Math.abs(el.getBoundingClientRect().top - p.top) > 4) {
        pin.current = null;
        pick();
      }
    };

    items.forEach((x) => io.observe(x.el));
    document.addEventListener("scroll", release, true);

    return () => {
      io.disconnect();
      document.removeEventListener("scroll", release, true);
    };
  }, [items]);

  // 띠(가로 스크롤)일 때만 현재 항목이 띠 안에 보이게 한다. scrollIntoView는 화면 스크롤까지 끌어올리므로 띠만 직접 민다.
  // 현재 항목이 그대로여도 띠가 되거나(칸 폭) 접힘이 바뀌면 다시 맞춘다
  useEffect(() => {
    const n = nav.current!;

    const fit = () => {
      const cur = n.querySelector('[aria-current]');

      if (!cur || n.scrollWidth <= n.clientWidth) return;

      const [nr, cr] = [n.getBoundingClientRect(), cur.getBoundingClientRect()];
      const scale = nr.width / n.clientWidth; // 칸 배율(zoom)이 있으면 화면 px과 칸 안 px이 다르다

      const hr = help.current ? help.current.getBoundingClientRect().width : 0; // 오른쪽 끝에 붙박이인 사용 방법 버튼이 가리지 않게

      n.scrollLeft += (cr.left < nr.left ? cr.left - nr.left : Math.max(0, cr.right - (nr.right - hr))) / scale;
    };

    const ro = new ResizeObserver(fit);

    ro.observe(n);
    fit();

    return () => ro.disconnect();
  }, [current, fold]);

  const go = (i: number) => {
    const { el } = items[i];

    el.scrollIntoView({ block: "start" });

    if (mode === "section") {
      pin.current = { i, top: el.getBoundingClientRect().top };
      setSpied(i);
    }

    // 구역은 구역 자체에, 단계는 첫 입력(닫힌 <details>면 summary)에. 포커스가 안 받아지면 단계 요소 자체에
    const target = mode === "section" ? el : el.matches("details:not([open])") ? el.querySelector<HTMLElement>("summary") : el.matches(INPUTS) ? el : el.querySelector<HTMLElement>(INPUTS);

    target?.focus({ preventScroll: true });

    if (document.activeElement !== target || !target) {
      if (!el.hasAttribute("tabindex")) el.tabIndex = -1;

      el.focus({ preventScroll: true });
    }
  };

  const List = mode === "step" ? "ol" : "ul";

  return (
    <nav ref={nav} className="step-sidebar" aria-label={mode === "step" ? "진행 순서" : "이 화면의 구역"} data-coach={mode === "step" ? "이 화면의 진행 순서입니다. 누르면 그 자리로 갑니다." : "이 화면의 구역 목차입니다. 누르면 그 자리로 갑니다."} data-folded={fold ? "" : undefined}>
      <button type="button" className="sidebar-toggle" aria-expanded={!fold} aria-controls={items.length ? listId : undefined} aria-label={fold ? "사이드바 펴기" : "사이드바 접기"} onClick={toggle}>
        <LauncherIcon id="sidebar" />
      </button>
      {items.length > 0 && (
        <List id={listId} className="step-list">
          {items.map((x, i) => {
            const ok = mode === "step" && done[i] === "1";

            return (
              <li key={i}>
                <button type="button" className="step-item" aria-current={i === current ? (mode === "step" ? "step" : "true") : undefined} onClick={() => go(i)}>
                  <span className={`step-mark${ok ? " done" : ""}`} aria-hidden="true">
                    {mode === "section" ? null : ok ? <LauncherIcon id="check" /> : i + 1}
                  </span>
                  <span className="step-name">{x.name}</span>
                  {ok && <span className="sr-only"> 완료</span>}
                </button>
              </li>
            );
          })}
        </List>
      )}
      <button ref={help} type="button" className="coach-start" aria-haspopup="dialog" onClick={() => setTour(nav.current!.closest<HTMLElement>(".shell"))}>
        <LauncherIcon id="help" />
        <span className="coach-label">사용 방법</span>
      </button>
      {tour && createPortal(<CoachMarks root={tour} onClose={() => { setTour(null); (help.current?.isConnected ? help.current : document.querySelector<HTMLElement>(".coach-start"))?.focus(); }} />, document.body)}
    </nav>
  );
}
