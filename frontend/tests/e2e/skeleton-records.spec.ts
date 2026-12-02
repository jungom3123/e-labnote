import { expect, type Browser, type Page, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs, newReport } from "./helpers";
import { holdGets } from "./skeleton-helpers";

// T57 묶음 1·2: 홈·머리줄·사이드바, 보고서·검토·알림 화면의 스켈레톤(AT-277~AT-286 중 이 화면들 몫).

const WAIT = "불러오는 중이에요";

// 홈 배치(`/me/home-layout`)도 붙잡는다: 기본 도우미는 `/me…` 전부를 건너뛴다
const KEEP_ME = /\/(me|auth|health|capabilities)(\?|$)|\/auth\//;

/** 지정한 영역 안에서 스켈레톤 상태 문장(role=status). 숨겨진 300ms 동안은 접근성 트리에 없다. */
const waits = (scope: ReturnType<Page["locator"]>) => scope.getByRole("status").filter({ hasText: WAIT });

async function login(browser: Browser) {
  const page = await (await browser.newContext()).newPage();

  await loginAs(page, E2E_USER);

  return page;
}

// AT-281: 읽는 중에는 빈 상태 문장이 보이지 않는다
for (const [path, label, empty] of [
  ["#/notifications", "알림", "알림이 없어요."],
  ["#/reviews", "검토하기", "지정된 검토 요청이 없어요."],
] as const) {
  test(`${label}: 응답을 붙잡으면 스켈레톤, 빈 상태 문장은 없다. 풀면 스켈레톤이 사라진다`, async ({ browser }) => {
    const page = await login(browser);
    const hold = await holdGets(page);

    await page.goto(`/${path}`);

    const main = page.locator(".page");

    await expect(waits(main)).toHaveCount(1); // 300ms 뒤에 보인다
    await expect(main.locator(".skeleton")).toBeVisible();
    await expect(page.getByText(empty)).toHaveCount(0);
    await expect(main.locator(".skeleton").locator("button, a, input")).toHaveCount(0); // AT-286

    await hold.release();
    await expect(main.locator(".skeleton")).toHaveCount(0);
    await expect(waits(main)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1, name: label })).toBeVisible();
  });
}

