import { expect, type Locator, type Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, decideVia, loginAs, newReport, setRoles, submitVia } from "./helpers";

const rowVersion = async (page: Page, id: string): Promise<number> => (await apiCall(page, "GET", `/experiments/${id}`)).json.data.row_version;

/** 제출한 실험 하나(차시 2 × 측정 열 2 = 값 4개: 10.7·11.2·20.1·21.3)를 API로 만든다. */
async function experimentWithResults(page: Page) {
  const code = `XTF${Date.now() % 10_000_000}`;
  const pid = (await createProject(page, { code, name: "표 서식 시험" })).json.data.id;
  const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-06-01", title: "표 서식 실험" })).json.data;

  expect((await apiCall(page, "PATCH", `/experiments/${exp.id}`, { expected_row_version: await rowVersion(page, exp.id), purpose: "서식 시험 목적" })).status).toBe(200);
  const t = (await apiCall(page, "POST", `/projects/${pid}/formulation-tables`, { name: "상도", role: "상도", code: "U" })).json.data.id;
  const col = (await apiCall(page, "POST", `/formulation-tables/${t}/columns`, { name: "수지", kind: "NUMBER" })).json.data.id;

  expect((await apiCall(page, "PUT", `/formulation-tables/${t}/unit`, { unit: "g" })).status).toBe(200);

  for (const n of [10, 11]) expect((await apiCall(page, "POST", `/formulation-tables/${t}/rows`, { cells: { [col]: String(n) }, remark: "" })).status).toBe(201);

  const slot = (await apiCall(page, "GET", `/experiments/${exp.id}`)).json.data.slots[0].id;

  expect((await apiCall(page, "POST", `/experiments/${exp.id}/formulation-links`, { expected_row_version: await rowVersion(page, exp.id), slot_id: slot, text: `${code}-U-001~002` })).status).toBe(200);
  const items: string[] = [];

  for (const n of ["점도", "접착력"]) items.push((await apiCall(page, "POST", "/measurement-items", { name: `${n}${code}`, unit: "cP", kind: "NUMBER", grade_options: [] })).json.data.id);

  expect((await apiCall(page, "PUT", `/experiments/${exp.id}/result-columns`, { expected_row_version: await rowVersion(page, exp.id), template_version_id: null, extra_item_ids: items })).status).toBe(200);
  const runs = (await apiCall(page, "GET", `/experiments/${exp.id}`)).json.data.runs;
  const values = [["10.7", "20.1"], ["11.2", "21.3"]];
  const cells = runs.flatMap((r: { id: string }, i: number) => items.map((item, j) => ({ run_id: r.id, item_id: item, value: values[i][j] })));

  expect((await apiCall(page, "POST", `/experiments/${exp.id}/results`, { expected_row_version: await rowVersion(page, exp.id), cells })).status).toBe(200);
  expect((await apiCall(page, "POST", `/experiments/${exp.id}/submit`, { expected_row_version: await rowVersion(page, exp.id) })).status).toBe(200);

  return { id: String(exp.id), code: String(exp.code) };
}

/** 보고서 초안에 그 실험의 결과 표를 발췌해 넣는다. */
async function excerptResults(page: Page, card: Locator, code: string) {
  await card.getByRole("region", { name: "포함한 실험" }).getByRole("button", { name: "실험 불러오기" }).click();
  const dialog = page.getByRole("dialog", { name: "실험 내용 발췌" });

  await dialog.getByRole("combobox", { name: "실험 검색" }).fill(code);
  await dialog.getByRole("option", { name: new RegExp(code) }).click();
  await dialog.getByRole("button", { name: "다음" }).click();
  await dialog.getByRole("checkbox", { name: "결과 표" }).check();
  await dialog.getByRole("button", { name: "다음" }).click();
  await dialog.getByRole("button", { name: "다음" }).click();
  await dialog.getByRole("button", { name: "본문에 넣기" }).click();
  await expect(dialog).toHaveCount(0);
}

