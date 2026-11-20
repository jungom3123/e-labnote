import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// AT-199: 화면 문장은 부드러운 말투(~예요·~해요·~했어요·~하세요)로 쓴다. 딱딱한 끝말이 남으면 실패한다.
const STIFF = /습니다|입니다|합니다|됩니다|십시오/;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);

    if (statSync(p).isDirectory()) return sources(p);

    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
}

// 주석(블록·줄)을 지운 뒤 본다. 줄 주석은 앞이 공백일 때만(문자열 안의 URL을 건드리지 않는다)
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => l.replace(/(^|\s)\/\/.*$/, "$1")).join("\n");

describe("화면 문장 말투", () => {
  it("frontend/src의 문자열에 딱딱한 끝말이 없다", () => {
    const bad = sources(join(__dirname, "..")).flatMap((p) => code(readFileSync(p, "utf-8")).split("\n").filter((l) => STIFF.test(l)).map((l) => `${p}: ${l.trim()}`));

    expect(bad).toEqual([]);
  });

  // AT-198: 필수·선택 표시는 CSS의 *만 쓴다. 라벨에 (필수)·(선택) 글자를 쓰지 않는다
  it("frontend/src에 (필수)·(선택) 글자가 없다", () => {
    const bad = sources(join(__dirname, "..")).filter((p) => /\((필수|선택)\)/.test(code(readFileSync(p, "utf-8"))));

    expect(bad).toEqual([]);
  });
});
