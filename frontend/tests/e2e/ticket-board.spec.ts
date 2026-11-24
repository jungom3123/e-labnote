import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, openScreen } from "./helpers";

// AT-246·AT-247(보드) — T52-d 티켓 보드(A-217)
test("보드에서 카드를 다른 열로 끌면 상태가 바뀌고, 카드 앞에 놓으면 순서가 바뀌며, 상태 메뉴로도 옮긴다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "TKB1", name: "보드 시험" })).json.data.id;

  for (const title of ["가 작업", "나 작업", "다 작업"]) expect((await apiCall(page, "POST", "/tickets", { project_id: pid, title })).status).toBe(201);

  await openScreen(page, "티켓");
  await page.getByRole("group", { name: "보기 방식" }).getByRole("button", { name: "보드" }).click();
  await page.getByLabel("프로젝트").selectOption({ label: "TKB1 · 보드 시험" });

  const col = (name: string) => page.getByRole("region", { name, exact: true });
  const card = (key: string) => page.locator(".board-card", { has: page.getByRole("link", { name: key, exact: true }) });
  const keys = (name: string) => col(name).getByRole("link").allTextContents();
  const moved = () => page.waitForResponse((r) => r.url().includes("/move") && r.ok());

  await expect.poll(() => keys("할 일")).toEqual(["TKB1-1", "TKB1-2", "TKB1-3"]);

  await Promise.all([moved(), card("TKB1-1").dragTo(col("진행 중"))]);
  await expect.poll(() => keys("진행 중")).toEqual(["TKB1-1"]);
  await Promise.all([moved(), card("TKB1-3").dragTo(card("TKB1-1"))]); // 카드 앞에 놓기
  await expect.poll(() => keys("진행 중")).toEqual(["TKB1-3", "TKB1-1"]);

  await Promise.all([moved(), page.getByLabel("TKB1-2 상태").selectOption({ label: "완료" })]); // 끌기 대신 키보드로
  await expect.poll(() => keys("완료")).toEqual(["TKB1-2"]);

  await page.reload(); // 새로 고쳐도 남고, 보기 방식도 기억한다
  await expect(page.getByRole("group", { name: "보기 방식" }).getByRole("button", { name: "보드" })).toHaveAttribute("aria-pressed", "true");
  expect((await apiCall(page, "GET", "/tickets/TKB1-3")).json.data.status).toBe("DOING");
});

test("휴대폰 폭(390px)에서 보드는 열 하나가 화면 폭이고 보드 안에서만 가로로 넘긴다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAs(page, E2E_USER);
  await createProject(page, { code: "TKB2", name: "보드 휴대폰" });
  await page.goto("/#/tickets");
  await page.getByRole("group", { name: "보기 방식" }).getByRole("button", { name: "보드" }).click();
  await expect(page.getByRole("region", { name: "할 일", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  const [board, first] = [await page.locator(".board").boundingBox(), await page.locator(".board-col").first().boundingBox()];

  expect(Math.abs(first!.width - board!.width)).toBeLessThan(2);
});
