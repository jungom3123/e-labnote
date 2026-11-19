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

/** 타일 라벨. 가운뎃점 뒤에 줄바꿈 자리(<wbr>)를 줘 keep-all에서도 "사용자·/권한"으로만 꺾인다. 이름은 그대로 읽힌다. */
export function TileLabel({ text }: { text: string }) {
  return <span className="launcher-label">{text.split("·").flatMap((part, k) => (k ? ["·", <wbr key={k} />, part] : [part]))}</span>;
}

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
              <a className={blocked ? "launcher-tile dimmed" : "launcher-tile"} data-coach={i === items[0] ? "화면 이름을 누르면 그 화면으로 갑니다." : undefined} href={i.href} aria-current={i.href === current ? "page" : undefined}
                aria-disabled={blocked || undefined} onClick={blocked ? (e) => { e.preventDefault(); onBlocked(i); } : undefined}>
                <LauncherIcon id={i.id} />
                <TileLabel text={i.label} />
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
