import { useEffect, useRef, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { issueResetLink, ResetLink, ResetLinkBox } from "../auth/ResetLinkBox";
import { NotificationSettings, type Prefs } from "./NotificationSettings";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { showError, snackbar } from "../feedback/feedback";
import { UnreadBadge } from "../home/LauncherGrid";
import { LauncherIcon } from "../home/icons";
import { IconButton } from "../nav/IconButton";
import { PageHead } from "../nav/PageHead";

type Item = {
  id: string; kind: string; read: boolean; accessible: boolean; title: string | null; display_number: string | null;
  revision_no: number | null; created_at: string; state: string; group: string;
  target_type: string; target_id: string | null; note_id: string | null; subject: string | null;
};

export const KIND = new Map(Object.entries({ REVIEW_REQUESTED: "검토 요청", REVIEW_APPROVED: "승인", REVIEW_RETURNED: "반려", BACKUP_DUE: "백업할 때가 됐습니다", PASSWORD_RESET_REQUESTED: "암호 재설정 요청" }));
const STATE = new Map(Object.entries({ ACTION_NEEDED: "처리 필요", PROCESSED: "이미 처리됨", SUPERSEDED: "이전 버전(새 개정본 있음)", UNKNOWN: "" })); // 정보가 없는 INFO는 배지를 그리지 않는다

const TIME = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" }); // YYYY-MM-DD HH:mm

/** 읽음 처리가 끝나면 알린다: 상단 종 아이콘의 안 읽은 수를 다시 읽는다. */
export const NOTIFICATIONS_CHANGED = "eln:notifications-changed";

/** 앱 내 알림: 시스템·보고서·완료 구역, 처리됨·이전 버전 구분, 읽음·설정은 사용자별. 접근권한이 사라진 노트는 제목·번호 없이 표시. */
export function NotificationsPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [settings, setSettings] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [pending, setPending] = useState(new Set<string>()); // 읽음 요청 중인 알림: 두 번 누름 방지
  // 목록이 바뀌는 모든 길(읽음·설정 저장·링크 발급)에서 상단 종 숫자도 다시 읽게 한다
  const reload = () => api.get<Item[]>("/notifications").then(setItems, () => setItems([])).then(() => { window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED)); });
  useEffect(() => {
    void reload();
    api.get<Prefs>("/notifications/preferences").then(setPrefs, () => setPrefs(null));
  }, []);

  const markRead = (ids?: string[]) => {
    if (ids) setPending((s) => new Set([...s, ...ids]));

    return api.post("/notifications/read", ids ? { ids } : {}, newRequestKey()).then(reload, (e) => { showError(e); }).finally(() => {
      if (ids) setPending((s) => new Set([...s].filter((id) => !ids.includes(id))));
    });
  };

  const unread = items.filter((n) => !n.read).length;
  const done = items.filter((n) => n.read);
  const sections: { name: string; list: Item[]; markable: boolean }[] = [
    { name: "시스템", list: items.filter((n) => !n.read && n.target_type !== "note_revision"), markable: true },
    { name: "보고서", list: items.filter((n) => !n.read && n.target_type === "note_revision"), markable: true },
    { name: "완료", list: done, markable: false },
  ];

  return (
    <main className="page">
      <PageHead title="알림 보기" coach="받은 알림을 모아 봅니다." meta={<UnreadBadge badge={{ unread, show_badge: true }} />}>
        {done.length > 0 && <div className="group"><button className="danger" data-coach="읽은 알림을 목록에서 영구히 정리합니다." onClick={() => setClearing(true)}>완료된 알림 정리</button></div>}
        {unread > 0 && <div className="group"><button data-coach="안 읽은 알림을 한 번에 읽음으로 바꿉니다." onClick={() => markRead()}>모두 읽음</button></div>}
        {prefs && <IconButton label="설정" icon={<LauncherIcon id="settings" />} popup="dialog" onClick={() => setSettings(true)} />}
      </PageHead>
      <div className="sections" data-section="알림 목록">
        {sections.filter((x) => x.list.length > 0).map(({ name, list, markable }) => {
          const unreadIds = list.filter((n) => !n.read).map((n) => n.id);

          return (
            <section key={name} aria-label={name} className="panel">
              <div className="panel-head">
                <h2>{name}</h2>
                {markable && unreadIds.length > 0 && <button onClick={() => markRead(unreadIds)}>이 묶음 읽음</button>}
              </div>
              <ul className="check-list">
                {list.map((n) => {
                  const report = n.target_type === "note_revision";
                  const kind = KIND.get(n.kind) ?? n.kind;
                  const text = report
                    ? (n.accessible ? `${kind} · ${n.display_number} · ${n.title} · v${n.revision_no}` : `${kind} · 접근할 수 없는 기록`)
                    : `${kind}${n.subject ? ` · ${n.subject}` : ""}`;
                  const state = STATE.get(n.state);
                  const href = !n.accessible ? null
                    : report && n.note_id && n.target_id ? { to: `#/notes/${n.note_id}/revisions/${n.target_id}`, label: "보고서로 이동" }
                    : n.kind === "BACKUP_DUE" ? { to: "#/operations", label: "서버·백업 관리하기로 이동" }
                    : n.kind === "PASSWORD_RESET_REQUESTED" ? { to: "#/permissions", label: "사용자·권한 설정하기로 이동" } : null;

                  return (
                    <li key={n.id} className={n.read ? "read" : undefined}>
                      <label className="check-label">
                        <input type="checkbox" aria-label={`${text} 읽음`} checked={n.read} disabled={n.read || pending.has(n.id)} onChange={() => markRead([n.id])} />
                        <span className={n.read ? "check-text" : "check-text unread"}>{text}</span>
                      </label>
                      <time dateTime={n.created_at}>{TIME.format(new Date(n.created_at))}</time>
                      {state && <span className={n.state === "ACTION_NEEDED" ? "badge info" : "badge"}>{state}</span>}
                      {href && <IconButton label={href.label} href={href.to} icon={<LauncherIcon id="open" />} />}
                      {n.kind === "PASSWORD_RESET_REQUESTED" && n.accessible && <ResetRequest n={n} onDone={reload} />}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {items.length === 0 && <p>알림이 없습니다.</p>}
      </div>
      {settings && prefs && <SettingsDialog prefs={prefs} onSaved={(p) => { setPrefs(p); void reload(); snackbar("알림 설정을 저장했습니다."); }} onClose={() => setSettings(false)} />}
      {clearing && (
        <ConfirmDialog title={`완료된 알림 ${done.length}건을 정리할까요?`} detail="정리한 알림은 다시 볼 수 없습니다." confirmLabel="정리" onClose={() => setClearing(false)}
          onConfirm={async () => {
            try {
              const r = await api.post<{ cleared: number }>("/notifications/clear", {}, newRequestKey());

              await reload();
              snackbar(`알림 ${r.cleared}건을 정리했습니다.`);
            } catch (e) {
              showError(e);
            }
          }} />
      )}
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
      setError(showError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      {!link && n.state === "ACTION_NEEDED" && <div><button type="button" onClick={issue} disabled={busy}>링크 발급</button></div>}
      {link && <ResetLinkBox link={link} />}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

/** 알림 설정 창: 열 때마다 저장된 값에서 다시 시작한다(열 때만 그린다). */
function SettingsDialog({ prefs, onSaved, onClose }: { prefs: Prefs; onSaved: (p: Prefs) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);

  return (
    <dialog ref={dialog} className="modal" aria-label="알림 설정" onClose={onClose}>
      <NotificationSettings prefs={prefs} onCancel={() => dialog.current?.close()} onSaved={(p) => { onSaved(p); dialog.current?.close(); }} />
    </dialog>
  );
}
