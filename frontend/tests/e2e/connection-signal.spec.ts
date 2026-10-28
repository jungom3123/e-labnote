import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs } from "./helpers";

// 헤더 우측 연결 신호: 정상은 초록 '연결됨', 서버 응답이 없으면 빨강 '연결 끊김', 점검 중이면 노랑 '점검 중'.
test("헤더 연결 신호가 서버 상태를 따라 바뀐다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const signal = page.getByRole("status", { name: /서버 연결/ });
  await expect(signal).toHaveText("연결됨");

  await page.route("**/api/v1/health", (r) => r.abort());
  await page.evaluate(() => dispatchEvent(new Event("focus")));
  await expect(signal).toHaveText("연결 끊김");

  await page.unroute("**/api/v1/health");
  await page.route("**/api/v1/health", (r) => r.fulfill({ json: { data: { maintenance: true } } }));
  await page.evaluate(() => dispatchEvent(new Event("focus")));
  await expect(signal).toHaveText("점검 중");
});
