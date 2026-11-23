import { expect, type Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, newReport, openScreen, setRoles, submitVia, openView } from "./helpers";

const tablist = (page: Page) => page.getByRole("tablist", { name: "열린 화면" });
const tab = (page: Page, name: string) => tablist(page).getByRole("tab", { name, exact: true });
const hashOf = (page: Page) => page.evaluate(() => location.hash);

/** 같은 문서 안의 해시 이동으로 화면을 연다(새로 읽지 않아 탭 상태가 남는다). */
async function go(page: Page, hash: string) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await expect.poll(() => hashOf(page)).toBe(hash);
}

async function makeTable(page: Page, projectId: string) {
  const t = (await apiCall(page, "POST", `/projects/${projectId}/formulation-tables`, { name: "상도", role: "상도", code: "U" })).json.data.id;
  const col = (await apiCall(page, "POST", `/formulation-tables/${t}/columns`, { name: "수지", kind: "NUMBER" })).json.data.id;

  expect((await apiCall(page, "PUT", `/formulation-tables/${t}/unit`, { unit: "g" })).status).toBe(200);
  expect((await apiCall(page, "POST", `/formulation-tables/${t}/rows`, { cells: { [col]: "10" }, remark: "" })).status).toBe(201);
}

// AT-132: 탭 열기·전환·상태 유지·새로 고침·닫기·한도
test("탭으로 화면을 열고 상태를 유지하며 새로 고침·닫기·한도가 동작한다", async ({ page }) => {
  const dialogs: string[] = [];

  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "TAB1", name: "탭 시험" })).json.data.id;

  await makeTable(page, pid);

  // 홈에는 탭 줄이 없다
  await expect(tablist(page)).toHaveCount(0);
  await page.getByRole("navigation", { name: "모든 화면" }).getByRole("link", { name: "배합표" }).click();
  await expect(page.locator(".app-header .screen-title")).toHaveCount(0); // 화면 이름은 탭과 h1에만(A-164)
  await expect(tablist(page).getByRole("tab")).toHaveCount(1);
  await expect(tab(page, "배합표")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("main")).toHaveCount(1);

  await page.getByRole("combobox", { name: "프로젝트" }).selectOption({ label: "TAB1 · 탭 시험" });
  await page.getByLabel("붙여넣을 표").fill("점도"); // 저장되지 않는 입력칸(붙여넣을 표)

  await openScreen(page, "프로젝트");
  await expect(tablist(page).getByRole("tab")).toHaveCount(2);
  await expect(page.locator("main")).toHaveCount(1); // 숨은 탭은 문서에 없다

  await tab(page, "배합표").click();
  await expect(page.getByLabel("붙여넣을 표")).toHaveValue("점도");
  await expect(page.getByRole("combobox", { name: "프로젝트" })).toHaveValue(pid);

  // 홈 아이콘 → 홈에서도 탭은 사이드바에 남되 선택된 탭은 없음 → 같은 타일은 같은 탭
  await page.getByRole("link", { name: "홈", exact: true }).click();
  await expect(tablist(page).getByRole("tab", { selected: true })).toHaveCount(0);
  await page.getByRole("navigation", { name: "모든 화면" }).getByRole("link", { name: "배합표" }).click();
  await expect(tablist(page).getByRole("tab")).toHaveCount(2);
  await expect(page.getByLabel("붙여넣을 표")).toHaveValue("점도");

  // 자동 다시 읽기 없음, 새로 고침은 그 탭만
  await tab(page, "프로젝트").click();
  await createProject(page, { code: "TAB2", name: "새 프로젝트" });
  await tab(page, "배합표").click();
  await tab(page, "프로젝트").click();
  await expect(page.getByText("TAB2", { exact: false })).toHaveCount(0);
  await tab(page, "배합표").click();
  page.on("dialog", (d) => { dialogs.push(d.message()); void d.dismiss(); });
  await page.getByRole("button", { name: "프로젝트 새로 고침" }).click(); // 숨은 탭
  await expect(page.getByRole("status").filter({ hasText: "탭을 새로 고쳤어요." })).toHaveText("‘프로젝트’ 탭을 새로 고쳤어요.");
  expect(dialogs).toHaveLength(0);
  expect(await hashOf(page)).toBe("#/formulations"); // 숨은 탭을 새로 고쳐도 옮겨 가지 않는다
  await tab(page, "프로젝트").click();
  await expect(page.getByText("TAB2").first()).toBeVisible();

  // 저장하지 않은 입력이 있으면 확인: 취소하면 그대로, 확인하면 처음 상태
  await tab(page, "배합표").click();
  await page.getByRole("button", { name: "배합표 새로 고침" }).click();
  expect(dialogs).toHaveLength(1);
  expect(dialogs[0]).toContain("저장하지 않은 입력이 있어요");
  await expect(page.getByLabel("붙여넣을 표")).toHaveValue("점도");
  page.removeAllListeners("dialog");
  page.on("dialog", (d) => { dialogs.push(d.message()); void d.accept(); });
  await page.getByRole("button", { name: "배합표 새로 고침" }).click();
  expect(dialogs).toHaveLength(2);
  await expect(page.getByRole("combobox", { name: "프로젝트" })).toHaveValue("");
  await expect(tablist(page).getByRole("tab")).toHaveCount(2);
  await page.getByRole("button", { name: "배합표 새로 고침" }).click();
  expect(dialogs).toHaveLength(2); // 입력이 없으면 묻지 않는다

  // 닫기: 초점 탭을 닫으면 바로 전에 보던 탭, 마지막 탭을 닫으면 홈
  await tab(page, "프로젝트").click();
  await page.getByRole("button", { name: "프로젝트 탭 닫기" }).click();
  await expect(tablist(page).getByRole("tab")).toHaveCount(1);
  expect(await hashOf(page)).toBe("#/formulations");
  await page.getByRole("button", { name: "배합표 탭 닫기" }).click();
  await expect.poll(() => hashOf(page)).toBe("#/");
  await expect(tablist(page)).toHaveCount(0);

  // 닫은 탭을 다시 열면 처음 상태
  await page.getByRole("navigation", { name: "모든 화면" }).getByRole("link", { name: "배합표" }).click();
  await expect(page.getByRole("combobox", { name: "프로젝트" })).toHaveValue("");
  await expect(page.getByLabel("붙여넣을 표")).toHaveCount(0);
});

