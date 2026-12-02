import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Bone, Skeleton, SkeletonRows } from "../features/feedback/Skeleton";

// AT-287 ①: 스켈레톤 토큰과 규칙에 hex 색·새 px 값이 없다. ②·③은 묶음 5가 켠다.
const css = readFileSync(join(__dirname, "..", "styles.css"), "utf8");
const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
const block = /\/\* ---- 스켈레톤\(T57\)[\s\S]*?(?=\.tab-host \{)/.exec(css)?.[0] ?? "";

describe("스켈레톤 CSS(AT-287 ①)", () => {
  it(":root에 두 토큰이 있다", () => {
    expect(root).toMatch(/--motion-skeleton:\s*1200ms;/);
    expect(root).toMatch(/--motion-skeleton-delay:\s*300ms;/);
  });

  it("규칙 블록이 있고 hex 색·px 값이 없다", () => {
    expect(block).toContain(".bone");
    expect(block.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\d\s*px\b/);
  });

  it("맥박은 기존 토큰 두 색 사이를 오가고 투명도를 쓰지 않는다", () => {
    expect(block).toMatch(/@keyframes skeleton-pulse \{ 50% \{ background-color: var\(--c-paper\); \} \}/);
    expect(block).toMatch(/\.bone \{[^}]*background-color: var\(--c-line\)/);
    expect(block).not.toMatch(/opacity/);
    expect(block).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{ \.bone \{ animation: skeleton-pulse var\(--motion-skeleton\)/);
  });
});

describe("Skeleton 부품 마크업", () => {
  it("상자는 aria-busy와 상태 문장 하나를 가진다", () => {
    const html = renderToStaticMarkup(createElement(Skeleton, { className: "x", children: createElement(Bone, { kind: "title", short: true }) }));
    expect(html).toBe('<div class="skeleton x" aria-busy="true"><span class="sr-only" role="status">불러오는 중이에요</span><span class="bone bone-title short"></span></div>');
  });

  it("표 행은 상태 문장이 한 번이고 나머지는 숨긴다", () => {
    const html = renderToStaticMarkup(createElement("table", null, createElement(SkeletonRows, { cols: 2, rows: 2 })));
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html.match(/<tr/g)).toHaveLength(2);
    expect(html.match(/<tr aria-hidden="true"/g)).toHaveLength(1);
  });
});
