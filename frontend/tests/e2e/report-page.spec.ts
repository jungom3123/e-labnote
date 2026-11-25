import { expect, Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, decideVia, loginAs, newReport, openScreen, setRoles } from "./helpers";

const NUMBER = /^[A-Z]{2,5}-\d{6}-\d+$/; // 이니셜-yymmdd-n(A-84). 이니셜 값은 시험 계정 설정에 따른다

const rowVersion = async (page: Page, id: string): Promise<number> => (await apiCall(page, "GET", `/experiments/${id}`)).json.data.row_version;

/** 제출한 실험 하나를 API로 만든다. runs가 true면 배합 2행과 결과 값(No.1=10.7)까지 채운다. */
async function submittedExperiment(page: Page, projectId: string, projectCode: string, title: string, purpose: string, runs: boolean) {
  const exp = (await apiCall(page, "POST", "/experiments", { project_id: projectId, work_date: "2026-06-01", title })).json.data;

  expect((await apiCall(page, "PATCH", `/experiments/${exp.id}`, { expected_row_version: await rowVersion(page, exp.id), purpose })).status).toBe(200);

  if (runs) {
    const t = (await apiCall(page, "POST", `/projects/${projectId}/formulation-tables`, { name: "상도", role: "상도", code: "U" })).json.data.id;
    const col = (await apiCall(page, "POST", `/formulation-tables/${t}/columns`, { name: "수지", kind: "NUMBER" })).json.data.id;
    expect((await apiCall(page, "PUT", `/formulation-tables/${t}/unit`, { unit: "g" })).status).toBe(200);

    for (const n of [10, 11]) expect((await apiCall(page, "POST", `/formulation-tables/${t}/rows`, { cells: { [col]: String(n) }, remark: "" })).status).toBe(201);

    const slot = (await apiCall(page, "GET", `/experiments/${exp.id}`)).json.data.slots[0].id;
    expect((await apiCall(page, "POST", `/experiments/${exp.id}/formulation-links`, { expected_row_version: await rowVersion(page, exp.id), slot_id: slot, text: `${projectCode}-U-001~002` })).status).toBe(200);
    const item = (await apiCall(page, "POST", "/measurement-items", { name: `점도${projectCode}`, unit: "cP", kind: "NUMBER", grade_options: [] })).json.data.id;
    expect((await apiCall(page, "PUT", `/experiments/${exp.id}/result-columns`, { expected_row_version: await rowVersion(page, exp.id), template_version_id: null, extra_item_ids: [item] })).status).toBe(200);
    const run = (await apiCall(page, "GET", `/experiments/${exp.id}`)).json.data.runs[0].id;
    expect((await apiCall(page, "POST", `/experiments/${exp.id}/results`, { expected_row_version: await rowVersion(page, exp.id), cells: [{ run_id: run, item_id: item, value: "10.7" }] })).status).toBe(200);
  }

  expect((await apiCall(page, "POST", `/experiments/${exp.id}/submit`, { expected_row_version: await rowVersion(page, exp.id) })).status).toBe(200);

  return { id: String(exp.id), code: String(exp.code) };
}

async function submitFromCard(page: Page, reviewer: string) {
  const card = page.getByRole("article");

  await card.getByRole("button", { name: "제출" }).click();
  const dialog = page.getByRole("dialog", { name: "제출 확인" });

  await dialog.getByLabel("검토자").selectOption({ label: reviewer });
  await dialog.getByRole("button", { name: "제출", exact: true }).click();
}

/** 제출이 성공하면 뜨는 완료 화면 3초를 기다리지 않고 아무 키로 닫는다(AT-157). */
async function dismissCelebrate(page: Page) {
  await page.locator(".celebrate").waitFor({ state: "visible" });
  await page.keyboard.press("Escape");
  await page.locator(".celebrate").waitFor({ state: "hidden" });
}

