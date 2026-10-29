import { ConnectionSignal } from "../connection/ConnectionSignal";
import { LauncherIcon } from "../home/icons";
import { UnreadBadge, type Unread } from "../home/LauncherGrid";
import { LAUNCHER, type LauncherItem } from "../home/registry";
import { AllScreensPopover } from "./AllScreensPopover";
import { IconButton } from "./IconButton";

type Props = { title: string; hash: string; items: LauncherItem[]; badge: Unread | null; userName: string; onLogout: () => void };

/** 2단계 화면 제목: 레지스트리 라벨, 노트 열람·이력은 "노트 열람". */
export function screenTitle(hash: string) {
  return LAUNCHER.find((i) => i.href === hash)?.label ?? (hash.startsWith("#/notes/") ? "노트 열람" : "");
}

/** 2단계 화면 상단 줄. 이동은 아이콘만, 로그아웃은 일부러 글자 버튼. */
export function TopBar({ title, hash, items, badge, userName, onLogout }: Props) {
  return (
    <header className="app-header">
      <IconButton label="홈" icon={<LauncherIcon id="home" />} href="#/" />
      <AllScreensPopover hash={hash} items={items} badge={badge} />
      <span className="screen-title">{title}</span>
      <IconButton label="알림" icon={<LauncherIcon id="notifications" />} href="#/notifications" current={hash === "#/notifications"}>
        <UnreadBadge badge={badge} />
      </IconButton>
      <span className="user">{userName}님</span>
      <button onClick={onLogout}>로그아웃</button>
      <ConnectionSignal />
    </header>
  );
}