// AT-283: 첫 응답이 실패하면 스켈레톤이 끝나고 기존 표시가 그대로다
test("검토하기: 읽기가 실패하면 스켈레톤이 끝나고 오류가 보인다", async ({ browser }) => {
  const page = await login(browser);

  await page.route("**/api/v1/reviews", (route) => (route.request().method() === "GET" ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" }) : route.continue()));
  await page.goto("/#/reviews");
  await expect(page.getByRole("heading", { level: 1, name: "검토하기" })).toBeVisible();
  await expect(page.locator(".page .skeleton")).toHaveCount(0);
});

// AT-277·AT-280: 표 화면은 머리 행을 그대로 그리고 표 행 자리에 뼈대를 둔다
for (const [path, label] of [
  ["#/daily", "내 보고서"],
  ["#/search", "보고서 찾기"],
] as const) {
  test(`${label}: 표 머리는 그대로, 행 자리에 스켈레톤`, async ({ browser }) => {
    const page = await login(browser);
    const hold = await holdGets(page);

    await page.goto(`/${path}`);

    const main = page.locator(".page");

    await expect(main.getByRole("heading", { level: 1, name: label })).toBeVisible();
    await expect(main.getByRole("columnheader", { name: "이름" })).toBeVisible();
    await expect(main.locator("tbody.skeleton")).toBeVisible();
    await expect(waits(main)).toHaveCount(1);
    await expect(main.getByText("보고서가 없어요.")).toHaveCount(0);
    await expect(main.getByText("제출된 보고서가 없어요.")).toHaveCount(0);

    await hold.release();
    await expect(main.locator("tbody.skeleton")).toHaveCount(0);
  });
}

// AT-282: 다시 읽기에는 스켈레톤이 없다(검색어를 바꿔 읽는 동안 옛 표가 남는다)
test("내 보고서: 거르기로 다시 읽을 때 스켈레톤이 없다", async ({ browser }) => {
  const page = await login(browser);

  await newReport(page); // 앞 시험이 만든 자료와 상관없이 옛 행이 하나는 있게
  await page.goto("/#/daily");
  await page.reload();

  const row = page.locator(".page tbody tr").first();

  await expect(row).toBeVisible(); // 첫 읽기가 끝났다

  const hold = await holdGets(page);

  await page.getByLabel("검색어").fill("없는-제목");
  await page.waitForTimeout(700);
  await expect(page.locator(".page .skeleton")).toHaveCount(0);
  await expect(row).toBeVisible(); // 옛 내용이 그대로
  await hold.release();
});

// AT-277: 보고서 편집·열람
test("보고서 편집·열람: 읽는 동안 스켈레톤, 풀면 내용", async ({ browser }) => {
  const page = await login(browser);

  await newReport(page);

  const edit = page.url();
  const noteId = edit.split("/reports/")[1];
  const hold = await holdGets(page);

  await page.goto(edit);
  await page.reload();
  await expect(waits(page.locator(".page"))).toHaveCount(1);
  await expect(page.locator(".page .note-card.skeleton")).toBeVisible();
  await hold.release();
  await expect(page.getByRole("article", { name: /^보고서 / })).toBeVisible();
  await expect(page.locator(".page .skeleton")).toHaveCount(0);

  const hold2 = await holdGets(page);

  await page.goto(`/#/notes/${noteId}`);
  await page.reload();
  await expect(page.locator(".page .skeleton").first()).toBeVisible();
  await hold2.release();
  await expect(page.locator(".page .skeleton")).toHaveCount(0);
});

// AT-278: 300ms 안에 풀면 한 번도 보이지 않는다
test("스켈레톤은 그려진 직후 숨겨져 있고, 그때 풀면 보이지 않고 사라진다", async ({ browser }) => {
  const page = await login(browser);
  const hold = await holdGets(page);

  await page.goto("/#/notifications");

  const box = page.locator(".page .skeleton");

  await expect(box).toBeAttached();

  const style = await box.evaluate((el) => {
    const s = getComputedStyle(el);

    return [s.animationName, s.animationDuration, s.visibility];
  });

  expect(style).toEqual(["skeleton-wait", "0.3s", "hidden"]);
  await hold.release();
  await expect(box).toHaveCount(0);
});

// AT-277·AT-280·AT-285: 홈
test("홈: 칩·런처·최근 알림이 읽는 동안 스켈레톤이고 풀면 실제 내용", async ({ browser }) => {
  const page = await login(browser);
  const hold = await holdGets(page, KEEP_ME);

  await page.reload();

  const home = page.locator("main.page.home");

  await expect(home.locator(".today-chips.skeleton")).toBeVisible();
  await expect(home.locator(".launcher-edit.skeleton")).toBeVisible();
  await expect(home.getByRole("heading", { level: 2, name: "기록" })).toBeVisible(); // 묶음 제목은 실제
  await expect(home.locator(".recent .skeleton")).toBeVisible();
  await expect(home.locator(".launcher-edit.skeleton .launcher-tile")).toHaveCount(14);
  await expect(home.locator(".skeleton").locator("button, a, input")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await hold.release();
  await expect(page.getByRole("navigation", { name: "모든 화면" }).getByRole("link")).toHaveCount(14);
  await expect(home.locator(".skeleton")).toHaveCount(0);
});

// AT-284: 알림 팝오버
test("알림 팝오버: 읽는 동안 스켈레톤, 풀면 내용과 `자세히 보기`", async ({ browser }) => {
  const page = await login(browser);

  await page.goto("/#/search"); // 홈에는 상단 줄이 없다
  await expect(page.getByRole("button", { name: "알림" })).toBeVisible();

  const hold = await holdGets(page);

  await page.getByRole("button", { name: "알림" }).click();

  const pop = page.getByRole("group", { name: "안 읽은 알림" });

  await expect(waits(pop)).toHaveCount(1);
  await expect(pop.locator(".skeleton")).toBeVisible();
  await hold.release();
  await expect(pop.locator(".skeleton")).toHaveCount(0);
  await expect(pop.getByRole("link", { name: "자세히 보기" })).toBeVisible();
});

// AT-284: `모든 화면` 팝오버와 사이드바 바로 가기(홈 배치를 읽는 동안)
test("모든 화면 팝오버·사이드바 바로 가기: 배치를 읽는 동안 스켈레톤", async ({ browser }) => {
  const page = await login(browser);
  const hold = await holdGets(page, KEEP_ME);

  await page.goto("/#/search");
  await page.reload();
  await page.getByRole("button", { name: "모든 화면" }).click();

  const pop = page.locator("#all-screens");

  await expect(pop.locator(".skeleton .launcher-tile")).toHaveCount(14);
  await expect(page.locator("#tab-sidebar .tab-shortcuts .skeleton")).toBeVisible();
  await hold.release();
  await expect(pop.getByRole("link")).toHaveCount(14);
  await expect(page.locator("#tab-sidebar .tab-shortcuts .skeleton")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "바로 가기" })).toBeVisible();
});
