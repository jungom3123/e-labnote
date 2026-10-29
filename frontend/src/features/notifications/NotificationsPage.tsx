import { useEffect, useState } from "react";
import { api, ApiError, newRequestKey } from "../../api/client";
import { issueResetLink, ResetLink, ResetLinkBox } from "../auth/ResetLinkBox";

type Item = {
  id: string; kind: string; read: boolean; accessible: boolean; title: string | null; display_number: string | null;
  revision_no: number | null; created_at: string; state: string; group: string;
  target_type: string; target_id: string | null; subject: string | null;
};

type Prefs = { muted_kinds: string[]; auto_read_processed: boolean; hide_read_after_days: number | null; grouping: "NOTE" | "TIME"; show_unread_badge: boolean };

export const KIND = new Map(Object.entries({ REVIEW_REQUESTED: "검토 요청", REVIEW_APPROVED: "승인", REVIEW_RETURNED: "반려", BACKUP_DUE: "백업할 때가 됐습니다", PASSWORD_RESET_REQUESTED: "암호 재설정 요청" }));
const STATE = new Map(Object.entries({ ACTION_NEEDED: "처리 필요", PROCESSED: "이미 처리됨", SUPERSEDED: "이전 버전(새 개정본 있음)", INFO: "안내", UNKNOWN: "" }));
const MUTABLE: [string, string][] = [["REVIEW_APPROVED", "승인 알림"], ["REVIEW_RETURNED", "반려 알림"]];

