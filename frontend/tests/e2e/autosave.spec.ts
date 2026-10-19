import { expect, Locator, Page, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs } from "./helpers";

const DAY = "2026-09-01";

async function setup(page: Page, code: string) {
  await loginAs(page, E2E_USER);
  await page.getByRole("link", { name: "프로젝트" }).click();
  await page.getByLabel("프로젝트 코드").fill(code);
  await page.getByLabel("프로젝트 이름").fill(`자동저장 ${code}`);
  await page.getByRole("button", { name: "프로젝트 생성" }).click();
  await expect(page.getByRole("button", { name: new RegExp(code) })).toBeVisible();
  await page.getByRole("link", { name: "하루 작성" }).click();
  await page.getByLabel("업무일").fill(DAY);
  await page.getByRole("button", { name: "노트 추가" }).click();
  await page.getByRole("article", { name: "새 노트" }).getByLabel("프로젝트").selectOption({ label: `${code} · 자동저장 ${code}` });
  const card = page.getByRole("article", { name: new RegExp(`${code}-0001`) });
  await expect(card).toBeVisible();

  return card;
}

const status = (card: Locator) => card.getByRole("status");

test("입력을 멈추면 자동저장되고 늦은 응답이 새 입력을 완료로 덮지 않는다", async ({ page }) => {
  const card = await setup(page, "AUTO-1");
  const sent: string[] = [];
  let first = true;
  await page.route(/\/draft$/, async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    sent.push(route.request().postData() ?? "");

    if (first) {
      first = false;
      await new Promise((r) => setTimeout(r, 2500)); // 첫 저장 응답을 늦춘다
    }

    await route.continue();
  });
  await card.getByLabel("제목").fill("첫 입력");
  await expect(status(card)).toHaveText("저장 중", { timeout: 5000 });
  await card.getByLabel("제목").fill("첫 입력 추가"); // 첫 저장이 진행 중일 때 새 입력
  await expect(status(card)).toHaveText("서버 저장 완료", { timeout: 10000 });
  expect(sent).toHaveLength(2);
  expect(sent[1]).toContain("첫 입력 추가");

  await page.reload();
  await page.getByLabel("업무일").fill(DAY);
  await expect(page.getByRole("article", { name: /AUTO-1-0001/ }).getByLabel("제목")).toHaveValue("첫 입력 추가");
});

test("한글 조합 중에는 자동저장하지 않고 조합이 끝나면 저장한다", async ({ page }) => {
  const card = await setup(page, "AUTO-2");
  let patches = 0;
  page.on("request", (r) => r.method() === "PATCH" && r.url().endsWith("/draft") && patches++);
  const title = card.getByLabel("제목");
  await title.dispatchEvent("compositionstart");
  await title.fill("한글 조합");
  await page.waitForTimeout(3000);
  expect(patches).toBe(0);
  await expect(status(card)).toHaveText("미저장 변경 있음");
  await title.dispatchEvent("compositionend");
  await expect(status(card)).toHaveText("서버 저장 완료", { timeout: 5000 });
  expect(patches).toBe(1);
});

test("다른 탭이 먼저 저장하면 충돌을 알리고 내 입력을 지키며 복구할 수 있다", async ({ page, context }) => {
  const card = await setup(page, "AUTO-3");
  await card.getByLabel("제목").fill("원본");
  await expect(status(card)).toHaveText("서버 저장 완료", { timeout: 5000 });

  const other = await context.newPage();
  await other.goto("/");
  await other.getByLabel("업무일").fill(DAY);
  const otherCard = other.getByRole("article", { name: /AUTO-3-0001/ });
  await otherCard.getByLabel("제목").fill("다른 탭의 수정");
  await otherCard.getByRole("button", { name: "저장" }).click();
  await expect(status(otherCard)).toHaveText("서버 저장 완료");

  await card.getByLabel("제목").fill("내 수정");
  await expect(status(card)).toHaveText("수정 충돌", { timeout: 5000 });
  await expect(card.getByLabel("제목")).toHaveValue("내 수정");

  await card.getByRole("button", { name: /서버 최신본 열기/ }).click();
  await expect(card.getByLabel("제목")).toHaveValue("다른 탭의 수정");
  await card.getByRole("region", { name: "복구 안내" }).getByRole("button", { name: "복구" }).click();
  await expect(card.getByLabel("제목")).toHaveValue("내 수정");
  await expect(status(card)).toHaveText("서버 저장 완료", { timeout: 5000 });
});

