import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "../../api/client";
import { NotificationSettings, type Prefs } from "../notifications/NotificationSettings";
import { LauncherIcon } from "./icons";
import { DEFAULT_LAYOUT, LAUNCHER, type Layout, type LauncherId } from "./registry";

type Props = {
  layout: Layout; failed: boolean; can: (a: string) => boolean; onSave: (l: Layout) => Promise<Layout>; onClose: () => void;
};

/** 화면 설정: 홈 아이콘 표시·순서(저장은 [홈 아이콘 저장]), 알림 설정(독립 저장). 저장하지 않고 닫으면 변경은 버린다. */
export function ScreenSettingsDialog({ layout, failed, can, onSave, onClose }: Props) {
  // 이 번들이 모르는 ID(오래된 탭 등)는 그리지도 저장하지도 않는다(서버는 PUT에서 알 수 없는 ID를 거부한다)
  const known = (l: Layout): Layout => {
    const ok = (id: string) => LAUNCHER.some((i) => i.id === id);

    return { order: l.order.filter(ok), hidden: l.hidden.filter(ok) };
  };

  const [draft, setDraft] = useState<Layout>(() => known(layout));
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [moved, setMoved] = useState("");
  const [done, setDone] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const refocus = useRef("");
  const edit = (next: Layout) => { setDraft(known(next)); setDone(""); setError(""); };

  // 맨 위/아래에 닿아 방금 누른 버튼이 잠기면 포커스가 body로 떨어지므로 반대 방향 버튼으로 옮긴다
  useEffect(() => {
    if (refocus.current) list.current?.querySelector<HTMLButtonElement>(`button[aria-label="${refocus.current}"]`)?.focus();
    refocus.current = "";
  }, [draft]);

  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    // 저장 중 버튼이 잠겨 포커스를 잃어도 Esc가 먹도록 문서에서 듣는다
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => { api.get<Prefs>("/notifications/preferences").then(setPrefs, () => setPrefs(null)); }, []);

  function move(id: LauncherId, by: -1 | 1) {
    const order = [...draft.order];
    const from = order.indexOf(id);

    const label = LAUNCHER.find((i) => i.id === id)?.label;
    const to = from + by;

    [order[from], order[to]] = [order[to], order[from]];

    if (to === 0 || to === order.length - 1) refocus.current = `${label} ${to === 0 ? "아래로" : "위로"}`;

    edit({ ...draft, order });
    setMoved(`${label}을(를) ${to + 1}번째로 옮겼습니다`);
  }

  async function save() {
    setBusy(true);
    setError("");

    try {
      edit(await onSave(draft));
      setDone("홈 아이콘 설정을 저장했습니다.");
    } catch (e) {
      setError(e instanceof ApiError ? [e.message, ...Object.values(e.fields)].join(" ") : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="dialog" aria-label="화면 설정" aria-modal="true" className="dialog settings-dialog">
      <section className="settings-section">
        <h2 ref={heading} tabIndex={-1}>홈 아이콘</h2>
        <ul className="settings-list" ref={list}>
          {draft.order.map((id, n) => {
            // 이 창은 검토 전용 세션에서는 열리지 않는다(spec 11장 O-18). draft는 known()으로 걸러져 항상 찾는다
            const item = LAUNCHER.find((i) => i.id === id)!;

            return (
              <li key={id}>
                <label>
                  <input type="checkbox" aria-label={`${item.label} 표시`} checked={!draft.hidden.includes(id)}
                    onChange={(e) => edit({ ...draft, hidden: e.target.checked ? draft.hidden.filter((h) => h !== id) : [...draft.hidden, id] })} />
                  <LauncherIcon id={id} />
                  {item.label}
                </label>
                {!item.show(false, can) && <small className="caption">권한 없음</small>}
                <button type="button" aria-label={`${item.label} 위로`} disabled={n === 0} onClick={() => move(id, -1)}>▲</button>
                <button type="button" aria-label={`${item.label} 아래로`} disabled={n === draft.order.length - 1} onClick={() => move(id, 1)}>▼</button>
              </li>
            );
          })}
        </ul>
        <p role="status" className="caption">{moved}</p>
        <div className="settings-actions">
          <button type="button" onClick={() => edit(DEFAULT_LAYOUT)}>기본값으로</button>
          <button type="button" className="primary" onClick={save} disabled={failed || busy}>홈 아이콘 저장</button>
        </div>
        {done && <p role="status">{done}</p>}
        {error && <p role="alert">{error}</p>}
      </section>
      <section className="settings-section">
        <h2>알림</h2>
        {prefs && <NotificationSettings prefs={prefs} onSaved={setPrefs} />}
      </section>
      <div className="settings-actions"><button type="button" onClick={onClose}>닫기</button></div>
    </div>
  );
}
