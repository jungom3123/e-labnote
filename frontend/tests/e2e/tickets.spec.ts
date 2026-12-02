import { expect, test, type Page } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, createProject, createTicket, loginAs, newReport, openScreen, pasteIntoBody } from "./helpers";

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
  const tickets = () => tree.locator("tr.tree-level-3 td.fill .key").allTextContents();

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

// AT-245·AT-243(화면) — T52-c 상세, T55(A-225·A-226): 주소로 열면 화면, 고친 칸은 저장 버튼 하나로 한 번에 보낸다
test("티켓 상세는 #/tickets/키 주소로 열리고 제목·설명·세부 설정을 저장 한 번으로 반영한다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "TKD1", name: "티켓 상세 시험" })).json.data.id;

  expect((await createTicket(page, pid, { title: "상세 작업" })).status).toBe(201);
  const field = (await apiCall(page, "POST", "/tickets/fields", { name: "시료 수", kind: "NUMBER" })).json.data.id; // 관리자가 더한 열(A-224)

  await page.goto("/#/tickets/TKD1-1");
  await expect(page.getByRole("heading", { level: 1, name: "상세 작업" })).toBeVisible();
  await expect(page.getByRole("tab", { name: /TKD1-1/ })).toBeVisible();

  // 누가 언제 낸 티켓인지 이름을 붙여 적는다
  const facts = page.locator(".facts");

  for (const [k, v] of [["코드", "TKD1-1"], ["프로젝트", "TKD1 · 티켓 상세 시험"], ["발행한 사람", ""], ["발행 시간", ""]]) {
    await expect(facts.locator("div", { has: page.locator("dt", { hasText: k }) }).locator("dd")).toContainText(v);
  }

  const info = page.getByRole("region", { name: "티켓 정보" });
  const save = page.locator(".page-head").getByRole("button", { name: "저장", exact: true });

  await expect(info.getByLabel("우선순위")).toHaveValue("NONE"); // 기본은 `-`
  await expect(info.getByLabel("공동 담당자 더하기").locator("option:checked")).toHaveText("-");
  await expect(page.getByRole("button", { name: /^(제목|설명) 저장$/ })).toHaveCount(0);
  await expect(save).toBeDisabled(); // 고친 것이 없으면 누를 수 없다

  await page.getByRole("textbox", { name: "제목" }).fill("고친 제목");
  await info.getByLabel("상태").selectOption({ label: "완료" });
  await info.getByLabel("우선순위").selectOption({ label: "높음" });
  await info.getByLabel("마감일").fill("2020-03-04");
  await info.getByLabel("시료 수").fill("12");

  const patches: string[] = [];

  page.on("request", (r) => { if (r.method() === "PATCH" && r.url().includes("/api/v1/tickets/TKD1-1")) patches.push(r.url()); });
  await Promise.all([page.waitForResponse((r) => r.request().method() === "PATCH" && r.ok()), save.click()]);
  await expect(page.getByRole("heading", { level: 1, name: "고친 제목" })).toBeVisible();
  expect(patches).toHaveLength(1); // 요청 한 번

  const got = (await apiCall(page, "GET", "/tickets/TKD1-1")).json.data;

  expect([got.title, got.status, got.priority, got.due_date, got.row_version, got.custom[field]]).toEqual(["고친 제목", "DONE", "HIGH", "2020-03-04", 1, "12"]);
  await expect(save).toBeDisabled();

  await page.locator(".page-head").getByRole("button", { name: "삭제" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  await expect(page.getByRole("tab", { name: /TKD1-1/ })).toHaveCount(0); // 상세 탭이 닫힌다
  await expect(page.getByText("TKD1-1 티켓을 삭제했어요.")).toBeVisible();
  expect((await apiCall(page, "GET", "/tickets/TKD1-1")).json.data.deleted).toBe(true);
});

// T55(A-225): 목록에서 제목은 글자로 먼저, 코드는 뒤에. 누르면 상세 창이 뜨고, 저장하고 닫으면 목록이 바뀐다. 시작일 열이 있다
test("티켓 목록의 제목을 누르면 상세 창이 열리고 시작일 열이 보인다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "TKM1", name: "창 시험" })).json.data.id;

  expect((await createTicket(page, pid, { title: "창 작업", start_date: "2026-03-02" })).status).toBe(201);

  await openScreen(page, "티켓");
  await page.getByLabel("프로젝트").selectOption({ label: "TKM1 · 창 시험" });
  const tree = page.getByRole("treegrid", { name: "티켓" });
  const row = tree.locator("tr.tree-level-3");

  await expect(tree.getByRole("columnheader", { name: "시작일" })).toBeVisible();
  await expect(row).toContainText("2026-03-02");
  await expect(row.getByRole("link")).toHaveCount(0); // 링크 모양 없음
  await expect(row.locator("td.fill")).toHaveText(/창 작업\s*TKM1-1/); // 제목 다음 코드
  // AT-266: 코드도 누르는 자리 안에 있고, 열 이름은 가운데(넓은 이름 열만 제목 시작선에 왼쪽)
  await expect(row.getByRole("button", { name: "창 작업 TKM1-1" })).toBeVisible();
  const align = (name: string) => tree.getByRole("columnheader", { name }).evaluate((el) => getComputedStyle(el).textAlign);

  expect(await align("상태")).toBe("center");
  expect(await align("우선순위")).toBe("center");
  expect(await align("이름")).toBe("left");
  const [head, title] = [await tree.getByRole("columnheader", { name: "이름" }).evaluate((el) => el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft)), (await row.locator(".ticket-open").boundingBox())!.x];

  expect(Math.abs(head - title)).toBeLessThan(2);

  await row.getByRole("button", { name: "창 작업" }).click();
  const dialog = page.getByRole("dialog", { name: "티켓 TKM1-1" });

  await expect(page).not.toHaveURL(/#\/tickets\/TKM1-1$/); // 화면을 옮기지 않는다
  await dialog.getByRole("textbox", { name: "제목" }).fill("창에서 고침");
  await Promise.all([page.waitForResponse((r) => r.request().method() === "PATCH" && r.ok()), dialog.getByRole("button", { name: "저장", exact: true }).click()]);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(row.getByRole("button", { name: "창에서 고침" })).toBeVisible();
});

