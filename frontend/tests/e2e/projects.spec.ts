import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, grantAuthorToSelf, loginAs, openScreen } from "./helpers";

test("폴더·프로젝트를 만들고 이동해도 코드가 유지되며 종료할 수 있다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "프로젝트");
  await expect(page.getByRole("button", { name: /공통 업무/ })).toBeVisible();

  await page.getByLabel("새 폴더 이름").fill("분석팀");
  await page.getByRole("button", { name: "폴더 추가" }).click();

  await page.getByLabel("프로젝트 코드").fill("E2E-001");
  await page.getByLabel("프로젝트 이름").fill("시험 프로젝트");
  await page.getByLabel("생성 위치").selectOption({ label: "분석팀" });
  await page.getByRole("button", { name: "프로젝트 생성" }).click();

  const tree = page.getByRole("navigation", { name: "프로젝트 폴더" });
  await expect(tree.getByRole("group", { name: "분석팀" }).getByRole("button", { name: /E2E-001/ })).toBeVisible();

  await tree.getByRole("button", { name: /E2E-001/ }).click();
  const detail = page.getByRole("region", { name: "프로젝트 상세" });
  await detail.getByLabel("폴더").selectOption({ label: "미분류" });
  await detail.getByRole("button", { name: "폴더 이동" }).click();
  await expect(tree.getByRole("group", { name: "미분류" }).getByRole("button", { name: /E2E-001/ })).toBeVisible();
  await expect(detail).toContainText("코드 E2E-001");

  await detail.getByLabel("상태 변경 사유").fill("과제 종료");
  await detail.getByRole("button", { name: "종료" }).click();
  await expect(detail).toContainText("상태 종료");
});

test("권한 화면에서 프로젝트를 목록으로 고른다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "사용자·권한");
  await page.getByLabel("대상 사용자").selectOption({ index: 1 });
  await page.getByLabel("범위").selectOption("PROJECT");
  await page.getByLabel("프로젝트", { exact: true }).selectOption({ label: "COMMON · 공통 업무" });
  await expect(page.getByRole("checkbox", { name: "노트 열람" })).toBeVisible();
});

test("배합번호 형식을 고르면 행 추가 시 번호가 이어서 발급되고, 발급 뒤에는 형식을 바꿀 수 없다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "프로젝트");
  await page.getByLabel("프로젝트 코드").fill("FMT-1");
  await page.getByLabel("프로젝트 이름").fill("번호 형식");
  await page.getByLabel("배합번호 형식").selectOption("F");
  await page.getByRole("button", { name: "프로젝트 생성" }).click();
  const tree = page.getByRole("navigation", { name: "프로젝트 폴더" });
  await tree.getByRole("button", { name: /FMT-1/ }).click();

  const project = (await apiCall(page, "GET", "/projects")).json.data.find((p: { code: string }) => p.code === "FMT-1");
  expect(project.formulation_format).toBe("F");
  await grantAuthorToSelf(page, project.id); // 배합번호 발급은 notes.create(Author)가 필요하고 생성자는 자동으로 받지 않는다(A-47)
  const codes = [];

  for (let i = 0; i < 2; i++) codes.push((await apiCall(page, "POST", `/projects/${project.id}/formulation-numbers`, {})).json.data.code);
  expect(codes).toEqual(["F1", "F2"]);

  const detail = page.getByRole("region", { name: "프로젝트 상세" });
  await detail.getByLabel("배합번호 형식").selectOption("HASH");
  await detail.getByRole("button", { name: "형식 저장" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
});

test("관리자는 작성 중 노트를 내용 없이 번호로 보고 다른 Author에게 인계한다 (AT-051)", async ({ browser }) => {
  const admin = await (await browser.newContext()).newPage();
  await loginAs(admin, E2E_USER);
  const projectId = (await createProject(admin, { code: "HO-1", name: "인계" })).json.data.id;
  const users = (await apiCall(admin, "GET", "/users")).json.data;
  const m = users.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  const g = (await apiCall(admin, "GET", `/users/${m.id}/permission-grants`)).json.data;
  await apiCall(admin, "PUT", `/users/${m.id}/permission-grants`, {
    grants: [...g.grants, { action: "notes.create", scope_type: "PROJECT", scope_id: projectId, ownership: "ANY" },
      ...["notes.edit", "notes.draft.read"].map((action) => ({ action, scope_type: "PROJECT", scope_id: projectId, ownership: "SELF" }))],
    expected_authz_epoch: g.authz_epoch, reason: "인계 시험",
  });
  const created = (await apiCall(admin, "POST", "/notes", { project_id: projectId, work_date: "2026-05-01" })).json.data;
  await apiCall(admin, "PATCH", `/notes/${created.note_id}/draft`, { __ifMatch: created.etag, title: "숨겨야 할 초안 제목" });

  await openScreen(admin, "프로젝트");
  await admin.getByRole("navigation", { name: "프로젝트 폴더" }).getByRole("button", { name: /HO-1/ }).click();
  const box = admin.getByRole("region", { name: "담당 인계" });
  await expect(box).toContainText(`담당 ${E2E_USER.display}`);
  await expect(box).not.toContainText("숨겨야 할 초안 제목");
  await box.getByLabel("새 담당자").selectOption({ label: E2E_MEMBER.display });
  await box.getByLabel("인계 사유").fill("담당 변경");
  await box.getByRole("button", { name: "인계" }).click();
  await expect(box).toContainText(`작성 ${E2E_USER.display} · 담당 ${E2E_MEMBER.display}`);

  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);
  expect((await apiCall(member, "GET", `/notes/${created.note_id}/draft`)).status).toBe(200);
});
