import { useCallback, useRef, useState } from "react";
import type { Me } from "../auth/session";
import { ConnectionSignal } from "../connection/ConnectionSignal";
import { LauncherGrid, type Unread } from "./LauncherGrid";
import type { useHomeLayout } from "./layout";
import { RecentNotifications } from "./RecentNotifications";
import { ScreenSettingsDialog } from "./ScreenSettingsDialog";
import { visibleItems } from "./registry";

type Props = {
  me: Me; reviewOnly: boolean; can: (a: string) => boolean; badge: Unread | null; onLogout: () => void;
  layout: ReturnType<typeof useHomeLayout>;
};

// 표시용 오늘 날짜. 업무일·서버 기록시각과 무관하다(규칙 8).
const TODAY = new Intl.DateTimeFormat("ko-KR", { dateStyle: "full", timeZone: "Asia/Seoul" });

/** 1단계 홈: 머리줄, 런처 그리드, 최근 알림. 런처 표시는 편의일 뿐 권한은 서버가 검사한다. */
export function HomePage({ me, reviewOnly, can, badge, onLogout, layout }: Props) {
  const [settings, setSettings] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => { setSettings(false); trigger.current?.focus(); }, []);

  return (
    <>
      <header className="app-header home-head">
        <h1 className="home-date">{TODAY.format(new Date())}</h1>
        <span className="home-name">{me.display_name}님</span>
        <span className="home-actions">
          <ConnectionSignal />
          <button onClick={onLogout}>로그아웃</button>
          {!reviewOnly && <button type="button" ref={trigger} disabled={layout.loading} onClick={() => setSettings(true)}>화면 설정</button>}
        </span>
      </header>
      {layout.failed && <p className="notice info" style={{ borderRadius: 0 }}>화면 설정을 불러오지 못해 기본 배치로 보여 줍니다.</p>}
      {settings && !reviewOnly && <ScreenSettingsDialog layout={layout.layout} failed={layout.failed} can={can} onSave={layout.save} onClose={close} />}
      <main className="page home">
        <div>{!layout.loading && <LauncherGrid items={visibleItems(layout.layout, reviewOnly, can)} badge={badge} />}</div>
        <RecentNotifications />
      </main>
    </>
  );
}
