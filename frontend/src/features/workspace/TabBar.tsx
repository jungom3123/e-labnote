import { useId, type KeyboardEvent } from "react";
import { LauncherIcon } from "../home/icons";
import { IconButton } from "../nav/IconButton";
import { tabDomId, ZOOM_MAX, ZOOM_MIN, type Pane } from "./state";
import { SIDE, type WorkspaceApi } from "./Workspace";

// Firefox 126 미만은 CSS zoom이 없어 배율 버튼만 숨긴다(3.6)
const CAN_ZOOM = CSS.supports("zoom", "1");

/** 2단계 상단 줄의 둘째 줄: 열린 화면 탭(WAI-ARIA Tabs, 수동 활성화)과 보기 도구. */
export function TabBar({ w }: { w: WorkspaceApi }) {
  const help = useId();
  const { tabs } = w.ws;
  const entry = tabs.find((t) => t.key === w.activeKey) ?? tabs[0];

  function focusTab(key: string | undefined) {
    const el = key ? document.querySelector<HTMLElement>(`[role=tab][id="${tabDomId(key)}"]`) : null;

    if (el) return el.focus();

    // 홈에는 상단 줄이 없다: 홈이 그려지면 첫 타일로 포커스(0.5초까지 기다린다)
    let n = 0;

    const t = setInterval(() => {
      const tile = document.querySelector<HTMLElement>('nav[aria-label="모든 화면"] a');

      if (tile || ++n > 10) clearInterval(t);

      tile?.focus();
    }, 50);
  }

  function close(i: number) {
    const next = (tabs[i + 1] ?? tabs[i - 1])?.key;

    w.closeTab(tabs[i].key);
    setTimeout(() => focusTab(next), 0);
  }

  function onKey(e: KeyboardEvent, i: number) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;

    const to = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];

    if (to !== undefined) {
      e.preventDefault();
      focusTab(tabs[to].key);
    } else if (e.key === "Delete") {
      e.preventDefault();
      close(i);
    } else if (e.code === "KeyR") {
      e.preventDefault();
      w.refresh(tabs[i].key);
    }
  }

  const panes: Pane[] = w.split ? [0, 1] : [0];

  return (
    <div className="tab-row">
      <p id={help} className="sr-only">Delete로 탭을 닫고 R로 새로 고칩니다</p>
      <div role="tablist" aria-label="열린 화면" className="tab-list">
        {tabs.map((t, i) => {
          const pane = w.split ? w.ws.shown.indexOf(t.key) : -1;
          const selected = t.key === w.activeKey;

          return (
            <span key={t.key} role="presentation" className="tab-item" data-selected={selected ? "" : undefined}>
              <button type="button" role="tab" id={tabDomId(t.key)} aria-selected={selected} aria-controls={w.show && w.view.includes(t.key) ? `pane-${w.view.indexOf(t.key)}` : undefined}
                tabIndex={t === entry ? 0 : -1} aria-label={pane >= 0 ? `${t.title}, ${SIDE[pane]}` : undefined} aria-keyshortcuts="Delete R" aria-describedby={help}
                onClick={() => { location.hash = t.hash; }} onKeyDown={(e) => onKey(e, i)}>
                <span className="tab-title">{t.title}</span>
                {pane >= 0 && <small>{SIDE[pane]}</small>}
              </button>
              <button type="button" className="tab-act" aria-label={`${t.title} 새로 고침`} tabIndex={-1} onClick={() => w.refresh(t.key)}>
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v5h-5" /></svg>
              </button>
              <button type="button" className="tab-act" aria-label={`${t.title} 탭 닫기`} tabIndex={-1} onClick={() => close(i)}>×</button>
            </span>
          );
        })}
      </div>
      {!w.narrow && (
        <div className="view-tools">
          <span title={tabs.length < 2 && !w.split ? "탭이 둘 이상일 때 나눌 수 있습니다" : undefined}>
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
    </div>
  );
}
