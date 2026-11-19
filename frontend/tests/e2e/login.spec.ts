import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";

test("잘못된 암호는 거부하고 계정 존재 여부를 드러내지 않는다", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("로그인 아이디").fill(E2E_USER.login);
  await page.getByLabel("암호").fill("wrong-password");
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page.getByRole("alert")).toHaveText("로그인 정보를 확인하세요.");
});

test("로그인 후 로그아웃하면 세션이 남지 않는다", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("로그인 아이디").fill(E2E_USER.login);
  await page.getByLabel("암호").fill(E2E_USER.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page.getByText(`${E2E_USER.display}님`)).toBeVisible();

  // 새로고침해도 서버 세션으로 로그인 상태 유지
  await page.reload();
  await expect(page.getByText(`${E2E_USER.display}님`)).toBeVisible();

  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(page.getByLabel("로그인 아이디")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("로그인 아이디")).toBeVisible();
});

test("암호를 잊었어요 요청은 계정 존재와 무관하게 같은 안내를 보여준다", async ({ page }) => {
  for (const login of [E2E_MEMBER.login, "no-such-user"]) {
    await page.goto("/");
    await page.getByRole("button", { name: "암호를 잊었어요" }).click();
    await expect(page.getByRole("heading", { name: "암호 재설정 요청" })).toBeVisible();
    await expect(page.getByLabel("암호", { exact: true })).toHaveCount(0);
    await page.getByLabel("로그인 아이디").fill(login);
    await page.getByRole("button", { name: "재설정 요청" }).click();
    await expect(page.getByRole("status").filter({ hasText: "요청을 보냈습니다" })).toHaveText("요청을 보냈습니다. 관리자가 재설정 링크를 전달할 때까지 기다리세요.");
  }

  await page.getByRole("button", { name: "로그인으로 돌아가기" }).click();
  await expect(page.getByLabel("암호", { exact: true })).toBeVisible();
});

test("한글 화면은 앱이 제공하는 Pretendard 서체로 그린다", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "케미존 전자연구노트" })).toBeVisible();

  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;

    return [...document.fonts].some((f) => f.family.includes("Pretendard") && f.status === "loaded");
  });

  expect(loaded).toBe(true);
});
