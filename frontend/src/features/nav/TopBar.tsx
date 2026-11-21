import { useRef, type ReactNode } from "react";
import { ConnectionSignal } from "../connection/ConnectionSignal";
import { LauncherIcon } from "../home/icons";
import { type Unread } from "../home/LauncherGrid";
import { LAUNCHER, type Block, type LauncherItem } from "../home/registry";
import { AllScreensPopover } from "./AllScreensPopover";
import { IconButton } from "./IconButton";
import { NotificationBell } from "./NotificationBell";
import { useHeaderHeight } from "./useHeaderHeight";

type Props = {
  title: string; hash: string; items: LauncherItem[] | null; badge: Unread | null; userName: string; onLogout: () => void;
  block: (i: LauncherItem) => Block; onBlocked: (i: LauncherItem) => void; children?: ReactNode; // 둘째 줄(탭 줄, A-96)
};

/** 2단계 화면 제목: 레지스트리 라벨, 노트 열람·이력은 "노트 열람". */
export function screenTitle(hash: string) {
  return LAUNCHER.find((i) => i.href === hash)?.label ?? (hash.startsWith("#/notes/") ? "보고서 열람" : hash.startsWith("#/reports/") ? "보고서 작성" : hash.startsWith("#/experiments/") ? "실험" : "");
}

/** 탭 이름(T48-b). 상단 줄의 화면 제목과 달리 보고서 열람 탭은 `보고서`다. */
export const tabTitle = (hash: string) => (hash.startsWith("#/notes/") ? "보고서" : screenTitle(hash));

/** 2단계 화면 상단 줄. 이동은 아이콘만, 로그아웃은 일부러 글자 버튼. */
export function TopBar({ title, hash, items, badge, userName, onLogout, block, onBlocked, children }: Props) {
  const head = useRef<HTMLElement>(null);

  useHeaderHeight(head);

  return (
    <header className="app-header" ref={head}>
      <IconButton label="홈" icon={<LauncherIcon id="home" />} href="#/" />
      <AllScreensPopover hash={hash} items={items} badge={badge} block={block} onBlocked={onBlocked} />
      <span className="screen-title">{title}</span>
      <NotificationBell hash={hash} badge={badge} />
      <span className="user">{userName}님</span>
      <button onClick={onLogout}>로그아웃</button>
      <ConnectionSignal />
      {children}
    </header>
  );
}
