import { describe, expect, it } from "vitest";
import { shade, spotlight, stepLabel } from "./coach";

describe("spotlight (AT-166)", () => {
  it("중심은 대상 사각형의 가운데, 반지름은 대각선 절반 + 8px", () => {
    const s = spotlight({ left: 100, top: 50, width: 60, height: 80 }, 1000, 800);

    expect(s.x).toBe(130);
    expect(s.y).toBe(90);
    expect(s.r).toBeCloseTo(50 + 8); // 대각선 100의 절반
  });

  it("40vmin을 넘지 않는다", () => {
    expect(spotlight({ left: 0, top: 0, width: 2000, height: 2000 }, 1000, 800).r).toBe(320);
  });
});

describe("shade / stepLabel (AT-166)", () => {
  it("구멍 안은 투명, 밖은 --c-shade", () => {
    expect(shade({ x: 130, y: 90, r: 58 })).toBe("radial-gradient(circle at 130px 90px, transparent 58px, var(--c-shade) 59px)");
  });

  it("'현재 / 전체'", () => expect(stepLabel(1, 5)).toBe("2 / 5"));
});