test("탭은 8개까지이고 넘으면 보이지 않는 가장 오래된 탭을 닫고 알린다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const hashes = ["#/daily", "#/search", "#/templates", "#/reviews", "#/projects", "#/catalog", "#/formulations", "#/analytics", "#/audit"];

  for (const h of hashes) await go(page, h);

  await expect(tablist(page).getByRole("tab")).toHaveCount(8);
  await expect(page.getByRole("status").filter({ hasText: "탭이 8개를 넘어" })).toContainText("‘내 보고서’ 탭을 닫았어요.");
  await expect(tab(page, "변경 이력")).toHaveAttribute("aria-selected", "true");
  await expect(tab(page, "보고서")).toHaveCount(0);
});

// T48-b: 보고서 편집 탭은 `보고서 작성`, 제출된 보고서 열람 탭은 번호가 아니라 `보고서`
test("보고서 탭 이름은 작성 중이면 보고서 작성, 열람이면 보고서다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await newReport(page);
  await expect(tab(page, "보고서 작성")).toHaveAttribute("aria-selected", "true");

  await setRoles(page, E2E_MEMBER.login, { approver: true });

  try {
    const m = (await apiCall(page, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
    const c = (await apiCall(page, "POST", "/notes", { work_date: "2026-07-03" })).json.data;
    const s = (await apiCall(page, "PATCH", `/notes/${c.note_id}/draft`, { __ifMatch: c.etag, title: "탭 이름", result_summary: "요약", no_experiments: true })).json.data;

    await submitVia(page, c.note_id, s.draft_version, m.id);
    await go(page, `#/notes/${c.note_id}`);
    await expect(page.getByRole("region", { name: "선택한 개정본" })).toBeVisible();
    await expect(tab(page, "보고서")).toHaveAttribute("aria-selected", "true");
    await expect(tablist(page).getByRole("tab", { name: /^[A-Z]+-\d{6}-\d+$/ })).toHaveCount(0);
  } finally {
    await setRoles(page, E2E_MEMBER.login, { author: true });
  }
});

// AT-133: 탭 키보드·이름
test("탭 목록은 키보드로 열고 새로 고치고 닫는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/projects");
  await go(page, "#/catalog");
  await go(page, "#/formulations");

  const list = tablist(page);

  await expect(list.getByRole("tab")).toHaveCount(3);
  await expect(page.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", await tab(page, "배합표").getAttribute("id") ?? "");
  await expect(tab(page, "배합표")).toHaveAttribute("aria-controls", "pane-0");

  // tablist의 자식은 탭뿐이다(ARIA). 새로 고침·닫기는 같은 사이드바의 옆 열에 있다
  await expect(list.getByRole("button")).toHaveCount(0);
  const side = page.getByRole("complementary", { name: "사이드바" });

  for (const n of ["프로젝트", "실험·원료", "배합표"]) {
    await expect(side.getByRole("button", { name: `${n} 새로 고침` })).toHaveAttribute("tabindex", "-1");
    await expect(side.getByRole("button", { name: `${n} 탭 닫기` })).toHaveAttribute("tabindex", "-1");
  }

  // Tab 한 번에 선택된 탭, 화살표는 포커스만
  await tab(page, "배합표").focus();
  await page.keyboard.press("ArrowUp");
  await expect(tab(page, "실험·원료")).toBeFocused();
  expect(await hashOf(page)).toBe("#/formulations");
  await page.keyboard.press("Home");
  await expect(tab(page, "프로젝트")).toBeFocused();
  await page.keyboard.press("End");
  await expect(tab(page, "배합표")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(tab(page, "프로젝트")).toBeFocused();
  await page.keyboard.press("Enter");
  expect(await hashOf(page)).toBe("#/projects");

  // R로 새로 고침, 포커스는 탭에 남는다. Ctrl+R은 가로채지 않는다(여기서는 R만)
  await page.keyboard.press("KeyR");
  await expect(page.getByRole("status").filter({ hasText: "탭을 새로 고쳤어요." })).toHaveText("‘프로젝트’ 탭을 새로 고쳤어요.");
  await expect(tab(page, "프로젝트")).toBeFocused();

  // Delete로 닫고 포커스는 오른쪽 이웃 탭
  await page.keyboard.press("Delete");
  await expect(list.getByRole("tab")).toHaveCount(2);
  await expect(tab(page, "실험·원료")).toBeFocused();

  // 탭 밖에서 R은 아무 일 없음
  await page.getByRole("heading").first().click();
  await page.keyboard.press("KeyR");
  await expect(list.getByRole("tab")).toHaveCount(2);
});

// 탭을 고른 직후(hashchange가 오기 전) 닫아도 닫은 탭이 다시 열리지 않는다
test("탭을 고르자마자 닫아도 다시 열리지 않는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/projects");
  await go(page, "#/catalog");
  await expect(tablist(page).getByRole("tab")).toHaveCount(2);

  // 한 작업 안에서 누르고 닫는다: 주소는 바뀌었지만 hashchange는 아직 오지 않았다
  await tab(page, "프로젝트").evaluate((el: HTMLElement) => {
    el.click();
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
  });

  await expect.poll(() => hashOf(page)).toBe("#/catalog");
  await expect(tablist(page).getByRole("tab")).toHaveCount(1);
  await expect(tab(page, "실험·원료")).toHaveAttribute("aria-selected", "true");
});

