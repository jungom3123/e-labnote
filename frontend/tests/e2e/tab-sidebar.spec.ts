import { devices, expect, type Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { LAUNCHER } from "../../src/features/home/registry";
import { apiCall, loginAs, newReport, openView } from "./helpers";

const side = (page: Page) => page.getByRole("complementary", { name: "사이드바" });
const list = (page: Page) => side(page).getByRole("tablist", { name: "열린 화면" });
const hashOf = (page: Page) => page.evaluate(() => location.hash);
const width = async (page: Page) => (await side(page).boundingBox())!.width;
const ALL_IDS = LAUNCHER.map((i) => i.id);

async function go(page: Page, hash: string) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await expect.poll(() => hashOf(page)).toBe(hash);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
});

// A-194: 열린 탭 아래 바로 가기는 홈 런처 앞 5개, 쓸 수 없는 화면은 흐림 + 자물쇠
test("사이드바 바로 가기는 홈 런처 순서의 앞 5개다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await page.goto("/#/projects");

  const nav = side(page).getByRole("navigation", { name: "바로 가기" });

  await expect(nav.getByRole("link")).toHaveText(["내 보고서", "보고서 찾기", "템플릿", "검토하기", "알림"]);
  await nav.getByRole("link", { name: "템플릿" }).click();
  await expect.poll(() => hashOf(page)).toBe("#/templates");
});

// AT-274(T56): 바로 가기는 화면 설정에서 0~5개를 고른다. 5개면 나머지는 잠기고, 고르면 바로 사이드바가 바뀐다
test("화면 설정에서 바로 가기를 5개까지 고르고 줄일 수 있다", async ({ page }) => {
  await loginAs(page, E2E_USER);

  try {
    await page.goto("/#/projects");
    const nav = side(page).getByRole("navigation", { name: "바로 가기" });

    await side(page).getByRole("button", { name: "설정", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "화면 설정" });
    const box = (name: string) => dialog.getByRole("checkbox", { name, exact: true });

    for (const name of ["내 보고서", "보고서 찾기", "템플릿", "검토하기", "알림"]) await expect(box(name)).toBeChecked();

    await expect(box("티켓")).toBeDisabled(); // 5개를 고른 상태
    await box("템플릿").uncheck();
    await expect(nav.getByRole("link")).toHaveText(["내 보고서", "보고서 찾기", "검토하기", "알림"]);
    await box("변경 이력").check();
    await expect(nav.getByRole("link")).toHaveText(["내 보고서", "보고서 찾기", "검토하기", "알림", "변경 이력"]);
    await expect(box("템플릿")).toBeDisabled();

    for (const name of ["내 보고서", "보고서 찾기", "검토하기"]) await box(name).uncheck();
    await expect(nav.getByRole("link")).toHaveText(["알림", "변경 이력"]);

    // 홈 순서를 저장해도 고른 바로 가기는 그대로
    expect((await apiCall(page, "PUT", "/me/home-layout", { order: ALL_IDS, hidden: [] })).json.data.shortcuts).toEqual(["notifications", "audit"]);
    await page.reload();
    await expect(nav.getByRole("link")).toHaveText(["알림", "변경 이력"]);
  } finally {
    await apiCall(page, "PUT", "/me/home-layout", { order: ALL_IDS, hidden: [], shortcuts: null });
  }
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

  // 선택하지 않은 탭 줄은 버튼을 숨기고 마우스를 올리면 보인다(A-193)
  const others = side(page).locator(".tab-act-row:not([data-selected])").first();

  await expect(others.locator(".tab-act").first()).toHaveCSS("opacity", "0");
  await others.hover();
  await expect(others.locator(".tab-act").first()).toHaveCSS("opacity", "1");
  await page.mouse.move(800, 400);
  await expect(side(page).getByText("2/8")).toBeVisible();
  await expect(page.locator(".app-header").getByRole("tablist")).toHaveCount(0);
  expect((await page.locator(".app-header").boundingBox())!.height).toBeLessThanOrEqual(70);

  await openView(page);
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
  await expect(page.locator("#pane-0 h1")).toHaveText("프로젝트");

  await tab("배합표").focus();
  await page.keyboard.press("Space");
  await expect(page.locator("#pane-0 h1")).toHaveText("배합표");
});

