import { describe, expect, it } from "vitest";
import { ago } from "./RecentNotifications";

// A-199: 최근 알림의 상대 시각
describe("ago", () => {
  const now = Date.parse("2026-11-23T06:00:00Z");
  const before = (min: number) => new Date(now - min * 60_000).toISOString();

  it("분·시간·일 단위로 줄여 말한다", () => {
    expect(ago(before(0.5), now)).toBe("방금");
    expect(ago(before(3), now)).toBe("3분 전");
    expect(ago(before(125), now)).toBe("2시간 전");
    expect(ago(before(60 * 24 * 2 + 5), now)).toBe("2일 전");
  });

  it("일주일이 넘으면 서울 날짜", () => {
    expect(ago("2026-11-01T16:00:00Z", now)).toBe("2026-11-02");
  });
});
