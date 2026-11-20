import { expect, type Page, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs, newReport } from "./helpers";

const side = (page: Page) => page.getByRole("complementary", { name: "사이드바" });
const list = (page: Page) => side(page).getByRole("tablist", { name: "열린 화면" });
const hashOf = (page: Page) => page.evaluate(() => location.hash);
const width = async (page: Page) => (await side(page).boundingBox())!.width;

async function go(page: Page, hash: string) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await expect.poll(() => hashOf(page)).toBe(hash);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
});

// AT-202
test("탭은 왼쪽 사이드바에 세로로 한 줄씩 생긴다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await expect(list(page).getByRole("tab")).toHaveCount(0);
  await expect(side(page).getByText("열린 화면이 없어요")).toBeVisible();
  await expect(list(page).getByRole("tab", { selected: true })).toHaveCount(0);

  await go(page, "#/analytics");
  await go(page, "#/formulations");

  const tabs = list(page).getByRole("tab");

  await expect(tabs).toHaveCount(2);
  await expect(list(page)).toHaveAttribute("aria-orientation", "vertical");

  const [a, b] = [(await tabs.nth(0).boundingBox())!, (await tabs.nth(1).boundingBox())!];

  expect(b.y).toBeGreaterThan(a.y);
  expect(b.x).toBe(a.x);
  await expect(side(page).getByRole("button", { name: "배합표 새로 고침" })).toBeVisible();
  await expect(side(page).getByRole("button", { name: "배합표 탭 닫기" })).toBeVisible();
  await expect(side(page).getByText("2/8")).toBeVisible();
  await expect(page.locator(".app-header").getByRole("tablist")).toHaveCount(0);
  expect((await page.locator(".app-header").boundingBox())!.height).toBeLessThanOrEqual(70);

  await page.getByRole("button", { name: "좌우 분할" }).click();
  await expect(list(page).getByRole("tab", { name: "배합표, 왼쪽" })).toBeVisible();
  await expect(list(page).getByRole("tab", { name: "측정 결과, 오른쪽" })).toBeVisible();
});

// AT-203
test("탭 목록은 ↑·↓·Home·End로 옮기고 ←·→는 받지 않는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/projects");
  await go(page, "#/catalog");
  await go(page, "#/formulations");

  const tab = (name: string) => list(page).getByRole("tab", { name, exact: true });

  await tab("배합표").focus();
  await page.keyboard.press("ArrowUp");
  await expect(tab("실험·원료")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(tab("배합표")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(tab("프로젝트")).toBeFocused();
  await page.keyboard.press("End");
  await expect(tab("배합표")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(tab("배합표")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tab("배합표")).toBeFocused();

  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(page.locator(".app-header .screen-title")).toHaveText("프로젝트");
});

// AT-205
test("펼친 채 시작하고 접힘을 기억하며 분할해도 접지 않는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/formulations");
  await go(page, "#/analytics");
  expect(Math.abs((await width(page)) - 240)).toBeLessThanOrEqual(1);

  const fold = side(page).getByRole("button", { name: "사이드바 접기" });

  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await expect(fold).toHaveAttribute("aria-controls", "tab-sidebar-list");
  await fold.click();
  await expect.poll(async () => Math.abs((await width(page)) - 56)).toBeLessThanOrEqual(1);
  await expect(side(page).getByRole("button", { name: "사이드바 펴기" })).toBeVisible();
  await expect(list(page).getByRole("tab", { name: "배합표" })).toHaveCount(1);
  await expect(list(page).locator(".tab-title").first()).not.toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("eln:sidebar"))).toBe("folded");

  await page.reload();
  await expect(side(page)).toBeVisible();
  expect(Math.abs((await width(page)) - 56)).toBeLessThanOrEqual(1);

  await side(page).getByRole("button", { name: "사이드바 펴기" }).click();
  await page.getByRole("button", { name: "좌우 분할" }).click();
  await expect(page.getByRole("tabpanel")).toHaveCount(2);
  expect(Math.abs((await width(page)) - 240)).toBeLessThanOrEqual(1);

  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
  await page.keyboard.press("[");
  await expect.poll(async () => Math.abs((await width(page)) - 56)).toBeLessThanOrEqual(1);
  await page.keyboard.press("[");
  await expect.poll(async () => Math.abs((await width(page)) - 240)).toBeLessThanOrEqual(1);
});

test("[ 키는 입력 중에는 접지 않는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/search");

  const q = page.getByLabel("검색어");

  await q.click();
  await page.keyboard.type("[");
  await expect(q).toHaveValue("[");
  expect(Math.abs((await width(page)) - 240)).toBeLessThanOrEqual(1);

  const card = await newReport(page);
  const body = card.getByRole("textbox", { name: "본문" });

  await body.click();
  await page.keyboard.type("[");
  await expect(body).toContainText("[");
  expect(Math.abs((await width(page)) - 240)).toBeLessThanOrEqual(1);
});

// AT-206
test("375px에서는 ☰ 서랍으로 탭을 고른다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/formulations");
  await go(page, "#/analytics");
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(side(page)).toHaveCount(0);

  const menu = page.locator(".app-header").getByRole("button", { name: "메뉴" });
  const drawer = page.getByRole("dialog", { name: "메뉴" });

  await expect(menu).toHaveAttribute("aria-haspopup", "dialog");
  await menu.click();
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("tablist", { name: "열린 화면" })).toBeVisible();
  await drawer.getByRole("tab", { name: "배합표" }).click();
  await expect(drawer).toBeHidden();
  await expect(page.locator(".app-header .screen-title")).toHaveText("배합표");
  await expect(menu).toBeFocused();

  await menu.click();
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(menu).toBeFocused();

  await menu.click();
  await expect(drawer).toBeVisible();
  await page.mouse.click(360, 400);
  await expect(drawer).toBeHidden();

  await page.goto("/#/");
  await expect(page.locator(".app-header").getByRole("button", { name: "메뉴" })).toBeVisible();
});
