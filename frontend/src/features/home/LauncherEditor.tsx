import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { LauncherIcon } from "./icons";
import { LockMark, TileLabel } from "./LauncherGrid";
import { byGroups, DEFAULT_LAYOUT, groupOf, LAUNCHER, LAUNCHER_GROUPS, orderedItems, type Block, type Layout, type LauncherId, type LauncherItem } from "./registry";
import { showError } from "../feedback/feedback";

type Props = { layout: Layout; block: (i: LauncherItem) => Block; onSave: (l: Layout) => Promise<Layout>; onExit: (message: string) => void };

const label = (id: LauncherId) => LAUNCHER.find((i) => i.id === id)!.label;

/** 같은 묶음의 id들(순서대로). */
const inGroup = (order: LauncherId[], id: LauncherId) => order.filter((x) => groupOf(x) === groupOf(id));

/** id를 자기 묶음 안 to번째로 옮긴다. 묶음을 넘나들지 않는다(T56). */
function moveTo(order: LauncherId[], id: LauncherId, to: number): LauncherId[] {
  const ids = inGroup(order, id).filter((x) => x !== id);

  ids.splice(to, 0, id);

  return LAUNCHER_GROUPS.flatMap((g) => (g === groupOf(id) ? ids : order.filter((x) => groupOf(x) === g)));
}

/**
 * 홈 그리드 편집 모드(A-45). 홈과 같은 묶음(기록·실험·관리) 배치 그대로, 묶음 안에서만(T56)
 * 끌기(마우스·터치, Pointer Events), 눌러 집고 놓을 자리 누르기, 키보드(Space 집기·화살표·Space 놓기)로
 * 순서를 바꾸고 [완료]로 저장한다. 타일은 이동하지 않는다. 숨김은 없으므로 저장은 항상 hidden: [].
 * 쓸 수 없는 화면도 흐리게 보이며 다른 타일과 똑같이 옮길 수 있다(A-46).
 */
