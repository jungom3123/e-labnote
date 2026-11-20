import { expect, type Locator, type Page, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, newReport } from "./helpers";

const hashOf = (page: Page) => page.evaluate(() => location.hash);
const coach = (page: Page) => page.getByRole("dialog", { name: "사용 방법" });
const progress = (c: Locator) => c.locator(".coach-count");
const side = (page: Page) => page.getByRole("complementary", { name: "사이드바" });
const help = (page: Page) => side(page).getByRole("button", { name: "사용 방법" });
const menu = (page: Page) => page.locator(".app-header").getByRole("button", { name: "메뉴" });

/** 사용 방법을 시작한다. 좁은 화면(767px 이하)에서는 서랍을 거친다. */
async function startTour(page: Page) {
  if (page.viewportSize()!.width <= 767) {
    await menu(page).click();
    await page.getByRole("dialog", { name: "메뉴" }).getByRole("button", { name: "사용 방법" }).click();
  } else await help(page).click();
}

async function go(page: Page, hash: string) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await expect.poll(() => hashOf(page)).toBe(hash);
}

/** 구멍(SVG 마스크의 `.coach-hole` 사각형)의 위치·크기·모서리 반지름. */
const hole = (c: Locator) => c.locator(".coach-hole").evaluate((el) => {
  const n = (k: string) => +el.getAttribute(k)!;

  return { x: n("x"), y: n("y"), w: n("width"), h: n("height"), rx: n("rx") };
});

/** 설명 글이 `tip`인 단계까지 →로 간다. */
async function stepTo(page: Page, tip: string) {
  const text = coach(page).locator(".coach-tip");

  for (let i = 0; i < 30 && (await text.innerText()) !== tip; i++) await page.keyboard.press("ArrowRight");

  await expect(text).toHaveText(tip);
}

/** 구멍 = 대상 상자를 사방 8px 키우고 화면(vw x vh) 안으로 자른 것(±1.5px). */
const expectGrown = (h: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; width: number; height: number }, vw = 1280, vh = 720) => {
  const [x, y] = [Math.max(0, b.x - 8), Math.max(0, b.y - 8)];

  expect(Math.abs(h.x - x)).toBeLessThan(1.5);
  expect(Math.abs(h.y - y)).toBeLessThan(1.5);
  expect(Math.abs(h.w - (Math.min(vw, b.x + b.width + 8) - x))).toBeLessThan(1.5);
  expect(Math.abs(h.h - (Math.min(vh, b.y + b.height + 8) - y))).toBeLessThan(1.5);
};

/** 끝(`마침`)까지 `다음`으로 가며 단계 수를 돌려준다. */
async function walk(page: Page) {
  const c = coach(page);
  let n = 1;

  while (!(await c.getByRole("button", { name: "마침" }).count())) {
    await c.getByRole("button", { name: "다음" }).click();
    n++;
    await expect(progress(c)).toContainText(`${n} /`);
  }

  await c.getByRole("button", { name: "마침" }).click();
  await expect(c).toHaveCount(0);

  return n;
}

