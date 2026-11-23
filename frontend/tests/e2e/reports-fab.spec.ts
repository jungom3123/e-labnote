import { expect, type Locator, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, loginAs, openView } from "./helpers";

const near = (a: number, b: number) => expect(Math.abs(a - b), `${a} ≈ ${b}`).toBeLessThanOrEqual(2);

/** 내 보고서의 `새 보고서`는 오른쪽 아래 둥근 + 버튼이다(글자 없음, 이름은 그대로). */
async function expectCorner(fab: Locator, box: { x: number; y: number; width: number; height: number }) {
  await expect(fab).toBeVisible();
  const b = (await fab.boundingBox())!;

  expect(b.width).toBeGreaterThanOrEqual(44);
  near(b.width, 56);
  near(b.height, 56);
  near(b.x + b.width, box.x + box.width - 24);
  near(b.y + b.height, box.y + box.height - 24);
}

test("내 보고서의 새 보고서 버튼은 목록이 짧아도 화면 오른쪽 아래에 둥근 + 버튼으로 있다", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAs(page, E2E_USER);
  await page.goto("/#/daily");

  const fab = page.getByRole("button", { name: "새 보고서", exact: true });

  await expect(page.getByRole("heading", { name: "내 보고서", level: 1 })).toBeVisible();
  await expectCorner(fab, { x: 0, y: 0, width: 1280, height: 800 });
  await expect(fab).toHaveText("");
  expect(await fab.evaluate((el) => getComputedStyle(el).borderRadius)).toBe("50%");
  expect(await fab.evaluate((el) => getComputedStyle(el).boxShadow)).toBe("none");

  // 목록 길이는 다른 시험이 만든 보고서 수에 달렸다: 없는 이름으로 걸러 목록을 비운다
  await page.getByPlaceholder("제목·번호·본문").fill("없는-보고서-zzqx");
  await expect(page.getByText("조건에 맞는 보고서가 없어요.")).toBeVisible();
  await expectCorner(fab, { x: 0, y: 0, width: 1280, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight)).toBeLessThanOrEqual(1);
  await page.getByPlaceholder("제목·번호·본문").fill("");

  // 키보드: 제목 다음 첫 Tab 대상이 이 버튼이다(목록 줄을 지나지 않는다)
  await page.getByRole("heading", { name: "내 보고서", level: 1 }).evaluate((h: HTMLElement) => {
    h.tabIndex = -1;
    h.focus();
    h.removeAttribute("tabindex");
  });
  await page.keyboard.press("Tab");
  await expect(fab).toBeFocused();
  expect(await fab.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
  expect(await fab.evaluate((el) => el.previousElementSibling === null && el.parentElement!.previousElementSibling?.tagName === "HEADER")).toBe(true);

  await fab.click();
  await page.waitForURL(/#\/reports\//);
  await expect(page.getByRole("article", { name: /^보고서 / })).toBeVisible();
});

/** 맨 끝까지 스크롤했을 때 마지막 줄(의 작업 칸)이 버튼 위에 있다. */
async function expectLastRowClear(page: import("@playwright/test").Page, fab: Locator) {
  await page.evaluate(() => window.scrollTo(0, 1e7));
  await page.mouse.wheel(0, 100000);
  await expect.poll(() => page.evaluate(() => Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight - 1)).toBe(true);

  const f = (await fab.boundingBox())!;
  const cell = (await page.locator("table[aria-label='보고서'] tbody tr:last-child td:last-child").boundingBox())!;
  const row = (await page.locator("table[aria-label='보고서'] tbody tr:last-child").boundingBox())!;

  expect(row.y + row.height).toBeLessThanOrEqual(f.y + 0.5);
  expect(cell.y + cell.height).toBeLessThanOrEqual(f.y + 0.5);
}

for (const [w, h] of [[1280, 500], [375, 812]]) {
  test(`긴 목록(${w}px)에서도 스크롤하는 동안 오른쪽 아래에 머물고 마지막 줄을 가리지 않는다`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await loginAs(page, E2E_USER);

    for (let i = 0; i < 12; i++) expect((await apiCall(page, "POST", "/notes", {})).status).toBe(201);
    await page.goto("/#/daily");

    const fab = page.getByRole("button", { name: "새 보고서", exact: true });

    await expect(page.locator("table[aria-label='보고서'] tbody tr").nth(11)).toBeVisible();
    await expectCorner(fab, { x: 0, y: 0, width: w, height: h });
    await page.mouse.wheel(0, 300);
    await expectCorner(fab, { x: 0, y: 0, width: w, height: h });
    await expectLastRowClear(page, fab);
  });
}

test("좌우 분할에서는 자기 칸의 오른쪽 아래에 머문다", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAs(page, E2E_USER);
  await page.goto("/#/daily");
  await page.evaluate(() => { location.hash = "#/projects"; });
  await openView(page);
  await page.getByRole("button", { name: "좌우 분할" }).click();

  const right = page.getByRole("tabpanel").nth(1);
  const fab = right.getByRole("button", { name: "새 보고서", exact: true });

  // 목록을 비워 짧게 만들면 칸이 2px라도 스크롤하지 않는다(칸 너비 767px 이하 공식)
  await right.getByPlaceholder("제목·번호·본문").fill("없는-보고서-zzqx");
  await expect(right.getByText("조건에 맞는 보고서가 없어요.")).toBeVisible();
  expect(await right.evaluate((el) => {
    const p = el.closest<HTMLElement>(".pane")!;

    return p.scrollHeight - p.clientHeight;
  })).toBeLessThanOrEqual(0);

  const pane = (await right.boundingBox())!;

  await expectCorner(fab, { x: pane.x, y: pane.y, width: pane.width, height: pane.height });
  await expect(page.getByRole("tabpanel").nth(0).getByRole("button", { name: "새 보고서", exact: true })).toHaveCount(0);

  // 칸 배율 150%에서도 칸 안에 있다
  await openView(page);

  for (let i = 0; i < 5; i++) await page.getByRole("button", { name: "확대" }).nth(1).click();

  const zoomed = (await right.boundingBox())!;
  const f = (await fab.boundingBox())!;

  expect(f.x + f.width).toBeLessThanOrEqual(zoomed.x + zoomed.width + 1);
  expect(f.y + f.height).toBeLessThanOrEqual(zoomed.y + zoomed.height + 1);
  expect(f.y).toBeGreaterThanOrEqual(zoomed.y);
});

test("휴대폰 너비에서도 44px 이상으로 오른쪽 아래에 있고 가로로 넘치지 않는다", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await loginAs(page, E2E_USER);
  await page.goto("/#/daily");

  const fab = page.getByRole("button", { name: "새 보고서", exact: true });

  await expectCorner(fab, { x: 0, y: 0, width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
