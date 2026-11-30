import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, setRoles, submitVia } from "./helpers";

const mention = (kind: string, id: string, label: string) => ({ type: "mention", attrs: { kind, id, label, version_id: null } });

// AT-252·AT-253(화면) — T53-d 멘션 백링크 댓글(A-220, D-90)
test("보고서를 제출하면 멘션한 실험·티켓에 백링크 댓글이 달리고, 백링크는 고칠 수 없다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await setRoles(page, E2E_MEMBER.login, { approver: true });

  try {
    const pid = (await createProject(page, { code: "BKL1", name: "백링크 화면" })).json.data.id;

    expect((await apiCall(page, "POST", "/tickets", { project_id: pid, title: "근거 티켓" })).status).toBe(201);
    const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-06-01", title: "근거 실험" })).json.data;
    const v = (await apiCall(page, "GET", `/experiments/${exp.id}`)).json.data.row_version;

    expect((await apiCall(page, "POST", `/experiments/${exp.id}/submit`, { expected_row_version: v })).status).toBe(200);
    const m = (await apiCall(page, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
    const created = (await apiCall(page, "POST", "/notes", { work_date: "2026-07-02" })).json.data;
    const body = { type: "doc", content: [{ type: "paragraph", content: [mention("experiment", exp.id, "근거 실험"), mention("ticket", "BKL1-1", "BKL1-1 근거 티켓")] }] };
    const saved = (await apiCall(page, "PATCH", `/notes/${created.note_id}/draft`, { __ifMatch: created.etag, title: "백링크 보고서", result_summary: "요약", body_json: body })).json.data;

    await submitVia(page, created.note_id, saved.draft_version, m.id);

    for (const [hash, noun] of [[`#/experiments/${exp.id}`, "실험"], ["#/tickets/BKL1-1", "티켓"]]) {
      await page.goto(`/${hash}`);
      const item = page.getByRole("region", { name: "댓글", exact: true }).getByRole("listitem");

      await expect(item).toHaveCount(1);
      await expect(item).toContainText(`에서 이 ${noun}을 멘션했어요.`);
      await expect(item.locator("a.mention", { hasText: "백링크 보고서" })).toHaveAttribute("href", `#/notes/${created.note_id}`);
      await expect(item.getByRole("button")).toHaveCount(0); // 고치기·철회·이력 없음
    }
  } finally {
    await setRoles(page, E2E_MEMBER.login, { author: true }); // 다른 시험이 쓰는 구성원 역할을 되돌린다
  }
});