// AT-166
test("사용 방법: 대상 모양 강조·이전/다음·키보드·포커스 복귀", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 360 }); // 결과 상태 칸을 없앤 뒤(A-123) 420px에서는 마지막 대상이 처음부터 보인다
  await loginAs(page, E2E_USER);
  await newReport(page);

  const start = help(page);
  const c = coach(page);
  const first = page.locator("[data-coach]").first();
  const last = page.locator("[data-coach]:visible").last();

  await expect(last).not.toBeInViewport(); // 시작 전에는 화면 밖
  const before = await first.evaluate((el) => `${el.className}|${el.getAttribute("style")}`);

  await start.click();
  await expect(c).toBeVisible();
  await expect(c.getByRole("button", { name: "다음" })).toBeFocused();
  await expect(progress(c)).toHaveText(/^1 \/ \d+$/);
  await expect(c.getByRole("button", { name: "이전" })).toBeDisabled();

  // 조작은 화면 오른쪽 아래
  const vp = page.viewportSize()!;
  const next = (await c.getByRole("button", { name: "다음" }).boundingBox())!;

  expect(next.x + next.width).toBeGreaterThan(vp.width - 40);
  expect(next.y + next.height).toBeGreaterThan(vp.height - 40);
  expect(next.x + next.width).toBeLessThanOrEqual(vp.width);

  // 구멍: 대상 상자를 사방 8px 키운 둥근 사각형(글자 대상은 반지름 0 + 8), 대상 요소는 건드리지 않음
  const box = (await first.boundingBox())!;
  const h1 = await hole(c);

  expectGrown(h1, box, vp.width, vp.height);
  expect(await first.evaluate((el) => `${el.className}|${el.getAttribute("style")}`)).toBe(before);

  // 다음(버튼·→)·이전(←)
  const text = c.locator(".coach-tip");
  const t1 = await text.innerText();
  const n = +(await progress(c).innerText()).split(" / ")[1];

  expect(n).toBeGreaterThanOrEqual(2);
  await c.getByRole("button", { name: "다음" }).click();
  await expect(progress(c)).toHaveText(`2 / ${n}`);
  expect(await text.innerText()).not.toBe(t1);
  await page.keyboard.press("ArrowRight");
  await expect(progress(c)).toHaveText(`3 / ${n}`);
  await page.keyboard.press("ArrowLeft");
  await expect(progress(c)).toHaveText(`2 / ${n}`);

  // 이전을 눌러 비활성이 돼도 키보드가 계속 동작하고 설명 글이 창 설명으로 연결된다
  await page.keyboard.press("ArrowLeft");
  await expect(progress(c)).toHaveText(`1 / ${n}`);
  await expect(c.getByRole("button", { name: "다음" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(progress(c)).toHaveText(`2 / ${n}`);
  await c.getByRole("button", { name: "이전" }).click(); // 눌러서 비활성이 되는 경우
  await expect(progress(c)).toHaveText(`1 / ${n}`);
  await expect(c.getByRole("button", { name: "다음" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(progress(c)).toHaveText(`2 / ${n}`);
  await expect(c).toHaveAccessibleDescription(await text.innerText());

  // 끝까지: 화면 밖 대상은 가운데로 스크롤되고 마지막 버튼은 마침
  for (let i = 2; i < n; i++) await page.keyboard.press("ArrowRight");

  await expect(progress(c)).toHaveText(`${n} / ${n}`);
  await expect(c.getByRole("button", { name: "마침" })).toBeVisible();
  await expect(c.getByRole("button", { name: "다음" })).toHaveCount(0);

  await expect.poll(async () => {
    const lb = (await last.boundingBox())!;

    return Math.abs(lb.y + lb.height / 2 - vp.height / 2);
  }).toBeLessThan(6); // 화면 밖이던 대상이 가운데로 온다

  await c.getByRole("button", { name: "마침" }).click();
  await expect(c).toHaveCount(0);
  await expect(start).toBeFocused();

  // Esc·닫기
  await start.click();
  await page.keyboard.press("Escape");
  await expect(c).toHaveCount(0);
  await expect(start).toBeFocused();
  await start.click();
  await c.getByRole("button", { name: "닫기" }).click();
  await expect(c).toHaveCount(0);
  await expect(start).toBeFocused();

  // 어두운 부분을 눌러도 닫히지 않고 뒤 화면 버튼은 눌리지 않는다
  await start.click();
  const out = (await side(page).getByRole("button", { name: "로그아웃" }).boundingBox())!;

  await page.mouse.click(out.x + out.width / 2, out.y + out.height / 2);
  await expect(c).toBeVisible();
  await expect(side(page).getByRole("button", { name: "로그아웃" })).toBeVisible();
  await page.keyboard.press("Escape");
});

// AT-166: 모양은 대상을 따른다 — 네모 버튼은 둥근 사각형(대상 반지름 + 8), 둥근 대상은 원
test("사용 방법: 구멍 모양이 대상을 따른다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await newReport(page);

  const save = page.locator('[data-coach="지금까지 쓴 내용을 저장해요."]');
  const c = coach(page);

  await help(page).click();
  await stepTo(page, "지금까지 쓴 내용을 저장해요.");
  const radius = await save.evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius));
  const hb = await hole(c);

  expect(radius).toBeGreaterThan(0);
  expectGrown(hb, (await save.boundingBox())!);
  expect(Math.abs(hb.rx - (radius + 8))).toBeLessThan(1);
  await page.keyboard.press("Escape");

  await go(page, "#/daily");
  await help(page).click();
  await stepTo(page, "새 보고서를 시작해요.");
  const fab = (await page.locator("button.fab[data-coach]").boundingBox())!;
  const hf = await hole(c);

  expectGrown(hf, fab);
  expect(Math.abs(hf.rx - Math.min(hf.w, hf.h) / 2)).toBeLessThan(0.5); // 원
});

// A-122: 조작 상자는 구멍·설명 글을 가리지 않는 모서리로 옮기고, 새 보고서 단추 단계는 그 화면의 마지막이다
for (const vp of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
  test(`사용 방법: 내 보고서 새 보고서 단추 단계는 마지막이고 조작이 가리지 않는다 (${vp.width}x${vp.height})`, async ({ page }) => {
    await page.setViewportSize(vp);
    await loginAs(page, E2E_USER);
    await page.goto("/#/daily");
    await expect(page.getByRole("heading", { name: "내 보고서", level: 1 })).toBeVisible();
    await startTour(page);

    const c = coach(page);
    const controls = c.locator(".coach-controls");
    const inside = (b: { x: number; y: number; width: number; height: number }) => {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(vp.width);
      expect(b.y + b.height).toBeLessThanOrEqual(vp.height);
    };

    // 보통 단계: 오른쪽 아래
    const first = (await controls.boundingBox())!;

    expect(first.x + first.width).toBeGreaterThan(vp.width - 40);
    expect(first.y + first.height).toBeGreaterThan(vp.height - 40);

    await stepTo(page, "새 보고서를 시작해요.");
    await expect(c.getByRole("button", { name: "마침" })).toBeVisible(); // 마지막 단계

    await expect.poll(async () => {
      const [h, b] = [await hole(c), (await controls.boundingBox())!];

      return b.x + b.width <= h.x || h.x + h.w <= b.x || b.y + b.height <= h.y || h.y + h.h <= b.y;
    }).toBe(true);
    inside((await controls.boundingBox())!);

    const search = c.locator(".coach-tip");

    await page.keyboard.press("ArrowLeft");
    await expect(search).toHaveText("제목·번호·본문으로 찾아요.");
  });
}

// AT-167
test("사용 방법: 모든 화면에 있고 끝까지 갈 수 있으며 칸·휴대폰·동작 줄이기에서도 같다", async ({ page }) => {
  test.setTimeout(180_000);
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "CM1", name: "코치 시험" })).json.data.id;
  const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-06-01", title: "코치 실험" })).json.data;

  await newReport(page);
  const noteId = page.url().split("/reports/")[1];

  const hashes = ["#/", "#/daily", "#/search", "#/reviews", "#/notifications", "#/projects", "#/formulations", "#/analytics", "#/catalog", "#/templates", "#/permissions", "#/audit", "#/operations",
    `#/reports/${noteId}`, `#/experiments/${exp.id}`, `#/notes/${noteId}`];

  // 홈: 사이드바의 사용 방법, 닫으면 그 버튼으로 포커스가 돌아온다
  await go(page, "#/");
  await help(page).click();
  await expect(coach(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(help(page)).toBeFocused();

  for (const hash of hashes) {
    await go(page, hash);
    await help(page).click();
    await expect(coach(page), hash).toBeVisible();
    expect(await walk(page), hash).toBeGreaterThanOrEqual(1);
  }

  // 분할: 누른 칸의 대상만 돈다
  await go(page, "#/projects");
  await go(page, "#/operations");
  await page.getByRole("button", { name: "좌우 분할" }).click();
  await expect(page.getByRole("tabpanel")).toHaveCount(2);
  const right = page.getByRole("tabpanel").nth(1);
  await right.locator("button:visible, a:visible").first().focus(); // 오른쪽 칸이 초점 칸이 된다
  await expect(page.locator("#pane-1")).toHaveAttribute("data-focus", "");

  const visible = await page.locator("#pane-1 [data-coach]").evaluateAll((els) => els.filter((e) => e.getClientRects().length > 0).length);
  const sidebar = await side(page).locator("[data-coach]").count(); // 사이드바 세 곳

  expect(sidebar).toBe(3);
  await help(page).click();
  await expect(progress(coach(page))).toHaveText(new RegExp(`^1 / ${sidebar + visible}$`));
  expect(await walk(page)).toBe(sidebar + visible); // 초점 칸(오른쪽)의 것만
  await expect(help(page)).toBeFocused();

  // 칸 배율(zoom)이 있어도 구멍이 대상에 맞는다
  for (let k = 0; k < 2; k++) await page.getByRole("group", { name: "오른쪽 칸 배율" }).getByRole("button", { name: "축소" }).click();

  const zoomed = (await right.locator("[data-coach]:visible").first().elementHandle())!; // 안내가 열린 뒤에는 칸이 가려질 수 있어 먼저 잡는다

  await help(page).click();

  await stepTo(page, (await zoomed.getAttribute("data-coach"))!);

  const zb = (await zoomed.boundingBox())!;
  const zh = await hole(coach(page));

  expectGrown(zh, zb, 1280, 720);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "좌우 분할" }).click();

  // 휴대폰: 서랍의 사용 방법, 조작이 화면 안, 닫으면 메뉴 버튼으로 포커스
  await page.setViewportSize({ width: 375, height: 700 });
  await go(page, "#/projects");
  await startTour(page);
  const nb = (await coach(page).getByRole("button", { name: /다음|마침/ }).boundingBox())!;

  expect(nb.x).toBeGreaterThanOrEqual(0);
  expect(nb.x + nb.width).toBeLessThanOrEqual(375);
  expect(nb.y + nb.height).toBeLessThanOrEqual(700);
  await walk(page);
  await expect(menu(page)).toBeFocused();

  // 동작 줄이기에서도 같다
  await page.emulateMedia({ reducedMotion: "reduce" });
  await startTour(page);
  await expect(coach(page)).toBeVisible();
  await walk(page);
});

