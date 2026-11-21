import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs, openScreen } from "./helpers";

test("원본을 올리면 검사·추출 후 내려받을 수 있고 위장 파일은 격리된다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "실험·원료");

  const panel = page.getByRole("region", { name: "원본 파일" });
  const input = panel.getByLabel(/파일 올리기/);
  await input.setInputFiles({ name: "측정.txt", mimeType: "text/plain", buffer: Buffer.from("경도 80 Shore D") });
  await expect(panel.getByRole("row", { name: /측정\.txt\s+v1\s+검사 통과\s+추출 완료/ })).toBeVisible({ timeout: 15000 });

  const download = page.waitForEvent("download");
  await panel.getByRole("link", { name: "원본 내려받기" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("측정.txt");

  await input.setInputFiles({ name: "위장.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") });
  await expect(panel.getByRole("row", { name: /위장\.pdf\s+v1\s+격리됨/ })).toBeVisible({ timeout: 15000 });
  await expect(panel.getByRole("row").filter({ hasText: "위장.pdf" }).getByRole("link")).toHaveCount(0);

  await input.setInputFiles({ name: "run.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") });
  await expect(page.getByRole("alert")).toContainText("허용되지 않는 파일 형식"); // 입력칸에 묶인 오류가 아니라 배너(T39)
});