// AT-276: 알림의 `티켓으로 이동`과 티켓 멘션 칩은 탭 대신 티켓 창으로 연다(A-237). 주소로 들어오면 상세 화면 그대로
test("알림과 멘션의 티켓 링크는 하던 화면 위에 티켓 창으로 열린다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "TKW1", name: "티켓 링크 창" })).json.data.id;

  expect((await createTicket(page, pid, { title: "경도 재측정" })).status).toBe(201);
  const people = (await apiCall(page, "GET", "/tickets/assignees")).json.data;
  const other = people.find((p: { name: string }) => p.name !== E2E_USER.display);

  expect(other, JSON.stringify(people)).toBeTruthy();
  const v = (await apiCall(page, "GET", "/tickets/TKW1-1")).json.data.row_version;

  expect((await apiCall(page, "PATCH", "/tickets/TKW1-1", { assignee_id: other.id, expected_row_version: v })).status).toBe(200); // 이전 알림

  await page.goto("/#/notifications");
  await page.reload();
  await page.getByRole("link", { name: "티켓으로 이동" }).first().click();

  const dialog = page.getByRole("dialog", { name: "티켓 TKW1-1" });

  await expect(dialog.getByRole("heading", { name: "경도 재측정" })).toBeVisible();
  await expect(page.getByRole("tab", { name: /TKW1-1/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/#\/notifications$/);

  const card = await newReport(page);

  await pasteIntoBody(page, card, `${new URL(page.url()).origin}/#/tickets/TKW1-1`);
  await card.locator("a.mention", { hasText: "TKW1-1" }).click();
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/#\/reports\//);
  await page.keyboard.press("Escape");

  await page.goto("/#/tickets/TKW1-1"); // 주소로 열면 상세 화면(탭)
  await expect(page.getByRole("tab", { name: /TKW1-1/ })).toBeVisible();
});
