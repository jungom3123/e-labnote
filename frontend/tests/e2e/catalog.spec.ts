import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs, openScreen } from "./helpers";

test("원료·로트를 등록한다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "실험·원료");

  // T36(A-89): 자료 묶음 선택·만들기와 묶음 배합 등록은 없다
  await expect(page.getByLabel("자료 묶음 선택")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "배합 등록" })).toHaveCount(0);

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
});
