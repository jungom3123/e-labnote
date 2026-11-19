import { useId, useRef, type ReactNode } from "react";
import { ConnectionSignal } from "../connection/ConnectionSignal";
import { LauncherIcon } from "../home/icons";
import { UnreadBadge, type Unread } from "../home/LauncherGrid";
import { LAUNCHER, type Block, type LauncherItem } from "../home/registry";
import { AllScreensPopover } from "./AllScreensPopover";
import { IconButton } from "./IconButton";
import { useHeaderHeight } from "./useHeaderHeight";

type Props = {
  title: string; hash: string; items: LauncherItem[] | null; badge: Unread | null; userName: string; onLogout: () => void;
  block: (i: LauncherItem) => Block; onBlocked: (i: LauncherItem) => void; children?: ReactNode; // 둘째 줄(탭 줄, A-96)
};

/** 2단계 화면 제목: 레지스트리 라벨, 노트 열람·이력은 "노트 열람". */
export function screenTitle(hash: string) {
  return LAUNCHER.find((i) => i.href === hash)?.label ?? (hash.startsWith("#/notes/") ? "보고서 열람" : hash.startsWith("#/reports/") ? "보고서 작성" : hash.startsWith("#/experiments/") ? "실험" : "");
}

/** 2단계 화면 상단 줄. 이동은 아이콘만, 로그아웃은 일부러 글자 버튼. */
export function TopBar({ title, hash, items, badge, userName, onLogout, block, onBlocked, children }: Props) {
  // 이름은 "알림"으로 두고 안 읽은 수는 설명으로 읽어 준다
  const badgeId = useId();
  const head = useRef<HTMLElement>(null);

  useHeaderHeight(head);

  return (
    <header className="app-header" ref={head}>
      <IconButton label="홈" icon={<LauncherIcon id="home" />} href="#/" />
      <AllScreensPopover hash={hash} items={items} badge={badge} block={block} onBlocked={onBlocked} />
      <span className="screen-title">{title}</span>
      <IconButton label="알림" icon={<LauncherIcon id="notifications" />} href="#/notifications" current={hash === "#/notifications"} describedBy={badgeId}>
        <UnreadBadge badge={badge} id={badgeId} />
      </IconButton>
      <span className="user">{userName}님</span>
      <button onClick={onLogout}>로그아웃</button>
      <ConnectionSignal />
      {children}
    </header>
  );
}
