import { devices, expect, type Locator, type Page, test } from "@playwright/test";
import { LAUNCHER, LAUNCHER_GROUPS } from "../../src/features/home/registry";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs, newReport, openScreen, setRoles, submitVia } from "./helpers";

/** 사이드바 아래의 설정 버튼(옛 홈 머리줄 `화면 설정`, T50). */
const settingsBtn = (page: Page) => page.getByRole("complementary", { name: "사이드바" }).getByRole("button", { name: "설정", exact: true });

// AT-082: 로그인하면 1단계 홈, 타일로 2단계 화면, 홈 버튼으로 돌아온다.
test("홈 그리드에서 화면을 열고 홈 버튼으로 돌아온다", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await loginAs(page, E2E_USER);
  await expect(page).toHaveURL(/\/(#\/)?$/);
  await expect(page.getByText(`${E2E_USER.display}님`)).toBeVisible();
  await expect(page.getByText(/\d{4}년 \d{1,2}월 \d{1,2}일 .요일/)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("오늘 할 일"); // 날짜는 h1이 아니다(A-198)
  await expect(settingsBtn(page)).toBeVisible();

  // 할 일 요약 칩: 숫자와 함께, 누르면 그 화면(A-198)
  const chips = page.getByRole("navigation", { name: "할 일 요약" });

  await expect(chips.getByRole("link", { name: /^작성 중 보고서 \d+$/ })).toBeVisible();
  await expect(chips.getByRole("link", { name: /^안 읽은 알림 \d+$/ })).toBeVisible();
  // AT-267: 요약 칩은 아래 런처 타일과 같은 폭·높이(T56)
  const chipBox = (await chips.getByRole("link").first().boundingBox())!;
  const tileBox = (await page.getByRole("navigation", { name: "모든 화면" }).getByRole("link").first().boundingBox())!;

  expect(Math.abs(chipBox.width - tileBox.width)).toBeLessThan(1);
  expect(Math.abs(chipBox.height - tileBox.height)).toBeLessThan(1);
  await chips.getByRole("link", { name: /^작성 중 보고서/ }).click();
  await expect(page).toHaveURL(/#\/daily$/);
  await page.getByRole("link", { name: "홈", exact: true }).click();

  const grid = page.getByRole("navigation", { name: "모든 화면" });
  await expect(grid.getByRole("link")).toHaveCount(14); // E2E_USER는 관리자
  await expect(grid.getByRole("link", { name: "측정 결과" })).not.toHaveAttribute("aria-current", /.*/);
  await expect(grid.getByRole("link", { name: "템플릿" })).not.toHaveAttribute("aria-disabled", /.*/); // A-48: 자료 열람은 기본 권한

  await grid.getByRole("link", { name: "측정 결과" }).click();
  await expect(page).toHaveURL(/#\/analytics$/);
  await expect(page.getByRole("heading", { level: 1, name: "측정 결과" })).toBeVisible();
  await expect(page.locator(".app-header .screen-title")).toHaveCount(0); // 상단 줄에 화면 이름을 다시 쓰지 않는다(A-164)
  await page.getByRole("link", { name: "홈", exact: true }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(grid.getByRole("link")).toHaveCount(14);

  // 검토 전용(휴대폰) 세션(A-46): 13개가 모두 보이고 작성·자료·관리 화면은 흐리게, 누르면 안내만. 화면 설정 없음
  const phone = await (await browser.newContext({ ...devices["iPhone 13"] })).newPage();
  await loginAs(phone, E2E_MEMBER);
  const phoneGrid = phone.getByRole("navigation", { name: "모든 화면" });
  await expect(phoneGrid.getByRole("link")).toHaveCount(14);
  await expect(phoneGrid.getByRole("link", { name: "보고서 찾기" })).not.toHaveAttribute("aria-disabled", /.*/);
  const write = phoneGrid.getByRole("link", { name: "내 보고서", exact: true });
  await expect(write).toHaveAttribute("aria-disabled", "true");
  await write.dispatchEvent("click"); // aria-disabled는 Playwright가 기다리고, force는 첫 등장 움직임 중 좌표가 빗나가 요소에 직접 보낸다
  await expect(phone.getByText("검토 전용 모드에서는 열 수 없는 화면이에요.")).toBeVisible();
  await expect(phone).toHaveURL(/\/(#\/)?$/);

  await phone.goto("/#/daily");
  await expect(phone.getByText("이 화면은 검토 전용 모드에서 열 수 없어요.")).toBeVisible();
  // 검토 전용 안내는 머리줄 안에 있어 사이드바 높이 계산(--header-h)에 들어간다
  await expect(phone.locator(".app-header").getByRole("status", { name: "세션 모드" })).toBeVisible();
});

// A-46: 쓸 수 없는 화면 아이콘은 숨기지 않고 흐리게 + 자물쇠, 누르면 이동 대신 4초 안내. 팝오버도 같다.
test("권한이 없는 화면 아이콘은 흐리게 보이고 누르면 안내가 잠깐 뜬다", async ({ page }) => {
  await loginAs(page, E2E_MEMBER); // 관리 권한이 없는 사용자
  const grid = page.getByRole("navigation", { name: "모든 화면" });
  const toast = page.getByText("접근 권한이 없는 화면이에요.");

  await expect(grid.getByRole("link")).toHaveCount(14);
  const admin = grid.getByRole("link", { name: "사용자·권한" });

  await expect(admin).toHaveAttribute("aria-disabled", "true");
  await expect(admin.locator(".launcher-lock")).toBeVisible();
  await expect(grid.getByRole("link", { name: "보고서 찾기" })).not.toHaveAttribute("aria-disabled", /.*/);

  await admin.dispatchEvent("click"); // aria-disabled는 Playwright가 기다리고, force는 첫 등장 움직임 중 좌표가 빗나가 요소에 직접 보낸다
  await expect(toast).toBeVisible();
  await expect(page).toHaveURL(/\/(#\/)?$/);
  await expect(toast).toBeHidden({ timeout: 6000 });

  // 쓸 수 있는 아이콘은 그대로 연다
  await grid.getByRole("link", { name: "보고서 찾기" }).click();
  await expect(page).toHaveURL(/#\/search$/);

  // 팝오버도 같고, Enter로 눌러도 이동하지 않으며 팝오버는 열린 채다
  await page.getByRole("button", { name: "모든 화면" }).click();
  const ops = grid.getByRole("link", { name: "서버·백업" });

  await expect(ops).toHaveAttribute("aria-disabled", "true");
  await ops.focus();
  await page.keyboard.press("Enter");
  await expect(toast).toBeVisible();
  await expect(page).toHaveURL(/#\/search$/);
  await expect(grid).toBeVisible();
});

// 검토 전용 세션에서 검토 권한이 없으면 검토하기는 권한 안내. 새로 누르면 안내를 바꾸고 4초를 다시 잰다
test("흐린 타일 안내는 새로 누르면 바뀌고 시간을 다시 잰다", async ({ browser }) => {
  const phone = await (await browser.newContext({ ...devices["iPhone 13"] })).newPage();
  const noGrants = { json: { data: { policy_version: "x", authz_epoch: 0, roles: { manager: false, approver: false, author: false } } } };

  await phone.route("**/api/v1/me/capabilities", (r) => r.fulfill(noGrants));
  await loginAs(phone, E2E_MEMBER);
  const grid = phone.getByRole("navigation", { name: "모든 화면" });
  const mode = phone.getByText("검토 전용 모드에서는 열 수 없는 화면이에요.");
  const denied = phone.getByText("접근 권한이 없는 화면이에요.");

  await expect(grid.getByRole("link", { name: "검토하기" })).toHaveAttribute("aria-disabled", "true");
  await grid.getByRole("link", { name: /^내 보고서/ }) /* 할 일 상태 줄이 이름 뒤에 붙는다(A-197) */.dispatchEvent("click");
  await expect(mode).toBeVisible();
  await phone.waitForTimeout(3000);
  await grid.getByRole("link", { name: "검토하기" }).dispatchEvent("click");
  await expect(denied).toBeVisible();
  await expect(mode).toHaveCount(0);
  await phone.waitForTimeout(2000); // 첫 누르기에서 5초, 둘째에서 2초
  await expect(denied).toBeVisible();
  await expect(denied).toBeHidden({ timeout: 3000 }); // 둘째에서 약 4초
  await expect(phone).toHaveURL(/\/(#\/)?$/);
});

// 안내는 권한 다시 읽기를 기다리지 않고 바로 뜬다
test("흐린 타일 안내는 권한 다시 읽기가 느려도 바로 뜬다", async ({ page }) => {
  let calls = 0;

  await page.route("**/api/v1/me/capabilities", async (r) => {
    if (calls++ > 0) await new Promise((done) => setTimeout(done, 3000));

    await r.fulfill({ json: { data: { policy_version: "x", authz_epoch: 0, roles: { manager: false, approver: false, author: false } } } });
  });
  await loginAs(page, E2E_USER);
  const analytics = page.getByRole("navigation", { name: "모든 화면" }).getByRole("link", { name: "서버·백업" });

  await expect(analytics).toHaveAttribute("aria-disabled", "true");
  await analytics.dispatchEvent("click");
  await expect(page.getByText("접근 권한이 없는 화면이에요.")).toBeVisible({ timeout: 1000 });
});

test("권한을 못 읽으면 권한이 필요한 아이콘을 흐리게 보인다", async ({ page }) => {
  await page.route("**/api/v1/me/capabilities", (r) => r.abort());
  await loginAs(page, E2E_USER);
  const grid = page.getByRole("navigation", { name: "모든 화면" });

  await expect(grid.getByRole("link")).toHaveCount(14);
  await expect(grid.getByRole("link", { name: "서버·백업" })).toHaveAttribute("aria-disabled", "true");
  await expect(grid.getByRole("link", { name: "보고서 찾기" })).not.toHaveAttribute("aria-disabled", /.*/);
});

// 권한은 로그인 때 한 번 읽으므로, 흐린 아이콘을 누르면 다시 읽어 그새 받은 권한(예: 프로젝트 생성)이면 연다
test("흐린 아이콘을 누르면 권한을 다시 읽고 이제 쓸 수 있으면 연다", async ({ page }) => {
  await page.route("**/api/v1/me/capabilities", (r) => r.fulfill({ json: { data: { policy_version: "x", authz_epoch: 0, roles: { manager: false, approver: false, author: false } } } }));
  await loginAs(page, E2E_USER);
  const analytics = page.getByRole("navigation", { name: "모든 화면" }).getByRole("link", { name: "서버·백업" });

  await expect(analytics).toHaveAttribute("aria-disabled", "true");
  await page.unroute("**/api/v1/me/capabilities");
  await analytics.dispatchEvent("click");
  await expect(page).toHaveURL(/#\/operations$/);
  await expect(page.getByText("접근 권한이 없는 화면이에요.")).toHaveCount(0);
});

// AT-085: 최근 알림 5건, 안 읽은 항목 굵게, 누르면 대상 개정본으로.
test("홈 최근 알림에서 대상 개정본으로 이동하고 읽음 처리된다", async ({ browser }) => {
  const writer = await (await browser.newContext()).newPage();
  await loginAs(writer, E2E_USER);
  const m = (await apiCall(writer, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  await setRoles(writer, E2E_MEMBER.login, { approver: true });

  const c = (await apiCall(writer, "POST", "/notes", { work_date: "2026-07-07" })).json.data;

  const s = (await apiCall(writer, "PATCH", `/notes/${c.note_id}/draft`, {
    __ifMatch: c.etag, title: "홈 알림 노트", result_summary: "결과",
    no_experiments: true,
  })).json.data;

  await submitVia(writer, c.note_id, s.draft_version, m.id);

  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);
  const panel = member.getByRole("region", { name: "최근 알림" });
  const item = panel.getByRole("link", { name: new RegExp(`검토 요청 · ${c.draft.display_number} · v1`) });
  await expect(item).toHaveCSS("font-weight", "700");
  expect(await panel.getByRole("listitem").count()).toBeLessThanOrEqual(5);
  // 종류 아이콘 + 상대 시각, 정확한 시각은 title(A-199)
  await expect(item.locator("svg")).toHaveCount(1);
  await expect(item.locator("time")).toHaveText(/^(방금|\d+분 전)$/);
  await expect(item.locator("time")).toHaveAttribute("title", /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);

  const read = member.waitForResponse((r) => r.url().endsWith("/read") && r.request().method() === "POST");
  await item.click();
  expect((await read).status()).toBe(204);
  await expect(member).toHaveURL(new RegExp(`#/notes/${c.note_id}/revisions/[0-9a-f-]+$`));
  // 화면이 실제로 바뀐 뒤 돌아가야 홈이 다시 마운트되어 알림을 다시 읽는다
  await expect(member.getByRole("region", { name: "선택한 개정본" })).toBeVisible();
  await member.goBack();
  await expect(item).not.toHaveCSS("font-weight", "700");

  await panel.getByRole("link", { name: "모두 보기" }).click();
  await expect(member).toHaveURL(/#\/notifications$/);
  await expect(member.getByRole("heading", { name: "알림", exact: true })).toBeVisible();

  await member.route("**/api/v1/notifications", (r) => r.fulfill({ status: 500, json: { error: { code: "X", message: "x" } } }));
  await member.goto("/#/");
  await expect(panel.getByRole("alert")).toHaveText("알림을 불러오지 못했어요.");
  await member.unroute("**/api/v1/notifications");
  await panel.getByRole("button", { name: "다시 시도" }).click();
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await expect(item).toBeVisible();
  // 런처는 알림 실패와 무관하게 보인다
  await expect(member.getByRole("navigation", { name: "모든 화면" }).getByRole("link", { name: "보고서 찾기" })).toBeVisible();
});

// AT-084: 모든 화면 팝오버 열기·닫기·포커스·현재 화면 표시.
test("모든 화면 팝오버는 Esc·바깥 클릭·이동으로 닫힌다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await page.goto("/#/search");
  const button = page.getByRole("button", { name: "모든 화면" });
  const pop = page.getByRole("navigation", { name: "모든 화면" });

  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(pop).toHaveCount(0);

  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(pop.getByRole("link", { name: "보고서 찾기" })).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Tab");
  await expect(pop.getByRole("link").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(pop).toHaveCount(0);
  await expect(button).toBeFocused();

  await button.click();
  await page.mouse.click(10, 600); // 팝오버 바깥
  await expect(pop).toHaveCount(0);

  // 버튼을 다시 누르면 닫힌다
  await button.click();
  await expect(pop).toBeVisible();
  await button.click();
  await expect(pop).toHaveCount(0);
  await expect(button).toHaveAttribute("aria-expanded", "false");

  // 포커스가 팝오버 밖으로 나가면 닫힌다
  await button.click();
  await page.getByRole("button", { name: "로그아웃" }).focus();
  await expect(pop).toHaveCount(0);

  await button.click();
  await pop.getByRole("link", { name: "서버·백업" }).click();
  await expect(page).toHaveURL(/#\/operations$/);
  await expect(pop).toHaveCount(0);
});

// AT-158: 확대 전환 150ms, 동작 줄이기에서는 없음
test("모든 화면 팝오버는 확대 전환으로 열리고 동작 줄이기에서는 전환이 없다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await page.goto("/#/search");
  const pop = page.locator("#all-screens");
  const anim = () => pop.evaluate((el) => [getComputedStyle(el).animationName, getComputedStyle(el).animationDuration, getComputedStyle(el).transform]);

  await page.getByRole("button", { name: "모든 화면" }).click();
  expect((await anim()).slice(0, 2)).toEqual(["zoom-in", "0.15s"]);
  await expect.poll(async () => (await anim())[2]).toBe("none");
  await page.keyboard.press("Escape");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "모든 화면" }).click();
  expect((await anim())[0]).toBe("none");
});

test("팝오버는 주소가 바뀌면(뒤로 가기) 닫힌다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await page.goto("/#/search");
  await openScreen(page, "측정 결과");
  await expect(page).toHaveURL(/#\/analytics$/);

  await page.getByRole("button", { name: "모든 화면" }).click();
  await expect(page.getByRole("navigation", { name: "모든 화면" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/search$/);
  await expect(page.getByRole("navigation", { name: "모든 화면" })).toHaveCount(0);
});

// AT-084: 아이콘 전용 상단 줄 — 이름·44px·툴팁·현재 화면.
test("상단 줄 아이콘 버튼은 이름·44px·툴팁을 갖는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await page.goto("/#/search");

  const home = page.getByRole("link", { name: "홈", exact: true });
  const all = page.getByRole("button", { name: "모든 화면" });
  const bell = page.getByRole("button", { name: "알림", exact: true });

  for (const target of [home, all, bell]) {
    const box = (await target.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }

  await expect(page.getByRole("tooltip")).toHaveCount(0);
  // 설정 버튼은 화면 설정을 다 읽을 때까지 비활성이라, 포커스가 실제로 간 뒤에 Tab을 누른다
  await expect(settingsBtn(page)).toBeEnabled();
  await settingsBtn(page).focus();
  await expect(settingsBtn(page)).toBeFocused();
  await page.keyboard.press("Tab"); // 사이드바 다음 Tab은 머리줄 첫 버튼인 홈
  await expect(home).toBeFocused();
  await expect(page.getByRole("tooltip", { name: "홈" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);

  // 상단 줄은 왼쪽(홈·모든 화면)과 오른쪽(알림·이름·로그아웃·신호)으로 나뉜다
  expect((await bell.boundingBox())!.x).toBeGreaterThan((await home.boundingBox())!.x + 400);

  // 알림 아이콘은 화면을 옮기지 않고 알림 팝오버를 연다(A-148)
  await expect(bell).toHaveAttribute("aria-expanded", "false");
  await bell.click();
  await expect(page).toHaveURL(/#\/search$/);
  await expect(bell).toHaveAttribute("aria-expanded", "true");
});

test("상단 줄 종에 안 읽은 알림 수가 보이고 설명으로 읽힌다", async ({ page }) => {
  await page.route("**/api/v1/notifications/summary", (r) => r.fulfill({ json: { data: { unread: 3, show_badge: true } } }));
  await loginAs(page, E2E_USER);
  await page.goto("/#/search");
  const bell = page.getByRole("button", { name: "알림", exact: true });
  await expect(bell.getByLabel("안 읽은 알림 3건")).toBeVisible();
  await expect(bell).toHaveAccessibleDescription(/안 읽은 알림 3건/);

  // 배지를 끈 설정이면 보이지 않는다
  await page.route("**/api/v1/notifications/summary", (r) => r.fulfill({ json: { data: { unread: 3, show_badge: false } } }));
  await openScreen(page, "측정 결과");
  await expect(bell.getByLabel(/안 읽은 알림/)).toHaveCount(0);
});

// spec 3.3·8: 접근할 수 없는 알림은 시스템 알림이라도 글자만(링크 없음).
test("접근할 수 없는 알림은 링크 없이 보인다", async ({ page }) => {
  await page.route("**/api/v1/notifications", (r) => r.fulfill({ json: { data: [
    { id: "00000000-0000-4000-8000-000000000001", kind: "BACKUP_DUE", read: false, accessible: false, display_number: null, note_id: null, revision_no: null, created_at: "2026-10-29T01:00:00+00:00", target_type: "system", target_id: null },
  ] } }));
  await loginAs(page, E2E_USER);
  const panel = page.getByRole("region", { name: "최근 알림" });
  await expect(panel.getByRole("listitem")).toHaveText(/접근할 수 없는 기록/);
  await expect(panel.getByRole("listitem").getByRole("link")).toHaveCount(0);
  await expect(panel.getByRole("link", { name: "모두 보기" })).toBeVisible();
});

const ALL_IDS = LAUNCHER.map((i) => i.id);

// 홈·편집 모드·팝오버는 묶음(기록·실험·관리) 순서로 보인다(A-197, T56)
const LABELS = LAUNCHER_GROUPS.flatMap((g) => LAUNCHER.filter((i) => i.group === g)).map((i) => i.label);
const groupTiles = (edit: Locator, g: string) => edit.getByRole("region", { name: g }).getByRole("button");

// 홈 그리드의 알림 링크에는 안 읽은 수 배지 글자가 붙을 수 있다
// 홈은 기록·실험·관리 묶음 순서로 보이고(A-197), 타일 글에는 배지·한 줄 상태가 붙을 수 있다
const LINK_LABELS = LAUNCHER_GROUPS.flatMap((g) => LAUNCHER.filter((i) => i.group === g)).map((i) => new RegExp(`^${i.label}`));

/** 저장된 배치를 기본값으로 되돌린다(다른 시험에 영향 없게). */
const restoreDefaults = (page: Page) => apiCall(page, "PUT", "/me/home-layout", { order: ALL_IDS, hidden: [] });

/** 화면 설정 → [홈 아이콘 순서 변경]으로 홈 그리드를 편집 모드로 바꾼다. */
async function enterEdit(page: Page) {
  await settingsBtn(page).click();
  const dialog = page.getByRole("dialog", { name: "화면 설정" });

  await dialog.getByRole("button", { name: "홈 아이콘 순서 변경" }).click();
  await expect(dialog).toHaveCount(0);
  const edit = page.getByRole("region", { name: "홈 아이콘 순서 변경" });

  await expect(edit.getByText("아이콘을 끌어서 옮기세요")).toBeVisible();

  return edit;
}

const tiles = (edit: Locator) => edit.getByRole("list").getByRole("button");

/** 첫 줄에 놓인 타일 수 = 열 수. */
async function columns(links: Locator) {
  const ys = await links.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));

  return ys.filter((y) => y === ys[0]).length;
}

// A-197: 홈 런처는 기록·실험·관리 묶음의 가로 타일(72px)이고, PC 첫 화면에 13개와 최근 알림이 스크롤 없이 다 보인다
test("홈 런처는 묶음별 가로 타일이고 첫 화면에 다 보이며 좁으면 2열이 된다", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAs(page, E2E_USER);
  const nav = page.getByRole("navigation", { name: "모든 화면" });
  const links = nav.getByRole("link");

  await expect(links).toHaveCount(14);
  await expect(nav.getByRole("heading", { level: 2 })).toHaveText(["기록", "실험", "관리"]);
  await expect(nav.getByRole("region", { name: "관리" }).getByRole("link")).toHaveText(["사용자·권한", "변경 이력", "서버·백업"]);

  const first = (await links.nth(0).boundingBox())!;
  const second = (await links.nth(1).boundingBox())!;

  expect(first.height).toBeGreaterThanOrEqual(72);
  expect(first.height).toBeLessThanOrEqual(80);
  expect(Math.abs(second.y - first.y)).toBeLessThan(2); // 가로로 나란히
  const [icon, label] = [(await links.first().locator("svg").boundingBox())!, (await links.first().locator(".launcher-label").boundingBox())!];

  expect(icon.x + icon.width).toBeLessThanOrEqual(label.x); // 아이콘 왼쪽 + 이름
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(800);
  await expect(page.getByRole("region", { name: "최근 알림" })).toBeInViewport();

  // 좁은 폭에서도 이름이 넘치지 않고, 휴대폰은 2열 + 알림 패널이 런처 아래
  for (const width of [1023, 768, 390]) {
    await page.setViewportSize({ width, height: 800 });

    for (const label of await links.locator(".launcher-label").all()) expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }

  await expect.poll(() => columns(links)).toBe(2);
  expect((await page.getByRole("region", { name: "최근 알림" }).boundingBox())!.y).toBeGreaterThan((await links.last().boundingBox())!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

// AT-083: 편집 모드에서 아이콘을 끌어 옮기고 [완료]로 저장한다. 홈·팝오버가 같은 순서.
test("편집 모드에서 아이콘을 끌어 옮기고 저장한다", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAs(page, E2E_USER);

  try {
    expect((await restoreDefaults(page)).status).toBe(200);
    await page.reload();

    const edit = await enterEdit(page);

    await expect(page.getByRole("navigation", { name: "모든 화면" })).toHaveCount(0);
    await expect(tiles(edit)).toHaveText(LABELS);
    await expect(tiles(edit).first()).toBeFocused();
    await expect(edit.locator("button.primary")).toHaveText(["완료"]);

    // AT-273: 편집 모드도 홈과 같은 묶음 배치(제목·가로 타일)이고, 다른 묶음으로는 옮겨지지 않는다(T56)
    await expect(edit.getByRole("heading", { level: 2 })).toHaveText(["기록", "실험", "관리"]);
    expect((await tiles(edit).first().boundingBox())!.height).toBeLessThanOrEqual(80);

    const drag = async (label: string, onto: string) => {
      const from = (await edit.getByRole("button", { name: label }).boundingBox())!;
      const to = (await edit.getByRole("button", { name: onto, exact: true }).boundingBox())!;

      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
      await page.mouse.up();
    };

    await drag("전체 보기", "사용자·권한"); // 실험 묶음 마지막 줄에서 아래 관리 묶음으로(다른 실험 칸을 지나지 않게)
    await expect(tiles(edit)).toHaveText(LABELS);
    await drag("측정 결과", "프로젝트");
    await expect(groupTiles(edit, "실험").first()).toHaveText("측정 결과");
    await expect(edit.getByRole("status")).toHaveText("측정 결과을(를) 실험 1번째로 옮겼어요");
    // 끌기가 끝난 뒤에 생기는 클릭이 타일을 집지 않는다
    await expect(edit.getByRole("button", { name: "측정 결과" })).toHaveAttribute("aria-pressed", "false");

    // 그리드 밖으로 끌었다 놓아도 제자리에 남고, 끌기 뒤 키보드 Space는 타일을 집는다
    // 놓은 뒤 150ms 자리 이동 애니메이션 중에 재면 다른 칸을 누르게 된다
    await page.waitForFunction(() => document.getAnimations().length === 0);
    const first = (await edit.getByRole("button", { name: "측정 결과" }).boundingBox())!;
    const box = (await edit.getByRole("region", { name: "실험" }).getByRole("list").boundingBox())!;

    await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
    await page.mouse.down();
    await page.mouse.move(first.x + first.width / 2, box.y - 20, { steps: 8 }); // 그리드 위(다른 칸을 지나지 않게)
    await page.mouse.up();
    await expect(groupTiles(edit, "실험").first()).toHaveText("측정 결과");
    await edit.getByRole("button", { name: "보고서 찾기" }).focus();
    await page.keyboard.press("Space");
    await expect(edit.getByRole("button", { name: "보고서 찾기" })).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Space");
    await expect(edit.getByRole("button", { name: "보고서 찾기" })).toHaveAttribute("aria-pressed", "false");

    // 저장 안내 영역은 미리 있어야 읽힌다
    await expect(page.locator(".home-launcher > [role=status]")).toHaveCount(1);
    const put = page.waitForRequest((r) => r.url().endsWith("/me/home-layout") && r.method() === "PUT");

    await edit.getByRole("button", { name: "완료" }).click();
    expect((await put).postDataJSON().hidden).toEqual([]);
    await expect(page.getByRole("status").filter({ hasText: "홈 아이콘 순서를 저장했어요." })).toBeVisible();
    await expect(edit).toHaveCount(0);
    await expect(settingsBtn(page)).toBeFocused();

    await page.reload();
    const grid = page.getByRole("navigation", { name: "모든 화면" });

    // 홈에서는 묶음 안에서 순서를 따른다(측정 결과는 실험 묶음 맨 앞)
    const exp = grid.getByRole("region", { name: "실험" }).getByRole("link");

    await expect(exp.first()).toHaveText("측정 결과");
    await expect(exp.nth(1)).toHaveText("프로젝트");

    // 팝오버도 같은 순서(묶음 순서, 실험 묶음 맨 앞이 측정 결과)
    await page.goto("/#/search");
    await page.getByRole("button", { name: "모든 화면" }).click();
    const moved = LABELS.filter((l) => l !== "측정 결과");

    moved.splice(moved.indexOf("프로젝트"), 0, "측정 결과");
    await expect(page.getByRole("navigation", { name: "모든 화면" }).getByRole("link")).toHaveText(moved.map((l) => new RegExp(`^${l}`)));
  } finally {
    await restoreDefaults(page);
  }
});

// A-45 끌기 대안(WCAG 2.5.7·키보드): 눌러 집고 다른 타일 누르기, Space·화살표·Space. 편집 중 타일은 이동하지 않는다.
test("편집 모드는 눌러 옮기기·키보드로 옮길 수 있고 취소·Esc는 버린다", async ({ page }) => {
  await loginAs(page, E2E_USER);

  try {
    expect((await restoreDefaults(page)).status).toBe(200);
    await page.reload();

    let edit = await enterEdit(page);
    const pick = (label: string) => edit.getByRole("button", { name: label });

    // 편집 중 타일은 이동하지 않고 집기만 한다
    await pick("보고서 찾기").click();
    await expect(page).toHaveURL(/\/(#\/)?$/);
    await expect(pick("보고서 찾기")).toHaveAttribute("aria-pressed", "true");
    await pick("보고서 찾기").click();
    await expect(pick("보고서 찾기")).toHaveAttribute("aria-pressed", "false");

    // 눌러 옮기기는 같은 묶음 안에서만. 다른 묶음의 타일을 누르면 그 타일을 새로 집는다(T56)
    await pick("변경 이력").click();
    await expect(pick("변경 이력")).toHaveAttribute("aria-pressed", "true");
    await pick("보고서 찾기").click();
    await expect(tiles(edit)).toHaveText(LABELS);
    await expect(pick("변경 이력")).toHaveAttribute("aria-pressed", "false");
    await expect(pick("보고서 찾기")).toHaveAttribute("aria-pressed", "true");
    await pick("보고서 찾기").click();
    await pick("서버·백업").click();
    await pick("사용자·권한").click();
    await expect(groupTiles(edit, "관리")).toHaveText(["서버·백업", "사용자·권한", "변경 이력"]);
    await expect(edit.getByRole("status")).toHaveText("서버·백업을(를) 관리 1번째로 옮겼어요");
    await expect(pick("서버·백업")).toHaveAttribute("aria-pressed", "false");

    // 키보드: Space로 집고 화살표로 옮기고 Space로 놓는다(묶음 안)
    await pick("측정 결과").focus();
    await page.keyboard.press("Space");
    await expect(pick("측정 결과")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("ArrowLeft");
    await expect(edit.getByRole("status")).toHaveText("측정 결과을(를) 실험 3번째로 옮겼어요");
    await expect(pick("측정 결과")).toBeFocused();
    await page.keyboard.press("Space");
    await expect(pick("측정 결과")).toHaveAttribute("aria-pressed", "false");
    await expect(groupTiles(edit, "실험").nth(2)).toHaveText("측정 결과");

    // 위 화살표는 묶음 안 한 줄 위로, 들고 있는 동안 Esc는 집은 자리로 되돌리고 편집 모드는 유지한다
    await page.waitForFunction(() => document.getAnimations().length === 0); // 비켜서는 움직임이 끝난 자리에서 잰다
    const cols = await columns(groupTiles(edit, "실험"));

    await pick("전체 보기").focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowUp");
    await expect(groupTiles(edit, "실험").nth(4 - cols)).toHaveText("전체 보기");
    await page.keyboard.press("Escape");
    await expect(groupTiles(edit, "실험").nth(4)).toHaveText("전체 보기");
    await expect(pick("전체 보기")).toHaveAttribute("aria-pressed", "false");
    await expect(edit).toBeVisible();

    // [취소]는 버리고 나가며 포커스는 [화면 설정]으로
    await edit.getByRole("button", { name: "취소" }).click();
    await expect(edit).toHaveCount(0);
    await expect(settingsBtn(page)).toBeFocused();
    const grid = page.getByRole("navigation", { name: "모든 화면" });

    await expect(grid.getByRole("link")).toHaveText(LINK_LABELS);

    // Esc도(들고 있지 않을 때) 버리고 나간다
    edit = await enterEdit(page);
    await pick("서버·백업").click();
    await pick("사용자·권한").click();
    await expect(groupTiles(edit, "관리").first()).toHaveText("서버·백업");
    await page.keyboard.press("Escape");
    await expect(edit).toHaveCount(0);
    await expect(grid.getByRole("link")).toHaveText(LINK_LABELS);

    // [기본 순서로]는 초안만 기본 순서로 되돌린다
    edit = await enterEdit(page);
    await pick("서버·백업").click();
    await pick("사용자·권한").click();
    await edit.getByRole("button", { name: "기본 순서로" }).click();
    await expect(tiles(edit)).toHaveText(LABELS);
  } finally {
    await restoreDefaults(page);
  }
});

// 끌기 중 Esc·창 전환(blur)은 그 끌기만 취소한다(편집 모드와 그 전 초안은 남김)
test("끌기 중 Esc나 창 전환은 그 끌기만 되돌린다", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAs(page, E2E_USER);

  try {
    expect((await restoreDefaults(page)).status).toBe(200);
    await page.reload();

    const edit = await enterEdit(page);
    const pick = (label: string) => edit.getByRole("button", { name: label });

    // 초안에 먼저 한 번 옮겨 둔다(Esc가 이 초안까지 버리면 안 된다)
    await pick("서버·백업").click();
    await pick("사용자·권한").click();
    await expect(groupTiles(edit, "관리").first()).toHaveText("서버·백업");
    const draft = await tiles(edit).allTextContents();

    for (const abort of ["Escape", "blur"]) {
      await page.waitForFunction(() => document.getAnimations().length === 0); // 비켜서는 움직임이 끝난 자리에서 잰다

      const from = (await pick("측정 결과").boundingBox())!;
      const to = (await pick("프로젝트").boundingBox())!;

      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
      await expect(groupTiles(edit, "실험").first()).toHaveText("측정 결과");

      if (abort === "Escape") await page.keyboard.press("Escape");
      else await page.evaluate(() => dispatchEvent(new Event("blur")));

      await expect(tiles(edit)).toHaveText(draft);
      await expect(edit).toBeVisible();
      await expect(edit.locator(".lifted")).toHaveCount(0);
      await page.mouse.up();
      await expect(tiles(edit)).toHaveText(draft);
      await expect(pick("측정 결과")).toHaveAttribute("aria-pressed", "false");
    }

    // 취소 뒤에는 click이 따라오지 않아 끌기 표시가 남을 수 있다. 키보드 Space(click detail 0)는 그래도 집는다
    await pick("보고서 찾기").focus();
    await page.keyboard.press("Space");
    await expect(pick("보고서 찾기")).toHaveAttribute("aria-pressed", "true");
  } finally {
    await restoreDefaults(page);
  }
});

// A-46: 편집 모드에서는 흐린 타일도 다른 타일과 똑같이 집고, 안내를 띄우지 않는다
test("편집 모드에서 흐린 타일을 누르면 안내 없이 집는다", async ({ page }) => {
  await page.route("**/api/v1/me/capabilities", (r) => r.fulfill({ json: { data: { policy_version: "x", authz_epoch: 0, roles: { manager: false, approver: false, author: false } } } }));
  await loginAs(page, E2E_USER);

  const edit = await enterEdit(page);
  const admin = edit.getByRole("button", { name: "사용자·권한" });

  await expect(admin).toHaveClass(/dimmed/);
  await admin.click();
  await expect(admin).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("접근 권한이 없는 화면이에요.")).toHaveCount(0);
  await edit.getByRole("button", { name: "취소" }).click();
  await expect(edit).toHaveCount(0);
});

// A-45: 숨김 기능 제거. 예전에 저장된 hidden 값은 무시하고, 저장은 항상 hidden: [].
test("예전에 저장한 숨김 값은 무시한다", async ({ page }) => {
  await loginAs(page, E2E_USER);

  try {
    expect((await apiCall(page, "PUT", "/me/home-layout", { order: ALL_IDS, hidden: ["audit"] })).status).toBe(200);
    await page.reload();
    const grid = page.getByRole("navigation", { name: "모든 화면" });

    await expect(grid.getByRole("link", { name: "변경 이력" })).toBeVisible();
    await expect(grid.getByRole("link")).toHaveCount(14);

    const edit = await enterEdit(page);
    const put = page.waitForRequest((r) => r.url().endsWith("/me/home-layout") && r.method() === "PUT");

    await edit.getByRole("button", { name: "완료" }).click();
    // 저장 순서는 홈에 보이는 묶음 순서(T56)
    expect((await put).postDataJSON()).toEqual({ order: LAUNCHER_GROUPS.flatMap((g) => LAUNCHER.filter((i) => i.group === g)).map((i) => i.id), hidden: [] });
  } finally {
    await restoreDefaults(page);
  }
});

// AT-083: 화면 설정 창은 [홈 아이콘 순서 변경] 버튼 하나와 알림 설정. 알림 설정은 알림 화면과 같은 값을 공유한다.
test("화면 설정 창의 알림 설정을 저장한다", async ({ page }) => {
  // 안 읽은 알림 3건이 있는 것으로 하되, 배지 표시 여부는 실제 저장된 설정을 따른다
  await page.route("**/api/v1/notifications/summary", async (r) => {
    const prefs = (await (await r.fetch({ url: new URL("/api/v1/notifications/preferences", r.request().url()).toString() })).json()).data;

    await r.fulfill({ json: { data: { unread: 3, show_badge: prefs.show_unread_badge } } });
  });
  await loginAs(page, E2E_USER);

  try {
    // 프론트 레지스트리의 모든 ID를 서버가 받는다
    expect((await restoreDefaults(page)).status).toBe(200);
    await page.goto("/#/");

    const open = settingsBtn(page);
    const dialog = page.getByRole("dialog", { name: "화면 설정" });
    const grid = page.getByRole("navigation", { name: "모든 화면" });

    await open.click();
    await expect(dialog.getByRole("heading", { name: "사진" })).toBeFocused(); // 맨 위 구역 제목(T56)
    await expect(dialog.getByRole("button", { name: "홈 아이콘 순서 변경" })).toBeEnabled();
    await expect(dialog.getByRole("checkbox", { name: "변경 이력 표시" })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: /위로$|아래로$/ })).toHaveCount(0);

    const badge = dialog.getByRole("checkbox", { name: "메뉴에 안 읽은 알림 수 표시" });

    await expect(badge).toBeChecked();
    await expect(grid.getByLabel("안 읽은 알림 3건")).toBeVisible(); // 끄기 전에는 배지가 있다
    await badge.uncheck();

    // A-152: 설정 저장은 닫기와 같은 맨 아래 줄 오른쪽 끝, 주요 버튼
    const [close, save, hide] = [
      await dialog.getByRole("button", { name: "닫기" }).boundingBox(),
      await dialog.getByRole("button", { name: "설정 저장" }).boundingBox(),
      await dialog.getByLabel("읽은 알림 숨기기").boundingBox(),
    ];

    expect(Math.abs(save!.y - close!.y)).toBeLessThanOrEqual(1);
    expect(save!.x).toBeGreaterThan(close!.x + close!.width);
    expect(Math.abs(save!.x + save!.width - (hide!.x + hide!.width))).toBeLessThanOrEqual(1);
    await expect(dialog.getByRole("button", { name: "설정 저장" })).toHaveClass(/primary/);
    await dialog.getByRole("button", { name: "설정 저장" }).click(); // 저장하면 창이 닫히고 스낵바로 알린다
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText("알림 설정을 저장했어요.")).toBeVisible();
    await expect(open).toBeFocused();

    await page.goto("/#/notifications");
    await page.getByRole("button", { name: "설정", exact: true }).click();
    await expect(page.getByRole("checkbox", { name: "메뉴에 안 읽은 알림 수 표시" })).not.toBeChecked();
    await expect(page.getByRole("button", { name: "설정 저장" })).toHaveClass(/primary/);
    await expect(page.getByRole("button", { name: "알림", exact: true }).getByLabel(/안 읽은 알림/)).toHaveCount(0);
  } finally {
    // 공유 시험 계정의 배치·알림 설정을 되돌린다
    await restoreDefaults(page);

    const prefs = (await apiCall(page, "GET", "/notifications/preferences")).json.data;

    await apiCall(page, "PUT", "/notifications/preferences", { ...prefs, show_unread_badge: true });
  }
});

// 최종 검토: 이 번들이 모르는 ID가 와도 편집 모드가 죽지 않고, 저장에 섞어 보내지 않는다(서버는 422).
test("편집 모드는 모르는 ID를 건너뛰고 저장한다", async ({ page }) => {
  await page.route("**/api/v1/me/home-layout", async (r) => {
    if (r.request().method() !== "GET") return r.continue();
    const body = await (await r.fetch()).json();

    await r.fulfill({ json: { ...body, data: { ...body.data, order: [...body.data.order, "zzz"] } } });
  });
  await loginAs(page, E2E_USER);

  try {
    const edit = await enterEdit(page);

    await expect(tiles(edit)).toHaveCount(14);
    await edit.getByRole("button", { name: "완료" }).click();
    await expect(page.getByRole("status").filter({ hasText: "홈 아이콘 순서를 저장했어요." })).toBeVisible();
  } finally {
    await restoreDefaults(page);
  }
});

test("저장이 실패하면 편집 모드에 남아 메시지를 보이고 순서를 유지한다", async ({ page }) => {
  await page.route("**/api/v1/me/home-layout", (r) => r.request().method() === "PUT"
    ? r.fulfill({ status: 422, json: { error: { code: "VALIDATION_FAILED", message: "홈 배치가 올바르지 않아요.", fields: { order: "알 수 없는 화면 xyz" } } } })
    : r.continue());
  await loginAs(page, E2E_USER);

  const edit = await enterEdit(page);

  await edit.getByRole("button", { name: "알림" }).click();
  await edit.getByRole("button", { name: "내 보고서", exact: true }).click();
  await edit.getByRole("button", { name: "완료" }).click();
  await expect(edit.getByRole("alert")).toHaveText("홈 배치가 올바르지 않아요. 알 수 없는 화면 xyz");
  await expect(edit.getByRole("button", { name: "완료" })).toBeFocused();
  await expect(tiles(edit).first()).toHaveText("알림");

  // 네트워크 오류는 한국어 안내
  await page.unroute("**/api/v1/me/home-layout");
  await page.route("**/api/v1/me/home-layout", (r) => r.request().method() === "PUT" ? r.abort() : r.continue());
  await edit.getByRole("button", { name: "완료" }).click();
  await expect(page.getByRole("alert")).toContainText("서버에 연결하지 못했어요."); // 네트워크 실패는 배너(T39)
  await expect(edit.getByRole("button", { name: "완료" })).toBeFocused(); // 입력칸 오류가 없어도 포커스는 [완료]로
  await expect(edit).toBeVisible();
});

// spec 10: 배치를 못 읽으면 기본 배치 + 안내 띠, 순서 변경은 막는다(덮어쓰기 방지).
test("layout load failure", async ({ page }) => {
  await page.route("**/api/v1/me/home-layout", (r) => r.abort());
  await loginAs(page, E2E_USER);

  await expect(page.getByText("화면 설정을 불러오지 못해 기본 배치로 보여 줘요.")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "모든 화면" }).getByRole("link")).toHaveCount(14);
  await settingsBtn(page).click();
  await expect(page.getByRole("dialog", { name: "화면 설정" }).getByRole("button", { name: "홈 아이콘 순서 변경" })).toBeDisabled();
});

// 배치를 읽는 중에 [화면 설정]을 열어 저장하면 기본값이 저장된 배치를 덮어쓴다 -> 읽기가 끝날 때까지 막는다.
test("배치를 읽는 동안에는 화면 설정을 열 수 없다", async ({ page }) => {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });

  await page.route("**/api/v1/me/home-layout", async (r) => {
    if (r.request().method() === "GET") await held;

    await r.continue();
  });
  await loginAs(page, E2E_USER);

  const open = settingsBtn(page);

  await expect(open).toBeDisabled();
  release();
  await expect(open).toBeEnabled();
});

// AT-093 (T35): 홈 흐림은 역할로 정한다. 열람 화면(템플릿·측정 결과·변경 이력 등)은 역할과 무관하게 열린다.
type Caps = { roles: { manager: boolean; approver: boolean; author: boolean } };

test("역할에 따라 보고서·검토하기·사용자·권한·서버·백업만 흐려진다", async ({ page }) => {
  const stub = (roles: Caps["roles"]) => page.route("**/api/v1/me/capabilities", (r) => r.fulfill({ json: { data: { policy_version: "x", authz_epoch: 0, roles } } }));
  const none = { manager: false, approver: false, author: false };
  await stub(none);
  await loginAs(page, E2E_USER);
  const grid = page.getByRole("navigation", { name: "모든 화면" });
  const dimmed = async () => (await grid.getByRole("link").evaluateAll((els) => els.filter((e) => e.getAttribute("aria-disabled") === "true").map((e) => e.querySelector(".launcher-label")?.textContent?.trim()))).sort();

  await expect(grid.getByRole("link", { name: "서버·백업" })).toHaveAttribute("aria-disabled", "true");
  expect(await dimmed()).toEqual(["검토하기", "내 보고서", "사용자·권한", "서버·백업"].sort());
  await expect(grid.getByRole("link", { name: "전체 보기" })).not.toHaveAttribute("aria-disabled", /.*/); // 전체 보기는 역할과 무관하게 열린다

  const cases: [Caps["roles"], string][] = [
    [{ ...none, approver: true }, "검토하기"],
    [{ ...none, author: true }, "내 보고서"],
  ];

  for (const [roles, open] of cases) {
    await page.unroute("**/api/v1/me/capabilities");
    await stub(roles);
    await page.reload();
    await expect(grid.getByRole("link", { name: open })).not.toHaveAttribute("aria-disabled", /.*/);
    await expect(grid.getByRole("link", { name: "사용자·권한" })).toHaveAttribute("aria-disabled", "true");

    if (roles.approver) await expect(grid.getByRole("link", { name: /^내 보고서/ }) /* 할 일 상태 줄이 이름 뒤에 붙는다(A-197) */).toHaveAttribute("aria-disabled", "true"); // Approver 전용은 쓰기 불가
  }

  await page.unroute("**/api/v1/me/capabilities");
  await stub({ ...none, manager: true });
  await page.reload();
  await expect(grid.getByRole("link", { name: "사용자·권한" })).not.toHaveAttribute("aria-disabled", /.*/);
  await expect(grid.getByRole("link", { name: "서버·백업" })).not.toHaveAttribute("aria-disabled", /.*/);
  await expect(grid.getByRole("link", { name: /^내 보고서/ }) /* 할 일 상태 줄이 이름 뒤에 붙는다(A-197) */).toHaveAttribute("aria-disabled", "true"); // Author가 아니면 보고서만 흐림
});

// A-213: 목록 첫 등장은 30ms 간격 순차 페이드(8번째부터 같이), 투명도만, 동작 줄이기에서는 없다
test("목록 첫 등장 순차 페이드는 30ms 간격이고 8번째부터 같으며 동작 줄이기에서는 없다", async ({ page }) => {
  await loginAs(page, E2E_USER);

  const delays = () => page.evaluate(() => {
    const ul = document.createElement("ul");

    ul.className = "stagger-in";
    ul.innerHTML = "<li></li>".repeat(10);
    document.body.append(ul);
    const out = [...ul.children].map((li) => [getComputedStyle(li).animationName, getComputedStyle(li).animationDelay].join(" "));

    ul.remove();

    return out;
  });

  const d = await delays();

  expect(d[0]).toBe("item-in 0s");
  expect(d[1]).toBe("item-in 0.03s");
  expect(d[7]).toBe("item-in 0.21s");
  expect(d[9]).toBe("item-in 0.21s");
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect((await delays())[1]).toMatch(/^none /);
});

// AT-267: 작성 중 보고서가 있어 타일에 상태 줄이 붙어도 칩과 타일 높이가 같다(T56)
test("작성 중 상태 줄이 붙은 타일도 할 일 칩과 높이가 같다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await newReport(page);
  await page.evaluate(() => { location.hash = "#/"; });
  await page.reload();

  const tile = page.getByRole("navigation", { name: "모든 화면" }).locator(".launcher-tile", { has: page.locator(".launcher-status") }).first();
  const chip = page.getByRole("navigation", { name: "할 일 요약" }).getByRole("link").first();

  await expect(tile).toBeVisible();
  await expect(chip).toBeVisible();
  expect(Math.abs((await tile.boundingBox())!.height - (await chip.boundingBox())!.height)).toBeLessThan(1);
});
