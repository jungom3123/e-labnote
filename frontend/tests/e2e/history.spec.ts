import { expect, Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs } from "./helpers";

async function submitVia(page: Page, noteId: string, version: number, reviewerId: string, password: string) {
  const auth = (await apiCall(page, "POST", "/auth/reauthenticate", { password })).json.data.auth_event_id;
  const res = await apiCall(page, "POST", `/notes/${noteId}/submissions`, {
    expected_draft_version: version, reviewer_id: reviewerId, auth_event_id: auth, statement_version: "submit-v1",
  });
  expect(res.status).toBe(201);
}

async function decideVia(page: Page, decision: "APPROVE" | "RETURN", password: string) {
  const inbox = (await apiCall(page, "GET", "/reviews")).json.data;
  const item = inbox.find((i: { display_number: string }) => i.display_number.startsWith("HIS-1"));
  const auth = decision === "APPROVE" ? (await apiCall(page, "POST", "/auth/reauthenticate", { password })).json.data.auth_event_id : null;
  const res = await apiCall(page, "POST", `/reviews/${item.id}/decisions`, {
    expected_review_version: item.row_version, target_revision_id: item.revision_id, decision, reason: decision === "RETURN" ? "근거 보완" : "", auth_event_id: auth,
  });
  expect(res.status).toBe(200);
}

test("개정본·서명·변경 비교·의견 이력과 감사 조회", async ({ browser }) => {
  const writer = await (await browser.newContext()).newPage();
  await loginAs(writer, E2E_USER);
  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);

  // 준비: v1 제출 → 반려 → v2 제출 → 승인 (API)
  const projectId = (await apiCall(writer, "POST", "/projects", { code: "HIS-1", name: "이력" })).json.data.id;
  const users = (await apiCall(writer, "GET", "/users")).json.data;
  const m = users.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  const g = (await apiCall(writer, "GET", `/users/${m.id}/permission-grants`)).json.data;
  await apiCall(writer, "PUT", `/users/${m.id}/permission-grants`, {
    grants: [...g.grants, ...["notes.review", "notes.read", "comments.write"].map((action) => ({ action, scope_type: "PROJECT", scope_id: projectId, ownership: "ANY" }))],
    expected_authz_epoch: g.authz_epoch, reason: "이력 시험",
  });
  const created = (await apiCall(writer, "POST", "/notes", { project_id: projectId, work_date: "2026-07-01" })).json.data;
  const noteId = created.note_id;
  let saved = (await apiCall(writer, "PATCH", `/notes/${noteId}/draft`, {
    __ifMatch: created.etag, title: "점도 측정", result_summary: "1200 cP",
    primary_experiment_state: "NONE", experiment_none_reason: "NON_EXPERIMENT",
    primary_formulation_state: "NONE", formulation_none_reason: "NON_EXPERIMENT",
  })).json.data;
  await submitVia(writer, noteId, saved.draft_version, m.id, E2E_USER.password);
  await decideVia(member, "RETURN", E2E_MEMBER.password);
  const resumed = (await apiCall(writer, "POST", `/notes/${noteId}/resume-returned`, {})).json.data;
  saved = (await apiCall(writer, "PATCH", `/notes/${noteId}/draft`, { __ifMatch: resumed.etag, result_summary: "1250 cP" })).json.data;
  await submitVia(writer, noteId, saved.draft_version, m.id, E2E_USER.password);
  await decideVia(member, "APPROVE", E2E_MEMBER.password);

  // 작성자: 이력 화면
  await writer.goto(`/#/notes/${noteId}`);
  await expect(writer.getByRole("heading", { name: "HIS-1-0001 기록" })).toBeVisible();
  const list = writer.getByRole("list", { name: "개정본 목록" });
  await expect(list).toContainText("v1 · 반려");
  await expect(list).toContainText("v2 · 승인");
  const current = writer.getByRole("region", { name: "선택한 개정본" });
  await expect(current).toContainText("1250 cP");
  await expect(current).toContainText("작성자 확인 · 시험연구원");
  await expect(current).toContainText("검토 확인 · 시험구성원");
  await writer.getByLabel("비교 기준").selectOption({ label: "v1" });
  await writer.getByLabel("비교 대상").selectOption({ label: "v2" });
  await writer.getByRole("button", { name: "비교" }).click();
  const diff = writer.getByRole("region", { name: "변경 비교" });
  await expect(diff).toContainText("결과 요약");
  await expect(diff).toContainText("1200 cP");
  await expect(diff).toContainText("1250 cP");

  // 검토자: 의견 작성·수정·철회와 이력
  await member.goto(`/#/notes/${noteId}`);
  const comments = member.getByRole("region", { name: "의견" });
  await comments.getByLabel("새 의견").fill("재측정 계획을 남겨 주세요.");
  await comments.getByRole("button", { name: "의견 남기기" }).click();
  await expect(comments).toContainText("재측정 계획을 남겨 주세요.");
  await comments.getByRole("button", { name: "수정" }).click();
  await comments.getByLabel("의견 수정").fill("재측정 일정을 남겨 주세요.");
  await comments.getByRole("button", { name: "수정 저장" }).click();
  await expect(comments).toContainText("재측정 일정을 남겨 주세요. (수정됨)");
  await comments.getByRole("button", { name: "철회" }).click();
  await expect(comments).toContainText("철회된 의견");
  await comments.getByRole("button", { name: "이력" }).click();
  await expect(comments).toContainText("1: 재측정 계획을 남겨 주세요.");
  await expect(comments).toContainText("2: 재측정 일정을 남겨 주세요.");

  // 관리자: 감사 조회
  await writer.getByRole("link", { name: "감사기록" }).click();
  await writer.getByLabel("감사 범위").selectOption({ label: "HIS-1 · 이력" });
  await expect(writer.getByRole("table", { name: "감사 이벤트" })).toContainText("note.submitted");
  await expect(writer.getByRole("table", { name: "감사 이벤트" })).toContainText("review.returned");
});
