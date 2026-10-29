import { expect, Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, openScreen, submitVia } from "./helpers";

const MEMBER = `${E2E_MEMBER.display} (${E2E_MEMBER.login})`;

/** 관리자로 사용자·권한 화면을 열고 시험구성원을 고른다. */
async function openMember(page: Page) {
  await openScreen(page, "사용자·권한");
  await page.getByRole("navigation", { name: "사용자", exact: true }).getByRole("button", { name: MEMBER, exact: true }).click();
  await expect(page.getByRole("heading", { name: MEMBER })).toBeVisible();
}

async function saveWith(page: Page, reason: string) {
  await page.getByLabel("변경 사유").fill(reason);
  await page.getByRole("button", { name: "저장", exact: true }).click();
}

async function assignProjectRole(page: Page, code: string, role: string) {
  await page.getByLabel(`${code} 역할`).selectOption({ label: role });
  await saveWith(page, `${code} ${role} 지정`);
  await expect(page.locator("main").getByRole("status")).toHaveText("저장했습니다.");
}

test("Manager가 사용자에게 프로젝트 Author를 지정하면 그 사용자가 노트를 쓸 수 있다 (AT-086)", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  await createProject(page, { code: "PR-1", name: "역할 지정" });
  await openMember(page);
  await page.getByLabel("PR-1 역할").selectOption({ label: "Author" });
  await page.getByRole("button", { name: "미리보기" }).click();
  await expect(page.getByRole("region", { name: "적용 결과" })).toContainText("노트 작성");
  await saveWith(page, "프로젝트 합류");
  await expect(page.locator("main").getByRole("status")).toHaveText("저장했습니다.");

  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);
  const write = member.getByRole("navigation", { name: "모든 화면" }).getByRole("link", { name: "노트 쓰기" });
  await expect(write).not.toHaveAttribute("aria-disabled", "true");
  await write.click();
  await member.getByRole("button", { name: "노트 추가" }).click();
  await member.getByRole("article").filter({ hasText: "프로젝트를 선택하면" }).last().getByLabel("프로젝트").selectOption({ label: "PR-1 · 역할 지정" });
  await expect(member.getByRole("article", { name: /PR-1/ }).last()).toContainText(/PR-1-0001/);
});