test("접힌 사이드바에서 Tab으로 닿는 요소는 모두 눈에 보인다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/formulations");
  await side(page).getByRole("button", { name: "사이드바 접기" }).click();
  await expect.poll(async () => Math.abs((await width(page)) - 56)).toBeLessThanOrEqual(1);
  await side(page).getByRole("button", { name: "사이드바 펴기" }).focus();

  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");

    const box = await page.evaluate(() => {
      const a = document.activeElement;

      return { inSide: !!a?.closest("aside"), w: a?.clientWidth ?? 0, h: a?.clientHeight ?? 0, name: a?.textContent }; // 테두리를 뺀 안쪽 크기
    });

    if (!box.inSide) break;
    expect(box.w, `보이지 않는 요소에 포커스: ${box.name}`).toBeGreaterThan(0);
    expect(box.h, `보이지 않는 요소에 포커스: ${box.name}`).toBeGreaterThan(0);
  }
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
  await openView(page);
  await page.getByRole("button", { name: "좌우 분할" }).click();
  await expect(page.getByRole("tabpanel")).toHaveCount(2);
  await expect.poll(async () => Math.abs((await width(page)) - 240)).toBeLessThanOrEqual(1); // 폭 전환(150ms)이 끝날 때까지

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
  await expect(page.locator("#pane-0 h1")).toHaveText("배합표");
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

// AT-204
test("사이드바 아래는 계정·사용 방법·설정 순서이고 설정은 화면 설정 창을 연다", async ({ page }) => {
  await loginAs(page, E2E_USER);

  for (const hash of ["#/", "#/formulations"]) {
    await go(page, hash);

    // 이름과 로그아웃은 한 줄, 그 아래에 사용 방법, 설정 순서
    const [name, logout, help, settings] = await Promise.all([side(page).getByText(`${E2E_USER.display}님`), side(page).getByRole("button", { name: "로그아웃" }), side(page).getByRole("button", { name: "사용 방법" }), side(page).getByRole("button", { name: "설정" })].map(async (l) => (await l.boundingBox())!));

    expect(Math.abs(name.y + name.height / 2 - (logout.y + logout.height / 2)), hash).toBeLessThan(2);
    expect(name.x, hash).toBeLessThan(logout.x);
    expect(help.y, hash).toBeGreaterThan(logout.y + logout.height - 1);
    expect(settings.y, hash).toBeGreaterThan(help.y + help.height - 1);
    await expect(side(page).getByRole("button", { name: "사용 방법" })).toHaveAttribute("aria-haspopup", "dialog");
    await expect(side(page).getByRole("button", { name: "설정" })).toHaveAttribute("aria-haspopup", "dialog");

    const head = page.locator(".app-header");

    for (const name of ["로그아웃", "사용 방법", "화면 설정"]) await expect(head.getByRole("button", { name }), `${hash} ${name}`).toHaveCount(0);
  }

  const settings = side(page).getByRole("button", { name: "설정", exact: true });

  await settings.click();
  await expect(page.getByRole("dialog", { name: "화면 설정" })).toBeVisible();
  await page.getByRole("dialog", { name: "화면 설정" }).getByRole("button", { name: "닫기" }).click();
  await expect(page.getByRole("dialog", { name: "화면 설정" })).toHaveCount(0);
  await expect(settings).toBeFocused();
});

test("설정의 순서 변경은 다른 화면에서도 홈 편집 모드를 연다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/formulations");
  await side(page).getByRole("button", { name: "설정" }).click();
  await page.getByRole("dialog", { name: "화면 설정" }).getByRole("button", { name: "홈 아이콘 순서 변경" }).click();
  await expect.poll(() => hashOf(page)).toBe("#/");

  const edit = page.getByRole("region", { name: "홈 아이콘 순서 변경" });

  await expect(edit).toBeVisible();
  await edit.getByRole("button", { name: "취소" }).click();
  await expect(edit).toHaveCount(0);
  await expect(side(page).getByRole("button", { name: "설정" })).toBeFocused();
});

