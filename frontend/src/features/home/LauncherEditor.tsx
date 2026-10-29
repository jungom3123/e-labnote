import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { ApiError } from "../../api/client";
import { LauncherIcon } from "./icons";
import { DEFAULT_LAYOUT, LAUNCHER, visibleItems, type Layout, type LauncherId } from "./registry";

type Props = { layout: Layout; can: (a: string) => boolean; onSave: (l: Layout) => Promise<Layout>; onExit: (message: string) => void };

const label = (id: LauncherId) => LAUNCHER.find((i) => i.id === id)!.label;

/** 보이는 항목 사이에서 id를 보이는 순서 to번째로 옮긴다. 권한 때문에 안 보이는 항목은 order 안 제자리에 둔다. */
function moveTo(order: LauncherId[], shown: LauncherId[], id: LauncherId, to: number): LauncherId[] {
  const next = shown.filter((x) => x !== id);
  let k = 0;

  next.splice(to, 0, id);

  return order.map((x) => (shown.includes(x) ? next[k++] : x));
}

/**
 * 홈 그리드 편집 모드(A-45). 끌기(마우스·터치, Pointer Events), 눌러 집고 놓을 자리 누르기, 키보드(Space 집기·화살표·Space 놓기)로
 * 순서를 바꾸고 [완료]로 저장한다. 타일은 이동하지 않는다. 숨김은 없으므로 저장은 항상 hidden: [].
 */
