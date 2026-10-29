export type LauncherId =
  | "daily" | "search" | "templates" | "reviews" | "notifications" | "projects"
  | "catalog" | "formulations" | "analytics" | "permissions" | "audit" | "operations";

// hidden은 서버 계약에 남아 있지만 숨김 기능은 없앴다(A-45): 읽을 때 무시하고 저장은 항상 []
export type Layout = { order: LauncherId[]; hidden: LauncherId[] };

export type LauncherItem = {
  id: LauncherId;
  label: string;
  href: string;
  review?: true; // 검토 전용(휴대폰) 세션에서도 열 수 있다
  needs?: string[]; // 이 중 하나라도 있으면(어느 범위든) 쓸 수 있다. 없으면 로그인 사용자 모두
  badge?: true;
};

// 순서는 서버 LAUNCHER_IDS(backend/apps/accounts/home_layout.py)와 같아야 한다.
// needs는 각 화면의 주 API가 서버에서 검사하는 기능 코드(home-launcher-spec 4장). 흐리게 보이는 것은 편의일 뿐 권한은 서버가 검사한다.
export const LAUNCHER: readonly LauncherItem[] = [
  { id: "daily", label: "노트 쓰기", href: "#/daily", needs: ["notes.create"] },
  { id: "search", label: "노트 찾기", href: "#/search", review: true },
  { id: "templates", label: "템플릿", href: "#/templates", needs: ["catalog.read"] },
  { id: "reviews", label: "검토하기", href: "#/reviews", review: true, needs: ["notes.review"] },
  { id: "notifications", label: "알림", href: "#/notifications", review: true, badge: true },
  { id: "projects", label: "프로젝트", href: "#/projects" },
  { id: "catalog", label: "실험·원료", href: "#/catalog", needs: ["catalog.read", "notes.read"] },
  { id: "formulations", label: "배합표", href: "#/formulations", needs: ["notes.read"] },
  { id: "analytics", label: "측정 결과", href: "#/analytics", needs: ["notes.read"] },
  { id: "permissions", label: "사용자·권한", href: "#/permissions", needs: ["permissions.manage", "users.manage"] },
  { id: "audit", label: "변경 이력", href: "#/audit", needs: ["audit.read"] },
  { id: "operations", label: "서버·백업", href: "#/operations", needs: ["operations.view"] },
];

export const DEFAULT_LAYOUT: Layout = { order: LAUNCHER.map((i) => i.id), hidden: [] };

/** 이 세션이 쓸 수 없는 이유. 세션 모드가 먼저다(A-46). */
export type Block = "mode" | "permission" | null;

export function blockOf(item: LauncherItem, reviewOnly: boolean, can: (action: string) => boolean): Block {
  if (reviewOnly && !item.review) return "mode";

  return item.needs && !item.needs.some(can) ? "permission" : null;
}

/** layout.order 순서대로 모든 항목. 이 번들이 모르는 ID는 건너뛰고, 예전에 저장된 hidden은 무시한다(A-45). */
export function orderedItems(layout: Layout): LauncherItem[] {
  return layout.order.flatMap((id) => LAUNCHER.filter((i) => i.id === id));
}
