import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, decideVia, loginAs, submitVia } from "./helpers";

// T18 / AT-066: 확정 노트를 바탕으로 새 노트를 만들면 새 번호이고 결과·검토 상태는 비어 있다.
test("확정 노트를 새 실험으로 복제하면 새 노트 번호가 생기고 결과는 비어 있다", async ({ browser }) => {
  const writer = await (await browser.newContext()).newPage();
  await loginAs(writer, E2E_USER);
  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);

  const projectId = (await apiCall(writer, "POST", "/projects", { code: "CPY-1", name: "복제" })).json.data.id;
  const m = (await apiCall(writer, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  const g = (await apiCall(writer, "GET", `/users/${m.id}/permission-grants`)).json.data;
  await apiCall(writer, "PUT", `/users/${m.id}/permission-grants`, {
    grants: [...g.grants, ...["notes.review", "notes.read"].map((action) => ({ action, scope_type: "PROJECT", scope_id: projectId, ownership: "ANY" }))],
    expected_authz_epoch: g.authz_epoch, reason: "복제 시험",
  });
  const created = (await apiCall(writer, "POST", "/notes", { project_id: projectId, work_date: "2026-07-02" })).json.data;

  const saved = (await apiCall(writer, "PATCH", `/notes/${created.note_id}/draft`, {
    __ifMatch: created.etag, title: "점도 측정", purpose: "기준 배합 비교", result_summary: "1200 cP",
    primary_experiment_state: "NONE", experiment_none_reason: "NON_EXPERIMENT",
    primary_formulation_state: "NONE", formulation_none_reason: "NON_EXPERIMENT",
  })).json.data;

  await submitVia(writer, created.note_id, saved.draft_version, m.id, E2E_USER.password);
  await decideVia(member, "CPY-1", "APPROVE", E2E_MEMBER.password);

  await writer.goto(`/#/notes/${created.note_id}`);
  await writer.getByText("이 노트를 바탕으로 새 노트 만들기").click();
  await writer.getByLabel("새 노트 업무일").fill("2026-07-03");
  await writer.getByRole("button", { name: "새 실험으로 복제(실험번호 다시 선택)" }).click();
  await expect(writer.locator("main").getByRole("status")).toContainText("CPY-1-0002 초안을 만들었습니다");

  await writer.goto("/#/daily");
  await writer.getByLabel("업무일").fill("2026-07-03");
  const card = writer.getByRole("article", { name: /CPY-1-0002/ });
  await expect(card.getByLabel("제목", { exact: true })).toHaveValue("점도 측정");
  await expect(card.getByLabel("결과 요약")).toHaveValue("");
  await expect(card.getByLabel("실험번호")).toHaveValue("UNSET");
});
