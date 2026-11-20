import { useSyncExternalStore } from "react";

const KEY = "eln:sidebar";

const read = () => {
  try {
    return localStorage.getItem(KEY) === "folded";
  } catch {
    return false;
  }
};

// 저장소를 못 써도 메모리 값으로 계속 동작한다
let folded = read();

const subs = new Set<() => void>();

const subscribe = (f: () => void) => {
  subs.add(f);

  return () => { subs.delete(f); };
};

export const useSidebarFolded = () => useSyncExternalStore(subscribe, () => folded);

export function toggleSidebar() {
  folded = !folded;

  try {
    if (folded) localStorage.setItem(KEY, "folded");
    else localStorage.removeItem(KEY);
  } catch {
    // 저장하지 못해도 메모리로 동작한다
  }

  subs.forEach((f) => f());
}
