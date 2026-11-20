import { expect, type Locator, type Page, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, newReport, openScreen } from "./helpers";

const NAV = /진행 순서|이 화면의 구역/;
const nav = (scope: Page | Locator) => scope.getByRole("navigation", { name: NAV });
const names = (n: Locator) => n.locator(".step-name");
const hashOf = (page: Page) => page.evaluate(() => location.hash);

async function go(page: Page, hash: string) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await expect.poll(() => hashOf(page)).toBe(hash);
}

// AT-163: 진행 순서 사이드바 — 현재 강조, 완료 체크(순서 무관), 누르기, 붙박이, 접기
test("보고서 편집의 진행 순서 사이드바가 현재 단계·완료·접기를 알린다", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await loginAs(page, E2E_USER);
  const card = await newReport(page);
  const side = page.getByRole("navigation", { name: "진행 순서" });
  const item = (name: string) => side.getByRole("button", { name, exact: true });

  await expect(names(side)).toHaveText(["제목", "포함한 실험", "결과 요약", "본문"]);

  // 포커스한 칸의 단계만 aria-current="step"
  await card.getByLabel("결과 요약").focus();
  await expect(item("결과 요약")).toHaveAttribute("aria-current", "step");
  await expect(side.locator('[aria-current="step"]')).toHaveCount(1);

  // 완료는 순서·포커스와 무관: 제목은 비운 채 결과 요약만 채움
  await card.getByLabel("결과 요약").fill("요약 글");
  await expect(side.getByRole("button", { name: "결과 요약 완료" })).toBeVisible();
  await expect(item("제목")).toBeVisible();
  await card.getByLabel("제목", { exact: true }).fill("제목 글");
  await expect(side.getByRole("button", { name: "제목 완료" })).toBeVisible();
  await card.getByLabel("제목", { exact: true }).fill("");
  await expect(item("제목")).toBeVisible();
  await expect(side.getByRole("button", { name: /완료/ })).toHaveCount(1);

  // 키보드로 단계를 눌러 편집기로 간다
  await item("본문").focus();
  await page.keyboard.press("Enter");
  await expect(card.locator(".ProseMirror")).toBeFocused();
  await expect(item("본문")).toHaveAttribute("aria-current", "step");
  await expect(card.locator(".ProseMirror")).toBeInViewport();

  // 스크롤해도 사이드바는 화면에 붙어 있다
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await expect(side).toBeInViewport({ ratio: 0.5 });
  expect((await side.boundingBox())!.y).toBeLessThan(200);

  // 접힘이 기본: 48px 띠, 아이콘만. 펴면 다른 화면에도 유지되지만 새로 고치면 다시 접힌다
  const opener = nav(page).getByRole("button", { name: "사이드바 펴기" });

  await expect(opener).toHaveAttribute("aria-expanded", "false");
  expect((await side.boundingBox())!.width).toBe(48);
  expect((await names(side).first().boundingBox())!.width).toBeLessThanOrEqual(1); // 글자는 낭독기에만
  await expect(item("본문")).toBeVisible(); // 이름은 그대로 있다
  await opener.click();
  await expect(nav(page).getByRole("button", { name: "사이드바 접기" })).toHaveAttribute("aria-expanded", "true");
  expect((await side.boundingBox())!.width).toBe(220);

  await openScreen(page, "프로젝트");
  await expect(nav(page).getByRole("button", { name: "사이드바 접기" })).toHaveAttribute("aria-expanded", "true");
  await page.reload();
  await expect(nav(page).getByRole("button", { name: "사이드바 펴기" })).toHaveAttribute("aria-expanded", "false");
});

test("필수 입력이 없는 실험 화면에는 완료 체크가 생기지 않는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "SB1", name: "사이드바 시험" })).json.data.id;
  const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-06-01", title: "사이드바 실험" })).json.data;

  await page.goto(`/#/experiments/${exp.id}`);
  const side = page.getByRole("navigation", { name: "진행 순서" });

  await expect(names(side).first()).toHaveText("제목");
  await expect(names(side)).toContainText(["목적", "방법 및 조건", "고찰 및 결론", "배합", "결과 데이터"]);
  await page.getByLabel("목적").fill("목적 글");
  await page.getByLabel("제목", { exact: true }).fill("바꾼 제목");
  await expect(side.getByRole("button", { name: /완료/ })).toHaveCount(0);
});

