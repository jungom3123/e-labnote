import { devices, expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs, openScreen, submitVia } from "./helpers";

test("모바일은 검토 전용: 검토·의견은 되고 작성·수정은 직접 API로도 막힌다", async ({ browser }) => {
  const writer = await (await browser.newContext()).newPage();
  await loginAs(writer, E2E_USER);
  const projectId = (await apiCall(writer, "POST", "/projects", { code: "MOB-1", name: "모바일" })).json.data.id;
  const users = (await apiCall(writer, "GET", "/users")).json.data;
  const m = users.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  const g = (await apiCall(writer, "GET", `/users/${m.id}/permission-grants`)).json.data;
  await apiCall(writer, "PUT", `/users/${m.id}/permission-grants`, {
    grants: [...g.grants, ...["notes.review", "notes.read", "comments.write"].map((action) => ({ action, scope_type: "PROJECT", scope_id: projectId, ownership: "ANY" }))],
    expected_authz_epoch: g.authz_epoch, reason: "모바일 검토",
  });
  const created = (await apiCall(writer, "POST", "/notes", { project_id: projectId, work_date: "2026-04-01" })).json.data;

  const saved = (await apiCall(writer, "PATCH", `/notes/${created.note_id}/draft`, {
    __ifMatch: created.etag, title: "모바일 검토 대상", result_summary: "표가 넓은 결과",
    primary_experiment_state: "NONE", experiment_none_reason: "ONE_OFF", primary_formulation_state: "NONE", formulation_none_reason: "ONE_OFF",
  })).json.data;

  await submitVia(writer, created.note_id, saved.draft_version, m.id, E2E_USER.password);

  const phone = await (await browser.newContext({ ...devices["iPhone 13"] })).newPage();
  await loginAs(phone, E2E_MEMBER);
  await expect(phone.getByRole("status", { name: "세션 모드" })).toContainText("검토 전용");
  // 검토 전용(A-46): 쓰기·자료·관리 화면은 흐리게 막혀 있고 누르면 안내만 한다
  const grid = phone.getByRole("navigation", { name: "모든 화면" });
  await expect(grid.getByRole("link")).toHaveCount(12);
  await expect(grid.getByRole("link", { name: "노트 찾기" })).not.toHaveAttribute("aria-disabled", /.*/);

  for (const name of ["노트 쓰기", "프로젝트", "사용자·권한"]) await expect(grid.getByRole("link", { name })).toHaveAttribute("aria-disabled", "true");
  await grid.getByRole("link", { name: "프로젝트" }).click({ force: true }); // aria-disabled는 Playwright가 기다리므로 force로 실제 클릭
  await expect(phone.getByText("검토 전용 모드에서는 열 수 없는 화면입니다.")).toBeVisible();
  await expect(phone).toHaveURL(/\/(#\/)?$/);

  await openScreen(phone, "검토하기");
  await phone.getByRole("button", { name: /MOB-1-0001 v1/ }).click();
  const review = phone.getByRole("region", { name: "검토 대상" });
  await expect(review).toContainText("모바일 검토 대상");
  // 페이지 전체가 가로로 넘치지 않는다(넓은 표는 자체 스크롤)
  expect(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

  const blocked = await apiCall(phone, "POST", "/notes", { project_id: projectId });
  expect(blocked.status).toBe(403);
  expect(blocked.json.error.code).toBe("MODE_RESTRICTED");

  await review.getByLabel("암호 재확인").fill(E2E_MEMBER.password);
  await review.getByRole("button", { name: "승인" }).click();
  await expect(phone.getByRole("status", { name: "검토 결과" })).toHaveText("승인했습니다.");
});
