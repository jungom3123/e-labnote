import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs, openScreen } from "./helpers";

const role = (name: string) => ({ name: `${E2E_MEMBER.display} ${name}` });

// AT-091: 권한 화면에서 Manager가 Approver·프로젝트 Author를 켜고 저장하면 새로고침 뒤에도 유지된다.
test("Manager가 사유와 함께 Approver·프로젝트 Author를 지정하고 새로고침 뒤에도 유지된다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "사용자·권한");
  const card = page.getByRole("region", { name: `${E2E_MEMBER.display} 역할` });

  await card.getByRole("checkbox", role("Approver")).check();
  await card.getByText(/^Author 프로젝트/).click();
  await card.getByRole("checkbox", role("Author COMMON")).check();
  await expect(card.getByRole("button", { name: `${E2E_MEMBER.display} 저장` })).toBeDisabled(); // 사유 필수
  await card.getByLabel(`${E2E_MEMBER.display} 변경 사유`).fill("프로젝트 합류");
  await card.getByRole("button", { name: `${E2E_MEMBER.display} 저장` }).click();
  await expect(page.locator("main").getByRole("status")).toHaveText("저장했습니다.");

  await page.reload();
  await openScreen(page, "사용자·권한");
  const again = page.getByRole("region", { name: `${E2E_MEMBER.display} 역할` });
  await expect(again.getByRole("checkbox", role("Approver"))).toBeChecked();
  await again.getByText(/^Author 프로젝트/).click();
  await expect(again.getByRole("checkbox", role("Author COMMON"))).toBeChecked();
});

test("역할이 없는 사용자는 권한 관리 메뉴가 흐리게 막혀 있고 API도 거부된다", async ({ page }) => {
  await loginAs(page, E2E_MEMBER);
  const menu = page.getByRole("navigation", { name: "모든 화면" }).getByRole("link", { name: "사용자·권한" });
  await expect(menu).toHaveAttribute("aria-disabled", "true");
  await menu.click({ force: true }); // aria-disabled는 Playwright가 기다리므로 force로 실제 클릭
  await expect(page.getByText("접근 권한이 없는 화면입니다.")).toBeVisible();
  await expect(page).toHaveURL(/\/(#\/)?$/);
  expect(await page.evaluate(async () => (await fetch("/api/v1/users")).status)).toBe(403);
  expect(await page.evaluate(async () => (await fetch("/api/v1/roles")).status)).toBe(403);
});

test("마지막 Manager의 Manager 해제는 서버 문구로 막힌다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "사용자·권한");
  const card = page.getByRole("region", { name: `${E2E_USER.display} 역할` });

  await card.getByRole("checkbox", { name: `${E2E_USER.display} Manager` }).uncheck();
  await card.getByLabel(`${E2E_USER.display} 변경 사유`).fill("해제 시도");
  await card.getByRole("button", { name: `${E2E_USER.display} 저장` }).click();
  await expect(page.getByRole("alert")).toContainText("마지막 Manager");
  expect((await apiCall(page, "GET", "/roles")).json.data.users.find((u: { login_name: string }) => u.login_name === E2E_USER.login).manager).toBe(true);
});
