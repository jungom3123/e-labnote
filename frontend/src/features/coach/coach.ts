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

export const stepLabel = (i: number, n: number) => `${i + 1} / ${n}`;
