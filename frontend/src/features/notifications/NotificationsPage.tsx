import { useEffect, useState } from "react";
import { api, newRequestKey } from "../../api/client";

type Item = {
  id: string; kind: string; read: boolean; accessible: boolean; title: string | null; display_number: string | null;
  revision_no: number | null; created_at: string; state: string; group: string;
};

const KIND: Record<string, string> = { REVIEW_REQUESTED: "검토 요청", REVIEW_APPROVED: "승인", REVIEW_RETURNED: "반려" };
const STATE: Record<string, string> = { ACTION_NEEDED: "처리 필요", PROCESSED: "이미 처리됨", SUPERSEDED: "이전 버전(새 개정본 있음)", INFO: "안내", UNKNOWN: "" };

/** 앱 내 알림: 노트별 묶음, 처리됨·이전 버전 구분, 읽음은 사용자별. 접근권한이 사라진 노트는 제목·번호 없이 한 묶음. */
export function NotificationsPage() {
  const [items, setItems] = useState<Item[]>([]);
  const reload = () => api.get<Item[]>("/notifications").then(setItems, () => setItems([]));
  useEffect(() => { void reload(); }, []);
  const markRead = (ids?: string[]) => api.post("/notifications/read", ids ? { ids } : {}, newRequestKey()).then(reload);

  const groups = new Map<string, Item[]>();
  for (const n of items) groups.set(n.group, [...(groups.get(n.group) ?? []), n]);
  const unread = items.filter((n) => !n.read).length;

  return (
    <main className="page">
      <h1>알림</h1>
      <p>
        안 읽은 알림 {unread}건{" "}
        {unread > 0 && <button onClick={() => markRead()}>모두 읽음</button>}
      </p>
      {[...groups.entries()].map(([key, list]) => {
        const head = list[0];
        const unreadIds = list.filter((n) => !n.read).map((n) => n.id);
        return (
          <section key={key} aria-label={head.accessible ? `${head.display_number} 알림` : "접근할 수 없는 기록 알림"} className="panel">
            <strong>{head.accessible ? `${head.display_number} · ${head.title}` : "접근할 수 없는 기록"}</strong>{" "}
            <small>알림 {list.length}건{unreadIds.length ? ` · 안 읽음 ${unreadIds.length}건` : ""}</small>{" "}
            {unreadIds.length > 0 && <button onClick={() => markRead(unreadIds)}>이 묶음 읽음</button>}
            <ul>
              {list.map((n) => (
                <li key={n.id} style={{ fontWeight: n.read ? "normal" : "bold" }}>
                  {KIND[n.kind] ?? n.kind}{n.revision_no ? ` · v${n.revision_no}` : ""}
                  {STATE[n.state] && <span className="badge"> {STATE[n.state]}</span>}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {items.length === 0 && <p>알림이 없습니다.</p>}
    </main>
  );
}