// AT-134: 분할·경계선·배율·휴대폰
test("탭 둘을 좌우로 나눠 보고 경계선·배율을 바꾸며 좁은 화면에서는 한 칸이다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "TAB3", name: "분할 시험" })).json.data.id;

  await makeTable(page, pid);
  await go(page, "#/formulations");

  const split = page.getByRole("button", { name: "좌우 분할" });

  await openView(page);
  await expect(split).toBeDisabled();
  await go(page, "#/projects");
  await openView(page);
  await expect(split).toBeEnabled();
  await openView(page);
  await split.click();
  await expect(page.getByRole("tabpanel")).toHaveCount(2);
  await expect(tab(page, "프로젝트, 왼쪽")).toBeVisible();
  await expect(tab(page, "배합표, 오른쪽")).toBeVisible();

  // 오른쪽 칸을 누르면 그 탭이 초점
  await page.getByRole("tabpanel").nth(1).getByRole("heading", { level: 1, name: "배합표" }).click();
  await expect.poll(() => hashOf(page)).toBe("#/formulations");

  // 경계선: 키보드·버튼·끌기, 20~80에서 멈춤
  const bar = page.getByRole("separator", { name: "칸 너비" });

  await expect(bar).toHaveAttribute("aria-valuenow", "50");
  await bar.focus();
  await page.keyboard.press("ArrowRight");
  await expect(bar).toHaveAttribute("aria-valuenow", "52");
  await page.keyboard.press("End");
  await expect(bar).toHaveAttribute("aria-valuenow", "80");
  await page.keyboard.press("Home");
  await expect(bar).toHaveAttribute("aria-valuenow", "20");
  await page.keyboard.press("Enter");
  await expect(bar).toHaveAttribute("aria-valuenow", "50");
  await page.getByRole("button", { name: "왼쪽 칸 넓히기" }).click();
  await expect(bar).toHaveAttribute("aria-valuenow", "55");
  await page.getByRole("button", { name: "왼쪽 칸 좁히기" }).click();
  await expect(bar).toHaveAttribute("aria-valuenow", "50");

  const box = (await bar.boundingBox())!;

  await page.mouse.move(box.x + box.width / 2, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(2, box.y + 40, { steps: 5 });
  await page.mouse.up();
  await expect(bar).toHaveAttribute("aria-valuenow", "20");
  await page.keyboard.press("Enter");

  // 배율: 칸마다, 60 %에서 끝 값 비활성, 60 % 칸 안의 입력이 동작
  const left = page.getByRole("group", { name: "왼쪽 칸 배율" });
  const right = page.getByRole("group", { name: "오른쪽 칸 배율" });
  const leftPane = page.getByRole("tabpanel").nth(0);
  const title = leftPane.getByRole("button", { name: "폴더 추가" });
  const before = (await title.boundingBox())!.width;

  await openView(page);

  for (let i = 0; i < 4; i++) await left.getByRole("button", { name: "축소" }).click();

  await openView(page);
  await expect(left.getByRole("button", { name: "왼쪽 칸 배율 100%로 되돌리기, 지금 60%" })).toBeVisible();
  await openView(page);
  await expect(left.getByRole("button", { name: "축소" })).toBeDisabled();
  await openView(page);
  await expect(right.getByRole("button", { name: /지금 100%/ })).toBeVisible();
  expect((await title.boundingBox())!.width).toBeLessThan(before * 0.7);

  // 좌표로 누른다: zoom 안에서도 맞아야 한다(만들기 칸은 창 안이라 제목 줄 버튼으로 본다, A-209)
  await leftPane.getByRole("button", { name: "새 프로젝트", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "새 프로젝트" })).toBeVisible();
  await page.keyboard.press("Escape");
  await openView(page);
  await left.getByRole("button", { name: /100%로 되돌리기/ }).click();
  await openView(page);
  await expect(left.getByRole("button", { name: "왼쪽 칸 배율 100%로 되돌리기, 지금 100%" })).toBeVisible();

  // 새로 고쳐도 칸·배율 유지, 분할을 풀면 초점 칸의 탭만 남고 다른 탭은 탭 목록에
  await page.getByRole("button", { name: "배합표 새로 고침" }).click();
  await expect(page.getByRole("tabpanel")).toHaveCount(2);
  await openView(page);
  await split.click();
  await expect(page.getByRole("tabpanel")).toHaveCount(1);
  await expect(tablist(page).getByRole("tab")).toHaveCount(2);
  await expect(tab(page, "프로젝트")).toHaveAttribute("aria-selected", "true"); // 마지막에 누른 칸(왼쪽)의 탭

  // 휴대폰 폭: 한 칸, 보기 도구 없음, 가로 넘침 없음. 넓히면 분할이 돌아온다
  await openView(page);
  await split.click();
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(page.getByRole("tabpanel")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "보기", exact: true })).toHaveCount(0);
  await expect(split).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole("tabpanel")).toHaveCount(2);
});

