import { expect, type Locator, Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, openScreen } from "./helpers";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** 합성 배합표: 행 n개(일련번호 001부터)를 API로 만든다. */
async function makeTable(page: Page, projectId: string, name: string, code: string, n: number) {
  const t = (await apiCall(page, "POST", `/projects/${projectId}/formulation-tables`, { name, role: name, code })).json.data.id;
  const col = (await apiCall(page, "POST", `/formulation-tables/${t}/columns`, { name: "수지", kind: "NUMBER" })).json.data.id;
  expect((await apiCall(page, "PUT", `/formulation-tables/${t}/unit`, { unit: "g" })).status).toBe(200);

  for (let i = 0; i < n; i++) {
    const r = await apiCall(page, "POST", `/formulation-tables/${t}/rows`, { cells: { [col]: String(10 + i) }, remark: "" });
    expect(r.status).toBe(201);
  }
}

const runRow = (page: Page, n: number) => page.getByRole("table", { name: "시험 행" }).locator("tr", { has: page.getByRole("rowheader", { name: new RegExp(`^No\\.${n}(\\s|$)`) }) });

// T30·T48-e / AT-109·AT-228: 실험 만들기 → 필드 → 배합 선택 창 → 첨부 → 불러오기
test("실험을 만들고 배합 선택 창·첨부를 쓰고 이전 실험에서 불러온다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "XPG1", name: "실험 시험" })).json.data.id;
  await makeTable(page, pid, "상도", "U", 3);
  await makeTable(page, pid, "하도", "L", 2);

  await openScreen(page, "실험·원료");
  await page.getByRole("button", { name: "새 실험" }).click();

  const form = page.getByRole("dialog", { name: "새 실험" });

  await form.getByRole("combobox", { name: "프로젝트", exact: true }).selectOption({ label: "XPG1 · 실험 시험" });
  await form.getByLabel("실험일").fill("2026-04-01");
  await form.getByRole("button", { name: "만들기" }).click();

  await expect(page).toHaveURL(/#\/experiments\//);
  await expect(page.getByRole("heading", { name: "XPG1-T260401", exact: true })).toBeVisible();
  await expect(page.locator(".facts")).toHaveText(/^실험번호XPG1-T\d+실험일2026-04-01작성한 사람시험연구원$/); // AT-271: 이름 붙인 정보(번호가 맨 앞, A-207·T56) // T48-c: 프로젝트 코드·공개 범위 글 없음
  await expect(page.getByRole("tablist", { name: "열린 화면" }).getByRole("tab", { name: "실험 작성", exact: true })).toHaveAttribute("aria-selected", "true"); // T48-b

  await page.getByLabel("목적").fill("도막 접착력 확인");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("status", { name: "저장 상태" })).toHaveText("저장됨");

  // 배합 선택 창(AT-228): 상도 셋 체크 → 배합표를 하도로 바꿔 둘 체크(상도 체크가 남는다) → 저장
  const puts: { formulation_ids: string[]; expected_row_version: number }[] = [];

  page.on("request", (r) => { if (r.method() === "PUT" && r.url().endsWith("/formulations")) puts.push(r.postDataJSON()); });
  await page.getByRole("button", { name: "배합 선택" }).click();

  const dlg = page.getByRole("dialog", { name: "배합 선택" });
  const box = (code: string) => dlg.getByRole("checkbox", { name: code });

  await expect(dlg.getByRole("button", { name: "저장" })).toBeDisabled(); // 바뀐 것이 없으면 저장 비활성
  await expect(dlg.getByLabel("배합표").locator("option")).toHaveCount(2);
  await dlg.getByLabel("배합표").selectOption({ index: 0 });

  for (const n of ["001", "002", "003"]) await box(`XPG1-U-${n}`).check();

  await dlg.getByLabel("배합표").selectOption({ index: 1 });

  for (const n of ["001", "002"]) await box(`XPG1-L-${n}`).check();

  await dlg.getByLabel("배합표").selectOption({ index: 0 });
  await expect(box("XPG1-U-002")).toBeChecked(); // 다른 배합표에서 한 체크가 남는다
  await dlg.getByRole("button", { name: "저장" }).click();
  await expect(dlg).toHaveCount(0);
  expect(puts).toHaveLength(1);
  expect(puts[0].formulation_ids).toHaveLength(5);
  await expect(page.getByRole("status", { name: "배합 넣기 결과" })).toHaveText("5개를 넣었어요.");
  await expect(page.getByLabel("칸 1 이름")).toHaveValue("상도");
  await expect(page.getByLabel("칸 2 이름")).toHaveValue("하도");
  await expect(page.getByRole("table", { name: "시험 행" }).getByRole("rowheader", { name: /^No\.3(\s|$)/ })).toBeVisible();
  await expect(runRow(page, 1)).toContainText("XPG1-U-001");
  await expect(runRow(page, 1)).toContainText("XPG1-L-001");
  await expect(runRow(page, 2)).toContainText("XPG1-L-002");
  await expect(page.getByRole("status", { name: "빈 칸 경고" })).toContainText("배합이 빈 칸이 1개 있어요");
  await expect(page.getByRole("button", { name: /^(배합 칸 추가|넣기|비우기)$/ })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "배합번호 입력" })).toHaveCount(0);

  // 다시 열면 들어 있는 배합이 체크돼 있다
  await page.getByRole("button", { name: "배합 선택" }).click();
  await expect(box("XPG1-U-003")).toBeChecked();
  await dlg.getByRole("button", { name: "취소" }).click();
  await expect(dlg).toHaveCount(0);

  await page.getByLabel(/파일 올리기/).setInputFiles({ name: "도막.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("region", { name: "첨부" })).toContainText("도막.png");

  await page.reload();
  await expect(page.getByRole("region", { name: "첨부" })).toContainText("도막.png");
  await expect(page.getByRole("table", { name: "시험 행" }).getByRole("rowheader", { name: /^No\.3(\s|$)/ })).toBeVisible();

  // 같은 날 두 번째 실험: 이전 실험에서 불러오기
  await page.evaluate(() => { location.hash = "#/catalog"; });
  await page.getByRole("button", { name: "새 실험" }).click();

  const form2 = page.getByRole("dialog", { name: "새 실험" });
  await form2.getByRole("combobox", { name: "프로젝트", exact: true }).selectOption({ label: "XPG1 · 실험 시험" });
  await form2.getByLabel("실험일").fill("2026-04-01");
  await form2.getByRole("combobox", { name: "이전 실험에서 불러오기" }).fill("T260401");
  await page.getByRole("option", { name: /T260401/ }).click();
  await form2.getByRole("button", { name: "만들기" }).click();

  await expect(page.getByRole("heading", { name: "XPG1-T260401-2", exact: true })).toBeVisible();
  await expect(page.getByLabel("목적")).toHaveValue("도막 접착력 확인");
  await expect(page.getByLabel("칸 1 이름")).toHaveValue("상도");
  await expect(page.getByLabel("칸 2 이름")).toHaveValue("하도");
  await expect(page.getByRole("table", { name: "시험 행" }).getByText("행이 없어요")).toBeVisible();
});

