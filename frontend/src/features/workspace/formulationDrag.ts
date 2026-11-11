import type { PointerEvent as ReactPointerEvent } from "react";


export type DragItem = { id: string; code: string }; // id = formulation_id

export type DropDetail = { items: DragItem[]; projectId: string; done: (ok: boolean) => void };

export const DROP_EVENT = "eln:formulation-drop";

const THRESHOLD = 6;

/**
 * 배합표 행을 끌어 `[data-formulation-drop]` 위에서 놓으면 그 요소에 DROP_EVENT를 보낸다(T34 명세 5.2).
 * 좌표는 elementFromPoint(clientX, clientY)로만 다룬다 — CSS zoom 안쪽 좌표 계산이 없다.
 */
export function startFormulationDrag(e: ReactPointerEvent, items: DragItem[], projectId: string, done: (ok: boolean) => void): void {
  if (!e.isPrimary || e.button !== 0 || items.length === 0) return;

  const id = e.pointerId; // 시작한 포인터만 따른다(다른 손가락·펜은 무시)
  const x0 = e.clientX;
  const y0 = e.clientY;
  let ghost: HTMLElement | null = null;
  let over: Element | null = null;

  const at = (x: number, y: number) => document.elementFromPoint(x, y)?.closest("[data-formulation-drop]") ?? null;

  const mark = (el: Element | null) => {
    if (el === over) return;

    // styles.css는 A 담당이라 강조(2px 점선)는 인라인으로 둔다
    if (over instanceof HTMLElement) over.style.outline = "";

    if (el instanceof HTMLElement) el.style.outline = "2px dashed var(--color-primary-strong)";

    over?.removeAttribute("data-drop-over");
    el?.setAttribute("data-drop-over", "");
    over = el;
  };

  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;

    if (!ghost) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) <= THRESHOLD) return;

      ghost = document.createElement("div");
      ghost.className = "drag-ghost";
      ghost.style.cssText = "position:fixed;z-index:100;pointer-events:none;padding:4px 8px;border-radius:4px;background:var(--color-primary-strong);color:#fff;font-size:13px";
      ghost.setAttribute("aria-hidden", "true");
      ghost.textContent = items.length > 1 ? `${items[0].code} 외 ${items.length - 1}개` : items[0].code;
      document.body.append(ghost);
      document.body.setAttribute("data-dragging", "");
    }

    ghost.style.left = `${ev.clientX + 12}px`;
    ghost.style.top = `${ev.clientY + 12}px`;
    mark(at(ev.clientX, ev.clientY));
  };

  const end = (drop: Element | null) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("blur", cancel);
    window.removeEventListener("keydown", key, true);
    mark(null);
    ghost?.remove();
    document.body.removeAttribute("data-dragging");

    if (ghost) {
      // 끌기 끝에 따라오는 click은 한 번 삼킨다
      const eat = (c: Event) => c.stopPropagation();

      window.addEventListener("click", eat, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", eat, true), 0);
    }

    if (drop && ghost) drop.dispatchEvent(new CustomEvent<DropDetail>(DROP_EVENT, { bubbles: true, detail: { items, projectId, done } }));
  };

  const up = (ev: PointerEvent) => { if (ev.pointerId === id) end(ghost ? at(ev.clientX, ev.clientY) : null); };
  const cancel = (ev: Event) => { if (!(ev instanceof PointerEvent) || ev.pointerId === id) end(null); };

  const key = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape") return;

    ev.preventDefault();
    ev.stopPropagation();
    end(null);
  };

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("blur", cancel);
  window.addEventListener("keydown", key, true);
}
