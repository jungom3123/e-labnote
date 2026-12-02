import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { Avatar } from "../nav/Avatar";
import type { Me } from "../auth/session";
import { LauncherIcon } from "../home/icons";
import { LockMark, TileLabel } from "../home/LauncherGrid";
import { Skeleton, SkeletonLines } from "../feedback/Skeleton";
import type { Block, LauncherItem } from "../home/registry";
import { toggleSidebar, useSidebarFolded } from "./sidebarState";
import { MAX_TABS, tabDomId } from "./state";
import { tabIcon } from "./tabIcon";
import { SIDE, type WorkspaceApi } from "./Workspace";

const TYPING = "input, textarea, select";

type Props = {
  w: WorkspaceApi; me: Me; reviewOnly: boolean; settingsDisabled: boolean;
  onHelp: () => void; onSettings: () => void; onLogout: () => void; onClose?: () => void;
  shortcuts: LauncherItem[] | null; block: (i: LauncherItem) => Block; onBlocked: (i: LauncherItem) => void; // 바로 가기(A-194): 홈 런처 순서의 앞 5개
};

/**
 * 왼쪽 사이드바: 열린 화면 탭을 세로로 한 줄씩(WAI-ARIA Tabs, 수동 활성화), 아래에 계정·사용 방법·설정.
 * onClose가 있으면 휴대폰 서랍 안의 모습이다(접힘 무시, 탭을 누르거나 사용 방법·설정을 누르면 서랍을 먼저 닫는다).
 */
