import { useEffect, useId, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { showError } from "../feedback/feedback";
import { Skeleton, SkeletonLines } from "../feedback/Skeleton";
import { LauncherIcon } from "../home/icons";
import { UnreadBadge, type Unread } from "../home/LauncherGrid";
import { NOTIFICATIONS_CHANGED, NotificationLine, type Item } from "../notifications/NotificationLine";
import { IconButton } from "./IconButton";

const MAX = 10; // 팝오버에 보이는 안 읽은 알림 수

/** 상단 줄의 알림 아이콘과, 눌렀을 때 아래 오른쪽에 펼쳐지는 안 읽은 알림 팝오버. 체크하면 읽음이 되어 사라진다. */
export function NotificationBell({ hash, badge }: { hash: string; badge: Unread | null }) {
  const badgeId = useId();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[] | null>(null);
  const [pending, setPending] = useState<string[]>([]);

  // 화면을 옮기면 닫는다
  useEffect(() => setOpen(false), [hash]);

  // 열 때마다 다시 읽는다: 안 읽은 것만 최신순 앞에서 10건
  useEffect(() => {
    if (!open) return;

    let live = true;

    setItems(null);
    api.get<Item[]>("/notifications").then(
      (r) => { if (live) setItems(r.filter((n) => !n.read).slice(0, MAX)); },
      (e) => {
        showError(e);

        if (live) setItems([]);
      },
    );

    return () => { live = false; };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;

      setOpen(false);
      document.querySelector<HTMLElement>('[aria-controls="notification-popover"]')?.focus();
    };

    const outside = (e: Event) => { if (!(e.target instanceof Element) || !e.target.closest('[data-menu="notifications"]')) setOpen(false); };

    addEventListener("keydown", onKey);
    addEventListener("mousedown", outside);
    addEventListener("focusin", outside);

    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("mousedown", outside);
      removeEventListener("focusin", outside);
    };
  }, [open]);

  function read(id: string) {
    setPending((p) => [...p, id]);

    api.post("/notifications/read", { ids: [id] }, newRequestKey()).then(
      () => {
        setItems((l) => l && l.filter((n) => n.id !== id));
        window.dispatchEvent(new CustomEvent(NOTIFICATIONS_CHANGED, { detail: "popover" }));
      },
      (e) => { showError(e); },
    ).finally(() => setPending((p) => p.filter((x) => x !== id)));
  }

  return (
    <span data-menu="notifications" className="all-screens-anchor">
      <IconButton label="알림" icon={<LauncherIcon id="notifications" />} expanded={open} controls="notification-popover" describedBy={badgeId} onClick={() => setOpen(!open)}>
        <UnreadBadge badge={badge} id={badgeId} />
      </IconButton>
      {open && (
        <div id="notification-popover" className="notification-popover" role="group" aria-label="안 읽은 알림"
          onClick={(e) => { if (e.target instanceof Element && e.target.closest("a")) setOpen(false); }}>
          {!items && <Skeleton><SkeletonLines /></Skeleton>}
          {items && items.length > 0 && (
            <ul className="check-list">
              {items.map((n) => <li key={n.id}><NotificationLine n={n} busy={pending.includes(n.id)} onRead={() => read(n.id)} /></li>)}
            </ul>
          )}
          {items && items.length === 0 && <p>안 읽은 알림이 없어요.</p>}
          <div className="notification-popover-foot"><a className="button" href="#/notifications">자세히 보기</a></div>
        </div>
      )}
    </span>
  );
}