test("홈에서도 설정의 순서 변경이 편집 모드를 연다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/");
  await side(page).getByRole("button", { name: "설정" }).click();
  await page.getByRole("dialog", { name: "화면 설정" }).getByRole("button", { name: "홈 아이콘 순서 변경" }).click();

  const edit = page.getByRole("region", { name: "홈 아이콘 순서 변경" });

  await expect(edit).toBeVisible();
  await expect(side(page).getByRole("button", { name: "설정", exact: true })).toBeDisabled(); // 편집 중에는 다시 열 수 없다
  await edit.getByRole("button", { name: "취소" }).click();
  await expect(side(page).getByRole("button", { name: "설정", exact: true })).toBeEnabled();
});

test("검토 전용 세션에는 설정이 없다", async ({ browser }) => {
  const phone = await (await browser.newContext({ ...devices["iPhone 13"] })).newPage();

  await loginAs(phone, E2E_MEMBER);
  await phone.getByRole("button", { name: "메뉴" }).click();

  const drawer = phone.getByRole("dialog", { name: "메뉴" });

  await expect(drawer.getByRole("button", { name: "로그아웃" })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "사용 방법" })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "설정" })).toHaveCount(0);
});

test("휴대폰 서랍의 사용 방법·설정은 서랍을 닫고 연다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await page.setViewportSize({ width: 375, height: 812 });
  await go(page, "#/formulations");

  const menu = page.locator(".app-header").getByRole("button", { name: "메뉴" });
  const drawer = page.getByRole("dialog", { name: "메뉴" });
  const coach = page.getByRole("dialog", { name: "사용 방법" });

  await menu.click();
  await drawer.getByRole("button", { name: "사용 방법" }).click();
  await expect(drawer).toBeHidden();
  await expect(coach).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(coach).toHaveCount(0);
  await expect(menu).toBeFocused();

  await menu.click();
  await drawer.getByRole("button", { name: "설정" }).click();
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("dialog", { name: "화면 설정" })).toBeVisible();
  await page.getByRole("dialog", { name: "화면 설정" }).getByRole("button", { name: "닫기" }).click();
  await expect(menu).toBeFocused();
});

test("홈에서 서랍의 탭을 고르면 포커스가 메뉴 버튼으로 돌아온다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/formulations");
  await go(page, "#/");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "메뉴" }).click();
  await page.getByRole("dialog", { name: "메뉴" }).getByRole("tab", { name: "배합표" }).click();
  await expect.poll(() => hashOf(page)).toBe("#/formulations");
  await expect(page.locator(".app-header").getByRole("button", { name: "메뉴" })).toBeFocused();
});

test("[ 키는 열린 창이 있으면 접지 않고 메뉴 닫기는 포커스를 메뉴로 돌린다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/formulations");
  await side(page).getByRole("button", { name: "설정" }).click();
  await expect(page.getByRole("dialog", { name: "화면 설정" })).toBeVisible();
  await page.keyboard.press("[");
  await page.waitForTimeout(300);
  expect(Math.abs((await width(page)) - 240)).toBeLessThanOrEqual(1);
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 375, height: 812 });

  const menu = page.locator(".app-header").getByRole("button", { name: "메뉴" });
  const drawer = page.getByRole("dialog", { name: "메뉴" });

  await menu.click();
  await drawer.getByRole("button", { name: "메뉴 닫기" }).click();
  await expect(drawer).toBeHidden();
  await expect(menu).toBeFocused();
});

test("서랍에서 마지막 탭을 닫아 홈으로 가도 포커스가 메뉴 버튼으로 돌아온다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/formulations");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "메뉴" }).click();
  await page.getByRole("dialog", { name: "메뉴" }).getByRole("button", { name: "배합표 탭 닫기" }).click();
  await expect.poll(() => hashOf(page)).toBe("#/");
  await expect(page.getByRole("dialog", { name: "메뉴" })).toBeHidden();
  await expect(page.locator(".app-header").getByRole("button", { name: "메뉴" })).toBeFocused();
});

