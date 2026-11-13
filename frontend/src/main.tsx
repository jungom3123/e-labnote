import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./styles.css";
import { api } from "./api/client";
import { LoginPage } from "./features/auth/LoginPage";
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
import { NotificationsPage } from "./features/notifications/NotificationsPage";
import { ReviewInbox } from "./features/reviews/ReviewInbox";
import { AuditPage } from "./features/history/AuditPage";
import { NoteHistoryPage } from "./features/history/NoteHistoryPage";
import { SearchPage } from "./features/search/SearchPage";
import { OperationsPage } from "./features/operations/OperationsPage";
import { ResetPasswordPage } from "./features/auth/ResetPasswordPage";
import { HomePage } from "./features/home/HomePage";
import { useHomeLayout } from "./features/home/layout";
import { blockOf, LAUNCHER, orderedItems, type LauncherItem, type Roles } from "./features/home/registry";
import { screenTitle, TopBar } from "./features/nav/TopBar";
import { TabBar } from "./features/workspace/TabBar";
import { clearWorkspace, useWorkspace, Workspace } from "./features/workspace/Workspace";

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
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const hash = useHash();
  useEffect(() => {
    loadMe().then(setMe, () => setMe(null));
  }, []);

  // 재설정 링크는 로그인 여부와 무관하게 연다
  if (hash.startsWith("#/reset-password")) return <ResetPasswordPage key={hash} />;

  if (me === undefined) return null;

  if (me === null) return <LoginPage onLogin={setMe} />;

  return <Signed me={me} hash={hash} onLogout={() => { clearAllRecovery(); clearWorkspace(); logout().finally(() => setMe(null)); }} />;
}

/** 로그인한 뒤의 화면. 사용자가 바뀌면 새로 마운트되어 권한·배지·홈 배치를 다시 읽는다. */
function Signed({ me, hash, onLogout }: { me: Me; hash: string; onLogout: () => void }) {
  // undefined: 읽는 중, null: 못 읽음
  const [caps, setCaps] = useState<Caps | null | undefined>(undefined);
  const [notice, setNotice] = useState("");
  const noticeTimer = useRef<number>();
  const capsSeq = useRef(0); // 겹친 다시 읽기에서 늦게 온 옛 응답이 새 값을 덮지 않게
  const noticeSeq = useRef(0); // 안내를 띄운 마지막 누르기
  const [badge, setBadge] = useState<{ unread: number; show_badge: boolean } | null>(null);
  // 홈 그리드와 "모든 화면" 팝오버가 같은 배치를 쓰도록 한 번만 읽는다
  const layout = useHomeLayout();

  // 4초 안내(흐린 타일·탭 한도·탭 새로 고침이 같이 쓴다)
  const flash = (msg: string) => {
    clearTimeout(noticeTimer.current);
    setNotice(msg);
    noticeTimer.current = window.setTimeout(() => setNotice(""), 4000);
  };

  // 내 것이 아닌 작업 공간 값(로그아웃 없이 끝난 세션이 남긴 것)은 지운다
  useEffect(() => clearWorkspace(me.id), []);

  const ws = useWorkspace(me.id, hash, screenTitle, flash);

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
  useEffect(() => () => clearTimeout(noticeTimer.current), []);
  useEffect(() => {
    // 화면을 옮길 때마다 안 읽은 알림 수를 다시 읽는다(설정에서 끌 수 있음)
    api.get<{ unread: number; show_badge: boolean }>("/notifications/summary").then(setBadge, () => setBadge(null));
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

    clearTimeout(noticeTimer.current);
    setNotice(why === "mode" ? "검토 전용 모드에서는 열 수 없는 화면입니다." : "접근 권한이 없는 화면입니다.");
    noticeTimer.current = window.setTimeout(() => setNotice(""), 4000);

    if (why !== "permission" || blockOf(i, reviewOnly, rolesOf(await loadCaps())) || n !== noticeSeq.current) return;

    clearTimeout(noticeTimer.current);
    setNotice("");
    location.hash = i.href;
  }

  // 화면 고르기. 열린 탭마다 자기 주소로 부른다(T34). 검토 전용 세션이 작성·관리 주소를 열면 안내만 한다(편의, 서버가 다시 거부)
  const screenFor = (h: string) => {
    const blocked = reviewOnly && (LAUNCHER.some((i) => i.href === h && !i.review) || h.startsWith("#/experiments/") || h.startsWith("#/reports/"));
    const author = rolesOf(caps).author;

    if (blocked) return <main className="page"><p>이 화면은 검토 전용 모드에서 열 수 없습니다.</p></main>;

    if (h === "#/reviews") return <ReviewInbox />;

    if (h === "#/notifications") return <NotificationsPage />;

    if (h === "#/search") return <SearchPage reviewOnly={reviewOnly} />;

    if (h.startsWith("#/notes/")) {
      const [noteId, , revisionId] = h.slice("#/notes/".length).split("/");

      return <NoteHistoryPage key={h} noteId={noteId} revisionId={revisionId} userId={me.id} reviewOnly={reviewOnly} />;
    }

    if (reviewOnly) return null;

    if (h === "#/daily") return <ReportsPage canWrite={author} />;

    if (h.startsWith("#/reports/")) return <ReportEditPage key={h} noteId={h.slice("#/reports/".length)} userId={me.id} />;

    if (h === "#/permissions") return <PermissionsPage />;

    if (h === "#/audit") return <AuditPage />;

    if (h === "#/operations") return <OperationsPage />;

    if (h === "#/projects") return <ProjectsPage isManager={rolesOf(caps).manager} />;

    if (h === "#/formulations") return <FormulationTablePage canWrite={author} userId={me.id} />;

    if (h === "#/analytics") return <ComparisonPage userId={me.id} canWrite={author} />;

    if (h === "#/catalog") return <CatalogPage userId={me.id} canWrite={author} />;

    if (h.startsWith("#/experiments/")) return <ExperimentDetailPage key={h} experimentId={h.slice("#/experiments/".length)} userId={me.id} canWrite={author} />;

    if (h === "#/templates") return <TemplatesPage canWrite={author} isManager={rolesOf(caps).manager} />;

    return null;
  };

  return (
    <>
      {!home && <TopBar title={screenTitle(hash)} hash={hash} items={ready ? orderedItems(layout.layout) : null} badge={badge} userName={me.display_name} onLogout={onLogout} block={block} onBlocked={onBlocked}><TabBar w={ws} /></TopBar>}
      {reviewOnly && (
        <p role="status" aria-label="세션 모드" className="notice info" style={{ borderRadius: 0 }}>
          검토 전용 모드 · 열람·검색·검토·의견만 가능하며 작성·수정·내려받기·내보내기는 막혀 있습니다. 기기 종류를 강제로 통제하는 기능은 아닙니다.
        </p>
      )}
      {home && <HomePage me={me} reviewOnly={reviewOnly} badge={badge} onLogout={onLogout} layout={layout} ready={ready} block={block} onBlocked={onBlocked} />}
      <Workspace w={ws} render={screenFor} />
      {/* 흐린 타일 안내(A-46). 늘 있는 알림 영역이라야 화면 읽기 프로그램이 바뀐 글을 읽는다 */}
      <p role="status" aria-live="polite" className="toast">{notice}</p>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