// 검토 반영: 도중에 사라진 대상은 건너뛰고, 화면이 바뀌면 닫히며, 좁은 띠에서 현재 단계가 사용 방법 버튼에 가려지지 않는다
test("사용 방법: 사라진 대상은 건너뛰고 화면이 바뀌면 닫힌다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await newReport(page);
  const c = coach(page);

  await help(page).click();
  const n = +(await progress(c).innerText()).split(" / ")[1];

  expect(n).toBeGreaterThanOrEqual(3);
  await page.locator("[data-coach]").nth(1).evaluate((el: HTMLElement) => { el.style.display = "none"; });
  await c.getByRole("button", { name: "다음" }).click();
  await expect(progress(c)).toHaveText(`3 / ${n}`);

  await go(page, "#/projects");
  await expect(c).toHaveCount(0);
  await expect(help(page)).toBeFocused();
});

// T48: 사이드바 단계에 있을 때 화면이 바뀌어도 닫힌다(사이드바는 화면이 바뀌어도 남는다)
test("사용 방법: 사이드바 단계에서 화면을 옮기면 닫힌다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/daily");
  await help(page).click();
  await expect(coach(page).locator(".coach-tip")).toHaveText("열어 둔 화면이에요. 누르면 그 화면으로 가요.");
  await go(page, "#/projects");
  await expect(coach(page)).toHaveCount(0);
  await expect(help(page)).toBeFocused();
});