test("서버에 못 보낸 입력은 새로고침 후 복구할 수 있고 로그아웃하면 지워진다", async ({ page }) => {
  const card = await setup(page, "AUTO-4");
  await page.route(/\/draft$/, (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({ status: 503, contentType: "application/json", body: '{"error":{"code":"DEPENDENCY_UNAVAILABLE","message":"일시 장애"}}' })
      : route.continue(),
  );
  await card.getByLabel("결과 요약").fill("전송 실패한 결과");
  await expect(status(card)).toHaveText("저장 실패", { timeout: 5000 });
  await page.unroute(/\/draft$/);

  page.once("dialog", (d) => d.accept()); // 새로고침 경고가 있다면 수락
  await page.reload();
  await page.getByLabel("업무일").fill(DAY);
  const again = page.getByRole("article", { name: /AUTO-4-0001/ });
  await expect(again.getByLabel("결과 요약")).toHaveValue("");
  await again.getByRole("region", { name: "복구 안내" }).getByRole("button", { name: "복구" }).click();
  await expect(again.getByLabel("결과 요약")).toHaveValue("전송 실패한 결과");
  await page.route(/\/draft$/, (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({ status: 503, contentType: "application/json", body: '{"error":{"code":"DEPENDENCY_UNAVAILABLE","message":"일시 장애"}}' })
      : route.continue(),
  );
  await expect(status(again)).toHaveText("저장 실패", { timeout: 5000 });

  await page.getByRole("button", { name: "로그아웃" }).click();
  await page.unroute(/\/draft$/);
  await loginAs(page, E2E_USER);
  await page.getByLabel("업무일").fill(DAY);
  await expect(page.getByRole("article", { name: /AUTO-4-0001/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "복구 안내" })).toHaveCount(0);
});

test("저장 응답이 늦게 와도 입력 중인 칸의 커서 위치가 그대로다 (AT-020)", async ({ page }) => {
  const card = await setup(page, "AUTO-5");
  await page.route(/\/draft$/, async (route) => {
    if (route.request().method() === "PATCH") await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  const title = card.getByLabel("제목");
  await title.fill("가나다라마바사");
  await expect(status(card)).toHaveText("저장 중", { timeout: 5000 });
  // 저장이 진행 중일 때 가운데로 커서를 옮기고 응답이 도착할 때까지 기다린다
  await title.evaluate((el: HTMLInputElement) => el.setSelectionRange(3, 3));
  await expect(status(card)).toHaveText("서버 저장 완료", { timeout: 10000 });
  expect(await title.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd, document.activeElement === el])).toEqual([3, 3, true]);
  await page.keyboard.type("X");
  await expect(title).toHaveValue("가나다X라마바사");
  await expect(status(card)).toHaveText("서버 저장 완료", { timeout: 10000 });
  expect(await title.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(4);
});

test("늦게 나타나는 ‘설치 후 할 일’이 하루 작성 버튼을 밀지 않는다(클릭 빗나감 방지)", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await page.getByRole("link", { name: "프로젝트" }).click();
  await page.route(/\/api\/v1\/operations$/, async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.getByRole("link", { name: "하루 작성" }).click();
  const add = page.getByRole("button", { name: "노트 추가" });
  const before = await add.boundingBox();
  await expect(page.getByRole("region", { name: "설치 후 할 일" })).toBeVisible({ timeout: 5000 });
  expect(await add.boundingBox()).toEqual(before);
});

test("프로젝트 목록이 늦게 와도 ‘노트 추가’가 잠깐 꺼졌다 켜지지 않는다(클릭 무시 방지)", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await page.getByRole("link", { name: "프로젝트" }).click();
  await expect(page.getByRole("navigation", { name: "프로젝트 폴더" })).toBeVisible();
  await page.route(/\/api\/v1\/projects$/, async (route) => {
    await new Promise((r) => setTimeout(r, 2000));
    await route.continue();
  });
  const caps = page.waitForResponse(/\/api\/v1\/me\/capabilities$/);
  await page.getByRole("link", { name: "하루 작성" }).click();
  await caps; // 권한은 왔고 프로젝트 목록은 아직
  await page.waitForTimeout(300);
  await expect(page.getByRole("button", { name: "노트 추가" })).toBeEnabled({ timeout: 100 });
});
