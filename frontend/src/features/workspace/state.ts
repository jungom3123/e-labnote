import { LAUNCHER } from "../home/registry";

// 작업 공간(탭·분할·배율) 상태. 순수 함수만 둔다. 설계: docs/design/t34-workspace-tabs-spec.md (D-40)

export type Tab = { key: string; hash: string; title: string };

export type Pane = 0 | 1;

export type WS = {
  tabs: Tab[];
  shown: [string | null, string | null]; // 오른쪽이 null이면 한 칸
  focus: Pane;
  ratio: number; // 왼쪽 칸 너비 %, 20~80
  zoom: [number, number]; // 칸별 배율 %, 60~150
  recent: string[]; // 최근 본 순서(앞이 가장 최근)
};

export type OpenResult = { ws: WS; closed: Tab | null };

export type CloseResult = { ws: WS; goto: string | null };

export const MAX_TABS = 8; // A-97
export const RATIO_MIN = 20;
export const RATIO_MAX = 80;
export const ZOOM_MIN = 60;
export const ZOOM_MAX = 150;

const DETAIL = ["experiments", "reports", "notes", "tickets", "formulations"];
const LAUNCHER_KEYS = new Set(LAUNCHER.map((i) => i.href));

export const emptyWs = (): WS => ({ tabs: [], shown: [null, null], focus: 0, ratio: 50, zoom: [100, 100], recent: [] });

