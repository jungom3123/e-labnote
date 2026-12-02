import { StrictMode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./styles.css";
import { api } from "./api/client";
import { LoginPage } from "./features/auth/LoginPage";
import { applyTheme } from "./features/theme/theme";
import { loadMe, logout, Me } from "./features/auth/session";
import { PermissionsPage } from "./features/permissions/PermissionsPage";
import { ProjectsPage } from "./features/projects/ProjectsPage";
import { ExperimentDetailPage } from "./features/experiments/ExperimentDetailPage";
import { CatalogPage } from "./features/catalog/CatalogPage";
import { FormulationTablePage } from "./features/formulation-table/FormulationTablePage";
import { ComparisonPage } from "./features/analytics/ComparisonPage";
import { TemplatesPage } from "./features/templates/TemplatesPage";
import { ReportsPage } from "./features/reports/ReportsPage";
import { ReportEditPage } from "./features/reports/ReportEditPage";
import { clearAllRecovery } from "./features/daily-notes/recoveryStore";
import { NOTIFICATIONS_CHANGED } from "./features/notifications/NotificationLine";
import { NotificationsPage } from "./features/notifications/NotificationsPage";
import { ReviewInbox } from "./features/reviews/ReviewInbox";
import { AuditPage } from "./features/history/AuditPage";
import { NoteHistoryPage } from "./features/history/NoteHistoryPage";
import { SearchPage } from "./features/search/SearchPage";
import { OperationsPage } from "./features/operations/OperationsPage";
import { OverviewPage } from "./features/overview/OverviewPage";
import { ResetPasswordPage } from "./features/auth/ResetPasswordPage";
import { CoachMarks } from "./features/coach/CoachMarks";
import { HomePage } from "./features/home/HomePage";
import { ScreenSettingsDialog } from "./features/home/ScreenSettingsDialog";
import { useHomeLayout } from "./features/home/layout";
import { blockOf, LAUNCHER, orderedItems, shortcutItems, type LauncherItem, type Roles } from "./features/home/registry";
import { TicketDetailPage, TicketLinkDialog } from "./features/tickets/TicketDetailPage";
import { TicketsPage } from "./features/tickets/TicketsPage";
import { tabTitle, TopBar } from "./features/nav/TopBar";
import { SidebarDrawer } from "./features/nav/SidebarDrawer";
import { TabSidebar } from "./features/workspace/TabSidebar";
import { ViewTools } from "./features/workspace/ViewTools";
import { clearWorkspace, useWorkspace, Workspace } from "./features/workspace/Workspace";
import { dismiss, snackbar } from "./features/feedback/feedback";
import { Feedback, Snackbar } from "./features/feedback/FeedbackHost";

type Caps = { policy_version: string; authz_epoch: number; roles: Roles };

// 메뉴 표시는 편의일 뿐, 실제 권한·세션 모드는 서버가 매 요청 검사한다. 권한을 못 읽었으면(null) 아무 권한도 없는 것으로 본다.
const NO_ROLES: Roles = { manager: false, approver: false, author: false };
const rolesOf = (caps: Caps | null | undefined): Roles => caps?.roles ?? NO_ROLES;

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
  return <><Feedback /><Gate /></>;
}

function Gate() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const hash = useHash();
  useEffect(() => {
    loadMe().then(setMe, () => setMe(null));
  }, []);

  // 재설정 링크는 로그인 여부와 무관하게 연다
  if (hash.startsWith("#/reset-password")) return <ResetPasswordPage key={hash} />;

  if (me === undefined) return null;

  if (me === null) return <LoginPage onLogin={setMe} />;

  return <Signed me={me} hash={hash} onLogout={() => { clearAllRecovery(); clearWorkspace(); logout().finally(() => { dismiss("banner"); setMe(null); }); }} />;
}

