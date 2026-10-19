import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import { SaveQueue, SaveStatus } from "./saveQueue";

type Form = { title: string };

function setup(send: (f: Form, key: string) => Promise<string>) {
  let form: Form = { title: "" };
  const statuses: SaveStatus[] = [];
  const saved: string[] = [];

  const q = new SaveQueue<Form, string>({
    getForm: () => form,
    send,
    onSaved: (r) => saved.push(r),
    onStatus: (s) => statuses.push(s),
    debounceMs: 2000,
  });

  return {
    q, statuses, saved,
    type(title: string) {
      form = { title };
      q.touch();
    },
  };
}

describe("SaveQueue", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("입력을 멈추고 2초 뒤에 한 번만 저장한다", async () => {
    const send = vi.fn(async (f: Form) => f.title);
    const t = setup(send);
    t.type("가");
    t.type("가나");
    await vi.advanceTimersByTimeAsync(1999);
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toEqual({ title: "가나" });
    expect(t.statuses.at(-1)).toBe("saved");
  });

  it("한글 조합 중에는 예약하지 않고 조합이 끝나면 예약한다", async () => {
    const send = vi.fn(async (f: Form) => f.title);
    const t = setup(send);
    t.q.setComposing(true);
    t.type("한");
    await vi.advanceTimersByTimeAsync(5000);
    expect(send).not.toHaveBeenCalled();
    t.q.setComposing(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("저장 중 새 입력이 있으면 완료로 덮지 않고 이어서 한 번 더 저장한다", async () => {
    let release!: () => void;

    const send = vi.fn((f: Form) => new Promise<string>((resolve) => {
      if (f.title === "첫") release = () => resolve(f.title);
      else resolve(f.title);
    }));

    const t = setup(send);
    t.type("첫");
    const flushing = t.q.flush();
    t.type("첫 둘");
    release();
    await flushing;
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0]).toEqual({ title: "첫 둘" });
    // 첫 응답 직후 'saved'가 아니라 다시 저장 중 → 마지막에만 saved
    const firstSaved = t.statuses.indexOf("saved");
    expect(firstSaved).toBe(t.statuses.length - 1);
  });

  it("동시에 요청을 두 개 보내지 않는다", async () => {
    let inFlight = 0;
    let max = 0;

    const send = vi.fn(async (f: Form) => {
      inFlight++;
      max = Math.max(max, inFlight);
      await new Promise((r) => setTimeout(r, 100));
      inFlight--;

      return f.title;
    });

    const t = setup(send);
    t.type("a");
    const p1 = t.q.flush();
    t.type("ab");
    const p2 = t.q.flush();
    await vi.advanceTimersByTimeAsync(500);
    await Promise.all([p1, p2]);
    expect(max).toBe(1);
  });

  it("응답이 유실된 같은 내용 재시도는 같은 요청키를 쓴다", async () => {
    const keys: string[] = [];
    let fail = true;

    const send = vi.fn(async (f: Form, key: string) => {
      keys.push(key);

      if (fail) {
        fail = false;
        throw new ApiError(0, "NETWORK", "연결 끊김");
      }

      return f.title;
    });

    const t = setup(send);
    t.type("같은 내용");
    expect(await t.q.flush()).toBe(false);
    expect(t.statuses.at(-1)).toBe("failed");
    expect(await t.q.flush()).toBe(true);
    expect(keys[0]).toBe(keys[1]);
  });

  it("버전 충돌이면 멈추고 자동 재시도하지 않는다", async () => {
    const send = vi.fn(async () => {
      throw new ApiError(412, "DRAFT_ETAG_MISMATCH", "충돌");
    });

    const t = setup(send);
    t.type("내 입력");
    await t.q.flush();
    expect(t.statuses.at(-1)).toBe("conflict");
    t.type("더 입력");
    await vi.advanceTimersByTimeAsync(5000);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