/** `text`가 든 칸에 커서를 두고 Shift+↓로 아래 칸까지 두 칸을 고른다. */
async function selectTwoCells(page: Page, body: Locator, text: string) {
  const target = body.locator("td, th", { hasText: text }).first();

  // 방금 한 편집(입력·되돌리기)이 가라앉기 전에 누르면 선택이 안 잡히는 일이 있어, 윤곽이 보일 때까지 다시 시도한다
  await expect(async () => {
    if (await body.locator(".selectedCell").count()) await page.keyboard.press("ArrowLeft"); // 골라 둔 칸을 다시 눌러 끌기가 시작되지 않게 먼저 선택을 푼다
    await target.click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Shift+ArrowDown");
    await expect(body.locator(".selectedCell")).toHaveCount(2, { timeout: 1000 });
  }).toPass({ timeout: 10_000 });
}

/** 서식·병합·되돌리기·저장·병합 풀기·서식 지우기를 키보드로. 위 칸 값은 top, 아래 칸 값은 low. */
async function formatFlow(page: Page, card: Locator, top: string, low: string) {
  const body = card.getByRole("textbox", { name: "본문" });
  const tools = card.getByRole("toolbar", { name: "본문 서식" });

  await selectTwoCells(page, body, top);

  // 선택 상자는 방향키로 훑기만 하고 Enter에서 한 번만 적용한다(되돌리기도 한 번). 초록(2번째 보기)까지 ↓↓
  await page.keyboard.press("Alt+F10");
  await expect(tools.getByRole("button").first()).toBeFocused();
  await tools.getByLabel("배경색").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(tools.getByLabel("배경색")).toHaveValue("green");
  await expect(body.locator("[data-bg]")).toHaveCount(0); // 아직 적용 전
  await page.keyboard.press("Enter");
  await expect(body.locator('[data-bg="green"]')).toHaveCount(2);
  await expect(body).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(body.locator("[data-bg]")).toHaveCount(0); // 한 번에 처음 상태로

  // Esc는 고르던 값을 버린다
  await selectTwoCells(page, body, top);
  await tools.getByLabel("배경색").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(body).toBeFocused();
  await expect(body.locator("[data-bg]")).toHaveCount(0);

  // 노랑(↓ 한 번) 적용. 나머지는 마우스처럼 한 번에 고른다
  await selectTwoCells(page, body, top);
  await tools.getByLabel("배경색").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(body.locator('[data-bg="yellow"]')).toHaveCount(2);
  await page.keyboard.press("Alt+F10");
  await tools.getByLabel("테두리 굵기").selectOption({ label: "굵게" });
  await page.keyboard.press("Alt+F10");
  await tools.getByLabel("테두리 색").selectOption({ label: "빨강" });
  await page.keyboard.press("Alt+F10");
  await tools.getByLabel("글자 크기").selectOption({ label: "크게" });
  await expect(body.locator('[data-bw="2"][data-bc="red"][data-size="L"]')).toHaveCount(2);

  // 병합: 위 칸 값만 남고 알림
  await page.keyboard.press("Alt+F10");
  await page.keyboard.press("Escape");
  await expect(body).toBeFocused();
  await tools.getByRole("button", { name: "셀 병합" }).click();
  await expect(body.locator('[rowspan="2"]')).toHaveCount(1);
  await expect(body.locator('[rowspan="2"]')).toHaveText(top);
  await expect(body).not.toContainText(low);
  await expect(tools.locator(".tool-status")).toHaveText("왼쪽 위 칸의 값만 남겼어요. 되돌리려면 Ctrl+Z.");

  // Ctrl+Z 한 번에 병합 전으로, 안내는 사라진다
  await page.keyboard.press("Control+z");
  await expect(body.locator("[rowspan]")).toHaveCount(0);
  await expect(body).toContainText(low);
  await expect(body.locator('[data-bg="yellow"]')).toHaveCount(2);
  await expect(tools.locator(".tool-status")).toHaveText("");

  // 다시 병합 → 저장 → 새로 고침해도 유지
  await tools.getByRole("button", { name: "셀 병합" }).click();
  await expect(body.locator('[rowspan="2"][data-bg="yellow"]')).toHaveCount(1);
  await card.getByRole("button", { name: "저장" }).click();
  await expect(card.locator(".save-state[role=status]")).toHaveText("서버 저장 완료");
  await page.reload();
  const again = page.getByRole("article").getByRole("textbox", { name: "본문" });
  const tools2 = page.getByRole("article").getByRole("toolbar", { name: "본문 서식" });

  await expect(again.locator('[rowspan="2"][data-bg="yellow"][data-bc="red"]')).toHaveText(top);

  // 병합 풀기: 위 칸에 값이 남고 아래 칸은 빈칸, 둘 다 노랑
  await again.locator('[rowspan="2"]').click();
  await tools2.getByRole("button", { name: "병합 풀기" }).click();
  await expect(again.locator("[rowspan]")).toHaveCount(0);
  await expect(again.locator('[data-bg="yellow"]')).toHaveCount(2);
  await expect(again.locator('[data-bg="yellow"]').nth(1)).toHaveText("");

  // 두 칸을 골라 서식 지우기
  await selectTwoCells(page, again, top);
  await tools2.getByRole("button", { name: "서식 지우기" }).click();
  await expect(again.locator("[data-bg], [data-bw], [data-bc], [data-size]")).toHaveCount(0);
}

