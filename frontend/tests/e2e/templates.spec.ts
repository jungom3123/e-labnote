import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs, openScreen } from "./helpers";

test("템플릿을 만들고 개정한 뒤 사용 중지한다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "실험·원료");
  await openScreen(page, "템플릿");
  await expect(page.getByRole("heading", { name: "템플릿", exact: true, level: 1 })).toBeVisible();

  // A-126: 보고서 템플릿·측정 항목·측정 템플릿 세 구역, 주요 버튼은 보고서 템플릿 만들기 하나
  for (const name of ["보고서 템플릿", "측정 항목", "측정 템플릿"]) {
    await expect(page.getByRole("region", { name, exact: true }).getByRole("heading", { name: new RegExp(`^${name}( 정보)?$`), level: 2 })).toBeVisible();
  }

  await expect(page.locator("main button.primary:visible")).toHaveText(["보고서 템플릿 만들기"]);
  await expect(page.getByLabel("자료 묶음")).toHaveCount(0);
  await page.getByLabel("새 보고서 템플릿 이름").fill("합성 기록");
  await page.getByRole("button", { name: "보고서 템플릿 만들기" }).click();

  const list = page.getByRole("list", { name: "보고서 템플릿 목록" });
  await expect(list).toContainText("합성 기록 · 버전 없음");

  let posts = 0;
  page.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith("/versions")) posts++; });

  for (const [i, text] of ["목적:", "목적과 결과:"].entries()) {
    await list.getByRole("button", { name: "새 버전" }).click();
    await page.getByLabel("기본 본문").fill(text);
    await page.getByRole("button", { name: "입력 항목 추가" }).click();
    await page.getByLabel("항목 1 이름").fill("반응 온도");
    await page.getByLabel("항목 1 형식").selectOption("number");
    await page.getByRole("button", { name: "버전 저장" }).dblclick(); // 더블클릭에도 새 버전은 하나(LoadingButton이 Promise를 받아 잠근다)
    await expect(list).toContainText(`합성 기록 · 버전 ${i + 1}`);
  }

  await expect(list).toContainText("합성 기록 · 버전 2");
  expect(posts).toBe(2);

  await list.getByRole("button", { name: "기본으로 지정" }).click();
  await expect(list).toContainText("· 기본");
  await list.getByRole("button", { name: "사용 중지" }).click();
  await expect(list).toContainText("· 사용 중지");
  await expect(list.getByRole("button", { name: "새 버전" })).toHaveCount(0);
});