// AT-207 (A-153): 진행 순서·구역 목차는 어느 화면에도 없고, 필수 표시(*)는 남는다
test("AT-207 진행 순서·구역 목차가 어느 화면에도 없고 필수 표시는 남는다", async ({ page }) => {
  await loginAs(page, E2E_USER);

  const none = async (where: string) => {
    await expect(page.getByRole("navigation", { name: /진행 순서|이 화면의 구역/ }), where).toHaveCount(0);
    await expect(page.locator("[data-step], [data-section]"), where).toHaveCount(0);
  };

  for (const route of ["#/", "#/daily", "#/search", "#/reviews", "#/notifications", "#/projects", "#/formulations", "#/analytics", "#/catalog", "#/templates", "#/permissions", "#/audit", "#/operations"]) {
    await go(page, route);
    await page.waitForTimeout(200);
    await none(route);
  }

  const card = await newReport(page);

  await none("보고서 작성");
  expect(await card.getByLabel("제목", { exact: true }).evaluate((el) => getComputedStyle(el.closest("label")!, "::after").content)).toContain("*");
});

// 접힌 띠에는 탭 아이콘만 남고 새로 고침·닫기 버튼은 없다(아이콘과 겹치지 않게)
test("접힌 사이드바의 탭 줄에는 아이콘만 있다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/formulations");
  await side(page).getByRole("button", { name: "사이드바 접기" }).click();
  await expect.poll(() => width(page)).toBe(56);
  await expect(side(page).getByRole("button", { name: "배합표 탭 닫기" })).toBeHidden();
  await expect(side(page).getByRole("button", { name: "배합표 새로 고침" })).toBeHidden();

  const tab = (await list(page).getByRole("tab").first().boundingBox())!;

  expect(tab.width).toBeGreaterThanOrEqual(52); // 줄 전체가 탭 버튼(왼쪽 선 2px 제외)
  await side(page).getByRole("button", { name: "사이드바 펴기" }).click();
  await expect(side(page).getByRole("button", { name: "배합표 탭 닫기" })).toBeVisible();
});

// 접기·펴기는 폭이 부드럽게 바뀌고, 동작 줄이기에서는 바로 바뀐다
test("사이드바 접기·펴기는 폭 전환이 있고 동작 줄이기에서는 없다", async ({ page }) => {
  await loginAs(page, E2E_USER);

  const motion = () => side(page).evaluate((el) => {
    const s = getComputedStyle(el);

    return `${s.transitionProperty} ${s.transitionDuration}`;
  });

  expect(await motion()).toBe("width 0.15s");
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await motion()).not.toContain("width");
});

// 설정 창은 설정 버튼 바로 위에 말풍선으로 열리고, 닫기·설정 저장 때 줄어들며 닫힌다
test("설정 창은 설정 버튼 위 말풍선으로 열리고 닫을 때 줄어들며 사라진다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/formulations");

  const button = side(page).getByRole("button", { name: "설정", exact: true });
  const dialog = page.getByRole("dialog", { name: "화면 설정" });

  for (const folded of [false, true]) {
    if (folded) await side(page).getByRole("button", { name: "사이드바 접기" }).click();

    await button.click();
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("data-anchored", "");
    await expect.poll(() => dialog.evaluate((el) => el.getAnimations().length)).toBe(0); // 여는 전환이 끝날 때까지

    const [b, d, tail] = [(await button.boundingBox())!, (await dialog.boundingBox())!, (await dialog.locator(".settings-tail").boundingBox())!];

    expect(d.y + d.height, `접힘 ${folded}`).toBeLessThanOrEqual(b.y); // 버튼 바로 위
    expect(b.y - (d.y + d.height)).toBeLessThanOrEqual(16);
    expect(d.y, `접힘 ${folded}`).toBeGreaterThanOrEqual(0); // 구역이 늘어도 창 위가 화면 안(T56)
    expect(d.x).toBeLessThanOrEqual(b.x + b.width / 2); // 버튼 쪽에서 오른쪽으로 펼쳐진다
    expect(Math.abs(tail.x + tail.width / 2 - (b.x + b.width / 2))).toBeLessThanOrEqual(2); // 꼬리는 버튼 가운데를 가리킨다
    expect(tail.y).toBeGreaterThan(d.y + d.height - tail.height);

    await dialog.getByRole("button", { name: "닫기" }).click();
    await expect(dialog).toHaveAttribute("data-closing", "");
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();
  }

  // 설정 저장도 창을 닫고 스낵바로 알린다
  await button.click();
  await dialog.getByRole("button", { name: "설정 저장" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("알림 설정을 저장했어요.")).toBeVisible();
});
