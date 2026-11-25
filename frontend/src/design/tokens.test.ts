import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// AT-149: 5색 + 상태 2색(A-189) + 파생 색, 대비, 그림자 0건. 손 계산(명세 3.2)을 코드로 고정한다.
const SRC = join(__dirname, "..");
const css = readFileSync(join(SRC, "styles.css"), "utf8");
const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
const decls = new Map([...root.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

type Rgb = [number, number, number];

const hex = (h: string): Rgb => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** `#rrggbb` 또는 `color-mix(in srgb, var(--a) N%, var(--b))`를 sRGB 값으로 푼다(투명 섞기는 제외). */
function resolve(name: string, m: Map<string, string> = decls): Rgb {
  const v = m.get(name) ?? "";

  if (v.startsWith("#")) return hex(v);

  const mm = /^color-mix\(in srgb,\s*var\((--[\w-]+)\)\s*(\d+)%,\s*var\((--[\w-]+)\)\)$/.exec(v);

  if (!mm) throw new Error(`${name}: 풀 수 없는 값 ${v}`);

  const [a, b, p] = [resolve(mm[1], m), resolve(mm[3], m), Number(mm[2]) / 100];

  return [a[0] * p + b[0] * (1 - p), a[1] * p + b[1] * (1 - p), a[2] * p + b[2] * (1 - p)];
}

const channel = (x: number) => {
  const s = x / 255;

  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

const lum = (c: Rgb) => 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);

const ratio = (a: Rgb, b: Rgb) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);

  return (x + 0.05) / (y + 0.05);
};