export function LauncherEditor({ layout, block, onSave, onExit }: Props) {
  // 이 번들이 모르는 ID(오래된 탭 등)는 그리지도 저장하지도 않는다(서버는 PUT에서 알 수 없는 ID를 거부한다)
  const [order, setOrder] = useState(() => byGroups(layout.order.filter((id) => LAUNCHER.some((i) => i.id === id))));
  const [picked, setPicked] = useState<{ id: LauncherId; origin: LauncherId[] } | null>(null);
  const [lift, setLift] = useState<{ id: LauncherId; x: number; y: number } | null>(null);
  const [moved, setMoved] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [failures, setFailures] = useState(0);
  const list = useRef<HTMLElement>(null); // 묶음 목록들을 감싼 편집 구역
  const current = useRef(order); // 창에 단 끌기 처리기가 다시 그리기 전에도 최신 순서를 읽게 한다
  const dragged = useRef(false); // 끌기 끝에 따라오는 마우스 click은 집기로 치지 않는다
  const drag = useRef<{ cancel: () => void } | null>(null); // 누르고 있는 동안(끌기 전 포함) 하나만
  const done = useRef<HTMLButtonElement>(null);
  const spots = useRef(new Map<string, { x: number; y: number }>());

  const update = (next: LauncherId[]) => { current.current = next; setOrder(next); setError(""); };

  function place(id: LauncherId, to: number) {
    const next = moveTo(current.current, id, to);

    update(next);
    setMoved(`${label(id)}을(를) ${groupOf(id)} ${to + 1}번째로 옮겼어요`);
  }

  useEffect(() => {
    list.current?.querySelector<HTMLElement>("ul button")?.focus();

    return () => drag.current?.cancel();
  }, []);

  // 저장이 실패하면 [완료]로 포커스를 돌린다(저장 중 잠겼다 풀린 뒤)
  useEffect(() => {
    if (failures) done.current?.focus();
  }, [failures]);

  useEffect(() => {
    // 끄는 중이면 그 끌기만, 들고 있으면 집은 자리로 되돌리고, 아니면 버리고 나간다. 저장 중에는 무시
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || busy) return;

      if (drag.current) return drag.current.cancel();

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

    for (const li of list.current?.querySelectorAll<HTMLElement>("ul > li") ?? []) {
      const id = li.dataset.id!;
      const was = spots.current.get(id);
      const now = { x: li.offsetLeft, y: li.offsetTop };

      spots.current.set(id, now);

      if (still || !was || id === lift?.id || (was.x === now.x && was.y === now.y)) continue;

      li.animate([{ transform: `translate(${was.x - now.x}px, ${was.y - now.y}px)` }, { transform: "none" }], { duration: 150, easing: "ease-out" });
    }
  }, [order]);

  function down(e: ReactPointerEvent<HTMLButtonElement>, id: LauncherId) {
    // 끄는 중의 두 번째 손가락·포인터는 무시한다(첫 끌기를 멈춰 세우지 않게)
    const ul = e.currentTarget.closest("ul");

    if (busy || e.button !== 0 || !e.isPrimary || drag.current || !ul) return;

    dragged.current = false;

    // 그리드 칸 자리는 끌기 동안 그대로이고 내용만 바뀌므로 시작할 때 한 번 잰다(ul 기준)
    const slots = Array.from(ul.querySelectorAll<HTMLElement>(":scope > li"), (li) => ({ x: li.offsetLeft, y: li.offsetTop, w: li.offsetWidth, h: li.offsetHeight }));
    const tile = e.currentTarget.getBoundingClientRect();
    const grab = { x: e.clientX - tile.left, y: e.clientY - tile.top };
    const start = { x: e.clientX, y: e.clientY };
    let origin: LauncherId[] | null = null;

    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;

      // 놓기(pointerup)를 놓쳤으면(창 밖에서 뗌 등) 끌기를 취소한다
      if (!(m.buttons & 1)) return cancel();

      if (!origin) {
        // 조금 흔들린 누르기는 집기(click)로 남긴다
        if (Math.hypot(m.clientX - start.x, m.clientY - start.y) < 6) return;

        origin = current.current;
        dragged.current = true;
        setPicked(null);
      }

      const box = ul.getBoundingClientRect();
      const p = { x: m.clientX - box.left, y: m.clientY - box.top };
      const ids = inGroup(current.current, id); // 끄는 타일의 묶음 칸만 놓을 자리다
      const hit = slots.findIndex((s, n) => n < ids.length && p.x >= s.x && p.x < s.x + s.w && p.y >= s.y && p.y < s.y + s.h);
      const to = hit < 0 ? ids.indexOf(id) : hit;

      if (to !== ids.indexOf(id)) update(moveTo(current.current, id, to));

      setLift({ id, x: p.x - grab.x - slots[to].x, y: p.y - grab.y - slots[to].y });
    };

    const end = (u: PointerEvent) => {
      if (u.pointerId !== e.pointerId) return;

      if (u.type === "pointercancel") return cancel();

      stop();

      if (!origin) return;

      setLift(null);
      place(id, inGroup(current.current, id).indexOf(id));
    };

    // 타일 노드가 끌기 중 다시 배치되므로 포인터 캡처 대신 창에서 듣는다
    const stop = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", end);
      removeEventListener("pointercancel", end);
      removeEventListener("blur", cancel);
      drag.current = null;
    };

    // 모든 취소(pointercancel·Esc·창 전환·놓기 놓침)는 여기로: 끌기 전 순서로 되돌리고 들어 올린 모양을 없앤다
    function cancel() {
      stop();
      dragged.current = true; // 뒤따르는 마우스 click이 타일을 집지 않게

      if (!origin) return;

      setLift(null);
      update(origin);
    }

    drag.current = { cancel };
    addEventListener("pointermove", move);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
    addEventListener("blur", cancel);
  }

  function tap(e: ReactMouseEvent, id: LauncherId) {
    // 키보드·화면 읽기 프로그램의 click(detail 0)은 끌기 뒤 남은 표시와 무관하게 집기로 친다
    if (dragged.current && e.detail !== 0) {
      dragged.current = false;

      return;
    }

    dragged.current = false;

    // 다른 묶음의 타일을 누르면 그 타일을 새로 집는다(묶음을 넘나들지 않는다)
    const same = picked && groupOf(picked.id) === groupOf(id);

    if (same && picked.id !== id) place(picked.id, inGroup(current.current, id).indexOf(id));

    setPicked(same ? null : { id, origin: current.current });
  }

  function key(e: ReactKeyboardEvent, id: LauncherId) {
    const ul = e.currentTarget.closest("ul");

    if (picked?.id !== id || !ul) return;

    const cols = getComputedStyle(ul).gridTemplateColumns.split(" ").length;
    const by = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" ? -cols : e.key === "ArrowDown" ? cols : 0;

    if (!by) return;

    e.preventDefault();
    const ids = inGroup(current.current, id);
    const to = ids.indexOf(id) + by;

    if (to >= 0 && to < ids.length) place(id, to);
  }

  async function save() {
    setBusy(true);
    setError("");

    try {
      await onSave({ order: current.current, hidden: [] });
      onExit("홈 아이콘 순서를 저장했어요.");
    } catch (e) {
      setError(showError(e));
      setBusy(false);
      setFailures((n) => n + 1);
    }
  }

  return (
    <section className="launcher-edit" aria-label="홈 아이콘 순서 변경" ref={list}>
      <div className="launcher-edit-bar">
        <p>아이콘을 끌어서 옮기세요</p>
        <button type="button" disabled={busy} onClick={() => { update(byGroups(DEFAULT_LAYOUT.order)); setPicked(null); }}>기본 순서로</button>
        <button type="button" disabled={busy} onClick={() => onExit("")}>취소</button>
        <button type="button" ref={done} className="primary" disabled={busy} aria-busy={busy || undefined} onClick={save}>완료</button>
      </div>
      {/* 끌기 대안 안내(WCAG 2.5.7). hidden이어도 aria-describedby로 읽힌다 */}
      <p id="launcher-edit-keys" hidden>눌러서 집은 뒤 같은 묶음에서 놓을 자리의 아이콘을 누르세요. 키보드는 Space로 집고 화살표로 옮긴 뒤 Space로 놓아요. Esc는 집은 자리로 되돌려요.</p>
      {/* 홈과 같은 묶음 제목·가로 타일(A-197). 묶음마다 따로 놓을 자리다 */}
      {LAUNCHER_GROUPS.map((g) => (
        <section key={g} className="launcher-group" aria-labelledby={`launcher-edit-${g}`}>
          <h2 id={`launcher-edit-${g}`}>{g}</h2>
          <ul className="launcher launcher-wide launcher-editing">
            {orderedItems({ order, hidden: [] }).filter((i) => i.group === g).map((i) => (
              <li key={i.id} data-id={i.id}>
                <button type="button" className={["launcher-tile", block(i) && "dimmed", lift?.id === i.id && "lifted"].filter(Boolean).join(" ")} aria-pressed={picked?.id === i.id}
                  aria-describedby="launcher-edit-keys" disabled={busy} style={lift?.id === i.id ? { transform: `translate(${lift.x}px, ${lift.y}px)` } : undefined}
                  onPointerDown={(e) => down(e, i.id)} onClick={(e) => tap(e, i.id)} onKeyDown={(e) => key(e, i.id)}>
                  <LauncherIcon id={i.id} />
                  <TileLabel text={i.label} />
                  {block(i) && <LockMark />}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p role="status" className="caption">{moved}</p>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
