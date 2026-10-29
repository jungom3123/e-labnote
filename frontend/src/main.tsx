import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./styles.css";
import { api } from "./api/client";
import { LoginPage } from "./features/auth/LoginPage";
import { loadMe, logout, Me } from "./features/auth/session";
import { PermissionsPage } from "./features/permissions/PermissionsPage";
import { ProjectsPage } from "./features/projects/ProjectsPage";
import { CatalogPage } from "./features/catalog/CatalogPage";
import { FormulationTablePage } from "./features/formulation-table/FormulationTablePage";
import { AnalyticsPage } from "./features/analytics/AnalyticsPage";
import { TemplatesPage } from "./features/templates/TemplatesPage";
import { DailyWorkspace } from "./features/daily-notes/DailyWorkspace";
import { clearAllRecovery } from "./features/daily-notes/recoveryStore";
import { NotificationsPage } from "./features/notifications/NotificationsPage";
import { ReviewInbox } from "./features/reviews/ReviewInbox";
import { AuditPage } from "./features/history/AuditPage";
import { NoteHistoryPage } from "./features/history/NoteHistoryPage";
import { SearchPage } from "./features/search/SearchPage";
import { OperationsPage } from "./features/operations/OperationsPage";
import { ResetPasswordPage } from "./features/auth/ResetPasswordPage";
import { HomePage } from "./features/home/HomePage";
import { useHomeLayout } from "./features/home/layout";
import { LAUNCHER, visibleItems } from "./features/home/registry";
import { screenTitle, TopBar } from "./features/nav/TopBar";

type Caps = { grants: { action: string }[] };

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener("hashchange", on);

    return () => removeEventListener("hashchange", on);
  }, []);

  return hash;
}

function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const hash = useHash();
  useEffect(() => {
    loadMe().then(setMe, () => setMe(null));
  }, []);

  // 재설정 링크는 로그인 여부와 무관하게 연다
  if (hash.startsWith("#/reset-password")) return <ResetPasswordPage key={hash} />;

  if (me === undefined) return null;

  if (me === null) return <LoginPage onLogin={setMe} />;

  return <Signed me={me} hash={hash} onLogout={() => { clearAllRecovery(); logout().finally(() => setMe(null)); }} />;
}

/** 로그인한 뒤의 화면. 사용자가 바뀌면 새로 마운트되어 권한·배지·홈 배치를 다시 읽는다. */
function Signed({ me, hash, onLogout }: { me: Me; hash: string; onLogout: () => void }) {
  const [caps, setCaps] = useState<Caps | null>(null);
  const [badge, setBadge] = useState<{ unread: number; show_badge: boolean } | null>(null);
  // 홈 그리드와 "모든 화면" 팝오버가 같은 배치를 쓰도록 한 번만 읽는다
  const layout = useHomeLayout();
  useEffect(() => {
    api.get<Caps>("/me/capabilities").then(setCaps, () => setCaps(null));
  }, []);
  useEffect(() => {
    // 화면을 옮길 때마다 안 읽은 알림 수를 다시 읽는다(설정에서 끌 수 있음)
    api.get<{ unread: number; show_badge: boolean }>("/notifications/summary").then(setBadge, () => setBadge(null));
  }, [hash]);

  // 메뉴 표시는 편의일 뿐, 실제 권한·세션 모드는 서버가 매 요청 검사한다.
  const can = (a: string) => !!caps?.grants.some((g) => g.action === a);
  const reviewOnly = me.mode === "REVIEW_ONLY";
  const home = hash === "" || hash === "#/";
  // 검토 전용 세션이 작성·관리 주소를 직접 열면 안내만 한다(편의, 서버가 다시 거부)
  const blocked = reviewOnly && LAUNCHER.some((i) => i.href === hash && !i.show(true, () => true));

  return (
    <>
      {!home && <TopBar title={screenTitle(hash)} hash={hash} items={layout.loading ? null : visibleItems(layout.layout, reviewOnly, can)} badge={badge} userName={me.display_name} onLogout={onLogout} />}
      {reviewOnly && (
        <p role="status" aria-label="세션 모드" className="notice info" style={{ borderRadius: 0 }}>
          검토 전용 모드 · 열람·검색·검토·의견만 가능하며 작성·수정·내려받기·내보내기는 막혀 있습니다. 기기 종류를 강제로 통제하는 기능은 아닙니다.
        </p>
      )}
      {home && <HomePage me={me} reviewOnly={reviewOnly} can={can} badge={badge} onLogout={onLogout} layout={layout} />}
      {blocked && <main className="page"><p>이 화면은 검토 전용 모드에서 열 수 없습니다.</p></main>}
      {hash === "#/reviews" && <ReviewInbox />}
      {hash === "#/notifications" && <NotificationsPage />}
      {hash === "#/search" && <SearchPage />}
      {hash.startsWith("#/notes/") && (() => {
        const [noteId, , revisionId] = hash.slice("#/notes/".length).split("/");

        return <NoteHistoryPage key={hash} noteId={noteId} revisionId={revisionId} userId={me.id} reviewOnly={reviewOnly} />;
      })()}
      {!reviewOnly && (
        <>
          {hash === "#/daily" && <DailyWorkspace userId={me.id} />}
          {hash === "#/permissions" && <PermissionsPage canIssueReset={can("users.manage") && can("permissions.manage")} />}
          {hash === "#/audit" && <AuditPage />}
          {hash === "#/operations" && <OperationsPage />}
          {hash === "#/projects" && <ProjectsPage canCreate={can("projects.create")} />}
          {hash === "#/formulations" && <FormulationTablePage />}
          {hash === "#/analytics" && <AnalyticsPage />}
          {hash === "#/catalog" && <CatalogPage />}
          {hash === "#/templates" && <TemplatesPage />}
        </>
      )}
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