// AT-135: 탭 상태 저장·지우기
test("탭 상태는 sessionStorage에만 주소·이름·보기 설정으로 남고 로그아웃에서 지워진다", async ({ page }) => {
  const stored = () => page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith("eln:workspace:")));

  await loginAs(page, E2E_USER);
  await go(page, "#/projects");
  await go(page, "#/catalog");
  await go(page, "#/formulations");
  await openView(page);
  await page.getByRole("button", { name: "좌우 분할" }).click();

  const bar = page.getByRole("separator", { name: "칸 너비" });

  await bar.focus();

  for (let i = 0; i < 10; i++) await page.keyboard.press("ArrowRight");

  await expect(bar).toHaveAttribute("aria-valuenow", "70");
  await openView(page);
  await page.getByRole("group", { name: "왼쪽 칸 배율" }).getByRole("button", { name: "축소" }).click();

  await page.reload();
  await expect(tablist(page).getByRole("tab")).toHaveCount(3);
  await expect(page.getByRole("tabpanel")).toHaveCount(2);
  await expect(page.getByRole("separator", { name: "칸 너비" })).toHaveAttribute("aria-valuenow", "70");
  await openView(page);
  await expect(page.getByRole("group", { name: "왼쪽 칸 배율" }).getByRole("button", { name: /지금 90%/ })).toBeVisible();

  const keys = await stored();

  expect(keys).toHaveLength(1);

  const value = JSON.parse(await page.evaluate((k) => sessionStorage.getItem(k) ?? "", keys[0]));

  expect(Object.keys(value).sort()).toEqual(["focus", "ratio", "recent", "shown", "tabs", "v", "zoom"]);
  expect(value.tabs.every((t: Record<string, string>) => Object.keys(t).sort().join() === "hash,key,title")).toBe(true);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("workspace")))).toEqual([]);

  // 남의 키는 로그인 직후 지워진다
  await page.evaluate(() => sessionStorage.setItem("eln:workspace:someone-else", "{}"));
  await page.reload();
  await expect(tablist(page).getByRole("tab")).toHaveCount(3);
  expect(await stored()).toEqual(keys);

  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(page.getByLabel("로그인 아이디")).toBeVisible();
  expect(await stored()).toEqual([]);

  await page.goto("/");
  await loginAs(page, E2E_MEMBER);
  await expect(tablist(page)).toHaveCount(0); // 홈
  await go(page, "#/search");
  await expect(tablist(page).getByRole("tab")).toHaveCount(1); // 앞 사용자의 탭이 없다
  expect(await stored()).toHaveLength(1);
});

