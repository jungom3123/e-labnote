import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, openScreen, submitVia } from "./helpers";

// AT-081 (A-33): 알림 설정 — 배지, 보기 방식, 검토 요청은 끌 수 없음.
test("알림 설정으로 메뉴 배지와 보기 방식을 바꾸고, 검토 요청 알림은 끌 수 없다", async ({ browser }) => {
  const writer = await (await browser.newContext()).newPage();
  await loginAs(writer, E2E_USER);
  const projectId = (await createProject(writer, { code: "NTF-1", name: "알림" })).json.data.id;
  const m = (await apiCall(writer, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  const g = (await apiCall(writer, "GET", `/users/${m.id}/permission-grants`)).json.data;
  await apiCall(writer, "PUT", `/users/${m.id}/permission-grants`, {
    grants: [...g.grants, ...["notes.review", "notes.read"].map((action) => ({ action, scope_type: "PROJECT", scope_id: projectId, ownership: "ANY" }))],
    expected_authz_epoch: g.authz_epoch, reason: "알림 시험",
  });
  const c = (await apiCall(writer, "POST", "/notes", { project_id: projectId, work_date: "2026-07-05" })).json.data;

  const s = (await apiCall(writer, "PATCH", `/notes/${c.note_id}/draft`, {
    __ifMatch: c.etag, title: "알림 설정 노트", result_summary: "결과",
    primary_experiment_state: "NONE", experiment_none_reason: "NON_EXPERIMENT", primary_formulation_state: "NONE", formulation_none_reason: "NON_EXPERIMENT",
  })).json.data;

  await submitVia(writer, c.note_id, s.draft_version, m.id, E2E_USER.password);

  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);
  await expect(member.getByRole("navigation", { name: "모든 화면" }).getByRole("link", { name: /^알림/ }).getByLabel(/안 읽은 알림 \d+건/)).toBeVisible();
  await openScreen(member, "알림");

  await member.getByText("알림 설정", { exact: true }).click();
  await expect(member.getByRole("checkbox", { name: "검토 요청 알림(끌 수 없음)" })).toBeDisabled();
  await member.getByLabel("보기 방식").selectOption("TIME");
  await member.getByRole("checkbox", { name: "메뉴에 안 읽은 알림 수 표시" }).uncheck();
  await member.getByRole("button", { name: "설정 저장" }).click();
  await expect(member.getByText("알림 설정을 저장했습니다.")).toBeVisible();
  await expect(member.getByRole("region", { name: "시간순 알림" })).toContainText("NTF-1-0001 · 검토 요청");

  await openScreen(member, "노트 찾기"); // 다른 화면으로 가면 배지를 다시 읽는다
  await expect(member.getByRole("link", { name: "알림", exact: true })).toBeVisible();
  await expect(member.getByLabel(/안 읽은 알림/)).toHaveCount(0);

  const muted = await apiCall(member, "PUT", "/notifications/preferences", { muted_kinds: ["REVIEW_REQUESTED"] });
  expect(muted.status).toBe(422);
});

test("암호 재설정 요청 알림에서 바로 링크를 발급한다", async ({ browser }) => {
  const member = await (await browser.newContext()).newPage();
  await member.goto("/");
  await member.getByRole("button", { name: "암호를 잊었어요" }).click();
  await member.getByLabel("로그인명").fill(E2E_MEMBER.login);
  await member.getByRole("button", { name: "재설정 요청" }).click();
  await expect(member.getByRole("status")).toBeVisible();

  const manager = await (await browser.newContext()).newPage();
  await loginAs(manager, E2E_USER);
  await openScreen(manager, "알림");
  const item = manager.getByRole("listitem").filter({ hasText: `암호 재설정 요청 · ${E2E_MEMBER.display} (${E2E_MEMBER.login})` });
  await expect(item).toContainText("처리 필요");
  await item.getByRole("button", { name: "링크 발급" }).click();
  await expect(item.getByLabel("재설정 링크", { exact: true })).toHaveValue(/#\/reset-password\?uid=.+&token=.+/);
  await expect(item).toContainText("이미 처리됨");
});