export function TabSidebar({ w, me, reviewOnly, settingsDisabled, onHelp, onSettings, onLogout, onClose, shortcuts, block, onBlocked }: Props) {
  const help = useId();
  const drawer = !!onClose;
  const storedFold = useSidebarFolded();
  const folded = storedFold && !drawer;
  const { tabs } = w.ws;
  const [hot, setHot] = useState<string | null>(null); // 마우스를 올리거나 키보드로 간 탭: 그 줄의 새로 고침·닫기를 보인다(A-193)
  const entry = tabs.find((t) => t.key === w.activeKey) ?? tabs[0];

  // 선택 탭이 바뀌면 목록 안에서 보이게 한다
  useEffect(() => {
    if (w.activeKey) document.getElementById(tabDomId(w.activeKey))?.scrollIntoView({ block: "nearest" });
  }, [w.activeKey]);

  // [ 로 접고 편다. 입력 중이거나 열린 창이 있으면 글자로 받는다
  useEffect(() => {
    if (drawer) return;

    const on = (e: globalThis.KeyboardEvent) => {
      const t = e.target;

      if (e.key !== "[" || e.repeat || e.ctrlKey || e.altKey || e.metaKey || (t instanceof Element && t.closest(TYPING)) || (t instanceof HTMLElement && t.isContentEditable) || document.querySelector('dialog[open], [role="dialog"]')) return;

      e.preventDefault();
      toggleSidebar();
    };

    document.addEventListener("keydown", on);

    return () => document.removeEventListener("keydown", on);
  }, [drawer]);

  const afterClose = (f: () => void) => () => { onClose?.(); f(); };

  function focusTab(key: string | undefined) {
    const el = key ? document.querySelector<HTMLElement>(`[role=tab][id="${tabDomId(key)}"]`) : null;

    if (el) return el.focus();

    // 홈에는 선택된 탭이 없다: 홈이 그려지면 첫 타일로 포커스(0.5초까지 기다린다)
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

    if (drawer && !next) onClose?.(); // 마지막 탭을 닫으면 홈으로 가므로 서랍도 닫는다
    else setTimeout(() => focusTab(next), 0);
  }

  function onKey(e: KeyboardEvent, i: number) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;

    const to = { ArrowDown: (i + 1) % tabs.length, ArrowUp: (i + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];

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

  return (
    <aside id="tab-sidebar" className="tab-sidebar" aria-label="사이드바" data-folded={folded ? "" : undefined} data-drawer={drawer ? "" : undefined}>
      <div className="tab-sidebar-head">
        <span className="tab-sidebar-title">열린 화면</span>
        <span className="tab-sidebar-count">{tabs.length}/{MAX_TABS}</span>
        {drawer ? (
          <button type="button" className="sidebar-toggle" aria-label="메뉴 닫기" onClick={onClose}>×</button>
        ) : (
          <button type="button" className="sidebar-toggle" aria-expanded={!folded} aria-controls="tab-sidebar-list" aria-label={folded ? "사이드바 펴기" : "사이드바 접기"} onClick={toggleSidebar}>
            <LauncherIcon id="sidebar" />
          </button>
        )}
      </div>
      <div id="tab-sidebar-list" className="tab-sidebar-list">
        <p id={help} className="sr-only">Delete로 탭을 닫고 R로 새로 고쳐요</p>
        {tabs.length === 0 && <p className="tab-sidebar-empty">열린 화면이 없어요</p>}
        {tabs.length > 0 && (
          // 탭 목록(tablist)에는 탭만 둔다(ARIA: tablist의 자식은 tab뿐). 줄마다 새로 고침·닫기는 옆 열에 같은 높이로 둔다
          <div className="tab-rows">
          <div role="tablist" aria-orientation="vertical" aria-label="열린 화면">
            {tabs.map((t, i) => {
              const pane = w.split ? w.ws.shown.indexOf(t.key) : -1;
              const selected = t.key === w.activeKey;

              return (
                  <button key={t.key} type="button" role="tab" data-selected={selected ? "" : undefined} id={tabDomId(t.key)} aria-selected={selected} aria-controls={w.show && w.view.includes(t.key) ? `pane-${w.view.indexOf(t.key)}` : undefined}
                    tabIndex={t === entry ? 0 : -1} aria-label={pane >= 0 ? `${t.title}, ${SIDE[pane]}` : undefined} aria-keyshortcuts="Delete R" aria-describedby={help} title={folded ? t.title : undefined}
                    onClick={() => { location.hash = t.hash; onClose?.(); }} onKeyDown={(e) => onKey(e, i)}
                    onMouseEnter={() => setHot(t.key)} onMouseLeave={() => setHot(null)} onFocus={() => setHot(t.key)} onBlur={() => setHot(null)}>
                    <LauncherIcon id={tabIcon(t.hash)} />
                    <span className="tab-title">{t.title}</span>
                    {pane >= 0 && <small>{SIDE[pane]}</small>}
                  </button>
              );
            })}
          </div>
          <div className="tab-acts">
            {tabs.map((t, i) => (
              <span key={t.key} className="tab-act-row" data-selected={t.key === w.activeKey ? "" : undefined} data-hot={t.key === hot ? "" : undefined}>
                <button type="button" className="tab-act" aria-label={`${t.title} 새로 고침`} tabIndex={-1} onClick={() => w.refresh(t.key)}>
                  <LauncherIcon id="refresh" />
                </button>
                <button type="button" className="tab-act" aria-label={`${t.title} 탭 닫기`} tabIndex={-1} onClick={() => close(i)}>×</button>
              </span>
            ))}
          </div>
          </div>
        )}
        {!shortcuts && !folded && (
          <div className="tab-shortcuts">
            <span className="tab-sidebar-title">바로 가기</span>
            <Skeleton><SkeletonLines rows={5} /></Skeleton>
          </div>
        )}
        {shortcuts && (
          <nav className="tab-shortcuts" aria-label="바로 가기">
            <span className="tab-sidebar-title">바로 가기</span>
            {shortcuts.map((i) => {
              const blocked = !!block(i);

              // 홈 타일과 같은 흐림 규칙(A-46): 링크로 남기고 누르면 이동 대신 안내
              return (
                <a key={i.id} className={blocked ? "foot-row dimmed" : "foot-row"} href={i.href} title={folded ? i.label : undefined} aria-disabled={blocked || undefined}
                  onClick={(e) => { if (blocked) { e.preventDefault(); onBlocked(i); } else onClose?.(); }}>
                  <LauncherIcon id={i.id} />
                  <span className="foot-label"><TileLabel text={i.label} /></span>
                  {blocked && <LockMark />}
                </a>
              );
            })}
          </nav>
        )}
      </div>
      <div className="tab-sidebar-foot">
        <div className="foot-account">
          <Avatar userId={me.id} name={me.display_name} className="foot-avatar" />
          <span className="foot-name">{me.display_name}님</span>
          <button type="button" className="text foot-logout" tabIndex={folded ? -1 : undefined} onClick={onLogout}>로그아웃</button>
        </div>
        <button type="button" className="foot-row" data-foot="help" aria-haspopup="dialog" title={folded ? "사용 방법" : undefined} onClick={afterClose(onHelp)}>
          <LauncherIcon id="help" />
          <span className="foot-label">사용 방법</span>
        </button>
        {!reviewOnly && (
          <button type="button" className="foot-row" data-foot="settings" aria-haspopup="dialog" disabled={settingsDisabled} title={folded ? "설정" : undefined} onClick={afterClose(onSettings)}>
            <LauncherIcon id="settings" />
            <span className="foot-label">설정</span>
          </button>
        )}
      </div>
    </aside>
  );
}