export function LauncherEditor({ layout, can, onSave, onExit }: Props) {
  // 이 번들이 모르는 ID(오래된 탭 등)는 그리지도 저장하지도 않는다(서버는 PUT에서 알 수 없는 ID를 거부한다)
  const [order, setOrder] = useState(() => layout.order.filter((id) => LAUNCHER.some((i) => i.id === id)));
  const [picked, setPicked] = useState<{ id: LauncherId; origin: LauncherId[] } | null>(null);
  const [lift, setLift] = useState<{ id: LauncherId; x: number; y: number } | null>(null);
  const [moved, setMoved] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const current = useRef(order); // 창에 단 끌기 처리기가 다시 그리기 전에도 최신 순서를 읽게 한다
  const dragged = useRef(false); // 끌기 끝에 따라오는 click은 집기로 치지 않는다
  const stopDrag = useRef<() => void>();
  const spots = useRef(new Map<string, { x: number; y: number }>());

  const shownOf = (o: LauncherId[]) => visibleItems({ order: o, hidden: [] }, false, can).map((i) => i.id);
  const update = (next: LauncherId[]) => { current.current = next; setOrder(next); setError(""); };

  function place(id: LauncherId, to: number) {
    const next = moveTo(current.current, shownOf(current.current), id, to);

    update(next);
    setMoved(`${label(id)}을(를) ${to + 1}번째로 옮겼습니다`);
  }

  useEffect(() => {
    list.current?.querySelector("button")?.focus();

    return () => stopDrag.current?.();
  }, []);

  useEffect(() => {
    // 들고 있으면 집은 자리로 되돌리고, 아니면 버리고 나간다. 저장 중에는 무시
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || busy) return;

      if (!picked) return onExit("");

      update(picked.origin);
      setPicked(null);
    };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  });

  // 다른 타일이 비켜서는 움직임(FLIP). 움직임 줄이기 설정이면 자리만 바로 바뀐다
  useLayoutEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

    for (const li of list.current?.querySelectorAll<HTMLElement>(":scope > li") ?? []) {
      const id = li.dataset.id!;
      const was = spots.current.get(id);
      const now = { x: li.offsetLeft, y: li.offsetTop };

      spots.current.set(id, now);

      if (still || !was || id === lift?.id || (was.x === now.x && was.y === now.y)) continue;

      li.animate([{ transform: `translate(${was.x - now.x}px, ${was.y - now.y}px)` }, { transform: "none" }], { duration: 150, easing: "ease-out" });
    }
  }, [order]);

  function down(e: ReactPointerEvent<HTMLButtonElement>, id: LauncherId) {
    dragged.current = false;

    if (busy || e.button !== 0 || !list.current) return;

    const ul = list.current;
    // 그리드 칸 자리는 끌기 동안 그대로이고 내용만 바뀌므로 시작할 때 한 번 잰다(ul 기준)
    const slots = Array.from(ul.querySelectorAll<HTMLElement>(":scope > li"), (li) => ({ x: li.offsetLeft, y: li.offsetTop, w: li.offsetWidth, h: li.offsetHeight }));
    const tile = e.currentTarget.getBoundingClientRect();
    const grab = { x: e.clientX - tile.left, y: e.clientY - tile.top };
    const start = { x: e.clientX, y: e.clientY };
    let origin: LauncherId[] | null = null;

    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;

      if (!origin) {
        // 조금 흔들린 누르기는 집기(click)로 남긴다
        if (Math.hypot(m.clientX - start.x, m.clientY - start.y) < 6) return;

        origin = current.current;
        dragged.current = true;
        setPicked(null);
      }

      const box = ul.getBoundingClientRect();
      const p = { x: m.clientX - box.left, y: m.clientY - box.top };
      const ids = shownOf(current.current);
      const hit = slots.findIndex((s, n) => n < ids.length && p.x >= s.x && p.x < s.x + s.w && p.y >= s.y && p.y < s.y + s.h);
      const to = hit < 0 ? ids.indexOf(id) : hit;

      if (to !== ids.indexOf(id)) update(moveTo(current.current, ids, id, to));

      setLift({ id, x: p.x - grab.x - slots[to].x, y: p.y - grab.y - slots[to].y });
    };

    const end = (u: PointerEvent) => {
      if (u.pointerId !== e.pointerId) return;

      stop();

      if (!origin) return;

      setLift(null);

      if (u.type === "pointercancel") update(origin);
      else place(id, shownOf(current.current).indexOf(id));
    };

    // 타일 노드가 끌기 중 다시 배치되므로 포인터 캡처 대신 창에서 듣는다
    const stop = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", end);
      removeEventListener("pointercancel", end);
      stopDrag.current = undefined;
    };

    stopDrag.current?.();
    stopDrag.current = stop;
    addEventListener("pointermove", move);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
  }

  function tap(id: LauncherId) {
    if (dragged.current) {
      dragged.current = false;

      return;
    }

    if (picked && picked.id !== id) place(picked.id, shownOf(current.current).indexOf(id));

    setPicked(picked ? null : { id, origin: current.current });
  }

  function key(e: ReactKeyboardEvent, id: LauncherId) {
    if (picked?.id !== id || !list.current) return;

    const cols = getComputedStyle(list.current).gridTemplateColumns.split(" ").length;
    const by = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" ? -cols : e.key === "ArrowDown" ? cols : 0;

    if (!by) return;

    e.preventDefault();
    const to = shownOf(current.current).indexOf(id) + by;

    if (to >= 0 && to < shownOf(current.current).length) place(id, to);
  }

  async function save() {
    setBusy(true);
    setError("");

    try {
      await onSave({ order: current.current, hidden: [] });
      onExit("홈 아이콘 순서를 저장했습니다.");
    } catch (e) {
      setError(e instanceof ApiError ? [e.message, ...Object.values(e.fields)].join(" ") : "저장하지 못했습니다. 다시 시도하세요.");
      setBusy(false);
    }
  }

  return (
    <section className="launcher-edit" aria-label="홈 아이콘 순서 변경">
      <div className="launcher-edit-bar">
        <p>아이콘을 끌어서 옮기세요</p>
        <button type="button" disabled={busy} onClick={() => { update(DEFAULT_LAYOUT.order); setPicked(null); }}>기본 순서로</button>
        <button type="button" disabled={busy} onClick={() => onExit("")}>취소</button>
        <button type="button" className="primary" disabled={busy} onClick={save}>완료</button>
      </div>
      {/* 끌기 대안 안내(WCAG 2.5.7). hidden이어도 aria-describedby로 읽힌다 */}
      <p id="launcher-edit-keys" hidden>눌러서 집은 뒤 놓을 자리의 아이콘을 누르세요. 키보드는 Space로 집고 화살표로 옮긴 뒤 Space로 놓습니다. Esc는 집은 자리로 되돌립니다.</p>
      <ul className="launcher launcher-editing" ref={list}>
        {visibleItems({ order, hidden: [] }, false, can).map((i) => (
          <li key={i.id} data-id={i.id}>
            <button type="button" className={lift?.id === i.id ? "launcher-tile lifted" : "launcher-tile"} aria-pressed={picked?.id === i.id}
              aria-describedby="launcher-edit-keys" disabled={busy} style={lift?.id === i.id ? { transform: `translate(${lift.x}px, ${lift.y}px)` } : undefined}
              onPointerDown={(e) => down(e, i.id)} onClick={() => tap(i.id)} onKeyDown={(e) => key(e, i.id)}>
              <LauncherIcon id={i.id} />
              <span className="launcher-label">{i.label}</span>
            </button>
          </li>
        ))}
      </ul>
      <p role="status" className="caption">{moved}</p>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
