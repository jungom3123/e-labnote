import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, newReport, openScreen } from "./helpers";

const PASTE = [
  "일시\t구분\tNMP\tLFP\t5% PVA\t분산제 종류",
  "-\tF 1\t3.804\t16.449\t\tMPC-800",
  "2026-03-20\tF 5\t3.804\t16.449 (건조 30분)\t\tDispers 655",
].join("\n");

// T16 / AT-071·AT-072·AT-057: 붙여넣기 이관 → 행 추가 → 노트에 행·열 선택 삽입
test("기존 배합 표를 붙여넣어 이관하고, 행을 추가한 뒤, 고른 행·열만 노트 표로 불러온다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await createProject(page, { code: "TBL1", name: "배합표", formulation_format: "F" });
  const pid = (await apiCall(page, "GET", "/projects")).json.data.find((p: { code: string }) => p.code === "TBL1").id;
  // 표가 없는 프로젝트는 먼저 표 약어를 정해 배합표를 만든다(A-65)
  expect((await apiCall(page, "POST", `/projects/${pid}/formulation-tables`, { name: "배합", code: "A" })).status).toBe(201);

  await openScreen(page, "배합표");
  await page.getByRole("combobox", { name: /^프로젝트/ }).selectOption({ label: "TBL1 · 배합표" });
  await page.getByLabel("붙여넣을 표").fill(PASTE);
  await page.getByRole("group", { name: "단위", exact: true }).getByRole("button", { name: "g", exact: true }).click(); // 표 단위는 한 번만 고르고 붙여넣기에서 다시 묻지 않는다
  await page.getByRole("button", { name: "미리보기" }).click();
  const preview = page.getByRole("region", { name: "붙여넣기 미리보기" });
  await expect(preview.getByLabel("배합번호 열")).toHaveValue("1"); // 날짜 열이 맨 앞이어도 번호 열을 찾는다
  await expect(preview).toContainText("LFP: 건조 30분");
  await expect(preview).toContainText("오류 행 0개");
  await preview.getByRole("button", { name: "등록" }).click();
  await expect(page.locator("main").getByRole("status")).toContainText("2개 행을 등록했어요");

  const grid = page.getByRole("table", { name: "배합표" });
  await expect(grid.getByLabel("F 1 5% PVA")).toHaveValue("0");
  await expect(grid.getByLabel("F 5 비고")).toHaveValue("LFP: 건조 30분");

  await page.getByRole("button", { name: "행 추가" }).click();
  await page.getByRole("button", { name: "저장", exact: true }).click(); // 값이 빈 새 행은 번호만 있는 행이 된다
  await expect(grid.getByRole("rowheader", { name: "TBL1-A-001" })).toBeVisible();
  await grid.getByRole("button", { name: "TBL1-A-001 수정" }).click();
  await grid.getByLabel("TBL1-A-001 NMP").fill("4.1");
  await grid.getByRole("button", { name: "TBL1-A-001 저장" }).click();
  await expect(page.locator("main").getByRole("status")).toContainText("TBL1-A-001 저장했어요");

  // 노트에 불러오기
  const card = await newReport(page);
  await card.getByRole("button", { name: "배합표 불러오기" }).click();
  const dialog = page.getByRole("dialog", { name: "배합표에서 불러오기" });
  const next = dialog.getByRole("button", { name: "다음" });
  await expect(dialog.getByRole("heading", { name: "배합표 찾기" })).toBeVisible();
  await dialog.getByLabel("배합표 프로젝트").selectOption({ label: "TBL1 · 배합표" }); // 보고서는 프로젝트가 없어 창에서 고른다
  await next.click();
  await expect(dialog.getByRole("heading", { name: "배합(행)" })).toBeVisible();
  await expect(next).toBeDisabled(); // 행을 하나도 안 골랐다
  await dialog.getByRole("checkbox", { name: /F 5/ }).check();
  await dialog.getByRole("checkbox", { name: /TBL1-A-001/ }).check();
  await next.click();
  await expect(dialog.getByRole("heading", { name: "항목(열)" })).toBeVisible();
  await expect(next).toBeDisabled();
  await dialog.getByRole("checkbox", { name: "NMP" }).check();
  await next.click();
  await expect(dialog.getByRole("heading", { name: "확인" })).toBeVisible();
  await expect(dialog).toContainText("행 2개 × 열 1개");
  await dialog.getByRole("button", { name: "이전" }).click();
  await expect(dialog.getByRole("checkbox", { name: "NMP" })).toBeChecked();
  await next.click();
  await dialog.getByRole("button", { name: "불러오기" }).click();
  await expect(dialog).toHaveCount(0);

  const body = card.getByRole("textbox", { name: "본문" });
  await expect(body.locator("table tr")).toHaveCount(3);
  await expect(body.locator("table th").nth(1)).toHaveText("NMP (g)");
  await expect(body.locator("table tr").nth(2)).toContainText("TBL1-A-001");
  await expect(body.locator("table")).not.toContainText("LFP");
});
