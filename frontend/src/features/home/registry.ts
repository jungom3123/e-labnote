export type LauncherId =
  | "daily" | "search" | "templates" | "reviews" | "notifications" | "projects"
  | "catalog" | "formulations" | "analytics" | "permissions" | "audit" | "operations" | "overview" | "tickets";

// hidden은 서버 계약에 남아 있지만 숨김 기능은 없앴다(A-45): 읽을 때 무시하고 저장은 항상 []
// shortcuts: 사이드바 바로 가기 0~5개(T56). 없거나 null이면 홈 앞 5개
export type Layout = { order: LauncherId[]; hidden: LauncherId[]; shortcuts?: LauncherId[] | null };

export type Roles = { manager: boolean; approver: boolean; author: boolean };

export type LauncherItem = {
  id: LauncherId;
  label: string;
  href: string;
  review?: true; // 검토 전용(휴대폰) 세션에서도 열 수 있다
  needs?: "manager" | "approver" | "author"; // 이 역할이 있어야 쓸 수 있다(author는 시스템 전체 역할). 없으면 로그인 사용자 모두
  badge?: true;
  group: LauncherGroup; // 홈 묶음(A-197). 묶음 안 순서는 사용자 순서를 따른다
};

export const LAUNCHER_GROUPS = ["기록", "실험", "관리"] as const;

export type LauncherGroup = (typeof LAUNCHER_GROUPS)[number];

// 순서는 서버 LAUNCHER_IDS(backend/apps/accounts/home_layout.py)와 같아야 한다.
// needs는 각 화면의 주 API가 서버에서 검사하는 역할(home-launcher-spec 4장, T35). 흐리게 보이는 것은 편의일 뿐 권한은 서버가 검사한다.
export const LAUNCHER: readonly LauncherItem[] = [
  { id: "daily", label: "내 보고서", href: "#/daily", needs: "author", group: "기록" },
  { id: "search", label: "보고서 찾기", href: "#/search", review: true, group: "기록" },
  { id: "templates", label: "템플릿", href: "#/templates", group: "기록" },
  { id: "reviews", label: "검토하기", href: "#/reviews", review: true, needs: "approver", group: "기록" },
  { id: "notifications", label: "알림", href: "#/notifications", review: true, badge: true, group: "기록" },
  { id: "projects", label: "프로젝트", href: "#/projects", group: "실험" },
  { id: "catalog", label: "실험·원료", href: "#/catalog", group: "실험" },
  { id: "formulations", label: "배합표", href: "#/formulations", group: "실험" },
  { id: "analytics", label: "측정 결과", href: "#/analytics", group: "실험" },
  { id: "permissions", label: "사용자·권한", href: "#/permissions", needs: "manager", group: "관리" },
  { id: "audit", label: "변경 이력", href: "#/audit", group: "관리" },
  { id: "operations", label: "서버·백업", href: "#/operations", needs: "manager", group: "관리" },
  { id: "overview", label: "전체 보기", href: "#/overview", group: "실험" },
  { id: "tickets", label: "티켓", href: "#/tickets", review: true, group: "기록" },
];

export const DEFAULT_LAYOUT: Layout = { order: LAUNCHER.map((i) => i.id), hidden: [] };

/** 이 세션이 쓸 수 없는 이유. 세션 모드가 먼저다(A-46). */
export type Block = "mode" | "permission" | null;

export function blockOf(item: LauncherItem, reviewOnly: boolean, roles: Roles): Block {
  if (reviewOnly && !item.review) return "mode";

  if (!item.needs) return null;
  const ok = roles[item.needs];

  return ok ? null : "permission";
}

export const groupOf = (id: LauncherId) => LAUNCHER.find((i) => i.id === id)!.group;

/** 홈 묶음(기록·실험·관리) 순서로 다시 잇는다. 묶음 안 순서는 그대로(T56) */
export const byGroups = (order: LauncherId[]) => LAUNCHER_GROUPS.flatMap((g) => order.filter((id) => groupOf(id) === g));

/** 홈에 보이는 순서(묶음 순서, 묶음 안은 layout.order)대로 모든 항목. 이 번들이 모르는 ID는 건너뛰고, 예전에 저장된 hidden은 무시한다(A-45). */
export function orderedItems(layout: Layout): LauncherItem[] {
  return byGroups(layout.order.filter((id) => LAUNCHER.some((i) => i.id === id))).flatMap((id) => LAUNCHER.filter((i) => i.id === id));
}

/** 사이드바 바로 가기(A-194, T56): 고른 화면을 홈 순서대로, 고르기 전에는 홈 앞 5개. */
export function shortcutItems(layout: Layout): LauncherItem[] {
  const { shortcuts } = layout;

  return shortcuts ? orderedItems(layout).filter((i) => shortcuts.includes(i.id)) : orderedItems(layout).slice(0, 5);
}
