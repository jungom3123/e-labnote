import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { loginAs } from "./helpers";

test("운영 대시보드는 미점검을 정상으로 보이지 않고 권한 없는 사용자에게는 메뉴가 없다", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  await page.getByRole("link", { name: "운영" }).click();
  await expect(page.getByRole("heading", { name: "운영 대시보드" })).toBeVisible();
  await expect(page.getByRole("region", { name: "DB" })).toContainText("✔ 정상");
  await expect(page.getByRole("region", { name: "작업 처리" })).toContainText("✔ 정상");
  await expect(page.getByRole("region", { name: "백업", exact: true })).toContainText("? 미점검");
  await expect(page.getByRole("region", { name: "복구 시험" })).toContainText("? 미점검");
  await expect(page.getByRole("region", { name: "서버 시간" })).toContainText("외부 시점인증이 아닙니다");
  await expect(page.getByRole("status", { name: "전체 상태" })).not.toContainText("정상");

  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);
  await expect(member.getByRole("link", { name: "운영" })).toHaveCount(0);
});

// 새 e2e DB에는 SUCCESS 백업 세트가 없어 worker 첫 루프에서 알림이 생긴다.
test("백업 기한 알림이 운영 권한자에게 보인다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await page.getByRole("link", { name: /알림/ }).click();
  const group = page.getByRole("region", { name: "시스템 알림" });
  await expect(group).toContainText("백업할 때가 됐습니다");
  await expect(group.getByRole("link", { name: "운영 화면으로" })).toBeVisible();
});

test("백업 저장 위치를 고르고 백업을 누르면 서버가 끝까지 수행하고 결과가 표시된다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await page.getByRole("link", { name: "운영" }).click();
  const panel = page.getByRole("region", { name: "백업 실행" });
  await expect(panel.getByLabel("저장 위치").locator("option")).not.toHaveCount(0);

  await panel.getByRole("button", { name: "백업", exact: true }).click();
  await expect(page.getByRole("status", { name: "백업 진행 상태" })).toContainText("백업 진행 중");

  await expect(panel.getByRole("list", { name: "최근 백업 세트" })).toContainText("✔ 완료", { timeout: 30_000 });
  await expect(page.getByRole("region", { name: "백업", exact: true })).toContainText("✔ 정상");

  // 점검 모드가 꺼져야 뒤 시험의 저장 요청이 503을 받지 않는다
  await expect(panel.getByRole("button", { name: "백업", exact: true })).toBeEnabled({ timeout: 15_000 });
  await expect(panel.getByRole("button", { name: "점검 모드 끄기" })).toHaveCount(0);
});