test("사용 방법: 375px 서랍에서 시작해도 마지막 단계까지 화면 안에서 간다", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await loginAs(page, E2E_USER);
  await newReport(page);
  await startTour(page);

  const c = coach(page);

  await expect(c).toBeVisible();
  await expect(c.locator(".coach-tip")).not.toHaveText("열어 둔 화면이에요. 누르면 그 화면으로 가요."); // 서랍은 닫혀 있어 사이드바 단계는 없다

  const tip = (await c.locator(".coach-tip").boundingBox())!;

  expect(tip.x).toBeGreaterThanOrEqual(0);
  expect(tip.x + tip.width).toBeLessThanOrEqual(375);
  await walk(page);
  await expect(menu(page)).toBeFocused();
});

// T48: 첫 단계는 사이드바 세 곳(열린 화면·계정·설정), 그다음이 칸
test("사용 방법: 사이드바 세 단계 뒤에 초점 칸 단계가 이어진다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await go(page, "#/daily");
  await help(page).click();

  const c = coach(page);
  const tip = c.locator(".coach-tip");

  await expect(tip).toHaveText("열어 둔 화면이에요. 누르면 그 화면으로 가요.");
  await page.keyboard.press("ArrowRight");
  await expect(tip).toHaveText("내 계정이에요. 여기서 로그아웃해요.");
  await page.keyboard.press("ArrowRight");
  await expect(tip).toHaveText("홈 아이콘 순서와 알림을 바꿔요.");
  await page.keyboard.press("ArrowRight");

  const text = await tip.innerText();

  expect(await page.locator("#pane-0").locator(`[data-coach="${text}"]`).count()).toBeGreaterThan(0);
  await stepTo(page, "새 보고서를 시작해요.");
  await expect(c.getByRole("button", { name: "마침" })).toBeVisible();
});

test("사용 방법: 화면 크기만 한 큰 대상에서도 설명 글이 화면 안에 있고 어둡게 칠해진다", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await loginAs(page, E2E_USER);
  await page.goto("/#/daily");
  await expect(page.getByRole("heading", { name: "내 보고서", level: 1 })).toBeVisible();
  await page.locator("main.page").evaluate((el) => el.setAttribute("data-coach", "큰 대상이에요."));
  await help(page).click();

  const c = coach(page);

  await expect(c).toBeVisible();
  await stepTo(page, "큰 대상이에요.");

  const tip = c.locator(".coach-tip");

  await expect(tip).toBeVisible();

  const t = (await tip.boundingBox())!;

  expect(t.x).toBeGreaterThanOrEqual(0);
  expect(t.y).toBeGreaterThanOrEqual(0);
  expect(t.x + t.width).toBeLessThanOrEqual(1280);
  expect(t.y + t.height).toBeLessThanOrEqual(420);

  // 어둡게 칠하는 사각형의 fill이 실제로 --c-shade로 적용돼 있다
  const [fill, shade] = await c.locator(".coach-shade > rect").last().evaluate((el) => {
    const probe = document.createElement("div");

    probe.style.color = "var(--c-shade)";
    document.body.append(probe);

    const shade = getComputedStyle(probe).color;

    probe.remove();

    return [getComputedStyle(el).fill, shade];
  });

  expect(fill).toBe(shade);
  expect(fill).not.toBe("none");
});
