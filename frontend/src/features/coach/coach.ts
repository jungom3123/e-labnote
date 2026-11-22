export type Spot = { x: number; y: number; width: number; height: number; rx: number };

const MARGIN = 8;

/** 대상 상자를 사방 8px 키우고 화면 안으로 자른 구멍. 모서리는 대상 반지름 + 8px, 짧은 변의 절반까지(원·알약). */
export const spotlight = (b: { left: number; top: number; width: number; height: number }, radius: number, vw: number, vh: number): Spot => {
  const x = Math.max(0, b.left - MARGIN);
  const y = Math.max(0, b.top - MARGIN);
  const width = Math.max(0, Math.min(vw, b.left + b.width + MARGIN) - x); // 대상이 화면 밖으로 완전히 나가면 0
  const height = Math.max(0, Math.min(vh, b.top + b.height + MARGIN) - y);

  return { x, y, width, height, rx: Math.min(radius + MARGIN, width / 2, height / 2) };
};

/** computed `border-top-left-radius`(px 또는 %) → 화면 px. %는 화면에 그려진 너비 기준, px는 배율(zoom)을 곱한다. */
export const radiusPx = (css: string, screenWidth: number, scale: number) => {
  const v = parseFloat(css) || 0;

  return css.split(" ")[0].endsWith("%") ? (v / 100) * screenWidth : v * scale;
};

export type Corner = "br" | "bl" | "tr" | "tl";

type Rect = { x: number; y: number; width: number; height: number };

const EDGE = 24;
const GAP = 8;

/** 조작 상자(크기 c)를 둘 모서리: 오른쪽 아래 → 왼쪽 아래 → 오른쪽 위 → 왼쪽 위 순으로 구멍·설명 글(avoid)과 8px 이상 떨어진 첫 곳. 다 겹치면 오른쪽 아래. */
export const controlsCorner = (avoid: Rect[], c: { width: number; height: number }, vw: number, vh: number): Corner => {
  const at = (k: Corner): Rect => ({ width: c.width, height: c.height, x: k[1] === "r" ? vw - EDGE - c.width : EDGE, y: k[0] === "b" ? vh - EDGE - c.height : EDGE });
  const hit = (a: Rect, b: Rect) => a.x < b.x + b.width + GAP && b.x < a.x + a.width + GAP && a.y < b.y + b.height + GAP && b.y < a.y + a.height + GAP;

  return (["br", "bl", "tr", "tl"] as const).find((k) => !avoid.some((r) => r.width > 0 && r.height > 0 && hit(at(k), r))) ?? "br";
};

/** `data-coach-last` 대상은 DOM 순서(키보드)와 상관없이 그 화면의 마지막 단계로 보낸다. 나머지 순서는 그대로. */
export const coachLastOrder = <T>(items: T[], isLast: (t: T) => boolean): T[] => [...items.filter((t) => !isLast(t)), ...items.filter(isLast)];

export const stepLabel = (i: number, n: number) => `${i + 1} / ${n}`;
