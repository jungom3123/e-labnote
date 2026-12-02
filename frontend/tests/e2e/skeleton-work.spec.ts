import { expect, type Browser, type Page, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, createProject, createTicket, loginAs } from "./helpers";
import { holdGets } from "./skeleton-helpers";

// T57 묶음 3·4: 실험·배합·측정, 티켓·관리 화면의 스켈레톤(AT-277~AT-286 중 이 화면들 몫).

const WAIT = "불러오는 중이에요";

const waits = (scope: ReturnType<Page["locator"]>) => scope.getByRole("status").filter({ hasText: WAIT });

async function login(browser: Browser, viewport?: { width: number; height: number }) {
  const page = await (await browser.newContext(viewport ? { viewport } : {})).newPage();

  await loginAs(page, E2E_USER);

  return page;
}

// AT-277·AT-284·AT-286: 응답을 붙잡으면 300ms 뒤 스켈레톤, 풀면 사라진다
for (const [path, label] of [
  ["#/catalog", "실험·원료"],
  ["#/templates", "템플릿"],
  ["#/projects", "프로젝트"],
  ["#/permissions", "사용자·권한"],
  ["#/audit", "변경 이력"],
  ["#/operations", "서버·백업"],
  ["#/overview", "전체 보기"],
  ["#/formulations", "배합표"],
  ["#/tickets", "티켓 목록"],
] as const) {
  test(`${label}: 응답을 붙잡으면 스켈레톤, 풀면 사라진다`, async ({ browser }) => {
    const page = await login(browser);
    const hold = await holdGets(page);

    await page.goto(`/${path}`);

    const main = page.locator(".page");

    await expect(waits(main)).not.toHaveCount(0);
    await expect(main.locator(".skeleton").first()).toBeVisible();
    await expect(main.locator(".skeleton").locator("button, a, input")).toHaveCount(0);

    await hold.release();
    await expect(main.locator(".skeleton")).toHaveCount(0);
    await expect(waits(page.locator("body"))).toHaveCount(0);
  });
}

// AT-278: 빠른 응답은 한 번도 보이지 않는다
test("프로젝트: 300ms 안에 응답이 오면 스켈레톤이 보이지 않는다", async ({ browser }) => {
  const page = await login(browser);
  const hold = await holdGets(page);

  await page.goto("/#/projects");

  const skeleton = page.locator(".page .skeleton").first();

  await expect(skeleton).toBeAttached();
  await expect(skeleton).toBeHidden();
  await hold.release();
  await expect(page.locator(".page .skeleton")).toHaveCount(0);
});

// AT-281: 읽는 중에는 빈 상태 문장이 보이지 않는다
test("실험·원료: 읽는 중에는 빈 상태 문장이 없다", async ({ browser }) => {
  const page = await login(browser);
  const hold = await holdGets(page);

  await page.goto("/#/catalog");
  await expect(page.locator(".page .skeleton").first()).toBeVisible();

  for (const text of ["실험이 없어요.", "원료가 없어요."]) await expect(page.getByText(text)).toHaveCount(0);

  await hold.release();
  await expect(page.locator(".page .skeleton")).toHaveCount(0);
});

test("배합표: 프로젝트 카드 스켈레톤, 고른 뒤 읽는 중에는 `배합표가 없어요.`가 없다", async ({ browser }) => {
  const page = await login(browser);
  const pid = (await createProject(page, { code: "SKW1", name: "스켈레톤 배합" })).json.data.id;

  await page.goto("/#/formulations");
  await expect(page.getByRole("list", { name: "프로젝트 고르기" })).toBeVisible();

  const hold = await holdGets(page);

  await page.locator(".page .field-row select").first().selectOption(pid);
  await expect(page.locator(".page .skeleton").first()).toBeVisible();
  await expect(page.getByText("배합표가 없어요.")).toHaveCount(0);

  await hold.release();
  await expect(page.getByText("배합표가 없어요.")).toBeVisible();
  await expect(page.locator(".page .skeleton")).toHaveCount(0);
});

// AT-282: 다시 읽기는 옛 내용을 둔다
test("실험 구역: 검색어를 바꿔 다시 읽을 때는 옛 행이 남고 스켈레톤이 없다", async ({ browser }) => {
  const page = await login(browser);
  const pid = (await createProject(page, { code: "SKW2", name: "스켈레톤 실험" })).json.data.id;

  await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-05-02", title: "SKW 실험 행" });
  await page.goto("/#/catalog");

  const panel = page.getByRole("region", { name: "실험", exact: true });

  await expect(panel.getByRole("cell", { name: "SKW 실험 행" })).toBeVisible();

  const hold = await holdGets(page);

  await panel.getByLabel("검색어").fill("SKW");
  await page.waitForTimeout(700);
  await expect(panel.locator(".skeleton")).toHaveCount(0);
  await expect(panel.getByRole("cell", { name: "SKW 실험 행" })).toBeVisible();
  await hold.release();
});

