import { LauncherIcon } from "./icons";
import type { LauncherItem } from "./registry";

export type Unread = { unread: number; show_badge: boolean };

export function UnreadBadge({ badge, id }: { badge: Unread | null; id?: string }) {
  if (!badge?.show_badge || badge.unread <= 0) return null;

  return <span id={id} className="badge info" aria-label={`안 읽은 알림 ${badge.unread}건`}> {badge.unread}</span>;
}

type Props = { items: LauncherItem[]; current?: string; compact?: boolean; badge: Unread | null };

export function LauncherGrid({ items, current, compact, badge }: Props) {
  return (
    <nav aria-label="모든 화면">
      {/* 숨김이 없어(A-45) 노트 찾기·검토하기·알림은 항상 보이므로 빈 상태가 없다 */}
      <ul className={compact ? "launcher launcher-compact" : "launcher"}>
        {items.map((i) => (
          <li key={i.id}>
            <a className="launcher-tile" href={i.href} aria-current={i.href === current ? "page" : undefined}>
              <LauncherIcon id={i.id} />
              <span className="launcher-label">{i.label}</span>
              {i.badge && <UnreadBadge badge={badge} />}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
