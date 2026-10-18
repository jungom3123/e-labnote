import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs } from "./helpers";

test("원본을 올리면 검사·추출 후 내려받을 수 있고 위장 파일은 격리된다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await page.getByRole("link", { name: "자료실" }).click();
  await page.getByLabel("묶음 이름").fill("원본함");
  await page.getByRole("button", { name: "개인 자료 묶음 만들기" }).click();
  await page.getByLabel("자료 묶음 선택").selectOption({ label: "[개인] 원본함" });

  const panel = page.getByRole("region", { name: "원본 파일" });
  const input = panel.getByLabel(/파일 올리기/);
  await input.setInputFiles({ name: "측정.txt", mimeType: "text/plain", buffer: Buffer.from("경도 80 Shore D") });
  await expect(panel).toContainText("측정.txt (v1) · 검사 통과 · 추출 완료", { timeout: 15000 });

  const download = page.waitForEvent("download");
  await panel.getByRole("link", { name: "원본 내려받기" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("측정.txt");

  await input.setInputFiles({ name: "위장.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") });
  await expect(panel).toContainText("위장.pdf (v1) · 격리됨", { timeout: 15000 });
  await expect(panel.getByRole("listitem").filter({ hasText: "위장.pdf" }).getByRole("link")).toHaveCount(0);

  await input.setInputFiles({ name: "run.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") });
  await expect(panel.getByRole("alert")).toContainText("허용되지 않는 파일 형식");
});
