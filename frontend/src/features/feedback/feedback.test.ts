import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../../api/client";
import { banner, celebrate, dismiss, getState, isFieldError, showError, snackbar } from "./feedback";

// AT-154: 입력칸에 묶인 검증 오류는 글로, 나머지는 배너로
const api = (status: number, fields?: Record<string, string>) => new ApiError(status, "X", "서버 문구", fields);

beforeEach(() => { dismiss("banner"); dismiss("snack"); dismiss("celebrate"); });

describe("isFieldError", () => {
  it("400·422이고 fields가 있어야 입력 오류", () => {
    expect(isFieldError(api(400, { code: "중복" }))).toBe(true);
    expect(isFieldError(api(422, { code: "중복" }))).toBe(true);
    expect(isFieldError(api(422))).toBe(false);
    expect(isFieldError(api(400, {}))).toBe(false);
    expect(isFieldError(api(409, { code: "중복" }))).toBe(false);
    expect(isFieldError(new Error("x"))).toBe(false);
  });
});

describe("showError", () => {
  it("입력 오류는 글을 돌려주고 배너는 없다", () => {
    expect(showError(api(422, { code: "이미 있는 코드", name: "필수" }))).toBe("서버 문구 이미 있는 코드 필수");
    expect(getState().banner).toBe("");
  });

  it.each([[401], [403], [404], [409], [500], [422]])("%i는 배너로 가고 빈 글을 돌려준다", (status) => {
    expect(showError(api(status))).toBe("");
    expect(getState().banner).toBe("서버 문구");
  });

  it("네트워크 실패와 그 밖의 예외", () => {
    expect(showError(new TypeError("Failed to fetch"))).toBe("");
    expect(getState().banner).toBe("서버에 연결하지 못했습니다.");
    expect(showError(new Error("boom"))).toBe("");
    expect(getState().banner).toBe("문제가 생겼습니다.");
  });
});

describe("banner·snackbar·celebrate", () => {
  it("새 글이 오면 바꾸고 key를 올려 다시 읽히게 한다", () => {
    banner("가");
    const k = getState().bannerKey;
    banner("가");
    expect(getState().bannerKey).toBe(k + 1);
    dismiss("banner");
    expect(getState().banner).toBe("");
  });

  it("스낵바·완료 화면을 올리고 내린다", () => {
    snackbar("저장되었습니다");
    celebrate("[보고서 제출]을 완료했어요 !");
    expect(getState().snack).toBe("저장되었습니다");
    expect(getState().celebrate).toBe("[보고서 제출]을 완료했어요 !");
    dismiss("snack");
    dismiss("celebrate");
    expect(getState().snack + getState().celebrate).toBe("");
  });
});
