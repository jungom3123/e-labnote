import { useEffect, useState } from "react";
import { api, newRequestKey } from "../../api/client";

type Item = { id: string; kind: string; read: boolean; accessible: boolean; title: string | null; display_number: string | null; revision_no: number | null; created_at: string };

const KIND: Record<string, string> = { REVIEW_REQUESTED: "검토 요청", REVIEW_APPROVED: "승인", REVIEW_RETURNED: "반려" };

/** 기본 앱 내 알림. 접근권한이 사라진 노트는 제목·번호 없이 표시한다. */
export function NotificationsPage() {
  const [items, setItems] = useState<Item[]>([]);
  const reload = () => api.get<Item[]>("/notifications").then(setItems, () => setItems([]));
  useEffect(() => {
    reload();
  }, []);

  return (
    <main style={{ padding: 16, maxWidth: 800 }}>
      <h1>알림</h1>
      <ul aria-label="알림 목록">
        {items.map((n) => (
          <li key={n.id} style={{ fontWeight: n.read ? "normal" : "bold" }}>
            {KIND[n.kind] ?? n.kind} · {n.accessible ? `${n.display_number} v${n.revision_no} · ${n.title}` : "접근할 수 없는 기록"}
            {!n.read && <button onClick={() => api.post(`/notifications/${n.id}/read`, {}, newRequestKey()).then(reload)}>읽음</button>}
          </li>
        ))}
      </ul>
      {items.length === 0 && <p>알림이 없습니다.</p>}
    </main>
  );
}
