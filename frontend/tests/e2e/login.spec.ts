import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";

test("잘못된 암호는 거부하고 계정 존재 여부를 드러내지 않는다", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("로그인명").fill(E2E_USER.login);
  await page.getByLabel("암호").fill("wrong-password");
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page.getByRole("alert")).toHaveText("로그인 정보를 확인하세요.");
});

test("로그인 후 로그아웃하면 세션이 남지 않는다", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("로그인명").fill(E2E_USER.login);
  await page.getByLabel("암호").fill(E2E_USER.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page.getByText(`${E2E_USER.display}님`)).toBeVisible();

  // 새로고침해도 서버 세션으로 로그인 상태 유지
  await page.reload();
  await expect(page.getByText(`${E2E_USER.display}님`)).toBeVisible();

  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(page.getByLabel("로그인명")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("로그인명")).toBeVisible();
});
