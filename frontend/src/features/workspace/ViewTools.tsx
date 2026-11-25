import { useEffect, useState } from "react";
import { LauncherIcon } from "../home/icons";
import { IconButton } from "../nav/IconButton";
import { ZOOM_MAX, ZOOM_MIN, type Pane } from "./state";
import { SIDE, type WorkspaceApi } from "./Workspace";

// Firefox 126 미만은 CSS zoom이 없어 배율 버튼만 숨긴다(3.6)
const CAN_ZOOM = CSS.supports("zoom", "1");

/** 머리줄 오른쪽의 `보기` 메뉴: 좌우 분할과 칸 배율(A-192). 좁은 화면에는 없다. */
export function ViewTools({ w }: { w: WorkspaceApi }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;

      setOpen(false);
      document.querySelector<HTMLElement>('[aria-controls="view-menu"]')?.focus();
    };

    const outside = (e: Event) => { if (!(e.target instanceof Element) || !e.target.closest('[data-menu="view"]')) setOpen(false); };

    addEventListener("keydown", onKey);
    addEventListener("mousedown", outside);
    addEventListener("focusin", outside);

    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("mousedown", outside);
      removeEventListener("focusin", outside);
    };
  }, [open]);

  if (w.narrow) return null;

  const { tabs } = w.ws;
  const panes: Pane[] = w.split ? [0, 1] : [0];

  return (
    <span data-menu="view" className="view-anchor">
      <IconButton label="보기" icon={<LauncherIcon id="view" />} expanded={open} controls="view-menu" onClick={() => setOpen(!open)} />
      {open && (
        <div id="view-menu" className="view-menu">
          <span title={tabs.length < 2 && !w.split ? "탭이 둘 이상일 때 나눌 수 있어요" : undefined}>
            <IconButton label="좌우 분할" icon={<LauncherIcon id="split" />} pressed={w.split} disabled={tabs.length < 2 && !w.split} onClick={w.toggleSplit} />
          </span>
          {CAN_ZOOM && panes.map((p) => {
            const name = w.split ? `${SIDE[p]} 칸 ` : "";
            const z = w.ws.zoom[p];

            return (
              <div key={p} role="group" aria-label={`${name}배율`} className="zoom-group">
                <button type="button" className="small" aria-label="축소" disabled={z <= ZOOM_MIN} onClick={() => w.setZoom(p, z - 10)}>−</button>
                <button type="button" className="small" aria-label={`${name}배율 100%로 되돌리기, 지금 ${z}%`} onClick={() => w.setZoom(p, 100)}>{z}%</button>
                <button type="button" className="small" aria-label="확대" disabled={z >= ZOOM_MAX} onClick={() => w.setZoom(p, z + 10)}>+</button>
              </div>
            );
          })}
        </div>
      )}
    </span>
  );
}
