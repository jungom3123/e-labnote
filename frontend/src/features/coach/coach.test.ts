import { describe, expect, it } from "vitest";
import { coachLastOrder, controlsCorner, radiusPx, spotlight, stepLabel } from "./coach";

const box = { left: 100, top: 50, width: 60, height: 80 };

describe("spotlight (AT-166)", () => {
  it("대상 사각형을 사방 8px 키우고 모서리는 대상 반지름 + 8px(같은 중심)", () => {
    expect(spotlight(box, 6, 1000, 800)).toEqual({ x: 92, y: 42, width: 76, height: 96, rx: 14 });
  });

  it("반지름 0이어도 모서리는 8px", () => expect(spotlight(box, 0, 1000, 800).rx).toBe(8));

  it("둥근 대상은 짧은 변의 절반으로 잘려 원·알약이 된다", () => {
    expect(spotlight({ left: 100, top: 100, width: 40, height: 40 }, 20, 1000, 800).rx).toBe(28);
    expect(spotlight({ left: 100, top: 100, width: 120, height: 40 }, 60, 1000, 800).rx).toBe(28);
  });

  it("화면 밖으로 나가지 않는다(40vmin 제한은 없다)", () => {
    expect(spotlight({ left: -50, top: -10, width: 2000, height: 2000 }, 0, 1000, 800)).toEqual({ x: 0, y: 0, width: 1000, height: 800, rx: 8 });
  });
});

describe("spotlight 화면 밖", () => {
  it("대상이 화면 밖으로 완전히 나가면 크기는 0(음수 없음)", () => {
    expect(spotlight({ left: -300, top: -300, width: 50, height: 50 }, 6, 1000, 800)).toEqual({ x: 0, y: 0, width: 0, height: 0, rx: 0 });
    expect(spotlight({ left: 2000, top: 2000, width: 50, height: 50 }, 6, 1000, 800).width).toBeGreaterThanOrEqual(0);
  });
});

describe("radiusPx", () => {
  it("px는 배율(zoom)만큼 곱한다", () => expect(radiusPx("6px", 100, 0.5)).toBe(3));
  it("%는 화면에 그려진 상자 너비 기준", () => expect(radiusPx("50%", 40, 0.8)).toBe(20));
  it("타원형은 첫 값, 없으면 0", () => {
    expect(radiusPx("6px 2px", 100, 1)).toBe(6);
    expect(radiusPx("", 100, 1)).toBe(0);
  });
});

describe("controlsCorner", () => {
  const vw = 1000, vh = 800, c = { width: 300, height: 50 };
  const at = (x: number, y: number, width = 40, height = 40) => ({ x, y, width, height });

  it("겹치지 않으면 오른쪽 아래", () => expect(controlsCorner([at(100, 100)], c, vw, vh)).toBe("br"));
  it("구멍이 오른쪽 아래면 왼쪽 아래", () => expect(controlsCorner([at(920, 720)], c, vw, vh)).toBe("bl"));
  it("아래 두 모서리가 다 겹치면 오른쪽 위", () => expect(controlsCorner([at(0, 700, 1000, 100)], c, vw, vh)).toBe("tr"));
  it("설명 글과도 겹치지 않게 고른다", () => expect(controlsCorner([at(100, 100), at(600, 700, 200, 60)], c, vw, vh)).toBe("bl"));
  it("어디서나 겹치면 오른쪽 아래", () => expect(controlsCorner([at(0, 0, 1000, 800)], c, vw, vh)).toBe("br"));
});

describe("coachLastOrder", () => {
  it("끝 표시 항목만 뒤로, 나머지 순서는 그대로", () => {
    expect(coachLastOrder(["a", "F", "b", "c"], (s) => s === "F")).toEqual(["a", "b", "c", "F"]);
    expect(coachLastOrder(["a", "b"], () => false)).toEqual(["a", "b"]);
  });
});

describe("stepLabel (AT-166)", () => {
  it("'현재 / 전체'", () => expect(stepLabel(1, 5)).toBe("2 / 5"));
});
