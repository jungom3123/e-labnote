import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, decideVia, loginAs, submitVia } from "./helpers";

test("특정 버전 링크로 같은 스냅샷을 열고, 권한 범위 안에서 내보내기를 만든다", async ({ browser }) => {
  const writer = await (await browser.newContext({ acceptDownloads: true })).newPage();
  await loginAs(writer, E2E_USER);
  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);

  const projectId = (await createProject(writer, { code: "EXP-1", name: "내보내기" })).json.data.id;
  const users = (await apiCall(writer, "GET", "/users")).json.data;
  const m = users.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  const g = (await apiCall(writer, "GET", `/users/${m.id}/permission-grants`)).json.data;
  await apiCall(writer, "PUT", `/users/${m.id}/permission-grants`, {
    grants: [...g.grants, ...["notes.review", "notes.read"].map((action) => ({ action, scope_type: "PROJECT", scope_id: projectId, ownership: "ANY" }))],
    expected_authz_epoch: g.authz_epoch, reason: "내보내기 시험",
  });
  // 작성자에게 프로젝트 내보내기 권한 부여(생성자 기본 권한에는 없다)
  const me = (await apiCall(writer, "GET", "/me")).json.data;
  const mg = (await apiCall(writer, "GET", `/users/${me.id}/permission-grants`)).json.data;
  await apiCall(writer, "PUT", `/users/${me.id}/permission-grants`, {
    grants: [...mg.grants, { action: "exports.create", scope_type: "PROJECT", scope_id: projectId, ownership: "ANY" }],
    expected_authz_epoch: mg.authz_epoch, reason: "내보내기 권한",
  });
  const created = (await apiCall(writer, "POST", "/notes", { project_id: projectId, work_date: "2026-05-01" })).json.data;

  const saved = (await apiCall(writer, "PATCH", `/notes/${created.note_id}/draft`, {
    __ifMatch: created.etag, title: "내보낼 기록", result_summary: "결과 980",
    primary_experiment_state: "NONE", experiment_none_reason: "ONE_OFF", primary_formulation_state: "NONE", formulation_none_reason: "ONE_OFF",
  })).json.data;

  await submitVia(writer, created.note_id, saved.draft_version, m.id, E2E_USER.password);
  await decideVia(member, "EXP-1", "APPROVE", E2E_MEMBER.password);
  const revId = (await apiCall(writer, "GET", `/notes/${created.note_id}/revisions`)).json.data[0].id;

  // 특정 버전 링크
  await writer.goto(`/#/notes/${created.note_id}/revisions/${revId}`);
  const current = writer.getByRole("region", { name: "선택한 개정본" });
  await expect(current).toContainText("v1 · 내보낼 기록");
  await expect(writer.getByRole("button", { name: "이 버전 링크 복사" })).toBeVisible();

  // 링크만 가진 사용자에게는 권한이 생기지 않는다
  const outsider = await (await browser.newContext()).newPage();
  await loginAs(outsider, E2E_MEMBER);
  await apiCall(writer, "PUT", `/users/${m.id}/permission-grants`, {
    grants: g.grants, expected_authz_epoch: g.authz_epoch + 1, reason: "검토 끝, 권한 회수",
  });
  await outsider.goto(`/#/notes/${created.note_id}/revisions/${revId}`);
  await expect(outsider.getByRole("alert")).toHaveText("이 기록을 볼 수 없습니다.");
  await expect(outsider.getByText("내보낼 기록")).toHaveCount(0);

  // 내보내기
  const panel = writer.getByRole("region", { name: "내보내기" });
  await panel.getByLabel("이력 포함").check();
  await panel.getByRole("button", { name: "내보내기 만들기" }).click();
  await expect(panel.getByRole("status")).toContainText("일반 내보내기 · 준비됨", { timeout: 15000 });
  const download = writer.waitForEvent("download");
  await panel.getByRole("link", { name: "패키지 내려받기" }).click();
  expect((await download).suggestedFilename()).toMatch(/^eln-export-.+\.zip$/);
});
