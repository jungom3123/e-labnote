import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, loginAs } from "./helpers";

// T23 / AT-073: 제목·목록·아래/위첨자·표가 저장·다시 열기 후에도 유지된다.
test("본문에 제목·첨자·목록·표를 넣고 저장하면 다시 열어도 유지된다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await apiCall(page, "POST", "/projects", { code: "RICH-1", name: "본문 서식" });
  await page.goto("/#/daily");
  await page.getByLabel("업무일").fill("2026-09-01");
  await page.getByRole("button", { name: "노트 추가" }).click();
  await page.getByRole("article", { name: "새 노트" }).getByLabel("프로젝트").selectOption({ label: "RICH-1 · 본문 서식" });
  const card = page.getByRole("article", { name: /RICH-1-0001/ });
  const body = card.getByRole("textbox", { name: "본문" });
  const tools = card.getByRole("toolbar", { name: "본문 서식" });

  await body.click();
  await tools.getByRole("button", { name: "소제목" }).click();
  await page.keyboard.type("점도 측정");
  await page.keyboard.press("Enter");
  await page.keyboard.type("H");
  await tools.getByRole("button", { name: "아래첨자" }).click();
  await page.keyboard.type("2");
  await tools.getByRole("button", { name: "아래첨자" }).click();
  await page.keyboard.type("O 사용");
  await page.keyboard.press("Enter");
  await tools.getByRole("button", { name: "글머리 목록" }).click();
  await page.keyboard.type("LFP 건조");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await tools.getByRole("button", { name: "표 삽입" }).click();
  await page.keyboard.type("구분");
  await page.keyboard.press("Tab");
  await page.keyboard.type("NMP");
  await expect(tools.getByRole("button", { name: "행 추가" })).toBeVisible();

  await card.getByRole("button", { name: "저장" }).click();
  await expect(card.getByRole("status")).toHaveText("서버 저장 완료");

  await page.reload();
  await page.getByLabel("업무일").fill("2026-09-01");
  const again = page.getByRole("article", { name: /RICH-1-0001/ });
  const view = again.getByRole("textbox", { name: "본문" });
  await expect(view.locator("h2")).toHaveText("점도 측정");
  await expect(view.locator("sub")).toHaveText("2");
  await expect(view.locator("ul li")).toHaveText("LFP 건조");
  await expect(view.locator("table th").first()).toHaveText("구분");
  await expect(view.locator("table th").nth(1)).toHaveText("NMP");
});
