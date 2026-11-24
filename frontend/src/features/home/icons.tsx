import type { ReactNode } from "react";
import type { LauncherId } from "./registry";

// 24x24 선 그림. 색은 currentColor, 장식이므로 스크린리더에서 숨긴다.
export type IconId = LauncherId | "home" | "grid" | "lock" | "download" | "check" | "sidebar" | "help" | "split" | "view" | "plus" | "settings" | "refresh" | "up" | "down" | "copy" | "import" | "open" | "menu" | "trash" | "edit";

const DRAWINGS: Record<IconId, ReactNode> = {
  daily: <><path d="M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4" /><path d="M13 3l4 4v1" /><path d="M12 21l1-4 6-6 3 3-6 6z" /></>,
  search: <><circle cx="11" cy="11" r="6" /><path d="M16 16l4 4" /></>,
  templates: <><rect x="8" y="3" width="12" height="15" rx="2" /><rect x="4" y="7" width="12" height="14" rx="2" strokeDasharray="2 2" /></>,
  reviews: <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V3h6v1" /><path d="M9 13l2 2 4-4" /></>,
  notifications: <><path d="M6 17v-6a6 6 0 0 1 12 0v6l1.5 2h-15z" /><path d="M10 21h4" /></>,
  projects: <><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M3 11h18" /></>,
  catalog: <><path d="M9 3h6" /><path d="M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3" /><path d="M7.5 15h9" /></>,
  formulations: <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M9 3v18M15 3v18M3 9h18M3 15h18" /></>,
  analytics: <><path d="M6 18v-5M12 18V6M18 18v-8" /><path d="M3 21h18" /></>,
  permissions: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 10-5" /><circle cx="17" cy="17" r="2" /><path d="M19 17h3M21 17v2" /></>,
  audit: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3 2" /></>,
  overview: <><circle cx="5" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /><circle cx="12" cy="19" r="2" /><path d="M5 7v10a2 2 0 0 0 2 2h3M5 12h5M14 12h3" /></>,
  tickets: <><rect x="4" y="4" width="16" height="16" rx="2" fill="currentColor" stroke="none" opacity=".35" /><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 12l3 3 5-6" /></>,
  operations: <><rect x="3" y="4" width="18" height="7" rx="2" /><rect x="3" y="13" width="18" height="7" rx="2" /><path d="M7 7.5h.01M7 16.5h.01" strokeWidth="3" /></>,
  lock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  download: <><path d="M12 4v11" /><path d="M7.5 11L12 15.5 16.5 11" /><path d="M5 20h14" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  sidebar: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  view: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M12 4v16" /><path d="M15.5 10.5l2 2-2 2" opacity=".55" /></>,
  split: <><rect x="3" y="5" width="8" height="14" rx="1.5" /><rect x="13" y="5" width="8" height="14" rx="1.5" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7" /><path d="M12 17h.01" /></>,
  home: <><path d="M4 11l8-7 8 7" /><path d="M6 10v10h12V10" /><path d="M10 20v-5h4v5" /></>,
  // 톱니바퀴: 몸통에 붙은 각진 톱니 8개 + 큰 가운데 구멍, 옅은 면은 몸통 고리(24px에서 해로 읽히지 않게, T45-d)
  settings: <><path d="M12 2.5V6M12 18V21.5M2.5 12H6M18 12H21.5M5.3 5.3L7.8 7.8M18.7 5.3L16.2 7.8M5.3 18.7L7.8 16.2M18.7 18.7L16.2 16.2" strokeWidth="2.8" strokeLinecap="butt" /><circle cx="12" cy="12" r="4.8" strokeWidth="2" opacity=".35" /><circle cx="12" cy="12" r="6.3" /><circle cx="12" cy="12" r="3" /></>,
  refresh: <><path d="M5 12a7 7 0 0 1 12-4.9L19 9" /><path d="M19 4v5h-5" /><path d="M19 12a7 7 0 0 1-12 4.9L5 15" /><path d="M5 20v-5h5" /></>,
  up: <><path d="M12 5v14" /><path d="M6 11l6-6 6 6" /></>,
  down: <><path d="M12 5v14" /><path d="M6 13l6 6 6-6" /></>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" fill="currentColor" stroke="none" opacity=".35" /><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h8" /></>,
  import: <><path d="M12 4v10" /><path d="M7.5 10L12 14.5 16.5 10" /><rect x="4" y="17" width="16" height="3" rx="1" fill="currentColor" stroke="none" opacity=".35" /><path d="M4 17h16v3H4z" /></>,
  open: <><rect x="5" y="6" width="13" height="13" rx="2" fill="currentColor" stroke="none" opacity=".35" /><path d="M11 6H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-4" /><path d="M14 4h6v6" /><path d="M20 4l-9 9" /></>, // 바로가기: 오른쪽 위가 열린 사각형 + 나가는 화살표
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  trash: <><path d="M6 8h12l-1 12a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1z" fill="currentColor" stroke="none" opacity=".35" /><path d="M4 7h16" /><path d="M9 7V4.5h6V7" /><path d="M6 8l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12" /><path d="M10 11v6M14 11v6" /></>,
  edit: <><path d="M5 19l1-4 9-9 3 3-9 9z" fill="currentColor" stroke="none" opacity=".35" /><path d="M5 19l1-4 9-9 3 3-9 9z" /><path d="M14 7l3 3" /><path d="M5 21h14" /></>,
  grid: <><rect x="4" y="4" width="6" height="6" rx="1.5" /><rect x="14" y="4" width="6" height="6" rx="1.5" /><rect x="4" y="14" width="6" height="6" rx="1.5" /><rect x="14" y="14" width="6" height="6" rx="1.5" /></>,
};

export function LauncherIcon({ id }: { id: IconId }) {
  return (
    <svg className="launcher-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {DRAWINGS[id]}
    </svg>
  );
}
