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

  await expect(names(side)).toHaveText(["제목", "결과 상태", "포함한 실험", "결과 요약", "본문"]);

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

  // 접기: 48px 띠, 아이콘만, 다른 화면·새로 고침에도 유지, 펴기
  const toggle = page.getByRole("button", { name: "사이드바 접기" });

  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect((await side.boundingBox())!.width).toBe(220);
  await toggle.click();
  await expect(page.getByRole("button", { name: "사이드바 펴기" })).toHaveAttribute("aria-expanded", "false");
  expect((await side.boundingBox())!.width).toBe(48);
  expect((await names(side).first().boundingBox())!.width).toBeLessThanOrEqual(1); // 글자는 낭독기에만
  await expect(item("본문")).toBeVisible(); // 이름은 그대로 있다

  await openScreen(page, "프로젝트");
  await expect(page.getByRole("button", { name: "사이드바 펴기" })).toHaveAttribute("aria-expanded", "false");
  await page.reload();
  await expect(page.getByRole("button", { name: "사이드바 펴기" })).toBeVisible();
  await page.getByRole("button", { name: "사이드바 펴기" }).click();
  await expect(page.getByRole("button", { name: "사이드바 접기" })).toHaveAttribute("aria-expanded", "true");
});

test("필수 입력이 없는 실험 화면에는 완료 체크가 생기지 않는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "SB-1", name: "사이드바 시험" })).json.data.id;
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
  await expect(page.getByLabel("로그인명")).toBeVisible();
  await expect(nav(page)).toHaveCount(0);

  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "SB-2", name: "목차 시험" })).json.data.id;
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
    ["#/", "화면 바로가기"], ["#/daily", "찾기"], ["#/search", "검색 조건"], ["#/reviews", "검토 요청 목록"], ["#/notifications", "알림 목록"],
    ["#/projects", "프로젝트 목록"], ["#/formulations", "프로젝트·배합표 고르기"], ["#/analytics", "저장한 표"], ["#/catalog", "실험 찾기"],
    ["#/templates", "템플릿 목록"], ["#/permissions", "계정 추가"], ["#/audit", "감사 범위"], ["#/operations", "상태"],
    [`#/reports/${noteId}`, "제목"], [`#/experiments/${exp.id}`, "제목"], [`#/notes/${noteId}`, "개정본 목록"],
  ];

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

    expect(barBox.height).toBe(44);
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
  await expect.poll(async () => (await leftBar.boundingBox())!.height).toBe(44);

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
  expect((await strip.boundingBox())!.height).toBe(44);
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

  for (const y of [0, 300, 600]) {
    await page.evaluate((to) => scrollTo(0, to), y);
    await page.waitForTimeout(250); // 스크롤 추적이 현재 항목을 바꾸는 시간
  }

  expect(await page.evaluate(() => scrollY)).toBeGreaterThanOrEqual(500);
});