// A-98 + setDirty: 보고서 편집 탭은 저장 상태를 따른다(저장된 뒤에는 입력 이벤트가 있었어도 묻지 않고, 저장 안 된 입력이 있으면 묻는다)
test("보고서 탭의 새로 고침은 저장되지 않은 입력이 있을 때만 묻는다", async ({ page }) => {
  const dialogs: string[] = [];

  await loginAs(page, E2E_USER);
  const card = await newReport(page);
  const name = (await tablist(page).getByRole("tab", { selected: true }).locator(".tab-title").innerText()).trim();
  const title = card.getByLabel("제목", { exact: true });

  page.on("dialog", (d) => { dialogs.push(d.message()); void d.dismiss(); });
  await title.fill("저장된 제목");
  await expect(card.getByRole("status")).toHaveText("서버 저장 완료", { timeout: 8000 });
  await page.getByRole("button", { name: `${name} 새로 고침` }).click();
  await expect(page.getByRole("status").filter({ hasText: "탭을 새로 고쳤어요." })).toBeVisible();
  expect(dialogs).toHaveLength(0);
  await expect(page.getByRole("article", { name: /^보고서 / }).getByLabel("제목", { exact: true })).toHaveValue("저장된 제목");

  await page.route(/\/draft$/, (route) => (route.request().method() === "PATCH" ? route.abort() : route.continue()));
  await page.getByRole("article", { name: /^보고서 / }).getByLabel("제목", { exact: true }).fill("저장 안 된 제목");
  await page.getByRole("button", { name: `${name} 새로 고침` }).click();
  expect(dialogs).toHaveLength(1);
  expect(dialogs[0]).toContain("저장하지 않은 입력이 있어요");
  await expect(page.getByRole("article", { name: /^보고서 / }).getByLabel("제목", { exact: true })).toHaveValue("저장 안 된 제목");
});