// AT-164: 입력 없는 화면은 구역 목차(스크롤 추적), 모든 화면에 하나씩, 로그인 화면에는 없음
test("서버·백업 화면의 구역 목차가 누르기·스크롤을 따라가고 모든 화면에 사이드바가 있다", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await page.goto("/");
  await expect(page.getByLabel("로그인 아이디")).toBeVisible();
  await expect(nav(page)).toHaveCount(0);

  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "SB2", name: "목차 시험" })).json.data.id;
  const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-06-01", title: "목차 실험" })).json.data;
  await newReport(page);
  const noteId = page.url().split("/reports/")[1];

  await page.goto("/#/operations");
  const side = page.getByRole("navigation", { name: "이 화면의 구역" });

  await expect(names(side)).toHaveText(["상태", "백업 실행", "대기·실패 작업"]);
  await expect(side.getByRole("button", { name: "상태" })).toHaveAttribute("aria-current", "true");

  await side.getByRole("button", { name: "대기·실패 작업" }).click();
  await expect(side.getByRole("button", { name: "대기·실패 작업" })).toHaveAttribute("aria-current", "true");
  await expect(side.locator('[aria-current="true"]')).toHaveCount(1);
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await expect(page.getByRole("region", { name: "작업 목록" })).toBeInViewport();

  await page.evaluate(() => scrollTo(0, 0));
  await expect(side.getByRole("button", { name: "상태" })).toHaveAttribute("aria-current", "true");

  const first: [string, string][] = [
    ["#/daily", "찾기"], ["#/search", "검색 조건"], ["#/reviews", "검토 요청"], ["#/notifications", "알림 목록"],
    ["#/projects", "프로젝트"], ["#/formulations", "프로젝트·배합표 고르기"], ["#/analytics", "저장한 표"], ["#/catalog", "실험 찾기"],
    ["#/templates", "보고서 템플릿"], ["#/permissions", "계정 추가"], ["#/audit", "감사 범위"], ["#/operations", "상태"],
    [`#/reports/${noteId}`, "제목"], [`#/experiments/${exp.id}`, "제목"], [`#/notes/${noteId}`, "개정본"],
  ];

  await go(page, "#/");
  await expect(page.locator(".page.home")).toBeVisible();
  await expect(nav(page)).toHaveCount(0); // 홈에는 사이드바가 없다

  for (const [hash, name] of first) {
    await go(page, hash);
    await expect(nav(page), hash).toHaveCount(1);
    await expect(names(nav(page)).first(), hash).toHaveText(name);
  }
});

// AT-165: 좁은 칸(분할 칸·휴대폰)에서는 본문 위 가로 띠
test("분할 칸과 휴대폰에서는 사이드바가 본문 위 띠로 접힌다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/projects");
  await go(page, "#/operations");
  await page.getByRole("button", { name: "좌우 분할" }).click();
  await expect(page.getByRole("tabpanel")).toHaveCount(2);

  for (const i of [0, 1]) {
    const pane = page.getByRole("tabpanel").nth(i);
    const bar = nav(pane);
    const bodyBox = (await pane.locator(".shell-body").boundingBox())!;
    const barBox = (await bar.boundingBox())!;

    expect(barBox.height).toBeGreaterThanOrEqual(44);
    expect(barBox.height).toBeLessThanOrEqual(46); // 항목 44px + 아래 선 1px
    expect(barBox.y + barBox.height).toBeLessThanOrEqual(bodyBox.y + 1);
    await expect(bar.getByRole("button", { name: /사이드바/ })).toHaveCount(0);
  }

  // 칸 배율: 60%로 줄이면 칸 안쪽 폭이 늘어(약 1060px) 왼쪽 사이드바가 돌아온다. 되돌리면 다시 띠
  const left = page.getByRole("group", { name: "왼쪽 칸 배율" });
  const leftBar = nav(page.getByRole("tabpanel").nth(0));
  const leftBody = page.getByRole("tabpanel").nth(0).locator(".shell-body");

  for (let i = 0; i < 4; i++) await left.getByRole("button", { name: "축소" }).click();

  await expect.poll(async () => (await leftBar.boundingBox())!.x + (await leftBar.boundingBox())!.width <= (await leftBody.boundingBox())!.x + 1).toBe(true);
  await left.getByRole("button", { name: /100%로 되돌리기/ }).click();
  await expect.poll(async () => (await leftBar.boundingBox())!.height).toBeLessThanOrEqual(46);

  await page.getByRole("button", { name: "좌우 분할" }).click();
  await expect(page.getByRole("tabpanel")).toHaveCount(1);
  const side = nav(page);
  const bodyBox = (await page.locator(".shell-body").boundingBox())!;
  const sideBox = (await side.boundingBox())!;

  expect(sideBox.x + sideBox.width).toBeLessThanOrEqual(bodyBox.x + 1);

  // 휴대폰: 띠, 문서 가로 넘침 없음, 포커스한 단계가 띠 안에서 보임
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/#/daily");
  await page.getByRole("button", { name: "새 보고서" }).click();
  await page.waitForURL(/#\/reports\//);
  const card = page.getByRole("article", { name: /^보고서 / });
  const strip = page.getByRole("navigation", { name: "진행 순서" });

  await expect(strip).toBeVisible();
  expect((await strip.boundingBox())!.height).toBeLessThanOrEqual(46);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  expect(await strip.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true); // 넘침은 띠 안에서만

  await card.locator(".ProseMirror").focus();
  const last = strip.getByRole("button", { name: "본문", exact: true });

  await expect(last).toHaveAttribute("aria-current", "step");
  await expect.poll(async () => {
    const [b, s] = [(await last.boundingBox())!, (await strip.boundingBox())!];

    return b.x >= s.x - 1 && b.x + b.width <= s.x + s.width + 1;
  }).toBe(true);
});

