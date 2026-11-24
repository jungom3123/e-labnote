import { expect, type Page, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, newReport } from "./helpers";

/** 편집기에 글자를 붙여 넣는다(시스템 클립보드 권한 없이 paste 이벤트를 보낸다). */
async function paste(page: Page, text: string) {
  await page.getByRole("textbox", { name: "본문" }).click();
  await page.evaluate((t) => {
    const data = new DataTransfer();

    data.setData("text/plain", t);
    document.activeElement?.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

// AT-248·AT-249(화면) — T53-a 링크 멘션(FR-035, A-218, D-89)
test("앱 주소를 붙여 넣으면 아이콘·제목 칩이 되고, 제목을 바꾸면 칩도 바뀌며, 다른 사이트 주소는 글자로 남는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "MNE1", name: "멘션 화면" })).json.data.id;

  expect((await apiCall(page, "POST", "/tickets", { project_id: pid, title: "경도 재측정" })).status).toBe(201);
  const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-06-01", title: "상도 경도 시험" })).json.data;
  const v = (await apiCall(page, "GET", `/experiments/${exp.id}`)).json.data.row_version;

  expect((await apiCall(page, "POST", `/experiments/${exp.id}/submit`, { expected_row_version: v })).status).toBe(200);

  const card = await newReport(page);
  const body = card.getByRole("textbox", { name: "본문" });
  const origin = new URL(page.url()).origin;

  await paste(page, `${origin}/#/tickets/MNE1-1`);
  const chip = body.locator("a.mention", { hasText: "MNE1-1 경도 재측정" });

  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute("href", "#/tickets/MNE1-1");
  await expect(chip.locator("svg")).toHaveCount(1); // 페이지 아이콘

  await paste(page, `#/experiments/${exp.id}`);
  await expect(body.locator("a.mention", { hasText: "상도 경도 시험" })).toBeVisible();

  await paste(page, "https://example.com/#/tickets/X-1");
  await expect(body).toContainText("https://example.com/#/tickets/X-1");
  await expect(body.locator("a.mention")).toHaveCount(2);

  // 저장된 본문에는 ID가 들어가고, 대상 제목을 바꾸면 다시 연 칩이 지금 제목을 보인다(A-218)
  await expect(card.getByText(/저장됨|서버 저장 완료/)).toBeVisible();
  const t = (await apiCall(page, "GET", "/tickets/MNE1-1")).json.data;

  expect((await apiCall(page, "PATCH", "/tickets/MNE1-1", { title: "경도 다시 재기", expected_row_version: t.row_version })).status).toBe(200);
  await page.reload();
  await expect(page.getByRole("textbox", { name: "본문" }).locator("a.mention", { hasText: "MNE1-1 경도 다시 재기" })).toBeVisible();
});

test("배합 주소 복사 버튼의 주소를 열면 그 배합표에서 그 행이 보인다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "MNE2", name: "배합 멘션" })).json.data.id;
  const t = (await apiCall(page, "POST", `/projects/${pid}/formulation-tables`, { name: "상도", role: "상도", code: "U" })).json.data.id;

  expect((await apiCall(page, "PUT", `/formulation-tables/${t}/unit`, { unit: "g" })).status).toBe(200);
  const row = (await apiCall(page, "POST", `/formulation-tables/${t}/rows`, {})).json.data;

  await page.goto(`/#/formulations/${row.formulation_id}`);
  const picked = page.getByRole("table", { name: "배합표" }).locator("tr.picked");

  await expect(picked.getByRole("rowheader")).toHaveText(row.code);
  await expect(page.getByRole("button", { name: `${row.code} 주소 복사` })).toBeVisible();
});
