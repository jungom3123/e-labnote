import { expect, type Page, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, openScreen } from "./helpers";

// T48-i / AT-233·AT-234: 자료 표 규칙(A-178)과 배합표 화면의 도구 줄. 값은 모두 계산된 스타일로 잰다.

const LINE = "rgb(227, 231, 234)"; // --c-line

async function seed(page: Page, rows: number, code: string) {
  await createProject(page, { code, name: "자료 표" });
  const pid = (await apiCall(page, "GET", "/projects")).json.data.find((p: { code: string }) => p.code === code).id;
  const t = (await apiCall(page, "POST", `/projects/${pid}/formulation-tables`, { name: "상도", role: "상도", code: "U" })).json.data.id;
  const col = (await apiCall(page, "POST", `/formulation-tables/${t}/columns`, { name: "수지", kind: "NUMBER" })).json.data.id;

  expect((await apiCall(page, "PUT", `/formulation-tables/${t}/unit`, { unit: "g" })).status).toBe(200);

  for (let i = 0; i < rows; i++) expect((await apiCall(page, "POST", `/formulation-tables/${t}/rows`, { cells: { [col]: String(10 + i) }, remark: "비고" })).status).toBe(201);

  await openScreen(page, "배합표");
  await page.getByRole("combobox", { name: /^프로젝트/ }).selectOption({ label: `${code} · 자료 표` });
}

const grid = (page: Page) => page.getByRole("table", { name: "배합표" });

/** 표의 규칙을 한 번에 잰다. 새 행 하나와 저장된 행 하나가 있는 상태 */
async function measure(page: Page) {
  return grid(page).evaluate((table) => {
    const cs = (el: Element) => getComputedStyle(el);
    const box = (el: Element) => el.getBoundingClientRect();
    const wrap = table.parentElement!;
    const head = [...table.querySelectorAll("thead th")];
    const rows = [...table.querySelectorAll("tbody tr")];
    const widths = head.map((h) => box(h).width);
    const fill = head.findIndex((h) => h.classList.contains("fill"));

    return {
      wrapClass: wrap.className,
      tableW: box(table).width,
      wrapInner: wrap.clientWidth,
      rowH: rows.map((r) => box(r).height),
      middle: [...table.querySelectorAll("th, td")].every((c) => cs(c).verticalAlign === "middle"),
      numTh: head.flatMap((h) => (h.classList.contains("num") ? [cs(h).textAlign + "|" + cs(h).fontVariantNumeric] : [])),
      numInput: [...table.querySelectorAll("td.num input")].map((i) => cs(i).textAlign + "|" + cs(i).fontVariantNumeric),
      fillIsWidest: fill >= 0 && widths[fill] === Math.max(...widths),
      lastTh: head[head.length - 1].className,
      actionsInLast: [...table.querySelectorAll("button")].filter((b) => b.closest("td")?.classList.contains("row-act") === false && /수정|복사/.test(b.getAttribute("aria-label") ?? "")).length,
      iconText: [...table.querySelectorAll("td.row-act .icon-button")].map((b) => (b.firstElementChild?.tagName ?? "") + "|" + [...b.childNodes].filter((n) => n.nodeType === 3 && n.textContent!.trim()).length),
      bg: rows.map((r) => cs(r.querySelector("td, th")!).backgroundColor),
      cls: rows.map((r) => r.className),
    };
  });
}