/** 앱 내 알림: 노트별 묶음 또는 시간순, 처리됨·이전 버전 구분, 읽음·설정은 사용자별. 접근권한이 사라진 노트는 제목·번호 없이 표시. */
export function NotificationsPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const reload = () => api.get<Item[]>("/notifications").then(setItems, () => setItems([]));
  useEffect(() => {
    void reload();
    api.get<Prefs>("/notifications/preferences").then(setPrefs, () => setPrefs(null));
  }, []);
  const markRead = (ids?: string[]) => api.post("/notifications/read", ids ? { ids } : {}, newRequestKey()).then(reload);

  const groups = new Map<string, Item[]>();

  if (prefs?.grouping === "TIME") groups.set("time", items);
  else for (const n of items) groups.set(n.group, [...(groups.get(n.group) ?? []), n]);
  const unread = items.filter((n) => !n.read).length;

  return (
    <main className="page">
      <h1>알림 보기</h1>
      <p>
        안 읽은 알림 {unread}건{" "}
        {unread > 0 && <button onClick={() => markRead()}>모두 읽음</button>}
      </p>
      {prefs && <Settings prefs={prefs} onSaved={(p) => { setPrefs(p); void reload(); }} />}
      {[...groups.entries()].map(([key, list]) => {
        const head = list[0];
        const unreadIds = list.filter((n) => !n.read).map((n) => n.id);
        const byTime = key === "time";
        const system = head.group === "system";
        const name = byTime ? "시간순 알림" : system ? "시스템 알림" : head.accessible ? `${head.display_number} 알림` : "접근할 수 없는 기록 알림";

        return (
          <section key={key} aria-label={name} className="panel">
            {!byTime && <><strong>{system ? "시스템 알림" : head.accessible ? `${head.display_number} · ${head.title}` : "접근할 수 없는 기록"}</strong>{" "}</>}
            <small>알림 {list.length}건{unreadIds.length ? ` · 안 읽음 ${unreadIds.length}건` : ""}</small>{" "}
            {unreadIds.length > 0 && <button onClick={() => markRead(unreadIds)}>이 묶음 읽음</button>}
            <ul>
              {list.map((n) => (
                <li key={n.id} style={{ fontWeight: n.read ? "normal" : "bold" }}>
                  {byTime && n.target_type === "note_revision" && (n.accessible ? `${n.display_number} · ` : "접근할 수 없는 기록 · ")}
                  {KIND.get(n.kind) ?? n.kind}{n.subject ? ` · ${n.subject}` : ""}{n.revision_no ? ` · v${n.revision_no}` : ""}
                  {STATE.get(n.state) && <span className="badge"> {STATE.get(n.state)}</span>}
                  {n.kind === "BACKUP_DUE" && <> <a href="#/operations">서버·백업 관리하기로</a></>}
                  {n.kind === "PASSWORD_RESET_REQUESTED" && n.accessible && <ResetRequest n={n} onDone={reload} />}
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

/** 재설정 요청 알림에서 바로 일회용 링크를 발급한다. 링크는 발급한 이 화면에만 한 번 보이고 알림 목록을 다시 읽어도 유지한다. */
function ResetRequest({ n, onDone }: { n: Item; onDone: () => void }) {
  const [link, setLink] = useState<ResetLink | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function issue() {
    setError("");
    setBusy(true);

    try {
      setLink(await issueResetLink(n.target_id!));
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ marginTop: 8, display: "grid", gap: 8, fontWeight: "normal" }}>
      {!link && n.state === "ACTION_NEEDED" && <div><button type="button" onClick={issue} disabled={busy}>링크 발급</button></div>}
      {link && <ResetLinkBox link={link} />}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function Settings({ prefs, onSaved }: { prefs: Prefs; onSaved: (p: Prefs) => void }) {
  const [draft, setDraft] = useState(prefs);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const set = (patch: Partial<Prefs>) => { setDraft({ ...draft, ...patch }); setDone(""); };

  async function save() {
    setError("");

    try {
      onSaved(await api.put<Prefs>("/notifications/preferences", draft, newRequestKey()));
      setDone("알림 설정을 저장했습니다.");
    } catch (e) {
      setError(e instanceof ApiError ? [e.message, ...Object.values(e.fields)].join(" ") : String(e));
    }
  }

  return (
    <details className="panel">
      <summary>알림 설정</summary>
      <fieldset>
        <legend>받을 알림</legend>
        <label style={{ display: "block" }}><input type="checkbox" checked disabled /> 검토 요청 알림(끌 수 없음)</label>
        {MUTABLE.map(([kind, label]) => (
          <label key={kind} style={{ display: "block" }}>
            <input type="checkbox" checked={!draft.muted_kinds.includes(kind)}
              onChange={(e) => set({ muted_kinds: e.target.checked ? draft.muted_kinds.filter((k) => k !== kind) : [...draft.muted_kinds, kind] })} /> {label}
          </label>
        ))}
      </fieldset>
      <label style={{ display: "block" }}>
        <input type="checkbox" checked={draft.auto_read_processed} onChange={(e) => set({ auto_read_processed: e.target.checked })} /> 이미 처리됐거나 이전 버전이 된 검토 요청은 읽은 것으로 보기
      </label>
      <label>
        읽은 알림 숨기기
        <select value={draft.hide_read_after_days ?? ""} onChange={(e) => set({ hide_read_after_days: e.target.value ? Number(e.target.value) : null })}>
          <option value="">숨기지 않음</option><option value="7">7일 뒤</option><option value="30">30일 뒤</option><option value="90">90일 뒤</option>
        </select>
      </label>
      <label>
        보기 방식
        <select value={draft.grouping} onChange={(e) => /* SAFETY: 선택지는 Prefs["grouping"] 값(NOTE·TIME)뿐이다. */ set({ grouping: e.target.value as Prefs["grouping"] })}>
          <option value="NOTE">노트별 묶음</option><option value="TIME">시간순</option>
        </select>
      </label>
      <label style={{ display: "block" }}>
        <input type="checkbox" checked={draft.show_unread_badge} onChange={(e) => set({ show_unread_badge: e.target.checked })} /> 메뉴에 안 읽은 알림 수 표시
      </label>
      <small className="caption">숨긴 알림도 기록은 지우지 않습니다. 이메일·메신저로는 보내지 않습니다.</small>
      <button className="primary" onClick={save}>설정 저장</button>
      {done && <p role="status">{done}</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
