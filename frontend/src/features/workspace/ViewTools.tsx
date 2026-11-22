import { LauncherIcon } from "../home/icons";
import { IconButton } from "../nav/IconButton";
import { ZOOM_MAX, ZOOM_MIN, type Pane } from "./state";
import { SIDE, type WorkspaceApi } from "./Workspace";

// Firefox 126 미만은 CSS zoom이 없어 배율 버튼만 숨긴다(3.6)
const CAN_ZOOM = CSS.supports("zoom", "1");

/** 머리줄의 보기 도구: 좌우 분할과 칸 배율. 좁은 화면에는 없다. */
export function ViewTools({ w }: { w: WorkspaceApi }) {
  if (w.narrow) return null;

  const { tabs } = w.ws;
  const panes: Pane[] = w.split ? [0, 1] : [0];

  return (
    <div className="view-tools">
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
  );
}