// T32 / AT-123: 목록 → 새 보고서 → 실험 발췌 → 포함한 실험 → 제출 검사 → 목록·찾기 → 승인 → 정정 V2
test("보고서에 제출한 실험을 발췌해 넣고 제출·승인·정정하며 목록에서 제목·본문·작성자로 찾는다", async ({ page, browser }) => {
  test.setTimeout(45_000); // 완료 화면은 닫아도 단계가 많아 22초쯤 걸린다. 기본 30초는 느린 실행에서 빠듯하다
  await loginAs(page, E2E_USER);
  await setRoles(page, E2E_MEMBER.login, { approver: true });
  const p1 = (await createProject(page, { code: "RPT1", name: "보고서 시험 1" })).json.data.id;
  const p2 = (await createProject(page, { code: "RPT2", name: "보고서 시험 2" })).json.data.id;
  const a = await submittedExperiment(page, p1, "RPT1", "접착력 시험", "접착력 개선 목적", true);
  const b = await submittedExperiment(page, p2, "RPT2", "다른 프로젝트", "다른 프로젝트 실험", false);
  const draftExp = (await apiCall(page, "POST", "/experiments", { project_id: p1, work_date: "2026-06-02", title: "내 초안 실험" })).json.data;

  await openScreen(page, "내 보고서");
  await expect(page.getByRole("heading", { name: "내 보고서", level: 1 })).toBeVisible();
  await expect(page.getByLabel("프로젝트")).toHaveCount(0); // 목록에 프로젝트 필터는 없다(A-86)
  const card = await newReport(page);
  const no = (await card.getAttribute("aria-label"))!.replace("보고서 ", "") /* 번호는 h1이 아니라 경로 줄(A-203) */;

  expect(no).toMatch(NUMBER);
  await expect(card).not.toContainText("(초안)"); // 작성 화면 머리에 제목·초안 표시 없음(A-170)
  await card.getByLabel("제목", { exact: true }).fill("코팅 점도 정리");
  await expect(card.getByRole("status")).toHaveText("서버 저장 완료", { timeout: 8000 });

  const included = card.getByRole("region", { name: "포함한 실험" });

  await expect(included).toContainText("실험을 아직 고르지 않았어요");
  await included.getByRole("button", { name: "실험 불러오기" }).click();
  const dialog = page.getByRole("dialog", { name: "실험 내용 발췌" });
  const search = dialog.getByRole("combobox", { name: "실험 검색" });

  await expect(dialog.getByRole("heading", { name: "실험 검색" })).toBeVisible(); // 행 고르기는 배합·결과 표를 고를 때만 낀다
  await expect(dialog.getByRole("button", { name: "이전" })).toHaveCount(0);
  await search.fill(draftExp.code);
  await expect(dialog.getByRole("option", { name: new RegExp(draftExp.code) })).toHaveCount(0); // 초안 실험은 목록에 없다(A-85)
  await search.fill(a.code);
  await expect(dialog.getByRole("button", { name: "다음" })).toBeDisabled(); // 실험을 고르기 전
  await dialog.getByRole("option", { name: new RegExp(a.code) }).click();
  await dialog.getByRole("button", { name: "다음" }).click();
  await expect(dialog.getByRole("heading", { name: "넣을 부분" })).toBeVisible();
  await dialog.getByRole("checkbox", { name: "목적" }).check();
  await dialog.getByRole("checkbox", { name: "결과 표" }).check();
  await expect(dialog.getByRole("checkbox", { name: "고찰 및 결론" })).toBeDisabled(); // 내용 없음
  await expect(dialog.getByRole("heading", { name: "넣을 부분" })).toBeVisible(); // 결과 표를 고르면 행 고르기 단계가 낀다
  await dialog.getByRole("button", { name: "다음" }).click();
  await expect(dialog.getByRole("heading", { name: "행 고르기" })).toBeVisible();
  await dialog.getByRole("checkbox", { name: /^No\.2/ }).uncheck();
  await dialog.getByRole("button", { name: "다음" }).click();
  await expect(dialog.getByRole("heading", { name: "확인" })).toBeVisible();
  await expect(dialog).toContainText("목적");
  await dialog.getByRole("button", { name: "이전" }).click();
  await expect(dialog.getByRole("checkbox", { name: /^No\.2/ })).not.toBeChecked(); // 이전으로 돌아가도 고른 값이 남는다
  await dialog.getByRole("button", { name: "다음" }).click();
  await dialog.getByRole("button", { name: "본문에 넣기" }).click();
  await expect(dialog).toHaveCount(0);

  const body = card.getByRole("textbox", { name: "본문" });

  await expect(body).toContainText(`출처: 실험 ${a.code}`);
  await expect(body).toContainText("접착력 개선 목적");
  await expect(body.locator("table")).toContainText("10.7");
  await expect(included).toContainText(a.code);

  // 넣은 내용은 평범한 본문이라 고쳐도 저장된다(A-83)
  await body.getByText("접착력 개선 목적").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" 보충");
  // 넣은 직후 바로 쳐도 기존 본문은 그대로다(setContent가 전체 선택을 남기던 문제)
  await expect(body).toContainText("보충");
  await expect(body).toContainText("접착력 개선 목적");
  await expect(body.locator("table")).toContainText("10.7");
  await expect(card.getByRole("status")).toHaveText("서버 저장 완료", { timeout: 8000 });

  await expect(body).toContainText(`출처: 실험 ${a.code}`);
  // 다른 프로젝트 실험은 목록에만 넣는다
  await included.getByRole("button", { name: "실험 불러오기" }).click();
  await dialog.getByRole("combobox", { name: "실험 검색" }).fill(b.code);
  await dialog.getByRole("option", { name: new RegExp(b.code) }).click();
  await dialog.getByRole("button", { name: "다음" }).click();
  await dialog.getByRole("button", { name: "다음" }).click(); // 아무 부분도 안 고르면 행 고르기를 건너뛴다
  await expect(dialog.getByRole("heading", { name: "확인" })).toBeVisible();
  await expect(dialog).toContainText("목록에만 넣어요");
  await dialog.getByRole("button", { name: "목록에만 넣기" }).click();
  await expect(included).toContainText(b.code);
  await expect(body).toContainText(`출처: 실험 ${a.code}`);

  // 빼도 본문에 넣은 내용은 남는다
  await included.getByRole("button", { name: new RegExp(`${b.code} 빼기`) }).click();
  const removing = page.getByRole("dialog", { name: /실험을 목록에서 뺄까요\?/ });

  await expect(removing).toContainText("목록에서만 빠져요. 본문에 넣은 내용과 첨부는 남아요.");
  await removing.getByRole("button", { name: "빼기", exact: true }).click();
  await expect(included).toContainText(a.code); await expect(included).not.toContainText(b.code);
  await expect(body).toContainText(`출처: 실험 ${a.code}`);

  // 결과 요약이 없으면 제출 오류, 채우면 제출
  const reviewer = `${E2E_MEMBER.display} (${E2E_MEMBER.login})`;

  await submitFromCard(page, reviewer);
  await expect(page.getByRole("dialog", { name: "제출 확인" }).getByRole("alert")).toBeVisible();
  await page.getByRole("dialog", { name: "제출 확인" }).getByRole("button", { name: "취소" }).click();
  await card.getByLabel("결과 요약").fill("1200 cP");
  await expect(card.getByRole("status")).toHaveText("서버 저장 완료", { timeout: 8000 });
  await submitFromCard(page, reviewer);
  await dismissCelebrate(page);
  await expect(card).toContainText("제출됨 · v1 검토 대기");

  // 목록(A-201): 이름이 첫 열(첫 판 _V1은 빼고 번호는 아래 작은 글자), 상태는 배지. 본문 글자·작성자로 찾는다
  await openScreen(page, "내 보고서");
  await page.getByRole("button", { name: "보고서 새로 고침" }).click(); // 탭은 상태를 유지하므로 목록을 다시 읽는다(A-98)
  const row = page.getByRole("row", { name: new RegExp(no) });

  await expect(row.getByRole("link")).toHaveText("코팅 점도 정리");
  await expect(row.getByRole("cell").first()).toContainText(no);
  await expect(row.locator(".badge.info")).toHaveText("검토 중");
  await page.getByPlaceholder("제목·번호·본문").fill("접착력 개선 목적");
  await expect(row).toBeVisible();
  await page.getByPlaceholder("제목·번호·본문").fill("존재하지않는글자");
  await expect(page.getByText("조건에 맞는 보고서가 없어요.")).toBeVisible();
  await page.getByPlaceholder("제목·번호·본문").fill("");

  // T48-a: 찾기 칸 이름은 검색어·작성자·from·to, `내 것만`은 없다
  const find = page.locator("section.panel").filter({ has: page.getByLabel("검색어") });

  await expect(find.getByLabel("검색어")).toBeVisible();
  // 날짜 범위는 보이는 이름 없이 `~`로 잇는다(이름은 낭독기용)
  await expect(find.getByLabel("만든 날 시작", { exact: true })).toHaveAttribute("type", "date");
  await expect(find.getByLabel("만든 날 끝", { exact: true })).toHaveAttribute("type", "date");
  await expect(find.getByRole("group", { name: "만든 날" })).toHaveText("~");
  await expect(find.getByText(/^(from|to)$/)).toHaveCount(0);
  await expect(find.getByText("내 것만")).toHaveCount(0);
  await expect(find.getByRole("checkbox")).toHaveCount(0);
  await page.getByLabel("작성자").selectOption({ label: E2E_USER.display });
  await expect(row).toBeVisible();

  // 승인 → 작성자 정정 → V2
  const member = await (await browser.newContext()).newPage();

  await loginAs(member, E2E_MEMBER);
  await decideVia(member, no, "APPROVE");
  await page.reload(); // 목록은 열 때 읽으므로 승인 뒤 다시 연다
  await page.getByRole("link", { name: `${no} 정정` }).click();
  await page.getByRole("article").getByRole("button", { name: "정정", exact: true }).click();
  const amend = page.getByRole("dialog", { name: "확정된 보고서를 정정할까요?" });

  await amend.getByLabel("정정 사유").fill("수치 보완");
  await amend.getByRole("button", { name: "정정 시작" }).click();
  await expect(page.getByRole("article")).toContainText("정정 작성 중 · 기존 v1 확정");
  await page.getByRole("article").getByLabel("결과 요약").fill("1250 cP");
  await expect(page.getByRole("article").getByRole("status")).toHaveText("서버 저장 완료", { timeout: 8000 });
  await submitFromCard(page, reviewer);
  await dismissCelebrate(page);
  await expect(page.getByRole("article")).toContainText("제출됨 · v2 검토 대기");

  await page.goto(`/#/notes/${new URL(page.url()).hash.split("/")[2]}`);
  const list = page.getByRole("list", { name: "개정본" });

  await expect(list).toContainText("v1 · 승인");
  await expect(list).toContainText("v2 · 검토 대기");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("코팅 점도 정리"); // 이름은 h1(A-206) // 제목은 개정본 줄이 아니라 h2에(A-170)

  // 둘째 보고서는 같은 이니셜·같은 날이면 번호가 이어지고, 남의 초안은 다른 사용자 목록에 없다
  const second = (await (await newReport(page)).getAttribute("aria-label"))!.replace("보고서 ", "") /* 번호는 h1이 아니라 경로 줄(A-203) */;

  expect(second).not.toBe(no);
  expect(second.split("-").slice(0, 2)).toEqual(no.split("-").slice(0, 2));
  await member.goto("/#/daily");
  await expect(member.getByRole("heading", { name: "내 보고서", level: 1 })).toBeVisible();
  await expect(member.getByRole("row", { name: new RegExp(no) })).toBeVisible(); // 제출된 보고서는 모두 본다
  await expect(member.getByRole("row", { name: new RegExp(second) })).toHaveCount(0); // 남의 초안은 없다
});

