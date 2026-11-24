import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, openScreen } from "./helpers";

// AT-242·AT-245·AT-247(목록) — T52 티켓 목록(A-216)
test("티켓 목록: 새 티켓 창의 날짜 선택기로 만들고, 마감일로 정렬하면 빈 값은 맨 뒤, 지난 마감은 표시된다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "TKL1", name: "티켓 목록 시험" })).json.data.id;

  for (const [title, due] of [["나중 작업", "2099-12-31"], ["지난 작업", "2020-01-02"], ["마감 없음", null]] as const)
    expect((await apiCall(page, "POST", "/tickets", { project_id: pid, title, due_date: due })).status).toBe(201);

  await openScreen(page, "티켓");
  await page.getByLabel("프로젝트").selectOption({ label: "TKL1 · 티켓 목록 시험" });

  const table = page.getByRole("table", { name: "티켓" });
  const titles = () => table.locator("tbody td.fill").allTextContents();

  await expect(table.locator("tbody tr")).toHaveCount(3);
  await table.getByRole("button", { name: /마감일/ }).click();
  await expect(table.getByRole("columnheader", { name: /마감일/ })).toHaveAttribute("aria-sort", "ascending");
  await expect.poll(titles).toEqual(["지난 작업", "나중 작업", "마감 없음"]);
  await table.getByRole("button", { name: /마감일/ }).click();
  await expect.poll(titles).toEqual(["나중 작업", "지난 작업", "마감 없음"]);

  const overdue = table.getByRole("row", { name: /지난 작업/ });

  await expect(overdue.getByText("기한 지남")).toBeVisible();
  await expect(table.getByText("기한 지남")).toHaveCount(1);

  // 새 티켓: 날짜는 브라우저 날짜 선택기(input type=date, D-88)
  await page.getByRole("button", { name: "새 티켓", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "새 티켓" });

  await expect(dialog.getByLabel("마감일")).toHaveAttribute("type", "date");
  await dialog.getByLabel("프로젝트").selectOption({ label: "TKL1 · 티켓 목록 시험" });
  await dialog.getByLabel("제목").fill("창에서 만든 작업");
  await dialog.getByLabel("우선순위").selectOption({ label: "높음" });
  await dialog.getByLabel("마감일").fill("2099-01-15");
  await dialog.getByRole("button", { name: "만들기" }).click();
  await expect(dialog).toHaveCount(0);

  const made = table.getByRole("row", { name: /창에서 만든 작업/ });

  await expect(made).toContainText("높음");
  await expect(made).toContainText("2099-01-15");
  await expect(made.getByRole("link", { name: "TKL1-4" })).toHaveAttribute("href", "#/tickets/TKL1-4");
});

test("휴대폰 폭(390px)에서 티켓 목록은 표 상자 안에서만 가로로 넘친다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAs(page, E2E_USER);
  await page.goto("/#/tickets");
  await expect(page.getByRole("table", { name: "티켓" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

// AT-245·AT-243(화면) — T52-c 상세: 주소로 열리고, 칸을 바꾸면 바로 저장되며 탭 이름은 키다
test("티켓 상세는 #/tickets/키 주소로 열리고 상태·담당자·마감일을 바로 저장한다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "TKD1", name: "티켓 상세 시험" })).json.data.id;

  expect((await apiCall(page, "POST", "/tickets", { project_id: pid, title: "상세 작업" })).status).toBe(201);
  await openScreen(page, "티켓");
  await page.getByRole("link", { name: "TKD1-1" }).click();
  await expect(page).toHaveURL(/#\/tickets\/TKD1-1$/);
  await expect(page.getByRole("heading", { level: 1, name: "상세 작업" })).toBeVisible();
  await expect(page.getByRole("tab", { name: /TKD1-1/ })).toBeVisible();

  const info = page.getByRole("region", { name: "티켓 정보" });
  const saved = () => page.waitForResponse((r) => r.url().includes("/api/v1/tickets/TKD1-1") && r.request().method() === "PATCH" && r.ok());

  await Promise.all([saved(), info.getByLabel("상태").selectOption({ label: "진행 중" })]);
  await Promise.all([saved(), info.getByLabel("마감일").fill("2020-03-04")]);
  await expect(page.locator(".page-head").getByText("기한 지남")).toBeVisible();
  await Promise.all([saved(), info.getByLabel("상태").selectOption({ label: "완료" })]);
  await expect(page.locator(".page-head").getByText("기한 지남")).toHaveCount(0); // 완료면 기한 지남이 아니다

  const got = (await apiCall(page, "GET", "/tickets/TKD1-1")).json.data;

  expect([got.status, got.due_date, got.row_version]).toEqual(["DONE", "2020-03-04", 3]);

  await page.getByRole("textbox", { name: "제목" }).fill("고친 제목");
  await page.getByRole("button", { name: "제목 저장" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "고친 제목" })).toBeVisible();

  await page.locator(".page-head").getByRole("button", { name: "삭제" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  await expect(page.getByRole("tab", { name: /TKD1-1/ })).toHaveCount(0); // 상세 탭이 닫힌다
  await expect(page.getByText("TKD1-1 티켓을 삭제했어요.")).toBeVisible();
  expect((await apiCall(page, "GET", "/tickets/TKD1-1")).json.data.deleted).toBe(true);
});
