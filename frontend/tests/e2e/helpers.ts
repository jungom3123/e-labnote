import { Page } from "@playwright/test";

export async function loginAs(page: Page, user: { login: string; password: string }) {
  await page.goto("/");
  await page.getByLabel("로그인명").fill(user.login);
  await page.getByLabel("암호").fill(user.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await page.getByRole("button", { name: "로그아웃" }).waitFor();
}
