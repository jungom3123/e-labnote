import { useEffect, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { KIND } from "../notifications/NotificationsPage";

type Item = {
  id: string; kind: string; read: boolean; accessible: boolean; display_number: string | null; note_id: string | null;
  revision_no: number | null; created_at: string; target_type: string; target_id: string | null;
};

const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** MM-DD HH:mm (Asia/Seoul) */
function when(iso: string) {
  const p = Object.fromEntries(TIME.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));

  return `${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** 누르면 갈 곳. 접근할 수 없는 기록은 링크를 만들지 않는다. */
function target(n: Item) {
  if (!n.accessible) return null;

  if (n.kind === "BACKUP_DUE") return "#/operations";

  if (n.kind === "PASSWORD_RESET_REQUESTED") return "#/notifications";

  if (n.target_type === "note_revision" && n.note_id && n.target_id) return `#/notes/${n.note_id}/revisions/${n.target_id}`;

  return null;
}

function text(n: Item) {
  if (!n.accessible) return "접근할 수 없는 기록";

  return [KIND.get(n.kind) ?? n.kind, n.display_number, n.revision_no ? `v${n.revision_no}` : null].filter(Boolean).join(" · ");
}

/** 홈 오른쪽 최근 알림 5건. 서버가 이미 최신순·사용자 설정·접근 권한을 반영해 준다. */
export function RecentNotifications() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = () => {
    setFailed(false);
    api.get<Item[]>("/notifications").then((l) => setItems(l.slice(0, 5)), () => setFailed(true));
  };

  useEffect(load, []);

  // 읽음 처리는 기다리지 않는다(실패해도 이동)
  const markRead = (id: string) => { api.post(`/notifications/${id}/read`, {}, newRequestKey()).catch(() => {}); };

  return (
    <section className="panel recent" aria-labelledby="recent-title" data-section="최근 알림">
      <h2 id="recent-title" data-coach="안 읽은 알림이 여기에 모입니다.">최근 알림</h2>
      {failed ? (
        <div className="stack">
          <p role="alert">알림을 불러오지 못했습니다.</p>
          <div><button type="button" onClick={load}>다시 시도</button></div>
        </div>
      ) : items && (items.length === 0 ? <p>알림이 없습니다.</p> : (
        <ul className="recent-list">
          {items.map((n) => {
            const href = target(n);

            const body = (
              <>
                {!n.read && <span className="unread-dot" role="img" aria-label="안 읽음" />}
                <span>{text(n)}</span>
                <small>{when(n.created_at)}</small>
              </>
            );

            return (
              <li key={n.id} className={n.read ? undefined : "unread"}>
                {href ? <a href={href} onClick={() => { if (!n.read) markRead(n.id); }}>{body}</a> : <span>{body}</span>}
              </li>
            );
          })}
        </ul>
      ))}
      <a href="#/notifications">모두 보기</a>
    </section>
  );
}