test("배합표의 자료 표 규칙과 도구 줄이 PC 폭에서 지켜진다", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAs(page, E2E_USER);
  await seed(page, 1, "DT1");
  await page.getByRole("button", { name: "행 추가" }).click();

  const m = await measure(page);

  expect(m.wrapClass).toContain("scroll-x");
  expect(Math.abs(m.tableW - m.wrapInner)).toBeLessThanOrEqual(1);
  expect(m.middle).toBe(true);

  expect(m.numTh.length).toBeGreaterThan(0);

  for (const v of [...m.numTh, ...m.numInput]) { expect(v).toContain("right"); expect(v).toContain("tabular-nums"); }

  expect(m.fillIsWidest).toBe(true);
  expect(m.lastTh).toContain("row-act");
  expect(m.actionsInLast).toBe(0);
  expect(m.iconText).toEqual([expect.stringMatching(/^svg\|0$/), expect.stringMatching(/^svg\|0$/), expect.stringMatching(/^svg\|0$/)]); // 주소 복사·수정·복사(FR-035)

  for (const h of m.rowH) { expect(h).toBeGreaterThanOrEqual(44); expect(h).toBeLessThanOrEqual(46); }

  // 저장된 행은 잠겨 투명, 새 행은 --c-line
  expect(m.cls[0]).toContain("locked");
  expect(m.bg[0]).toBe("rgba(0, 0, 0, 0)");
  expect(m.cls[1]).toContain("editing");
  expect(m.bg[1]).toBe(LINE);

  await grid(page).getByRole("button", { name: "DT1-U-001 수정" }).click();
  expect((await measure(page)).bg[0]).toBe(LINE);
  await grid(page).getByRole("button", { name: "DT1-U-001 취소" }).click();

  // 도구 줄: 단위 · 열 추가 · 행 추가 · 저장이 한 줄, 표 바로 위, 저장 오른쪽 끝 = 구역 안쪽 오른쪽 끝(= 표 오른쪽 끝, 구역은 흰 면 + 안쪽 24px, A-195)
  const section = page.getByRole("region", { name: "배합 구성" });
  const unit = (await section.getByRole("group", { name: "단위", exact: true }).boundingBox())!;
  const add = (await section.getByRole("button", { name: "열 추가", exact: true }).boundingBox())!;
  const row = (await section.getByRole("button", { name: "행 추가" }).boundingBox())!;
  const save = (await section.getByRole("button", { name: "저장", exact: true }).boundingBox())!;
  const sec = (await section.boundingBox())!;
  const tbl = (await grid(page).boundingBox())!;

  expect(Math.abs(unit.y + unit.height - (add.y + add.height))).toBeLessThanOrEqual(1);
  expect(Math.abs(add.y + add.height - (save.y + save.height))).toBeLessThanOrEqual(1);
  expect(unit.x).toBeLessThan(add.x);
  expect(add.x).toBeLessThan(row.x);
  expect(row.x).toBeLessThan(save.x);
  expect(Math.abs(save.x + save.width - (tbl.x + tbl.width))).toBeLessThanOrEqual(1);
  expect(tbl.x + tbl.width).toBeLessThan(sec.x + sec.width);
  expect(save.y + save.height).toBeLessThanOrEqual(tbl.y);
  await expect(section.locator(".panel-head").getByRole("button")).toHaveCount(0);
  await expect(grid(page).getByRole("button", { name: "열 추가" })).toHaveCount(0);
  await expect(section.getByRole("button", { name: "저장", exact: true })).toHaveClass(/primary/);
});

test("행이 없는 배합표는 표 안의 한 행으로 알린다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await seed(page, 0, "DT2");

  const cells = grid(page).locator("tbody tr");

  await expect(cells).toHaveCount(1);

  const [span, cols] = await grid(page).evaluate((t) => [
    // SAFETY: 빈 표의 tbody에는 td.empty 하나가 있고 td는 HTMLTableCellElement다.
    (t.querySelector("tbody td.empty") as HTMLTableCellElement).colSpan,
    t.querySelectorAll("thead th").length,
  ]);

  expect(span).toBe(cols);
});

test("375px에서도 행 높이가 44px 이상이고 표가 구역 안에서 가로로 넘긴다", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await loginAs(page, E2E_USER);
  await seed(page, 1, "DT3");

  const m = await measure(page);

  for (const h of m.rowH) expect(h).toBeGreaterThanOrEqual(44);
  expect(m.middle).toBe(true);
  const wrap = (await grid(page).locator("xpath=..").boundingBox())!;

  expect(wrap.x + wrap.width).toBeLessThanOrEqual(375); // 표 상자는 화면 안, 넘치는 칸은 상자 안에서 가로로 넘긴다
});
