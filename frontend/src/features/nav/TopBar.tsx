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
  hash: string; items: LauncherItem[] | null; badge: Unread | null;
  block: (i: LauncherItem) => Block; onBlocked: (i: LauncherItem) => void;
  menu?: ReactNode; tools?: ReactNode; children?: ReactNode; // menu: 휴대폰 ☰(맨 앞), tools: 보기 도구, children: 안내 줄
};

/** 화면 이름: 레지스트리 라벨, 그 밖의 주소는 열람·작성·실험. */
export function screenTitle(hash: string) {
  return LAUNCHER.find((i) => i.href === hash)?.label ?? (hash.startsWith("#/notes/") ? "보고서 열람" : hash.startsWith("#/reports/") ? "보고서 작성" : hash.startsWith("#/experiments/") ? "실험" : hash.startsWith("#/tickets/") ? "티켓" : hash.startsWith("#/formulations/") ? "배합표" : "");
}

/** 탭 이름(T48-b). 보고서 열람 탭은 `보고서`다. */
export const tabTitle = (hash: string) => (hash.startsWith("#/notes/") ? "보고서" : screenTitle(hash));

/** 2단계 화면 상단 줄. 화면 이름은 탭과 h1이 보이므로 두지 않는다(A-164). 이동은 아이콘만(계정·로그아웃은 사이드바). */
export function TopBar({ hash, items, badge, block, onBlocked, menu, tools, children }: Props) {
  const head = useRef<HTMLElement>(null);

  useHeaderHeight(head);

  return (
    <header className="app-header" ref={head}>
      {menu}
      <IconButton label="홈" icon={<LauncherIcon id="home" />} href="#/" />
      <AllScreensPopover hash={hash} items={items} badge={badge} block={block} onBlocked={onBlocked} />
      {tools /* 보기 메뉴: 알림 바로 왼쪽(A-192) */}
      <NotificationBell hash={hash} badge={badge} />
      <ConnectionSignal />
      {children}
    </header>
  );
}
