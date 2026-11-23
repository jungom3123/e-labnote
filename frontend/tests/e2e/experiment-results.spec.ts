import { expect, Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs } from "./helpers";

/** 합성 배합표: 행 n개(일련번호 001부터)를 API로 만든다. */
async function makeTable(page: Page, projectId: string, name: string, code: string, n: number) {
  const t = (await apiCall(page, "POST", `/projects/${projectId}/formulation-tables`, { name, role: name, code })).json.data.id;
  const col = (await apiCall(page, "POST", `/formulation-tables/${t}/columns`, { name: "수지", kind: "NUMBER" })).json.data.id;
  expect((await apiCall(page, "PUT", `/formulation-tables/${t}/unit`, { unit: "g" })).status).toBe(200);

  for (let i = 0; i < n; i++) {
    expect((await apiCall(page, "POST", `/formulation-tables/${t}/rows`, { cells: { [col]: String(10 + i) }, remark: "" })).status).toBe(201);
  }
}

async function makeItem(page: Page, body: { name: string; unit: string; kind: string; grade_options: string[] }): Promise<string> {
  const r = await apiCall(page, "POST", "/measurement-items", body);

  expect(r.status).toBe(201);

  return r.json.data.id;
}

const status = (page: Page) => page.getByRole("status", { name: "저장 상태" });

// T31 / AT-115: 템플릿 고르기 → 열 추가(새 TEXT 항목) → 셀 입력(원문 유지·한계·집계 제외) → 열 빼기 거부 → 차시 삭제 확인 → 제출 뒤 읽기 전용
test("결과 표에 템플릿을 고르고 값·한계·글자를 입력하며 열과 차시를 지운다", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "XRT1", name: "결과 표 시험" })).json.data.id;
  await makeTable(page, pid, "상도", "U", 2);

  const visc = await makeItem(page, { name: "RT점도", unit: "cP", kind: "NUMBER", grade_options: [] });
  const look = await makeItem(page, { name: "RT외관", unit: "", kind: "GRADE", grade_options: ["우수", "양호", "불량"] });
  const tpl = (await apiCall(page, "POST", "/measurement-templates", { name: "RT 코팅" })).json.data.id;
  expect((await apiCall(page, "POST", `/measurement-templates/${tpl}/versions`, { item_ids: [visc, look] })).status).toBe(201);

  const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-06-01", title: "결과 입력" })).json.data;

  await page.evaluate((id) => { location.hash = `#/experiments/${id}`; }, exp.id);
  const cur = (await apiCall(page, "GET", `/experiments/${exp.id}`)).json.data;

  expect((await apiCall(page, "POST", `/experiments/${exp.id}/formulation-links`, { expected_row_version: cur.row_version, slot_id: cur.slots[0].id, text: "XRT1-U-001~002" })).status).toBe(200);
  await page.reload();
  await expect(page.getByRole("rowheader", { name: /^No\.2(\s|$)/ }).first()).toBeVisible();

  const section = page.getByRole("region", { name: "결과 데이터" });

  await section.getByLabel("측정 템플릿").selectOption({ label: "RT 코팅" });
  await expect(section.getByRole("columnheader", { name: "RT점도 (cP)" })).toBeVisible();
  await expect(section.getByRole("columnheader", { name: "RT외관 (단위 없음)" })).toBeVisible();

  await section.getByRole("button", { name: "열 추가" }).click();
  await section.getByLabel("항목 검색").fill("Gardner");
  await section.getByRole("button", { name: /"Gardner" 새 항목 만들기/ }).click();
  await section.getByLabel("새 항목 종류").selectOption("TEXT");
  await section.getByRole("button", { name: "항목 만들고 추가" }).click();
  await expect(section.getByRole("columnheader", { name: /^Gardner \(단위 없음\)/ })).toBeVisible();

  const cell = (run: number, name: string) => section.getByLabel(`No.${run} ${name}`, { exact: true });

  await cell(1, "RT점도").fill("10.7");
  await page.keyboard.press("Tab");
  await expect(status(page)).toHaveText("저장됨");

  await cell(1, "RT외관").fill("우");
  const listId = await cell(1, "RT외관").getAttribute("list");

  await expect(section.locator(`datalist[id="${listId}"] option[value='우수']`)).toHaveCount(1);
  await cell(1, "RT외관").fill("우수");
  await page.keyboard.press("Tab");
  await expect(status(page)).toHaveText("저장됨");

  await cell(1, "Gardner").fill("Z6");
  await page.keyboard.press("Enter");
  await expect(cell(2, "Gardner")).toBeFocused();
  await expect(status(page)).toHaveText("저장됨");

  await cell(2, "RT점도").fill("<5");
  await page.keyboard.press("Tab");
  await expect(cell(2, "RT점도")).toHaveAttribute("title", /한계 미만/);

  await cell(2, "RT점도").fill("N/D");
  await page.keyboard.press("Tab");
  await expect(cell(2, "RT점도")).toHaveValue("N/D");
  await expect(section.getByText("집계 제외")).toBeVisible();

  await page.reload();
  await expect(cell(1, "RT점도")).toHaveValue("10.7");
  await expect(cell(2, "RT점도")).toHaveValue("N/D");

  // 값이 든 열은 뺄 수 없다 → 값을 비우면 뺄 수 있다
  await section.getByRole("button", { name: "Gardner 열 빼기" }).click();
  await expect(page.getByRole("alert")).toContainText("값이 들어 있는 열은 뺄 수 없어요: Gardner (단위 없음)");
  await cell(1, "Gardner").fill("");
  await page.keyboard.press("Tab");
  await expect(status(page)).toHaveText("저장됨");
  await section.getByRole("button", { name: "Gardner 열 빼기" }).click();
  await expect(section.getByRole("columnheader", { name: /^Gardner/ })).toHaveCount(0);

  // 선택지 밖 입력도 저장된다
  await cell(2, "RT외관").fill("보통");
  await page.keyboard.press("Tab");
  await expect(status(page)).toHaveText("저장됨");

  // 차시 삭제: 결과 개수 확인 문구 → 삭제
  await page.getByRole("button", { name: "No.2 삭제" }).click();

  const confirm = page.getByRole("dialog", { name: "No.2 행을 삭제할까요?" });

  await expect(confirm).toContainText("결과 2개가 함께 지워져요.");
  await confirm.getByRole("button", { name: "삭제" }).click();
  await expect(page.getByRole("rowheader", { name: /^No\.2(\s|$)/ })).toHaveCount(0);

  // 제출 뒤 다른 사용자: 글자로만 보이고 입력 없음
  await page.getByRole("button", { name: "제출", exact: true }).click();
  await page.getByRole("dialog", { name: "실험을 제출할까요?" }).getByRole("button", { name: "제출" }).click();
  await expect(page.locator(".page-head .badge.ok")).toHaveText("제출됨");

  const other = await (await browser.newContext()).newPage();

  await loginAs(other, E2E_MEMBER);
  await other.evaluate((id) => { location.hash = `#/experiments/${id}`; }, exp.id);

  const view = other.getByRole("region", { name: "결과 데이터" });

  await expect(view.getByText("10.7")).toBeVisible();
  await expect(view.getByRole("textbox")).toHaveCount(0);
});
