import { LauncherIcon } from "./icons";
import type { Block, LauncherItem } from "./registry";

export type Unread = { unread: number; show_badge: boolean };

export function UnreadBadge({ badge, id }: { badge: Unread | null; id?: string }) {
  if (!badge?.show_badge || badge.unread <= 0) return null;

  return <span id={id} className="badge info" aria-label={`안 읽은 알림 ${badge.unread}건`}> {badge.unread}</span>;
}

type Props = {
  items: LauncherItem[]; current?: string; compact?: boolean; badge: Unread | null;
  block: (i: LauncherItem) => Block; onBlocked: (i: LauncherItem) => void;
};

/** 쓸 수 없는 화면에 붙이는 자물쇠(색만으로 상태를 알리지 않게). 장식이라 읽지 않는다. */
export function LockMark() {
  return <span className="launcher-lock"><LauncherIcon id="lock" /></span>;
}

export function LauncherGrid({ items, current, compact, badge, block, onBlocked }: Props) {
  return (
    <nav aria-label="모든 화면">
      {/* 숨김이 없고(A-45) 쓸 수 없는 화면도 흐리게 보이므로(A-46) 빈 상태가 없다 */}
      <ul className={compact ? "launcher launcher-compact" : "launcher"}>
        {items.map((i) => {
          const blocked = !!block(i);

          // 흐린 타일도 링크로 남겨 Tab으로 닿고 이름이 그대로 읽힌다. 누르면 이동 대신 안내(A-46)
          return (
            <li key={i.id}>
              <a className={blocked ? "launcher-tile dimmed" : "launcher-tile"} href={i.href} aria-current={i.href === current ? "page" : undefined}
                aria-disabled={blocked || undefined} onClick={blocked ? (e) => { e.preventDefault(); onBlocked(i); } : undefined}>
                <LauncherIcon id={i.id} />
                <span className="launcher-label">{i.label}</span>
                {i.badge && <UnreadBadge badge={badge} />}
                {blocked && <LockMark />}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
