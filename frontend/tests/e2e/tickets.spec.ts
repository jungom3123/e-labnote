import { expect, test, type Page } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, createProject, createTicket, loginAs, openScreen } from "./helpers";

async function area(page: Page, pid: string, name: string): Promise<string> {
  return (await apiCall(page, "POST", "/tickets/areas", { project_id: pid, name })).json.data.id;
}

// AT-254·AT-258·AT-261(화면) — T54 티켓 트리(A-221~A-223)
test("티켓 트리: 우클릭으로 세부 업무·티켓을 더하고, 끌어다 놓아 순서를 바꾸고, 접고 편다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "TKL1", name: "트리 시험" })).json.data.id;
  const raw = await area(page, pid, "원료 이원화");
  const me = (await apiCall(page, "GET", "/me")).json.data.id;

  for (const title of ["칠산 칼륨", "SiO2"]) expect((await apiCall(page, "POST", "/tickets", { work_area_id: raw, assignee_id: me, title })).status).toBe(201);

  await openScreen(page, "티켓");
  await page.getByLabel("프로젝트").selectOption({ label: "TKL1 · 트리 시험" });

  const tree = page.getByRole("treegrid", { name: "티켓" });
  const row = (text: string) => tree.getByRole("row").filter({ hasText: text });
  const tickets = () => tree.locator("tr.tree-level-3 td.fill a").allTextContents();

  await expect(row("원료 이원화")).toHaveAttribute("aria-level", "2");
  await expect.poll(tickets).toEqual(["TKL1-1", "TKL1-2"]);

  // 세부 업무 줄 우클릭 → 티켓 추가: 그 세부 업무가 골라진 채 새 티켓 창이 열린다
  await row("원료 이원화").click({ button: "right" });
  await page.getByRole("menu", { name: "원료 이원화 메뉴" }).getByRole("menuitem", { name: "티켓 추가" }).click();
  const dialog = page.getByRole("dialog", { name: "새 티켓" });

  await expect(dialog.getByLabel("세부 업무")).toHaveValue(raw);
  await dialog.getByLabel("제목").fill("NaOH");
  await dialog.getByLabel("마감일").fill("2020-01-02");
  await dialog.getByRole("button", { name: "만들기" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row("NaOH").getByText("기한 지남")).toBeVisible();
  await expect.poll(tickets).toEqual(["TKL1-1", "TKL1-2", "TKL1-3"]);

  // 끌어다 놓기: NaOH를 첫 티켓 앞으로
  await Promise.all([page.waitForResponse((r) => r.url().includes("/place") && r.ok()), row("NaOH").dragTo(row("칠산 칼륨"))]);
  await expect.poll(tickets).toEqual(["TKL1-3", "TKL1-1", "TKL1-2"]);

  // 프로젝트 줄의 메뉴(⋯)로 세부 업무 추가
  await tree.getByRole("button", { name: "TKL1 메뉴" }).click();
  await page.getByRole("menuitem", { name: "세부 업무 추가" }).click();
  const named = page.getByRole("dialog", { name: "TKL1 세부 업무" });

  await named.getByLabel("이름").fill("행정 업무");
  await named.getByRole("button", { name: "만들기" }).click();
  await expect(row("행정 업무")).toBeVisible();

  await tree.getByRole("button", { name: "원료 이원화 접기" }).click();
  await expect(tree.locator("tr.tree-level-3")).toHaveCount(0);
  await tree.getByRole("button", { name: "원료 이원화 펴기" }).click();
  await expect(tree.locator("tr.tree-level-3")).toHaveCount(3);
});

test("휴대폰 폭(390px)에서 티켓 트리는 표 상자 안에서만 가로로 넘친다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAs(page, E2E_USER);
  await page.goto("/#/tickets");
  await expect(page.getByRole("treegrid", { name: "티켓" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

// AT-245·AT-243(화면) — T52-c 상세: 주소로 열리고, 칸을 바꾸면 바로 저장되며 탭 이름은 키다
test("티켓 상세는 #/tickets/키 주소로 열리고 상태·담당자·마감일을 바로 저장한다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "TKD1", name: "티켓 상세 시험" })).json.data.id;

  expect((await createTicket(page, pid, { title: "상세 작업" })).status).toBe(201);
  const field = (await apiCall(page, "POST", "/tickets/fields", { name: "시료 수", kind: "NUMBER" })).json.data.id; // 관리자가 더한 열(A-224)

  await openScreen(page, "티켓");
  await expect(page.getByRole("treegrid", { name: "티켓" }).getByRole("columnheader", { name: "시료 수" })).toBeVisible();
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

  await expect(info.getByLabel("대표 담당자")).toBeEnabled(); // 대표 담당자는 넘길 수 있다
  await Promise.all([saved(), info.getByLabel("시료 수").fill("12").then(() => info.getByLabel("시료 수").blur())]);

  const got = (await apiCall(page, "GET", "/tickets/TKD1-1")).json.data;

  expect([got.status, got.due_date, got.row_version, got.custom[field]]).toEqual(["DONE", "2020-03-04", 4, "12"]);

  await page.getByRole("textbox", { name: "제목" }).fill("고친 제목");
  await page.getByRole("button", { name: "제목 저장" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "고친 제목" })).toBeVisible();

  await page.locator(".page-head").getByRole("button", { name: "삭제" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  await expect(page.getByRole("tab", { name: /TKD1-1/ })).toHaveCount(0); // 상세 탭이 닫힌다
  await expect(page.getByText("TKD1-1 티켓을 삭제했어요.")).toBeVisible();
  expect((await apiCall(page, "GET", "/tickets/TKD1-1")).json.data.deleted).toBe(true);
});
