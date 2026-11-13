import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, decideVia, loginAs, newReport, setRoles, submitVia } from "./helpers";

// T37 / AT-148: 보고서 본문 표 서식·병합을 키보드만으로(A-106)
test("본문 표의 칸 범위를 키보드로 골라 서식을 주고 병합·되돌리기·병합 풀기·서식 지우기를 한다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const card = await newReport(page);
  const body = card.getByRole("textbox", { name: "본문" });
  const tools = card.getByRole("toolbar", { name: "본문 서식" });

  await body.click();
  await tools.getByRole("button", { name: "표 삽입" }).click(); // 3x3, 첫 줄 머리글. 커서는 머리글 첫 칸
  await page.keyboard.press("Tab"); // 머리글 둘째 칸
  await page.keyboard.press("Tab"); // 머리글 셋째 칸
  await page.keyboard.press("Tab"); // 본문 첫 줄 첫 칸
  await page.keyboard.type("10.7");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab"); // 본문 둘째 줄 첫 칸
  await page.keyboard.type("11.2");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Home");

  // 같은 열 두 칸 선택(Shift+↓) → 선택 윤곽
  await page.keyboard.press("Shift+ArrowDown");
  await expect(body.locator("td.selectedCell")).toHaveCount(2);

  // Alt+F10 → 도구 모음. 배경색을 고르면 포커스가 편집기로 돌아가고 두 칸에 적용된다
  await page.keyboard.press("Alt+F10");
  await expect(tools.getByRole("button").first()).toBeFocused();
  await tools.getByLabel("배경색").selectOption({ label: "노랑" });
  await expect(body.locator('td[data-bg="yellow"]')).toHaveCount(2);
  await expect(body).toBeFocused();
  await expect(body.locator("td.selectedCell")).toHaveCount(2);

  await page.keyboard.press("Alt+F10");
  await tools.getByLabel("테두리 굵기").selectOption({ label: "굵게" });
  await page.keyboard.press("Alt+F10");
  await tools.getByLabel("테두리 색").selectOption({ label: "빨강" });
  await page.keyboard.press("Alt+F10");
  await tools.getByLabel("글자 크기").selectOption({ label: "크게" });
  await expect(body.locator('td[data-bw="2"][data-bc="red"][data-size="L"]')).toHaveCount(2);

  // 병합: 위 칸 값만 남고 알림
  await page.keyboard.press("Alt+F10");
  await page.keyboard.press("Escape");
  await expect(body).toBeFocused();
  await tools.getByRole("button", { name: "셀 병합" }).click();
  await expect(body.locator('td[rowspan="2"]')).toHaveCount(1);
  await expect(body.locator('td[rowspan="2"]')).toHaveText("10.7");
  await expect(body).not.toContainText("11.2");
  await expect(tools.getByRole("status")).toHaveText("왼쪽 위 칸의 값만 남겼습니다. 되돌리려면 Ctrl+Z.");

  // Ctrl+Z 한 번에 병합 전으로
  await page.keyboard.press("Control+z");
  await expect(body.locator("td[rowspan]")).toHaveCount(0);
  await expect(body).toContainText("11.2");
  await expect(body.locator('td[data-bg="yellow"]')).toHaveCount(2);

  // 다시 병합 → 저장 → 새로 고침해도 유지
  await tools.getByRole("button", { name: "셀 병합" }).click();
  await expect(body.locator('td[rowspan="2"][data-bg="yellow"]')).toHaveCount(1);
  await card.getByRole("button", { name: "저장" }).click();
  await expect(card.locator(".badge[role=status]")).toHaveText("서버 저장 완료");
  await page.reload();
  const again = page.getByRole("article").getByRole("textbox", { name: "본문" });

  await expect(again.locator('td[rowspan="2"][data-bg="yellow"][data-bc="red"]')).toHaveText("10.7");

  // 병합 풀기: 두 칸(둘 다 노랑) → 서식 지우기
  await again.locator('td[rowspan="2"]').click();
  const tools2 = page.getByRole("article").getByRole("toolbar", { name: "본문 서식" });

  await tools2.getByRole("button", { name: "병합 풀기" }).click();
  await expect(again.locator("td[rowspan]")).toHaveCount(0);
  await expect(again.locator('td[data-bg="yellow"]')).toHaveCount(2);
  await tools2.getByRole("button", { name: "서식 지우기" }).click();
  await expect(again.locator("[data-bg]")).toHaveCount(1); // 한 칸은 지워지고(커서 칸) 한 칸은 남는다
});

// T37 / AT-147: 읽기 화면(개정본 이력)이 병합·서식을 그린다
test("제출한 개정본의 표가 병합과 서식 토큰대로 그려진다", async ({ browser }) => {
  const writer = await (await browser.newContext()).newPage();
  await loginAs(writer, E2E_USER);
  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);
  await setRoles(writer, E2E_MEMBER.login, { approver: true });

  const m = (await apiCall(writer, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  const created = (await apiCall(writer, "POST", "/notes", { work_date: "2026-05-01" })).json.data;

  const cell = (type: string, text: string, attrs: Record<string, string | number> = {}) => ({
    type, attrs: { colspan: 1, rowspan: 1, colwidth: null, ...attrs }, content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  });

  const body = { type: "doc", content: [{ type: "table", content: [
    { type: "tableRow", content: [cell("tableHeader", "A", { colspan: 2, bg: "blue" }), cell("tableHeader", "C")] },
    { type: "tableRow", content: [cell("tableCell", "x", { rowspan: 2, bg: "yellow", bw: 3, bc: "red", size: "XL" }), cell("tableCell", "y"), cell("tableCell", "z")] },
    { type: "tableRow", content: [cell("tableCell", "p"), cell("tableCell", "q")] },
  ] }] };

  const saved = await apiCall(writer, "PATCH", `/notes/${created.note_id}/draft`, { __ifMatch: created.etag, title: "표 서식", result_summary: "x", no_experiments: true, body_json: body });

  expect(saved.status).toBe(200);
  await submitVia(writer, created.note_id, saved.json.data.draft_version, m.id);
  await decideVia(member, created.draft.display_number, "APPROVE");
  const revId = (await apiCall(writer, "GET", `/notes/${created.note_id}/revisions`)).json.data[0].id;

  await writer.goto(`/#/notes/${created.note_id}/revisions/${revId}`);
  const view = writer.getByRole("region", { name: "선택한 개정본" });

  await expect(view.locator('th[colspan="2"][data-bg="blue"]')).toHaveText("A");
  await expect(view.locator('td[rowspan="2"][data-bg="yellow"][data-bw="3"][data-bc="red"][data-size="XL"]')).toHaveText("x");
  await expect(view.locator("td[data-bg]")).toHaveCount(1);
});
