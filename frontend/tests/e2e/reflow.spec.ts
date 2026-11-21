import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs } from "./helpers";

// 좁은 화면(320px)과 200% 확대(640px × zoom 2)에서 페이지 전체가 가로로 넘치지 않는다. 넓은 표는 표 자체가 스크롤한다.
const ROUTES = ["#/", "#/daily", "#/search", "#/reviews", "#/notifications", "#/projects", "#/formulations", "#/analytics", "#/catalog", "#/templates", "#/permissions", "#/audit", "#/operations", "#/overview"];

for (const { name, width, zoom } of [
  { name: "320px", width: 320, zoom: 1 },
  { name: "200%", width: 640, zoom: 2 },
]) {
  test(`${name}에서 주요 화면이 가로로 넘치지 않는다`, async ({ page }) => {
    await loginAs(page, E2E_USER);
    await page.setViewportSize({ width, height: 900 });

    for (const route of ROUTES) {
      await page.goto(`/${route}`);
      await page.getByRole("button", { name: "로그아웃" }).waitFor();
      await page.waitForTimeout(300);

      const overflow = await page.evaluate((z) => {
        document.documentElement.style.zoom = String(z);
        const d = document.documentElement;

        return d.scrollWidth - d.clientWidth;
      }, zoom);

      expect(overflow, `${route} @ ${name}`).toBeLessThanOrEqual(1);
    }
  });
}
