import { describe, expect, it } from "vitest";
import { close, dump, emptyWs, isSplit, load, open, setRatio, setZoom, tabKey, toggleSplit, type WS } from "./state";

const title = (h: string) => h;
const openAll = (hashes: string[]): WS => hashes.reduce((ws, h) => open(ws, h, title).ws, emptyWs());
const A = "#/formulations";
const B = "#/catalog";
const C = "#/projects";

describe("tabKey", () => {
  it("런처 주소와 상세 주소만 탭이다", () => {
    expect(tabKey("#/daily")).toBe("#/daily");
    expect(tabKey("#/experiments/abc")).toBe("#/experiments/abc");
    expect(tabKey("#/notes/a/revisions/b")).toBe("#/notes/a");
    expect(tabKey("#/")).toBeNull();
    expect(tabKey("")).toBeNull();
    expect(tabKey("#/nope")).toBeNull();
    expect(tabKey("#/daily/x")).toBeNull();
    expect(tabKey("#/experiments/")).toBeNull();
    expect(tabKey("#/reset-password?t=1")).toBeNull();
  });
});

describe("open", () => {
  it("새 탭은 끝에 더하고 초점 칸에 보인다", () => {
    const ws = openAll([A, B]);

    expect(ws.tabs.map((t) => t.key)).toEqual([A, B]);
    expect(ws.shown).toEqual([B, null]);
    expect(ws.recent).toEqual([B, A]);
  });

  it("있는 탭은 주소만 갱신하고 탭이 늘지 않는다", () => {
    const ws = open(openAll(["#/notes/a"]), "#/notes/a/revisions/r", title).ws;

    expect(ws.tabs).toHaveLength(1);
    expect(ws.tabs[0].hash).toBe("#/notes/a/revisions/r");
  });

  it("분할 중 보이는 탭이면 초점만 옮긴다", () => {
    const ws = open(toggleSplit(openAll([A, B])), A, title).ws;

    expect(ws.shown).toEqual([B, A]);
    expect(ws.focus).toBe(1);
  });

  it("홈은 상태를 바꾸지 않는다", () => {
    const ws = openAll([A]);

    expect(open(ws, "#/", title).ws).toBe(ws);
  });

  it("9번째 탭은 보이지 않는 가장 오래 안 본 탭을 닫는다", () => {
    const hashes = Array.from({ length: 8 }, (_, i) => `#/experiments/e${i}`);
    const full = openAll(hashes);
    const r = open(full, "#/experiments/e8", title);

    expect(r.closed?.key).toBe("#/experiments/e0");
    expect(r.ws.tabs).toHaveLength(8);
    expect(r.ws.shown[0]).toBe("#/experiments/e8");
  });
});

describe("close", () => {
  it("초점 탭을 닫으면 바로 전에 보던 탭으로 간다", () => {
    const r = close(openAll([A, B, C]), C);

    expect(r.goto).toBe(B);
    expect(r.ws.shown).toEqual([B, null]);
  });

  it("숨은 탭을 닫으면 주소는 그대로다", () => {
    const r = close(openAll([A, B]), A);

    expect(r.goto).toBeNull();
    expect(r.ws.tabs.map((t) => t.key)).toEqual([B]);
  });

  it("마지막 탭을 닫으면 홈으로 간다", () => {
    expect(close(openAll([A]), A).goto).toBe("#/");
  });

  it("분할 중 대체할 탭이 없으면 한 칸이 된다", () => {
    const ws = toggleSplit(openAll([A, B]));
    const r = close(ws, B);

    expect(isSplit(r.ws)).toBe(false);
    expect(r.ws.shown).toEqual([A, null]);
    expect(r.goto).toBe(A);
  });

  it("분할 중 다른 칸의 탭을 닫으면 주소는 그대로 한 칸이 된다", () => {
    const ws = toggleSplit(openAll([A, B]));
    const r = close(ws, A); // 오른쪽 칸(초점 아님)

    expect(r.ws.shown).toEqual([B, null]);
  });
});

describe("toggleSplit", () => {
  it("탭이 하나면 나뉘지 않는다", () => {
    const ws = openAll([A]);

    expect(toggleSplit(ws)).toBe(ws);
  });

  it("나누면 지금 탭은 왼쪽, 바로 전 탭은 오른쪽이고 풀면 초점 칸만 남는다", () => {
    const split = toggleSplit(openAll([A, B]));

    expect(split.shown).toEqual([B, A]);
    expect(toggleSplit({ ...split, focus: 1 }).shown).toEqual([A, null]);
  });
});

describe("보기 값", () => {
  it("비율과 배율은 범위 안으로 자른다", () => {
    expect(setRatio(emptyWs(), 5).ratio).toBe(20);
    expect(setRatio(emptyWs(), 99).ratio).toBe(80);
    expect(setZoom(emptyWs(), 0, 10).zoom).toEqual([60, 100]);
    expect(setZoom(emptyWs(), 1, 200).zoom).toEqual([100, 150]);
  });
});

describe("load / dump", () => {
  it("dump한 값을 그대로 되살린다", () => {
    const ws = setZoom(setRatio(toggleSplit(openAll([A, B, C])), 70), 0, 80);

    expect(load(dump(ws))).toEqual(ws);
  });

  it("깨진 값에는 던지지 않고 빈 상태를 준다", () => {
    for (const raw of [null, "", "{", "null", "1", "[]", '{"v":2,"tabs":[]}', '{"v":1}', '{"v":1,"tabs":"x"}', '{"v":1,"tabs":[null,1,{}]}']) {
      expect(load(raw).tabs).toEqual([]);
    }
  });

  it("모르는 주소·없는 키·범위 밖 값·20개 탭을 걸러낸다", () => {
    const tabs = Array.from({ length: 20 }, (_, i) => ({ key: `#/experiments/e${i}`, hash: `#/experiments/e${i}`, title: "t" }));
    const raw = JSON.stringify({ v: 1, tabs: [{ key: "#/bad", hash: "#/bad", title: "x" }, { key: A, hash: "#/other", title: "x" }, ...tabs], shown: ["#/ghost", "#/ghost2"], focus: 1, ratio: 500, zoom: [1, 9999], recent: ["#/ghost", "#/experiments/e1", "#/experiments/e1"] });
    const ws = load(raw);

    expect(ws.tabs).toHaveLength(8);
    expect(ws.shown).toEqual(["#/experiments/e0", null]);
    expect(ws.focus).toBe(0);
    expect(ws.ratio).toBe(80);
    expect(ws.zoom).toEqual([60, 150]);
    expect(ws.recent).toEqual(["#/experiments/e1"]);
  });
});
