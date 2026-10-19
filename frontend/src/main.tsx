import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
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
import { UsersPage } from "./features/accounts/UsersPage";
import { SetupChecklist } from "./features/accounts/SetupChecklist";
import { AccountPage, SetupPasswordPage } from "./features/accounts/PasswordPages";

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

/** 현재 화면 메뉴에 aria-current="page"를 붙인다(시각 강조와 보조기기 안내를 함께). */
function markCurrent(hash: string) {
  return (el: HTMLElement | null) => {
    if (!el) return;
    const here = hash === "" ? "#/" : hash.startsWith("#/notes/") ? "" : hash;
    el.querySelectorAll("a").forEach((a) => {
      if (a.getAttribute("href") === here) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
  };
}

function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [caps, setCaps] = useState<Caps | null>(null);
  const [badge, setBadge] = useState<{ unread: number; show_badge: boolean } | null>(null);
  const hash = useHash();
  useEffect(() => {
    loadMe().then(setMe, () => setMe(null));
  }, []);
  useEffect(() => {
    if (me) api.get<Caps>("/me/capabilities").then(setCaps, () => setCaps(null));
  }, [me]);
  useEffect(() => {
    // 화면을 옮길 때마다 안 읽은 알림 수를 다시 읽는다(설정에서 끌 수 있음)
    if (me) api.get<{ unread: number; show_badge: boolean }>("/notifications/summary").then(setBadge, () => setBadge(null));
  }, [me, hash]);

  // 암호 설정 링크는 로그인 여부와 상관없이 연다(관리자가 같은 브라우저로 시험해 볼 수도 있다)
  if (hash.startsWith("#/setup")) return <SetupPasswordPage query={hash.slice(hash.indexOf("?") + 1)} />;

  if (me === undefined) return null;

  if (me === null) return <LoginPage onLogin={setMe} />;
  // 메뉴 표시는 편의일 뿐, 실제 권한·세션 모드는 서버가 매 요청 검사한다.
  const can = (a: string) => !!caps?.grants.some((g) => g.action === a);
  const reviewOnly = me.mode === "REVIEW_ONLY";
  const home = hash === "" || hash === "#/";

  return (
    <>
      <header className="app-header" ref={markCurrent(hash)}>
        {!reviewOnly && <a href="#/">하루 작성</a>}
        <a href="#/search">검색</a>
        <a href="#/reviews">검토함</a>
        <a href="#/notifications">
          알림
          {badge?.show_badge && badge.unread > 0 && <span className="badge info" aria-label={`안 읽은 알림 ${badge.unread}건`}> {badge.unread}</span>}
        </a>
        {!reviewOnly && (
          <>
            <a href="#/projects">프로젝트</a>
            <a href="#/formulations">배합표</a>
            <a href="#/analytics">집계</a>
            <a href="#/catalog">자료실</a>
            <a href="#/templates">템플릿</a>
            {can("users.manage") && <a href="#/users">사용자</a>}
            {(can("permissions.manage") || can("users.manage")) && <a href="#/permissions">권한 관리</a>}
            {can("audit.read") && <a href="#/audit">감사기록</a>}
            {can("operations.view") && <a href="#/operations">운영</a>}
          </>
        )}
        <a className="user" href="#/account" title="내 계정·암호 변경">{me.display_name}님</a>
        <button onClick={() => { clearAllRecovery(); logout().finally(() => setMe(null)); }}>로그아웃</button>
      </header>
      {reviewOnly && (
        <p role="status" aria-label="세션 모드" className="notice info" style={{ borderRadius: 0 }}>
          검토 전용 모드 · 열람·검색·검토·의견만 가능하며 작성·수정·내려받기·내보내기는 막혀 있습니다. 기기 종류를 강제로 통제하는 기능은 아닙니다.
        </p>
      )}
      {home && (reviewOnly ? <ReviewInbox /> : <DailyWorkspace userId={me.id} />)}
      {/* 응답을 기다렸다가 나타나므로 본문 아래에 둔다(위에 끼면 ‘노트 추가’ 등 버튼이 밀려 클릭이 빗나간다) */}
      {home && !reviewOnly && can("users.manage") && <SetupChecklist />}
      {hash === "#/reviews" && <ReviewInbox />}
      {hash === "#/notifications" && <NotificationsPage />}
      {hash === "#/search" && <SearchPage />}
      {hash === "#/account" && <AccountPage name={me.display_name} login={me.login_name} />}
      {hash.startsWith("#/notes/") && (() => {
        const [noteId, , revisionId] = hash.slice("#/notes/".length).split("/");

        return <NoteHistoryPage key={hash} noteId={noteId} revisionId={revisionId} userId={me.id} reviewOnly={reviewOnly} />;
      })()}
      {!reviewOnly && (
        <>
          {hash === "#/users" && <UsersPage />}
          {hash === "#/permissions" && <PermissionsPage />}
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
