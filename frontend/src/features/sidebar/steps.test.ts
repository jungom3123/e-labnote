import { describe, expect, it } from "vitest";
import { currentIndex, isDone } from "./steps";

describe("isDone (AT-162)", () => {
  it("필수 입력이 없으면 완료가 아니다", () => expect(isDone([])).toBe(false));
  it("채운 입력 하나면 완료", () => expect(isDone(["a"])).toBe(true));
  it("공백뿐인 입력이 있으면 완료가 아니다", () => expect(isDone(["a", " "])).toBe(false));
  it("전부 채우면 완료", () => expect(isDone(["a", "b"])).toBe(true));
});

describe("currentIndex (AT-162)", () => {
  it("포커스가 스크롤 위치보다 앞선다", () => expect(currentIndex(2, 0)).toBe(2));
  it("포커스가 없으면 스크롤 위치", () => expect(currentIndex(null, 1)).toBe(1));
  it("0번 포커스도 포커스다", () => expect(currentIndex(0, 3)).toBe(0));
  it("둘 다 없으면 null", () => expect(currentIndex(null, null)).toBeNull());
});