// 티켓 상세·창·보드
test("티켓: 상세와 보드가 스켈레톤을 보이고, 실패하면 스켈레톤이 사라진다", async ({ browser }) => {
  const page = await login(browser);
  const pid = (await createProject(page, { code: "SKW3", name: "스켈레톤 티켓" })).json.data.id;
  const key: string = (await createTicket(page, pid, { title: "스켈레톤 티켓 하나" })).json.data.key;
  const hold = await holdGets(page);

  await page.goto(`/#/tickets/${key}`);
  await expect(page.locator(".page .skeleton").first()).toBeVisible();
  await expect(page.locator(".page .skeleton").locator("button, a, input")).toHaveCount(0);
  await hold.release();
  await expect(page.getByRole("heading", { name: "스켈레톤 티켓 하나" })).toBeVisible();
  await expect(page.locator(".page .skeleton")).toHaveCount(0);

  // 실패: 스켈레톤은 끝나고 오류 표시만 남는다(빈 쪽)
  const broken = await login(browser);

  await broken.route(`**/api/v1/tickets/${key}`, (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
  await broken.goto(`/#/tickets/${key}`);
  await expect(broken.locator(".page .skeleton")).toHaveCount(0);

  // 보드
  const boardPage = await login(browser);

  await boardPage.evaluate(() => localStorage.setItem("eln:tickets:view", "board"));

  const boardHold = await holdGets(boardPage);

  await boardPage.goto("/#/tickets");
  await boardPage.reload();
  await expect(boardPage.locator(".board.skeleton")).toBeVisible();
  await boardHold.release();
  await expect(boardPage.locator(".skeleton")).toHaveCount(0);
});

// 실험 상세: `불러오는 중…` 자리, 배합 선택 창, 실패
test("실험: 스켈레톤을 보이고 글자 `불러오는 중…`은 없다. 배합 선택 창도 읽는 중이면 스켈레톤이다", async ({ browser }) => {
  const page = await login(browser);
  const pid = (await createProject(page, { code: "SKW4", name: "스켈레톤 실험 상세" })).json.data.id;
  const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-05-02", title: "스켈레톤 실험" })).json.data;
  const hold = await holdGets(page);

  await page.goto(`/#/experiments/${exp.id}`);
  await expect(page.locator(".page .skeleton").first()).toBeVisible();
  await expect(page.getByText("불러오는 중…")).toHaveCount(0);
  await hold.release();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("스켈레톤 실험");
  await expect(page.locator(".page .skeleton")).toHaveCount(0);

  // 배합 선택 창: 배합표 목록만 붙잡는다
  const page2 = await login(browser);
  const tablesOnly = await holdGets(page2, /^((?!formulation-tables).)*$/);

  await page2.goto(`/#/experiments/${exp.id}`);
  await page2.getByRole("button", { name: "배합 선택" }).click();

  const dialog = page2.getByRole("dialog", { name: "배합 선택" });

  await expect(dialog.locator(".skeleton")).toBeVisible();
  await expect(dialog.getByText("배합표가 없어요.")).toHaveCount(0);
  await tablesOnly.release();
  await expect(dialog.getByText("배합표가 없어요.")).toBeVisible();
  await expect(dialog.locator(".skeleton")).toHaveCount(0);

  // 실패: 스켈레톤이 사라지고 기존 안내가 남는다
  const broken = await login(browser);

  await broken.route(`**/api/v1/experiments/${exp.id}`, (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
  await broken.goto(`/#/experiments/${exp.id}`);
  await expect(broken.getByText("실험을 불러오지 못했어요.")).toBeVisible();
  await expect(broken.locator(".page .skeleton")).toHaveCount(0);
});

// AT-283: 전체 보기 실패
test("전체 보기: 첫 응답이 실패하면 스켈레톤이 사라지고 오류 문단이 남는다", async ({ browser }) => {
  const page = await login(browser);

  await page.route("**/api/v1/overview**", (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
  await page.goto("/#/overview");
  await expect(page.locator(".page").getByRole("alert")).toBeVisible();
  await expect(page.locator(".page .skeleton")).toHaveCount(0);
});

// AT-285: 휴대폰 폭
for (const path of ["#/tickets", "#/projects", "#/operations"]) {
  test(`${path}: 375px에서 스켈레톤 상태가 가로로 넘치지 않는다`, async ({ browser }) => {
    const page = await login(browser, { width: 375, height: 800 });
    const hold = await holdGets(page);

    await page.goto(`/${path}`);
    await expect(page.locator(".page .skeleton").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await hold.release();
  });
}

// 리뷰 지적: 배합 주소로 연 뒤 프로젝트를 `선택`(빈 값)으로 되돌려도 스켈레톤이 남지 않는다
test("배합표: 배합 주소로 연 뒤 프로젝트를 비우면 스켈레톤이 없다", async ({ browser }) => {
  const page = await login(browser);
  const pid = (await createProject(page, { code: "SKW9", name: "배합 주소" })).json.data.id;
  const t = (await apiCall(page, "POST", `/projects/${pid}/formulation-tables`, { name: "상도", role: "상도", code: "U" })).json.data.id;
  const col = (await apiCall(page, "POST", `/formulation-tables/${t}/columns`, { name: "수지", kind: "NUMBER" })).json.data.id;

  expect((await apiCall(page, "PUT", `/formulation-tables/${t}/unit`, { unit: "g" })).status).toBe(200);
  const fid = (await apiCall(page, "POST", `/formulation-tables/${t}/rows`, { cells: { [col]: "10" }, remark: "" })).json.data.formulation_id;

  await page.goto(`/#/formulations/${fid}`);
  await expect(page.getByText("SKW9-U-001").first()).toBeVisible();
  await page.locator(".page .field-row select").first().selectOption("");
  await expect(page.getByRole("list", { name: "프로젝트 고르기" })).toBeVisible();
  await expect(page.locator(".page .skeleton")).toHaveCount(0);
});