// T37 / AT-148: 실험 결과 발췌 표를 키보드만으로 꾸민다(A-106)
test("발췌한 결과 표의 칸 범위를 키보드로 꾸미고 병합·되돌리기·병합 풀기·서식 지우기를 해도 실험 결과는 그대로다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const exp = await experimentWithResults(page);
  const card = await newReport(page);

  await excerptResults(page, card, exp.code);
  await expect(card.getByRole("textbox", { name: "본문" }).locator("table")).toContainText("21.3");
  await formatFlow(page, card, "10.7", "11.2");

  // 실험 상세의 결과 데이터에는 서식·병합 도구가 없고 값 4개가 그대로
  await page.evaluate((id) => { location.hash = `#/experiments/${id}`; }, exp.id);
  const section = page.getByRole("region", { name: "결과 데이터" });

  await expect(section).toBeVisible();
  await expect(section.getByRole("button", { name: /셀 병합|병합 풀기|서식 지우기/ })).toHaveCount(0);
  await expect(section.getByLabel(/배경색|테두리|글자 크기/)).toHaveCount(0);
  await expect(section.locator("[rowspan], [colspan], [data-bg]")).toHaveCount(0);

  for (const v of ["10.7", "11.2", "20.1", "21.3"]) await expect(section.getByText(v, { exact: true }).or(section.locator(`input[value="${v}"]`))).toHaveCount(1);
});

// T37 / AT-148: 직접 넣은 표(표 삽입)에서도 같은 도구
test("직접 넣은 표에서도 같은 도구가 키보드로 동작한다", async ({ page }) => {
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
  await formatFlow(page, card, "10.7", "11.2");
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

  // 목록 밖 토큰·속성(API로는 넣을 수 없어 응답을 바꿔 끼운다)은 글자만 그려지고 data-*·이벤트 속성은 없다
  const evil = { type: "doc", content: [{ type: "table", content: [{ type: "tableRow", content: [
    cell("tableCell", "안전", { bg: "url(javascript:x)", size: "huge", bw: 9, bc: "expression(1)", onclick: "alert(1)", style: "background:red" }),
    cell("tableCell", "문자열", { bg: 1, bw: "3", colspan: "2; x", rowspan: -4 }),
  ] }] }, { type: "script", content: [{ type: "text", text: "숨김" }] }] };

  await writer.route(new RegExp(`/api/v1/notes/${created.note_id}/revisions/${revId}$`), async (route) => {
    const res = await route.fetch();
    const json = await res.json();

    json.data.snapshot.body_json = evil;
    await route.fulfill({ response: res, json });
  });
  await writer.reload();
  const bad = writer.getByRole("region", { name: "선택한 개정본" });

  await expect(bad.locator("td").first()).toHaveText("안전");
  await expect(bad.locator("td")).toHaveCount(2);
  await expect(bad.locator("[data-bg], [data-size], [data-bw], [data-bc], [onclick], [style*='background']")).toHaveCount(0);
  await expect(bad.locator("td").nth(1)).toHaveText("문자열");
  await expect(bad.locator("td[colspan], td[rowspan]")).toHaveCount(0);
  await expect(bad).not.toContainText("숨김");
});
