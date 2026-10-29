export type LauncherId =
  | "daily" | "search" | "templates" | "reviews" | "notifications" | "projects"
  | "catalog" | "formulations" | "analytics" | "permissions" | "audit" | "operations";

// hidden은 서버 계약에 남아 있지만 숨김 기능은 없앴다(A-45): 읽을 때 무시하고 저장은 항상 []
export type Layout = { order: LauncherId[]; hidden: LauncherId[] };

export type LauncherItem = {
  id: LauncherId;
  label: string;
  href: string;
  show: (reviewOnly: boolean, can: (action: string) => boolean) => boolean;
  badge?: true;
};

// 순서는 서버 LAUNCHER_IDS(backend/apps/accounts/home_layout.py)와 같아야 한다.
// 표시 조건은 편의일 뿐 권한은 서버가 검사한다.
export const LAUNCHER: readonly LauncherItem[] = [
  { id: "daily", label: "노트 쓰기", href: "#/daily", show: (r) => !r },
  { id: "search", label: "노트 찾기", href: "#/search", show: () => true },
  { id: "templates", label: "템플릿", href: "#/templates", show: (r) => !r },
  { id: "reviews", label: "검토하기", href: "#/reviews", show: () => true },
  { id: "notifications", label: "알림", href: "#/notifications", show: () => true, badge: true },
  { id: "projects", label: "프로젝트", href: "#/projects", show: (r) => !r },
  { id: "catalog", label: "실험·원료", href: "#/catalog", show: (r) => !r },
  { id: "formulations", label: "배합표", href: "#/formulations", show: (r) => !r },
  { id: "analytics", label: "측정 결과", href: "#/analytics", show: (r) => !r },
  { id: "permissions", label: "사용자·권한", href: "#/permissions", show: (r, can) => !r && (can("permissions.manage") || can("users.manage")) },
  { id: "audit", label: "변경 이력", href: "#/audit", show: (r, can) => !r && can("audit.read") },
  { id: "operations", label: "서버·백업", href: "#/operations", show: (r, can) => !r && can("operations.view") },
];

export const DEFAULT_LAYOUT: Layout = { order: LAUNCHER.map((i) => i.id), hidden: [] };

/** layout.order 순서대로, 표시 조건을 만족하는 항목만. 예전에 저장된 hidden은 무시한다(A-45). */
export function visibleItems(layout: Layout, reviewOnly: boolean, can: (action: string) => boolean): LauncherItem[] {
  return layout.order.flatMap((id) => {
    const item = LAUNCHER.find((i) => i.id === id);

    return item && item.show(reviewOnly, can) ? [item] : [];
  });
}
