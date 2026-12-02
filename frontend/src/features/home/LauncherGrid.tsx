import { LauncherIcon } from "./icons";
import { LAUNCHER, LAUNCHER_GROUPS, type Block, type LauncherItem } from "./registry";
import { useFirstRender } from "../feedback/useFirstRender";
import { Skeleton, SkeletonCard } from "../feedback/Skeleton";

export type Unread = { unread: number; show_badge: boolean };

export function UnreadBadge({ badge, id }: { badge: Unread | null; id?: string }) {
  if (!badge?.show_badge || badge.unread <= 0) return null;

  return <span id={id} className="badge info" aria-label={`안 읽은 알림 ${badge.unread}건`}> {badge.unread}</span>;
}

type Props = {
  items: LauncherItem[]; current?: string; compact?: boolean; badge: Unread | null;
  block: (i: LauncherItem) => Block; onBlocked: (i: LauncherItem) => void;
  grouped?: boolean; status?: (i: LauncherItem) => string | null; // 홈: 기록·실험·관리 묶음의 가로 타일과 한 줄 상태(A-197)
};

/** 타일 라벨. 가운뎃점 뒤에 줄바꿈 자리(<wbr>)를 줘 keep-all에서도 "사용자·/권한"으로만 꺾인다. 이름은 그대로 읽힌다. */
export function TileLabel({ text }: { text: string }) {
  return <span className="launcher-label">{text.split("·").flatMap((part, k) => (k ? ["·", <wbr key={k} />, part] : [part]))}</span>;
}

/** 쓸 수 없는 화면에 붙이는 자물쇠(색만으로 상태를 알리지 않게). 장식이라 읽지 않는다. */
export function LockMark() {
  return <span className="launcher-lock"><LauncherIcon id="lock" /></span>;
}

export function LauncherGrid({ items, current, compact, badge, block, onBlocked, grouped, status }: Props) {
  const first = useFirstRender(true) && !compact; // 홈 첫 등장만 순서대로(팝오버는 그대로)

  const tiles = (list: LauncherItem[], cls: string) => (
    <ul className={first ? `${cls} stagger-in` : cls}>
        {list.map((i) => {
          const blocked = !!block(i);

          // 흐린 타일도 링크로 남겨 Tab으로 닿고 이름이 그대로 읽힌다. 누르면 이동 대신 안내(A-46)
          return (
            <li key={i.id}>
              <a className={blocked ? "launcher-tile dimmed" : "launcher-tile"} data-coach={i === items[0] ? "화면 이름을 누르면 그 화면으로 가요." : undefined} href={i.href} aria-current={i.href === current ? "page" : undefined}
                aria-disabled={blocked || undefined} onClick={blocked ? (e) => { e.preventDefault(); onBlocked(i); } : undefined}>
                <LauncherIcon id={i.id} />
                <TileLabel text={i.label} />
                {i.badge && <UnreadBadge badge={badge} />}
                {blocked && <LockMark />}
                {status?.(i) && <small className="launcher-status">{status(i)}</small>}
              </a>
            </li>
          );
        })}
    </ul>
  );

  return (
    <nav aria-label="모든 화면">
      {/* 숨김이 없고(A-45) 쓸 수 없는 화면도 흐리게 보이므로(A-46) 빈 상태가 없다 */}
      {grouped ? LAUNCHER_GROUPS.map((g) => (
        <section key={g} className="launcher-group" aria-labelledby={`launcher-group-${g}`}>
          <h2 id={`launcher-group-${g}`}>{g}</h2>
          {tiles(items.filter((i) => i.group === g), "launcher launcher-wide")}
        </section>
      )) : tiles(items, compact ? "launcher launcher-compact" : "launcher")}
    </nav>
  );
}

/** 홈 배치·권한을 읽는 동안의 런처 자리. 묶음 제목은 실제로 그리고 타일 수는 묶음의 화면 수(숨김이 없다, A-45)와 같다. */
export function LauncherSkeleton() {
  return (
    <Skeleton className="launcher-edit">
      {LAUNCHER_GROUPS.map((g) => (
        <section key={g} className="launcher-group">
          <h2>{g}</h2>
          <div className="launcher launcher-wide">
            {LAUNCHER.filter((i) => i.group === g).map((i) => <SkeletonCard key={i.id} frame="launcher-tile" lines={1} icon />)}
          </div>
        </section>
      ))}
    </Skeleton>
  );
}
