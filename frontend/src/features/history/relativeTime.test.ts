import { describe, expect, it } from "vitest";
import { relativeTime } from "./relativeTime";

// AT-161: 상대 시각 경계
const now = new Date("2026-11-17T12:00:00Z");
const ago = (sec: number) => new Date(now.getTime() - sec * 1000).toISOString();

describe("relativeTime", () => {
  it.each([
    [59, "방금"],
    [60, "1분 전"],
    [59 * 60, "59분 전"],
    [3600, "1시간 전"],
    [23 * 3600, "23시간 전"],
    [24 * 3600, "1일 전"],
    [6 * 86400, "6일 전"],
  ])("%i초 전 → %s", (sec, text) => expect(relativeTime(ago(sec), now)).toBe(text));

  it("7일부터는 서울 날짜", () => {
    expect(relativeTime("2026-11-09T16:00:00Z", now)).toBe("2026-11-10"); // 서울은 +9시간
  });
});
