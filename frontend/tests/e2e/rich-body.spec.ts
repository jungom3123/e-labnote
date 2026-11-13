import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs, newReport } from "./helpers";

// T23 / AT-073: 제목·목록·아래/위첨자·표가 저장·다시 열기 후에도 유지된다.
test("본문에 제목·첨자·목록·표를 넣고 저장하면 다시 열어도 유지된다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const card = await newReport(page);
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
  const again = page.getByRole("article");
  const view = again.getByRole("textbox", { name: "본문" });
  await expect(view.locator("h2")).toHaveText("점도 측정");
  await expect(view.locator("sub")).toHaveText("2");
  await expect(view.locator("ul li")).toHaveText("LFP 건조");
  await expect(view.locator("table th").first()).toHaveText("구분");
  await expect(view.locator("table th").nth(1)).toHaveText("NMP");
});

// T37: 붙여넣은 표의 이상한 병합 값(0·소수·너무 큰 값·빈 값)은 1..100 정수로 바로잡혀 저장이 거부되지 않는다
test("붙여넣은 표의 colspan·rowspan이 범위를 벗어나면 바로잡고 저장된다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const card = await newReport(page);
  const body = card.getByRole("textbox", { name: "본문" });

  await body.click();
  await body.evaluate((el) => {
    const data = new DataTransfer();

    data.setData("text/html", '<table><tr><td colspan="0" rowspan="2.5">a</td><td colspan="x">c</td></tr><tr><td colwidth="0,x">d</td></tr><tr><td colspan="150" rowspan="">b</td></tr></table>');
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(body.locator('td[colspan="100"]')).toHaveCount(1);
  await expect(body.locator('td[rowspan="2"]')).toHaveCount(1);
  await expect(body.locator('td[colspan="0"], td[colspan="150"]')).toHaveCount(0);

  await card.getByRole("button", { name: "저장" }).click();
  await expect(card.getByRole("status")).toHaveText("서버 저장 완료");
});
