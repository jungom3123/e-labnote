import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, openScreen, setRoles } from "./helpers";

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

test("관리자는 작성 중 노트를 내용 없이 번호로 보고 다른 Author에게 인계한다 (AT-051)", async ({ browser }) => {
  const admin = await (await browser.newContext()).newPage();
  await loginAs(admin, E2E_USER);
  const projectId = (await createProject(admin, { code: "HO-1", name: "인계" })).json.data.id;
  await setRoles(admin, E2E_MEMBER.login, { author: true }); // 인계 후보는 Author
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

// AT-090: 프로젝트는 누구나 만들지만 역할은 생기지 않는다. Author는 어느 프로젝트에든 쓴다. 상태 변경은 Manager만.
test("프로젝트를 만들어도 역할은 생기지 않고, Author는 어느 프로젝트에든 쓴다. 보관·종료는 Manager만 보인다", async ({ page }) => {
  const admin = await (await page.context().browser()!.newContext()).newPage();
  await loginAs(admin, E2E_USER);
  // 앞선 spec 상태와 무관하게 Approver(Manager 아님)에서 시작한다
  await setRoles(admin, E2E_MEMBER.login, { manager: false, approver: true });
  await loginAs(page, E2E_MEMBER);
  await openScreen(page, "프로젝트");
  await page.getByLabel("프로젝트 코드").fill("OPEN-1");
  await page.getByLabel("프로젝트 이름").fill("누구나 생성");
  await page.getByRole("button", { name: "프로젝트 생성" }).click();
  const tree = page.getByRole("navigation", { name: "프로젝트 폴더" });
  await tree.getByRole("button", { name: /OPEN-1/ }).click();
  const detail = page.getByRole("region", { name: "프로젝트 상세" });
  await expect(detail.getByLabel("상태 변경 사유")).toHaveCount(0);

  const project = (await apiCall(page, "GET", "/projects")).json.data.find((p: { code: string }) => p.code === "OPEN-1");
  const caps = (await apiCall(page, "GET", "/me/capabilities")).json.data;
  expect(caps.roles).toEqual({ manager: false, approver: true, author: false });
  expect((await apiCall(page, "POST", "/notes", { project_id: project.id, work_date: "2026-05-02" })).status).toBe(403);

  await setRoles(admin, E2E_MEMBER.login, { author: true }); // 이후 spec을 위해 Author로 복원
  expect((await apiCall(page, "POST", "/notes", { project_id: project.id, work_date: "2026-05-02" })).status).toBe(201);
});
