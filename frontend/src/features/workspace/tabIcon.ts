import { LAUNCHER } from "../home/registry";
import type { IconId } from "../home/icons";

/** 탭 아이콘: 런처 화면은 런처 그림, 보고서·노트·실험 상세는 가까운 런처 그림, 그 밖은 격자. */
export function tabIcon(hash: string): IconId {
  const found = LAUNCHER.find((i) => i.href === hash)?.id;

  if (found) return found;

  return hash.startsWith("#/reports/") ? "daily" : hash.startsWith("#/notes/") ? "search" : hash.startsWith("#/experiments/") ? "catalog" : "grid";
}
