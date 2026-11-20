import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CoachMarks } from "../coach/CoachMarks";
import { useHeaderHeight } from "../nav/useHeaderHeight";
import type { Me } from "../auth/session";
import { ConnectionSignal } from "../connection/ConnectionSignal";
import { LauncherEditor } from "./LauncherEditor";
import { LauncherGrid, type Unread } from "./LauncherGrid";
import type { useHomeLayout } from "./layout";
import { IconButton } from "../nav/IconButton";
import { LauncherIcon } from "./icons";
import { RecentNotifications } from "./RecentNotifications";
import { ScreenSettingsDialog } from "./ScreenSettingsDialog";
import { orderedItems, type Block, type LauncherItem } from "./registry";

type Props = {
  me: Me; reviewOnly: boolean; badge: Unread | null; onLogout: () => void; layout: ReturnType<typeof useHomeLayout>;
  // ready: 배치와 권한을 다 읽었다(흐림이 바뀌며 깜빡이지 않게 그 전에는 그리드를 그리지 않는다)
  ready: boolean; block: (i: LauncherItem) => Block; onBlocked: (i: LauncherItem) => void;
  menu?: ReactNode; // 휴대폰 ☰(맨 앞)
};

// 표시용 오늘 날짜. 업무일·서버 기록시각과 무관하다(규칙 8).
const TODAY = new Intl.DateTimeFormat("ko-KR", { dateStyle: "full", timeZone: "Asia/Seoul" });

/** 1단계 홈: 머리줄, 런처 그리드(또는 순서 편집 모드), 최근 알림. 런처 표시는 편의일 뿐 권한은 서버가 검사한다. */
export function HomePage({ me, reviewOnly, badge, onLogout, layout, ready, block, onBlocked, menu }: Props) {
  const [settings, setSettings] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState("");
  const head = useRef<HTMLElement>(null);
  const main = useRef<HTMLElement>(null);
  const [tour, setTour] = useState(false); // 홈에는 사이드바가 없어 사용 방법을 머리줄에 둔다
  const wasEditing = useRef(false);
  useHeaderHeight(head);
  const focusSettings = useCallback(() => head.current?.querySelector<HTMLElement>('[aria-label="화면 설정"]')?.focus(), []);
  const close = useCallback(() => { setSettings(false); focusSettings(); }, [focusSettings]);

  // 편집 모드를 마치면 포커스를 [화면 설정]으로 돌린다(편집 중에는 잠겨 있어 다시 그린 뒤에 옮긴다)
  useEffect(() => {
    if (wasEditing.current && !editing) focusSettings();

    wasEditing.current = editing;
  }, [editing]);

  return (
    <>
      <header className="app-header home-head" ref={head}>
        {menu}
        <h1 className="home-date">{TODAY.format(new Date())}</h1>
        <span className="home-name">{me.display_name}님</span>
        <span className="home-actions">
          <ConnectionSignal />
          <IconButton label="사용 방법" icon={<LauncherIcon id="help" />} popup="dialog" onClick={() => setTour(true)} />
          <button onClick={onLogout}>로그아웃</button>
          {!reviewOnly && <IconButton label="화면 설정" icon={<LauncherIcon id="settings" />} popup="dialog" disabled={layout.loading || editing} onClick={() => setSettings(true)} />}
        </span>
      </header>
      {layout.failed && <p className="notice info">화면 설정을 불러오지 못해 기본 배치로 보여 줘요.</p>}
      {settings && !reviewOnly && (
        <ScreenSettingsDialog failed={layout.failed} onReorder={() => { setSettings(false); setSaved(""); setEditing(true); }} onClose={close} />
      )}
      <main className="page home" ref={main}>
        <div className="home-launcher">
          {editing && !reviewOnly ? (
            <LauncherEditor layout={layout.layout} block={block} onSave={layout.save} onExit={(message) => { setEditing(false); setSaved(message); }} />
          ) : (
            ready && <LauncherGrid items={orderedItems(layout.layout)} badge={badge} block={block} onBlocked={onBlocked} />
          )}
          {/* 늘 두어야 저장 안내가 읽힌다 */}
          <p role="status" className="launcher-saved">{saved}</p>
        </div>
        <RecentNotifications />
      </main>
      {tour && main.current && createPortal(<CoachMarks root={main.current} onClose={() => { setTour(false); head.current?.querySelector<HTMLElement>('[aria-label="사용 방법"]')?.focus(); }} />, document.body)}
    </>
  );
}
