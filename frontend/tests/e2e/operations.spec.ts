import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { loginAs } from "./helpers";

test("운영 대시보드는 미점검을 정상으로 보이지 않고 권한 없는 사용자에게는 메뉴가 없다", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  await page.getByRole("link", { name: "운영" }).click();
  await expect(page.getByRole("heading", { name: "운영 대시보드" })).toBeVisible();
  await expect(page.getByRole("region", { name: "DB" })).toContainText("✔ 정상");
  await expect(page.getByRole("region", { name: "작업 처리" })).toContainText("✔ 정상");
  await expect(page.getByRole("region", { name: "백업" })).toContainText("? 미점검");
  await expect(page.getByRole("region", { name: "복구 시험" })).toContainText("? 미점검");
  await expect(page.getByRole("region", { name: "서버 시간" })).toContainText("외부 시점인증이 아닙니다");
  await expect(page.getByRole("status", { name: "전체 상태" })).not.toContainText("정상");

  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);
  await expect(member.getByRole("link", { name: "운영" })).toHaveCount(0);
});
