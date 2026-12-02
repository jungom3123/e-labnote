import { useEffect, useRef, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { issueResetLink, ResetLink, ResetLinkBox } from "../auth/ResetLinkBox";
import { NotificationSettings, type Prefs } from "./NotificationSettings";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { showError, snackbar } from "../feedback/feedback";
import { Bone, Skeleton, SkeletonLines } from "../feedback/Skeleton";
import { UnreadBadge } from "../home/LauncherGrid";
import { LauncherIcon } from "../home/icons";
import { IconButton } from "../nav/IconButton";
import { NOTIFICATIONS_CHANGED, NotificationLine, type Item } from "./NotificationLine";
import { PageHead } from "../nav/PageHead";

const STATE = new Map(Object.entries({ ACTION_NEEDED: "", PROCESSED: "이미 처리됨", SUPERSEDED: "이전 버전(새 개정본 있음)", UNKNOWN: "" })); // 처리할 일(검토 요청 등)은 늘 처리가 필요하고, 정보가 없는 INFO도 배지를 그리지 않는다(A-170)

/** 앱 내 알림: 시스템·보고서·완료 구역, 처리됨·이전 버전 구분, 읽음·설정은 사용자별. 접근권한이 사라진 노트는 제목·번호 없이 표시. */
export function NotificationsPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [loaded, setLoaded] = useState(false); // 첫 응답(성공·실패)이 오기 전에는 빈 상태 문장을 그리지 않는다
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [settings, setSettings] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [pending, setPending] = useState(new Set<string>()); // 읽음 요청 중인 알림: 두 번 누름 방지
  const [links, setLinks] = useState<Record<string, ResetLink>>({}); // 발급한 재설정 링크: 알림이 완료 구역으로 옮겨 가도 남는다
  // 목록이 바뀌는 모든 길(읽음·설정 저장·링크 발급)에서 상단 종 숫자도 다시 읽게 한다
  const load = () => api.get<Item[]>("/notifications").then(setItems, () => setItems([])).finally(() => setLoaded(true));
  const reload = () => load().then(() => { window.dispatchEvent(new CustomEvent(NOTIFICATIONS_CHANGED, { detail: "page" })); });
  useEffect(() => {
    void reload();
    api.get<Prefs>("/notifications/preferences").then(setPrefs, () => setPrefs(null));
  }, []);

  // 상단 알림 팝오버에서 읽음 처리하면 목록만 다시 읽는다(자기가 낸 이벤트에는 반응하지 않는다)
  useEffect(() => {
    const onChange = (e: Event) => { if (e instanceof CustomEvent && e.detail === "popover") void load(); };

    window.addEventListener(NOTIFICATIONS_CHANGED, onChange);

    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, onChange);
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
    { name: "시스템", list: items.filter((n) => !n.read && n.target_type !== "note_revision" && n.target_type !== "ticket"), markable: true },
    { name: "티켓", list: items.filter((n) => !n.read && n.target_type === "ticket"), markable: true },
    { name: "보고서", list: items.filter((n) => !n.read && n.target_type === "note_revision"), markable: true },
    { name: "완료", list: done, markable: false },
  ];

  return (
    <div className="page">
      <PageHead title="알림" coach="받은 알림을 모아 봐요." meta={<UnreadBadge badge={{ unread, show_badge: true }} />}>
        {done.length > 0 && <div className="group"><button className="danger" data-coach="읽은 알림을 목록에서 영구히 정리해요." onClick={() => setClearing(true)}>완료된 알림 정리</button></div>}
        {unread > 0 && <div className="group"><button data-coach="안 읽은 알림을 한 번에 읽음으로 바꿔요." onClick={() => markRead()}>모두 읽음</button></div>}
        {prefs && <IconButton label="설정" icon={<LauncherIcon id="settings" />} popup="dialog" onClick={() => setSettings(true)} />}
      </PageHead>
      <div className="sections">
        {!loaded && (
          <Skeleton className="panel">
            <Bone kind="heading" short />
            <SkeletonLines />
          </Skeleton>
        )}
        {sections.flatMap(({ name, list, markable }) => {
          if (list.length === 0) return [];

          const unreadIds = list.filter((n) => !n.read).map((n) => n.id);

          return (
            <section key={name} aria-label={name} className="panel">
              <div className="panel-head">
                <h2>{name}</h2>
                {markable && unreadIds.length > 0 && <button onClick={() => markRead(unreadIds)}>이 묶음 읽음</button>}
              </div>
              <ul className="check-list">
                {list.map((n) => {
                  const state = STATE.get(n.state);

                  return (
                    <li key={n.id} className={n.read ? "read" : undefined}>
                      <NotificationLine n={n} busy={pending.has(n.id)} onRead={() => markRead([n.id])}>
                        {state && <span className="badge">{state}</span>}
                      </NotificationLine>
                      {n.kind === "PASSWORD_RESET_REQUESTED" && n.accessible && <ResetRequest n={n} link={links[n.id] ?? null} onLink={(l) => setLinks((m) => ({ ...m, [n.id]: l }))} onDone={reload} />}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {loaded && items.length === 0 && <p>알림이 없어요.</p>}
      </div>
      {settings && prefs && <SettingsDialog prefs={prefs} onSaved={(p) => { setPrefs(p); void reload(); snackbar("알림 설정을 저장했어요."); }} onClose={() => setSettings(false)} />}
      {clearing && (
        <ConfirmDialog title={`완료된 알림 ${done.length}건을 정리할까요?`} detail="정리한 알림은 다시 볼 수 없어요." confirmLabel="정리" onClose={() => setClearing(false)}
          onConfirm={async () => {
            try {
              const r = await api.post<{ cleared: number }>("/notifications/clear", {}, newRequestKey());

              await reload();
              snackbar(`알림 ${r.cleared}건을 정리했어요.`);
            } catch (e) {
              showError(e);
            }
          }} />
      )}
    </div>
  );
}

/** 재설정 요청 알림에서 바로 일회용 링크를 발급한다. 링크는 발급한 이 화면에만 한 번 보이고 알림 목록을 다시 읽어도 유지한다. */
function ResetRequest({ n, link, onLink, onDone }: { n: Item; link: ResetLink | null; onLink: (l: ResetLink) => void; onDone: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function issue() {
    setError("");
    setBusy(true);

    try {
      onLink(await issueResetLink(n.target_id!));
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
