import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, openScreen, createTicket } from "./helpers";

// AT-246·AT-247(보드) — T52-d 티켓 보드(A-217)
test("보드에서 카드를 다른 열로 끌면 상태가 바뀌고, 카드 앞에 놓으면 순서가 바뀌며, 상태 메뉴로도 옮긴다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "TKB1", name: "보드 시험" })).json.data.id;

  for (const title of ["가 작업", "나 작업", "다 작업"]) expect((await createTicket(page, pid, { title })).status).toBe(201);

  await openScreen(page, "티켓");
  await page.getByRole("group", { name: "보기 방식" }).getByRole("button", { name: "보드" }).click();
  await page.getByLabel("프로젝트").selectOption({ label: "TKB1 · 보드 시험" });

  const col = (name: string) => page.getByRole("region", { name, exact: true });
  const card = (key: string) => page.locator(".board-card", { has: page.locator(".key", { hasText: new RegExp(`^${key}$`) }) });
  const keys = (name: string) => col(name).locator(".key").allTextContents();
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

// T55(A-225): 카드는 제목·코드가 한 줄, 세부 업무 버튼으로 거르고, 제목을 누르면 상세 창이 뜬다
test("보드 카드는 한 줄이고 세부 업무로 거르며 제목을 누르면 상세 창이 열린다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "TKB3", name: "보드 거르기" })).json.data.id;
  const me = (await apiCall(page, "GET", "/me")).json.data.id;
  const other = (await apiCall(page, "POST", "/tickets/areas", { project_id: pid, name: "다른 업무" })).json.data.id;

  expect((await createTicket(page, pid, { title: "기본 업무 작업" })).status).toBe(201);
  expect((await apiCall(page, "POST", "/tickets", { work_area_id: other, assignee_id: me, title: "다른 업무 작업" })).status).toBe(201);

  await openScreen(page, "티켓");
  await page.getByRole("group", { name: "보기 방식" }).getByRole("button", { name: "보드" }).click();
  await page.getByLabel("프로젝트").selectOption({ label: "TKB3 · 보드 거르기" });

  const todo = page.getByRole("region", { name: "할 일", exact: true });
  const line = todo.locator(".board-line").first();

  await expect(todo.locator(".board-card")).toHaveCount(2);
  // 제목과 코드가 한 줄(세로 가운데가 겹침)이고 제목이 먼저. 다시 그려지는 중이면 기다린다
  await expect.poll(() => line.evaluate((el) => {
    const [t, k] = [el.querySelector(".ticket-open")!.getBoundingClientRect(), el.querySelector(".key")!.getBoundingClientRect()];

    return Math.abs(t.top + t.height / 2 - (k.top + k.height / 2)) < t.height / 2 && t.left < k.left;
  })).toBe(true);

  await page.getByRole("group", { name: "세부 업무" }).getByRole("button", { name: "다른 업무" }).click();
  await expect(todo.locator(".board-card")).toHaveCount(1);
  await expect(todo.locator(".key")).toHaveText(["TKB3-2"]);

  await todo.getByRole("button", { name: "다른 업무 작업" }).click();
  const dialog = page.getByRole("dialog", { name: "티켓 TKB3-2" });

  await expect(dialog.getByRole("heading", { name: "다른 업무 작업" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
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