/** 해시 → 탭 키. 탭이 아닌 주소(홈·재설정·모르는 주소)는 null. */
export function tabKey(hash: string): string | null {
  const parts = hash.split("/");
  const key = parts.slice(0, 3).join("/");

  if (DETAIL.includes(parts[1]) && parts.length >= 3 && parts[2] !== "") return key;

  return parts.length === 2 && LAUNCHER_KEYS.has(key) ? key : null;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export const isSplit = (ws: WS) => ws.shown[1] !== null;

/** 해시가 바뀌었을 때 탭 상태를 따라가게 한다. 한도를 넘어 닫힌 탭이 있으면 closed로 돌려준다(A-97). */
export function open(ws: WS, hash: string, titleOf: (hash: string) => string): OpenResult {
  const key = tabKey(hash);

  if (key === null) return { ws, closed: null };

  const exists = ws.tabs.some((t) => t.key === key);
  let tabs = exists ? ws.tabs.map((t) => (t.key === key ? { ...t, hash } : t)) : [...ws.tabs, { key, hash, title: titleOf(hash) }];
  const shown: WS["shown"] = [...ws.shown];
  const at = shown.indexOf(key);
  const focus: Pane = at === 0 || at === 1 ? at : ws.focus;

  if (at < 0) shown[focus] = key;

  let recent = [key, ...ws.recent.filter((k) => k !== key)];
  let closed: Tab | null = null;

  if (tabs.length > MAX_TABS) {
    // 보이지 않는 탭 중 가장 오래 안 본 것
    const old = [...recent].reverse().find((k) => !shown.includes(k)) ?? tabs.find((t) => !shown.includes(t.key))?.key;

    closed = tabs.find((t) => t.key === old) ?? null;
    tabs = tabs.filter((t) => t.key !== old);
    recent = recent.filter((k) => k !== old);
  }

  return { ws: { ...ws, tabs, shown, focus, recent }, closed };
}

/** 탭을 닫는다. goto는 초점 칸의 탭을 닫았을 때 옮겨 갈 주소(없으면 "#/"), 아니면 null(주소 그대로). */
export function close(ws: WS, key: string): CloseResult {
  const tabs = ws.tabs.filter((t) => t.key !== key);
  const recent = ws.recent.filter((k) => k !== key);
  const pane = ws.shown.indexOf(key);

  if (pane < 0) return { ws: { ...ws, tabs, recent }, goto: null };

  const shown: WS["shown"] = [...ws.shown];
  let focus = ws.focus;
  const next = recent.find((k) => !shown.includes(k)) ?? null;

  if (next !== null || !isSplit(ws)) shown[pane] = next;
  else {
    // 새로 보일 탭이 없으면 분할을 끝내고 남은 칸의 탭만 둔다
    shown[0] = shown[pane === 0 ? 1 : 0];
    shown[1] = null;
    focus = 0;
  }

  const out = { ...ws, tabs, recent, shown, focus };

  if (pane !== ws.focus && isSplit(out)) return { ws: out, goto: null };

  const now = out.tabs.find((t) => t.key === out.shown[out.focus]);

  return { ws: out, goto: now?.hash ?? "#/" };
}

/** 한 칸 ↔ 두 칸. 한 칸 → 두 칸은 지금 탭을 왼쪽에, 바로 전에 보던 탭을 오른쪽에 둔다. */
export function toggleSplit(ws: WS): WS {
  if (isSplit(ws)) return { ...ws, shown: [ws.shown[ws.focus], null], focus: 0 };

  const left = ws.shown[0];
  const right = ws.recent.find((k) => k !== left);

  return left === null || right === undefined ? ws : { ...ws, shown: [left, right], focus: 0 };
}

export const setRatio = (ws: WS, ratio: number): WS => ({ ...ws, ratio: clamp(ratio, RATIO_MIN, RATIO_MAX) });

export function setZoom(ws: WS, pane: Pane, zoom: number): WS {
  const z: WS["zoom"] = [...ws.zoom];

  z[pane] = clamp(Math.round(zoom / 10) * 10, ZOOM_MIN, ZOOM_MAX);

  return { ...ws, zoom: z };
}

export function setTitle(ws: WS, key: string, title: string): WS {
  return ws.tabs.some((t) => t.key === key && t.title !== title) ? { ...ws, tabs: ws.tabs.map((t) => (t.key === key ? { ...t, title } : t)) } : ws;
}

type Raw = {
  v?: number; tabs?: { key?: string; hash?: string; title?: string }[]; shown?: (string | null)[]; focus?: number; ratio?: number; zoom?: number[]; recent?: string[];
};

/** sessionStorage 값(4.1). 깨진 값은 던지지 않고 빈 상태로 돌린다. */
export function load(raw: string | null): WS {
  try {
    const o: Raw = JSON.parse(raw ?? "null");

    if (!o || o.v !== 1 || !Array.isArray(o.tabs)) return emptyWs();

    const seen = new Set<string>();
    const tabs: Tab[] = [];

    for (const t of o.tabs) {
      const key = String(t?.key);
      const hash = String(t?.hash);

      if (tabs.length < MAX_TABS && tabKey(hash) === key && !seen.has(key)) {
        seen.add(key);
        tabs.push({ key, hash, title: String(t?.title ?? "").slice(0, 100) });
      }
    }

    const has = (k: string | null | undefined) => seen.has(String(k));
    const left = has(o.shown?.[0]) ? String(o.shown![0]) : (tabs[0]?.key ?? null);
    const rightRaw = o.shown?.[1];
    const right = left !== null && has(rightRaw) && rightRaw !== left ? String(rightRaw) : null;
    const num = (n: number | undefined, lo: number, hi: number, d: number) => (Number.isFinite(n) ? clamp(n!, lo, hi) : d);
    const z = (i: number) => clamp(Math.round(num(o.zoom?.[i], ZOOM_MIN, ZOOM_MAX, 100) / 10) * 10, ZOOM_MIN, ZOOM_MAX);
    const recent = (Array.isArray(o.recent) ? o.recent : []).map(String).filter((k, i, a) => seen.has(k) && a.indexOf(k) === i);

    return { tabs, shown: [left, right], focus: right !== null && o.focus === 1 ? 1 : 0, ratio: num(o.ratio, RATIO_MIN, RATIO_MAX, 50), zoom: [z(0), z(1)], recent };
  } catch {
    return emptyWs();
  }
}

/** 담는 것은 주소·이름·보기 설정뿐(4.1). */
export const dump = (ws: WS): string => JSON.stringify({ v: 1, tabs: ws.tabs, shown: ws.shown, focus: ws.focus, ratio: ws.ratio, zoom: ws.zoom, recent: ws.recent });

/** 탭·칸이 서로 가리키는 DOM id(aria-controls·aria-labelledby). */
export const tabDomId = (key: string) => `tab-${key.replace(/\W/g, "_")}`;
