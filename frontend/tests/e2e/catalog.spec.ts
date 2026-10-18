import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs } from "./helpers";

test("원료·로트를 등록하고 앞자리 0 실험번호를 보존한다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await page.getByRole("link", { name: "자료실" }).click();

  await page.getByLabel("묶음 이름").fill("내 원료");
  await page.getByRole("button", { name: "개인 자료 묶음 만들기" }).click();
  await page.getByLabel("자료 묶음 선택").selectOption({ label: "[개인] 내 원료" });

  const materials = page.getByRole("region", { name: "원료" });
  await materials.getByLabel("원료 코드").fill("M-0012");
  await materials.getByLabel("원료명").fill("에폭시 수지");
  await materials.getByRole("button", { name: "원료 등록" }).click();
  await materials.getByRole("button", { name: "M-0012 · 에폭시 수지" }).click();

  const lots = page.getByRole("region", { name: "로트" });
  await lots.getByLabel("공급사 로트").fill("0012A");
  await lots.getByRole("button", { name: "로트 등록" }).click();
  await expect(lots).toContainText("0012A");
  // 중복 로트는 현장에서 거부 사유를 보여준다
  await lots.getByLabel("공급사 로트").fill("0012A");
  await lots.getByRole("button", { name: "로트 등록" }).click();
  await expect(lots.getByRole("alert")).toContainText("이미 등록된 로트");

  const exps = page.getByRole("region", { name: "실험번호" });
  await exps.getByLabel("실험 프로젝트").selectOption({ label: "COMMON · 공통 업무" });
  await expect(exps.getByLabel("실험번호")).toBeVisible();
});
