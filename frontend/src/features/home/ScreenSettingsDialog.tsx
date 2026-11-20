import { useEffect, useRef, useState } from "react";
import { api } from "../../api/client";
import { NotificationSettings, type Prefs } from "../notifications/NotificationSettings";

type Props = { failed: boolean; onReorder: () => void; onClose: () => void };

/** 화면 설정: 홈 아이콘 순서 변경(홈 그리드 편집 모드로 넘김, A-45), 알림 설정(독립 저장). */
export function ScreenSettingsDialog({ failed, onReorder, onClose }: Props) {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    // 저장 중 버튼이 잠겨 포커스를 잃어도 Esc가 먹도록 문서에서 듣는다
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => { api.get<Prefs>("/notifications/preferences").then(setPrefs, () => setPrefs(null)); }, []);

  return (
    <div role="dialog" aria-label="화면 설정" aria-modal="true" className="dialog settings-dialog">
      <section className="settings-section">
        <h2 ref={heading} tabIndex={-1}>홈 아이콘</h2>
        {/* 배치를 못 읽었으면 기본값에서 시작한 순서로 저장된 배치를 덮어쓰지 않게 막는다 */}
        <div className="settings-actions"><button type="button" onClick={onReorder} disabled={failed}>홈 아이콘 순서 변경</button></div>
      </section>
      <section className="settings-section">
        <h2>알림</h2>
        {prefs && <NotificationSettings prefs={prefs} onSaved={setPrefs} onClose={onClose} />}
      </section>
      {/* 알림 설정을 못 읽었을 때만 창이 닫기를 따로 둔다. 읽었으면 닫기·설정 저장이 알림 설정 맨 아래 한 줄에 있다 */}
      {!prefs && <div className="settings-actions"><button type="button" onClick={onClose}>닫기</button></div>}
    </div>
  );
}
