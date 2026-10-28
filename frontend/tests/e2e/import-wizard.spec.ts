import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, loginAs } from "./helpers";

const PASTE = [
  "일시\t구분\tNMP\tLFP\t5% PVA\t분산제 종류",
  "-\tF 1\t3.804\t16.449\t\tMPC-800",
  "2026-03-20\tF 5\t3.804\t16.449 (건조 30분)\t\tDispers 655",
].join("\n");

// T16 / AT-071·AT-072·AT-057: 붙여넣기 이관 → 행 (+) → 노트에 행·열 선택 삽입
test("기존 배합 표를 붙여넣어 이관하고, 행을 추가한 뒤, 고른 행·열만 노트 표로 불러온다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await apiCall(page, "POST", "/projects", { code: "TBL-1", name: "배합표", formulation_format: "F" });

  await page.getByRole("link", { name: "배합표" }).click();
  await page.getByLabel("프로젝트").selectOption({ label: "TBL-1 · 배합표" });
  await page.getByText("기존 시트 붙여넣기(이관)").click();
  await page.getByLabel("붙여넣을 표").fill(PASTE);
  await page.getByRole("group", { name: "붙여넣기 단위" }).getByRole("button", { name: "g" }).click();
  await page.getByRole("button", { name: "미리보기" }).click();
  const preview = page.getByRole("region", { name: "붙여넣기 미리보기" });
  await expect(preview.getByLabel("배합번호 열")).toHaveValue("1"); // 날짜 열이 맨 앞이어도 번호 열을 찾는다
  await expect(preview).toContainText("LFP: 건조 30분");
  await expect(preview).toContainText("오류 행 0개");
  await preview.getByRole("button", { name: "등록" }).click();
  await expect(page.locator("main").getByRole("status")).toContainText("2개 행을 등록했습니다");

  const grid = page.getByRole("table", { name: "배합표" });
  await expect(grid.getByLabel("F 1 5% PVA")).toHaveValue("0");
  await expect(grid.getByLabel("F 5 비고")).toHaveValue("LFP: 건조 30분");

  await page.getByRole("button", { name: "행 (+)" }).click();
  await expect(grid.getByRole("rowheader", { name: "F6" })).toBeVisible();
  await grid.getByLabel("F6 NMP").fill("4.1");
  await grid.getByRole("row", { name: /F6/ }).getByRole("button", { name: "저장" }).click();
  await expect(page.locator("main").getByRole("status")).toContainText("F6 저장했습니다");

  // 노트에 불러오기
  await page.getByRole("link", { name: "하루 작성" }).click();
  await page.getByLabel("업무일").fill("2026-09-10");
  await page.getByRole("button", { name: "노트 추가" }).click();
  await page.getByRole("article", { name: "새 노트" }).getByLabel("프로젝트").selectOption({ label: "TBL-1 · 배합표" });
  const card = page.getByRole("article", { name: /TBL-1-0001/ });
  await card.getByRole("button", { name: "배합표에서 불러오기" }).click();
  const dialog = page.getByRole("dialog", { name: "배합표에서 불러오기" });
  await dialog.getByRole("checkbox", { name: /F 5/ }).check();
  await dialog.getByRole("checkbox", { name: /F6/ }).check();
  await dialog.getByRole("checkbox", { name: "NMP" }).check();
  await expect(dialog).toContainText("행 2개 × 열 1개");
  await dialog.getByRole("button", { name: "불러오기" }).click();
  await expect(dialog).toHaveCount(0);

  const body = card.getByRole("textbox", { name: "본문" });
  await expect(body.locator("table tr")).toHaveCount(3);
  await expect(body.locator("table th").nth(1)).toHaveText("NMP (g)");
  await expect(body.locator("table tr").nth(2)).toContainText("F6");
  await expect(body.locator("table")).not.toContainText("LFP");
});
