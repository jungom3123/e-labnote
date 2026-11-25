import type { ReactNode } from "react";
import { LauncherIcon } from "../home/icons";
import { IconButton } from "../nav/IconButton";
import { seoulMinute } from "../dates/seoul";

export type Item = {
  id: string; kind: string; read: boolean; accessible: boolean; title: string | null; display_number: string | null;
  revision_no: number | null; created_at: string; state: string; group: string;
  target_type: string; target_id: string | null; note_id: string | null; subject: string | null;
};

export const KIND = new Map(Object.entries({ REVIEW_REQUESTED: "검토 요청", REVIEW_APPROVED: "승인", REVIEW_RETURNED: "반려", BACKUP_DUE: "백업할 때가 됐어요", PASSWORD_RESET_REQUESTED: "암호 재설정 요청", TICKET_ASSIGNED: "담당자로 지정", TICKET_TRANSFERRED: "담당자 이전" }));

/** 읽음 처리가 끝나면 알린다: 상단 종 아이콘의 안 읽은 수를 다시 읽는다. detail이 "popover"면 알림 화면도 목록을 다시 읽는다. */
export const NOTIFICATIONS_CHANGED = "eln:notifications-changed";

/** 알림 글: 보고서 알림은 번호·제목·개정, 접근할 수 없으면 제목 없이 */
export function notificationText(n: Item) {
  const kind = KIND.get(n.kind) ?? n.kind;

  if (n.target_type === "ticket") return n.accessible ? `${kind} · ${n.display_number} · ${n.title}` : `${kind} · 삭제된 티켓`;

  return n.target_type === "note_revision"
    ? (n.accessible ? `${kind} · ${n.display_number} · ${n.title} · v${n.revision_no}` : `${kind} · 접근할 수 없는 기록`)
    : `${kind}${n.subject ? ` · ${n.subject}` : ""}`;
}

/** 바로가기 주소·이름. 갈 수 없으면 null */
export function notificationHref(n: Item) {
  const report = n.target_type === "note_revision";

  return !n.accessible ? null
    : report && n.note_id && n.target_id ? { to: `#/notes/${n.note_id}/revisions/${n.target_id}`, label: "보고서로 이동" }
    : n.target_type === "ticket" && n.display_number ? { to: `#/tickets/${n.display_number}`, label: "티켓으로 이동" }
    : n.kind === "BACKUP_DUE" ? { to: "#/operations", label: "서버·백업으로 이동" }
    : n.kind === "PASSWORD_RESET_REQUESTED" ? { to: "#/permissions", label: "사용자·권한으로 이동" } : null;
}

/** 알림 한 줄의 공통 부분(li 안에 넣는다): 체크박스 라벨 → 시각 → children → 바로가기 아이콘 */
export function NotificationLine({ n, busy, onRead, children }: { n: Item; busy: boolean; onRead: () => void; children?: ReactNode }) {
  const text = notificationText(n);
  const href = notificationHref(n);

  return (
    <>
      <label className="check-label">
        <input type="checkbox" aria-label={`${text} 읽음`} checked={n.read} disabled={n.read || busy} onChange={onRead} />
        <span className={n.read ? "check-text" : "check-text unread"}>{text}</span>
      </label>
      <time dateTime={n.created_at}>{seoulMinute(n.created_at)}</time>
      {children}
      {href && <IconButton label={href.label} href={href.to} icon={<LauncherIcon id="open" />} />}
    </>
  );
}