// T32: 키보드만으로 발췌 창을 열고 체크해 넣고, Esc로 닫는다
test("발췌 창은 키보드만으로 열고 체크해 넣을 수 있고 Esc로 닫힌다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const p = (await createProject(page, { code: "RPT3", name: "키보드" })).json.data.id;
  const x = await submittedExperiment(page, p, "RPT3", "키보드 시험", "키보드 목적", false);
  const card = await newReport(page);
  const open = card.getByRole("button", { name: "실험 불러오기" });

  await open.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "실험 내용 발췌" });

  await expect(dialog).toBeVisible(); // 창이 뜨기 전에 Esc를 누르면 닫힘 확인이 먼저 통과하고 창이 뒤늦게 뜬다
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // 닫힌 직후의 Enter가 CI에서 가끔 먹히지 않는다: 창이 뜰 때까지 키보드로 다시 연다
  await expect(async () => {
    if (await dialog.count()) return;
    await open.focus();
    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(dialog.getByRole("combobox")).toBeFocused(); // 창이 포커스를 옮기기 전에 치면 글자가 사라진다
  await page.keyboard.type(x.code);
  await dialog.getByRole("option", { name: new RegExp(x.code) }).waitFor();
  await page.keyboard.press("Escape"); // 제안 목록만 닫고 창은 남는다
  await expect(dialog).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "다음" }).click();
  await expect(dialog.getByRole("checkbox", { name: "목적" })).toBeFocused(); // 단계가 열리면 포커스가 본문으로 간다
  await page.keyboard.press("Space"); // 목적
  await expect(dialog.getByRole("checkbox", { name: "목적" })).toBeChecked();
  await dialog.getByRole("button", { name: "다음" }).click();
  await dialog.getByRole("button", { name: "본문에 넣기" }).focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(card.getByRole("textbox", { name: "본문" })).toContainText("키보드 목적");
});

// T32: 이니셜이 없는 Author는 새 보고서에서 안내 문구를 본다(AT-124). 이니셜은 서버가 거부하는 값으로 시험하지 않는다.
test("서버가 이니셜 없음으로 거부하면 새 보고서 화면이 안내 문구를 알림으로 보인다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  let rejected!: () => void;
  const afterReject = new Promise<void>((r) => (rejected = r));

  await page.route(/\/api\/v1\/notes$/, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ error: { code: "VALIDATION_ERROR", message: "입력 오류", fields: { initials: "이니셜이 없어 보고서 번호를 만들 수 없어요. 관리자에게 이니셜 지정을 요청하세요." } } }) });
    rejected();
  });

  // 목록 응답이 거부보다 늦게 와도 거부 안내가 지워지지 않는다(CI에서 순서에 따라 깨지던 경합)
  await page.route(/\/api\/v1\/notes\?/, async (route) => {
    await afterReject;
    await route.continue();
  });
  await page.goto("/#/daily");
  const listed = page.waitForResponse(/\/api\/v1\/notes\?/);
  await page.getByRole("button", { name: "새 보고서" }).click();
  await listed;
  await expect(page.getByRole("alert")).toContainText("관리자에게 이니셜 지정을 요청하세요.");
});
