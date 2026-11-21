import { expect, Page, test } from "@playwright/test";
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

// T30 / AT-109: 실험 만들기 → 필드 → 배합 칸 → 번호 입력(자동완성·범위·없는 번호) → 첨부 → 불러오기
test("실험을 만들고 배합 칸·번호 입력·첨부를 쓰고 이전 실험에서 불러온다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "XPG1", name: "실험 시험" })).json.data.id;
  await makeTable(page, pid, "상도", "U", 3);
  await makeTable(page, pid, "하도", "L", 2);

  await openScreen(page, "실험·원료");
  const form = page.getByRole("form", { name: "새 실험" });
  await form.getByRole("combobox", { name: "프로젝트", exact: true }).selectOption({ label: "XPG1 · 실험 시험" });
  await form.getByLabel("실험일").fill("2026-04-01");
  await form.getByRole("button", { name: "만들기" }).click();

  await expect(page).toHaveURL(/#\/experiments\//);
  await expect(page.getByRole("heading", { name: "[XPG1-T260401]" })).toBeVisible();
  await expect(page.getByText("실험일 2026-04-01 · 시험연구원", { exact: true })).toBeVisible(); // T48-c: 프로젝트 코드·공개 범위 글 없음
  await expect(page.getByRole("tablist", { name: "열린 화면" }).getByRole("tab", { name: "실험 작성", exact: true })).toHaveAttribute("aria-selected", "true"); // T48-b

  await page.getByLabel("목적").fill("도막 접착력 확인");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("status", { name: "저장 상태" })).toHaveText("저장됨");

  await page.getByLabel("칸 1 이름").fill("상도");
  await page.keyboard.press("Tab");
  await page.getByRole("button", { name: "배합 칸 추가" }).click();
  await page.getByLabel("칸 2 이름").fill("하도");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("칸 1 이름")).toHaveValue("상도");
  await expect(page.getByLabel("칸 2 이름")).toHaveValue("하도");

  const entry = page.getByRole("combobox", { name: "배합번호 입력" });
  await entry.fill("XPG1-U-0");
  await expect(page.getByRole("listbox", { name: "배합 제안" })).toContainText("XPG1-U-001");
  await entry.fill("ZZZ-없음"); // 일치하는 것이 없으면 목록 밖 안내 자리에 알린다(AT-195)
  await expect(page.getByText("일치하는 배합이 없어요.")).toBeVisible();
  await expect(entry).toHaveAttribute("aria-invalid", "true");
  await entry.fill("XPG1-U-001~003, XPG1-U-009");
  await page.getByRole("button", { name: "넣기" }).click();
  await expect(page.getByRole("rowheader", { name: /^No\.3(\s|$)/ })).toBeVisible();
  await expect(page.getByRole("alert", { name: "넣지 못한 번호" })).toContainText("XPG1-U-009 — 없는 배합번호예요.");
  await expect(page.getByRole("status", { name: "빈 칸 경고" })).toContainText("배합이 빈 칸이 3개 있어요");

  await page.getByLabel("넣을 칸").selectOption({ label: "하도" });
  await page.getByLabel("배합표(숫자만 입력할 때)").selectOption({ label: "하도" });
  await entry.fill("1-2");
  await page.getByRole("button", { name: "넣기" }).click();
  await expect(runRow(page, 1).getByRole("rowheader")).toContainText("XPG1-U-001 / XPG1-L-001");
  await expect(runRow(page, 2).getByRole("rowheader")).toContainText("XPG1-U-002 / XPG1-L-002");

  await page.getByLabel(/파일 올리기/).setInputFiles({ name: "도막.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("region", { name: "첨부" })).toContainText("도막.png");

  await page.reload();
  await expect(page.getByRole("region", { name: "첨부" })).toContainText("도막.png");
  await expect(page.getByRole("rowheader", { name: /^No\.3(\s|$)/ })).toBeVisible();

  // 같은 날 두 번째 실험: 이전 실험에서 불러오기
  await page.evaluate(() => { location.hash = "#/catalog"; });
  const form2 = page.getByRole("form", { name: "새 실험" });
  await form2.getByRole("combobox", { name: "프로젝트", exact: true }).selectOption({ label: "XPG1 · 실험 시험" });
  await form2.getByLabel("실험일").fill("2026-04-01");
  await form2.getByRole("combobox", { name: "이전 실험에서 불러오기" }).fill("T260401");
  await page.getByRole("option", { name: /T260401/ }).click();
  await form2.getByRole("button", { name: "만들기" }).click();

  await expect(page.getByRole("heading", { name: "[XPG1-T260401-2]" })).toBeVisible();
  await expect(page.getByLabel("목적")).toHaveValue("도막 접착력 확인");
  await expect(page.getByLabel("칸 1 이름")).toHaveValue("상도");
  await expect(page.getByLabel("칸 2 이름")).toHaveValue("하도");
  await expect(page.getByText("행이 없어요")).toBeVisible();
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
  await expect(page.getByText("실험일 2026-05-02 · 시험연구원 · 제출됨", { exact: true })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "열린 화면" }).getByRole("tab", { name: "실험", exact: true })).toHaveAttribute("aria-selected", "true"); // 제출하면 탭 이름이 바뀐다

  await other.reload();
  await expect(other.getByText(/ · 제출됨$/)).toBeVisible();
  await expect(other.getByLabel("목적")).toHaveAttribute("readonly", "");
  await expect(other.getByRole("button", { name: "넣기" })).toHaveCount(0);
  await expect(other.getByRole("button", { name: /^제출/ })).toHaveCount(0);

  await page.getByLabel("고찰 및 결론").fill("제출 뒤에도 고친다");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("status", { name: "저장 상태" })).toHaveText("저장됨");

  // 키보드만: 두 행 집기 → 칸에 놓기, 한 행 집기 → 차시 칸에 놓기
  await page.getByLabel("칸 1 이름").fill("상도");
  await page.keyboard.press("Tab");
  const list = page.getByRole("listbox", { name: "배합 목록" });
  await expect(list.getByRole("option")).toHaveCount(3);
  await list.focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");
  await page.getByRole("button", { name: "상도 칸에 놓기" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status", { name: "배합 넣기 결과" })).toHaveText("2개를 상도 칸에 넣었어요.");
  await expect(page.getByRole("rowheader", { name: /^No\.2(\s|$)/ })).toBeVisible();

  await list.focus();
  await page.keyboard.press("Space"); // 활성 행(두 번째)만 다시 집는다
  await page.getByRole("button", { name: "No.1 상도에 놓기" }).focus();
  await page.keyboard.press("Enter");
  await expect(runRow(page, 1)).toContainText("XPG2-U-002");
  await expect(runRow(page, 1)).not.toContainText("XPG2-U-001");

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