test("비교 표 탭은 저장하지 않은 변경이 있을 때 새로 고침을 묻는다", async ({ page }) => {
  const dialogs: string[] = [];

  await loginAs(page, E2E_USER);
  await openScreen(page, "측정 결과");
  page.on("dialog", (d) => { dialogs.push(d.message()); void (dialogs.length === 1 ? d.dismiss() : d.accept()); });
  await page.getByRole("button", { name: "측정 결과 새로 고침" }).click(); // 변경 없음: 묻지 않는다
  expect(dialogs).toHaveLength(0);

  await page.getByLabel("표 이름").fill("임시 표");
  await page.getByRole("button", { name: "측정 결과 새로 고침" }).click();
  expect(dialogs).toHaveLength(1);
  await expect(page.getByLabel("표 이름")).toHaveValue("임시 표"); // 취소하면 그대로
  await page.getByRole("button", { name: "측정 결과 새로 고침" }).click();
  expect(dialogs).toHaveLength(2);
  await expect(page.getByLabel("표 이름")).toHaveValue(""); // 확인하면 처음 상태
  await page.getByRole("button", { name: "측정 결과 새로 고침" }).click();
  expect(dialogs).toHaveLength(2);
});

test("한도로 닫힌 탭과 닫은 탭은 마운트가 풀려 다시 열면 처음 상태이고, 뒤로 가기로도 새로 열린다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/projects");
  const filter = page.getByLabel("폴더", { exact: true }); // 화면 안의 입력 상태(A-209: 만들기 칸은 창 안이라 표 위 거르기 칸으로 본다)

  await filter.selectOption("none");

  for (const h of ["#/daily", "#/search", "#/templates", "#/reviews", "#/catalog", "#/formulations", "#/analytics", "#/audit"]) await go(page, h);

  await expect(tablist(page).getByRole("tab")).toHaveCount(8);
  await expect(tab(page, "프로젝트")).toHaveCount(0); // 가장 오래 안 본 숨은 탭이 닫혔다
  await go(page, "#/projects");
  await expect(filter).toHaveValue("all");
  await expect(tablist(page).getByRole("tab")).toHaveCount(8);

  // 뒤로 가기: 닫은 탭의 주소로 가면 새로 열린다
  await filter.selectOption("none");
  await go(page, "#/audit");
  await page.getByRole("button", { name: "프로젝트 탭 닫기" }).click();
  await expect(tab(page, "프로젝트")).toHaveCount(0);
  await page.goBack(); // 직전 주소 #/projects
  await expect.poll(() => hashOf(page)).toBe("#/projects");
  await expect(tab(page, "프로젝트")).toHaveAttribute("aria-selected", "true");
  await expect(filter).toHaveValue("all");
});

// 보기 도구: 좌우 분할은 아이콘 버튼, 배율은 한 상자 안에 − 100% +
test("좌우 분할은 아이콘이고 배율은 한 상자 안의 − 100% + 이다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/projects");
  await go(page, "#/operations");

  const split = page.getByRole("button", { name: "좌우 분할" });

  await openView(page);
  await expect(split.locator("svg")).toHaveCount(1);
  await openView(page);
  expect((await split.innerText()).trim()).toBe("");

  const group = page.getByRole("group", { name: "배율" });
  const [minus, reset, plus] = [group.getByRole("button", { name: "축소" }), group.getByRole("button", { name: /100%로 되돌리기/ }), group.getByRole("button", { name: "확대" })];

  expect([await minus.innerText(), await reset.innerText(), await plus.innerText()]).toEqual(["−", "100%", "+"]);
  expect(await group.evaluate((e) => getComputedStyle(e).borderTopWidth)).toBe("1px");
  expect(await minus.evaluate((e) => getComputedStyle(e).borderTopWidth)).toBe("0px");

  await plus.click();
  await expect(reset).toHaveText("110%");

  await openView(page);
  await split.click();
  await openView(page);
  await expect(split).toHaveAttribute("aria-pressed", "true");
});

// A-212: 화면 전환은 160ms 페이드 + 4px 올라옴, 동작 줄이기에서는 없다
test("탭 화면을 열면 짧은 페이드 전환이 있고 동작 줄이기에서는 없다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/projects");

  const host = page.locator(".tab-host").first();

  expect(await host.evaluate((e) => [getComputedStyle(e).animationName, getComputedStyle(e).animationDuration])).toEqual(["screen-in", "0.16s"]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await host.evaluate((e) => getComputedStyle(e).animationName)).toBe("none");
});
