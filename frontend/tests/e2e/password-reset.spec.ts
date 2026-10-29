import { expect, Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs, openScreen } from "./helpers";

const NEW_PASSWORD = "synthetic-E2E-reset-2026-new";

async function setPassword(page: Page, url: string, password: string) {
  await page.goto(url);
  await page.getByLabel("새 암호", { exact: true }).fill(password);
  await page.getByLabel("새 암호 확인").fill(password);
  await page.getByRole("button", { name: "암호 설정" }).click();
}

// 이 spec은 E2E_MEMBER 암호를 바꾼다. 뒤에 실행되는 spec이 E2E_MEMBER를 쓰므로 끝에 원래 암호로 되돌린다.
test("Manager가 발급한 링크로 새 암호를 정하고, 같은 링크는 다시 쓸 수 없다", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "사용자·권한");
  await page.getByRole("navigation", { name: "사용자", exact: true }).getByRole("button", { name: `${E2E_MEMBER.display} (${E2E_MEMBER.login})` }).click();
  await page.getByRole("button", { name: "재설정 링크 발급" }).click();
  const url = await page.getByLabel("재설정 링크", { exact: true }).inputValue();
  await expect(page.getByText("이 링크는 지금 한 번만 표시됩니다.")).toBeVisible();

  try {
    const user = await (await browser.newContext()).newPage();
    await setPassword(user, url, NEW_PASSWORD);
    await expect(user.getByRole("status")).toHaveText("암호를 설정했습니다. 새 암호로 로그인하세요.");
    expect(user.url()).not.toContain("token=");

    await user.getByRole("link", { name: "로그인" }).click();
    await loginAs(user, { login: E2E_MEMBER.login, password: NEW_PASSWORD });
    await expect(user.getByText(`${E2E_MEMBER.display}님`)).toBeVisible();

    const reuse = await (await browser.newContext()).newPage();
    await setPassword(reuse, url, "synthetic-E2E-reuse-2026-new");
    await expect(reuse.getByRole("alert")).toContainText("링크가 만료되었거나 이미 사용되었습니다.");
    await expect(reuse.getByRole("alert")).toContainText("관리자에게 새 링크를 요청하세요.");
  } finally {
    const member = (await apiCall(page, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
    const link = (await apiCall(page, "POST", `/users/${member.id}/password-reset-link`, {})).json.data;
    const done = await apiCall(page, "POST", "/auth/password-reset/complete", { uid: link.uid, token: link.token, new_password: E2E_MEMBER.password });
    expect(done.status).toBe(204);
  }
});

test("링크가 없거나 새 암호 확인이 다르면 서버에 보내지 않고 알린다", async ({ page }) => {
  await page.goto("/#/reset-password");
  await expect(page.getByRole("alert")).toHaveText("링크가 올바르지 않습니다.");

  await page.goto("/#/reset-password?uid=x&token=y");
  await page.getByLabel("새 암호", { exact: true }).fill("synthetic-E2E-one-2026");
  await page.getByLabel("새 암호 확인").fill("synthetic-E2E-two-2026");
  await page.getByRole("button", { name: "암호 설정" }).click();
  await expect(page.getByRole("alert")).toHaveText("새 암호와 확인 값이 다릅니다.");
});
