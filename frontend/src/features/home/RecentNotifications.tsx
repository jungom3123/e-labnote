import { useEffect, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { KIND } from "../notifications/NotificationLine";
import { Skeleton, SkeletonLines } from "../feedback/Skeleton";
import { LauncherIcon } from "./icons";
import type { LauncherId } from "./registry";

type Item = {
  id: string; kind: string; read: boolean; accessible: boolean; display_number: string | null; note_id: string | null;
  revision_no: number | null; created_at: string; target_type: string; target_id: string | null;
};

const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** YYYY-MM-DD HH:mm (Asia/Seoul): 마우스를 올리면 보이는 정확한 시각 */
function exact(iso: string) {
  const p = Object.fromEntries(TIME.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));

  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** 상대 시각(A-199): 방금·n분 전·n시간 전·n일 전, 일주일이 넘으면 날짜 */
export function ago(iso: string, now = Date.now()) {
  const min = Math.floor((now - new Date(iso).getTime()) / 60_000);

  if (min < 1) return "방금";

  if (min < 60) return `${min}분 전`;

  if (min < 60 * 24) return `${Math.floor(min / 60)}시간 전`;

  if (min < 60 * 24 * 7) return `${Math.floor(min / (60 * 24))}일 전`;

  return exact(iso).slice(0, 10);
}

/** 종류 아이콘: 검토·티켓·서버(백업)·사용자(암호), 그 밖은 알림 */
const ICON = (kind: string): LauncherId => (kind.startsWith("REVIEW_") ? "reviews" : kind.startsWith("TICKET_") ? "tickets" : kind === "BACKUP_DUE" ? "operations" : kind === "PASSWORD_RESET_REQUESTED" ? "permissions" : "notifications");

/** 누르면 갈 곳. 접근할 수 없는 기록은 링크를 만들지 않는다. */
function target(n: Item) {
  if (!n.accessible) return null;

  if (n.kind === "BACKUP_DUE") return "#/operations";

  if (n.kind === "PASSWORD_RESET_REQUESTED") return "#/notifications";

  if (n.target_type === "note_revision" && n.note_id && n.target_id) return `#/notes/${n.note_id}/revisions/${n.target_id}`;

  if (n.target_type === "ticket" && n.display_number) return `#/tickets/${n.display_number}`;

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
    <section className="panel recent" aria-labelledby="recent-title">
      <div className="panel-head">
        <h2 id="recent-title" data-coach="안 읽은 알림이 여기에 모여요.">최근 알림</h2>
        <a className="panel-head-link" href="#/notifications">모두 보기</a>
      </div>
      {failed ? (
        <div className="stack">
          <p role="alert">알림을 불러오지 못했어요.</p>
          <div><button type="button" onClick={load}>다시 시도</button></div>
        </div>
      ) : !items ? <Skeleton><SkeletonLines /></Skeleton> : (items.length === 0 ? <p>알림이 없어요.</p> : (
        <ul className="recent-list">
          {items.map((n) => {
            const href = target(n);

            const body = (
              <>
                <LauncherIcon id={ICON(n.kind)} />
                {!n.read && <span className="unread-dot" role="img" aria-label="안 읽음" />}
                <span>{text(n)}</span>
                <time dateTime={n.created_at} title={exact(n.created_at)}>{ago(n.created_at)}</time>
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
    </section>
  );
}