const on = (fg: string, bg: string, m: Map<string, string> = decls) => ratio(resolve(fg, m), resolve(bg, m));
const darkBlock = /:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
const dark = new Map<string, string>([...decls, ...[...darkBlock.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((x): [string, string] => [x[1], x[2].trim()])]);

const COLORS = ["--c-bg", "--c-text", "--c-line", "--c-point", "--c-danger", "--c-success", "--c-warning", "--c-text-sub", "--c-control", "--c-point-tint", "--c-danger-tint", "--c-success-tint", "--c-warning-tint", "--c-point-press", "--c-shade", "--c-paper"];

describe("색 토큰", () => {
  it(":root의 색 변수는 16개뿐이다", () => {
    expect([...decls.keys()].filter((k) => k.startsWith("--c-")).sort()).toEqual([...COLORS].sort());
    expect([...decls.keys()].filter((k) => /porcelain|ink|graphite|reagent|iron-oxide|green|--color-|shadow(?!-float$)/.test(k))).toEqual([]);
  });

  it("보조 글자·입력 테두리·옅은 면 대비가 명세 3.2와 같다", () => {
    expect(on("--c-text-sub", "--c-bg")).toBeCloseTo(6.8, 1);
    expect(on("--c-text-sub", "--c-line")).toBeGreaterThanOrEqual(4.5);
    expect(on("--c-control", "--c-bg")).toBeGreaterThanOrEqual(3);
    expect(on("--c-point", "--c-bg")).toBeCloseTo(6.32, 1);
    expect(on("--c-danger", "--c-bg")).toBeCloseTo(6.65, 1);
    expect(on("--c-text", "--c-line")).toBeCloseTo(12.42, 1);
  });

  it("흰 글자가 채움 위에서, 색 글자가 옅은 면 위에서 4.5:1 이상이다", () => {
    for (const bg of ["--c-point", "--c-danger", "--c-text", "--c-point-press"]) expect(on("--c-bg", bg)).toBeGreaterThanOrEqual(4.5);

    expect(on("--c-point", "--c-point-tint")).toBeGreaterThanOrEqual(4.5);
    expect(on("--c-danger", "--c-danger-tint")).toBeGreaterThanOrEqual(4.5);
    expect(on("--c-text", "--c-point-tint")).toBeGreaterThanOrEqual(13);
  });

  it("본문 바탕 paper 위 글자·보조 글자·포인트·입력 테두리 대비(A-195)", () => {
    expect(on("--c-text", "--c-paper")).toBeGreaterThanOrEqual(13);
    expect(on("--c-text-sub", "--c-paper")).toBeGreaterThanOrEqual(4.5);
    expect(on("--c-point", "--c-paper")).toBeGreaterThanOrEqual(4.5);
    expect(on("--c-control", "--c-paper")).toBeGreaterThanOrEqual(3);
  });

  it("상태 2색(성공·경고)이 바탕과 자기 옅은 면 위에서 4.5:1 이상이다(A-189)", () => {
    expect(on("--c-success", "--c-bg")).toBeCloseTo(5.35, 1);
    expect(on("--c-warning", "--c-bg")).toBeCloseTo(5.43, 1);
    expect(on("--c-success", "--c-success-tint")).toBeGreaterThanOrEqual(4.5);
    expect(on("--c-warning", "--c-warning-tint")).toBeGreaterThanOrEqual(4.5);
  });
});

describe("어두운 모드(A-191)", () => {
  it("5색과 상태 2색을 다시 정의한다", () => {
    expect([...darkBlock.matchAll(/(--c-[\w-]+)\s*:/g)].map((x) => x[1]).sort()).toEqual(["--c-bg", "--c-danger", "--c-line", "--c-point", "--c-success", "--c-text", "--c-warning"]);
  });

  it("같은 대비 기준을 통과한다", () => {
    for (const fg of ["--c-text", "--c-text-sub", "--c-point", "--c-danger", "--c-success", "--c-warning"]) expect(on(fg, "--c-bg", dark), fg).toBeGreaterThanOrEqual(4.5);
    expect(on("--c-control", "--c-bg", dark)).toBeGreaterThanOrEqual(3);

    for (const bg of ["--c-point", "--c-danger", "--c-text", "--c-point-press"]) expect(on("--c-bg", bg, dark), bg).toBeGreaterThanOrEqual(4.5);

    for (const [fg, bg] of [["--c-point", "--c-point-tint"], ["--c-danger", "--c-danger-tint"], ["--c-success", "--c-success-tint"], ["--c-warning", "--c-warning-tint"]]) expect(on(fg, bg, dark), fg).toBeGreaterThanOrEqual(4.5);
  });
});

describe("표 토큰", () => {
  it("행 높이·표 상자 높이 한도가 :root에 있다(A-178, O-98)", () => {
    expect(decls.get("--row-h")).toBe("44px");
    expect(decls.get("--table-max-h")).toBe("70dvh");
  });
});

describe("플랫 규칙", () => {
  const T37 = /\/\* T37-COLORS:BEGIN \*\/[\s\S]*?\/\* T37-COLORS:END \*\//;
  const plain = css.replace(T37, "").replace(/\/\*[\s\S]*?\*\//g, "");

  it("그림자는 떠 있는 것용 토큰 --shadow-float 하나뿐이다(A-190)", () => {
    expect([...plain.matchAll(/--shadow[\w-]*(?=\s*:)/g)].map((m) => m[0])).toEqual(["--shadow-float"]);
    expect([...plain.matchAll(/box-shadow\s*:\s*([^;}]+)/g)].flatMap((m) => (["none", "var(--shadow-float)"].includes(m[1].trim()) ? [] : [m[1].trim()]))).toEqual([]);
  });

  it("hex 색은 5색 + 상태 2색뿐이다(T37 표 칸 색 제외)", () => {
    const found = new Set([...plain.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0].toLowerCase()));
    expect([...found].sort()).toEqual(["#12161c", "#1d2530", "#1e7a46", "#1f5fb0", "#2a313b", "#4cc38a", "#6ea8ff", "#9a5b00", "#a8322a", "#e3e7ea", "#e6e9ee", "#f0b44c", "#ff8a80", "#ffffff"]);
  });

  it("TSX에는 hex 색이 없다", () => {
    const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx"));
    const bad = files.filter((f) => /#[0-9a-fA-F]{3,8}\b/.test(readFileSync(join(SRC, f), "utf8")));
    expect(bad).toEqual([]);
  });
});
