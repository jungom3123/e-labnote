import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs } from "./helpers";

test("템플릿을 만들고 개정한 뒤 사용 중지한다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await page.getByRole("link", { name: "자료실" }).click();
  await page.getByLabel("묶음 이름").fill("양식");
  await page.getByRole("button", { name: "개인 자료 묶음 만들기" }).click();

  await expect(page.getByLabel("자료 묶음 선택")).toContainText("양식");
  await page.getByRole("link", { name: "템플릿" }).click();
  await expect(page.getByRole("heading", { name: "템플릿 관리" })).toBeVisible();
  await page.getByLabel("자료 묶음").selectOption({ label: "양식" });
  await page.getByLabel("새 템플릿 이름").fill("합성 기록");
  await page.getByRole("button", { name: "템플릿 만들기" }).click();

  const list = page.getByRole("list", { name: "템플릿 목록" });
  await expect(list).toContainText("합성 기록 · 버전 없음");

  for (const [i, text] of ["목적:", "목적과 결과:"].entries()) {
    await list.getByRole("button", { name: "새 버전" }).click();
    await page.getByLabel("기본 본문").fill(text);
    await page.getByRole("button", { name: "입력 항목 추가" }).click();
    await page.getByLabel("항목 1 이름").fill("반응 온도");
    await page.getByLabel("항목 1 형식").selectOption("number");
    await page.getByRole("button", { name: "버전 저장" }).click();
    await expect(list).toContainText(`합성 기록 · 버전 ${i + 1}`);
  }

  await expect(list).toContainText("합성 기록 · 버전 2");

  await list.getByRole("button", { name: "기본으로 지정" }).click();
  await expect(list).toContainText("· 기본");
  await list.getByRole("button", { name: "사용 중지" }).click();
  await expect(list).toContainText("· 사용 중지");
  await expect(list.getByRole("button", { name: "새 버전" })).toHaveCount(0);
});
