export type LauncherId =
  | "daily" | "search" | "templates" | "reviews" | "notifications" | "projects"
  | "catalog" | "formulations" | "analytics" | "permissions" | "audit" | "operations";

// hidden은 서버 계약에 남아 있지만 숨김 기능은 없앴다(A-45): 읽을 때 무시하고 저장은 항상 []
export type Layout = { order: LauncherId[]; hidden: LauncherId[] };

export type Roles = { manager: boolean; approver: boolean; author_project_ids: string[] };

export type LauncherItem = {
  id: LauncherId;
  label: string;
  href: string;
  review?: true; // 검토 전용(휴대폰) 세션에서도 열 수 있다
  needs?: "manager" | "approver" | "author"; // 이 역할이 있어야 쓸 수 있다(author는 어느 프로젝트든). 없으면 로그인 사용자 모두
  badge?: true;
};

// 순서는 서버 LAUNCHER_IDS(backend/apps/accounts/home_layout.py)와 같아야 한다.
// needs는 각 화면의 주 API가 서버에서 검사하는 역할(home-launcher-spec 4장, T35). 흐리게 보이는 것은 편의일 뿐 권한은 서버가 검사한다.
export const LAUNCHER: readonly LauncherItem[] = [
  { id: "daily", label: "노트 쓰기", href: "#/daily", needs: "author" },
  { id: "search", label: "노트 찾기", href: "#/search", review: true },
  { id: "templates", label: "템플릿", href: "#/templates" },
  { id: "reviews", label: "검토하기", href: "#/reviews", review: true, needs: "approver" },
  { id: "notifications", label: "알림", href: "#/notifications", review: true, badge: true },
  { id: "projects", label: "프로젝트", href: "#/projects" },
  { id: "catalog", label: "실험·원료", href: "#/catalog" },
  { id: "formulations", label: "배합표", href: "#/formulations" },
  { id: "analytics", label: "측정 결과", href: "#/analytics" },
  { id: "permissions", label: "사용자·권한", href: "#/permissions", needs: "manager" },
  { id: "audit", label: "변경 이력", href: "#/audit" },
  { id: "operations", label: "서버·백업", href: "#/operations", needs: "manager" },
];

export const DEFAULT_LAYOUT: Layout = { order: LAUNCHER.map((i) => i.id), hidden: [] };

/** 이 세션이 쓸 수 없는 이유. 세션 모드가 먼저다(A-46). */
export type Block = "mode" | "permission" | null;

export function blockOf(item: LauncherItem, reviewOnly: boolean, roles: Roles): Block {
  if (reviewOnly && !item.review) return "mode";

  if (!item.needs) return null;
  const ok = item.needs === "author" ? roles.author_project_ids.length > 0 : roles[item.needs];

  return ok ? null : "permission";
}

/** layout.order 순서대로 모든 항목. 이 번들이 모르는 ID는 건너뛰고, 예전에 저장된 hidden은 무시한다(A-45). */
export function orderedItems(layout: Layout): LauncherItem[] {
  return layout.order.flatMap((id) => LAUNCHER.filter((i) => i.id === id));
}
