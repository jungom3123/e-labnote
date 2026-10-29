import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { loginAs, openScreen } from "./helpers";


test("관리자가 프로젝트 범위 권한을 미리보기 후 저장한다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "사용자·권한");
  await page.getByLabel("대상 사용자").selectOption({ label: `${E2E_MEMBER.display} (${E2E_MEMBER.login})` });
  await page.getByLabel("범위").selectOption("PROJECT");
  await page.getByLabel("프로젝트", { exact: true }).selectOption({ label: "COMMON · 공통 업무" });
  await page.getByRole("checkbox", { name: "노트 열람" }).check();
  await page.getByRole("checkbox", { name: "작업 초안 수정" }).check();
  await page.getByLabel("작업 초안 수정 범위").selectOption("SELF");

  await page.getByRole("button", { name: "적용 결과 미리보기" }).click();
  const preview = page.getByRole("region", { name: "적용 결과" });
  await expect(preview).toContainText("추가 2건");
  await expect(preview).toContainText("작업 초안 수정 · 본인");

  await page.getByLabel("변경 사유").fill("프로젝트 합류");
  await page.getByRole("button", { name: "저장" }).click();
  await expect(page.locator("main").getByRole("status")).toHaveText("저장했습니다.");

  // 다시 불러와도 서버에 저장된 체크 상태가 보인다
  await page.reload();
  await openScreen(page, "사용자·권한");
  await page.getByLabel("대상 사용자").selectOption({ label: `${E2E_MEMBER.display} (${E2E_MEMBER.login})` });
  await page.getByLabel("범위").selectOption("PROJECT");
  await page.getByLabel("프로젝트", { exact: true }).selectOption({ label: "COMMON · 공통 업무" });
  await expect(page.getByRole("checkbox", { name: "노트 열람" })).toBeChecked();
});

test("권한이 없는 사용자는 권한 관리 메뉴가 흐리게 막혀 있고 API도 거부된다", async ({ page }) => {
  await loginAs(page, E2E_MEMBER);
  const menu = page.getByRole("navigation", { name: "모든 화면" }).getByRole("link", { name: "사용자·권한" });
  await expect(menu).toHaveAttribute("aria-disabled", "true");
  await menu.click({ force: true }); // aria-disabled는 Playwright가 기다리므로 force로 실제 클릭
  await expect(page.getByText("접근 권한이 없는 화면입니다.")).toBeVisible();
  await expect(page).toHaveURL(/\/(#\/)?$/);
  const status = await page.evaluate(async () => (await fetch("/api/v1/users")).status);
  expect(status).toBe(403);
});

test("Author 묶음과 검토 권한을 같은 프로젝트에 함께 주면 서버가 거부한다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "사용자·권한");
  await page.getByLabel("대상 사용자").selectOption({ label: `${E2E_MEMBER.display} (${E2E_MEMBER.login})` });
  await page.getByLabel("범위").selectOption("PROJECT");
  await page.getByLabel("프로젝트", { exact: true }).selectOption({ label: "COMMON · 공통 업무" });
  await page.getByRole("button", { name: "Author 묶음 적용" }).click();
  await expect(page.getByRole("checkbox", { name: "노트 작성" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /초안 열람/ })).toBeChecked();
  await page.getByRole("checkbox", { name: "검토·승인·반려" }).check();
  await page.getByRole("button", { name: "적용 결과 미리보기" }).click();
  await expect(page.getByRole("alert")).toContainText("함께 줄 수 없습니다");
});

test("시스템 범위에서는 Manager 묶음, 프로젝트 범위에서는 Author·Approver 묶음을 고른다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "사용자·권한");
  await page.getByLabel("대상 사용자").selectOption({ label: `${E2E_MEMBER.display} (${E2E_MEMBER.login})` });
  await page.getByLabel("범위").selectOption("SYSTEM");
  await page.getByRole("button", { name: "Manager 묶음 적용" }).click();
  await expect(page.getByRole("checkbox", { name: "사용자 관리" })).toBeChecked();
  await expect(page.getByRole("button", { name: "Author 묶음 적용" })).toHaveCount(0);
  await page.getByLabel("범위").selectOption("PROJECT");
  await page.getByLabel("프로젝트", { exact: true }).selectOption({ label: "COMMON · 공통 업무" });
  await expect(page.getByRole("button", { name: "Approver 묶음 적용" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Manager 묶음 적용" })).toHaveCount(0);
});
