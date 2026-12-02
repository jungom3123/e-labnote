import { useEffect, useState } from "react";
import { LauncherIcon } from "../home/icons";
import { LauncherGrid, type Unread } from "../home/LauncherGrid";
import { LAUNCHER, type Block, type LauncherItem } from "../home/registry";
import { Skeleton, SkeletonCard } from "../feedback/Skeleton";
import { IconButton } from "./IconButton";

// items가 null이면 홈 배치·권한을 아직 읽는 중이라 타일 자리만 그린다(순서·흐림이 바뀌며 깜빡이지 않게)
type Props = { hash: string; items: LauncherItem[] | null; badge: Unread | null; block: (i: LauncherItem) => Block; onBlocked: (i: LauncherItem) => void };

/** 상단 줄의 "모든 화면" 버튼과, 눌렀을 때 바로 뒤에 펼쳐지는 홈과 같은 런처 그리드. 호버로는 열지 않는다. */
export function AllScreensPopover({ hash, items, badge, block, onBlocked }: Props) {
  const [open, setOpen] = useState(false);

  // 화면을 옮기면 닫는다
  useEffect(() => setOpen(false), [hash]);

  useEffect(() => {
    if (!open) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;

      setOpen(false);
      document.querySelector<HTMLElement>('[aria-controls="all-screens"]')?.focus();
    };

    const onDown = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest("[data-menu=\"screens\"]")) setOpen(false);
    };

    // 키보드로 팝오버 밖으로 나가면 닫는다(열린 면이 포커스 받은 본문을 가리지 않게)
    const onFocus = (e: FocusEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest("[data-menu=\"screens\"]")) setOpen(false);
    };

    addEventListener("keydown", onKey);
    addEventListener("mousedown", onDown);
    addEventListener("focusin", onFocus);

    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("mousedown", onDown);
      removeEventListener("focusin", onFocus);
    };
  }, [open]);

  // 팝오버를 버튼 바로 뒤에 둬서 Tab이 버튼 → 첫 타일 순서로 간다
  return (
    <span data-menu="screens" className="all-screens-anchor">
      <IconButton label="모든 화면" icon={<LauncherIcon id="grid" />} expanded={open} controls="all-screens" onClick={() => setOpen(!open)} />
      {open && (
        <div id="all-screens" className="all-screens" onClick={(e) => { if (!e.defaultPrevented && e.target instanceof Element && e.target.closest("a")) setOpen(false); }}>
          {/* 흐린 타일을 누르면(defaultPrevented) 안내만 하고 팝오버는 열어 둔다 */}
          {items ? <LauncherGrid items={items} current={hash} compact badge={badge} block={block} onBlocked={onBlocked} /> : (
            <Skeleton>
              <div className="launcher launcher-compact">
                {LAUNCHER.map((i) => <SkeletonCard key={i.id} frame="launcher-tile" lines={1} icon />)}
              </div>
            </Skeleton>
          )}
        </div>
      )}
    </span>
  );
}
