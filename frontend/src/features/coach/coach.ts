export type Spot = { x: number; y: number; r: number };

/** 대상 사각형 → 원: 가운데·(대각선 절반 + 8px), 최대 40vmin(D-47). */
export const spotlight = (b: { left: number; top: number; width: number; height: number }, vw: number, vh: number): Spot => ({
  x: b.left + b.width / 2,
  y: b.top + b.height / 2,
  r: Math.min(Math.hypot(b.width, b.height) / 2 + 8, Math.min(vw, vh) * 0.4),
});

/** 구멍 밖만 어둡게 하는 창 배경. */
export const shade = ({ x, y, r }: Spot) => `radial-gradient(circle at ${x}px ${y}px, transparent ${r}px, var(--c-shade) ${r + 1}px)`;

export const stepLabel = (i: number, n: number) => `${i + 1} / ${n}`;
