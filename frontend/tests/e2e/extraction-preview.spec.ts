import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, loginAs, newReport, openScreen } from "./helpers";

// T17 / AT-065: 첨부 추출 결과를 위치와 함께 보고, 확인한 줄만 본문에 넣는다.
test("첨부 텍스트의 추출 결과를 확인하고 고른 줄만 출처와 함께 본문에 넣는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "실험·원료");
  await page.getByLabel("묶음 이름").fill("추출함");
  await page.getByRole("button", { name: "개인 자료 묶음 만들기" }).click();
  await page.getByLabel("자료 묶음 선택").selectOption({ label: "[개인] 추출함" });
  const panel = page.getByRole("region", { name: "원본 파일" });
  await panel.getByLabel(/파일 올리기/).setInputFiles({ name: "점도.txt", mimeType: "text/plain", buffer: Buffer.from("점도 1200 cP\n온도 25 C\n비고 없음") });
  await expect(panel).toContainText("점도.txt (v1) · 검사 통과 · 추출 완료", { timeout: 15000 });

  const collections = (await apiCall(page, "GET", "/collections")).json.data;
  const coll = collections.find((c: { name: string }) => c.name === "추출함");
  const asset = (await apiCall(page, "GET", `/assets?collection_id=${coll.id}`)).json.data[0];
  const card = await newReport(page);
  await expect(card.getByRole("status")).toBeVisible();
  const noteId = new URL(page.url()).hash.slice("#/reports/".length);
  expect((await apiCall(page, "POST", `/notes/${noteId}/attachments`, { asset_version_id: asset.version_id })).status).toBe(200);

  await page.reload();
  const again = page.getByRole("article");
  await again.getByRole("region", { name: "첨부" }).getByRole("button", { name: "추출 결과 확인" }).click();
  const dialog = page.getByRole("dialog", { name: "추출 결과 확인" });
  await expect(dialog).toContainText("1줄");
  await dialog.getByRole("checkbox", { name: /점도 1200 cP/ }).check();
  await dialog.getByRole("checkbox", { name: /온도 25 C/ }).check();
  await expect(dialog.getByRole("button", { name: "본문에 넣기" })).toBeDisabled(); // 확인 전에는 넣을 수 없다
  await dialog.getByRole("checkbox", { name: "고른 부분을 원문과 비교해 확인했습니다" }).check();
  await dialog.getByRole("button", { name: "본문에 넣기" }).click();
  await expect(dialog).toHaveCount(0);

  const body = again.getByRole("textbox", { name: "본문" });
  await expect(body).toContainText("점도 1200 cP");
  await expect(body).toContainText("출처: 점도.txt v1 · 1줄, 2줄");
  await expect(body).not.toContainText("비고 없음");
});