/** 로그인한 뒤의 화면. 사용자가 바뀌면 새로 마운트되어 권한·배지·홈 배치를 다시 읽는다. */
function Signed({ me, hash, onLogout }: { me: Me; hash: string; onLogout: () => void }) {
  // undefined: 읽는 중, null: 못 읽음
  const [caps, setCaps] = useState<Caps | null | undefined>(undefined);
  const capsSeq = useRef(0); // 겹친 다시 읽기에서 늦게 온 옛 응답이 새 값을 덮지 않게
  const noticeSeq = useRef(0); // 안내를 띄운 마지막 누르기
  const [badge, setBadge] = useState<{ unread: number; show_badge: boolean } | null>(null);
  // 홈 그리드와 "모든 화면" 팝오버가 같은 배치를 쓰도록 한 번만 읽는다
  const layout = useHomeLayout();
  const [settings, setSettings] = useState(false);
  const [tour, setTour] = useState<HTMLElement | null>(null); // 사용 방법이 도는 범위
  const [launcherEdit, setLauncherEdit] = useState(false); // 설정에서 홈 편집 모드를 요청했다
  const [editing, setEditing] = useState(false); // 홈이 편집 모드다
  const menuAfterRoute = useRef(false); // 서랍에서 탭을 골랐다: 화면이 바뀐 뒤 새로 그려진 ☰으로 포커스를 돌린다

  // 4초 안내(흐린 타일·탭 한도·탭 새로 고침이 같이 쓴다) = 스낵바
  const flash = snackbar;

  // 내 것이 아닌 작업 공간 값(로그아웃 없이 끝난 세션이 남긴 것)은 지운다
  useEffect(() => clearWorkspace(me.id), []);

  const ws = useWorkspace(me.id, hash, tabTitle, flash);

  // 권한은 프로젝트·자료 생성 등으로 늘 수 있어 화면을 옮길 때마다 다시 읽는다. 다시 읽기가 실패하면 마지막 값을 둔다
  const loadCaps = () => {
    const n = ++capsSeq.current;

    return api.get<Caps>("/me/capabilities").then(
      (c) => {
        if (n === capsSeq.current) setCaps(c);

        return c;
      },
      () => {
        if (n === capsSeq.current) setCaps((c) => c ?? null);

        return null;
      },
    );
  };

  useEffect(() => { loadCaps(); }, [hash]);
  useEffect(() => {
    if (menuAfterRoute.current) document.querySelector<HTMLElement>('.app-header [aria-label="메뉴"]')?.focus();

    menuAfterRoute.current = false;

    // 홈을 떠나면 편집 모드도 끝난다(HomePage가 사라져 끝 알림이 오지 않는다)
    if (hash !== "" && hash !== "#/") setEditing(false);
  }, [hash]);
  useEffect(() => {
    // 화면을 옮길 때마다, 알림 화면에서 읽음 처리를 할 때마다 안 읽은 알림 수를 다시 읽는다(설정에서 끌 수 있음)
    const load = () => api.get<{ unread: number; show_badge: boolean }>("/notifications/summary").then(setBadge, () => setBadge(null));

    load();
    window.addEventListener(NOTIFICATIONS_CHANGED, load);

    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, load);
  }, [hash]);

  const reviewOnly = me.mode === "REVIEW_ONLY";
  const home = hash === "" || hash === "#/";
  const ready = !layout.loading && caps !== undefined;
  const block = (i: LauncherItem) => blockOf(i, reviewOnly, rolesOf(caps));

  /**
   * 흐린 타일을 누르면(A-46) 바로 4초 안내. 새로 누르면 안내를 바꾸고 시간을 다시 잰다.
   * 권한 때문이면 뒤에서 권한을 다시 읽어, 그새 생겼고 그 뒤 다른 타일을 누르지 않았으면 안내를 지우고 연다.
   */
  async function onBlocked(i: LauncherItem) {
    const why = block(i);
    const n = ++noticeSeq.current;

    snackbar(why === "mode" ? "검토 전용 모드에서는 열 수 없는 화면이에요." : "접근 권한이 없는 화면이에요.");

    if (why !== "permission" || blockOf(i, reviewOnly, rolesOf(await loadCaps())) || n !== noticeSeq.current) return;

    dismiss("snack");
    location.hash = i.href;
  }

  const anyRole = rolesOf(caps).author || rolesOf(caps).approver || rolesOf(caps).manager; // tickets.write(D-87)

  // 화면 고르기. 열린 탭마다 자기 주소로 부른다(T34). 검토 전용 세션이 작성·관리 주소를 열면 안내만 한다(편의, 서버가 다시 거부)
  const screenFor = (h: string) => {
    const blocked = reviewOnly && (LAUNCHER.some((i) => i.href === h && !i.review) || h.startsWith("#/experiments/") || h.startsWith("#/reports/"));
    const author = rolesOf(caps).author;

    if (blocked) return <div className="page"><p>이 화면은 검토 전용 모드에서 열 수 없어요.</p></div>;

    if (h === "#/reviews") return <ReviewInbox />;

    if (h === "#/notifications") return <NotificationsPage />;

    if (h === "#/search") return <SearchPage reviewOnly={reviewOnly} />;

    if (h.startsWith("#/notes/")) {
      const [noteId, , revisionId] = h.slice("#/notes/".length).split("/");

      return <NoteHistoryPage key={h} noteId={noteId} revisionId={revisionId} userId={me.id} userName={me.display_name} reviewOnly={reviewOnly} />;
    }

    if (h === "#/tickets") return <TicketsPage canWrite={!reviewOnly && anyRole} isManager={!reviewOnly && rolesOf(caps).manager} userId={me.id} userName={me.display_name} />;

    if (h.startsWith("#/tickets/")) return <TicketDetailPage key={h} ticketKey={decodeURIComponent(h.slice("#/tickets/".length))} canWrite={!reviewOnly && anyRole} userId={me.id} userName={me.display_name} />;

    if (reviewOnly) return null;

    if (h === "#/daily") return <ReportsPage canWrite={author} />;

    if (h.startsWith("#/reports/")) return <ReportEditPage key={h} noteId={h.slice("#/reports/".length)} userId={me.id} />;

    if (h === "#/permissions") return <PermissionsPage />;

    if (h === "#/audit") return <AuditPage />;

    if (h === "#/operations") return <OperationsPage />;

    if (h === "#/overview") return <OverviewPage />;

    if (h === "#/projects") return <ProjectsPage isManager={rolesOf(caps).manager} />;

    if (h === "#/formulations") return <FormulationTablePage canWrite={author} userId={me.id} />;

    if (h.startsWith("#/formulations/")) return <FormulationTablePage key={h} canWrite={author} userId={me.id} focus={h.slice("#/formulations/".length)} />;

    if (h === "#/analytics") return <ComparisonPage userId={me.id} canWrite={author} />;

    if (h === "#/catalog") return <CatalogPage userId={me.id} canWrite={author} />;

    if (h.startsWith("#/experiments/")) return <ExperimentDetailPage key={h} experimentId={h.slice("#/experiments/".length)} userId={me.id} userName={me.display_name} canWrite={author} />;

    if (h === "#/templates") return <TemplatesPage canWrite={author} isManager={rolesOf(caps).manager} />;

    return null;
  };

  const notice = reviewOnly && (
    <p role="status" aria-label="세션 모드" className="notice info">
      검토 전용 모드 · 열람·검색·검토·의견만 가능하며 작성·수정·내려받기·내보내기는 막혀 있어요. 기기 종류를 강제로 통제하는 기능은 아니에요.
    </p>
  );

  // 창·사용 방법이 닫히면 포커스를 연 버튼으로 돌린다. 좁은 화면에서는 서랍이 닫혀 있어 ☰으로 간다
  const refocus = (foot: "help" | "settings") => setTimeout(() => document.querySelector<HTMLElement>(ws.narrow ? '.app-header [aria-label="메뉴"]' : `#tab-sidebar [data-foot="${foot}"]`)?.focus(), 0);

  // 범위: 초점 칸, 홈이면 홈 본문. 사이드바는 설명하지 않는다
  const startTour = () => setTour(home ? document.querySelector<HTMLElement>("main.page.home") : document.getElementById(`pane-${ws.split ? ws.ws.focus : 0}`));

  const reorder = () => {
    setSettings(false);
    setLauncherEdit(true);

    if (!home) location.hash = "#/";
  };

  const closeSettings = () => { setSettings(false); refocus("settings"); };
  const bar = (onClose?: () => void) => <TabSidebar w={ws} me={me} reviewOnly={reviewOnly} settingsDisabled={layout.loading || (editing && home)} onHelp={() => { menuAfterRoute.current = false; startTour(); }} onSettings={() => { menuAfterRoute.current = false; setSettings(true); }} onLogout={onLogout} shortcuts={ready ? shortcutItems(layout.layout) : null} block={block} onBlocked={onBlocked} onClose={onClose && (() => { menuAfterRoute.current = location.hash !== hash; onClose(); })} />;
  const drawer = ws.narrow && <SidebarDrawer>{(close) => bar(close)}</SidebarDrawer>;

  return (
    <>
      <div className="app-frame">
        {!ws.narrow && bar()}
        <div className="app-main">
          {/* 화면에서는 안내를 머리줄 안에 둬 머리줄 높이(--header-h)에 들어가게 한다 */}
          {!home && <TopBar hash={hash} items={ready ? orderedItems(layout.layout) : null} badge={badge} block={block} onBlocked={onBlocked} menu={drawer} tools={<ViewTools w={ws} />}>{notice}</TopBar>}
          {home && notice}
          {home && <HomePage reviewOnly={reviewOnly} badge={badge} layout={layout} ready={ready} block={block} onBlocked={onBlocked} menu={drawer} editRequested={launcherEdit} onEditStarted={() => { setLauncherEdit(false); setEditing(true); }} onEditEnded={() => { setEditing(false); refocus("settings"); }} />}
          <Workspace w={ws} render={(h) => screenFor(h)} />
        </div>
      </div>
      {settings && !reviewOnly && (
        <ScreenSettingsDialog me={me} failed={layout.failed} layout={layout.layout} onShortcuts={(ids) => layout.save({ order: layout.layout.order, hidden: [], shortcuts: ids })} anchor={ws.narrow ? null : document.querySelector<HTMLElement>('#tab-sidebar [data-foot="settings"]')} onReorder={reorder} onClose={closeSettings} />
      )}
      <TicketLinkDialog canWrite={!reviewOnly && anyRole} userId={me.id} userName={me.display_name} />
      {tour && createPortal(<CoachMarks root={tour} onClose={() => { setTour(null); refocus("help"); }} />, document.body)}
      <Snackbar />
    </>
  );
}

applyTheme();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