// 띠에서 현재 항목이 바뀌어도 사용자가 내려 둔 화면 스크롤을 되돌리지 않는다
test("휴대폰 띠가 화면 스크롤을 끌어올리지 않는다", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 400 });
  await loginAs(page, E2E_USER);
  await newReport(page);

  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(900);

  const strip = page.getByRole("navigation", { name: "진행 순서" });
  const mark = () => strip.locator("[aria-current]").innerText();
  const first = await mark();

  for (const y of [300, 600]) {
    await page.evaluate((to) => scrollTo(0, to), y);
    await page.waitForFunction((to) => scrollY >= Math.min(to, document.documentElement.scrollHeight - innerHeight) - 2, y);
  }

  await expect.poll(mark).not.toBe(first); // 스크롤 추적이 현재 항목을 실제로 바꿨다
  expect(await page.evaluate(() => scrollY)).toBeGreaterThanOrEqual(500);
});

// 접힌 채로 좁은 칸(분할·휴대폰)이 되어도 띠는 칸 너비 전체이고 다시 펼 수 있다
test("접어 둔 사이드바도 좁은 칸에서는 칸 너비 띠가 된다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/projects");
  await go(page, "#/operations");
  await page.getByRole("button", { name: "좌우 분할" }).click();
  await expect(page.getByRole("tabpanel")).toHaveCount(2);

  for (const i of [0, 1]) {
    const pane = page.getByRole("tabpanel").nth(i);
    const [bar, body] = [(await nav(pane).boundingBox())!, (await pane.locator(".shell-body").boundingBox())!];

    expect(bar.width).toBeGreaterThan(body.width - 2);
    await expect(names(nav(pane)).first()).toBeVisible();
  }

  await page.getByRole("button", { name: "좌우 분할" }).click();
  await page.setViewportSize({ width: 375, height: 800 });
  expect((await nav(page).boundingBox())!.width).toBeGreaterThan(370);
  await expect(names(nav(page)).first()).toBeVisible();
});

// 칸 배율이 100%가 아니어도 붙박이 사이드바는 머리줄 바로 아래에 선다(배율은 분할에서 정하고 분할을 풀어도 남는다)
test("칸 배율 60%·150%에서도 사이드바가 머리줄 아래에 붙는다", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 500 });
  await loginAs(page, E2E_USER);
  await go(page, "#/projects");
  await go(page, "#/operations");
  await page.getByRole("button", { name: "좌우 분할" }).click();
  const group = page.getByRole("group", { name: "왼쪽 칸 배율" });
  const headerBottom = () => page.locator(".app-header").evaluate((e) => e.getBoundingClientRect().bottom);

  for (const [button, times] of [["축소", 4], ["확대", 9]] as const) {
    for (let i = 0; i < times; i++) await group.getByRole("button", { name: button }).click();

    await page.getByRole("button", { name: "좌우 분할" }).click(); // 풀면 한 칸(창이 스크롤)에 배율만 남는다
    await expect(page.getByRole("tabpanel")).toHaveCount(1);
    const side = nav(page);

    await page.evaluate(() => scrollTo(0, 400));
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
    await expect.poll(async () => Math.abs((await side.boundingBox())!.y - (await headerBottom())), { message: button }).toBeLessThan(2);
    await page.evaluate(() => scrollTo(0, 0));
    await page.getByRole("button", { name: "좌우 분할" }).click();
    await expect(page.getByRole("tabpanel")).toHaveCount(2);
  }
});