// T30 / AT-110: 초안은 작성자만, 제출 뒤 전원 열람(작성자만 수정), 키보드만으로 집어 놓기, 초안 폐기
test("실험 초안은 작성자만 보고 제출하면 모두 읽으며 키보드로 배합을 놓고 초안을 폐기한다", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "XPG2", name: "공개 시험" })).json.data.id;
  await makeTable(page, pid, "상도", "U", 3);
  const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-05-02", title: "공개 범위" })).json.data;

  const other = await (await browser.newContext()).newPage();
  await loginAs(other, E2E_MEMBER);
  await openScreen(other, "실험·원료");
  await expect(other.getByRole("table", { name: "실험 목록" })).not.toContainText(exp.code);
  await other.evaluate((id) => { location.hash = `#/experiments/${id}`; }, exp.id);
  await expect(other.getByText("찾을 수 없어요")).toBeVisible();

  await page.evaluate((id) => { location.hash = `#/experiments/${id}`; }, exp.id);
  await page.getByRole("button", { name: "제출", exact: true }).click();
  await page.getByRole("dialog", { name: "실험을 제출할까요?" }).getByRole("button", { name: "제출" }).click();
  await expect(page.locator(".facts")).toHaveText(/실험일2026-05-02작성한 사람시험연구원$/);
  await expect(page.locator(".page-head .badge.ok")).toHaveText("제출됨"); // 상태는 h1 옆 배지(A-207)
  await expect(page.getByRole("tablist", { name: "열린 화면" }).getByRole("tab", { name: "실험", exact: true })).toHaveAttribute("aria-selected", "true"); // 제출하면 탭 이름이 바뀐다

  await other.reload();
  await expect(other.locator(".page-head .badge.ok")).toHaveText("제출됨");
  await expect(other.getByLabel("목적")).toHaveAttribute("readonly", "");
  await expect(other.getByRole("button", { name: "배합 선택" })).toHaveCount(0);
  await expect(other.getByRole("button", { name: /^제출/ })).toHaveCount(0);

  await page.getByLabel("고찰 및 결론").fill("제출 뒤에도 고친다");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("status", { name: "저장 상태" })).toHaveText("저장됨");

  // 키보드만: 배합 선택 버튼 → Enter → Tab으로 체크박스 → Space 둘 → 저장까지 Tab → Enter
  await page.getByRole("button", { name: "배합 선택" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "배합 선택" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "배합 선택" }).getByRole("checkbox")).toHaveCount(3);
  await page.keyboard.press("Tab"); // 처음 포커스는 배합표 선택칸
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab"); // 셋째 체크박스
  await page.keyboard.press("Tab"); // 취소
  await page.keyboard.press("Tab"); // 저장
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status", { name: "배합 넣기 결과" })).toHaveText("2개를 넣었어요.");
  await expect(page.getByRole("table", { name: "시험 행" }).getByRole("rowheader", { name: /^No\.2(\s|$)/ })).toBeVisible();
  await expect(runRow(page, 1)).toContainText("XPG2-U-001");

  // 초안 폐기: 목록에서 사라진다
  const draft = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-05-03", title: "잘못 만든 초안" })).json.data;
  await page.evaluate((id) => { location.hash = `#/experiments/${id}`; }, draft.id);
  await page.getByRole("button", { name: "초안 폐기" }).click();
  const confirm = page.getByRole("dialog", { name: "초안을 폐기할까요?" });
  await expect(confirm.getByRole("button", { name: "폐기" })).toBeDisabled();
  await page.keyboard.press("Escape"); // 닫히면 연 버튼으로 포커스가 돌아온다
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole("button", { name: "초안 폐기" })).toBeFocused();
  await page.getByRole("button", { name: "초안 폐기" }).click();
  await confirm.getByLabel("폐기 사유").fill("잘못 만듦");
  await confirm.getByRole("button", { name: "폐기" }).click();
  await expect(page).toHaveURL(/#\/catalog$/);
  await expect(page.getByRole("table", { name: "실험 목록" })).not.toContainText(draft.code);
  await expect(page.getByRole("table", { name: "실험 목록" })).toContainText(exp.code);
});

