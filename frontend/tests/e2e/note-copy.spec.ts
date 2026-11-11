import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, decideVia, loginAs, setRoles, submitVia } from "./helpers";

// T18 / AT-066: 확정 노트를 바탕으로 새 노트를 만들면 새 번호이고 결과·검토 상태는 비어 있다.
test("확정 노트를 새 실험으로 복제하면 새 노트 번호가 생기고 결과는 비어 있다", async ({ browser }) => {
  const writer = await (await browser.newContext()).newPage();
  await loginAs(writer, E2E_USER);
  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);

  const m = (await apiCall(writer, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  await setRoles(writer, E2E_MEMBER.login, { approver: true });
  const created = (await apiCall(writer, "POST", "/notes", { work_date: "2026-07-02" })).json.data;

  const saved = (await apiCall(writer, "PATCH", `/notes/${created.note_id}/draft`, {
    __ifMatch: created.etag, title: "점도 측정", purpose: "기준 배합 비교", result_summary: "1200 cP",
    no_experiments: true,
  })).json.data;

  await submitVia(writer, created.note_id, saved.draft_version, m.id, E2E_USER.password);
  await decideVia(member, created.draft.display_number, "APPROVE", E2E_MEMBER.password);

  await writer.goto(`/#/notes/${created.note_id}`);
  await writer.getByText("이 노트를 바탕으로 새 노트 만들기").click();
  await writer.getByLabel("새 노트 업무일").fill("2026-07-03");
  await writer.getByRole("button", { name: "새 실험으로 복제(실험번호 다시 선택)" }).click();
  const done = writer.locator("main").getByRole("status");
  await expect(done).toContainText("초안을 만들었습니다");
  const copyNo = (await done.innerText()).split(" ")[0]; // 복사한 사람의 새 번호
  expect(copyNo).not.toBe(created.draft.display_number);

  await writer.goto("/#/daily");
  await writer.getByRole("row", { name: new RegExp(copyNo) }).getByRole("link").click();
  const card = writer.getByRole("article", { name: `보고서 ${copyNo}` });
  await expect(card.getByLabel("제목", { exact: true })).toHaveValue("점도 측정");
  await expect(card.getByLabel("결과 요약")).toHaveValue("");
  await expect(card.getByRole("region", { name: "포함한 실험" })).toContainText("실험을 아직 고르지 않았습니다");
});