// 펴 둔 사이드바도 좌우 분할을 하면 접히고, 사용자가 다시 펴야 펼쳐진다
test("좌우 분할을 하면 펴 둔 사이드바가 접힌다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/projects");
  await go(page, "#/operations");
  await nav(page).getByRole("button", { name: "사이드바 펴기" }).click();
  await expect(nav(page).getByRole("button", { name: "사이드바 접기" })).toBeVisible();
  await page.getByRole("button", { name: "좌우 분할" }).click();
  await expect(page.getByRole("tabpanel")).toHaveCount(2);
  await page.getByRole("button", { name: "좌우 분할" }).click();
  await expect(page.getByRole("tabpanel")).toHaveCount(1);
  await expect(nav(page).getByRole("button", { name: "사이드바 펴기" })).toHaveAttribute("aria-expanded", "false");
  expect((await nav(page).boundingBox())!.width).toBe(48);

  // 같은 탭에서 로그아웃 → 다시 로그인해도 접힌 채로 시작한다(페이지를 새로 읽지 않는 경로)
  await nav(page).getByRole("button", { name: "사이드바 펴기" }).click();
  await page.getByRole("button", { name: "로그아웃" }).click();
  await page.getByLabel("로그인 아이디").fill(E2E_USER.login);
  await page.getByLabel("암호").fill(E2E_USER.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await go(page, "#/operations");
  await expect(nav(page).getByRole("button", { name: "사이드바 펴기" })).toHaveAttribute("aria-expanded", "false");
});

// 사이드바는 머리줄 아래 화면 높이를 다 채운다: 짧은 화면에서도 경계선이 끝까지 가고 사용 방법은 왼쪽 맨 아래
test("사이드바가 화면 높이를 채우고 사용 방법은 왼쪽 아래에 있다", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAs(page, E2E_USER);
  await go(page, "#/search");

  for (const open of [false, true]) {
    if (open) await nav(page).getByRole("button", { name: "사이드바 펴기" }).click();

    const side = (await nav(page).boundingBox())!;
    const help = (await nav(page).getByRole("button", { name: "사용 방법" }).boundingBox())!;
    const lastItem = (await nav(page).locator(".step-item").last().boundingBox())!;
    const line = (await page.locator(".shell-body").boundingBox())!;

    expect(side.y + side.height, `open=${open}`).toBeGreaterThan(799);
    expect(line.y + line.height, `open=${open}`).toBeGreaterThan(799); // 본문 왼쪽 경계선도 끝까지
    expect(help.x - side.x, `open=${open}`).toBeLessThan(16);
    expect(help.y + help.height, `open=${open}`).toBeGreaterThan(800 - 32);
    expect(help.y - (lastItem.y + lastItem.height), `open=${open}`).toBeGreaterThan(100);
  }
});

// 구역은 구역 자체에, 단계는 첫 입력에 포커스가 간다
test("목차 항목을 누르면 구역·단계 자체에 포커스가 간다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "SB3", name: "포커스 시험" })).json.data.id;
  const t = (await apiCall(page, "POST", `/projects/${pid}/formulation-tables`, { name: "상도", role: "상도", code: "U" })).json.data.id;
  const col = (await apiCall(page, "POST", `/formulation-tables/${t}/columns`, { name: "수지", kind: "NUMBER" })).json.data.id;

  expect((await apiCall(page, "PUT", `/formulation-tables/${t}/unit`, { unit: "g" })).status).toBe(200);
  expect((await apiCall(page, "POST", `/formulation-tables/${t}/rows`, { cells: { [col]: "10" }, remark: "" })).status).toBe(201);

  await page.goto("/#/operations");
  await nav(page).getByRole("button", { name: "백업 실행" }).click();
  expect(await page.evaluate(() => document.activeElement?.getAttribute("data-section"))).toBe("백업 실행");

  await page.goto("/#/formulations");
  await page.getByRole("combobox", { name: "프로젝트" }).selectOption({ label: "SB3 · 포커스 시험" });
  await nav(page).getByRole("button", { name: "기존 시트 붙여넣기" }).click();
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("TEXTAREA");
});

// A-133(T45-c): 표시는 두 방식 모두 24px 원 안의 숫자다(점 없음)
test("구역 목차도 진행 순서처럼 번호 원이다", async ({ page }) => {
  await loginAs(page, E2E_USER);

  const sizes = async (nav: Locator) => nav.locator(".step-mark").first().evaluate((e) => {
    const r = e.getBoundingClientRect();

    return [r.width, r.height, getComputedStyle(e).borderRadius];
  });

  await page.goto("/#/operations");
  const section = page.getByRole("navigation", { name: "이 화면의 구역" });

  await expect(section.locator(".step-mark")).toHaveText(["1", "2", "3"]);
  const a = await sizes(section);

  await newReport(page);
  const step = page.getByRole("navigation", { name: "진행 순서" });

  await expect(step.locator(".step-mark")).toHaveText(["1", "2", "3", "4"]);
  expect(await sizes(step)).toEqual(a);
  expect(a).toEqual([24, 24, "50%"]);
});