test("권한이 없는 사용자는 권한 관리 메뉴가 흐리게 막혀 있고 API도 거부된다", async ({ page }) => {
  await loginAs(page, E2E_MEMBER);
  const menu = page.getByRole("navigation", { name: "모든 화면" }).getByRole("link", { name: "사용자·권한" });
  await expect(menu).toHaveAttribute("aria-disabled", "true");
  await menu.click({ force: true }); // aria-disabled는 Playwright가 기다리므로 force로 실제 클릭
  await expect(page.getByText("접근 권한이 없는 화면입니다.")).toBeVisible();
  await expect(page).toHaveURL(/\/(#\/)?$/);
  const status = await page.evaluate(async () => (await fetch("/api/v1/users")).status);
  expect(status).toBe(403);
});

test("Custom으로 Approver의 의견 작성을 빼면 API가 거부한다 (AT-087)", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  const projectId = (await createProject(page, { code: "PR-2", name: "의견 회수" })).json.data.id;
  await openMember(page);
  await assignProjectRole(page, "PR-2", "Approver");

  await page.getByRole("button", { name: "PR-2", exact: true }).click();
  await expect(page.getByRole("button", { name: "PR-2", exact: true })).toHaveAttribute("aria-current", "true");
  const table = page.getByRole("table", { name: "PR-2 권한" });
  const tri = table.getByRole("button", { name: /^의견 작성 Custom/ });
  await expect(tri).toHaveAccessibleName("의견 작성 Custom: 없음");
  await tri.click();
  await tri.click();
  await expect(tri).toHaveAccessibleName("의견 작성 Custom: 뺌");
  await saveWith(page, "의견 작성 회수");
  await expect(page.locator("main").getByRole("status")).toHaveText("저장했습니다.");
  await expect(table.getByRole("cell", { name: "의견 작성 요약: 없음" })).toBeVisible();

  // 작성자가 노트를 만들어 시험구성원에게 제출한다
  const m = (await apiCall(page, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);

  const created = (await apiCall(page, "POST", "/notes", { project_id: projectId, work_date: "2026-05-01" })).json.data;

  const saved = (await apiCall(page, "PATCH", `/notes/${created.note_id}/draft`, {
    __ifMatch: created.etag, title: "의견 회수 기록", result_summary: "결과",
    primary_experiment_state: "NONE", experiment_none_reason: "ONE_OFF", primary_formulation_state: "NONE", formulation_none_reason: "ONE_OFF",
  })).json.data;

  await submitVia(page, created.note_id, saved.draft_version, m.id, E2E_USER.password);

  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);
  expect((await apiCall(member, "POST", `/notes/${created.note_id}/comments`, { text: "x" })).status).toBe(403);
});

test("Author 역할에서 정정 작성을 빼면 다른 Author의 요약에서 사라진다 (AT-088)", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await createProject(page, { code: "PR-3", name: "역할 편집" });
  await openMember(page);
  await assignProjectRole(page, "PR-3", "Author");
  await page.getByRole("button", { name: "PR-3", exact: true }).click();
  const table = page.getByRole("table", { name: "PR-3 권한" });
  await expect(table.getByRole("cell", { name: "새 정정 초안 작성 요약: 허용" })).toBeVisible();
  // 역할 줄이 본인(SELF) 범위면 열에 "본인"을 붙인다
  await expect(table.getByRole("row", { name: /^작업 초안 수정/ }).getByRole("img", { name: "Author 역할로 허용(본인)" })).toBeVisible();

  const editAuthor = async (checked: boolean, reason: string) => {
    await table.getByRole("button", { name: "Author 역할 편집" }).click();
    const dialog = page.getByRole("dialog", { name: "Author 역할 편집" });
    await dialog.getByRole("checkbox", { name: "새 정정 초안 작성" }).setChecked(checked);
    await dialog.getByLabel("변경 사유").fill(reason);
    await dialog.getByRole("button", { name: "저장" }).click();
    await expect(dialog).toBeHidden();
  };

  try {
    await editAuthor(false, "정정 작성 회수 시험");
    await expect(table.getByRole("cell", { name: "새 정정 초안 작성 요약: 없음" })).toBeVisible();
    // 다른 시험이 같은 DB를 쓰므로 역할을 되돌린다
    await editAuthor(true, "정정 작성 복구");
    await expect(table.getByRole("cell", { name: "새 정정 초안 작성 요약: 허용" })).toBeVisible();
  } finally {
    const author = (await apiCall(page, "GET", "/roles")).json.data.roles.find((r: { name: string }) => r.name === "AUTHOR");

    if (!author.grants.some((g: { action: string }) => g.action === "notes.amend")) {
      await apiCall(page, "PUT", "/roles/AUTHOR", {
        grants: [...author.grants, { action: "notes.amend", ownership: "ANY" }], expected_version: author.version, reason: "e2e 복구",
      });
    }
  }
});

test("Author인 사용자에게 Custom으로 검토를 더하면 서버 문구가 보인다 (AT-089)", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await createProject(page, { code: "PR-4", name: "겸임 금지" });
  await openMember(page);
  await assignProjectRole(page, "PR-4", "Author");
  await page.getByRole("button", { name: "PR-4", exact: true }).click();
  await page.getByRole("table", { name: "PR-4 권한" }).getByRole("button", { name: "검토·승인·반려 Custom: 없음" }).click();
  await saveWith(page, "검토 겸임 시도");
  await expect(page.getByRole("alert")).toContainText("함께 줄 수 없습니다");
});
