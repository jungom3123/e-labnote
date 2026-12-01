import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { loginAs, openScreen } from "./helpers";

test("운영 대시보드는 미점검을 정상으로 보이지 않고 권한 없는 사용자에게는 메뉴가 없다", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "서버·백업");
  await expect(page.getByRole("heading", { name: "서버·백업", exact: true })).toBeVisible();
  // AT-238: 화면 머리의 전체 보기 링크(버튼 모양)
  const link = page.locator("header.page-head").getByRole("link", { name: "전체 보기" });

  await expect(link).toHaveAttribute("href", "#/overview");
  await expect(link).toHaveClass(/button/);
  await expect(page.getByRole("region", { name: "DB" })).toContainText("✔ 정상");
  await expect(page.getByRole("region", { name: "작업 처리" })).toContainText("✔ 정상");
  await expect(page.getByRole("region", { name: "백업", exact: true })).toContainText("? 미점검");
  await expect(page.getByRole("region", { name: "복구 시험" })).toContainText("? 미점검");
  await expect(page.getByRole("region", { name: "서버 시간" })).toContainText("외부 시점인증이 아니에요");
  // A-211: 맨 위 요약 띠 — 전체 상태(정상 아님) + 주의 건수 + 문제 칸 이름, 문제 칸은 왼쪽 굵은 선
  const summary = page.getByRole("status", { name: "전체 상태" });

  await expect(summary.locator("strong")).not.toContainText("정상");
  await expect(summary.locator("strong")).toContainText(/주의 \d+건/);
  await expect(summary).toContainText("백업");
  await expect(summary).toHaveClass(/notice/);
  expect(await page.getByRole("region", { name: "백업", exact: true }).evaluate((e) => getComputedStyle(e).borderLeftWidth)).toBe("4px");
  expect(await page.getByRole("region", { name: "작업 처리" }).evaluate((e) => getComputedStyle(e).borderLeftWidth)).toBe("1px");

  // 숫자·설명 (metrics 필드는 백엔드 구현에 의존)
  await expect(page.getByRole("region", { name: "DB" })).toContainText(/\d+(\.\d+)? ms/);
  expect(await page.getByRole("img", { name: /GB/ }).count()).toBeGreaterThan(0);
  // A-165: 없다는 말은 카드 문장 한 번, 점검 시각은 맨 위 한 번, 정상 카드는 배지만
  await expect(page.getByRole("region", { name: "백업", exact: true })).toContainText("유효한 백업 세트가 없어요.");
  await expect(page.getByRole("region", { name: "복구 시험" })).toContainText("복구 시험을 한 적이 없어요.");
  await expect(page.locator(".status-card").getByText("기록 없음")).toHaveCount(0);
  await expect(page.locator(".status-card").getByText(/^점검 /)).toHaveCount(0);
  await expect(page.getByRole("status", { name: "전체 상태" })).toContainText(/ · 점검 \d{4}\. /);
  await expect(page.getByRole("region", { name: "DB" })).not.toContainText("연결 정상");
  await expect(page.locator(".status-card")).toHaveCount(8);
  await expect(page.locator(".status-card small.help")).toHaveCount(0); // T48-g: 카드 설명은 제목 옆 i 툴팁
  await expect(page.locator(".status-card h3 button.hint[data-kind=\"info\"]")).toHaveCount(8);
  await expect(page.locator("main hr")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "백업 실행" })).toHaveClass(/panel/);

  // AT-236(A-180, T48-l): 파일 위치 문장은 툴팁 안까지 어디에도 없다
  const main = page.locator("main");

  for (const path of ["ops/backup/backup.sh", "ops/restore/test_restore.sh", "ops/runbooks/backup-restore.md"]) await expect(main).not.toContainText(path);

  await expect(main.locator("p").filter({ hasText: /^백업은 이 화면 또는/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "백업 실행" })).toBeVisible();
  await expect(page.getByRole("region", { name: "작업 목록" })).toBeVisible();

  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);
  const ops = member.getByRole("navigation", { name: "모든 화면" }).getByRole("link", { name: "서버·백업" });
  await expect(ops).toHaveAttribute("aria-disabled", "true");
  await ops.dispatchEvent("click"); // aria-disabled는 Playwright가 기다리고, force는 첫 등장 움직임 중 좌표가 빗나가 요소에 직접 보낸다
  await expect(member.getByText("접근 권한이 없는 화면이에요.")).toBeVisible();
  await expect(member).toHaveURL(/\/(#\/)?$/);
});

// 새 e2e DB에는 SUCCESS 백업 세트가 없어 worker 첫 루프에서 알림이 생긴다.
test("백업 기한 알림이 운영 권한자에게 보인다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "알림");
  const group = page.getByRole("region", { name: "시스템", exact: true });
  await expect(group).toContainText("백업할 때가 됐어요");
  const link = group.getByRole("link", { name: "서버·백업으로 이동" });

  await expect(link).toBeVisible();
  await link.hover();
  await expect(link.getByRole("tooltip")).toBeVisible(); // 마우스를 올리면 툴팁이 실제로 보인다
  await expect(link.getByRole("tooltip")).toHaveText("서버·백업으로 이동"); // 툴팁 글자 = 이름
  await expect(group.getByText("안내", { exact: true })).toHaveCount(0); // 백업 알림(INFO)에 정보 없는 배지를 그리지 않는다(A-134)
});

test("백업 저장 위치를 고르고 백업을 누르면 서버가 끝까지 수행하고 결과가 표시된다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "서버·백업");
  const panel = page.getByRole("region", { name: "백업 실행" });
  await expect(panel.getByLabel("저장 위치").locator("option")).not.toHaveCount(0);

  await panel.getByRole("button", { name: "백업", exact: true }).click();
  await expect(page.getByRole("status", { name: "백업 진행 상태" })).toContainText("백업 진행 중");

  await expect(panel.getByRole("list", { name: "최근 백업 세트" })).toContainText("✔ 완료", { timeout: 30_000 });
  await expect(page.getByRole("region", { name: "백업", exact: true })).toContainText("✔ 정상");
  await expect(page.getByRole("region", { name: "백업", exact: true })).toContainText(/\d+(\.\d+)?시간 \/ 24시간/);
  await expect(page.getByRole("img", { name: /최근 백업 소요 시간/ })).toBeVisible();

  // 점검 모드가 꺼져야 뒤 시험의 저장 요청이 503을 받지 않는다
  await expect(panel.getByRole("button", { name: "백업", exact: true })).toBeEnabled({ timeout: 15_000 });
  await expect(panel.getByRole("button", { name: "점검 모드 끄기" })).toHaveCount(0);
});

test.describe("좁은 화면", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("운영 대시보드가 가로로 넘치지 않는다", async ({ page }) => {
    await loginAs(page, E2E_USER);
    await openScreen(page, "서버·백업");
    await expect(page.getByRole("region", { name: "DB" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
});