// AT-228: 값 없는 배합·422·결과 값이 든 행 지우기 확인
test("배합 선택 창은 값 없는 배합을 막고 입력 오류를 창 안에 알리며 결과 값이 든 행은 확인 뒤 지운다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "XPG3", name: "선택 창 시험" })).json.data.id;
  await makeTable(page, pid, "상도", "U", 3);
  const t = (await apiCall(page, "GET", `/projects/${pid}/formulation-tables`)).json.data[0].id;

  expect((await apiCall(page, "POST", `/formulation-tables/${t}/rows`, {})).status).toBe(201); // 값 없는 배합
  const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-05-04", title: "선택 창" })).json.data;

  await page.evaluate((id) => { location.hash = `#/experiments/${id}`; }, exp.id);
  await page.getByRole("button", { name: "배합 선택" }).click();

  const dlg = page.getByRole("dialog", { name: "배합 선택" });
  const result = page.getByRole("status", { name: "배합 넣기 결과" });

  await expect(dlg.getByRole("checkbox", { name: /XPG3-U-004/ })).toBeDisabled();
  await expect(dlg.getByText("(값 없음)")).toBeVisible();

  // 422를 가로채면 창이 열린 채 그 글이 alert로 보인다
  await page.route("**/formulations", async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();

    await route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ error: { code: "VALIDATION_ERROR", message: "입력을 확인하세요.", fields: { formulation_ids: "그 배합은 넣을 수 없어요." }, request_id: "t" } }) });
  });
  await dlg.getByRole("checkbox", { name: "XPG3-U-001" }).check();
  await dlg.getByRole("button", { name: "저장" }).click();
  await expect(dlg.getByRole("alert")).toHaveText("그 배합은 넣을 수 없어요.");
  await page.unroute("**/formulations");

  await dlg.getByRole("checkbox", { name: "XPG3-U-002" }).check();
  await dlg.getByRole("button", { name: "저장" }).click();
  await expect(dlg).toHaveCount(0);
  await expect(result).toHaveText("2개를 넣었어요.");

  // No.2에 결과 값을 넣는다(셀 입력은 결과 열이 있어야 하므로 API로)
  const item = (await apiCall(page, "POST", "/measurement-items", { name: "XP점도", unit: "cP", kind: "NUMBER", grade_options: [] })).json.data.id;
  let v = (await apiCall(page, "GET", `/experiments/${exp.id}`)).json.data;

  expect((await apiCall(page, "PUT", `/experiments/${exp.id}/result-columns`, { expected_row_version: v.row_version, template_version_id: null, extra_item_ids: [item] })).status).toBe(200);
  v = (await apiCall(page, "GET", `/experiments/${exp.id}`)).json.data;
  expect((await apiCall(page, "POST", `/experiments/${exp.id}/results`, { expected_row_version: v.row_version, cells: [{ run_id: v.runs[1].id, item_id: item, value: "5" }] })).status).toBe(200);
  await page.reload();

  // 결과 값이 있는 No.2를 풀면 요청 전에 확인 창
  const puts: string[] = [];

  page.on("request", (r) => { if (r.method() === "PUT" && r.url().endsWith("/formulations")) puts.push(r.url()); });
  await page.getByRole("button", { name: "배합 선택" }).click();
  await dlg.getByRole("checkbox", { name: "XPG3-U-002" }).uncheck();
  await dlg.getByRole("button", { name: "저장" }).click();

  const confirm = page.getByRole("dialog", { name: "No.2 행을 삭제할까요?" });

  await expect(confirm).toContainText("결과값도 함께 지워져요");
  expect(puts).toHaveLength(0);
  await confirm.getByRole("button", { name: "취소" }).click();
  await expect(dlg.getByRole("checkbox", { name: "XPG3-U-002" })).not.toBeChecked(); // 체크는 그대로
  expect(puts).toHaveLength(0);
  await dlg.getByRole("button", { name: "저장" }).click();
  await confirm.getByRole("button", { name: "삭제" }).click();
  await expect(dlg).toHaveCount(0);
  await expect(page.getByRole("rowheader", { name: /^No\.2(\s|$)/ })).toHaveCount(0);
  await expect(result).toHaveText("1개를 뺐어요. No.2 행을 지웠어요.");
  expect(puts).toHaveLength(1);

  // 결과 값이 없는 행만 지워질 때는 확인 없이 저장
  await page.getByRole("button", { name: "배합 선택" }).click();
  await dlg.getByRole("checkbox", { name: "XPG3-U-001" }).uncheck();
  await dlg.getByRole("button", { name: "저장" }).click();
  await expect(dlg).toHaveCount(0);
  await expect(page.getByRole("rowheader", { name: /^No\.1(\s|$)/ })).toHaveCount(0);
  expect(puts).toHaveLength(2);
});

const tipOf = (btn: Locator) => btn.evaluate((b) => document.getElementById(b.getAttribute("aria-describedby")!)?.textContent ?? "");

// T48-f / AT-230: 실험 화면 설명글은 툴팁으로, 표는 빈 행으로 알리고 결과 데이터 구역 머리에 템플릿 선택칸과 열 추가가 놓인다
test("실험 화면의 설명글은 구역 제목 옆 툴팁에 있고 빈 표는 표 안 한 행으로 알린다", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "XPG9", name: "설명글 시험" })).json.data.id;
  await makeTable(page, pid, "상도", "U", 2);
  const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-05-03", title: "설명글" })).json.data;

  await page.evaluate((id) => { location.hash = `#/experiments/${id}`; }, exp.id);
  const main = page.locator(".page");
  const sec = (name: string) => page.getByRole("region", { name, exact: true });

  await expect(main.locator("section.panel h2")).toHaveText(["배합", "결과 데이터", /^첨부/, "댓글"]); // 댓글(A-220)

  for (const n of ["배합", "결과 데이터"]) await expect(sec(n).getByRole("button", { name: "설명" })).toHaveCount(1);
  await expect(sec("첨부").getByRole("button", { name: "설명" })).toHaveCount(0); // T48-n: 파일 놓는 자리의 글이 같은 말을 한다

  expect(await tipOf(sec("배합").getByRole("button", { name: "설명" }))).toBe(
    "‘배합 선택’에서 배합표를 고르고 넣을 배합을 체크하세요. 배합을 넣으면 행(No.)이 생겨요. 체크를 풀면 그 배합이 빠져요.\n배합표 화면과 좌우로 나눠 놓고 번호 칸을 끌어다 놓아도 돼요.");
  expect(await tipOf(sec("결과 데이터").getByRole("button", { name: "설명" }))).toBe("배합을 넣으면 행(No.)이 생겨요. 측정 템플릿을 고르거나 ‘열 추가’로 열을 만든 뒤 값을 넣으세요.");
  expect(await tipOf(sec("첨부").getByRole("button", { name: "정보" }))).toBe("PDF·DOCX·XLSX·CSV·TXT·PNG·JPEG, 50 MiB 이하");
  await expect(sec("첨부").locator("label", { hasText: /^파일 올리기$/ })).toHaveCount(1);

  // 빈 표: 표 밖 문단 없이 표 안의 한 행
  await expect(sec("배합").getByRole("table", { name: "시험 행" }).getByRole("cell", { name: "행이 없어요.", exact: true })).toBeVisible();
  await expect(sec("결과 데이터").getByRole("table", { name: "결과 표" }).getByRole("cell", { name: "행이 없어요.", exact: true })).toBeVisible();

  // 결과 데이터 구역 머리: h2와 같은 줄에 측정 템플릿 선택칸과 열 추가
  const h2 = (await sec("결과 데이터").locator("h2").boundingBox())!;
  const sel = (await sec("결과 데이터").getByLabel("측정 템플릿").boundingBox())!;
  const add = (await sec("결과 데이터").getByRole("button", { name: "열 추가" }).boundingBox())!;

  expect(Math.abs(sel.y + sel.height / 2 - (h2.y + h2.height / 2))).toBeLessThan(h2.height);
  expect(sel.x).toBeGreaterThan(h2.x + h2.width);
  expect(add.x).toBeGreaterThan(sel.x);

  // 행은 있고 열이 없으면 결과 표에 `열이 없어요.`
  const cur = (await apiCall(page, "GET", `/experiments/${exp.id}`)).json.data;

  expect((await apiCall(page, "POST", `/experiments/${exp.id}/formulation-links`, { expected_row_version: cur.row_version, slot_id: cur.slots[0].id, text: "XPG9-U-001" })).status).toBe(200);
  await page.reload();
  await expect(sec("결과 데이터").getByRole("cell", { name: "열이 없어요.", exact: true })).toBeVisible();
  await expect(sec("배합").getByRole("button", { name: "No.1 삭제" })).toBeVisible();
  await expect(main.locator("p", { hasText: /^행이 없어요\.|^열이 없어요\./ })).toHaveCount(0);

  for (const t of ["배합번호를 넣으면", "측정 템플릿을 고르거나", "끌어다 놓아도 돼요", "제출하면 모두에게 공개돼요"]) {
    expect(await main.evaluate((m, s) => [...m.querySelectorAll("*")].filter((e) => e.childElementCount === 0 && !e.closest('[role="tooltip"]') && e.textContent?.includes(s)).length, t), t).toBe(0);
  }

  // 읽기만 하는 사람: 제출 뒤 다른 사용자는 설명 버튼 0개
  await page.getByRole("button", { name: "제출", exact: true }).click();
  await page.getByRole("dialog", { name: "실험을 제출할까요?" }).getByRole("button", { name: "제출" }).click();
  await expect(page.locator(".page-head .badge.ok")).toHaveText("제출됨");

  const other = await (await browser.newContext()).newPage();

  await loginAs(other, E2E_MEMBER);
  await other.evaluate((id) => { location.hash = `#/experiments/${id}`; }, exp.id);
  await expect(other.getByRole("region", { name: "결과 데이터" })).toBeVisible();
  await expect(other.locator(".page").getByRole("button", { name: "설명" })).toHaveCount(0);
});
